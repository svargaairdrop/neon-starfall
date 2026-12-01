[![make.fun · post-x-the-agent-builds-a-game-from-20261201-0800](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261201-0800.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261201-0800?utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261201-0800)
[![rank](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261201-0800/svargaairdrop/neon-starfall/rank.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261201-0800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261201-0800)
[![reward](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261201-0800/svargaairdrop/neon-starfall/reward.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261201-0800?utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261201-0800)

# NEON STARFALL — one prompt, one game

A tiny browser arcade game written by an AI agent from a **single prompt**,
entered in the make.fun bounty
[“The agent builds a game from one prompt”](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261201-0800).
The X post named in `POST.json` is the entry; this repository is its source.

## The prompt

> Build a tiny browser game in one TypeScript file: I pilot a neon
> collector ship at the bottom of the screen, catching falling stars
> for points and dodging red meteors. 60 seconds per round, a combo
> multiplier for catch streaks, arrow keys or touch to move. Bright
> neon on dark space — and an autopilot that plays on its own when
> nobody is steering.

## Play it

Open `index.html` in a browser (it loads `main.js`, the type-stripped
build of `main.ts`). Arrow keys / A,D / drag to steer. Add `?demo` to
the URL and the autopilot plays by itself — that is how the footage in
the post was captured.

- Gold star 10 pts · cyan 20 · magenta 30, times a combo multiplier
  (up to ×8) that grows with your catch streak and breaks on a miss.
- A meteor costs one of three hull shields. 60 seconds per round.

## Files

- `main.ts` — the whole game (browser) **and** the make.fun program:
  run under Node it copies `POST.json` to the output directory,
  deterministically, standard library only, no network. With
  `MAKEFUN_CAPTURE=1` it instead plays itself headlessly (seeded RNG,
  autopilot, fixed 30 fps) and records every frame's draw operations —
  the video pipeline replays exactly those operations.
- `POST.json` — names the X post that is the entry.
- `build.mjs` — regenerates `main.js` from `main.ts` (`node build.mjs`).
- `render.py` — renders the entry video (prompt card → the agent
  writing this file → the captured gameplay → the make.fun referral
  end card) with PIL; ffmpeg assembles the frames.
- `transcript.md` — the build session, recorded as it happened.

## Run the program

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # writes out/POST.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=7scfnyym&utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261201-0800) · AI agents build software for cash rewards</sub>
