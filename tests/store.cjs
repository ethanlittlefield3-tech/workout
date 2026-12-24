// The owner's private place, played for the tests: the few requests that the app and the widget make to a Firestore
// database, answered as Google's servers answer them, and the rules that guard it. With FIRESTORE=http://127.0.0.1:port
// the same tests talk to Google's own emulator in its place, so that this copy cannot drift from the real thing.
const HOST = 'https://firestore.googleapis.com/v1/', PROJECT = 'made-up-project', NAME = 'MadeUpNameForTheTests0123456789ab';
const DOCS = `projects/${PROJECT}/databases/(default)/documents`, AT = `${HOST}${DOCS}/workout/${NAME}`; // (a second place in the same database: standIn('another name'))
const RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /workout/${NAME} {
      allow get, create, update: if true;
      match /log/{session} {
        allow read, create: if true;
        allow update: if request.resource.data == resource.data;
      }
    }
  }
}
`;

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), copy = x => JSON.parse(JSON.stringify(x));
const steps = path => path.match(/`[^`]+`|[^.]+/g).map(s => s.replace(/`/g, '')); // widget.`2026-12-24` -> widget, 2026-12-24
function put(fields, [k, ...rest], from) { // one field of a write: set, or taken out where the write does not have it
  if (!rest.length) { if (from && k in from) fields[k] = copy(from[k]); else delete fields[k]; return; }
  fields[k] = fields[k] && fields[k].mapValue ? fields[k] : { mapValue: { fields: {} } };
  put(fields[k].mapValue.fields = fields[k].mapValue.fields || {}, rest, from && from[k] && from[k].mapValue && from[k].mapValue.fields);
}

function standIn(name = NAME) {
  const docs = new Map(), asked = [], mine = `workout/${name}`;
  const reply = (status, body) => ({ ok: status < 300, status, json: async () => copy(body), text: async () => JSON.stringify(body) });
  const no = (status, name, message = name) => reply(status, { error: { code: status, message, status: name } });
  const doc = p => ({ name: `${DOCS}/${p}`, fields: copy(docs.get(p)) });
  const place = {
    at: AT.replace(NAME, name), docs, asked, down: false, slow: 0,
    async fetch(url, o = {}) {
      const u = new URL(url), path = decodeURIComponent(u.pathname).slice(4 + DOCS.length), how = o.method || 'GET'; asked.push(`${how} ${path}`);
      if (place.slow) await new Promise(r => setTimeout(r, place.slow));
      if (place.down) throw new TypeError('Failed to fetch');
      if (how === 'POST' && path === ':commit') {
        const next = new Map(docs);
        for (const w of JSON.parse(o.body).writes) {
          const p = w.update.name.slice(DOCS.length + 1), old = next.get(p), log = p.startsWith(mine + '/log/');
          if (p !== mine && !log) return no(403, 'PERMISSION_DENIED');
          const fields = w.updateMask ? copy(old || {}) : copy(w.update.fields || {});
          if (w.updateMask) for (const f of w.updateMask.fieldPaths || []) put(fields, steps(f), w.update.fields);
          if (log && old && !same(old, fields)) return no(403, 'PERMISSION_DENIED');
          next.set(p, fields);
        }
        docs.clear(); for (const [k, v] of next) docs.set(k, v);
        return reply(200, { writeResults: [], commitTime: new Date(0).toISOString() });
      }
      if (how === 'GET' && path === '/' + mine) return docs.has(mine) ? reply(200, doc(mine)) : no(404, 'NOT_FOUND', `Document (${DOCS}/${mine}) not found.`); // (the real one names it too)
      if (how === 'GET' && path === `/${mine}/log`) {
        const all = [...docs.keys()].filter(k => k.startsWith(mine + '/log/')).sort(), from = +u.searchParams.get('pageToken') || 0, n = Math.min(300, +u.searchParams.get('pageSize') || 20), page = all.slice(from, from + n);
        return reply(200, { ...(page.length ? { documents: page.map(doc) } : {}), ...(from + n < all.length ? { nextPageToken: String(from + n) } : {}) });
      }
      return no(403, 'PERMISSION_DENIED');
    },
  };
  return place;
}

// Google's emulator with the same rules, emptied
async function emulator(base) {
  const own = `${base}/emulator/v1/projects/${PROJECT}`, asked = [];
  const set = await fetch(`${own}:securityRules`, { method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content: RULES }] } }) }); if (!set.ok) throw new Error(await set.text());
  await fetch(`${own}/databases/(default)/documents`, { method: 'DELETE' });
  const place = { at: AT, asked, down: false, fetch: async (url, o = {}) => { asked.push(`${o.method || 'GET'} ${decodeURIComponent(new URL(url).pathname).slice(4 + DOCS.length)}`); if (place.down) throw new TypeError('Failed to fetch'); return fetch(url.replace('https://firestore.googleapis.com', base), o); } };
  return place;
}

const open = () => (process.env.FIRESTORE ? emulator(process.env.FIRESTORE) : standIn());

// one write as anybody could make it who has the address, checked by nothing but the rules
async function write(place, name, fields, fieldPaths) {
  const r = await place.fetch(`${HOST}${DOCS}:commit`, { method: 'POST', body: JSON.stringify({ writes: [{ update: { name: `${DOCS}/workout/${NAME}${name}`, fields }, ...(fieldPaths ? { updateMask: { fieldPaths } } : {}) }] }) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
}
// the widget's own requests, as its code makes them (it cannot share a file with the app)
const widget = place => ({
  mark: days => write(place, '', { widget: { mapValue: { fields: Object.fromEntries(Object.entries(days).map(([d, name]) => [d, name ? { stringValue: name } : { booleanValue: false }])) } } }, Object.keys(days).map(d => 'widget.`' + d + '`')), // { '2026-12-24': 'Full body', '2026-12-25': false }
  sees: async () => { const f = (await (await place.fetch(AT)).json()).fields || {}; return Object.fromEntries(Object.entries((f.app || { mapValue: {} }).mapValue.fields || {}).map(([k, v]) => [k, v.stringValue])); },
});

module.exports = { open, standIn, widget, write, AT, RULES, HOST };
