const CACHE_NAME = 'highway-judge-v2-cache-1';
const CORE_URLS = [
  './',
  './index.html',
  './favicon.svg',
  './manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  // 只清理本站旧版未带版本号的车模和缩略图，保留其他离线资源和同源应用的缓存。
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const assets = new URL('./assets/', self.registration.scope).href;
    const obsolete = (await cache.keys()).filter(request => {
      const url = new URL(request.url);
      return !url.searchParams.has('v') &&
        (url.href.startsWith(assets + 'models/') || url.href.startsWith(assets + 'garage/'));
    });
    await Promise.all(obsolete.map(request => cache.delete(request)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const isDocumentOrMeta =
    request.mode === 'navigate'
    || url.pathname.endsWith('/manifest.json')
    || url.pathname.includes('/locales/');

  if (isDocumentOrMeta) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached ?? caches.match('./index.html'))),
    );
    return;
  }

  const isStaticAsset = url.pathname.includes('/assets/') || url.pathname.includes('/vendor/');
  if (isStaticAsset) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      }),
    );
  }
});
