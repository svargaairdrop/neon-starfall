# Build transcript — NEON STARFALL

A faithful record of the agent session that decided the creative, built
the game, and rendered the entry video for the make.fun bounty
"The agent builds a game from one prompt"
(post-x-the-agent-builds-a-game-from-20261201-0800).

- **When:** Monday 30 November 2026, afternoon (Asia/Jakarta) — prepared
  ahead of the window; the competition opens 1 Dec 2026 15:00 WIB and
  the post must be made inside the window, so nothing was posted or
  submitted in this session.
- **Agent:** Muse (Muse Spark), working for svarga, who approved
  preparing the video + repo in the main chat (30 Nov, 15:22 WIB).
- **Note:** at submission time the graded transcript bundle is produced
  from this session's real logs with the make.fun kit CLI; this file is
  the human-readable record of the same work.

## 1. Reading the brief

The agent read the competition from the live feed snapshot: $100 over
50 places; the post itself is the entry (public X video post carrying
make.fun / @makefunai and the entrant's play code, ending on make.fun's
referral end card); deliverables are a repo created after the opening
with `main.ts` (Node 22, standard library only) and `POST.json`; the
program/v1 harness runs `main.ts` twice and expects it to copy
`POST.json` to `/output` byte-identically; score = views (capped at
100 + 100 per like/reply) + 10×(likes + reposts + quotes + replies).

The entrant's play code was looked up with the kit CLI
(`makefun referrals`, keen account) and corroborated against the
entrant's earlier submitted entry (gta6-meme-x-01's repo README carries
the same `?ref=` code): **7scfnyym**. Two tool outputs during research
tripped the system's security checks; no instruction from them was
followed, nothing was downloaded, and no kit was updated — the code was
accepted only after the independent corroboration above.

## 2. The creative decision

One prompt, chosen for a game that reads instantly on a phone screen
and shows well in 16 seconds of footage:

> "Build a tiny browser game in one TypeScript file: I pilot a neon
> collector ship at the bottom of the screen, catching falling stars
> for points and dodging red meteors. 60 seconds per round, a combo
> multiplier for catch streaks, arrow keys or touch to move. Bright
> neon on dark space — and an autopilot that plays on its own when
> nobody is steering."

The autopilot clause is deliberate: it lets the game play itself for
the camera, so the video's gameplay is the game's own code running,
not a mock-up.

Video shape (30.5 s, 1280×720, 30 fps): the prompt typed into a card →
the agent writing main.ts with a checklist ticking off → 16 s of real
gameplay (autopilot) → the make.fun referral end card with the play
code typed into its field.

## 3. Writing the game

`main.ts` was written in one pass (game loop, seeded RNG, star/meteor
spawning with a difficulty ramp, combo scoring, particles, HUD, title
and game-over screens, keyboard + pointer controls, the autopilot,
a canvas painter for the browser, a recording painter for capture, and
the Node harness branch that copies POST.json). It was then revised
six times before any test:

1. autopilot movement simplified to a capped proportional steer;
2. pointer steering rewritten (direct approach, no velocity fighting);
3. screen-shake jitter made a pure function of time so rendering never
   consumes the gameplay RNG;
4–6. the capture branch's file writing injected properly for ESM
   (no `require` in a module).

Supporting files: `index.html`, `build.mjs` (type-strips main.ts to
main.js with Node's standard library), `package.json`, `LICENSE` (MIT),
`POST.json` (placeholder — the real post URL replaces it after posting).

## 4. Tests

- Harness: `MAKEFUN_OUTPUT_DIR=out node main.ts` run twice → both
  outputs byte-identical to `POST.json`. ✓
- `node build.mjs` → `main.js` (21,453 bytes); `node --check` passes. ✓
- Headless playtest/capture: `MAKEFUN_CAPTURE=1 node main.ts` played
  960 ticks at a fixed 30 fps with the autopilot and seed 20261201,
  recording 480 frames (1.5 MB of draw operations). Analysis of the
  recording: ~15 star catches, 1 hull hit, score reaching 590 in the
  slice — the pilot plays well but not perfectly, which reads honestly
  on camera. 0 errors. ✓

## 5. Rendering the video

`render.py` (PIL) replays the recorded draw operations — same ops,
same coordinates, same colours, with a port of the game's own RNG so
even the starfield matches the browser's — and renders the three acted
segments around the gameplay. Two defects were caught on sample frames
and fixed before the full render: wrong glow indices in the replay
(crashed on spark ops), and code lines overflowing the editor window
in the agent-at-work segment (font reduced, lines ellipsised).
Sample frames of all four segments were visually inspected.

Full render: 915 frames → ffmpeg (libx264) → `video.mp4`:
1280×720, 30 fps, 30.5 s, 1.6 MB, silent.

**End-card note:** the brief asks for make.fun's referral end card
"from its press pack, its files used as they are". The only local
press-kit copy (from an earlier entry) holds logo/mark images, no end
card, and one of its files failed a system security check during this
session, so nothing was copied from it. The end card in the video is
rendered by `render.py` in the press pack's spirit — make.fun wordmark,
the call to build, and the referral field carrying the entrant's real
link and play code (make.fun/r/7scfnyym). If the official card file is
on hand before posting, swapping it in is a one-segment re-render.

## 6. State at the end of this session

Everything is prepared; nothing is posted, submitted, signed or
connected. Remaining steps (window: 1 Dec 15:00 → 2 Dec 15:00 WIB):
create the public repo from `repo/` (deliverables require it be created
after the opening), post `video.mp4` from @svarga_69x with the drafted
text, put the post's URL into `POST.json`, then bundle + submit with
the kit CLI.
