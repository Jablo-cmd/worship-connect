'use client'
import { useState, useTransition } from 'react'
import { addToTeam, removeFromTeam, setTeamStatus } from './actions'

const btn = 'rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50'
type Status = 'active' | 'inactive' | 'alumni'

export function AddMember({ slug, teamId, candidates }: { slug: string; teamId: string; candidates: { id: string; name: string }[] }) {
  const [pending, start] = useTransition()
  const [pick, setPick] = useState('')
  const [error, setError] = useState<string | null>(null)
  if (!candidates.length) return <p className="text-sm text-slate-500">Everyone in the workspace is already on this team.</p>
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <select aria-label="Member to add" value={pick} onChange={(e) => setPick(e.target.value)} className="rounded border border-slate-300 px-2 py-1.5 text-sm">
          <option value="">Add a member…</option>
          {candidates.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button disabled={pending || !pick} className="rounded bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
          onClick={() => start(async () => { const r = await addToTeam(slug, teamId, pick); setError(r.error ?? null); if (!r.error) setPick('') })}>Add to team</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  )
}

export function RosterRow({ slug, teamId, id, name, status, joined, isMe }: { slug: string; teamId: string; id: string; name: string; status: Status; joined: string; isMe: boolean }) {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const run = (fn: () => Promise<{ error?: string }>) => start(async () => setError((await fn()).error ?? null))
  return (
    <li className="space-y-1 rounded-xl bg-white p-4 shadow">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><span className="font-medium">{name}</span>{isMe && <span className="ml-2 text-xs text-slate-500">(you)</span>}
          <span className="ml-2 text-xs text-slate-500">since {joined}</span></div>
        <div className="flex gap-2">
          <select aria-label={`Status for ${name}`} value={status} disabled={pending} onChange={(e) => run(() => setTeamStatus(slug, teamId, id, e.target.value as Status))}
            className="rounded border border-slate-300 px-2 py-1 text-xs">
            <option value="active">Active</option><option value="inactive">Inactive</option><option value="alumni">Alumni</option>
          </select>
          <button className={btn} disabled={pending} onClick={() => { if (confirm(`Remove ${name} from this team?`)) run(() => removeFromTeam(slug, teamId, id)) }}>Remove</button>
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </li>
  )
}
