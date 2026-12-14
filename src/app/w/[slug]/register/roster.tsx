'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { markAllPresent, recordAttendance } from '../rehearsals/actions'

const OPTIONS = [
  { key: 'present', label: 'Present', on: 'bg-emerald-600 text-white', off: 'border-emerald-300 text-emerald-800' },
  { key: 'late', label: 'Late', on: 'bg-amber-500 text-white', off: 'border-amber-300 text-amber-800' },
  { key: 'absent', label: 'Absent', on: 'bg-red-600 text-white', off: 'border-red-300 text-red-800' },
  { key: 'excused', label: 'Excused', on: 'bg-sky-600 text-white', off: 'border-sky-300 text-sky-800' },
] as const

/** The register: one row per invited member, one tap to mark. Each tap is saved straight away through the database function,
 *  which refuses it unless you may record attendance for this team. */
export function RegisterRoster({ slug, rehearsal, rows }: { slug: string; rehearsal: string; rows: { id: string; name: string; status: string | null }[] }) {
  const router = useRouter()
  const [state, setState] = useState(() => new Map(rows.map((r) => [r.id, r.status])))
  const [err, setErr] = useState('')
  const [pending, start] = useTransition()
  const marked = [...state.values()].filter(Boolean).length

  function mark(member: string, status: string) {
    const before = state.get(member) ?? null
    setState((m) => new Map(m).set(member, status)); setErr('')
    start(async () => {
      const r = await recordAttendance(slug, rehearsal, member, status)
      if (r.error) { setErr(r.error); setState((m) => new Map(m).set(member, before)) } else router.refresh()
    })
  }
  function all() {
    start(async () => {
      const r = await markAllPresent(slug, rehearsal)
      if (r.error) setErr(r.error); else { setState((m) => new Map(rows.map((x) => [x.id, m.get(x.id) ?? 'present']))); router.refresh() }
    })
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">{marked} of {rows.length} marked</p>
        <button disabled={pending} onClick={all} className="rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-50">Mark everyone not yet marked as present</button>
      </div>
      <ul className="divide-y divide-slate-100 rounded-xl bg-white shadow">
        {rows.map((r) => {
          const cur = state.get(r.id)
          return (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <span className="font-medium">{r.name}</span>
              <span className="flex gap-1" role="group" aria-label={`Attendance for ${r.name}`}>
                {OPTIONS.map((o) => (
                  <button key={o.key} disabled={pending} aria-pressed={cur === o.key} onClick={() => mark(r.id, o.key)}
                    className={`rounded border px-2.5 py-1 text-xs font-medium disabled:opacity-60 ${cur === o.key ? o.on : `bg-white ${o.off}`}`}>{o.label}</button>
                ))}
              </span>
            </li>
          )
        })}
      </ul>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
    </div>
  )
}
