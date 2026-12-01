// NEON STARFALL — a tiny neon arcade game in a single TypeScript file.
//
// You pilot a collector ship along the bottom of the screen. Catch the
// falling stars to score, chain catches to raise your combo multiplier,
// and dodge the red meteors. One round lasts 60 seconds. Arrow keys or a
// pointer (mouse / touch) steer the ship; leave it alone for a few
// seconds and the autopilot takes over until you steer again.
//
// The same file runs in two places:
//   * Browser: renders the game to a <canvas> (see index.html).
//   * Node (make.fun program/v1 harness): when MAKEFUN_OUTPUT_DIR is
//     set, it copies POST.json into that directory, byte for byte.
// Gameplay randomness comes from a seeded generator, so a round with a
// given seed always plays out the same way.

import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { copyFileSync, mkdirSync } from "node:fs";

// ---------------------------------------------------------------------------
// Seeded RNG (mulberry32) — small, fast, deterministic.
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next(): number {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Node harness mode.
// ---------------------------------------------------------------------------

function isNodeRuntime(): boolean {
  const g = globalThis as { process?: { versions?: { node?: string } } };
  return typeof g.process !== "undefined" &&
    typeof g.process.versions?.node === "string";
}

function runHarness(): boolean {
  if (!isNodeRuntime()) return false;
  const env = (globalThis as { process: { env: Record<string, string | undefined> } }).process.env;
  const outDir = env.MAKEFUN_OUTPUT_DIR;
  if (!outDir) return false;
  const here = dirname(fileURLToPath(import.meta.url));
  mkdirSync(outDir, { recursive: true });
  copyFileSync(join(here, "POST.json"), join(outDir, "POST.json"));
  return true;
}

// ---------------------------------------------------------------------------
// Game model — pure simulation, no rendering, so it stays deterministic.
// ---------------------------------------------------------------------------

const ROUND_SECONDS = 60;
const SHIP_Y_RATIO = 0.88; // ship rides this far down the field
const CATCH_POINTS = 10;

interface FallingBody {
  x: number; // centre, in field units (0..width)
  y: number;
  vy: number; // fall speed, units per second
  radius: number;
  kind: "star" | "meteor";
  spin: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number; // seconds remaining
  hue: number;
}

type Phase = "title" | "playing" | "over";

class Starfall {
  width: number;
  height: number;
  rng: () => number;
  phase: Phase = "title";
  shipX: number;
  shipSpeed = 620; // units per second at full steer
  steer = 0; // -1..1 from keys
  pointerX: number | null = null;
  lastInputElapsed = 0; // game-clock seconds of the last human steering
  forceAutopilot = false;
  score = 0;
  streak = 0;
  bestStreak = 0;
  multiplier = 1;
  hull = 3;
  timeLeft = ROUND_SECONDS;
  elapsed = 0;
  bodies: FallingBody[] = [];
  sparks: Spark[] = [];
  spawnTimer = 0;
  shake = 0;
  message = "";
  messageTtl = 0;

  constructor(width: number, height: number, seed: number) {
    this.width = width;
    this.height = height;
    this.rng = mulberry32(seed);
    this.shipX = width / 2;
  }

  get shipY(): number {
    return this.height * SHIP_Y_RATIO;
  }

  get shipRadius(): number {
    return Math.max(14, this.width * 0.022);
  }

  get autopilotActive(): boolean {
    if (this.forceAutopilot) return true;
    return this.elapsed - this.lastInputElapsed > 3;
  }

  startRound(now: number): void {
    this.phase = "playing";
    this.score = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.multiplier = 1;
    this.hull = 3;
    this.timeLeft = ROUND_SECONDS;
    this.elapsed = 0;
    this.bodies = [];
    this.sparks = [];
    this.spawnTimer = 0;
    this.shipX = this.width / 2;
    this.lastInputElapsed = 0;
    this.message = "Catch the stars!";
    this.messageTtl = 2;
  }

  noteInput(): void {
    // Record input on the game clock (seconds since round start), the
    // same clock autopilotActive reads — never a wall/performance clock.
    this.lastInputElapsed = this.elapsed;
  }

  private difficulty(): number {
    // 0 at round start, 1 at the final second.
    return 1 - this.timeLeft / ROUND_SECONDS;
  }

  private spawn(): void {
    const d = this.difficulty();
    const meteorChance = 0.22 + 0.2 * d;
    const kind: FallingBody["kind"] = this.rng() < meteorChance ? "meteor" : "star";
    const radius = kind === "star"
      ? 9 + this.rng() * 6
      : 12 + this.rng() * 9;
    const base = kind === "star" ? 150 : 210;
    const vy = base + this.rng() * 120 + d * 160;
    this.bodies.push({
      x: radius + this.rng() * (this.width - radius * 2),
      y: -radius,
      vy,
      radius,
      kind,
      spin: this.rng() * Math.PI * 2,
    });
  }

  private burst(x: number, y: number, hue: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const angle = this.rng() * Math.PI * 2;
      const speed = 40 + this.rng() * 160;
      this.sparks.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 40,
        life: 0.45 + this.rng() * 0.4,
        hue,
      });
    }
  }

  private autopilotSteer(dt: number): number {
    // Head for the lowest star that is still catchable; if a meteor is
    // about to cross the ship's lane, sidestep it first.
    let target: FallingBody | null = null;
    for (const b of this.bodies) {
      if (b.kind !== "star") continue;
      if (b.y > this.shipY - 6) continue;
      if (target === null || b.y > target.y) target = b;
    }
    let goal = target ? target.x : this.width / 2;
    for (const b of this.bodies) {
      if (b.kind !== "meteor") continue;
      const tHit = (this.shipY - b.y) / Math.max(1, b.vy);
      if (tHit > 0 && tHit < 0.55 && Math.abs(b.x - this.shipX) < this.shipRadius + b.radius + 26) {
        goal = b.x <= this.shipX ? b.x + 130 : b.x - 130;
      }
    }
    goal = Math.max(20, Math.min(this.width - 20, goal));
    const dx = goal - this.shipX;
    if (Math.abs(dx) < 4) return 0;
    return Math.max(-1, Math.min(1, dx / (this.shipSpeed * dt * 1.6)));
  }

  update(dt: number, now: number): void {
    if (this.phase !== "playing") return;
    this.elapsed += dt;
    this.timeLeft = Math.max(0, ROUND_SECONDS - this.elapsed);
    if (this.messageTtl > 0) this.messageTtl -= dt;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 2.4);

    // Steering: pointer wins while held, then keys, then autopilot.
    let steer = 0;
    if (this.pointerX !== null) {
      const dx = this.pointerX - this.shipX;
      steer = Math.max(-1, Math.min(1, dx / 60));
      if (Math.abs(dx) < 3) steer = 0;
    } else if (this.steer !== 0) {
      steer = this.steer;
    } else if (this.autopilotActive) {
      steer = this.autopilotSteer(dt);
    }
    const r = this.shipRadius;
    this.shipX = Math.max(r, Math.min(this.width - r, this.shipX + steer * this.shipSpeed * dt));

    // Spawning.
    this.spawnTimer -= dt;
    const interval = 0.62 - 0.3 * this.difficulty();
    if (this.spawnTimer <= 0) {
      this.spawn();
      this.spawnTimer = interval * (0.7 + this.rng() * 0.6);
    }

    // Falling bodies and collisions.
    const kept: FallingBody[] = [];
    for (const b of this.bodies) {
      b.y += b.vy * dt;
      b.spin += dt * 2;
      const dx = b.x - this.shipX;
      const dy = b.y - this.shipY;
      const hitDist = b.radius + this.shipRadius * 0.9;
      if (dx * dx + dy * dy < hitDist * hitDist) {
        if (b.kind === "star") {
          this.streak += 1;
          this.bestStreak = Math.max(this.bestStreak, this.streak);
          this.multiplier = 1 + Math.floor(this.streak / 5);
          this.score += CATCH_POINTS * this.multiplier;
          this.burst(b.x, b.y, 48, 10);
        } else {
          this.hull -= 1;
          this.streak = 0;
          this.multiplier = 1;
          this.shake = 1;
          this.burst(b.x, b.y, 4, 16);
          this.message = "Hull hit!";
          this.messageTtl = 1.2;
        }
        continue;
      }
      if (b.y - b.radius > this.height) {
        if (b.kind === "star") {
          // A missed star breaks the streak.
          this.streak = 0;
          this.multiplier = 1;
        }
        continue;
      }
      kept.push(b);
    }
    this.bodies = kept;

    // Sparks.
    const liveSparks: Spark[] = [];
    for (const s of this.sparks) {
      s.life -= dt;
      if (s.life <= 0) continue;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 260 * dt;
      liveSparks.push(s);
    }
    this.sparks = liveSparks;

    if (this.hull <= 0 || this.timeLeft <= 0) {
      this.phase = "over";
    }
  }
}

// ---------------------------------------------------------------------------
// Browser rendering.
// ---------------------------------------------------------------------------

function startBrowser(): void {
  const doc = (globalThis as { document: Document }).document;
  const win = globalThis as unknown as Window;
  let canvas = doc.getElementById("game") as HTMLCanvasElement | null;
  if (!canvas) {
    canvas = doc.createElement("canvas");
    canvas.id = "game";
    doc.body.appendChild(canvas);
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const params = new URLSearchParams(win.location.search);
  const game = new Starfall(win.innerWidth, win.innerHeight, 20261201);
  game.forceAutopilot = params.has("demo");

  const starfield: { x: number; y: number; r: number; tw: number }[] = [];
  const frng = mulberry32(777);
  for (let i = 0; i < 140; i++) {
    starfield.push({
      x: frng() * win.innerWidth,
      y: frng() * win.innerHeight,
      r: frng() * 1.6 + 0.4,
      tw: frng() * Math.PI * 2,
    });
  }

  function resize(): void {
    if (!canvas) return;
    canvas.width = win.innerWidth;
    canvas.height = win.innerHeight;
    game.width = win.innerWidth;
    game.height = win.innerHeight;
  }
  win.addEventListener("resize", resize);
  resize();

  const keys = new Set<string>();
  win.addEventListener("keydown", (ev: KeyboardEvent) => {
    if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") {
      keys.add(ev.key);
      game.noteInput();
      ev.preventDefault();
    }
    if ((ev.key === " " || ev.key === "Enter") && game.phase !== "playing") {
      game.startRound(performance.now());
    }
  });
  win.addEventListener("keyup", (ev: KeyboardEvent) => {
    keys.delete(ev.key);
  });

  function pointerMove(x: number): void {
    game.pointerX = x;
    game.noteInput();
  }
  canvas.addEventListener("pointermove", (ev: PointerEvent) => pointerMove(ev.clientX));
  canvas.addEventListener("pointerdown", (ev: PointerEvent) => {
    if (game.phase !== "playing") {
      game.startRound(performance.now());
    } else {
      pointerMove(ev.clientX);
    }
  });
  canvas.addEventListener("pointerup", () => {
    game.pointerX = null;
  });
  canvas.addEventListener("pointerleave", () => {
    game.pointerX = null;
  });

  function drawShip(c: CanvasRenderingContext2D, t: number): void {
    const x = game.shipX;
    const y = game.shipY;
    const r = game.shipRadius;
    c.save();
    c.translate(x, y);
    // Engine glow.
    const flicker = 0.75 + Math.sin(t * 31) * 0.25;
    c.beginPath();
    c.moveTo(-r * 0.34, r * 0.72);
    c.lineTo(0, r * (1.15 + flicker * 0.35));
    c.lineTo(r * 0.34, r * 0.72);
    c.closePath();
    c.fillStyle = "rgba(255,150,60,0.85)";
    c.shadowColor = "#ff8c3a";
    c.shadowBlur = 16;
    c.fill();
    // Hull.
    c.beginPath();
    c.moveTo(0, -r * 1.05);
    c.lineTo(r * 0.95, r * 0.75);
    c.lineTo(r * 0.38, r * 0.5);
    c.lineTo(-r * 0.38, r * 0.5);
    c.lineTo(-r * 0.95, r * 0.75);
    c.closePath();
    c.fillStyle = "#0b2b3d";
    c.strokeStyle = "#37e0ff";
    c.lineWidth = 2.4;
    c.shadowColor = "#37e0ff";
    c.shadowBlur = 18;
    c.fill();
    c.stroke();
    // Cockpit.
    c.beginPath();
    c.arc(0, -r * 0.18, r * 0.26, 0, Math.PI * 2);
    c.fillStyle = "#bffcff";
    c.shadowBlur = 10;
    c.fill();
    c.restore();
  }

  function drawStar(c: CanvasRenderingContext2D, b: FallingBody): void {
    c.save();
    c.translate(b.x, b.y);
    c.rotate(Math.sin(b.spin) * 0.35);
    const r = b.radius;
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? r : r * 0.48;
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.closePath();
    c.fillStyle = "#ffe45e";
    c.strokeStyle = "#fff3b0";
    c.lineWidth = 1.4;
    c.shadowColor = "#ffd93a";
    c.shadowBlur = 16;
    c.fill();
    c.stroke();
    c.restore();
  }

  function drawMeteor(c: CanvasRenderingContext2D, b: FallingBody): void {
    c.save();
    c.translate(b.x, b.y);
    // Trail.
    const grad = c.createLinearGradient(0, -b.radius * 3.2, 0, 0);
    grad.addColorStop(0, "rgba(255,60,40,0)");
    grad.addColorStop(1, "rgba(255,60,40,0.5)");
    c.fillStyle = grad;
    c.fillRect(-b.radius * 0.5, -b.radius * 3.2, b.radius, b.radius * 3.2);
    c.beginPath();
    c.arc(0, 0, b.radius, 0, Math.PI * 2);
    c.fillStyle = "#3d0f0a";
    c.strokeStyle = "#ff5040";
    c.lineWidth = 2.2;
    c.shadowColor = "#ff3b2d";
    c.shadowBlur = 18;
    c.fill();
    c.stroke();
    c.beginPath();
    c.arc(b.radius * 0.3, -b.radius * 0.2, b.radius * 0.32, 0, Math.PI * 2);
    c.fillStyle = "rgba(255,110,80,0.75)";
    c.fill();
    c.restore();
  }

  function text(c: CanvasRenderingContext2D, value: string, x: number, y: number,
    size: number, color: string, align: CanvasTextAlign = "left"): void {
    c.font = `700 ${size}px "Segoe UI", system-ui, sans-serif`;
    c.textAlign = align;
    c.fillStyle = color;
    c.shadowColor = color;
    c.shadowBlur = 12;
    c.fillText(value, x, y);
    c.shadowBlur = 0;
    c.textAlign = "left";
  }

  function draw(t: number): void {
    if (!ctx || !canvas) return;
    const c = ctx;
    const w = canvas.width;
    const h = canvas.height;
    c.fillStyle = "#04060f";
    c.fillRect(0, 0, w, h);
    // Backdrop stars.
    for (const s of starfield) {
      const a = 0.35 + 0.3 * Math.sin(t * 1.7 + s.tw);
      c.globalAlpha = a;
      c.fillStyle = "#cfe8ff";
      c.beginPath();
      c.arc(s.x % w, s.y % h, s.r, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;

    c.save();
    if (game.shake > 0) {
      const m = game.shake * 7;
      c.translate((Math.random() - 0.5) * m, (Math.random() - 0.5) * m);
    }
    for (const b of game.bodies) {
      if (b.kind === "star") drawStar(c, b);
      else drawMeteor(c, b);
    }
    for (const s of game.sparks) {
      c.globalAlpha = Math.max(0, Math.min(1, s.life * 2.4));
      c.fillStyle = `hsl(${s.hue} 100% 65%)`;
      c.beginPath();
      c.arc(s.x, s.y, 2.4, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    if (game.phase !== "title") drawShip(c, t);
    c.restore();

    // HUD.
    if (game.phase === "playing" || game.phase === "over") {
      text(c, `SCORE ${game.score}`, 22, 40, 24, "#7df9ff");
      text(c, `COMBO x${game.multiplier}  streak ${game.streak}`, 22, 72, 17, "#ffe45e");
      const secs = Math.ceil(game.timeLeft);
      text(c, `${secs}s`, w - 22, 40, 24, secs <= 10 ? "#ff6b5e" : "#7df9ff", "right");
      text(c, "HULL " + "♥".repeat(Math.max(0, game.hull)), w - 22, 72, 17, "#ff8fa3", "right");
      if (game.autopilotActive && game.phase === "playing") {
        text(c, "AUTOPILOT", w / 2, 40, 15, "#9d8cff", "center");
      }
      if (game.messageTtl > 0 && game.message) {
        text(c, game.message, w / 2, h * 0.3, 26, "#ffffff", "center");
      }
    }

    if (game.phase === "title") {
      text(c, "NEON STARFALL", w / 2, h * 0.34, 54, "#37e0ff", "center");
      text(c, "Catch the falling stars. Dodge the red meteors.", w / 2, h * 0.34 + 46, 20, "#cfe8ff", "center");
      text(c, "Chain catches to raise your combo. 60 seconds on the clock.", w / 2, h * 0.34 + 76, 20, "#cfe8ff", "center");
      text(c, "Steer with ← → or your pointer — or don't, and the autopilot flies.", w / 2, h * 0.34 + 106, 17, "#9d8cff", "center");
      text(c, "Press SPACE or tap to launch", w / 2, h * 0.34 + 152, 22, "#ffe45e", "center");
    }

    if (game.phase === "over") {
      text(c, "GAME OVER", w / 2, h * 0.36, 48, "#ff6b5e", "center");
      text(c, `Final score ${game.score}`, w / 2, h * 0.36 + 52, 26, "#7df9ff", "center");
      text(c, `Best streak ${game.bestStreak}`, w / 2, h * 0.36 + 88, 20, "#ffe45e", "center");
      text(c, "Press SPACE or tap to fly again", w / 2, h * 0.36 + 134, 20, "#cfe8ff", "center");
    }
  }

  let last = performance.now();
  function frame(nowMs: number): void {
    const t = nowMs / 1000;
    let dt = (nowMs - last) / 1000;
    last = nowMs;
    if (dt > 0.05) dt = 0.05;
    game.steer = (keys.has("ArrowRight") ? 1 : 0) - (keys.has("ArrowLeft") ? 1 : 0);
    if (game.steer !== 0) game.noteInput();
    game.update(dt, nowMs);
    draw(t);
    win.requestAnimationFrame(frame);
  }
  win.requestAnimationFrame(frame);
}

// ---------------------------------------------------------------------------
// Entry point: harness under Node, game in the browser.
// ---------------------------------------------------------------------------

if (!runHarness()) {
  const g = globalThis as { document?: Document };
  if (typeof g.document !== "undefined") {
    startBrowser();
  }
}
