// What the app and the widget tell each other (sync.js), with no screen.
// Run: node --test tests/sync.test.cjs   (FIRESTORE=http://127.0.0.1:port: against Google's emulator)
const test = require('node:test'), is = require('node:assert/strict');
const S = require('../sync.js'), { open, widget, AT } = require('./store.cjs');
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
  for (const bad of [null, 'x', {}, { ...other, id: '4' }, { ...other, date: 'today' }, { ...other, mins: '<b>9</b>' }, { ...other, blocks: null }, { ...other, blocks: [null] }]) is.equal(S.union(log, [bad]), log, JSON.stringify(bad));
  is.equal(S.union(log, [other]).length, 2);
});

test('what the widget is told of a day: done or in part, and which of its blocks', () => {
  is.deepEqual(S.board([
    { date: '2026-12-28', part: [], full: false }, { date: '2026-12-29', part: [1, 3, Infinity], full: true },
    { date: '2026-12-30', part: [1, 0, 2], full: true }, { date: '2026-12-31', part: [1, 0, 0], full: false }, { date: '2027-01-01', part: [0, 0], full: false },
  ]), { '2026-12-29': 'done 111', '2026-12-30': 'done 101', '2026-12-31': 'part 100' });
});
test('a day with every block done is done, also when the session was ended early', () => is.deepEqual(S.board([{ date: '2026-12-29', part: [1, 1], full: false }]), { '2026-12-29': 'done 11' }));

test('an empty place has nothing in it yet', async () => {
  const p = await open(); is.deepEqual(await S.pull(p.at, p.fetch), { marks: [] }); is.deepEqual(await S.entries(p.at, p.fetch), []);
});
test('the widget sees what the app says of the week, and the app what was marked on the widget', async () => {
  const p = await open(), w = widget(p);
  await S.push(p.at, { app: { '2026-12-29': 'done 111' }, first: '2026-12-24' }, [], p.fetch); is.deepEqual(await w.sees(), { '2026-12-29': 'done 111' });
  await w.mark(['2026-12-31', true], ['2026-12-30', true]); is.deepEqual(await S.pull(p.at, p.fetch), { marks: ['2026-12-30', '2026-12-31'] });
});
test('neither of them wipes what the other one wrote', async () => {
  const p = await open(), w = widget(p);
  await w.mark(['2026-12-30', true]); await S.push(p.at, { app: { '2026-12-29': 'done 111' }, first: '2026-12-24' }, [], p.fetch); await w.mark(['2026-12-31', true]);
  is.deepEqual(await w.sees(), { '2026-12-29': 'done 111' }); is.deepEqual((await S.pull(p.at, p.fetch)).marks, ['2026-12-30', '2026-12-31']);
});
test('a mark that was undone is gone', async () => {
  const p = await open(), w = widget(p); await w.mark(['2026-12-30', true], ['2026-12-31', true]); await w.mark(['2026-12-31', false]);
  is.deepEqual((await S.pull(p.at, p.fetch)).marks, ['2026-12-30']);
});
test('a mark on something that is no date is left out', async () => {
  const p = await open(); await widget(p).mark(['2026-12-30', true], ['someday', true]); is.deepEqual((await S.pull(p.at, p.fetch)).marks, ['2026-12-30']);
});
test('the week that is told replaces the one before it', async () => {
  const p = await open(); await S.push(p.at, { app: { '2027-01-02': 'done 1' }, first: '2026-12-24' }, [], p.fetch); await S.push(p.at, { app: { '2027-01-05': 'part 10' }, first: '2026-12-24' }, [], p.fetch);
  is.deepEqual(await widget(p).sees(), { '2027-01-05': 'part 10' });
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
test('years of sessions come back, not only the first page of them', async () => {
  const p = await open(), all = Array.from({ length: 640 }, (_, i) => session(1798000000000 + i * 86400000, '2026-12-29', 'tue'));
  for (let i = 0; i < all.length; i += 160) await S.push(p.at, { app: {}, first: '2026-12-29' }, all.slice(i, i + 160), p.fetch);
  is.deepEqual((await S.entries(p.at, p.fetch)).map(e => e.id).sort((a, b) => a - b), all.map(e => e.id));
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
