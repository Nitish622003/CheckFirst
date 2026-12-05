const CACHE_NAME = 'checkfirst-offline-v3';
const CORE_SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/threat-feed.json',
  '/icons/icon.svg',
  '/icons/icon-192.png',
];

const OFFLINE_AI_ASSETS = [
  '/ocr/worker.min.js',
  '/ocr/tesseract-core-simd-lstm.wasm.js',
  '/ocr/tesseract-core-simd-lstm.wasm',
  '/ocr/lang/eng.traineddata.gz',
  '/ort-wasm/ort-wasm-simd-threaded.jsep.wasm',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        await cache.addAll(CORE_SHELL);
        // Warm offline OCR + MiniLM WASM assets best-effort without blocking install
        await Promise.allSettled(
          OFFLINE_AI_ASSETS.map((asset) =>
            fetch(asset).then((res) => (res.ok ? cache.put(asset, res) : undefined))
          )
        );
      })
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Network-first for HTML navigations so deployed app shell updates immediately
  if (req.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const clone = res.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match('/index.html')))
    );
    return;
  }

  // Cache-first with background fill for hashed assets & offline AI binaries
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req)
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const clone = res.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return res;
        })
        .catch(() => caches.match('/index.html'));
    })
  );
});
