'use client'
import { useActionState } from 'react'
import { createWorkspace } from './actions'

export function CreateWorkspaceForm() {
  const [state, action, pending] = useActionState(createWorkspace, undefined)
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  return (
    <form action={action} className="space-y-3 rounded-xl bg-white p-4 shadow">
      <h2 className="font-semibold">Create a workspace</h2>
      <input name="name" required placeholder="Church name" className="w-full rounded border border-slate-300 px-3 py-2" />
      <input name="slug" placeholder="web-address (optional)" className="w-full rounded border border-slate-300 px-3 py-2" />
      <input type="hidden" name="timezone" value={tz} />
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      <button disabled={pending} className="rounded bg-indigo-600 px-4 py-2 font-medium text-white disabled:opacity-60">Create</button>
    </form>
  )
}
