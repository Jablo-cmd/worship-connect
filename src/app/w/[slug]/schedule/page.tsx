import { MusicTabs } from '@/components/music-tabs'
import { PageHero, HeroLink, HeroChip } from '@/components/page-hero'
import Link from 'next/link'
import { getMyMembership, getWorkspace } from '@/lib/workspace'
import { fmtTime, fmtWhen } from '@/lib/tz'
import { STATUS, type ScheduleRow, type Unavailability } from '@/lib/roster'
import { ReplyButtons } from '../services/roster'
import { RsvpButtons, TaskButtons } from '../rehearsals/forms'
import type { MyRehearsal, MyTask } from '@/lib/rehearsals'
import { RemoveUnavailability, UnavailabilityForm } from './forms'

/** A person's own schedule: where they are asked to serve, with one-tap replies, and the dates they cannot. */
export default async function SchedulePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const me = await getMyMembership(supabase, ws.organisation_id)
  const [sch, una, reh, tsk] = await Promise.all([
    supabase.rpc('my_schedule', { p_org: ws.organisation_id }),
    supabase.from('member_unavailability').select('id,membership_id,starts_on,ends_on').eq('membership_id', me?.id ?? '').order('starts_on'),
    supabase.rpc('my_rehearsals', { p_org: ws.organisation_id }),
    supabase.rpc('my_tasks', { p_org: ws.organisation_id }),
  ])
  const rehearsals = ((reh.data ?? []) as MyRehearsal[]).filter((r) => r.status !== 'completed')
  const tasks = (tsk.data ?? []) as MyTask[]
  const rows = (sch.data ?? []) as ScheduleRow[]
  const today = new Date().toISOString().slice(0, 10)
  const away = ((una.data ?? []) as Unavailability[]).filter((u) => u.ends_on >= today)
  const waiting = rows.filter((r) => r.response_status === 'pending' && r.service_status === 'published')
  return (
    <div className="space-y-5">
      <MusicTabs slug={slug} here="schedule" />
      <PageHero compact tone="violet" icon="calendar" title="When I serve" text="Your turns on the rota, and the requests waiting for your answer." />
      {waiting.length > 0 && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm"><strong>{waiting.length}</strong> {waiting.length === 1 ? 'request is' : 'requests are'} waiting for your reply. Until you answer, your leader does not count you as confirmed.</p>}
      <section aria-labelledby="h-mine" className="space-y-2">
        <h2 id="h-mine" className="font-semibold">Where I am serving</h2>
        {!rows.length && <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">You have not been asked to serve yet. Requests appear here when a leader sends invitations.</p>}
        <ul className="space-y-2">
          {rows.map((r) => {
            const cancelled = r.service_status === 'cancelled', st = STATUS[r.response_status]
            return (
              <li key={r.assignment_id} className={`space-y-2 rounded-xl bg-white p-4 shadow ${cancelled ? 'opacity-70' : ''}`}>
                <div className="flex flex-wrap items-baseline gap-2">
                  <Link href={`/w/${slug}/services/${r.service_id}`} className="font-semibold text-indigo-700">{r.service_title}</Link>
                  <span className="text-sm text-slate-600">{fmtWhen(r.starts_at, r.timezone)}</span>
                  {cancelled ? <span className="rounded bg-red-100 px-2 py-0.5 text-xs text-red-800">Cancelled</span> : <span className={`rounded px-2 py-0.5 text-xs ${st.cls}`}>{st.text}</span>}
                </div>
                <p className="text-sm text-slate-800">You are on <strong>{r.position_name}</strong>{r.vocal_part ? ` (${r.vocal_part})` : ''}.{r.call_time ? ` Please arrive by ${fmtTime(r.call_time, r.timezone)}.` : ''}</p>
                {r.instructions && <p className="text-sm text-slate-600">{r.instructions}</p>}
                {!cancelled && <ReplyButtons slug={slug} serviceId={r.service_id} assignmentId={r.assignment_id} status={r.response_status} />}
              </li>
            )
          })}
        </ul>
      </section>
      <section aria-labelledby="h-reh" className="space-y-2">
        <h2 id="h-reh" className="font-semibold">My rehearsals</h2>
        {!rehearsals.length && <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">No rehearsals coming up.</p>}
        <ul className="space-y-2">
          {rehearsals.map((r) => {
            const st = STATUS[r.response_status]
            return (
              <li key={r.participant_id} className="space-y-2 rounded-xl bg-white p-4 shadow">
                <div className="flex flex-wrap items-baseline gap-2">
                  <Link href={`/w/${slug}/rehearsals/${r.rehearsal_id}`} className="font-semibold text-indigo-700">{r.title}</Link>
                  <span className="text-sm text-slate-600">{fmtWhen(r.starts_at, r.timezone)}</span>
                  {r.location_text && <span className="text-sm text-slate-500">{r.location_text}</span>}
                  {r.status === 'cancelled' ? <span className="rounded bg-red-100 px-2 py-0.5 text-xs text-red-800">Cancelled</span> : <span className={`rounded px-2 py-0.5 text-xs ${st.cls}`}>{st.text}</span>}
                </div>
                {r.song_count > 0 && <p className="text-sm text-slate-600">{r.song_count} {r.song_count === 1 ? 'song' : 'songs'} to rehearse.</p>}
                {r.status === 'scheduled' && <RsvpButtons slug={slug} id={r.rehearsal_id} participant={r.participant_id} status={r.response_status} reconfirm={r.needs_reconfirmation} />}
              </li>
            )
          })}
        </ul>
      </section>
      <section aria-labelledby="h-tasks" className="space-y-2">
        <h2 id="h-tasks" className="font-semibold">What to practise</h2>
        {!tasks.length && <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">Nothing assigned to you right now.</p>}
        <ul className="space-y-2">
          {tasks.map((t) => (
            <li key={t.task_id} className="space-y-1 rounded-xl bg-white p-4 shadow">
              <p><span className="font-medium">{t.title}</span>{t.song_title && <span className="ml-2 text-sm text-slate-600">({t.song_title})</span>}{t.due_at && <span className="ml-2 text-xs text-slate-500">due {fmtWhen(t.due_at, 'Africa/Johannesburg')}</span>}</p>
              {t.description && <p className="text-sm text-slate-600">{t.description}</p>}
              {t.rehearsal_title && <p className="text-xs text-slate-500">From: {t.rehearsal_title}</p>}
              <TaskButtons slug={slug} task={t.task_id} status={t.my_status} />
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="h-away" className="space-y-2 rounded-xl bg-white p-4 shadow">
        <h2 id="h-away" className="font-semibold">Dates I cannot serve</h2>
        <p className="text-sm text-slate-600">Leaders see a warning if they try to schedule you on these dates. They see the dates only, no reason.</p>
        <UnavailabilityForm slug={slug} />
        <ul className="divide-y divide-slate-100 text-sm">
          {away.map((u) => <li key={u.id} className="flex items-center justify-between py-2"><span>{u.starts_on === u.ends_on ? u.starts_on : `${u.starts_on} to ${u.ends_on}`}</span><RemoveUnavailability slug={slug} id={u.id} /></li>)}
          {!away.length && <li className="py-2 text-slate-500">None.</li>}
        </ul>
      </section>
    </div>
  )
}
