'use client'
import { useState, useTransition } from 'react'
import { assignRole, revokeRole, setStatus } from './actions'
import { RoleScopePicker, type PickRole } from '@/components/role-scope-picker'
import type { ScopeOpt } from '@/lib/scopes'

export type Assignment = { id: string; role_id: string; role_name: string; scope_label?: string }
export type Member = { id: string; oracle?: string; display_name: string; status: string; isMe: boolean; assignments: Assignment[] }

export function MemberRow({ slug, member, roles, scopes }: { slug: string; member: Member; roles: PickRole[]; scopes: ScopeOpt[] }) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const run = (fn: () => Promise<{ error?: string }>) => start(async () => { setError((await fn()).error ?? null) })
  const [pick, setPick] = useState({ role: '', scope: 'organisation' })
  const [pickerKey, setPickerKey] = useState(0)
  const btn = 'rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50'

  return (
    <li className="space-y-2 rounded-xl bg-white p-4 shadow">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{member.display_name}{member.isMe && <span className="ml-2 text-xs text-slate-500">(you)</span>}
          {member.oracle && <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700" title="Oracle number">#{member.oracle}</span>}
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
            {a.role_name}{a.scope_label && <span className="text-indigo-600"> · {a.scope_label}</span>}
            {!member.isMe && <button aria-label={`Remove role ${a.role_name}`} disabled={pending} className="font-bold" onClick={() => run(() => revokeRole(slug, a.id))}>×</button>}
          </li>
        ))}
      </ul>
      {!member.isMe && member.status === 'active' && (
        <div className="flex flex-wrap items-end gap-2">
          <RoleScopePicker key={pickerKey} roles={roles} scopes={scopes} disabled={pending} onChange={(role, scope) => setPick({ role, scope })} />
          <button className={btn} disabled={pending || !pick.role}
            onClick={() => run(async () => { const r = await assignRole(slug, member.id, pick.role, pick.scope); if (!r.error) { setPick({ role: '', scope: 'organisation' }); setPickerKey((k) => k + 1) } return r })}>
            Assign role</button>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </li>
  )
}
