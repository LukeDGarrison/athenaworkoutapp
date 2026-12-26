'use strict';

const CACHE = 'athena-v20';

const FILES = [
  './',
  './index.html',
  './manifest.json'
];

// The food side. Saved one by one, so a missing file here can't stop Athena from working offline.
const FOOD = ['calc.js', 'parse.js', 'foods.js', 'energy.js', 'store.js', 'sources.js', 'scan.js', 'food.js', 'foods.json', 'common.json', 'vendor/zxing-3.1.9/reader.js', 'vendor/zxing-3.1.9/zxing_reader.wasm'].map(f => './demeter/' + f);

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(FILES).then(() => Promise.all(FOOD.map(f => cache.add(f).catch(() => {})))))
  );

  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(key => (key.startsWith('athena-') || key.startsWith('lift-')) && key !== CACHE)
          .map(key => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  // Barcode and brand lookups go straight to those sites and are never saved here
  if (new URL(event.request.url).origin !== self.location.origin) return;

  const request = event.request;

  // The food list and barcode reader are big and rarely change: use the saved copy now, refresh it for next time
  if (/\/demeter\/(\w+\.json|vendor\/.+)$/.test(request.url)) {
    const fresh = fetch(request).then(response => {
      if (!response.ok) return response;
      const copy = response.clone();
      return caches.open(CACHE).then(cache => cache.put(request, copy)).then(() => response);
    });
    event.waitUntil(fresh.catch(() => {}));
    event.respondWith(caches.match(request).then(cached => cached || fresh));
    return;
  }

  event.respondWith(
    fetch(request).then(response => {
      if (response && response.ok) {
        const copy = response.clone();

        event.waitUntil(
          caches.open(CACHE).then(cache =>
            cache.put(request, copy)
          )
        );
      }

      return response;
    }).catch(() => {
      return caches.match(request).then(cached => {
        if (cached) return cached;

        if (request.mode === 'navigate') {
          return caches.match('./index.html');
        }

        return new Response('Offline and resource unavailable.', {
          status: 503,
          headers: {'Content-Type':'text/plain'}
        });
      });
    })
  );
});