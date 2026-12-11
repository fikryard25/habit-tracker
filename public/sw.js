/* Service worker Habit Tracker
   - Aplikasi tetap bisa dibuka saat offline
   - Menampilkan notifikasi push yang dikirim server (Cloudflare Worker → FCM)
   Strategi cache:
   - File Firebase (vendor/, berversi) : cache dulu, tidak pernah berubah
   - File aplikasi lain               : jaringan dulu (update langsung masuk), cache saat offline
   Jadi kamu TIDAK perlu menaikkan versi di file ini setiap update aplikasi. */
const SHELL = 'ht-shell-v6';
const VENDOR = 'ht-vendor-13.2.0';
const FB = './vendor/firebase/13.2.0/';
const SHELL_ASSETS = ['./', './js/app.js', './js/cloud.js', './firebase-config.js', './manifest.webmanifest',
  './icon-192.png', './icon-512.png', './apple-touch-icon.png'];
const VENDOR_ASSETS = ['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js', 'firebase-messaging.js'].map(f => FB + f);

self.addEventListener('install', (e) => {
  e.waitUntil(Promise.all([
    caches.open(SHELL).then(c => c.addAll(SHELL_ASSETS)),
    caches.open(VENDOR).then(c => c.addAll(VENDOR_ASSETS))
  ]).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== SHELL && k !== VENDOR).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const scopePath = new URL(self.registration.scope).pathname;
function fromNetwork(req, cacheKey, ms) {
  // jaringan dulu (maks ms milidetik), kalau gagal/terlalu lama pakai cache
  const net = fetch(req).then(res => {
    if (res.ok && res.type === 'basic' && !res.redirected) {
      const copy = res.clone();
      caches.open(SHELL).then(c => c.put(cacheKey || req, copy));
    }
    return res;
  });
  const timeout = new Promise(r => setTimeout(r, ms));
  return Promise.race([net, timeout.then(() => caches.match(cacheKey || req, { ignoreSearch: true }))])
    .then(res => res || net)
    .catch(() => caches.match(cacheKey || req, { ignoreSearch: true }));
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/__')) return; // login Google (diteruskan Worker) — jangan disentuh

  if (url.pathname.includes('/vendor/')) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VENDOR).then(c => c.put(req, copy)) }
      return res;
    })));
    return;
  }
  if (req.mode === 'navigate') {
    const isShell = url.pathname === scopePath || url.pathname === scopePath + 'index.html';
    e.respondWith(fromNetwork(req, isShell ? './' : null, 4000).then(r => r || caches.match('./')));
    return;
  }
  e.respondWith(fromNetwork(req, null, 4000));
});

/* ---------- Notifikasi push ---------- */
self.addEventListener('push', (e) => {
  let p = {};
  try { p = e.data ? e.data.json() : {} } catch (err) { p = { data: { body: e.data && e.data.text() } } }
  const d = p.data || {};
  const n = p.notification || {};
  const title = d.title || n.title || 'Habit Tracker';
  e.waitUntil(self.registration.showNotification(title, {
    body: d.body || n.body || '',
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    tag: d.tag || undefined,
    data: { open: d.open || '' }
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.open) || '';
  const url = new URL(self.registration.scope);
  if (target) url.searchParams.set('open', target);
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) {
      if (c.url.startsWith(self.registration.scope) && 'focus' in c) {
        c.postMessage({ type: 'open', target });
        return c.focus();
      }
    }
    return self.clients.openWindow(url.href);
  }));
});
