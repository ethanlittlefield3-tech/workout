// Opens the app from the phone itself: at once, and with no signal. The phone keeps one whole version of the app, named
// by its stamp (V, a hash of the files in SHELL, put in when the app is published). When a new version is out the browser
// fetches it in the background, all of it or nothing, and it takes over from the old one. Only the schedule is asked for
// fresh every time, so a new one needs no new version. ('dev' is a copy that is being worked on: nothing in it sticks.)
const V = 'dev';
const CACHE = 'workout-' + V, SLOW = 3000;
// (kept on one line: the publishing step in ci.yml reads it)
const SHELL = ['index.html', 'workout.css', 'workout.js', 'plan.js', 'sync.js', 'nozoom.js', 'schedule.json', 'icon.svg', 'icon-180.png', 'manifest.webmanifest', 'fonts/inter.woff2'];

// the stamp a set of files should have (the schedule changes without a new version)
const sha = async data => [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(n => n.toString(16).padStart(2, '0')).join('');
async function stampOf(files) {
  const own = files.filter((r, i) => SHELL[i] !== 'schedule.json');
  const sums = await Promise.all(own.map(async r => await sha(await r.clone().arrayBuffer()) + '\n'));
  return (await sha(new TextEncoder().encode(sums.join('')))).slice(0, 12);
}
self.addEventListener('install', e => e.waitUntil((async () => {
  const files = await Promise.all(SHELL.map(u => fetch(u, { cache: 'reload' })));
  if (files.some(r => !r.ok)) throw new Error('a file is missing');
  // GitHub's servers can hand out an old file for a while after a push (they go by the path alone, so ?v= is no way
  // round it). Old and new are never mixed: the phone stays on the version it has and tries again at the next visit.
  if (V !== 'dev' && await stampOf(files) !== V) throw new Error('the new version is not all there yet');
  const c = await caches.open(CACHE);
  await Promise.all(files.map((r, i) => c.put(SHELL[i], r)));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('workout-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const q = e.request, scope = self.registration.scope;
  if (q.method !== 'GET' || !q.url.startsWith(scope)) return;
  // the bare address is index.html, and always that one copy: GitHub's servers keep the two apart and can have an old
  // page under one of them while the other is new
  const name = q.url.slice(scope.length).split(/[?#]/)[0] || 'index.html';
  const key = SHELL.includes(name) ? name : q.mode === 'navigate' ? 'index.html' : null;
  if (!key) return;
  const saved = () => caches.open(CACHE).then(c => c.match(key));
  if (V !== 'dev' && key !== 'schedule.json') { e.respondWith(saved().then(r => r || fetch(q))); return; }
  // Fresh if it comes within SLOW ms, else the last copy (and a fresh one that still arrives is kept for next time).
  // no-cache: GitHub Pages lets a browser keep a file for ten minutes, and a new schedule must not wait for that.
  const fresh = fetch(q, { cache: 'no-cache' }).then(async r => {
    if (!r.ok) throw new Error(r.status);
    await (await caches.open(CACHE)).put(key, r.clone());
    return r;
  });
  e.waitUntil(fresh.catch(() => {}));
  const slow = new Promise(r => setTimeout(r, SLOW)).then(saved).then(r => r || fresh);
  e.respondWith(Promise.race([fresh, slow]).catch(() => saved().then(r => r || Response.error())));
});
