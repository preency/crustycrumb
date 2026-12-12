/* CrustyCrumb service worker: app shell cache + fresh API.
   - Navigations: network first, then the cached shell, then the offline page
   - Static assets (css/js/images/icons): cache first, then network
   - /api/*: always network (never cached) so orders and payments stay live */
const VERSION = 'crustycrumb-v1';
const SHELL = [
  '/',
  '/index.html',
  '/menu.html',
  '/about.html',
  '/custom.html',
  '/gallery.html',
  '/contact.html',
  '/order-success.html',
  '/offline.html',
  '/404.html',
  '/styles.css',
  '/app.js',
  '/images.js',
  '/theme.js',
  '/notifications.js',
  '/favicon.svg',
  '/site.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // API is always live - never cached, so a failure falls through to the page
  if (url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() =>
          caches.match(req).then((hit) => hit || caches.match('/offline.html'))
        )
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((hit) =>
      hit ||
      fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy));
        }
        return res;
      })
    )
  );
});