// ดึงจากเน็ตก่อนเสมอ ใช้สำเนาเฉพาะตอนออฟไลน์ (อัปเดตแอปจึงเห็นทันที)
const CACHE = 'shell-v2';
const SHELL = ['/', '/styles.css', '/app.js', '/config.js', '/pwa.js', '/folders.js'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
