// Gacha Radar service worker: everything network-first so a new deploy shows at once; cached copy when offline.
const VERSION = 'gr-v1';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const isData = url.origin === location.origin && url.pathname.includes('/data/');
  const isFont = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (url.origin === location.origin) {
    // app and data: always the newest from the network, the saved copy only when offline
    const key = isData ? url.pathname : req;
    e.respondWith(fetch(req).then(r => { if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(key, copy)); } return r; }).catch(() => caches.match(key).then(hit => hit || caches.match('index.html'))));
  } else if (isFont) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => { if (r.ok || r.type === 'opaque') { const copy = r.clone(); caches.open(VERSION).then(c => c.put(req, copy)); } return r; })));
  }
});

// Web Push from the daily crawl: one summary notification
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Gacha Radar', { body: d.body || '', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: d.url || './#today' }, tag: 'gacha-radar-daily', renotify: true }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = e.notification.data?.url || './#today';
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => { const c = list.find(x => x.url.includes(self.registration.scope)); return c ? c.focus().then(w => w.navigate(url)) : clients.openWindow(url); }));
});
