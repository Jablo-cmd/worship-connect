'use client'
import { useActionState } from 'react'
import { addChurch, newOwnerLink, type AddState } from './actions'

const field = 'mt-1 w-full rounded border border-slate-300 px-3 py-2'

export function LinkBox({ s }: { s: AddState }) {
  if (!s.link) return null
  return (
    <div className="space-y-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm" role="status">
      <p className="font-medium text-emerald-900">{s.church} is ready. Send this link to {s.email}:</p>
      <input readOnly value={s.link} onFocus={(e) => e.currentTarget.select()} className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs" />
      <p className="text-emerald-900">The owner opens the link, signs in or creates an account, and becomes the owner of the church. The link works once and expires on {new Date(s.expires!).toLocaleDateString()}. It is shown only now, so copy it before you leave this page.</p>
    </div>
  )
}

export function AddChurchForm({ zones, defaultZone }: { zones: string[]; defaultZone: string }) {
  const [state, action, pending] = useActionState(addChurch, undefined)
  return (
    <form action={action} className="space-y-3 rounded-xl bg-white p-4 shadow">
      <h2 className="text-lg font-semibold">Add a church</h2>
      <label className="block text-sm">Church name
        <input name="name" required placeholder="Fellowship Divine Bedfordview" className={field} /></label>
      <label className="block text-sm">Email address of the church’s owner
        <input name="email" type="email" required placeholder="pastor@church.org" className={field} /></label>
      <label className="block text-sm">Where is the church? (time zone)
        <select name="timezone" defaultValue={defaultZone} className={field}>{zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}</select></label>
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      <button disabled={pending} className="rounded bg-indigo-600 px-4 py-2 font-medium text-white disabled:opacity-60">{pending ? 'Adding…' : 'Add church and get the owner’s link'}</button>
      {state && <LinkBox s={state} />}
    </form>
  )
}

export function NewLinkForm({ org, church, email }: { org: string; church: string; email: string }) {
  const [state, action, pending] = useActionState(newOwnerLink, undefined)
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="org" value={org} /><input type="hidden" name="church" value={church} />
      <input name="email" type="email" required defaultValue={email} aria-label="Owner’s email" className="w-full rounded border border-slate-300 px-2 py-1 text-sm" />
      <button disabled={pending} className="rounded border border-indigo-600 px-3 py-1 text-sm text-indigo-700 disabled:opacity-60">Make a new owner link</button>
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      {state && <LinkBox s={state} />}
    </form>
  )
}
