/**
 * Business operations, same names / rules as the PL/pgSQL functions and Frontend/src/lib/backend/local.ts.
 * MongoDB here may be a standalone server (no multi-document transactions), so consistency relies on:
 *  - conditional updates (state machine guards: a transition only applies if the row is still in the expected state);
 *  - unique indexes (one active offer, one paid payment, one review per side, one booking per nurse time slot);
 *  - explicit compensation when a later step fails.
 * Realtime changes are published only after the operation succeeded.
 */
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common'
import type { Filter } from 'mongodb'
import type { AuthUser } from '../auth/auth.guard'
import { AppError, conflict, forbidden, notFound } from '../common/errors'
import { DEFAULT_SETTINGS, distanceKm, estimateBooking } from '../common/pricing'
import { DbService, Doc, Row, isDuplicateKey, now, uid } from '../db/db.service'
import { INTERNAL, Table } from '../db/tables'
import { Change, RealtimeService } from '../realtime/realtime.service'

const OPEN = ['pending', 'negotiating']
const TRANSITIONS: Record<string, string> = { confirmed: 'on_the_way', on_the_way: 'arrived', arrived: 'in_progress', in_progress: 'completed' }
const MESSAGE_KINDS = ['text', 'voice', 'image', 'document', 'sign', 'pictogram']
const SLOT_MS = 30 * 60000
const bad = (m: string, code = 'VALIDATION_ERROR') => new AppError(code, m, 400)
const tnd = (v: unknown) => Math.round(Number(v) * 1000) / 1000 // TND with millime precision
const str = (v: unknown, max: number) => String(v ?? '').slice(0, max)
/** Cares of a booking (multi-select); older bookings only have service_id. */
const serviceIdsOf = (b: Row): string[] => (Array.isArray(b.service_ids) && b.service_ids.length ? b.service_ids : [b.service_id])

class Tx {
  changes: Change[] = []
  constructor(
    readonly db: DbService,
    readonly user: AuthUser | null,
  ) {}
  get me() {
    if (!this.user) throw new AppError('UNAUTHORIZED', 'Authentication required', 401)
    return this.user.id
  }
  get role() {
    return this.user?.role
  }
  async must(t: Table, id: unknown, what: string = t): Promise<Row> {
    const r = typeof id === 'string' ? await this.db.byId(t, id) : null
    if (!r) throw notFound(what)
    return r
  }
  async insert(t: Table, row: Row) {
    const r = await this.db.insert(t, row)
    this.changes.push({ table: t, type: 'INSERT', row: r })
    return r
  }
  /** Conditional update; throws STATE_CHANGED if `where` no longer matches (another request won the race). */
  async update(t: Table, id: string, patch: Row, where: Filter<Doc> = {}) {
    const r = await this.db.update(t, id, patch, where)
    if (!r) throw conflict('STATE_CHANGED', 'This item was just updated by someone else. Refresh and try again.')
    this.changes.push({ table: t, type: 'UPDATE', row: r })
    return r
  }
  /** Update every row matching `f`, recording the changes. */
  async updateMany(t: Table, f: Filter<Doc>, patch: Row) {
    for (const r of await this.db.find(t, f)) {
      const u = await this.db.update(t, r.id, patch, f)
      if (u) this.changes.push({ table: t, type: 'UPDATE', row: u })
    }
  }
  async remove(t: Table, id: string) {
    const r = await this.db.remove(t, id)
    if (r) this.changes.push({ table: t, type: 'DELETE', row: r })
  }
  async settings(): Promise<Row> {
    return { ...DEFAULT_SETTINGS, ...((await this.db.findOne('app_settings', {})) ?? {}) }
  }
  notify(user_id: string, kind: string, title: string, body: string, link: string) {
    return this.insert('notifications', { user_id, kind, title, body, link, read: false })
  }
  async notifyAdmins(kind: string, title: string, body: string, link: string) {
    for (const a of await this.db.find('profiles', { role: 'admin' })) await this.notify(a.id, kind, title, body, link)
  }
  audit(action: string, entity: string, entity_id: string | null, details: Row = {}) {
    return this.insert('audit_logs', { actor_id: this.user?.id ?? null, action, entity, entity_id, details })
  }
  history(booking_id: string, status: string, note = '') {
    return this.insert('booking_status_history', { booking_id, status, actor_id: this.user?.id ?? null, note })
  }
  async svcName(id: string) {
    return (await this.db.byId('services', id))?.name_fr ?? 'Soin'
  }
  /** Injection + Pansement for notifications. */
  async svcNames(b: Row) {
    const list = await this.db.find('services', { _id: { $in: serviceIdsOf(b) } })
    return list.map((s) => s.name_fr).join(' + ') || 'Soin'
  }
  partyOf(b: Row): 'patient' | 'nurse' | 'admin' {
    if (this.role === 'admin') return 'admin'
    if (b.patient_id === this.me) return 'patient'
    if (b.nurse_id === this.me) return 'nurse'
    throw forbidden('You are not a participant of this booking')
  }
  other(b: Row) {
    return this.me === b.patient_id ? b.nurse_id : b.patient_id
  }
  adminOnly() {
    if (this.role !== 'admin') throw forbidden('Admin only')
  }
}

type Args = Row
type Fn = (t: Tx, a: Args) => Promise<unknown>

@Injectable()
export class RpcService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Rpc')
  private timer: NodeJS.Timeout | null = null

  constructor(
    private readonly db: DbService,
    private readonly rt: RealtimeService,
  ) {}

  onModuleInit() {
    // expiry job: conditional updates, safe if several API instances run it at the same time
    this.timer = setInterval(() => this.call(null, 'expire_stale_bookings', {}).catch((e) => this.log.warn(`expiry job: ${(e as Error).message}`)), 60000)
    this.timer.unref()
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer)
  }

  has(fn: string) {
    return Object.prototype.hasOwnProperty.call(this.fns, fn)
  }

  async call(user: AuthUser | null, fn: string, args: Args) {
    if (!this.has(fn)) throw notFound(`Function ${fn}`)
    if (!user && fn !== 'expire_stale_bookings') throw new AppError('UNAUTHORIZED', 'Authentication required', 401)
    const t = new Tx(this.db, user)
    try {
      return await this.fns[fn](t, args ?? {})
    } finally {
      this.rt.publish(t.changes) // whatever was actually written (including compensations) is pushed
    }
  }

  // ---------- helpers ----------
  /** Expires one stale open booking (or all of them). Only the request that wins the conditional update writes history. */
  private async expire(t: Tx, only?: Row): Promise<boolean> {
    const f: Filter<Doc> = { status: { $in: OPEN }, expires_at: { $lt: now() } }
    const list = only ? [only] : await this.db.find('bookings', f, { limit: 500 })
    let any = false
    for (const b of list) {
      if (!OPEN.includes(b.status) || !(b.expires_at < now())) continue
      const r = await this.db.update('bookings', b.id, { status: 'expired' }, f)
      if (!r) continue
      any = true
      t.changes.push({ table: 'bookings', type: 'UPDATE', row: r })
      await t.updateMany('booking_offers', { booking_id: b.id, status: 'active' }, { status: 'expired' })
      await t.history(b.id, 'expired', 'Offer expired')
    }
    return any
  }

  private async estimate(t: Tx, b: Row) {
    const services = await this.db.find('services', { _id: { $in: serviceIdsOf(b) } })
    if (!services.length) throw notFound('Service')
    const nurse = await t.must('nurses', b.nurse_id, 'Nurse')
    return estimateBooking(services, nurse, distanceKm(b.lat, b.lng, nurse.base_lat, nurse.base_lng), await t.settings())
  }

  /** Reserve the nurse's 30-minute slots for a booking; the unique (nurse_id, slot) index makes double booking impossible. */
  private async reserve(b: Row) {
    const services = await this.db.find('services', { _id: { $in: serviceIdsOf(b) } })
    const minutes = services.reduce((m, s) => m + (Number(s.duration_min) || 30), 0) // cares of one visit are done one after another
    const start = new Date(b.scheduled_at).getTime()
    const end = start + Math.max(30, minutes) * 60000
    const docs = []
    for (let s = Math.floor(start / SLOT_MS) * SLOT_MS; s < end; s += SLOT_MS)
      docs.push({ _id: uid() as never, nurse_id: b.nurse_id, slot: new Date(s).toISOString(), booking_id: b.id, created_at: now() })
    try {
      await this.db.col(INTERNAL.reservations).insertMany(docs, { ordered: true })
    } catch (e) {
      await this.release(b.id)
      if (isDuplicateKey(e)) throw conflict('NURSE_UNAVAILABLE', 'The nurse already has a confirmed booking at this time')
      throw e
    }
  }
  private release(bookingId: string) {
    return this.db.col(INTERNAL.reservations).deleteMany({ booking_id: bookingId })
  }

  private async ensureConversation(t: Tx, patient_id: string, nurse_id: string, booking_id: string | null) {
    let c = await this.db.findOne('conversations', { patient_id, nurse_id })
    if (!c) {
      try {
        c = await t.insert('conversations', { patient_id, nurse_id, booking_id, last_message_at: now() })
      } catch (e) {
        if (!isDuplicateKey(e)) throw e
        c = (await this.db.findOne('conversations', { patient_id, nurse_id }))!
      }
    } else if (booking_id && c.booking_id !== booking_id) c = await t.update('conversations', c.id, { booking_id })
    return c
  }

  // ---------- operations ----------
  private readonly fns: Record<string, Fn> = {
    complete_registration: async (t, args) => {
      const a = (args.payload ?? args) as Args
      const p = t.user!.profile
      try {
        if (p.role === 'patient') {
          if (String(a.address ?? '').trim().length < 5) throw bad('Address is required')
          await t.insert('patients', { id: p.id, address: str(a.address, 300), city: str(a.city, 100), lat: Number(a.lat), lng: Number(a.lng), gender: ['female', 'male'].includes(a.gender) ? a.gender : 'unspecified', birth_year: null })
        } else if (p.role === 'nurse') {
          await t.insert('nurses', {
            id: p.id, bio: str(a.bio, 2000), years_experience: Math.min(60, Math.max(0, Number(a.years_experience) || 0)), gender: a.gender === 'male' ? 'male' : 'female',
            languages: a.languages ?? ['fr', 'ar'], communication_methods: a.communication_methods ?? ['oral', 'text'],
            accessibility_skills: a.accessibility_skills ?? [], sign_language: !!a.sign_language, qualifications: a.qualifications ?? [],
            verification_status: 'pending', verification_note: null, is_online: false, service_radius_km: 15,
            base_lat: Number(a.lat), base_lng: Number(a.lng), city: str(a.city, 100), rating_avg: 0, rating_count: 0, prices: {},
          })
          for (const s of (a.specialties ?? []) as string[]) if (await this.db.byId('services', s)) await t.insert('nurse_specialties', { nurse_id: p.id, service_id: s })
          for (const d of [1, 2, 3, 4, 5]) await t.insert('nurse_availability', { nurse_id: p.id, weekday: d, start_time: '08:00', end_time: '17:00' })
          for (const doc of (a.documents ?? []) as Row[])
            await t.insert('nurse_documents', { nurse_id: p.id, kind: ['id_card', 'diploma', 'license'].includes(doc.kind) ? doc.kind : 'other', file_name: str(doc.file_name, 200), file_path: str(doc.file_path, 1000), status: 'pending' })
          await t.notifyAdmins('verification_request', 'New nurse verification', p.full_name, '/admin/nurses')
        } else throw forbidden()
      } catch (e) {
        if (isDuplicateKey(e)) throw conflict('ALREADY_REGISTERED', 'Registration already completed')
        throw e
      }
      if (a.avatar_url) await t.update('profiles', p.id, { avatar_url: str(a.avatar_url, 1000) })
      await t.insert('accessibility_preferences', {
        user_id: p.id, modes: a.accessibility_modes ?? [], font_scale: 1, preferred_communication: str(a.preferred_communication || 'text', 40),
        share_with_nurse: a.share_with_nurse ?? true, notes: str(a.accessibility_notes, 1000),
      }).catch((e) => {
        if (!isDuplicateKey(e)) throw e
      })
      await t.audit('registration_completed', 'profiles', p.id, { role: p.role })
      return true
    },

    create_booking: async (t, a) => {
      if (t.role !== 'patient') throw forbidden('Only patients can create bookings')
      const nurse = await t.must('nurses', a.nurse_id, 'Nurse')
      const nurseProfile = await t.must('profiles', a.nurse_id, 'Nurse')
      if (nurse.verification_status !== 'verified') throw bad('This nurse is not verified yet and cannot accept bookings', 'NURSE_NOT_VERIFIED')
      if (nurseProfile.account_status !== 'active') throw bad('This nurse is not available', 'NURSE_UNAVAILABLE')
      // one or several cares in the same visit (service_ids), or a single service_id (older clients)
      const ids: unknown[] = Array.isArray(a.service_ids) && a.service_ids.length ? a.service_ids : [a.service_id]
      if (ids.length > 8 || !ids.every((x) => typeof x === 'string') || new Set(ids).size !== ids.length) throw bad('Invalid list of cares')
      const services: Row[] = []
      for (const id of ids as string[]) {
        const sv = await t.must('services', id, 'Service')
        if (!sv.active) throw bad('Service unavailable')
        if (!(await this.db.findOne('nurse_specialties', { nurse_id: nurse.id, service_id: sv.id }))) throw bad('This nurse does not provide this service')
        services.push(sv)
      }
      if (String(a.address ?? '').trim().length < 5) throw bad('Address is required')
      const lat = Number(a.lat)
      const lng = Number(a.lng)
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw bad('Location is required')
      const s = await t.settings()
      const est = estimateBooking(services, nurse, distanceKm(lat, lng, nurse.base_lat, nurse.base_lng), s)
      const amount = tnd(a.proposed_price)
      if (!(amount >= est.min && amount <= est.max)) throw bad(`Proposed price must be between ${est.min} and ${est.max} TND`, 'PRICE_OUT_OF_RANGE')
      const scheduled = a.is_immediate ? now() : new Date(a.scheduled_at).toISOString()
      if (!a.is_immediate && new Date(scheduled).getTime() < Date.now() - 60000) throw bad('Scheduled time must be in the future')
      const count = await this.db.col('bookings').countDocuments()
      const b = await t.insert('bookings', {
        reference: `CL-${new Date().getFullYear()}-${1001 + count}-${uid().slice(0, 4).toUpperCase()}`,
        patient_id: t.me, nurse_id: nurse.id, service_id: services[0].id, service_ids: services.map((x) => x.id), description: str(a.description, 2000), address: str(a.address, 300),
        lat, lng, scheduled_at: scheduled, is_immediate: !!a.is_immediate,
        accessibility_requirements: a.accessibility_requirements ?? [], communication_method: str(a.communication_method || 'text', 40),
        instructions: str(a.instructions, 2000), attachments: a.attachments ?? [], estimated_price: est.total, current_price: amount,
        agreed_price: null, status: 'pending', location_consent: !!a.location_consent, assisted: !!a.assisted,
        patient_confirmed_at: null, expires_at: new Date(Date.now() + s.offer_expiry_minutes * 60000).toISOString(),
      })
      await t.insert('booking_offers', { booking_id: b.id, author_id: t.me, author_role: 'patient', amount, note: str(a.note, 500), status: 'active' })
      await t.history(b.id, 'pending', 'Request sent')
      await this.ensureConversation(t, t.me, nurse.id, b.id)
      await t.notify(nurse.id, 'new_request', 'New care request', `${services.map((x) => x.name_fr).join(' + ')} — ${amount} TND`, `/nurse/requests/${b.id}`)
      await t.audit('booking_created', 'bookings', b.id, { amount })
      return b
    },

    submit_offer: async (t, a) => {
      const b = await t.must('bookings', a.booking_id, 'Booking')
      const role = t.partyOf(b)
      if (role === 'admin') throw forbidden('Admins cannot negotiate')
      if (await this.expire(t, b)) throw bad('This request has expired', 'BOOKING_EXPIRED')
      if (!OPEN.includes(b.status)) throw bad('Negotiation is closed for this booking', 'NEGOTIATION_CLOSED')
      const est = await this.estimate(t, b)
      const amount = tnd(a.amount)
      if (!(amount >= est.min && amount <= est.max)) throw bad(`Offer must be between ${est.min} and ${est.max} TND`, 'PRICE_OUT_OF_RANGE')
      const s = await t.settings()
      await t.updateMany('booking_offers', { booking_id: b.id, status: 'active' }, { status: 'superseded' })
      let offer: Row
      try {
        offer = await t.insert('booking_offers', { booking_id: b.id, author_id: t.me, author_role: role, amount, note: str(a.note, 500), status: 'active' })
      } catch (e) {
        if (isDuplicateKey(e)) throw conflict('STATE_CHANGED', 'Another offer was just submitted. Refresh and try again.')
        throw e
      }
      try {
        await t.update('bookings', b.id, { status: 'negotiating', current_price: amount, expires_at: new Date(Date.now() + s.offer_expiry_minutes * 60000).toISOString() }, { status: { $in: OPEN } })
      } catch (e) {
        await t.update('booking_offers', offer.id, { status: 'rejected' }).catch(() => undefined) // compensation: booking was closed meanwhile
        throw e
      }
      if (b.status !== 'negotiating') await t.history(b.id, 'negotiating', `Counteroffer ${amount} TND`)
      await t.notify(t.other(b), 'new_offer', 'New price offer', `${await t.svcNames(b)} — ${amount} TND`, role === 'patient' ? `/nurse/requests/${b.id}` : `/patient/bookings/${b.id}`)
      return offer
    },

    accept_offer: async (t, a) => {
      const offer = await t.must('booking_offers', a.offer_id, 'Offer')
      const b = await t.must('bookings', offer.booking_id, 'Booking')
      const role = t.partyOf(b)
      if (role === 'admin') throw forbidden('Admins cannot accept offers')
      if (await this.expire(t, b)) throw bad('This request has expired', 'BOOKING_EXPIRED')
      if (offer.status !== 'active') throw conflict('OFFER_NOT_ACTIVE', 'This offer is no longer active')
      if (offer.author_id === t.me) throw forbidden('You cannot accept your own offer')
      if (!OPEN.includes(b.status)) throw bad('Booking is not open for negotiation', 'NEGOTIATION_CLOSED')
      // 1) claim the offer (concurrent accepts / counter-offers: only one request wins)
      const claimed = await this.db.update('booking_offers', offer.id, { status: 'accepted' }, { status: 'active' })
      if (!claimed) throw conflict('OFFER_NOT_ACTIVE', 'This offer is no longer active')
      // 2) reserve the nurse's time slot
      try {
        await this.reserve(b)
      } catch (e) {
        await this.db.update('booking_offers', offer.id, { status: 'active' }, { status: 'accepted' })
        throw e
      }
      // 3) confirm the booking
      try {
        await t.update('bookings', b.id, { status: 'confirmed', agreed_price: offer.amount, current_price: offer.amount }, { status: { $in: OPEN } })
      } catch (e) {
        await this.release(b.id)
        await this.db.update('booking_offers', offer.id, { status: 'rejected' }, { status: 'accepted' })
        throw e
      }
      t.changes.push({ table: 'booking_offers', type: 'UPDATE', row: claimed })
      // a counter-offer that slipped in during the race can no longer apply
      await t.updateMany('booking_offers', { booking_id: b.id, status: 'active' }, { status: 'superseded' })
      await t.history(b.id, 'confirmed', `Agreed price ${offer.amount} TND`)
      const name = await t.svcNames(b)
      await t.notify(t.other(b), 'booking_confirmed', 'Booking confirmed', `${name} — ${offer.amount} TND`, role === 'patient' ? `/nurse/missions/${b.id}` : `/patient/bookings/${b.id}`)
      await t.notify(t.me, 'booking_confirmed', 'Booking confirmed', `${name} — ${offer.amount} TND`, role === 'patient' ? `/patient/bookings/${b.id}` : `/nurse/missions/${b.id}`)
      await t.audit('offer_accepted', 'bookings', b.id, { amount: offer.amount })
      return true
    },

    reject_booking: async (t, a) => {
      const b = await t.must('bookings', a.booking_id, 'Booking')
      const role = t.partyOf(b)
      if (!OPEN.includes(b.status)) throw bad('Only open requests can be rejected')
      await t.update('bookings', b.id, { status: 'rejected' }, { status: { $in: OPEN } })
      await t.updateMany('booking_offers', { booking_id: b.id, status: 'active' }, { status: 'rejected' })
      await t.history(b.id, 'rejected', str(a.reason, 500))
      if (role !== 'admin') await t.notify(t.other(b), 'booking_rejected', 'Request declined', await t.svcNames(b), role === 'patient' ? `/nurse/requests/${b.id}` : `/patient/bookings/${b.id}`)
      return true
    },

    cancel_booking: async (t, a) => {
      const b = await t.must('bookings', a.booking_id, 'Booking')
      const role = t.partyOf(b)
      const allowed = role === 'nurse' ? ['pending', 'negotiating', 'confirmed'] : ['pending', 'negotiating', 'confirmed', 'on_the_way']
      if (role === 'admin') allowed.push('arrived', 'in_progress')
      if (!allowed.includes(b.status)) throw bad('This booking can no longer be cancelled')
      await t.update('bookings', b.id, { status: 'cancelled' }, { status: { $in: allowed } })
      await this.release(b.id)
      await t.updateMany('booking_offers', { booking_id: b.id, status: 'active' }, { status: 'rejected' })
      await t.history(b.id, 'cancelled', str(a.reason, 500))
      for (const u of [b.patient_id, b.nurse_id].filter((x) => x !== t.me))
        await t.notify(u, 'booking_cancelled', 'Booking cancelled', await t.svcNames(b), u === b.patient_id ? `/patient/bookings/${b.id}` : `/nurse/missions/${b.id}`)
      await t.audit('booking_cancelled', 'bookings', b.id, { by: role })
      return true
    },

    update_booking_status: async (t, a) => {
      const b = await t.must('bookings', a.booking_id, 'Booking')
      if (t.partyOf(b) !== 'nurse') throw forbidden('Only the assigned nurse can update the mission status')
      const next = TRANSITIONS[b.status]
      if (!next || next !== a.status) throw bad(`Invalid transition ${b.status} → ${a.status}`, 'INVALID_TRANSITION')
      await t.update('bookings', b.id, { status: next }, { status: b.status })
      await t.history(b.id, next)
      await t.notify(b.patient_id, `status_${next}`, 'Booking update', await t.svcNames(b), `/patient/bookings/${b.id}`)
      if (next === 'completed') for (const l of await this.db.find('nurse_locations', { booking_id: b.id })) await t.remove('nurse_locations', l.id)
      return true
    },

    update_nurse_location: async (t, a) => {
      const b = await t.must('bookings', a.booking_id, 'Booking')
      if (t.partyOf(b) !== 'nurse') throw forbidden()
      if (!b.location_consent) throw forbidden('Patient did not consent to location sharing')
      if (!['on_the_way', 'arrived'].includes(b.status)) throw bad('Location is shared only during the journey')
      const lat = Number(a.lat)
      const lng = Number(a.lng)
      if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) throw bad('Invalid coordinates')
      const loc = await this.db.findOne('nurse_locations', { booking_id: b.id })
      if (loc) await t.update('nurse_locations', loc.id, { lat, lng })
      else await t.insert('nurse_locations', { booking_id: b.id, nurse_id: b.nurse_id, lat, lng })
      return true
    },

    confirm_completion: async (t, a) => {
      const b = await t.must('bookings', a.booking_id, 'Booking')
      if (t.partyOf(b) !== 'patient') throw forbidden('Only the patient can confirm completion')
      if (b.status !== 'completed') throw bad('The nurse has not completed the intervention yet')
      await t.update('bookings', b.id, { patient_confirmed_at: now() }, { status: 'completed', patient_confirmed_at: null })
      await t.notify(b.nurse_id, 'completion_confirmed', 'Patient confirmed completion', await t.svcNames(b), `/nurse/missions/${b.id}`)
      return true
    },

    /** Simulated payment (PAYMENT_MODE=simulation): no real money moves. Amounts are computed in integer millimes. */
    pay_booking: async (t, a) => {
      const b = await t.must('bookings', a.booking_id, 'Booking')
      if (t.partyOf(b) !== 'patient') throw forbidden('Only the patient can pay')
      if (b.status !== 'completed' || !b.patient_confirmed_at) throw bad('Confirm completion before paying')
      if (!['cash', 'online'].includes(a.method)) throw bad('Invalid payment method')
      const s = await t.settings()
      const amountMillimes = Math.round(Number(b.agreed_price) * 1000)
      const commissionMillimes = Math.round(amountMillimes * Number(s.commission_rate))
      let pay: Row
      try {
        pay = await t.insert('payments', {
          booking_id: b.id, payer_id: b.patient_id, nurse_id: b.nurse_id, amount: amountMillimes / 1000, commission: commissionMillimes / 1000,
          method: a.method, status: 'paid', receipt_no: `RC-${Date.now().toString(36).toUpperCase()}-${uid().slice(0, 4).toUpperCase()}`, simulated: true,
        })
      } catch (e) {
        if (isDuplicateKey(e)) throw conflict('ALREADY_PAID', 'Already paid')
        throw e
      }
      await t.notify(b.nurse_id, 'payment_received', 'Payment received (simulated)', `${pay.amount} TND — ${a.method}`, `/nurse/missions/${b.id}`)
      await t.audit('payment_simulated', 'payments', pay.id, { amount: pay.amount, method: a.method })
      return pay
    },

    submit_review: async (t, a) => {
      const b = await t.must('bookings', a.booking_id, 'Booking')
      const role = t.partyOf(b)
      if (role === 'admin') throw forbidden()
      if (b.status !== 'completed') throw bad('You can rate only completed interventions')
      const rating = Number(a.rating)
      if (!(Number.isInteger(rating) && rating >= 1 && rating <= 5)) throw bad('Rating must be 1–5')
      const direction = role === 'patient' ? 'patient_to_nurse' : 'nurse_to_patient'
      const target = t.other(b)
      let r: Row
      try {
        r = await t.insert('reviews', { booking_id: b.id, author_id: t.me, target_id: target, direction, rating, criteria: a.criteria ?? {}, comment: str(a.comment, 1000) })
      } catch (e) {
        if (isDuplicateKey(e)) throw conflict('ALREADY_RATED', 'Already rated')
        throw e
      }
      if (direction === 'patient_to_nurse') {
        const [agg] = await this.db.col('reviews').aggregate([{ $match: { target_id: target, direction } }, { $group: { _id: null, avg: { $avg: '$rating' }, n: { $sum: 1 } } }]).toArray()
        await t.update('nurses', target, { rating_avg: Math.round((agg?.avg ?? rating) * 10) / 10, rating_count: agg?.n ?? 1 })
        await t.notify(target, 'new_review', 'New review', `${rating}/5`, '/nurse/profile')
      }
      return r
    },

    get_or_create_conversation: async (t, a) => {
      let patient_id = typeof a.patient_id === 'string' ? a.patient_id : undefined
      let nurse_id = typeof a.nurse_id === 'string' ? a.nurse_id : undefined
      if (t.role === 'patient') patient_id = t.me
      else if (t.role === 'nurse') nurse_id = t.me
      else throw forbidden()
      if (!patient_id || !nurse_id) throw bad('Missing participant')
      if (t.role === 'nurse' && !(await this.db.findOne('bookings', { nurse_id, patient_id }))) throw forbidden('Nurses can only message patients who contacted them')
      if (t.role === 'patient' && (await this.db.byId('profiles', nurse_id))?.role !== 'nurse') throw notFound('Nurse')
      return this.ensureConversation(t, patient_id, nurse_id, typeof a.booking_id === 'string' ? a.booking_id : null)
    },

    /** Messages are only sent on an explicit user action; AI suggestions arrive here only after the sender confirmed them (ai_assisted flag). */
    send_message: async (t, a) => {
      const c = await t.must('conversations', a.conversation_id, 'Conversation')
      if (c.patient_id !== t.me && c.nurse_id !== t.me) throw forbidden('Not a participant')
      const body = str(a.body, 4000)
      if (!body.trim() && !a.attachment) throw bad('Empty message')
      const kind = MESSAGE_KINDS.includes(a.kind) ? a.kind : 'text'
      const m = await t.insert('messages', { conversation_id: c.id, sender_id: t.me, kind, body, attachment: a.attachment ?? null, ai_assisted: !!a.ai_assisted, read_at: null })
      await t.update('conversations', c.id, { last_message_at: m.created_at })
      const other = c.patient_id === t.me ? c.nurse_id : c.patient_id
      await t.notify(other, 'new_message', t.user!.profile.full_name, body ? body.slice(0, 80) : `[${kind}]`, `/${other === c.patient_id ? 'patient' : 'nurse'}/messages/${c.id}`)
      return m
    },

    mark_read: async (t, a) => {
      const c = await t.must('conversations', a.conversation_id, 'Conversation')
      if (c.patient_id !== t.me && c.nurse_id !== t.me) throw forbidden('Not a participant')
      await t.updateMany('messages', { conversation_id: c.id, sender_id: { $ne: t.me }, read_at: null }, { read_at: now() })
      return true
    },

    submit_report: async (t, a) => {
      const description = str(a.description, 4000)
      if (!a.category || description.trim().length < 10) throw bad('Please choose a category and describe the problem (10+ characters)')
      if (a.booking_id) {
        const b = await t.must('bookings', a.booking_id, 'Booking')
        if (b.patient_id !== t.me && b.nurse_id !== t.me) throw forbidden('Not your booking')
      }
      const category = str(a.category, 40)
      const r = await t.insert('reports', {
        reporter_id: t.me, reporter_role: t.role, booking_id: a.booking_id ?? null, conversation_id: a.conversation_id ?? null,
        target_user_id: a.target_user_id ?? null, category, description, attachments: a.attachments ?? [],
        status: 'submitted', priority: category === 'safety' ? 'high' : 'medium', responses: [],
      })
      await t.notifyAdmins('new_report', 'New report', category, '/admin/reports')
      return r
    },

    respond_report: async (t, a) => {
      const r = await t.must('reports', a.report_id, 'Report')
      if (t.role !== 'admin' && r.reporter_id !== t.me) throw forbidden()
      const body = str(a.body, 2000)
      if (!body.trim()) throw bad('Empty response')
      const responses = [...(r.responses ?? []), { author_id: t.me, author_role: t.role, body, created_at: now() }]
      await t.update('reports', r.id, { responses, status: t.role === 'admin' && r.status === 'submitted' ? 'under_review' : r.status })
      if (t.role === 'admin') await t.notify(r.reporter_id, 'report_update', 'Report update', body.slice(0, 80), `/${r.reporter_role}/reports`)
      return true
    },

    admin_update_report: async (t, a) => {
      t.adminOnly()
      const r = await t.must('reports', a.report_id, 'Report')
      const patch: Row = {}
      if (['submitted', 'under_review', 'resolved', 'closed'].includes(a.status)) patch.status = a.status
      if (['low', 'medium', 'high', 'urgent'].includes(a.priority)) patch.priority = a.priority
      await t.update('reports', r.id, patch)
      await t.notify(r.reporter_id, 'report_update', 'Report status', patch.status ?? r.status, `/${r.reporter_role}/reports`)
      await t.audit('report_updated', 'reports', r.id, patch)
      return true
    },

    admin_verify_nurse: async (t, a) => {
      t.adminOnly()
      const status = a.decision === 'verified' ? 'verified' : 'rejected'
      const note = a.note ? str(a.note, 1000) : null
      await t.must('nurses', a.nurse_id, 'Nurse')
      await t.update('nurses', a.nurse_id, { verification_status: status, verification_note: note })
      await t.updateMany('nurse_documents', { nurse_id: a.nurse_id }, { status: status === 'verified' ? 'approved' : 'rejected' })
      await t.notify(a.nurse_id, `verification_${status}`, 'Verification', note ?? '', '/nurse/profile')
      await t.audit('nurse_verification', 'nurses', a.nurse_id, { status, note })
      return true
    },

    admin_set_account_status: async (t, a) => {
      t.adminOnly()
      if (a.user_id === t.me) throw bad('You cannot suspend yourself')
      if (!['active', 'suspended'].includes(a.status)) throw bad('Invalid status')
      await t.must('profiles', a.user_id, 'User')
      await t.update('profiles', a.user_id, { account_status: a.status })
      if (a.status === 'suspended') {
        if (await this.db.byId('nurses', a.user_id)) await t.update('nurses', a.user_id, { is_online: false })
        await this.db.col(INTERNAL.refreshTokens).deleteMany({ user_id: a.user_id }) // end the user's sessions
      }
      await t.audit('account_status', 'profiles', a.user_id, { status: a.status })
      return true
    },

    admin_update_settings: async (t, a) => {
      t.adminOnly()
      const allowed = ['commission_rate', 'travel_fee_per_km', 'free_travel_km', 'offer_expiry_minutes', 'min_offer_ratio', 'max_offer_ratio', 'ai_confidence_threshold', 'ai_model_version', 'matching_weights']
      const patch = Object.fromEntries(Object.entries((a.patch ?? {}) as Row).filter(([k]) => allowed.includes(k)))
      if ('commission_rate' in patch && !(patch.commission_rate >= 0 && patch.commission_rate <= 0.5)) throw bad('Commission must be between 0 and 50%')
      const s = await this.db.findOne('app_settings', {})
      if (s) await t.update('app_settings', s.id, patch)
      else await t.insert('app_settings', { ...DEFAULT_SETTINGS, ...patch })
      await t.audit('settings_updated', 'app_settings', 'global', patch)
      return true
    },

    admin_upsert_service: async (t, a) => {
      t.adminOnly()
      const s = (a.service ?? {}) as Row
      const fields = ['slug', 'name_fr', 'name_en', 'name_ar', 'icon', 'avg_price', 'min_price', 'max_price', 'duration_min', 'requires_prescription', 'active', 'sort_order']
      const row = Object.fromEntries(Object.entries(s).filter(([k]) => fields.includes(k)))
      for (const k of ['avg_price', 'min_price', 'max_price']) if (k in row) row[k] = tnd(row[k])
      if (!(row.min_price > 0 && row.min_price <= row.avg_price && row.avg_price <= row.max_price)) throw bad('Prices must satisfy 0 < min ≤ avg ≤ max')
      const r = s.id && (await this.db.byId('services', s.id)) ? await t.update('services', s.id, row) : await t.insert('services', row)
      await t.audit('service_upserted', 'services', r.id, { avg_price: row.avg_price })
      return r
    },

    expire_stale_bookings: async (t) => {
      await this.expire(t)
      return true
    },
  }
}
