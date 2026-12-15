import { notFound, redirect } from 'next/navigation'
import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'

export type Workspace = { organisation_id: string; name: string; slug: string; my_status: string; mfa_required: boolean; mfa_satisfied: boolean }

/** Department kinds (departments.space). `music` opens the worship tools; the others are empty spaces until their modules exist. */
export const SPACES = ['music', 'finance', 'operations', 'media', 'pastoral', 'general'] as const
export const SPACE_LABEL: Record<string, string> = { music: 'Music', finance: 'Finance', operations: 'Operations', media: 'Media', pastoral: 'Pastoral care', general: 'General' }

/** Resolves the caller's ACTIVE workspace by slug. Visibility is enforced by the database, not by this lookup.
 *  Department members whose session has not passed the second factor are sent to /mfa. This redirect is only the friendly
 *  path: the database already returns nothing for such a session, so skipping it would show an empty church, not data. */
const myWorkspaces = cache(async () => { const supabase = await createClient(); const { data } = await supabase.rpc('my_workspaces'); return (data ?? []) as Workspace[] })
export async function getWorkspace(slug: string) {
  const supabase = await createClient()
  const data = await myWorkspaces()
  const ws = data.find((w) => w.slug === slug && w.my_status === 'active')
  if (!ws) notFound()
  if (ws.mfa_required && !ws.mfa_satisfied) redirect(`/mfa?next=${encodeURIComponent(`/w/${slug}`)}`)
  return { supabase, ws }
}

/** Maps the database's generic errors to messages that do not reveal why access was denied. */
export function friendlyError(error: { message: string; code?: string }): string {
  if (error.code === '42501') return 'You do not have permission to do that.'
  if (error.message.includes('already_member')) return 'That person is already a member.'
  if (error.code === '23505') return 'That already exists (for example a duplicate name or an identical role).'
  if (error.code === '23503' || error.code === '23514') return 'That parent is not valid for this item.'
  if (error.message.includes('throttled')) return 'Please wait a minute before resending.'
  if (error.message.includes('last_owner') || error.message.toLowerCase().includes('last owner')) return 'A workspace must keep at least one owner.'
  return 'Something went wrong. Please try again.'
}

/** The caller's own active membership id in this workspace (RLS always shows a user their own row). */
export const getMyMembership = cache(async (supabase: Awaited<ReturnType<typeof createClient>>, org: string) => {
  const { data: { user } } = await supabase.auth.getUser()
  const { data } = await supabase.from('memberships').select('id,display_name,home_campus_id,craft').eq('organisation_id', org).eq('user_id', user?.id ?? '').maybeSingle()
  return data as { id: string; display_name: string; home_campus_id: string | null; craft: string | null } | null
})

/** Member numbers as people read them: department code + oracle number (for example M54992 or US54992). The database returns
 *  only the numbers this viewer may see (their own, and those of people whose contact details they may see). */
export async function getDisplayNumbers(supabase: Awaited<ReturnType<typeof createClient>>, org: string) {
  const { data } = await supabase.rpc('member_display_numbers', { p_org: org })
  return new Map(((data ?? []) as { membership_id: string; display_number: string; department_name: string | null }[]).map((r) => [r.membership_id, r]))
}

/** The caller's own member number in this church, with its department code. */
export async function getMyOracle(supabase: Awaited<ReturnType<typeof createClient>>, membershipId: string, org?: string) {
  if (!org) return null
  return (await getDisplayNumbers(supabase, org)).get(membershipId)?.display_number ?? null
}

/** True for anyone who holds a role beyond the plain `member` role in this church (leaders, pastors, directors, owners…).
 *  Used only to decide which menu links to show: the database still decides what each person may actually see or do. */
export const isLeader = cache(async (supabase: Awaited<ReturnType<typeof createClient>>, org: string, membershipId: string) => {
  const { data } = await supabase.from('membership_role_assignments').select('roles(system_key)').eq('organisation_id', org).eq('membership_id', membershipId).is('revoked_at', null)
  return ((data ?? []) as unknown as { roles: { system_key: string | null } | null }[]).some((a) => a.roles?.system_key !== 'member')
})
