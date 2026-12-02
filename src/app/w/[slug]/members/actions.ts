'use server'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { friendlyError } from '@/lib/workspace'

type Result = { error?: string; ok?: boolean }

export async function setStatus(slug: string, membership: string, to: 'active' | 'suspended' | 'removed'): Promise<Result> {
  const supabase = await createClient()
  const { error } = await supabase.rpc('set_membership_status', { p_membership: membership, p_to: to })
  if (error) return { error: friendlyError(error) }
  revalidatePath(`/w/${slug}/members`)
  return { ok: true }
}

export async function assignRole(slug: string, membership: string, role: string): Promise<Result> {
  const supabase = await createClient()
  const { error } = await supabase.rpc('assign_role', { p_membership: membership, p_role: role, p_scope_type: 'organisation' })
  if (error) return { error: friendlyError(error) }
  revalidatePath(`/w/${slug}/members`)
  return { ok: true }
}

export async function revokeRole(slug: string, assignment: string): Promise<Result> {
  const supabase = await createClient()
  const { error } = await supabase.rpc('revoke_role', { p_assignment: assignment })
  if (error) return { error: friendlyError(error) }
  revalidatePath(`/w/${slug}/members`)
  return { ok: true }
}
