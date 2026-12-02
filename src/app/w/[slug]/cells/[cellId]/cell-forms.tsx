'use client'
import { useActionState, useEffect, useRef, useState, useTransition } from 'react'
import { useKeepInput } from '@/lib/use-keep-input'
import { DAYS, ROLE_LABEL } from '@/lib/cells'
import { addCellMember, addReport, leaveCell, setCellRole, updateCell } from '../actions'

const input = 'mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm'
const btn = 'rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60'

export type CellInfo = { id: string; name: string; area: string | null; status: string; meeting_day: number | null; meeting_time: string | null; notes: string | null }

export function EditCellForm({ slug, cell }: { slug: string; cell: CellInfo }) {
  const [state, action] = useActionState(updateCell.bind(null, slug, cell.id), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  return (
    <details className="rounded-xl bg-white p-4 shadow">
      <summary className="cursor-pointer font-semibold">Edit this cell</summary>
      <form onSubmit={onSubmit} className="mt-3 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">Name<input name="name" required maxLength={100} defaultValue={cell.name} className={input} /></label>
          <label className="text-sm">Area or suburb<input name="area" maxLength={100} defaultValue={cell.area ?? ''} className={input} /></label>
          <label className="text-sm">Meets on
            <select name="meeting_day" defaultValue={cell.meeting_day ?? ''} className={input}><option value="">(not set)</option>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>
          <label className="text-sm">At<input name="meeting_time" type="time" defaultValue={cell.meeting_time?.slice(0, 5) ?? ''} className={input} /></label>
          <label className="text-sm">Status
            <select name="status" defaultValue={cell.status} className={input}>
              <option value="active">Active</option><option value="inactive">Inactive (paused)</option><option value="closed">Closed</option></select></label>
        </div>
        <label className="block text-sm">Notes<textarea name="notes" maxLength={1000} rows={2} defaultValue={cell.notes ?? ''} className={input} /></label>
        {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
        {state?.ok && <p role="status" className="text-sm text-green-700">Saved.</p>}
        <button disabled={pending} className={btn}>Save changes</button>
      </form>
    </details>
  )
}

export function AddMemberForm({ slug, cellId, people, canManage }: { slug: string; cellId: string; people: { id: string; name: string }[]; canManage: boolean }) {
  const [state, action] = useActionState(addCellMember.bind(null, slug, cellId), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  const ref = useRef<HTMLFormElement>(null)
  useEffect(() => { if (state?.ok) ref.current?.reset() }, [state])
  return (
    <form ref={ref} onSubmit={onSubmit} className="flex flex-wrap items-end gap-2">
      <label className="text-sm">Add a person
        <select name="membership_id" required defaultValue="" className={input}><option value="" disabled>Choose…</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      {canManage && (
        <label className="text-sm">As
          <select name="role" defaultValue="member" className={input}>{Object.entries(ROLE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      )}
      <button disabled={pending} className={btn}>Add</button>
      {state?.error && <p role="alert" className="w-full text-sm text-red-700">{state.error}</p>}
    </form>
  )
}

export function RosterRow({ slug, cellId, rowId, name, role, oracle, canManage, canLead, isMe }:
  { slug: string; cellId: string; rowId: string; name: string; role: string; oracle?: string; canManage: boolean; canLead: boolean; isMe: boolean }) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
      <span>
        <span className="font-medium">{name}</span>{isMe && <span className="ml-1 text-xs text-slate-500">(you)</span>}
        {oracle && <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700" title="Oracle number">#{oracle}</span>}
        {!canManage && role !== 'member' && <span className="ml-2 rounded bg-indigo-50 px-2 py-0.5 text-xs text-indigo-800">{ROLE_LABEL[role]}</span>}
        {error && <span role="alert" className="ml-2 text-red-700">{error}</span>}
      </span>
      <span className="flex items-center gap-2">
        {canManage && (
          <select aria-label={`Role of ${name}`} defaultValue={role} disabled={pending} className="rounded border border-slate-300 px-2 py-1 text-xs"
            onChange={(e) => start(async () => setError((await setCellRole(slug, cellId, rowId, e.target.value)).error ?? null))}>
            {Object.entries(ROLE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        )}
        {(canLead || isMe) && (
          <button disabled={pending} className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50"
            onClick={() => { if (confirm(isMe ? 'Leave this home cell?' : `Remove ${name} from this home cell?`)) start(async () => setError((await leaveCell(slug, cellId, rowId)).error ?? null)) }}>
            {isMe ? 'Leave' : 'Remove'}</button>
        )}
      </span>
    </li>
  )
}

export function ReportForm({ slug, cellId, today }: { slug: string; cellId: string; today: string }) {
  const [state, action] = useActionState(addReport.bind(null, slug, cellId), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  const ref = useRef<HTMLFormElement>(null)
  useEffect(() => { if (state?.ok) ref.current?.reset() }, [state])
  return (
    <form ref={ref} onSubmit={onSubmit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm">Date the cell met<input name="met_on" type="date" required max={today} defaultValue={today} className={input} /></label>
        <label className="text-sm">People who came<input name="attendance" type="number" min={0} max={500} required className={input} /></label>
        <label className="text-sm">…of whom visitors<input name="visitors" type="number" min={0} max={500} defaultValue={0} className={input} /></label>
      </div>
      <label className="block text-sm">Notes (optional)<textarea name="notes" maxLength={2000} rows={2} className={input} placeholder="Highlights, prayer needs to share with the pastor, next steps…" /></label>
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      {state?.ok && <p role="status" className="text-sm text-green-700">Report saved.</p>}
      <button disabled={pending} className={btn}>Submit report</button>
    </form>
  )
}
