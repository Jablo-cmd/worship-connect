import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getMyMembership, getWorkspace } from '@/lib/workspace'
import { AddMember, RosterRow } from './roster-ui'

type TM = { id: string; membership_id: string; status: 'active' | 'inactive' | 'alumni'; joined_on: string }

export default async function TeamRoster({ params }: { params: Promise<{ slug: string; teamId: string }> }) {
  const { slug, teamId } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const { data: team } = await supabase.from('teams').select('id,name,category,archived_at').eq('organisation_id', org).eq('id', teamId).maybeSingle()
  if (!team) notFound()
  const [tms, members, me] = await Promise.all([
    supabase.from('team_memberships').select('id,membership_id,status,joined_on').eq('team_id', teamId).order('joined_on'),
    supabase.from('memberships').select('id,display_name').eq('organisation_id', org).eq('status', 'active').order('display_name'),
    getMyMembership(supabase, org),
  ])
  const name = new Map(((members.data ?? []) as { id: string; display_name: string }[]).map((m) => [m.id, m.display_name]))
  const roster = (tms.data ?? []) as TM[]
  const onTeam = new Set(roster.map((r) => r.membership_id))
  const candidates = [...name].filter(([id]) => !onTeam.has(id)).map(([id, n]) => ({ id, name: n }))
  const groups: [string, TM[]][] = [['Active', roster.filter((r) => r.status === 'active')], ['Inactive', roster.filter((r) => r.status === 'inactive')], ['Alumni', roster.filter((r) => r.status === 'alumni')]]
  return (
    <section className="space-y-4">
      <Link href={`/w/${slug}/teams`} className="text-sm text-indigo-700">&larr; All teams</Link>
      <div><h1 className="text-xl font-semibold">{team.name}</h1>
        <p className="text-sm text-slate-600">{team.category}{team.archived_at ? ' · archived' : ''}</p></div>
      <div className="rounded-xl bg-white p-4 shadow"><AddMember slug={slug} teamId={teamId} candidates={candidates} /></div>
      {groups.map(([label, rows]) => rows.length > 0 && (
        <div key={label} className="space-y-2">
          <h2 className="font-semibold">{label} ({rows.length})</h2>
          <ul className="space-y-2">
            {rows.map((r) => <RosterRow key={r.id} slug={slug} teamId={teamId} id={r.id} name={name.get(r.membership_id) ?? 'Former member'} status={r.status} joined={r.joined_on} isMe={r.membership_id === me?.id} />)}
          </ul>
        </div>
      ))}
      {!roster.length && <p className="text-slate-600">No one is on this team yet.</p>}
    </section>
  )
}
