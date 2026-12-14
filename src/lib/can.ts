import type { createClient } from '@/lib/supabase/server'

/** Does this member hold `perm` through a role assigned for the whole organisation? Used only to decide what to SHOW (menus, forms).
 *  The database enforces every action regardless of what this returns. */
export async function holdsOrgPerm(supabase: Awaited<ReturnType<typeof createClient>>, org: string, membershipId: string, perm: string) {
  const { data: a } = await supabase.from('membership_role_assignments').select('role_id,expires_at').eq('organisation_id', org).eq('membership_id', membershipId).eq('scope_type', 'organisation').is('revoked_at', null)
  const now = new Date().toISOString()
  const ids = ((a ?? []) as { role_id: string; expires_at: string | null }[]).filter((x) => !x.expires_at || x.expires_at > now).map((x) => x.role_id)
  if (!ids.length) return false
  const { data } = await supabase.from('role_permissions').select('role_id').eq('permission_key', perm).in('role_id', ids).limit(1)
  return (data ?? []).length > 0
}
