// Workout: a schedule, a timer and a log. One person, one phone.
// The schedule is schedule.json (changed only by a push). The log lives in this
// browser (wk-log-v1). A session in progress is saved on every change (wk-run-v1),
// so closing the app mid-session loses nothing.
(function () {
  'use strict';
  const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const WD = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const SET_GUESS = 40; // seconds a set is assumed to take, for the day's total only

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or off: carry on */ } },
  };
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const now = () => Date.now();
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fmt = s => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`; };
  const num = v => { const n = parseFloat(v); return isFinite(n) ? n : null; };

  let SCHED = null;
  let log = store.get('wk-log-v1', []);
  let run = store.get('wk-run-v1', null);
  let openDay = null;   // a day opened from the week view
  let lastBeep = 0, endArmed = 0, audio = null, lock = null;

  const todayKey = () => DAYS[new Date().getDay()];
  const unit = () => (SCHED && SCHED.unit) || 'lb';
  const dunit = () => (SCHED && SCHED.distanceUnit) || 'mi';

  // ---- the schedule ----
  function describe(b) {
    if (b.type === 'timed') return fmt(b.seconds);
    if (b.type === 'sets') return `${b.sets} × ${b.reps}`;
    if (b.type === 'circuit') return `${b.rounds} rounds`;
    if (b.type === 'intervals') return `${b.rounds} × ${fmt(b.work)}`;
    return 'stopwatch';
  }

  // A day's blocks as the steps the timer walks through, in order.
  function flatten(day) {
    const S = [];
    const blocks = day.blocks || [];
    blocks.forEach((b, bi) => {
      const base = { b: bi, name: b.name, fields: [] };
      if (b.type === 'timed') S.push({ ...base, kind: 'work', secs: b.seconds, fields: b.log || [] });
      else if (b.type === 'stopwatch') S.push({ ...base, kind: 'work', secs: null, up: true, fields: b.log || [] });
      else if (b.type === 'sets') {
        for (let s = 1; s <= b.sets; s++) {
          S.push({ ...base, kind: 'work', secs: null, set: s, reps: b.reps, sub: `Set ${s} of ${b.sets} · ${b.reps} reps`, fields: b.log || [] });
          if (s < b.sets && b.rest) S.push({ ...base, kind: 'rest', secs: b.rest });
        }
      } else if (b.type === 'intervals') {
        for (let r = 1; r <= b.rounds; r++) {
          S.push({ ...base, kind: 'work', secs: b.work, sub: `Round ${r} of ${b.rounds}` });
          if (r < b.rounds && b.rest) S.push({ ...base, kind: 'rest', secs: b.rest });
        }
      } else if (b.type === 'circuit') {
        for (let r = 1; r <= b.rounds; r++) {
          (b.items || []).forEach(it => S.push({
            ...base, name: it.name, kind: 'work', secs: it.seconds || null,
            sub: `${b.name} · round ${r} of ${b.rounds}` + (it.reps ? ` · ${it.reps} reps` : ''),
          }));
          if (r < b.rounds && b.rest) S.push({ ...base, kind: 'rest', secs: b.rest });
        }
      }
      if (b.restAfter && bi < blocks.length - 1) S.push({ ...base, kind: 'rest', secs: b.restAfter });
    });
    return S;
  }

  function estimate(day) {
    let s = 0, open = false;
    flatten(day).forEach(st => { if (st.secs != null) s += st.secs; else if (st.up) open = true; else s += SET_GUESS; });
    const m = Math.round(s / 60);
    return open ? (m ? `${m} min + open` : 'open') : `${m} min`;
  }

  function lastFor(name) {
    for (const e of log) for (const b of e.blocks || []) if (b.name === name && !b.skipped) return { e, b };
    return null;
  }

  // ---- sound and screen ----
  function initAudio() {
    try {
      if (!audio) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) audio = new AC(); }
      if (audio && audio.state === 'suspended') audio.resume();
    } catch (e) { audio = null; }
  }
  function beep(freq, dur) {
    if (!audio) return;
    try {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
      o.frequency.value = freq; o.type = 'sine';
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + dur + 0.02);
    } catch (e) { /* no sound is not a reason to stop */ }
  }
  async function keepAwake(on) {
    try {
      if (on && !lock && navigator.wakeLock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); }
      if (!on && lock) { const l = lock; lock = null; await l.release(); }
    } catch (e) { lock = null; }
  }
  // The phone keeps the app in the background for days: coming back must show the right day and the newest schedule.
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) return;
    if (run && !$('#run').hidden) { keepAwake(true); return; }
    if (!SCHED) { boot(); return; }
    render();
    const before = JSON.stringify(SCHED); await loadSchedule();
    if ($('#run').hidden && JSON.stringify(SCHED) !== before) render();
  });

  function toast(text) {
    const old = $('.toast'); if (old) old.remove();
    const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = text;
    document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
  }

  // ---- views ----
  function weekDates() {
    const d = new Date(); const back = (d.getDay() + 6) % 7; d.setDate(d.getDate() - back);
    return ORDER.map((k, i) => { const x = new Date(d); x.setDate(d.getDate() + i); return ymd(x); });
  }
  const doneSet = () => new Set(log.map(e => e.date));

  function viewDay(key, fromWeek) {
    const day = SCHED.days[key] || { name: 'Rest', rest: true };
    const isToday = key === todayKey();
    const d = new Date();
    const small = isToday ? `${WD[key].slice(0, 3)} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}` : WD[key];
    const done = doneSet(), wk = weekDates(), today = ymd(d);
    const dots = ORDER.map((k, i) => `<div class="dot${done.has(wk[i]) ? ' done' : wk[i] === today ? ' today' : ''}">${k[0].toUpperCase()}</div>`).join('');
    let h = fromWeek ? '<button class="back" data-act="week">‹ Week</button>' : '';
    if (day.rest || !(day.blocks || []).length) {
      h += `<div class="head"><div class="small">${esc(small)}</div><h1 class="title">${esc(day.name || 'Rest')}</h1><div class="meta">Nothing scheduled</div></div>`;
      h += `<div class="dots" aria-hidden="true">${dots}</div><p class="note">A rest day. Any other day can be run from the week.</p>`;
      return h;
    }
    h += `<div class="head"><div class="small">${esc(small)}</div><h1 class="title">${esc(day.name)}</h1>
      <div class="meta">${esc(estimate(day))} · ${day.blocks.length} block${day.blocks.length === 1 ? '' : 's'}</div></div>`;
    h += `<div class="dots" aria-hidden="true">${dots}</div>`;
    h += '<div class="rows">' + day.blocks.map(b => {
      const l = lastFor(b.name); let sub = '';
      if (l && l.b.sets && l.b.sets.length) { const s = l.b.sets[l.b.sets.length - 1]; sub = `Last: ${s.w != null ? s.w + ' ' + unit() + ' × ' : ''}${s.r != null ? s.r : ''}`; }
      else if (l && l.b.distance != null) sub = `Last: ${l.b.distance} ${dunit()} in ${fmt(l.b.secs)}`;
      return `<div class="row"><div><div class="n">${esc(b.name)}</div>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div><div class="d">${esc(describe(b))}</div></div>`;
    }).join('') + '</div>';
    const didToday = isToday && done.has(today);
    if (didToday) h += '<p class="note">Done today. It is in the log.</p>';
    h += '<div class="bar grow">';
    if (run) h += `<button class="btn solid big" data-act="resume">Resume ${esc(run.name)}</button>`;
    else h += `<button class="btn solid big" data-act="start" data-day="${key}">${didToday ? 'Start again' : 'Start'}</button>`;
    return h + '</div>';
  }

  function viewWeek() {
    const tk = todayKey(); let n = 0;
    const rows = ORDER.map(k => {
      const day = SCHED.days[k] || { name: 'Rest', rest: true }; const rest = day.rest || !(day.blocks || []).length; if (!rest) n++;
      return `<button class="day${k === tk ? ' today' : ''}${rest ? ' rest' : ''}" data-act="open" data-day="${k}">
        <span class="w">${k.toUpperCase()}</span><span class="n">${esc(day.name || 'Rest')}</span><span class="d">${rest ? '' : esc(estimate(day))}</span></button>`;
    }).join('');
    return `<div class="head"><div class="small">${esc(SCHED.name || 'Schedule')}</div><h1 class="title">This week</h1><div class="meta">${n} session${n === 1 ? '' : 's'}</div></div><div class="days">${rows}</div>`;
  }

  function summary(e) {
    const bits = [`${e.mins} min`];
    for (const b of e.blocks || []) {
      if (b.skipped) continue;
      const ws = (b.sets || []).map(s => s.w).filter(w => w != null && w > 0);
      if (ws.length) { bits.push(`${b.name.toLowerCase()} ${Math.max(...ws)} ${unit()}`); break; }
      if (b.distance != null) { bits.push(`${b.distance} ${dunit()}`); break; }
    }
    const sk = (e.blocks || []).filter(b => b.skipped).length;
    if (sk) bits.push(`${sk} skipped`);
    if (!e.done) bits.push('ended early');
    return bits.join(' · ');
  }

  function viewLog() {
    const d = new Date(), y = d.getFullYear(), m = d.getMonth(), done = doneSet();
    const month = log.filter(e => e.date.startsWith(`${y}-${pad(m + 1)}`));
    const mins = month.reduce((a, e) => a + (e.mins || 0), 0);
    let cal = 'MTWTFSS'.split('').map(c => `<div class="h">${c}</div>`).join('');
    const lead = (new Date(y, m, 1).getDay() + 6) % 7; for (let i = 0; i < lead; i++) cal += '<div></div>';
    const n = new Date(y, m + 1, 0).getDate();
    for (let i = 1; i <= n; i++) { const k = `${y}-${pad(m + 1)}-${pad(i)}`; cal += `<div class="${done.has(k) ? 'done' : i === d.getDate() ? 'today' : ''}">${i}</div>`; }
    let h = `<div class="head"><div class="small">${MONTHS[m]}</div><h1 class="title">Log</h1>
      <div class="meta">${month.length} session${month.length === 1 ? '' : 's'} · ${Math.floor(mins / 60)} h ${mins % 60} min</div></div>`;
    h += `<div class="cal" aria-label="Days done this month">${cal}</div>`;
    if (!log.length) h += '<p class="note">Nothing logged yet. Finished sessions show up here.</p>';
    else h += '<div class="rows">' + log.slice(0, 40).map(e => {
      const dt = new Date(e.date + 'T12:00:00');
      return `<div class="row"><div><div class="n">${esc(e.name)}</div><div class="sub">${esc(summary(e))}</div></div>
        <div class="d">${WD[DAYS[dt.getDay()]].slice(0, 3)} ${dt.getDate()}</div></div>`;
    }).join('') + '</div>';
    h += `<div class="bar grow"><button class="btn" data-act="copy"${log.length ? '' : ' disabled'}>Copy log</button>
      <button class="btn" data-act="save"${log.length ? '' : ' disabled'}>Send log</button></div>`;
    return h;
  }

  function render() {
    if (!SCHED) return;
    let v = (location.hash || '#today').slice(1); if (!['today', 'week', 'log'].includes(v)) v = 'today';
    document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.dataset.v === v));
    if (v !== 'week') openDay = null;
    $('#app').innerHTML = v === 'log' ? viewLog() : v === 'week' ? (openDay ? viewDay(openDay, true) : viewWeek()) : viewDay(todayKey(), false);
    window.scrollTo(0, 0);
  }

  // ---- the running session ----
  const saveRun = () => store.set('wk-run-v1', run);
  const elapsed = () => ((run.paused || now()) - run.s0) / 1000;

  function enterStep() {
    const st = run.steps[run.i]; run.cur = {}; lastBeep = 0;
    if (st.kind !== 'work' || !st.fields || !st.fields.length) return;
    if (st.fields.includes('weight')) {
      let w = null;
      for (let j = run.i - 1; j >= 0 && w == null; j--) if (run.steps[j].b === st.b && run.res[j] && run.res[j].w != null) w = run.res[j].w;
      if (w == null) { const l = lastFor(st.name); if (l && l.b.sets && l.b.sets.length) w = l.b.sets[0].w; }
      run.cur.w = w == null ? 0 : w;
    }
    if (st.fields.includes('reps')) run.cur.r = st.reps != null ? st.reps : 0;
    if (st.fields.includes('distance')) run.cur.dist = '';
  }

  function startRun(key) {
    const day = SCHED.days[key]; if (!day || !(day.blocks || []).length) return;
    const steps = flatten(day); if (!steps.length) return;
    run = { date: ymd(new Date()), day: key, name: day.name, blocks: day.blocks.map(b => b.name), steps, i: 0, t0: now(), s0: now(), paused: 0, extra: 0, res: [], cur: {} };
    enterStep(); saveRun(); showRun();
  }

  function showRun() { initAudio(); keepAwake(true); $('#run').hidden = false; renderRun(); }

  function stepper(key, label, step) {
    return `<div class="field"><label for="f-${key}">${label}</label><div class="st">
      <button data-act="dec" data-k="${key}" data-s="${step}" aria-label="Less ${label}">−</button>
      <input id="f-${key}" data-k="${key}" inputmode="decimal" autocomplete="off" value="${esc(run.cur[key])}">
      <button data-act="inc" data-k="${key}" data-s="${step}" aria-label="More ${label}">+</button></div></div>`;
  }

  function renderRun() {
    const st = run.steps[run.i], nb = run.blocks.length;
    const segs = run.blocks.map((_, i) => `<i class="${i <= st.b ? 'on' : ''}"></i>`).join('');
    let nx = null; for (let j = run.i + 1; j < run.steps.length; j++) if (run.steps[j].kind === 'work') { nx = run.steps[j]; break; }
    const rest = st.kind === 'rest';
    const title = rest ? (nx ? nx.name : st.name) : st.name;
    const sub = rest ? (nx && nx.sub ? 'Up next · ' + nx.sub : 'Up next') : (st.sub || (st.up ? 'Tap done when finished' : ''));
    let fields = '';
    if (!rest && st.fields && st.fields.length) {
      fields = '<div class="fields">' + (st.fields.includes('weight') ? stepper('w', `Weight (${unit()})`, 5) : '') + (st.fields.includes('reps') ? stepper('r', 'Reps', 1) : '') +
        (st.fields.includes('distance') ? `<div class="field"><label for="f-dist">Distance (${dunit()})</label><div class="st"><input id="f-dist" data-k="dist" inputmode="decimal" autocomplete="off" placeholder="0.0" value="${esc(run.cur.dist)}"></div></div>` : '') + '</div>';
    }
    let last = '';
    if (!rest) { const l = lastFor(st.name); if (l && l.b.sets && l.b.sets.length) { const s = l.b.sets[Math.min((st.set || 1) - 1, l.b.sets.length - 1)]; last = ` · last ${s.w != null ? s.w + ' ' + unit() + ' × ' : ''}${s.r != null ? s.r : ''}`; } }
    const after = rest ? null : nx;
    const C = 2 * Math.PI * 108;
    $('#run').innerHTML = `<div class="runin">
      <div class="top"><div class="small">Block ${st.b + 1} of ${nb}</div><div><span class="small" id="sess"></span><button data-act="end" id="end">End</button></div></div>
      <div class="segs" aria-hidden="true">${segs}</div>
      <div class="ring" id="ring"><svg aria-hidden="true" width="250" height="250" viewBox="0 0 250 250">
        <circle cx="125" cy="125" r="108" fill="none" stroke="#2A3A32" stroke-width="12"></circle>
        <circle id="arc" cx="125" cy="125" r="108" fill="none" stroke="#FF6A2B" stroke-width="12" stroke-linecap="round" stroke-dasharray="${C} ${C}" transform="rotate(-90 125 125)"></circle></svg>
        <div class="lab" id="lab"></div><div class="dig" id="dig" role="timer"></div></div>
      <div class="head"><h2 class="name">${esc(title)}</h2><div class="meta">${esc(sub + last)}</div></div>
      ${fields}
      <div class="next">${after ? `Next: <b>${esc(after.name)}</b>` : rest ? `Resting after <b>${esc(st.name)}</b>` : 'Last one'}</div>
      <div class="grow" style="display:flex;flex-direction:column;gap:10px">
        <div class="bar ctl"><button class="btn" data-act="prev"${run.i ? '' : ' disabled'}>Back</button><button class="btn" data-act="pause" id="pause">Pause</button>
          <button class="btn" data-act="plus"${st.secs == null ? ' disabled' : ''}>+15 s</button><button class="btn" data-act="skip">Skip</button></div>
        <div class="bar"><button class="btn solid big" data-act="done">${st.secs != null ? 'Next' : 'Done'}</button></div>
      </div></div>`;
    $('#run').scrollTo(0, 0);
    tick();
  }

  function tick() {
    if (!run || $('#run').hidden) return;
    const st = run.steps[run.i], el = elapsed(), C = 2 * Math.PI * 108;
    let shown, frac = 1;
    if (st.secs != null) {
      const total = st.secs + run.extra, rem = total - el;
      if (!run.paused) {
        const c = Math.ceil(rem);
        if (c >= 1 && c <= 3 && c !== lastBeep) { lastBeep = c; beep(660, 0.12); }
        if (rem <= 0) { beep(990, 0.5); advance(false); return; }
      }
      shown = Math.ceil(Math.max(0, rem)); frac = Math.max(0, Math.min(1, rem / total));
    } else shown = el;
    const dig = $('#dig'); if (!dig) return;
    dig.textContent = fmt(shown);
    $('#lab').textContent = run.paused ? 'PAUSED' : st.kind === 'rest' ? 'REST' : st.set ? `SET ${st.set}` : st.up ? 'TIME' : 'GO';
    $('#arc').setAttribute('stroke-dasharray', `${C * frac} ${C}`);
    $('#ring').classList.toggle('paused', !!run.paused);
    $('#pause').textContent = run.paused ? 'Go on' : 'Pause';
    $('#sess').textContent = fmt((now() - run.t0) / 1000);
    if (endArmed && now() > endArmed) { endArmed = 0; $('#end').textContent = 'End'; }
  }

  function advance(skip) {
    const st = run.steps[run.i], r = { took: Math.round(elapsed()), skip: !!skip };
    if (!skip && st.kind === 'work') {
      if (run.cur.w != null) r.w = num(run.cur.w);
      if (run.cur.r != null) r.r = num(run.cur.r);
      if (run.cur.dist != null && run.cur.dist !== '') r.dist = num(run.cur.dist);
    }
    run.res[run.i] = r; run.i++;
    if (run.i >= run.steps.length) return finish(true);
    run.s0 = now(); run.paused = 0; run.extra = 0;
    enterStep(); saveRun(); renderRun();
  }

  function finish(done) {
    const blocks = run.blocks.map((name, bi) => {
      const work = []; run.steps.forEach((st, j) => { if (st.b === bi && st.kind === 'work' && run.res[j]) work.push({ st, r: run.res[j] }); });
      const out = { name, secs: work.reduce((a, x) => a + (x.r.skip ? 0 : x.r.took), 0), skipped: !work.length || work.every(x => x.r.skip) };
      const sets = work.filter(x => !x.r.skip && (x.r.w != null || x.r.r != null)).map(x => ({ w: x.r.w == null ? null : x.r.w, r: x.r.r == null ? null : x.r.r }));
      if (sets.length) out.sets = sets;
      const dist = work.map(x => x.r.dist).find(v => v != null); if (dist != null) out.distance = dist;
      return out;
    });
    const entry = { id: run.t0, date: run.date, day: run.day, name: run.name, start: new Date(run.t0).toISOString(),
      mins: Math.max(1, Math.round((now() - run.t0) / 60000)), done: !!done, blocks };
    const any = blocks.some(b => !b.skipped);
    if (any) { log.unshift(entry); store.set('wk-log-v1', log); }
    run = null; saveRun(); keepAwake(false); $('#run').hidden = true; $('#run').innerHTML = '';
    if (done) beep(1320, 0.7);
    toast(any ? (done ? 'Session done. Saved to the log.' : 'Ended early. What you did is saved.') : 'Ended. Nothing to save.');
    if (location.hash === '#log') render(); else location.hash = '#log';
  }

  // ---- the log, out ----
  function exportText() {
    return JSON.stringify({ app: 'workout', exported: new Date().toISOString(), schedule: SCHED.name || '', unit: unit(), distanceUnit: dunit(), sessions: log }, null, 1);
  }
  async function copyLog() {
    const text = exportText();
    try { await navigator.clipboard.writeText(text); toast('Log copied. Paste it into the chat.'); }
    catch (e) {
      const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (e2) { ok = false; } ta.remove();
      toast(ok ? 'Log copied. Paste it into the chat.' : 'Could not copy here.');
    }
  }
  async function saveLog() {
    const name = `workout-log-${ymd(new Date())}.json`, text = exportText();
    try {
      const file = new File([text], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Workout log' }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    try {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name;
      document.body.appendChild(a); a.click(); a.remove(); toast('Log file saved.');
    } catch (e) { copyLog(); }
  }

  // ---- taps ----
  document.addEventListener('click', ev => {
    const el = ev.target.closest('[data-act]'); if (!el || el.disabled) return;
    const act = el.dataset.act;
    if (act === 'start') { initAudio(); startRun(el.dataset.day); }
    else if (act === 'resume') showRun();
    else if (act === 'open') { openDay = el.dataset.day; render(); }
    else if (act === 'week') { openDay = null; render(); }
    else if (act === 'copy') copyLog();
    else if (act === 'save') saveLog();
    else if (!run) return;
    else if (act === 'done') advance(false);
    else if (act === 'skip') advance(true);
    else if (act === 'prev') { if (run.i > 0) { run.i--; run.res.length = run.i; run.s0 = now(); run.paused = 0; run.extra = 0; enterStep(); saveRun(); renderRun(); } }
    else if (act === 'pause') { if (run.paused) { run.s0 += now() - run.paused; run.paused = 0; initAudio(); } else run.paused = now(); saveRun(); tick(); }
    else if (act === 'plus') { run.extra += 15; saveRun(); tick(); }
    else if (act === 'end') { if (endArmed && now() < endArmed) { endArmed = 0; run.res[run.i] = { took: Math.round(elapsed()), skip: true }; finish(false); } else { endArmed = now() + 3000; el.textContent = 'End now?'; } }
    else if (act === 'inc' || act === 'dec') {
      const k = el.dataset.k, s = parseFloat(el.dataset.s) * (act === 'inc' ? 1 : -1);
      run.cur[k] = Math.max(0, Math.round(((num(run.cur[k]) || 0) + s) * 10) / 10); saveRun();
      const inp = document.getElementById('f-' + k); if (inp) inp.value = run.cur[k];
    }
  });
  document.addEventListener('input', ev => { const k = ev.target.dataset && ev.target.dataset.k; if (k && run) { run.cur[k] = ev.target.value; saveRun(); } });
  window.addEventListener('hashchange', render);
  setInterval(tick, 200);

  // ---- start ----
  async function loadSchedule() {
    try { const r = await fetch('schedule.json', { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status); const s = await r.json(); if (!s || !s.days) throw new Error('no days'); SCHED = s; store.set('wk-sched', s); }
    catch (e) { SCHED = SCHED || store.get('wk-sched', null); }
  }
  async function boot() {
    await loadSchedule();
    if (!SCHED || !SCHED.days) { $('#app').innerHTML = '<div class="head"><h1 class="title">Workout</h1><p class="note">The schedule could not be loaded. Open the app once with a connection.</p></div>'; return; }
    if (run && (!run.steps || !run.steps[run.i])) { run = null; saveRun(); }
    if (run) { run.s0 = now(); run.paused = now(); run.extra = 0; saveRun(); }  // a session left open comes back paused at the start of its step
    render();
    if (run) { $('#run').hidden = false; renderRun(); }
    try { if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) { /* not available here */ }
  }
  boot();
})();
