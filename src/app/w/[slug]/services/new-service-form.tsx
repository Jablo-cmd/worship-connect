'use client'
import { useActionState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useKeepInput } from '@/lib/use-keep-input'
import { createService } from './actions'

const input = 'mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm'

export function NewServiceForm({ slug, recent }: { slug: string; recent: { id: string; title: string; when: string }[] }) {
  const router = useRouter()
  const [state, action] = useActionState(createService.bind(null, slug), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  useEffect(() => { if (state?.ok && state.id) router.push(`/w/${slug}/services/${state.id}`) }, [state, router, slug])
  return (
    <details className="rounded-xl bg-white p-4 shadow">
      <summary className="cursor-pointer font-semibold">Plan a new service</summary>
      <form onSubmit={onSubmit} className="mt-3 space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm sm:col-span-3">Name of the service<input name="title" required maxLength={200} className={input} placeholder="e.g. Sunday Service" /></label>
          <label className="text-sm">Date and time it starts<input name="starts_local" type="datetime-local" required className={input} /></label>
          <label className="text-sm">How long (hours)<input name="duration_hours" type="number" step="0.25" min="0.25" max="12" defaultValue="2" className={input} /></label>
        </div>
        {recent.length > 0 && (
          <label className="block text-sm">Copy an earlier service to save time
            <select name="copy_from" defaultValue="" className={input}>
              <option value="">No, start empty</option>
              {recent.map((r) => <option key={r.id} value={r.id}>{r.title} · {r.when}</option>)}
            </select></label>
        )}
        <label className="block text-sm">Notes (optional)<textarea name="description" maxLength={2000} rows={2} className={input} /></label>
        {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
        <button disabled={pending} className="rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60">Start planning</button>
      </form>
    </details>
  )
}
