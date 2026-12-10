// Service worker: makes the site installable and quick to open.
//
// - The app's built files (/assets/*, hashed names that never change) are kept
//   after their first download and served from the cache.
// - Pages always come from the network; without a connection the
//   "no connection" page is shown instead.
// - /api is never cached: readings, pump and valve states are always live.
// Change the version when offline.html changes, so installed copies get the new page.
const CACHE = 'smartfarm-v1'
const OFFLINE = '/offline.html'
const PRECACHE = [OFFLINE]
const MAX_ASSETS = 80

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return

  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(() => caches.match(OFFLINE)))
    return
  }
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ??
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone()
              caches.open(CACHE).then(async (c) => {
                await c.put(req, copy)
                // Old builds' files pile up: keep the newest MAX_ASSETS.
                const keys = (await c.keys()).filter((k) => new URL(k.url).pathname.startsWith('/assets/'))
                await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_ASSETS)).map((k) => c.delete(k)))
              })
            }
            return res
          }),
      ),
    )
  }
})
