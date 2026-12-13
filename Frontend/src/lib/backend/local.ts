/**
 * DEMO backend: a self-contained, browser-local implementation of the same API
 * exposed by Supabase (tables + RPC functions + realtime + storage).
 *
 * - Data lives in localStorage (shared across tabs of the same browser).
 * - Realtime = BroadcastChannel, so a patient tab and a nurse tab sync live.
 * - RPC functions mirror the PL/pgSQL functions in Backend/supabase/migrations
 *   (same names, same validation rules) so the UI is identical in both modes.
 *
 * This is NOT a security boundary — it exists so the hackathon demo runs with zero setup.
 * Real access control is enforced by Supabase RLS + SECURITY DEFINER functions.
 */
import type { Backend, Change, Query, SignUpMeta } from './types'
import type {
  AppSettings, Booking, BookingStatus, Conversation, Nurse, Profile, Report, Service, TableMap, TableName,
} from '../types'
import { estimateBooking, DEFAULT_SETTINGS } from '../pricing'
import { distanceKm } from '../geo'
import { buildSeed, VOCABULARY } from './seed'

const DB_KEY = 'carelink-demo-db-v2'
const SESSION_KEY = 'carelink-demo-session'

type DB = { [K in TableName]: TableMap[K][] } & { auth_users: { id: string; email: string; password: string }[] }

export const uid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
      })
const now = () => new Date().toISOString()

function load(): DB {
  const raw = localStorage.getItem(DB_KEY)
  if (raw) {
    try {
      return syncVocabulary(JSON.parse(raw) as DB)
    } catch {
      /* fallthrough to reseed */
    }
  }
  const db = buildSeed() as DB
  localStorage.setItem(DB_KEY, JSON.stringify(db))
  return db
}

/** Reference vocabulary can grow between releases: add new signs / reference photos to an existing demo DB
 *  without touching admin edits (video_url, description, validation_status) or any other table. */
function syncVocabulary(db: DB): DB {
  const table = (db.sign_language_vocabulary ??= [])
  const byKey = new Map(table.map((v) => [v.key, v]))
  let changed = false
  for (const v of VOCABULARY) {
    const cur = byKey.get(v.key)
    if (!cur) {
      table.push({ ...v })
      changed = true
    } else if (v.image_url && !cur.image_url) {
      cur.image_url = v.image_url
      changed = true
    }
  }
  if (changed) localStorage.setItem(DB_KEY, JSON.stringify(db))
  return db
}

function save(db: DB) {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db))
  } catch {
    throw new Error('Demo storage is full. Use smaller attachments or reset the demo data (Profile → Reset demo).')
  }
}

const channel: BroadcastChannel | null = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('carelink-demo') : null
type Listener = (c: Change) => void
const listeners = new Set<Listener>()
type BListener = (topic: string, event: string, payload: Record<string, unknown>) => void
const bListeners = new Set<BListener>()
const authListeners = new Set<(id: string | null) => void>()

channel?.addEventListener('message', (e) => {
  const d = e.data
  if (d?.kind === 'changes') (d.changes as Change[]).forEach((c) => listeners.forEach((l) => l(c)))
  if (d?.kind === 'broadcast') bListeners.forEach((l) => l(d.topic, d.event, d.payload))
})

function emit(changes: Change[]) {
  if (!changes.length) return
  changes.forEach((c) => listeners.forEach((l) => l(c)))
  channel?.postMessage({ kind: 'changes', changes })
}

class Tx {
  changes: Change[] = []
  constructor(public db: DB, public actor: string | null) {}
  all<K extends TableName>(t: K): TableMap[K][] {
    return this.db[t] as TableMap[K][]
  }
  get<K extends TableName>(t: K, id: string): TableMap[K] | undefined {
    return (this.db[t] as unknown as (TableMap[K] & { id: string })[]).find((r) => r.id === id)
  }
  must<K extends TableName>(t: K, id: string): TableMap[K] {
    const r = this.get(t, id)
    if (!r) throw new Error(`${t} not found`)
    return r
  }
  insert<K extends TableName>(t: K, row: Partial<TableMap[K]>): TableMap[K] {
    const full = { id: uid(), created_at: now(), ...row } as unknown as TableMap[K]
    if ('updated_at' in (full as object) || t === 'bookings' || t === 'reports') (full as { updated_at?: string }).updated_at = now()
    ;(this.db[t] as TableMap[K][]).push(full)
    this.changes.push({ table: t, type: 'INSERT', row: full })
    return full
  }
  update<K extends TableName>(t: K, id: string, patch: Partial<TableMap[K]>): TableMap[K] {
    const r = this.must(t, id) as unknown as Record<string, unknown>
    Object.assign(r, patch)
    if ('updated_at' in r) r.updated_at = now()
    this.changes.push({ table: t, type: 'UPDATE', row: r })
    return r as unknown as TableMap[K]
  }
  remove<K extends TableName>(t: K, id: string) {
    const arr = this.db[t] as { id: string }[]
    const i = arr.findIndex((r) => r.id === id)
    if (i >= 0) {
      const [row] = arr.splice(i, 1)
      this.changes.push({ table: t, type: 'DELETE', row })
    }
  }
  profile(): Profile {
    if (!this.actor) throw new Error('Not authenticated')
    const p = this.get('profiles', this.actor)
    if (!p) throw new Error('Profile not found')
    if (p.account_status === 'suspended') throw new Error('Account suspended. Contact support.')
    return p
  }
  settings(): AppSettings {
    return this.all('app_settings')[0] ?? DEFAULT_SETTINGS
  }
  notify(user_id: string, kind: string, title: string, body: string, link: string) {
    this.insert('notifications', { user_id, kind, title, body, link, read: false })
  }
  audit(action: string, entity: string, entity_id: string | null, details: Record<string, unknown> = {}) {
    this.insert('audit_logs', { actor_id: this.actor, action, entity, entity_id, details })
  }
  history(booking_id: string, status: BookingStatus, note = '') {
    this.insert('booking_status_history', { booking_id, status, actor_id: this.actor, note })
  }
}

function tx<R>(fn: (t: Tx) => R): R {
  const t = new Tx(load(), currentUser())
  const r = fn(t)
  save(t.db)
  emit(t.changes)
  return r
}

function currentUser(): string | null {
  return sessionStorage.getItem(SESSION_KEY)
}

function applyQuery<T>(rows: T[], q?: Query<T>): T[] {
  let out = rows
  if (q?.eq) for (const [k, v] of Object.entries(q.eq)) out = out.filter((r) => (r as Record<string, unknown>)[k] === v)
  if (q?.in) for (const [k, v] of Object.entries(q.in)) out = out.filter((r) => (v as unknown[]).includes((r as Record<string, unknown>)[k]))
  if (q?.order) {
    const { column, ascending = true } = q.order
    out = [...out].sort((a, b) => {
      const x = (a as Record<string, unknown>)[column] as string | number
      const y = (b as Record<string, unknown>)[column] as string | number
      return (x > y ? 1 : x < y ? -1 : 0) * (ascending ? 1 : -1)
    })
  }
  if (q?.limit) out = out.slice(0, q.limit)
  return out
}

/** Cares of a booking (multi-select); older bookings only have service_id. */
const serviceIdsOf = (b: Pick<Booking, 'service_id' | 'service_ids'>) => (b.service_ids?.length ? b.service_ids : [b.service_id])
function svcName(t: Tx, b: Booking) {
  return serviceIdsOf(b).map((id) => (t.get('services', id) as Service | undefined)?.name_fr ?? 'Soin').join(' + ')
}
function partyOf(t: Tx, b: Booking): 'patient' | 'nurse' | 'admin' {
  const p = t.profile()
  if (p.role === 'admin') return 'admin'
  if (b.patient_id === p.id) return 'patient'
  if (b.nurse_id === p.id) return 'nurse'
  throw new Error('Not allowed: you are not a participant of this booking')
}
function otherParty(b: Booking, actor: string) {
  return actor === b.patient_id ? b.nurse_id : b.patient_id
}
function expireIfNeeded(t: Tx, b: Booking) {
  if ((b.status === 'pending' || b.status === 'negotiating') && new Date(b.expires_at).getTime() < Date.now()) {
    t.update('bookings', b.id, { status: 'expired' })
    t.all('booking_offers').filter((o) => o.booking_id === b.id && o.status === 'active').forEach((o) => t.update('booking_offers', o.id, { status: 'expired' }))
    t.history(b.id, 'expired', 'Offer expired')
    return true
  }
  return false
}
function ensureConversation(t: Tx, patient_id: string, nurse_id: string, booking_id: string | null): Conversation {
  const existing = t.all('conversations').find((c) => c.patient_id === patient_id && c.nurse_id === nurse_id)
  if (existing) {
    if (booking_id && existing.booking_id !== booking_id) return t.update('conversations', existing.id, { booking_id })
    return existing
  }
  return t.insert('conversations', { patient_id, nurse_id, booking_id, last_message_at: now() })
}

const TRANSITIONS: Partial<Record<BookingStatus, BookingStatus>> = {
  confirmed: 'on_the_way',
  on_the_way: 'arrived',
  arrived: 'in_progress',
  in_progress: 'completed',
}

type Args = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

const RPC: Record<string, (t: Tx, a: Args) => unknown> = {
  complete_registration(t, args) {
    const a = (args.payload ?? args) as Record<string, any>
    const p = t.profile()
    if (p.role === 'patient') {
      t.insert('patients', { id: p.id, address: a.address, city: a.city, lat: a.lat, lng: a.lng, gender: a.gender ?? 'unspecified', birth_year: null })
    } else if (p.role === 'nurse') {
      t.insert('nurses', {
        id: p.id, bio: a.bio ?? '', years_experience: Number(a.years_experience) || 0, gender: a.gender ?? 'female',
        languages: a.languages ?? ['fr', 'ar'], communication_methods: a.communication_methods ?? ['oral', 'text'],
        accessibility_skills: a.accessibility_skills ?? [], sign_language: !!a.sign_language, qualifications: a.qualifications ?? [],
        verification_status: 'pending', verification_note: null, is_online: false, service_radius_km: 15,
        base_lat: a.lat, base_lng: a.lng, city: a.city, rating_avg: 0, rating_count: 0, prices: {},
      })
      for (const s of a.specialties ?? []) t.insert('nurse_specialties', { nurse_id: p.id, service_id: s })
      for (const d of [1, 2, 3, 4, 5]) t.insert('nurse_availability', { nurse_id: p.id, weekday: d, start_time: '08:00', end_time: '17:00' })
      for (const doc of a.documents ?? []) t.insert('nurse_documents', { nurse_id: p.id, ...doc, status: 'pending' })
      t.all('profiles').filter((x) => x.role === 'admin').forEach((ad) => t.notify(ad.id, 'verification_request', 'New nurse verification', p.full_name, '/admin/nurses'))
    }
    if (a.avatar_url) t.update('profiles', p.id, { avatar_url: a.avatar_url })
    t.insert('accessibility_preferences', {
      user_id: p.id, modes: a.accessibility_modes ?? [], font_scale: 1, preferred_communication: a.preferred_communication ?? 'text',
      share_with_nurse: a.share_with_nurse ?? true, notes: a.accessibility_notes ?? '', updated_at: now(),
    })
    t.audit('registration_completed', 'profiles', p.id, { role: p.role })
    return true
  },

  create_booking(t, a) {
    const p = t.profile()
    if (p.role !== 'patient') throw new Error('Only patients can create bookings')
    const nurse = t.must('nurses', a.nurse_id) as Nurse
    const nurseProfile = t.must('profiles', a.nurse_id) as Profile
    if (nurse.verification_status !== 'verified') throw new Error('This nurse is not verified yet and cannot accept bookings')
    if (nurseProfile.account_status !== 'active') throw new Error('This nurse is not available')
    const ids: string[] = Array.isArray(a.service_ids) && a.service_ids.length ? a.service_ids : [a.service_id]
    if (new Set(ids).size !== ids.length || ids.length > 8) throw new Error('Invalid list of cares')
    const services = ids.map((id) => t.must('services', id) as Service)
    for (const service of services) {
      if (!service.active) throw new Error('Service unavailable')
      if (!t.all('nurse_specialties').some((s) => s.nurse_id === nurse.id && s.service_id === service.id))
        throw new Error('This nurse does not provide this service')
    }
    const service = services[0]
    if (!a.address || String(a.address).trim().length < 5) throw new Error('Address is required')
    const s = t.settings()
    const est = estimateBooking(services, nurse, distanceKm(a.lat, a.lng, nurse.base_lat, nurse.base_lng), s)
    const amount = Number(a.proposed_price)
    if (!(amount >= est.min && amount <= est.max)) throw new Error(`Proposed price must be between ${est.min} and ${est.max} TND`)
    const scheduled = a.is_immediate ? now() : a.scheduled_at
    if (!a.is_immediate && new Date(scheduled).getTime() < Date.now() - 60000) throw new Error('Scheduled time must be in the future')
    const count = t.all('bookings').length + 1
    const b = t.insert('bookings', {
      reference: `CL-${new Date().getFullYear()}-${String(1000 + count)}`,
      patient_id: p.id, nurse_id: nurse.id, service_id: service.id, service_ids: ids, description: a.description ?? '', address: a.address,
      lat: a.lat, lng: a.lng, scheduled_at: scheduled, is_immediate: !!a.is_immediate,
      accessibility_requirements: a.accessibility_requirements ?? [], communication_method: a.communication_method ?? 'text',
      instructions: a.instructions ?? '', attachments: a.attachments ?? [], estimated_price: est.total, current_price: amount,
      agreed_price: null, status: 'pending', location_consent: !!a.location_consent, assisted: !!a.assisted,
      patient_confirmed_at: null, expires_at: new Date(Date.now() + s.offer_expiry_minutes * 60000).toISOString(),
    })
    t.insert('booking_offers', { booking_id: b.id, author_id: p.id, author_role: 'patient', amount, note: a.note ?? '', status: 'active' })
    t.history(b.id, 'pending', 'Request sent')
    ensureConversation(t, p.id, nurse.id, b.id)
    t.notify(nurse.id, 'new_request', 'New care request', `${services.map((x) => x.name_fr).join(' + ')} — ${amount} TND`, `/nurse/requests/${b.id}`)
    t.audit('booking_created', 'bookings', b.id, { amount })
    return b
  },

  submit_offer(t, a) {
    const b = t.must('bookings', a.booking_id) as Booking
    const role = partyOf(t, b)
    if (role === 'admin') throw new Error('Admins cannot negotiate')
    if (expireIfNeeded(t, b)) throw new Error('This request has expired')
    if (!['pending', 'negotiating'].includes(b.status)) throw new Error('Negotiation is closed for this booking')
    const nurse = t.must('nurses', b.nurse_id) as Nurse
    const est = estimateBooking(serviceIdsOf(b).map((id) => t.must('services', id) as Service), nurse, distanceKm(b.lat, b.lng, nurse.base_lat, nurse.base_lng), t.settings())
    const amount = Number(a.amount)
    if (!(amount >= est.min && amount <= est.max)) throw new Error(`Offer must be between ${est.min} and ${est.max} TND`)
    t.all('booking_offers').filter((o) => o.booking_id === b.id && o.status === 'active').forEach((o) => t.update('booking_offers', o.id, { status: 'superseded' }))
    const offer = t.insert('booking_offers', { booking_id: b.id, author_id: t.actor!, author_role: role, amount, note: a.note ?? '', status: 'active' })
    if (b.status !== 'negotiating') t.history(b.id, 'negotiating', `Counteroffer ${amount} TND`)
    t.update('bookings', b.id, {
      status: 'negotiating', current_price: amount,
      expires_at: new Date(Date.now() + t.settings().offer_expiry_minutes * 60000).toISOString(),
    })
    t.notify(otherParty(b, t.actor!), 'new_offer', 'New price offer', `${svcName(t, b)} — ${amount} TND`, role === 'patient' ? `/nurse/requests/${b.id}` : `/patient/bookings/${b.id}`)
    return offer
  },

  accept_offer(t, a) {
    const offer = t.must('booking_offers', a.offer_id)
    const b = t.must('bookings', offer.booking_id) as Booking
    const role = partyOf(t, b)
    if (role === 'admin') throw new Error('Admins cannot accept offers')
    if (expireIfNeeded(t, b)) throw new Error('This request has expired')
    if (offer.status !== 'active') throw new Error('This offer is no longer active')
    if (offer.author_id === t.actor) throw new Error('You cannot accept your own offer')
    if (!['pending', 'negotiating'].includes(b.status)) throw new Error('Booking is not open for negotiation')
    t.update('booking_offers', offer.id, { status: 'accepted' })
    t.update('bookings', b.id, { status: 'confirmed', agreed_price: offer.amount, current_price: offer.amount })
    t.history(b.id, 'confirmed', `Agreed price ${offer.amount} TND`)
    const other = otherParty(b, t.actor!)
    t.notify(other, 'booking_confirmed', 'Booking confirmed', `${svcName(t, b)} — ${offer.amount} TND`, role === 'patient' ? `/nurse/missions/${b.id}` : `/patient/bookings/${b.id}`)
    t.notify(t.actor!, 'booking_confirmed', 'Booking confirmed', `${svcName(t, b)} — ${offer.amount} TND`, role === 'patient' ? `/patient/bookings/${b.id}` : `/nurse/missions/${b.id}`)
    t.audit('offer_accepted', 'bookings', b.id, { amount: offer.amount })
    return true
  },

  reject_booking(t, a) {
    const b = t.must('bookings', a.booking_id) as Booking
    const role = partyOf(t, b)
    if (!['pending', 'negotiating'].includes(b.status)) throw new Error('Only open requests can be rejected')
    t.all('booking_offers').filter((o) => o.booking_id === b.id && o.status === 'active').forEach((o) => t.update('booking_offers', o.id, { status: 'rejected' }))
    t.update('bookings', b.id, { status: 'rejected' })
    t.history(b.id, 'rejected', a.reason ?? '')
    if (role !== 'admin') t.notify(otherParty(b, t.actor!), 'booking_rejected', 'Request declined', svcName(t, b), role === 'patient' ? `/nurse/requests/${b.id}` : `/patient/bookings/${b.id}`)
    return true
  },

  cancel_booking(t, a) {
    const b = t.must('bookings', a.booking_id) as Booking
    const role = partyOf(t, b)
    const allowed: BookingStatus[] = role === 'nurse' ? ['pending', 'negotiating', 'confirmed'] : ['pending', 'negotiating', 'confirmed', 'on_the_way']
    if (role === 'admin') allowed.push('arrived', 'in_progress')
    if (!allowed.includes(b.status)) throw new Error('This booking can no longer be cancelled')
    t.all('booking_offers').filter((o) => o.booking_id === b.id && o.status === 'active').forEach((o) => t.update('booking_offers', o.id, { status: 'rejected' }))
    t.update('bookings', b.id, { status: 'cancelled' })
    t.history(b.id, 'cancelled', a.reason ?? '')
    for (const u of [b.patient_id, b.nurse_id].filter((x) => x !== t.actor))
      t.notify(u, 'booking_cancelled', 'Booking cancelled', svcName(t, b), u === b.patient_id ? `/patient/bookings/${b.id}` : `/nurse/missions/${b.id}`)
    t.audit('booking_cancelled', 'bookings', b.id, { by: role })
    return true
  },

  update_booking_status(t, a) {
    const b = t.must('bookings', a.booking_id) as Booking
    const role = partyOf(t, b)
    if (role !== 'nurse') throw new Error('Only the assigned nurse can update the mission status')
    const next = TRANSITIONS[b.status]
    if (!next || next !== a.status) throw new Error(`Invalid transition ${b.status} → ${a.status}`)
    t.update('bookings', b.id, { status: next })
    t.history(b.id, next)
    t.notify(b.patient_id, `status_${next}`, 'Booking update', svcName(t, b), `/patient/bookings/${b.id}`)
    if (next === 'completed') {
      t.all('nurse_locations').filter((l) => l.booking_id === b.id).forEach((l) => t.remove('nurse_locations', l.id))
    }
    return true
  },

  update_nurse_location(t, a) {
    const b = t.must('bookings', a.booking_id) as Booking
    if (partyOf(t, b) !== 'nurse') throw new Error('Not allowed')
    if (!b.location_consent) throw new Error('Patient did not consent to location sharing')
    if (!['on_the_way', 'arrived'].includes(b.status)) throw new Error('Location is shared only during the journey')
    const loc = t.all('nurse_locations').find((l) => l.booking_id === b.id)
    if (loc) t.update('nurse_locations', loc.id, { lat: a.lat, lng: a.lng, updated_at: now() })
    else t.insert('nurse_locations', { booking_id: b.id, nurse_id: b.nurse_id, lat: a.lat, lng: a.lng, updated_at: now() })
    return true
  },

  confirm_completion(t, a) {
    const b = t.must('bookings', a.booking_id) as Booking
    if (partyOf(t, b) !== 'patient') throw new Error('Only the patient can confirm completion')
    if (b.status !== 'completed') throw new Error('The nurse has not completed the intervention yet')
    t.update('bookings', b.id, { patient_confirmed_at: now() })
    t.notify(b.nurse_id, 'completion_confirmed', 'Patient confirmed completion', svcName(t, b), `/nurse/missions/${b.id}`)
    return true
  },

  pay_booking(t, a) {
    const b = t.must('bookings', a.booking_id) as Booking
    if (partyOf(t, b) !== 'patient') throw new Error('Only the patient can pay')
    if (b.status !== 'completed' || !b.patient_confirmed_at) throw new Error('Confirm completion before paying')
    if (t.all('payments').some((p) => p.booking_id === b.id && p.status === 'paid')) throw new Error('Already paid')
    if (!['cash', 'online'].includes(a.method)) throw new Error('Invalid payment method')
    const amount = b.agreed_price!
    const pay = t.insert('payments', {
      booking_id: b.id, payer_id: b.patient_id, nurse_id: b.nurse_id, amount,
      commission: Math.round(amount * t.settings().commission_rate * 1000) / 1000, method: a.method, status: 'paid',
      receipt_no: `RC-${Date.now().toString(36).toUpperCase()}`, simulated: true,
    })
    t.notify(b.nurse_id, 'payment_received', 'Payment received (simulated)', `${amount} TND — ${a.method}`, `/nurse/missions/${b.id}`)
    t.audit('payment_simulated', 'payments', pay.id, { amount, method: a.method })
    return pay
  },

  submit_review(t, a) {
    const b = t.must('bookings', a.booking_id) as Booking
    const role = partyOf(t, b)
    if (role === 'admin') throw new Error('Not allowed')
    if (b.status !== 'completed') throw new Error('You can rate only completed interventions')
    const rating = Number(a.rating)
    if (!(rating >= 1 && rating <= 5 && Number.isInteger(rating))) throw new Error('Rating must be 1–5')
    const direction = role === 'patient' ? 'patient_to_nurse' : 'nurse_to_patient'
    if (t.all('reviews').some((r) => r.booking_id === b.id && r.direction === direction)) throw new Error('Already rated')
    const target = otherParty(b, t.actor!)
    const r = t.insert('reviews', { booking_id: b.id, author_id: t.actor!, target_id: target, direction, rating, criteria: a.criteria ?? {}, comment: String(a.comment ?? '').slice(0, 1000) })
    if (direction === 'patient_to_nurse') {
      const all = t.all('reviews').filter((x) => x.target_id === target && x.direction === 'patient_to_nurse')
      const avg = all.reduce((s, x) => s + x.rating, 0) / all.length
      t.update('nurses', target, { rating_avg: Math.round(avg * 10) / 10, rating_count: all.length })
      t.notify(target, 'new_review', 'New review', `${rating}/5`, '/nurse/profile')
    }
    return r
  },

  get_or_create_conversation(t, a) {
    const p = t.profile()
    let patient_id = a.patient_id as string | undefined
    let nurse_id = a.nurse_id as string | undefined
    if (p.role === 'patient') patient_id = p.id
    else if (p.role === 'nurse') nurse_id = p.id
    if (!patient_id || !nurse_id) throw new Error('Missing participant')
    if (p.role === 'nurse' && !t.all('bookings').some((b) => b.nurse_id === nurse_id && b.patient_id === patient_id))
      throw new Error('Nurses can only message patients who contacted them')
    return ensureConversation(t, patient_id, nurse_id, a.booking_id ?? null)
  },

  send_message(t, a) {
    const p = t.profile()
    const c = t.must('conversations', a.conversation_id) as Conversation
    if (c.patient_id !== p.id && c.nurse_id !== p.id) throw new Error('Not a participant')
    const body = String(a.body ?? '').slice(0, 4000)
    if (!body.trim() && !a.attachment) throw new Error('Empty message')
    const m = t.insert('messages', { conversation_id: c.id, sender_id: p.id, kind: a.kind ?? 'text', body, attachment: a.attachment ?? null, ai_assisted: !!a.ai_assisted, read_at: null })
    t.update('conversations', c.id, { last_message_at: m.created_at })
    const other = c.patient_id === p.id ? c.nurse_id : c.patient_id
    const otherRole = other === c.patient_id ? 'patient' : 'nurse'
    t.notify(other, 'new_message', p.full_name, body ? body.slice(0, 80) : `[${m.kind}]`, `/${otherRole}/messages/${c.id}`)
    return m
  },

  mark_read(t, a) {
    const p = t.profile()
    const c = t.must('conversations', a.conversation_id) as Conversation
    if (c.patient_id !== p.id && c.nurse_id !== p.id) throw new Error('Not a participant')
    t.all('messages').filter((m) => m.conversation_id === c.id && m.sender_id !== p.id && !m.read_at).forEach((m) => t.update('messages', m.id, { read_at: now() }))
    return true
  },

  submit_report(t, a) {
    const p = t.profile()
    if (!a.category || String(a.description ?? '').trim().length < 10) throw new Error('Please choose a category and describe the problem (10+ characters)')
    if (a.booking_id) {
      const b = t.must('bookings', a.booking_id) as Booking
      if (b.patient_id !== p.id && b.nurse_id !== p.id) throw new Error('Not your booking')
    }
    const r = t.insert('reports', {
      reporter_id: p.id, reporter_role: p.role, booking_id: a.booking_id ?? null, conversation_id: a.conversation_id ?? null,
      target_user_id: a.target_user_id ?? null, category: a.category, description: a.description, attachments: a.attachments ?? [],
      status: 'submitted', priority: a.category === 'safety' ? 'high' : 'medium', responses: [],
    })
    t.all('profiles').filter((x) => x.role === 'admin').forEach((ad) => t.notify(ad.id, 'new_report', 'New report', a.category, '/admin/reports'))
    return r
  },

  respond_report(t, a) {
    const p = t.profile()
    const r = t.must('reports', a.report_id) as Report
    if (p.role !== 'admin' && r.reporter_id !== p.id) throw new Error('Not allowed')
    const responses = [...r.responses, { author_id: p.id, author_role: p.role, body: String(a.body).slice(0, 2000), created_at: now() }]
    t.update('reports', r.id, { responses, status: p.role === 'admin' && r.status === 'submitted' ? 'under_review' : r.status })
    if (p.role === 'admin') t.notify(r.reporter_id, 'report_update', 'Report update', String(a.body).slice(0, 80), `/${r.reporter_role}/reports`)
    return true
  },

  admin_update_report(t, a) {
    if (t.profile().role !== 'admin') throw new Error('Admin only')
    const r = t.must('reports', a.report_id) as Report
    const patch: Partial<Report> = {}
    if (a.status) patch.status = a.status
    if (a.priority) patch.priority = a.priority
    t.update('reports', r.id, patch)
    t.notify(r.reporter_id, 'report_update', 'Report status', a.status ?? r.status, `/${r.reporter_role}/reports`)
    t.audit('report_updated', 'reports', r.id, patch)
    return true
  },

  admin_verify_nurse(t, a) {
    if (t.profile().role !== 'admin') throw new Error('Admin only')
    const status = a.decision === 'verified' ? 'verified' : 'rejected'
    t.update('nurses', a.nurse_id, { verification_status: status, verification_note: a.note ?? null })
    t.all('nurse_documents').filter((d) => d.nurse_id === a.nurse_id).forEach((d) => t.update('nurse_documents', d.id, { status: status === 'verified' ? 'approved' : 'rejected' }))
    t.notify(a.nurse_id, `verification_${status}`, 'Verification', a.note ?? '', '/nurse/profile')
    t.audit('nurse_verification', 'nurses', a.nurse_id, { status, note: a.note })
    return true
  },

  admin_set_account_status(t, a) {
    if (t.profile().role !== 'admin') throw new Error('Admin only')
    if (a.user_id === t.actor) throw new Error('You cannot suspend yourself')
    t.update('profiles', a.user_id, { account_status: a.status })
    if (a.status === 'suspended') {
      const n = t.get('nurses', a.user_id)
      if (n) t.update('nurses', n.id, { is_online: false })
    }
    t.audit('account_status', 'profiles', a.user_id, { status: a.status })
    return true
  },

  admin_update_settings(t, a) {
    if (t.profile().role !== 'admin') throw new Error('Admin only')
    const s = t.all('app_settings')[0]
    if (s) t.update('app_settings', s.id, a.patch)
    else t.insert('app_settings', { ...DEFAULT_SETTINGS, ...a.patch })
    t.audit('settings_updated', 'app_settings', 'global', a.patch)
    return true
  },

  admin_upsert_service(t, a) {
    if (t.profile().role !== 'admin') throw new Error('Admin only')
    const s = a.service as Service
    if (!(s.min_price > 0 && s.min_price <= s.avg_price && s.avg_price <= s.max_price)) throw new Error('Prices must satisfy 0 < min ≤ avg ≤ max')
    const r = s.id && t.get('services', s.id) ? t.update('services', s.id, s) : t.insert('services', s)
    t.audit('service_upserted', 'services', r.id, { avg_price: s.avg_price })
    return r
  },

  expire_stale_bookings(t) {
    t.all('bookings').forEach((b) => expireIfNeeded(t, b))
    return true
  },
}

export function createLocalBackend(): Backend {
  return {
    mode: 'demo',
    async currentUserId() {
      const id = currentUser()
      if (id && !load().profiles.some((p) => p.id === id)) {
        sessionStorage.removeItem(SESSION_KEY)
        return null
      }
      return id
    },
    async signIn(email, password) {
      const db = load()
      const u = db.auth_users.find((x) => x.email.toLowerCase() === email.trim().toLowerCase())
      if (!u || (u.password !== (await hash(password)) && u.password !== 'plain:' + password)) throw new Error('Invalid email or password')
      sessionStorage.setItem(SESSION_KEY, u.id)
      authListeners.forEach((l) => l(u.id))
      return u.id
    },
    async signUp(email, password, meta: SignUpMeta) {
      if (!['patient', 'nurse'].includes(meta.role)) throw new Error('Invalid role')
      if (password.length < 8) throw new Error('Password must be at least 8 characters')
      const pw = await hash(password)
      const id = uid()
      const t = new Tx(load(), null)
      if (t.db.auth_users.some((x) => x.email.toLowerCase() === email.trim().toLowerCase())) throw new Error('Email already registered')
      t.db.auth_users.push({ id, email: email.trim().toLowerCase(), password: pw })
      t.insert('profiles', { id, role: meta.role, full_name: meta.full_name, phone: meta.phone, email: email.trim().toLowerCase(), avatar_url: null, language: 'fr', account_status: 'active', is_demo: false })
      save(t.db)
      emit(t.changes)
      sessionStorage.setItem(SESSION_KEY, id)
      authListeners.forEach((l) => l(id))
      return id
    },
    async signOut() {
      sessionStorage.removeItem(SESSION_KEY)
      authListeners.forEach((l) => l(null))
    },
    onAuthChange(cb) {
      authListeners.add(cb)
      return () => authListeners.delete(cb)
    },
    async select(table, q) {
      return applyQuery(load()[table] as never[], q as never)
    },
    async get(table, id) {
      return ((load()[table] as { id: string }[]).find((r) => r.id === id) ?? null) as never
    },
    async insert(table, row) {
      return tx((t) => t.insert(table, row))
    },
    async update(table, id, patch) {
      return tx((t) => t.update(table, id, patch))
    },
    async upsert(table, row, key = 'id' as never) {
      return tx((t) => {
        const existing = (t.all(table) as unknown as Record<string, unknown>[]).find((r) => r[key] === (row as Record<string, unknown>)[key])
        return existing ? t.update(table, existing.id as string, row) : t.insert(table, row)
      })
    },
    async remove(table, id) {
      tx((t) => t.remove(table, id))
    },
    async rpc(fn, args) {
      const f = RPC[fn]
      if (!f) throw new Error(`Unknown function ${fn}`)
      await new Promise((r) => setTimeout(r, 120)) // emulate network latency so loading states are visible
      return tx((t) => f(t, args)) as never
    },
    subscribe(tables, cb) {
      const l: Listener = (c) => tables.includes(c.table) && cb(c)
      listeners.add(l)
      return () => listeners.delete(l)
    },
    broadcast(topic, event, payload) {
      channel?.postMessage({ kind: 'broadcast', topic, event, payload })
    },
    onBroadcast(topic, cb) {
      const l: BListener = (tp, ev, pl) => tp === topic && cb(ev, pl)
      bListeners.add(l)
      return () => bListeners.delete(l)
    },
    async upload(_bucket, _path, file) {
      if (file.size > 1.5 * 1024 * 1024) throw new Error('Demo mode: files must be under 1.5 MB')
      return await new Promise<string>((resolve, reject) => {
        const r = new FileReader()
        r.onload = () => resolve(r.result as string)
        r.onerror = () => reject(new Error('Could not read file'))
        r.readAsDataURL(file)
      })
    },
    resetDemo() {
      localStorage.removeItem(DB_KEY)
      sessionStorage.removeItem(SESSION_KEY)
      channel?.postMessage({ kind: 'changes', changes: [] })
      location.href = '/'
    },
  }
}

export async function hash(pw: string) {
  if (!crypto?.subtle) {
    // insecure context (e.g. phone on LAN over http): non-cryptographic fallback, demo only
    let h = 0
    for (const ch of 'carelink-demo:' + pw) h = (Math.imul(31, h) + ch.charCodeAt(0)) | 0
    return 'weak-' + h.toString(16)
  }
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('carelink-demo:' + pw))
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
}
