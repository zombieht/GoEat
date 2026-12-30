// Only cache public assets. Never persist HTML from authenticated routes or API data.
const CACHE = 'goeat-public-v3'
const SHELL = ['/offline.html', '/icon-192.png?v=b1', '/icon-512.png?v=b1']
const RECIPE = /^\/recipes\/[a-f0-9]{16}\.webp$/
const THUMB = /^\/thumbnails\/[a-f0-9]{16}-(112|384)\.webp$/

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith('goeat-public-') && name !== CACHE)
          await caches.delete(name)
      }
      await self.clients.claim()
    })(),
  )
})

// Group writes from one screen into a single cache scan.
let pendingTrim
function scheduleTrim(cache) {
  if (!pendingTrim) {
    pendingTrim = new Promise((resolve) => setTimeout(resolve, 100)).then(
      async () => {
        pendingTrim = undefined
        const entries = await cache.keys()
        const removals = []
        for (const [pattern, limit] of [[RECIPE, 12], [THUMB, 96]]) {
          const matches = entries.filter((req) =>
            pattern.test(new URL(req.url).pathname),
          )
          for (const req of matches.slice(0, -limit)) {
            removals.push(cache.delete(req))
          }
        }
        await Promise.all(removals)
      },
    )
  }
  return pendingTrim
}

async function asset(request) {
  const cache = await caches.open(CACHE).catch(() => null)
  if (!cache) return { response: await fetch(request) }
  const cached = await cache.match(request).catch(() => null)
  if (cached) return { response: cached }
  const response = await fetch(request)
  if (
    !response.ok ||
    response.redirected ||
    !response.headers.get('Content-Type')?.startsWith('image/webp')
  ) {
    return { response }
  }

  const write = cache
    .put(request, response.clone())
    .then(() => scheduleTrim(cache))
  return { response, write }
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  const { origin, pathname, search } = new URL(req.url)
  if (
    req.method !== 'GET' ||
    origin !== self.location.origin ||
    pathname.startsWith('/api/') ||
    req.headers.has('range')
  )
    return
  if (SHELL.includes(pathname + search) ||
      (!search && (RECIPE.test(pathname) || THUMB.test(pathname)))) {
    const result = asset(req)
    event.respondWith(result.then(({ response }) => response))
    // Keep the worker alive without delaying display or failing on quota errors.
    event.waitUntil(result.then(({ write }) => write).catch(() => undefined))
  } else if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() =>
        caches.match('/offline.html', { cacheName: CACHE }),
      ),
    )
  }
})
