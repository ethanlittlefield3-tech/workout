// Plays a whole Monday at phone size on a clock moved by hand, then checks the log; then the week, the timer's odd
// corners, and what an older version left behind on the phone.
// Run: node tests/run.mjs   (serves the app folder itself; SHOTS=folder saves pictures, PART=1 to 12 plays one part;
// parts 1 to 5 and 11 play the made-up week in tests/sample.json, 6 to 10 and 12 the plan itself, 8 to 10 and 12 with the private place played too)
import { createRequire } from 'module';
import http from 'http'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright'), Store = require('./store.cjs');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => { let p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (q.url === '/' || q.url.startsWith('/?')) p = path.join(root, 'index.html');
  fs.readFile(p, (e, d) => { if (e) { s.writeHead(404); s.end(); } else { s.writeHead(200, { 'content-type': types[path.extname(p)] || 'text/plain' }); s.end(d); } }); });
await new Promise(r => srv.listen(0, r)); const url = `http://localhost:${srv.address().port}/`;
let fails = 0; const say = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const sample = JSON.parse(fs.readFileSync(path.join(root, 'tests/sample.json'))), real = JSON.parse(fs.readFileSync(path.join(root, 'schedule.json')));
const shots = process.env.SHOTS, errs = [], outside = [], astray = new Set(); let moved = 0;
const b = await chromium.launch();

// A phone, with the app on its Home Screen (`tab`: in a browser). Everything on it is asked for through what a person sees
// or taps; `at` sets its clock, `keep` its storage, `place` is the private place that answers it.
async function phone({ at, keep, plan = sample, w = 390, h = 844, still = false, place, tab } = {}) {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, serviceWorkers: 'block', reducedMotion: still ? 'reduce' : 'no-preference' });
  const p = await c.newPage(); p.setDefaultTimeout(8000);
  p.on('pageerror', e => errs.push(e.message)); p.on('request', r => { if (!r.url().startsWith(url) && !r.url().startsWith('blob:') && !(place && r.url().startsWith(Store.HOST))) outside.push(r.url()); });
  await p.addInitScript(() => { window.frame = requestAnimationFrame.bind(window); }); // (the clock moved by hand has frames of its own, which are not those of the screen)
  // A browser may begin a movement a moment after it was asked to, and a slow machine draws that moment too. So every movement is looked at a thousandth of a second before its start: it has to show the start, never where it ends.
  p.on('console', m => { const [k, x] = m.text().split(': '); if (k === 'moves') { moved++; if (x) astray.add(x); } });
  await p.addInitScript(() => { const go = Element.prototype.animate; Element.prototype.animate = function (...o) { if (!(o[1] && o[1].timeline)) { const x = go.apply(this, o), look = t => { x.currentTime = t; const s = getComputedStyle(this); return s.transform + ' ' + s.opacity; }; x.pause(); console.debug('moves: ' + (look(-1) === look(x.effect.getTiming().delay) ? '' : `${this.id || this.className || this.localName} in ${this.closest('[id]').id}`)); x.cancel(); } return go.apply(this, o); }; });
  if (!tab) await p.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await c.route('**/schedule.json', q => q.fulfill({ json: plan }));
  if (place) await c.route(Store.HOST + '**', async q => { const r = q.request(), x = await place.fetch(r.url(), { method: r.method(), body: r.postData() || undefined }).catch(() => null); // (what it answers is allowed to any page, as Google's servers do)
    await (x ? q.fulfill({ status: x.status, headers: { 'access-control-allow-origin': '*' }, json: await x.json() }) : q.abort('internetdisconnected')).catch(() => {}); });
  if (keep) await p.addInitScript(k => { if (!sessionStorage.kept) { sessionStorage.kept = 1; for (const n in k) localStorage.setItem(n, JSON.stringify(k[n])); } }, keep);
  await p.clock.install({ time: new Date(at) });
  const text = s => p.textContent(s).then(t => t.trim());
  const f = {
    p, c, text, replan: x => { plan = x; },
    open: async () => { await p.goto(url); await f.there(); },
    there: async () => { await p.waitForFunction(() => document.querySelector(document.querySelector('#run').hidden ? '.page.on .title' : '#name')); await p.waitForTimeout(360); }, // (a tap in the first third of a second counts for nothing)
    title: () => text('.page.on .title'), sub: () => text('.page.on .sub'), dig: () => text('#dig'), name: () => text('#name'), set: () => text('#sub'),
    kind: () => p.getAttribute('#run', 'data-kind'), paused: async () => await p.getAttribute('#run', 'data-paused') !== null,
    saved: k => p.evaluate(n => JSON.parse(localStorage.getItem(n)), k),
    // the state changes at the tap, the picture up to a second later: wait for the picture of this step
    drawn: async () => { await p.waitForFunction(() => { const r = JSON.parse(localStorage.getItem('wk-run-v1')); const n = document.querySelector('#name'); if (!r) return document.querySelector('#run').hidden && !document.querySelector('#home').hidden;
      const s = r.steps[r.i]; return n && n.textContent === (s.kind === 'rest' ? s.label || 'Rest' : s.name) && document.querySelector('#who').textContent.includes(','); }); await p.waitForTimeout(360); },
    tap: async s => { await p.tap(s); }, day: async k => { await p.tap(`#strip [data-day=${k}]`); await p.waitForFunction(d => document.querySelector('.page.on')?.dataset.day === d && !document.getAnimations().some(a => a.effect.getComputedTiming().duration < 1000 && a.playState === 'running'), k); },
    bars: k => p.$$eval(`#strip [data-day=${k}] i`, a => a.map(i => i.className).join(' ')),
    block: n => p.$$eval('.page.on .block', (a, n) => [...a.find(x => x.querySelector('.n').textContent === n).querySelectorAll('.bars i')].map(i => i.className).join(' '), n),
    lock: async min => { await p.clock.fastForward(min * 60000); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await f.drawn(); }, // the phone is locked, and opened again
    drop: async min => { await p.evaluate(ms => { const r = JSON.parse(localStorage.getItem('wk-run-v1')); r.s0 -= ms; r.t0 -= ms; if (r.paused) r.paused -= ms; localStorage.setItem('wk-run-v1', JSON.stringify(r)); }, min * 60000); await p.reload(); await f.there(); }, // the phone throws the app out, and it is opened again later
    shot: async n => { if (shots) await p.screenshot({ path: `${shots}/${n}.png` }); },
  };
  f.start = async () => { await p.tap('#start'); await p.waitForSelector('#dig'); await f.drawn(); };
  f.step = async s => { await p.tap(s); await f.drawn(); };
  return f;
}

// The parts have a phone each and are played side by side; what they found is printed in order.
const parts = [];
// ---- a whole Monday ----
parts.push(async ok => {
  const f = await phone({ at: '2026-12-21T09:00:00' }), { p } = f;
  await f.open();
  ok(await f.title() === 'Push day', 'Monday opens on Push day');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the day fits the phone width');
  ok(await f.bars('mon') === 'open open open open open' && await f.bars('fri') === 'next next next next next' && await f.bars('wed') === 'dash', 'the week shows a bar for every block: hollow today, pale to come, a dash for rest');
  await f.shot('today');
  await f.start();
  ok(['5:00', '4:59'].includes(await f.dig()) && await f.name() === 'Warm-up', 'warm-up counts down from 5:00 (' + await f.dig() + ')');
  const t0 = await p.evaluate(() => Date.now() - JSON.parse(localStorage.getItem('wk-run-v1')).s0); await p.clock.runFor(61500 - t0); { const v = await f.dig(); ok(v === '3:59' || v === '3:58', 'a minute later it reads 3:59 (' + v + ')'); }
  await f.tap('#pause'); const held = await f.dig(); await p.clock.runFor(30000); ok(await f.dig() === held && await f.paused(), 'pause holds the time');
  const secs = t => t.split(':').reduce((a, x) => a * 60 + +x, 0);
  await f.tap('#pause'); await f.tap('#plus'); { const v = secs(await f.dig()) - secs(held); ok(v === 15 || v === 14, '+15 s adds 15 seconds (' + v + ')'); }
  await p.clock.runFor(260000); await f.drawn(); ok(await f.name() === 'Bench press', 'at zero it moves on to Bench press by itself');
  ok(await f.set() === 'Set 1 of 4' && await p.inputValue('#f-r') === '8', 'a set shows its number and its reps');
  await f.shot('set');
  for (let i = 0; i < 27; i++) await p.tap('[data-act=inc][data-k=w]');
  ok(await p.inputValue('#f-w') === '135' && await f.text('#base .n[data-n=w]') === '135', 'weight steps up to 135');
  await p.clock.runFor(40000); await f.step('#main');
  ok(await f.kind() === 'rest' && ['1:30', '1:29', '1:28'].includes(await f.dig()), 'done starts the 1:30 rest (' + await f.dig() + ')');
  await f.shot('rest');
  await p.clock.runFor(91000); await f.drawn(); ok(await f.set() === 'Set 2 of 4' && await p.inputValue('#f-w') === '135', 'set 2 follows the rest and keeps the weight');
  await p.reload(); await p.waitForSelector('#dig');
  ok(await f.paused() && await f.name() === 'Bench press' && await f.set() === 'Set 2 of 4', 'a reload comes back to the same set, paused');
  await f.tap('#pause');
  // the rest of the session: Done on every set, wait out every countdown
  for (let i = 0; i < 80 && await p.isVisible('#run'); i++) {
    if (await p.$('#fields, #f-r')) { await p.clock.runFor(20000); await p.tap('#main'); } else await p.clock.runFor(301000);
    await f.drawn();
  }
  ok(!(await p.isVisible('#run')) && await f.title() === 'Push day', 'the session ends by itself after the last block and goes back to the day');
  const log = await f.saved('wk-log-v1');
  ok(log.length === 1 && log[0].done && log[0].name === 'Push day' && log[0].date === '2026-12-21' && log[0].day === 'mon', 'one finished Push day is in the log');
  const bench = log[0].blocks.find(x => x.name === 'Bench press');
  ok(bench.sets.length === 4 && bench.sets.every(s => s.w === 135 && s.r === 8), 'bench press logged 4 sets of 135 × 8');
  ok(log[0].blocks.length === 5 && log[0].blocks.every(x => !x.skipped && x.secs > 0), 'all five blocks are logged as done, with their time');
  ok(await f.saved('wk-run-v1') === null, 'no session is left open');
  ok(await f.bars('mon') === 'done done done done done' && (await f.sub()).startsWith('Done, ') && await f.text('#start') === 'Start again', 'the day is drawn as done and can be done again');
  ok((await f.text('.page.on .blocks')).includes('Last time 135 lb × 8'), 'the day shows what was lifted last time');
  await f.tap('[data-act=log]'); await p.waitForSelector('.cal .did');
  ok(await f.text('.cal .did') === '21' && await f.text('#log .title') === 'December' && (await f.text('.session')).includes('bench press 135 lb'), 'the log marks the 21st and lists the session');
  await p.waitForTimeout(500); await f.shot('log');
  await f.tap('[data-act=week]'); await p.waitForFunction(() => document.querySelector('#log').hidden);
  await f.day('wed'); ok(await f.title() === 'Rest day' && (await f.sub()).startsWith('Thursday: Pull day') && !(await p.isVisible('#start')), 'a rest day says what comes after it and cannot be started');
  await f.day('sat'); await f.start();
  await p.clock.runFor(125500); { const v = await f.dig(); ok(/^2:0[5-9]$/.test(v), 'the stopwatch counts up (' + v + ')'); }
  await p.fill('#f-dist', '3.2'); ok(await f.text('#base .n[data-n=dist]') === '3.2', 'a distance can be typed');
  await f.tap('#end'); ok(await f.text('#end') === 'End now?' && await p.isVisible('#run'), 'End asks once more'); await p.clock.runFor(3100); ok(await f.text('#end') === 'End', 'and takes it back after three seconds');
  await f.tap('#end'); await f.tap('#end'); await f.drawn();
  ok((await f.saved('wk-log-v1')).length === 1, 'ending early with nothing finished saves nothing');
  // a session ended half way
  await f.start(); await p.clock.runFor(1800000); await p.fill('#f-dist', '2,6'); await f.step('#main');
  { const l = await f.saved('wk-log-v1'); ok(l.length === 2 && l[0].name === 'Long walk' && l[0].day === 'sat' && l[0].date === '2026-12-21' && l[0].blocks[0].distance === 2.6, 'another day\'s session is logged on the day it was done, with its distance'); }
  ok(await f.bars('sat') === 'done', 'and its own column in the week is filled');
  await f.day('tue'); await f.start(); await f.step('#main'); await f.tap('#end'); await f.tap('#end'); await f.drawn();
  { const l = await f.saved('wk-log-v1'); ok(l.length === 3 && !l[0].done && l[0].blocks.map(x => x.skipped).join() === 'false,true,true', 'a session ended early keeps what was done'); }
  ok(await f.bars('tue') === 'done next next', 'and only that is filled in');
  // left in the background overnight: coming back shows the new day without a reload
  await p.clock.setFixedTime(new Date('2026-12-24T07:00:00')); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  ok(await f.title() === 'Pull day' && await f.bars('tue') === 'done miss miss', 'coming back on Thursday shows Thursday, and what was missed since');
  await f.c.close();
});

// ---- taps in a hurry, Back, Skip, and a clock that ran out while the phone was locked ----
parts.push(async ok => {
  const f = await phone({ at: '2026-12-24T09:00:00', h: 548, w: 375 }), { p } = f;
  await f.open(); const k = await p.locator('#start').boundingBox(), press = () => p.touchscreen.tap(k.x + k.width / 2, k.y + k.height / 2);
  await press(); for (let i = 0; i < 4; i++) { await p.waitForTimeout(90); await press(); } await f.drawn();
  ok(await f.name() === 'Warm-up' && (await f.saved('wk-run-v1')).i === 0, 'tapping Start in a hurry starts the session and does not finish its first block');
  await f.step('#skip'); ok(await f.name() === 'Pull-ups', 'Skip goes on to the next block');
  for (let i = 0; i < 4; i++) await f.step('#main');
  const third = await f.set(); await f.step('#prev'); await f.step('#prev'); ok(third === 'Set 3 of 4' && await f.set() === 'Set 2 of 4', 'Back returns to the rest before a set, and to the set before that');
  for (let i = 0; i < 3; i++) await f.step('#main');
  await press(); await press(); await f.drawn(); ok(await f.set() === 'Set 4 of 4', 'a second tap too soon after a step has changed does nothing');
  await f.step('#main'); ok(await f.name() === 'Barbell row', 'after the last set comes the next block');
  await f.step('#prev'); await p.evaluate(() => { document.querySelector('#main').click(); document.querySelector('#pause').click(); }); await p.waitForTimeout(500);
  ok(await f.name() === 'Barbell row' && await f.paused(), 'Pause while the ink is still rising over a finished set shows the next step');
  await f.tap('#pause'); await p.waitForTimeout(400); const plus = await p.locator('[data-act=inc][data-k=w]').boundingBox();
  await p.touchscreen.tap(k.x + k.width / 2, k.y + k.height / 2); await p.waitForTimeout(60); await p.touchscreen.tap(plus.x + 40, plus.y + 20); await f.drawn();
  ok((await f.saved('wk-run-v1')).cur.w === undefined && (await f.saved('wk-run-v1')).res.at(-1).w === 0, 'a tap on + that comes after Done changes neither this set nor the next step');
  await f.step('#prev');
  const box = await p.locator('[data-act=inc][data-k=w]').boundingBox();
  for (let i = 0; i < 6; i++) await p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  ok(await p.inputValue('#f-w') === '30', 'six quick taps on + count six times (' + await p.inputValue('#f-w') + ')');
  ok(await p.evaluate(() => { const i = document.querySelector('#base .in'), m = i.querySelector('.mid'); return i.scrollHeight <= i.clientHeight + 1 && [...m.children].reduce((a, e) => a + e.offsetHeight, 0) <= m.clientHeight + 1; }), 'the set screen fits a small phone in Safari');
  await f.step('#main'); await p.clock.setFixedTime(new Date('2026-12-24T10:30:00')); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await f.drawn();
  ok(await f.name() === 'Barbell row' && await f.set() === 'Set 2 of 3', 'a rest that ran out while the phone was locked is over when it is opened again');
  await f.tap('#end'); await f.tap('#end'); await f.drawn(); await p.waitForTimeout(400);
  ok(await f.block('Pull-ups') === 'done done done done' && await f.block('Barbell row') === 'done open open' && await f.bars('thu') === 'open done done open open', 'of an exercise that was half done, half the bars are filled');
  const g = await p.locator('[data-act=log]').boundingBox(), twice = async () => { for (let i = 0; i < 2; i++) { await p.touchscreen.tap(g.x + g.width / 2, g.y + g.height / 2); await p.waitForTimeout(120); } };
  await p.evaluate(() => { window.sent = 0; navigator.canShare = () => { window.sent++; return false; }; }); await twice(); await p.waitForTimeout(500);
  ok(await p.isVisible('#log .cal') && !(await p.evaluate(() => window.sent)), 'a double tap on Log opens the log and sends nothing');
  await twice(); await p.waitForTimeout(500); ok(await p.isVisible('#strip') && !(await p.isVisible('#log')), 'the same spot leads back to the week');
  await f.c.close();
});

// ---- the phone locked in the middle, or the app thrown out by the phone: the time goes on ----
parts.push(async ok => {
  const f = await phone({ at: '2026-12-26T09:00:00' }), { p } = f, last = async () => (await f.saved('wk-log-v1'))[0], end = async () => { await f.tap('#end'); await f.tap('#end'); await f.drawn(); };
  await f.open(); await f.start(); await f.drop(45); ok(/^45:0\d$/.test(await f.dig()) && await f.paused(), 'a stopwatch keeps its time when the phone throws the app out (' + await f.dig() + ')');
  await f.tap('#pause'); await f.step('#main'); { const e = await last(); ok(Math.abs(e.blocks[0].secs - 2700) < 15 && e.mins === 45, `and it is logged with it (${e.blocks[0].secs} s, ${e.mins} min)`); }
  await f.start(); await f.drop(300); ok(/^0:0\d$/.test(await f.dig()) && await f.paused(), 'one that was forgotten for five hours starts over'); await end();
  await f.day('fri'); await f.start(); await f.drop(2); ok(/^(3:00|2:5\d)$/.test(await f.dig()) && await f.paused(), 'a block in the middle comes back with the time it has left (' + await f.dig() + ')');
  await f.tap('#pause'); await f.drop(10); ok(await f.name() === 'Squat' && await f.paused(), 'one whose time ran out meanwhile is over');
  await end(); ok((await last()).blocks[0].secs === 300, 'and logged with its own five minutes');
  await f.start(); await f.lock(25); ok(await f.name() === 'Squat', 'the same when the phone was only locked'); await end(); ok((await last()).blocks[0].secs === 300, 'with its own five minutes too');
  await f.start(); for (let i = 0; i < 60 && await f.name() !== 'Stretch'; i++) await f.step(await f.kind() === 'rest' ? '#main' : '#skip');
  await f.lock(180); { const e = await last(); ok(e.done && e.blocks.at(-1).secs === 300 && e.mins <= 6, `a last block that ends behind a locked screen ends the session then, not three hours later (${e.mins} min)`); }
  // forgotten overnight: the night is not in its minutes, however he comes back and however often
  const id = async () => (await f.saved('wk-run-v1')).t0, that = async id => (await f.saved('wk-log-v1')).find(e => e.id === id), over = async () => { const t = await id(); await end(); return that(t); };
  await f.start(); for (let i = 0; i < 60 && await f.name() !== 'Stretch'; i++) await f.step(await f.kind() === 'rest' ? '#main' : '#skip');
  { const t = await id(); await f.drop(720); await f.drawn(); const e = await that(t - 720 * 60000) || await over() || { blocks: [{}] }; ok(e.done && e.blocks.at(-1).secs === 300 && e.mins <= 6, `a last block is over too when the phone threw the app out, and it is opened the next morning (${e.done ? 'done' : 'ended early'}, ${e.mins} min)`); }
  const squat = async () => { await f.start(); await p.clock.runFor(301000); await f.drawn(); };
  await squat(); await f.drop(720); { const t = await f.text('#sess'), e = await over(); ok(/^5:\d\d$/.test(t) && !e.done && e.mins <= 6 && e.blocks[0].secs === 300, `a session forgotten at a set, and ended the next morning, has only the time that was trained (${e.mins} min, and ${t} on the screen)`); }
  await squat(); await f.lock(720); { const e = await over(); ok(e.mins <= 6, `the same when the phone was only locked (${e.mins} min)`); }
  await squat(); await f.tap('#pause'); await f.drop(600); await f.drop(600); await f.tap('#pause'); await f.step('#main'); await p.clock.runFor(120000); await f.drawn(); { const e = await over(); ok(e.mins >= 6 && e.mins <= 9 && e.blocks[1].secs < 60, `and when it was on Pause, and looked at once in between (${e.mins} min, the set ${e.blocks[1].secs} s)`); }
  await f.c.close();
  // a session of Saturday's that ends after midnight on Sunday: that week is over
  { const g = await phone({ at: '2026-12-27T23:50:00' }); await g.open(); await g.day('sat'); await g.start(); await g.lock(30); await g.step('#main'); await g.p.waitForTimeout(300); const e = (await g.saved('wk-log-v1'))[0], day = await g.p.evaluate(() => document.querySelector('.page.on').dataset.day);
    ok(e.date === '2026-12-27' && e.day === 'sat' && day === 'mon' && await g.bars('sat') === 'next', `a session that ends after midnight on Sunday leads to today, not to the same day of the new week (${day}, ${await g.title()})`); await g.c.close(); }
});

// ---- what an older version left on the phone ----
parts.push(async ok => {
  const old = { b: 1, name: 'Barbell row', fields: ['weight', 'reps'] };
  const keep = {
    'wk-log-v1': [{ id: 1797900000000, date: '2026-12-22', day: 'tue', name: 'Easy run', start: '2026-12-22T09:00:00.000Z', mins: 34, done: true, blocks: [{ name: 'Warm-up walk', secs: 180, skipped: false }, { name: 'Easy run', secs: 1560, skipped: false, distance: 2.6 }, { name: 'Stretch', secs: 0, skipped: true }] },
      { id: 1797800000000, date: '2026-12-17', name: 'Pull day', start: '2026-12-17T09:00:00.000Z', mins: 41, done: false, blocks: [{ name: 'Barbell row', secs: 120, skipped: false, sets: [{ w: 95, r: 10 }, { w: 100, r: 8 }] }] }],
    'wk-run-v1': { date: '2026-12-24', day: 'thu', name: 'Pull day', blocks: ['Warm-up', 'Barbell row'], i: 1, t0: 1798102800000, s0: 1798103100000, paused: 0, extra: 0, res: [{ took: 300, skip: false }], cur: { w: 95, r: 10 },
      steps: [{ b: 0, name: 'Warm-up', fields: [], kind: 'work', secs: 300 }, { ...old, kind: 'work', secs: null, set: 1, reps: 10, sub: 'Set 1 of 2 · 10 reps' }, { b: 1, name: 'Barbell row', fields: [], kind: 'rest', secs: 60 }, { ...old, kind: 'work', secs: null, set: 2, reps: 10, sub: 'Set 2 of 2 · 10 reps' }] },
  };
  const f = await phone({ at: '2026-12-24T09:10:00', keep }), { p } = f;
  await f.open();
  ok(await f.name() === 'Barbell row' && await f.set() === 'Set 1 of 2, 10 reps' && await f.paused() && await p.inputValue('#f-w') === '95', 'a session left open by the first version opens where it was, paused');
  ok(await f.text('#last') === 'Last time 95 lb × 10', 'with what was lifted last time, set by set');
  await f.tap('#pause'); await f.step('#main'); await f.step('#main'); await p.tap('[data-act=inc][data-k=w]'); await f.step('#main');
  const l = await f.saved('wk-log-v1');
  ok(l.length === 3 && JSON.stringify(l.slice(1)) === JSON.stringify(keep['wk-log-v1']), 'finishing it adds one session and leaves the old ones as they were');
  ok(JSON.stringify(Object.keys(l[0])) === '["id","date","day","name","start","mins","done","blocks"]' && JSON.stringify(l[0].blocks[1].sets) === '[{"w":95,"r":10},{"w":100,"r":10}]', 'the new one has the same shape');
  await f.tap('[data-act=log]'); await p.waitForSelector('.session');
  ok(await p.$$eval('.session', a => a.length) === 3 && (await f.text('.sessions')).includes('34 min, 2.6 mi, 1 skipped') && (await f.text('.sessions')).includes('ended early'), 'the log lists old and new');
  await f.c.close();
});

// ---- a week like the one that is coming: many blocks, long names, a circuit with seconds and reps ----
parts.push(async ok => {
  const set = (name, sets) => ({ type: 'sets', name, sets, reps: 10, rest: 75, log: ['weight', 'reps'], restAfter: 60 });
  const plan = { version: 1, name: 'Week 1 of 12', unit: 'lb', days: { thu: { name: 'Upper body and core', blocks: [{ type: 'timed', name: 'Warm-up walk and leg swings', seconds: 300 }, { type: 'circuit', name: 'Core', rounds: 2, rest: 30, restAfter: 60, items: [{ name: 'Hanging knee raise', reps: 10 }, { name: 'Side plank, right', seconds: 30 }] },
    set('Dumbbell shoulder press', 3), set('Pull-ups, best set', 1), set('A', 2), set('B', 2), set('C', 2), set('D', 2), { type: 'sets', name: 'E', sets: 2, reps: 12, rest: 75, log: ['weight'] }, { type: 'timed', name: 'Run', seconds: 1200, log: ['distance'] }] } } };
  const f = await phone({ at: '2026-12-24T09:00:00', h: 664, still: true, plan }), { p } = f;
  await f.open(); const wide = () => p.evaluate(() => [...document.querySelectorAll('main:not([hidden]) :is(h1,h2,p,b,span,button)')].filter(e => !e.closest('.page:not(.on)') && !e.closest('.flip') && e.getBoundingClientRect().right > innerWidth + 1).length);
  ok((await f.bars('thu')).split(' ').length === 10 && await f.text('#strip .now .sh') === 'Upper' && await wide() === 0, 'ten blocks and long names fit');
  ok(await f.text('.page.on .plan') === 'Week 1 of 12', 'the day says which schedule it is from');
  await f.start(); await f.step('#skip'); ok(await f.name() === 'Hanging knee raise' && await f.text('.reps b') === '10' && await f.set() === 'Core, round 1 of 2', 'a move counted in reps shows the reps');
  await f.step('#main'); ok(await f.name() === 'Side plank, right' && ['0:30', '0:29'].includes(await f.dig()), 'the next one, in seconds, counts down');
  await f.step('#main'); ok(await f.kind() === 'rest' && await f.text('#sub') === 'Next: Hanging knee raise' && await f.text('#last') === 'Core, round 2 of 2', 'a rest says what comes next');
  for (let i = 0; i < 60 && await f.name() !== 'E'; i++) await f.step(await f.kind() === 'rest' ? '#main' : '#skip');
  ok(await f.set() === 'Set 1 of 2, 12 reps', 'a set that asks only for the weight says how many reps');
  for (let i = 0; i < 60 && await f.name() !== 'Run'; i++) await f.step(await f.kind() === 'rest' ? '#main' : '#skip');
  await p.fill('#f-dist', '3.1'); await p.clock.runFor(1201000); await f.drawn(); const l = await f.saved('wk-log-v1');
  ok(l.length === 1 && l[0].blocks[9].distance === 3.1 && l[0].blocks[1].secs >= 0 && !l[0].blocks[1].skipped && l[0].blocks[2].skipped, 'a timed run with a distance ends by itself and keeps the distance; with less motion everything still works');
  await f.c.close();
});

// ---- the plan: the week by the date, other ways to do an exercise, best sets ----
parts.push(async ok => {
  let f = await phone({ at: '2026-12-20T09:00:00', plan: real }), { p } = f; const slid = () => p.waitForTimeout(500);
  await f.open();
  ok(await f.title() === 'Legs and jumps' && (await f.text('.page.on .plan')).includes('Week 1 of 12, from Monday, December 28'), 'before the plan starts, its first workout is up, with the day it starts');
  ok(!(await p.textContent('#strip')).includes('Today') && await f.bars('tue') === Array(8).fill('next').join(' '), 'and nothing of it is due or missed yet');
  await f.c.close();

  // the days right before the start have workouts of their own
  const lead = real.before.days, bar = (d, c) => Array(d.blocks.length).fill(c).join(' ');
  f = await phone({ at: '2026-12-24T15:00:00', plan: real }); p = f.p; await f.open(); await f.shot('before');
  ok(await f.title() === lead.thu.name && (await f.sub()).includes(`about ${lead.thu.min} min`) && await f.text('.page.on .plan') === 'Week 1 of 12 starts Monday, December 28', 'in the days right before the start, today has a workout of its own, and the page says when week 1 starts');
  ok(await f.bars('thu') === bar(lead.thu, 'open') && await f.bars('sun') === bar(lead.sun, 'next') && await f.bars('mon') === 'dash', 'today is open, the days up to the start are to come, the days before it are nothing');
  await f.day('tue'); ok(await f.title() === 'Rest day' && (await f.sub()).startsWith('Today: ' + lead.thu.name) && await p.isHidden('#start'), 'a day with nothing planned says what is next and starts nothing');
  await f.tap('[data-act=info]'); await slid(); ok(await f.text('#info .title') === 'Week 1 of 12' && (await f.text('#wk .sub')).startsWith('Dec 28 to Jan 3') && await p.isDisabled('#earlier') && await p.locator('.wk i.miss, .wk i.open').count() === 0, 'the info page still opens on week 1 of 12, with none of it due');
  await p.tap('#k-info [data-act=week]'); await slid(); await f.day('thu'); await f.start();
  for (let i = 0; i < 60 && await p.isVisible('#run'); i++) await f.step('#main');
  { const l = await f.saved('wk-log-v1'); ok(l.length === 1 && l[0].done && l[0].name === lead.thu.name && l[0].date === '2026-12-24' && l[0].blocks.find(b => b.name === 'Push-ups').sets.length === 3, 'it runs to the end and is in the log, with its push-ups'); }
  ok(await f.bars('thu') === bar(lead.thu, 'done'), 'and the week shows it was done');
  const kept = await f.saved('wk-log-v1'); await f.c.close();
  { const { before, ...older } = real; f = await phone({ at: '2026-12-24T15:00:00', plan: real, keep: { 'wk-sched': older } }); p = f.p; await f.open(); await p.waitForFunction(() => 'before' in JSON.parse(localStorage.getItem('wk-sched'))); await slid(); }
  ok(await f.title() === lead.thu.name && await p.isVisible('#start'), 'a phone that still had the schedule without them goes to today when they arrive');
  await f.c.close();
  f = await phone({ at: '2026-12-26T09:00:00', plan: real, keep: { 'wk-log-v1': kept } }); p = f.p; await f.open(); await f.shot('before-saturday');
  ok(await f.title() === lead.sat.name && await f.bars('thu') === bar(lead.thu, 'done') && await f.bars('fri') === bar(lead.fri, 'miss'), 'on Saturday the days before it are done or missed like any other');
  await f.c.close();
  f = await phone({ at: '2026-12-28T06:00:00', plan: real, keep: { 'wk-log-v1': kept } }); p = f.p; await f.open();
  ok(await f.title() === 'Rest day' && (await f.sub()).startsWith('Tomorrow: Legs and jumps') && await f.text('.page.on .plan') === 'Week 1 of 12' && await f.bars('thu') === bar(real.weeks[0].days.thu, 'next'), 'on December 28 week 1 is there by itself, and what was done before it does not count for it');
  await f.c.close();

  const wed = real.weeks[9].days.wed; f = await phone({ at: '2027-03-03T06:00:00', plan: real }); p = f.p; await f.open();
  ok(await f.title() === wed.name && (await f.sub()).includes(`about ${wed.min} min`) && await f.text('.page.on .plan') === 'Week 10 of 12', 'in March the tenth week is there by itself, with its own minutes');
  await f.day('sun'); ok(await f.title() === 'Rest day' && (await f.sub()).startsWith('Monday: ' + real.weeks[10].days.mon.name), 'on Sunday the day to come is next week\'s Monday');
  await f.c.close();

  f = await phone({ at: '2027-03-23T09:00:00', plan: real }); p = f.p; await f.open();
  ok(await p.isHidden('#start') && (await f.sub()).startsWith('The 12 weeks are done'), 'after the race the plan says it is done'); await f.shot('after');
  await f.c.close();

  f = await phone({ at: '2026-12-29T06:00:00', plan: real }); p = f.p; await f.open(); await f.shot('legs');
  const names = await p.$$eval('.page.on .block', a => a.filter(x => !x.querySelector('.swap')).map(x => x.querySelector('.n').textContent));
  ok(names.join() === 'Stretch', 'every exercise of the day has the icon, but the closing stretch (' + names + ')');
  const hit = await p.locator('.page.on .swap').first().boundingBox(); ok(hit.width >= 44 && hit.height >= 44, 'and it is big enough for a thumb');
  await f.tap('.page.on .block:nth-child(2) .swap'); await slid(); await f.shot('other-ways');
  ok((await f.text('#alt')).startsWith('Box jumpsNo boxSquat jumps') && await p.isVisible('#k-alt'), 'the icon on Box jumps shows what to do with no box');
  ok(await p.evaluate(() => { const s = document.querySelector('.slip'); return s.getBoundingClientRect().bottom <= document.querySelector('#keys').getBoundingClientRect().top + 1 && s.scrollHeight <= s.clientHeight + 1; }), 'all of it is in sight, above the key');
  await p.tap('#k-alt button'); await slid(); ok(await p.isHidden('#alt') && await p.isVisible('#start'), 'Close puts it away');
  await f.tap('.page.on .block:nth-child(7) .swap'); await slid(); ok(['Side plank', 'Dead bug'].join() === (await p.$$eval('#alt h2', a => a.map(x => x.textContent))).join(), 'a circuit shows each of its exercises once, left and right together');
  await p.tap('.veil', { position: { x: 60, y: 30 } }); await slid(); ok(await p.isHidden('#alt'), 'a tap beside it puts it away');
  await f.tap('.page.on .block:nth-child(2) .swap'); await slid(); { const y = (await p.locator('.slip').boundingBox()).y + 20, d = await f.c.newCDPSession(p), ev = (type, y) => d.send('Input.dispatchTouchEvent', { type, touchPoints: y ? [{ x: 100, y }] : [] }); await ev('touchStart', y); for (let i = 1; i < 9; i++) await ev('touchMove', y + i * 15); await ev('touchEnd'); } await slid();
  ok(await p.isHidden('#alt'), 'so does pulling it down');
  await f.start(); await p.tap('#base .swap'); await slid(); await f.shot('other-ways-session');
  ok(await p.isVisible('#k-alt') && (await f.text('#alt')).startsWith('Warm-up'), 'the icon is there during the workout too');
  await p.clock.runFor(301000); await p.waitForTimeout(700); ok(await p.isVisible('#k-alt') && (await f.saved('wk-run-v1')).i === 1, 'the clock goes on behind it, and its key stays');
  await p.tap('#k-alt button'); await f.drawn(); ok(await f.name() === 'Box jumps' && await p.isVisible('#k-run'), 'and the workout is where the clock is');
  await f.c.close();

  // best sets: Thursday tests them, and the sets after them go by what was done
  f = await phone({ at: '2026-12-31T06:00:00', plan: real }); p = f.p; await f.open();
  ok(await f.text('.page.on .block:nth-child(2) .d') === 'All you can', 'the test asks for all you can');
  await f.start(); await f.step('#skip'); await f.shot('best-set');
  ok(await f.name() === 'Pull-ups, best set' && await p.inputValue('#f-r') === '', 'with no best set yet it starts from an empty number');
  await p.fill('#f-r', '12'); await f.step('#main');
  const after = (await f.saved('wk-run-v1')).steps.filter(x => x.name === 'Pull-ups' && x.kind === 'work').map(x => x.reps), share = real.weeks[0].days.thu.blocks.find(x => x.name === 'Pull-ups').share;
  ok(after.length && after.every(r => r === Math.round(12 * share)), 'after a best set of 12, the pull-ups later that day are ' + after);
  await p.tap('#end'); await p.tap('#end'); await f.drawn(); const log = await f.saved('wk-log-v1'); ok(log[0].blocks[1].sets[0].r === 12, 'the best set is in the log');
  await f.c.close();
  const next = real.weeks[1].days, k = Object.keys(next).find(k => (next[k].blocks || []).some(x => x.name === 'Pull-ups')), n = next[k].blocks.findIndex(x => x.name === 'Pull-ups'), x = next[k].blocks[n];
  f = await phone({ at: '2027-01-04T06:00:00', plan: real, keep: { 'wk-log-v1': log } }); await f.open(); await f.day(k);
  ok(await f.text(`.page.on .block:nth-child(${n + 1}) .d`) === `${x.sets} × ${Math.round(12 * x.share)}`, 'and next week\'s pull-ups go by it');
  await f.c.close();
});

// ---- the plan: the stretch on a rest day, the info page, small phones ----
parts.push(async ok => {
  let f = await phone({ at: '2027-01-17T09:00:00', plan: real }), { p } = f; const slid = () => p.waitForTimeout(600);
  const mine = { id: 1, date: '2027-01-16', day: 'sat', name: 'Long run', start: '7:00 AM', mins: 62, done: true, blocks: real.weeks[2].days.sat.blocks.map(b => ({ name: b.name, secs: 600, ...(b.miles ? { distance: 5 } : {}) })) };
  await p.addInitScript(l => { if (!localStorage.getItem('wk-log-v1')) localStorage.setItem('wk-log-v1', JSON.stringify([l])); }, mine);
  await f.open(); await f.shot('sunday');
  ok(await f.title() === 'Rest day' && (await f.text('.page.on')).includes('Easy stretch') && (await f.text('.page.on')).includes('If you want it') && await p.textContent('#start') === 'Start the stretch', 'Sunday is a rest day with a stretch to follow, if wanted');
  ok(await f.bars('sun') === 'dash', 'and it stays a dash in the week: nothing is owed');
  await f.start(); ok(await f.name() === real.restDay.blocks[0].name && ['0:30', '0:29'].includes(await f.dig()), 'the stretch is led by the timer');
  for (let i = 0; i < 40 && await p.isVisible('#run'); i++) await f.step(await f.kind() === 'rest' ? '#main' : '#main');
  const l = await f.saved('wk-log-v1'); ok(l[0].name === 'Easy stretch' && l[0].day === 'sun' && l[0].done && l.length === 2, 'it goes in the log under its own name');
  ok(await f.bars('sun') === 'done' && (await f.text('.page.on')).includes('Done,'), 'and the week shows it was done');

  await f.tap('[data-act=info]'); await slid(); await f.shot('info');
  ok(await f.text('#info .title') === 'Week 3 of 12' && await p.locator('.wk').count() === 12, 'the info page opens on this week, with a bar for each of the twelve');
  ok(await p.$$eval('.wk i', a => a.slice(0, 4).map(i => i.className).join()) === 'miss,miss,done,next', 'the week whose long run is in the log is solid');
  ok(await p.locator('#info input').first().inputValue() === '' && (await f.text('#wk')).includes('Fill in your numbers'), 'it asks for the numbers it needs, and knows none');
  for (const [k, v] of [['lb', '160'], ['ft', '5'], ['in', '9'], ['age', '30']]) await p.fill(`[data-body=${k}]`, v);
  ok(!await p.locator('.kcal').count(), 'no number is made up while one is missing');
  await p.tap('[data-v=male]'); await slid(); await f.shot('food');
  const P = createRequire(import.meta.url)('../plan.js'), eat = w => P.food({ sex: 'male', age: 30, inches: 69, lb: 160, day: 'sitting' }, real.weeks[w].days), kcal = () => f.text('.kcal b').then(t => +t.replace(',', ''));
  ok(await kcal() === eat(2).day && (await f.text('#wk')).includes(eat(2).week.toLocaleString('en-US')), `then the calories for the week are there (${await kcal()} a day)`);
  await p.tap('[data-v=feet]'); ok(await kcal() > eat(2).day, 'more for a day on the feet'); await p.tap('[data-v=sitting]');
  await p.evaluate(() => { document.querySelector('#info').scrollTop = 0; }); await p.tap('.wk:nth-child(10)'); await slid();
  ok(await f.text('#info .title') === 'Week 10 of 12' && await kcal() === eat(9).day && (await f.text('#wk')).includes('Long run, 10 miles'), 'a tap on week 10 shows its days, its ten miles and its food');
  await p.tap('#later'); await p.tap('#later'); await slid(); ok(await f.text('#info .title') === 'Week 12 of 12' && await p.isDisabled('#later') && (await f.text('#wk')).includes('Half marathon'), 'Later ends at race week');
  ok(await p.evaluate(t => t.every(x => document.querySelector('#info').textContent.includes(x)), real.info.flatMap(x => x.lines)), 'what is good to know is all there');
  await p.tap('#k-info [data-act=week]'); await slid(); ok(await p.isHidden('#info') && await p.isVisible('#home'), 'Week goes back to the week');
  await p.reload(); await f.there(); await f.tap('[data-act=info]'); await slid(); ok(await p.locator('[data-body=lb]').inputValue() === '160' && await kcal() === eat(2).day, 'the numbers are kept on the phone');
  await p.tap('#k-info [data-act=week]'); await slid();
  await p.evaluate(() => { navigator.clipboard.writeText = t => { window.sent = t; return Promise.resolve(); }; }); await f.tap('[data-act=log]'); await slid(); await p.tap('[data-act=copy]'); await p.waitForFunction(() => window.sent);
  const sent = await p.evaluate(() => window.sent); ok(sent.includes('Easy stretch') && !/160|body|"lb":|calor/i.test(sent), 'and are never in the log that is sent');
  await f.c.close();

  for (const [w, h] of [[320, 568], [375, 667], [440, 956]]) { // every day of four weeks, the info page and each other way
    const wide = [], check = async what => { const x = await p.evaluate(() => { const bad = [...document.querySelectorAll('.page.on *, #info *, #alt *, .face *')].find(e => !e.closest('[hidden]') && e.getClientRects().length && !e.matches('.swap, .swap *') && !e.closest('.ink, #ink') && (e.getBoundingClientRect().right > innerWidth + 1 || e.getBoundingClientRect().left < -1)); return bad ? bad.className + ' ' + bad.textContent.slice(0, 40) : document.documentElement.scrollWidth > innerWidth ? 'page' : ''; }); if (x) wide.push(what + ': ' + x); };
    for (const at of ['2026-12-24T15:00:00', '2026-12-31T06:00:00', '2027-02-03T06:00:00', '2027-03-18T06:00:00']) {
      f = await phone({ at, plan: real, w, h, still: true }); p = f.p; await f.open();
      for (const k of ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) { await f.day(k); await p.waitForTimeout(60); await check(k); }
      await f.tap('[data-act=info]'); await p.waitForTimeout(360); await check('info'); await p.tap('#k-info [data-act=week]'); await p.waitForTimeout(360);
      await f.day('thu'); await f.start(); await f.step('#skip'); await check('session'); if (w === 320 && at < '2026-12-28') await f.shot('small');
      await f.c.close();
    }
    ok(!wide.length, `${w} wide: every day, the info page and a workout fit` + (wide.length ? ' (' + wide.join('; ') + ')' : ''));
  }
});

// ---- the widget, and the private place where it meets the app (tests/store.cjs) ----
const week = real.weeks[0].days, bar = (k, s) => week[k].blocks.map(() => s).join(' '), all = k => 'done ' + '1'.repeat(week[k].blocks.length);
const did = (date, day, more) => ({ id: Date.parse(date + 'T07:00:00'), date, day, name: week[day].name, start: new Date(date + 'T07:00:00').toISOString(), mins: 40, done: true, blocks: week[day].blocks.map(b => ({ name: b.name, secs: 300, skipped: false })), ...more });
const early = (e, n) => ({ ...e, done: false, mins: 3, blocks: e.blocks.map((b, i) => (i < n ? b : { ...b, secs: 0, skipped: true })) }); // the same, ended after n blocks
const put = async (place, e) => { await Store.write(place, '/log/' + e.id, { entry: { stringValue: JSON.stringify(e) } }); await Store.write(place, '', { has: { mapValue: { fields: { [e.id]: { booleanValue: true } } } } }, ['has.`' + e.id + '`']); }; // a session comes from another phone
const syncing = (f, place) => { // what a person does with it, and what is in the place then
  const { p } = f, slid = () => p.waitForTimeout(600), until = async (what, ms = 4000) => { for (const end = Date.now() + ms; Date.now() < end; await p.waitForTimeout(40)) if (await what()) return true; return false; }; // (the place answers in its own time)
  return { slid, until, log: async () => { await f.tap('[data-act=log]'); await slid(); }, back: async () => { await p.tap('#k-log [data-act=week]'); await slid(); }, info: async () => { await f.tap('[data-act=info]'); await slid(); },
    again: () => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))), paste: s => p.fill('[data-place]', s), said: s => until(async () => (await f.text('#say')) === s && await p.evaluate(() => document.querySelector('#say').classList.contains('on'))),
    there: () => [...place.docs.keys()].filter(x => x.includes('/log/')).length, rows: () => p.$$eval('.session', a => a.map(x => x.textContent.replace(/\s+/g, ' ').trim())), short: async () => { await f.start(); await f.step('#main'); await p.tap('#end'); await p.tap('#end'); await f.drawn(); } }; // (short: a session of one block)
};
parts.push(async ok => {
  const place = Store.standIn(), w = Store.widget(place), tue = did('2026-12-29', 'tue'), body = { lb: '161', ft: '5', in: '9', age: '31', sex: 'male' };
  let f = await phone({ at: '2026-12-31T09:00:00', plan: real, keep: { 'wk-log-v1': [tue], 'wk-body-v1': body }, place }), { p } = f, { slid, until, log, back, again, paste, said, there, rows, short } = syncing(f, place);

  await f.open(); ok(await f.bars('wed') === bar('wed', 'miss') && !place.asked.length, 'without the address the app talks to nobody, and knows nothing of the widget');
  await log(); await f.shot('sync-before'); ok(await p.isVisible('[data-place]') && !await p.locator('#synced').count(), 'the log page asks for the private address');
  await paste('https://example.com/something'); await p.press('[data-place]', 'Enter'); ok(await said('That is not the private address') && await p.inputValue('[data-place]') === '' && !place.asked.length, 'anything else is turned down, and asked nothing');
  await paste(place.at.slice(0, -1) + 'X'); ok(await said('That address was refused') && !await f.saved('wk-place-v1'), 'so is an address that the place does not know');
  place.down = true; await paste(place.at); ok(await said('Could not reach it. Paste it once more later.') && !await f.saved('wk-place-v1'), 'with no signal it says so'); place.down = false;

  await w.mark({ '2026-12-30': week.wed.name }); place.slow = 300; await paste('  ' + place.at + '\n');
  ok(await said('One moment') && await p.inputValue('[data-place]') === '', 'the address goes out of sight at once, and the app says that it is at work');
  ok(await said('Address saved') && await f.text('#synced') === 'Today, 9:00 AM', 'the right one is taken, and it says when the two last met'); place.slow = 0; await slid(); await f.shot('sync-after');
  ok(!(await p.content()).includes(place.at.slice(-20)), 'the address is not left on the screen');
  ok(there() === 1 && JSON.parse([...place.docs.values()].find(x => x.entry).entry.stringValue).name === tue.name, 'the sessions on the phone are in the private place');
  ok(JSON.stringify(await w.sees()) === JSON.stringify({ '2026-12-29': all('tue') }), 'the widget is told which day was done, block by block');
  ok(!/161|"31"|male|lb"/.test(JSON.stringify([...place.docs])), 'the body numbers are not in it');
  ok(await p.getAttribute('[data-date="2026-12-30"]', 'class') === 'did', 'a day marked on the widget counts as trained in the month');
  { const r = await rows(); ok(r.length === 2 && r[0].startsWith(week.wed.name) && r[0].endsWith('Done on the widget') && (await f.text('#log .sub')).startsWith('2 sessions'), 'and is among the sessions, under its name (' + r[0] + ')'); }
  await p.evaluate(() => { navigator.clipboard.writeText = t => { window.sent = t; return Promise.resolve(); }; }); await p.tap('[data-act=copy]'); await p.waitForFunction(() => window.sent);
  const sent = JSON.parse(await p.evaluate(() => window.sent)); ok(sent.sessions.length === 1 && JSON.stringify(sent.doneOnWidget) === `{"2026-12-30":"${week.wed.name}"}` && !JSON.stringify(sent).includes('firestore'), 'the log that is sent has it too, and never the address');
  await back(); ok(await f.bars('wed') === bar('wed', 'done') && await f.bars('tue') === bar('tue', 'done'), 'the week shows it done');
  await f.day('wed'); await f.shot('sync-day'); ok((await f.sub()).startsWith('Done on the widget') && await p.textContent('#start') === 'Start again', 'and its page says where');

  // a day is opened again on the widget; the app is told when it comes back into view, when it is started and when the log is opened
  await w.mark({ '2026-12-30': false, '2026-12-31': week.thu.name, '2026-12-24': 'Full body' }); place.asked.length = 0; await again();
  ok(await until(async () => await f.bars('wed') === bar('wed', 'miss') && await f.bars('thu') === bar('thu', 'done')), 'what changed on the widget is there when the app comes back into view');
  ok(place.asked.length === 1, 'for one question, when the app has nothing to say (' + place.asked + ')');
  await w.mark({ '2026-12-30': week.wed.name }); await p.clock.runFor(5000); ok(await until(async () => await f.bars('wed') === bar('wed', 'done')), 'a tap on the widget that was still on its way then is there a few seconds later');
  await p.clock.runFor(60000); { const n = place.asked.filter(a => a.startsWith('GET')).length; ok(n === 2, 'and that is all it asks (' + n + ')'); }
  await w.mark({ '2026-12-30': false }); await p.reload(); await f.there(); ok(await until(async () => await f.bars('wed') === bar('wed', 'miss')), 'what changed on the widget is there when the app is started');
  await p.clock.runFor(5000); await until(() => place.asked.length > 3); await w.mark({ '2026-12-30': week.wed.name }); await log(); ok(await until(async () => (await rows()).length === 4), 'and when the log is opened'); await back();
  await w.mark({ '2026-12-30': false, '2026-12-31': false }); place.down = true; await p.reload(); await f.there(); ok(await f.bars('thu') === bar('thu', 'done'), 'with no signal it shows what it last knew');

  // a session, done with no signal
  await f.day('thu'); await short(); ok((await f.saved('wk-log-v1')).length === 2 && there() === 1, 'a session done with no signal is saved on the phone');
  place.down = false; await p.evaluate(() => window.dispatchEvent(new Event('online'))); const bits = await until(() => there() === 2) && (await w.sees())['2026-12-31'];
  ok(bits === 'part 1' + '0'.repeat(week.thu.blocks.length - 1), 'and goes to the place as soon as there is one, with the block that was done (' + bits + ')'); await p.clock.runFor(6000); await slid();
  await f.start(); for (let i = 0; i < 80 && await p.isVisible('#run'); i++) { place.asked.length = 0; await f.step(await f.name() === week.thu.blocks[1].name ? '#skip' : '#main'); } // (only what is asked after the last tap counts: an earlier question may still have been on its way)
  ok(await until(() => there() === 3) && (await w.sees())['2026-12-31'] === all('thu').replace('done 11', 'done 10'), 'a session that is finished in the app is done on the widget, also with a block left out (' + (await w.sees())['2026-12-31'] + ')');
  ok(place.asked[0].startsWith('POST'), 'and is sent before anything is asked');
  ok([...place.docs.values()].find(x => x.first).first.stringValue === '2026-12-29', 'the widget is told the first day of the log, not of its own marks');
  await f.c.close();

  // a new phone: the log comes back out of the place
  f = await phone({ at: '2027-01-01T18:00:00', plan: real, place }); p = f.p; ({ slid, until, log, back, again, paste, said, there, rows, short } = syncing(f, place)); await f.open(); await log(); ok((await f.text('#log')).includes('Nothing logged yet'), 'a new phone knows nothing');
  place.asked.length = 0; await paste(place.at); ok(await until(async () => (await rows()).length === 4) && (await f.saved('wk-log-v1')).length === 3, 'the address brings the whole log back, and the day that was marked');
  await back(); ok(await f.bars('tue') === bar('tue', 'done') && await f.bars('thu') === bar('thu', 'done').replace('done done', 'done miss'), 'and the week with it, but for the block that was left out'); ok(!place.asked.some(a => a.startsWith('POST')), 'and has nothing to tell');
  // the place is locked with another key: the app says so, and goes on
  const other = Store.standIn('AnotherNameForTheTests0123456789'), mine = place.fetch, had = [await f.saved('wk-log-v1'), await f.saved('wk-marks-v1')]; place.fetch = async () => ({ ok: false, status: 403, json: async () => ({}) }); await again(); await log();
  ok(await until(async () => (await f.text('#log')).includes('The private address was refused')), 'a key that was changed is told on the log page'); await f.shot('sync-refused'); ok(JSON.stringify([await f.saved('wk-log-v1'), await f.saved('wk-marks-v1')]) === JSON.stringify(had) && had[0].length === 3 && Object.keys(had[1]).length === 1, 'and nothing on the phone is lost');
  // the new one is pasted in while the app still waits for an answer at the old one
  place.fetch = (u, o = {}) => (`${u}${o.body}`.includes('AnotherName') ? other.fetch(u, o) : new Promise(r => setTimeout(() => r({ ok: false, status: 403, json: async () => ({}) }), 700))); await back(); await log(); await paste(other.at);
  ok(await said('Address saved') && (await f.saved('wk-place-v1')).at === other.at && [...other.docs.keys()].length === 4, 'the new address is taken, also while the app is still asking at the old one, and gets the whole log'); await slid(); ok(!(await f.text('#log')).includes('refused'), 'and no more is said of the old one'); place.fetch = mine;
  await f.c.close();

  // a phone with nothing logged yet
  const bare = Store.standIn(); f = await phone({ at: '2026-12-24T09:00:00', plan: real, place: bare }); p = f.p; ({ log, paste, said } = syncing(f, bare)); await f.open(); await log(); await paste(bare.at); ok(await said('Address saved'), 'an empty log can be synced too');
  ok(bare.docs.size === 1 && JSON.stringify(await Store.widget(bare).sees()) === '{}' && ![...bare.docs.values()][0].first, 'and the place is made: the widget cannot be put on the phone before it is there');
  await f.c.close();
});

// ---- a bad signal, and more than one phone ----
parts.push(async ok => {
  const place = Store.standIn(), w = Store.widget(place), tue = did('2026-12-29', 'tue'), wed = did('2026-12-30', 'wed'), joined = { at: place.at, sent: [], told: '' };
  let f = await phone({ at: '2026-12-31T09:00:00', plan: real, keep: { 'wk-log-v1': [tue], 'wk-place-v1': joined }, place }), { p } = f, { slid, until, log, back, info, again, there, rows, short } = syncing(f, place);
  await f.open(); await until(() => there() === 1); await p.clock.runFor(6000); await slid();

  // the signal is too weak, and no phone says when that is over
  place.down = true; await short(); place.down = false; await p.clock.runFor(5000); ok(await until(() => there() === 2), 'a session that got lost on a weak signal is sent again a few seconds later, by itself'); await p.clock.runFor(6000); await slid();
  place.down = true; await short(); await p.clock.runFor(5000); await slid(); place.down = false; await p.clock.runFor(61000); ok(await until(() => there() === 3), 'and after that every minute, as long as the app is open'); await p.clock.runFor(6000); await slid();

  // a question that hangs
  const real_ = place.fetch; let lose = null; place.fetch = () => new Promise((_, no) => { lose = no; }); await again(); await until(() => lose); place.fetch = real_;
  await w.mark({ '2026-12-30': week.wed.name }); await again(); await p.clock.runFor(1000); await slid(); lose(new TypeError('gone')); ok(await until(async () => await f.bars('wed') === bar('wed', 'done'), 1500), 'when a question gets lost, the one that was wanted meanwhile is still asked'); await p.clock.runFor(6000); await slid();
  lose = null; place.fetch = () => new Promise((_, no) => { lose = no; }); await again(); await until(() => lose); place.fetch = real_; await w.mark({ '2026-12-30': false }); await p.clock.runFor(15000); await p.clock.runFor(5000); ok(await until(async () => await f.bars('wed') === bar('wed', 'miss')), 'one that nobody answers is given up after 15 seconds, and asked anew'); await p.clock.runFor(6000); await slid();
  place.slow = 500; await again(); await until(() => place.asked.length); place.asked.length = 0; await until(() => place.asked.length); await short(); place.slow = 0; ok(await until(() => there() === 4), 'a session that ends while the app is asking is sent right after'); await p.clock.runFor(6000); await slid();

  // what comes in late moves nothing under the thumb
  const late = async () => { place.slow = 700; const n = place.asked.length; await again(); await until(() => place.asked.length > n); }, top = () => p.evaluate(() => document.querySelector('.page.on .leaf').scrollTop);
  await f.day('sat'); await w.mark({ '2026-12-30': week.wed.name }); await late(); await p.evaluate(() => { document.querySelector('.page.on .leaf').scrollTop = 90; }); const y = await top(); ok(y > 40 && await until(async () => await f.bars('wed') === bar('wed', 'done')) && await top() === y && await f.title() === week.sat.name, 'a mark that comes in late leaves the page where it is (' + y + ', ' + await top() + ')');
  await w.mark({ '2026-12-30': false }); await late(); await f.tap('.page.on .swap'); ok(await until(async () => await f.bars('wed') === bar('wed', 'miss')) && await p.isVisible('#alt') && await p.isVisible('#k-alt'), 'and a slip that is open'); await slid(); await p.tap('#k-alt button'); await slid();
  await w.mark({ '2026-12-30': week.wed.name }); await info(); await p.tap('.wk:nth-child(10)'); await slid(); await late(); ok(await until(async () => '2026-12-30' in (await f.saved('wk-marks-v1'))) && await p.waitForTimeout(100).then(() => f.text('#info .title')) === 'Week 10 of 12', 'and the week that is shown on the info page'); place.slow = 0; await p.tap('#k-info [data-act=week]'); await slid();
  { const x = () => p.evaluate(() => { const x = document.querySelector('#pager'); return x.scrollLeft / x.clientWidth; }), to = v => p.evaluate(v => { const x = document.querySelector('#pager'); x.style.scrollSnapType = v % 1 ? 'none' : ''; x.scrollLeft = v * x.clientWidth; }, v);
    await p.clock.runFor(6000); await slid(); await f.day('thu'); await w.mark({ '2026-12-30': false }); await to(3.4); await again(); const came = await until(async () => !('2026-12-30' in (await f.saved('wk-marks-v1')))); await p.waitForTimeout(120); const v = await x(); await to(4); await p.clock.runFor(1000);
    ok(came && Math.abs(v - 3.4) < 0.01 && await until(async () => await f.bars('wed') === bar('wed', 'miss') && await p.getAttribute('.page.on', 'data-day') === 'fri'), `one that comes in under a swipe leaves the pages with the finger, and is there once they stand still (${v.toFixed(2)})`);
    // the pages have come to rest on the next day, and the app is only told of it a moment later (a busy phone): a mark that comes in between must not take the page back
    await p.clock.runFor(6000); await slid(); await w.mark({ '2026-12-30': week.wed.name }); await p.evaluate(() => { window.deaf = true; window.addEventListener('scroll', e => { if (window.deaf) e.stopImmediatePropagation(); }, true); }); await to(5); await again(); const in_ = await until(async () => '2026-12-30' in (await f.saved('wk-marks-v1'))); await p.clock.runFor(1000); await p.waitForTimeout(120); const at5 = await x(); await p.evaluate(() => { window.deaf = false; document.querySelector('#pager').dispatchEvent(new Event('scroll')); }); await p.clock.runFor(1000);
    ok(in_ && at5 === 5 && await until(async () => await f.bars('wed') === bar('wed', 'done') && await p.getAttribute('.page.on', 'data-day') === 'sat') && await x() === 5, `one that comes in before the app knows which day the pages stopped at leaves them there (${at5}, ${await x()})`); await f.day('fri'); await w.mark({ '2026-12-30': false }); await again(); await until(async () => await f.bars('wed') === bar('wed', 'miss'));
    await p.clock.runFor(6000); await slid(); await w.mark({ '2026-12-30': week.wed.name }); const held = () => p.evaluate(() => document.querySelector('.page.on').held === true); await p.evaluate(() => { document.querySelector('#strip [data-day=sat]').click(); const x = document.querySelector('.page.on'); x.held = true; x.firstElementChild.getAnimations().forEach(a => a.pause()); }); await again(); const here = await until(async () => '2026-12-30' in (await f.saved('wk-marks-v1'))); await p.waitForTimeout(120); const kept = await held();
    await p.evaluate(() => document.getAnimations().forEach(a => { if (a.playState === 'paused') a.finish(); })); await p.clock.runFor(1000); ok(here && kept && await until(async () => await f.bars('wed') === bar('wed', 'done')) && !await held() && await f.title() === week.sat.name, 'one that comes in while a page glides in lets it glide, and is there after that'); await p.clock.runFor(6000); await slid();
    // a finger that scrolls the day's page up: a page that is drawn anew under it would not go with it any more
    const cdp = await f.c.newCDPSession(p), touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y == null ? [] : [{ x: 200, y }] }); await w.mark({ '2026-12-30': false }); await p.evaluate(() => { document.querySelector('.page.on').held = true; }); let y0 = 620, seen = 0, ask = null; await touch('touchStart', y0);
    for (let i = 0; i < 80 && seen < 12; i++) { await touch('touchMove', y0 -= i < 40 ? 4 : 1); if (i === 4) ask = again(); if (i > 4 && !('2026-12-30' in (await f.saved('wk-marks-v1')))) seen++; await p.waitForTimeout(16); } await ask; const still_ = await held(), up = await top(); await touch('touchEnd'); await p.clock.runFor(1000);
    ok(seen === 12 && still_ && up > 60 && await until(async () => await f.bars('wed') === bar('wed', 'miss')) && Math.abs(await top() - up) < 40, `one that comes in under a finger that scrolls the page waits until it is still (${up}, ${await top()})`); await w.mark({ '2026-12-30': week.wed.name }); await again(); await until(async () => await f.bars('wed') === bar('wed', 'done')); await p.clock.runFor(6000); await slid(); }
  await f.day('thu'); await f.start(); await w.mark({ '2026-12-30': false }); await p.evaluate(() => window.dispatchEvent(new Event('online'))); ok(await until(async () => !('2026-12-30' in (await f.saved('wk-marks-v1')))) && await p.isVisible('#run') && await f.name() === week.thu.blocks[0].name, 'one that comes in during a session leaves the session alone'); await f.tap('#end'); await f.tap('#end'); await f.drawn(); ok(await f.bars('wed') === bar('wed', 'miss'), 'and is in the week after it');
  await f.c.close();

  // a second phone, put back from a backup of Tuesday evening: it knows less than the place
  const told = await w.sees(), n = there(); place.asked.length = 0; f = await phone({ at: '2027-01-01T08:00:00', plan: real, keep: { 'wk-log-v1': [tue], 'wk-place-v1': { at: place.at, sent: [tue.id], told: 'something else' } }, place }); p = f.p; ({ slid, until, log, back, info, again, there, rows, short } = syncing(f, place)); await f.open();
  ok(await until(async () => (await f.saved('wk-log-v1')).length === n) && await until(async () => /done/.test(await f.bars('thu'))), 'a phone that was put back from a backup gets what was done since'); await slid(); ok(JSON.stringify(await w.sees()) === JSON.stringify(told), 'and takes nothing off the widget (' + JSON.stringify(await w.sees()) + ')');
  await put(place, did('2027-01-01', 'sat', { id: 1798800000000 })); await again(); ok(await until(async () => (await f.saved('wk-log-v1')).length === n + 1), 'what is done on another phone comes in when the app is opened again');
  // the same session, ended twice: once before the backup was put back and once after it
  await f.c.close(); const twice = Store.standIn(); await Store.write(twice, '/log/' + tue.id, { entry: { stringValue: JSON.stringify(tue) } }); await Store.write(twice, '', { first: { stringValue: tue.date }, has: { mapValue: { fields: { [tue.id]: { booleanValue: true } } } }, widget: { mapValue: { fields: { '2026-12-31': { stringValue: week.thu.name } } } } });
  f = await phone({ at: '2027-01-01T08:00:00', plan: real, keep: { 'wk-log-v1': [wed, { ...tue, mins: 55 }], 'wk-place-v1': { at: twice.at, sent: [], told: '' } }, place: twice }); p = f.p; ({ slid, until, log, back, info, again, there, rows, short } = syncing(f, twice)); await f.open();
  ok(await until(() => there() === 2) && await until(async () => await f.bars('thu') === bar('thu', 'done')), 'a session that the place has in another form does not hold up the others, nor the marks'); await log(); ok(!(await f.text('#log')).includes('refused') && (await f.saved('wk-log-v1'))[1].mins === 55, 'and stays as it is on the phone'); await back();
  // the place is emptied
  twice.docs.clear(); await again(); ok(await until(() => there() === 2) && JSON.stringify(await Store.widget(twice).sees()) === JSON.stringify({ '2026-12-29': all('tue'), '2026-12-30': all('wed') }), 'a place that was emptied gets everything again when the app is opened');
  twice.docs.delete([...twice.docs.keys()].find(k => !k.includes('/log/'))); await again(); ok(await until(async () => [...twice.docs.values()].some(d => d.has && Object.keys(d.has.mapValue.fields).length === 2)), 'so does one that has lost only its small document');
  await p.clock.runFor(6000); await slid(); twice.slow = 300; twice.asked.length = 0; await again(); await until(() => twice.asked.length === 1); await again(); ok(await until(() => twice.asked.length > 1, 2500), 'the app is left and opened again before the place has answered: it asks again at once, not five seconds later');
  await f.c.close();
});

// ---- odd things in the place, and days that are not as they were ----
parts.push(async ok => {
  const tue = did('2026-12-29', 'tue'), wed = did('2026-12-30', 'wed');
  const start = async (at, keep, o = {}) => { const place = Store.standIn(), f = await phone({ at, plan: real, keep: { 'wk-place-v1': { at: place.at, sent: [], told: '' }, ...keep }, place, ...o }); return { place, w: Store.widget(place), f, p: f.p, ...syncing(f, place) }; };

  { const { place, w, f, p, until, log, rows } = await start('2026-12-31T09:00:00', { 'wk-log-v1': [tue], 'wk-marks-v1': { '2026-99-99': 'Easy run', '2026-12-24': 'Full body' } });
    await w.mark({ '2026-99-98': 'Easy run', '2026-12-31': '<b>Bold</b>' }); let i = 1; for (const odd of [{ date: '2026-12-45' }, { name: null }, { blocks: [{ secs: 9 }] }, { blocks: [{ name: 'Pull-ups, best set', sets: 5 }] }, { blocks: [{ name: 'Pull-ups', sets: [null] }] }]) await put(place, { ...wed, id: i++, ...odd }); await Store.write(place, '/log/99', { note: { stringValue: 'x' } }); await put(place, wed);
    await f.open(); await until(async () => (await f.saved('wk-log-v1')).length > 1); await until(() => place.asked.length > 2); await log(); const r = await rows();
    ok(r.length === 3 && r[0].startsWith('<b>Bold</b>') && r[1].startsWith(week.wed.name) && (await f.saved('wk-log-v1')).length === 2, 'what is no session or no day stays out of the log, and the log page opens (' + r.join('; ') + ')'); await p.reload(); await f.there(); ok(await f.title() === week.thu.name, 'also at the next start'); await f.c.close(); }

  { const { place, w, f, p, until, log, back, rows, info, slid } = await start('2027-01-05T09:00:00', { 'wk-log-v1': [early({ ...tue, id: tue.id + 9e6 }, 2), tue] });
    await w.mark({ '2026-12-30': 'Rowing', '2026-12-31': week.thu.name }); await f.open(); await until(async () => '2026-12-30' in (await f.saved('wk-marks-v1') || {})); await log(); ok((await rows()).some(x => x.startsWith('Rowing')), 'a day marked on the widget keeps the name it had then, whatever the plan says now'); await back(); await f.c.close(); }

  { const { place, w, f, p, until, log, slid } = await start('2026-12-31T09:00:00', { 'wk-log-v1': [early({ ...did('2026-12-31', 'thu'), name: 'Pull day' }, 1), early({ ...tue, id: tue.id + 9e6 }, 2), tue, { ...did('2026-12-28', 'tue'), id: 7, day: 'mon', name: real.restDay.name, blocks: real.restDay.blocks.map(b => ({ name: b.name, secs: 30, skipped: false })) }] });
    await f.open(); ok(await until(async () => '2026-12-29' in await w.sees()) && JSON.stringify(await w.sees()) === JSON.stringify({ '2026-12-29': all('tue') }), 'the widget hears nothing of a stretch, nor of a try under an earlier name of the day that was broken off (' + JSON.stringify(await w.sees()) + ')');
    ok(await f.bars('thu') === bar('thu', 'open') && (await f.sub()).startsWith('Ended early, 3 min'), 'such a day is still open in the app');
    await f.day('tue'); ok((await f.sub()).startsWith('Done, 40 min'), 'a day that was finished stays done when it is started once more and broken off (' + await f.sub() + ')');
    await w.mark({ '2026-12-31': week.thu.name }); await p.reload(); await f.there(); ok(await until(async () => (await f.sub()).startsWith('Done, 3 min')), 'and one that was broken off is done once it is marked on the widget');
    await p.evaluate(() => { navigator.clipboard.writeText = t => { window.sent = t; return Promise.resolve(); }; }); await log(); await p.tap('[data-act=copy]'); await p.waitForFunction(() => window.sent); ok(Object.keys(JSON.parse(await p.evaluate(() => window.sent)).doneOnWidget).join() === '2026-12-31', 'which the log that is sent says too'); await f.c.close(); }

  { const { place, w, f, p, until, again } = await start('2026-12-30T20:00:00', { 'wk-log-v1': [early(wed, 2)] }); await f.open(); await until(async () => '2026-12-30' in await w.sees()); const was = (await w.sees())['2026-12-30'], next = JSON.parse(JSON.stringify(real)); next.weeks[0].days.wed.blocks.unshift({ type: 'timed', name: 'Something new', seconds: 60 }); f.replan(next); await again();
    ok(await until(async () => (await w.sees())['2026-12-30'] === was.replace(' ', ' 0')), 'a new schedule that comes in when the app is opened again is told to the widget (' + (await w.sees())['2026-12-30'] + ')'); await f.c.close(); }

  const other = (day, as) => { const next = JSON.parse(JSON.stringify(real)); next.weeks[0].days[day] = next.weeks[0].days[as]; return next; }, stretch = date => ({ ...did(date, 'tue'), day: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(date + 'T12:00').getDay()], name: real.restDay.name, mins: 7, blocks: real.restDay.blocks.map(b => ({ name: b.name, secs: 30, skipped: false })) });
  { const { w, f, until, again } = await start('2026-12-31T20:00:00', { 'wk-log-v1': [early(did('2026-12-31', 'thu'), 3)] }); await f.open(); await until(async () => '2026-12-31' in await w.sees()); const was = (await w.sees())['2026-12-31']; f.replan(other('thu', 'sat')); await again();
    ok(/^part 1110/.test(was) && await until(async () => !/1/.test((await w.sees())['2026-12-31'])) && await f.bars('thu') === bar('sat', 'open'), 'a day that was broken off and then got another workout is open again, on the widget too (' + was + ', ' + (await w.sees())['2026-12-31'] + ')'); await f.c.close(); }
  { const { w, f, until, again } = await start('2026-12-31T20:00:00', { 'wk-log-v1': [did('2026-12-31', 'thu')] }); await f.open(); await until(async () => (await w.sees())['2026-12-31'] === all('thu')); const next = JSON.parse(JSON.stringify(real)); next.weeks[0].days.thu.blocks.forEach(b => { b.name += ' at home'; }); f.replan(next); await again(); await until(async () => (await w.sees())['2026-12-31'] !== all('thu'));
    ok(/^done/.test((await w.sees())['2026-12-31']) && (await f.sub()).startsWith('Done'), 'one that was finished stays done, there too, when all of its exercises have other names since (' + (await w.sees())['2026-12-31'] + ')'); await f.c.close(); }
  { const { w, f, p, until, again, log } = await start('2027-01-01T12:00:00', { 'wk-log-v1': [stretch('2027-01-01')] }); await f.open(); ok(await f.title() === real.restDay.name || await f.title() === 'Rest day', 'a rest day'); f.replan(other('fri', 'sat')); await again();
    ok(await until(async () => await f.bars('fri') === bar('sat', 'open')) && await p.textContent('#start') === 'Start' && !((await w.sees())['2027-01-01'] || '').includes('1'), 'a stretch on a rest day is not the workout that is moved to that day later (' + await f.sub() + ', ' + JSON.stringify(await w.sees()) + ')');
    await w.mark({ '2027-01-01': week.sat.name }); await again(); ok(await until(async () => await f.bars('fri') === bar('sat', 'done')), 'and the widget can mark that one'); await log(); ok((await f.text('#log .sub')).startsWith('2 sessions'), 'the log has both (' + await f.text('#log .sub') + ')'); await f.c.close(); }
  // a phone put back from a backup that was made in the middle of a session, which has long been logged: the fuller of the two stays, and there is one
  { const e = did('2026-12-31', 'thu', { id: Date.parse('2026-12-31T08:50:00') }), steps = week.thu.blocks.slice(0, 2).map((x, b) => ({ b, name: x.name, fields: [], kind: 'work', secs: null, up: true })), open = { date: e.date, day: 'thu', name: e.name, blocks: week.thu.blocks.slice(0, 2).map(x => x.name), i: 0, t0: e.id, s0: e.id, paused: 0, extra: 0, res: [], cur: {}, steps };
    for (const [had, what] of [[e, 'a finished session stays when the same one is ended early after that'], [early(e, 1), 'one that was ended early makes way when it is finished after all']]) {
      const { f, there, until } = await start('2026-12-31T09:00:00', { 'wk-log-v1': [had, tue], 'wk-run-v1': open }); await f.open(); await f.tap('#pause'); await f.step('#main'); if (had.done) { await f.tap('#end'); await f.tap('#end'); await f.drawn(); } else await f.step('#main');
      const l = await f.saved('wk-log-v1'), x = l[0]; ok(l.length === 2 && x.id === e.id && x.done && x.blocks.length === (had.done ? e.blocks.length : 2) && l[1].id === tue.id && await until(() => there() === 2), `${what} (${l.length} in the log, ${x.done ? 'done' : 'ended early'}, ${x.blocks.length} blocks)`); await f.c.close(); } }

  { const { f } = await start('2026-12-28T09:00:00', { 'wk-log-v1': [did('2026-12-28', 'tue')], 'wk-place-v1': null }); await f.open(); ok(await f.title() === 'Rest day' && (await f.sub()).startsWith('Wednesday: ' + week.wed.name), 'a session that was done ahead is not what comes next (' + await f.sub() + ')'); await f.c.close(); }

  for (const [keep, what] of [[{}, 'says where to set this up'], [{ 'wk-log-v1': [tue] }, 'takes the address if it is the one with the log']]) { const { f, p, log } = await start('2026-12-31T09:00:00', { 'wk-place-v1': null, ...keep }, { tab: true }); await f.open(); await log(); await f.shot(keep['wk-log-v1'] ? 'sync-tab-log' : 'sync-tab');
    ok(await p.locator('[data-place]').count() === (keep['wk-log-v1'] ? 1 : 0) && (await f.text('#sync')).includes('Home Screen') === !keep['wk-log-v1'], 'the app in a browser ' + what); await f.c.close(); }

  { const { f, p, place, log, paste, slid, until } = await start('2026-12-31T09:00:00', { 'wk-log-v1': [tue], 'wk-place-v1': null }); await put(place, { ...wed, note: 'x'.repeat(3e5) }); await p.addInitScript(() => { navigator.storage.persist = () => { window.asked = true; return Promise.resolve(true); }; }); await f.open(); ok(await p.evaluate(() => window.asked === true), 'the phone is asked to keep the log also when it runs out of room');
    await p.evaluate(() => { let n = 4e6, i = 0; while (n > 1000) try { localStorage.setItem('full' + i++, 'x'.repeat(n)); } catch (e) { n = n / 2 | 0; } }); await log(); place.slow = 400; await paste(place.at); await p.tap('[data-place]'); await until(async () => (await f.text('#say')).startsWith('Could not')); ok((await f.saved('wk-log-v1')).length === 1 && await p.locator('.session').count() === 1, 'a phone with no room left keeps its log as it was');
    ok(await p.inputValue('[data-place]') === '', 'and the address is not left in the field, also when it was tapped again'); await f.c.close(); }
});

// ---- the block of ink in the week: swiped, tapped, pulled ----
parts.push(async ok => {
  // Where the ink stands, in days from Monday; where the pages are; and how far any word on it is from the same word in the column below, which must never be seen to move.
  const where = p => p.evaluate(() => { const box = s => document.querySelector(s).getBoundingClientRect(), mid = e => { const r = e.getBoundingClientRect(); return (r.left + r.right) / 2; }, s = box('#strip'), day = s.width / 7, pager = document.querySelector('#pager'), words = [...document.querySelectorAll('#strip button .sh, #strip button .wd')], ink = [...document.querySelectorAll('.flip .sh, .flip .wd')];
    return { ink: (box('.sel').left - s.left) / day, page: pager.scrollLeft / pager.clientWidth, off: Math.max(...ink.map((x, i) => Math.abs(mid(x) - mid(words[i])))) }; });
  const near = (a, b, by = 0.02) => Math.abs(a - b) < by, twoFrames = p => p.evaluate(() => new Promise(r => frame(() => frame(r))));
  // Every frame of the screen from here on: the ink must never be off the week, nor jump. It is at most as fast as six days in a tenth of a second.
  const film = p => p.evaluate(() => { const film = window.film = { on: true, at: [] }, strip = document.querySelector('#strip'), step = t => { if (!film.on) return; const s = strip.getBoundingClientRect(); film.at.push([t, (document.querySelector('.sel').getBoundingClientRect().left - s.left) / s.width * 7]); frame(step); }; frame(step); });
  const cut = p => p.evaluate(() => { film.on = false; const a = film.at; return { n: a.length, low: Math.min(...a.map(x => x[1])), high: Math.max(...a.map(x => x[1])), fast: Math.max(0, ...a.slice(1).map((x, i) => Math.abs(x[1] - a[i][1]) / Math.max(16, x[0] - a[i][0]) * 1000)) }; });
  const smooth = x => x.n > 8 && x.low > -0.02 && x.high < 6.02 && x.fast < 60, told = x => `${x.n} frames, ${x.low.toFixed(2)} to ${x.high.toFixed(2)}, ${x.fast.toFixed(0)} days a second at most`;
  const rested = p => p.waitForFunction(() => { const x = document.querySelector('#pager'), at = x.scrollLeft / x.clientWidth; const same = window.lastAt === at; window.lastAt = at; return same && at === Math.round(at) && !document.getAnimations().some(a => a.effect.getComputedTiming().duration < 1000 && a.playState === 'running'); }, null, { polling: 120 });
  for (const [how, before] of [['', null], [' (a browser that cannot tie it to the pages)', () => { delete window.ScrollTimeline; }]]) {
    const f = await phone({ at: '2026-12-21T09:00:00' }), { p } = f; if (before) await p.addInitScript(before); await f.open();
    const cdp = await f.c.newCDPSession(p), touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x == null ? [] : [{ x, y }] });
    await p.evaluate(() => { const x = document.querySelector('#pager'); x.style.scrollSnapType = 'none'; x.scrollLeft = 2.4 * x.clientWidth; }); await twoFrames(p);
    { const x = await where(p); ok(near(x.page, 2.4) && near(x.ink, 2.4) && x.off < 0.1, `with the pages between two days the ink is as far along the week, and the words on it stand still${how} (${x.page.toFixed(2)}, ${x.ink.toFixed(2)}, ${x.off.toFixed(2)})`); }
    await p.evaluate(() => { const x = document.querySelector('#pager'); x.scrollLeft = 0; x.style.scrollSnapType = ''; }); await rested(p);
    await touch('touchStart', 330, 500); for (let i = 1; i < 12; i++) { await touch('touchMove', 330 - i * 24, 500); await p.waitForTimeout(12); } { const x = await where(p); ok(x.page > 0.2 && near(x.ink, x.page, 0.15), `under the finger too${how} (${x.page.toFixed(2)}, ${x.ink.toFixed(2)})`); } await touch('touchEnd'); await rested(p);
    { const x = await where(p); ok(x.page === 1 && near(x.ink, 1) && x.off < 0.1 && await f.title() === (sample.days || sample.weeks[0].days).tue.name, `a swipe ends on Tuesday, page and ink${how} (${x.page}, ${x.ink.toFixed(2)}, ${await f.title()})`); }
    await film(p); await p.tap('#strip [data-day=sat]'); await p.waitForTimeout(90); { const x = await where(p); ok(x.page === 5 && x.ink > 1.02 && x.ink < 4.98 && x.off < 0.1, `a tap on Saturday: the ink glides there from where it was, and its words stand still${how} (${x.ink.toFixed(2)}, ${x.off.toFixed(2)})`); }
    await p.tap('#strip [data-day=mon]'); await rested(p); { const x = await where(p), y = await cut(p); ok(near(x.ink, 0) && x.off < 0.1, `a second tap in the middle of it: it comes to rest on Monday${how} (${x.ink.toFixed(2)})`); ok(smooth(y) && y.high > 1.5, `and turns around where it was, with no jump in any frame${how} (${told(y)})`); }
    { const s = await p.locator('#strip').boundingBox(), day = s.width / 7, y = s.y + 60, x0 = s.x + day / 2; await film(p); await p.mouse.move(x0, y); await p.mouse.down(); for (let i = 1; i <= 10; i++) await p.mouse.move(x0 + day * 0.34 * i, y); await twoFrames(p); const x = await where(p); ok(near(x.ink, 3.06, 0.05) && near(x.page, x.ink) && x.off < 0.1, `the ink goes with the finger that pulls it, and so do the pages${how} (${x.ink.toFixed(2)}, ${x.page.toFixed(2)})`);
      await p.mouse.up(); await rested(p); const z = await where(p), v = await cut(p); ok(z.page === Math.round(x.ink) && near(z.ink, z.page), `let go, it lands on the nearest day${how} (${z.ink.toFixed(2)})`); ok(smooth(v), `no jump there either${how} (${told(v)})`); }
    await p.waitForTimeout(400); await p.tap('[data-act=log]'); await p.waitForFunction(() => document.querySelector('#home').hidden); await p.waitForTimeout(400); await p.tap('#k-log [data-act=week]'); await p.waitForFunction(() => document.querySelector('#log').hidden); { const x = await where(p); ok(near(x.ink, x.page) && x.page === 3, `back from the log it is where it was${how} (${x.ink.toFixed(2)})`); }
    await p.setViewportSize({ width: 844, height: 390 }); await rested(p); await twoFrames(p); { const x = await where(p); ok(x.page === 3 && near(x.ink, 3) && x.off < 0.1, `the phone turned on its side: still there${how} (${x.ink.toFixed(2)})`); }
    await f.c.close();
  }
  { // An iPhone that saves its battery runs scripts 30 times a second, and the pages go on at 60: so once a swipe is on its way, no script stands between the two.
    const f = await phone({ at: '2026-12-21T09:00:00' }), { p } = f; await p.addInitScript(() => window.addEventListener('scroll', e => { if (window.deaf) e.stopImmediatePropagation(); }, true)); await f.open();
    const go = (to, deaf) => p.evaluate(([to, deaf]) => { window.deaf = deaf; const x = document.querySelector('#pager'); x.style.scrollSnapType = 'none'; x.scrollLeft = to * x.clientWidth; }, [to, deaf]);
    await go(0.1, false); await twoFrames(p); await go(4.5, true); await twoFrames(p); { const x = await where(p); ok(near(x.ink, 4.5) && x.off < 0.1, `once a swipe has begun the ink goes with the pages by itself, with no script told of it (${x.page.toFixed(2)}, ${x.ink.toFixed(2)})`); }
    await go(2, false); await twoFrames(p); const s = await p.locator('#strip').boundingBox(), day = s.width / 7, y = s.y + 60, x0 = s.x + day * 2.5; await film(p); await p.mouse.move(x0, y); await p.mouse.down(); for (let i = 1; i <= 6; i++) await p.mouse.move(x0 + day * 0.4 * i, y); await twoFrames(p);
    { const x = await where(p); ok(near(x.ink, 4, 0.05) && near(x.page, x.ink) && x.off < 0.1, `a pull right after a swipe: it goes with the finger (${x.ink.toFixed(2)}, ${x.page.toFixed(2)})`); } await p.mouse.up(); await rested(p); { const x = await where(p), v = await cut(p); ok(x.page === 4 && near(x.ink, 4) && smooth(v), `and lands on Friday, with no jump (${told(v)})`); }
    await f.c.close(); }
});

// ---- days that trade places: this week changes, on the phone and in the private place, and the plan does not ----
parts.push(async ok => {
  const S = require('../sync.js'), place = Store.standIn(), w = Store.widget(place), tue = did('2026-12-29', 'tue'), thu = '2026-12-31';
  const start = async (o = {}, keep = {}) => { const f = await phone({ at: thu + 'T09:00:00', plan: real, keep: { 'wk-place-v1': { at: place.at, sent: [], told: '' }, ...keep }, place, ...o }); await f.open(); return f; };
  let f = await start({}, { 'wk-log-v1': [tue] }), { p } = f, { slid, until, info, there, short } = syncing(f, place);
  const column = k => f.text(`#strip [data-day=${k}] .sh`), can = () => p.locator('.page.on .move').count(), there_ = async () => (await S.pull(place.at, place.fetch)).moves, traded = async () => JSON.stringify(Object.entries(await there_()).filter(([d, from]) => d !== from));
  const picks = () => p.$$eval('#alt .picks button', a => a.map(b => [...b.children].map(x => x.textContent).filter(Boolean).join(', ')));
  const move = async () => { await f.tap('.page.on .move'); await slid(); }, pick = async name => { await p.tap(`#alt .picks button:has(.n:text-is("${name}"))`); await slid(); };
  await until(() => there() === 1); await p.clock.runFor(6000); await slid();
  ok(await f.title() === week.thu.name && await can() === 1 && await p.getAttribute('.page.on .move', 'aria-label') === 'Swap today with another day', 'two arrows stand by the name of today’s workout');
  { const r = await p.locator('.page.on .move').boundingBox(); ok(r.width >= 44 && r.height >= 44, `and are big enough for a thumb (${r.width} by ${r.height})`); }
  await f.day('tue'); ok(await can() === 0, 'a day that is done stays where it is'); await f.day('mon'); ok(await can() === 0, 'and so does a rest day that is over'); await f.day('thu');
  await p.evaluate(() => { document.querySelector('.page.on .move').click(); document.querySelector('#alt .picks button').click(); }); await slid(); ok(await p.isVisible('#alt') && !(await f.saved('wk-moves-v1')), 'a tap that comes right after the one that opened the slip picks nothing');
  ok(JSON.stringify(await picks()) === JSON.stringify([`Wed, ${week.wed.name}, missed`, 'Fri, Rest', `Sat, ${week.sat.name}`, `Sun, ${week.sun.name}`]), 'they offer the other days that are not done (' + (await picks()).join('; ') + ')');
  await p.tap('#k-alt button'); await slid(); ok(await p.isHidden('#alt') && await f.title() === week.thu.name, 'Close changes nothing');

  // a run today instead of strength
  await move(); await pick(week.wed.name);
  ok(await p.isHidden('#alt') && await f.title() === week.wed.name && (await f.text('.page.on')).includes('Moved from Wednesday'), 'today takes the run, and says where it came from (' + await f.title() + ')');
  ok(await column('thu') === 'Run' && await column('wed') === 'Strength' && await f.bars('wed') === bar('thu', 'miss') && await f.bars('thu') === bar('wed', 'open'), 'the two columns of the week trade places (' + await column('wed') + ', ' + await column('thu') + ')');
  ok(JSON.stringify(await f.saved('wk-moves-v1')) === JSON.stringify({ '2026-12-30': thu, [thu]: '2026-12-30' }), 'the phone keeps it');
  ok(await until(async () => await traded() === JSON.stringify([['2026-12-30', thu], [thu, '2026-12-30']])) && Object.keys(await there_()).length === 7, 'and the private place is told of the whole week, for the widget');
  await short(); { const e = (await f.saved('wk-log-v1'))[0]; ok(e.name === week.wed.name && e.day === 'thu' && e.date === thu, 'what is started then is the run, and is logged on today'); }
  ok((await f.sub()).startsWith('Ended early') && await until(async () => /^part 1/.test((await w.sees())[thu] || '')), 'a run broken off after its first block shows as begun');
  await move(); ok((await picks())[0] === `Wed, ${week.thu.name}, puts it back`, 'the day it was traded with says that it puts it back (' + (await picks())[0] + ')');
  await pick(week.thu.name);
  ok(await f.title() === week.thu.name && !(await f.text('.page.on')).includes('Moved from') && !(await f.sub()).startsWith('Ended early') && await p.textContent('#start') === 'Start', 'back again, strength does not show the run that was begun (' + await f.sub() + ')');
  ok(await until(async () => (await w.sees())[thu] === 'part ' + '0'.repeat(week.thu.blocks.length)), 'and the widget is told that nothing of it is done (' + (await w.sees())[thu] + ')');
  ok(await until(async () => await traded() === '[]' && (await there_())[thu] === thu), 'the place is told that it was taken back');

  // what was begun goes with its workout, wherever that is moved
  const wed = '2026-12-30', sun = '2027-01-03', none = k => 'part ' + '0'.repeat(week[k].blocks.length), sees = () => w.sees();
  const begun = async (day, date) => (await f.sub()).startsWith('Ended early') && await p.textContent('#start') === 'Start again' && await until(async () => (await sees())[date] === 'part 1000') && (await f.bars(day)).startsWith('done ');
  await f.day('wed'); ok(await begun('wed', wed), 'the run that was begun on today is on Wednesday again, begun (' + await f.sub() + '; ' + await f.bars('wed') + ')'); await f.day('thu');
  await move(); await pick(week.wed.name); ok(await begun('thu', thu) && await until(async () => (await sees())[wed] === none('thu')), 'and comes to today with it, and the widget takes it off Wednesday (' + await f.sub() + '; ' + (await sees())[wed] + ')');
  await move(); await pick(week.sun.name); ok(await f.title() === week.sun.name && !(await f.sub()).startsWith('Ended early') && await until(async () => (await sees())[thu] === none('sun')), 'moved on to Sunday, today does not keep it (' + await f.sub() + ')');
  await f.day('sun'); ok(await begun('sun', sun), 'Sunday has it (' + await f.sub() + '; ' + await f.bars('sun') + ')'); await f.day('thu');
  await move(); await pick(week.wed.name); await move(); await pick(week.thu.name);
  ok(await f.title() === week.thu.name && await until(async () => await traded() === '[]' && (await sees())[wed] === 'part 1000' && (await sees())[thu] === none('thu') && (await sees())[sun] === none('sun')), 'and after all that each day has its own again (' + JSON.stringify(await sees()) + ')');

  // a day that takes a rest day’s place leaves nothing of the workout behind there
  { const fri = '2027-01-01', untouched = d => /^part 0+$/.test(d || '');
    await f.day('wed'); await move(); await pick('Rest'); ok(await f.title() === 'Rest day' && await until(async () => untouched((await sees())[wed]) && (await sees())[fri] === 'part 1000'), 'the begun run takes Friday, and nothing of it is left on the rest day (' + (await sees())[wed] + '; ' + (await sees())[fri] + ')');
    await f.day('fri'); await move(); await pick('Rest'); ok(await until(async () => (await sees())[wed] === 'part 1000' && untouched((await sees())[fri])), 'and back again (' + (await sees())[wed] + '; ' + (await sees())[fri] + ')'); await f.day('thu'); }

  // a rest day trades like any other
  await move(); await pick('Rest');
  ok(await f.title() === 'Rest day' && await p.textContent('#start') === 'Start the stretch' && (await f.sub()).startsWith('Tomorrow: ' + week.thu.name) && await column('fri') === 'Strength', 'today can take Friday’s rest, and Friday then has the strength (' + await f.sub() + ')');
  await f.day('fri'); ok((await f.text('.page.on')).includes('Moved from Thursday') && await can() === 1, 'which says so'); await move(); ok((await picks()).includes('Today, Rest, puts it back'), 'and can go back'); await pick('Rest'); await f.day('thu'); ok(await f.title() === week.thu.name, 'where it was');

  // it stays after the app is closed, the info page follows, and another phone gets it
  await move(); await pick(week.sun.name); await p.reload(); await f.there(); ok(await f.title() === week.sun.name && await column('sun') === 'Strength', 'the swap is still there when the app is opened again');
  await info(); { const rows = await p.$$eval('#wk .days li', a => a.slice(0, 7).map(x => x.textContent.replace(/\s+/g, ' ').trim())); ok(rows[3].includes(week.sun.name) && rows[6].includes(week.thu.name), 'the week on the info page follows (' + rows[3] + '; ' + rows[6] + ')'); }
  await p.tap('#later'); await slid(); { const rows = await p.$$eval('#wk .days li', a => a.slice(0, 7).map(x => x.textContent)); ok(rows[3].includes(real.weeks[1].days.thu.name), 'and the next week is as the plan has it'); }
  await until(async () => (await there_())[thu] === '2027-01-03');
  // the place still has an older swap of the same week, of days this phone never traded: what the phone has is what counts
  await Store.write(place, '', { moves: { mapValue: { fields: { '2026-12-30': { stringValue: '2027-01-02' }, '2027-01-02': { stringValue: '2026-12-30' } } } } }, ['moves.`2026-12-30`', 'moves.`2027-01-02`']);
  await f.tap('#k-info [data-act=week]'); await slid(); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  ok(await until(async () => await traded() === JSON.stringify([[thu, '2027-01-03'], ['2027-01-03', thu]])), 'an older swap that was left in the place gives way to the week the phone has (' + await traded() + ')');
  await f.c.close();
  f = await start(); p = f.p; ({ slid, until, info, there, short } = syncing(f, place));
  ok(await until(async () => await column('sun') === 'Strength' && await column('thu') === 'Long'), 'a phone that knows nothing of it gets the swap from the private place');
  await f.c.close();

  // a day finished, and the smallest phone
  f = await start({ w: 320, h: 568, still: true }, { 'wk-log-v1': [did(thu, 'thu', { id: 5 })] }); p = f.p; ({ slid } = syncing(f, place));
  ok(await can() === 0, 'today cannot be traded once it is done');
  await f.day('sat'); await move(); ok(!(await picks()).some(x => x.startsWith('Today')), 'and no other day can take its place');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('#alt *, .page.on .title *')].every(e => e.getBoundingClientRect().right <= innerWidth + 1)), 'the days to pick from fit the smallest phone');
  await f.shot('swap'); await f.c.close();

  // a mark from the widget on a day whose begun workout has moved on: it is another workout, so the log lists both
  { const marked = Store.standIn(); await Store.widget(marked).mark({ [thu]: week.sat.name });
    f = await start({ place: marked }, { 'wk-place-v1': { at: marked.at, sent: [], told: '' }, 'wk-log-v1': [early(did(thu, 'thu', { id: 7 }), 1)], 'wk-moves-v1': { [thu]: '2027-01-02', '2027-01-02': thu } }); p = f.p; ({ slid, until } = syncing(f, marked));
    await until(async () => thu in (await f.saved('wk-marks-v1') || {})); await f.tap('[data-act=log]'); await slid();
    { const rows = await p.$$eval('.session b.n', a => a.map(x => x.textContent)); ok(rows.length === 2 && rows.includes(week.thu.name) && rows.includes(week.sat.name), 'the log lists what was begun and what the widget marked (' + rows.join('; ') + ')'); }
    await f.c.close(); }

  // days that trade elsewhere while the days to pick from are open: what they offer is old, so they are put away
  const other = Store.standIn(); f = await start({ place: other }, { 'wk-place-v1': { at: other.at, sent: [], told: '' } }); p = f.p; ({ slid, until } = syncing(f, other)); await until(() => other.asked.length); await slid();
  await move(); await Store.write(other, '', { moves: { mapValue: { fields: { '2026-12-30': { stringValue: thu }, [thu]: { stringValue: '2026-12-30' } } } } }, ['moves.`2026-12-30`', `moves.\`${thu}\``]);
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  ok(await until(async () => await p.isHidden('#alt') && await column('thu') === 'Run' && await f.title() === week.wed.name), 'a swap that comes in while the slip is open closes it (' + await f.title() + ')');
  await f.c.close();
});

const found = await Promise.all(parts.filter((_, i) => !process.env.PART || +process.env.PART === i + 1).map(async part => { const a = []; try { await part((c, m) => a.push([c, m])); } catch (e) { a.push([false, 'stopped: ' + e.message.split('\n')[0] + ' ' + (e.stack.match(/run\.mjs:\d+/) || '')]); } return a; }));
found.flat().forEach(([c, m]) => say(c, m));

srv.close();
say(outside.length === 0, 'nothing is loaded from any other site' + (outside.length ? ': ' + outside[0] : ''));
say(!astray.size, `every movement stands at its start until the browser has begun it (${moved} looked at)` + (astray.size ? ', but not: ' + [...astray].join(', ') : ''));
say(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close();
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
