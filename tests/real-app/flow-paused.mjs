// Phase: uploads PAUSED (TRACK_UPLOADS_ENABLED unset) on the real Next.js build.  UPLOADS=unset tests/real-app/run.sh with FLOW=flow-paused.mjs
import { execFileSync } from 'node:child_process'
import { chromium, BASE, ORG, psql, check, login, token, rest, verifyRoute, keyInBrowserAssets, results, finish, stereoWavBytes } from './common.mjs'
const browser = await chromium.launch()
check('precondition: TRACK_UPLOADS_ENABLED is not set in this run', process.env.TRACK_UPLOADS_ENABLED === undefined)
const felix = await login(browser, 'felix')
await felix.goto(`${BASE}/w/testband/performance/tracks`)
check('band director sees a clear paused notice', await felix.getByRole('status').filter({ hasText: 'paused' }).isVisible())
check('the uploader is hidden: no file picker and no "Upload tracks" heading', (await felix.locator('input[type=file]').count()) === 0 && (await felix.getByText('Upload tracks').count()) === 0)
const r = await verifyRoute(felix, '11111111-1111-4111-8111-111111111111')
check('verify route answers 503 uploads_paused for a signed-in manager', r.status === 503 && r.body.code === 'uploads_paused' && r.body.ok === false, JSON.stringify(r))
const html = await (await felix.request.get(`${BASE}/w/testband/performance/tracks`)).text()
check('the paused page ships neither the switch name nor the service key', !html.includes('TRACK_UPLOADS_ENABLED') && !html.includes(process.env.SUPABASE_SERVICE_ROLE_KEY))
check('the service-role key is in no browser asset (.next/static)', keyInBrowserAssets() === false)
check('the switch variable name is in no browser asset', (() => { try { return !execFileSync('grep', ['-rl', 'TRACK_UPLOADS_ENABLED', '.next/static']).length } catch { return true } })())
const erin = await login(browser, 'erin'); await erin.goto(`${BASE}/w/testband/performance/tracks`)
check('a plain member sees the normal read-only message, not the paused notice', await erin.getByText('uploads and manages tracks').isVisible() && (await erin.getByText('paused').count()) === 0)

// DOCUMENTED LIMITATION: the switch does not stop direct database RPC calls.
const tok = await token('felix')
const reg = await rest('register_track', { p_org: ORG, p_filename: 'direct.wav', p_mime: 'audio/wav', p_size: stereoWavBytes().length, p_title: 'Direct', p_rights_confirmed: true }, tok)
check('LIMITATION (documented): register_track still works by direct RPC while uploads are paused', reg.s === 200 && !!reg.b[0]?.track_id, JSON.stringify(reg.b).slice(0, 120))
check('…and the new row is only an unfinished upload, never ready', psql(`select status from public.tracks where title='Direct'`) === 'uploading')
check('no track is ready in the library', psql(`select count(*) from public.tracks where status='ready'`) === '0')
await browser.close(); process.exit(finish())
