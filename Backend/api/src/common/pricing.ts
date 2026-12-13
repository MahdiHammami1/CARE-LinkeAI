/**
 * Same rules as Frontend/src/lib/pricing.ts and geo.ts, enforced server-side.
 * The indicative price never depends on urgency, disability or accessibility requirements.
 */
import type { Row } from '../db/db.service'

export const DEFAULT_SETTINGS = {
  id: 'global',
  commission_rate: 0.1,
  travel_fee_per_km: 0.5,
  free_travel_km: 5,
  offer_expiry_minutes: 60,
  min_offer_ratio: 0.7,
  max_offer_ratio: 2,
  ai_confidence_threshold: 0.7,
  ai_model_version: 'not connected',
  matching_weights: { distance: 0.2, rating: 0.2, price: 0.1, accessibility: 0.2, communication: 0.15, continuity: 0.1, experience: 0.05 },
}

export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number) {
  const R = 6371
  const dLat = ((bLat - aLat) * Math.PI) / 180
  const dLng = ((bLng - aLng) * Math.PI) / 180
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(s))
}

/** Approximate urban ETA (~25 km/h in Greater Tunis + 5 min). Not live traffic. */
export const etaMinutes = (km: number) => Math.max(5, Math.round((km / 25) * 60 + 5))

export function estimatePrice(service: Row, nurse: Row | null, distKm: number, s: Row) {
  return estimateBooking([service], nurse, distKm, s)
}

/** Several cares in one visit: care prices add up, the travel fee is counted once (same rule as the frontend). */
export function estimateBooking(services: Row[], nurse: Row | null, distKm: number, s: Row) {
  const sum = (f: (sv: Row) => number) => services.reduce((a, sv) => a + f(sv), 0)
  const base = sum((sv) => nurse?.prices?.[sv.id] ?? sv.avg_price)
  const travel = Math.round(Math.max(0, distKm - s.free_travel_km) * s.travel_fee_per_km)
  const total = Math.round(base + travel)
  return {
    base,
    travel,
    total,
    min: Math.max(sum((sv) => sv.min_price), Math.floor(total * s.min_offer_ratio)),
    max: Math.max(sum((sv) => sv.max_price), Math.ceil(total * s.max_offer_ratio)),
  }
}
