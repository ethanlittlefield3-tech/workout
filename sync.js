// What the app and the widget tell each other, with no screen in it. They meet in the owner's private place, a Firestore
// database in the owner's own Google account: one small document that both read (`app` is written by the app, `widget`
// by the widget, so neither can wipe the other's word), and under it the log, a document for each session. The address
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

  // Both logs as one. What is on the phone stays as it is: the other one only adds the sessions it does not have, and
  // nothing that is no session (what comes from outside is checked before it gets to the screen).
  const isDate = d => /^\d{4}-\d\d-\d\d$/.test(d), isSession = e => !!e && Number.isFinite(e.id) && isDate(e.date) && Number.isFinite(e.mins) && Array.isArray(e.blocks) && e.blocks.every(b => b && typeof b === 'object');
  function union(mine, theirs) {
    const have = new Set(mine.map(e => e.id)), more = theirs.filter(e => isSession(e) && !have.has(e.id));
    return more.length ? [...mine, ...more].sort((a, b) => b.id - a.id) : mine;
  }

  // What the widget is told of a week. `part`: how much of each block was done, `full`: a session of that day was finished.
  const board = days => Object.fromEntries(days.filter(d => d.part.some(n => n)).map(d => [d.date, `${d.full || d.part.every(n => n) ? 'done' : 'part'} ${d.part.map(n => (n ? 1 : 0)).join('')}`]));

  // ---- the place ----
  const text = s => ({ stringValue: s }), fields = v => (v && v.mapValue && v.mapValue.fields) || {};
  const fail = r => { throw new Error('HTTP ' + r.status); };

  async function pull(at, ask) {
    const r = await ask(at); if (r.status === 404) return { marks: [] }; if (!r.ok) fail(r); // (404: the right address, and nothing there yet)
    const marks = fields(((await r.json()).fields || {}).widget);
    return { marks: Object.keys(marks).filter(d => isDate(d) && marks[d].booleanValue).sort() };
  }
  async function entries(at, ask) {
    const all = []; let next = '';
    do {
      const r = await ask(`${at}/log?pageSize=300${next && '&pageToken=' + encodeURIComponent(next)}`); if (!r.ok) fail(r);
      const got = await r.json(); next = got.nextPageToken || '';
      for (const d of got.documents || []) all.push(JSON.parse(d.fields.entry.stringValue));
    } while (next);
    return all;
  }
  // Everything in one request, which the phone still sends when the app is closed right after it (`keepalive`, up to 64 KB).
  async function push(at, { app, first }, sessions, ask) {
    const name = at.slice(at.indexOf('projects/')), days = Object.fromEntries(Object.entries(app).map(([d, s]) => [d, text(s)]));
    const body = JSON.stringify({ writes: [{ update: { name, fields: { app: { mapValue: { fields: days } }, first: text(first) } }, updateMask: { fieldPaths: ['app', 'first'] } },
      ...sessions.map(e => ({ update: { name: `${name}/log/${e.id}`, fields: { entry: text(JSON.stringify(e)) } } }))] });
    const r = await ask(at.replace(/\/workout\/[^/]+$/, ':commit'), { method: 'POST', body, keepalive: body.length < 5e4 }); if (!r.ok) fail(r);
  }

  const api = { place, planned, union, board, pull, entries, push };
  if (typeof module !== 'undefined') module.exports = api; else root.Sync = api;
})(this);
