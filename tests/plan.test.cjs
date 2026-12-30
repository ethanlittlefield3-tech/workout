// The plan as it is published (schedule.json) and what the app works out from it (plan.js), with no screen.
// Run: node --test tests/plan.test.cjs
const test = require('node:test'), is = require('node:assert/strict'), { execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const P = require('../plan.js'), file = path.join(__dirname, '../schedule.json'), S = JSON.parse(fs.readFileSync(file));
const at = d => { const w = P.weekAt(S, d); return [w.i + 1, w.state]; };

test('schedule.json is what plan/plan.py writes', () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'plan-')), 'schedule.json');
  execFileSync('python3', ['-B', path.join(__dirname, '../plan/plan.py'), out]); is.ok(fs.readFileSync(out).equals(fs.readFileSync(file)));
});
test('the week follows the date, Monday to Sunday', () => {
  is.deepEqual(at('2026-12-28'), [1, 'on']); is.deepEqual(at('2027-01-03'), [1, 'on']); is.deepEqual(at('2027-01-04'), [2, 'on']);
  is.deepEqual(at('2027-03-13'), [11, 'on']); is.deepEqual(at('2027-03-14'), [11, 'on']); is.deepEqual(at('2027-03-15'), [12, 'on']); // clocks change on March 14
});
test('before the start it is week 1 to come, after the race the plan is over', () => {
  is.deepEqual(at('2026-12-20'), [1, 'before']); is.deepEqual(at('2027-03-21'), [12, 'on']); is.deepEqual(at('2027-03-22'), [12, 'after']);
  const { before, ...bare } = S; is.equal(P.weekAt(bare, '2026-12-24').state, 'before');
});
test('the days right before the start have workouts of their own, and are not one of the twelve weeks', () => {
  for (const d of ['2026-12-21', '2026-12-24', '2026-12-27']) { const w = P.weekAt(S, d); is.deepEqual([w.i, w.of, w.state], [-1, 12, 'lead']); is.equal(w.days, S.before.days); }
  is.deepEqual(Object.keys(S.before.days), ['thu', 'fri', 'sat', 'sun']); is.equal(S.start, '2026-12-28'); is.equal(S.weeks.length, 12); is.equal(S.weeks[0].days.mon.rest, true);
});
test('those workouts are half an hour or so, with nothing to lift, and easier than week 1', () => {
  const days = Object.values(S.before.days), all = days.flatMap(d => d.blocks), rounds = d => (d.blocks.find(b => b.name === 'Easy run') || {}).rounds;
  for (const d of days) { is.ok(d.min > 15 && d.min <= 32, d.name + ' ' + d.min); is.ok(d.met > 0); }
  for (const b of all) { is.ok(!(b.log || []).includes('weight'), b.name); is.ok(!b.max && !b.of, b.name + ' waits for the best set'); }
  const ran = days.map(rounds).filter(Boolean), first = Object.values(S.weeks[0].days).map(d => rounds({ blocks: [], ...d })).find(Boolean);
  is.ok(ran.length && ran.every((r, i) => r < first && (!i || r > ran[i - 1])), ran + ' before ' + first);
});
const WEEK = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'], names = d => ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map(k => (d[k] || {}).name || (d[k] ? 'rest' : '-'));
test('two days of a week trade workouts, and the plan itself stays as it is', () => {
  const days = S.weeks[0].days, was = JSON.stringify(days), m = P.swap({}, WEEK[1], WEEK[3]), got = P.moved(days, WEEK, m);
  is.equal(got.days.tue, days.thu); is.equal(got.days.thu, days.tue); is.equal(got.days.wed, days.wed); is.deepEqual(got.from, { tue: 'thu', thu: 'tue' }); is.equal(JSON.stringify(days), was);
});
test('a rest day trades like any other', () => { const days = S.weeks[0].days, got = P.moved(days, WEEK, P.swap({}, WEEK[0], WEEK[1])); is.equal(got.days.mon, days.tue); is.equal(got.days.tue.rest, true); });
test('swapping the same two again puts both back', () => {
  const days = S.weeks[0].days, got = P.moved(days, WEEK, P.swap(P.swap({}, WEEK[1], WEEK[3]), WEEK[1], WEEK[3]));
  is.deepEqual(got.days, days); is.deepEqual(got.from, {});
});
test('after any number of swaps every workout of the week is still there, once', () => {
  const days = S.weeks[0].days; let m = {};
  for (const [a, b] of [[1, 3], [3, 5], [0, 1], [6, 2], [5, 0], [1, 1]]) m = P.swap(m, WEEK[a], WEEK[b]);
  is.deepEqual(names(P.moved(days, WEEK, m).days).sort(), names(days).sort());
});
test('a swap in one week changes no other week', () => { const next = WEEK.map(d => new Date(Date.parse(d) + 6048e5).toISOString().slice(0, 10)); is.deepEqual(P.moved(S.weeks[1].days, next, P.swap({}, WEEK[1], WEEK[3])), { days: S.weeks[1].days, from: {} }); });
test('a rest day that is a rest day after two swaps does not say that it moved', () => {
  const next = WEEK.map(d => new Date(Date.parse(d) + 6048e5).toISOString().slice(0, 10)), days = S.weeks[1].days; // (week 2 rests on Saturday and Sunday)
  const got = P.moved(days, next, P.swap(P.swap({}, next[0], next[5]), next[5], next[6]));
  is.deepEqual(names(got.days), ['rest', 'Upper body and core', 'Easy run', 'Strength', 'Long run', 'rest', 'Legs and jumps'].map(n => (n === 'rest' ? 'Rest' : n))); is.deepEqual(got.from, { mon: 'sat', sun: 'mon' });
});
test('a file with one repeating week still works', () => is.equal(P.weekAt({ days: { mon: {} } }, '2030-01-01').state, 'on'));
test('race day is in the plan on March 21', () => is.equal(P.weekAt(S, '2027-03-21').days.sun.blocks[1].miles, 13.1));
test('every week has a rest day, and its stretch takes about 8 minutes', () => {
  is.equal(S.weeks.every(w => Object.values(w.days).some(d => d.rest)), true); is.equal(S.weeks.slice(1, 11).every(w => w.days.sun.rest), true);
  const t = S.restDay.blocks.reduce((a, b) => a + b.seconds + (b.restAfter || 0), 0); is.ok(t > 300 && t < 600, t + ' seconds');
});
test('a long run is never more than a mile longer than the longest one before it, until the race', () => {
  const run = S.weeks.slice(0, 11).map(w => Math.max(0, ...Object.values(w.days).flatMap(d => d.blocks || []).map(b => b.miles || 0)));
  is.deepEqual(run, [3, 4, 5, 4, 6, 7, 8, 9, 0, 10, 6]); let top = 3; for (const m of run) { is.ok(m <= top + 1, m + ' after ' + top); top = Math.max(top, m); }
});
test('pull-ups and push-ups are tested before any set that needs the best set', () => {
  const names = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].flatMap(k => S.weeks[0].days[k].blocks || []); const first = names.findIndex(b => b.of), test = names.findLastIndex(b => b.max); is.ok(test < first);
});
test('sets follow the newest best set in the log, or a stand-in until there is one', () => {
  const b = { name: 'Pull-ups', reps: 5, of: 'Pull-ups, best set', share: 0.65 }, best = (r, skipped) => ({ blocks: [{ name: 'Pull-ups, best set', skipped, sets: [{ r }] }] });
  is.equal(P.repsFor(b, []), 5); is.equal(P.repsFor(b, [best(12), best(8)]), 8);
  is.equal(P.repsFor(b, [best(0, true), best(10)]), 7); is.equal(P.repsFor({ reps: 8 }, [best(12)]), 8); is.equal(P.repsFor(b, [best(1)]), 1);
});
test('every lift, drill, run and stretch has another way to do it', () => {
  const plain = new Set(['Cool-down walk', 'Warm-up walk', 'Stretch', 'Half marathon']);
  for (const w of [...S.weeks, S.before, { days: { r: S.restDay } }]) for (const d of Object.values(w.days)) for (const b of d.blocks || []) for (const x of b.items || [b])
    if (!plain.has(x.name)) { const s = P.swapsFor(S, x.name); is.ok(s && s.length && s.every(p => p.length === 2 && p[0] && p[1]), x.name); }
});
test('food: a made-up person, worked out by hand', () => {
  // 154.32 lb is 70 kg, 70 in is 177.8 cm: resting 700 + 1111.25 - 150 + 5 = 1666.25, by 1.4 is 2332.75, with 360 extra 2692.75
  const f = P.food({ sex: 'male', age: 30, inches: 70, lb: 154.3236 }, { mon: { met: 7 }, sat: { met: 14 } });
  is.equal(f.day, 2900); is.equal(f.week, 20300); is.equal(f.work, 1450); is.deepEqual(f.top, { key: 'sat', kcal: 3650 }); is.deepEqual(f.protein, [100, 140]);
  is.equal(P.food({ sex: 'female', age: 30, inches: 70, lb: 154.3236 }, {}).day, 2450); 
  for (const half of [{ age: 30, inches: 70 }, { age: 3, inches: 70, lb: 154 }, { age: 30, inches: 60 + 1200, lb: 154 }]) is.equal(P.food({ sex: 'male', ...half }, {}), null);
});
test('more running means more food', () => { const b = { sex: 'male', age: 40, inches: 68, lb: 160 }; is.ok(P.food(b, S.weeks[9].days).day > P.food(b, S.weeks[0].days).day); });
test('weekday workouts take an hour at most, with the minutes in the file', () => {
  for (const w of S.weeks) for (const k in w.days) { const d = w.days[k]; if (d.rest) continue; is.ok(d.min > 0, d.name); if (!/sat|sun/.test(k) && !d.blocks.some(b => b.miles)) is.ok(d.min <= 60, d.name + ' ' + d.min); }
});
test('nothing about a person is in the file', () => is.doesNotMatch(JSON.stringify(S), /weigh(s|ed) \d|years old|\d+ ?(kg|kcal|calories)/i));
