import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getMyMembership, getWorkspace } from '@/lib/workspace'
import { fmtWhen, toLocalInput } from '@/lib/tz'
import { STATUS } from '@/lib/roster'
import { ATTENDANCE_LABEL, NOTE_LABEL, TASK_STATUS, type RAccess, type Rehearsal } from '@/lib/rehearsals'
import { LyricsView } from '@/components/lyrics-view'
import type { LyricRow } from '@/lib/rights'
import { AudienceEditor, NonResponders, RespondPanel, type NonResponder } from '../detail-panels'
import { ActionsBar, AddSongForm, CloseTaskButton, HeaderForm, InvitePanel, MarkAllPresent, NoteForm, ParticipantRow, ResolveButton, SongRow, TaskForm } from '../forms'

type Part = { id: string; membership_id: string; response_status: string; required: boolean; needs_reconfirmation?: boolean; response_note?: string | null; running_late_minutes?: number | null; added_via?: string }
type Correction = { membership_id: string; display_name: string; old_status: string | null; new_status: string; changed_by: string; at: string }
type AudRow = { kind: string; team_id: string | null; voice_part: string | null; instrument: string | null; membership_id: string | null }
type Note = { id: string; kind: string; body: string; status: string; visibility: string; song_id: string | null; author_membership_id: string | null; created_at: string }
type Task = { id: string; title: string; description: string | null; due_at: string | null; status: string; song_id: string | null }
type Assignee = { task_id: string; membership_id: string; status: string }

export default async function RehearsalPage({ params }: { params: Promise<{ slug: string; rehearsalId: string }> }) {
  const { slug, rehearsalId: id } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const { data: rdata } = await supabase.from('rehearsals').select('id,team_id,service_id,title,starts_at,ends_at,timezone,location_text,status,agenda,objectives,instructions,cancel_reason,rescheduled_at').eq('id', id).maybeSingle()
  const r = rdata as Rehearsal | null
  if (!r) notFound()
  const me = await getMyMembership(supabase, org)
  const lyricRows = ((await supabase.rpc('rehearsal_lyrics', { p_rehearsal: id })).data ?? []) as LyricRow[]
  const [accRes, songsRes, partsRes, notesRes, attRes, tasksRes, asgRes, libRes, peopleRes, svcRes, teamRes, linkedRes] = await Promise.all([
    supabase.rpc('my_rehearsal_access', { p_org: org }),
    supabase.from('rehearsal_songs').select('id,position,song_id,focus_notes,planned_minutes').eq('rehearsal_id', id).order('position'),
    supabase.from('rehearsal_participants').select('id,membership_id,response_status,required,needs_reconfirmation,response_note,running_late_minutes,added_via').eq('rehearsal_id', id),
    supabase.from('rehearsal_notes').select('id,kind,body,status,visibility,song_id,author_membership_id,created_at').eq('rehearsal_id', id).order('created_at', { ascending: false }),
    supabase.from('attendance_records').select('membership_id,status').eq('rehearsal_id', id),
    supabase.from('tasks').select('id,title,description,due_at,status,song_id').eq('rehearsal_id', id).order('created_at'),
    supabase.from('task_assignees').select('task_id,membership_id,status'),
    supabase.from('songs').select('id,title').eq('organisation_id', org).neq('status', 'archived').order('title').limit(500),
    supabase.from('memberships').select('id,display_name').eq('organisation_id', org).eq('status', 'active').order('display_name'),
    supabase.from('services').select('id,title,starts_at').eq('organisation_id', org).in('status', ['draft', 'published']).order('starts_at').limit(60),
    r.team_id ? supabase.from('teams').select('name').eq('id', r.team_id).maybeSingle() : Promise.resolve({ data: null }),
    r.service_id ? supabase.from('services').select('id,title').eq('id', r.service_id).maybeSingle() : Promise.resolve({ data: null }),
  ])
  const access = ((accRes.data ?? []) as RAccess[])[0] ?? { can_view: false, can_manage_org: false, manageable_teams: [], can_record: false }
  const leader = access.can_manage_org || (!!r.team_id && access.manageable_teams.includes(r.team_id))
  const open = r.status === 'scheduled'
  const [audRes, nonRes, corrRes, allTeamsRes, instRes] = await Promise.all([
    leader ? supabase.from('rehearsal_audiences').select('kind,team_id,voice_part,instrument,membership_id').eq('rehearsal_id', id) : Promise.resolve({ data: [] }),
    leader && open ? supabase.rpc('rehearsal_non_responders', { p_rehearsal: id }) : Promise.resolve({ data: [] }),
    leader && access.can_record ? supabase.rpc('attendance_corrections', { p_rehearsal: id }) : Promise.resolve({ data: [] }),
    leader ? supabase.from('teams').select('id,name').eq('organisation_id', org).is('archived_at', null).order('name') : Promise.resolve({ data: [] }),
    leader ? supabase.from('member_instruments').select('instrument').eq('organisation_id', org).limit(500) : Promise.resolve({ data: [] }),
  ])
  const audRows = ((audRes.data ?? []) as AudRow[]).map((a) => ({ kind: a.kind, ...(a.team_id ? { team_id: a.team_id } : {}), ...(a.voice_part ? { voice_part: a.voice_part } : {}), ...(a.instrument ? { instrument: a.instrument } : {}), ...(a.membership_id ? { membership_id: a.membership_id } : {}) })) as import('@/lib/audience').AudienceRow[]
  const nonResponders = ((nonRes.data ?? []) as NonResponder[])
  const corrections = ((corrRes.data ?? []) as Correction[]).filter((c) => c.old_status !== null)
  const allTeams = ((allTeamsRes.data ?? []) as { id: string; name: string }[]).filter((t) => access.can_manage_org || access.manageable_teams.includes(t.id))
  const instrumentNames = [...new Set(((instRes.data ?? []) as { instrument: string }[]).map((i) => i.instrument))].sort()
  const parts = (partsRes.data ?? []) as Part[]
  const people = (peopleRes.data ?? []) as { id: string; display_name: string }[]
  const names = new Map(people.map((p) => [p.id, p.display_name]))
  const songs = (libRes.data ?? []) as { id: string; title: string }[]
  const songTitle = new Map(songs.map((s) => [s.id, s.title]))
  const att = new Map(((attRes.data ?? []) as { membership_id: string; status: string }[]).map((a) => [a.membership_id, a.status]))
  const planned = (songsRes.data ?? []) as { id: string; position: number; song_id: string; focus_notes: string | null; planned_minutes: number | null }[]
  const myPart = parts.find((p) => p.membership_id === me?.id)
  const tasks = (tasksRes.data ?? []) as Task[]
  const assignees = ((asgRes.data ?? []) as Assignee[]).filter((a) => tasks.some((t) => t.id === a.task_id))
  const notes = (notesRes.data ?? []) as Note[]
  const hours = Math.round(((new Date(r.ends_at).getTime() - new Date(r.starts_at).getTime()) / 3600000) * 100) / 100
  const started = new Date(r.starts_at).getTime() <= new Date().getTime() + 3600000
  const canRecord = access.can_record && leader && r.status !== 'cancelled' && started
  const counts = { accepted: parts.filter((p) => p.response_status === 'accepted').length, pending: parts.filter((p) => p.response_status === 'pending').length, declined: parts.filter((p) => p.response_status === 'declined').length }
  const candidates = people.filter((p) => !parts.some((x) => x.membership_id === p.id)).map((p) => ({ id: p.id, name: p.display_name }))
  const services = ((svcRes.data ?? []) as { id: string; title: string; starts_at: string }[]).map((s) => ({ id: s.id, name: `${s.title} · ${fmtWhen(s.starts_at, r.timezone)}` }))
  const partOpts = parts.map((p) => ({ id: p.membership_id, name: names.get(p.membership_id) ?? 'Member' }))
  const songOpts = songs.map((s) => ({ id: s.id, name: s.title }))
  const linked = linkedRes.data as { id: string; title: string } | null
  const teamLabel = (teamRes.data as { name: string } | null)?.name

  return (
    <div className="space-y-4">
      <div>
        <Link href={`/w/${slug}/rehearsals`} className="text-sm text-indigo-700">&larr; All rehearsals</Link>
        <h1 className="text-xl font-semibold">{r.title}
          {r.status === 'cancelled' && <span className="ml-2 rounded bg-red-100 px-2 py-0.5 text-xs font-normal text-red-800">Cancelled</span>}
          {r.status === 'completed' && <span className="ml-2 rounded bg-slate-200 px-2 py-0.5 text-xs font-normal text-slate-700">Completed</span>}</h1>
        <p className="text-sm text-slate-600">{fmtWhen(r.starts_at, r.timezone)} · {hours} h{r.location_text ? ` · ${r.location_text}` : ''}{teamLabel ? ` · ${teamLabel}` : ''}</p>
        {linked && <p className="text-sm">Preparing for <Link href={`/w/${slug}/services/${linked.id}`} className="text-indigo-700 underline">{linked.title}</Link></p>}
        {r.status === 'cancelled' && <p role="alert" className="mt-1 rounded-lg border border-red-200 bg-red-50 p-2 text-sm text-red-900"><strong>Cancelled.</strong>{r.cancel_reason ? ` ${r.cancel_reason}` : ''}</p>}
      </div>

      {myPart && open && (
        <section aria-label="Your reply" className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50 p-4">
          <h2 className="font-semibold">Will you be there?</h2>
          <p className="text-sm">Your answer: <span className={`rounded px-2 py-0.5 text-xs ${STATUS[myPart.response_status].cls}`}>{STATUS[myPart.response_status].text}</span> <span className="text-slate-600">Until you answer, your leader does not count you as coming.</span></p>
          <RespondPanel slug={slug} id={id} participant={myPart.id} status={myPart.response_status} reconfirm={!!myPart.needs_reconfirmation} note={myPart.response_note ?? ''} late={myPart.running_late_minutes ?? null} />
        </section>
      )}

      {leader && <ActionsBar slug={slug} id={id} status={r.status} linkedService={!!r.service_id} />}
      {leader && open && <HeaderForm slug={slug} id={id} title={r.title} startsLocal={toLocalInput(r.starts_at, r.timezone)} hours={hours} location={r.location_text ?? ''} agenda={r.agenda ?? ''} objectives={r.objectives ?? ''} serviceId={r.service_id ?? ''} services={services} instructions={r.instructions ?? ''} />}
      {leader && open && <AudienceEditor slug={slug} id={id} teams={allTeams} people={people.map((p) => ({ id: p.id, name: p.display_name }))} instruments={instrumentNames} orgWide={access.can_manage_org} rows={audRows} />}

      {(r.agenda || r.objectives || r.instructions) && (
        <section className="space-y-2 rounded-xl bg-white p-4 shadow">
          {r.objectives && <div><h2 className="font-semibold">What we want to achieve</h2><p className="whitespace-pre-line text-sm text-slate-700">{r.objectives}</p></div>}
          {r.instructions && <div data-testid="instructions"><h2 className="font-semibold">Instructions</h2><p className="whitespace-pre-line text-sm text-slate-700">{r.instructions}</p></div>}
          {r.agenda && <div><h2 className="font-semibold">Agenda</h2><p className="whitespace-pre-line text-sm text-slate-700">{r.agenda}</p></div>}
        </section>
      )}

      <section aria-labelledby="h-plan" className="space-y-2 rounded-xl bg-white p-4 shadow">
        <h2 id="h-plan" className="font-semibold">Practice plan ({planned.length})</h2>
        {!planned.length && <p className="text-sm text-slate-600">No songs in the plan yet.</p>}
        <ul className="divide-y divide-slate-100">{planned.map((s, i) => <SongRow key={s.id} slug={slug} id={id} item={s} title={songTitle.get(s.song_id) ?? 'Song'} index={i} count={planned.length} canEdit={leader && open} />)}</ul>
        {leader && open && <AddSongForm slug={slug} id={id} library={songOpts} hasService={!!r.service_id} />}
      </section>

      {lyricRows.length > 0 && <details className="rounded-xl bg-white p-4 shadow"><summary className="cursor-pointer font-semibold">Lyrics for the songs in this plan</summary><div className="mt-3"><LyricsView rows={lyricRows} heading="" /></div></details>}

      <section aria-labelledby="h-people" className="space-y-2 rounded-xl bg-white p-4 shadow">
        <h2 id="h-people" className="font-semibold">People ({parts.length})</h2>
        {leader && !!r.rescheduled_at && <p className="text-xs text-amber-800">Moved since first scheduled.</p>}
        {leader && parts.length > 0 && <p className="text-sm text-slate-700"><span className="text-green-800">{counts.accepted} coming</span> · <span className="text-amber-800">{counts.pending} not replied</span> · <span className="text-red-800">{counts.declined} can&apos;t come</span></p>}
        {leader && open && <NonResponders slug={slug} id={id} rows={nonResponders} />}
        {canRecord && <MarkAllPresent slug={slug} id={id} />}
        {!parts.length && <p className="text-sm text-slate-600">Nobody invited yet.</p>}
        <ul className="divide-y divide-slate-100">
          {parts.map((p) => <ParticipantRow key={p.id} slug={slug} id={id} p={p} name={names.get(p.membership_id) ?? 'Member'} canManage={leader && open} attendance={att.get(p.membership_id)} canRecord={canRecord} mine={p.membership_id === me?.id} />)}
        </ul>
        {!leader && myPart && att.get(myPart.membership_id) && <p className="text-sm text-slate-700">Your attendance: <strong>{ATTENDANCE_LABEL[att.get(myPart.membership_id)!]}</strong></p>}
        {leader && open && <InvitePanel slug={slug} id={id} hasTeam={!!r.team_id} candidates={candidates} />}
        {leader && corrections.length > 0 && (
          <details data-testid="corrections"><summary className="cursor-pointer text-sm text-indigo-700">Attendance changes ({corrections.length})</summary>
            <ul className="mt-2 space-y-1 text-xs text-slate-700">{corrections.map((c, i) => <li key={i}>{c.display_name}: {ATTENDANCE_LABEL[c.old_status ?? ''] ?? c.old_status} &rarr; {ATTENDANCE_LABEL[c.new_status] ?? c.new_status} by {c.changed_by}, {fmtWhen(c.at, r.timezone)}</li>)}</ul></details>
        )}
        {leader && !started && <p className="text-xs text-slate-500">Attendance can be recorded once the rehearsal has started.</p>}
      </section>

      <section aria-labelledby="h-tasks" className="space-y-2 rounded-xl bg-white p-4 shadow">
        <h2 id="h-tasks" className="font-semibold">Practice tasks</h2>
        {!tasks.length && <p className="text-sm text-slate-600">No practice tasks.</p>}
        <ul className="divide-y divide-slate-100 text-sm">
          {tasks.map((t) => {
            const a = assignees.filter((x) => x.task_id === t.id), done = a.filter((x) => x.status === 'done').length
            return (
              <li key={t.id} className="space-y-1 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2"><span><span className="font-medium">{t.title}</span>{t.song_id && <span className="ml-2 text-slate-600">({songTitle.get(t.song_id)})</span>}{t.due_at && <span className="ml-2 text-xs text-slate-500">due {fmtWhen(t.due_at, r.timezone)}</span>}{t.status !== 'open' && <span className="ml-2 rounded bg-slate-200 px-2 py-0.5 text-xs">closed</span>}</span>
                  {leader && t.status === 'open' && <CloseTaskButton slug={slug} id={id} task={t.id} />}</div>
                {t.description && <p className="text-slate-600">{t.description}</p>}
                {a.length > 0 && <p className="text-xs text-slate-600">{done} of {a.length} done{leader ? `: ${a.map((x) => `${names.get(x.membership_id) ?? 'Member'} (${TASK_STATUS[x.status].text})`).join(', ')}` : ''}</p>}
              </li>
            )
          })}
        </ul>
        {leader && <details><summary className="cursor-pointer text-sm text-indigo-700">Give a practice task</summary><div className="mt-2"><TaskForm slug={slug} id={id} participants={partOpts} songs={songOpts} /></div></details>}
      </section>

      <section aria-labelledby="h-notes" className="space-y-2 rounded-xl bg-white p-4 shadow">
        <h2 id="h-notes" className="font-semibold">Notes</h2>
        {!notes.length && <p className="text-sm text-slate-600">No notes.</p>}
        <ul className="divide-y divide-slate-100 text-sm">
          {notes.map((n) => (
            <li key={n.id} className="space-y-1 py-2">
              <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{NOTE_LABEL[n.kind]}</span>
              {n.song_id && <span className="ml-2 text-xs text-slate-500">{songTitle.get(n.song_id)}</span>}
              {n.visibility === 'leaders' && <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">leaders only</span>}
              {n.status === 'resolved' && <span className="ml-2 rounded bg-green-100 px-2 py-0.5 text-xs text-green-800">resolved</span>}
              <p className="whitespace-pre-line text-slate-800">{n.body}</p>
              {leader && n.kind === 'issue' && <ResolveButton slug={slug} id={id} note={n.id} resolved={n.status === 'resolved'} />}
            </li>
          ))}
        </ul>
        {leader && <details><summary className="cursor-pointer text-sm text-indigo-700">Add a note</summary><div className="mt-2"><NoteForm slug={slug} id={id} songs={songOpts} /></div></details>}
      </section>
    </div>
  )
}
