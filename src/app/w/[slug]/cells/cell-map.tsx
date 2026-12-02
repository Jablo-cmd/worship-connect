'use client'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef } from 'react'

/** A point on the map. `href` is optional (a head office cannot open another church's cell page); `church` is shown in network maps. */
export type MapCell = {
  name: string; area: string | null; status: string; approx_lat: number | null; approx_lng: number | null; member_count: number
  last_met_on: string | null; needs_attention: boolean; leaders?: string | null; church?: string; href?: string
}

const COLOR: Record<string, string> = { active: '#15803d', attention: '#d97706', inactive: '#64748b' }
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

/** Approximate cell locations (two decimals, about 1 km). Popups are built with DOM text nodes, never HTML strings, because
 *  cell names and areas are typed by users. */
export function CellMap({ cells }: { cells: MapCell[] }) {
  const el = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let map: import('leaflet').Map | undefined
    let cancelled = false
    ;(async () => {
      const L = (await import('leaflet')).default
      if (cancelled || !el.current) return
      const pts = cells.filter((c) => c.approx_lat !== null && c.approx_lng !== null && c.status !== 'closed')
      map = L.map(el.current, { scrollWheelZoom: false }).setView([0, 0], 2)
      L.tileLayer(TILES, { attribution: ATTRIBUTION, maxZoom: 17 }).addTo(map)
      const bounds: [number, number][] = []
      for (const c of pts) {
        const ll: [number, number] = [Number(c.approx_lat), Number(c.approx_lng)]
        bounds.push(ll)
        const kind = c.status === 'inactive' ? 'inactive' : c.needs_attention ? 'attention' : 'active'
        const box = document.createElement('div')
        const title = document.createElement('strong'); title.textContent = c.name; box.append(title)
        const line = (t: string) => { const p = document.createElement('div'); p.textContent = t; box.append(p) }
        if (c.church) line(c.church)
        if (c.area) line(c.area)
        line(`${c.member_count} ${c.member_count === 1 ? 'member' : 'members'}${c.leaders ? ` · ${c.leaders}` : ''}`)
        line(c.last_met_on ? `Last met ${c.last_met_on}` : 'No meeting reported yet')
        if (c.needs_attention) line('Needs attention')
        if (c.href) { const a = document.createElement('a'); a.href = c.href; a.textContent = 'Open'; box.append(a) }
        L.circleMarker(ll, { radius: 9, color: '#ffffff', weight: 2, fillColor: COLOR[kind], fillOpacity: 0.95 }).bindPopup(box).addTo(map)
      }
      if (bounds.length === 1) map.setView(bounds[0], 12)
      else if (bounds.length > 1) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 13 })
    })()
    return () => { cancelled = true; map?.remove() }
  }, [cells])
  const placed = cells.filter((c) => c.approx_lat !== null && c.status !== 'closed').length
  return (
    <div className="space-y-2">
      <div ref={el} role="img" aria-label={`Map of ${placed} home cells`} className="h-80 w-full rounded-xl border border-slate-200" />
      <p className="flex flex-wrap gap-3 text-xs text-slate-600">
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-full" style={{ background: COLOR.active }} />Active</span>
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-full" style={{ background: COLOR.attention }} />Active, needs attention</span>
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-full" style={{ background: COLOR.inactive }} />Inactive</span>
        <span>{placed} of {cells.filter((c) => c.status !== 'closed').length} cells have a location. Locations are approximate (about 1 km) on purpose.</span>
      </p>
    </div>
  )
}
