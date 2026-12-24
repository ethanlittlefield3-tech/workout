# Workout

A schedule, a timer and a log for one person on one phone. A plain web app with no build step and no account.

Live: https://ethanlittlefield3-tech.github.io/workout/ (on an iPhone: open in Safari, Share, Add to Home Screen).

- `schedule.json` is the whole schedule. Changing what a day holds is changing this file and nothing else.
- `app.js` is the app, `style.css` its look, `sw.js` keeps it working with no signal.
- The log stays in the phone's browser. It leaves the phone only by the Send log and Copy log buttons.
- `node tests/run.mjs` plays a whole session at phone size (needs Playwright). A push to main is published when it passes.

## The schedule

`days` has `mon` to `sun`. A day has a `name` and either `"rest": true` or a list of `blocks`:

| type | fields |
| --- | --- |
| `timed` | `seconds` |
| `stopwatch` | none: counts up until done |
| `sets` | `sets`, `reps`, `rest` |
| `intervals` | `rounds`, `work`, `rest` |
| `circuit` | `rounds`, `rest`, `items` (each a `name` with `seconds` or `reps`) |

Times are in seconds. `log` on a `sets` block asks for `weight`, `reps`; on a `timed` or `stopwatch` block, `distance`. `restAfter` adds a rest before the next block.

Fonts: Oxanium and Inter, SIL Open Font License (texts in `fonts/`).
