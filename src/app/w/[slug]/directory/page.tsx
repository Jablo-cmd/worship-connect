import Link from 'next/link'
import { PageHero, HeroLink, HeroChip } from '@/components/page-hero'
import { getDisplayNumbers, getWorkspace } from '@/lib/workspace'

type Mem = { id: string; display_name: string }
type Contact = { membership_id: string; phone: string | null; contact_email: string | null }

/** Shows only what the database lets this viewer see: team lists follow the church's directory setting and
 *  contact details appear only for members the viewer may contact (RLS), so missing data is simply not shown. */
export default async function DirectoryPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ q?: string; team?: string }> }) {
  const { slug } = await params
  const { q = '', team = '' } = await searchParams
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const [members, teams, tms, roles, assigns, contacts, numbers] = await Promise.all([
    supabase.from('memberships').select('id,display_name').eq('organisation_id', org).eq('status', 'active').order('display_name'),
    supabase.from('teams').select('id,name').eq('organisation_id', org).is('archived_at', null).order('name'),
    supabase.from('team_memberships').select('team_id,membership_id').eq('organisation_id', org).eq('status', 'active'),
    supabase.from('roles').select('id,name').or(`organisation_id.is.null,organisation_id.eq.${org}`).eq('show_in_directory', true),
    supabase.from('membership_role_assignments').select('membership_id,role_id,expires_at').eq('organisation_id', org).is('revoked_at', null),
    supabase.from('membership_contacts').select('membership_id,phone,contact_email').eq('organisation_id', org),
    getDisplayNumbers(supabase, org),   // the database returns only the numbers this viewer may see
  ])
  const teamName = new Map(((teams.data ?? []) as { id: string; name: string }[]).map((t) => [t.id, t.name]))
  const roleName = new Map(((roles.data ?? []) as { id: string; name: string }[]).map((r) => [r.id, r.name]))
  const teamsOf = new Map<string, string[]>(), rolesOf = new Map<string, Set<string>>(), onTeam = new Set<string>()
  for (const r of (tms.data ?? []) as { team_id: string; membership_id: string }[]) {
    if (r.team_id === team) onTeam.add(r.membership_id)
    const n = teamName.get(r.team_id); if (n) teamsOf.set(r.membership_id, [...(teamsOf.get(r.membership_id) ?? []), n])
  }
  for (const a of (assigns.data ?? []) as { membership_id: string; role_id: string; expires_at: string | null }[]) {
    const n = roleName.get(a.role_id); if (!n || (a.expires_at && new Date(a.expires_at) <= new Date())) continue
    rolesOf.set(a.membership_id, (rolesOf.get(a.membership_id) ?? new Set()).add(n))
  }
  const contactOf = new Map(((contacts.data ?? []) as Contact[]).map((c) => [c.membership_id, c]))
  const oracleOf = new Map([...numbers].map(([k, v]) => [k, v.display_number]))
  const needle = q.trim().toLowerCase()
  const list = ((members.data ?? []) as Mem[]).filter((m) => (!needle || m.display_name.toLowerCase().includes(needle) || (oracleOf.get(m.id) ?? '').toLowerCase() === needle.replace(/^#/, '')) && (!team || onTeam.has(m.id)))
  const showTeams = (tms.data ?? []).length > 0 || !(teams.data ?? []).length
  return (
    <section className="space-y-4">
      <PageHero compact tone="amber" icon="id" title="Directory" text="Phone numbers and emails of the people you work with." />
      <form className="flex flex-wrap items-end gap-2" role="search">
        <label className="text-sm">Search by name or member number
          <input name="q" defaultValue={q} className="mt-1 block rounded border border-slate-300 px-3 py-1.5 text-sm" /></label>
        {showTeams && (
          <label className="text-sm">Team
            <select name="team" defaultValue={team} className="mt-1 block rounded border border-slate-300 px-3 py-1.5 text-sm">
              <option value="">All teams</option>
              {[...teamName].map(([id, n]) => <option key={id} value={id}>{n}</option>)}
            </select></label>
        )}
        <button className="rounded bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white">Filter</button>
        {(q || team) && <Link href={`/w/${slug}/directory`} className="text-sm text-indigo-700">Clear</Link>}
      </form>
      <p className="text-sm text-slate-500">{list.length} {list.length === 1 ? 'person' : 'people'}</p>
      <ul className="space-y-2">
        {list.map((m) => {
          const c = contactOf.get(m.id)
          return (
            <li key={m.id} className="space-y-1 rounded-xl bg-white p-4 shadow">
              <p className="font-medium">{m.display_name}{oracleOf.get(m.id) && <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-normal text-slate-700" title="Member number">{oracleOf.get(m.id)}</span>}</p>
              <div className="flex flex-wrap gap-2 text-xs">
                {[...(rolesOf.get(m.id) ?? [])].map((r) => <span key={r} className="rounded-full bg-indigo-50 px-2 py-0.5 text-indigo-800">{r}</span>)}
                {(teamsOf.get(m.id) ?? []).map((t) => <span key={t} className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">{t}</span>)}
              </div>
              {c && (c.phone || c.contact_email) && <p className="text-sm text-slate-600">{[c.phone, c.contact_email].filter(Boolean).join(' · ')}</p>}
            </li>
          )
        })}
        {!list.length && <li className="text-slate-600">No one matches.</li>}
      </ul>
    </section>
  )
}
