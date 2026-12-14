'use server'
import { revalidatePath } from 'next/cache'
import { trackError } from '@/lib/tracks'
import { getWorkspace } from '@/lib/workspace'

export type PResult = { error?: string; ok?: boolean; id?: string }
const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim()
const touch = (slug: string, perf?: string) => { revalidatePath(`/w/${slug}/performance`); revalidatePath(`/w/${slug}/performance/tracks`); if (perf) revalidatePath(`/w/${slug}/performance/${perf}`) }
const when = (f: FormData) => { const v = text(f, 'event_at'); return v ? new Date(v).toISOString() : null }

export async function createPerformance(slug: string, _p: PResult | undefined, form: FormData): Promise<PResult> {
  const title = text(form, 'title'); if (!title) return { error: 'Give the performance a name, for example Sunday night set.' }
  const { supabase, ws } = await getWorkspace(slug)
  const { data, error } = await supabase.rpc('create_performance', { p_org: ws.organisation_id, p_title: title, p_service: text(form, 'service') || null, p_event_at: when(form), p_notes: text(form, 'notes') || null })
  if (error) return { error: trackError(error) }
  touch(slug); return { ok: true, id: data as string }
}

export async function updatePerformance(slug: string, perf: string, _p: PResult | undefined, form: FormData): Promise<PResult> {
  const title = text(form, 'title'); if (!title) return { error: 'The performance needs a name.' }
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('update_performance', { p_performance: perf, p_title: title, p_service: text(form, 'service') || null, p_event_at: when(form), p_notes: text(form, 'notes') || null })
  if (error) return { error: trackError(error) }
  touch(slug, perf); return { ok: true }
}

export async function archivePerformance(slug: string, perf: string): Promise<PResult> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('archive_performance', { p_performance: perf })
  if (error) return { error: trackError(error) }
  touch(slug, perf); return { ok: true }
}

export async function duplicatePerformance(slug: string, perf: string, title: string): Promise<PResult> {
  const { supabase } = await getWorkspace(slug)
  const { data, error } = await supabase.rpc('duplicate_performance', { p_performance: perf, p_title: `${title} (copy)`.slice(0, 200) })
  if (error) return { error: trackError(error) }
  touch(slug); return { ok: true, id: data as string }
}

export async function addItem(slug: string, perf: string, track: string): Promise<PResult> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('add_performance_item', { p_performance: perf, p_track: track, p_cue: null })
  if (error) return { error: trackError(error) }
  touch(slug, perf); return { ok: true }
}

export async function saveItem(slug: string, perf: string, item: string, cue: string, autoNext: boolean, gap: number): Promise<PResult> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('set_performance_item', { p_item: item, p_cue: cue.trim() || null, p_auto_next: autoNext, p_gap: Math.max(0, Math.min(60, Math.round(gap) || 0)) })
  if (error) return { error: trackError(error) }
  touch(slug, perf); return { ok: true }
}

export async function moveItem(slug: string, perf: string, item: string, delta: number): Promise<PResult> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('move_performance_item', { p_item: item, p_delta: delta })
  if (error) return { error: trackError(error) }
  touch(slug, perf); return { ok: true }
}

export async function removeItem(slug: string, perf: string, item: string): Promise<PResult> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('remove_performance_item', { p_item: item })
  if (error) return { error: trackError(error) }
  touch(slug, perf); return { ok: true }
}

export async function updateTrack(slug: string, track: string, _p: PResult | undefined, form: FormData): Promise<PResult> {
  const title = text(form, 'title'); if (!title) return { error: 'The track needs a title.' }
  const bpm = parseInt(text(form, 'bpm'), 10)
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('update_track', { p_track: track, p_title: title, p_artist: text(form, 'artist') || null, p_kind: text(form, 'kind') || 'backing', p_key: text(form, 'key') || null, p_bpm: Number.isFinite(bpm) ? bpm : null, p_notes: text(form, 'notes') || null })
  if (error) return { error: trackError(error) }
  touch(slug); return { ok: true }
}

export async function archiveTrack(slug: string, track: string): Promise<PResult> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('archive_track', { p_track: track })
  if (error) return { error: trackError(error) }
  touch(slug); return { ok: true }
}
