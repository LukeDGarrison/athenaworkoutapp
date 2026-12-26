'use strict';

// Demeter used to be its own page with its own offline copy. It's part of Athena now, so this removes that copy.
// The food log itself isn't stored here and isn't touched.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('demeter-')).map(k => caches.delete(k))))
      .then(() => self.registration.unregister())
      .then(() => self.clients.matchAll({ type:'window' }))
      .then(list => list.forEach(c => { if (c.url.includes('/demeter/')) c.navigate('../').catch(() => {}); }))
  );
});
