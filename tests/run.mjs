// Plays a whole Monday at phone size on a clock moved by hand, then checks the log.
// Run: node tests/run.mjs   (serves the app folder itself)
import { createRequire } from 'module';
import http from 'http'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => { let p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (q.url === '/' || q.url.startsWith('/?')) p = path.join(root, 'index.html');
  fs.readFile(p, (e, d) => { if (e) { s.writeHead(404); s.end(); } else { s.writeHead(200, { 'content-type': types[path.extname(p)] || 'text/plain' }); s.end(d); } }); });
await new Promise(r => srv.listen(0, r)); const url = `http://localhost:${srv.address().port}/`;
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const shots = process.env.SHOTS;
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.clock.install({ time: new Date('2026-12-21T09:00:00') });
await p.goto(url); await p.waitForSelector('.title');
ok((await p.textContent('.title')).trim() === 'Push day', 'Monday opens on Push day');
ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'today fits the phone width');
if (shots) await p.screenshot({ path: shots + '/today.png' });
await p.tap('[data-act=start]'); await p.waitForSelector('#dig');
const dig = () => p.textContent('#dig'), name = async () => (await p.textContent('.name')).trim(), lab = () => p.textContent('#lab');
ok(await dig() === '5:00' && await name() === 'Warm-up', 'warm-up counts down from 5:00');
await p.clock.runFor(61500); { const v = await dig(); ok(v === '3:59', 'a minute later it reads 3:59 (' + v + ')'); }
await p.tap('[data-act=pause]'); await p.clock.runFor(30000); ok(await dig() === '3:59' && await lab() === 'PAUSED', 'pause holds the time');
await p.tap('[data-act=pause]'); await p.tap('[data-act=plus]'); await p.clock.runFor(1000); { const v = await dig(); ok(v === '4:13', '+15 s adds 15 seconds (' + v + ')'); }
await p.clock.runFor(254000); ok(await name() === 'Bench press', 'at zero it moves on to Bench press by itself');
ok(await lab() === 'SET 1' && await p.inputValue('#f-r') === '8', 'a set shows its number and its reps');
if (shots) await p.screenshot({ path: shots + '/set.png' });
ok(await p.evaluate(() => document.querySelector('#run').scrollHeight <= innerHeight + 1), 'the set screen fits without scrolling');
for (let i = 0; i < 27; i++) await p.tap('[data-act=inc][data-k=w]');
ok(await p.inputValue('#f-w') === '135', 'weight steps up to 135');
await p.clock.runFor(40000); await p.tap('[data-act=done]');
ok(await lab() === 'REST' && await dig() === '1:30', 'done starts the 1:30 rest');
if (shots) await p.screenshot({ path: shots + '/rest.png' });
await p.clock.runFor(91000); ok(await lab() === 'SET 2' && await p.inputValue('#f-w') === '135', 'set 2 follows the rest and keeps the weight');
// a reload mid-session comes back to the same step, paused
await p.reload(); await p.waitForSelector('#dig');
ok(await lab() === 'PAUSED' && await name() === 'Bench press', 'a reload comes back to the same set, paused');
await p.tap('[data-act=pause]');
// finish the rest of the session: done on every tap-step, wait out every countdown
for (let guard = 0; guard < 80 && await p.isVisible('#dig'); guard++) {
  if ((await p.textContent('[data-act=done]')).trim() === 'Done') { await p.clock.runFor(20000); await p.tap('[data-act=done]'); }
  else if (await name() === 'Plank' && guard % 2) await p.tap('[data-act=skip]');
  else await p.clock.runFor(1000 * 301);
}
ok(!(await p.isVisible('#run')), 'the session ends by itself after the last block');
await p.waitForSelector('.cal');
const log = await p.evaluate(() => JSON.parse(localStorage.getItem('wk-log-v1')));
ok(log.length === 1 && log[0].done && log[0].name === 'Push day' && log[0].date === '2026-12-21', 'one finished Push day is in the log');
const bench = log[0].blocks.find(x => x.name === 'Bench press');
ok(bench.sets.length === 4 && bench.sets.every(s => s.w === 135 && s.r === 8), 'bench press logged 4 sets of 135 × 8');
ok(log[0].blocks.length === 5 && log[0].blocks.every(x => !x.skipped), 'all five blocks are logged as done');
ok(await p.evaluate(() => !localStorage.getItem('wk-run-v1') || localStorage.getItem('wk-run-v1') === 'null'), 'no session is left open');
ok((await p.textContent('.cal .done')).trim() === '21', 'the calendar marks the 21st');
if (shots) await p.screenshot({ path: shots + '/log.png' });
await p.tap('#nav a[data-v=today]'); await p.waitForSelector('.dot.done');
ok((await p.textContent('.rows')).includes('Last: 135 lb × 8'), 'today shows what was lifted last time');
await p.tap('#nav a[data-v=week]'); await p.waitForSelector('.days');
if (shots) await p.screenshot({ path: shots + '/week.png' });
await p.tap('[data-day=wed]'); ok((await p.textContent('.title')).trim() === 'Rest', 'a rest day opens and has no start button');
ok(!(await p.isVisible('[data-act=start]')), 'rest day cannot be started');
await p.tap('[data-act=week]'); await p.tap('[data-day=sat]'); await p.tap('[data-act=start]'); await p.waitForSelector('#dig');
await p.clock.runFor(125500); { const v = await dig(); ok(v === '2:05' && await lab() === 'TIME', 'the stopwatch counts up (' + v + ')'); }
await p.fill('#f-dist', '3.2'); await p.tap('[data-act=end]'); await p.tap('[data-act=end]');
const log2 = await p.evaluate(() => JSON.parse(localStorage.getItem('wk-log-v1')));
ok(log2.length === 1, 'ending early with nothing finished saves nothing');
// left in the background overnight: coming back shows the new day without a reload
await p.tap('#nav a[data-v=today]');
await p.clock.setFixedTime(new Date('2026-12-24T07:00:00'));
await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
ok((await p.textContent('.title')).trim() === 'Pull day', 'coming back on Thursday shows Thursday');

// a second phone, with the offline worker on: quick taps, then no signal at all
const c2 = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const q = await c2.newPage(); q.on('pageerror', e => errs.push('offline page: ' + e.message));
const outside = []; q.on('request', r => { if (!r.url().startsWith(url)) outside.push(r.url()); });
await q.goto(url); await q.waitForSelector('.title');
await q.evaluate(() => navigator.serviceWorker.ready); await q.reload(); await q.waitForSelector('.title');
await q.waitForFunction(() => navigator.serviceWorker.controller);
await q.goto(url + '#week'); await q.tap('[data-day=mon]'); await q.tap('[data-act=start]'); await q.waitForSelector('#dig');
await q.tap('[data-act=skip]'); await q.waitForSelector('#f-w');
const box = await q.locator('[data-act=inc][data-k=w]').boundingBox();
for (let i = 0; i < 6; i++) await q.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
ok(await q.inputValue('#f-w') === '30', 'six quick taps on + count six times (' + await q.inputValue('#f-w') + ')');
await q.waitForFunction(async () => (await fetch('fonts/oxanium.woff2')).ok);
srv.closeAllConnections(); await new Promise(r => srv.close(r)); await c2.setOffline(true);
await q.reload(); await q.waitForSelector('#dig');
ok((await q.textContent('.name')).trim() === 'Bench press', 'with no signal the app opens on the same set');
ok(await q.evaluate(() => document.fonts.load('700 20px Oxanium').then(f => f.length > 0)), 'and in its own type');
ok(outside.length === 0, 'nothing is loaded from any other site' + (outside.length ? ': ' + outside[0] : ''));
ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close();
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
