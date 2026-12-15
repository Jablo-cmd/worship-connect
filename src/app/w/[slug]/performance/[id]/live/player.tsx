'use client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/browser'
import { BUCKET, KINDS, fmtDur, fmtSize, type PerfItem, type Track } from '@/lib/tracks'
import { PlayerEngine, type EngineSnapshot } from '@/lib/player-engine'
import { afterEnd, needsConfirm, nextIndex, prevIndex } from '@/lib/queue-nav'
import { OfflineStore, offlineSupported, requestPersistence, storageEstimate, type OfflineScope, type OfflineStatus } from '@/lib/offline-store'

type Entry = { item: PerfItem; track: Track }

const STATE_LABEL: Record<string, { text: string; cls: string }> = {
  empty: { text: 'NO TRACK', cls: 'bg-slate-600' }, ready: { text: 'READY · STOPPED', cls: 'bg-slate-600' },
  starting: { text: 'STARTING…', cls: 'bg-amber-600' }, playing: { text: '● PLAYING', cls: 'bg-emerald-600' },
  paused: { text: '❚❚ PAUSED', cls: 'bg-amber-600' }, stopped: { text: '■ STOPPED', cls: 'bg-slate-600' },
  ended: { text: 'FINISHED', cls: 'bg-slate-600' }, error: { text: '⚠ UNAVAILABLE', cls: 'bg-red-700' },
}
const OFFLINE_LABEL: Record<OfflineStatus | 'checking', string> = { ready: '✓ Offline', missing: 'Not downloaded', incomplete: 'Incomplete', checking: '…' }

/** Stage-side operator player: one device, one output, nothing auto-starts unless that queue item says so. */
export function LivePlayer({ title, userId, org, queue }: { title: string; userId: string; org: string; queue: Entry[] }) {
  const audioEl = useRef<HTMLAudioElement | null>(null)
  const engine = useRef<PlayerEngine | null>(null)
  const store = useMemo(() => (offlineSupported() ? new OfflineStore() : null), [])
  const scope = useMemo<OfflineScope>(() => ({ userId, orgId: org }), [userId, org])
  const urls = useRef(new Map<string, string>()) // object URLs for at most the current and next tracks
  const gapTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const curRef = useRef(0)
  const seq = useRef(0)
  const [snap, setSnap] = useState<EngineSnapshot>({ state: 'empty', position: 0, duration: 0, volume: 1, fading: false, buffering: false, interrupted: false })
  const [cur, setCur] = useState(0)
  const [pendingJump, setPendingJump] = useState<number | null>(null)
  const [msg, setMsg] = useState<string>()
  const [online, setOnline] = useState(true)
  const [mounted, setMounted] = useState(false) // browser-only facts (IndexedDB, connection) must not change what the server rendered
  const [status, setStatus] = useState<Record<string, OfflineStatus>>({})
  const [progress, setProgress] = useState<Record<string, number>>({})
  const [downloading, setDownloading] = useState(false)
  const [free, setFree] = useState<{ free: number | null; persisted: boolean }>({ free: null, persisted: false })

  const refs = useMemo(() => queue.map((q) => q.track), [queue])
  const clearGap = () => { if (gapTimer.current) { clearTimeout(gapTimer.current); gapTimer.current = null } }

  const refreshStatus = useCallback(async () => {
    if (!store) return
    try { setStatus(await store.status(scope, refs)) } catch { setStatus({}) }
    setFree(await storageEstimate())
  }, [store, scope, refs])

  // Source for a track: the offline copy if there is one, otherwise a one-off download held in memory (needs a connection).
  const sourceFor = useCallback(async (t: Track): Promise<string> => {
    const have = urls.current.get(t.id); if (have) return have
    let blob = store ? await store.getBlob(scope, t).catch(() => null) : null
    if (!blob) {
      const { data, error } = await createClient().storage.from(BUCKET).download(t.storage_path)
      if (error || !data) throw new Error('unavailable')
      blob = new Blob([data], { type: t.mime_type })
    }
    const u = URL.createObjectURL(blob); urls.current.set(t.id, u); return u
  }, [store, scope])

  const release = (keep: string[]) => { for (const [id, u] of urls.current) if (!keep.includes(id)) { URL.revokeObjectURL(u); urls.current.delete(id) } }

  const cue = useCallback(async (i: number, autoplay: boolean) => {
    const e = queue[i]; const eng = engine.current; if (!e || !eng) return
    clearGap(); const my = ++seq.current
    eng.load(null); curRef.current = i; setCur(i); setPendingJump(null); setMsg(undefined)
    try {
      const u = await sourceFor(e.track)
      if (my !== seq.current) return // a newer command superseded this one
      eng.load(u); release([e.track.id, queue[i + 1]?.track.id ?? ''])
      if (autoplay) await eng.play()
    } catch { if (my === seq.current) setMsg(`“${e.track.title}” is unavailable. ${navigator.onLine ? 'Try again, or skip it.' : 'You are offline and it is not downloaded on this device.'}`) }
  }, [queue, sourceFor])

  // Engine lifecycle.
  useEffect(() => {
    const el = audioEl.current; if (!el) return
    const eng = new PlayerEngine(el); engine.current = eng; const held = urls.current
    const off = eng.subscribe((s) => {
      setSnap(s)
      if (s.state === 'ended') {
        const a = afterEnd(queue.map((q) => q.item), curRef.current)
        if (a.next === null) return
        const n = a.next
        void cue(n, false).then(() => { if (a.autoplay) gapTimer.current = setTimeout(() => { void engine.current?.play() }, a.gapMs) })
      }
    })
    const t = setTimeout(() => { void cue(0, false) }, 0)
    return () => { clearTimeout(t); off(); clearGap(); eng.destroy(); engine.current = null; held.forEach((u) => URL.revokeObjectURL(u)); held.clear() }
  }, [queue, cue])

  // Offline housekeeping, connection state, service worker, wake lock.
  useEffect(() => {
    const t = setTimeout(() => { setMounted(true); setOnline(navigator.onLine); void store?.purgeExcept(userId).then(refreshStatus) }, 0)
    const on = () => setOnline(true), off = () => setOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => undefined)
    let lock: { release: () => Promise<void> } | null = null
    const getLock = async () => { try { lock = (await (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen')) ?? null } catch { lock = null } }
    void getLock(); const vis = () => { if (document.visibilityState === 'visible') void getLock() }
    document.addEventListener('visibilitychange', vis)
    return () => { clearTimeout(t); window.removeEventListener('online', on); window.removeEventListener('offline', off); document.removeEventListener('visibilitychange', vis); void lock?.release() }
  }, [store, userId, refreshStatus])

  const downloadAll = async () => {
    if (!store || downloading) return
    setDownloading(true); setMsg(undefined)
    const todo = queue.map((q) => q.track).filter((t) => status[t.id] !== 'ready')
    const need = todo.reduce((n, t) => n + t.size_bytes, 0)
    const est = await storageEstimate()
    if (est.free !== null && est.free < need * 1.2) { setMsg(`Not enough free space on this device: ${fmtSize(need)} needed, about ${fmtSize(est.free)} free.`); setDownloading(false); return }
    await requestPersistence()
    const supabase = createClient()
    for (const t of todo) {
      try {
        const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(t.storage_path, 900)
        if (error || !data) throw new Error('url')
        await store.download(scope, t, data.signedUrl, (f) => setProgress((p) => ({ ...p, [t.id]: f })))
      } catch { setMsg(`Could not finish downloading “${t.title}”. It was not saved. Check your connection and try again.`) }
      setProgress((p) => { const { [t.id]: _drop, ...rest } = p; void _drop; return rest })
      await refreshStatus()
    }
    setDownloading(false)
  }

  const sounding = snap.state === 'playing' || snap.state === 'starting'
  const go = useCallback((i: number | null) => {
    if (i === null) return
    if (needsConfirm(engine.current?.isSounding ?? false, curRef.current, i)) { setPendingJump(i); return }
    void cue(i, false)
  }, [cue])
  const toggle = useCallback(() => { const e = engine.current; if (!e) return; clearGap(); if (e.isSounding) e.pause(); else void e.play() }, [])
  const stop = useCallback(() => { clearGap(); seq.current++; engine.current?.stop() }, [])

  useEffect(() => {
    const k = (ev: KeyboardEvent) => {
      if (/INPUT|TEXTAREA|SELECT|BUTTON/.test((ev.target as HTMLElement)?.tagName ?? '') && ev.code === 'Space') return
      if (/INPUT|TEXTAREA|SELECT/.test((ev.target as HTMLElement)?.tagName ?? '')) return
      if (ev.code === 'Space') { ev.preventDefault(); toggle() }
      else if (ev.key === 'ArrowRight') go(nextIndex(curRef.current, queue.length))
      else if (ev.key === 'ArrowLeft') go(prevIndex(curRef.current))
      else if (ev.key.toLowerCase() === 'f') engine.current?.fadeOut()
      else if (ev.key === 'Escape') { stop(); setPendingJump(null) }
    }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [toggle, go, stop, queue.length])

  const e = queue[cur]; const label = STATE_LABEL[snap.state] ?? STATE_LABEL.empty
  const offlineReady = queue.filter((q) => status[q.track.id] === 'ready').length
  const big = 'min-h-16 rounded-xl px-6 py-4 text-lg font-semibold text-white disabled:opacity-40'

  return (
    <div className="mt-2 space-y-4">
      <audio ref={audioEl} preload="auto" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="text-sm"><span className={`rounded px-2 py-0.5 text-white ${online ? 'bg-emerald-700' : 'bg-red-700'}`}>{online ? 'Online' : 'Offline'}</span>
          <span className="ml-2 text-slate-600">{offlineReady}/{queue.length} saved on this device</span></p>
      </div>
      <div role="status" aria-live="polite" className={`rounded-xl px-4 py-3 text-center text-2xl font-bold text-white ${label.cls}`}>{label.text}</div>
      {snap.interrupted && <p role="alert" className="rounded bg-amber-100 p-2 text-sm font-medium text-amber-900">Playback was paused by the device (a call, another app or headphones). Tap Play to continue.</p>}
      {snap.buffering && sounding && <p className="rounded bg-amber-100 p-2 text-sm text-amber-900">Waiting for audio…</p>}
      {(msg || snap.error) && <p role="alert" className="rounded bg-red-100 p-2 text-sm text-red-900">{msg ?? snap.error}</p>}
      {pendingJump !== null && (
        <div role="alertdialog" aria-label="Confirm track change" className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-3">
          <span className="font-medium">A track is playing. Stop it and cue “{queue[pendingJump]?.track.title}”?</span>
          <button className="min-h-12 rounded bg-amber-600 px-5 font-semibold text-white" onClick={() => { stop(); void cue(pendingJump, false) }}>Stop and cue</button>
          <button className="min-h-12 rounded border border-slate-300 px-5" onClick={() => setPendingJump(null)}>Keep playing</button>
        </div>
      )}
      <div className="rounded-2xl bg-slate-900 p-5 text-white">
        <p className="text-xs uppercase tracking-wide text-slate-400">Track {cur + 1} of {queue.length}</p>
        <p className="mt-1 text-3xl font-bold">{e?.track.title}</p>
        <p className="text-sm text-slate-300">{e ? `${KINDS[e.track.kind] ?? e.track.kind}${e.track.musical_key ? ` · Key ${e.track.musical_key}` : ''}${e.track.bpm ? ` · ${e.track.bpm} BPM` : ''}` : ''}</p>
        {e?.item.cue_note && <p className="mt-3 rounded-lg bg-amber-300 px-3 py-2 text-xl font-semibold text-slate-900">{e.item.cue_note}</p>}
        <div className="mt-4">
          <input type="range" aria-label="Position" min={0} max={Math.max(1, snap.duration)} step={0.1} value={Math.min(snap.position, snap.duration || 0)} className="h-10 w-full"
            disabled={snap.state === 'empty' || snap.state === 'error'} onChange={(ev) => engine.current?.seek(Number(ev.target.value))} />
          <div className="flex justify-between font-mono text-sm"><span>{fmtDur(snap.position)}</span><span>-{fmtDur(Math.max(0, snap.duration - snap.position))}</span></div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <button className={`${big} bg-slate-700`} disabled={cur === 0} onClick={() => go(prevIndex(cur))}>◀◀ Previous</button>
          <button className={`${big} ${sounding ? 'bg-amber-600' : 'bg-emerald-600'}`} disabled={snap.state === 'empty' || snap.state === 'error'} onClick={toggle}>{sounding ? '❚❚ Pause' : snap.state === 'paused' ? '▶ Resume' : '▶ Play'}</button>
          <button className={`${big} bg-slate-600`} onClick={stop}>■ Stop</button>
          <button className={`${big} bg-indigo-600`} disabled={snap.state !== 'playing' || snap.fading} onClick={() => engine.current?.fadeOut()}>{snap.fading ? 'Fading…' : 'Fade out'}</button>
          <button className={`${big} bg-slate-700`} disabled={cur + 1 >= queue.length} onClick={() => go(nextIndex(cur, queue.length))}>Next ▶▶</button>
        </div>
        <label className="mt-4 flex items-center gap-3 text-sm">Volume
          <input type="range" aria-label="Volume" min={0} max={1} step={0.01} value={snap.volume} className="h-10 flex-1" onChange={(ev) => engine.current?.setVolume(Number(ev.target.value))} />
          <span className="w-10 text-right font-mono">{Math.round(snap.volume * 100)}%</span></label>
        <p className="mt-2 text-xs text-slate-400">Keys: Space play/pause · ←/→ previous/next · F fade out · Esc stop. Sound goes to this device&apos;s normal audio output (stereo).</p>
      </div>
      <div className="rounded-xl bg-white p-4 shadow">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Offline use</h2>
          <button disabled={!mounted || !store || downloading || !online || offlineReady === queue.length} onClick={() => void downloadAll()} className="min-h-11 rounded bg-indigo-600 px-4 text-sm font-medium text-white disabled:opacity-50">
            {downloading ? 'Downloading…' : offlineReady === queue.length ? 'All saved on this device' : 'Download all for offline'}</button>
        </div>
        <p className="mt-1 text-xs text-slate-600">{!mounted || store ? 'Saved tracks play with no connection. Download while online, before you leave for the venue.' : 'This browser cannot save files for offline use.'}
          {free.free !== null && <> About {fmtSize(free.free)} free on this device. {free.persisted ? 'Storage is protected from automatic clean-up.' : 'The browser may clear saved tracks if the device runs low on space.'}</>}</p>
      </div>
      <ol className="space-y-1">
        {queue.map((q, i) => {
          const st = status[q.track.id] ?? 'checking'
          return (
            <li key={q.item.id}>
              <button onClick={() => go(i)} aria-current={i === cur} className={`flex min-h-14 w-full items-center gap-3 rounded-lg px-3 py-3 text-left ${i === cur ? 'bg-indigo-100 ring-2 ring-indigo-500' : 'bg-white shadow'}`}>
                <span className="w-6 text-sm font-semibold text-slate-500">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate font-medium">{q.track.title}{q.item.auto_next && <span className="ml-2 text-xs text-slate-500">→ auto-next{q.item.gap_seconds ? ` after ${q.item.gap_seconds}s` : ''}</span>}</span>
                <span className={`text-xs ${st === 'ready' ? 'text-emerald-700' : st === 'incomplete' ? 'text-red-700' : 'text-slate-500'}`}>{progress[q.track.id] != null ? `${Math.round(progress[q.track.id] * 100)}%` : OFFLINE_LABEL[st]}</span>
                <span className="font-mono text-sm">{fmtDur(q.track.duration_seconds)}</span>
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
