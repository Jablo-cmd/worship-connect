/** Pure queue navigation for the live player. Kept separate from the audio engine so it can be tested and reused for other media. */
export type NavItem = { auto_next: boolean; gap_seconds: number }

export const clampIndex = (i: number, length: number) => (length <= 0 ? -1 : Math.min(Math.max(i, 0), length - 1))
export const nextIndex = (cur: number, length: number): number | null => (cur + 1 < length ? cur + 1 : null)
export const prevIndex = (cur: number): number | null => (cur > 0 ? cur - 1 : null)

/** What should happen when the track at `cur` finishes on its own. Never auto-play unless the item asked for it. */
export function afterEnd(items: NavItem[], cur: number): { next: number | null; autoplay: boolean; gapMs: number } {
  const next = nextIndex(cur, items.length)
  if (next === null) return { next: null, autoplay: false, gapMs: 0 }
  const it = items[cur]
  return { next, autoplay: !!it?.auto_next, gapMs: it?.auto_next ? Math.max(0, Math.min(60, it.gap_seconds || 0)) * 1000 : 0 }
}

/** A jump while audio is sounding needs an explicit confirmation; a jump while silent does not. */
export const needsConfirm = (isSounding: boolean, from: number, to: number) => isSounding && from !== to
