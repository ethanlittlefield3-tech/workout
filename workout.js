// Workout: a schedule, a timer and a log. One person, one phone.
// The schedule is schedule.json (changed only by a push). The log lives in this
// browser (wk-log-v1), and once the owner has pasted the address in, also in a
// private place where the widget meets it (sync.js). A session in progress is
// saved on every change (wk-run-v1), so closing the app mid-session loses nothing.
// Everything that moves is ink (style.css): the state changes at the tap, the picture follows, and only transform and
// opacity are ever animated, so the phone can draw it without this script.
(function () {
  'use strict';
  const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const WD = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const SET_GUESS = 40, OPEN_GUESS = 600, MILE = 720; // seconds a set, a stopwatch nobody has run yet, or a mile is assumed to take: for the day's total and the bars only
  const GLIDE = 'cubic-bezier(.32,.72,0,1)', OUT = 'cubic-bezier(.22,1,.36,1)', RISE = 'cubic-bezier(.45,.05,.55,.95)'; // settles, arrives, turns round at the top

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or off: carry on */ } },
  };
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const now = () => Date.now();
  const pad = n => String(n).padStart(2, '0');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const noon = s => new Date(s + 'T12:00:00');
  const fmt = s => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`; };
  const span = s => s % 60 === 0 ? `${s / 60} min` : s < 60 ? `${s} sec` : fmt(s);
  const num = v => { const n = parseFloat(v); return isFinite(n) ? n : null; };
  const count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
  const miles = n => count(n, 'mile'), hours = m => (m < 90 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);

  const app = $('#app'), home = $('#home'), strip = $('#strip'), pager = $('#pager'), logEl = $('#log'), infoEl = $('#info'), runEl = $('#run');
  const stage = $('#stage'), green = $('#green'), base = $('#base'), ink = $('#ink'), neg = $('#neg'), keys = $('#keys');
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  let SCHED = store.get('wk-sched', null);
  let log = store.get('wk-log-v1', []);
  let run = store.get('wk-run-v1', null);
  let view = 'home', built = '', busy = 0; // busy: ink is over everything, a tap would land on what is no longer there
  let audio = null, lock = null;
  if (!Array.isArray(log)) log = [];

  const Plan = window.Plan, Sync = window.Sync;
  let marks = Sync.marksOf(store.get('wk-marks-v1', {})); // the days that were marked done on the widget, by their date in the plan, each with the name of its session
  let moves = Sync.movesOf(store.get('wk-moves-v1', {})); // the days that traded places: for a date, the date whose workout is done on it
  let plan = null; // where today is in the plan (Plan.weekAt)
  const unit = () => (SCHED && SCHED.unit) || 'lb';
  const dunit = () => (SCHED && SCHED.distanceUnit) || 'mi';

  // ---- the schedule ----
  // `extra`: what a rest day offers to whoever wants it (the stretch). It is never owed, so it never counts as missed.
  function dayOf(key, days = plan.days) {
    const d = days[key] || {}, blocks = d.rest ? [] : d.blocks || [];
    return { name: d.name || 'Rest', short: d.short, min: d.min, blocks, extra: (d.rest && SCHED.restDay) || null };
  }
  // The name under a day's column: `short` from the schedule, else the word that tells the days apart ("Easy run" is Run).
  const PLAIN = new Set(['day', 'easy', 'long', 'short', 'light', 'heavy', 'hard', 'full', 'the', 'and', 'a', 'my']);
  function shortOf(d) {
    const words = d.name.split(/[^\p{L}\p{N}-]+/u).filter(Boolean), w = d.short || words.find(x => !PLAIN.has(x.toLowerCase())) || words[0] || '';
    return w[0] ? w[0].toUpperCase() + w.slice(1) : '';
  }
  function describe(b) {
    if (b.type === 'timed') return span(b.seconds);
    if (b.type === 'sets') return b.max ? 'All you can' : `${b.sets} × ${Plan.repsFor(b, log)}`;
    if (b.type === 'circuit') return count(b.rounds, 'round');
    if (b.type === 'intervals') return `${b.rounds} × ${span(b.work)}`;
    return b.miles ? miles(b.miles) : 'Stopwatch';
  }

  // A day's blocks as the steps the timer walks through, in order.
  function flatten(day) {
    const S = [];
    const blocks = day.blocks || [];
    blocks.forEach((b, bi) => {
      const base = { b: bi, name: b.name, fields: [] };
      if (b.type === 'timed') S.push({ ...base, kind: 'work', secs: b.seconds, fields: b.log || [] });
      else if (b.type === 'stopwatch') S.push({ ...base, kind: 'work', secs: null, up: true, miles: b.miles, sub: b.miles ? miles(b.miles) : '', fields: b.log || [] });
      else if (b.type === 'sets') {
        for (let s = 1; s <= b.sets; s++) {
          S.push({ ...base, kind: 'work', secs: null, set: s, reps: b.max ? null : Plan.repsFor(b, log), max: b.max, of: b.of, share: b.share, sub: b.max ? 'As many as you can' : `Set ${s} of ${b.sets}`, fields: b.log || [] });
          if (s < b.sets && b.rest) S.push({ ...base, kind: 'rest', secs: b.rest });
        }
      } else if (b.type === 'intervals') {
        for (let r = 1; r <= b.rounds; r++) {
          S.push({ ...base, kind: 'work', secs: b.work, sub: `Round ${r} of ${b.rounds}` });
          if (r < b.rounds && b.rest) S.push({ ...base, kind: 'rest', secs: b.rest, label: b.between });
        }
      } else if (b.type === 'circuit') {
        for (let r = 1; r <= b.rounds; r++) {
          (b.items || []).forEach(it => S.push({ ...base, name: it.name, kind: 'work', secs: it.seconds || null, reps: it.reps, sub: `${b.name}, round ${r} of ${b.rounds}` }));
          if (r < b.rounds && b.rest) S.push({ ...base, kind: 'rest', secs: b.rest });
        }
      }
      if (b.restAfter && bi < blocks.length - 1) S.push({ ...base, kind: 'rest', secs: b.restAfter });
    });
    return S;
  }

  function estimate(steps) {
    let s = 0, open = false;
    steps.forEach(st => { if (st.secs != null) s += st.secs; else if (st.up) open = true; else s += SET_GUESS; });
    const m = Math.round(s / 60);
    return open ? (m ? `about ${m} min and a stopwatch` : 'stopwatch') : `about ${m} min`;
  }
  const lasts = (day, steps) => (day.min ? `about ${hours(day.min)}` : estimate(steps));

  // ---- what the log says ----
  let last = new Map(); // a block's name -> the newest session it was done in
  function readLog() {
    last = new Map();
    for (const e of log) for (const b of e.blocks || []) if (!b.skipped && !last.has(b.name)) last.set(b.name, { e, b });
  }
  const setText = s => (s.w != null ? `${s.w} ${unit()}` : '') + (s.r != null ? (s.w != null ? ` × ${s.r}` : count(s.r, 'rep')) : '');
  function lastText(name, set) { // set: which set to compare with, none = the last one
    const l = last.get(name); if (!l) return '';
    if (l.b.sets && l.b.sets.length) return 'Last time ' + setText(l.b.sets[Math.min((set || Infinity) - 1, l.b.sets.length - 1)]);
    return l.b.distance != null ? `Last time ${l.b.distance} ${dunit()} in ${fmt(l.b.secs)}` : '';
  }
  function weekDates(start) { // of this week, or of the one that starts on `start`
    const d = start ? noon(start) : new Date(); d.setDate(d.getDate() - (d.getDay() + 6) % 7);
    return ORDER.map((k, i) => { const x = new Date(d); x.setDate(d.getDate() + i); return ymd(x); });
  }

  // A week of the plan as this phone has it, with the days that traded places (`from`). `date`: any day of it.
  function planAt(date) {
    const at = Plan.weekAt(SCHED, date);
    return { ...at, ...Plan.moved(at.days, weekDates(at.state === 'before' ? SCHED.start : date), moves) };
  }

  // ---- bars, drawn to scale ----
  // The stretches of work in one block, in seconds from its start; what lies between them is rest.
  function row(steps, bi) {
    const a = []; let x = 0, end = 0;
    steps.forEach((s, j) => {
      if (s.b !== bi) return;
      const l = s.up && last.get(s.name), len = s.secs != null ? s.secs : s.up ? (s.miles ? s.miles * MILE : (l && l.b.secs) || OPEN_GUESS) : SET_GUESS;
      if (s.kind === 'work') { a.push({ x, len, j, k: a.length, up: s.up }); end = x + len; }
      x += len;
    });
    return { a, end };
  }
  function bars(r, scale, cls) {
    const a = []; // moves too short to tell apart at this scale (a round of 20 seconds each, in a long day) are drawn as one
    for (const s of r.a) { const p = a[a.length - 1]; if (p && p.x + p.len === s.x && s.len / scale < 0.025) p.len += s.len; else a.push({ ...s }); }
    return '<div class="bars">' + a.map((s, i) => {
      const tight = a[i + 1] && a[i + 1].x === s.x + s.len;
      return `<i class="${cls(s)}${s.up ? ' fade' : ''}" style="left:${(s.x / scale * 100).toFixed(2)}%;width:${tight ? 'calc(' : ''}${(s.len / scale * 100).toFixed(2)}%${tight ? ' - 2px)' : ''}"></i>`;
    }).join('') + '</div>';
  }

  // How many of those stretches were done, by the log (`y`: the block in it): the sets it lists; of a session that was
  // finished all; else as many as its seconds fill.
  function doneIn(r, y) {
    if (y.sets && y.sets.length) return y.sets.length;
    let left = y.whole ? Infinity : y.secs, n = 0;
    for (const s of r.a) { if (n && left < s.len / 2) break; left -= s.len; n++; }
    return n;
  }

  // ---- motion ----
  const play = (el, frames, o) => (el ? el.animate(frames, { fill: 'backwards', ...o }) : null); // (backwards: a slow phone draws the moment before a movement begins too, and that has to be its start, never its end)
  const shift = el => new DOMMatrixReadOnly(getComputedStyle(el).transform); // where it is on screen at this moment, mid-move or not

  // ---- the week ----
  let cur = 0, week = [], cols = [], pages = [], leaves = [], sel = null, flip = null, pw = 0, cw = 0;

  const earliest = dates => dates.reduce((a, d) => (d < a ? d : a), '9');
  const isStretch = e => !!SCHED.restDay && e.name === SCHED.restDay.name; // what a rest day offers: never a session of a workout that is moved to that day later
  function weekNow() { // this week as the log and the widget's marks have it: where it is in the plan, and its days
    const today = ymd(new Date()), at = planAt(today), dates = weekDates(at.state === 'before' ? SCHED.start : null), first = earliest([...log.map(e => e.date), ...Object.keys(marks)]);
    // The day a session counts for: the one of its week that it was planned on. One that was only begun goes with its
    // workout when that day has traded places since.
    const home = e => {
      const d = Sync.planned(e), j = dates.indexOf(d), holds = key => (at.days[key] || {}).name === e.name;
      if (j < 0 || !(d in moves) || e.done || isStretch(e) || holds(ORDER[j])) return d;
      const k = ORDER.findIndex(holds); return k < 0 ? d : dates[k];
    };
    return [at, ORDER.map((key, i) => {
      const day = dayOf(key, at.days), what = day.extra || day, date = dates[i], when = date === today ? 0 : date < today ? -1 : 1;
      const did = log.filter(e => home(e) === date && (e.name === what.name || !isStretch(e))), marked = !day.extra && date in marks;
      // a block is done when any session of this day, this week, has it (one that was finished before the schedule was
      // changed counts for the whole day); no day before the first one ever trained counts as missed
      const same = did.filter(e => e.name === what.name), old = did.some(e => e.done) && !same.length && !day.extra, steps = flatten(what);
      const left = day.extra ? 'next' : !when ? 'open' : when < 0 && date >= first ? 'miss' : 'next', rows = what.blocks.map((b, j) => row(steps, j));
      const own = what.blocks.map((b, j) => (old ? Infinity : Math.max(0, ...same.map(e => { // of the fullest of these sessions
        const x = (e.blocks || [])[j], y = x && x.name === b.name ? x : (e.blocks || []).find(z => z.name === b.name);
        return y && !y.skipped ? doneIn(rows[j], { ...y, whole: e.done }) : 0;
      })))), part = marked ? own.map(() => Infinity) : own; // `own`: by the log alone, which is what the widget is told
      return { key, day, what, date, when, did: did.find(e => e.done) || did[0], marked, full: same.some(e => e.done), left, rows, own, part, state: part.map(n => (n ? 'done' : left)), steps, from: at.from[key] };
    })];
  }
  function readWeek() { [plan, week] = weekNow(); }

  // ---- days that trade places ----
  // A day that is done stays where it is, and so does a rest day that is over and was never anything else.
  const stays = d => d.marked || (!d.day.extra && d.state.length > 0 && d.state.every(s => s === 'done')) || log.some(e => e.done && !isStretch(e) && Sync.planned(e) === d.date) || (!d.day.blocks.length && d.when < 0 && !d.from);
  const alike = (a, b) => JSON.stringify([a.day.name, a.day.blocks]) === JSON.stringify([b.day.name, b.day.blocks]);
  // The days that the workout of day `i` can trade places with.
  const trades = i => (stays(week[i]) ? [] : week.map((_, k) => k).filter(k => k !== i && !stays(week[k]) && !alike(week[i], week[k])));
  function saveMoves(all) { moves = all; store.set('wk-moves-v1', moves); }
  function dayLabel(d) {
    const n = d.day.blocks.length, done = d.state.filter(s => s === 'done').length;
    return `${WD[d.key]}${d.when ? '' : ', today'}: ${n ? `${d.day.name}, ${count(n, 'block')}, ${done === n ? 'done' : done ? done + ' done' : d.state[0] === 'miss' ? 'missed' : d.when > 0 ? 'to come' : 'still open'}` : `rest${d.day.extra ? ', with a stretch if you want it' : ''}`}`;
  }
  function column(d, i, tag) {
    const n = d.day.blocks.length, sh = n ? shortOf(d.day) : 'Rest', all = n && d.state.every(s => s === 'done');
    const attrs = tag === 'button' ? ` data-act="day" data-day="${d.key}" aria-label="${esc(dayLabel(d))}"${d.when ? '' : ' aria-current="date"'}` : '';
    return `<${tag} class="col${d.when ? '' : ' now'}${n ? '' : ' rests'}${all ? ' did' : ''}"${attrs}><span class="wd">${d.when ? WD[d.key].slice(0, 3) : 'Today'}</span>
      <span class="stk">${n ? d.state.map(s => `<i class="${s}"></i>`).join('') : `<i class="${d.did && d.day.extra ? 'done' : 'dash'}"></i>`}</span><span class="sh${sh.length > 7 ? ' long' : ''}">${esc(sh)}</span></${tag}>`;
  }
  function dateText(d) { const x = noon(d.date), t = `${MONTHS[x.getMonth()].slice(0, 3)} ${x.getDate()}`; return d.when ? `${WD[d.key].slice(0, 3)}, ${t}` : t; }
  // The first day after day `i` that has something to do (and was not done ahead): in this week, or in the plan's next one.
  function soon(i) {
    if (plan.state === 'after') return whichWeek();
    const then = planAt(ymd(new Date(noon(week[0].date).getTime() + 6048e5))).days; // the days of the week after this one
    for (let j = 1; j < 7; j++) {
      const k = (i + j) % 7, day = i + j < 7 ? week[k].day : dayOf(ORDER[k], then); if (!day.blocks.length || (i + j < 7 && week[k].when > 0 && week[k].state.every(s => s === 'done'))) continue;
      return `${i + j < 7 && !week[k].when ? 'Today' : !week[i].when && j === 1 ? 'Tomorrow' : WD[ORDER[k]]}: ${esc(day.name)}`;
    }
    return '';
  }
  const longDate = s => { const x = noon(s); return `${WD[DAYS[x.getDay()]]}, ${MONTHS[x.getMonth()]} ${x.getDate()}`; };
  const whichWeek = () => (plan.of < 2 ? SCHED.name || '' : plan.state === 'before' ? `Week 1 of ${plan.of}, from ${longDate(SCHED.start)}` : plan.state === 'lead' ? `Week 1 of ${plan.of} starts ${longDate(SCHED.start)}` : plan.state === 'after' ? `The ${plan.of} weeks are done` : `Week ${plan.i + 1} of ${plan.of}`);
  const SWAP = '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M3 7h13M12.5 3.5 16 7l-3.5 3.5M17 13.5H4M7.500 10 4 13.500 7.500 17"/></svg>';
  const otherWays = name => Plan.swapsFor(SCHED, name);
  function page(d, i) {
    const n = d.day.blocks.length, e = d.did, scale = Math.max(...d.rows.map(r => r.end), 1);
    const title = esc(n || d.day.name !== 'Rest' ? d.day.name : 'Rest day'), move = trades(i).length ? `<button class="move" data-act="move" data-i="${i}" aria-label="Swap ${d.when ? WD[d.key] : 'today'} with another day">${SWAP}</button>` : '';
    const from = d.from ? `<p class="last">Moved from ${WD[d.from]}</p>` : '';
    let h = `<section class="page" data-day="${d.key}" aria-label="${WD[d.key]}"><div class="leaf"><div class="in"><h1 class="title">${move ? title.replace(/\S+$/, w => `<span class="whole">${w}`) + move + '</span>' : title}</h1>`;
    const foot = `<p class="last plan">${esc(plan.state === 'after' ? SCHED.name : whichWeek())}</p></div></div></section>`;
    const list = () => '<ol class="blocks">' + d.what.blocks.map((b, j) => {
      const l = lastText(b.name), parts = (b.items || [b]).map(x => x.name), swap = parts.some(otherWays);
      return `<li class="block"><div class="ln"><span class="nm"><b class="n">${esc(b.name)}</b>${swap ? `<button class="swap" data-act="alt" data-day="${d.key}" data-b="${j}" aria-label="Other ways to do ${esc(b.name)}">${SWAP}</button>` : ''}</span><span class="d">${esc(describe(b))}</span></div>${bars(d.rows[j], scale, s => (s.k < d.part[j] ? 'done' : d.left))}${b.items ? `<p class="last">${esc(parts.join(', '))}</p>` : ''}${l ? `<p class="last">${esc(l)}</p>` : ''}</li>`;
    }).join('') + '</ol>';
    if (!n) return h + `<p class="sub"><span>${soon(i)}</span><span>${dateText(d)}</span></p>` + from
      + (d.day.extra ? `<h2 class="part">${esc(d.what.name)}</h2><p class="sub"><span>${e ? `Done, ${e.mins} min` : `If you want it, ${estimate(d.steps)}`}</span></p>${list()}` : '') + foot;
    const sub = e ? `${e.done || d.marked ? 'Done' : 'Ended early'}${e.date === d.date ? '' : ' ' + WD[DAYS[noon(e.date).getDay()]]}, ${e.mins} min` : d.marked ? 'Done on the widget' : `${count(n, 'block')}, ${lasts(d.day, d.steps)}`;
    return h + `<p class="sub"><span>${esc(sub)}</span><span>${dateText(d)}</span></p>` + from + list() + foot;
  }

  // Draws the week afresh and opens it on day `i` (none: today). Everything after that moves what is already there.
  function drawWeek(i) {
    readWeek();
    cur = i == null ? Math.max(0, week.findIndex(d => (plan.state === 'before' ? d.day.blocks.length : !d.when))) : i; built = ymd(new Date());
    const most = Math.max(5, ...week.map(d => d.day.blocks.length)), gap = most > 6 ? 2 : 3, h = Math.min(8, (60 - gap * (most - 1)) / most);
    strip.style.setProperty('--bg', gap + 'px'); strip.style.setProperty('--bh', h.toFixed(2) + 'px'); strip.style.setProperty('--bl', h < 6 ? '1px' : '1.5px');
    strip.innerHTML = `<div class="cols">${week.map((d, j) => column(d, j, 'button')).join('')}</div>
      <div class="sel" aria-hidden="true"><div class="cols flip">${week.map((d, j) => column(d, j, 'span')).join('')}</div></div>`;
    pager.innerHTML = week.map(page).join('');
    cols = [...strip.querySelectorAll('button')]; pages = [...pager.children]; leaves = pages.map(p => p.firstElementChild); sel = strip.querySelector('.sel'); flip = strip.querySelector('.flip');
    fitWeek(); mark();
  }
  function place(x) { sel.style.transform = `translateX(${x}px)`; flip.style.transform = `translateX(${-x}px)`; }
  function free() { [sel, flip].forEach(el => el.getAnimations().forEach(a => a.cancel())); } // from here on the ink stands where `place` puts it
  function fitWeek() { pw = pager.clientWidth; cw = strip.clientWidth / 7; if (!pw || !sel) return; pager.scrollLeft = cur * pw; free(); place(cur * cw); }
  function mark() {
    cols.forEach((c, j) => c.setAttribute('aria-pressed', String(j === cur)));
    pages.forEach((p, j) => { p.classList.toggle('on', j === cur); p.setAttribute('aria-hidden', String(j !== cur)); });
    const d = week[cur], b = $('#start'), did = !!d.did || d.marked; b.hidden = !d.what.blocks.length; b.textContent = d.day.extra ? (did ? 'Stretch again' : 'Start the stretch') : did ? 'Start again' : 'Start'; b.classList.toggle('again', did || !!d.day.extra);
    $('#k-home [data-act=info]').hidden = !SCHED.info;
  }
  function choose(i) { if (i === cur) return; cur = i; mark(); }

  // A swipe: the block of ink goes with the finger. Where the browser can, the ink is tied to the pages as they start to
  // move, and goes with them by itself: in Low Power Mode an iPhone runs a script 30 times a second at most, and the ink
  // fell behind. A tap, a pull and a new size set it free again.
  const swipe = window.ScrollTimeline ? new ScrollTimeline({ source: pager, axis: 'x' }) : null;
  pager.addEventListener('scroll', () => {
    if (!pw || view !== 'home' || pager.clientWidth !== pw) return; // (a phone that was just turned tells of a scroll first, and of its new size after that)
    const x = pager.scrollLeft / pw; place(x * cw); choose(clamp(Math.round(x), 0, 6));
    if (swipe && !(pull && pull.on) && !sel.getAnimations().length) [sel, flip].forEach((el, j) => el.animate({ transform: ['translateX(0px)', `translateX(${(j ? -6 : 6) * cw}px)`] }, { timeline: swipe, fill: 'both' })); // (px: WebKit rounds the box that a percentage is of)
  }, { passive: true });

  // a tap on a day: the ink glides there, and the day it left makes way for the new one (it is the leaf inside the page
  // that moves: a browser snaps to where a page seems to be, so a page that moved would take the scroller along)
  function goTo(to) {
    const from = cur, dir = to > from ? 1 : -1;
    if (to === from) { leaves[to].scrollTo({ top: 0, behavior: still.matches ? 'auto' : 'smooth' }); return; }
    const x = shift(sel).m41, slid = shift(leaves[from]).m41 - (pager.scrollLeft - from * pw);
    [sel, flip, ...leaves].forEach(el => el.getAnimations().forEach(a => a.cancel()));
    leaves[to].scrollTop = 0; pager.scrollLeft = to * pw; place(to * cw); choose(to);
    if (still.matches) return;
    const o = { duration: 420, easing: GLIDE }, off = (to - from) * pw, t = v => ({ transform: `translateX(${v}px)` });
    play(sel, [t(x), t(to * cw)], o); play(flip, [t(-x), t(-to * cw)], o);
    play(leaves[from], [t(off + slid), t(off - dir * pw)], o); play(leaves[to], [t(slid + dir * pw), t(0)], o);
  }

  // the ink taken by the finger and pulled along the week
  let pull = null;
  strip.addEventListener('pointerdown', e => {
    if (!e.isPrimary) return; // a second finger leaves the first one its pull
    pull = null; if (e.button || !cw) return;
    const x = e.clientX - strip.getBoundingClientRect().left;
    if (Math.floor(x / cw) === cur) pull = { id: e.pointerId, x: e.clientX, from: cur * cw, on: false };
  });
  strip.addEventListener('pointermove', e => {
    if (!pull || e.pointerId !== pull.id) return;
    const d = e.clientX - pull.x;
    if (!pull.on) { if (Math.abs(d) < 6) return; pull.on = true; pull.x = e.clientX; free(); place(pull.from); try { strip.setPointerCapture(e.pointerId); } catch (err) { /* gone already */ } pager.style.scrollSnapType = 'none'; return; }
    pager.scrollLeft = clamp(pull.from + d, 0, 6 * cw) / cw * pw; place(clamp(pull.from + d, 0, 6 * cw));
  });
  const drop = () => {
    const p = pull; pull = null; if (!p || !p.on) return;
    const at = pager.scrollLeft, to = clamp(Math.round(at / pw), 0, 6), o = { duration: 260, easing: OUT }, t = v => ({ transform: `translateX(${v}px)` });
    pager.scrollLeft = to * pw; pager.style.scrollSnapType = ''; place(to * cw); choose(to); dropped = performance.now();
    if (still.matches) return;
    play(sel, [t(at / pw * cw), t(to * cw)], o); play(flip, [t(-at / pw * cw), t(-to * cw)], o);
    leaves.forEach((el, j) => { if (Math.abs(j - to) < 2) play(el, [t(to * pw - at), t(0)], o); });
  };
  let dropped = -1e9;
  strip.addEventListener('pointerup', drop); strip.addEventListener('pointercancel', drop);

  // ---- the log ----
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
    return bits.join(', ');
  }
  // The days marked on the widget that have no session here: they count, but nobody knows more of them.
  // (on a day that traded, a session of another workout may have gone with it: only one of the same name stands for the mark)
  function onlyMarked() { return Object.keys(marks).filter(d => !log.some(e => Sync.planned(e) === d && (e.name === marks[d] || (!isStretch(e) && !(d in moves))))); }
  const planOf = date => planAt(date).days[DAYS[noon(date).getDay()]] || {}; // what the plan has on a day
  function drawLog() {
    const all = [...log, ...onlyMarked().map(date => ({ date, name: marks[date], marked: true }))].sort((a, b) => (a.date < b.date) - (a.date > b.date));
    const d = new Date(), y = d.getFullYear(), m = d.getMonth(), done = new Set(all.map(e => e.date));
    const month = all.filter(e => e.date.startsWith(`${y}-${pad(m + 1)}`)), mins = month.reduce((a, e) => a + (e.mins || 0), 0);
    const lead = (new Date(y, m, 1).getDay() + 6) % 7, n = new Date(y, m + 1, 0).getDate(), marked = [];
    let cal = ORDER.map(k => `<div class="wd">${WD[k].slice(0, 3)}</div>`).join('') + '<div></div>'.repeat(lead);
    for (let i = 1; i <= n; i++) { const k = `${y}-${pad(m + 1)}-${pad(i)}`, on = done.has(k); if (on) marked.push(i); cal += `<div data-date="${k}" class="${on ? 'did' : ''}${i === d.getDate() ? ' today' : ''}">${i}</div>`; }
    const shown = all.slice(0, 40), secs = e => (e.blocks || []).filter(b => !b.skipped && b.secs > 0), longest = Math.max(1, ...shown.map(e => secs(e).reduce((a, b) => a + b.secs, 0)));
    logEl.innerHTML = `<div class="band"><div class="cal" role="img" aria-label="${esc(marked.length ? `Days trained in ${MONTHS[m]}: ${marked.join(', ')}` : `No day trained in ${MONTHS[m]} yet`)}">${cal}</div></div>
      <div class="sheet"><div class="in"><h1 class="title">${MONTHS[m]}</h1>
      <p class="sub"><span>${all.length ? `${count(month.length, 'session')}${mins ? ', ' + (mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`) : ''}` : 'Nothing logged yet'}</span></p>
      <ol class="sessions">${shown.map(e => { const t = noon(e.date);
        return `<li class="session"><div class="ln"><b class="n">${esc(e.name)}</b><span class="d">${e.date.slice(0, 7) === ymd(d).slice(0, 7) ? WD[DAYS[t.getDay()]].slice(0, 3) : MONTHS[t.getMonth()].slice(0, 3)} ${t.getDate()}</span></div>
        ${e.marked ? '' : `<div class="bars">${secs(e).map(b => `<i class="done" style="width:calc(${(b.secs / longest * 100).toFixed(2)}% - 3px)"></i>`).join('')}</div>`}<p class="last">${esc(e.marked ? 'Done on the widget' : summary(e))}</p></li>`; }).join('')}</ol>
      <h2 class="part">Sync with the widget</h2><div id="sync" class="body"></div></div></div>`;
    $('#copy').disabled = $('#save').disabled = !all.length; drawSync();
  }

  // The strip opens out into the month, and folds back: the paper slides down off the calendar while the week, lying on
  // top of it, fades away. Both start from the same band and the same paper, so only the words are seen to change: the old
  // ones go first, then the new ones come, or the two would be read through each other.
  const side = () => (view === 'info' ? infoEl : logEl); // the page that is open beside the week, or makes way for it
  const unfold = el => { const f = h => h.offsetHeight; return f($('#home .band')) - f(el.querySelector('.band')); };
  const words = (el, from, to, o) => el.querySelectorAll('.cal, .cols, .in').forEach(x => play(x, [{ opacity: from }, { opacity: to }], { easing: 'ease-out', fill: 'both', ...o }));
  function openPage(name) {
    view = app.dataset.view = name; const el = side(); if (name === 'log') drawLog(); else drawInfo(plan.i);
    el.hidden = false; el.scrollTop = 0; showKeys(name); if (name === 'info') fitInfo();
    const gone = () => { home.hidden = view !== 'home'; };
    if (still.matches) return gone();
    play(el.querySelector('.sheet'), [{ transform: `translateY(${unfold(el)}px)` }, { transform: 'none' }], { duration: 440, easing: GLIDE });
    words(el, 0, 1, { duration: 220, delay: 90 });
    play(home, [{ opacity: 1 }, { opacity: 0 }], { duration: 110, easing: 'ease-out', fill: 'both' }).onfinish = e => { gone(); e.target.cancel(); };
  }
  function closePage() {
    const el = side(), name = view; home.hidden = false; view = app.dataset.view = 'home'; fitWeek(); showKeys('home');
    const gone = () => { el.hidden = view !== name; };
    if (still.matches) return gone();
    words(el, 1, 0, { duration: 100 });
    if (el.scrollTop < 40) play(el.querySelector('.sheet'), [{ transform: 'none' }, { transform: `translateY(${unfold(el)}px)` }], { duration: 340, easing: GLIDE, fill: 'both' });
    play(home, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 90, easing: 'ease-out', fill: 'backwards' }).onfinish = gone;
  }

  // ---- the plan: all its weeks, what one of them asks for, and what is good to know ----
  let seen = 0; // the week that is shown
  let body = store.get('wk-body-v1', {}); // what was typed in for the food estimate. It stays on this phone: it is in no log that is sent
  const isLong = b => !!b.miles, longRun = w => ORDER.reduce((a, k) => Math.max(a, ...((w.days[k] || {}).blocks || []).map(b => b.miles || 0)), 0);
  function drawInfo(i) {
    seen = Math.max(0, i); const W = SCHED.weeks || [{ days: plan.days }], far = Math.max(1, ...W.map(longRun)), named = new Set(W.flatMap(w => ORDER.flatMap(k => ((w.days[k] || {}).blocks || []).filter(isLong).map(b => b.name))));
    const ran = new Set([...log.filter(e => (e.blocks || []).some(b => named.has(b.name) && !b.skipped)).map(e => e.date), ...Object.keys(marks).filter(date => (planOf(date).blocks || []).some(isLong))].map(date => Plan.weekAt(SCHED, date)).filter(w => w.state === 'on').map(w => w.i));
    const state = j => (ran.has(j) ? 'done' : j === plan.i && plan.state === 'on' ? 'open' : j < plan.i || plan.state === 'after' ? 'miss' : 'next');
    infoEl.innerHTML = `<div class="band"><div class="weeks"><div class="sel" aria-hidden="true"></div><div class="cols">${W.map((w, j) => { const m = longRun(w);
      return `<button class="col wk" data-act="wk" data-i="${j}" aria-label="Week ${j + 1}, ${m ? 'longest run ' + miles(m) : 'no long run'}"><span class="wd">${m || ''}</span><span class="stk">${m ? `<i class="${state(j)}" style="height:${(m / far * 100).toFixed(1)}%"></i>` : '<i class="dash"></i>'}</span><span class="sh">${j + 1}</span></button>`; }).join('')}</div></div></div>
      <div class="sheet"><div class="in"><div id="wk"></div>
      <h2 class="part">Your numbers</h2><p class="last">For the food estimate, kept on this phone only.</p>
      <div class="body">${[['lb', 'Weight', 'lb'], ['ft', 'Height', 'ft'], ['in', '', 'in'], ['age', 'Age', 'years']].map(([k, label, u]) => `<label class="${k}">${label ? `<b>${label}</b>` : ''}<span><input data-body="${k}" inputmode="decimal" enterkeyhint="done" autocomplete="off" maxlength="5" aria-label="${{ lb: 'Weight in pounds', ft: 'Height, feet', in: 'Height, inches', age: 'Age in years' }[k]}" value="${esc(body[k])}">${u}</span></label>`).join('')}
      ${[['sex', 'Sex', [['male', 'Male'], ['female', 'Female']]], ['day', 'Most of the day', [['sitting', 'Sitting'], ['feet', 'On your feet']]]].map(([k, label, two]) => `<div class="two"><b>${label}</b><span>${two.map(([v, t]) => `<button data-act="body" data-k="${k}" data-v="${v}">${t}</button>`).join('')}</span></div>`).join('')}</div>
      ${(SCHED.info || []).map(x => `<h2 class="part">${esc(x.title)}</h2>${x.lines.map(l => `<p class="say">${esc(l)}</p>`).join('')}`).join('')}</div></div>`;
    fed = drawWk();
  }
  // A number was typed or picked: the food above it changes, the thumb's place on the page does not. `end`: the numbers
  // are complete for the first time, so the page goes up to what they come to.
  let fed = false;
  function drawBody(end) {
    store.set('wk-body-v1', body); const h = $('#wk').offsetHeight, shown = drawWk(); infoEl.scrollTop += $('#wk').offsetHeight - h;
    if (!end) return;
    if (shown && !fed) infoEl.scrollTo({ top: $('#food').offsetTop - 24, behavior: still.matches ? 'auto' : 'smooth' });
    fed = shown;
  }
  // the part that goes with the week that is shown
  function drawWk() {
    const W = SCHED.weeks || [{ days: SCHED.days }], w = W[seen], dates = weekDates(SCHED.weeks && seen ? ymd(new Date(noon(SCHED.start).getTime() + seen * 6048e5)) : SCHED.start);
    const d = s => { const x = noon(s); return [MONTHS[x.getMonth()].slice(0, 3), x.getDate()]; }, [m1, d1] = d(dates[0]), [m2, d2] = d(dates[6]), days = Plan.moved(w.days, dates, moves).days;
    const all = ORDER.reduce((a, k) => a + ((days[k] || {}).min || 0), 0), f = Plan.food({ ...body, inches: (num(body.ft) || 0) * 12 + (num(body.in) || 0), lb: num(body.lb), age: num(body.age), day: body.day || 'sitting' }, days), n = x => x.toLocaleString('en-US');
    $('#wk').innerHTML = `<h1 class="title">Week ${seen + 1} of ${W.length}</h1><p class="sub"><span>${m1} ${d1} to ${m1 === m2 ? '' : m2 + ' '}${d2}</span><span>${hours(all)}</span></p>${w.note ? `<p class="say">${esc(w.note)}</p>` : ''}
      <ol class="days">${ORDER.map(k => { const x = days[k] || {}, long = (x.blocks || []).find(isLong); return `<li class="ln"><span class="w">${WD[k].slice(0, 3)}</span><b class="n">${esc(x.name || 'Rest')}${long ? `, ${miles(long.miles)}` : ''}</b><span class="d">${x.min ? hours(x.min) : ''}</span></li>`; }).join('')}</ol>
      <h2 class="part" id="food">Food this week</h2>${f ? `<p class="kcal"><b>${n(f.day)}</b> calories a day</p>
      <ol class="days"><li class="ln"><b class="n">The whole week</b><span class="d">${n(f.week)}</span></li><li class="ln"><b class="n">Used by the workouts</b><span class="d">${n(f.work)}</span></li>${f.work ? `<li class="ln"><b class="n">Most on ${WD[f.top.key]}</b><span class="d">${n(f.top.kcal)}</span></li>` : ''}<li class="ln"><b class="n">Protein a day</b><span class="d">${f.protein[0]} to ${f.protein[1]} g</span></li></ol>
      <p class="say">An estimate, and it can be a few hundred off. It counts your body at rest, an ordinary day, this week's workouts and ${Plan.EXTRA} extra a day to build muscle.</p><p class="say">Weigh yourself once a week. Losing two weeks in a row? Eat 200 more a day. Gaining more than a pound a week? Eat 200 less.</p>`
      : '<p class="say">Fill in your numbers below, and the calories this week takes show up here.</p>'}`;
    infoEl.querySelectorAll('.wk').forEach((b, j) => b.setAttribute('aria-pressed', String(j === seen)));
    infoEl.querySelectorAll('.two button').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.k === 'day' ? body.day || 'sitting' : body[b.dataset.k]) === b.dataset.v)));
    $('#earlier').disabled = !seen; $('#later').disabled = seen === W.length - 1;
    return !!f;
  }
  const spot = i => infoEl.querySelector('.cols').clientWidth / infoEl.querySelectorAll('.wk').length * i;
  function fitInfo() { const x = infoEl.querySelector('.sel'); x.style.width = spot(1) + 'px'; x.style.transform = `translateX(${spot(seen)}px)`; }
  function showWk(i) {
    const n = infoEl.querySelectorAll('.wk').length, to = clamp(i, 0, n - 1), dir = to > seen ? 1 : -1; if (to === seen) return;
    const x = infoEl.querySelector('.sel'), from = shift(x).m41; seen = to; drawWk(); fitInfo(); if (still.matches) return;
    x.getAnimations().forEach(a => a.cancel()); play(x, [{ transform: `translateX(${from}px)` }, { transform: `translateX(${spot(to)}px)` }], { duration: 420, easing: GLIDE });
    play($('#wk'), [{ transform: `translateX(${dir * 28}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: OUT });
  }

  // ---- a slip of paper out of the bar: other ways to do an exercise, or a day to trade with ----
  let slip = null, under = ''; // what is on it, and the keys it covers
  function openAlt(names) {
    const list = names.map(n => [n.replace(/, (left|right)$/, ''), otherWays(n)]).filter(([n, w], i, a) => w && a.findIndex(x => x[0] === n) === i); if (!list.length) return;
    openSlip('Other ways', list.map(([n, w]) => `<h2 class="part">${esc(n)}</h2><dl>${w.map(([when, what]) => `<dt>${esc(when)}</dt><dd>${esc(what)}</dd>`).join('')}</dl>`).join(''));
  }
  // The other days of the week that the workout of day `i` can trade places with.
  function openMove(i) {
    const to = trades(i), d = week[i]; if (!to.length) return;
    const note = o => (o.from === d.key && d.from === o.key ? 'puts it back' : !o.day.blocks.length ? '' : o.state.includes('done') ? 'started' : o.left === 'miss' ? 'missed' : '');
    openSlip('Swap days', `<h2 class="part">Swap ${d.when ? WD[d.key] : 'today'} with</h2><ol class="picks">${to.map(k => { const o = week[k]; return `<li><button data-act="trade" data-i="${i}" data-k="${k}"><span class="w">${o.when ? WD[o.key].slice(0, 3) : 'Today'}</span><b class="n">${esc(o.day.blocks.length ? o.day.name : 'Rest')}</b><span class="d">${note(o)}</span></button></li>`; }).join('')}</ol>`);
  }
  // The workouts of two days trade places: the week is drawn again, and the two columns are inked in.
  function trade(i, k) {
    const ok = trades(i).includes(k); closeAlt(); if (!ok) return;
    saveMoves(Sync.movesOf(Plan.swap(moves, week[i].date, week[k].date))); drawWeek(i); sync();
    if (still.matches) return;
    for (const j of [i, k]) for (const c of [cols[j], flip.children[j]]) c.querySelectorAll('.stk i').forEach((b, n) => play(b, [{ transform: 'scaleX(0)' }, { transform: 'none' }], { duration: 420, delay: 120 + n * 30, easing: OUT }));
    play(leaves[i].firstElementChild, [{ transform: 'translateY(12px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, delay: 80, easing: OUT });
  }
  function openSlip(label, inner) {
    if (slip) return;
    slip = $('#alt'); under = view === 'run' ? 'run' : 'home';
    const bar = keys.offsetHeight, h = $('.ks.on').offsetHeight;
    slip.innerHTML = `<div class="veil" data-act="shut"></div><section class="slip" role="dialog" aria-label="${label}"><div class="in">${inner}</div></section>`;
    slip.style.bottom = bar + 'px'; $('#k-alt button').style.height = h + 'px'; slip.hidden = false; showKeys('alt');
    { const p = slip.lastChild; p.classList.toggle('long', p.scrollHeight > p.clientHeight + 1); }
    if (still.matches) return;
    play(slip.firstChild, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
    play(slip.lastChild, [{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: 420, easing: GLIDE });
  }
  function closeAlt(at = 0, now) { // at: how far it was pulled down already
    if (!slip) return; const el = slip; slip = null; showKeys(under);
    if (still.matches || now) { el.hidden = true; return; }
    play(el.firstChild, [{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: 'ease-out', fill: 'both' });
    play(el.lastChild, [{ transform: `translateY(${at}px)` }, { transform: 'translateY(101%)' }], { duration: 260, easing: GLIDE, fill: 'both' }).onfinish = () => { if (slip !== el) el.hidden = true; };
  }
  let tug = null; // pulled down by the finger
  $('#alt').addEventListener('pointerdown', e => { const p = e.target.closest('.slip'); tug = slip && p && e.isPrimary && !p.matches('.long') ? { p, y: e.clientY, d: 0 } : null; });
  $('#alt').addEventListener('pointermove', e => { if (!tug || !e.isPrimary) return; tug.d = Math.max(0, e.clientY - tug.y); tug.p.style.transform = `translateY(${tug.d}px)`; });
  const let_go = () => { const t = tug; tug = null; if (!t || !t.d) return; t.p.style.transform = ''; if (t.d > 70 && slip) closeAlt(t.d); else if (!still.matches) play(t.p, [{ transform: `translateY(${t.d}px)` }, { transform: 'none' }], { duration: 260, easing: OUT }); };
  $('#alt').addEventListener('pointerup', let_go); $('#alt').addEventListener('pointercancel', let_go);

  // When a key under the thumb last changed its meaning: a second tap right after it was meant for what it said before.
  let turned = -1e9;
  const tooSoon = () => performance.now() - turned < 320;
  function showKeys(name) { turned = performance.now(); for (const k of ['home', 'log', 'info', 'alt', 'run']) $('#k-' + k).classList.toggle('on', k === name); }

  let quiet = 0;
  function say(text) {
    const el = $('#say'); clearTimeout(quiet); el.textContent = text; el.classList.add('on');
    quiet = setTimeout(() => el.classList.remove('on'), 2800);
  }

  // ---- sound and screen ----
  function initAudio() {
    try {
      if (!audio) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) audio = new AC(); }
      if (audio && audio.state !== 'running' && audio.state !== 'closed') audio.resume().catch(() => {});
    } catch (e) { audio = null; }
  }
  function beep(freq, dur) {
    if (!audio) return;
    if (audio.state !== 'running') { audio.resume().catch(() => {}); return; } // stopped by a call: what is put on a stopped clock sounds later, all at once
    try {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
      o.frequency.value = freq; o.type = 'sine';
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + dur + 0.02);
    } catch (e) { /* no sound is not a reason to stop */ }
  }
  let asking = false;
  async function keepAwake(on) {
    try {
      if (on && !lock && !asking && navigator.wakeLock) {
        asking = true; const l = await navigator.wakeLock.request('screen').finally(() => { asking = false; });
        if (!run) { await l.release(); return; } // the session ended while the phone was thinking about it
        lock = l; l.addEventListener('release', () => { if (lock === l) lock = null; });
      }
      if (!on && lock) { const l = lock; lock = null; await l.release(); }
    } catch (e) { /* not given: the next tap asks again */ }
  }

  // ---- the running session ----
  const saveRun = () => store.set('wk-run-v1', run);
  const elapsed = () => ((run.paused || now()) - run.s0) / 1000;
  const step = () => run.steps[run.i];
  const total = () => step().secs + run.extra;
  const nextWork = i => { for (let j = i + 1; j < run.steps.length; j++) if (run.steps[j].kind === 'work') return run.steps[j]; return null; };
  const subOf = st => (st.sub || '').replace(/ · /g, ', '); // (a session left open by the first version has dots in it)

  function enterStep() {
    const st = step(); run.cur = {};
    if (st.kind !== 'work' || !st.fields || !st.fields.length) return;
    if (st.fields.includes('weight')) {
      let w = null;
      for (let j = run.i - 1; j >= 0 && w == null; j--) if (run.steps[j].b === st.b && run.res[j] && run.res[j].w != null) w = run.res[j].w;
      if (w == null) { const l = last.get(st.name); if (l && l.b.sets && l.b.sets.length) w = l.b.sets[0].w; }
      run.cur.w = w == null ? 0 : w;
    }
    if (st.fields.includes('reps')) run.cur.r = st.max ? Plan.best(log, st.name) || '' : st.reps != null ? st.reps : 0; // (no best set yet: nothing to start from)
    if (st.fields.includes('distance')) run.cur.dist = '';
  }

  // Both faces of the stage are drawn from here: the one on paper, with the real controls, and its copy inside the ink.
  function face(copy) {
    const st = step(), rest = st.kind === 'rest', nx = nextWork(run.i), at = rest && nx ? nx : st, f = rest ? [] : st.fields || [];
    const id = s => (copy ? '' : ` id="${s}"`), later = run.steps[run.i + 1];
    const r = row(run.steps, at.b), mark = s => (s.j < run.i ? (run.res[s.j] && !run.res[s.j].skip ? 'done' : 'miss') : run.steps[s.j] === at ? 'open' : 'next');
    const big = rest || st.secs != null || st.up, small = !big; // an untimed set: its own clock runs small beside its number
    const clock = c => `<span${id('dig')} class="dig${c}" role="timer"></span>`;
    const l = rest ? (nx ? subOf(nx) : '') : lastText(st.name, st.set), asks = f.includes('weight') || f.includes('reps');
    const told = f.includes('weight') && !f.includes('reps') && st.reps != null && !/reps$/.test(st.sub) ? `, ${st.reps} reps` : ''; // the reps to do, where they are not asked for
    const side = (k, s, more) => copy ? `<span class="pm ${more ? 'more' : 'less'}"></span>`
      : `<button class="pm ${more ? 'more' : 'less'}" data-act="${more ? 'inc' : 'dec'}" data-k="${k}" data-s="${s}" aria-label="${more ? 'More' : 'Less'} ${k === 'w' ? 'weight' : 'reps'}"></button>`;
    const val = (k, label, u) => `<${copy ? 'span' : 'label'} class="val"><span><span class="n" data-n="${k}"></span><small>${esc(u)}</small></span>${copy ? '' : `<input id="f-${k}" data-k="${k}" aria-label="${esc(label)}" inputmode="decimal" enterkeyhint="done" autocomplete="off">`}</${copy ? 'span' : 'label'}>`;
    let mid = '';
    if (big) mid += clock(' big');
    else if (!asks && st.reps != null) mid += `<p class="reps"><b class="dig-reps">${esc(st.reps)}</b><small>reps</small></p>`;
    if (f.includes('weight')) mid += `<div class="step">${side('w', 5)}${val('w', `Weight in ${unit()}`, unit())}${side('w', 5, 1)}</div>`;
    if (f.includes('reps')) mid += `<div class="step">${side('r', 1)}${val('r', 'Reps', 'reps')}${side('r', 1, 1)}</div>`;
    if (f.includes('distance')) mid += `<div class="step dist"><span class="lb">Distance</span>${val('dist', `Distance in ${dunit()}`, dunit())}</div>`;
    return `<div class="in"><h2 class="name"${id('name')}>${rest ? esc(st.label || 'Rest') : !otherWays(st.name) ? esc(st.name) : esc(st.name).replace(/\S+$/, w => `<span class="whole">${w}`) + (copy ? `<span class="swap">${SWAP}</span>` : `<button class="swap" data-act="alt" data-name="${esc(st.name)}" aria-label="Other ways to do it">${SWAP}</button>`) + '</span>'}</h2>${r.a.length > 1 ? bars(r, r.end, mark) : ''}
      <p class="sub"><span${id('sub')}>${esc(rest ? (nx ? `Next: ${nx.name}` : '') : subOf(st) + told)}</span><span>${small ? clock('') : ''}</span></p>
      ${l ? `<p class="last"${id('last')}>${esc(l)}</p>` : ''}<div class="mid${big && f.length ? ' both' : ''}">${mid}</div>
      <p class="then"${id('next')}>${rest ? '' : later ? `Next: <b>${later.kind === 'rest' ? `${esc(later.label || 'Rest')} ${fmt(later.secs)}` : esc(later.name)}</b>` : 'Last one'}</p></div>`;
  }
  let digs = [], drawn = -1; // the two clocks on the stage, and the step they belong to
  function drawFaces() {
    base.innerHTML = face(false); neg.innerHTML = face(true); drawn = run.i;
    digs = [...app.querySelectorAll('.face .dig')];
    for (const k in run.cur) showNum(k);
    paint();
  }
  function showNum(k) {
    const v = run.cur[k], none = v === '' || v == null, inp = document.getElementById('f-' + k);
    app.querySelectorAll(`.face [data-n="${k}"]`).forEach(n => { if (n.classList.contains('n')) { n.textContent = none ? '0' + (k === 'dist' ? '.0' : '') : v; n.style.setProperty('--l', n.textContent.length); n.classList.toggle('none', none); } });
    if (inp && inp !== document.activeElement) inp.value = none ? '' : v;
  }
  function drawHead() {
    const st = step(), nx = nextWork(run.i), b = st.kind === 'rest' && nx ? nx.b : st.b, n = run.blocks.length, rest = st.kind === 'rest';
    const h = Math.min(6.4, (44 - 2 * (n - 1)) / n);
    $('#stack').style.cssText = `--bg:${n > 6 ? 2 : 3}px;--bh:${h.toFixed(2)}px;--bl:${h < 5 ? 1 : 1.25}px`;
    $('#stack').innerHTML = run.blocks.map((_, i) => `<i class="${i === b ? 'open' : i > b ? 'next' : run.steps.some((s, j) => s.b === i && s.kind === 'work' && run.res[j] && !run.res[j].skip) ? 'done' : 'miss'}"></i>`).join('');
    $('#who').textContent = `${run.name}, ${b + 1} of ${n}`;
    runEl.dataset.kind = st.kind;
    $('#prev').disabled = !run.i; $('#plus').disabled = st.secs == null; $('#skip').disabled = rest;
    $('#main').textContent = rest ? 'Skip ' + (st.label || 'rest').toLowerCase() : 'Done';
    drawPause();
  }
  function drawPause() {
    const on = !!run.paused;
    $('#pause').textContent = on ? 'Resume' : 'Pause'; $('#pause').classList.toggle('on', on);
    if (on) runEl.dataset.paused = ''; else delete runEl.dataset.paused;
    base.classList.toggle('off', on); neg.classList.toggle('off', on);
  }

  // The clock. Counted from the wall clock, never by ticks; it wakes only when a digit is due to change.
  let timer = 0, rung = 0, text = '';
  function paint() {
    const st = step(), el = elapsed(), left = st.secs == null ? null : Math.ceil(Math.max(0, total() - el)), t = fmt(left == null ? el : left);
    $('#sess').textContent = fmt((now() - run.t0 - (run.gone || 0)) / 1000);
    if (drawn !== run.i) return;
    const hot = left != null && left <= 3 && !run.paused;
    digs.forEach(d => {
      if (d.textContent === t) return;
      d.textContent = t; d.dataset.n = t.length; d.classList.toggle('hot', hot);
      if (hot && left && !still.matches) play(d, [{ transform: 'scale(1.07)' }, { transform: 'none' }], { duration: 420, easing: OUT });
    });
  }
  function tick() {
    clearTimeout(timer); if (!run || view !== 'run') return;
    const st = step(), el = elapsed(); let wait = 1000;
    if (st.secs != null) {
      const left = total() - el, c = Math.ceil(left);
      if (!run.paused) {
        if (c >= 1 && c <= 3 && c !== rung) { rung = c; beep(660, 0.12); }
        if (left <= 0) { beep(990, 0.5); advance(false, true); return; }
      }
      wait = (left - c + 1) * 1000;
    } else wait = (Math.floor(el) + 1 - el) * 1000;
    paint();
    timer = setTimeout(tick, run.paused ? 1000 : clamp(wait + 6, 16, 1000));
  }

  // The levels. Work with a time: ink rises out of the bar and has filled the stage when the time is up. Rest: the stage
  // starts green and drains. `settle` ms go into getting there from wherever the ink is now, the rest is one straight run,
  // so between two taps the phone moves the level by itself.
  let topY = 0, botY = 0; // the stage, from the top of the app
  function measure() {
    const t = stage.offsetTop, h = stage.clientHeight; topY = t; botY = t + h;
    neg.style.top = t + 'px'; neg.style.height = h + 'px';
  }
  function move(el, copy, ys, settle, ms, ease = GLIDE) { // ys: from, (where the straight run starts,) to
    const end = ys[ys.length - 1], t = (y, s) => ({ transform: `translateY(${s * y}px)` });
    for (const [x, s] of copy ? [[el, 1], [copy, -1]] : [[el, 1]]) {
      x.getAnimations().forEach(a => a.cancel()); x.style.transform = t(end, s).transform;
      if (!(ms > 0)) continue;
      if (ys.length === 2) play(x, [t(ys[0], s), t(end, s)], { duration: ms, easing: settle ? ease : 'linear' });
      else play(x, [{ ...t(ys[0], s), easing: GLIDE }, { ...t(ys[1], s), offset: settle / ms, easing: 'linear' }, t(end, s)], { duration: ms });
    }
    return el.getAnimations()[0] || null;
  }
  function flow(settle, covered) {
    if (still.matches) settle = 0;
    if (drawn !== run.i) drawFaces(); // the ink on its way up over the step before was cut short
    const st = step(), rest = st.kind === 'rest', timed = st.secs != null, h = botY - topY;
    const all = timed ? total() : 1, p = timed ? clamp(elapsed() / all, 0, 1) : 0, left = timed && !run.paused ? Math.max(0, (all - elapsed()) * 1000) : 0;
    const from = shift(ink).m42, soon = clamp(p + settle / 1000 / all, 0, 1), y = q => botY - q * h;
    if (timed && !rest) { if (left > settle) move(ink, neg, settle ? [from, y(soon), topY] : [y(p), topY], settle, left); else move(ink, neg, [from, left ? topY : y(p)], 1, left || settle); }
    else move(ink, neg, [from, botY], 1, from < botY - 1 ? settle : 0);
    const g = shift(green).m42;
    if (rest) { if (covered || !settle) { if (left) move(green, null, [p * h, h], 0, left); else move(green, null, [p * h, p * h], 0, 0); } else if (left > settle) move(green, null, [g, soon * h, h], settle, left); else move(green, null, [g, left ? h : p * h], 1, left || settle); }
    else move(green, null, [g, h], 1, g < h - 1 && !covered ? settle || 0 : 0);
  }
  // Ink up out of the bar over the whole screen; what is under it changes; `then` lets it down again.
  function cover(then) {
    if (still.matches) { then(); return; }
    const from = Math.min(shift(ink).m42, app.clientHeight - keys.offsetHeight);
    const done = () => { busy--; then(); };
    busy++;
    move(ink, neg, [from, 0], 1, 300, RISE).finished.then(done, done);
  }

  // The picture after a step has changed. A set that was done lets the ink up over it before the next step shows.
  let turn = 0;
  function show(how) {
    const n = ++turn; rung = 0; turned = performance.now(); drawHead();
    if (how === 'flood' && !still.matches) move(ink, neg, [shift(ink).m42, topY], 1, 240, RISE).onfinish = () => { if (n === turn && run) { drawFaces(); flow(520, true); } };
    else {
      const covered = how === 'full'; drawFaces(); flow(covered ? 520 : 380, covered);
      if (!covered && !still.matches) for (const f of [base, neg]) play(f.firstElementChild, [{ transform: `translateX(${how === 'back' ? -28 : 28}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: OUT });
    }
    tick();
  }

  function startRun(key) {
    const d = dayOf(key), day = d.extra || d, steps = flatten(day); if (!steps.length) return;
    run = { date: ymd(new Date()), day: key, name: day.name, blocks: day.blocks.map(b => b.name), steps, i: 0, t0: now(), s0: now(), paused: 0, extra: 0, res: [], cur: {} };
    enterStep(); saveRun(); initAudio(); keepAwake(true); neg.innerHTML = '';
    cover(() => { openRun(); flow(560, true); });
  }
  function openRun() {
    view = app.dataset.view = 'run'; home.hidden = logEl.hidden = infoEl.hidden = true; runEl.hidden = false; keepAwake(true);
    showKeys(slip ? 'alt' : 'run'); disarm(); measure(); drawHead(); drawFaces(); tick();
  }

  function advance(skip, itself) {
    // a block that ran out behind a locked screen ended when its time was up, not when the phone was opened again
    const st = step(), over = st.secs == null ? 0 : Math.max(0, elapsed() - total()), r = { took: Math.round(elapsed() - over), skip: !!skip };
    if (!skip && st.kind === 'work') {
      if (run.cur.w != null) r.w = num(run.cur.w);
      if (run.cur.r != null) r.r = num(run.cur.r);
      if (run.cur.dist != null && run.cur.dist !== '') r.dist = num(run.cur.dist);
    }
    if (st.max && r.r) run.steps.forEach((s, j) => { if (j > run.i && s.of === st.name) s.reps = Plan.share(r.r, s.share); }); // a new best set counts from the next set on
    run.res[run.i] = r; run.i++;
    if (run.i >= run.steps.length) { run.i--; return finish(true, now() - over * 1000); }
    run.s0 = now(); run.paused = 0; run.extra = 0;
    enterStep(); saveRun();
    show(st.kind === 'rest' || skip ? 'on' : itself ? 'full' : 'flood');
  }
  function back() {
    if (!run.i) return;
    run.i--; run.res.length = run.i; run.s0 = now(); run.paused = 0; run.extra = 0; enterStep(); saveRun(); show('back');
  }
  function pause() {
    if (run.paused) { run.s0 += now() - run.paused; run.paused = 0; initAudio(); } else run.paused = now();
    saveRun(); drawPause(); flow(0); tick();
  }

  let armed = 0;
  function disarm() { clearTimeout(armed); armed = 0; $('#end').textContent = 'End'; $('#end').classList.remove('sure'); }
  function end() {
    if (armed) { disarm(); run.res[run.i] = { took: Math.round(elapsed()), skip: true }; finish(false); return; }
    $('#end').textContent = 'End now?'; $('#end').classList.add('sure'); armed = setTimeout(disarm, 3000);
  }

  function finish(done, at = now()) {
    closeAlt(0, true);
    const blocks = run.blocks.map((name, bi) => {
      const work = []; run.steps.forEach((st, j) => { if (st.b === bi && st.kind === 'work' && run.res[j]) work.push({ st, r: run.res[j] }); });
      const out = { name, secs: work.reduce((a, x) => a + (x.r.skip ? 0 : x.r.took), 0), skipped: !work.length || work.every(x => x.r.skip) };
      const sets = work.filter(x => !x.r.skip && (x.r.w != null || x.r.r != null)).map(x => ({ w: x.r.w == null ? null : x.r.w, r: x.r.r == null ? null : x.r.r }));
      if (sets.length) out.sets = sets;
      const dist = work.map(x => x.r.dist).find(v => v != null); if (dist != null) out.distance = dist;
      return out;
    });
    const entry = { id: run.t0, date: run.date, day: run.day, name: run.name, start: new Date(run.t0).toISOString(),
      mins: Math.max(1, Math.round((at - run.t0 - (run.gone || 0)) / 60000)), done: !!done, blocks };
    const any = blocks.some(b => !b.skipped);
    // (on a phone put back from a backup it may be in the log already, from the place: then the fuller of the two stays)
    const much = e => (e.done ? 1000 : 0) + e.blocks.filter(b => !b.skipped).length, twin = log.find(e => e.id === entry.id);
    if (any && !(twin && much(twin) >= much(entry))) { log = [entry, ...log.filter(e => e !== twin)].sort((a, b) => b.id - a.id); store.set('wk-log-v1', log); readLog(); }
    clearTimeout(timer); turn++; run = null; saveRun(); keepAwake(false); view = 'end'; sync();
    if (done) beep(1320, 0.7);
    cover(() => {
      view = app.dataset.view = 'home'; runEl.hidden = true; home.hidden = false; base.innerHTML = neg.innerHTML = ''; showKeys('home');
      drawWeek(Sync.planned(entry) < weekDates()[0] ? null : ORDER.indexOf(entry.day)); move(green, null, [0, green.offsetHeight || 2000], 0, 0);
      move(ink, neg, [0, app.clientHeight], 1, still.matches ? 0 : 620);
      if (any && !still.matches) inkIn();
      say(any ? 'Saved to the log' : 'Nothing done, nothing saved');
    });
  }
  // the bars of the day that was just done are drawn in, block by block
  function inkIn() {
    const from = [{ transform: 'scaleX(0)' }, { transform: 'none' }], o = (j, k) => ({ duration: 520, delay: 240 + j * 80 + k * 30, easing: OUT, fill: 'backwards' });
    flip.children[cur].querySelectorAll('.done').forEach((b, j) => play(b, from, o(j, 0)));
    pages[cur].querySelectorAll('.block').forEach((li, j) => li.querySelectorAll('.bars .done').forEach((b, k) => play(b, from, o(j, k))));
  }

  // ---- the log, out ----
  function exportText() {
    return JSON.stringify({ app: 'workout', exported: new Date().toISOString(), schedule: SCHED.name || '', unit: unit(), distanceUnit: dunit(), sessions: log, ...(Object.keys(marks).length ? { doneOnWidget: marks } : {}) }, null, 1);
  }
  async function copyLog() {
    const text = exportText();
    try { await navigator.clipboard.writeText(text); say('Log copied. Paste it into the chat.'); }
    catch (e) {
      const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (e2) { ok = false; } ta.remove();
      say(ok ? 'Log copied. Paste it into the chat.' : 'Could not copy here.');
    }
  }
  async function saveLog() {
    const name = `workout-log-${ymd(new Date())}.json`, text = exportText();
    try {
      const file = new File([text], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; } // (a title would go along as a message of its own)
    } catch (e) { if (e && e.name === 'AbortError') return; }
    try {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name;
      document.body.appendChild(a); a.click(); a.remove(); say('Log file saved.');
    } catch (e) { copyLog(); }
  }

  // ---- the widget ----
  // A widget cannot look into this browser, nor this page into the widget: they meet in the owner's private place
  // (sync.js). What was done here goes there, what was marked on the widget comes back. The address of the place is on
  // this phone only, never in a log that goes out; the log here stays the one that counts, with a signal or without.
  let shared = store.get('wk-place-v1', null); // { at: the address, sent: the sessions it has, told: the week as it was told, on: when they last met, no: it was refused }
  let meeting = false, once = false, looked = false, misses = 0, later = 0;
  const alone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches; // opened from the Home Screen: a storage of its own, which no other page can read
  const ask = (url, o) => { const c = new AbortController(); setTimeout(() => c.abort(), 15000); return fetch(url, { cache: 'no-store', signal: c.signal, ...o }); }; // (all of the answer has to be there by then)
  const refused = e => /^HTTP 40[0134]/.test(e.message), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const savePlace = () => store.set('wk-place-v1', shared), ids = () => [...new Set(log.map(e => e.id))].sort((a, b) => a - b);
  // The swapped weeks from this one on, every day of them: what the place still has of an older swap in such a week goes.
  const ahead = () => { const monday = weekDates()[0]; return Object.fromEntries(Object.keys(moves).filter(d => d >= monday).flatMap(weekDates).map(d => [d, moves[d] || d])); };
  // This week as the widget is told of it. A day that traded and has nothing done, a rest day too, may still have at the
  // place what was done of the workout it had before: that is taken back in the same write as the swap.
  function mine() {
    const [, days] = weekNow(), app = Sync.board(days.filter(d => !d.day.extra).map(d => ({ date: d.date, part: d.own, full: d.full })));
    if (log.some(e => !isStretch(e) && days.some(d => d.date === Sync.planned(e)))) for (const d of days) if (d.date in moves && d.own.length && !(d.date in app)) app[d.date] = 'part ' + '0'.repeat(d.own.length);
    return { app, first: log.length ? earliest(log.map(e => e.date)) : '', moves: ahead() };
  }
  // Tells the place of this week, and of the sessions that it does not have. `listed`: those that are on its list.
  async function tell(listed, w = mine()) {
    const all = ids(), news = log.filter(e => !shared.sent.includes(e.id));
    await Sync.push(shared.at, { ...w, has: all.filter(id => !listed.includes(id)) }, news, ask);
    shared.sent = all; shared.told = JSON.stringify(mine()); savePlace();
  }
  // Sessions that are only in the place come into the log. (A phone that has no room left throws here, and nothing has changed.)
  function take(there) { const all = Sync.union(log, there); if (all === log) return false; localStorage.setItem('wk-log-v1', JSON.stringify(all)); log = all; readLog(); return true; }
  // First goes what is new here, for the app may be closed right after a session. Then it looks at what the place has. If
  // that is not what this phone knows (another phone was there too, or the place was emptied), the two logs become one, and
  // what the place lacks is told again.
  async function meet(joining) {
    if (!joining && (log.some(e => !shared.sent.includes(e.id)) || JSON.stringify(mine()) !== shared.told)) await tell(shared.sent).catch(e => { if (!refused(e)) throw e; }); // (maybe refused only because it has one of the sessions in another form)
    const got = await Sync.pull(shared.at, ask), both = Sync.bothMoves(moves, got.moves);
    if (!same(both, moves)) { saveMoves(both); if (slip && slip.querySelector('.picks')) closeAlt(); fresh(); } // (days that traded elsewhere: what the slip offers is old)
    if (got.none || !same(got.has, ids())) { const there = await Sync.entries(shared.at, ask); if (take(there)) fresh(); shared.sent = there.map(e => e.id); }
    const w = mine(); // (a day that was begun and has another workout since: what was said of it holds no more)
    for (const d of weekNow()[1]) if (!d.day.extra && d.date in got.app && !(d.date in w.app) && log.some(e => Sync.planned(e) === d.date)) w.app[d.date] = 'part ' + '0'.repeat(d.own.length);
    if (got.none || ids().some(id => !got.has.includes(id)) || (w.first && w.first !== got.first) || Object.keys(w.app).some(d => w.app[d] !== got.app[d]) || Object.keys(w.moves).some(d => w.moves[d] !== got.moves[d])) await tell(got.has, w);
    Object.assign(shared, { told: JSON.stringify(mine()), on: now(), no: false }); savePlace();
    if (!same(got.marks, marks)) { marks = got.marks; store.set('wk-marks-v1', marks); fresh(); }
  }
  // What came in is drawn as soon as the week stands still: never under a finger, a swipe or a glide, which it would cut off.
  let due = 0, stir = -1e9;
  ['touchstart', 'touchmove', 'scroll'].forEach(n => pager.addEventListener(n, () => { stir = performance.now(); }, { capture: true, passive: true }));
  function fresh() {
    clearTimeout(due); if (!built || run || view === 'end') return; const x = pager.scrollLeft / pw;
    if (view === 'home' && pw && (performance.now() - stir < 300 || Math.abs(x - cur) > 0.01 || leaves[cur].getAnimations().length)) due = setTimeout(fresh, 150); else renew(true);
  }
  async function sync() {
    if (!shared || !SCHED) return; if (meeting) { once = true; return; }
    clearTimeout(later); later = 0; meeting = true; let lost;
    do { once = lost = false; try { await meet(); } catch (e) { lost = !refused(e); if (!lost) { shared.no = true; savePlace(); } } } while (once);
    meeting = false; drawSync();
    if (later) return; // the app was opened again meanwhile, and asks in a moment
    if (lost) askIn(misses++ ? 60000 : 4000); else { misses = 0; if (looked) askIn(5000); looked = false; }
  }
  const askIn = ms => { clearTimeout(later); later = setTimeout(() => { later = 0; if (!document.hidden) sync(); }, ms); };
  // The app has come into view, or the signal is back. It asks a moment later: an iPhone that is just waking the page up
  // loses what is asked in the same instant. And once more after a few seconds: a tap on the widget may still be on its way.
  function look() { looked = true; misses = 0; askIn(400); }
  // The address was pasted in: the sessions that are in the place already come here (a new phone), then all goes on as above.
  async function join(at) {
    say('One moment'); while (meeting) await new Promise(r => setTimeout(r, 100)); // (it may be asking at the old address just now)
    clearTimeout(later); later = 0; meeting = true; const was = shared;
    try { shared = { at, sent: [], told: '' }; await meet(true); say('Address saved'); }
    catch (e) { shared = was; savePlace(); say(refused(e) ? 'That address was refused' : 'Could not reach it. Paste it once more later.'); }
    meeting = false; drawSync(); if (once) sync();
  }
  // Its part of the log page. A browser is no place for the address, unless it is the one with the log: every page of the
  // same site could read it there.
  function drawSync() {
    if (view !== 'log' || $('#sync').contains(document.activeElement)) return; // (never while something is being pasted)
    if (!alone && !shared && !log.length) { $('#sync').innerHTML = '<p class="last">Set this up in the app on your Home Screen.</p>'; return; }
    const t = shared && shared.on && new Date(shared.on);
    $('#sync').innerHTML = `${t ? `<div class="two"><b>Last synced</b><span id="synced">${ymd(t) === ymd(new Date()) ? 'Today' : `${WD[DAYS[t.getDay()]].slice(0, 3)}, ${MONTHS[t.getMonth()].slice(0, 3)} ${t.getDate()}`}, ${t.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span></div>` : ''}
      <label class="at"><b>Private address</b><input data-place type="text" inputmode="url" enterkeyhint="done" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${t ? 'Saved' : 'Paste it here'}" aria-label="The private address"></label>${shared && shared.no ? '<p class="last">The private address was refused. Paste the new one.</p>' : ''}`;
  }

  // ---- taps ----
  function bump(el) {
    if (drawn !== run.i) return; // the set is done, the ink is on its way up over it
    const k = el.dataset.k, s = parseFloat(el.dataset.s) * (el.dataset.act === 'inc' ? 1 : -1), was = num(run.cur[k]) || 0;
    const v = Math.max(0, Math.round((was + s) * 10) / 10); if (v === run.cur[k]) return;
    run.cur[k] = v; saveRun(); const inp = document.getElementById('f-' + k); if (inp) inp.blur(); showNum(k);
    if (!still.matches) play(base.querySelector(`.n[data-n="${k}"]`), [{ transform: `translateY(${s > 0 ? 9 : -9}px)`, opacity: .35 }, { transform: 'none', opacity: 1 }], { duration: 160, easing: OUT });
  }
  // + and − held down keep counting
  let hold = 0, held = null;
  const release = () => { clearTimeout(hold); hold = 0; };
  document.addEventListener('pointerdown', ev => {
    release(); held = null;
    const typed = document.activeElement; // an iPhone's number pad has no key that closes it: a tap next to the number does
    if (typed && typed.matches('input') && !ev.target.closest('.val, label, button')) typed.blur();
    const el = ev.target.closest('.pm[data-act]'); if (!el || !run || ev.button) return;
    let n = 0; const again = () => { if (!run || !el.isConnected) return; held = el; bump(el); hold = setTimeout(again, ++n > 12 ? 45 : 95); };
    hold = setTimeout(again, 420);
  });
  for (const t of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(t, release);

  document.addEventListener('click', ev => {
    const el = ev.target.closest('[data-act]'); if (!el || el.disabled || busy) return;
    press(el.dataset.act, el);
    if (run && view === 'run') { initAudio(); keepAwake(true); } // a phone gives a beep and a screen that stays on only to a tap
  });
  function press(act, el) {
    if (slip) { if (tooSoon()) return; if (act === 'shut') closeAlt(); else if (act === 'trade') trade(+el.dataset.i, +el.dataset.k); }
    else if (act === 'move') openMove(+el.dataset.i);
    else if (act === 'alt') openAlt(el.dataset.name ? [el.dataset.name] : (b => (b.items || [b]).map(x => x.name))(week[ORDER.indexOf(el.dataset.day)].what.blocks[+el.dataset.b]));
    else if (act === 'day') { if (performance.now() - dropped > 300) goTo(ORDER.indexOf(el.dataset.day)); }
    else if (act === 'wk') showWk(+el.dataset.i);
    else if (act === 'earlier' || act === 'later') { if (view === 'info') showWk(seen + (act === 'later' ? 1 : -1)); }
    else if (act === 'body') { body[el.dataset.k] = el.dataset.v; drawBody(true); }
    else if (view !== 'run') {
      if (tooSoon()) return;
      if (act === 'start') startRun(week[cur].key);
      else if (act === 'log' || act === 'info') { openPage(act); if (act === 'log') sync(); }
      else if (act === 'week') closePage();
      else if (act === 'copy') copyLog();
      else if (act === 'save') saveLog();
    } else if (!run) return;
    else if (act === 'inc' || act === 'dec') { if (held === el) held = null; else bump(el); }
    else if (act === 'pause') pause();
    else if (act === 'plus') { run.extra += 15; saveRun(); flow(320); tick(); }
    else if (act === 'end') end();
    else if (tooSoon()) return;
    else if (act === 'done') advance(false);
    else if (act === 'skip') advance(true);
    else if (act === 'prev') back();
  }
  // a number is typed into a field nobody sees; the big digits show it, on ink while it is being typed
  document.addEventListener('focusin', ev => { const k = ev.target.dataset && ev.target.dataset.k; if (k && ev.target.matches('input')) { ev.target.value = ''; ev.target.parentElement.classList.add('typing'); } });
  document.addEventListener('focusout', ev => { const k = ev.target.dataset && ev.target.dataset.k; if (k && ev.target.matches('input')) { ev.target.parentElement.classList.remove('typing'); if (run) showNum(k); } });
  document.addEventListener('input', ev => { const k = ev.target.dataset && ev.target.dataset.body; if (k) { body[k] = ev.target.value.replace(',', '.').trim(); drawBody(); } });
  document.addEventListener('change', ev => { if (ev.target.dataset && ev.target.dataset.body) drawBody(true); });
  document.addEventListener('input', ev => { const t = ev.target, at = t.matches('[data-place]') && Sync.place(t.value); if (at) { t.value = ''; t.blur(); join(at); } }); // (it is out of sight before anything else happens)
  document.addEventListener('focusout', ev => { if (ev.target.matches('[data-place]')) setTimeout(() => redraw(true)); }); // (what came in meanwhile)
  document.addEventListener('change', ev => { const t = ev.target; if (t.matches('[data-place]') && t.value.trim() && !Sync.place(t.value)) { t.value = ''; say('That is not the private address'); } });
  document.addEventListener('input', ev => { const k = ev.target.dataset && ev.target.dataset.k; if (k && run && drawn === run.i) { run.cur[k] = ev.target.value.replace(',', '.'); saveRun(); showNum(k); } });
  document.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.matches('input')) ev.target.blur(); if (ev.key === 'Escape') closeAlt(); });

  // an iPhone moves the whole screen up for its keyboard, and does not always bring it back
  if (window.visualViewport) visualViewport.addEventListener('resize', () => {
    const typed = document.activeElement;
    if (visualViewport.scale < 1.01 && !(typed && typed.matches('input')) && (scrollY || visualViewport.offsetTop)) scrollTo(0, 0);
  });

  let sized = 0;
  window.addEventListener('resize', () => { cancelAnimationFrame(sized); sized = requestAnimationFrame(() => { if (view === 'run' && run) { measure(); flow(0); } else if (view === 'home') fitWeek(); else if (view === 'info') fitInfo(); }); });

  // The phone keeps the app in the background for days: coming back must show the right day and the newest schedule.
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) return;
    if (run) { if (view === 'run') { keepAwake(true); forgotten(); tick(); if (run) flow(0); } return; }
    if (SCHED && built !== ymd(new Date())) { closeAlt(0, true); drawWeek(); redraw(); }
    look(); if (await loadSchedule()) { renew(); sync(); }
  });
  window.addEventListener('online', look);

  // ---- start ----
  async function loadSchedule(first) { // true when it brought something new
    try {
      const r = await (first || fetch('schedule.json', { cache: 'no-cache' })); if (!r || !r.ok) return false;
      const s = await r.json(); if (!s || !(s.days || s.weeks) || JSON.stringify(s) === JSON.stringify(SCHED)) return false;
      SCHED = s; store.set('wk-sched', s); return true;
    } catch (e) { return false; }
  }
  // A new version of the app takes over by itself, but never in a session and never under a finger.
  function keepUp() {
    if (!('serviceWorker' in navigator) || !isSecureContext) return;
    const sw = navigator.serviceWorker; let had = !!sw.controller, next = false, used = false, reg = null;
    const swap = () => { if (next && !used && !run) { next = false; location.reload(); } };
    sw.addEventListener('controllerchange', () => { if (had) { next = true; swap(); } had = true; });
    document.addEventListener('pointerdown', () => { used = true; }, true);
    document.addEventListener('visibilitychange', () => { if (document.hidden) { used = false; return; } swap(); if (reg) reg.update().catch(() => {}); });
    sw.register('sw.js').then(r => { reg = r; }, () => {});
  }
  // Four hours in which nobody touched it: the session was forgotten, not running. That time is in none of its clocks, nor
  // in the minutes that are logged, and what was running starts over. But a last block ended when its time was up, and the
  // session with it.
  function forgotten() {
    const idle = now() - (run.paused || run.s0); if (idle < 4 * 3600e3 || (!run.paused && step().secs != null && run.i === run.steps.length - 1)) return;
    run.gone = (run.gone || 0) + idle; run.s0 += idle; if (run.paused) run.paused += idle; else run.extra = 0;
  }
  // The first picture: today, or the session that was left open. Its clock went on while the app was gone, as it does
  // behind a locked screen: a stopwatch shows the whole time, a block whose time is up is over. Then it waits for Resume.
  // A set starts its small clock afresh.
  function begin() {
    drawWeek(); if (!run) return;
    forgotten(); const st = step();
    if (st.secs == null && !st.up) { run.s0 = now(); run.paused = run.extra = 0; }
    openRun();
    if (run && !run.paused) pause(); else if (run) flow(0);
  }
  // `soft`: only what is done has changed, which may come in at any moment. Nobody loses their place over it.
  function redraw(soft) { if (view === 'log' && !logEl.contains(document.activeElement)) drawLog(); if (view === 'info' && !infoEl.contains(document.activeElement)) { drawInfo(soft ? seen : plan.i); fitInfo(); } }
  // (the day that is shown stays, unless the new schedule has another week there: then it goes to today)
  function renew(soft) {
    if (!built) return begin(); if (run) return;
    const was = plan.i + plan.state, at = Plan.weekAt(SCHED, ymd(new Date())), stay = built === ymd(new Date()) && was === at.i + at.state, top = leaves[cur].scrollTop;
    if (!soft) closeAlt(0, true); drawWeek(stay ? cur : null); if (soft && stay) leaves[cur].scrollTop = top; redraw(soft);
  }
  async function boot() {
    readLog(); if (alone && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); // the log is not to go when the phone runs out of room
    if ($('#top').offsetHeight) document.documentElement.classList.add('old');
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    if (run && (!run.steps || !run.steps[run.i])) { run = null; saveRun(); }
    if (SCHED && (SCHED.days || SCHED.weeks)) { begin(); looked = true; sync(); } // at once, from the last schedule: the new one follows if there is one
    if (await loadSchedule(window.early)) { renew(); sync(); }
    if (!built) pager.innerHTML = '<div class="page on"><div class="leaf"><div class="in"><h1 class="title">Workout</h1><p class="note">The schedule could not be loaded. Open the app once with a connection.</p></div></div></div>';
    keepUp();
    setTimeout(() => { if (!audio) try { const AC = window.AudioContext || window.webkitAudioContext; if (AC) audio = new AC(); } catch (e) { audio = null; } }, 1200); // made ahead of time: it costs a frame or two at the first tap
  }
  boot();
})();
