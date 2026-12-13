/**
 * Row-level access rules, ported from the Supabase RLS policies
 * (Backend/supabase/migrations/20261212000000_carelink_schema.sql).
 * Every read gets an access filter ANDed to the client query; every direct write is checked against
 * an allow-list of tables, ownership and editable fields. Business operations go through /rpc only.
 */
import type { Filter } from 'mongodb'
import type { AuthUser } from '../auth/auth.guard'
import { forbidden } from '../common/errors'
import type { DbService, Doc, Row } from '../db/db.service'
import type { Table } from '../db/tables'

/** Relationships of the current user, computed once per request. */
export class AccessContext {
  private cache = new Map<string, Promise<string[]>>()
  constructor(
    readonly user: AuthUser | undefined,
    private readonly db: DbService,
  ) {}
  get id() {
    return this.user?.id ?? ''
  }
  get isAdmin() {
    return this.user?.role === 'admin'
  }
  private memo(k: string, f: () => Promise<string[]>) {
    if (!this.cache.has(k)) this.cache.set(k, f())
    return this.cache.get(k)!
  }
  private ids(table: Table, filter: Filter<Doc>, field = '_id') {
    return this.db.col(table).distinct(field, filter) as Promise<string[]>
  }
  myBookings() {
    return this.memo('b', () => this.ids('bookings', { $or: [{ patient_id: this.id }, { nurse_id: this.id }] }))
  }
  /** Users who share at least one booking with me. */
  counterparts() {
    return this.memo('cp', async () => {
      const [a, b] = await Promise.all([this.ids('bookings', { patient_id: this.id }, 'nurse_id'), this.ids('bookings', { nurse_id: this.id }, 'patient_id')])
      return [...a, ...b]
    })
  }
  /** Patients who booked me (when I am a nurse). */
  myPatients() {
    return this.memo('p', () => this.ids('bookings', { nurse_id: this.id }, 'patient_id'))
  }
  myConversations() {
    return this.memo('c', () => this.ids('conversations', { $or: [{ patient_id: this.id }, { nurse_id: this.id }] }))
  }
  /** Bookings where I am the patient, consented to tracking, journey active. */
  trackableBookings() {
    return this.memo('t', () => this.ids('bookings', { patient_id: this.id, location_consent: true, status: { $in: ['on_the_way', 'arrived'] } }))
  }
}

const NONE: Filter<Doc> = { _id: { $in: [] as string[] } }
const PUBLIC_TABLES = new Set<Table>(['services', 'app_settings', 'sign_language_vocabulary'])

/** MongoDB filter restricting `table` to the rows the user may read. */
export async function readFilter(table: Table, a: AccessContext): Promise<Filter<Doc>> {
  if (PUBLIC_TABLES.has(table) || table === 'nurse_specialties' || table === 'nurse_availability') return {}
  if (!a.user) return NONE
  const me = a.id
  // admins read everything except private messages and other people's notifications (same as RLS)
  if (a.isAdmin && table !== 'messages' && table !== 'notifications') return {}
  switch (table) {
    case 'profiles':
      return { $or: [{ _id: me }, { role: 'nurse' }, { _id: { $in: await a.counterparts() } }] }
    case 'patients':
      return { _id: { $in: [me, ...(await a.myPatients())] } }
    case 'nurses':
      return { $or: [{ verification_status: 'verified' }, { _id: me }, { _id: { $in: await a.counterparts() } }] }
    case 'nurse_documents':
      return { nurse_id: me }
    case 'accessibility_preferences':
      return { $or: [{ user_id: me }, { share_with_nurse: true, user_id: { $in: await a.myPatients() } }] }
    case 'bookings':
      return { $or: [{ patient_id: me }, { nurse_id: me }] }
    case 'booking_offers':
    case 'booking_status_history':
      return { booking_id: { $in: await a.myBookings() } }
    case 'nurse_locations':
      return { $or: [{ nurse_id: me }, { booking_id: { $in: await a.trackableBookings() } }] }
    case 'conversations':
      return { $or: [{ patient_id: me }, { nurse_id: me }] }
    case 'messages':
      return { conversation_id: { $in: await a.myConversations() } }
    case 'payments':
      return { $or: [{ payer_id: me }, { nurse_id: me }] }
    case 'reviews':
      // patient ratings stay private: only their author (and admins) can read nurse_to_patient reviews
      return { $or: [{ direction: 'patient_to_nurse' }, { author_id: me }] }
    case 'reports':
      return { reporter_id: me }
    case 'notifications':
      return { user_id: me }
    default:
      return NONE // ai_interactions, audit_logs: admin only
  }
}

/** Fields a user may set through direct writes. Everything else requires a business operation (/rpc). */
const EDITABLE: Partial<Record<Table, string[]>> = {
  profiles: ['full_name', 'phone', 'avatar_url', 'language'],
  patients: ['address', 'city', 'lat', 'lng', 'gender', 'birth_year'],
  nurses: ['bio', 'years_experience', 'gender', 'languages', 'communication_methods', 'accessibility_skills', 'sign_language', 'qualifications', 'is_online', 'service_radius_km', 'base_lat', 'base_lng', 'city', 'prices'],
  nurse_specialties: ['nurse_id', 'service_id'],
  nurse_availability: ['nurse_id', 'weekday', 'start_time', 'end_time'],
  nurse_documents: ['nurse_id', 'kind', 'file_name', 'file_path'],
  accessibility_preferences: ['user_id', 'modes', 'font_scale', 'preferred_communication', 'share_with_nurse', 'notes'],
  notifications: ['read'],
  ai_interactions: ['user_id', 'kind', 'demo_mode', 'confidence', 'success'],
  sign_language_vocabulary: ['video_url', 'description', 'validation_status'],
}

export type WriteOp = 'insert' | 'update' | 'remove'

/** Throws unless the write is allowed; returns the sanitized row (unknown fields dropped, ownership forced). */
export function checkWrite(table: Table, op: WriteOp, a: AccessContext, data: Row, existing: Row | null): Row {
  const u = a.user
  if (!u) throw forbidden('Authentication required')
  const me = u.id
  const allowed = EDITABLE[table]
  if (!allowed) throw forbidden(`Direct writes to ${table} are not allowed; use the corresponding business operation`)
  const clean: Row = Object.fromEntries(Object.entries(data).filter(([k]) => allowed.includes(k)))

  const owns = (row: Row | null, field: string) => !!row && row[field] === me
  switch (table) {
    case 'profiles':
      if (op !== 'update' || !(existing?.id === me || a.isAdmin)) throw forbidden()
      break
    case 'patients':
      if (op !== 'update' || existing?.id !== me) throw forbidden()
      break
    case 'nurses':
      if (op !== 'update' || existing?.id !== me) throw forbidden()
      if ('years_experience' in clean && !(Number(clean.years_experience) >= 0 && Number(clean.years_experience) <= 60)) throw forbidden('Invalid experience')
      break
    case 'nurse_specialties':
    case 'nurse_availability':
      if (u.role !== 'nurse' || op === 'update') throw forbidden()
      if (op === 'remove' && !owns(existing, 'nurse_id')) throw forbidden()
      clean.nurse_id = me
      break
    case 'nurse_documents':
      if (op !== 'insert' || u.role !== 'nurse') throw forbidden()
      clean.nurse_id = me
      clean.status = 'pending' // nurses can never approve their own qualifications
      break
    case 'accessibility_preferences':
      if (op === 'remove') throw forbidden()
      if (op === 'update' && !owns(existing, 'user_id')) throw forbidden()
      clean.user_id = me
      break
    case 'notifications':
      if (op !== 'update' || !owns(existing, 'user_id')) throw forbidden()
      clean.read = !!clean.read
      break
    case 'ai_interactions':
      if (op !== 'insert') throw forbidden()
      clean.user_id = me // anonymised usage metrics only: never media, never text
      break
    case 'sign_language_vocabulary':
      if (op !== 'update' || !a.isAdmin) throw forbidden()
      if (clean.validation_status === 'validated' && !(clean.video_url ?? existing?.video_url)) throw forbidden('A validated sign needs a video')
      break
  }
  return clean
}
