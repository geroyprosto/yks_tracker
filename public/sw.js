// No private API, authenticated page or personal record is cached.
const CACHE = 'yksim-shell-v5';
const TASK_SCRIPT = '/offline-tasks.js';
const SHELL_FILES = ['/offline.html', TASK_SCRIPT, '/icon-192.png', '/icon-512.png'];
const RETRY_DELAYS = [300, 1000];

function cacheShell() {
  return caches.open(CACHE).then(cache => cache.addAll(SHELL_FILES));
}

self.addEventListener('install', event => {
  event.waitUntil(cacheShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys
      .filter(key => key.startsWith('yksim-shell-') && key !== CACHE)
      .map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener('message', event => {
  if (event.data === 'yksim-offline-ready-v1') event.ports[0]?.postMessage(CACHE);
  // A browser can evict storage while leaving the current worker installed.
  // Updating an unchanged worker would not run the install handler again.
  if (event.data === 'yksim-offline-restore-v1') event.waitUntil(cacheShell());
});

async function navigate(request) {
  for (let attempt = 0; ; attempt++) {
    try {
      // A connection waking from idle can fail once while the device is online.
      // Retry transport failures only; HTTP error responses belong to the app.
      return await fetch(request, attempt === 0 ? undefined : {cache: 'no-store'});
    } catch (error) {
      if (self.navigator.onLine === false || attempt === RETRY_DELAYS.length) {
        const cache = await caches.open(CACHE);
        const offline = await cache.match('/offline.html');
        if (offline) return offline;
        throw error;
      }
      await new Promise(resolve => setTimeout(resolve, RETRY_DELAYS[attempt]));
    }
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode !== 'navigate' && url.pathname === TASK_SCRIPT && !url.search) {
    event.respondWith(caches.open(CACHE).then(async cache => await cache.match(TASK_SCRIPT) || fetch(request)));
    return;
  }
  // Never replay writes or one-time authentication callbacks.
  if (request.mode !== 'navigate' || /^\/(api|auth)(\/|$)/.test(url.pathname)) return;
  event.respondWith(navigate(request));
});

