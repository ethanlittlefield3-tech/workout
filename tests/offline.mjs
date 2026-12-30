// Checks the copy of the app that lives on the phone (sw.js): opening with no signal, a new schedule, taking up a new
// version, and moving over from the first worker. The server is played here, with GitHub's old copies and a dead signal.
// Run: node tests/offline.mjs [folder]   (the folder that gets published; without it, the same files from here)
import { createRequire } from 'module';
import http from 'http'; import fs from 'fs'; import os from 'os'; import path from 'path'; import { createHash } from 'crypto'; import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };

// ---- the published site, in a folder of its own: the checks below change it ----
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), given = process.argv[2];
const site = fs.mkdtempSync(path.join(os.tmpdir(), 'workout-')), at = f => path.join(site, f);
const list = fs.readFileSync(path.join(repo, '.github/workflows/ci.yml'), 'utf8').match(/cp -r (.+) _site\//)[1].split(' ');
if (given) fs.cpSync(given, site, { recursive: true });
else { for (const f of list) fs.cpSync(path.join(repo, f), at(f), { recursive: true }); for (const [f, as] of [['app.js', 'app.js'], ['style.css', 'style.css'], ['oxanium.woff2', 'fonts/oxanium.woff2']]) fs.cpSync(path.join(repo, 'first', f), at(as)); }
const SW = fs.readFileSync(at('sw.js'), 'utf8'), SHELL = SW.match(/^const SHELL = \[(.*)\];$/m)[1].replace(/['\s]/g, '').split(',');
const missing = SHELL.filter(f => !fs.existsSync(at(f))); ok(!missing.length, 'every file the phone keeps is published' + (missing.length ? ', but not ' + missing : ''));
{ const page = fs.readFileSync(at('index.html'), 'utf8'), wants = [...page.matchAll(/<(?:script|link)[^>]* (?:src|href)="([^"]+)"|from '\.\/([^']+)'/g)].map(m => m[1] || m[2]), not = wants.filter(f => !SHELL.includes(f));
  ok(wants.length > 6 && !not.length, 'and every file the page asks for is one that the phone keeps' + (not.length ? ', but not ' + not : '')); }
if (missing.length) process.exit(1);
const sha = d => createHash('sha256').update(d).digest('hex');
const stampOf = () => sha(SHELL.filter(f => f !== 'schedule.json').map(f => sha(fs.readFileSync(at(f))) + '\n').join('')).slice(0, 12); // (as sw.js and ci.yml do it)
const publish = n => { // version n: the script says which one it is; the worker gets its stamp
  if (n) fs.appendFileSync(at('workout.js'), `\nwindow.WK = ${n};\n`);
  const v = stampOf(); fs.writeFileSync(at('sw.js'), SW.replace(/^const V = '.*?';/m, `const V = '${v}';`)); return v;
};
const replan = name => fs.writeFileSync(at('schedule.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(at('schedule.json'), 'utf8')), name }));

// ---- the server ----
// 'up'; 'mute': takes every call and never answers; 'late': the schedule takes four seconds
let mode = 'up', port = 0, asked = []; const edge = {}; // edge: old files GitHub's servers still hand out (a ?v= makes no difference to them)
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const asks = q => decodeURIComponent(q.url.split('?')[0]).slice(1) || './'; // (the bare address is a file of its own to GitHub)
const send = (dir, f, s, d) => { const file = f === './' ? 'index.html' : f; fs.readFile(path.join(dir, file), (e, x) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(file)] || 'text/plain', 'cache-control': 'max-age=600' }); s.end(e ? '' : d || x); }); };
const srv = http.createServer((q, s) => {
  const f = asks(q); asked.push(f); if (mode === 'mute') return;
  setTimeout(() => send(site, f, s, edge[f]), mode === 'late' && f === 'schedule.json' ? 4000 : 0);
});
const up = async (m = 'up') => { mode = m; srv.closeAllConnections(); if (!srv.listening) await new Promise(r => srv.listen(port, r)); port = srv.address().port; };
const down = async () => { const shut = new Promise(r => srv.close(r)); srv.closeAllConnections(); await shut; };
await up(); const url = `http://localhost:${port}/`;

// ---- the phone ----
const b = await chromium.launch(), errs = [];
const phone = async () => { // counts, for each tab, how often the page was loaded and how often a worker took it over
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await c.addInitScript(() => { try { const add = k => { sessionStorage[k] = +(sessionStorage[k] || 0) + 1; }; add('loads'); navigator.serviceWorker.addEventListener('controllerchange', () => add('turns')); } catch (e) { /* a blank page */ } });
  return c;
};
const open = async c => { const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(url); return p; };
const shows = p => p.waitForSelector('#app', { timeout: 5000 }).then(() => p.title()).then(t => t === 'Workout', () => false);
const taken = async (p, v) => { // version v has taken over this tab, and is the only one left
  for (const end = Date.now() + 20000; Date.now() < end; await p.waitForTimeout(100)) {
    try { if (await p.evaluate(async v => !!sessionStorage.turns && (await caches.keys()).join() === 'workout-' + v, v)) return true; } catch (e) { /* the page is loading again */ }
  }
  return false;
};
const kept = p => p.evaluate(async () => (await caches.keys()).join()).catch(() => 'none'), version = p => p.evaluate(() => window.WK || 1);
const plan = p => p.evaluate(async () => { try { return (await (await fetch('schedule.json')).json()).name; } catch (e) { return 'none'; } });
const all = p => p.evaluate(async list => { try { for (const u of list) if (!(await fetch(u)).ok) return false; return true; } catch (e) { return false; } }, SHELL);
// asks for a new version now, and says what became of it: 'activated' or 'redundant' (thrown away)
const look = p => p.evaluate(async () => {
  const r = await navigator.serviceWorker.ready; await r.update().catch(() => {}); const w = r.installing; if (!w) return 'none';
  return new Promise(done => { const see = () => { if (['activated', 'redundant'].includes(w.state)) done(w.state); }; w.addEventListener('statechange', see); see(); });
}).catch(() => 'activated'); // (the page went away under it: it loads again when it is taken over)

const LOG = '[{"id":1798000000000,"date":"2026-12-23","day":"wed","name":"Push day","start":"2026-12-23T13:46:40.000Z","mins":52,"done":true,"blocks":[{"name":"Warm-up","secs":300,"skipped":false}]}]';
const stamped = SW.match(/^const V = '(.*?)';/m)[1], v1 = stamped === 'dev' ? publish() : stamped;
const c = await phone(); let p = await open(c);
ok(await shows(p) && await taken(p, v1), 'the first visit puts the app on the phone');
await p.waitForTimeout(500); ok(await p.evaluate(() => sessionStorage.loads) === '1', 'and does not load the page a second time for it');
await p.close(); asked = []; p = await open(c); await p.waitForTimeout(500);
{ const net = asked.filter(f => f !== 'sw.js' && f !== 'schedule.json'); ok(await shows(p) && !net.length, 'the next visit opens from the phone' + (net.length ? ', but asked for ' + net : '')); }
replan('Second'); ok(stampOf() === v1 && await plan(p) === 'Second', 'a new schedule is there at once and needs no new version');

await p.evaluate(l => localStorage.setItem('wk-log-v1', l), LOG); await p.close(); await down(); p = await open(c);
ok(await shows(p) && await all(p), 'with no signal the app opens, every file of it');
await p.click('#keys [data-act=log]'); ok(await p.waitForSelector('#log .session', { timeout: 3000 }).then(() => true, () => false) && await p.evaluate(() => localStorage.getItem('wk-log-v1')) === LOG, 'and has the log as it was');
ok(await plan(p) === 'Second', 'and has the last schedule');
await up('mute'); const ms = [];
for (let i = 0; i < 3; i++) { await p.close(); p = await open(c); ms.push(Math.round(await p.evaluate(() => performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd))); }
ok(await shows(p) && Math.min(...ms) < 700, `with a signal that brings nothing it opens at once (${ms.join(', ')} ms)`);
{ const t = Date.now(), name = await plan(p), s = (Date.now() - t) / 1000; ok(name === 'Second' && s > 2 && s < 5, `and the last schedule stands in after three seconds (${s.toFixed(1)})`); }
await up('late'); replan('Third'); { const first = await plan(p); await p.waitForTimeout(2000); await down(); ok(first === 'Second' && await plan(p) === 'Third', 'a schedule that comes too late is kept for next time'); }

// version two comes out, at first with one file still the old one, then with one file missing
await up(); edge['workout.js'] = fs.readFileSync(at('workout.js')); edge['./'] = '<title>Old</title>'; const v2 = publish(2); await p.close(); p = await open(c);
ok(await look(p) === 'redundant' && await kept(p) === 'workout-' + v1, 'a new version with one old file in it is not taken up');
delete edge['workout.js']; fs.renameSync(at('icon.svg'), at('icon.off'));
ok(await look(p) === 'redundant' && await kept(p) === 'workout-' + v1, 'nor is one with a file missing');
fs.renameSync(at('icon.off'), at('icon.svg')); await p.close(); p = await open(c);
ok(await taken(p, v2), 'once it is whole it is taken up by itself, the page is told, and the old version is gone');
await p.reload(); ok(await shows(p) && await version(p) === 2, 'the next load shows it, whatever GitHub still has under the bare address');
await p.close(); await down(); p = await open(c); ok(await shows(p) && await version(p) === 2 && await all(p), 'and it opens with no signal');
await c.close(); delete edge['./'];

// ---- moving over from the first version, of December 24, 2026 (first/) ----
// Its worker asks for every file by itself and takes its own old copy of one that does not come within three seconds, so
// an old page can meet new files and the other way round. Whatever comes when: what opens is whole, and it ends in the new one.
const first = fs.mkdtempSync(path.join(os.tmpdir(), 'workout-first-')), v3 = publish(3);
for (const f of ['nozoom.js', 'icon.svg', 'icon-180.png', 'manifest.webmanifest', 'fonts']) fs.cpSync(at(f), path.join(first, f), { recursive: true });
for (const f of ['index.html', 'app.js', 'style.css', 'sw.js']) fs.cpSync(path.join(repo, 'first', f), path.join(first, f));
fs.cpSync(path.join(repo, 'first/oxanium.woff2'), path.join(first, 'fonts/oxanium.woff2'));
// (one repeating week: the plan's twelve weeks are news to it; no day of it rests, as the first version shows no Start to look for on a rest day)
{ const week = JSON.parse(fs.readFileSync(path.join(repo, 'tests/sample.json'), 'utf8')); for (const k of Object.keys(week.days)) if (!week.days[k].blocks?.length) week.days[k] = week.days.mon; fs.writeFileSync(path.join(first, 'schedule.json'), JSON.stringify(week)); }
const move = async ({ wait = {}, stale = [] }) => { // wait: files that take long, in ms; stale: old ones GitHub still hands out
  let moved = false; const said = [];
  const s2 = http.createServer((q, s) => { const f = asks(q); setTimeout(() => send(moved && !stale.includes(f) ? site : first, f, s), moved ? wait[f] || 0 : 0); }); await new Promise(r => s2.listen(0, r));
  const c = await phone(), visit = async () => { const p = await c.newPage(); p.on('pageerror', e => said.push(e.message)); await p.goto(`http://localhost:${s2.address().port}/`, { waitUntil: 'commit' }); return p; };
  // which app is on screen: its page, its look and its script all have to be there
  const sees = p => p.waitForFunction(() => { const seen = q => [...document.querySelectorAll(q)].some(e => e.checkVisibility()), at = q => getComputedStyle(document.querySelector(q)).backgroundColor;
    if (!document.body || !seen('.title') || !seen('[data-act=start]')) return false; return at('body') === 'rgb(14, 21, 18)' && seen('#nav a') ? 'old' : document.querySelector('#pager') && at('#keys') === 'rgb(30, 33, 14)' && seen('#keys [data-act=log]') ? 'new' : false; }, null, { timeout: 12000 }).then(h => h.jsonValue(), () => 'nothing whole');
  let p = await visit(); await taken(p, 'v2'); await p.evaluate(l => localStorage.setItem('wk-log-v1', l), LOG); await p.close(); p = await visit(); await sees(p); await p.waitForTimeout(300); await p.close();
  moved = true; p = await visit(); const one = await sees(p); await taken(p, v3); await p.close(); p = await visit(); const two = await sees(p), over = await kept(p) === 'workout-' + v3;
  const log = await p.evaluate(() => localStorage.getItem('wk-log-v1')); await c.close(); s2.closeAllConnections(); s2.close();
  return [one, two, over && log === LOG && !said.length ? 'fine' : said[0] || 'not moved over'].join();
};
const got = await Promise.all([{}, { wait: { './': 3600 } }, { wait: { 'workout.js': 3600 } }, { wait: { 'workout.css': 3600, './': 900 } }, { stale: ['./'] }].map(move));
ok(got[0] === 'new,new,fine', `a phone with the first version opens the new one at its next visit, and still has its log (${got[0]})`);
ok(got[1] === 'old,new,fine', `if the page is slow to come, the old app opens once more, whole, and then the new one (${got[1]})`);
ok(got[2] === 'new,new,fine' && got[3] === 'new,new,fine', `if the script or the style is slow, the new app waits for it (${got[2]}; ${got[3]})`);
ok(got[4] === 'old,new,fine', `if GitHub still hands out the old page, the old app opens once more, whole, and then the new one (${got[4]})`);
fs.rmSync(first, { recursive: true });

// a copy that is being worked on has no stamp
fs.writeFileSync(at('sw.js'), SW.replace(/^const V = '.*?';/m, "const V = 'dev';")); await up();
const c3 = await phone(); p = await open(c3); const dev = await taken(p, 'dev'); fs.appendFileSync(at('workout.js'), '\nwindow.WK = 4;\n'); await p.reload();
ok(dev && await version(p) === 4, 'a copy without a stamp shows every change at the next load');
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + [...new Set(errs)].join(' | ') : ''));
await b.close(); await down(); fs.rmSync(site, { recursive: true });
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
