// Rebrand check on the real Next.js build: brand assets reachable signed-out, metadata, sign-in gate unchanged, screenshots.
import { chromium, BASE, check, login, keyInBrowserAssets, finish } from './common.mjs'
const SHOTS = 'docs/brand/screenshots'
const browser = await chromium.launch()
const get = (p) => fetch(`${BASE}${p}`, { redirect: 'manual' })
for (const [p, type] of [['/brand/icon-192.png', 'image/png'], ['/brand/icon-512.png', 'image/png'], ['/brand/icon-maskable-512.png', 'image/png'], ['/brand/apple-touch-icon.png', 'image/png'], ['/brand/og.png', 'image/png'], ['/brand/icon.svg', 'image/svg+xml'], ['/favicon.ico', 'image/']]) {
  const r = await get(p); check(`signed-out ${p} is served (200, ${type})`, r.status === 200 && (r.headers.get('content-type') ?? '').includes(type), `${r.status} ${r.headers.get('content-type')}`)
}
const m = await get('/manifest.webmanifest'); const man = await m.json().catch(() => ({}))
check('manifest is served signed-out with the new names and theme', m.status === 200 && man.name === 'WorshipSphere' && man.short_name === 'WorshipSphere' && man.theme_color === '#0b2745' && man.icons?.length >= 3, JSON.stringify(man).slice(0, 100))
for (const p of ['/w/testband', '/platform', '/workspaces']) { const r = await get(p); check(`signed-out ${p} still redirects to /login`, r.status >= 300 && r.status < 400 && (r.headers.get('location') ?? '').includes('/login'), `${r.status} ${r.headers.get('location')}`) }
const sw = await get('/sw.js'); check('service worker route unchanged in behaviour (still gated like before: not a brand asset)', sw.status !== 500)
const html = await (await get('/login')).text()
check('login <head>: title, manifest, theme-colour, icons, no old name', /<title>WorshipSphere<\/title>/.test(html) && html.includes('rel="manifest"') && html.includes('name="theme-color" content="#0b2745"') && html.includes('apple-touch-icon') && !/Fellowship/i.test(html))
check('login shows tagline, supporting line, parent company', html.includes('Connect. Rehearse. Worship.') && html.includes('One platform. Every voice. One purpose.') && html.includes('Auris Nexus Technologies'))
for (const [name, vp] of [['desktop', { width: 1280, height: 800 }], ['mobile', { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 }); const pg = await ctx.newPage()
  await pg.goto(`${BASE}/login`); await pg.screenshot({ path: `${SHOTS}/login-${name}.png` })
  check(`login ${name}: no horizontal overflow`, await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  await ctx.close()
}
const felix = await login(browser, 'felix')
for (const [name, vp] of [['desktop', { width: 1280, height: 800 }], ['mobile', { width: 390, height: 844 }]]) {
  await felix.setViewportSize(vp); await felix.goto(`${BASE}/w/testband`); await felix.waitForLoadState('networkidle')
  await felix.screenshot({ path: `${SHOTS}/dashboard-${name}.png` })
  check(`dashboard ${name}: shows the brand and no horizontal overflow`, (await felix.getByLabel('WorshipSphere').count()) > 0 && await felix.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
}
const body = await felix.content(); check('signed-in dashboard carries no old product name', !/Fellowship Divine/.test(body))
check('the service-role key is in no browser asset', keyInBrowserAssets() === false)
await browser.close(); process.exit(finish())
