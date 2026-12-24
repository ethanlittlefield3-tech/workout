# Workout

A schedule, a timer and a log for one person on one phone. A plain web app with no build step and no account.

Live: https://ethanlittlefield3-tech.github.io/workout/ (on an iPhone: open in Safari, Share, Add to Home Screen).

- `schedule.json` is the whole schedule. Changing what a day holds is changing this file and nothing else.
- `workout.js` is the app, `workout.css` its look. `sw.js` keeps a whole copy of the app on the phone, so it opens at once and with no signal; a new version is fetched in the background and takes over when nothing is going on.
- The log stays in the phone's browser. It leaves the phone only by the Send log and Copy log buttons.
- `node tests/run.mjs` plays whole sessions at phone size, `node tests/offline.mjs` plays bad and missing signal and a new version arriving (both need Playwright). A push to main is published when they pass.

## The screens

- **The week.** The first screen. Seven columns, a bar for every block: solid is done, hollow is open (gray: missed), pale is to come, a dash is rest. The block of ink stands on the day that is shown. Tap a day, swipe the page, or pull the ink along. Under it the day's blocks, their bars drawn to scale: work is a bar, rest the gap. Any day can be started. A session that was left open comes back paused, its clock as if the app had never been closed.
- **A session.** Ink rises while a timed block runs and has filled the screen when the time is up. A rest starts green and drains. Sets ask for weight and reps: + and − count (held down they keep counting), a tap on the number types it.
- **The log.** The month, the sessions, Copy log and Send log.

## The schedule

`days` has `mon` to `sun`. A day has a `name` and either `"rest": true` or a list of `blocks`. `short` is the word under its column in the week, up to 7 letters; without it the app picks one out of the name (Run for "Easy run").

| type | fields |
| --- | --- |
| `timed` | `seconds` |
| `stopwatch` | none: counts up until done |
| `sets` | `sets`, `reps`, `rest` |
| `intervals` | `rounds`, `work`, `rest` |
| `circuit` | `rounds`, `rest`, `items` (each a `name` with `seconds` or `reps`) |

Times are in seconds. `log` on a `sets` block asks for `weight`, `reps`; on a `timed` or `stopwatch` block, `distance`. `restAfter` adds a rest before the next block.

## first/

The first version, of December 24, 2026, as far as a phone that still has it can ask for it. Its worker fetched every file by itself, so on a weak signal the old page can open once more while the new files are already out; its script, its style and one font are therefore still published under their old names (`app.js`, `style.css`, `fonts/oxanium.woff2`), and the new ones have names of their own. Once the owner's phone shows the new look, the folder, its line in `.github/workflows/ci.yml` and "moving over from the first version" in `tests/offline.mjs` can go.

Font: the phone's own on an iPhone or a Mac, elsewhere Inter, SIL Open Font License (text in `fonts/`).
