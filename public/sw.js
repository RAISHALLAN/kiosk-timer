// Minimal service worker - just enough for Chrome/Android to treat this
// page as an installable "app" (Add to Home Screen -> opens full-screen,
// no address bar). It intentionally does NOT cache anything: this app only
// makes sense live, talking to the real server on the LAN, so we always
// just pass requests straight through to the network.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  event.respondWith(fetch(event.request));
});
