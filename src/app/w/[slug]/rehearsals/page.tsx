import Link from 'next/link'
import { PageHero, HeroChip, IconTile } from '@/components/page-hero'
import { SingerArt } from '@/components/art'
import { Icon } from '@/components/icons'
import { getWorkspace } from '@/lib/workspace'
import { fmtWhen } from '@/lib/tz'
import { STATUS } from '@/lib/roster'
import type { MyRehearsal, RAccess, SummaryRow } from '@/lib/rehearsals'
import { NewRehearsalForm } from './forms'
import { MusicTabs } from '@/components/music-tabs'

type Row = { id: string; title: string; starts_at: string; timezone: string; status: string; team_id: string | null; location_text: string | null }

/** Rehearsals. People who may view or manage them see every rehearsal in their scope; everyone else sees the ones they were invited to. */
export default async function RehearsalsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const [accRes, rehRes, mineRes, teamsRes, svcRes, peopleRes, instRes] = await Promise.all([
    supabase.rpc('my_rehearsal_access', { p_org: org }),
    supabase.from('rehearsals').select('id,title,starts_at,timezone,status,team_id,location_text').eq('organisation_id', org).order('starts_at'),
    supabase.rpc('my_rehearsals', { p_org: org }),
    supabase.from('teams').select('id,name').eq('organisation_id', org).is('archived_at', null).order('name'),
    supabase.from('services').select('id,title,starts_at').eq('organisation_id', org).in('status', ['draft', 'published']).gte('starts_at', new Date(new Date().getTime() - 86400000).toISOString()).order('starts_at').limit(30),
    supabase.from('memberships').select('id,display_name').eq('organisation_id', org).eq('status', 'active').order('display_name').limit(500),
    supabase.from('member_instruments').select('instrument').eq('organisation_id', org).limit(500),
  ])
  const access = ((accRes.data ?? []) as RAccess[])[0] ?? { can_view: false, can_manage_org: false, manageable_teams: [], can_record: false }
  const rows = (rehRes.data ?? []) as Row[]
  const mine = new Map(((mineRes.data ?? []) as MyRehearsal[]).map((m) => [m.rehearsal_id, m]))
  const teams = (teamsRes.data ?? []) as { id: string; name: string }[]
  const teamName = new Map(teams.map((t) => [t.id, t.name]))
  const manageable = access.can_manage_org ? teams : teams.filter((t) => access.manageable_teams.includes(t.id))
  const now = new Date()
  const upcoming = rows.filter((r) => new Date(r.starts_at).getTime() >= now.getTime() - 3 * 3600000)
  const past = rows.filter((r) => !upcoming.includes(r)).reverse().slice(0, 20)
  const summary = access.can_view ? (((await supabase.rpc('rehearsal_attendance_summary', { p_org: org, p_team: null })).data ?? []) as SummaryRow[]) : []

  const list = (xs: Row[]) => (
    <ul className="space-y-2">
      {xs.map((r) => {
        const m = mine.get(r.id), st = m ? STATUS[m.response_status] : null
        return (
          <li key={r.id}>
            <Link href={`/w/${slug}/rehearsals/${r.id}`} className="flex items-start gap-3 rounded-xl bg-white p-3 shadow hover:bg-rose-50/40">
              <IconTile name="mic" i={r.status === 'cancelled' ? 5 : 0} size={40} />
              <span className="min-w-0 flex-1"><span className="font-semibold text-indigo-700">{r.title}</span><span className="ml-2 text-sm text-slate-600">{fmtWhen(r.starts_at, r.timezone)}</span>
              {r.team_id && <span className="ml-2 text-xs text-slate-500">{teamName.get(r.team_id)}</span>}
              {r.status === 'cancelled' && <span className="ml-2 rounded bg-red-100 px-2 py-0.5 text-xs text-red-800">Cancelled</span>}
              {r.status === 'completed' && <span className="ml-2 rounded bg-slate-200 px-2 py-0.5 text-xs text-slate-700">Completed</span>}
              {st && r.status === 'scheduled' && <span className={`ml-2 rounded px-2 py-0.5 text-xs ${st.cls}`}>{st.text}</span>}
              {r.location_text && <span className="block text-sm text-slate-600">{r.location_text}</span>}</span>
              <Icon name="arrow" size={18} className="mt-2 shrink-0 text-slate-400" />
            </Link>
          </li>
        )
      })}
    </ul>
  )
  const manageOrg = manageable.length > 0 || access.can_manage_org
  return (
    <div className="space-y-4">
      <PageHero tone="rose" icon="mic" title="Rehearsals" art={<SingerArt className="w-full drop-shadow-2xl" />}
        text={manageOrg ? 'Plan practice times, choose who is invited, and see who has replied.' : 'Your practice times. Open one to say if you are coming. Rehearsals are planned by your choir leader or band director.'}>
        <HeroChip icon="calendar">{upcoming.filter((r) => r.status === 'scheduled').length} coming up</HeroChip>
        {[...mine.values()].filter((m) => m.status === 'scheduled' && (m.response_status === 'pending' || m.needs_reconfirmation)).length > 0 && <HeroChip icon="alert">{[...mine.values()].filter((m) => m.status === 'scheduled' && (m.response_status === 'pending' || m.needs_reconfirmation)).length} waiting for your reply</HeroChip>}
      </PageHero>
      {manageOrg && <NewRehearsalForm slug={slug} people={((peopleRes.data ?? []) as { id: string; display_name: string }[]).map((p) => ({ id: p.id, name: p.display_name }))} instruments={[...new Set(((instRes.data ?? []) as { instrument: string }[]).map((i) => i.instrument))].sort()} teams={manageable} services={((svcRes.data ?? []) as { id: string; title: string; starts_at: string }[]).map((s) => ({ id: s.id, name: s.title }))} orgWide={access.can_manage_org} />}
      <section aria-labelledby="h-up" className="space-y-2">
        <h2 id="h-up" className="font-semibold">Upcoming</h2>
        {upcoming.length ? list(upcoming) : <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">{manageOrg ? 'No upcoming rehearsals. Schedule one above.' : 'You have not been invited to any rehearsals.'}</p>}
      </section>
      {past.length > 0 && <section aria-labelledby="h-past" className="space-y-2"><h2 id="h-past" className="font-semibold text-slate-600">Past</h2>{list(past)}</section>}
      {summary.length > 0 && (
        <section aria-labelledby="h-att" className="space-y-2 rounded-xl bg-white p-4 shadow">
          <h2 id="h-att" className="font-semibold">Attendance, last 90 days</h2>
          <p className="text-xs text-slate-500">For leaders only. Excused absences (illness, leave) are shown separately and never count against anyone.</p>
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead><tr className="border-b border-slate-200 text-xs text-slate-600"><th className="py-1 pr-3">Person</th><th className="pr-3">Rehearsals</th><th className="pr-3">Present</th><th className="pr-3">Late</th><th className="pr-3">Absent</th><th className="pr-3">Excused</th><th>Not recorded</th></tr></thead>
            <tbody>{summary.map((s) => <tr key={s.membership_id} className="border-b border-slate-100"><td className="py-1 pr-3 font-medium">{s.display_name}</td><td>{s.rehearsals}</td><td>{s.present}</td><td>{s.late}</td><td>{s.absent}</td><td>{s.excused}</td><td className="text-slate-500">{s.not_recorded}</td></tr>)}</tbody>
          </table></div>
        </section>
      )}
    </div>
  )
}
