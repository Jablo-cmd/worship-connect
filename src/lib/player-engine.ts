/**
 * Single-output playback engine for the live player.
 *
 * Design rules
 *  - Exactly ONE audio element exists, so two tracks can never sound at once: loading a new source replaces the old one.
 *  - The state shown to the operator comes from what the element actually reports (playing / pause / ended / error events),
 *    never from what we asked it to do.
 *  - Every async step carries a generation number; results of a superseded load or play are discarded.
 *  - Fades own the element's volume while they run and are cancelled by stop, pause, play and load.
 *  - The engine knows nothing about queues, tracks or storage. It plays one source at a time (a future multitrack engine would own
 *    several of these behind the same state model).
 */
export type EngineState = 'empty' | 'ready' | 'starting' | 'playing' | 'paused' | 'stopped' | 'ended' | 'error'

export interface AudioLike {
  src: string; currentTime: number; duration: number; volume: number; readonly paused: boolean
  play(): Promise<void>; pause(): void; load(): void; removeAttribute(name: string): void
  addEventListener(type: string, fn: () => void): void; removeEventListener(type: string, fn: () => void): void
}
export type EngineSnapshot = { state: EngineState; position: number; duration: number; volume: number; fading: boolean; buffering: boolean; interrupted: boolean; error?: string }
type Listener = (s: EngineSnapshot) => void

export class PlayerEngine {
  private gen = 0
  private state: EngineState = 'empty'
  private userVolume = 1
  private fadeTimer: ReturnType<typeof setInterval> | null = null
  private fadeGain = 1
  private buffering = false
  private interrupted = false
  private error?: string
  private listeners = new Set<Listener>()
  private readonly events: [string, () => void][]

  constructor(private readonly el: AudioLike) {
    this.events = [
      ['playing', () => {
        // A late event after stop/load must not flip the display back to "playing".
        if (this.state !== 'starting' && this.state !== 'paused') return this.emit()
        this.buffering = false; this.interrupted = false; this.set('playing')
      }],
      ['pause', () => {
        // Only a pause we did not ask for (call, OS, headset, browser) arrives while we believe we are sounding.
        // Browsers fire `pause` just before `ended` when a track finishes; that is not an interruption.
        const atEnd = Number.isFinite(this.el.duration) && this.el.duration > 0 && this.el.currentTime >= this.el.duration - 0.05
        if (this.state === 'playing' && !atEnd) { this.interrupted = true; this.set('paused') } else this.emit()
      }],
      ['ended', () => { this.interrupted = false; this.set('ended') }],
      ['waiting', () => { this.buffering = true; this.emit() }],
      ['stalled', () => { this.buffering = true; this.emit() }],
      ['canplay', () => { this.buffering = false; this.emit() }],
      ['timeupdate', () => this.emit()],
      ['durationchange', () => this.emit()],
      ['error', () => { this.cancelFade(); this.error = 'This track could not be played.'; this.set('error') }],
    ]
    for (const [t, f] of this.events) el.addEventListener(t, f)
  }

  subscribe(fn: Listener) { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  snapshot(): EngineSnapshot {
    const d = Number.isFinite(this.el.duration) ? this.el.duration : 0
    return { state: this.state, position: this.state === 'empty' ? 0 : this.el.currentTime || 0, duration: d, volume: this.userVolume, fading: this.fadeTimer !== null, buffering: this.buffering, interrupted: this.interrupted, error: this.error }
  }
  get isSounding() { return this.state === 'playing' || this.state === 'starting' }

  /** Replace the source. Anything playing is stopped first, so there is never an overlap. */
  load(src: string | null) {
    this.gen++
    this.cancelFade(); this.el.pause()
    this.buffering = false; this.interrupted = false; this.error = undefined
    if (src === null) { this.el.removeAttribute('src'); this.el.load(); return this.set('empty') }
    this.el.src = src; this.el.currentTime = 0; this.el.volume = this.userVolume
    this.set('ready')
  }

  /** Start or resume. Repeated calls while already starting or playing are ignored (no double-trigger). */
  async play(): Promise<void> {
    if (this.state === 'empty' || this.state === 'error' || this.state === 'starting' || this.state === 'playing') return
    this.cancelFade(); this.applyVolume()
    if (this.state === 'ended' || this.state === 'stopped') this.el.currentTime = 0
    const g = ++this.gen
    this.interrupted = false; this.error = undefined
    this.set('starting')
    try { await this.el.play() }
    catch (e) {
      if (g !== this.gen) return // superseded by a newer load/stop
      const blocked = e instanceof Error && e.name === 'NotAllowedError'
      this.error = blocked ? 'The browser blocked audio. Tap Play again.' : 'This track could not be played.'
      this.set(blocked ? 'paused' : 'error')
    }
  }

  pause() {
    if (this.state !== 'playing' && this.state !== 'starting') return
    this.gen++; this.cancelFade(); this.applyVolume(); this.el.pause(); this.set('paused')
  }

  stop() {
    if (this.state === 'empty' || this.state === 'error') return
    this.gen++; this.cancelFade(); this.applyVolume()
    this.el.pause(); this.el.currentTime = 0; this.set('stopped')
  }

  seek(seconds: number) {
    if (this.state === 'empty' || this.state === 'error') return
    const d = Number.isFinite(this.el.duration) ? this.el.duration : seconds
    this.el.currentTime = Math.max(0, Math.min(seconds, d)); this.emit()
  }

  setVolume(v: number) { this.userVolume = Math.max(0, Math.min(1, v)); this.applyVolume(); this.emit() }

  /** Fade to silence, then stop. Safe to call repeatedly; does nothing unless audio is sounding. */
  fadeOut(ms = 3000) {
    if (this.state !== 'playing' || this.fadeTimer) return
    const steps = Math.max(1, Math.round(ms / 100)); let n = 0
    this.fadeTimer = setInterval(() => {
      n++; this.fadeGain = Math.max(0, 1 - n / steps); this.applyVolume()
      if (n >= steps) { this.cancelFade(); this.stop() } else this.emit()
    }, 100)
    this.emit()
  }

  destroy() {
    this.gen++; this.cancelFade(); for (const [t, f] of this.events) this.el.removeEventListener(t, f)
    this.listeners.clear(); this.el.pause(); this.el.removeAttribute('src'); this.el.load()
  }

  private applyVolume() { this.el.volume = this.userVolume * this.fadeGain }
  private cancelFade() { if (this.fadeTimer) { clearInterval(this.fadeTimer); this.fadeTimer = null } this.fadeGain = 1; this.applyVolume() }
  private set(s: EngineState) { this.state = s; this.emit() }
  private emit() { const snap = this.snapshot(); this.listeners.forEach((l) => l(snap)) }
}
