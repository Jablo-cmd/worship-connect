import { notFound } from 'next/navigation'
import { getWorkspace } from '@/lib/workspace'
import { loadWorking, type Plan, type PlanItem } from '@/lib/services'
import { PlanView } from '../../plan-view'
import { PrintButton } from './print-button'
import { LyricsView } from '@/components/lyrics-view'
import type { LyricRow } from '@/lib/rights'

/** Printable plan. Planners get the working copy (marked as a draft when it differs from what members see); everyone else the published revision. */
export default async function PrintPage({ params, searchParams }: { params: Promise<{ slug: string; serviceId: string }>; searchParams: Promise<{ lyrics?: string }> }) {
  const { slug, serviceId } = await params
  const { lyrics } = await searchParams
  const { supabase, ws } = await getWorkspace(slug)
  const { data: svc } = await supabase.from('services').select('title,description,starts_at,ends_at,timezone,status,has_unpublished_changes,last_published_revision').eq('id', serviceId).maybeSingle()
  let plan: Plan, note: string | null = null
  if (svc) {
    const w = await loadWorking(supabase, ws.organisation_id, serviceId)
    const names = new Map(w.people.map((p) => [p.id, p.display_name])), lib = new Map(w.library.map((s) => [s.id, s]))
    const songBy = new Map(w.songs.map((s) => [s.programme_item_id, s]))
    const items: PlanItem[] = w.items.map((i) => {
      const s = songBy.get(i.id), l = s ? lib.get(s.song_id) : undefined
      return { id: i.id, position: i.position, item_type: i.item_type, title: i.title, instructions: i.instructions, planned_duration_seconds: i.planned_duration_seconds, scripture_reference: i.scripture_reference,
        leader_name: i.leader_membership_id ? names.get(i.leader_membership_id) ?? null : null,
        song: s ? { song_id: s.song_id, song_title: l?.title ?? i.title, artist: l?.original_artist ?? null, arrangement_name: null, key: s.performance_key, bpm: s.bpm, time_signature: s.time_signature, capo: s.capo, notes: s.notes,
          lead_name: s.lead_membership_id ? names.get(s.lead_membership_id) ?? null : null, sections: w.sections.filter((x) => x.service_song_id === s.id).map((x) => ({ section_type: x.section_type, label: x.label, repeat_count: x.repeat_count, notes: x.notes })) } : null }
    })
    plan = { title: svc.title, description: svc.description, starts_at: svc.starts_at, ends_at: svc.ends_at, timezone: svc.timezone, status: svc.status, items }
    if (svc.status === 'draft' || svc.has_unpublished_changes) note = 'Working copy: this differs from what members currently see.'
  } else {
    const { data } = await supabase.from('service_revisions').select('snapshot').eq('service_id', serviceId).order('revision_number', { ascending: false }).limit(1)
    const snap = (data as { snapshot: Plan }[] | null)?.[0]?.snapshot
    if (!snap) notFound()
    plan = snap
  }
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between print:hidden"><p className="text-sm text-slate-600">{ws.name}</p><PrintButton /></div>
      {note && <p className="rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">{note}</p>}
      <PlanView plan={plan} />
      {lyrics === '1' && <LyricsView rows={(((await supabase.rpc('service_lyrics', { p_service: serviceId })).data ?? []) as LyricRow[])} heading="Lyrics" />}
    </div>
  )
}
