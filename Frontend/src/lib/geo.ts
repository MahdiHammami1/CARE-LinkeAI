export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number) {
  const R = 6371
  const dLat = ((bLat - aLat) * Math.PI) / 180
  const dLng = ((bLng - aLng) * Math.PI) / 180
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(s))
}

/** Urban ETA estimate: ~25 km/h average in Greater Tunis + 5 min preparation */
export function etaMinutes(km: number) {
  return Math.max(5, Math.round((km / 25) * 60 + 5))
}

export const DEFAULT_CENTER: [number, number] = [36.8065, 10.1815] // Tunis

export const CITIES: Record<string, [number, number]> = {
  Tunis: [36.8065, 10.1815],
  Ariana: [36.8625, 10.1956],
  'Ben Arous': [36.7531, 10.2189],
  'La Manouba': [36.8101, 10.0956],
}

export function getBrowserLocation(): Promise<[number, number] | null> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) return resolve(null)
    navigator.geolocation.getCurrentPosition(
      (p) => resolve([p.coords.latitude, p.coords.longitude]),
      () => resolve(null),
      { timeout: 6000, maximumAge: 60000 },
    )
  })
}

export function interpolate(from: [number, number], to: [number, number], t: number): [number, number] {
  return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]
}
