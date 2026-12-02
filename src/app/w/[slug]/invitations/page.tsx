import { getWorkspace } from '@/lib/workspace'
import { InviteForm, PendingInvite } from './invite-ui'

type InviteRec = { id: string; email: string; role_id: string | null; expires_at: string }
type RoleRec = { id: string; name: string; system_key: string | null; assignable_scopes: string[] }

export default async function InvitationsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const [invites, roles] = await Promise.all([
    supabase.from('invitations').select('id,email,role_id,expires_at').eq('organisation_id', org).eq('status', 'pending').gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }),
    supabase.from('roles').select('id,name,system_key,assignable_scopes').or(`organisation_id.is.null,organisation_id.eq.${org}`).is('archived_at', null).order('name'),
  ])
  const roleList = (roles.data ?? []) as RoleRec[]
  const roleName = new Map(roleList.map((r) => [r.id, r.name]))
  // Organisation-scope roles other than the implicit default; the database enforces who may grant what.
  const options = roleList.filter((r) => r.assignable_scopes.includes('organisation') && r.system_key !== 'member' && r.system_key !== 'owner')
  return (
    <section className="space-y-6">
      <InviteForm slug={slug} roles={options.map((r) => ({ id: r.id, name: r.name }))} />
      <div className="space-y-3">
        <h1 className="text-xl font-semibold">Pending invitations</h1>
        <ul className="space-y-2">
          {((invites.data ?? []) as InviteRec[]).map((i) => (
            <PendingInvite key={i.id} slug={slug} id={i.id} email={i.email} roleName={i.role_id ? roleName.get(i.role_id) ?? 'Role' : 'Member'}
              expires={new Date(i.expires_at).toISOString().slice(0, 10)} />
          ))}
          {!invites.data?.length && <li className="text-slate-600">No pending invitations.</li>}
        </ul>
      </div>
    </section>
  )
}
