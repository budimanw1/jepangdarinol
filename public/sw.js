const cacheName = 'jdn-public-v7';
const publicPaths = new Set([
  '/', '/api/lessons', '/style.css', '/app.js', '/common.js', '/foundation.js', '/kana-data.js', '/agenda.js',
  '/manifest.webmanifest', '/icon-192.png', '/icon-512.png',
  '/fuji-spring.webp', '/torii.webp', '/video.webp', '/kosakata.webp',
  '/tata-bahasa.webp', '/latihan.webp'
]);
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll([...publicPaths])));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('jdn-public-') && key !== cacheName)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !publicPaths.has(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    try {
      const response = await fetch(event.request);
      if (response.ok && !response.redirected) await cache.put(url.pathname, response.clone());
      return response;
    } catch {
      return await cache.match(url.pathname) || Response.error();
    }
  })());
});
