'use client'
import { useKeepInput } from '@/lib/use-keep-input'
import { useActionState, useEffect, useRef, useState, useTransition } from 'react'
import { RoleScopePicker, type PickRole } from '@/components/role-scope-picker'
import type { ScopeOpt } from '@/lib/scopes'
import { createInvite, resendInvite, revokeInvite, type InviteResult } from './actions'

const inputCls = 'w-full rounded border border-slate-300 px-3 py-2'

function InviteLink({ token, label }: { token: string; label: string }) {
  const url = `${location.origin}/invite/${token}`
  const [copied, setCopied] = useState(false)
  return (
    <div role="status" className="space-y-2 rounded border border-emerald-200 bg-emerald-50 p-3 text-sm">
      <p>{label} This link is shown <strong>once</strong>. Send it to the invitee; it only works for their email address.</p>
      <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs" aria-label="Invitation link" />
      <button type="button" className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
        onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true) }}>{copied ? 'Copied' : 'Copy link'}</button>
    </div>
  )
}

export function InviteForm({ slug, roles, scopes }: { slug: string; roles: PickRole[]; scopes: ScopeOpt[] }) {
  const [state, action] = useActionState(createInvite.bind(null, slug), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => { if (state?.token) formRef.current?.reset() }, [state])
  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-3 rounded-xl bg-white p-4 shadow">
      <h2 className="font-semibold">Invite someone</h2>
      <label className="block text-sm">Email
        <input name="email" type="email" required autoComplete="off" className={`mt-1 ${inputCls}`} /></label>
      <div className="text-sm"><p>Role</p><div className="mt-1"><RoleScopePicker roles={roles} scopes={scopes} allowNoRole /></div></div>
      <label className="block text-sm">Personal message (optional)
        <textarea name="message" maxLength={500} rows={2} className={`mt-1 ${inputCls}`} /></label>
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      {state?.token && <InviteLink token={state.token} label={`Invitation created for ${state.email}.`} />}
      <button disabled={pending} className="rounded bg-indigo-600 px-4 py-2 font-medium text-white disabled:opacity-60">Create invitation</button>
    </form>
  )
}

export function PendingInvite({ slug, id, email, roleName, expires }: { slug: string; id: string; email: string; roleName: string; expires: string }) {
  const [pending, start] = useTransition()
  const [res, setRes] = useState<InviteResult>({})
  const btn = 'rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50'
  return (
    <li className="space-y-2 rounded-xl bg-white p-4 shadow">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><p className="font-medium">{email}</p><p className="text-xs text-slate-500">{roleName} · expires {expires}</p></div>
        <div className="flex gap-2">
          <button className={btn} disabled={pending} onClick={() => start(async () => setRes(await resendInvite(slug, id)))}>Resend (new link)</button>
          <button className={btn} disabled={pending}
            onClick={() => { if (confirm(`Revoke the invitation for ${email}?`)) start(async () => setRes(await revokeInvite(slug, id))) }}>Revoke</button>
        </div>
      </div>
      {res.error && <p role="alert" className="text-sm text-red-700">{res.error}</p>}
      {res.token && <InviteLink token={res.token} label="New link issued; the previous link no longer works." />}
    </li>
  )
}
