import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PlayerEngine, type AudioLike } from '@/lib/player-engine'

/** A fake element that, like a real one, reports state through events that arrive after the call. */
class FakeAudio implements AudioLike {
  src = ''; currentTime = 0; duration = 100; volume = 1; paused = true; playCalls = 0; blockNext = false; failNext = false
  private h = new Map<string, Set<() => void>>()
  addEventListener(t: string, f: () => void) { (this.h.get(t) ?? this.h.set(t, new Set()).get(t)!).add(f) }
  removeEventListener(t: string, f: () => void) { this.h.get(t)?.delete(f) }
  emit(t: string) { this.h.get(t)?.forEach((f) => f()) }
  async play() {
    this.playCalls++
    if (this.blockNext) { this.blockNext = false; const e = new Error('blocked'); e.name = 'NotAllowedError'; throw e }
    if (this.failNext) { this.failNext = false; throw new Error('decode') }
    this.paused = false; queueMicrotask(() => this.emit('playing'))
  }
  pause() { if (!this.paused) { this.paused = true; queueMicrotask(() => this.emit('pause')) } }
  load() { /* noop */ } removeAttribute() { this.src = '' }
}
const tick = () => new Promise<void>((r) => queueMicrotask(r))
let el: FakeAudio, e: PlayerEngine
beforeEach(() => { el = new FakeAudio(); e = new PlayerEngine(el) })
afterEach(() => vi.useRealTimers())

describe('PlayerEngine state', () => {
  it('shows the element’s reality: playing only after the element says so', async () => {
    e.load('a'); expect(e.snapshot().state).toBe('ready')
    const p = e.play(); expect(e.snapshot().state).toBe('starting'); await p; await tick(); expect(e.snapshot().state).toBe('playing')
  })
  it('ignores a second Play while starting or playing (no double trigger)', async () => {
    e.load('a'); const p = e.play(); void e.play(); void e.play(); await p; await tick(); void e.play(); expect(el.playCalls).toBe(1)
  })
  it('pause then resume, and a user pause is not reported as an interruption', async () => {
    e.load('a'); await e.play(); await tick(); e.pause(); await tick(); expect(e.snapshot()).toMatchObject({ state: 'paused', interrupted: false }); expect(el.paused).toBe(true)
    await e.play(); await tick(); expect(e.snapshot().state).toBe('playing')
  })
  it('stop really stops the audio and rewinds', async () => {
    e.load('a'); await e.play(); await tick(); el.currentTime = 42; e.stop(); await tick(); expect(el.paused).toBe(true); expect(el.currentTime).toBe(0); expect(e.snapshot().state).toBe('stopped')
  })
  it('a pause the engine did not ask for is flagged as an interruption, and resuming clears it', async () => {
    e.load('a'); await e.play(); await tick(); el.paused = true; el.emit('pause')
    expect(e.snapshot()).toMatchObject({ state: 'paused', interrupted: true }); await e.play(); await tick(); expect(e.snapshot().interrupted).toBe(false)
  })
  it('the pause that browsers fire just before ended is not an interruption', async () => {
    e.load('a'); await e.play(); await tick(); el.currentTime = el.duration; el.emit('pause'); el.emit('ended'); expect(e.snapshot()).toMatchObject({ state: 'ended', interrupted: false })
  })
  it('a late playing event after stop does not flip the display back', async () => {
    e.load('a'); await e.play(); await tick(); e.stop(); el.emit('playing'); expect(e.snapshot().state).toBe('stopped')
  })
  it('browser autoplay block leaves a clear, recoverable state', async () => {
    e.load('a'); el.blockNext = true; await e.play(); expect(e.snapshot()).toMatchObject({ state: 'paused' }); expect(e.snapshot().error).toMatch(/blocked/i)
    await e.play(); await tick(); expect(e.snapshot()).toMatchObject({ state: 'playing', error: undefined })
  })
  it('an undecodable track becomes unavailable and cannot be started', async () => {
    e.load('a'); el.failNext = true; await e.play(); expect(e.snapshot().state).toBe('error'); const n = el.playCalls; await e.play(); expect(el.playCalls).toBe(n)
    e.load('b'); expect(e.snapshot()).toMatchObject({ state: 'ready', error: undefined })
  })
  it('element error event marks the track unavailable', () => { e.load('a'); el.emit('error'); expect(e.snapshot().state).toBe('error') })
})

describe('no overlap, fades and volume', () => {
  it('loading another source silences the current one first', async () => {
    e.load('a'); await e.play(); await tick(); e.load('b'); expect(el.paused).toBe(true); expect(el.src).toBe('b'); expect(e.snapshot().state).toBe('ready')
  })
  it('a superseded play never wins: loading while Play is pending leaves the new track stopped', async () => {
    e.load('a'); el.blockNext = true; const p = e.play(); e.load('b'); await p; expect(e.snapshot()).toMatchObject({ state: 'ready', error: undefined }); expect(el.paused).toBe(true)
  })
  it('fade out ends silent, stopped, and with the volume restored', async () => {
    vi.useFakeTimers(); e.load('a'); await e.play(); await vi.advanceTimersByTimeAsync(0); e.setVolume(0.8)
    e.fadeOut(1000); expect(e.snapshot().fading).toBe(true); await vi.advanceTimersByTimeAsync(500); expect(el.volume).toBeLessThan(0.8); expect(el.paused).toBe(false)
    await vi.advanceTimersByTimeAsync(700); expect(el.paused).toBe(true); expect(e.snapshot()).toMatchObject({ state: 'stopped', fading: false }); expect(el.volume).toBeCloseTo(0.8)
  })
  it('stop, pause or play during a fade cancel it and restore the level', async () => {
    vi.useFakeTimers(); e.load('a'); await e.play(); await vi.advanceTimersByTimeAsync(0); e.fadeOut(5000); await vi.advanceTimersByTimeAsync(1000)
    e.pause(); expect(e.snapshot().fading).toBe(false); expect(el.volume).toBe(1); await vi.advanceTimersByTimeAsync(10000); expect(e.snapshot().state).toBe('paused')
  })
  it('fade is a no-op unless audio is sounding, and cannot be stacked', async () => {
    vi.useFakeTimers(); e.load('a'); e.fadeOut(); expect(e.snapshot().fading).toBe(false); await e.play(); await vi.advanceTimersByTimeAsync(0); e.fadeOut(); e.fadeOut(); expect(e.snapshot().fading).toBe(true)
  })
  it('clamps volume and seeks within the track', async () => {
    e.load('a'); e.setVolume(7); expect(el.volume).toBe(1); e.setVolume(-1); expect(el.volume).toBe(0); e.seek(500); expect(el.currentTime).toBe(100); e.seek(-5); expect(el.currentTime).toBe(0)
  })
  it('destroy detaches listeners and silences the element', async () => {
    e.load('a'); await e.play(); await tick(); e.destroy(); expect(el.paused).toBe(true); el.emit('ended'); expect(e.snapshot().state).toBe('playing')
  })
})
