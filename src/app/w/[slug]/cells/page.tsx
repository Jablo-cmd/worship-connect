import Link from 'next/link'
import { CHURCH_FEATURES } from '@/lib/features'
import { notFound } from 'next/navigation'
import { redirect } from 'next/navigation'
import { getWorkspace } from '@/lib/workspace'
import { meetingLabel, type Access, type CellRow, type Summary, type TrendRow } from '@/lib/cells'
import { CellMap, type MapCell } from './cell-map'
import { NewCellForm } from './new-cell-form'
import { TrendCharts } from './trend-chart'

const STATUSES = [['active', 'Active'], ['attention', 'Needs attention'], ['inactive', 'Inactive'], ['closed', 'Closed'], ['all', 'All']] as const
const tile = 'rounded-xl bg-white p-4 shadow'

/** Home cells. Pastors, admins and owners (cells.view) get the church-wide picture: counts, map, growth, every cell.
 *  Everyone else is sent to their own cell, or told they are not in one. The database decides who gets any rows at all. */
export default async function CellsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ status?: string }> }) {
  if (!CHURCH_FEATURES) notFound()
  const { slug } = await params
  const { status = 'active' } = await searchParams
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const access = ((await supabase.rpc('my_cell_access', { p_org: org })).data as Access[] | null)?.[0]
  if (!access?.can_view) {
    if (access?.my_cell_id) redirect(`/w/${slug}/cells/${access.my_cell_id}`)
    return (
      <section className="space-y-2">
        <h1 className="text-xl font-semibold">Home cells</h1>
        <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">You are not in a home cell yet. Ask your pastor or a cell leader to add you to one.</p>
      </section>
    )
  }
  const [ov, sm, tr] = await Promise.all([
    supabase.rpc('home_cell_overview', { p_org: org }), supabase.rpc('home_cell_summary', { p_org: org }), supabase.rpc('home_cell_trend', { p_org: org, p_months: 12 }),
  ])
  const cells = ((ov.data ?? []) as CellRow[]).map((c) => ({ ...c, approx_lat: c.approx_lat === null ? null : Number(c.approx_lat), approx_lng: c.approx_lng === null ? null : Number(c.approx_lng) }))
  const s = (sm.data as Summary[] | null)?.[0]
  const trend = (tr.data ?? []) as TrendRow[]
  const shown = cells.filter((c) => status === 'all' || (status === 'attention' ? c.needs_attention : c.status === status))
  const located = cells.filter((c) => c.approx_lat !== null && c.status !== 'closed')
  const center: [number, number] | undefined = located.length ? [located.reduce((n, c) => n + c.approx_lat!, 0) / located.length, located.reduce((n, c) => n + c.approx_lng!, 0) / located.length] : undefined
  const byArea = new Map<string, CellRow[]>()
  for (const c of shown) byArea.set(c.area ?? 'No area set', [...(byArea.get(c.area ?? 'No area set') ?? []), c])

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">Home cells</h1>

      {s && (
        <section aria-label="Summary" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className={tile}><p className="text-3xl font-bold text-indigo-700">{s.active_cells}</p><p className="text-sm text-slate-600">active home cells</p></div>
          <div className={tile}><p className={`text-3xl font-bold ${s.needs_attention ? 'text-amber-600' : 'text-slate-900'}`}>{s.needs_attention}</p><p className="text-sm text-slate-600">need attention (no report in 30 days)</p></div>
          <div className={tile}><p className="text-3xl font-bold">{s.members_in_cells}</p><p className="text-sm text-slate-600">people in active cells</p></div>
          <div className={tile}><p className="text-3xl font-bold">{s.avg_attendance_30d ?? '–'}</p><p className="text-sm text-slate-600">average attendance, last 30 days</p></div>
          <div className={tile}><p className="text-2xl font-bold">{s.started_90d}</p><p className="text-sm text-slate-600">started in the last 90 days</p></div>
          <div className={tile}><p className="text-2xl font-bold">{s.multiplied_12m}</p><p className="text-sm text-slate-600">multiplied in the last year</p></div>
          <div className={tile}><p className="text-2xl font-bold">{s.visitors_30d}</p><p className="text-sm text-slate-600">visitors, last 30 days</p></div>
          <div className={tile}><p className="text-2xl font-bold">{s.inactive_cells + s.closed_cells}</p><p className="text-sm text-slate-600">inactive or closed</p></div>
        </section>
      )}

      <section aria-labelledby="h-map" className="space-y-2 rounded-xl bg-white p-4 shadow">
        <h2 id="h-map" className="font-semibold">Where the cells are</h2>
        <CellMap cells={cells.map((c): MapCell => ({ ...c, name: c.name, href: `/w/${slug}/cells/${c.cell_id}`, church: undefined }))} />
      </section>

      <section aria-labelledby="h-trend" className="space-y-2 rounded-xl bg-white p-4 shadow">
        <h2 id="h-trend" className="font-semibold">Growth</h2>
        {trend.length ? <TrendCharts rows={trend} /> : <p className="text-sm text-slate-600">No data yet.</p>}
      </section>

      {access.can_manage && <NewCellForm slug={slug} parents={cells.filter((c) => c.status !== 'closed').map((c) => ({ id: c.cell_id, name: c.name }))} center={center} />}

      <section aria-labelledby="h-list" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="h-list" className="font-semibold">All cells ({shown.length})</h2>
          <nav aria-label="Filter by status" className="flex flex-wrap gap-1 text-sm">
            {STATUSES.map(([v, label]) => (
              <Link key={v} href={`/w/${slug}/cells?status=${v}`} aria-current={status === v ? 'page' : undefined}
                className={`rounded px-3 py-1 ${status === v ? 'bg-indigo-600 text-white' : 'bg-white text-slate-700 shadow'}`}>{label}</Link>
            ))}
          </nav>
        </div>
        {!shown.length && <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">No cells match.</p>}
        {[...byArea].sort(([a], [b]) => a.localeCompare(b)).map(([area, list]) => (
          <div key={area} className="space-y-1">
            <h3 className="text-sm font-medium text-slate-600">{area}</h3>
            <ul className="space-y-2">
              {list.map((c) => (
                <li key={c.cell_id}>
                  <Link href={`/w/${slug}/cells/${c.cell_id}`} className="block rounded-xl bg-white p-3 shadow hover:bg-slate-50">
                    <span className="font-medium text-indigo-700">{c.name}</span>
                    <span className={`ml-2 rounded px-2 py-0.5 text-xs ${c.status === 'active' ? 'bg-green-100 text-green-800' : 'bg-slate-100 text-slate-600'}`}>{c.status}</span>
                    {c.needs_attention && <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">needs attention</span>}
                    <span className="mt-1 block text-sm text-slate-600">
                      {c.leaders ? `Led by ${c.leaders}` : 'No leader yet'} · {c.member_count} {c.member_count === 1 ? 'member' : 'members'} · {meetingLabel(c.meeting_day, c.meeting_time)}
                      {' · '}{c.last_met_on ? `last met ${c.last_met_on}` : 'no meeting reported yet'}
                      {c.parent_name && ` · multiplied from ${c.parent_name}`}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
    </div>
  )
}
