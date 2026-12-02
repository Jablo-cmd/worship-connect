/** Time-zone helpers without a library. Services are planned in the church's own wall-clock time and stored as UTC instants. */

function offsetMinutes(utcMs: number, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(utcMs))
  const g = (t: string) => Number(parts.find((p) => p.type === t)!.value)
  return Math.round((Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - Math.floor(utcMs / 1000) * 1000) / 60000)
}

/** "2026-12-06T09:30" typed as church-local time -> UTC ISO string. Re-checks the offset so a DST change near the time is handled. */
export function localToUtcIso(local: string, tz: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local); if (!m) return null
  const naive = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])
  let utc = naive - offsetMinutes(naive, tz) * 60000
  utc = naive - offsetMinutes(utc, tz) * 60000
  return new Date(utc).toISOString()
}

/** UTC ISO -> "2026-12-06T09:30" for a datetime-local input, in the church's time zone. */
export function toLocalInput(iso: string, tz: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(iso))
  const g = (t: string) => parts.find((p) => p.type === t)!.value
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}`
}

export const fmtWhen = (iso: string, tz: string) => new Intl.DateTimeFormat('en-ZA', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))
export const fmtDay = (iso: string, tz: string) => new Intl.DateTimeFormat('en-ZA', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso))
export const fmtTime = (iso: string, tz: string) => new Intl.DateTimeFormat('en-ZA', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))
