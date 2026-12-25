/* Keeps the planner working offline. Always tries the network first, so visitors get updates at once. */
const CACHE = 'planner-v2';
const FILES = ['/planner/', '/planner/icon.svg', '/assets/css/style.css', '/assets/css/planner.css', '/assets/js/utils.js', '/assets/js/ads.js', '/assets/js/salary-engine.js', '/assets/js/planner.js'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('planner-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(event.request).then(response => {
      if (response.ok) { const copy = response.clone(); caches.open(CACHE).then(cache => cache.put(event.request, copy)); }
      return response;
    }).catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});
