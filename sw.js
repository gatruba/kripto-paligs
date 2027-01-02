// offline cache: try the network first, fall back to the last saved copy
const CACHE = 'kp-v1';
const SHELL = ['./', 'index.html', 'hosted.js', 'app.js', 'detail.js', 'research.js', 'news.js', 'styles.css', 'detail.css', 'news.css', 'jev.css', 'assets/logo.png', 'manifest.json', 'snap/data.json', 'snap/settings.json'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    try {
      const r = await fetch(req, { cache: 'no-cache' });
      if (r.ok) c.put(req, r.clone()).catch(() => {});
      return r;
    } catch {
      return (await c.match(req, { ignoreSearch: true })) || Response.error();
    }
  })());
});
