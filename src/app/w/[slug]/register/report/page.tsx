import Link from 'next/link'
import { getWorkspace } from '@/lib/workspace'
import { BAND, PERIODS, SCORING_RULE, type ScoreRow } from '@/lib/attendance'
import { PrintButton } from '../../services/[serviceId]/print/print-button'

const isoDay = (d: Date) => d.toISOString().slice(0, 10)

/** Printable attendance report for the music director. It lists every team the viewer may see scores for (the database decides which),
 *  one section per team, plus a summary and a follow-up list. Nothing here is computed in the browser: it is the same score as the register. */
export default async function AttendanceReport({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ days?: string; team?: string }> }) {
  const { slug } = await params
  const sp = await searchParams
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const days = (PERIODS as readonly number[]).includes(Number(sp.days)) ? Number(sp.days) : 90
  const to = new Date(), from = new Date(to.getTime() - days * 86400000)

  const [{ data: teamRows }, { data: org1 }] = await Promise.all([
    supabase.from('teams').select('id,name').eq('organisation_id', org).is('archived_at', null).order('name'),
    supabase.from('organisations').select('timezone').eq('id', org).single(),
  ])
  const tz = (org1 as { timezone: string } | null)?.timezone ?? 'UTC'
  const all = (teamRows ?? []) as { id: string; name: string }[]
  const wanted = sp.team ? all.filter((t) => t.id === sp.team) : all

  // One call per team; a team the viewer may not see scores for simply returns an error and is left out.
  const sections = (await Promise.all(wanted.map(async (t) => {
    const { data, error } = await supabase.rpc('team_attendance_scores', { p_org: org, p_team: t.id, p_since: isoDay(from) })
    return error ? null : { team: t, rows: (data ?? []) as ScoreRow[] }
  }))).filter((s): s is { team: { id: string; name: string }; rows: ScoreRow[] } => !!s && s.rows.length > 0)

  const fmt = (d: Date) => new Intl.DateTimeFormat('en-ZA', { timeZone: tz, day: 'numeric', month: 'long', year: 'numeric' }).format(d)
  const avg = (rows: ScoreRow[]) => { const v = rows.filter((r) => r.score != null).map((r) => r.score as number); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null }
  const count = (rows: ScoreRow[], b: string) => rows.filter((r) => r.band === b).length
  const followUp = sections.flatMap((s) => s.rows.filter((r) => r.band === 'at_risk' || r.band === 'irregular').map((r) => ({ ...r, team: s.team.name })))
    .sort((a, b) => (a.score ?? 0) - (b.score ?? 0))
  const unmarked = sections.reduce((n, s) => n + s.rows.reduce((m, r) => m + r.not_recorded, 0), 0)
  const th = 'border-b border-slate-400 py-1 pr-2 text-left text-[11px] font-semibold uppercase'
  const td = 'border-b border-slate-200 py-1 pr-2 tabular-nums'

  return (
    <div className="space-y-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="flex flex-wrap items-center gap-1">
          <Link href={`/w/${slug}/register?days=${days}`} className="text-indigo-700">&larr; Back to the register</Link>
          <span className="mx-2 text-slate-300">|</span>
          {PERIODS.map((p) => <Link key={p} href={`/w/${slug}/register/report?days=${p}${sp.team ? `&team=${sp.team}` : ''}`} className={`rounded px-2 py-1 ${p === days ? 'bg-indigo-600 text-white' : 'bg-white shadow'}`}>{p === 365 ? 'Year' : `${p} days`}</Link>)}
        </div>
        <PrintButton />
      </div>

      <header className="border-b-2 border-slate-800 pb-2">
        <p className="text-xs uppercase tracking-wide text-slate-600">{ws.name}</p>
        <h1 className="text-2xl font-bold">Rehearsal attendance report</h1>
        <p>{fmt(from)} to {fmt(to)} ({days} days){sp.team && sections[0] ? ` · ${sections[0].team.name}` : ''}</p>
        <p className="text-xs text-slate-600">Printed {new Intl.DateTimeFormat('en-ZA', { timeZone: tz, dateStyle: 'long', timeStyle: 'short' }).format(to)}</p>
      </header>

      {sections.length === 0 ? (
        <p className="rounded border border-slate-300 p-3">There is nothing to report for this period. Scores appear once rehearsals have taken place, the team has been invited and the register has been marked, and you can only report on teams whose attendance you may see.</p>
      ) : (
        <>
          <section className="break-inside-avoid">
            <h2 className="mb-1 text-base font-semibold">Summary by team</h2>
            <table className="w-full border-collapse">
              <thead><tr><th className={th}>Team</th><th className={th}>Members</th><th className={th}>Rehearsals</th><th className={th}>Average score</th><th className={th}>Consistent</th><th className={th}>Steady</th><th className={th}>Irregular</th><th className={th}>Needs a conversation</th></tr></thead>
              <tbody>
                {sections.map((s) => (
                  <tr key={s.team.id}>
                    <td className={`${td} font-medium`}>{s.team.name}</td><td className={td}>{s.rows.length}</td><td className={td}>{Math.max(...s.rows.map((r) => r.rehearsals))}</td>
                    <td className={`${td} font-semibold`}>{avg(s.rows) ?? '–'}</td><td className={td}>{count(s.rows, 'consistent')}</td><td className={td}>{count(s.rows, 'steady')}</td><td className={td}>{count(s.rows, 'irregular')}</td><td className={td}>{count(s.rows, 'at_risk')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="break-inside-avoid">
            <h2 className="mb-1 text-base font-semibold">Members to follow up</h2>
            {followUp.length === 0 ? <p>Nobody is irregular or needs a conversation in this period.</p> : (
              <table className="w-full border-collapse">
                <thead><tr><th className={th}>Member</th><th className={th}>Team</th><th className={th}>Score</th><th className={th}>Rating</th><th className={th}>Present</th><th className={th}>Late</th><th className={th}>Absent</th><th className={th}>Notes</th></tr></thead>
                <tbody>
                  {followUp.map((f) => (
                    <tr key={`${f.team}-${f.membership_id}`}>
                      <td className={`${td} font-medium`}>{f.display_name}</td><td className={td}>{f.team}</td><td className={`${td} font-semibold`}>{f.score}</td><td className={td}>{BAND[f.band]?.label}</td>
                      <td className={td}>{f.present}</td><td className={td}>{f.late}</td><td className={td}>{f.absent}</td><td className={`${td} w-40`}>&nbsp;</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {sections.map((s) => (
            <section key={s.team.id} className="space-y-1 print:break-before-page">
              <h2 className="text-base font-semibold">{s.team.name} <span className="text-xs font-normal text-slate-600">· average {avg(s.rows) ?? '–'}</span></h2>
              <table className="w-full border-collapse">
                <thead><tr><th className={th}>#</th><th className={th}>Member</th><th className={th}>Score</th><th className={th}>Rating</th><th className={th}>Streak</th><th className={th}>Present</th><th className={th}>Late</th><th className={th}>Absent</th><th className={th}>Excused</th><th className={th}>Not marked</th></tr></thead>
                <tbody>
                  {s.rows.map((r, i) => (
                    <tr key={r.membership_id} className="break-inside-avoid">
                      <td className={td}>{r.score == null ? '–' : i + 1}</td><td className={`${td} font-medium`}>{r.display_name}</td><td className={`${td} font-semibold`}>{r.score ?? '–'}</td>
                      <td className={td}>{BAND[r.band]?.label}</td><td className={td}>{r.streak}</td><td className={td}>{r.present}</td><td className={td}>{r.late}</td><td className={td}>{r.absent}</td><td className={td}>{r.excused}</td><td className={td}>{r.not_recorded}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}

          <footer className="space-y-2 border-t border-slate-400 pt-2 text-xs text-slate-700">
            <p><strong>How the score works.</strong> {SCORING_RULE} A rating needs at least 3 counted rehearsals: 85 and above is consistent, 70 to 84 steady, 50 to 69 irregular, under 50 needs a conversation. Streak is how many of the latest counted rehearsals in a row the member attended.</p>
            {unmarked > 0 && <p><strong>Note:</strong> {unmarked} register {unmarked === 1 ? 'entry was' : 'entries were'} never marked, so those rehearsals do not count for or against the members concerned.</p>}
            <p className="pt-6">Reviewed by: ______________________________ &nbsp;&nbsp; Date: ________________</p>
          </footer>
        </>
      )}
    </div>
  )
}
