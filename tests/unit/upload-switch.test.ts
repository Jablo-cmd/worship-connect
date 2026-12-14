import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { uploadsEnabled } from '@/lib/upload-switch'

describe('uploadsEnabled', () => {
  it('is paused by default', () => { expect(uploadsEnabled({})).toBe(false) })
  it('is enabled only by the exact string "true"', () => {
    expect(uploadsEnabled({ TRACK_UPLOADS_ENABLED: 'true' })).toBe(true)
    for (const v of ['', 'false', 'TRUE', '1', 'yes', 'on', ' true', 'true\n']) expect(uploadsEnabled({ TRACK_UPLOADS_ENABLED: v })).toBe(false)
  })
})

describe('the fail-open fallback is gone from the source', () => {
  const route = readFileSync('src/app/api/tracks/verify/route.ts', 'utf8'), cron = readFileSync('src/app/api/cron/track-cleanup/route.ts', 'utf8')
  it('the verify route never matches a "function missing" error code', () => { expect(route).not.toMatch(/PGRST202|42883/) })
  it('the cron route never treats a missing function as "migration not applied"', () => { expect(cron).not.toMatch(/PGRST202|42883|migration_not_applied/) })
  it('the switch is a server variable, never NEXT_PUBLIC', () => {
    expect(readFileSync('src/lib/upload-switch.ts', 'utf8')).not.toMatch(/process\.env\.NEXT_PUBLIC_TRACK/)
    expect(readFileSync('.env.example', 'utf8')).toMatch(/^TRACK_UPLOADS_ENABLED=/m); expect(readFileSync('.env.example', 'utf8')).not.toMatch(/NEXT_PUBLIC_TRACK_UPLOADS/)
  })
})
