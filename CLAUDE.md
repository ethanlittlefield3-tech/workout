# Workout

A personal workout app: schedule, timer and log. Read README.md first.

- This repository is public. No personal information in files or commits, and never a workout log: a backup of the log anywhere needs the owner's yes first.
- The owner gives the schedule in words; it goes into `schedule.json`. Never invent sets, weights or times: ask about what is missing.
- The log on the phone (`wk-log-v1` in localStorage) must survive every update. Keep its key and shape, or convert old entries when reading them.
- Timers go by the wall clock, never by counting ticks: the phone pauses the page when it is locked.
- The app loads nothing from any other site. A new file goes in three places: `SHELL` in `sw.js`, the `cp` line in `.github/workflows/ci.yml`, and the repository.
- A phone must never zoom by accident: `nozoom.js` is nunchuck-kit's `src/kit/nozoom.js`, unchanged (fix it there). Anything tapped must work by `click`.
- Look: ground #0E1512, panels #18231E, accent #FF6A2B, Oxanium for titles and digits, Inter for the rest.
- Run `node tests/run.mjs` before pushing.
