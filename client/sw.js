const CACHE_NAME = 'ih-shell-v3';
const SHELL_ASSETS = [
  '/',
  '/manifest.webmanifest',
  '/icon.svg',
  '/css/theme.css',
  '/css/components.css',
  '/css/main.css',
  '/js/components.js',
  '/js/main.js',
  '/js/net.js',
  '/js/ui.js',
  '/js/game.js',
  '/shared/content.js',
  '/shared/world.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {}),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)),
    )),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws') || url.pathname === '/healthz') return;

  // Network-first with offline shell cache fallback; guard non-navigation assets against HTML fallback cache poisoning
  event.respondWith(
    fetch(req)
      .then((res) => {
        const ctype = res.headers.get('content-type') || '';
        const isNav = req.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('.html');
        if (res.ok && !res.redirected && (isNav || !ctype.includes('text/html'))) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req)),
  );
});
