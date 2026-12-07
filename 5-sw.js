const V = 'amrsaiedai-v1';
const SHELL = ['./', './index.html', './app.js', './style.css', './manifest.json', './icon-192.png', './icon-512.png', './icon-512-maskable.png', './apple-touch-icon-180.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res && res.ok && new URL(req.url).origin === location.origin) {
        const c = await caches.open(V); c.put(req, res.clone());
      }
      return res;
    } catch (err) {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) {
        const body = await hit.blob();
        const h = new Headers(hit.headers);
        h.set('x-sw-cache', '1');
        self.clients.matchAll().then(cs => cs.forEach(c => c.postMessage({ type: 'stale', url: req.url })));
        return new Response(body, { status: hit.status, statusText: hit.statusText, headers: h });
      }
      return new Response(JSON.stringify({ offline: true }), { status: 503, headers: { 'content-type': 'application/json' } });
    }
  })());
});
