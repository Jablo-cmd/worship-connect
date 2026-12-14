import Link from 'next/link'
import { getWorkspace } from '@/lib/workspace'
import { fmtWhen } from '@/lib/tz'
import type { RAccess } from '@/lib/rehearsals'

type Overview = {
  rehearsal_id: string; title: string; starts_at: string; ends_at: string; timezone: string; location_text: string | null; status: string; team_name: string | null
  reschedule_count: number; rescheduled_at: string | null; invited: number; accepted: number; declined: number; tentative: number; pending: number; needs_reconfirmation: number
  running_late: number; attendance_recorded: number; present: number; late: number; absent: number; excused: number
}
type Alert = { kind: string; rehearsal_id: string | null; membership_id: string | null; display_name: string | null; detail: string | null; at: string | null }
type TeamRow = { team_id: string; team_name: string; active_members: number; upcoming_rehearsals: number; invited: number; responded: number; accepted: number; recorded: number; attended: number; absent: number; excused: number }

const ALERT: Record<string, { label: string; cls: string }> = {
  decline: { label: 'Can’t come', cls: 'bg-red-100 text-red-800' },
  reconfirm: { label: 'Must reconfirm', cls: 'bg-amber-100 text-amber-800' },
  running_late: { label: 'Running late', cls: 'bg-sky-100 text-sky-800' },
  unrecorded_attendance: { label: 'Attendance not recorded', cls: 'bg-slate-200 text-slate-800' },
  repeated_absence: { label: 'Repeated absence', cls: 'bg-red-100 text-red-800' },
}
const card = 'rounded-xl bg-white p-4 shadow'

export default async function DirectorPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const accRes = await supabase.rpc('my_rehearsal_access', { p_org: org })
  const access = ((accRes.data ?? []) as RAccess[])[0]
  if (!access || !(access.can_manage_org || access.manageable_teams.length)) {
    return (
      <section className={card} data-testid="director-denied">
        <h1 className="text-xl font-semibold">Director dashboard</h1>
        <p role="alert" className="mt-2 text-sm text-slate-700">This page is for the people who run rehearsals. You can see your own rehearsals under <Link className="text-indigo-700 underline" href={`/w/${slug}/schedule`}>When I serve</Link>.</p>
      </section>
    )
  }
  const [ovRes, alRes, tmRes] = await Promise.all([
    supabase.rpc('director_rehearsal_overview', { p_org: org, p_past_days: 30, p_future_days: 90 }),
    supabase.rpc('director_alerts', { p_org: org, p_days: 14 }),
    supabase.rpc('team_participation_overview', { p_org: org }),
  ])
  const failed = !!(ovRes.error || alRes.error || tmRes.error)
  const all = (ovRes.data ?? []) as Overview[]
  const alerts = (alRes.data ?? []) as Alert[]
  const teams = (tmRes.data ?? []) as TeamRow[]
  const now = new Date().getTime()
  const upcoming = all.filter((r) => r.status === 'scheduled' && new Date(r.ends_at).getTime() > now).sort((a, b) => +new Date(a.starts_at) - +new Date(b.starts_at))
  const past = all.filter((r) => r.status !== 'cancelled' && new Date(r.ends_at).getTime() <= now).sort((a, b) => +new Date(b.starts_at) - +new Date(a.starts_at))
  const cancelled = all.filter((r) => r.status === 'cancelled').sort((a, b) => +new Date(b.starts_at) - +new Date(a.starts_at))
  const moved = upcoming.filter((r) => r.reschedule_count > 0)
  const next = upcoming[0]
  const needsReply = upcoming.reduce((n, r) => n + r.pending, 0)
  const reconfirm = upcoming.reduce((n, r) => n + r.needs_reconfirmation, 0)
  const unrecorded = past.filter((r) => r.attendance_recorded < r.invited && r.invited > 0)

  return (
    <div className="space-y-4" data-testid="director-dashboard">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Director dashboard</h1>
        <div className="flex flex-wrap gap-2 text-sm">
          <Link href={`/w/${slug}/rehearsals`} data-testid="dir-schedule" className="rounded bg-indigo-600 px-3 py-1.5 font-medium text-white">Schedule a rehearsal</Link>
          <Link href={`/w/${slug}/members`} className="rounded border border-slate-300 px-3 py-1.5">People</Link>
          <Link href={`/w/${slug}/teams`} className="rounded border border-slate-300 px-3 py-1.5">Teams</Link>
          <Link href={`/w/${slug}/spaces`} className="rounded border border-slate-300 px-3 py-1.5">Send an announcement</Link>
        </div>
      </div>
      {failed && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">Some of this page could not be loaded. Please refresh. If it keeps happening, ask your administrator to check that the latest updates have been applied.</p>}

      <section aria-label="At a glance" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[['Upcoming', upcoming.length, 'dir-upcoming'], ['Not replied', needsReply, 'dir-pending'], ['Must reconfirm', reconfirm, 'dir-reconfirm'], ['Need attendance', unrecorded.length, 'dir-unrecorded']].map(([l, n, t]) => (
          <div key={String(t)} className={card}><p className="text-xs text-slate-600">{l}</p><p className="text-2xl font-bold" data-testid={String(t)}>{n}</p></div>
        ))}
      </section>

      {!failed && !all.length && (
        <section className={card} data-testid="dir-empty">
          <p className="font-semibold">Nothing scheduled yet</p>
          <p className="mt-1 text-sm text-slate-700">Schedule your first rehearsal, choose who it is for, and everyone invited is notified. You will see replies and attendance here.</p>
        </section>
      )}

      {next && (
        <section className={card} aria-label="Next rehearsal">
          <p className="text-xs uppercase tracking-wide text-slate-500">Next rehearsal</p>
          <Link href={`/w/${slug}/rehearsals/${next.rehearsal_id}`} className="text-lg font-semibold text-indigo-700 underline">{next.title}</Link>
          <p className="text-sm text-slate-600">{fmtWhen(next.starts_at, next.timezone)}{next.location_text ? ` · ${next.location_text}` : ''}{next.team_name ? ` · ${next.team_name}` : ''}</p>
          <Counts r={next} />
        </section>
      )}

      {upcoming.length > 0 && (
        <section className={card} aria-labelledby="h-up"><h2 id="h-up" className="font-semibold">Upcoming ({upcoming.length})</h2>
          <ul className="divide-y divide-slate-100 text-sm">{upcoming.map((r) => (
            <li key={r.rehearsal_id} className="space-y-1 py-2">
              <Link href={`/w/${slug}/rehearsals/${r.rehearsal_id}`} className="font-medium text-indigo-700 underline">{r.title}</Link>
              <span className="ml-2 text-slate-600">{fmtWhen(r.starts_at, r.timezone)}</span>
              {r.reschedule_count > 0 && <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">moved</span>}
              <Counts r={r} />
            </li>))}
          </ul>
        </section>
      )}

      {moved.length > 0 && <p className="text-xs text-slate-600">{moved.length} upcoming rehearsal{moved.length === 1 ? ' was' : 's were'} moved. People must reconfirm.</p>}

      <section className={card} aria-labelledby="h-al" data-testid="dir-alerts"><h2 id="h-al" className="font-semibold">Needs your attention ({alerts.length})</h2>
        {!alerts.length && <p className="text-sm text-slate-600">Nothing needs attention right now.</p>}
        <ul className="divide-y divide-slate-100 text-sm">{alerts.map((a, i) => (
          <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span><span className={`mr-2 rounded px-2 py-0.5 text-xs ${ALERT[a.kind]?.cls ?? 'bg-slate-100'}`}>{ALERT[a.kind]?.label ?? a.kind}</span>{a.display_name}{a.detail ? <span className="text-slate-600"> · {a.detail}</span> : null}</span>
            {a.rehearsal_id && <Link href={`/w/${slug}/rehearsals/${a.rehearsal_id}`} className="text-indigo-700 underline">Open</Link>}
          </li>))}
        </ul>
      </section>

      {past.length > 0 && (
        <section className={card} aria-labelledby="h-past"><h2 id="h-past" className="font-semibold">Recent rehearsals</h2>
          <ul className="divide-y divide-slate-100 text-sm">{past.slice(0, 10).map((r) => (
            <li key={r.rehearsal_id} className="py-2">
              <Link href={`/w/${slug}/rehearsals/${r.rehearsal_id}`} className="font-medium text-indigo-700 underline">{r.title}</Link>
              <span className="ml-2 text-slate-600">{fmtWhen(r.starts_at, r.timezone)}</span>
              <p className="text-xs text-slate-600">{r.present} present · {r.late} late · {r.absent} absent · {r.excused} excused · {Math.max(0, r.invited - r.attendance_recorded)} not recorded</p>
            </li>))}
          </ul>
        </section>
      )}

      {cancelled.length > 0 && (
        <section className={card} aria-labelledby="h-can"><h2 id="h-can" className="font-semibold">Cancelled</h2>
          <ul className="divide-y divide-slate-100 text-sm">{cancelled.slice(0, 10).map((r) => (
            <li key={r.rehearsal_id} className="py-2"><Link href={`/w/${slug}/rehearsals/${r.rehearsal_id}`} className="text-indigo-700 underline">{r.title}</Link> <span className="text-slate-600">{fmtWhen(r.starts_at, r.timezone)}</span> <span className="text-xs text-slate-500">(open it to restore)</span></li>))}
          </ul>
        </section>
      )}

      <section className={card} aria-labelledby="h-team"><h2 id="h-team" className="font-semibold">Teams</h2>
        {!teams.length && <p className="text-sm text-slate-600">No teams to show.</p>}
        <div className="overflow-x-auto"><table className="w-full text-left text-sm">
          <thead className="text-xs text-slate-500"><tr><th className="py-1 pr-3">Team</th><th className="pr-3">Members</th><th className="pr-3">Upcoming</th><th className="pr-3">Replied</th><th className="pr-3">Attended</th><th>Absent</th></tr></thead>
          <tbody>{teams.map((t) => (
            <tr key={t.team_id} className="border-t border-slate-100"><td className="py-1 pr-3 font-medium">{t.team_name}</td><td className="pr-3">{t.active_members}</td><td className="pr-3">{t.upcoming_rehearsals}</td>
              <td className="pr-3">{t.invited ? `${t.responded}/${t.invited}` : '–'}</td><td className="pr-3">{t.recorded ? `${t.attended}/${t.recorded}` : '–'}</td><td>{t.absent}</td></tr>))}
          </tbody></table></div>
        <p className="text-xs text-slate-500">Excused absences (illness, leave) are never counted against anyone.</p>
      </section>
    </div>
  )
}

function Counts({ r }: { r: Overview }) {
  return (
    <p className="text-xs text-slate-700" data-testid="counts">
      <span>{r.invited} invited</span> · <span className="text-green-800">{r.accepted} accepted</span> · <span className="text-sky-800">{r.tentative} maybe</span> · <span className="text-red-800">{r.declined} declined</span> · <span className="text-amber-800">{r.pending} not replied</span>
      {r.needs_reconfirmation > 0 && <> · <span className="text-amber-800">{r.needs_reconfirmation} to reconfirm</span></>}{r.running_late > 0 && <> · <span>{r.running_late} running late</span></>}
    </p>
  )
}
