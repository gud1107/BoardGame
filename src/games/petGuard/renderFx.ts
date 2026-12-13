import type { HitCause, Scenario } from "./sim";

/**
 * 멍냥 방어선 canvas FX: cached glow sprites, parallax hills, colour grade,
 * the knock-out sequence when the pet is hit and the CLEAR celebration.
 * Every particle is a pure function of (index, age) — no per-frame state —
 * so a skipped / re-mounted replay draws the same thing.
 */

type Ctx = CanvasRenderingContext2D;

/** Stable 0..1 pseudo-random from an integer pair. */
export function rnd(k: number, salt: number): number {
  let h = Math.imul(k + 1, 374761393) ^ Math.imul(salt + 7, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const glowCache = new Map<string, HTMLCanvasElement>();

/** Soft radial glow sprite (64px, drawn scaled). */
function glowSprite(rgb: string): HTMLCanvasElement | null {
  const hit = glowCache.get(rgb);
  if (hit) return hit;
  if (typeof document === "undefined") return null;
  const cv = document.createElement("canvas");
  cv.width = cv.height = 64;
  const x = cv.getContext("2d");
  if (!x) return null;
  const rg = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  rg.addColorStop(0, `rgba(${rgb},1)`);
  rg.addColorStop(0.3, `rgba(${rgb},0.5)`);
  rg.addColorStop(1, `rgba(${rgb},0)`);
  x.fillStyle = rg;
  x.fillRect(0, 0, 64, 64);
  glowCache.set(rgb, cv);
  return cv;
}

export function glow(ctx: Ctx, rgb: string, cx: number, cy: number, r: number, alpha: number, additive = true) {
  const g = glowSprite(rgb);
  if (!g || alpha <= 0) return;
  const prevOp = ctx.globalCompositeOperation;
  if (additive) ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.drawImage(g, cx - r, cy - r, r * 2, r * 2);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = prevOp;
}

/* ── backdrop ───────────────────────────────────────────────────────────── */

const HILLS: Record<Scenario["sky"], [string, string]> = {
  day: ["rgba(125,190,160,0.55)", "rgba(74,150,105,0.6)"],
  dusk: ["rgba(190,110,95,0.5)", "rgba(125,65,75,0.6)"],
  night: ["rgba(51,65,85,0.75)", "rgba(30,41,59,0.85)"],
  cave: ["rgba(68,64,60,0.6)", "rgba(41,37,36,0.8)"],
  storm: ["rgba(71,85,105,0.6)", "rgba(51,65,85,0.7)"],
  desert: ["rgba(234,179,8,0.35)", "rgba(194,130,40,0.5)"],
  volcano: ["rgba(90,20,15,0.75)", "rgba(35,12,10,0.88)"],
  toxic: ["rgba(63,98,18,0.6)", "rgba(40,60,12,0.75)"],
  snow: ["rgba(203,213,225,0.75)", "rgba(148,163,184,0.65)"],
};

function hillLayer(ctx: Ctx, w: number, h: number, c: number, col: string, base: number, amp: number, seed: number) {
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(-c, h + c);
  for (let x = -c; x <= w + c; x += c / 3) {
    const y = base + Math.sin(x / (c * 2.4) + seed) * amp + Math.sin(x / (c * 0.95) + seed * 2.3) * amp * 0.33;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w + c, h + c);
  ctx.closePath();
  ctx.fill();
}

/** Two parallax hill silhouettes + sun rays / volcano glow, behind the terrain. */
export function drawBackdrop(ctx: Ctx, sky: Scenario["sky"], w: number, h: number, c: number, t: number) {
  if (sky === "day" || sky === "dusk" || sky === "desert") {
    // slow god rays from the sun
    const sx = w * 0.82;
    const sy = c * 1.6;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(t / 9000);
    ctx.fillStyle = sky === "dusk" ? "rgba(254,215,170,0.09)" : "rgba(255,251,235,0.1)";
    for (let k = 0; k < 7; k++) {
      ctx.rotate((Math.PI * 2) / 7);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(w * 1.3, -c * 0.9);
      ctx.lineTo(w * 1.3, c * 0.9);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
  const [far, near] = HILLS[sky];
  hillLayer(ctx, w, h, c, far, h * 0.42, c * 0.9, 1.3 + t / 60000);
  if (sky === "volcano") glow(ctx, "239,68,68", w * 0.3, h * 0.42, c * 3.2, 0.35 + 0.1 * Math.sin(t / 400));
  hillLayer(ctx, w, h, c, near, h * 0.58, c * 0.65, 4.1);
}

/** Final colour grade: sky tint + bottom heat glow. */
export function drawGrade(ctx: Ctx, sky: Scenario["sky"], w: number, h: number) {
  const tint: Partial<Record<Scenario["sky"], string>> = {
    night: "rgba(30,58,138,0.12)",
    cave: "rgba(28,25,23,0.12)",
    storm: "rgba(51,65,85,0.1)",
    toxic: "rgba(101,163,13,0.07)",
    dusk: "rgba(251,146,60,0.06)",
  };
  const tc = tint[sky];
  if (tc) {
    ctx.fillStyle = tc;
    ctx.fillRect(0, 0, w, h);
  }
  if (sky === "volcano") {
    const g = ctx.createLinearGradient(0, h * 0.55, 0, h);
    g.addColorStop(0, "rgba(239,68,68,0)");
    g.addColorStop(1, "rgba(239,68,68,0.2)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
}

/* ── particles ──────────────────────────────────────────────────────────── */

const CAUSE_COLORS: Record<HitCause, string[]> = {
  water: ["#60a5fa", "#bfdbfe", "#2563eb", "#e0f2fe"],
  lava: ["#f97316", "#fde047", "#ef4444"],
  fire: ["#f97316", "#fde047", "#ef4444"],
  meteor: ["#fb923c", "#fde047", "#57534e"],
  acid: ["#a3e635", "#d9f99d", "#65a30d"],
  gas: ["#a855f7", "#d8b4fe", "#7e22ce"],
  sand: ["#d6b46a", "#a16207", "#fde68a"],
  boulder: ["#78716c", "#a8a29e", "#44403c"],
  bolt: ["#fde047", "#fffbeb", "#93c5fd"],
  bee: ["#facc15", "#1c1917", "#fef08a"],
  hornet: ["#ea580c", "#1c1917", "#facc15"],
  bat: ["#6d28d9", "#c4b5fd", "#1e1b4b"],
  rat: ["#78716c", "#e7e5e4", "#57534e"],
};

const CAUSE_GLOW: Record<HitCause, string> = {
  water: "96,165,250",
  lava: "249,115,22",
  fire: "249,115,22",
  meteor: "251,146,60",
  acid: "163,230,53",
  gas: "168,85,247",
  sand: "214,180,106",
  boulder: "168,162,158",
  bolt: "253,224,71",
  bee: "250,204,21",
  hornet: "234,88,12",
  bat: "139,92,246",
  rat: "168,162,158",
};

/** Ballistic burst: n sparks from (cx, cy), `age` ms, life ms. */
function burst(ctx: Ctx, cx: number, cy: number, c: number, age: number, n: number, colors: string[], seed: number, opt: { speed: number; life: number; grav: number; size: number; up?: number }) {
  if (age < 0 || age > opt.life) return;
  const s = age / 1000;
  for (let k = 0; k < n; k++) {
    const ang = rnd(k, seed) * Math.PI * 2;
    const sp = opt.speed * c * (0.45 + 0.75 * rnd(k, seed + 1));
    const life = opt.life * (0.6 + 0.4 * rnd(k, seed + 2));
    if (age > life) continue;
    const x = cx + Math.cos(ang) * sp * s;
    const y = cy + (Math.sin(ang) - (opt.up ?? 0)) * sp * s + 0.5 * opt.grav * c * s * s;
    const a = 1 - age / life;
    const r = c * opt.size * (0.6 + 0.6 * rnd(k, seed + 3)) * (0.5 + 0.5 * a);
    ctx.globalAlpha = a;
    ctx.fillStyle = colors[k % colors.length];
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function ring(ctx: Ctx, cx: number, cy: number, r: number, width: number, color: string, alpha: number) {
  if (alpha <= 0) return;
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(0.1, r), 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1;
}

/** Shake offset for the first ~0.5 s after a hit. */
export function hitShake(age: number | undefined, c: number, t: number): [number, number] {
  if (age === undefined || age > 520) return [0, 0];
  const amp = (1 - age / 520) * c * 0.2;
  return [Math.sin(t * 0.09) * amp, Math.cos(t * 0.113) * amp];
}

type EmojiFn = (ch: string, cx: number, cy: number, size: number) => void;

/** Board-wide layer drawn under the pet during the knock-out. */
export function drawKnockoutUnder(ctx: Ctx, cause: HitCause, px: number, py: number, c: number, age: number) {
  // cause-coloured shockwaves
  const rgb = CAUSE_GLOW[cause];
  glow(ctx, rgb, px, py, c * (1.4 + Math.min(1, age / 300) * 1.4), Math.max(0, 1 - age / 900));
  for (let k = 0; k < 2; k++) {
    const a = age - k * 140;
    if (a < 0 || a > 700) continue;
    ring(ctx, px, py, c * (0.4 + (a / 700) * 4.2), c * 0.16 * (1 - a / 700) + 1, `rgb(${rgb})`, 1 - a / 700);
  }
}

/** Debris, the knocked-out pet, dizzy stars and the rising ghost. */
export function drawKnockoutPet(ctx: Ctx, emoji: EmojiFn, cause: HitCause, petEmoji: string, px: number, py: number, c: number, age: number, t: number) {
  const colors = CAUSE_COLORS[cause];
  // debris burst (+ heavier chunks for crushing causes)
  burst(ctx, px, py, c, age, 30, colors, 11, { speed: 5.5, life: 1300, grav: 14, size: 0.11, up: 0.6 });
  if (cause === "boulder" || cause === "sand" || cause === "meteor") burst(ctx, px, py, c, age, 10, colors, 29, { speed: 3.5, life: 1100, grav: 18, size: 0.2, up: 0.8 });
  if (cause === "lava" || cause === "fire" || cause === "gas" || cause === "acid") {
    // smoke puffs drifting up
    for (let k = 0; k < 6; k++) {
      const a = age - k * 120;
      if (a < 0 || a > 1600) continue;
      const f = a / 1600;
      ctx.globalAlpha = 0.45 * (1 - f);
      ctx.fillStyle = cause === "gas" ? "#c4b5fd" : cause === "acid" ? "#d9f99d" : "#57534e";
      ctx.beginPath();
      ctx.arc(px + (rnd(k, 5) - 0.5) * c * 1.4, py - f * c * 2.6, c * (0.25 + f * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // the pet: squash + white flash, then topples over
  const squash = age < 180 ? 1 - age / 180 : 0;
  const tip = Math.min(1, Math.max(0, (age - 120) / 380));
  const ease = 1 - (1 - tip) * (1 - tip);
  ctx.save();
  ctx.translate(px, py + c * 0.12 * ease);
  ctx.rotate(ease * 1.45 + Math.sin(age / 40) * 0.12 * squash);
  ctx.scale(1 + 0.35 * squash, 1 - 0.3 * squash);
  emoji(petEmoji, 0, 0, c * 0.9);
  ctx.restore();
  if (squash > 0) glow(ctx, "255,255,255", px, py, c * 0.75, squash * 0.9);

  // dizzy stars orbiting the head
  if (age > 350) {
    const appear = Math.min(1, (age - 350) / 300);
    for (let k = 0; k < 3; k++) {
      const ang = t / 260 + (k * Math.PI * 2) / 3;
      ctx.globalAlpha = appear * (0.55 + 0.45 * Math.sin(ang) * 0.5 + 0.25);
      emoji("⭐", px + Math.cos(ang) * c * 0.48, py - c * 0.45 + Math.sin(ang) * c * 0.14, c * (0.26 + 0.06 * Math.sin(ang)));
    }
    ctx.globalAlpha = 1;
  }

  // ghost floating up (loops while the board stays on screen)
  if (age > 550) {
    const g = ((age - 550) % 3200) / 2400;
    if (g <= 1) {
      ctx.globalAlpha = Math.sin(g * Math.PI) * 0.85;
      emoji("👻", px + Math.sin(g * 9) * c * 0.25, py - c * 0.4 - g * c * 2.4, c * 0.6);
      ctx.globalAlpha = 1;
    }
  }
}

/** Full-board tint: red flash, then a dim red wash that stays. */
export function drawKnockoutScreen(ctx: Ctx, w: number, h: number, age: number) {
  const flash = Math.max(0, 1 - age / 260);
  if (flash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${flash * 0.45})`;
    ctx.fillRect(0, 0, w, h);
  }
  const red = Math.max(0, 1 - age / 650) * 0.35 + Math.min(1, age / 900) * 0.16;
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.2, w / 2, h / 2, Math.max(w, h) * 0.75);
  g.addColorStop(0, `rgba(127,29,29,${red * 0.35})`);
  g.addColorStop(1, `rgba(127,29,29,${red * 1.6})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/* ── CLEAR celebration ──────────────────────────────────────────────────── */

const FIREWORK_COLORS = [
  ["#fde047", "#fef9c3", "#f59e0b"],
  ["#f472b6", "#fbcfe8", "#db2777"],
  ["#34d399", "#d1fae5", "#059669"],
  ["#60a5fa", "#dbeafe", "#2563eb"],
  ["#c084fc", "#f3e8ff", "#9333ea"],
];
const BURSTS = [150, 480, 820, 1250, 1650, 2100];

/** Rays + rings behind the pet. */
export function drawClearUnder(ctx: Ctx, px: number, py: number, c: number, age: number, t: number) {
  const on = Math.min(1, age / 400);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(t / 1800);
  ctx.fillStyle = `rgba(253,224,71,${0.22 * on})`;
  for (let k = 0; k < 10; k++) {
    ctx.rotate((Math.PI * 2) / 10);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(c * 2.8, -c * 0.32);
    ctx.lineTo(c * 2.8, c * 0.32);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  glow(ctx, "253,224,71", px, py, c * (1.3 + 0.15 * Math.sin(t / 220)), 0.75 * on);
  for (let k = 0; k < 3; k++) {
    const a = age - k * 160;
    if (a < 0 || a > 900) continue;
    ring(ctx, px, py, c * (0.5 + (a / 900) * 4.8), c * 0.14 * (1 - a / 900) + 1, "#fde047", 1 - a / 900);
  }
}

/** Fireworks, confetti rain and the gold flash, over everything. */
export function drawClearOver(ctx: Ctx, w: number, h: number, c: number, age: number) {
  const flash = Math.max(0, 1 - age / 380);
  if (flash > 0) {
    ctx.fillStyle = `rgba(254,240,138,${flash * 0.4})`;
    ctx.fillRect(0, 0, w, h);
  }
  BURSTS.forEach((at, k) => {
    const a = age - at;
    if (a < 0 || a > 1100) return;
    const bx = w * (0.15 + 0.7 * rnd(k, 41));
    const by = h * (0.12 + 0.3 * rnd(k, 43));
    glow(ctx, "255,250,220", bx, by, c * (1.2 + a / 400), Math.max(0, 1 - a / 350));
    burst(ctx, bx, by, c, a, 26, FIREWORK_COLORS[k % FIREWORK_COLORS.length], 100 + k * 7, { speed: 4.2, life: 1100, grav: 3.2, size: 0.08 });
  });
  // confetti rain for ~3.5 s
  if (age < 3600) {
    const fade = age > 2800 ? 1 - (age - 2800) / 800 : 1;
    for (let k = 0; k < 34; k++) {
      const start = rnd(k, 61) * 900;
      const a = age - start;
      if (a < 0) continue;
      const y = -c + (a / 1000) * c * (2.6 + 2 * rnd(k, 62));
      if (y > h + c) continue;
      const x = w * rnd(k, 63) + Math.sin(a / 260 + k) * c * 0.5;
      const spin = Math.cos(a / (110 + 60 * rnd(k, 64)));
      ctx.globalAlpha = fade;
      ctx.fillStyle = FIREWORK_COLORS[k % FIREWORK_COLORS.length][0];
      ctx.fillRect(x - c * 0.1 * spin, y, c * 0.2 * Math.abs(spin) + 1, c * 0.13);
    }
    ctx.globalAlpha = 1;
  }
}
