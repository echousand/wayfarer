// Offline support: keep a copy of the whole app on the phone.
const VERSION = 'wayfarer-v2.1.0';
const SDK_CACHE = 'wayfarer-firebase-sdk';
const FILES = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/store.js', 'js/util.js', 'js/icons.js', 'js/maps.js', 'js/importer.js', 'js/packing.js', 'js/sync.js', 'js/cloud-config.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== SDK_CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Network first for the app's own files (so updates arrive), falling back to the saved copy offline.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // The family-sharing library: each version's files never change, so keep them for offline starts.
  if (e.request.method === 'GET' && url.origin === 'https://www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) {
    e.respondWith(caches.open(SDK_CACHE).then(c => c.match(e.request).then(hit => hit || fetch(e.request).then(res => {
      if (res.ok) c.put(e.request, res.clone());
      return res;
    }))));
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
