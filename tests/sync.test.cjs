// What the app and the widget tell each other (sync.js), with no screen.
// Run: node --test tests/sync.test.cjs   (FIRESTORE=http://127.0.0.1:port: against Google's emulator)
const test = require('node:test'), is = require('node:assert/strict');
const S = require('../sync.js'), { open, widget, write, AT } = require('./store.cjs');
const session = (id, date, day, more) => ({ id, date, day, name: 'Full body', start: new Date(id).toISOString(), mins: 31, done: true, blocks: [{ name: 'Push-ups', secs: 80, skipped: false, sets: [{ w: null, r: 12 }] }], ...more });

test('the private address is taken as it was pasted, with a line end or a space around it', () => {
  is.equal(S.place(AT), AT); is.equal(S.place(`  ${AT}\n`), AT); is.equal(S.place(AT.replace('(default)', '%28default%29')), AT);
});
test('anything else is not an address', () => {
  for (const s of ['', null, 'hello', 'https://example.com/workout/' + 'a'.repeat(32), AT.replace('https', 'http'), AT.replace('firestore', 'firestore.example'), AT + '/log', AT.replace(/[^/]+$/, 'short'), AT.replace(/[^/]+$/, '')]) is.equal(S.place(s), '', String(s));
});

test('a session counts for the day of the week it was planned on, whenever that week it was done', () => {
  is.equal(S.planned({ date: '2026-12-24', day: 'thu' }), '2026-12-24');
  is.equal(S.planned({ date: '2027-01-03', day: 'mon' }), '2026-12-28'); is.equal(S.planned({ date: '2026-12-28', day: 'sun' }), '2027-01-03');
  is.equal(S.planned({ date: '2027-03-14', day: 'fri' }), '2027-03-12'); // (the clocks change that day)
  is.equal(S.planned({ date: '2026-12-24' }), '2026-12-24');
});

test('two logs become one: every session of both, once, newest first', () => {
  const a = session(3, '2027-01-02', 'sat'), b = session(2, '2026-12-31', 'thu'), c = session(1, '2026-12-29', 'tue');
  is.deepEqual(S.union([a, c], [b, c]), [a, b, c]);
});
test('the log on the phone is never changed by the other one', () => {
  const mine = session(3, '2027-01-02', 'sat'), log = [mine];
  is.equal(S.union(log, [{ ...mine, mins: 99 }]), log);
});
test('what is no session does not get into the log', () => {
  const log = [session(3, '2027-01-02', 'sat')], other = session(4, '2027-01-03', 'sun');
  for (const bad of [null, 'x', {}, { ...other, id: '4' }, { ...other, date: 'today' }, { ...other, mins: '<b>9</b>' }, { ...other, blocks: null }, { ...other, blocks: [null] },
    { ...other, date: '2026-99-99' }, { ...other, date: '2027-02-30' }, { ...other, name: undefined }, { ...other, name: 5 }, { ...other, blocks: [{ secs: 80 }] }, { ...other, blocks: [{ name: 'Rows', sets: 5 }] }, { ...other, blocks: [{ name: 'Rows', sets: [null] }] }]) is.equal(S.union(log, [bad]), log, JSON.stringify(bad));
  is.equal(S.union(log, [other]).length, 2);
});

test('what the widget is told of a day: done or in part, and which of its blocks', () => {
  is.deepEqual(S.board([
    { date: '2026-12-28', part: [], full: false }, { date: '2026-12-29', part: [1, 3, Infinity], full: true },
    { date: '2026-12-30', part: [1, 0, 2], full: true }, { date: '2026-12-31', part: [1, 0, 0], full: false }, { date: '2027-01-01', part: [0, 0], full: false },
  ]), { '2026-12-29': 'done 111', '2026-12-30': 'done 101', '2026-12-31': 'part 100' });
});
test('a finished day stays done when every exercise in it has another name since', () => is.deepEqual(S.board([{ date: '2026-12-29', part: [0, 0], full: true }, { date: '2026-12-30', part: [0, 0], full: false }]), { '2026-12-29': 'done 00' }));
test('a day with every block done is done, also when the session was ended early', () => is.deepEqual(S.board([{ date: '2026-12-29', part: [1, 1], full: false }]), { '2026-12-29': 'done 11' }));

test('what is kept of the marks on the phone is looked at again before it is used', () => {
  is.deepEqual(S.marksOf({ '2026-12-30': 'Strength', '2026-12-29': 'Easy run', '2026-99-99': 'Easy run', someday: 'Easy run', '2026-12-31': false, '2027-01-01': '', '2027-01-02': 7 }), { '2026-12-29': 'Easy run', '2026-12-30': 'Strength' });
  for (const odd of [null, undefined, 'x', 5, ['2026-12-30']]) is.deepEqual(S.marksOf(odd), {}, JSON.stringify(odd));
});

test('an empty place has nothing in it yet, and is told apart from one where nothing is marked', async () => {
  const p = await open(); is.deepEqual(await S.pull(p.at, p.fetch), { none: true, marks: {}, app: {}, moves: {}, first: '', has: [] }); is.deepEqual(await S.entries(p.at, p.fetch), []);
  await S.push(p.at, { app: { '2026-12-29': 'done 111' }, first: '2026-12-24' }, [], p.fetch); is.deepEqual(await S.pull(p.at, p.fetch), { none: false, marks: {}, app: { '2026-12-29': 'done 111' }, moves: {}, first: '2026-12-24', has: [] });
});
test('a log with nothing in it makes the place all the same: the widget cannot be put on the phone before it is there', async () => {
  const p = await open(); await S.push(p.at, { app: {}, first: '' }, [], p.fetch); is.deepEqual(await S.pull(p.at, p.fetch), { none: false, marks: {}, app: {}, moves: {}, first: '', has: [] });
});
test('the widget sees what the app says of the week, and the app what was marked on the widget, and what it was', async () => {
  const p = await open(), w = widget(p);
  await S.push(p.at, { app: { '2026-12-29': 'done 111' }, first: '2026-12-24' }, [], p.fetch); is.deepEqual(await w.sees(), { '2026-12-29': 'done 111' });
  await w.mark({ '2026-12-31': 'Strength', '2026-12-30': 'Easy run' }); is.deepEqual((await S.pull(p.at, p.fetch)).marks, { '2026-12-30': 'Easy run', '2026-12-31': 'Strength' });
});
test('neither of them wipes what the other one wrote', async () => {
  const p = await open(), w = widget(p);
  await w.mark({ '2026-12-30': 'Easy run' }); await S.push(p.at, { app: { '2026-12-29': 'done 111' }, first: '2026-12-24' }, [], p.fetch); await w.mark({ '2026-12-31': 'Strength' });
  is.deepEqual(await w.sees(), { '2026-12-29': 'done 111' }); is.deepEqual(Object.keys((await S.pull(p.at, p.fetch)).marks), ['2026-12-30', '2026-12-31']);
});
test('a mark that was undone is gone', async () => {
  const p = await open(), w = widget(p); await w.mark({ '2026-12-30': 'Easy run', '2026-12-31': 'Strength' }); await w.mark({ '2026-12-31': false });
  is.deepEqual((await S.pull(p.at, p.fetch)).marks, { '2026-12-30': 'Easy run' });
});
test('a mark on something that is no date, or that is no name, is left out', async () => {
  const p = await open(); await widget(p).mark({ '2026-12-30': 'Easy run', someday: 'Easy run', '2026-99-99': 'Easy run' }); await write(p, '', { widget: { mapValue: { fields: { '2026-12-29': { integerValue: '5' }, '2026-12-28': { stringValue: 'x'.repeat(900) } } } } }, ['widget.`2026-12-29`', 'widget.`2026-12-28`']);
  is.deepEqual((await S.pull(p.at, p.fetch)).marks, { '2026-12-30': 'Easy run' });
});
test('a copy of the app that knows less does not wipe what another one told', async () => {
  const p = await open(); await S.push(p.at, { app: { '2026-12-29': 'done 1' }, first: '2026-12-24' }, [], p.fetch); await S.push(p.at, { app: { '2026-12-30': 'part 10' }, first: '' }, [], p.fetch);
  is.deepEqual(await widget(p).sees(), { '2026-12-29': 'done 1', '2026-12-30': 'part 10' }); is.equal((await S.pull(p.at, p.fetch)).first, '2026-12-24');
});
// (in the week of December 28, 2026: Monday 28, Tuesday 29, Thursday 31)
const TRADED = { '2026-12-29': '2026-12-31', '2026-12-31': '2026-12-29' };
test('days that traded places are kept only while every day of the week has one workout', () => {
  is.deepEqual(S.movesOf(TRADED), TRADED); is.deepEqual(S.movesOf({ '2026-12-31': '2026-12-31', '2026-12-29': '2026-12-29' }), { '2026-12-29': '2026-12-29', '2026-12-31': '2026-12-31' });
  for (const odd of [null, undefined, 'x', 5, ['2026-12-29'], { someday: '2026-12-29' }, { '2026-99-99': '2026-99-99' }, { '2026-12-29': 7 }, { '2026-12-29': '2026-12-31' }, // one workout twice
    { '2026-12-29': '2027-01-05', '2027-01-05': '2026-12-29' }]) is.deepEqual(S.movesOf(odd), {}, JSON.stringify(odd)); // two weeks
});
test('a week that cannot be right does not take the others with it', () => is.deepEqual(S.movesOf({ ...TRADED, '2027-01-05': '2027-01-07' }), TRADED));
test('what the place has of them comes in for a week this phone knows nothing of, and only then', () => {
  const next = { '2027-01-05': '2027-01-07', '2027-01-07': '2027-01-05' };
  is.deepEqual(S.bothMoves({}, TRADED), TRADED); is.deepEqual(S.bothMoves(next, TRADED), { ...TRADED, ...next }); is.deepEqual(S.bothMoves(TRADED, {}), TRADED);
  const back = { '2026-12-29': '2026-12-29', '2026-12-31': '2026-12-31' }; // swapped back on this phone: the place still has the old swap
  is.deepEqual(S.bothMoves(back, TRADED), back);
  is.deepEqual(S.bothMoves({ '2026-12-28': '2026-12-30', '2026-12-30': '2026-12-28' }, TRADED), { '2026-12-28': '2026-12-30', '2026-12-30': '2026-12-28' });
});
test('days that traded places are told to the place and come back, and the widget’s marks are left alone', async () => {
  const p = await open(), w = widget(p); await w.mark({ '2026-12-30': 'Easy run' });
  await S.push(p.at, { app: {}, first: '', moves: TRADED }, [], p.fetch); const got = await S.pull(p.at, p.fetch);
  is.deepEqual(got.moves, TRADED); is.deepEqual(got.marks, { '2026-12-30': 'Easy run' });
});
test('a copy of the app that knows of no swap does not wipe the one another told of', async () => {
  const p = await open(); await S.push(p.at, { app: {}, first: '', moves: TRADED }, [], p.fetch); await S.push(p.at, { app: { '2026-12-28': 'done 1' }, first: '' }, [], p.fetch); await S.push(p.at, { app: {}, first: '', moves: {} }, [], p.fetch);
  is.deepEqual((await S.pull(p.at, p.fetch)).moves, TRADED);
});
test('a swap that was taken back is told anew', async () => {
  const p = await open(), back = { '2026-12-29': '2026-12-29', '2026-12-31': '2026-12-31' };
  await S.push(p.at, { app: {}, first: '', moves: TRADED }, [], p.fetch); await S.push(p.at, { app: {}, first: '', moves: back }, [], p.fetch); is.deepEqual((await S.pull(p.at, p.fetch)).moves, back);
});
test('a day that is told again is told anew', async () => {
  const p = await open(), say = w => S.push(p.at, { app: { '2026-12-29': w }, first: '2026-12-24' }, [], p.fetch); await say('part 10'); await say('done 11'); is.deepEqual(await widget(p).sees(), { '2026-12-29': 'done 11' });
});
test('the place says which sessions it has', async () => {
  const p = await open(), a = session(1798000000000, '2026-12-29', 'tue'), b = session(998000000000, '2026-12-30', 'wed'); await S.push(p.at, { app: {}, first: '2026-12-29' }, [a], p.fetch); await S.push(p.at, { app: {}, first: '2026-12-29' }, [b], p.fetch);
  is.deepEqual((await S.pull(p.at, p.fetch)).has, [b.id, a.id]);
  await S.push(p.at, { app: {}, first: '2026-12-29', has: [5] }, [], p.fetch); is.deepEqual((await S.pull(p.at, p.fetch)).has, [5, b.id, a.id]); // (one that is there already can be put on the list later)
});

test('a session comes back from the place as it was', async () => {
  const p = await open(), a = session(1798000000000, '2026-12-29', 'tue'), b = session(1798100000000, '2026-12-30', 'wed', { done: false, blocks: [{ name: 'Row 3/4, "slow" × 2', secs: 0, skipped: true }, { name: 'Easy run', secs: 1500, skipped: false, distance: 2.5 }] });
  await S.push(p.at, { app: {}, first: '2026-12-29' }, [b, a], p.fetch); is.deepEqual((await S.entries(p.at, p.fetch)).sort((x, y) => x.id - y.id), [a, b]);
});
test('a session may be sent again: the answer may have been lost on the way', async () => {
  const p = await open(), a = session(1798000000000, '2026-12-29', 'tue'), say = () => S.push(p.at, { app: {}, first: '2026-12-29' }, [a], p.fetch);
  await say(); await say(); is.deepEqual(await S.entries(p.at, p.fetch), [a]);
});
test('a session that is there cannot be changed', async () => {
  const p = await open(), a = session(1798000000000, '2026-12-29', 'tue'); await S.push(p.at, { app: {}, first: '2026-12-29' }, [a], p.fetch);
  await is.rejects(S.push(p.at, { app: {}, first: '2026-12-29' }, [{ ...a, mins: 99 }], p.fetch), /403/); is.deepEqual(await S.entries(p.at, p.fetch), [a]);
});
test('years of sessions go there, no more than Google takes at once, and come back, not only the first page of them', async () => {
  const p = await open(), all = Array.from({ length: 640 }, (_, i) => session(1798000000000 + i * 86400000, '2026-12-29', 'tue')), sizes = [];
  await S.push(p.at, { app: {}, first: '2026-12-29' }, all, (url, o) => { sizes.push(JSON.parse(o.body).writes.length); return p.fetch(url, o); }); is.ok(Math.max(...sizes) <= 500, sizes.join());
  is.deepEqual((await S.entries(p.at, p.fetch)).map(e => e.id).sort((a, b) => a - b), all.map(e => e.id)); is.equal((await S.pull(p.at, p.fetch)).has.length, 640);
});
test('a document that cannot be read does not keep the others from coming back', async () => {
  const p = await open(), a = session(1798000000000, '2026-12-29', 'tue'); await S.push(p.at, { app: {}, first: '2026-12-29' }, [a], p.fetch);
  await write(p, '/log/1', {}); await write(p, '/log/2', { note: { stringValue: 'x' } }); await write(p, '/log/3', { entry: { stringValue: '{"id":3,"da' } }); await write(p, '/log/4', { entry: { stringValue: 'null' } }); await write(p, '/log/5', { entry: { integerValue: '5' } });
  is.deepEqual(await S.entries(p.at, p.fetch), [a]);
});

test('a wrong address and a dead signal are told apart from an empty place', async () => {
  const p = await open(), wrong = p.at.slice(0, -1) + 'X';
  await is.rejects(S.pull(wrong, p.fetch), /403/); await is.rejects(S.entries(wrong, p.fetch), /403/); await is.rejects(S.push(wrong, { app: {}, first: '' }, [], p.fetch), /403/);
  p.down = true; await is.rejects(S.pull(p.at, p.fetch), /fetch/);
});
test('one request brings what is new, and one sends everything', async () => {
  const p = await open(); await S.push(p.at, { app: { '2026-12-29': 'done 1' }, first: '2026-12-29' }, [session(1, '2026-12-29', 'tue'), session(2, '2026-12-30', 'wed')], p.fetch); is.deepEqual(p.asked, ['POST :commit']);
  await S.pull(p.at, p.fetch); is.equal(p.asked.length, 2);
});
test('a session is sent even if the app is closed right after it, but a whole log is more than a browser takes along', async () => {
  const kept = [], ask = async (url, o) => { kept.push(o.keepalive); return { ok: true, status: 200, json: async () => ({}) }; }, all = Array.from({ length: 300 }, (_, i) => session(1798000000000 + i, '2026-12-29', 'tue'));
  await S.push(AT, { app: {}, first: '2026-12-29' }, all.slice(0, 1), ask); await S.push(AT, { app: {}, first: '2026-12-29' }, all, ask); is.equal(kept[0], true); is.ok(!kept.slice(1).some(k => k));
});
