'use server'
import { revalidatePath } from 'next/cache'
import { networkError } from '@/lib/network'
import { getWorkspace } from '@/lib/workspace'

export type Result = { error?: string; ok?: boolean; token?: string; label?: string }
const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim()
const refresh = (slug: string) => { revalidatePath(`/w/${slug}/network`); revalidatePath(`/w/${slug}`) }

export async function createNetwork(slug: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const name = text(form, 'name'); if (!name) return { error: 'Enter the name of your ministry network.' }
  const { supabase, ws } = await getWorkspace(slug)
  const { error } = await supabase.rpc('create_church_group', { p_org: ws.organisation_id, p_name: name })
  if (error) return { error: networkError(error) }
  refresh(slug); return { ok: true }
}

/** The raw code is returned ONCE here and never stored; the Owner passes it to the branch's Owner. */
export async function inviteBranch(slug: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const label = text(form, 'label'); if (!label) return { error: 'Enter the branch name, for example Boksburg.' }
  const { supabase, ws } = await getWorkspace(slug)
  const { data, error } = await supabase.rpc('create_branch_invitation', { p_org: ws.organisation_id, p_label: label })
  if (error) return { error: networkError(error) }
  refresh(slug); return { ok: true, token: (data as { token: string }[])[0].token, label }
}

export async function revokeInvite(slug: string, id: string): Promise<Result> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('revoke_branch_invitation', { p_invitation: id })
  if (error) return { error: networkError(error) }
  refresh(slug); return { ok: true }
}

export async function joinNetwork(slug: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const code = text(form, 'code'); if (!code) return { error: 'Enter the code from your head office.' }
  const { supabase, ws } = await getWorkspace(slug)
  const { error } = await supabase.rpc('accept_branch_invitation', { p_org: ws.organisation_id, p_token: code })
  if (error) return { error: networkError(error) }
  refresh(slug); return { ok: true }
}

export async function leaveNetwork(slug: string): Promise<Result> {
  const { supabase, ws } = await getWorkspace(slug)
  const { error } = await supabase.rpc('leave_church_group', { p_org: ws.organisation_id })
  if (error) return { error: networkError(error) }
  refresh(slug); return { ok: true }
}

export async function removeBranch(slug: string, branch: string): Promise<Result> {
  const { supabase, ws } = await getWorkspace(slug)
  const { error } = await supabase.rpc('remove_branch', { p_org: ws.organisation_id, p_branch: branch })
  if (error) return { error: networkError(error) }
  refresh(slug); return { ok: true }
}

export async function setLive(slug: string, live: boolean, _prev: Result | undefined, form: FormData): Promise<Result> {
  const { supabase, ws } = await getWorkspace(slug)
  const hours = Number(text(form, 'hours') || '4')
  const { error } = await supabase.rpc('set_live_status', { p_org: ws.organisation_id, p_live: live, p_title: text(form, 'title') || null, p_hours: Number.isFinite(hours) ? hours : 4 })
  if (error) return { error: networkError(error) }
  refresh(slug); return { ok: true }
}
