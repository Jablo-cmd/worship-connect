// Visual walk-through: screenshots of the main screens at desktop and phone width, plus a check that menu items are magnetic.
// Writes PNGs to $LOOK_OUT (default /tmp/look). Not part of CI: it is for looking at the result.
import { chromium, BASE, check, login, finish } from './common.mjs'
import { mkdirSync } from 'node:fs'
const out = process.env.LOOK_OUT ?? '/tmp/look'; mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
const felix = await login(browser, 'felix')
const shots = [['home', ''], ['rehearsals', '/rehearsals'], ['spaces', '/spaces'], ['songs', '/songs'], ['director', '/director'], ['people', '/members'], ['me', '/me'], ['notifications', '/notifications'], ['register', '/register'], ['performance', '/performance']]
for (const [n, p] of shots) { await felix.goto(`${BASE}/w/testband${p}`); await felix.waitForLoadState('networkidle'); await felix.waitForTimeout(700); await felix.screenshot({ path: `${out}/${n}.png` }) }
// music only: church-wide areas are switched off and no screen mentions them
for (const gone of ['/cells', '/network']) { await felix.goto(`${BASE}/w/testband${gone}`); await felix.waitForLoadState('networkidle'); const t = await felix.locator('body').innerText(); check(`${gone} is not available while the app is music-only`, /could not be found|404/i.test(t) && !/home cells|network/i.test(t.replace(/not found/i, '')), t.slice(0, 80).replace(/\n/g, ' ')) }
for (const [n, p] of [['home', ''], ['set-up', '/structure'], ['teams', '/teams'], ['people', '/members'], ['rehearsals', '/rehearsals'], ['songs', '/songs'], ['me', '/me']]) {
  await felix.goto(`${BASE}/w/testband${p}`); await felix.waitForLoadState('networkidle'); const t = (await felix.locator('body').innerText()).toLowerCase()
  check(`${n} page shows no church, campus, ministry or home-cell wording`, !/church|campus|home cell|head office|ministries/.test(t), (t.match(/church|campus|home cell|head office|ministries/) ?? [])[0])
}
// no repeated section names in the header, and no sub-menu bar when there is only one choice
for (const [p, label] of [['/me', 'Me'], ['/spaces', 'Spaces'], ['/rehearsals', 'Rehearsals'], ['/songs', 'Music'], ['/members', 'People']]) {
  await felix.goto(`${BASE}/w/testband${p}`); await felix.waitForLoadState('networkidle')
  const n = await felix.locator('header.surface-midnight').getByText(label, { exact: true }).count()
  check(`"${label}" appears once in the header on ${p}`, n === 1, n)
}
await felix.goto(`${BASE}/w/testband/me`); await felix.waitForLoadState('networkidle')
check('Me has no one-item sub-menu bar', (await felix.getByRole('navigation', { name: 'Me menu' }).count()) === 0)
// layout: the main menu is one even row, and its right edge lines up with the page content
await felix.mouse.move(5, 5); await felix.goto(`${BASE}/w/testband/rehearsals`); await felix.waitForLoadState('networkidle'); await felix.waitForTimeout(300)
const tiles = await felix.getByRole('navigation', { name: 'Main menu' }).getByRole('link').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), r: r.right } }))
check('main menu tiles share one row, one height, one width', new Set(tiles.map((t) => t.y)).size === 1 && new Set(tiles.map((t) => t.h)).size === 1 && Math.max(...tiles.map((t) => t.w)) - Math.min(...tiles.map((t) => t.w)) <= 1, JSON.stringify(tiles.map((t) => [t.y, t.w, t.h])))
const mainBox = await felix.locator('main').boundingBox()
check('menu spans the same width as the page content', Math.abs(tiles[tiles.length - 1].r - (mainBox.x + mainBox.width)) <= 40, `${Math.round(tiles[tiles.length - 1].r)} vs ${Math.round(mainBox.x + mainBox.width)}`)
// magnetic: move the pointer near (not on) a sub-menu pill and expect it to lean toward the pointer
await felix.goto(`${BASE}/w/testband/rehearsals`); await felix.waitForLoadState('networkidle')
const pill = felix.getByRole('link', { name: 'Director' }).first(); const box = await pill.boundingBox()
await felix.mouse.move(box.x + box.width + 40, box.y + box.height / 2); await felix.mouse.move(box.x + box.width + 30, box.y + box.height / 2, { steps: 6 }); await felix.waitForTimeout(200)
const tf = await pill.evaluate((el) => el.parentElement.style.transform)
check('menu pill leans toward a nearby pointer', /translate3d\((?!0px)/.test(tf), tf)
await felix.mouse.move(5, 700, { steps: 4 }); await felix.waitForTimeout(400)
check('menu pill springs back when pointer leaves', (await pill.evaluate((el) => el.parentElement.style.transform)) === '')
check('main menu has 40px+ targets', (await felix.getByRole('navigation', { name: 'Main menu' }).getByRole('link').first().boundingBox()).height >= 40)
const m = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true }); const mp = await m.newPage()
await mp.goto(`${BASE}/login`); await mp.getByLabel('Email').fill('felix@wc-test.example'); await mp.getByLabel('Password').fill('Wc-Test-Password-1!'); await mp.getByRole('button', { name: 'Sign in' }).click(); await mp.waitForURL((u) => !u.pathname.startsWith('/login'))
for (const [n, p] of [['m-home', ''], ['m-rehearsals', '/rehearsals'], ['m-spaces', '/spaces']]) { await mp.goto(`${BASE}/w/testband${p}`); await mp.waitForLoadState('networkidle'); await mp.waitForTimeout(600); await mp.screenshot({ path: `${out}/${n}.png` }) }
check('no sideways scroll on phone', await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
// sign out is in the header on every page, and it works
await felix.goto(`${BASE}/w/testband/rehearsals`); await felix.waitForLoadState('networkidle')
check('Sign out is in the header', (await felix.locator('header.surface-midnight').getByTestId('sign-out').count()) === 1)
await felix.getByTestId('sign-out').click(); await felix.waitForURL((u) => u.pathname.startsWith('/login'), { timeout: 15000 }).catch(() => {})
check('signing out lands on the sign-in page', /\/login/.test(felix.url()))
await felix.goto(`${BASE}/w/testband/rehearsals`); await felix.waitForURL((u) => u.pathname.startsWith('/login'), { timeout: 15000 }).catch(() => {})
check('and the session is really gone', /\/login/.test(felix.url()))
await browser.close(); process.exit(finish())
