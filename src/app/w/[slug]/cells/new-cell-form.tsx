'use client'
import { useActionState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { useKeepInput } from '@/lib/use-keep-input'
import { DAYS } from '@/lib/cells'
import { createCell } from './actions'
import { LocationPicker } from './location-picker'

const input = 'mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm'

export function NewCellForm({ slug, parents, center }: { slug: string; parents: { id: string; name: string }[]; center?: [number, number] }) {
  const router = useRouter()
  const [state, action] = useActionState(createCell.bind(null, slug), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  const ref = useRef<HTMLFormElement>(null)
  useEffect(() => { if (state?.ok && state.id) router.push(`/w/${slug}/cells/${state.id}`) }, [state, router, slug])
  return (
    <details className="rounded-xl bg-white p-4 shadow">
      <summary className="cursor-pointer font-semibold">Start a new home cell</summary>
      <form ref={ref} onSubmit={onSubmit} className="mt-3 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">Name<input name="name" required maxLength={100} className={input} /></label>
          <label className="text-sm">Area or suburb<input name="area" maxLength={100} className={input} placeholder="e.g. Northside" /></label>
          <label className="text-sm">Meets on
            <select name="meeting_day" defaultValue="" className={input}><option value="">(not set)</option>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>
          <label className="text-sm">At<input name="meeting_time" type="time" className={input} /></label>
        </div>
        {parents.length > 0 && (
          <label className="block text-sm">Multiplied out of
            <select name="parent_cell_id" defaultValue="" className={input}><option value="">(a brand-new cell)</option>{parents.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        )}
        <LocationPicker center={center} />
        <label className="block text-sm">Notes<textarea name="notes" maxLength={1000} rows={2} className={input} /></label>
        {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
        <button disabled={pending} className="rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60">Create home cell</button>
      </form>
    </details>
  )
}
