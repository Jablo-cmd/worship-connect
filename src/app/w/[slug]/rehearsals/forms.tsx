'use client'
import { useActionState, useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useKeepInput } from '@/lib/use-keep-input'
import { AudiencePicker } from './audience-picker'
import { ATTENDANCE, ATTENDANCE_LABEL, NOTE_KINDS, NOTE_LABEL, TASK_STATUS } from '@/lib/rehearsals'
import { STATUS } from '@/lib/roster'
import {
  addNote, addSong, cancelRehearsal, closeTask, completeRehearsal, copyServiceSongs, createRehearsal, createTask, inviteMembers, inviteTeam, markAllPresent, moveSong,
  recordAttendance, removeParticipant, removeSong, repeatRehearsal, resolveNote, restoreRehearsal, rsvp, updateMyTask, updateRehearsal,
} from './actions'

const input = 'mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm'
const btn = 'rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60'
const ghost = 'rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50'
type Opt = { id: string; name: string }

function Msg({ state }: { state?: { error?: string; ok?: boolean } }) {
  return (<>{state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}{state?.ok && <p role="status" className="text-sm text-green-700">Done.</p>}</>)
}

export function NewRehearsalForm({ slug, teams, services, people, instruments, orgWide }: { slug: string; teams: Opt[]; services: Opt[]; people: Opt[]; instruments: string[]; orgWide: boolean }) {
  const router = useRouter()
  const [state, action] = useActionState(createRehearsal.bind(null, slug), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  const [mode, setMode] = useState<'now' | 'later'>('now')
  useEffect(() => { if (state?.ok && state.id) router.push(`/w/${slug}/rehearsals/${state.id}`) }, [state, router, slug])
  return (
    <details className="rounded-xl bg-white p-4 shadow">
      <summary className="cursor-pointer font-semibold">Schedule a rehearsal</summary>
      <form onSubmit={onSubmit} className="mt-3 space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm sm:col-span-3">Title<input name="title" required maxLength={200} className={input} placeholder="e.g. Thursday choir practice" /></label>
          <label className="text-sm">Starts (local time)<input name="starts_local" type="datetime-local" required className={input} /></label>
          <label className="text-sm">Length (hours)<input name="duration_hours" type="number" step="0.25" min="0.25" max="12" defaultValue="2" className={input} /></label>
          <label className="text-sm">Where<input name="location_text" maxLength={200} className={input} placeholder="e.g. Rehearsal hall" /></label>
          <label className="text-sm sm:col-span-3">Preparing for<select name="service_id" defaultValue="" className={input}><option value="">(no service or performance)</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        </div>
        <label className="block text-sm">Agenda<textarea name="agenda" maxLength={4000} rows={2} className={input} /></label>
        <label className="block text-sm">What do we want to achieve?<textarea name="objectives" maxLength={2000} rows={2} className={input} /></label>
        <fieldset className="flex flex-wrap gap-4 text-sm">
          <legend className="sr-only">When to invite</legend>
          <label className="flex items-center gap-2"><input type="radio" name="invite_mode" value="now" checked={mode === 'now'} onChange={() => setMode('now')} /> Invite people now</label>
          <label className="flex items-center gap-2"><input type="radio" name="invite_mode" value="later" checked={mode === 'later'} onChange={() => setMode('later')} data-testid="invite-later" /> Save without inviting</label>
        </fieldset>
        <AudiencePicker slug={slug} teams={teams} people={people} instruments={instruments} canOrg={orgWide} />
        {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
        <button disabled={pending} className={btn}>Create rehearsal</button>
      </form>
    </details>
  )
}

export function HeaderForm({ slug, id, title, startsLocal, hours, location, agenda, objectives, serviceId, services, instructions = '' }:
  { slug: string; id: string; title: string; startsLocal: string; hours: number; location: string; agenda: string; objectives: string; serviceId: string; services: Opt[]; instructions?: string }) {
  const [state, action] = useActionState(updateRehearsal.bind(null, slug, id), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  return (
    <details className="rounded-xl bg-white p-4 shadow">
      <summary className="cursor-pointer font-semibold">Edit details</summary>
      <form onSubmit={onSubmit} className="mt-3 space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm sm:col-span-3">Title<input name="title" required maxLength={200} defaultValue={title} className={input} /></label>
          <label className="text-sm">Starts (local time)<input name="starts_local" type="datetime-local" required defaultValue={startsLocal} className={input} /></label>
          <label className="text-sm">Length (hours)<input name="duration_hours" type="number" step="0.25" min="0.25" max="12" defaultValue={hours} className={input} /></label>
          <label className="text-sm">Where<input name="location_text" maxLength={200} defaultValue={location} className={input} /></label>
          <label className="text-sm sm:col-span-3">Preparing for<select name="service_id" defaultValue={serviceId} className={input}><option value="">(no service)</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        </div>
        <label className="block text-sm">Agenda<textarea name="agenda" maxLength={4000} rows={3} defaultValue={agenda} className={input} /></label>
        <label className="block text-sm">What do we want to achieve?<textarea name="objectives" maxLength={2000} rows={2} defaultValue={objectives} className={input} /></label>
        <label className="block text-sm">Instructions for members (what to bring, prepare, wear)<textarea name="instructions" maxLength={2000} rows={2} defaultValue={instructions} className={input} /></label>
        <Msg state={state} />
        <button disabled={pending} className={btn}>Save</button>
      </form>
    </details>
  )
}

export function ActionsBar({ slug, id, status, linkedService }: { slug: string; id: string; status: string; linkedService: boolean }) {
  const [cState, cAction] = useActionState(cancelRehearsal.bind(null, slug, id), undefined)
  const [rState, rAction] = useActionState(repeatRehearsal.bind(null, slug, id), undefined)
  const cancel = useKeepInput(cAction), repeat = useKeepInput(rAction)
  const [busy, start] = useTransition(); const [err, setErr] = useState<string | null>(null)
  void linkedService
  return (
    <section className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50 p-4">
      <div className="flex flex-wrap items-start gap-3">
        {status === 'scheduled' && <button disabled={busy} className={ghost} onClick={() => { if (confirm('Mark this rehearsal as completed?')) start(async () => setErr((await completeRehearsal(slug, id)).error ?? null)) }}>Mark completed</button>}
        {status === 'cancelled' && <button disabled={busy} className={ghost} onClick={() => start(async () => setErr((await restoreRehearsal(slug, id)).error ?? null))}>Restore</button>}
        {status === 'scheduled' && (
          <form onSubmit={cancel.onSubmit} className="flex flex-wrap items-center gap-2">
            <input name="reason" maxLength={300} placeholder="Reason (shown to people invited)" className="rounded border border-slate-300 px-2 py-1 text-xs" />
            <button disabled={cancel.pending} className="rounded border border-red-300 px-2 py-1 text-xs text-red-800 hover:bg-red-50" onClick={(e) => { if (!confirm('Cancel this rehearsal?')) e.preventDefault() }}>Cancel rehearsal</button>
          </form>
        )}
        <form onSubmit={repeat.onSubmit} className="flex flex-wrap items-center gap-2">
          <label className="text-xs">Repeat weekly for<input name="weeks" type="number" min={1} max={12} defaultValue={4} className="mx-1 w-14 rounded border border-slate-300 px-2 py-1 text-xs" />more weeks</label>
          <button disabled={repeat.pending} className={ghost}>Repeat</button>
        </form>
      </div>
      {(err || cState?.error || rState?.error) && <p role="alert" className="text-sm text-red-700">{err ?? cState?.error ?? rState?.error}</p>}
      {rState?.ok && <p role="status" className="text-sm text-green-700">Copies created (same time, same plan, same people, nobody pre-answered).</p>}
    </section>
  )
}

export function SongRow({ slug, id, item, title, index, count, canEdit }: { slug: string; id: string; item: { id: string; focus_notes: string | null; planned_minutes: number | null }; title: string; index: number; count: number; canEdit: boolean }) {
  const [pending, start] = useTransition(); const [err, setErr] = useState<string | null>(null)
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
      <span><span className="font-mono text-slate-500">{index + 1}.</span> <span className="font-medium">{title}</span>{item.planned_minutes ? <span className="ml-2 text-xs text-slate-500">{item.planned_minutes} min</span> : null}{item.focus_notes && <span className="block text-slate-600">Focus: {item.focus_notes}</span>}{err && <span role="alert" className="block text-red-700">{err}</span>}</span>
      {canEdit && <span className="flex gap-1">
        <button aria-label="Move up" disabled={pending || index === 0} className={ghost} onClick={() => start(async () => setErr((await moveSong(slug, id, item.id, -1)).error ?? null))}>↑</button>
        <button aria-label="Move down" disabled={pending || index === count - 1} className={ghost} onClick={() => start(async () => setErr((await moveSong(slug, id, item.id, 1)).error ?? null))}>↓</button>
        <button disabled={pending} className={ghost} onClick={() => start(async () => setErr((await removeSong(slug, id, item.id)).error ?? null))}>Remove</button></span>}
    </li>
  )
}

export function AddSongForm({ slug, id, library, hasService }: { slug: string; id: string; library: Opt[]; hasService: boolean }) {
  const [state, action] = useActionState(addSong.bind(null, slug, id), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  const ref = useRef<HTMLFormElement>(null)
  const [busy, start] = useTransition(); const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => { if (state?.ok) ref.current?.reset() }, [state])
  return (
    <div className="space-y-2">
      <form ref={ref} onSubmit={onSubmit} className="grid gap-2 sm:grid-cols-4">
        <label className="text-sm sm:col-span-2">Song<select name="song_id" required defaultValue="" className={input}><option value="" disabled>Choose…</option>{library.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="text-sm">Minutes<input name="minutes" type="number" min={0} max={240} className={input} /></label>
        <label className="text-sm">Focus<input name="focus" maxLength={500} className={input} placeholder="e.g. bridge harmonies" /></label>
        <button disabled={pending} className={`${btn} sm:w-fit`}>Add song</button>
      </form>
      <Msg state={state} />
      {hasService && <div><button disabled={busy} className={ghost} onClick={() => start(async () => { const r = await copyServiceSongs(slug, id); setMsg(r.error ?? `Added ${r.count ?? 0} songs from the service.`) })}>Add the service&apos;s songs</button>{msg && <span role="status" className="ml-2 text-xs text-slate-700">{msg}</span>}</div>}
    </div>
  )
}

export function ParticipantRow({ slug, id, p, name, canManage, attendance, canRecord, mine }: { slug: string; id: string; p: { id: string; membership_id: string; response_status: string }; name: string; canManage: boolean; attendance?: string; canRecord: boolean; mine: boolean }) {
  const [pending, start] = useTransition(); const [err, setErr] = useState<string | null>(null)
  const st = STATUS[p.response_status]
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
      <span><span className="font-medium">{name}</span>{mine && <span className="ml-1 text-xs text-slate-500">(you)</span>} <span className={`ml-1 rounded px-2 py-0.5 text-xs ${st.cls}`}>{st.text}</span>{err && <span role="alert" className="ml-2 text-red-700">{err}</span>}</span>
      <span className="flex flex-wrap items-center gap-1">
        {canRecord && (
          <select aria-label={`Attendance of ${name}`} value={attendance ?? ''} disabled={pending} className="rounded border border-slate-300 px-2 py-1 text-xs"
            onChange={(e) => e.target.value && start(async () => setErr((await recordAttendance(slug, id, p.membership_id, e.target.value)).error ?? null))}>
            <option value="">Not recorded</option>{ATTENDANCE.map((a) => <option key={a} value={a}>{ATTENDANCE_LABEL[a]}</option>)}</select>
        )}
        {canManage && (['accepted', 'tentative', 'declined'] as const).map((s) => <button key={s} disabled={pending} title="Record their answer" className={ghost} onClick={() => start(async () => setErr((await rsvp(slug, id, p.id, s)).error ?? null))}>{STATUS[s].text}</button>)}
        {canManage && <button disabled={pending} className={ghost} onClick={() => start(async () => setErr((await removeParticipant(slug, id, p.id)).error ?? null))}>Remove</button>}
      </span>
    </li>
  )
}

export function InvitePanel({ slug, id, hasTeam, candidates }: { slug: string; id: string; hasTeam: boolean; candidates: Opt[] }) {
  const [state, action] = useActionState(inviteMembers.bind(null, slug, id), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  const [busy, start] = useTransition(); const [msg, setMsg] = useState<string | null>(null)
  return (
    <div className="space-y-2 rounded-lg bg-slate-50 p-3">
      <div><button disabled={busy} className={ghost} onClick={() => start(async () => { const r = await inviteTeam(slug, id); setMsg(r.error ?? `Invited ${r.count ?? 0}.`) })}>{hasTeam ? 'Invite the whole team' : 'Invite everyone'}</button>{msg && <span role="status" className="ml-2 text-xs text-slate-700">{msg}</span>}</div>
      <form onSubmit={onSubmit} className="space-y-1">
        <p className="text-sm font-medium">Or choose people</p>
        <div className="grid max-h-40 gap-1 overflow-auto sm:grid-cols-2">{candidates.map((c) => <label key={c.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="membership_id" value={c.id} />{c.name}</label>)}</div>
        <Msg state={state} />
        <button disabled={pending} className={btn}>Invite selected</button>
      </form>
    </div>
  )
}

export function MarkAllPresent({ slug, id }: { slug: string; id: string }) {
  const [pending, start] = useTransition(); const [msg, setMsg] = useState<string | null>(null)
  return (<span><button disabled={pending} className={ghost} onClick={() => start(async () => { const r = await markAllPresent(slug, id); setMsg(r.error ?? `Marked ${r.count ?? 0} present.`) })}>Mark everyone present</button>{msg && <span role="status" className="ml-2 text-xs text-slate-700">{msg}</span>}</span>)
}

export function RsvpButtons({ slug, id, participant, status, reconfirm = false }: { slug: string; id: string; participant: string; status: string; reconfirm?: boolean }) {
  const [pending, start] = useTransition(); const [err, setErr] = useState<string | null>(null)
  const send = (s: string) => start(async () => setErr((await rsvp(slug, id, participant, s)).error ?? null))
  return (
    <div className="space-y-1">{reconfirm && <p role="status" data-testid="reconfirm" className="text-sm font-medium text-amber-800">This rehearsal changed. Please confirm again.</p>}<div className="flex flex-wrap gap-2">
      <button disabled={pending} className={`rounded px-3 py-1.5 text-sm font-medium ${status === 'accepted' ? 'bg-green-700 text-white' : 'border border-green-700 text-green-800'}`} onClick={() => send('accepted')}>I will be there</button>
      <button disabled={pending} className={`rounded px-3 py-1.5 text-sm font-medium ${status === 'tentative' ? 'bg-sky-700 text-white' : 'border border-sky-700 text-sky-800'}`} onClick={() => send('tentative')}>Maybe</button>
      <button disabled={pending} className={`rounded px-3 py-1.5 text-sm font-medium ${status === 'declined' ? 'bg-red-700 text-white' : 'border border-red-700 text-red-800'}`} onClick={() => send('declined')}>I can&apos;t come</button></div>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}</div>
  )
}

export function NoteForm({ slug, id, songs }: { slug: string; id: string; songs: Opt[] }) {
  const [state, action] = useActionState(addNote.bind(null, slug, id), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  const ref = useRef<HTMLFormElement>(null)
  useEffect(() => { if (state?.ok) ref.current?.reset() }, [state])
  return (
    <form ref={ref} onSubmit={onSubmit} className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="text-sm">Type<select name="kind" defaultValue="note" className={input}>{NOTE_KINDS.map((k) => <option key={k} value={k}>{NOTE_LABEL[k]}</option>)}</select></label>
        <label className="text-sm">Who can read it<select name="visibility" defaultValue="participants" className={input}><option value="participants">Everyone invited</option><option value="leaders">Leaders only</option></select></label>
        <label className="text-sm">About song<select name="song_id" defaultValue="" className={input}><option value="">(general)</option>{songs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      </div>
      <label className="block text-sm">Note<textarea name="body" required maxLength={2000} rows={2} className={input} /></label>
      <Msg state={state} />
      <button disabled={pending} className={btn}>Add note</button>
    </form>
  )
}

export function ResolveButton({ slug, id, note, resolved }: { slug: string; id: string; note: string; resolved: boolean }) {
  const [pending, start] = useTransition()
  return <button disabled={pending} className={ghost} onClick={() => start(async () => { await resolveNote(slug, id, note, !resolved) })}>{resolved ? 'Reopen' : 'Mark resolved'}</button>
}

export function TaskForm({ slug, id, participants, songs }: { slug: string; id: string; participants: Opt[]; songs: Opt[] }) {
  const [state, action] = useActionState(createTask.bind(null, slug, id), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  const ref = useRef<HTMLFormElement>(null)
  useEffect(() => { if (state?.ok) ref.current?.reset() }, [state])
  return (
    <form ref={ref} onSubmit={onSubmit} className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="text-sm sm:col-span-3">Task<input name="title" required maxLength={200} className={input} placeholder="e.g. Learn the alto line of the bridge" /></label>
        <label className="text-sm">Due (local time)<input name="due_local" type="datetime-local" className={input} /></label>
        <label className="text-sm">Song<select name="song_id" defaultValue="" className={input}><option value="">(none)</option>{songs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      </div>
      <label className="block text-sm">Details<input name="description" maxLength={2000} className={input} /></label>
      <fieldset><legend className="text-sm font-medium">For (leave all unticked for everyone)</legend>
        <div className="grid max-h-32 gap-1 overflow-auto sm:grid-cols-2">{participants.map((p) => <label key={p.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="assignee" value={p.id} />{p.name}</label>)}</div></fieldset>
      <Msg state={state} />
      <button disabled={pending} className={btn}>Give the task</button>
    </form>
  )
}

export function CloseTaskButton({ slug, id, task }: { slug: string; id: string; task: string }) {
  const [pending, start] = useTransition()
  return <button disabled={pending} className={ghost} onClick={() => start(async () => { await closeTask(slug, id, task) })}>Close task</button>
}

export function TaskButtons({ slug, task, status }: { slug: string; task: string; status: string }) {
  const [pending, start] = useTransition(); const [err, setErr] = useState<string | null>(null)
  return (
    <div className="space-y-1"><div className="flex flex-wrap gap-1">
      {(['todo', 'in_progress', 'done', 'blocked'] as const).map((s) => <button key={s} disabled={pending} className={`rounded px-2 py-1 text-xs ${status === s ? 'bg-indigo-600 text-white' : 'border border-slate-300 hover:bg-slate-50'}`} onClick={() => start(async () => setErr((await updateMyTask(slug, task, s)).error ?? null))}>{TASK_STATUS[s].text}</button>)}</div>
      {err && <p role="alert" className="text-xs text-red-700">{err}</p>}</div>
  )
}
