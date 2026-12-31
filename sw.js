// The app itself is small and is cached up front. The data arrives a piece at
// a time and is cached as it comes, so a charity you have already opened still
// works with no connection.
const SHELL = 'the-receipts-shell-v4';
const DATA = 'the-receipts-data-v4';

const FILES = ['./', './index.html', './about.html', './css/style.css',
  './js/data.js', './js/filings.js', './js/agent.js',
  './icon.svg', './app.webmanifest', './og.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== SHELL && k !== DATA).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;

  // Data: serve from cache when it is there, otherwise fetch it and keep it.
  if (url.pathname.indexOf('/data/') !== -1) {
    e.respondWith(
      caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(DATA).then(c => c.put(e.request, copy));
        }
        return res;
      }))
    );
    return;
  }

  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request)));
});
