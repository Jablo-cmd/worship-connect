import { describe, expect, it } from 'vitest'
import { afterEnd, clampIndex, needsConfirm, nextIndex, prevIndex } from '@/lib/queue-nav'

const q = [{ auto_next: false, gap_seconds: 0 }, { auto_next: true, gap_seconds: 3 }, { auto_next: true, gap_seconds: 0 }]
describe('queue navigation', () => {
  it('moves within bounds only', () => {
    expect(nextIndex(0, 3)).toBe(1); expect(nextIndex(2, 3)).toBeNull(); expect(prevIndex(0)).toBeNull(); expect(prevIndex(2)).toBe(1)
    expect(nextIndex(0, 0)).toBeNull(); expect(clampIndex(9, 3)).toBe(2); expect(clampIndex(-4, 3)).toBe(0); expect(clampIndex(0, 0)).toBe(-1)
  })
  it('never auto-plays unless the finished item asked for it', () => {
    expect(afterEnd(q, 0)).toEqual({ next: 1, autoplay: false, gapMs: 0 })
    expect(afterEnd(q, 1)).toEqual({ next: 2, autoplay: true, gapMs: 3000 })
    expect(afterEnd(q, 2)).toEqual({ next: null, autoplay: false, gapMs: 0 })
  })
  it('clamps absurd gaps', () => { expect(afterEnd([{ auto_next: true, gap_seconds: 999 }, q[0]], 0).gapMs).toBe(60000) })
  it('asks to confirm only when audio is sounding and the target differs', () => {
    expect(needsConfirm(true, 0, 1)).toBe(true); expect(needsConfirm(false, 0, 1)).toBe(false); expect(needsConfirm(true, 1, 1)).toBe(false)
  })
})
