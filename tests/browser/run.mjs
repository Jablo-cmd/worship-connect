// Real-browser verification of the performance audio stack (Chromium). Run:  node tests/browser/run.mjs
// Needs: ffmpeg, esbuild (dev dependency of vitest), and Playwright with Chromium (NODE_PATH or a global install).
// It does NOT touch Supabase. It serves generated audio from a local server and exercises the real modules in the browser.
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright')
const root = new URL('../../', import.meta.url).pathname
const dir = mkdtempSync(join(tmpdir(), 'wc-audio-'))
const ff = (...a) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...a])
const tone = ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=6']
// Fixtures: valid, wrong channels, wrong format, damaged.
ff(...tone, '-ac', '2', join(dir, 'stereo.wav')); ff(...tone, '-ac', '1', join(dir, 'mono.wav'))
ff(...tone, '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '128k', join(dir, 'stereo.mp3')); ff(...tone, '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '128k', join(dir, 'mono.mp3'))
ff(...tone, '-ac', '2', '-c:a', 'libvorbis', join(dir, 'a.ogg')); ff(...tone, '-ac', '2', '-c:a', 'flac', join(dir, 'a.flac')); ff(...tone, '-ac', '2', '-c:a', 'aac', join(dir, 'a.m4a'))
ff(...tone, '-ac', '2', '-c:a', 'pcm_s24le', join(dir, 'stereo24.wav')); ff('-f', 'lavfi', '-i', 'sine=frequency=330:duration=6', '-ac', '2', join(dir, 'second.wav'))
const wavBytes = readFileSync(join(dir, 'stereo.wav'))
writeFileSync(join(dir, 'truncated.wav'), wavBytes.subarray(0, Math.floor(wavBytes.length / 2)))
writeFileSync(join(dir, 'notaudio.mp3'), '<html><script>alert(1)</script></html>'.repeat(200))
writeFileSync(join(dir, 'ogg-as.wav'), readFileSync(join(dir, 'a.ogg')))
writeFileSync(join(dir, 'garbage.mp3'), Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 37) & 255)))

await build({ stdin: { contents: `export * from '@/lib/audio-validate'; export * from '@/lib/offline-store'; export * from '@/lib/player-engine'`, resolveDir: root, loader: 'ts' },
  alias: { '@': join(root, 'src') }, bundle: true, format: 'iife', globalName: 'WC', outfile: join(dir, 'bundle.js'), logLevel: 'error' })
const html = '<!doctype html><title>harness</title><body>ok</body>'
const live = '<!doctype html><title>live</title><body id="b">LIVE PAGE CACHED</body>'
const server = createServer((req, res) => {
  const u = new URL(req.url, 'http://x')
  if (u.pathname === '/' ) { res.setHeader('content-type', 'text/html'); return res.end(html) }
  if (u.pathname === '/bundle.js') { res.setHeader('content-type', 'text/javascript'); return res.end(readFileSync(join(dir, 'bundle.js'))) }
  if (u.pathname === '/sw.js') { res.setHeader('content-type', 'text/javascript'); return res.end(readFileSync(join(root, 'public/sw.js'))) }
  if (/^\/w\/[^/]+\/performance\/[0-9a-f-]{36}\/live$/.test(u.pathname)) { res.setHeader('content-type', 'text/html'); return res.end(live) }
  if (u.pathname.startsWith('/audio/')) {
    const f = join(dir, u.pathname.slice(7)); const b = readFileSync(f)
    res.setHeader('content-type', u.pathname.endsWith('.mp3') ? 'audio/mpeg' : 'audio/wav'); res.setHeader('content-length', b.length)
    if (u.searchParams.get('cut')) { res.write(b.subarray(0, b.length >> 1)); return res.destroy() } // connection dies mid-download
    return res.end(b)
  }
  res.statusCode = 404; res.end()
})
await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`
const size = (n) => statSync(join(dir, n)).size
const results = []; const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`) }

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
const ctx = await browser.newContext(); const page = await ctx.newPage()
page.on('pageerror', (e) => console.log('pageerror', e.message))
await page.goto(base + '/'); await page.addScriptTag({ url: '/bundle.js' })

// 1 ---- validation with the real decoder
const verdict = (name) => page.evaluate(async ([u, n]) => { const b = await (await fetch(u)).blob(); const r = await WC.validateAudioFile(new File([b], n)); return { ok: r.ok, code: r.code, ch: r.info?.channels, dur: r.duration } }, [`/audio/${name.src}`, name.as])
const cases = [['stereo.mp3', 'x.mp3', true], ['stereo.wav', 'x.wav', true], ['stereo24.wav', 'x.wav', true], ['mono.wav', 'x.wav', 'mono'], ['mono.mp3', 'x.mp3', 'mono'],
  ['a.ogg', 'x.ogg', 'unsupported'], ['a.flac', 'x.flac', 'unsupported'], ['a.m4a', 'x.m4a', 'unsupported'], ['ogg-as.wav', 'renamed.wav', 'unsupported'],
  ['truncated.wav', 'x.wav', 'corrupt'], ['notaudio.mp3', 'x.mp3', 'unsupported'], ['garbage.mp3', 'x.mp3', 'unsupported']]
for (const [src, as, want] of cases) {
  const r = await verdict({ src, as }); const ok = want === true ? r.ok && r.ch === 2 && r.dur >= 5 && r.dur <= 7 : !r.ok && r.code === want
  check(`validate ${src}${as !== 'x.' + src.split('.').pop() ? ` (named ${as})` : ''} -> ${want === true ? 'accepted' : 'rejected:' + want}`, ok, JSON.stringify(r))
}

// 2 ---- offline store: download, verify, persist across reload, partial downloads, isolation
const A = { userId: 'user-a', orgId: 'org-1' }, B = { userId: 'user-b', orgId: 'org-1' }, A2 = { userId: 'user-a', orgId: 'org-2' }
const ref = (n, extra = {}) => ({ id: n, storage_path: `org-1/${n}/${n}`, size_bytes: size(n), mime_type: n.endsWith('.mp3') ? 'audio/mpeg' : 'audio/wav', ...extra })
const prog = await page.evaluate(async ([t, url]) => { const s = new WC.OfflineStore(indexedDB, 't1'); await s.purgeAll(); const ps = []; await s.download({ userId: 'user-a', orgId: 'org-1' }, t, url, (f) => ps.push(f)); return { ps, st: await s.status({ userId: 'user-a', orgId: 'org-1' }, [t]) } }, [ref('stereo.wav'), '/audio/stereo.wav'])
check('download stores a verified copy and reports progress', prog.st['stereo.wav'] === 'ready' && prog.ps.at(-1) === 1 && prog.ps.length > 1, `progress steps=${prog.ps.length}`)
const bad = (name, fn) => page.evaluate(async ([a, t, url]) => { const s = new WC.OfflineStore(indexedDB, 't1'); try { await s.download(a, t, url); return 'stored' } catch (e) { return e.message } }, fn)
check('interrupted download stores nothing', (await bad('cut', [A, ref('second.wav'), '/audio/second.wav?cut=1'])) !== 'stored' && (await page.evaluate(async ([a, t]) => (await new WC.OfflineStore(indexedDB, 't1').status(a, [t]))[t.id], [A, ref('second.wav')])) === 'missing')
check('size different from the database record is refused', (await bad('size', [A, ref('second.wav', { size_bytes: size('second.wav') + 10 }), '/audio/second.wav'])) === 'size_mismatch')
check('non-audio bytes are refused even when the size matches', (await bad('html', [A, ref('notaudio.mp3'), '/audio/notaudio.mp3'])) === 'not_audio')
check('mono file is refused by the offline store', (await bad('mono', [A, ref('mono.wav'), '/audio/mono.wav'])) === 'not_audio')
await page.reload(); await page.addScriptTag({ url: '/bundle.js' })
const after = await page.evaluate(async ([a, t]) => { const s = new WC.OfflineStore(indexedDB, 't1'); return { st: (await s.status(a, [t]))[t.id], blob: (await s.getBlob(a, t))?.size } }, [A, ref('stereo.wav')])
check('copy survives a page reload', after.st === 'ready' && after.blob === size('stereo.wav'))
const iso = await page.evaluate(async ([a, b, a2, t]) => { const s = new WC.OfflineStore(indexedDB, 't1'); return { otherUser: (await s.status(b, [t]))[t.id], otherOrg: (await s.status(a2, [t]))[t.id], blobOther: await s.getBlob(b, t), blobOrg: await s.getBlob(a2, t) } }, [A, B, A2, ref('stereo.wav')])
check('another user or organisation cannot see the copy', iso.otherUser === 'missing' && iso.otherOrg === 'missing' && iso.blobOther === null && iso.blobOrg === null)
const stale = await page.evaluate(async ([a, t]) => (await new WC.OfflineStore(indexedDB, 't1').status(a, [t]))[t.id], [A, ref('stereo.wav', { storage_path: 'org-1/other/path' })])
check('a copy whose database path changed is not trusted', stale === 'incomplete')
const purge = await page.evaluate(async ([a, b, t]) => { const s = new WC.OfflineStore(indexedDB, 't1'); await s.purgeExcept(b.userId); return (await s.status(a, [t]))[t.id] }, [A, B, ref('stereo.wav')])
check('account switch purges the previous user’s copies', purge === 'missing')

// 3 ---- offline playback through the real engine, with the network switched off
await page.evaluate(async ([a, t, url, m]) => { const s = new WC.OfflineStore(indexedDB, 't1'); await s.download(a, t, url); await s.download(a, m, '/audio/stereo.mp3') }, [A, ref('stereo.wav'), '/audio/stereo.wav', ref('stereo.mp3')])
await ctx.setOffline(true)
const net = await page.evaluate(() => fetch('/audio/stereo.wav').then(() => 'reachable', () => 'unreachable'))
check('network is really off for the playback test', net === 'unreachable')
const play = await page.evaluate(async ([a, w, m]) => {
  const s = new WC.OfflineStore(indexedDB, 't1'); const el = new Audio(); const eng = new WC.PlayerEngine(el); const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const out = {}
  const url = async (t) => URL.createObjectURL(await s.getBlob(a, t))
  eng.load(await url(w)); await eng.play(); await sleep(1200); out.playing = eng.snapshot(); out.audibleClock = el.currentTime
  eng.pause(); await sleep(150); const pausedAt = el.currentTime; await sleep(500); out.pausedStill = el.currentTime === pausedAt && eng.snapshot().state === 'paused'
  await eng.play(); await sleep(500); out.resumed = el.currentTime > pausedAt
  eng.seek(4); await sleep(100); out.seeked = el.currentTime >= 4
  eng.load(await url(m)); out.afterSwitch = { paused: el.paused, state: eng.snapshot().state }       // switching leaves nothing sounding
  await eng.play(); await sleep(800); out.mp3 = eng.snapshot()
  eng.fadeOut(1000); await sleep(1500); out.fade = { state: eng.snapshot().state, paused: el.paused, volume: el.volume }
  await eng.play(); await sleep(300); eng.stop(); await sleep(150); out.stop = { paused: el.paused, t: el.currentTime, state: eng.snapshot().state }
  eng.load(await url(w)); eng.seek(5.5); await eng.play(); await sleep(1500); out.ended = eng.snapshot().state
  return out
}, [A, ref('stereo.wav'), ref('stereo.mp3')])
check('offline WAV plays and the clock advances', play.playing.state === 'playing' && play.audibleClock > 0.8, `t=${play.audibleClock.toFixed(2)}`)
check('pause holds position; resume continues', play.pausedStill && play.resumed)
check('seek works', play.seeked)
check('switching track leaves nothing sounding until Play', play.afterSwitch.paused && play.afterSwitch.state === 'ready')
check('offline MP3 plays', play.mp3.state === 'playing' && play.mp3.position > 0.5)
check('fade out ends stopped, silent device state, volume restored', play.fade.state === 'stopped' && play.fade.paused && play.fade.volume === 1, JSON.stringify(play.fade))
check('stop halts and rewinds', play.stop.paused && play.stop.t === 0 && play.stop.state === 'stopped')
check('track end is detected', play.ended === 'ended', play.ended)
await ctx.setOffline(false)

// 4 ---- service worker: the live page reloads with no connection after one online visit
const livePath = '/w/choir/performance/11111111-2222-3333-4444-555555555555/live'
await page.goto(base + livePath); await page.evaluate(() => navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready))
await page.reload(); await page.waitForTimeout(500); await page.goto(base + livePath); await page.waitForTimeout(500)
await ctx.setOffline(true)
const resp = await page.goto(base + livePath).catch((e) => ({ err: e.message })); const text = await page.textContent('body').catch(() => '')
check('live page reloads offline from the service worker cache', !resp.err && /LIVE PAGE CACHED/.test(text), resp.err ?? '')
await page.goto(base + livePath.replace('11111111', '99999999')).catch(() => null)
check('a live page never opened before is not served offline', /not saved on this device/.test(await page.textContent('body').catch(() => '')))
await ctx.setOffline(false)
await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.active.postMessage('purge'))); await page.waitForTimeout(300)
const left = await page.evaluate(() => caches.keys())
check('purge message clears the cached live pages', !left.includes('wc-live-v1'))

await browser.close(); server.close()
const failed = results.filter((r) => !r.ok); console.log(`\n${results.length - failed.length}/${results.length} passed`); process.exit(failed.length ? 1 : 0)
