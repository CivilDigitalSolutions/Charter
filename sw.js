// Offline support: caches the app's own files so it opens with no connection.
// Bump VERSION whenever you change any app file so browsers pick up the update.
const VERSION = 'charter-v1';
const FILES = [
  './', 'index.html', 'css/app.css', 'js/app.js', 'js/db.js', 'js/fileio.js',
  'js/model.js', 'js/dictation.js', 'manifest.webmanifest', 'icon.svg'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Cache first, so the app works offline; falls back to the network for anything new.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)));
});
