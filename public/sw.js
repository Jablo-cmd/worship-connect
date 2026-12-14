/* Worship Connect: keeps the Go Live page reloadable without a connection.
 * It caches only (a) the build's static assets and (b) the last successful copy of a performance's live page.
 * Audio is NOT handled here: tracks live in IndexedDB (src/lib/offline-store.ts). Caches are wiped on sign-out. */
const CACHE = 'wc-live-v1'
const LIVE = /^\/w\/[^/]+\/performance\/[0-9a-f-]{36}\/live\/?$/

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('message', (e) => { if (e.data === 'purge') e.waitUntil(caches.delete(CACHE)) })

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/_next/static/')) {
    e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(req)) || fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r })))
  } else if (req.mode === 'navigate' && LIVE.test(url.pathname)) {
    e.respondWith(fetch(req).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(url.pathname, copy)) } return r })
      .catch(() => caches.open(CACHE).then((c) => c.match(url.pathname)).then((r) => r || new Response('This page is not saved on this device yet. Open it once while online.', { status: 503, headers: { 'content-type': 'text/plain' } }))))
  }
})
