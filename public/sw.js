/* Manshya app service worker.
 * It only keeps the app's own static files (scripts, styles, icons) and one offline page.
 * It never stores account data: banking requests, API calls and any non-GET request are left alone, and signed-in pages are always fetched fresh. */
const VERSION = 'v2'
const STATIC = `manshya-static-${VERSION}`
const OFFLINE = '/offline'

self.addEventListener('install', event => {
  event.waitUntil(caches.open(STATIC).then(c => c.addAll([OFFLINE, '/icon-192.png'])).then(() => self.skipWaiting()))
})
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('manshya-') && k !== STATIC).map(k => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/_next/static/') || /^\/(icon|apple-touch|favicon)[\w.-]*$/.test(url.pathname)) {
    event.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(STATIC).then(c => c.put(req, copy)) } return res })))
    return
  }
  // Opening the app with no connection shows a calm offline page instead of a browser error.
  if (req.mode === 'navigate' && url.pathname === '/app') event.respondWith(fetch(req).catch(() => caches.match(OFFLINE)))
})

// Phone alerts. The text is generic by design (no amounts or names on a lock screen).
self.addEventListener('push', event => {
  let d = {}
  try { d = event.data ? event.data.json() : {} } catch { d = {} }
  event.waitUntil(self.registration.showNotification(typeof d.title === 'string' ? d.title : 'Manshya', {
    body: typeof d.body === 'string' ? d.body : 'You have a new notification.', icon: '/icon-192.png', badge: '/icon-192.png', tag: 'manshya-alert', data: { url: typeof d.url === 'string' && d.url.startsWith('/app') ? d.url : '/app' },
  }))
})
self.addEventListener('notificationclick', event => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || '/app'
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list.find(c => new URL(c.url).pathname === '/app')
    return open ? open.focus().then(c => c.navigate(url)) : self.clients.openWindow(url)
  }))
})
