'use client'
import { useActionState, useEffect, useRef, useState, useTransition } from 'react'
import { useKeepInput } from '@/lib/use-keep-input'
import { CATEGORY_LABEL } from '@/lib/roster'
import { addPosition, archivePosition, loadStandardPositions } from '../roster-actions'

const input = 'mt-1 block rounded border border-slate-300 px-3 py-2 text-sm'

export function PositionForms({ slug, empty }: { slug: string; empty: boolean }) {
  const [state, action] = useActionState(addPosition.bind(null, slug), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  const ref = useRef<HTMLFormElement>(null)
  const [busy, start] = useTransition(); const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => { if (state?.ok) ref.current?.reset() }, [state])
  return (
    <div className="space-y-3 rounded-xl bg-white p-4 shadow">
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={busy} className={`rounded px-4 py-2 text-sm font-medium disabled:opacity-60 ${empty ? 'bg-indigo-600 text-white' : 'border border-slate-300'}`}
          onClick={() => start(async () => { const r = await loadStandardPositions(slug); setMsg(r.error ?? `Added ${r.count ?? 0} positions.`) })}>Load the standard list</button>
        {msg && <span role="status" className="text-sm text-slate-700">{msg}</span>}
      </div>
      <form ref={ref} onSubmit={onSubmit} className="flex flex-wrap items-end gap-2">
        <label className="text-sm">New position<input name="name" required maxLength={100} className={input} placeholder="e.g. Saxophone" /></label>
        <label className="text-sm">Type<select name="category" defaultValue="instrument" className={input}>{Object.entries(CATEGORY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <button disabled={pending} className="rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60">Add</button>
        {state?.error && <p role="alert" className="w-full text-sm text-red-700">{state.error}</p>}
      </form>
    </div>
  )
}

export function ArchiveButton({ slug, id }: { slug: string; id: string }) {
  const [pending, start] = useTransition(); const [err, setErr] = useState<string | null>(null)
  return (<span><button disabled={pending} className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50" onClick={() => { if (confirm('Archive this position? Existing rosters keep it.')) start(async () => setErr((await archivePosition(slug, id)).error ?? null)) }}>Archive</button>{err && <span role="alert" className="ml-2 text-xs text-red-700">{err}</span>}</span>)
}
