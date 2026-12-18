// Offline support for the installed app. Bump VERSION on every release so phones pick up the new files.
const VERSION = 'bb-v3';
const FILES = [
  './', './index.html', './engine.js', './ai.js', './ui.js', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png',
  './img/cs_art.webp',
  './img/cs_art_b.webp',
  './img/cs_brig.webp',
  './img/cs_brig_b.webp',
  './img/cs_cav.webp',
  './img/cs_cav_b.webp',
  './img/cs_inf.webp',
  './img/cs_inf_b.webp',
  './img/us_art.webp',
  './img/us_art_b.webp',
  './img/us_brig.webp',
  './img/us_brig_b.webp',
  './img/us_cav.webp',
  './img/us_cav_b.webp',
  './img/us_inf.webp',
  './img/us_inf_b.webp',
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Network first, so a connected phone always gets the latest game; the cache covers offline play.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('./index.html'))));
});
