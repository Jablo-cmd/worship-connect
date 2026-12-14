import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getWorkspace } from '@/lib/workspace'
import { fmtDur, type Perf, type PerfItem, type Track } from '@/lib/tracks'
import { AddTrackPicker, PerformanceActions, PerformanceDetailsForm, QueueRow } from '../forms'

export default async function PerformanceBuilder({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const [p, its, tr, manage, svc] = await Promise.all([
    supabase.from('performances').select('id,title,service_id,event_at,notes,archived_at').eq('organisation_id', org).eq('id', id).maybeSingle(),
    supabase.from('performance_items').select('id,performance_id,track_id,position,cue_note,auto_next,gap_seconds').eq('organisation_id', org).eq('performance_id', id).order('position'),
    supabase.from('tracks').select('id,title,artist,kind,musical_key,bpm,notes,storage_path,mime_type,size_bytes,duration_seconds,status,created_at').eq('organisation_id', org).eq('status', 'ready').order('title').limit(600),
    supabase.rpc('my_track_access', { p_org: org }),
    supabase.from('services').select('id,title').eq('organisation_id', org).in('status', ['draft', 'published', 'completed']).order('starts_at', { ascending: false }).limit(40),
  ])
  const perf = p.data as (Perf & { archived_at: string | null }) | null
  if (!perf || perf.archived_at) notFound()
  const items = (its.data ?? []) as PerfItem[]
  const tracks = (tr.data ?? []) as Track[]
  const byId = new Map(tracks.map((t) => [t.id, t]))
  const canManage = manage.data === true
  const total = items.reduce((n, i) => n + (byId.get(i.track_id)?.duration_seconds ?? 0), 0)
  return (
    <section className="space-y-4">
      <div>
        <Link href={`/w/${slug}/performance`} className="text-sm text-indigo-700">← Performance</Link>
        <h1 className="text-xl font-semibold">{perf.title}</h1>
        <p className="text-sm text-slate-600">{items.length} {items.length === 1 ? 'track' : 'tracks'}{total > 0 && <> · {fmtDur(total)} total</>}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {canManage && <Link href={`/w/${slug}/performance/${id}/live`} className={`rounded px-4 py-2 text-sm font-medium text-white ${items.length ? 'bg-emerald-600' : 'pointer-events-none bg-slate-300'}`}>▶ Go live</Link>}
          {canManage && <PerformanceActions slug={slug} perf={id} title={perf.title} />}
        </div>
      </div>
      {canManage && <PerformanceDetailsForm slug={slug} perf={perf} services={((svc.data ?? []) as { id: string; title: string }[]).map((s) => ({ id: s.id, name: s.title }))} />}
      {perf.notes && !canManage && <p className="rounded-xl bg-white p-3 text-sm shadow">{perf.notes}</p>}
      {items.length === 0 ? <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">The queue is empty.{canManage ? ' Add tracks below.' : ''}</p> : (
        <ol className="space-y-2">
          {items.map((it, i) => <QueueRow key={it.id} slug={slug} perf={id} item={it} track={byId.get(it.track_id)} index={i} last={i === items.length - 1} canManage={canManage} />)}
        </ol>
      )}
      {canManage && <AddTrackPicker slug={slug} perf={id} tracks={tracks} />}
    </section>
  )
}
