import type { AppSettings, Nurse, Service } from './types'

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'global',
  commission_rate: 0.1,
  travel_fee_per_km: 0.5,
  free_travel_km: 5,
  offer_expiry_minutes: 60,
  min_offer_ratio: 0.7,
  max_offer_ratio: 2,
  ai_confidence_threshold: 0.7,
  ai_model_version: 'demo-0.1 (no model connected)',
  matching_weights: { distance: 0.2, rating: 0.2, price: 0.1, accessibility: 0.2, communication: 0.15, continuity: 0.1, experience: 0.05 },
}

export interface PriceEstimate {
  base: number
  travel: number
  total: number
  min: number
  max: number
}

/**
 * Indicative price. Deliberately does NOT depend on urgency, demand,
 * disability or accessibility requirements (no surge pricing, no inclusion surcharge).
 */
export function estimatePrice(service: Service, nurse: Pick<Nurse, 'prices'> | null, distKm: number, s: AppSettings): PriceEstimate {
  return estimateBooking([service], nurse, distKm, s)
}

/** Several cares in one visit: care prices add up, the travel fee is counted once. Same rule as the server. */
export function estimateBooking(services: Service[], nurse: Pick<Nurse, 'prices'> | null, distKm: number, s: AppSettings): PriceEstimate {
  const sum = (f: (sv: Service) => number) => services.reduce((a, sv) => a + f(sv), 0)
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

export const formatTND = (n: number | null | undefined, lang = 'fr') =>
  n == null ? '—' : `${new Intl.NumberFormat(lang === 'ar' ? 'ar-TN' : lang === 'en' ? 'en-GB' : 'fr-TN', { maximumFractionDigits: 3 }).format(n)} ${lang === 'ar' ? 'د.ت' : 'TND'}`
