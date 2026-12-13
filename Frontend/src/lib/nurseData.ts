import { backend } from './backend'
import { getA11yPrefs, getServices } from './api'
import { distanceKm } from './geo'
import type { AccessibilityPreferences, Booking, BookingOffer, Profile } from './types'

export interface NurseBookingItem {
  booking: Booking
  patient: Profile | null
  prefs: AccessibilityPreferences | null
  activeOffer: BookingOffer | null
  distance: number | null
}

export async function getNurseWorkload(nurseId: string) {
  await backend.rpc('expire_stale_bookings', {}).catch(() => {})
  const [bookings, nurse, services, payments] = await Promise.all([
    backend.select('bookings', { eq: { nurse_id: nurseId }, order: { column: 'scheduled_at' } }),
    backend.get('nurses', nurseId),
    getServices(true),
    backend.select('payments', { eq: { nurse_id: nurseId } }),
  ])
  const patientIds = [...new Set(bookings.map((b) => b.patient_id))]
  const [patients, offers] = await Promise.all([
    patientIds.length ? backend.select('profiles', { in: { id: patientIds } }) : Promise.resolve([]),
    bookings.length ? backend.select('booking_offers', { in: { booking_id: bookings.filter((b) => b.status === 'pending' || b.status === 'negotiating').map((b) => b.id) } }) : Promise.resolve([]),
  ])
  const prefsCache = new Map<string, AccessibilityPreferences | null>()
  const items: NurseBookingItem[] = []
  for (const b of bookings) {
    if (!prefsCache.has(b.patient_id)) {
      const p = await getA11yPrefs(b.patient_id).catch(() => null)
      prefsCache.set(b.patient_id, p && p.share_with_nurse ? p : null)
    }
    items.push({
      booking: b,
      patient: patients.find((p) => p.id === b.patient_id) ?? null,
      prefs: prefsCache.get(b.patient_id) ?? null,
      activeOffer: offers.find((o) => o.booking_id === b.id && o.status === 'active') ?? null,
      distance: nurse ? distanceKm(nurse.base_lat, nurse.base_lng, b.lat, b.lng) : null,
    })
  }
  return { items, services, payments }
}
