'use client'
import { useActionState, useEffect, useRef, useState, useTransition } from 'react'
import { useKeepInput } from '@/lib/use-keep-input'
import { addUnavailability, removeUnavailability } from '../services/roster-actions'

const input = 'mt-1 block rounded border border-slate-300 px-3 py-2 text-sm'

export function UnavailabilityForm({ slug }: { slug: string }) {
  const [state, action] = useActionState(addUnavailability.bind(null, slug), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  const ref = useRef<HTMLFormElement>(null)
  useEffect(() => { if (state?.ok) ref.current?.reset() }, [state])
  return (
    <form ref={ref} onSubmit={onSubmit} className="flex flex-wrap items-end gap-2">
      <label className="text-sm">From<input name="starts_on" type="date" required className={input} /></label>
      <label className="text-sm">To (optional)<input name="ends_on" type="date" className={input} /></label>
      <button disabled={pending} className="rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60">Mark unavailable</button>
      {state?.error && <p role="alert" className="w-full text-sm text-red-700">{state.error}</p>}
    </form>
  )
}

export function RemoveUnavailability({ slug, id }: { slug: string; id: string }) {
  const [pending, start] = useTransition(); const [err, setErr] = useState<string | null>(null)
  return (<span><button disabled={pending} className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50" onClick={() => start(async () => setErr((await removeUnavailability(slug, id)).error ?? null))}>Remove</button>{err && <span role="alert" className="ml-2 text-xs text-red-700">{err}</span>}</span>)
}
