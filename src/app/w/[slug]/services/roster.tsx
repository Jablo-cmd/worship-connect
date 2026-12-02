'use client'
import { useActionState, useEffect, useRef, useState, useTransition } from 'react'
import { useKeepInput } from '@/lib/use-keep-input'
import { CATEGORY_LABEL, STATUS, VOCAL_PARTS, describeConflict, type Assignment, type Conflict, type Position } from '@/lib/roster'
import { addAssignment, fillAssignment, removeAssignment, respond, sendInvitations, updateAssignmentDetails } from './roster-actions'

const input = 'mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm'
const btn = 'rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60'
const ghost = 'rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50'
type Person = { id: string; display_name: string }
type Team = { id: string; name: string }

function Conflicts({ conflicts, who }: { conflicts: Conflict[]; who?: string }) {
  return (
    <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
      <p className="font-medium">{who ? `${who}: ` : ''}scheduling conflict</p>
      <ul className="ml-4 list-disc">{conflicts.map((c, i) => <li key={i}>{describeConflict(c)}</li>)}</ul>
    </div>
  )
}

export function AddSlotForm({ slug, serviceId, positions, people, teams }: { slug: string; serviceId: string; positions: Position[]; people: Person[]; teams: Team[] }) {
  const [state, action] = useActionState(addAssignment.bind(null, slug, serviceId), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  const ref = useRef<HTMLFormElement>(null)
  useEffect(() => { if (state?.ok) ref.current?.reset() }, [state])
  return (
    <form ref={ref} onSubmit={onSubmit} className="space-y-2 rounded-xl bg-white p-4 shadow">
      <h3 className="font-semibold">Add a slot</h3>
      <div className="grid gap-2 sm:grid-cols-4">
        <label className="text-sm">Position
          <select name="position_id" required defaultValue="" className={input}><option value="" disabled>Choose…</option>
            {positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label className="text-sm">Person (optional)
          <select name="membership_id" defaultValue="" className={input}><option value="">(leave empty for now)</option>{people.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}</select></label>
        <label className="text-sm">Team (optional)
          <select name="team_id" defaultValue="" className={input}><option value="">(no team)</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
        <label className="text-sm">Vocal part
          <select name="vocal_part" defaultValue="" className={input}><option value="">(n/a)</option>{VOCAL_PARTS.map((v) => <option key={v} value={v}>{v}</option>)}</select></label>
      </div>
      <label className="block text-sm">Instructions (optional)<input name="instructions" maxLength={500} className={input} placeholder="e.g. Bring your own capo" /></label>
      {state?.conflicts && (
        <div className="space-y-1"><Conflicts conflicts={state.conflicts} who={state.person} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="acknowledge" value="yes" /> I know, assign them anyway</label></div>
      )}
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      <button disabled={pending} className={btn}>Add slot</button>
    </form>
  )
}

export function SlotRow({ slug, serviceId, a, position, person, people, teamName, reason, canAssign, locked }:
  { slug: string; serviceId: string; a: Assignment; position: string; person?: string; people: Person[]; teamName?: string; reason?: string; canAssign: boolean; locked: boolean }) {
  const [pending, start] = useTransition(); const [err, setErr] = useState<string | null>(null)
  const [conf, setConf] = useState<{ conflicts: Conflict[]; membership: string | null } | null>(null)
  const [dState, dAction] = useActionState(updateAssignmentDetails.bind(null, slug, serviceId, a.id), undefined)
  const d = useKeepInput(dAction)
  const st = STATUS[a.response_status]
  const fill = (membership: string | null, acknowledge = false) => start(async () => {
    const r = await fillAssignment(slug, serviceId, a.id, membership, acknowledge)
    setErr(r.error ?? null); setConf(r.conflicts ? { conflicts: r.conflicts, membership } : null)
  })
  return (
    <li className={`rounded-xl p-3 shadow ${a.membership_id ? 'bg-white' : 'border border-dashed border-red-300 bg-red-50'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="font-semibold">{position}{a.slot_number > 1 || false ? ` ${a.slot_number}` : ''}</span>
          {a.vocal_part && <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{a.vocal_part}</span>}
          {teamName && <span className="ml-2 text-xs text-slate-500">{teamName}</span>}
          <span className="ml-2 text-sm">{a.membership_id ? person ?? 'Member' : <span className="font-medium text-red-700">Unfilled</span>}</span>
          {a.membership_id && <span className={`ml-2 rounded px-2 py-0.5 text-xs ${st.cls}`}>{a.invited_at ? st.text : 'Not invited yet'}</span>}
          {a.responded_by_membership_id && <span className="ml-1 text-xs text-slate-500">(answered by a leader)</span>}
          {a.conflict_acknowledged_at && <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800" title="A leader knowingly assigned this person despite a conflict">conflict acknowledged</span>}
        </div>
        {canAssign && !locked && (
          <div className="flex flex-wrap items-center gap-1">
            <select aria-label={`Person for ${position}`} value={a.membership_id ?? ''} disabled={pending} className="rounded border border-slate-300 px-2 py-1 text-xs"
              onChange={(e) => fill(e.target.value || null)}>
              <option value="">(unfilled)</option>{people.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}</select>
            <button disabled={pending} className={ghost} onClick={() => { if (confirm('Remove this slot?')) start(async () => setErr((await removeAssignment(slug, serviceId, a.id)).error ?? null)) }}>Remove slot</button>
          </div>
        )}
      </div>
      {reason && <p className="mt-1 text-sm text-red-800">Reason given: {reason}</p>}
      {conf && (
        <div className="mt-2 space-y-1"><Conflicts conflicts={conf.conflicts} />
          <button className={ghost} disabled={pending} onClick={() => fill(conf.membership, true)}>Assign anyway</button>
          <button className={`${ghost} ml-1`} onClick={() => setConf(null)}>Cancel</button></div>
      )}
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      {canAssign && (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs text-indigo-700">Details and reply on their behalf</summary>
          <div className="mt-2 space-y-2">
            <form onSubmit={d.onSubmit} className="grid gap-2 rounded-lg bg-slate-50 p-2 sm:grid-cols-3">
              <label className="text-sm">Vocal part<select name="vocal_part" defaultValue={a.vocal_part ?? ''} disabled={locked} className={input}><option value="">(n/a)</option>{VOCAL_PARTS.map((v) => <option key={v} value={v}>{v}</option>)}</select></label>
              <label className="text-sm sm:col-span-2">Instructions<input name="instructions" defaultValue={a.instructions ?? ''} disabled={locked} maxLength={500} className={input} /></label>
              {dState?.error && <p role="alert" className="text-sm text-red-700 sm:col-span-3">{dState.error}</p>}
              {!locked && <button disabled={d.pending} className={`${btn} sm:col-span-3 sm:w-fit`}>Save details</button>}
            </form>
            {a.membership_id && a.invited_at && !locked && (
              <p className="text-xs text-slate-600">Answered by phone? Record it:
                {(['accepted', 'tentative', 'declined'] as const).map((s) => <button key={s} disabled={pending} className={`${ghost} ml-1`} onClick={() => start(async () => setErr((await respond(slug, serviceId, a.id, s)).error ?? null))}>{STATUS[s].text}</button>)}</p>
            )}
          </div>
        </details>
      )}
    </li>
  )
}

export function InviteBar({ slug, serviceId, uninvited, published }: { slug: string; serviceId: string; uninvited: number; published: boolean }) {
  const [pending, start] = useTransition(); const [msg, setMsg] = useState<string | null>(null)
  if (uninvited === 0 && !msg) return null
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm">
      <span>{uninvited} {uninvited === 1 ? 'person has' : 'people have'} not been invited yet.</span>
      {published
        ? <button disabled={pending || uninvited === 0} className={btn} onClick={() => start(async () => { const r = await sendInvitations(slug, serviceId); setMsg(r.error ?? `Invited ${r.count ?? 0}.`) })}>Send invitations ({uninvited})</button>
        : <span className="text-slate-600">Publish the service first; people cannot see a draft.</span>}
      {msg && <span role="status" className="text-slate-700">{msg}</span>}
    </div>
  )
}

export function ReplyButtons({ slug, serviceId, assignmentId, status }: { slug: string; serviceId: string | null; assignmentId: string; status: string }) {
  const [pending, start] = useTransition(); const [err, setErr] = useState<string | null>(null); const [declining, setDeclining] = useState(false); const [reason, setReason] = useState('')
  const send = (s: string, r?: string) => start(async () => { const x = await respond(slug, serviceId, assignmentId, s, r); setErr(x.error ?? null); if (!x.error) setDeclining(false) })
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button disabled={pending} className={`rounded px-3 py-1.5 text-sm font-medium ${status === 'accepted' ? 'bg-green-700 text-white' : 'border border-green-700 text-green-800'}`} onClick={() => send('accepted')}>I can serve</button>
        <button disabled={pending} className={`rounded px-3 py-1.5 text-sm font-medium ${status === 'tentative' ? 'bg-sky-700 text-white' : 'border border-sky-700 text-sky-800'}`} onClick={() => send('tentative')}>Maybe</button>
        <button disabled={pending} className={`rounded px-3 py-1.5 text-sm font-medium ${status === 'declined' ? 'bg-red-700 text-white' : 'border border-red-700 text-red-800'}`} onClick={() => setDeclining(true)}>I can&apos;t</button>
      </div>
      {declining && (
        <div className="space-y-1 rounded-lg bg-slate-50 p-2">
          <label className="block text-sm">Reason (optional, only you and the people who schedule can read it)<input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} className={input} /></label>
          <button disabled={pending} className={btn} onClick={() => send('declined', reason)}>Send my answer</button>
          <button className={`${ghost} ml-1`} onClick={() => setDeclining(false)}>Cancel</button>
        </div>
      )}
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
    </div>
  )
}

export { CATEGORY_LABEL }
