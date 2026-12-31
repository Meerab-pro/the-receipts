// Fixed files only, so cache everything and work with no connection.
const CACHE = 'the-receipts-v3';
const FILES = ['./', './index.html', './about.html', './css/style.css',
  './js/data.js', './js/filings.js', './js/agent.js',
  './icon.svg', './app.webmanifest', './og.png', './data/filings.json'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks =>
    Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
