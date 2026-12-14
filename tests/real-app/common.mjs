// Shared helpers for the phase scripts (flow-paused.mjs, flow-m064.mjs). The main flow.mjs keeps its own copy so it stays self-contained.
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
export const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? 'playwright')
export const BASE = 'http://127.0.0.1:3000', GW = 'http://127.0.0.1:54321', ORG = 'f0000000-0000-4000-8000-000000000001', PW = 'Wc-Test-Password-1!'
export const psql = (q) => execFileSync('psql', ['-h', '/tmp', '-p', '5498', '-U', 'postgres', '-d', 'wc', '-X', '-A', '-t', '-c', q]).toString().trim()
export const dir = mkdtempSync(join(tmpdir(), 'wc-phase-'))
export const ff = (...a) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...a])
export const f = (n) => join(dir, n)
export const results = []
export const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + String(detail).slice(0, 240) : ''}`) }
export async function login(browser, who) {
  const ctx = await browser.newContext(); const page = await ctx.newPage(); await page.goto(`${BASE}/login`)
  await page.getByLabel('Email').fill(`${who}@wc-test.example`); await page.getByLabel('Password').fill(PW); await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 }).catch(() => {}); return page
}
export const token = async (who) => (await (await fetch(`${GW}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: `${who}@wc-test.example`, password: PW }) })).json()).access_token
export const rest = (fn, args, t) => fetch(`${GW}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` }, body: JSON.stringify(args) }).then(async (r) => ({ s: r.status, b: await r.json().catch(() => ({})) }))
export const uploadObject = (t, path, bytes, type) => { const d = new FormData(); d.append('file', new Blob([bytes], { type }), 'x'); return fetch(`${GW}/storage/v1/object/performance-tracks/${path}`, { method: 'POST', headers: { authorization: `Bearer ${t}` }, body: d }) }
export const verifyRoute = (page, id) => page.evaluate(async (i) => { const r = await fetch('/api/tracks/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ track: i }) }); return { status: r.status, body: await r.json().catch(() => ({})) } }, id)
export const finish = (browser, results0) => { const failed = results.filter((r) => !r.ok); console.log(`\n${results.length - failed.length}/${results.length} passed`); return failed.length ? 1 : 0 }
/** The service-role key must never be in a file the browser can download. Scans the built client assets. */
export const keyInBrowserAssets = () => { const key = process.env.SUPABASE_SERVICE_ROLE_KEY; if (!key) return 'no key in env'; try { execFileSync('grep', ['-rlF', key, '.next/static']); return true } catch { return false } }
export const stereoWavBytes = () => { ff('-f', 'lavfi', '-i', 'sine=frequency=330:duration=3', '-ac', '2', f('ok.wav')); return readFileSync(f('ok.wav')) }
export const monoWavBytes = () => { ff('-f', 'lavfi', '-i', 'sine=frequency=330:duration=3', '-ac', '1', f('mono.wav')); return readFileSync(f('mono.wav')) }
