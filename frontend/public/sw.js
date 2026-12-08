const BUILD_ID = '__BYS_BUILD_ID__';
const SHELL_CACHE = `bys-shell-${BUILD_ID}`;
const ASSET_CACHE = `bys-assets-${BUILD_ID}`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.add('/'))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== ASSET_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // Content-hashed immutable bundles & fonts: cache-first for instant loads
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const fresh = await fetch(request);
        if (fresh.ok && fresh.status === 200) {
          cache.put(request, fresh.clone()).catch(() => undefined);
        }
        return fresh;
      }),
    );
    return;
  }

  // SPA HTML navigation shell: network-first with cached shell fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((fresh) => {
          const contentType = fresh.headers.get('content-type') || '';
          if (fresh.ok && fresh.status === 200 && contentType.includes('text/html')) {
            const copy = fresh.clone();
            caches.open(SHELL_CACHE).then((c) => c.put('/', copy)).catch(() => undefined);
          }
          return fresh;
        })
        .catch(async () => {
          const cached = await caches.match('/');
          return cached || Response.error();
        }),
    );
  }
});
