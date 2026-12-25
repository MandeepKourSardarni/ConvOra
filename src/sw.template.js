// ConvOra service worker. Generated into sw.js at build time.
const VERSION = 'convora-app-__VERSION__';
const FILES = "__FILES__";

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  // Language packs (convora-models-*) and the speech model cache are kept.
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('convora-app-') && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data === 'update') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  const scope = new URL(self.registration.scope);
  if (e.request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const path = url.pathname.slice(scope.pathname.length);
  if (e.request.mode === 'navigate') {
    e.respondWith(caches.match(new URL('index.html', scope).href).then((r) => r || fetch(e.request)));
    return;
  }
  // The page stores the models itself; the list of them is refreshed when online.
  if (path === 'models/manifest.json') {
    e.respondWith(fetch(e.request).then((r) => {
      const copy = r.clone();
      if (r.ok) e.waitUntil(caches.open('convora-manifest').then((c) => c.put(e.request, copy)));
      return r;
    }).catch(() => caches.match(e.request).then((r) => r || Response.error())));
    return;
  }
  if (path.startsWith('models/')) return;
  // The speech runtime is large, so it is kept only once somebody uses it.
  if (path.startsWith('ort/') || path.startsWith('assets/')) {
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then((n) => {
      const copy = n.clone();
      if (n.ok) e.waitUntil(caches.open(VERSION).then((c) => c.put(e.request, copy)));
      return n;
    })));
    return;
  }
  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
});
