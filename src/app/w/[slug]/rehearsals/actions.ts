'use server'
import { revalidatePath } from 'next/cache'
import { rehearsalError } from '@/lib/rehearsals'
import { parseAudiences, type AudienceRow } from '@/lib/audience'
import { localToUtcIso } from '@/lib/tz'
import { getWorkspace } from '@/lib/workspace'

export type Result = { error?: string; ok?: boolean; id?: string; count?: number }
const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim()
const nz = (v: string) => (v === '' ? null : v)
const touch = (slug: string, id?: string) => { revalidatePath(`/w/${slug}/rehearsals`); revalidatePath(`/w/${slug}/schedule`); revalidatePath(`/w/${slug}`); if (id) revalidatePath(`/w/${slug}/rehearsals/${id}`) }
type Supa = Awaited<ReturnType<typeof getWorkspace>>['supabase']
async function zone(supabase: Supa, org: string) { return ((await supabase.from('organisations').select('timezone').eq('id', org).single()).data as { timezone: string } | null)?.timezone ?? 'UTC' }
function span(form: FormData, tz: string): { starts?: string; ends?: string; error?: string } {
  const starts = localToUtcIso(text(form, 'starts_local'), tz); if (!starts) return { error: 'Choose the date and start time.' }
  const hours = Number(text(form, 'duration_hours') || '2'); if (!(hours > 0 && hours <= 12)) return { error: 'Choose how long it lasts.' }
  return { starts, ends: new Date(new Date(starts).getTime() + hours * 3600000).toISOString() }
}

export async function createRehearsal(slug: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const title = text(form, 'title'); if (!title) return { error: 'Enter a title, for example Thursday practice.' }
  const { supabase, ws } = await getWorkspace(slug)
  const w = span(form, await zone(supabase, ws.organisation_id)); if (!w.starts) return { error: w.error }
  const rows = parseAudiences(text(form, 'audiences') || '[]'); if (!rows) return { error: 'Choose who this rehearsal is for.' }
  // Saving without inviting is an explicit choice (invite_mode=later). The owning team still comes from the choice so a team leader can manage it.
  const later = text(form, 'invite_mode') === 'later'
  const owner = nz(text(form, 'owner_team'))
  if (!later && !rows.length) return { error: 'Choose who to invite, or choose to save without inviting.' }
  if (!later && rows.some((r) => r.kind === 'organisation') && form.get('confirm_all') !== 'yes') return { error: 'Please confirm that everyone in the organisation should be notified.' }
  // One database call creates the rehearsal, stores its audience AND invites the people, so a failure cannot leave a rehearsal nobody was invited to.
  const { data, error } = await supabase.rpc('create_rehearsal_targeted', {
    p_org: ws.organisation_id, p_team: owner, p_service: nz(text(form, 'service_id')), p_title: title, p_starts: w.starts, p_ends: w.ends,
    p_location: nz(text(form, 'location_text')), p_agenda: nz(text(form, 'agenda')), p_objectives: nz(text(form, 'objectives')), p_audiences: later ? [] : rows,
  })
  if (error) return { error: rehearsalError(error) }
  const row = (Array.isArray(data) ? data[0] : data) as { rehearsal_id: string; invited: number } | null
  if (!row?.rehearsal_id) return { error: 'The rehearsal could not be created. Please try again.' }
  touch(slug); return { ok: true, id: row.rehearsal_id, count: row.invited }
}

/** "How many people will this reach?" Nothing is saved or sent. */
export async function previewAudience(slug: string, owner: string | null, audiences: AudienceRow[]): Promise<{ invited?: number; sample?: string[]; error?: string }> {
  const { supabase, ws } = await getWorkspace(slug)
  const { data, error } = await supabase.rpc('preview_audience', { p_org: ws.organisation_id, p_team: owner, p_audiences: audiences })
  if (error) return { error: error.code === '42501' ? 'You cannot invite that group.' : 'Could not work out who that reaches.' }
  const r = (Array.isArray(data) ? data[0] : data) as { invited: number; sample: string[] | null } | null
  return { invited: r?.invited ?? 0, sample: r?.sample ?? [] }
}

/** Replaces who a rehearsal is for. People added by the audience come and go with it; people invited by hand are never removed. */
export async function setAudience(slug: string, id: string, audiences: AudienceRow[], confirmAll: boolean): Promise<Result> {
  if (audiences.some((r) => r.kind === 'organisation') && !confirmAll) return { error: 'Please confirm that everyone in the organisation should be notified.' }
  return rpc(slug, id, 'set_rehearsal_audience', { p_rehearsal: id, p_audiences: audiences })
}

export async function respondRehearsal(slug: string, id: string, participant: string, status: string, note: string, lateMinutes: number | null): Promise<Result> {
  return rpc(slug, id, 'respond_rehearsal', { p_participant: participant, p_status: status, p_note: note.trim() || null, p_late_minutes: lateMinutes })
}
export async function nudgeRehearsal(slug: string, id: string, members: string[] | null): Promise<Result> {
  const r = await rpc(slug, id, 'nudge_rehearsal_participants', { p_rehearsal: id, p_memberships: members })
  return r
}

export async function updateRehearsal(slug: string, id: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const title = text(form, 'title'); if (!title) return { error: 'Enter a title.' }
  const { supabase, ws } = await getWorkspace(slug)
  const w = span(form, await zone(supabase, ws.organisation_id)); if (!w.starts) return { error: w.error }
  const { data, error } = await supabase.from('rehearsals').update({ title, starts_at: w.starts, ends_at: w.ends, location_text: nz(text(form, 'location_text')), agenda: nz(text(form, 'agenda')), objectives: nz(text(form, 'objectives')), instructions: nz(text(form, 'instructions')), service_id: nz(text(form, 'service_id')) }).eq('id', id).select('id')
  if (error) return { error: rehearsalError(error) }
  if (!data?.length) return { error: 'You do not have permission to do that, or the rehearsal is locked.' }
  touch(slug, id); return { ok: true }
}

async function rpc(slug: string, id: string, fn: string, args: Record<string, unknown>): Promise<Result> {
  const { supabase } = await getWorkspace(slug)
  const { data, error } = await supabase.rpc(fn, args)
  if (error) return { error: rehearsalError(error) }
  touch(slug, id); return { ok: true, count: typeof data === 'number' ? data : undefined }
}

export async function addSong(slug: string, id: string, _p: Result | undefined, form: FormData): Promise<Result> {
  if (!text(form, 'song_id')) return { error: 'Choose a song.' }
  return rpc(slug, id, 'add_rehearsal_song', { p_rehearsal: id, p_song: text(form, 'song_id'), p_arrangement: null, p_focus: nz(text(form, 'focus')), p_minutes: text(form, 'minutes') ? Number(text(form, 'minutes')) : null })
}
export async function copyServiceSongs(slug: string, id: string): Promise<Result> { return rpc(slug, id, 'copy_service_songs_to_rehearsal', { p_rehearsal: id }) }
export async function moveSong(slug: string, id: string, item: string, delta: number): Promise<Result> { return rpc(slug, id, 'move_rehearsal_song', { p_item: item, p_delta: delta }) }
export async function inviteTeam(slug: string, id: string): Promise<Result> { return rpc(slug, id, 'add_rehearsal_participants', { p_rehearsal: id, p_memberships: null, p_whole_team: true }) }
export async function inviteMembers(slug: string, id: string, _p: Result | undefined, form: FormData): Promise<Result> {
  const ids = form.getAll('membership_id').map(String).filter(Boolean)
  if (!ids.length) return { error: 'Choose at least one person.' }
  return rpc(slug, id, 'add_rehearsal_participants', { p_rehearsal: id, p_memberships: ids, p_whole_team: false })
}
export async function rsvp(slug: string, id: string, participant: string, status: string): Promise<Result> { return rpc(slug, id, 'rsvp_rehearsal', { p_participant: participant, p_status: status }) }
export async function cancelRehearsal(slug: string, id: string, _p: Result | undefined, form: FormData): Promise<Result> { return rpc(slug, id, 'cancel_rehearsal', { p_rehearsal: id, p_reason: nz(text(form, 'reason')) }) }
export async function restoreRehearsal(slug: string, id: string): Promise<Result> { return rpc(slug, id, 'restore_rehearsal', { p_rehearsal: id }) }
export async function completeRehearsal(slug: string, id: string): Promise<Result> { return rpc(slug, id, 'complete_rehearsal', { p_rehearsal: id }) }
export async function repeatRehearsal(slug: string, id: string, _p: Result | undefined, form: FormData): Promise<Result> { return rpc(slug, id, 'repeat_rehearsal', { p_rehearsal: id, p_weeks: Number(text(form, 'weeks') || '1') }) }
export async function recordAttendance(slug: string, id: string, member: string, status: string): Promise<Result> { return rpc(slug, id, 'record_attendance', { p_rehearsal: id, p_membership: member, p_status: status, p_arrived_at: null, p_note: null }) }
export async function markAllPresent(slug: string, id: string): Promise<Result> { return rpc(slug, id, 'mark_all_present', { p_rehearsal: id }) }

export async function removeSong(slug: string, id: string, item: string): Promise<Result> {
  const { supabase } = await getWorkspace(slug)
  const { data, error } = await supabase.from('rehearsal_songs').delete().eq('id', item).select('id')
  if (error) return { error: rehearsalError(error) }
  if (!data?.length) return { error: 'You do not have permission to do that, or the rehearsal is locked.' }
  touch(slug, id); return { ok: true }
}
export async function removeParticipant(slug: string, id: string, participant: string): Promise<Result> {
  const { supabase } = await getWorkspace(slug)
  const { data, error } = await supabase.from('rehearsal_participants').delete().eq('id', participant).select('id')
  if (error) return { error: rehearsalError(error) }
  if (!data?.length) return { error: 'You do not have permission to do that, or the rehearsal is locked.' }
  touch(slug, id); return { ok: true }
}

export async function addNote(slug: string, id: string, _p: Result | undefined, form: FormData): Promise<Result> {
  const body = text(form, 'body'); if (!body) return { error: 'Write the note.' }
  const { supabase, ws } = await getWorkspace(slug)
  const { error } = await supabase.from('rehearsal_notes').insert({ organisation_id: ws.organisation_id, rehearsal_id: id, song_id: nz(text(form, 'song_id')), kind: text(form, 'kind') || 'note', body, visibility: text(form, 'visibility') || 'participants' })
  if (error) return { error: rehearsalError(error) }
  touch(slug, id); return { ok: true }
}
export async function resolveNote(slug: string, id: string, note: string, resolved: boolean): Promise<Result> {
  const { supabase } = await getWorkspace(slug)
  const { data, error } = await supabase.from('rehearsal_notes').update({ status: resolved ? 'resolved' : 'open' }).eq('id', note).select('id')
  if (error) return { error: rehearsalError(error) }
  if (!data?.length) return { error: 'You do not have permission to do that.' }
  touch(slug, id); return { ok: true }
}

export async function createTask(slug: string, id: string, _p: Result | undefined, form: FormData): Promise<Result> {
  const title = text(form, 'title'); if (!title) return { error: 'Describe the practice task.' }
  const { supabase, ws } = await getWorkspace(slug)
  let due: string | null = null
  if (text(form, 'due_local')) { due = localToUtcIso(text(form, 'due_local'), await zone(supabase, ws.organisation_id)); if (!due) return { error: 'Check the due date.' } }
  const ids = form.getAll('assignee').map(String).filter(Boolean)
  const { error } = await supabase.rpc('create_practice_task', { p_rehearsal: id, p_title: title, p_description: nz(text(form, 'description')), p_due: due, p_song: nz(text(form, 'song_id')), p_assignees: ids.length ? ids : null })
  if (error) return { error: rehearsalError(error) }
  touch(slug, id); return { ok: true }
}
export async function closeTask(slug: string, id: string, task: string): Promise<Result> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('close_task', { p_task: task })
  if (error) return { error: rehearsalError(error) }
  touch(slug, id); return { ok: true }
}
export async function updateMyTask(slug: string, task: string, status: string): Promise<Result> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('update_my_task', { p_task: task, p_status: status, p_note: null })
  if (error) return { error: rehearsalError(error) }
  touch(slug); return { ok: true }
}
