import { getWorkspace } from '@/lib/workspace'
import { InviteForm, PendingInvite } from './invite-ui'
import { loadScopes } from '@/lib/scopes'

type InviteRec = { id: string; email: string; role_id: string | null; scope_type: string; campus_id: string | null; ministry_id: string | null; department_id: string | null; team_id: string | null; expires_at: string }
type RoleRec = { id: string; name: string; system_key: string | null; assignable_scopes: string[] }

export default async function InvitationsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const [invites, roles, scopes] = await Promise.all([
    supabase.from('invitations').select('id,email,role_id,scope_type,campus_id,ministry_id,department_id,team_id,expires_at').eq('organisation_id', org).eq('status', 'pending').gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }),
    supabase.from('roles').select('id,name,system_key,assignable_scopes').or(`organisation_id.is.null,organisation_id.eq.${org}`).is('archived_at', null).order('name'),
    loadScopes(supabase, org),
  ])
  const roleList = (roles.data ?? []) as RoleRec[]
  const roleName = new Map(roleList.map((r) => [r.id, r.name]))
  const scopeLabel = new Map(scopes.map((o) => [o.value, o.label]))
  // Every role except the implicit default and Owner; the database enforces who may grant what.
  const options = roleList.filter((r) => r.system_key !== 'member' && r.system_key !== 'owner')
  return (
    <section className="space-y-6">
      <InviteForm slug={slug} scopes={scopes} roles={options.map((r) => ({ id: r.id, name: r.name, assignable_scopes: r.assignable_scopes }))} />
      <div className="space-y-3">
        <h1 className="text-xl font-semibold">Pending invitations</h1>
        <ul className="space-y-2">
          {((invites.data ?? []) as InviteRec[]).map((i) => (
            <PendingInvite key={i.id} slug={slug} id={i.id} email={i.email} roleName={(i.role_id ? roleName.get(i.role_id) ?? 'Role' : 'Member') + (i.scope_type === 'organisation' ? '' : ` · ${scopeLabel.get(`${i.scope_type}:${i.campus_id ?? i.ministry_id ?? i.department_id ?? i.team_id}`) ?? i.scope_type}`)}
              expires={new Date(i.expires_at).toISOString().slice(0, 10)} />
          ))}
          {!invites.data?.length && <li className="text-slate-600">No pending invitations.</li>}
        </ul>
      </div>
    </section>
  )
}
