// What a plan of several weeks asks of the app, with no screen in it: which week a date is in, the days of it that
// traded places, how many reps a share of the best set is, the other ways to do an exercise, and an estimate of the
// food a week takes. (tests/plan.test.cjs)
(function (root) {
  'use strict';
  const ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  // Days are counted on the calendar, not in hours: a clock change must not move a week.
  const count = ymd => { const [y, m, d] = ymd.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400000; };

  // Before the start it is the first week, still to come, but for the week right before it if the schedule has days for
  // that one (`before`): they are none of the plan's weeks. After the end there is nothing left to do. A schedule without
  // `weeks` is one week that repeats.
  function weekAt(sched, ymd) {
    if (!sched.weeks) return { i: 0, of: 1, state: 'on', days: sched.days || {} };
    const n = sched.weeks.length, i = Math.floor((count(ymd) - count(sched.start)) / 7), at = Math.max(0, Math.min(n - 1, i));
    if (i === -1 && sched.before) return { i, of: n, state: 'lead', days: sched.before.days };
    return { i: at, of: n, state: i < 0 ? 'before' : i >= n ? 'after' : 'on', days: i >= n ? {} : sched.weeks[at].days };
  }

  // Days of a week that traded places. `moves` says for a date the date whose workout is done on it (the plan's own
  // where it says nothing). `dates`: the seven of the week, Monday first. `from`: for a day that has another day's
  // workout, the weekday that one was planned on. The plan itself is never changed.
  function moved(days, dates, moves) {
    const out = {}, from = {};
    // (a rest day that traded with another rest day holds what it was planned to hold: it did not move)
    ORDER.forEach((key, i) => { const j = dates.indexOf((moves || {})[dates[i]]), src = j < 0 ? key : ORDER[j]; if (days[src]) out[key] = days[src]; if (src !== key && JSON.stringify(days[src]) !== JSON.stringify(days[key])) from[key] = src; });
    return { days: out, from };
  }
  // The moves once the workouts on the dates `a` and `b` have traded places. A day that is back to its own keeps its
  // line (the private place has to be told of that too).
  const swap = (moves, a, b) => ({ ...moves, [a]: moves[b] || b, [b]: moves[a] || a });

  // The best set the log has of a block, newest session first. 0: never done.
  function best(log, name) {
    for (const e of log) for (const b of e.blocks || []) if (b.name === name && !b.skipped) { const r = Math.max(0, ...(b.sets || []).map(s => s.r || 0)); if (r) return r; }
    return 0;
  }
  const share = (r, part) => Math.max(1, Math.round(r * part));
  // Reps for a set that is a share of the best one; `reps` stands in until there is a best one.
  const repsFor = (block, log) => { const r = block.of ? best(log, block.of) : 0; return r ? share(r, block.share) : block.reps; };

  // Other ways to do an exercise, each [when, what to do]. One entry covers both sides.
  const swapsFor = (sched, name) => { const s = sched.swaps || {}; return s[name] || s[name.replace(/, (left|right)$/, '')] || null; };

  // Food, an estimate: what the body takes at rest (Mifflin-St Jeor), an ordinary day on top of it, the week's workouts
  // (`met`, the MET hours above rest, times the weight in kg), and a little extra to build muscle with.
  const EXTRA = 360, DAY = { sitting: 1.4, feet: 1.6 }, to = (x, step) => Math.round(x / step) * step;
  function food(body, days) {
    const kg = body.lb * 0.45359237, cm = body.inches * 2.54;
    if (!(body.lb >= 70 && body.lb <= 600 && body.inches >= 48 && body.inches <= 90 && body.age >= 14 && body.age <= 100 && (body.sex === 'male' || body.sex === 'female'))) return null; // (a number half typed is not one yet)
    const rest = 10 * kg + 6.25 * cm - 5 * body.age + (body.sex === 'female' ? -161 : 5), base = rest * (DAY[body.day] || DAY.sitting) + EXTRA;
    const work = ORDER.map(k => ((days[k] || {}).met || 0) * kg), sum = work.reduce((a, b) => a + b, 0), most = work.indexOf(Math.max(...work));
    const day = to(base + sum / 7, 50);
    return { day, week: day * 7, work: to(sum, 50), top: { key: ORDER[most], kcal: to(base + work[most], 50) }, protein: [to(kg * 1.4, 5), to(kg * 2, 5)] };
  }

  const api = { weekAt, moved, swap, best, share, repsFor, swapsFor, food, EXTRA };
  if (typeof module !== 'undefined') module.exports = api; else root.Plan = api;
})(this);
