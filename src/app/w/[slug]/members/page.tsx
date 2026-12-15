import { getDisplayNumbers, getWorkspace } from '@/lib/workspace'
import { PageHero, HeroLink, HeroChip } from '@/components/page-hero'
import { MemberRow, type Assignment, type Member } from './member-row'
import { loadScopes } from '@/lib/scopes'
import type { PickRole } from '@/components/role-scope-picker'

type MemberRec = { id: string; display_name: string; status: string; user_id: string | null }
type AssignRec = { id: string; membership_id: string; role_id: string; scope_type: string; campus_id: string | null; ministry_id: string | null; department_id: string | null; team_id: string | null; expires_at: string | null }
type RoleRec = { id: string; name: string; assignable_scopes: string[] }

export default async function MembersPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ q?: string }> }) {
  const { slug } = await params
  const { q = '' } = await searchParams
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const [{ data: { user } }, numbers, members, assigns, roles, scopes] = await Promise.all([
    supabase.auth.getUser(),
    getDisplayNumbers(supabase, org),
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
  const oracleOf = new Map([...numbers].map(([k, v]) => [k, v.display_number]))
  const needle = q.trim().toLowerCase()
  const list: Member[] = ((members.data ?? []) as MemberRec[]).filter((m) => !needle || m.display_name.toLowerCase().includes(needle) || (oracleOf.get(m.id) ?? '').toLowerCase() === needle.replace(/^#/, '')).map((m) => ({
    id: m.id, oracle: oracleOf.get(m.id), display_name: m.display_name, status: m.status, isMe: m.user_id === user?.id, assignments: byMember.get(m.id) ?? [],
  }))
  return (
    <section className="space-y-3">
      <PageHero compact tone="amber" icon="users" title={<>Members ({list.length})</>} text="Everyone in the group, with their teams and roles." />
      <form role="search" className="flex items-end gap-2">
        <label className="text-sm">Search by name or member number
          <input name="q" defaultValue={q} className="mt-1 block rounded border border-slate-300 px-3 py-1.5 text-sm" /></label>
        <button className="rounded bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white">Search</button>
      </form>
      <ul className="space-y-2">{list.map((m) => <MemberRow key={m.id} slug={slug} member={m} roles={pickRoles} scopes={scopes} />)}</ul>
    </section>
  )
}
