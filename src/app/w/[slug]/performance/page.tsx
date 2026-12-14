import Link from 'next/link'
import { getWorkspace } from '@/lib/workspace'
import { fmtWhen } from '@/lib/tz'
import { fmtDur, type Perf, type PerfItem } from '@/lib/tracks'
import { NewPerformanceForm } from './forms'

/** Performances: ordered queues of tracks for an event, ready to play live. Everyone can open a queue; managing them is up to the
 *  people the database allows (it checks every change, whatever this page shows). */
export default async function PerformancePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const [perfs, items, tracks, manage, svc, orgRow] = await Promise.all([
    supabase.from('performances').select('id,title,service_id,event_at,notes').eq('organisation_id', org).order('event_at', { ascending: false, nullsFirst: true }).limit(60),
    supabase.from('performance_items').select('id,performance_id,track_id,position,cue_note,auto_next,gap_seconds').eq('organisation_id', org),
    supabase.from('tracks').select('id,duration_seconds').eq('organisation_id', org).eq('status', 'ready'),
    supabase.rpc('my_track_access', { p_org: org }),
    supabase.from('services').select('id,title,starts_at').eq('organisation_id', org).in('status', ['draft', 'published']).gte('starts_at', new Date(new Date().getTime() - 86400000).toISOString()).order('starts_at').limit(30),
    supabase.from('organisations').select('timezone').eq('id', org).single(),
  ])
  const tz = (orgRow.data as { timezone: string } | null)?.timezone ?? 'UTC'
  const dur = new Map(((tracks.data ?? []) as { id: string; duration_seconds: number | null }[]).map((t) => [t.id, t.duration_seconds ?? 0]))
  const by = new Map<string, PerfItem[]>()
  for (const i of (items.data ?? []) as PerfItem[]) by.set(i.performance_id, [...(by.get(i.performance_id) ?? []), i])
  const list = (perfs.data ?? []) as Perf[]
  const canManage = manage.data === true
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">Performance</h1>
          <p className="text-sm text-slate-600">Queue up your backing tracks, click and loops for an event, then play them live from any device.</p>
        </div>
        <Link href={`/w/${slug}/performance/tracks`} className="rounded border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50">Track library</Link>
      </div>
      {canManage && <NewPerformanceForm org={org} slug={slug} services={((svc.data ?? []) as { id: string; title: string; starts_at: string }[]).map((s) => ({ id: s.id, name: s.title }))} />}
      {list.length === 0 ? (
        <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">{canManage ? 'No performances yet. Upload your tracks to the library, then create a performance and add them in order.' : 'No performances yet. Your music director or band director sets these up.'}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {list.map((p) => {
            const its = by.get(p.id) ?? []
            const total = its.reduce((n, i) => n + (dur.get(i.track_id) ?? 0), 0)
            return (
              <li key={p.id} className="rounded-xl bg-white p-4 shadow">
                <Link href={`/w/${slug}/performance/${p.id}`} className="text-lg font-semibold text-indigo-700">{p.title}</Link>
                <p className="text-sm text-slate-600">{p.event_at ? fmtWhen(p.event_at, tz) : 'No date set'}</p>
                <p className="mt-1 text-sm">{its.length} {its.length === 1 ? 'track' : 'tracks'}{total > 0 && <> · {fmtDur(total)}</>}</p>
                <div className="mt-3 flex gap-2">
                  {canManage && <Link href={`/w/${slug}/performance/${p.id}/live`} className={`rounded px-3 py-1.5 text-sm font-medium text-white ${its.length ? 'bg-emerald-600' : 'pointer-events-none bg-slate-300'}`}>▶ Go live</Link>}
                  <Link href={`/w/${slug}/performance/${p.id}`} className="rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">{canManage ? 'Edit queue' : 'View queue'}</Link>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
