import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { getWorkspace } from '@/lib/workspace'
import type { PerfItem, Track } from '@/lib/tracks'
import { LivePlayer } from './player'

export default async function LivePage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  // The live console is for people who run performances. Everyone else keeps the read-only queue and track previews.
  const [{ data: access }, { data: auth }] = await Promise.all([supabase.rpc('my_track_access', { p_org: org }), supabase.auth.getUser()])
  if (access !== true || !auth.user) redirect(`/w/${slug}/performance/${id}`)
  const [p, its, tr] = await Promise.all([
    supabase.from('performances').select('id,title,archived_at').eq('organisation_id', org).eq('id', id).maybeSingle(),
    supabase.from('performance_items').select('id,performance_id,track_id,position,cue_note,auto_next,gap_seconds').eq('organisation_id', org).eq('performance_id', id).order('position'),
    supabase.from('tracks').select('id,title,artist,kind,musical_key,bpm,notes,storage_path,mime_type,size_bytes,duration_seconds,status,created_at').eq('organisation_id', org).eq('status', 'ready'),
  ])
  const perf = p.data as { id: string; title: string; archived_at: string | null } | null
  if (!perf || perf.archived_at) notFound()
  const byId = new Map(((tr.data ?? []) as Track[]).map((t) => [t.id, t]))
  const queue = ((its.data ?? []) as PerfItem[]).flatMap((i) => { const t = byId.get(i.track_id); return t ? [{ item: i, track: t }] : [] })
  return (
    <div>
      <Link href={`/w/${slug}/performance/${id}`} className="text-sm text-indigo-700">← Back to queue</Link>
      <LivePlayer title={perf.title} userId={auth.user.id} org={org} queue={queue} />
    </div>
  )
}
