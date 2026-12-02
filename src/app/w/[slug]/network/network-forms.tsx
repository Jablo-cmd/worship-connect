'use client'
import { useActionState, useRef, useState, useTransition } from 'react'
import { useKeepInput } from '@/lib/use-keep-input'
import { createNetwork, inviteBranch, joinNetwork, leaveNetwork, removeBranch, revokeInvite } from './actions'

const input = 'mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm'
const btn = 'rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60'

export function CreateNetworkForm({ slug, churchName }: { slug: string; churchName: string }) {
  const [state, action] = useActionState(createNetwork.bind(null, slug), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-xl bg-white p-4 shadow">
      <h2 className="font-semibold">Make {churchName} a head office</h2>
      <p className="text-sm text-slate-600">Create your ministry network, then invite each branch church. Every branch keeps its own workspace, members and leaders. Its Owner must accept your invitation, and can leave at any time.</p>
      <label className="block text-sm">Name of the ministry network<input name="name" required maxLength={120} className={input} placeholder="e.g. Fellowship Divine Ministries" /></label>
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      <button disabled={pending} className={btn}>Create network</button>
    </form>
  )
}

export function JoinNetworkForm({ slug }: { slug: string }) {
  const [state, action] = useActionState(joinNetwork.bind(null, slug), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-xl bg-white p-4 shadow">
      <h2 className="font-semibold">Join a ministry network as a branch</h2>
      <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
        <p className="font-medium">Before you accept, know what the head office will see:</p>
        <ul className="ml-5 list-disc">
          <li>This church&apos;s name and how many active members it has</li>
          <li>Its home cells: names, areas, status, approximate location, how many people, and when they last met</li>
          <li>Whether this church is live (when a leader switches &quot;service live&quot; on)</li>
        </ul>
        <p className="mt-2 font-medium">It will not see:</p>
        <ul className="ml-5 list-disc"><li>Member names, contact details or profiles</li><li>Messages, files, songs, finances or anything else in this workspace</li></ul>
        <p className="mt-2">You can leave the network at any time and the head office loses this view immediately.</p>
      </div>
      <label className="block text-sm">Code from your head office<input name="code" required autoComplete="off" spellCheck={false} className={`${input} font-mono`} /></label>
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      <button disabled={pending} className={btn}>Accept and join</button>
    </form>
  )
}

export function InviteBranchForm({ slug }: { slug: string }) {
  const [state, action] = useActionState(inviteBranch.bind(null, slug), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  const ref = useRef<HTMLFormElement>(null)
  return (
    <div className="space-y-3 rounded-xl bg-white p-4 shadow">
      <h2 className="font-semibold">Invite a branch</h2>
      <form ref={ref} onSubmit={onSubmit} className="flex flex-wrap items-end gap-2">
        <label className="text-sm">Branch name<input name="label" required maxLength={100} className={input} placeholder="e.g. Boksburg" /></label>
        <button disabled={pending} className={btn}>Create invitation code</button>
      </form>
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      {state?.token && (
        <div role="status" className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
          <p className="font-medium">Code for {state.label}. Copy it now: it is shown only once.</p>
          <code className="block break-all rounded bg-white p-2 font-mono text-xs">{state.token}</code>
          <p className="text-slate-700">Give it to the Owner of that church. They open <strong>Network</strong> in their workspace and enter it. It expires in 14 days and works once.</p>
        </div>
      )}
    </div>
  )
}

export function RevokeButton({ slug, id }: { slug: string; id: string }) {
  const [pending, start] = useTransition(); const [err, setErr] = useState<string | null>(null)
  return (
    <span>
      <button disabled={pending} className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50" onClick={() => start(async () => setErr((await revokeInvite(slug, id)).error ?? null))}>Revoke</button>
      {err && <span role="alert" className="ml-2 text-xs text-red-700">{err}</span>}
    </span>
  )
}

export function RemoveBranchButton({ slug, branchId, name }: { slug: string; branchId: string; name: string }) {
  const [pending, start] = useTransition(); const [err, setErr] = useState<string | null>(null)
  return (
    <span>
      <button disabled={pending} className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50"
        onClick={() => { if (confirm(`Remove ${name} from your network? You will no longer see it.`)) start(async () => setErr((await removeBranch(slug, branchId)).error ?? null)) }}>Remove</button>
      {err && <span role="alert" className="ml-2 text-xs text-red-700">{err}</span>}
    </span>
  )
}

export function LeaveNetworkButton({ slug, headOffice }: { slug: string; headOffice: boolean }) {
  const [pending, start] = useTransition(); const [err, setErr] = useState<string | null>(null)
  return (
    <div className="space-y-1">
      <button disabled={pending} className="rounded border border-red-300 px-3 py-1.5 text-sm text-red-800 hover:bg-red-50 disabled:opacity-50"
        onClick={() => { if (confirm(headOffice ? 'Dissolve this network? (Only possible once every branch has been removed.)' : 'Leave the network? The head office will immediately lose its view of this church.')) start(async () => setErr((await leaveNetwork(slug)).error ?? null)) }}>
        {headOffice ? 'Dissolve the network' : 'Leave the network'}</button>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
    </div>
  )
}
