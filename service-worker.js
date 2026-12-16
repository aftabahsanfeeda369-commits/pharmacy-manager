/* Pharmacy Manager service worker.
   Caches the app files so it opens and works fully offline after the first load.
   It never touches your data (that lives in IndexedDB on your device).

   HOW TO RELEASE AN UPDATE
   1. Open index.html and change APP_VERSION (for example '2026-12-16-3' -> '2026-12-16-4' or '1.0.1').
   2. Optionally write a short note in WHATS_NEW in index.html.
   3. Upload index.html (and this service-worker.js) to your server.
   Because service-worker.js does not change, the browser will NEVER auto-update when the user closes
   and reopens the app after tapping "Later". It only updates when the user taps "Update now". */
const CACHE = 'pharmacy-manager-core';
const CORE = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png'];

async function cacheCore() {
  const fetched = await Promise.all(CORE.map(async url => {
    const res = await fetch(new Request(url, { cache: 'reload' }));
    if (!res.ok) throw new Error('Could not cache ' + url);
    return [url, res];
  }));
  const cache = await caches.open(CACHE);
  await Promise.all(fetched.map(([url, res]) => cache.put(url, res)));
}

/* Install: download every app file fresh into the cache. */
self.addEventListener('install', event => {
  event.waitUntil(cacheCore());
});

/* Activate: remove any older pharmacy-manager-* caches, then take control of open pages.
   IndexedDB, localStorage and everything else are never touched. */
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.filter(k => k.startsWith('pharmacy-manager-') && k !== CACHE).map(k => caches.delete(k).catch(() => false)));
    } catch (e) { /* never block activation */ }
    await self.clients.claim();
  })());
});

/* Messages from the page. */
self.addEventListener('message', event => {
  const d = event.data || {};
  if (d.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (d.type === 'DO_UPDATE') {
    const reply = msg => {
      if (event.ports && event.ports[0]) event.ports[0].postMessage(msg);
      else if (event.source && event.source.postMessage) event.source.postMessage(msg);
    };
    event.waitUntil((async () => {
      try {
        await cacheCore();
        reply({ type: 'UPDATE_DONE', ok: true });
      } catch (e) {
        reply({ type: 'UPDATE_DONE', ok: false, error: e && e.message ? e.message : 'Update failed' });
      }
    })());
  }
});

/* Same-origin GET only. Files come from cache so the app works offline.
   Update checks (?updcheck=...) and service-worker.js always go straight to the network. */
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/service-worker.js') || url.searchParams.has('updcheck')) return;
  const nav = req.mode === 'navigate';
  const key = nav ? './index.html' : req;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(key, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const res = await fetch(req);
      if (res && res.ok && res.type === 'basic') cache.put(key, res.clone());
      return res;
    } catch (e) {
      if (nav) { const home = await cache.match('./'); if (home) return home; }
      return new Response('You are offline and this file was not saved yet.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
  })());
});