// What the app and the widget tell each other, with no screen in it. They meet in the owner's private place, a Firestore
// database in the owner's own Google account: one small document that both read (`widget` is written by the widget, all
// else by the app, so neither can wipe the other's word), and under it the log, a document for each session. The address
// of that place is the only key to it. It is pasted in on the phone and stays there: this repository is public.
// (tests/sync.test.cjs; the rules of the place are in tests/store.cjs)
(function (root) {
  'use strict';
  const ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], DAY = 86400000;
  const PLACE = /^https:\/\/firestore\.googleapis\.com\/v1\/projects\/[a-z][a-z0-9-]+\/databases\/\(default\)\/documents\/workout\/[A-Za-z0-9]{24,}$/;

  // The address as it was pasted, or '' if it is not one.
  const place = text => { const s = String(text == null ? '' : text).replace(/\s+/g, '').replace(/%28/g, '(').replace(/%29/g, ')'); return PLACE.test(s) ? s : ''; };

  // The day of the plan a session was for: any day of a week can be done on any other day of it.
  function planned(e) {
    const [y, m, d] = e.date.split('-').map(Number), day = Date.UTC(y, m - 1, d) / DAY, i = ORDER.indexOf(e.day);
    return i < 0 ? e.date : new Date((day - (day + 3) % 7 + i) * DAY).toISOString().slice(0, 10); // (1970 began on a Thursday)
  }

  // What comes from outside is checked before it gets into the log or to the screen: one odd entry in there would keep the
  // app from ever drawing it again. A date has to be a day that exists.
  const isDate = d => { const t = /^\d{4}-\d\d-\d\d$/.test(d) ? Date.parse(d + 'T00:00Z') : NaN; return !isNaN(t) && new Date(t).toISOString().slice(0, 10) === d; };
  const isBlock = b => !!b && typeof b.name === 'string' && (b.sets == null || (Array.isArray(b.sets) && b.sets.every(s => !!s && typeof s === 'object')));
  const isSession = e => !!e && Number.isFinite(e.id) && typeof e.name === 'string' && isDate(e.date) && Number.isFinite(e.mins) && Array.isArray(e.blocks) && e.blocks.every(isBlock);
  // The days that were marked on the widget, each with the name its session had then.
  const marksOf = m => Object.fromEntries(Object.entries(m || {}).filter(([d, name]) => isDate(d) && typeof name === 'string' && name && name.length < 200).sort());

  // The days that traded places (plan.js), by date. Only a week that is whole counts: the same days, each once.
  const monday = d => { const t = Date.parse(d + 'T00:00Z'); return new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10); };
  function movesOf(m) {
    const weeks = {}, out = {};
    for (const [d, from] of Object.entries(m || {}).sort()) if (isDate(d) && isDate(from)) (weeks[monday(d)] = weeks[monday(d)] || []).push([d, from]);
    for (const week of Object.values(weeks)) if (week.map(x => x[0]).join() === week.map(x => x[1]).sort().join()) Object.assign(out, Object.fromEntries(week));
    return out;
  }
  // What the place has of them comes in for the weeks that this phone knows nothing of (a new one, or one put back).
  function bothMoves(mine, theirs) {
    const have = new Set(Object.keys(mine).map(monday));
    return movesOf({ ...Object.fromEntries(Object.entries(theirs).filter(([d]) => !have.has(monday(d)))), ...mine });
  }

  // Both logs as one. What is on the phone stays as it is: the other one only adds the sessions it does not have.
  function union(mine, theirs) {
    const have = new Set(mine.map(e => e.id)), more = theirs.filter(e => isSession(e) && !have.has(e.id));
    return more.length ? [...mine, ...more].sort((a, b) => b.id - a.id) : mine;
  }

  // What the widget is told of a week. `part`: how much of each block was done, `full`: a session of that day was finished.
  const board = days => Object.fromEntries(days.filter(d => d.full || d.part.some(n => n)).map(d => [d.date, `${d.full || d.part.every(n => n) ? 'done' : 'part'} ${d.part.map(n => (n ? 1 : 0)).join('')}`]));

  // ---- the place ----
  const text = s => ({ stringValue: s }), fields = v => (v && v.mapValue && v.mapValue.fields) || {}, map = (keys, value) => ({ mapValue: { fields: Object.fromEntries(keys.map(k => [k, value(k)])) } });
  const fail = r => { throw new Error('HTTP ' + r.status); };

  // The document: the marks, the app's words as they stand there, and the sessions that are in its log. `none`: the right
  // address, and nothing is there (yet).
  async function pull(at, ask) {
    const r = await ask(at), none = r.status === 404; if (!r.ok && !none) fail(r);
    const f = none ? {} : (await r.json()).fields || {}, words = k => Object.fromEntries(Object.entries(fields(f[k])).map(([d, v]) => [d, v && v.stringValue]));
    return { none, marks: marksOf(words('widget')), app: words('app'), moves: movesOf(words('moves')), first: (f.first && f.first.stringValue) || '', has: Object.keys(fields(f.has)).map(Number).filter(Number.isFinite).sort((a, b) => a - b) };
  }
  async function entries(at, ask) {
    const all = []; let next = '';
    do {
      const r = await ask(`${at}/log?pageSize=300${next && '&pageToken=' + encodeURIComponent(next)}`); if (!r.ok) fail(r);
      const got = await r.json(); next = got.nextPageToken || '';
      for (const d of got.documents || []) { let e = null; try { e = JSON.parse(d.fields.entry.stringValue); } catch (x) { /* made by hand, or cut off: the others still count */ } if (isSession(e)) all.push(e); }
    } while (next);
    return all;
  }
  // Everything in one request, which the phone still sends when the app is closed right after it (`keepalive`, up to 64 KB).
  // It names only the days and the sessions that this phone knows of, so it never wipes what another one told. (Google takes
  // 500 writes at once. The document is made if it is not there, also by a log with nothing in it.)
  async function push(at, { app, first, has, moves = {} }, sessions, ask) {
    const name = at.slice(at.indexOf('projects/')), days = Object.keys(app), swapped = Object.keys(moves), ids = has || sessions.map(e => e.id), log = sessions.map(e => ({ update: { name: `${name}/log/${e.id}`, fields: { entry: text(JSON.stringify(e)) } } }));
    const commit = async writes => { const body = JSON.stringify({ writes }), r = await ask(at.replace(/\/workout\/[^/]+$/, ':commit'), { method: 'POST', body, keepalive: body.length < 5e4 }); if (!r.ok) fail(r); };
    while (log.length > 400) await commit(log.splice(0, 400));
    await commit([{ update: { name, fields: { app: map(days, d => text(app[d])), ...(swapped.length ? { moves: map(swapped, d => text(moves[d])) } : {}), ...(first ? { first: text(first) } : {}), has: map(ids, () => ({ booleanValue: true })) } }, updateMask: { fieldPaths: [...days.map(d => 'app.`' + d + '`'), ...swapped.map(d => 'moves.`' + d + '`'), ...(first ? ['first'] : []), ...ids.map(id => 'has.`' + id + '`')] } }, ...log]);
  }

  const api = { place, planned, marksOf, movesOf, bothMoves, union, board, pull, entries, push };
  if (typeof module !== 'undefined') module.exports = api; else root.Sync = api;
})(this);
