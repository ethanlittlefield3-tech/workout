// Keeps the app working with no signal. Everything is fetched fresh when there is
// a connection; with none, or one so weak that nothing comes in SLOW ms, the last
// copy is used (and the fresh one, if it still arrives, is kept for next time).
const CACHE = 'workout-v2', SLOW = 3000;
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'nozoom.js', 'schedule.json', 'icon.svg', 'icon-180.png', 'manifest.webmanifest', 'fonts/oxanium.woff2', 'fonts/inter.woff2'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('workout-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  const saved = () => caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true }));
  // no-cache: GitHub Pages lets a browser keep a file for ten minutes, and a new schedule must not wait for that
  const fresh = fetch(e.request, { cache: 'no-cache' }).then(async r => {
    if (r.ok) await (await caches.open(CACHE)).put(e.request, r.clone());
    return r;
  });
  e.waitUntil(fresh.catch(() => {}));
  const slow = new Promise(r => setTimeout(r, SLOW)).then(saved).then(r => r || fresh);
  e.respondWith(Promise.race([fresh, slow]).catch(() => saved().then(r => r || Response.error())));
});
