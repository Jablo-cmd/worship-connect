import { getWorkspace } from '@/lib/workspace'
import { MemberRow, type Assignment, type Member, type RoleOpt } from './member-row'

type MemberRec = { id: string; display_name: string; status: string; user_id: string | null }
type AssignRec = { id: string; membership_id: string; role_id: string }
type RoleRec = { id: string; name: string; assignable_scopes: string[] }

export default async function MembersPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const [{ data: { user } }, members, assigns, roles] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from('memberships').select('id,display_name,status,user_id').eq('organisation_id', org).order('display_name'),
    supabase.from('membership_role_assignments').select('id,membership_id,role_id').eq('organisation_id', org).eq('scope_type', 'organisation').is('revoked_at', null),
    supabase.from('roles').select('id,name,assignable_scopes').or(`organisation_id.is.null,organisation_id.eq.${org}`).is('archived_at', null).order('name'),
  ])
  const roleList = (roles.data ?? []) as RoleRec[]
  const roleName = new Map(roleList.map((r) => [r.id, r.name]))
  const byMember = new Map<string, Assignment[]>()
  for (const a of (assigns.data ?? []) as AssignRec[]) {
    byMember.set(a.membership_id, [...(byMember.get(a.membership_id) ?? []), { id: a.id, role_id: a.role_id, role_name: roleName.get(a.role_id) ?? 'Role' }])
  }
  // Offer organisation-scope roles; the database still decides who may grant which (privilege ceiling).
  const assignable: RoleOpt[] = roleList.filter((r) => r.assignable_scopes.includes('organisation')).map((r) => ({ id: r.id, name: r.name }))
  const list: Member[] = ((members.data ?? []) as MemberRec[]).map((m) => ({
    id: m.id, display_name: m.display_name, status: m.status, isMe: m.user_id === user?.id, assignments: byMember.get(m.id) ?? [],
  }))
  return (
    <section className="space-y-3">
      <h1 className="text-xl font-semibold">Members ({list.length})</h1>
      <ul className="space-y-2">{list.map((m) => <MemberRow key={m.id} slug={slug} member={m} assignable={assignable} />)}</ul>
    </section>
  )
}
