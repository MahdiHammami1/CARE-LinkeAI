/** Collections exposed to the frontend (same names as Frontend/src/lib/types.ts TableMap). */
export const TABLES = [
  'profiles', 'patients', 'nurses', 'nurse_documents', 'nurse_specialties', 'nurse_availability', 'services',
  'accessibility_preferences', 'bookings', 'booking_offers', 'booking_status_history', 'nurse_locations',
  'conversations', 'messages', 'payments', 'reviews', 'reports', 'notifications', 'sign_language_vocabulary',
  'ai_interactions', 'audit_logs', 'app_settings',
] as const
export type Table = (typeof TABLES)[number]
export const isTable = (t: string): t is Table => (TABLES as readonly string[]).includes(t)

/** Internal collections, never exposed through the data API. */
export const INTERNAL = { users: 'users', refreshTokens: 'refresh_tokens', reservations: 'nurse_reservations', uploads: 'uploads' } as const

/**
 * Money is stored as integer millimes (1 TND = 1000 millimes) and exposed in TND, the unit the frontend uses.
 * `nurses.prices` is a map service_id -> price.
 */
export const MONEY_FIELDS: Partial<Record<Table, string[]>> = {
  services: ['avg_price', 'min_price', 'max_price'],
  bookings: ['estimated_price', 'current_price', 'agreed_price'],
  booking_offers: ['amount'],
  payments: ['amount', 'commission'],
  app_settings: ['travel_fee_per_km'],
}
export const MONEY_MAPS: Partial<Record<Table, string[]>> = { nurses: ['prices'] }

/** accessibility_preferences is keyed by user_id in the frontend (get/update by user id). */
export const KEY_FIELD: Partial<Record<Table, string>> = { accessibility_preferences: 'user_id' }

/** Tables carrying an updated_at timestamp. */
export const HAS_UPDATED_AT = new Set<Table>(['bookings', 'reports', 'accessibility_preferences', 'nurse_locations'])
