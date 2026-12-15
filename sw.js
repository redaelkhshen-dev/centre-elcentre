// Offline cache for the installed app (Fast Mobile Launch + Full Offline PWA)
const CACHE = 'center-system-v116';
const FILES = ['./', './index.html', './firebase-config.js', './manifest.json', './logo.png', './icon-192.png', './icon-512.png', './icon-maskable-512.png'];
const CDN_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com', 'www.gstatic.com'];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.all(FILES.map(f => c.add(f).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function fetchWithTimeout(req, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(req).then(res => { clearTimeout(timer); resolve(res); }, err => { clearTimeout(timer); reject(err); });
  });
}

async function fallbackAppResponse(req) {
  const cached = await caches.match(req, { ignoreSearch: true });
  if (cached) return cached;
  if (req.mode === 'navigate') {
    const idx = (await caches.match('./index.html')) || (await caches.match('./'));
    if (idx) return idx;
  }
  return fetch(req);
}

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  if (CDN_HOSTS.includes(u.hostname)) {
    e.respondWith(
      caches.match(e.request).then(cached => cached || fetch(e.request).then(r => {
        if (r && (r.ok || r.type === 'opaque')) {
          const cp = r.clone();
          caches.open(CACHE).then(c => c.put(e.request, cp)).catch(() => {});
        }
        return r;
      })).catch(() => new Response('', { status: 503 }))
    );
    return;
  }
  if (u.origin !== location.origin) return; // Don't intercept Firestore API calls
  // Fast stale-while-revalidate for navigations so mobile shortcut always opens immediately
  if (e.request.mode === 'navigate') {
    e.respondWith(
      caches.open(CACHE).then(async cache => {
        const cached = (await cache.match(e.request, { ignoreSearch: true })) || (await cache.match('./index.html')) || (await cache.match('./'));
        const netP = fetchWithTimeout(e.request, 5000).then(r => {
          if (r && r.ok) cache.put('./index.html', r.clone()).catch(() => {});
          return r;
        }).catch(() => null);
        if (cached) {
          e.waitUntil(netP);
          return cached;
        }
        const net = await netP;
        return net || fallbackAppResponse(e.request);
      })
    );
    return;
  }
  e.respondWith(
    fetchWithTimeout(e.request, 4000).then(r => {
      if (r && r.ok) {
        const cp = r.clone();
        caches.open(CACHE).then(c => c.put(e.request, cp)).catch(() => {});
      }
      return r;
    }).catch(() => fallbackAppResponse(e.request))
  );
});
