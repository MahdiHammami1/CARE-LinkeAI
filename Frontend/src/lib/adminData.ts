import { backend } from './backend'
import { getServices } from './api'

export async function loadAdminData() {
  await backend.rpc('expire_stale_bookings', {}).catch(() => {})
  const [profiles, patients, nurses, bookings, payments, reports, prefs, ai, services, reviews, history] = await Promise.all([
    backend.select('profiles'),
    backend.select('patients'),
    backend.select('nurses'),
    backend.select('bookings', { order: { column: 'created_at', ascending: false } }),
    backend.select('payments', { order: { column: 'created_at', ascending: false } }),
    backend.select('reports', { order: { column: 'created_at', ascending: false } }),
    backend.select('accessibility_preferences'),
    backend.select('ai_interactions'),
    getServices(true),
    backend.select('reviews'),
    backend.select('booking_status_history'),
  ])
  return { profiles, patients, nurses, bookings, payments, reports, prefs, ai, services, reviews, history }
}
export type AdminData = Awaited<ReturnType<typeof loadAdminData>>
export const ADMIN_TABLES = ['profiles', 'nurses', 'bookings', 'payments', 'reports', 'accessibility_preferences', 'services', 'reviews'] as const

export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)
