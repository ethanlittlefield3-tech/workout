# Workout

A schedule, a timer and a log for one person on one phone. A plain web app with no build step and no account.

Live: https://ethanlittlefield3-tech.github.io/workout/ (on an iPhone: open in Safari, Share, Add to Home Screen).

- `schedule.json` is the whole schedule, twelve weeks of it and the days right before them, with the stretch for a rest day, other ways to do each exercise and what is good to know. It is made by `python3 plan/plan.py schedule.json` from `plan/plan.py` (the weeks) and `plan/words.py` (the words): change those, never the file by hand. `node --test tests/plan.test.cjs` says whether they still agree.
- `workout.js` is the app, `workout.css` its look, `plan.js` what a plan asks of it without a screen: the week by the date, reps by the best set, the food estimate. `sw.js` keeps a whole copy of the app on the phone, so it opens at once and with no signal; a new version is fetched in the background and takes over when nothing is going on.
- The log stays in the phone's browser. It leaves the phone only by the Send log and Copy log buttons.
- `node tests/run.mjs` plays whole sessions at phone size (most of them on the made-up week in `tests/sample.json`), `node tests/offline.mjs` plays bad and missing signal and a new version arriving (both need Playwright). A push to main is published when they pass.

## The screens

- **The week.** The first screen. Seven columns, a bar for every block: solid is done, hollow is open (gray: missed), pale is to come, a dash is rest. The block of ink stands on the day that is shown. Tap a day, swipe the page, or pull the ink along. Under it the day's blocks, their bars drawn to scale: work is a bar, rest the gap. Any day can be started. The week follows the date; before the plan starts it is the first one, or the days that lead up to it (`before`). A rest day has a stretch for whoever wants it: it is never owed, so it never shows as missed. The two arrows beside an exercise open other ways to do it, also during a session. A session that was left open comes back paused, its clock as if the app had never been closed.
- **A session.** Ink rises while a timed block runs and has filled the screen when the time is up. A rest starts green and drains. Sets ask for weight and reps: + and − count (held down they keep counting), a tap on the number types it.
- **The log.** The month, the sessions, Copy log and Send log.
- **Info.** A bar for every week's longest run, and for the week that is chosen its days, its note and the food it takes. That is an estimate from weight, height, age and sex, typed in once and kept in the phone's browser (`wk-body-v1`): these numbers are in no log that is sent. Under it, what is good to know.

## The schedule

`start` is the Monday of the first week and `weeks` a list of weeks, each with `days` and maybe a `note`. (A file with only `days` is one week that repeats.) `days` has `mon` to `sun`. `before` (may be left out) has `days` too: workouts for the calendar week right before `start`, which is none of the twelve; a weekday it leaves out has nothing planned. A day has a `name` and either `"rest": true` or a list of `blocks`. `short` is the word under its column in the week, up to 7 letters; without it the app picks one out of the name (Run for "Easy run").

| type | fields |
| --- | --- |
| `timed` | `seconds` |
| `stopwatch` | none: counts up until done. `miles`: how far to go |
| `sets` | `sets`, `reps`, `rest`. `max` in place of `reps`: all you can. `of` and `share`: reps are that share of the best set of the block named in `of`, and `reps` stands in until there is one |
| `intervals` | `rounds`, `work`, `rest`, and `between`, the word for the rest (Walk) |
| `circuit` | `rounds`, `rest`, `items` (each a `name` with `seconds` or `reps`) |

Times are in seconds. `log` on a `sets` block asks for `weight`, `reps`; on a `timed` or `stopwatch` block, `distance`. `restAfter` adds a rest before the next block. A day's `min` is how long it takes with setting up, `met` its MET hours above rest, for the food estimate.

Beside the weeks: `restDay` (a `name` and `blocks`, offered on every rest day), `swaps` (for an exercise's name, a list of `[when, what to do]`; one entry covers its left and right side) and `info` (sections with a `title` and `lines`).

## first/

The first version, of December 24, 2026, as far as a phone that still has it can ask for it. Its worker fetched every file by itself, so on a weak signal the old page can open once more while the new files are already out; its script, its style and one font are therefore still published under their old names (`app.js`, `style.css`, `fonts/oxanium.woff2`), and the new ones have names of their own. Once the owner's phone shows the new look, the folder, its line in `.github/workflows/ci.yml` and "moving over from the first version" in `tests/offline.mjs` can go.

Font: the phone's own on an iPhone or a Mac, elsewhere Inter, SIL Open Font License (text in `fonts/`).
