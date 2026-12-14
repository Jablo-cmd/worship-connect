// Regenerates the WorshipSphere brand files in public/brand and public/favicon.ico from one geometry definition.
//   node scripts/brand/build-assets.mjs        (needs Playwright + Chromium for the PNGs)
// The same geometry is used by src/components/brand/logo.tsx. No network access, no fonts downloaded: PNGs are rendered locally.
import { createRequire } from 'node:module'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? 'playwright')
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), OUT = join(ROOT, 'public', 'brand')
mkdirSync(OUT, { recursive: true })

const NAVY = '#0b2745', NAVY_MID = '#163f6b', CYAN_ON_LIGHT = '#0891b2', CYAN_ON_DARK = '#22d3ee', CYAN_TEXT = '#0e7490'
const BARS = [[17, 14], [24.5, 28], [32, 40], [39.5, 28], [47, 14]]
const mark = (ring, wave) => `<circle cx="32" cy="32" r="27" fill="none" stroke="${ring}" stroke-width="3.2"/>` +
  BARS.map(([x, h]) => `<line x1="${x}" x2="${x}" y1="${32 - h / 2}" y2="${32 + h / 2}" stroke="${wave}" stroke-width="4.6" stroke-linecap="round"/>`).join('')
const svg = (w, h, body, vb = `0 0 ${w} ${h}`) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${vb}">${body}</svg>\n`
const FONT = `font-family="ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif" font-weight="600" letter-spacing="-0.5"`
const lockup = (tone) => svg(300, 64, `<g>${tone === 'light' ? mark(NAVY, CYAN_ON_LIGHT) : mark('#ffffff', CYAN_ON_DARK)}</g>` +
  `<text x="76" y="43" font-size="34" ${FONT}><tspan fill="${tone === 'light' ? NAVY : '#ffffff'}">Worship</tspan><tspan fill="${tone === 'light' ? CYAN_TEXT : CYAN_ON_DARK}">Sphere</tspan></text>`)
const appIcon = (maskable) => svg(512, 512,
  (maskable ? `<rect width="512" height="512" fill="${NAVY}"/>` : `<rect width="512" height="512" rx="112" fill="${NAVY}"/>`) +
  `<g transform="translate(${maskable ? 115.2 : 96} ${maskable ? 115.2 : 96}) scale(${maskable ? 4.4 : 5})">${mark('#ffffff', CYAN_ON_DARK)}</g>`)

const files = {
  'mark-light.svg': svg(64, 64, mark(NAVY, CYAN_ON_LIGHT)), 'mark-dark.svg': svg(64, 64, mark('#ffffff', CYAN_ON_DARK)),
  'lockup-light.svg': lockup('light'), 'lockup-dark.svg': lockup('dark'), 'icon.svg': appIcon(false),
}
for (const [n, c] of Object.entries(files)) writeFileSync(join(OUT, n), c)

const browser = await chromium.launch(); const ctx = await browser.newContext({ deviceScaleFactor: 1 })
const png = async (html, w, h, file) => { const p = await ctx.newPage(); await p.setViewportSize({ width: w, height: h }); await p.setContent(`<html><body style="margin:0;background:transparent">${html}</body></html>`); const buf = await p.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } }); await p.close(); if (file) writeFileSync(join(OUT, file), buf); return buf }
const sized = (s, markup) => `<div style="width:${s}px;height:${s}px">${markup.replace(/width="512" height="512"/, `width="${s}" height="${s}"`)}</div>`
const icon = appIcon(false), maskable = appIcon(true)
await png(sized(192, icon), 192, 192, 'icon-192.png'); await png(sized(512, icon), 512, 512, 'icon-512.png'); await png(sized(512, maskable), 512, 512, 'icon-maskable-512.png')
await png(sized(180, maskable), 180, 180, 'apple-touch-icon.png')   // iOS rounds the corners itself, so it gets the full-bleed version
const f32 = await png(sized(32, icon), 32, 32, 'icon-32.png'), f48 = await png(sized(48, icon), 48, 48)
// favicon.ico: two PNG images (32 and 48 px) in an ICO container.
const ico = (imgs) => { const head = Buffer.alloc(6 + 16 * imgs.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(imgs.length, 4); let off = head.length
  imgs.forEach(([s, b], i) => { const e = 6 + 16 * i; head[e] = s; head[e + 1] = s; head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6); head.writeUInt32LE(b.length, e + 8); head.writeUInt32LE(off, e + 12); off += b.length })
  return Buffer.concat([head, ...imgs.map(([, b]) => b)]) }
writeFileSync(join(ROOT, 'public', 'favicon.ico'), ico([[32, f32], [48, f48]]))

const og = `<div style="width:1200px;height:630px;background:${NAVY};color:#fff;font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;display:flex;flex-direction:column;justify-content:center;padding:0 110px;box-sizing:border-box;position:relative;overflow:hidden">
  <div style="position:absolute;right:-140px;top:-140px;width:620px;height:620px;border:2px solid rgba(34,211,238,.22);border-radius:50%"></div>
  <div style="position:absolute;right:-40px;top:-40px;width:420px;height:420px;border:2px solid rgba(34,211,238,.14);border-radius:50%"></div>
  <div style="display:flex;align-items:center;gap:28px"><svg width="132" height="132" viewBox="0 0 64 64">${mark('#ffffff', CYAN_ON_DARK)}</svg>
  <div style="font-size:92px;font-weight:600;letter-spacing:-2px">Worship<span style="color:${CYAN_ON_DARK}">Sphere</span></div></div>
  <div style="margin-top:44px;font-size:40px;font-weight:500;color:#b9cfe8;letter-spacing:.5px">Connect. Rehearse. Worship.</div>
  <div style="margin-top:18px;font-size:26px;color:#8aaed3">Worship &amp; Choir Management Platform</div>
  <div style="position:absolute;left:110px;bottom:48px;font-size:22px;color:#5e8dbf">An Auris Nexus Technologies product</div></div>`
await png(og, 1200, 630, 'og.png')
await browser.close(); console.log('brand assets written to public/brand and public/favicon.ico')
