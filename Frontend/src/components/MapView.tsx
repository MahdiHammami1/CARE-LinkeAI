import { useEffect } from 'react'
import { MapContainer, Marker, Polyline, Popup, TileLayer, Circle, useMap } from 'react-leaflet'
import L from 'leaflet'
import { DEFAULT_CENTER } from '../lib/geo'

export interface MapMarker {
  id: string
  pos: [number, number]
  kind: 'nurse' | 'patient' | 'me' | 'nurse-live'
  label?: string
  initials?: string
  onClick?: () => void
  popup?: React.ReactNode
}

function icon(m: MapMarker) {
  const base = 'display:grid;place-items:center;border-radius:9999px;color:white;font-weight:700;font-family:inherit;box-shadow:0 4px 12px rgba(0,0,0,.25);border:3px solid white;'
  const html =
    m.kind === 'me' || m.kind === 'patient'
      ? `<div style="${base}width:22px;height:22px;background:#1e2a44"></div>`
      : m.kind === 'nurse-live'
        ? `<div style="${base}width:44px;height:44px;background:#0d9488;font-size:20px;animation:pop-in .3s">🚗</div>`
        : `<div style="${base}width:38px;height:38px;background:#0d9488;font-size:13px">${m.initials ?? '+'}</div>`
  const size = m.kind === 'nurse-live' ? 44 : m.kind === 'nurse' ? 38 : 22
  return L.divIcon({ html, className: '', iconSize: [size, size], iconAnchor: [size / 2, size / 2] })
}

function Fit({ points }: { points: [number, number][] }) {
  const map = useMap()
  const key = points.map((p) => p.join(',')).join('|')
  useEffect(() => {
    if (points.length === 1) map.setView(points[0], 14)
    else if (points.length > 1) map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 15 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return null
}

export function MapView({ markers, height = 260, route, radiusKm, center, fit = true, label }: { markers: MapMarker[]; height?: number | string; route?: [number, number][]; radiusKm?: number; center?: [number, number]; fit?: boolean; label: string }) {
  const c = center ?? markers[0]?.pos ?? DEFAULT_CENTER
  return (
    <div role="region" aria-label={label} className="overflow-hidden rounded-3xl ring-1 ring-slate-200 dark:ring-white/10" style={{ height }}>
      <MapContainer center={c} zoom={12} scrollWheelZoom={false} style={{ height: '100%', width: '100%' }} attributionControl>
        <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        {radiusKm && center && <Circle center={center} radius={radiusKm * 1000} pathOptions={{ color: '#0d9488', weight: 1, fillOpacity: 0.06 }} />}
        {route && <Polyline positions={route} pathOptions={{ color: '#0d9488', weight: 4, dashArray: '8 8' }} />}
        {markers.map((m) => (
          <Marker key={m.id} position={m.pos} icon={icon(m)} title={m.label} eventHandlers={m.onClick ? { click: m.onClick } : undefined}>
            {m.popup && <Popup>{m.popup}</Popup>}
          </Marker>
        ))}
        {fit && <Fit points={markers.map((m) => m.pos)} />}
      </MapContainer>
    </div>
  )
}
