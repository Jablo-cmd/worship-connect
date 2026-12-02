'use client'
import { useState, useTransition } from 'react'
import { assignRole, revokeRole, setStatus } from './actions'

export type RoleOpt = { id: string; name: string }
export type Assignment = { id: string; role_id: string; role_name: string }
export type Member = { id: string; display_name: string; status: string; isMe: boolean; assignments: Assignment[] }

export function MemberRow({ slug, member, assignable }: { slug: string; member: Member; assignable: RoleOpt[] }) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const run = (fn: () => Promise<{ error?: string }>) => start(async () => { setError((await fn()).error ?? null) })
  const held = new Set(member.assignments.map((a) => a.role_id))
  const addable = assignable.filter((r) => !held.has(r.id))
  const btn = 'rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50'

  return (
    <li className="space-y-2 rounded-xl bg-white p-4 shadow">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{member.display_name}{member.isMe && <span className="ml-2 text-xs text-slate-500">(you)</span>}
          {member.status !== 'active' && <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">{member.status}</span>}</p>
        {!member.isMe && (
          <div className="flex gap-2">
            {member.status === 'active' && <button className={btn} disabled={pending} onClick={() => run(() => setStatus(slug, member.id, 'suspended'))}>Suspend</button>}
            {member.status === 'suspended' && <button className={btn} disabled={pending} onClick={() => run(() => setStatus(slug, member.id, 'active'))}>Reactivate</button>}
            {member.status !== 'removed' && <button className={btn} disabled={pending}
              onClick={() => { if (confirm(`Remove ${member.display_name} from this workspace?`)) run(() => setStatus(slug, member.id, 'removed')) }}>Remove</button>}
          </div>
        )}
      </div>
      <ul className="flex flex-wrap gap-2">
        {member.assignments.map((a) => (
          <li key={a.id} className="flex items-center gap-1 rounded-full bg-indigo-50 px-3 py-1 text-xs text-indigo-800">
            {a.role_name}
            {!member.isMe && <button aria-label={`Remove role ${a.role_name}`} disabled={pending} className="font-bold" onClick={() => run(() => revokeRole(slug, a.id))}>×</button>}
          </li>
        ))}
      </ul>
      {!member.isMe && member.status === 'active' && addable.length > 0 && (
        <select aria-label={`Add a role for ${member.display_name}`} defaultValue="" disabled={pending}
          onChange={(e) => { const v = e.target.value; e.target.value = ''; if (v) run(() => assignRole(slug, member.id, v)) }}
          className="rounded border border-slate-300 px-2 py-1 text-xs">
          <option value="">Add role…</option>
          {addable.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </li>
  )
}
