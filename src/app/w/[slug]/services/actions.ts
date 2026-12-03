'use server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { localToUtcIso } from '@/lib/tz'
import { serviceError } from '@/lib/services'
import { getWorkspace } from '@/lib/workspace'

export type Result = { error?: string; ok?: boolean; id?: string }
const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim()
const nz = (v: string) => (v === '' ? null : v)
const int = (v: string) => (v === '' ? null : Number(v))
const KEY = /^[A-G](#|b)?m?$/, TIME = /^[1-9][0-9]?\/(1|2|4|8|16)$/

async function churchZone(supabase: Awaited<ReturnType<typeof getWorkspace>>['supabase'], org: string) {
  return ((await supabase.from('organisations').select('timezone').eq('id', org).single()).data as { timezone: string } | null)?.timezone ?? 'UTC'
}
function window(form: FormData, tz: string): { starts?: string; ends?: string; error?: string } {
  const starts = localToUtcIso(text(form, 'starts_local'), tz); if (!starts) return { error: 'Choose the date and start time.' }
  const hours = Number(text(form, 'duration_hours') || '2'); if (!(hours > 0 && hours <= 12)) return { error: 'Choose how long the service lasts.' }
  return { starts, ends: new Date(new Date(starts).getTime() + hours * 3600000).toISOString() }
}
const touch = (slug: string, id?: string) => { revalidatePath(`/w/${slug}/services`); if (id) revalidatePath(`/w/${slug}/services/${id}`); revalidatePath(`/w/${slug}`) }

export async function createService(slug: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const title = text(form, 'title'); if (!title) return { error: 'Enter a title, for example Sunday Service.' }
  const { supabase, ws } = await getWorkspace(slug)
  const w = window(form, await churchZone(supabase, ws.organisation_id)); if (!w.starts) return { error: w.error }
  const copyFrom = text(form, 'copy_from')
  if (copyFrom) {
    const { data, error } = await supabase.rpc('duplicate_service', { p_service: copyFrom, p_starts_at: w.starts, p_title: title })
    if (error) return { error: serviceError(error) }
    touch(slug); return { ok: true, id: data as string }
  }
  const { data, error } = await supabase.from('services').insert({ organisation_id: ws.organisation_id, title, description: nz(text(form, 'description')), starts_at: w.starts, ends_at: w.ends }).select('id').single()
  if (error) return { error: serviceError(error) }
  touch(slug); return { ok: true, id: (data as { id: string }).id }
}

export async function updateService(slug: string, id: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const title = text(form, 'title'); if (!title) return { error: 'Enter a title.' }
  const { supabase, ws } = await getWorkspace(slug)
  const w = window(form, await churchZone(supabase, ws.organisation_id)); if (!w.starts) return { error: w.error }
  const { data, error } = await supabase.from('services').update({ title, description: nz(text(form, 'description')), starts_at: w.starts, ends_at: w.ends }).eq('id', id).select('id')
  if (error) return { error: serviceError(error) }
  if (!data?.length) return { error: 'You do not have permission to do that, or the service is locked.' }
  touch(slug, id); return { ok: true }
}

export async function addItem(slug: string, id: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const type = text(form, 'item_type'), title = text(form, 'title')
  if (!title) return { error: 'Enter a title.' }
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('add_programme_item', { p_service: id, p_type: type, p_title: title, p_instructions: nz(text(form, 'instructions')) })
  if (error) return { error: serviceError(error) }
  touch(slug, id); return { ok: true }
}

export async function addSong(slug: string, id: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const song = text(form, 'song_id'); if (!song) return { error: 'Choose a song.' }
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('add_song_to_service', { p_service: id, p_song: song, p_arrangement: nz(text(form, 'arrangement_id')) })
  if (error) return { error: serviceError(error) }
  touch(slug, id); return { ok: true }
}

export async function moveItem(slug: string, id: string, itemId: string, delta: number): Promise<Result> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('move_programme_item', { p_item: itemId, p_delta: delta })
  if (error) return { error: serviceError(error) }
  touch(slug, id); return { ok: true }
}

export async function removeItem(slug: string, id: string, itemId: string): Promise<Result> {
  const { supabase } = await getWorkspace(slug)
  const { data, error } = await supabase.from('service_programme_items').delete().eq('id', itemId).select('id')
  if (error) return { error: serviceError(error) }
  if (!data?.length) return { error: 'You do not have permission to do that, or the service is locked.' }
  touch(slug, id); return { ok: true }
}

export async function updateItem(slug: string, id: string, itemId: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const mins = int(text(form, 'minutes'))
  if (mins !== null && (!Number.isFinite(mins) || mins < 0 || mins > 240)) return { error: 'Minutes must be from 0 to 240.' }
  const row: Record<string, unknown> = { instructions: nz(text(form, 'instructions')), planned_duration_seconds: mins === null ? null : Math.round(mins * 60), leader_membership_id: nz(text(form, 'leader')), scripture_reference: nz(text(form, 'scripture_reference')) }
  if (form.has('title')) { const t = text(form, 'title'); if (!t) return { error: 'Enter a title.' }; row.title = t }
  const { supabase } = await getWorkspace(slug)
  const { data, error } = await supabase.from('service_programme_items').update(row).eq('id', itemId).select('id')
  if (error) return { error: serviceError(error) }
  if (!data?.length) return { error: 'You do not have permission to do that, or the service is locked.' }
  touch(slug, id); return { ok: true }
}

export async function updateSongDetails(slug: string, id: string, songRowId: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const key = text(form, 'performance_key'), ts = text(form, 'time_signature'), bpm = int(text(form, 'bpm')), capo = int(text(form, 'capo'))
  if (key && !KEY.test(key)) return { error: 'Key must look like G, F#, Bb or Am.' }
  if (ts && !TIME.test(ts)) return { error: 'Time signature must look like 4/4 or 6/8.' }
  if (bpm !== null && (!Number.isInteger(bpm) || bpm < 20 || bpm > 400)) return { error: 'Tempo must be a whole number from 20 to 400.' }
  if (capo !== null && (!Number.isInteger(capo) || capo < 0 || capo > 12)) return { error: 'Capo must be from 0 to 12.' }
  const { supabase } = await getWorkspace(slug)
  const { data, error } = await supabase.from('service_songs').update({ performance_key: nz(key), bpm, time_signature: nz(ts), capo, lead_membership_id: nz(text(form, 'lead')), notes: nz(text(form, 'notes')) }).eq('id', songRowId).select('id')
  if (error) return { error: serviceError(error) }
  if (!data?.length) return { error: 'You do not have permission to do that, or the service is locked.' }
  touch(slug, id); return { ok: true }
}

export async function updateSection(slug: string, id: string, sectionId: string, repeat: number, notes: string): Promise<Result> {
  if (!Number.isInteger(repeat) || repeat < 1 || repeat > 32) return { error: 'Repeats must be from 1 to 32.' }
  const { supabase } = await getWorkspace(slug)
  const { data, error } = await supabase.from('service_song_sections').update({ repeat_count: repeat, notes: nz(notes.trim()) }).eq('id', sectionId).select('id')
  if (error) return { error: serviceError(error) }
  if (!data?.length) return { error: 'You do not have permission to do that, or the service is locked.' }
  touch(slug, id); return { ok: true }
}

export async function removeSection(slug: string, id: string, sectionId: string): Promise<Result> {
  const { supabase } = await getWorkspace(slug)
  const { data, error } = await supabase.from('service_song_sections').delete().eq('id', sectionId).select('id')
  if (error) return { error: serviceError(error) }
  if (!data?.length) return { error: 'You do not have permission to do that, or the service is locked.' }
  touch(slug, id); return { ok: true }
}

export async function publish(slug: string, id: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('publish_service', { p_service: id, p_summary: nz(text(form, 'summary')), p_is_material: form.get('minor') ? false : null })
  if (error) return { error: serviceError(error) }
  touch(slug, id); return { ok: true }
}

export async function cancelService(slug: string, id: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('cancel_service', { p_service: id, p_reason: nz(text(form, 'reason')) })
  if (error) return { error: serviceError(error) }
  touch(slug, id); return { ok: true }
}

export async function restoreService(slug: string, id: string): Promise<Result> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('restore_service', { p_service: id })
  if (error) return { error: serviceError(error) }
  touch(slug, id); return { ok: true }
}

export async function completeService(slug: string, id: string): Promise<Result> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('complete_service', { p_service: id })
  if (error) return { error: serviceError(error) }
  touch(slug, id); return { ok: true }
}

export async function deleteService(slug: string, id: string): Promise<Result> {
  const { supabase } = await getWorkspace(slug)
  const { data, error } = await supabase.from('services').delete().eq('id', id).select('id')
  if (error) return { error: serviceError(error) }
  if (!data?.length) return { error: 'Only a draft that was never published can be deleted, by someone allowed to.' }
  touch(slug)
  redirect(`/w/${slug}/services`)
}

/** Who plays or sings this song in this service, and on which instrument or voice. */
export async function addSongMusician(slug: string, id: string, serviceSongId: string, membershipId: string, positionId: string): Promise<Result> {
  if (!membershipId) return { error: 'Choose the person.' }
  if (!positionId) return { error: 'Choose the instrument or voice.' }
  const { supabase, ws } = await getWorkspace(slug)
  const { error } = await supabase.from('service_song_musicians').insert({ organisation_id: ws.organisation_id, service_id: id, service_song_id: serviceSongId, membership_id: membershipId, position_id: positionId })
  if (error) return { error: error.code === '23505' ? 'That person is already listed for this instrument.' : serviceError(error) }
  touch(slug, id); return { ok: true }
}

export async function removeSongMusician(slug: string, id: string, rowId: string): Promise<Result> {
  const { supabase } = await getWorkspace(slug)
  const { data, error } = await supabase.from('service_song_musicians').delete().eq('id', rowId).select('id')
  if (error) return { error: serviceError(error) }
  if (!data?.length) return { error: 'You do not have permission to do that.' }
  touch(slug, id); return { ok: true }
}
