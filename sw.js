// Offline support: caches the app's own files so it opens with no connection.
// The version comes from js/version.js; change it there with every update.
importScripts('js/version.js');
const VERSION = 'charter-' + self.CHARTER_VERSION;
const FILES = [
  './', 'index.html', 'css/app.css', 'js/version.js', 'js/app.js', 'js/db.js', 'js/fileio.js',
  'js/model.js', 'js/lifecycle.js', 'js/startup.js', 'js/initiation.js', 'js/initiation-view.js', 'js/dictation.js', 'js/install.js', 'js/office-preview.js',
  'vendor/jszip.min.js', 'vendor/docx-preview.min.js', 'vendor/xlsx.core.min.js', 'manifest.webmanifest', 'icon.svg',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION)
    // cache: 'reload' skips the browser's HTTP cache, so a new version never stores old files.
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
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
