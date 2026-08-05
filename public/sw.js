// Midor Studio: no offline cache.
// If an old Siftly SW is still controlling this origin, self-destruct.
self.addEventListener('install', (event) => {
  self.skipWaiting()
  event.waitUntil(self.registration.unregister())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(keys.map((k) => caches.delete(k)))
      const clients = await self.clients.matchAll({ type: 'window' })
      for (const client of clients) {
        client.navigate(client.url)
      }
    })(),
  )
})

// Never intercept fetch — pass through to network always
self.addEventListener('fetch', () => {})
