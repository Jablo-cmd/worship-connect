import { getWorkspace } from '@/lib/workspace'
import { MemberRow, type Assignment, type Member } from './member-row'
import { loadScopes } from '@/lib/scopes'
import type { PickRole } from '@/components/role-scope-picker'

type MemberRec = { id: string; display_name: string; status: string; user_id: string | null }
type AssignRec = { id: string; membership_id: string; role_id: string; scope_type: string; campus_id: string | null; ministry_id: string | null; department_id: string | null; team_id: string | null; expires_at: string | null }
type RoleRec = { id: string; name: string; assignable_scopes: string[] }

export default async function MembersPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const [{ data: { user } }, members, assigns, roles, scopes] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from('memberships').select('id,display_name,status,user_id').eq('organisation_id', org).order('display_name'),
    supabase.from('membership_role_assignments').select('id,membership_id,role_id,scope_type,campus_id,ministry_id,department_id,team_id,expires_at').eq('organisation_id', org).is('revoked_at', null),
    supabase.from('roles').select('id,name,assignable_scopes').or(`organisation_id.is.null,organisation_id.eq.${org}`).is('archived_at', null).order('name'),
    loadScopes(supabase, org),
  ])
  const roleList = (roles.data ?? []) as RoleRec[]
  const roleName = new Map(roleList.map((r) => [r.id, r.name]))
  const scopeLabel = new Map(scopes.map((o) => [o.value, o.label]))
  const byMember = new Map<string, Assignment[]>()
  for (const a of (assigns.data ?? []) as AssignRec[]) {
    if (a.expires_at && new Date(a.expires_at) <= new Date()) continue
    const sid = a.campus_id ?? a.ministry_id ?? a.department_id ?? a.team_id
    const label = a.scope_type === 'organisation' ? undefined : (scopeLabel.get(`${a.scope_type}:${sid}`) ?? `${a.scope_type} (archived)`)
    byMember.set(a.membership_id, [...(byMember.get(a.membership_id) ?? []), { id: a.id, role_id: a.role_id, role_name: roleName.get(a.role_id) ?? 'Role', scope_label: label }])
  }
  // Offer every role; the picker narrows scopes by role and the database decides who may grant which (privilege ceiling).
  const pickRoles: PickRole[] = roleList.map((r) => ({ id: r.id, name: r.name, assignable_scopes: r.assignable_scopes }))
  const list: Member[] = ((members.data ?? []) as MemberRec[]).map((m) => ({
    id: m.id, display_name: m.display_name, status: m.status, isMe: m.user_id === user?.id, assignments: byMember.get(m.id) ?? [],
  }))
  return (
    <section className="space-y-3">
      <h1 className="text-xl font-semibold">Members ({list.length})</h1>
      <ul className="space-y-2">{list.map((m) => <MemberRow key={m.id} slug={slug} member={m} roles={pickRoles} scopes={scopes} />)}</ul>
    </section>
  )
}
