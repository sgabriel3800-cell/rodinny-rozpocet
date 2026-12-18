// Keeps the app working offline. Bump VERSION whenever any app file changes.
const VERSION = 'rozpocet-v3';
const FILES = [
  './', './index.html', './style.css', './app.js', './store.js', './firebase-config.js',
  './vendor/firebase.js', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
  './fonts/figtree-latin-400.woff2', './fonts/figtree-latin-600.woff2', './fonts/figtree-latin-800.woff2',
  './fonts/figtree-latin-ext-400.woff2', './fonts/figtree-latin-ext-600.woff2', './fonts/figtree-latin-ext-800.woff2',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Own files: answer from the cache at once, refresh the cache in the background.
// Firebase traffic (other hosts) is left alone.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async cache => {
    const hit = await cache.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(r => { if (r.ok) cache.put(e.request, r.clone()); return r; }).catch(() => hit);
    if (hit) { e.waitUntil(net); return hit; }
    return net;
  }));
});
