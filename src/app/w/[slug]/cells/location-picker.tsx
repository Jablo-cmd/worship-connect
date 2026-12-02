'use client'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef, useState } from 'react'

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'

/** Click the map to set an APPROXIMATE location. Values are rounded to two decimals here and again by the database column, so a
 *  home address can never be stored precisely. Writes hidden `approx_lat` / `approx_lng` fields. */
export function LocationPicker({ center }: { center?: [number, number] }) {
  const el = useRef<HTMLDivElement>(null)
  const [pt, setPt] = useState<[number, number] | null>(null)
  const markerRef = useRef<import('leaflet').CircleMarker | null>(null)
  const mapRef = useRef<import('leaflet').Map | null>(null)
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const L = (await import('leaflet')).default
      if (cancelled || !el.current) return
      const map = L.map(el.current, { scrollWheelZoom: false }).setView(center ?? [0, 0], center ? 10 : 2)
      mapRef.current = map
      L.tileLayer(TILES, { attribution: '&copy; OpenStreetMap contributors', maxZoom: 17 }).addTo(map)
      map.on('click', (e) => {
        const p: [number, number] = [Math.round(e.latlng.lat * 100) / 100, Math.round(e.latlng.lng * 100) / 100]
        setPt(p)
        markerRef.current?.remove()
        markerRef.current = L.circleMarker(p, { radius: 9, color: '#fff', weight: 2, fillColor: '#4338ca', fillOpacity: 0.95 }).addTo(map)
      })
    })()
    return () => { cancelled = true; mapRef.current?.remove(); mapRef.current = null }
  }, [center])
  return (
    <div className="space-y-1">
      <div ref={el} className="h-56 w-full rounded-lg border border-slate-200" role="application" aria-label="Map: click to set the approximate location" />
      <input type="hidden" name="approx_lat" value={pt ? pt[0] : ''} />
      <input type="hidden" name="approx_lng" value={pt ? pt[1] : ''} />
      <p className="text-xs text-slate-600">
        {pt ? `Approximate location set (${pt[0]}, ${pt[1]}).` : 'Optional: click the map near where the cell meets. Never mark an exact home.'}
        {pt && <button type="button" className="ml-2 text-indigo-700 underline" onClick={() => { setPt(null); markerRef.current?.remove(); markerRef.current = null }}>Clear</button>}
      </p>
    </div>
  )
}
