// Keeps the app working offline. Bump VERSION (and BUILD in app.js) whenever any app file changes.
const VERSION = 'rozpocet-v32';
const FILES = [
  './', './index.html', './style.css', './app.js', './store.js', './firebase-config.js',
  './vendor/firebase.js', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
  './fonts/figtree-latin-400.woff2', './fonts/figtree-latin-600.woff2', './fonts/figtree-latin-800.woff2',
  './fonts/figtree-latin-ext-400.woff2', './fonts/figtree-latin-ext-600.woff2', './fonts/figtree-latin-ext-800.woff2',
];
// Fonts and icons never change: straight from the cache.
const STATIC = /\.(?:woff2|png)$/;

self.addEventListener('install', e => {
  // 'reload' skips the browser's HTTP cache, so a new version never stores old copies of the files.
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

// Jedálniček lives on the same address and has its own cache and service worker: both are left alone.
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('rozpocet-') && k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// App files: ask the server first, so an update shows at once; offline, or no answer within 4 s, use the saved copy.
// Firebase traffic (other hosts) is left alone.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.href.startsWith(new URL('./jedalnicek/', self.registration.scope).href)) return;
  e.respondWith(caches.open(VERSION).then(async cache => {
    const hit = await cache.match(e.request, { ignoreSearch: true });
    if (hit && STATIC.test(url.pathname)) return hit;
    const net = fetch(url.href, { cache: 'no-cache', credentials: 'same-origin' })
      .then(async r => { if (r.ok) await cache.put(e.request, r.clone()); return r; });
    if (!hit) return net;
    e.waitUntil(net.catch(() => {}));
    return Promise.race([net.then(r => r.ok ? r : hit, () => hit), new Promise(res => setTimeout(res, 4000, hit))]);
  }));
});
