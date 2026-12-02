'use server'
import { revalidatePath } from 'next/cache'
import { rosterError, type Conflict } from '@/lib/roster'
import { localToUtcIso } from '@/lib/tz'
import { getWorkspace } from '@/lib/workspace'

export type RResult = { error?: string; ok?: boolean; conflicts?: Conflict[]; count?: number; person?: string }
const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim()
const nz = (v: string) => (v === '' ? null : v)
const touch = (slug: string, id?: string) => { revalidatePath(`/w/${slug}/schedule`); revalidatePath(`/w/${slug}`); if (id) revalidatePath(`/w/${slug}/services/${id}`) }
type Out = { ok: boolean; conflicts: Conflict[] }

/** Adds a slot (optionally with a person). With conflicts and no acknowledgement nothing is written and the conflicts come back to be shown. */
export async function addAssignment(slug: string, serviceId: string, _prev: RResult | undefined, form: FormData): Promise<RResult> {
  const position = text(form, 'position_id'); if (!position) return { error: 'Choose a position.' }
  const { supabase, ws } = await getWorkspace(slug)
  let call: string | null = null
  if (text(form, 'call_local')) {
    const tz = ((await supabase.from('organisations').select('timezone').eq('id', ws.organisation_id).single()).data as { timezone: string } | null)?.timezone ?? 'UTC'
    call = localToUtcIso(text(form, 'call_local'), tz); if (!call) return { error: 'Check the arrival time.' }
  }
  const { data, error } = await supabase.rpc('add_assignment', {
    p_service: serviceId, p_position: position, p_membership: nz(text(form, 'membership_id')), p_team: nz(text(form, 'team_id')), p_vocal_part: nz(text(form, 'vocal_part')),
    p_call_time: call, p_instructions: nz(text(form, 'instructions')), p_acknowledge: form.get('acknowledge') === 'yes',
  })
  if (error) return { error: rosterError(error) }
  const r = data as Out
  if (!r.ok) {
    const who = nz(text(form, 'membership_id'))
    const person = who ? ((await supabase.from('memberships').select('display_name').eq('id', who).maybeSingle()).data as { display_name: string } | null)?.display_name : undefined
    return { conflicts: r.conflicts, person }
  }
  touch(slug, serviceId); return { ok: true }
}

export async function fillAssignment(slug: string, serviceId: string, assignmentId: string, membership: string | null, acknowledge: boolean): Promise<RResult> {
  const { supabase } = await getWorkspace(slug)
  const { data, error } = await supabase.rpc('fill_assignment', { p_assignment: assignmentId, p_membership: membership, p_acknowledge: acknowledge })
  if (error) return { error: rosterError(error) }
  const r = data as Out
  if (!r.ok) return { conflicts: r.conflicts }
  touch(slug, serviceId); return { ok: true }
}

export async function removeAssignment(slug: string, serviceId: string, assignmentId: string): Promise<RResult> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('remove_assignment', { p_assignment: assignmentId })
  if (error) return { error: rosterError(error) }
  touch(slug, serviceId); return { ok: true }
}

export async function updateAssignmentDetails(slug: string, serviceId: string, assignmentId: string, _prev: RResult | undefined, form: FormData): Promise<RResult> {
  const { supabase, ws } = await getWorkspace(slug)
  let call: string | null = null
  if (text(form, 'call_local')) {
    const tz = ((await supabase.from('organisations').select('timezone').eq('id', ws.organisation_id).single()).data as { timezone: string } | null)?.timezone ?? 'UTC'
    call = localToUtcIso(text(form, 'call_local'), tz); if (!call) return { error: 'Check the arrival time.' }
  }
  const { data, error } = await supabase.from('service_assignments').update({ vocal_part: nz(text(form, 'vocal_part')), call_time: call, instructions: nz(text(form, 'instructions')) }).eq('id', assignmentId).select('id')
  if (error) return { error: rosterError(error) }
  if (!data?.length) return { error: 'You do not have permission to do that, or the service is locked.' }
  touch(slug, serviceId); return { ok: true }
}

export async function sendInvitations(slug: string, serviceId: string): Promise<RResult> {
  const { supabase } = await getWorkspace(slug)
  const { data, error } = await supabase.rpc('send_invitations', { p_service: serviceId })
  if (error) return { error: rosterError(error) }
  touch(slug, serviceId); return { ok: true, count: data as number }
}

export async function respond(slug: string, serviceId: string | null, assignmentId: string, status: string, reason?: string): Promise<RResult> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('respond_to_assignment', { p_assignment: assignmentId, p_status: status, p_reason: reason?.trim() || null })
  if (error) return { error: rosterError(error) }
  touch(slug, serviceId ?? undefined); return { ok: true }
}

export async function addUnavailability(slug: string, _prev: RResult | undefined, form: FormData): Promise<RResult> {
  const from = text(form, 'starts_on'), to = text(form, 'ends_on') || from
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return { error: 'Choose the dates.' }
  const { supabase, ws } = await getWorkspace(slug)
  const { data: { user } } = await supabase.auth.getUser()
  const me = (await supabase.from('memberships').select('id').eq('organisation_id', ws.organisation_id).eq('user_id', user?.id ?? '').maybeSingle()).data as { id: string } | null
  if (!me) return { error: 'You are not a member of this church.' }
  const { error } = await supabase.from('member_unavailability').insert({ organisation_id: ws.organisation_id, membership_id: me.id, starts_on: from, ends_on: to })
  if (error) return { error: rosterError(error) }
  touch(slug); return { ok: true }
}

export async function removeUnavailability(slug: string, id: string): Promise<RResult> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.from('member_unavailability').delete().eq('id', id)
  if (error) return { error: rosterError(error) }
  touch(slug); return { ok: true }
}

export async function addPosition(slug: string, _prev: RResult | undefined, form: FormData): Promise<RResult> {
  const name = text(form, 'name'); if (!name) return { error: 'Enter a name.' }
  const { supabase, ws } = await getWorkspace(slug)
  const { error } = await supabase.from('positions').insert({ organisation_id: ws.organisation_id, name, category: text(form, 'category') || 'other' })
  if (error) return { error: rosterError(error) }
  revalidatePath(`/w/${slug}/services/positions`); return { ok: true }
}

export async function archivePosition(slug: string, id: string): Promise<RResult> {
  const { supabase } = await getWorkspace(slug)
  const { data, error } = await supabase.from('positions').update({ archived_at: new Date().toISOString() }).eq('id', id).select('id')
  if (error) return { error: rosterError(error) }
  if (!data?.length) return { error: 'You do not have permission to do that.' }
  revalidatePath(`/w/${slug}/services/positions`); return { ok: true }
}

export async function loadStandardPositions(slug: string): Promise<RResult> {
  const { supabase, ws } = await getWorkspace(slug)
  const { data, error } = await supabase.rpc('seed_standard_positions', { p_org: ws.organisation_id })
  if (error) return { error: rosterError(error) }
  revalidatePath(`/w/${slug}/services/positions`); return { ok: true, count: data as number }
}
