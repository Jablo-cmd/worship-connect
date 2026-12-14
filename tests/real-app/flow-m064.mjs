// Phase: the database is exactly as production is today (M-064, NO M-065) and uploads are ENABLED, to prove the new app fails closed.
//   MIGRATIONS_UPTO=20261214100064 FLOW=flow-m064.mjs tests/real-app/run.sh
import { chromium, BASE, ORG, psql, check, login, token, rest, uploadObject, verifyRoute, keyInBrowserAssets, ff, f, results, finish, stereoWavBytes, monoWavBytes } from './common.mjs'
import { readFileSync } from 'node:fs'
const browser = await chromium.launch()
check('precondition: uploads are enabled for this phase', process.env.TRACK_UPLOADS_ENABLED === 'true')
check('precondition: database is at M-064 (no mark_track_verified, no track_file_cleanup, no content_verified_at)',
  psql(`select to_regprocedure('public.mark_track_verified(uuid,text)') is null and to_regclass('public.track_file_cleanup') is null and not exists (select 1 from information_schema.columns where table_name='tracks' and column_name='content_verified_at')`) === 't')
check('precondition: bucket still allows the wider M-064 mime list', psql(`select array_length(allowed_mime_types,1) from storage.buckets where id='performance-tracks'`) === '9')
ff('-f', 'lavfi', '-i', 'sine=frequency=440:duration=6', '-ac', '2', f('Alpha Backing.mp3')); ff('-f', 'lavfi', '-i', 'sine=frequency=330:duration=6', '-ac', '2', f('Beta Click.wav'))

// ---- A. the real upload UI: every upload must fail closed ---------------------------------------------------------------
const felix = await login(browser, 'felix'); await felix.goto(`${BASE}/w/testband/performance/tracks`)
check('uploader is shown (switch is on)', await felix.getByText('Upload tracks').isVisible())
await felix.getByRole('checkbox').check(); await felix.locator('input[type=file]').setInputFiles([f('Alpha Backing.mp3'), f('Beta Click.wav')])
await felix.waitForFunction(() => [...document.querySelectorAll('li')].filter((l) => l.textContent.includes('⚠️')).length >= 2, null, { timeout: 30000 }).catch(() => {})
const notes = (await felix.locator('li', { hasText: '⚠️' }).allInnerTexts()).map((t) => t.replace(/\n/g, ' '))
check('both a valid MP3 and a valid WAV are refused with a clear "try again later" message', notes.length === 2 && notes.every((n) => /Could not record the check/.test(n)), notes.join(' | '))
check('NO track reached ready', psql(`select count(*) from public.tracks where status='ready'`) === '0', psql(`select string_agg(title||':'||status, ', ') from public.tracks`))
check('both uploads are still "uploading" (retryable, not archived, not ready)', psql(`select count(*) from public.tracks where status='uploading'`) === '2')
check('the files were stored but are not readable as library tracks', psql(`select count(*) from storage.objects where bucket_id='performance-tracks'`) === '2')
await felix.reload(); check('the library shows no tracks', await felix.getByText('No tracks yet').isVisible())

// ---- B. the verify route directly: a missing database function cannot trigger the old path ------------------------------
const id = psql(`select id from public.tracks where title='Alpha Backing'`)
const r = await verifyRoute(felix, id)
check('verify route answers 503 verification_unavailable (not a success, not a 4xx "rejection")', r.status === 503 && r.body.code === 'verification_unavailable' && r.body.ok === false, JSON.stringify(r))
check('still not ready after the direct route call', psql(`select status from public.tracks where id='${id}'`) === 'uploading')
check('no marker anywhere: M-064 has no verification column to set', psql(`select count(*) from information_schema.columns where table_name='tracks' and column_name like 'content_%'`) === '0')

// ---- C. the cleanup cron also fails closed, and deletes nothing ---------------------------------------------------------
const cron = await fetch(`${BASE}/api/cron/track-cleanup`, { headers: { authorization: 'Bearer local-cron-secret-for-tests' } }); const cj = await cron.json().catch(() => ({}))
check('cron answers 503 claim_unavailable (a missing function is not read as "not applied yet")', cron.status === 503 && cj.error === 'claim_unavailable', JSON.stringify(cj))
check('cron deleted nothing', psql(`select count(*) from storage.objects where bucket_id='performance-tracks'`) === '2')
check('cron without the secret is refused', (await fetch(`${BASE}/api/cron/track-cleanup`)).status === 401)

// ---- D. DOCUMENTED LIMITATION OF M-064 (the hole M-065 closes): a manager can bypass the app by calling the RPCs directly ---
const tok = await token('felix'); const mono = monoWavBytes()
const reg = await rest('register_track', { p_org: ORG, p_filename: 'bypass.wav', p_mime: 'audio/wav', p_size: mono.length, p_title: 'Bypass', p_rights_confirmed: true }, tok)
const up = await uploadObject(tok, reg.b[0].storage_path, mono, 'audio/wav')
const fin = await rest('finish_track', { p_track: reg.b[0].track_id }, tok)
check('LIMITATION (M-064, expected until M-065 is applied): a direct finish_track on a hand-uploaded MONO file succeeds', up.status === 200 && fin.s < 300, `upload ${up.status}, finish ${fin.s}`)
check('…and that track is ready although the server never inspected it', psql(`select status from public.tracks where title='Bypass'`) === 'ready')
check('the paused-or-enabled app routes never produced a ready track themselves', psql(`select count(*) from public.tracks where status='ready' and title in ('Alpha Backing','Beta Click')`) === '0')

// ---- E. no secret in the browser -----------------------------------------------------------------------------------------
check('the service-role key is in no browser asset (.next/static)', keyInBrowserAssets() === false)
await browser.close(); process.exit(finish())
