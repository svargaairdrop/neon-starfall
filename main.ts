/**
 * NEON STARFALL — a tiny browser game built from ONE prompt.
 *
 * Entry for the make.fun bounty "The agent builds a game from one prompt"
 * (post-x-the-agent-builds-a-game-from-20261201-0800).
 *
 * THE PROMPT (the only instruction the game was built from):
 *   "Build a tiny browser game in one TypeScript file: I pilot a neon
 *    collector ship at the bottom of the screen, catching falling stars
 *    for points and dodging red meteors. 60 seconds per round, a combo
 *    multiplier for catch streaks, arrow keys or touch to move. Bright
 *    neon on dark space, and an autopilot that plays on its own when
 *    nobody is steering."
 *
 * HOW IT RUNS
 * - Browser: open index.html — it loads main.js, the type-stripped build
 *   of this file (see build.mjs). Everything renders on one canvas.
 * - Node (the make.fun program/v1 harness): running this file copies
 *   POST.json, which names the X post that is the entry, to the output
 *   directory ($MAKEFUN_OUTPUT_DIR, or /output). Nothing else is read or
 *   written, no network, standard library only, same bytes every run.
 * - Node capture mode (MAKEFUN_CAPTURE=1): plays the game headlessly
 *   with the autopilot and a seeded RNG at a fixed 30 fps, recording
 *   every frame's draw operations to $MAKEFUN_CAPTURE_OUT as JSON.
 *   The video pipeline replays those operations frame by frame, so the
 *   footage in the post is this exact code playing itself.
 */

// ---------------------------------------------------------------- types

interface Painter {
  bg(time: number): void;
  rect(x: number, y: number, w: number, h: number, c: string, a: number, glow: number): void;
  circle(x: number, y: number, r: number, c: string, a: number, glow: number): void;
  poly(pts: number[][], c: string, a: number, glow: number): void;
  line(x1: number, y1: number, x2: number, y2: number, c: string, w: number, a: number): void;
  spark(x: number, y: number, r: number, rot: number, c: string, a: number, glow: number): void;
  ring(x: number, y: number, r: number, c: string, w: number, a: number): void;
  text(s: string, x: number, y: number, size: number, c: string, align: string, a: number, bold: boolean, mono: boolean): void;
}

type Op = (string | number | number[][])[];

class RecordPainter implements Painter {
  ops: Op[] = [];
  bg(time: number): void { this.ops.push(["bg", time]); }
  rect(x: number, y: number, w: number, h: number, c: string, a: number, glow: number): void { this.ops.push(["rect", x, y, w, h, c, a, glow]); }
  circle(x: number, y: number, r: number, c: string, a: number, glow: number): void { this.ops.push(["circle", x, y, r, c, a, glow]); }
  poly(pts: number[][], c: string, a: number, glow: number): void { this.ops.push(["poly", pts, c, a, glow]); }
  line(x1: number, y1: number, x2: number, y2: number, c: string, w: number, a: number): void { this.ops.push(["line", x1, y1, x2, y2, c, w, a]); }
  spark(x: number, y: number, r: number, rot: number, c: string, a: number, glow: number): void { this.ops.push(["spark", x, y, r, rot, c, a, glow]); }
  ring(x: number, y: number, r: number, c: string, w: number, a: number): void { this.ops.push(["ring", x, y, r, c, w, a]); }
  text(s: string, x: number, y: number, size: number, c: string, align: string, a: number, bold: boolean, mono: boolean): void { this.ops.push(["text", s, x, y, size, c, align, a, bold ? 1 : 0, mono ? 1 : 0]); }
}

// ---------------------------------------------------------------- rng

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return function (): number {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- game

const W = 960;
const H = 540;
const SHIP_Y = H - 64;
const ROUND_SECONDS = 60;

interface Star { x: number; y: number; vy: number; kind: number; rot: number; vr: number; }
interface Meteor { x: number; y: number; vy: number; vx: number; r: number; rot: number; vr: number; }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; c: string; r: number; }
interface Floater { x: number; y: number; s: string; c: string; life: number; }

const STAR_STYLE = [
  { c: "#ffd94a", pts: 10 },   // gold
  { c: "#3ae2ff", pts: 20 },   // cyan
  { c: "#ff4ad8", pts: 30 },   // magenta, rare and fast
];

class Game {
  rng: () => number;
  phase: string = "title"; // title | play | over
  time: number = 0;
  roundLeft: number = ROUND_SECONDS;
  score: number = 0;
  best: number = 0;
  streak: number = 0;
  shields: number = 3;
  shipX: number = W / 2;
  shipVX: number = 0;
  stars: Star[] = [];
  meteors: Meteor[] = [];
  parts: Particle[] = [];
  floats: Floater[] = [];
  starTimer: number = 0;
  meteorTimer: number = 1.2;
  shake: number = 0;
  flash: number = 0;
  invuln: number = 0;
  demo: boolean = false;
  keys: { [k: string]: boolean } = {};
  pointerX: number = -1;

  constructor(seed: number) {
    this.rng = mulberry32(seed);
  }

  mult(): number { return Math.min(8, 1 + Math.floor(this.streak / 5)); }

  start(): void {
    this.phase = "play";
    this.roundLeft = ROUND_SECONDS;
    this.score = 0;
    this.streak = 0;
    this.shields = 3;
    this.stars = [];
    this.meteors = [];
    this.parts = [];
    this.floats = [];
    this.starTimer = 0.2;
    this.meteorTimer = 1.4;
    this.shake = 0;
    this.flash = 0;
    this.invuln = 0;
  }

  spawnStar(): void {
    const roll = this.rng();
    const kind = roll < 0.55 ? 0 : roll < 0.88 ? 1 : 2;
    const base = kind === 2 ? 300 : 150 + this.rng() * 110;
    this.stars.push({
      x: 30 + this.rng() * (W - 60), y: -24, vy: base, kind,
      rot: this.rng() * Math.PI, vr: (this.rng() - 0.5) * 2.4,
    });
  }

  spawnMeteor(): void {
    this.meteors.push({
      x: 30 + this.rng() * (W - 60), y: -30,
      vy: 250 + this.rng() * 140, vx: (this.rng() - 0.5) * 60,
      r: 13 + this.rng() * 9, rot: this.rng() * Math.PI, vr: (this.rng() - 0.5) * 3,
    });
  }

  burst(x: number, y: number, c: string, n: number, speed: number): void {
    for (let i = 0; i < n; i++) {
      const ang = this.rng() * Math.PI * 2;
      const sp = (0.3 + this.rng() * 0.7) * speed;
      this.parts.push({
        x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 40,
        life: 0, max: 0.45 + this.rng() * 0.4, c, r: 1.6 + this.rng() * 2.4,
      });
    }
  }

  pilot(dt: number): void {
    // Autopilot: dodge any meteor diving at the ship, else chase the
    // lowest star, preferring the valuable ones when they are close.
    let target = W / 2;
    let danger: Meteor | null = null;
    for (const m of this.meteors) {
      if (m.y > H - 260 && m.y < SHIP_Y && Math.abs(m.x - this.shipX) < 96) {
        if (!danger || m.y > danger.y) danger = m;
      }
    }
    if (danger) {
      target = danger.x < W / 2 ? Math.min(W - 50, danger.x + 190) : Math.max(50, danger.x - 190);
      if (Math.abs(danger.x - this.shipX) < 60) target = this.shipX < W / 2 ? W - 60 : 60;
    } else {
      let bestScore = -1e9;
      for (const s of this.stars) {
        if (s.y > SHIP_Y - 6) continue;
        const eta = (SHIP_Y - s.y) / Math.max(60, s.vy);
        const value = STAR_STYLE[s.kind].pts - Math.abs(s.x - this.shipX) * 0.03 - eta * 6;
        if (value > bestScore) { bestScore = value; target = s.x; }
      }
    }
    const dx = target - this.shipX;
    const maxStep = 660 * dt;
    const step = Math.max(-maxStep, Math.min(maxStep, dx * 9 * dt));
    this.shipX = Math.max(34, Math.min(W - 34, this.shipX + step));
  }

  update(dt: number): void {
    this.time += dt;
    // particles and floaters always animate
    for (const p of this.parts) { p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 300 * dt; }
    this.parts = this.parts.filter((p) => p.life < p.max);
    for (const f of this.floats) { f.life += dt; f.y -= 44 * dt; }
    this.floats = this.floats.filter((f) => f.life < 0.9);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 26);
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 2.4);
    if (this.phase !== "play") return;

    this.roundLeft -= dt;
    if (this.roundLeft <= 0) { this.roundLeft = 0; this.phase = "over"; this.best = Math.max(this.best, this.score); }

    // steering
    if (this.demo) {
      this.pilot(dt);
    } else {
      const accel = 3400;
      let ax = 0;
      if (this.keys["ArrowLeft"] || this.keys["a"]) ax -= accel;
      if (this.keys["ArrowRight"] || this.keys["d"]) ax += accel;
      if (ax !== 0) {
        this.shipVX += ax * dt;
        this.shipVX = Math.max(-680, Math.min(680, this.shipVX));
        this.shipX += this.shipVX * dt;
      } else if (this.pointerX >= 0) {
        const dx = this.pointerX - this.shipX;
        const maxStep = 920 * dt;
        this.shipX += Math.max(-maxStep, Math.min(maxStep, dx));
        this.shipVX = 0;
      } else {
        this.shipVX *= Math.pow(0.0001, dt);
        this.shipX += this.shipVX * dt;
      }
      this.shipX = Math.max(34, Math.min(W - 34, this.shipX));
    }

    // spawning ramps up as the round goes on
    const elapsed = ROUND_SECONDS - this.roundLeft;
    this.starTimer -= dt;
    if (this.starTimer <= 0) { this.spawnStar(); this.starTimer = Math.max(0.30, 0.58 - elapsed * 0.005) * (0.7 + this.rng() * 0.6); }
    this.meteorTimer -= dt;
    if (this.meteorTimer <= 0) { this.spawnMeteor(); this.meteorTimer = Math.max(0.75, 1.45 - elapsed * 0.012) * (0.7 + this.rng() * 0.6); }

    if (this.invuln > 0) this.invuln -= dt;

    // stars
    for (const s of this.stars) {
      s.y += s.vy * dt;
      s.rot += s.vr * dt;
      if (s.y >= SHIP_Y - 14 && s.y <= SHIP_Y + 16 && Math.abs(s.x - this.shipX) < 48) {
        s.y = 99999; // caught
        this.streak += 1;
        const gained = STAR_STYLE[s.kind].pts * this.mult();
        this.score += gained;
        this.burst(s.x, SHIP_Y - 18, STAR_STYLE[s.kind].c, 12, 190);
        this.floats.push({ x: s.x, y: SHIP_Y - 52, s: "+" + gained, c: STAR_STYLE[s.kind].c, life: 0 });
      } else if (s.y > H + 26) {
        s.y = 99999;
        this.streak = 0; // a missed star breaks the combo
      }
    }
    this.stars = this.stars.filter((s) => s.y < 9000);

    // meteors
    for (const m of this.meteors) {
      m.y += m.vy * dt;
      m.x += m.vx * dt;
      m.rot += m.vr * dt;
      if (this.invuln <= 0 && m.y > SHIP_Y - 30 && m.y < SHIP_Y + 14 && Math.abs(m.x - this.shipX) < 44) {
        m.y = 99999;
        this.shields -= 1;
        this.streak = 0;
        this.shake = 13;
        this.flash = 0.55;
        this.invuln = 1.1;
        this.burst(this.shipX, SHIP_Y - 10, "#ff5347", 18, 260);
        this.floats.push({ x: this.shipX, y: SHIP_Y - 58, s: "HULL HIT", c: "#ff5347", life: 0 });
        if (this.shields <= 0) { this.phase = "over"; this.best = Math.max(this.best, this.score); }
      }
    }
    this.meteors = this.meteors.filter((m) => m.y < H + 40);
  }

  render(g: Painter): void {
    // shake jitter is a pure function of time: rendering never touches the RNG
    const sx = this.shake > 0 ? Math.sin(this.time * 127.1) * this.shake * 0.5 : 0;
    const sy = this.shake > 0 ? Math.cos(this.time * 149.7) * this.shake * 0.5 : 0;
    g.bg(this.time);
    // falling things
    for (const s of this.stars) {
      const st = STAR_STYLE[s.kind];
      g.spark(s.x + sx, s.y + sy, 15, s.rot, st.c, 0.96, 16);
      g.circle(s.x + sx, s.y + sy, 3.2, "#ffffff", 0.95, 8);
    }
    for (const m of this.meteors) {
      g.line(m.x + sx, m.y - m.r * 2.6 + sy, m.x + sx, m.y - m.r * 0.6 + sy, "#ff7a3c", 5, 0.5);
      g.circle(m.x + sx, m.y + sy, m.r, "#8c2f26", 1, 10);
      g.circle(m.x - m.r * 0.3 + sx, m.y - m.r * 0.25 + sy, m.r * 0.42, "#ff8a5c", 0.9, 10);
      g.circle(m.x + m.r * 0.25 + sx, m.y + m.r * 0.3 + sy, m.r * 0.26, "#5e1d16", 0.9, 0);
    }
    // particles
    for (const p of this.parts) {
      const a = 1 - p.life / p.max;
      g.circle(p.x + sx, p.y + sy, p.r, p.c, a * 0.9, 8);
    }
    // the ship: a sleek neon collector with a catch basket glow
    const blink = this.invuln > 0 && Math.floor(this.time * 14) % 2 === 0;
    if (!blink) {
      const x = this.shipX + sx, y = SHIP_Y + sy;
      g.poly([[x, y - 26], [x + 10, y - 4], [x + 30, y + 12], [x + 12, y + 9], [x, y + 15], [x - 12, y + 9], [x - 30, y + 12], [x - 10, y - 4]], "#27f2ff", 1, 18);
      g.poly([[x, y - 15], [x + 5, y - 2], [x, y + 7], [x - 5, y - 2]], "#eaffff", 0.95, 10);
      g.ring(x, y - 20, 30 + Math.sin(this.time * 5) * 3, "#ffd94a", 2, 0.35);
      const flame = 10 + Math.sin(this.time * 31) * 4 + Math.abs(this.shipVX) * 0.008;
      g.poly([[x - 6, y + 14], [x + 6, y + 14], [x, y + 14 + flame]], "#ff9a3c", 0.9, 12);
    }
    // floaters
    for (const f of this.floats) {
      g.text(f.s, f.x, f.y, 21, f.c, "center", 1 - f.life / 0.9, true, false);
    }
    // HUD
    g.text("SCORE " + this.score, 22, 38, 24, "#eaffff", "left", 0.95, true, true);
    if (this.phase === "play") {
      const m = this.mult();
      g.text(this.streak >= 2 ? "COMBO x" + m + "  ·  " + this.streak + " streak" : "catch stars, dodge meteors", W / 2, 38, 20, m >= 4 ? "#ffd94a" : "#9fd8e8", "center", 0.9, true, false);
      // time bar
      g.rect(22, H - 22, W - 44, 6, "#12303c", 0.9, 0);
      g.rect(22, H - 22, (W - 44) * (this.roundLeft / ROUND_SECONDS), 6, this.roundLeft < 10 ? "#ff5347" : "#27f2ff", 0.95, 6);
      g.text(Math.ceil(this.roundLeft) + "s", W - 22, 38, 24, "#eaffff", "right", 0.95, true, true);
      // shields
      for (let i = 0; i < 3; i++) {
        const hx = W - 40 - i * 30, hy = 62;
        g.poly([[hx, hy - 9], [hx + 8, hy + 7], [hx, hy + 3], [hx - 8, hy + 7]], i < this.shields ? "#3affa0" : "#274b3a", 0.95, i < this.shields ? 8 : 0);
      }
    }
    if (this.flash > 0) g.rect(0, 0, W, H, "#ff2a1a", this.flash * 0.35, 0);
    // title / game over overlays
    if (this.phase === "title") {
      g.rect(0, 0, W, H, "#02040a", 0.45, 0);
      g.text("NEON STARFALL", W / 2, 208, 64, "#27f2ff", "center", 1, true, false);
      g.text("one prompt in — one game out", W / 2, 252, 24, "#ffd94a", "center", 0.95, false, false);
      g.text("catch the falling stars · dodge the meteors · 60 seconds", W / 2, 316, 20, "#cfeeff", "center", 0.9, false, false);
      g.text("◀ ▶  or  A / D  or drag — click or press SPACE to play", W / 2, 356, 19, "#8fb8c8", "center", 0.85, false, true);
    } else if (this.phase === "over") {
      g.rect(0, 0, W, H, "#02040a", 0.55, 0);
      g.text(this.roundLeft > 0 ? "HULL BREACHED" : "TIME UP", W / 2, 200, 52, "#ff5347", "center", 1, true, false);
      g.text("score  " + this.score, W / 2, 262, 34, "#eaffff", "center", 1, true, true);
      g.text("best  " + this.best, W / 2, 300, 22, "#ffd94a", "center", 0.95, true, true);
      g.text("press R to fly again", W / 2, 352, 19, "#8fb8c8", "center", 0.85, false, true);
    }
  }
}

// ---------------------------------------------------------------- capture

function runCapture(outPath: string, writeFile: (p: string, data: string) => void): void {
  const game = new Game(20261201);
  game.demo = true;
  const frames: Op[][] = [];
  const fps = 30;
  const warmSeconds = 16;   // let the round ramp up before the camera rolls
  const rollSeconds = 16;   // the gameplay slice the video uses
  const total = (warmSeconds + rollSeconds) * fps;
  game.start();
  const painter = new RecordPainter();
  for (let i = 0; i < total; i++) {
    game.update(1 / fps);
    if (game.phase !== "play") game.start(); // keep the slice in-round
    if (i >= warmSeconds * fps) {
      painter.ops = [];
      game.render(painter);
      frames.push(painter.ops);
    }
  }
  writeFile(outPath, JSON.stringify({ w: W, h: H, fps, frames }));
}

// ---------------------------------------------------------------- browser

function runBrowser(): void {
  const canvas = document.getElementById("game") as unknown as {
    getContext(kind: string): CanvasRenderingContext2D; width: number; height: number;
    getBoundingClientRect(): { left: number; width: number };
  };
  const ctx = canvas.getContext("2d");
  class CanvasPainter implements Painter {
    bg(time: number): void {
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, "#040918");
      grad.addColorStop(0.6, "#02040a");
      grad.addColorStop(1, "#01020a");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      const rng = mulberry32(777);
      for (let i = 0; i < 110; i++) {
        const x = rng() * W, y = rng() * H, r = rng() * 1.6 + 0.4;
        const tw = 0.35 + 0.65 * Math.abs(Math.sin(time * (0.4 + rng()) + i));
        ctx.globalAlpha = tw * 0.8;
        ctx.fillStyle = "#cfeeff";
        ctx.fillRect(x, y, r, r);
      }
      ctx.globalAlpha = 1;
    }
    rect(x: number, y: number, w: number, h: number, c: string, a: number, glow: number): void {
      ctx.globalAlpha = a; ctx.fillStyle = c; ctx.shadowColor = c; ctx.shadowBlur = glow;
      ctx.fillRect(x, y, w, h);
      ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    }
    circle(x: number, y: number, r: number, c: string, a: number, glow: number): void {
      ctx.globalAlpha = a; ctx.fillStyle = c; ctx.shadowColor = c; ctx.shadowBlur = glow;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    }
    poly(pts: number[][], c: string, a: number, glow: number): void {
      ctx.globalAlpha = a; ctx.fillStyle = c; ctx.shadowColor = c; ctx.shadowBlur = glow;
      ctx.beginPath();
      pts.forEach((p, i) => { if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); });
      ctx.closePath(); ctx.fill();
      ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    }
    line(x1: number, y1: number, x2: number, y2: number, c: string, w: number, a: number): void {
      ctx.globalAlpha = a; ctx.strokeStyle = c; ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    spark(x: number, y: number, r: number, rot: number, c: string, a: number, glow: number): void {
      const pts: number[][] = [];
      for (let i = 0; i < 8; i++) {
        const ang = rot + (i * Math.PI) / 4;
        const rad = i % 2 === 0 ? r : r * 0.32;
        pts.push([x + Math.cos(ang) * rad, y + Math.sin(ang) * rad]);
      }
      this.poly(pts, c, a, glow);
    }
    ring(x: number, y: number, r: number, c: string, w: number, a: number): void {
      ctx.globalAlpha = a; ctx.strokeStyle = c; ctx.lineWidth = w;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    text(s: string, x: number, y: number, size: number, c: string, align: string, a: number, bold: boolean, mono: boolean): void {
      ctx.globalAlpha = a; ctx.fillStyle = c;
      ctx.font = (bold ? "700 " : "400 ") + size + "px " + (mono ? "ui-monospace, monospace" : "system-ui, sans-serif");
      ctx.textAlign = align as CanvasTextAlign;
      ctx.fillText(s, x, y);
      ctx.globalAlpha = 1;
    }
  }
  const game = new Game(20261201);
  game.demo = new URLSearchParams(location.search).has("demo");
  try { game.best = Number(localStorage.getItem("neon-starfall-best") || 0) || 0; } catch { game.best = 0; }
  const painter = new CanvasPainter();
  let last = performance.now();
  function frame(now: number): void {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    game.update(dt);
    game.render(painter);
    if (game.phase === "over") { try { localStorage.setItem("neon-starfall-best", String(game.best)); } catch { /* private mode */ } }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  addEventListener("keydown", (e) => {
    game.keys[e.key] = true;
    if (e.key === " " && game.phase !== "play") { game.start(); e.preventDefault(); }
    if ((e.key === "r" || e.key === "R") && game.phase === "over") game.start();
    if (e.key.startsWith("Arrow")) e.preventDefault();
  });
  addEventListener("keyup", (e) => { game.keys[e.key] = false; });
  canvas.addEventListener("pointerdown", (e: PointerEvent) => {
    if (game.phase !== "play") game.start();
    const r = canvas.getBoundingClientRect();
    game.pointerX = ((e.clientX - r.left) / r.width) * W;
  });
  canvas.addEventListener("pointermove", (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    game.pointerX = ((e.clientX - r.left) / r.width) * W;
  });
  canvas.addEventListener("pointerup", () => { game.pointerX = -1; });
  canvas.addEventListener("pointerleave", () => { game.pointerX = -1; });
}

// ---------------------------------------------------------------- entry

const isBrowser = typeof document !== "undefined";
if (isBrowser) {
  runBrowser();
} else if (process.env.MAKEFUN_CAPTURE === "1") {
  const cfs = await import("node:fs");
  runCapture(process.env.MAKEFUN_CAPTURE_OUT ?? "capture.json", cfs.writeFileSync);
} else {
  // program/v1 harness: hand the grader the file that names the post.
  const fs = await import("node:fs");
  const path = await import("node:path");
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  fs.mkdirSync(outDir, { recursive: true });
  fs.copyFileSync(new URL("./POST.json", import.meta.url), path.join(outDir, "POST.json"));
}

export {};
