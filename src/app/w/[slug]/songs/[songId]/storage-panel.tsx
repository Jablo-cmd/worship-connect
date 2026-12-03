'use client'
import { useState, useTransition } from 'react'
import { POLICY_POINTS, POLICY_TITLE, POLICY_VERSION, storageBlockers } from '@/lib/rights'
import { acceptRightsPolicy, purgeLyrics, setLyricsStorage } from '../actions'

const btn = 'rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60'
const ghost = 'rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-50'

/** The copyright step for one song: accept the church's policy, then switch lyrics storage on for THIS song. Only rights managers see it. */
export function StoragePanel({ slug, songId, basis, licenceReference, accepted, lyricsOn, storedCount }:
  { slug: string; songId: string; basis: string; licenceReference: string | null; accepted: boolean; lyricsOn: boolean; storedCount: number }) {
  const [pending, start] = useTransition(); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null)
  const [agree, setAgree] = useState(false)
  const blockers = storageBlockers(basis, licenceReference, accepted)
  const run = (fn: () => Promise<{ error?: string }>, done?: string) => start(async () => { const r = await fn(); setErr(r.error ?? null); setMsg(r.error ? null : done ?? null) })
  return (
    <section aria-labelledby="h-store" className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50 p-4">
      <h2 id="h-store" className="font-semibold">Lyrics storage for this song</h2>
      <p className="text-sm text-slate-700">Status: <strong className={lyricsOn ? 'text-green-800' : 'text-slate-700'}>{lyricsOn ? 'on: members can read the lyrics' : 'off: no lyrics are shown to members'}</strong>{storedCount > 0 && ` · ${storedCount} stored ${storedCount === 1 ? 'section' : 'sections'}`}</p>

      {!accepted && (
        <div className="space-y-2 rounded-lg bg-white p-3">
          <h3 className="text-sm font-semibold">{POLICY_TITLE} <span className="font-normal text-slate-500">(version {POLICY_VERSION})</span></h3>
          <ul className="ml-5 list-disc space-y-1 text-sm text-slate-700">{POLICY_POINTS.map((p) => <li key={p}>{p}</li>)}</ul>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1" /> I have read this and I accept it on behalf of our church.</label>
          <button disabled={pending || !agree} className={btn} onClick={() => run(() => acceptRightsPolicy(slug), 'Policy accepted.')}>Accept the policy</button>
        </div>
      )}
      {accepted && <p className="text-sm text-green-800">You have accepted the music-rights policy (version {POLICY_VERSION}).</p>}

      {!lyricsOn && blockers.filter((b) => !b.startsWith('Accept')).length > 0 && (
        <ul className="ml-5 list-disc text-sm text-amber-900">{blockers.filter((b) => !b.startsWith('Accept')).map((b) => <li key={b}>{b}</li>)}</ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!lyricsOn
          ? <button disabled={pending || blockers.length > 0} className={btn} onClick={() => run(() => setLyricsStorage(slug, songId, true), 'Lyrics storage is on.')}>Allow lyrics for this song</button>
          : <button disabled={pending} className={ghost} onClick={() => { if (confirm('Switch lyrics off? Members stop seeing the lyrics immediately. Stored text is kept until you remove it.')) run(() => setLyricsStorage(slug, songId, false), 'Lyrics storage is off.') }}>Switch lyrics off</button>}
        {storedCount > 0 && <button disabled={pending} className="rounded border border-red-300 px-3 py-1.5 text-sm text-red-800 hover:bg-red-50 disabled:opacity-50"
          onClick={() => { if (confirm('Remove ALL stored lyrics of this song? This cannot be undone.')) start(async () => { const r = await purgeLyrics(slug, songId); setErr(r.error ?? null); setMsg(r.error ? null : `Removed ${r.count ?? 0} sections of lyrics.`) }) }}>Remove all stored lyrics</button>}
      </div>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      {msg && <p role="status" className="text-sm text-green-800">{msg}</p>}
    </section>
  )
}
