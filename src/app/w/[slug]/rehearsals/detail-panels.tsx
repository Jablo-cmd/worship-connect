'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { AudiencePicker } from './audience-picker'
import { pickFromRows, type AudienceRow } from '@/lib/audience'
import { nudgeRehearsal, respondRehearsal, setAudience } from './actions'

const input = 'mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm'
const ghost = 'rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-50'
type Opt = { id: string; name: string }

/** The member's own answer: yes / maybe / no, an optional short reason, and "running late". No health details are asked for. */
export function RespondPanel({ slug, id, participant, status, reconfirm, note, late }: { slug: string; id: string; participant: string; status: string; reconfirm: boolean; note: string; late: number | null }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<{ ok?: boolean; error?: string } | null>(null)
  const [text, setText] = useState(note)
  const [mins, setMins] = useState(late ? String(late) : '')
  const send = (s: string) => start(async () => {
    const m = mins ? Number(mins) : null
    const r = await respondRehearsal(slug, id, participant, s, text, s === 'declined' ? null : m)
    setMsg(r.error ? { error: r.error } : { ok: true }); if (!r.error) router.refresh()
  })
  const b = (s: string, label: string, on: string, off: string) => (
    <button disabled={pending} aria-pressed={status === s} onClick={() => send(s)} className={`rounded px-3 py-1.5 text-sm font-medium ${status === s ? on : off}`}>{label}</button>
  )
  return (
    <div className="space-y-2">
      {reconfirm && <p role="status" data-testid="reconfirm" className="text-sm font-medium text-amber-800">This rehearsal changed. Please confirm again.</p>}
      <div className="flex flex-wrap gap-2">
        {b('accepted', 'I will be there', 'bg-green-700 text-white', 'border border-green-700 text-green-800')}
        {b('tentative', 'Maybe', 'bg-sky-700 text-white', 'border border-sky-700 text-sky-800')}
        {b('declined', "I can't come", 'bg-red-700 text-white', 'border border-red-700 text-red-800')}
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="text-sm sm:col-span-2">Short note for your leader (optional)
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={200} placeholder="e.g. Work until 7" data-testid="rsvp-note" className={input} /></label>
        <label className="text-sm">Running late by (minutes)
          <input value={mins} onChange={(e) => setMins(e.target.value)} type="number" min={1} max={240} data-testid="rsvp-late" className={input} /></label>
      </div>
      <p className="text-xs text-slate-600">Please do not include medical details. Your note is shown to your leaders only.</p>
      {msg?.error && <p role="alert" className="text-sm text-red-700">{msg.error}</p>}
      {msg?.ok && <p role="status" className="text-sm text-green-700">Saved.</p>}
    </div>
  )
}

/** Directors: change who the rehearsal is for. Shows the head-count before saving; confirmation required to notify everyone. */
export function AudienceEditor({ slug, id, teams, people, instruments, orgWide, rows }: { slug: string; id: string; teams: Opt[]; people: Opt[]; instruments: string[]; orgWide: boolean; rows: AudienceRow[] }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [cur, setCur] = useState<{ rows: AudienceRow[]; everyone: boolean; confirmed: boolean }>({ rows, everyone: rows.some((r) => r.kind === 'organisation'), confirmed: false })
  const [msg, setMsg] = useState<{ ok?: boolean; error?: string } | null>(null)
  const save = () => start(async () => {
    const r = await setAudience(slug, id, cur.rows, cur.confirmed)
    setMsg(r.error ? { error: r.error } : { ok: true }); if (!r.error) router.refresh()
  })
  return (
    <details className="rounded-xl bg-white p-4 shadow" data-testid="audience-editor">
      <summary className="cursor-pointer font-semibold">Who is this for? ({rows.length ? 'change' : 'not set'})</summary>
      <div className="mt-3 space-y-3">
        <p className="text-sm text-slate-600">People added here are invited and notified. If you narrow the audience, people it added are removed unless they already have an attendance record. People you invited by hand stay.</p>
        <AudiencePicker slug={slug} teams={teams} people={people} instruments={instruments} canOrg={orgWide} initial={pickFromRows(rows)} onRows={(r, everyone, confirmed) => setCur({ rows: r, everyone, confirmed })} />
        {msg?.error && <p role="alert" className="text-sm text-red-700">{msg.error}</p>}
        {msg?.ok && <p role="status" className="text-sm text-green-700">Audience saved.</p>}
        <button type="button" disabled={pending} onClick={save} data-testid="audience-save" className="rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60">Save audience</button>
      </div>
    </details>
  )
}

export type NonResponder = { membership_id: string; display_name: string; response_status: string; needs_reconfirmation: boolean; voice_parts: string[] | null; primary_instrument: string | null }

/** Directors: who has not answered (or must reconfirm), with a one-tap reminder. */
export function NonResponders({ slug, id, rows }: { slug: string; id: string; rows: NonResponder[] }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<{ ok?: boolean; error?: string } | null>(null)
  const send = (members: string[] | null) => start(async () => {
    const r = await nudgeRehearsal(slug, id, members)
    setMsg(r.error ? { error: r.error } : { ok: true }); if (!r.error) router.refresh()
  })
  if (!rows.length) return <p className="text-sm text-green-800" data-testid="no-nonresponders">Everyone invited has answered.</p>
  return (
    <div className="space-y-2" data-testid="non-responders">
      <p className="text-sm font-medium">Not answered yet ({rows.length})</p>
      <ul className="divide-y divide-slate-100 text-sm">
        {rows.map((r) => (
          <li key={r.membership_id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
            <span>{r.display_name}{r.needs_reconfirmation && <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">must reconfirm</span>}
              <span className="ml-2 text-xs text-slate-500">{[...(r.voice_parts ?? []), r.primary_instrument].filter(Boolean).join(' · ')}</span></span>
            <button disabled={pending} className={ghost} onClick={() => send([r.membership_id])}>Remind</button>
          </li>
        ))}
      </ul>
      <button disabled={pending} className={ghost} data-testid="nudge-all" onClick={() => send(null)}>Remind everyone who has not answered</button>
      {msg?.error && <p role="alert" className="text-sm text-red-700">{msg.error}</p>}
      {msg?.ok && <p role="status" className="text-sm text-green-700">Reminders sent.</p>}
    </div>
  )
}
