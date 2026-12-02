import Link from 'next/link'
import { getMyMembership, getWorkspace } from '@/lib/workspace'
import { fmtTime, fmtWhen } from '@/lib/tz'
import { STATUS, type ScheduleRow, type Unavailability } from '@/lib/roster'
import { ReplyButtons } from '../services/roster'
import { RemoveUnavailability, UnavailabilityForm } from './forms'

/** A person's own schedule: where they are asked to serve, with one-tap replies, and the dates they cannot. */
export default async function SchedulePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const me = await getMyMembership(supabase, ws.organisation_id)
  const [sch, una] = await Promise.all([
    supabase.rpc('my_schedule', { p_org: ws.organisation_id }),
    supabase.from('member_unavailability').select('id,membership_id,starts_on,ends_on').eq('membership_id', me?.id ?? '').order('starts_on'),
  ])
  const rows = (sch.data ?? []) as ScheduleRow[]
  const today = new Date().toISOString().slice(0, 10)
  const away = ((una.data ?? []) as Unavailability[]).filter((u) => u.ends_on >= today)
  const waiting = rows.filter((r) => r.response_status === 'pending' && r.service_status === 'published')
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">My schedule</h1>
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
