// Collab Service Worker — App shell caching only (subpath-safe relative paths).
// Never caches Firebase, Firestore, Auth, or Cloudinary API responses or private user data.
const CACHE_VERSION = 'collab-shell-v11';
const APP_SHELL = [
  './',
  './index.html',
  './app.html',
  './style.css',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './Neon_Collab_Play_Logo_dd5c4a45.png'
];

const NEVER_CACHE_HOSTS = [
  'firestore.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'firebaseinstallations.googleapis.com',
  'firebase.googleapis.com',
  'analytics.google.com',
  'www.google-analytics.com',
  'api.cloudinary.com',
  'res.cloudinary.com',
  'fcm.googleapis.com'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(APP_SHELL).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Never cache Firebase, Auth, Analytics, or Cloudinary traffic
  if (NEVER_CACHE_HOSTS.some((host) => url.hostname.endsWith(host))) {
    return;
  }

  // Navigation requests: network-first with matching cached HTML offline fallback
  if (req.mode === 'navigate') {
    const isAppRoute = url.pathname.endsWith('/app.html');
    const cacheKey = isAppRoute ? './app.html' : './index.html';
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && url.origin === self.location.origin) {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then((c) => c.put(cacheKey, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(cacheKey).then((cached) => cached || offlineFallbackResponse()))
    );
    return;
  }

  // Same-origin static assets: stale-while-revalidate
  if (url.origin === self.location.origin && !url.pathname.includes('/api/')) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const fetched = fetch(req)
          .then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE_VERSION).then((c) => c.put(req, copy)).catch(() => {});
            }
            return res;
          })
          .catch(() => cached);
        return cached || fetched;
      })
    );
  }
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('push', (event) => {
  let payload = { title: 'Collab', body: 'You have a new notification.', url: './app.html#notifications' };
  try {
    if (event.data) {
      const parsed = event.data.json();
      payload = {
        title: (parsed.notification && parsed.notification.title) || parsed.title || payload.title,
        body: (parsed.notification && parsed.notification.body) || parsed.body || payload.body,
        url: (parsed.data && parsed.data.url) || payload.url
      };
    }
  } catch {
    // Use default payload
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: './icon-192.png',
      badge: './icon-192.png',
      data: { url: payload.url }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || './app.html#notifications';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});

function offlineFallbackResponse() {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Collab — Offline</title><style>body{margin:0;background:#09090D;color:#fff;font-family:system-ui,-apple-system,sans-serif;display:grid;place-items:center;min-height:100vh;padding:24px;text-align:center}.card{max-width:380px;background:#17171E;border:1px solid #292932;border-radius:16px;padding:32px}h1{font-size:20px;margin:0 0 8px}p{color:#A4A4AE;font-size:14px;line-height:1.5;margin:0 0 20px}button{background:#A020D0;color:#fff;border:0;border-radius:10px;padding:10px 20px;font-weight:600;cursor:pointer}</style></head><body><div class="card"><h1>You're offline</h1><p>Collab requires an internet connection to load live creator feeds, messages, and projects.</p><button onclick="location.reload()">Try again</button></div></body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
