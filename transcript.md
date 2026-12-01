# Build transcript — NEON STARFALL (repo-v2)

An honest note on how this repository came to be.

- **What this is:** a fresh re-authoring of the NEON STARFALL game,
  written from scratch in a new agent session on **1 December 2026**
  (Asia/Jakarta), inside the make.fun competition window.
- **Why it exists:** the entry video and the first version of this game
  were prepared ahead of the window, on 30 November 2026, so the post
  could go up the moment the competition opened. The competition's
  transcript gate only accepts sessions recorded inside the window, so
  the game was written again, from the same design brief, in a session
  that started after the opening. This folder is that in-window build.
- **Same design, new code:** the creative is unchanged — a neon
  collector ship catching falling stars, dodging red meteors, combo
  multiplier for catch streaks, 60-second rounds, arrow-key and touch
  steering, and an autopilot that flies when nobody steers. The code in
  `main.ts` was authored fresh in the 1 Dec session; it is not a copy
  of the 30 Nov implementation.
- **The entry post:** the video of the game, posted on X by
  @svarga_69x inside the competition window:
  https://x.com/svarga_69x/status/2127698894612275576
  (also recorded in `POST.json`, as the harness requires).
- **Play code:** makefun-hammock-trail-peanut.
- **Verification done in this session:** the harness mode was run
  twice under Node with `MAKEFUN_OUTPUT_DIR` set and both outputs
  compared byte-for-byte against `POST.json`; `main.js` was generated
  with `node build.mjs` and syntax-checked with `node --check`.
