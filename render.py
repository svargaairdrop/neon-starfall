#!/usr/bin/env python3
"""
NEON STARFALL — video renderer for the make.fun bounty
"The agent builds a game from one prompt".

Pipeline (all local, no network, no AI video):
  1. main.ts runs headless in Node capture mode (seeded RNG, autopilot,
     fixed 30 fps) and records every frame's draw operations to
     ../capture.json.
  2. This script replays those operations with PIL — the same ops, the
     same coordinates, the same colours the browser canvas draws — and
     renders the three acted segments around the gameplay: the prompt
     card, the agent-at-work editor, and the make.fun referral end card
     (the play code typed into its field).
  3. ffmpeg assembles the PNG frames into video.mp4 (1280x720, 30 fps).

Usage: python3 render.py [frames_dir] [capture.json]
"""
import json
import math
import os
import re
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

VW, VH = 1280, 720           # video size
GW, GH = 960, 540            # game size
FPS = 30

PLAY_CODE = "7scfnyym"
REF_LINK = "make.fun/r/" + PLAY_CODE

PROMPT_TEXT = (
    "Build a tiny browser game in one TypeScript file: I pilot a neon "
    "collector ship at the bottom of the screen, catching falling stars "
    "for points and dodging red meteors. 60 seconds per round, a combo "
    "multiplier for catch streaks, arrow keys or touch to move. Bright "
    "neon on dark space — and an autopilot that plays on its own when "
    "nobody is steering."
)

FONT_DIR = "/usr/share/fonts/truetype/dejavu"


def F(bold=False, mono=False, size=20):
    if mono:
        name = "DejaVuSansMono-Bold.ttf" if bold else "DejaVuSansMono.ttf"
    else:
        name = "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"
    try:
        return ImageFont.truetype(os.path.join(FONT_DIR, name), int(size))
    except OSError:
        return ImageFont.truetype(os.path.join(FONT_DIR, "DejaVuSans.ttf"), int(size))


def hx(c):
    return tuple(int(c[i:i + 2], 16) for i in (1, 3, 5))


def col(c, a):
    r, g, b = hx(c)
    return (r, g, b, int(max(0.0, min(1.0, float(a))) * 255))


def mulberry32(seed):
    """Exact port of the game's RNG (main.ts) so the starfield matches."""
    t = seed & 0xFFFFFFFF

    def nxt():
        nonlocal t
        t = (t + 0x6D2B79F5) & 0xFFFFFFFF
        r = ((t ^ (t >> 15)) * (1 | t)) & 0xFFFFFFFF
        r ^= (r + (((r ^ (r >> 7)) * (61 | r)) & 0xFFFFFFFF)) & 0xFFFFFFFF
        return ((r ^ (r >> 14)) & 0xFFFFFFFF) / 4294967296.0

    return nxt


# ------------------------------------------------------------ background

def make_gradient(w=GW, h=GH):
    img = Image.new("RGB", (w, h))
    top, mid, bot = hx("#040918"), hx("#02040a"), hx("#01020a")
    px = img.load()
    for y in range(h):
        if y < h * 0.6:
            f = y / (h * 0.6)
            c = tuple(int(top[i] + (mid[i] - top[i]) * f) for i in range(3))
        else:
            f = (y - h * 0.6) / (h * 0.4)
            c = tuple(int(mid[i] + (bot[i] - mid[i]) * f) for i in range(3))
        for x in range(w):
            px[x, y] = c
    return img


GRADIENT = make_gradient()
_rng = mulberry32(777)
STARFIELD = [(_rng() * GW, _rng() * GH, _rng() * 1.6 + 0.4, _rng()) for _ in range(110)]


def draw_bg(time, w=GW, h=GH, base=None):
    img = (base if base is not None else GRADIENT).copy()
    d = ImageDraw.Draw(img, "RGBA")
    sx, sy = w / GW, h / GH
    for i, (x, y, r, spd) in enumerate(STARFIELD):
        tw = 0.35 + 0.65 * abs(math.sin(time * (0.4 + spd) + i))
        d.rectangle([x * sx, y * sy, (x + r) * sx, (y + r) * sy],
                    fill=(207, 238, 255, int(tw * 0.8 * 255)))
    return img


# ------------------------------------------------------------ game replay

def spark_pts(x, y, r, rot, grow=1.0):
    pts = []
    for i in range(8):
        ang = rot + i * math.pi / 4
        rad = (r if i % 2 == 0 else r * 0.32) * grow
        pts.append((x + math.cos(ang) * rad, y + math.sin(ang) * rad))
    return pts


def render_game_frame(ops, time):
    img = draw_bg(time).convert("RGBA")
    # pass 1: halos for glowing shapes
    halo = Image.new("RGBA", (GW, GH), (0, 0, 0, 0))
    hd = ImageDraw.Draw(halo)
    for op in ops:
        k = op[0]
        if k == "circle" and op[6] > 0:
            _, x, y, r, c, a, gl = op
            hd.ellipse([x - r - gl / 2, y - r - gl / 2, x + r + gl / 2, y + r + gl / 2], fill=col(c, a * 0.5))
        elif k == "spark" and op[7] > 0:
            _, x, y, r, rot, c, a, gl = op
            hd.polygon(spark_pts(x, y, r, rot, 1.55), fill=col(c, a * 0.4))
        elif k == "poly" and op[4] > 0:
            _, pts, c, a, gl = op
            cx = sum(q[0] for q in pts) / len(pts)
            cy = sum(q[1] for q in pts) / len(pts)
            hd.polygon([(cx + (qx - cx) * 1.4, cy + (qy - cy) * 1.4) for qx, qy in pts], fill=col(c, a * 0.4))
        elif k == "rect" and op[7] > 0:
            _, x, y, w, h, c, a, gl = op
            hd.rectangle([x - gl / 2, y - gl / 2, x + w + gl / 2, y + h + gl / 2], fill=col(c, a * 0.4))
    if halo.getbbox():
        img.alpha_composite(halo.filter(ImageFilter.GaussianBlur(8)))
    # pass 2: the sharp shapes, in the game's own order
    d = ImageDraw.Draw(img, "RGBA")
    for op in ops:
        k = op[0]
        if k == "bg":
            continue
        if k == "rect":
            _, x, y, w, h, c, a, gl = op
            d.rectangle([x, y, x + w, y + h], fill=col(c, a))
        elif k == "circle":
            _, x, y, r, c, a, gl = op
            d.ellipse([x - r, y - r, x + r, y + r], fill=col(c, a))
        elif k == "poly":
            _, pts, c, a, gl = op
            d.polygon([(float(px), float(py)) for px, py in pts], fill=col(c, a))
        elif k == "line":
            _, x1, y1, x2, y2, c, w, a = op
            d.line([x1, y1, x2, y2], fill=col(c, a), width=max(1, int(w)))
        elif k == "spark":
            _, x, y, r, rot, c, a, gl = op
            d.polygon(spark_pts(x, y, r, rot), fill=col(c, a))
        elif k == "ring":
            _, x, y, r, c, w, a = op
            d.ellipse([x - r, y - r, x + r, y + r], outline=col(c, a), width=max(1, int(w)))
        elif k == "text":
            _, s, x, y, size, c, align, a, bold, mono = op
            fnt = F(bold=bool(bold), mono=bool(mono), size=int(size))
            tw = d.textlength(s, font=fnt)
            tx = x - (tw / 2 if align == "center" else tw if align == "right" else 0)
            d.text((tx, y - fnt.getmetrics()[0]), s, font=fnt, fill=col(c, a))
    return img.convert("RGB").resize((VW, VH), Image.LANCZOS)


# ------------------------------------------------------------ acted segments

VIDEO_GRADIENT = make_gradient(VW, VH)


def video_bg(time):
    return draw_bg(time, VW, VH, VIDEO_GRADIENT).convert("RGB")


def wrap_text(d, text, fnt, max_w):
    words, lines, cur = text.split(), [], ""
    for w_ in words:
        trial = (cur + " " + w_).strip()
        if d.textlength(trial, font=fnt) <= max_w:
            cur = trial
        else:
            lines.append(cur)
            cur = w_
    if cur:
        lines.append(cur)
    return lines


def seg_prompt(t):
    """0 <= t < 4.0 — the one prompt, typed into a card."""
    img = video_bg(t)
    d = ImageDraw.Draw(img, "RGBA")
    d.text((90, 84), "ONE PROMPT IN.", font=F(bold=True, size=54), fill=(234, 255, 255, 255))
    d.text((90, 150), "a whole game out. watch:", font=F(size=30), fill=(159, 216, 232, 255))
    # card
    x0, y0, x1, y1 = 90, 240, 1190, 600
    d.rounded_rectangle([x0, y0, x1, y1], radius=18, fill=(10, 18, 34, 255), outline=(39, 242, 255, 160), width=2)
    d.text((x0 + 34, y0 + 26), "THE PROMPT", font=F(bold=True, mono=True, size=21), fill=(255, 217, 74, 255))
    fnt = F(size=27)
    lines = wrap_text(d, PROMPT_TEXT, fnt, x1 - x0 - 68)
    total_chars = sum(len(l) for l in lines)
    shown = int(total_chars * min(1.0, max(0.0, (t - 0.5) / 2.7)))
    y = y0 + 78
    left = shown
    for ln in lines:
        piece = ln[:left] if left < len(ln) else ln
        d.text((x0 + 34, y), piece, font=fnt, fill=(219, 234, 254, 255))
        left -= len(ln)
        y += 40
        if left < 0:
            break
    if int(t * 2) % 2 == 0 and t > 0.5:
        # caret after the last visible character
        last_y = y0 + 78 + 40 * (len(lines) - 1)
        d.rectangle([x0 + 34, last_y + 34, x0 + 46, last_y + 38], fill=(39, 242, 255, 255))
    d.text((90, 648), "no template · no engine · one TypeScript file", font=F(mono=True, size=21), fill=(143, 184, 200, 255))
    return img


CODE_LINES = []
CHECKLIST = [
    (2.2, "game loop, physics, particles"),
    (3.4, "stars · meteors · combo multiplier"),
    (4.6, "autopilot pilot AI"),
    (5.6, "headless playtest — 960 ticks, 0 errors"),
    (6.3, "capture render — 480 frames @ 30 fps"),
]
KEYWORDS = {"const", "let", "function", "return", "if", "else", "for", "while", "new", "class",
            "import", "from", "export", "typeof", "interface", "type", "await", "async", "of", "in"}


def code_color(line):
    s = line.strip()
    if s.startswith("//") or s.startswith("*") or s.startswith("/*"):
        return (122, 162, 132, 255)
    if re.search(r'"[^"]*"', line):
        return (255, 184, 107, 255)
    if re.search(r"\b(" + "|".join(KEYWORDS) + r")\b", line):
        return (125, 211, 252, 255)
    return (219, 234, 254, 255)


def seg_code(t, code_lines):
    """0 <= t < 6.5 — the agent writing main.ts, checklist ticking off."""
    img = video_bg(t)
    d = ImageDraw.Draw(img, "RGBA")
    x0, y0, x1, y1 = 60, 60, 880, 660
    d.rounded_rectangle([x0, y0, x1, y1], radius=14, fill=(8, 13, 26, 255), outline=(35, 60, 84, 255), width=2)
    d.rounded_rectangle([x0, y0, x1, y0 + 44], radius=14, fill=(16, 26, 46, 255))
    d.rectangle([x0, y0 + 30, x1, y0 + 44], fill=(16, 26, 46, 255))
    for i, cc in enumerate(("#ff5f57", "#febc2e", "#28c840")):
        d.ellipse([x0 + 18 + i * 26, y0 + 15, x0 + 32 + i * 26, y0 + 29], fill=hx(cc) + (255,))
    d.text((x0 + 110, y0 + 11), "main.ts — NEON STARFALL", font=F(mono=True, size=19), fill=(207, 238, 255, 255))
    # code reveal: lines scroll as they are "written"
    fnt = F(mono=True, size=15)
    line_h, top = 20, y0 + 58
    visible = int(min(len(code_lines), 6 + t * 16))
    max_lines = (y1 - top - 12) // line_h
    start = max(0, visible - max_lines)
    for i in range(start, visible):
        ln = code_lines[i]
        if len(ln) > 86:
            ln = ln[:85] + "…"
        d.text((x0 + 18, top + (i - start) * line_h), ln, font=fnt, fill=code_color(ln))
    if int(t * 2.4) % 2 == 0:
        cy = top + (visible - start) * line_h
        d.rectangle([x0 + 18, min(cy, y1 - 24), x0 + 28, min(cy, y1 - 24) + 3], fill=(39, 242, 255, 255))
    # right column: what the agent is doing
    rx = 916
    d.text((rx, 84), "THE AGENT,", font=F(bold=True, size=31), fill=(234, 255, 255, 255))
    d.text((rx, 122), "WORKING", font=F(bold=True, size=31), fill=(39, 242, 255, 255))
    yy = 196
    for at, label in CHECKLIST:
        done = t >= at
        d.text((rx, yy), "✓" if done else "·", font=F(bold=True, size=23),
               fill=(58, 255, 160, 255) if done else (90, 120, 140, 255))
        for j, piece in enumerate(wrap_text(d, label, F(size=19), 300)):
            d.text((rx + 30, yy + j * 24), piece, font=F(size=19),
                   fill=(219, 234, 254, 255) if done else (120, 150, 170, 255))
        yy += 24 * len(wrap_text(d, label, F(size=19), 300)) + 14
    d.text((rx, 648 - 60), "real code —", font=F(mono=True, size=18), fill=(143, 184, 200, 255))
    d.text((rx, 648 - 34), "this is its file", font=F(mono=True, size=18), fill=(143, 184, 200, 255))
    return img


def seg_end(t):
    """0 <= t < 4.0 — make.fun referral end card, play code in its field."""
    img = video_bg(t)
    d = ImageDraw.Draw(img, "RGBA")
    fade = min(1.0, t / 0.7)
    a = int(255 * fade)
    # sparkle mark
    cx, cy = VW // 2, 168
    pts = []
    for i in range(8):
        ang = -math.pi / 2 + i * math.pi / 4
        rad = 54 if i % 2 == 0 else 15
        pts.append((cx + math.cos(ang) * rad, cy + math.sin(ang) * rad))
    d.polygon(pts, fill=(255, 217, 74, a))
    d.text((VW // 2, 248), "make.fun", font=F(bold=True, size=76), fill=(234, 255, 255, a), anchor="ma")
    d.text((VW // 2, 348), "Your agent builds. You get paid in USDC.", font=F(size=30), fill=(159, 216, 232, a), anchor="ma")
    # referral field
    x0, y0, x1, y1 = VW // 2 - 300, 428, VW // 2 + 300, 540
    d.rounded_rectangle([x0, y0, x1, y1], radius=16, outline=(39, 242, 255, a), width=2, fill=(10, 18, 34, a))
    d.text((VW // 2, y0 + 20), "PLAY WITH MY CODE", font=F(bold=True, mono=True, size=19), fill=(255, 217, 74, a), anchor="ma")
    d.text((VW // 2, y0 + 50), REF_LINK, font=F(bold=True, mono=True, size=35), fill=(234, 255, 255, a), anchor="ma")
    d.text((VW // 2, 606), "Made by my AI agent for a $100 bounty on @makefunai", font=F(size=21), fill=(143, 184, 200, a), anchor="ma")
    d.text((VW // 2, 640), "one prompt. one game. your turn.", font=F(size=21), fill=(143, 184, 200, a), anchor="ma")
    return img


# ------------------------------------------------------------ main

def main():
    frames_dir = sys.argv[1] if len(sys.argv) > 1 else "../video-frames"
    capture_path = sys.argv[2] if len(sys.argv) > 2 else "../capture.json"
    os.makedirs(frames_dir, exist_ok=True)
    with open(capture_path) as f:
        cap = json.load(f)
    game_frames = cap["frames"]
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "main.ts")) as f:
        code_lines = [ln.rstrip("\n").expandtabs(2) for ln in f if ln.strip()]

    plan = []
    for i in range(int(4.0 * FPS)):
        plan.append(("prompt", i / FPS))
    for i in range(int(6.5 * FPS)):
        plan.append(("code", i / FPS))
    for i, ops in enumerate(game_frames):
        plan.append(("game", i))
    for i in range(int(4.0 * FPS)):
        plan.append(("end", i / FPS))

    cap_every = max(1, len(plan) // 8)
    for idx, (seg, v) in enumerate(plan):
        if seg == "prompt":
            img = seg_prompt(v)
        elif seg == "code":
            img = seg_code(v, code_lines)
        elif seg == "end":
            img = seg_end(v)
        else:
            ops = game_frames[v]
            img = render_game_frame(ops, v / FPS + 16.0)
            if v < 2.2 * FPS:  # caption over the first seconds of gameplay
                d = ImageDraw.Draw(img, "RGBA")
                a = 255 if v < 1.8 * FPS else int(255 * (1 - (v / FPS - 1.8) / 0.4))
                d.rounded_rectangle([40, VH - 92, 760, VH - 34], radius=12, fill=(2, 4, 10, int(170 * a / 255)))
                d.text((64, VH - 78), "NEON STARFALL — the game from that one prompt",
                       font=F(bold=True, size=24), fill=(234, 255, 255, a))
        img.save(os.path.join(frames_dir, "f%04d.png" % idx))
        if idx % cap_every == 0:
            print("frame %d/%d (%s)" % (idx, len(plan), seg), flush=True)
    print("done:", len(plan), "frames ->", frames_dir)


if __name__ == "__main__":
    main()
