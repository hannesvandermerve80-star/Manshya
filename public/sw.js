/* Manshya app service worker.
 * It only keeps the app's own static files (scripts, styles, icons) and one offline page.
 * It never stores account data: banking requests, API calls and any non-GET request are left alone, and signed-in pages are always fetched fresh. */
const VERSION = 'v1'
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
