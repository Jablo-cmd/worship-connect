// Drives the REAL Next.js production build in Chromium against the local stack (real Postgres + PostgREST + migrations; stand-in auth/storage gateway).
// Assumes: gateway :54321, Next :3000, fixtures loaded (see tests/real-app/run.sh).   node tests/real-app/flow.mjs
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? 'playwright')
const BASE = 'http://127.0.0.1:3000', ORG = 'f0000000-0000-4000-8000-000000000001', PW = 'Wc-Test-Password-1!'
const psql = (q) => execFileSync('psql', ['-h', '/tmp', '-p', '5498', '-U', 'postgres', '-d', 'wc', '-X', '-A', '-t', '-c', q]).toString().trim()
const dir = mkdtempSync(join(tmpdir(), 'wc-real-')); const ff = (...a) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...a])
const tone = (f) => ['-f', 'lavfi', '-i', `sine=frequency=${f}:duration=8`]
ff(...tone(440), '-ac', '2', join(dir, 'Alpha Backing.mp3')); ff(...tone(330), '-ac', '2', join(dir, 'Beta Click.wav')); ff(...tone(220), '-ac', '1', join(dir, 'Mono Pad.wav'))
ff(...tone(220), '-ac', '2', '-c:a', 'libvorbis', join(dir, 'Voice.ogg')); ff(...tone(220), '-ac', '2', '-c:a', 'aac', join(dir, 'Old.m4a'))
writeFileSync(join(dir, 'Fake.mp3'), '<html>not audio</html>'.repeat(300)); const wav = readFileSync(join(dir, 'Beta Click.wav')); writeFileSync(join(dir, 'Cut.wav'), wav.subarray(0, wav.length >> 1))
const f = (n) => join(dir, n)
const results = []; const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + String(detail).slice(0, 220) : ''}`) }
const pageErrors = []
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
const state = (page) => page.getByRole('status').first().innerText().catch(() => '')
const waitState = (page, re, ms = 8000) => page.waitForFunction((s) => new RegExp(s).test(document.querySelector('[role=status]')?.textContent ?? ''), re.source, { timeout: ms }).then(() => true, () => false)
const audioT = (page) => page.evaluate(() => document.querySelector('audio')?.currentTime ?? -1)
async function login(ctx, who) {
  const page = await ctx.newPage(); await page.goto(`${BASE}/login`)
  await page.getByLabel('Email').fill(`${who}@wc-test.example`); await page.getByLabel('Password').fill(PW); await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 }).catch(() => {}); return page
}

// ---- 1. authentication -------------------------------------------------------------------------------------------------
const anon = await (await browser.newContext()).newPage()
await anon.goto(`${BASE}/w/testband/performance`); check('signed-out visitor is sent to /login', /\/login\?next=/.test(anon.url()), anon.url())
const apiUnauth = await anon.evaluate(() => fetch('/api/tracks/verify', { method: 'POST', body: JSON.stringify({ track: '11111111-1111-1111-1111-111111111111' }) }).then((r) => ({ redirected: r.redirected, url: r.url, status: r.status }))).catch(() => ({}))
check('verify route is not reachable by a signed-out caller (sent to /login, nothing processed)', apiUnauth.redirected && /\/login/.test(apiUnauth.url ?? ''), JSON.stringify(apiUnauth))
const bad = await (await browser.newContext()).newPage(); await bad.goto(`${BASE}/login`)
await bad.getByLabel('Email').fill('felix@wc-test.example'); await bad.getByLabel('Password').fill('wrong-password'); await bad.getByRole('button', { name: 'Sign in' }).click()
check('wrong password is refused', await bad.getByText('do not match').waitFor({ timeout: 8000 }).then(() => true, () => false))

const ctx = await browser.newContext({ acceptDownloads: true }); ctx.on('page', (pg) => pg.on('pageerror', (e) => pageErrors.push(e.message.slice(0, 120))))
if (process.env.DEBUG_NET) ctx.on('response', (r) => { if (r.status() >= 400 || r.url().includes('/storage/')) console.log('   net', r.status(), r.request().method(), r.url().slice(0, 150)) })
const page = await login(ctx, 'felix')
if (process.env.DEBUG_NET) { page.on('console', (m) => console.log('   console', m.type(), m.text().slice(0, 300))); page.on('pageerror', (e) => console.log('   pageerror at', page.url(), e.message.slice(0, 40))) }
check('band director signs in through the real login form', !page.url().includes('/login'), page.url())

// ---- 2. library + uploads ----------------------------------------------------------------------------------------------
await page.goto(`${BASE}/w/testband/performance/tracks`)
check('track library loads for a band director with the uploader', await page.getByText('Upload tracks').isVisible() && await page.getByText('No tracks yet').isVisible())
const picker = page.locator('input[type=file]')
check('file picker is disabled until the rights box is ticked', await picker.isDisabled())
await page.getByRole('checkbox').check()
await picker.setInputFiles([f('Alpha Backing.mp3'), f('Beta Click.wav')])
await page.getByText('✅').first().waitFor({ timeout: 30000 }).catch(() => {})
await page.waitForFunction(() => document.querySelectorAll('li').length > 0 && [...document.querySelectorAll('li')].filter((l) => l.textContent.includes('✅')).length >= 2, null, { timeout: 30000 }).catch(() => {})
const rows = psql(`select title||'|'||status||'|'||coalesce(content_format,'')||'|'||(content_verified_at is not null)||'|'||mime_type||'|'||duration_seconds from public.tracks order by title`).split('\n')
check('stereo MP3 uploaded, server-verified and ready', rows.some((r) => /^Alpha Backing\|ready\|mp3\|true\|audio\/mpeg\|[78]$/.test(r)), rows.join(' ; '))
check('stereo WAV uploaded, server-verified and ready', rows.some((r) => /^Beta Click\|ready\|wav\|true\|audio\/wav\|[78]$/.test(r)))
const objs = psql(`select count(*) from storage.objects where bucket_id='performance-tracks'`)
check('both files are in storage', objs === '2', objs)
const reject = async (file, re) => { await picker.setInputFiles([f(file)]); await page.waitForFunction(() => [...document.querySelectorAll('li')].some((l) => l.textContent.includes('⚠️')), null, { timeout: 15000 }).catch(() => {}); const t = await page.locator('li', { hasText: '⚠️' }).first().innerText().catch(() => ''); check(`${file} is rejected: ${re}`, re.test(t), t.replace(/\n/g, ' ')) }
await reject('Mono Pad.wav', /mono/i); await reject('Voice.ogg', /Only stereo MP3 and WAV/); await reject('Old.m4a', /Only stereo MP3 and WAV/); await reject('Fake.mp3', /Only stereo MP3 and WAV/); await reject('Cut.wav', /damaged|incomplete/i)
check('rejected files left nothing in the library or storage', psql(`select count(*) from public.tracks`) === '2' && psql(`select count(*) from storage.objects`) === '2')
await page.reload(); check('library lists the two ready tracks', await page.getByText('Alpha Backing').isVisible() && await page.getByText('Beta Click').isVisible() && await page.getByText('2 tracks').isVisible())
await page.getByRole('button', { name: '▶ Preview' }).first().click(); await page.locator('audio[controls]').waitFor({ timeout: 8000 }).then(() => check('a track can be previewed in the library', true), () => check('a track can be previewed in the library', false))

// ---- 3. performance + queue --------------------------------------------------------------------------------------------
await page.goto(`${BASE}/w/testband/performance`); await page.getByText('New performance').click()
await page.locator('input[name=title]').fill('Sunday set'); await page.getByRole('button', { name: 'Create' }).click(); await page.waitForURL(/\/performance\/[0-9a-f-]{36}$/, { timeout: 15000 })
const perfUrl = page.url(); const perfId = perfUrl.split('/').pop()
await page.getByText('Add tracks to the queue').click(); await page.locator('li', { hasText: 'Alpha Backing' }).getByRole('button', { name: '+ Add' }).click()
await page.locator('ol li', { hasText: 'Alpha Backing' }).waitFor({ timeout: 10000 }); await page.locator('li', { hasText: 'Beta Click' }).getByRole('button', { name: '+ Add' }).click()
await page.locator('ol li', { hasText: 'Beta Click' }).waitFor({ timeout: 10000 })
await page.locator('ol li').first().getByPlaceholder('e.g. Count in 4').fill('Wait for the drummer'); await page.locator('ol li').first().getByRole('checkbox').check(); await page.locator('ol li').first().locator('input[type=number]').fill('1')
await page.locator('ol li').first().getByRole('button', { name: 'Save' }).click(); await page.waitForTimeout(800)
await page.locator('ol li', { hasText: 'Beta Click' }).getByLabel('Move up').click(); await page.waitForTimeout(800); await page.locator('ol li', { hasText: 'Beta Click' }).getByLabel('Move down').click(); await page.waitForTimeout(800)
await page.reload()
const order = (await page.locator('ol li p.font-medium').allInnerTexts()).join(' > ')
check('queue is persisted in order after reload (move up then down)', order === 'Alpha Backing > Beta Click', order)
check('cue note, auto-next and gap persisted', psql(`select cue_note||'|'||auto_next||'|'||gap_seconds from public.performance_items order by position limit 1`) === 'Wait for the drummer|true|1')

// ---- 4. Go Live: playback controls -------------------------------------------------------------------------------------
await page.getByRole('link', { name: '▶ Go live' }).click(); await page.waitForURL(/\/live$/, { timeout: 15000 })
check('Go Live opens with the first track cued and stopped', await waitState(page, /READY · STOPPED/, 15000) && await page.getByText('Wait for the drummer').isVisible())
const play = page.getByRole('button', { name: '▶ Play' }); await play.click()
check('Play: state shows PLAYING and audio time advances', await waitState(page, /PLAYING/) && (await page.waitForTimeout(1500), await audioT(page)) > 1, await audioT(page))
await page.getByRole('button', { name: '❚❚ Pause' }).click(); await waitState(page, /PAUSED/); const tp = await audioT(page); await page.waitForTimeout(800)
check('Pause holds the position', (await state(page)).includes('PAUSED') && Math.abs((await audioT(page)) - tp) < 0.05)
await page.getByRole('button', { name: '▶ Resume' }).click(); await waitState(page, /PLAYING/); await page.waitForTimeout(700)
check('Resume continues from where it paused', (await audioT(page)) > tp + 0.3)
await page.getByLabel('Position').fill('5'); await page.waitForTimeout(400); check('Seek jumps to the chosen position', (await audioT(page)) >= 4.9)
await page.getByRole('button', { name: '■ Stop' }).click(); await waitState(page, /STOPPED/)
check('Stop halts audio and rewinds', (await audioT(page)) === 0 && await page.evaluate(() => document.querySelector('audio').paused))
await play.click(); await waitState(page, /PLAYING/); await page.getByRole('button', { name: 'Fade out' }).click()
check('Fade out ends stopped and silent with the volume restored', await waitState(page, /STOPPED/, 8000) && await page.evaluate(() => document.querySelector('audio').paused && document.querySelector('audio').volume === 1))
await play.click(); await waitState(page, /PLAYING/)
await page.getByRole('button', { name: 'Next ▶▶' }).click()
check('Next while playing asks for confirmation and keeps playing', await page.getByRole('alertdialog').isVisible() && (await state(page)).includes('PLAYING'))
await page.getByRole('button', { name: 'Keep playing' }).click(); check('"Keep playing" dismisses it with no change', !(await page.getByRole('alertdialog').isVisible()) && (await state(page)).includes('PLAYING'))
await page.getByRole('button', { name: 'Next ▶▶' }).click(); await page.getByRole('button', { name: 'Stop and cue' }).click()
check('Confirmed Next stops the old track and cues the next (not started)', await waitState(page, /READY · STOPPED/) && await page.getByText('Track 2 of 2').isVisible() && await page.evaluate(() => document.querySelector('audio').paused))
await page.getByRole('button', { name: '◀◀ Previous' }).click(); await waitState(page, /READY/); check('Previous returns to track 1 without starting it', await page.getByText('Track 1 of 2').isVisible() && await page.evaluate(() => document.querySelector('audio').paused))
await play.click(); await waitState(page, /PLAYING/); await page.getByLabel('Position').fill('7.2')
check('auto-next: after the track ends the next one starts by itself after the gap', await page.waitForFunction(() => /track 2 of 2/i.test(document.body.innerText) && !document.querySelector('audio').paused, null, { timeout: 12000 }).then(() => true, () => false))
if (process.env.DEBUG_NET) console.log('   after-end', JSON.stringify(await page.evaluate(() => ({ t: document.querySelector('audio').currentTime, paused: document.querySelector('audio').paused, ended: document.querySelector('audio').ended, status: document.querySelector('[role=status]')?.textContent, alerts: [...document.querySelectorAll('[role=alert]')].map((a) => a.textContent), track: document.body.innerText.match(/Track \d of \d/)?.[0] }))))
check('exactly one audio element exists on the page (no overlap possible)', (await page.locator('audio').count()) === 1)
await page.getByRole('button', { name: '■ Stop' }).click(); await page.getByLabel('Volume').fill('0.4'); check('Volume slider changes the output level', Math.abs((await page.evaluate(() => document.querySelector('audio').volume)) - 0.4) < 0.01)

// ---- 5. offline download, reload, playback with no connection -----------------------------------------------------------
await page.getByRole('button', { name: 'Download all for offline' }).click()
check('offline download completes for every track and says so', await page.getByText('2/2 saved on this device').waitFor({ timeout: 30000 }).then(() => true, () => false) && await page.getByRole('button', { name: 'All saved on this device' }).isDisabled())
check('each track is marked "✓ Offline"', (await page.getByText('✓ Offline').count()) === 2)
const idb = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('wc-offline-tracks'); r.onsuccess = () => { const g = r.result.transaction('tracks').objectStore('tracks').getAll(); g.onsuccess = () => res(g.result.map((x) => `${x.userId.slice(-2)}:${x.orgId.slice(-2)}:${x.blob.size === x.size}`)) } }))
check('copies are really in IndexedDB, keyed to this user and organisation, with intact sizes', idb.length === 2 && idb.every((x) => /^07:01:true$/.test(x)), idb.join(','))
await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true)); await page.reload(); await waitState(page, /READY/, 15000); await page.waitForTimeout(1500)
await page.reload(); await waitState(page, /READY/, 15000)
check('after a refresh the offline copies are still recognised (2/2)', await page.getByText('2/2 saved on this device').waitFor({ timeout: 8000 }).then(() => true, () => false))
const storageReqs = []; page.on('request', (r) => { if (r.url().includes('/storage/v1/')) storageReqs.push(r.url()) })
await ctx.setOffline(true); await page.waitForTimeout(500)
check('page reports it is offline', await page.getByText('Offline', { exact: true }).first().waitFor({ timeout: 5000 }).then(() => true, () => false))
const resp = await page.reload({ timeout: 20000 }).catch((e) => ({ err: String(e) }))
const reloaded = !resp?.err && await page.getByRole('button', { name: '▶ Play' }).waitFor({ timeout: 15000 }).then(() => true, () => false)
check('REAL live page reloads with the network off (service worker)', reloaded, resp?.err ?? '')
if (reloaded) {
  check('offline: both tracks still show as saved', await page.getByText('2/2 saved on this device').waitFor({ timeout: 8000 }).then(() => true, () => false))
  await page.getByRole('button', { name: '▶ Play' }).click()
  check('offline: Play works and audio time advances (from IndexedDB)', await waitState(page, /PLAYING/) && (await page.waitForTimeout(1500), await audioT(page)) > 1, await state(page))
  await page.getByRole('button', { name: '❚❚ Pause' }).click(); await page.getByRole('button', { name: 'Next ▶▶' }).click(); await page.waitForTimeout(500)
  const nextOk = await page.getByText('Track 2 of 2').isVisible(); await page.getByRole('button', { name: '▶ Play' }).or(page.getByRole('button', { name: '▶ Resume' })).first().click().catch(() => {})
  check('offline: Next cues track 2 and it plays', nextOk && await waitState(page, /PLAYING/) && (await page.waitForTimeout(1000), await audioT(page)) > 0.5)
  check('offline: no storage request was made while playing (no network used for audio)', storageReqs.length === 0, storageReqs.join(' '))
  await page.getByRole('button', { name: '■ Stop' }).click()
}
await ctx.setOffline(false)

// ---- 6. permissions & isolation on the real app -------------------------------------------------------------------------
const erin = await login(await browser.newContext(), 'erin')
await erin.goto(`${BASE}/w/testband/performance`)
check('plain member sees the performance but no "Go live" or creation form', await erin.getByText('Sunday set').isVisible() && (await erin.getByRole('link', { name: '▶ Go live' }).count()) === 0 && (await erin.getByText('New performance').count()) === 0)
await erin.goto(`${BASE}/w/testband/performance/${perfId}/live`); await erin.waitForURL((u) => !u.pathname.endsWith('/live'), { timeout: 10000 }).catch(() => {}); check('plain member opening the live console URL is sent back to the read-only queue', !erin.url().endsWith('/live') && erin.url().includes(perfId), erin.url())
await erin.goto(`${BASE}/w/testband/performance/tracks`); check('plain member sees the library without an uploader', await erin.getByText('Alpha Backing').isVisible() && (await erin.getByText('Upload tracks').count()) === 0)
await erin.goto(`${BASE}/w/testband/performance/${perfId}`); check('plain member cannot see queue editing controls', (await erin.getByLabel('Move up').count()) === 0 && (await erin.getByText('Add tracks to the queue').count()) === 0)
const heidi = await login(await browser.newContext(), 'heidi'); const hr = await heidi.goto(`${BASE}/w/testband/performance`)
check('a member of another organisation gets 404 for this workspace', hr.status() === 404, hr.status())

// ---- 7. direct-call bypass attempts against the real stack --------------------------------------------------------------
const fx = await page.evaluate(async ([org]) => {
  const sb = Object.fromEntries(document.cookie.split('; ').map((c) => c.split('=')))
  return org && Object.keys(sb).length
}, [ORG])
const tok = await (await fetch('http://127.0.0.1:54321/auth/v1/token?grant_type=password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'felix@wc-test.example', password: PW }) })).json()
const rest = (fn, args, t = tok.access_token) => fetch(`http://127.0.0.1:54321/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` }, body: JSON.stringify(args) }).then(async (r) => ({ s: r.status, b: await r.json().catch(() => ({})) }))
const reg = await rest('register_track', { p_org: ORG, p_filename: 'sneaky.wav', p_mime: 'audio/wav', p_size: readFileSync(f('Mono Pad.wav')).length, p_title: 'Sneaky', p_rights_confirmed: true }); const tid = reg.b[0]?.track_id, tpath = reg.b[0]?.storage_path
const form = new FormData(); form.append('file', new Blob([readFileSync(f('Mono Pad.wav'))].slice(0, 1), { type: 'audio/wav' }), 'x'); 
const fin0 = await rest('finish_track', { p_track: tid }); check('direct finish_track with no stored file and no server check is refused', fin0.s >= 400 && /not_verified|forbidden/.test(JSON.stringify(fin0.b)), JSON.stringify(fin0.b))
const mv = await rest('mark_track_verified', { p_track: tid, p_format: 'wav' }); check('direct mark_track_verified by a signed-in user is refused', mv.s === 401 || mv.s === 403 || /permission denied/.test(JSON.stringify(mv.b)), JSON.stringify(mv.b))
const anonKey = readFileSync('/var/tmp/anon.jwt', 'utf8').trim(); const fa = await rest('finish_track', { p_track: tid }, anonKey); check('direct finish_track as signed-out (anon key) is refused', fa.s === 401 || fa.s === 403, fa.s)
const ownUpload = await fetch(`http://127.0.0.1:54321/storage/v1/object/performance-tracks/${tpath}`, { method: 'POST', headers: { authorization: `Bearer ${tok.access_token}` }, body: (() => { const d = new FormData(); d.append('file', new Blob([readFileSync(f('Mono Pad.wav'))], { type: 'audio/wav' }), 'sneaky.wav'); return d })() })
check('a hand-made upload of a MONO wav to the issued path is accepted by storage (type check only)…', ownUpload.status === 200, ownUpload.status)
const fin1 = await rest('finish_track', { p_track: tid }); check('…but finish_track still refuses it, because the server never verified it', fin1.s >= 400 && /not_verified/.test(JSON.stringify(fin1.b)), JSON.stringify(fin1.b))
const ver = await page.evaluate(async (id) => (await fetch('/api/tracks/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ track: id }) })).json(), tid)
check('the server verify route rejects the mono file (and archives the upload)', ver.ok === false && /mono/i.test(ver.message ?? ''), JSON.stringify(ver))
check('that track is archived, never ready', psql(`select status from public.tracks where id='${tid}'`) === 'archived')
check('removal queued the file for deletion after the grace period', psql(`select count(*) from public.track_file_cleanup where track_id='${tid}'`) === '1')
const lib = await page.evaluate(() => 0); void fx; void lib; void form

// ---- 7b. mismatched and unverified uploads, and secrets (M-065 state, uploads enabled) ------------------------------------
{
  const good = readFileSync(f('Beta Click.wav'))
  const reg2 = await rest('register_track', { p_org: ORG, p_filename: 'liar.wav', p_mime: 'audio/wav', p_size: good.length + 10, p_title: 'Liar', p_rights_confirmed: true })
  const up2 = await fetch(`http://127.0.0.1:54321/storage/v1/object/performance-tracks/${reg2.b[0].storage_path}`, { method: 'POST', headers: { authorization: `Bearer ${tok.access_token}` }, body: (() => { const d = new FormData(); d.append('file', new Blob([good], { type: 'audio/wav' }), 'liar.wav'); return d })() })
  check('a valid stereo WAV registered with the WRONG size is accepted by storage…', up2.status === 200, up2.status)
  const lid = reg2.b[0].track_id; const fin2 = await rest('finish_track', { p_track: lid }); check('…finish_track refuses it directly (not verified)', fin2.s >= 400 && /not_verified/.test(JSON.stringify(fin2.b)), JSON.stringify(fin2.b))
  const ver2 = await page.evaluate(async (id) => { const r = await fetch('/api/tracks/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ track: id }) }); return { s: r.status, b: await r.json() } }, lid)
  check('…and the verify route rejects the size mismatch (422) and archives it', ver2.s === 422 && ver2.b.ok === false && psql(`select status from public.tracks where id='${lid}'`) === 'archived', JSON.stringify(ver2))
  check('no verification record was written for rejected uploads', psql(`select count(*) from public.tracks where status<>'ready' and content_verified_at is not null`) === '0')
  check('every ready track has a verification timestamp and a recorded format', psql(`select count(*) from public.tracks where status='ready' and (content_verified_at is null or content_format is null)`) === '0' && psql(`select count(*) from public.tracks where status='ready'`) === '2')
  check('format recorded matches the file type (mp3/wav)', psql(`select string_agg(content_format, ',' order by title) from public.tracks where status='ready'`) === 'mp3,wav')
  const { execFileSync: ex } = await import('node:child_process'); let leaked = true; try { ex('grep', ['-rlF', process.env.SUPABASE_SERVICE_ROLE_KEY ?? 'no-key', '.next/static']) } catch { leaked = false }
  check('the service-role key is in no browser asset (.next/static)', leaked === false)
}

// ---- 7c. cleanup cron on the real app (M-065): grace period, referenced-file protection, deletion ------------------------------
{
  const cron = () => fetch('http://127.0.0.1:3000/api/cron/track-cleanup', { headers: { authorization: 'Bearer local-cron-secret-for-tests' } }).then(async (r) => ({ s: r.status, b: await r.json().catch(() => ({})) }))
  const noSecret = await fetch('http://127.0.0.1:3000/api/cron/track-cleanup'); check('cron without the secret is refused (401), not redirected to login', noSecret.status === 401, noSecret.status)
  const c0 = await cron(); check('cron inside the 7-day grace period deletes nothing', c0.s === 200 && c0.b.deleted === 0, JSON.stringify(c0.b))
  const path = psql(`select storage_path from public.tracks where id='${tid}'`)
  psql(`update public.track_file_cleanup set due_at = now() - interval '1 minute' where track_id='${tid}'`)
  const c1 = await cron(); check('once due, cron deletes the archived track\'s file through the Storage API', c1.s === 200 && c1.b.deleted === 1 && c1.b.failed === 0, JSON.stringify(c1.b))
  check('the object is gone from storage and the queue row is marked done', psql(`select count(*) from storage.objects where name='${path}'`) === '0' && psql(`select (done_at is not null)::text from public.track_file_cleanup where track_id='${tid}'`) === 'true')
  const c2 = await cron(); check('running the cron again is harmless (idempotent)', c2.s === 200 && c2.b.deleted === 0 && c2.b.failed === 0, JSON.stringify(c2.b))
  check('ready tracks and their files were never touched', psql(`select count(*) from storage.objects where bucket_id='performance-tracks' and name in (select storage_path from public.tracks where status='ready')`) === '2')
}

// ---- 8. phone-sized layout (Chromium EMULATION of a Pixel 7 and an iPhone 13 viewport; NOT Android Chrome or iOS Safari) ------------------------------
for (const dev of ['Pixel 7', 'iPhone 13']) {
  const d = (await import('node:module')).createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? 'playwright').devices[dev]
  const mctx = await browser.newContext({ ...d, defaultBrowserType: undefined }); const m = await login(mctx, 'felix'); m.on('pageerror', (e) => pageErrors.push(e.message.slice(0, 120)))
  await m.goto(`${BASE}/w/testband/performance/${perfId}/live`); await waitState(m, /READY/, 15000)
  const lay = await m.evaluate(() => ({ overflow: document.documentElement.scrollWidth > window.innerWidth + 1, small: [...document.querySelectorAll('main button, main input[type=range]')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && Math.min(r.width, r.height) < 40 }).map((b) => (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 24)) }))
  check(`${dev} viewport: live console has no horizontal scrolling`, !lay.overflow)
  check(`${dev} viewport: every live-console control is at least 40px in both directions`, lay.small.length === 0, lay.small.join(', '))
  await m.getByRole('button', { name: '▶ Play' }).tap().catch(() => m.getByRole('button', { name: '▶ Play' }).click()); check(`${dev} viewport: tap Play starts audio`, await waitState(m, /PLAYING/) && (await m.waitForTimeout(1000), await audioT(m)) > 0.5)
  await mctx.close()
}
check('no uncaught page errors (including hydration errors) in the whole run', pageErrors.length === 0, pageErrors.join(' | '))
await browser.close()
const failed = results.filter((r) => !r.ok); console.log(`\n${results.length - failed.length}/${results.length} passed`); process.exit(failed.length ? 1 : 0)
