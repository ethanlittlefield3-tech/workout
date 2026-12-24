// Plays a whole Monday at phone size on a clock moved by hand, then checks the log; then the week, the timer's odd
// corners, and what an older version left behind on the phone.
// Run: node tests/run.mjs   (serves the app folder itself; SHOTS=folder saves pictures, PART=1 to 5 plays one part)
import { createRequire } from 'module';
import http from 'http'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => { let p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (q.url === '/' || q.url.startsWith('/?')) p = path.join(root, 'index.html');
  fs.readFile(p, (e, d) => { if (e) { s.writeHead(404); s.end(); } else { s.writeHead(200, { 'content-type': types[path.extname(p)] || 'text/plain' }); s.end(d); } }); });
await new Promise(r => srv.listen(0, r)); const url = `http://localhost:${srv.address().port}/`;
let fails = 0; const say = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const shots = process.env.SHOTS, errs = [], outside = [];
const b = await chromium.launch();

// A phone. Everything on it is asked for through what a person sees or taps; `at` sets its clock, `keep` its storage.
async function phone({ at, keep, plan, w = 390, h = 844, still = false } = {}) {
  const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, serviceWorkers: 'block', reducedMotion: still ? 'reduce' : 'no-preference' });
  const p = await c.newPage(); p.setDefaultTimeout(8000);
  p.on('pageerror', e => errs.push(e.message)); p.on('request', r => { if (!r.url().startsWith(url) && !r.url().startsWith('blob:')) outside.push(r.url()); });
  if (plan) await c.route('**/schedule.json', q => q.fulfill({ json: plan }));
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
      const s = r.steps[r.i]; return n && n.textContent === (s.kind === 'rest' ? 'Rest' : s.name) && document.querySelector('#who').textContent.includes(','); }); await p.waitForTimeout(360); },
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
  await f.day('wed'); ok(await f.title() === 'Rest day' && (await f.sub()).startsWith('Thursday: Pull day, 5 blocks') && !(await p.isVisible('#start')), 'a rest day says what comes after it and cannot be started');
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

const found = await Promise.all(parts.filter((_, i) => !process.env.PART || +process.env.PART === i + 1).map(async part => { const a = []; try { await part((c, m) => a.push([c, m])); } catch (e) { a.push([false, 'stopped: ' + e.message.split('\n')[0] + ' ' + (e.stack.match(/run\.mjs:\d+/) || '')]); } return a; }));
found.flat().forEach(([c, m]) => say(c, m));

srv.close();
say(outside.length === 0, 'nothing is loaded from any other site' + (outside.length ? ': ' + outside[0] : ''));
say(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await b.close();
console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
