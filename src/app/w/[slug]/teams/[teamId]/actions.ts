'use server'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { friendlyError, getWorkspace } from '@/lib/workspace'

type Result = { error?: string; ok?: boolean }
const DENIED = 'You do not have permission to do that.'

export async function addToTeam(slug: string, teamId: string, membershipId: string): Promise<Result> {
  if (!membershipId) return { error: 'Choose a member.' }
  const { supabase, ws } = await getWorkspace(slug)
  const { error } = await supabase.from('team_memberships').insert({ organisation_id: ws.organisation_id, team_id: teamId, membership_id: membershipId })
  if (error) return { error: friendlyError(error) }
  revalidatePath(`/w/${slug}/teams/${teamId}`)
  return { ok: true }
}

export async function setTeamStatus(slug: string, teamId: string, id: string, status: 'active' | 'inactive' | 'alumni'): Promise<Result> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('team_memberships').update({ status }).eq('id', id).select('id')
  if (error) return { error: friendlyError(error) }
  if (!data?.length) return { error: DENIED }                       // RLS filtered the row out
  revalidatePath(`/w/${slug}/teams/${teamId}`)
  return { ok: true }
}

export async function removeFromTeam(slug: string, teamId: string, id: string): Promise<Result> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('team_memberships').delete().eq('id', id).select('id')
  if (error) return { error: friendlyError(error) }
  if (!data?.length) return { error: DENIED }
  revalidatePath(`/w/${slug}/teams/${teamId}`)
  return { ok: true }
}
