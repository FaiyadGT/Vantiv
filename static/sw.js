// VANTIV service worker: keeps the app shell available offline and shows push notifications.
// API responses are never cached here; the app has its own offline handling for data.
const CACHE = 'vantiv-shell-v1'
const SHELL = ['/', '/manifest.webmanifest', '/favicon.svg', '/icons/icon-192.png']

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('vantiv-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()))
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return
  if (req.mode === 'navigate') {
    // Network first so a new deploy shows up straight away; the cached shell is the offline fallback.
    event.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('/', copy)) }
      return res
    }).catch(() => caches.match('/').then((r) => r || Response.error())))
    return
  }
  if (url.pathname.startsWith('/assets/')) {
    // Built files have a content hash in their name, so a cached copy is always correct.
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)) }
      return res
    })))
    return
  }
  event.respondWith(fetch(req).catch(() => caches.match(req).then((r) => r || Response.error())))
})

self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch { data = { body: event.data ? event.data.text() : '' } }
  const title = typeof data.title === 'string' ? data.title.slice(0, 80) : 'VANTIV'
  event.waitUntil(self.registration.showNotification(title, {
    body: typeof data.body === 'string' ? data.body.slice(0, 300) : '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: typeof data.tag === 'string' ? data.tag : 'vantiv-alert',
    renotify: true,
    data: { url: typeof data.url === 'string' && data.url.startsWith('#/') ? data.url : '#/watchlist/alerts' },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL(`/${event.notification.data?.url || '#/overview'}`, self.location.origin).href
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => new URL(c.url).origin === self.location.origin)
    if (open) return open.navigate(target).then((c) => (c || open).focus()).catch(() => open.focus())
    return self.clients.openWindow(target)
  }))
})
