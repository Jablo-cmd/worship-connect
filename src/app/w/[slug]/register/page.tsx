import Link from 'next/link'
import { PageHero, HeroLink, HeroChip } from '@/components/page-hero'
import { getWorkspace } from '@/lib/workspace'
import { fmtWhen } from '@/lib/tz'
import { BAND, PERIODS, SCORING_RULE, type OverviewRow, type ScoreRow } from '@/lib/attendance'
import type { RAccess } from '@/lib/rehearsals'
import { Dots, MyAttendanceCard, ScoreBar } from '@/components/attendance-bits'
import { RegisterRoster } from './roster'

const since = (days: number) => new Date(new Date().getTime() - days * 86400000).toISOString().slice(0, 10)

/** The team register. Everyone sees their own score; people who may record or view attendance for a team also mark the register and
 *  see the team's consistency ranking. The database decides every one of those rights. */
export default async function RegisterPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ team?: string; r?: string; days?: string }> }) {
  const { slug } = await params
  const sp = await searchParams
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const days = (PERIODS as readonly number[]).includes(Number(sp.days)) ? Number(sp.days) : 90

  const [accRes, teamsRes, mineRes] = await Promise.all([
    supabase.rpc('my_rehearsal_access', { p_org: org }),
    supabase.from('teams').select('id,name').eq('organisation_id', org).is('archived_at', null).order('name'),
    supabase.rpc('my_attendance', { p_org: org, p_since: since(days) }),
  ])
  const access = ((accRes.data ?? []) as RAccess[])[0] ?? { can_view: false, can_manage_org: false, manageable_teams: [], can_record: false }
  const allTeams = (teamsRes.data ?? []) as { id: string; name: string }[]
  const teams = access.can_manage_org || access.can_view ? allTeams : allTeams.filter((t) => access.manageable_teams.includes(t.id))
  const team = teams.find((t) => t.id === sp.team) ?? teams[0]
  const mine = ((mineRes.data ?? []) as ScoreRow[])[0]

  let scores: ScoreRow[] = [], overview: OverviewRow[] = [], roster: { id: string; name: string; status: string | null }[] = [], selected: OverviewRow | undefined
  if (team) {
    const [s, o] = await Promise.all([
      supabase.rpc('team_attendance_scores', { p_org: org, p_team: team.id, p_since: since(days) }),
      supabase.rpc('register_overview', { p_org: org, p_team: team.id, p_days: Math.min(days, 60) }),
    ])
    scores = (s.data ?? []) as ScoreRow[]; overview = (o.data ?? []) as OverviewRow[]
    selected = overview.find((x) => x.rehearsal_id === sp.r) ?? overview.find((x) => x.marked < x.participants) ?? overview[0]
    if (selected) {
      const [parts, att, names] = await Promise.all([
        supabase.from('rehearsal_participants').select('membership_id').eq('rehearsal_id', selected.rehearsal_id),
        supabase.from('attendance_records').select('membership_id,status').eq('rehearsal_id', selected.rehearsal_id),
        supabase.from('memberships').select('id,display_name').eq('organisation_id', org),
      ])
      const nm = new Map(((names.data ?? []) as { id: string; display_name: string }[]).map((m) => [m.id, m.display_name]))
      const st = new Map(((att.data ?? []) as { membership_id: string; status: string }[]).map((a) => [a.membership_id, a.status]))
      roster = ((parts.data ?? []) as { membership_id: string }[]).map((p) => ({ id: p.membership_id, name: nm.get(p.membership_id) ?? 'Member', status: st.get(p.membership_id) ?? null }))
        .sort((a, b) => a.name.localeCompare(b.name))
    }
  }
  const q = (over: Record<string, string>) => { const u = new URLSearchParams({ team: team?.id ?? '', days: String(days), ...(selected ? { r: selected.rehearsal_id } : {}), ...over }); return `/w/${slug}/register?${u}` }
  const flagged = scores.filter((s) => s.band === 'at_risk' || s.band === 'irregular')

  return (
    <section className="space-y-4">
      <PageHero compact tone="rose" icon="clipboard" title="Register and attendance" text="Mark who came to rehearsal, and see who attends consistently." />

      <div className="flex flex-wrap gap-1 text-sm" role="group" aria-label="Period">
        {PERIODS.map((p) => <Link key={p} href={q({ days: String(p), r: '' })} className={`rounded px-3 py-1 ${p === days ? 'bg-indigo-600 text-white' : 'bg-white shadow hover:bg-slate-50'}`}>{p === 365 ? 'Year' : `${p} days`}</Link>)}
      </div>

      <MyAttendanceCard row={mine} days={days} />

      {team ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link href={`/w/${slug}/register/report?days=${days}`} className="rounded bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white">Printable report for the director</Link>
            <Link href={`/w/${slug}/register/report?days=${days}&team=${team.id}`} className="text-sm text-indigo-700 underline">Report for {team.name} only</Link>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">Team</span>
            {teams.map((t) => <Link key={t.id} href={q({ team: t.id, r: '' })} className={`rounded-full px-3 py-1 text-sm ${t.id === team.id ? 'bg-indigo-600 text-white' : 'bg-white shadow hover:bg-slate-50'}`}>{t.name}</Link>)}
          </div>

          <section aria-labelledby="h-mark" className="space-y-3">
            <h2 id="h-mark" className="font-semibold">Mark the register: {team.name}</h2>
            {overview.length === 0 ? <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">No rehearsals for this team in the last {Math.min(days, 60)} days. Schedule one under Rehearsals and invite the team; it will appear here.</p> : (
              <>
                <ul className="flex flex-wrap gap-2">
                  {overview.map((o) => {
                    const done = o.participants > 0 && o.marked >= o.participants
                    return (
                      <li key={o.rehearsal_id}>
                        <Link href={q({ r: o.rehearsal_id })} className={`block rounded-lg border px-3 py-2 text-sm ${o.rehearsal_id === selected?.rehearsal_id ? 'border-indigo-600 bg-indigo-50' : 'border-slate-200 bg-white'}`}>
                          <span className="font-medium">{o.title}</span><span className="ml-2 text-xs text-slate-600">{fmtWhen(o.starts_at, o.timezone)}</span>
                          <span className={`ml-2 rounded px-2 py-0.5 text-xs ${done ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{done ? 'Marked' : `${o.marked}/${o.participants} marked`}</span>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
                {selected && (roster.length === 0
                  ? <p className="text-sm text-slate-600">Nobody is invited to this rehearsal yet. Open it under Rehearsals and invite the team.</p>
                  : <RegisterRoster key={selected.rehearsal_id} slug={slug} rehearsal={selected.rehearsal_id} rows={roster} />)}
              </>
            )}
          </section>

          <section aria-labelledby="h-rank" className="space-y-2">
            <h2 id="h-rank" className="font-semibold">Consistency: {team.name} <span className="text-xs font-normal text-slate-500">last {days} days</span></h2>
            {flagged.length > 0 && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{flagged.length} {flagged.length === 1 ? 'member has' : 'members have'} irregular attendance: {flagged.map((f) => f.display_name).join(', ')}.</p>}
            {scores.length === 0 ? <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">Scores appear once rehearsals have taken place and the register is marked.</p> : (
              <div className="overflow-x-auto rounded-xl bg-white shadow">
                <table className="w-full text-left text-sm">
                  <thead><tr className="border-b border-slate-200 text-xs uppercase text-slate-500"><th className="p-3">#</th><th>Member</th><th>Score</th><th>Rating</th><th>Streak</th><th>Last 5</th><th>Present</th><th>Late</th><th>Absent</th><th>Excused</th><th>Not marked</th></tr></thead>
                  <tbody>
                    {scores.map((s, i) => (
                      <tr key={s.membership_id} className="border-b border-slate-100">
                        <td className="p-3 text-slate-500">{s.score == null ? '–' : i + 1}</td>
                        <td className="pr-3 font-medium">{s.display_name}</td>
                        <td><ScoreBar score={s.score} band={s.band} /></td>
                        <td><span className={`rounded px-2 py-0.5 text-xs font-medium ${BAND[s.band]?.cls}`}>{BAND[s.band]?.label}</span></td>
                        <td>{s.streak}</td>
                        <td><Dots recent={s.recent} /></td>
                        <td>{s.present}</td><td>{s.late}</td><td>{s.absent}</td><td>{s.excused}</td><td className="text-slate-500">{s.not_recorded}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-xs text-slate-500">{SCORING_RULE} A rating needs at least 3 counted rehearsals. 85+ consistent, 70 to 84 steady, 50 to 69 irregular, under 50 needs a conversation.</p>
          </section>
        </>
      ) : (
        <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">The register for each team is marked by its leader. You will see your own score above as soon as rehearsals are marked.</p>
      )}
    </section>
  )
}
