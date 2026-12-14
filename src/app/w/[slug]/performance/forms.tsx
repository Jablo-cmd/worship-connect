'use client'
import { useActionState, useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useKeepInput } from '@/lib/use-keep-input'
import { KINDS, fmtDur, type PerfItem, type Track } from '@/lib/tracks'
import { addItem, archivePerformance, archiveTrack, createPerformance, duplicatePerformance, moveItem, removeItem, saveItem, updatePerformance, updateTrack } from './actions'

export const input = 'mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm'
export const btn = 'rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60'
const ghost = 'rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50'

type Svc = { id: string; name: string }

export function NewPerformanceForm({ slug, services }: { org: string; slug: string; services: Svc[] }) {
  const router = useRouter()
  const [state, action] = useActionState(createPerformance.bind(null, slug), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  useEffect(() => { if (state?.ok && state.id) router.push(`/w/${slug}/performance/${state.id}`) }, [state, router, slug])
  return (
    <details className="rounded-xl bg-white p-4 shadow">
      <summary className="cursor-pointer font-semibold">New performance</summary>
      <form onSubmit={onSubmit} className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-sm">Name<input name="title" required maxLength={200} className={input} placeholder="e.g. Sunday night set" /></label>
        <label className="text-sm">When<input type="datetime-local" name="event_at" className={input} /></label>
        <label className="text-sm sm:col-span-2">Linked service (optional)
          <select name="service" className={input}><option value="">None</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        {state?.error && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{state.error}</p>}
        <div className="sm:col-span-2"><button disabled={pending} className={btn}>Create</button></div>
      </form>
    </details>
  )
}

export function PerformanceDetailsForm({ slug, perf, services }: { slug: string; perf: { id: string; title: string; service_id: string | null; event_at: string | null; notes: string | null }; services: Svc[] }) {
  const [state, action] = useActionState(updatePerformance.bind(null, slug, perf.id), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  const local = perf.event_at ? new Date(new Date(perf.event_at).getTime() - new Date(perf.event_at).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''
  return (
    <details className="rounded-xl bg-white p-4 shadow">
      <summary className="cursor-pointer text-sm font-semibold">Details</summary>
      <form onSubmit={onSubmit} className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-sm">Name<input name="title" required maxLength={200} defaultValue={perf.title} className={input} /></label>
        <label className="text-sm">When<input type="datetime-local" name="event_at" defaultValue={local} className={input} /></label>
        <label className="text-sm sm:col-span-2">Linked service
          <select name="service" defaultValue={perf.service_id ?? ''} className={input}><option value="">None</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="text-sm sm:col-span-2">Notes<textarea name="notes" rows={2} maxLength={2000} defaultValue={perf.notes ?? ''} className={input} /></label>
        {state?.error && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{state.error}</p>}
        {state?.ok && <p role="status" className="text-sm text-emerald-700 sm:col-span-2">Saved.</p>}
        <div className="sm:col-span-2"><button disabled={pending} className={btn}>Save details</button></div>
      </form>
    </details>
  )
}

export function PerformanceActions({ slug, perf, title }: { slug: string; perf: string; title: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [err, setErr] = useState<string>()
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button disabled={pending} className={ghost} onClick={() => start(async () => { const r = await duplicatePerformance(slug, perf, title); if (r.error) setErr(r.error); else if (r.id) router.push(`/w/${slug}/performance/${r.id}`) })}>Duplicate</button>
      <button disabled={pending} className={ghost} onClick={() => { if (!confirm('Archive this performance? It disappears from the list.')) return; start(async () => { const r = await archivePerformance(slug, perf); if (r.error) setErr(r.error); else router.push(`/w/${slug}/performance`) }) }}>Archive</button>
      {err && <span role="alert" className="text-xs text-red-700">{err}</span>}
    </span>
  )
}

export function QueueRow({ slug, perf, item, track, index, last, canManage }: { slug: string; perf: string; item: PerfItem; track: Track | undefined; index: number; last: boolean; canManage: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [cue, setCue] = useState(item.cue_note ?? '')
  const [auto, setAuto] = useState(item.auto_next)
  const [gap, setGap] = useState(item.gap_seconds)
  const [err, setErr] = useState<string>()
  const run = (f: () => Promise<{ error?: string }>) => start(async () => { const r = await f(); setErr(r.error); if (!r.error) router.refresh() })
  const dirty = cue !== (item.cue_note ?? '') || auto !== item.auto_next || gap !== item.gap_seconds
  return (
    <li className="rounded-xl bg-white p-3 shadow">
      <div className="flex items-center gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-sm font-semibold text-indigo-700">{index + 1}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{track?.title ?? 'Track unavailable'}</p>
          <p className="text-xs text-slate-600">{track ? `${KINDS[track.kind] ?? track.kind} · ${fmtDur(track.duration_seconds)}${track.musical_key ? ` · Key ${track.musical_key}` : ''}${track.bpm ? ` · ${track.bpm} BPM` : ''}` : 'It may have been archived.'}</p>
        </div>
        {canManage && (
          <div className="flex shrink-0 gap-1">
            <button aria-label="Move up" disabled={pending || index === 0} className={ghost} onClick={() => run(() => moveItem(slug, perf, item.id, -1))}>↑</button>
            <button aria-label="Move down" disabled={pending || last} className={ghost} onClick={() => run(() => moveItem(slug, perf, item.id, 1))}>↓</button>
            <button aria-label="Remove from queue" disabled={pending} className={ghost} onClick={() => run(() => removeItem(slug, perf, item.id))}>✕</button>
          </div>
        )}
      </div>
      {canManage ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end">
          <label className="text-xs">Cue note (shown big on stage)<input value={cue} onChange={(e) => setCue(e.target.value)} maxLength={300} className={input} placeholder="e.g. Count in 4, drums enter bar 2" /></label>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Start the next track by itself</label>
          <label className="text-xs">Gap (sec)<input type="number" min={0} max={60} value={gap} disabled={!auto} onChange={(e) => setGap(Number(e.target.value))} className={`${input} w-20`} /></label>
          <button disabled={pending || !dirty} className={btn} onClick={() => run(() => saveItem(slug, perf, item.id, cue, auto, gap))}>Save</button>
        </div>
      ) : (item.cue_note && <p className="mt-2 text-sm text-slate-700">Cue: {item.cue_note}</p>)}
      {err && <p role="alert" className="mt-1 text-xs text-red-700">{err}</p>}
    </li>
  )
}

export function AddTrackPicker({ slug, perf, tracks }: { slug: string; perf: string; tracks: Track[] }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [err, setErr] = useState<string>()
  const [q, setQ] = useState('')
  const list = tracks.filter((t) => (t.title + ' ' + (t.artist ?? '')).toLowerCase().includes(q.toLowerCase()))
  return (
    <details className="rounded-xl bg-white p-4 shadow">
      <summary className="cursor-pointer font-semibold">Add tracks to the queue</summary>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your library" className={input} />
      {tracks.length === 0 && <p className="mt-2 text-sm text-slate-600">Your library is empty. Upload tracks first.</p>}
      <ul className="mt-2 max-h-72 divide-y divide-slate-100 overflow-auto">
        {list.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-2 py-2 text-sm">
            <span className="min-w-0 truncate">{t.title}<span className="text-xs text-slate-500"> · {KINDS[t.kind] ?? t.kind} · {fmtDur(t.duration_seconds)}</span></span>
            <button disabled={pending} className={ghost} onClick={() => start(async () => { const r = await addItem(slug, perf, t.id); setErr(r.error); if (!r.error) router.refresh() })}>+ Add</button>
          </li>
        ))}
      </ul>
      {err && <p role="alert" className="mt-1 text-sm text-red-700">{err}</p>}
    </details>
  )
}

export function TrackRow({ slug, track, canManage }: { slug: string; track: Track; canManage: boolean }) {
  const [state, action] = useActionState(updateTrack.bind(null, slug, track.id), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  const [p2, start] = useTransition()
  const [err, setErr] = useState<string>()
  const router = useRouter()
  if (!canManage) return null
  return (
    <details className="mt-2">
      <summary className="cursor-pointer text-xs text-indigo-700">Edit</summary>
      <form onSubmit={onSubmit} className="mt-2 grid gap-2 sm:grid-cols-4">
        <label className="text-xs sm:col-span-2">Title<input name="title" required maxLength={200} defaultValue={track.title} className={input} /></label>
        <label className="text-xs sm:col-span-2">Artist<input name="artist" maxLength={200} defaultValue={track.artist ?? ''} className={input} /></label>
        <label className="text-xs">Type<select name="kind" defaultValue={track.kind} className={input}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="text-xs">Key<input name="key" maxLength={10} defaultValue={track.musical_key ?? ''} className={input} /></label>
        <label className="text-xs">BPM<input name="bpm" type="number" min={30} max={300} defaultValue={track.bpm ?? ''} className={input} /></label>
        <label className="text-xs sm:col-span-4">Notes<input name="notes" maxLength={1000} defaultValue={track.notes ?? ''} className={input} /></label>
        {(state?.error || err) && <p role="alert" className="text-xs text-red-700 sm:col-span-4">{state?.error ?? err}</p>}
        {state?.ok && <p role="status" className="text-xs text-emerald-700 sm:col-span-4">Saved.</p>}
        <div className="flex gap-2 sm:col-span-4">
          <button disabled={pending} className={btn}>Save</button>
          <button type="button" disabled={p2} className={ghost} onClick={() => { if (!confirm('Remove this track from the library? It is also removed from every queue.')) return; start(async () => { const r = await archiveTrack(slug, track.id); setErr(r.error); if (!r.error) router.refresh() }) }}>Remove from library</button>
        </div>
      </form>
    </details>
  )
}
