// Plays a whole Monday at phone size on a clock moved by hand, then checks the log; then the week, the timer's odd
// corners, and what an older version left behind on the phone.
// Run: node tests/run.mjs   (serves the app folder itself; SHOTS=folder saves pictures, PART=1 to 8 plays one part;
// parts 1 to 5 play the made-up week in tests/sample.json, 6 to 8 the plan itself, 8 with the private place played too)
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
const shots = process.env.SHOTS, errs = [], outside = [];
const b = await chromium.launch();

// A phone. Everything on it is asked for through what a person sees or taps; `at` sets its clock, `keep` its storage.
async function phone({ at, keep, plan = sample, w = 390, h = 844, still = false, place } = {}) {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, serviceWorkers: 'block', reducedMotion: still ? 'reduce' : 'no-preference' });
  const p = await c.newPage(); p.setDefaultTimeout(8000);
  p.on('pageerror', e => errs.push(e.message)); p.on('request', r => { if (!r.url().startsWith(url) && !r.url().startsWith('blob:') && !(place && r.url().startsWith(Store.HOST))) outside.push(r.url()); });
  await c.route('**/schedule.json', q => q.fulfill({ json: plan }));
  if (place) await c.route(Store.HOST + '**', async q => { const r = q.request(), x = await place.fetch(r.url(), { method: r.method(), body: r.postData() || undefined }).catch(() => null); // (what it answers is allowed to any page, as Google's servers do)
    await (x ? q.fulfill({ status: x.status, headers: { 'access-control-allow-origin': '*' }, json: await x.json() }) : q.abort('internetdisconnected')).catch(() => {}); });
  if (keep) await p.addInitScript(k => { if (!sessionStorage.kept) { sessionStorage.kept = 1; for (const n in k) localStorage.setItem(n, JSON.stringify(k[n])); } }, keep);
  await p.clock.install({ time: new Date(at) });
  const text = s => p.textContent(s).then(t => t.trim());
  const f = {
    p, c, text,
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
    drop: async min => { await p.evaluate(ms => { const r = JSON.parse(localStorage.getItem('wk-run-v1')); r.s0 -= ms; r.t0 -= ms; localStorage.setItem('wk-run-v1', JSON.stringify(r)); }, min * 60000); await p.reload(); await f.there(); }, // the phone throws the app out, and it is opened again later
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
  await f.c.close();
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
parts.push(async ok => {
  const place = Store.standIn(), w = Store.widget(place), week = real.weeks[0].days, slid = () => p.waitForTimeout(600), bar = (k, s) => week[k].blocks.map(() => s).join(' ');
  const did = (date, day, more) => ({ id: Date.parse(date + 'T07:00:00'), date, day, name: week[day].name, start: new Date(date + 'T07:00:00').toISOString(), mins: 40, done: true, blocks: week[day].blocks.map(b => ({ name: b.name, secs: 300, skipped: false })), ...more });
  const tue = did('2026-12-29', 'tue'), body = { lb: '161', ft: '5', in: '9', age: '31', sex: 'male' };
  let f = await phone({ at: '2026-12-31T09:00:00', plan: real, keep: { 'wk-log-v1': [tue], 'wk-body-v1': body }, place }), { p } = f;
  const log = async () => { await f.tap('[data-act=log]'); await slid(); }, back = async () => { await p.tap('#k-log [data-act=week]'); await slid(); }, there = k => [...place.docs.keys()].filter(x => x.includes('/log/')).length === k;
  const until = async (what, ms = 4000) => { for (const end = Date.now() + ms; Date.now() < end; await p.waitForTimeout(40)) if (await what()) return true; return false; }; // (the place answers in its own time)
  const again = () => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))), paste = async s => { await p.fill('[data-place]', s); };
  const said = s => until(async () => (await f.text('#say')) === s && await p.evaluate(() => document.querySelector('#say').classList.contains('on')));

  await f.open(); ok(await f.bars('wed') === bar('wed', 'miss') && !place.asked.length, 'without the address the app talks to nobody, and knows nothing of the widget');
  await log(); await f.shot('sync-before'); ok(await p.isVisible('[data-place]') && !await p.locator('#synced').count(), 'the log page asks for the private address');
  await paste('https://example.com/something'); await p.press('[data-place]', 'Enter'); ok(await said('That is not the private address') && await p.inputValue('[data-place]') === '' && !place.asked.length, 'anything else is turned down, and asked nothing');
  await paste(place.at.slice(0, -1) + 'X'); ok(await said('That address was refused') && !await f.saved('wk-place-v1'), 'so is an address that the place does not know');
  place.down = true; await paste(place.at); ok(await said('No signal. Paste it once more later.') && !await f.saved('wk-place-v1'), 'with no signal it says so'); place.down = false;

  await w.mark(['2026-12-30', true]); await paste('  ' + place.at + '\n');
  ok(await until(async () => await p.locator('#synced').count() && await f.text('#synced') === 'Today, 9:00 AM'), 'the right one is taken at once, and it says when the two last met'); await slid(); await f.shot('sync-after');
  ok(await p.inputValue('[data-place]') === '' && !(await p.content()).includes(place.at.slice(-20)), 'the address is not left on the screen');
  ok(there(1) && JSON.parse([...place.docs.values()][1].entry.stringValue).name === tue.name, 'the sessions on the phone are in the private place');
  ok(JSON.stringify(await w.sees()) === JSON.stringify({ '2026-12-29': 'done ' + '1'.repeat(week.tue.blocks.length) }), 'the widget is told which day was done, block by block');
  ok(!/161|"31"|male|lb"/.test(JSON.stringify([...place.docs])), 'the body numbers are not in it');
  ok(await p.getAttribute('[data-date="2026-12-30"]', 'class') === 'did', 'a day marked on the widget counts as trained in the month');
  const rows = await p.$$eval('.session', a => a.map(x => x.textContent.replace(/\s+/g, ' ').trim())); ok(rows.length === 2 && rows[0].startsWith(week.wed.name) && rows[0].endsWith('Done on the widget') && (await f.text('#log .sub')).startsWith('2 sessions'), 'and is among the sessions, under the name the plan has for it (' + rows[0] + ')');
  await p.evaluate(() => { navigator.clipboard.writeText = t => { window.sent = t; return Promise.resolve(); }; }); await p.tap('[data-act=copy]'); await p.waitForFunction(() => window.sent);
  const sent = JSON.parse(await p.evaluate(() => window.sent)); ok(sent.sessions.length === 1 && sent.doneOnWidget.join() === '2026-12-30' && !JSON.stringify(sent).includes('firestore'), 'the log that is sent has it too, and never the address');
  await back(); ok(await f.bars('wed') === bar('wed', 'done') && await f.bars('tue') === bar('tue', 'done'), 'the week shows it done');
  await f.day('wed'); await f.shot('sync-day'); ok((await f.sub()).startsWith('Done on the widget') && await p.textContent('#start') === 'Start again', 'and its page says where');

  // a day is opened again on the widget; the app is told when it comes back into view
  await w.mark(['2026-12-30', false], ['2026-12-31', true], ['2026-12-24', true]); place.asked.length = 0; await again();
  ok(await until(async () => await f.bars('wed') === bar('wed', 'miss') && await f.bars('thu') === bar('thu', 'done')), 'what changed on the widget is there when the app is opened again');
  ok(place.asked.length === 1, 'for one question, when the app has nothing to say (' + place.asked + ')');
  await w.mark(['2026-12-31', false]); place.down = true; await p.reload(); await f.there(); ok(await f.bars('thu') === bar('thu', 'done'), 'with no signal it shows what it last knew');

  // a session, done with no signal
  await f.day('thu'); await f.start(); await f.step('#main'); await p.tap('#end'); await p.tap('#end'); await f.drawn();
  ok((await f.saved('wk-log-v1')).length === 2 && there(1), 'a session done with no signal is saved on the phone');
  place.down = false; await p.evaluate(() => window.dispatchEvent(new Event('online'))); const bits = await until(() => there(2)) && (await w.sees())['2026-12-31'];
  ok(bits === 'part 1' + '0'.repeat(week.thu.blocks.length - 1), 'and goes to the place as soon as there is one, with the block that was done (' + bits + ')');
  await f.start(); place.asked.length = 0; for (let i = 0; i < 80 && await p.isVisible('#run'); i++) { if (await p.locator('#f-r').count() && !await p.inputValue('#f-r')) await p.fill('#f-r', '9'); await f.step('#main'); }
  ok(await until(() => there(3)) && (await w.sees())['2026-12-31'] === 'done ' + '1'.repeat(week.thu.blocks.length), 'a session that is finished in the app is done on the widget');
  ok(place.asked[0].startsWith('POST'), 'and is sent before anything is asked');
  ok([...place.docs.values()].find(x => x.first).first.stringValue === '2026-12-29', 'the widget is told the first day of the log, not of its own marks');
  await f.c.close();

  // a new phone: the log comes back out of the place
  f = await phone({ at: '2027-01-01T18:00:00', plan: real, place }); p = f.p; await f.open(); await log(); ok((await f.text('#log')).includes('Nothing logged yet'), 'a new phone knows nothing');
  await paste(place.at); ok(await until(async () => (await p.locator('.session').count()) === 4) && (await f.saved('wk-log-v1')).length === 3, 'the address brings the whole log back, and the day that was marked'); const n = place.docs.size;
  await back(); ok(await f.bars('tue') === bar('tue', 'done') && await f.bars('thu') === bar('thu', 'done'), 'and the week with it'); ok(place.docs.size === n, 'without a session written twice');
  place.slow = 500; await until(async () => !await p.evaluate(() => document.querySelector('#say').classList.contains('on'))); await log(); await paste(place.at); ok(await said('Synced with the widget'), 'an address that is pasted while the app is asking is not lost'); place.slow = 0; await back();
  // the place is locked with another key: the app says so, and goes on
  const key = place.docs; place.fetch = async () => ({ ok: false, status: 403, json: async () => ({}) }); await again(); await log();
  ok(await until(async () => (await f.text('#log')).includes('The private address was refused')), 'a key that was changed is told on the log page'); await f.shot('sync-refused'); ok(key.size === n, 'and nothing is lost');
  await f.c.close();

  // a phone with nothing logged yet
  const bare = Store.standIn(); f = await phone({ at: '2026-12-24T09:00:00', plan: real, place: bare }); p = f.p; await f.open(); await log(); await paste(bare.at); ok(await said('Synced with the widget'), 'an empty log can be synced too');
  ok(JSON.stringify([...bare.docs.values()]) === '[{"app":{"mapValue":{"fields":{}}},"first":{"stringValue":""}}]', 'and the widget is told that there is no first day yet (' + JSON.stringify([...bare.docs.values()]) + ')');
  await f.c.close();
});

const found = await Promise.all(parts.filter((_, i) => !process.env.PART || +process.env.PART === i + 1).map(async part => { const a = []; try { await part((c, m) => a.push([c, m])); } catch (e) { a.push([false, 'stopped: ' + e.message.split('\n')[0] + ' ' + (e.stack.match(/run\.mjs:\d+/) || '')]); } return a; }));
found.flat().forEach(([c, m]) => say(c, m));

srv.close();
say(outside.length === 0, 'nothing is loaded from any other site' + (outside.length ? ': ' + outside[0] : ''));
say(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close();
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
