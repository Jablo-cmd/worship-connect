'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/browser'
import { BUCKET, KINDS, fmtDur, type PerfItem, type Track } from '@/lib/tracks'

type Entry = { item: PerfItem; track: Track }
type Load = 'idle' | 'loading' | 'ready' | 'failed'

/** The stage-side operator player. One device plays; nothing starts by itself unless that queue item says so. */
export function LivePlayer({ title, queue }: { title: string; queue: Entry[] }) {
  const audio = useRef<HTMLAudioElement | null>(null)
  const urls = useRef<Map<string, string>>(new Map())
  const [loads, setLoads] = useState<Record<string, Load>>({})
  const [cur, setCur] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [pos, setPos] = useState(0)
  const [dur, setDur] = useState(queue[0]?.track.duration_seconds ?? 0)
  const [vol, setVol] = useState(1)
  const [msg, setMsg] = useState<string>()
  const [pendingJump, setPendingJump] = useState<number | null>(null)
  const fade = useRef<ReturnType<typeof setInterval> | null>(null)
  const gapTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const curRef = useRef(0)
  const volRef = useRef(1)

  const load = useCallback(async (e: Entry) => {
    const id = e.track.id
    if (urls.current.has(id)) return true
    setLoads((l) => ({ ...l, [id]: 'loading' }))
    const { data, error } = await createClient().storage.from(BUCKET).download(e.track.storage_path)
    if (error || !data) { setLoads((l) => ({ ...l, [id]: 'failed' })); return false }
    urls.current.set(id, URL.createObjectURL(new Blob([data], { type: e.track.mime_type })))
    setLoads((l) => ({ ...l, [id]: 'ready' }))
    return true
  }, [])

  const loadAll = useCallback(async () => { for (const e of queue) await load(e) }, [queue, load])

  // Preload everything once, so playback never waits on the venue's wifi.
  useEffect(() => { const t = setTimeout(() => { void loadAll() }, 0); return () => clearTimeout(t) }, [loadAll])
  useEffect(() => { const u = urls.current; return () => { u.forEach((v) => URL.revokeObjectURL(v)); u.clear() } }, [])

  const stopFade = () => { if (fade.current) { clearInterval(fade.current); fade.current = null } }
  const clearGap = () => { if (gapTimer.current) { clearTimeout(gapTimer.current); gapTimer.current = null } }

  const cue = useCallback(async (i: number, autoplay: boolean) => {
    const a = audio.current; const e = queue[i]; if (!a || !e) return
    clearGap(); stopFade()
    const ok = await load(e)
    if (!ok) { setMsg(`"${e.track.title}" could not be loaded. Check the connection.`); return }
    setMsg(undefined)
    a.pause(); a.src = urls.current.get(e.track.id)!; a.currentTime = 0; a.volume = volRef.current
    curRef.current = i; setCur(i); setPos(0); setDur(e.track.duration_seconds ?? 0); setPendingJump(null)
    if (autoplay) { try { await a.play() } catch { setMsg('Tap Play to start (the browser blocked auto-start).') } }
  }, [queue, load])

  // Keep the screen awake while the operator view is open.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null
    const get = async () => { try { lock = await (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null } catch { /* not supported */ } }
    void get()
    const vis = () => { if (document.visibilityState === 'visible') void get() }
    document.addEventListener('visibilitychange', vis)
    return () => { document.removeEventListener('visibilitychange', vis); void lock?.release() }
  }, [])

  // Cue the first track on arrival.
  useEffect(() => { const t = setTimeout(() => { void cue(0, false) }, 0); return () => clearTimeout(t) }, [cue])

  const toggle = useCallback(async () => {
    const a = audio.current; if (!a) return
    if (!a.src) await cue(curRef.current, false)
    if (a.paused) { try { await a.play() } catch { setMsg('Could not start playback.') } } else a.pause()
  }, [cue])

  const stop = useCallback(() => { const a = audio.current; if (!a) return; clearGap(); stopFade(); a.pause(); a.currentTime = 0; a.volume = volRef.current; setPos(0) }, [])

  const fadeOut = useCallback(() => {
    const a = audio.current; if (!a || a.paused) return
    stopFade(); const start = a.volume; let step = 0
    fade.current = setInterval(() => {
      step++; a.volume = Math.max(0, start * (1 - step / 20))
      if (step >= 20) { stopFade(); a.pause(); a.currentTime = 0; a.volume = volRef.current; setPos(0) }
    }, 150)
  }, [])

  const go = useCallback((i: number) => {
    if (i < 0 || i >= queue.length) return
    if (audio.current && !audio.current.paused) { setPendingJump(i); return }
    void cue(i, false)
  }, [queue.length, cue])

  const onEnded = () => {
    const e = queue[curRef.current]; const next = curRef.current + 1
    if (next >= queue.length) return
    if (e?.item.auto_next) {
      const gap = (e.item.gap_seconds ?? 0) * 1000
      void cue(next, false).then(() => { gapTimer.current = setTimeout(() => { void cue(next, true) }, gap) })
    } else void cue(next, false)
  }

  useEffect(() => {
    const k = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement
      if (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return
      if (ev.code === 'Space') { ev.preventDefault(); void toggle() }
      else if (ev.key === 'ArrowRight') go(curRef.current + 1)
      else if (ev.key === 'ArrowLeft') go(curRef.current - 1)
      else if (ev.key.toLowerCase() === 'f') fadeOut()
      else if (ev.key === 'Escape') { stop(); setPendingJump(null) }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [toggle, go, fadeOut, stop])

  useEffect(() => () => { clearGap(); stopFade() }, [])

  const e = queue[cur]
  const remaining = Math.max(0, (dur || 0) - pos)
  const loadedCount = queue.filter((q) => loads[q.track.id] === 'ready').length
  const anyFailed = queue.some((q) => loads[q.track.id] === 'failed')
  const big = 'rounded-xl px-6 py-5 text-lg font-semibold text-white disabled:opacity-50'

  return (
    <div className="mt-2 space-y-4">
      <audio ref={audio} preload="auto"
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); onEnded() }}
        onTimeUpdate={(ev) => setPos(ev.currentTarget.currentTime)}
        onLoadedMetadata={(ev) => { if (Number.isFinite(ev.currentTarget.duration)) setDur(ev.currentTarget.duration) }} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="text-sm text-slate-600">{loadedCount}/{queue.length} tracks ready on this device
          {anyFailed && <button onClick={() => { setLoads({}); void loadAll() }} className="ml-2 rounded border border-slate-300 px-2 py-0.5 text-xs">Retry</button>}</p>
      </div>
      {msg && <p role="alert" className="rounded bg-amber-100 p-2 text-sm text-amber-900">{msg}</p>}
      {pendingJump !== null && (
        <div role="alertdialog" className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-3">
          <span className="font-medium">A track is playing. Switch to “{queue[pendingJump]?.track.title}”?</span>
          <button className="rounded bg-amber-600 px-4 py-2 font-semibold text-white" onClick={() => { stop(); void cue(pendingJump, false) }}>Stop and switch</button>
          <button className="rounded border border-slate-300 px-4 py-2" onClick={() => setPendingJump(null)}>Keep playing</button>
        </div>
      )}
      <div className="rounded-2xl bg-slate-900 p-5 text-white">
        <p className="text-xs uppercase tracking-wide text-slate-400">{playing ? 'Now playing' : 'Up next'} · {cur + 1} of {queue.length}</p>
        <p className="mt-1 text-3xl font-bold">{e?.track.title}</p>
        <p className="text-sm text-slate-300">{e ? `${KINDS[e.track.kind] ?? e.track.kind}${e.track.musical_key ? ` · Key ${e.track.musical_key}` : ''}${e.track.bpm ? ` · ${e.track.bpm} BPM` : ''}` : ''}</p>
        {e?.item.cue_note && <p className="mt-3 rounded-lg bg-amber-300 px-3 py-2 text-xl font-semibold text-slate-900">{e.item.cue_note}</p>}
        <div className="mt-4">
          <input type="range" aria-label="Position" min={0} max={Math.max(1, dur)} step={0.1} value={Math.min(pos, dur || 0)} className="w-full"
            onChange={(ev) => { const a = audio.current; if (a) { a.currentTime = Number(ev.target.value); setPos(a.currentTime) } }} />
          <div className="flex justify-between font-mono text-sm"><span>{fmtDur(pos)}</span><span>-{fmtDur(remaining)}</span></div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <button className={`${big} ${playing ? 'bg-amber-600' : 'bg-emerald-600'}`} onClick={() => void toggle()}>{playing ? '⏸ Pause' : '▶ Play'}</button>
          <button className={`${big} bg-slate-600`} onClick={stop}>■ Stop</button>
          <button className={`${big} bg-indigo-600`} disabled={!playing} onClick={fadeOut}>Fade out</button>
          <button className={`${big} bg-slate-700`} disabled={cur + 1 >= queue.length} onClick={() => go(cur + 1)}>Next ▶▶</button>
        </div>
        <label className="mt-4 flex items-center gap-3 text-sm">Volume
          <input type="range" min={0} max={1} step={0.01} value={vol} className="flex-1"
            onChange={(ev) => { const v = Number(ev.target.value); setVol(v); volRef.current = v; if (audio.current && !fade.current) audio.current.volume = v }} /></label>
        <p className="mt-2 text-xs text-slate-400">Keys: Space play/pause · ←/→ cue previous/next · F fade out · Esc stop</p>
      </div>
      <ol className="space-y-1">
        {queue.map((q, i) => (
          <li key={q.item.id}>
            <button onClick={() => go(i)} className={`flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left ${i === cur ? 'bg-indigo-100 ring-2 ring-indigo-500' : 'bg-white shadow'}`}>
              <span className="w-6 text-sm font-semibold text-slate-500">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate font-medium">{q.track.title}{q.item.auto_next && <span className="ml-2 text-xs text-slate-500">→ auto-next{q.item.gap_seconds ? ` after ${q.item.gap_seconds}s` : ''}</span>}</span>
              <span className="text-xs text-slate-500">{loads[q.track.id] === 'ready' ? '●' : loads[q.track.id] === 'failed' ? '⚠' : '…'}</span>
              <span className="font-mono text-sm">{fmtDur(q.track.duration_seconds)}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  )
}
