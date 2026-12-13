import { useCallback, useEffect, useRef, useState } from 'react'
import { backend } from './backend'
import type {
  AccessibilityPreferences, AppSettings, Booking, NurseAvailability, NurseView, Profile, Service, SignVocabulary, TableName,
} from './types'
import { distanceKm, etaMinutes } from './geo'
import { DEFAULT_SETTINGS } from './pricing'

/** Fetch + auto-refresh when any of `tables` changes (Supabase Realtime or demo BroadcastChannel). */
export function useLive<T>(fetcher: () => Promise<T>, deps: unknown[], tables: TableName[]) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const ref = useRef(fetcher)
  ref.current = fetcher
  const seq = useRef(0)
  const hasData = useRef(false)
  const run = useCallback(async (silent = false) => {
    const n = ++seq.current
    if (!silent) setLoading(true)
    try {
      const d = await ref.current()
      if (n === seq.current) {
        setData(d)
        hasData.current = true
        setError(null)
      }
    } catch (e) {
      // a failed background refresh (e.g. a brief rate limit) keeps the data already on screen
      if (n === seq.current && !(silent && hasData.current)) setError((e as Error).message)
    } finally {
      if (n === seq.current) setLoading(false)
    }
  }, [])
  useEffect(() => {
    run()
    let timer: ReturnType<typeof setTimeout> | undefined
    const unsub = backend.subscribe(tables, () => {
      clearTimeout(timer)
      timer = setTimeout(() => run(true), 80)
    })
    return () => {
      unsub()
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return { data, loading, error, reload: () => run(true), setData }
}

export async function getSettings(): Promise<AppSettings> {
  const rows = await backend.select('app_settings')
  return rows[0] ? { ...DEFAULT_SETTINGS, ...rows[0] } : DEFAULT_SETTINGS
}

export async function getServices(all = false): Promise<Service[]> {
  const rows = await backend.select('services', { order: { column: 'sort_order' } })
  return all ? rows : rows.filter((s) => s.active)
}

export function isAvailableAt(av: NurseAvailability[], d: Date) {
  const wd = d.getDay()
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return av.some((a) => a.weekday === wd && a.start_time <= hm && hm <= a.end_time)
}

export async function getNurseViews(origin: [number, number] | null, opts: { includeUnverified?: boolean } = {}): Promise<NurseView[]> {
  const [profiles, nurses, specs, avail] = await Promise.all([
    backend.select('profiles', { eq: { role: 'nurse' } }),
    backend.select('nurses'),
    backend.select('nurse_specialties'),
    backend.select('nurse_availability'),
  ])
  const pm = new Map(profiles.map((p) => [p.id, p]))
  const now = new Date()
  return nurses
    .filter((n) => pm.has(n.id) && (opts.includeUnverified || (n.verification_status === 'verified' && pm.get(n.id)!.account_status === 'active')))
    .map((n) => {
      const availability = avail.filter((a) => a.nurse_id === n.id)
      const d = origin ? distanceKm(origin[0], origin[1], n.base_lat, n.base_lng) : undefined
      return {
        profile: pm.get(n.id)!,
        nurse: n,
        specialties: specs.filter((s) => s.nurse_id === n.id).map((s) => s.service_id),
        availability,
        distanceKm: d,
        etaMin: d != null ? etaMinutes(d) : undefined,
        availableNow: n.is_online && isAvailableAt(availability, now),
      }
    })
}

export async function getNurseView(id: string, origin: [number, number] | null): Promise<NurseView | null> {
  const all = await getNurseViews(origin, { includeUnverified: true })
  return all.find((n) => n.nurse.id === id) ?? null
}

export async function getA11yPrefs(userId: string): Promise<AccessibilityPreferences | null> {
  const rows = await backend.select('accessibility_preferences', { eq: { user_id: userId } })
  return rows[0] ?? null
}

export async function saveA11yPrefs(userId: string, patch: Partial<AccessibilityPreferences>) {
  return backend.upsert('accessibility_preferences', { user_id: userId, ...patch, updated_at: new Date().toISOString() }, 'user_id')
}

export async function getMyBookings(userId: string, role: 'patient' | 'nurse') {
  await backend.rpc('expire_stale_bookings', {}).catch(() => {})
  const rows = await backend.select('bookings', { eq: role === 'patient' ? { patient_id: userId } : { nurse_id: userId }, order: { column: 'created_at', ascending: false } })
  const ids = [...new Set(rows.map((b) => (role === 'patient' ? b.nurse_id : b.patient_id)))]
  const profiles = ids.length ? await backend.select('profiles', { in: { id: ids } }) : []
  const pm = new Map(profiles.map((p) => [p.id, p]))
  return rows.map((b) => ({ booking: b, other: pm.get(role === 'patient' ? b.nurse_id : b.patient_id) ?? null }))
}

/** Cares of a booking (multi-select), falling back to the single service_id of older bookings. */
export const bookingServiceIds = (b: Pick<Booking, 'service_id' | 'service_ids'>) => (b.service_ids?.length ? b.service_ids : [b.service_id])

/** "Injection + Pansement" — display label of a booking's cares. */
export function bookingServiceLabel(b: Pick<Booking, 'service_id' | 'service_ids'>, services: Service[], svc: (s: Service | undefined) => string) {
  return bookingServiceIds(b).map((id) => svc(services.find((s) => s.id === id))).join(' + ')
}

export async function getBookingDetail(id: string) {
  const booking = await backend.get('bookings', id)
  if (!booking) return null
  const [offers, history, patientProfile, nurseProfile, nurse, patient, payments, reviews, locations, convs, prefs, service] = await Promise.all([
    backend.select('booking_offers', { eq: { booking_id: id }, order: { column: 'created_at' } }),
    backend.select('booking_status_history', { eq: { booking_id: id }, order: { column: 'created_at' } }),
    backend.get('profiles', booking.patient_id),
    backend.get('profiles', booking.nurse_id),
    backend.get('nurses', booking.nurse_id),
    backend.get('patients', booking.patient_id),
    backend.select('payments', { eq: { booking_id: id } }),
    backend.select('reviews', { eq: { booking_id: id } }),
    backend.select('nurse_locations', { eq: { booking_id: id } }),
    backend.select('conversations', { eq: { patient_id: booking.patient_id, nurse_id: booking.nurse_id } }),
    getA11yPrefs(booking.patient_id).catch(() => null),
    backend.get('services', booking.service_id),
  ])
  const ids = bookingServiceIds(booking)
  const services = ids.length > 1 ? await backend.select('services', { in: { id: ids } }) : service ? [service] : []
  return {
    booking, offers, history, patientProfile, nurseProfile, nurse, patient, service, services,
    payment: payments.find((p) => p.status === 'paid') ?? null,
    reviews, location: locations[0] ?? null, conversation: convs[0] ?? null,
    patientPrefs: prefs && prefs.share_with_nurse ? prefs : null,
  }
}
export type BookingDetail = NonNullable<Awaited<ReturnType<typeof getBookingDetail>>>

export async function getConversations(userId: string, role: 'patient' | 'nurse') {
  const convs = await backend.select('conversations', { eq: role === 'patient' ? { patient_id: userId } : { nurse_id: userId }, order: { column: 'last_message_at', ascending: false } })
  if (!convs.length) return []
  const others = await backend.select('profiles', { in: { id: convs.map((c) => (role === 'patient' ? c.nurse_id : c.patient_id)) } })
  const msgs = await backend.select('messages', { in: { conversation_id: convs.map((c) => c.id) }, order: { column: 'created_at', ascending: false } })
  return convs.map((c) => {
    const m = msgs.filter((x) => x.conversation_id === c.id)
    return {
      conversation: c,
      other: others.find((o) => o.id === (role === 'patient' ? c.nurse_id : c.patient_id)) ?? null,
      last: m[0] ?? null,
      unread: m.filter((x) => x.sender_id !== userId && !x.read_at).length,
    }
  })
}

export async function getVocabulary(): Promise<SignVocabulary[]> {
  return backend.select('sign_language_vocabulary', { order: { column: 'key' } })
}

export async function logAi(userId: string, kind: 'sign_to_text' | 'speech_to_sign' | 'transcribe', demo: boolean, confidence: number | null, success: boolean) {
  // anonymized usage statistics only — no media, no text content
  try {
    await backend.insert('ai_interactions', { user_id: userId, kind, demo_mode: demo, confidence, success })
  } catch {
    /* non-blocking */
  }
}

export function profileName(p: Profile | null | undefined) {
  return p?.full_name ?? '—'
}

export function canSeeLiveLocation(b: Booking) {
  return b.location_consent && (b.status === 'on_the_way' || b.status === 'arrived')
}
