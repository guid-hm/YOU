const prefix = 'you-interface-'
const version = prefix + '__BUILD_ID__'
const paths = new Set(/*__SHELL__*/)

// Wait for open windows to close so an update cannot interrupt an unsaved check-in.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(version)
      .then((cache) => cache.addAll([...paths].map((path) => new Request(path, { cache: 'reload' })))),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== version) await caches.delete(key)
      }
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  const key = url.pathname === '/' ? '/index.html' : url.pathname
  // Never intercept tracker data, API errors, or writes.
  if (!paths.has(key)) return
  event.respondWith(
    caches.open(version).then(async (cache) => (await cache.match(key)) || fetch(request)),
  )
})
