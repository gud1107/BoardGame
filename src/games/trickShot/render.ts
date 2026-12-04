import {
  APPLE_R,
  APPLE_X,
  BEAM_Y,
  FRUIT_COLOR,
  FruitStage,
  GROUND_Y,
  H,
  JuggleStage,
  MUZZLE,
  PIPE_GUN_X,
  PIPE_GY,
  PIPE_HALF,
  PipesStage,
  RAFT_Y,
  RescueStage,
  SaloonStage,
  UfoStage,
  W,
  WATER_Y,
  WINDOWS,
  type Fruit,
  type Pop,
  type Stage,
} from "./sim";
import type { Kind } from "./stages";

/**
 * 트릭샷 쇼 scene painter (rulebook §9). Everything is drawn with canvas
 * shapes over a painted backdrop per stage — in a bright cartoon style: hit markers, stars
 * and juice instead of gore.
 */

type G = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

function rr(g: G, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}
function circle(g: G, x: number, y: number, r: number, fill: string, stroke?: string, lw = 2) {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fillStyle = fill;
  g.fill();
  if (stroke) {
    g.lineWidth = lw;
    g.strokeStyle = stroke;
    g.stroke();
  }
}
function vgrad(g: G, y0: number, y1: number, stops: [number, string][]) {
  const gr = g.createLinearGradient(0, y0, 0, y1);
  for (const [o, c] of stops) gr.addColorStop(o, c);
  return gr;
}

/* ── painted stage backdrops (public/games/trick-shot/*.webp) ─────── */

const bgCache = new Map<Kind, HTMLImageElement>();
function bgImage(kind: Kind) {
  if (typeof Image === "undefined") return null;
  let im = bgCache.get(kind);
  if (!im) {
    im = new Image();
    im.decoding = "async";
    im.src = `/games/trick-shot/${kind}.webp`;
    bgCache.set(kind, im);
  }
  return im;
}
/** Start loading a stage's backdrop before its intro card ends. */
export function preloadBackdrop(kind: Kind) {
  bgImage(kind);
}
function hasBg(kind: Kind) {
  const im = bgImage(kind);
  return !!im && im.complete && im.naturalWidth > 0;
}
/** Paints the stage's backdrop (9:16 like the canvas); false while it is still loading — the caller then draws its plain shape background. */
function backdrop(g: G, kind: Kind) {
  if (!hasBg(kind)) return false;
  g.drawImage(bgImage(kind)!, 0, 0, W, H);
  // a soft vignette keeps the targets on top readable
  const vg = g.createRadialGradient(W / 2, H * 0.45, H * 0.25, W / 2, H * 0.5, H * 0.75);
  vg.addColorStop(0, "rgba(0,0,0,0)");
  vg.addColorStop(1, "rgba(0,0,0,.4)");
  g.fillStyle = vg;
  g.fillRect(0, 0, W, H);
  return true;
}

export function drawStage(g: G, st: Stage) {
  if (st instanceof RescueStage) drawRescue(g, st);
  else if (st instanceof PipesStage) drawPipes(g, st);
  else if (st instanceof JuggleStage) drawJuggle(g, st);
  else if (st instanceof SaloonStage) drawSaloon(g, st);
  else if (st instanceof FruitStage) drawFruit(g, st);
  else if (st instanceof UfoStage) drawUfo(g, st);
}

/* ── shared characters ─────────────────────────────────────────────── */

/** Cartoon kid (the friend to rescue). Origin = body centre. */
function drawKid(g: G, color: string, mood: "scared" | "ouch" | "happy", t: number, tied = true) {
  // legs
  g.strokeStyle = "#f1c9a5";
  g.lineWidth = 6;
  g.lineCap = "round";
  const kick = Math.sin(t * 9) * (mood === "scared" ? 5 : 1.5);
  g.beginPath();
  g.moveTo(-6, 14);
  g.lineTo(-7 + kick, 30);
  g.moveTo(6, 14);
  g.lineTo(7 - kick, 30);
  g.stroke();
  circle(g, -7 + kick, 31, 4.5, "#fff", "#334155", 1.5);
  circle(g, 7 - kick, 31, 4.5, "#fff", "#334155", 1.5);
  // body
  rr(g, -14, -10, 28, 27, 8);
  g.fillStyle = color;
  g.fill();
  rr(g, -14, 6, 28, 11, 5);
  g.fillStyle = "#9ca3af";
  g.fill();
  if (tied) {
    g.strokeStyle = "#a16207";
    g.lineWidth = 3;
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.ellipse(0, -6 + i * 6, 16, 3.2, 0, 0, TAU);
      g.stroke();
    }
  }
  // head
  circle(g, 0, -23, 12, "#f8d5b5", "#7c5a3c", 1.5);
  g.beginPath();
  g.arc(0, -25, 12.5, Math.PI, TAU);
  g.fillStyle = color;
  g.fill();
  rr(g, 2, -28, 14, 4, 2);
  g.fill();
  // face
  g.fillStyle = "#1f2937";
  g.strokeStyle = "#1f2937";
  g.lineWidth = 1.8;
  if (mood === "ouch") {
    for (const ex of [-5, 5]) {
      g.beginPath();
      g.moveTo(ex - 3, -24);
      g.lineTo(ex + 3, -20);
      g.moveTo(ex + 3, -24);
      g.lineTo(ex - 3, -20);
      g.stroke();
    }
  } else {
    circle(g, -4.5, -22, 2, "#1f2937");
    circle(g, 4.5, -22, 2, "#1f2937");
  }
  g.beginPath();
  if (mood === "happy") g.arc(0, -17, 4, 0.1, Math.PI - 0.1);
  else g.ellipse(0, -15.5, 2.6, mood === "ouch" ? 3.5 : 2.2, 0, 0, TAU);
  g.stroke();
  if (mood === "scared") {
    g.fillStyle = "#7dd3fc";
    g.beginPath();
    g.ellipse(9, -20 + ((t * 30) % 8), 1.6, 2.6, 0, 0, TAU);
    g.fill();
  }
}

function bubble(g: G, x: number, y: number, text: string, alpha = 1) {
  g.save();
  g.globalAlpha = alpha;
  g.font = "bold 12px system-ui, sans-serif";
  const w = g.measureText(text).width + 14;
  rr(g, x - w / 2, y - 22, w, 20, 9);
  g.fillStyle = "#fff";
  g.fill();
  g.beginPath();
  g.moveTo(x - 4, y - 3);
  g.lineTo(x, y + 4);
  g.lineTo(x + 4, y - 3);
  g.fill();
  g.fillStyle = "#111827";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, x, y - 12);
  g.restore();
}

/* ── 🪢 rescue ─────────────────────────────────────────────────────── */

function drawRescue(g: G, st: RescueStage) {
  const t = st.t + st.after;
  if (!backdrop(g, "rescue")) {
    g.fillStyle = vgrad(g, 0, H, [
      [0, "#2b3445"],
      [0.6, "#1b2230"],
      [1, "#0d1220"],
    ]);
    g.fillRect(0, 0, W, H);
    // warehouse wall planks + a window of moonlight
    g.strokeStyle = "rgba(255,255,255,.04)";
    g.lineWidth = 2;
    for (let x = 0; x < W; x += 30) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, WATER_Y);
      g.stroke();
    }
    g.fillStyle = "rgba(186,230,253,.08)";
    g.beginPath();
    g.moveTo(250, 90);
    g.lineTo(330, 90);
    g.lineTo(360, 400);
    g.lineTo(200, 400);
    g.fill();
  }
  // beam
  g.fillStyle = "#7c4a1e";
  g.fillRect(0, BEAM_Y - 14, W, 16);
  g.fillStyle = "#5b3510";
  g.fillRect(0, BEAM_Y, W, 4);
  for (let x = 20; x < W; x += 50) circle(g, x, BEAM_Y - 6, 2.5, "#d6d3d1");
  // villain on the winch
  const vis = st.villainVis();
  const v = st.villain;
  if (v.dead) {
    const k = Math.min(1, (t - v.tDead) / 1.2);
    g.save();
    g.translate(v.x + k * 40, BEAM_Y - 20 + k * k * 500);
    g.rotate(k * 6);
    drawStickVillain(g, true);
    g.restore();
  } else if (vis > 0) {
    const hd = st.villainHead();
    g.save();
    g.translate(hd.x, hd.y);
    drawStickVillain(g, false);
    g.restore();
  }
  // winch box (covers the villain's body)
  rr(g, 12, BEAM_Y - 34, 50, 22, 4);
  g.fillStyle = "#475569";
  g.fill();
  g.strokeStyle = "#1e293b";
  g.lineWidth = 2;
  g.stroke();
  g.save();
  g.translate(37, BEAM_Y - 23);
  g.rotate(st.t < st.winchStop ? t * 4 : st.winchStop * 4);
  g.strokeStyle = "#e2e8f0";
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(-7, 0);
  g.lineTo(7, 0);
  g.moveTo(0, -7);
  g.lineTo(0, 7);
  g.stroke();
  g.restore();
  // ropes + friends
  st.friends.forEach((f, i) => {
    const p = st.parts(i);
    const ropeStyle = (x0: number, y0: number, x1: number, y1: number) => {
      g.strokeStyle = "#d6b47a";
      g.lineWidth = 4;
      g.setLineDash([5, 3]);
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
      g.setLineDash([]);
    };
    if (f.state === "hang") ropeStyle(f.ax, BEAM_Y, p.ropeEnd.x, p.ropeEnd.y);
    else if (f.stub > 0) {
      const th = st.theta(i) * 0.6;
      ropeStyle(f.ax, BEAM_Y, f.ax + f.stub * Math.sin(th), BEAM_Y + f.stub * Math.cos(th));
    }
    if (f.state === "lost") return;
    g.save();
    g.translate(f.x, f.y);
    g.rotate(f.rot);
    const mood = t - f.ouch < 0.6 ? "ouch" : f.state === "saved" ? "happy" : "scared";
    drawKid(g, f.color, mood, t + i, f.state !== "saved");
    if (f.state === "fall" && f.stub > 0) {
      g.strokeStyle = "#d6b47a";
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(0, -34);
      g.lineTo(0, -52);
      g.stroke();
    }
    g.restore();
    if (f.state === "hang" && Math.floor(t * 0.7 + i * 0.4) % 3 === 0) bubble(g, f.x, f.y - 44, ["살려줘!", "으아앙", "빨리!!"][i % 3], 0.92);
    if (f.state === "saved" && f.tState < 1.6) bubble(g, f.x, f.y - 44, "고마워!");
  });
  // water + crocodiles + raft
  const wy = WATER_Y;
  g.fillStyle = vgrad(g, wy, H, [
    [0, "#1d4ed8"],
    [1, "#0c1a4b"],
  ]);
  g.fillRect(0, wy, W, H - wy);
  g.strokeStyle = "rgba(191,219,254,.5)";
  g.lineWidth = 2;
  g.beginPath();
  for (let x = 0; x <= W; x += 6) g.lineTo(x, wy + Math.sin(x * 0.06 + t * 3) * 2.5);
  g.stroke();
  for (let c = 0; c < 3; c++) {
    const cx = ((c * 140 + t * (c % 2 ? -22 : 18)) % (W + 80) + W + 80) % (W + 80) - 40;
    drawCroc(g, cx, wy + 16 + c * 22, c % 2 ? -1 : 1, t + c);
  }
  // chomp where someone fell in
  st.friends.forEach((f) => {
    if (f.state !== "lost" || f.tState > 1.2) return;
    const k = f.tState / 1.2;
    g.save();
    g.translate(f.x, wy + 6);
    g.globalAlpha = 1 - k;
    g.fillStyle = "#15803d";
    const open = Math.abs(Math.sin(k * 9)) * 18;
    g.beginPath();
    g.moveTo(-26, 0);
    g.lineTo(0, -10 - open);
    g.lineTo(26, 0);
    g.fill();
    g.fillStyle = "#fff";
    for (let i = -18; i <= 18; i += 9) {
      g.beginPath();
      g.moveTo(i - 3, -4 - open * 0.5);
      g.lineTo(i, 2 - open * 0.5);
      g.lineTo(i + 3, -4 - open * 0.5);
      g.fill();
    }
    g.restore();
  });
  const rx = st.raftX(t);
  const bob = Math.sin(t * 4) * 1.5;
  g.fillStyle = "#a16207";
  for (let i = 0; i < 5; i++) {
    rr(g, rx - st.raftW / 2 + (i * st.raftW) / 5, RAFT_Y + bob, st.raftW / 5 - 2, 12, 3);
    g.fill();
  }
  g.strokeStyle = "#78350f";
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(rx - st.raftW / 2, RAFT_Y + 6 + bob);
  g.lineTo(rx + st.raftW / 2, RAFT_Y + 6 + bob);
  g.stroke();
  circle(g, rx + st.raftW / 2 - 6, RAFT_Y - 2 + bob, 7, "transparent", "#f97316", 4);
  // landing guide: faint target zone on the water
  g.fillStyle = "rgba(134,239,172,.12)";
  g.fillRect(rx - st.raftW / 2, RAFT_Y - 6, st.raftW, 6);
}

function drawStickVillain(g: G, dead: boolean) {
  circle(g, 0, 0, 14, "#0a0a0a");
  g.strokeStyle = "#0a0a0a";
  g.lineWidth = 6;
  g.lineCap = "round";
  g.beginPath();
  g.moveTo(-10, 12);
  g.lineTo(-22, 22);
  g.moveTo(10, 12);
  g.lineTo(20, 26);
  g.stroke();
  if (dead) {
    g.strokeStyle = "#fff";
    g.lineWidth = 2;
    for (const ex of [-5, 5]) {
      g.beginPath();
      g.moveTo(ex - 3, -4);
      g.lineTo(ex + 3, 2);
      g.moveTo(ex + 3, -4);
      g.lineTo(ex - 3, 2);
      g.stroke();
    }
    return;
  }
  // evil grin
  g.fillStyle = "#ef4444";
  g.beginPath();
  g.moveTo(-10, -5);
  g.lineTo(-2, -1);
  g.lineTo(-9, 1);
  g.fill();
  g.beginPath();
  g.moveTo(10, -5);
  g.lineTo(2, -1);
  g.lineTo(9, 1);
  g.fill();
  g.strokeStyle = "#fff";
  g.lineWidth = 2;
  g.beginPath();
  g.arc(0, 2, 7, 0.2, Math.PI - 0.2);
  g.stroke();
}

function drawCroc(g: G, x: number, y: number, dir: number, t: number) {
  g.save();
  g.translate(x, y + Math.sin(t * 2) * 2);
  g.scale(dir, 1);
  g.fillStyle = "#166534";
  rr(g, -30, -5, 52, 10, 5);
  g.fill();
  circle(g, 14, -7, 4, "#22c55e");
  circle(g, 14, -8, 1.6, "#facc15");
  g.restore();
}

/* ── 🍎 pipes ──────────────────────────────────────────────────────── */

export function drawBulletIcon(g: G, x: number, y: number, s = 1) {
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  const gr = g.createLinearGradient(-4, 0, 4, 0);
  gr.addColorStop(0, "#a16207");
  gr.addColorStop(0.5, "#fde68a");
  gr.addColorStop(1, "#a16207");
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(-4, 10);
  g.lineTo(-4, -4);
  g.quadraticCurveTo(0, -14, 4, -4);
  g.lineTo(4, 10);
  g.fill();
  g.fillStyle = "#78350f";
  g.fillRect(-4.5, 8, 9, 3);
  g.restore();
}

function drawApple(g: G, type: "red" | "gold" | "poison", r: number, t: number) {
  const base = type === "gold" ? ["#fef08a", "#ca8a04"] : type === "poison" ? ["#c084fc", "#581c87"] : ["#fca5a5", "#b91c1c"];
  const gr = g.createRadialGradient(-r * 0.35, -r * 0.35, 2, 0, 0, r * 1.1);
  gr.addColorStop(0, base[0]);
  gr.addColorStop(1, base[1]);
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(0, -r * 0.7);
  g.bezierCurveTo(r * 1.1, -r * 1.3, r * 1.3, r * 0.6, 0, r);
  g.bezierCurveTo(-r * 1.3, r * 0.6, -r * 1.1, -r * 1.3, 0, -r * 0.7);
  g.fill();
  g.strokeStyle = "#57534e";
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(0, -r * 0.7);
  g.lineTo(2, -r * 1.15);
  g.stroke();
  g.fillStyle = type === "poison" ? "#84cc16" : "#22c55e";
  g.beginPath();
  g.ellipse(7, -r * 1.05, 7, 3.2, -0.5, 0, TAU);
  g.fill();
  if (type === "poison") {
    g.fillStyle = "#a3e635";
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.ellipse(-8 + i * 8, r * 0.55 + ((t * 20 + i * 7) % 10), 2, 3, 0, 0, TAU);
      g.fill();
    }
  }
  if (type === "gold") {
    g.strokeStyle = `rgba(254,240,138,${0.5 + 0.5 * Math.sin(t * 8)})`;
    g.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const a = t * 2 + (i * TAU) / 4;
      g.beginPath();
      g.moveTo(Math.cos(a) * (r + 6), Math.sin(a) * (r + 6));
      g.lineTo(Math.cos(a) * (r + 12), Math.sin(a) * (r + 12));
      g.stroke();
    }
  }
}

function drawPipes(g: G, st: PipesStage) {
  const t = st.t + st.after;
  if (!backdrop(g, "pipes")) {
    g.fillStyle = vgrad(g, 0, H, [
      [0, "#6b7280"],
      [0.5, "#4b5563"],
      [1, "#374151"],
    ]);
    g.fillRect(0, 0, W, H);
    // studio spotlight from the top-left
    const sp = g.createRadialGradient(20, 40, 10, 20, 40, 260);
    sp.addColorStop(0, "rgba(255,255,255,.55)");
    sp.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = sp;
    g.fillRect(0, 0, W, H);
    // hazard floor
    const fy = 520;
    g.fillStyle = "#facc15";
    g.fillRect(0, fy, W, H - fy);
    g.save();
    g.beginPath();
    g.rect(0, fy, W, 34);
    g.clip();
    g.fillStyle = "#111";
    for (let x = -40; x < W + 40; x += 36) {
      g.beginPath();
      g.moveTo(x, fy);
      g.lineTo(x + 18, fy);
      g.lineTo(x + 52, fy + 34);
      g.lineTo(x + 34, fy + 34);
      g.fill();
    }
    g.restore();
  }
  // apple rail
  g.strokeStyle = "rgba(0,0,0,.35)";
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(APPLE_X, PIPE_GY - st.tAmp - 40);
  g.lineTo(APPLE_X, PIPE_GY + st.tAmp + 40);
  g.stroke();
  // apple
  const ay = st.appleY(t);
  const c = st.cur;
  rr(g, APPLE_X - 22, ay + APPLE_R + 2, 44, 6, 3);
  g.fillStyle = "#1f2937";
  g.fill();
  if (c) {
    g.save();
    if (c.state === "in") {
      const k = Math.min(1, c.tState / 0.4);
      g.translate(APPLE_X, ay - (1 - k) * 220);
      drawApple(g, c.type, APPLE_R, t);
    } else if (c.state === "live") {
      g.translate(APPLE_X, ay);
      drawApple(g, c.type, APPLE_R, t);
    } else if (c.state === "leave") {
      const k = c.tState / 0.4;
      g.translate(APPLE_X - k * 80, ay + k * k * 60);
      g.rotate(-k * 4);
      drawApple(g, c.type, APPLE_R, t);
    } else {
      // split in two halves
      const k = c.tState;
      for (const side of [-1, 1]) {
        g.save();
        g.translate(APPLE_X + side * k * 70, ay - 30 * k + 500 * k * k);
        g.rotate(side * k * 6);
        g.beginPath();
        g.rect(side < 0 ? -APPLE_R * 1.4 : 0, -APPLE_R * 1.4, APPLE_R * 1.4, APPLE_R * 2.8);
        g.clip();
        drawApple(g, c.type, APPLE_R, t);
        g.fillStyle = c.type === "gold" ? "#fef9c3" : c.type === "poison" ? "#e9d5ff" : "#fef3c7";
        g.fillRect(side < 0 ? -3 : 0, -APPLE_R * 0.6, 3, APPLE_R * 1.4);
        g.restore();
      }
    }
    g.restore();
  }
  // pipes
  st.pipes.forEach((p, i) => {
    const gc = st.gapC(p, t);
    const top = gc - p.gap / 2;
    const bot = gc + p.gap / 2;
    const body = g.createLinearGradient(p.x - PIPE_HALF, 0, p.x + PIPE_HALF, 0);
    body.addColorStop(0, "#4d7c0f");
    body.addColorStop(0.35, "#a3e635");
    body.addColorStop(1, "#3f6212");
    g.fillStyle = body;
    g.fillRect(p.x - PIPE_HALF + 3, -10, PIPE_HALF * 2 - 6, top + 10);
    g.fillRect(p.x - PIPE_HALF + 3, bot, PIPE_HALF * 2 - 6, H);
    g.fillRect(p.x - PIPE_HALF, top - 16, PIPE_HALF * 2, 16);
    g.fillRect(p.x - PIPE_HALF, bot, PIPE_HALF * 2, 16);
    g.strokeStyle = "#365314";
    g.lineWidth = 2;
    g.strokeRect(p.x - PIPE_HALF, top - 16, PIPE_HALF * 2, 16);
    g.strokeRect(p.x - PIPE_HALF, bot, PIPE_HALF * 2, 16);
    // bullets stuck in this pipe ride with it
    for (const b of st.bullets) {
      if (b.stuck !== i) continue;
      g.save();
      g.translate(p.x + PIPE_HALF - 2, gc + b.y);
      g.rotate(-Math.PI / 2);
      drawBulletIcon(g, 0, 0, 0.8);
      g.restore();
    }
  });
  // flying bullets
  for (const b of st.bullets) {
    if (!b.live) continue;
    g.strokeStyle = "rgba(253,230,138,.5)";
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(b.x + 40, b.y);
    g.lineTo(b.x, b.y);
    g.stroke();
    g.save();
    g.translate(b.x, b.y);
    g.rotate(-Math.PI / 2);
    drawBulletIcon(g, 0, 0, 0.8);
    g.restore();
  }
  // laser sight
  if (!st.done) {
    g.strokeStyle = "rgba(248,113,113,.45)";
    g.setLineDash([3, 6]);
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(PIPE_GUN_X - 40, PIPE_GY);
    g.lineTo(0, PIPE_GY);
    g.stroke();
    g.setLineDash([]);
  }
  // timer, TikTok-overlay style
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = "900 40px system-ui, sans-serif";
  g.lineWidth = 6;
  g.strokeStyle = "#111";
  const time = (st.done ? st.tEnd : st.t).toFixed(2);
  g.strokeText(time, W / 2, 70);
  g.fillStyle = "#fff";
  g.fillText(time, W / 2, 70);
  // ammo: the shared magazine HUD (StageCanvas AmmoBelt)
  // goal chips
  g.font = "bold 13px system-ui, sans-serif";
  g.fillStyle = "rgba(0,0,0,.45)";
  rr(g, 10, 12, 92, 24, 12);
  g.fill();
  g.fillStyle = "#fff";
  g.fillText(`🍎 ${st.got} / ${st.needed}`, 56, 24);
}

/** Side gun for the pipe stage (barrel pointing left): a gloved hand on a modern steel pistol. */
export function drawSideGun(g: G, recoil: number) {
  g.save();
  // scaled up around the muzzle so the gun reads clearly at the screen edge
  g.translate(PIPE_GUN_X - 34 + recoil * 10, PIPE_GY);
  g.scale(1.45, 1.45);
  g.translate(34, 0);
  g.rotate(-recoil * 0.12);
  g.shadowColor = "rgba(0,0,0,.6)";
  g.shadowBlur = 10;
  g.shadowOffsetY = 4;
  // sleeve
  rr(g, 70, -12, 44, 38, 7);
  g.fillStyle = vgrad(g, -12, 26, [
    [0, "#334155"],
    [1, "#0f172a"],
  ]);
  g.fill();
  g.shadowColor = "transparent";
  // grip (behind the hand)
  g.save();
  g.translate(22, 4);
  g.rotate(0.22);
  rr(g, -9, 0, 20, 32, 4);
  g.fillStyle = "#18181b";
  g.fill();
  g.strokeStyle = "rgba(255,255,255,.08)";
  g.lineWidth = 1;
  for (let y = 4; y < 30; y += 3) {
    g.beginPath();
    g.moveTo(-7, y);
    g.lineTo(9, y);
    g.stroke();
  }
  g.restore();
  // frame + trigger guard
  g.fillStyle = "#232326";
  rr(g, -26, -4, 56, 11, 3);
  g.fill();
  g.strokeStyle = "#232326";
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(-2, 7);
  g.quadraticCurveTo(-2, 17, 8, 17);
  g.lineTo(14, 17);
  g.stroke();
  g.strokeStyle = "#52525b";
  g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(7, 7);
  g.quadraticCurveTo(5, 12, 8, 14);
  g.stroke();
  // slide — brushed steel
  const sl = vgrad(g, -15, -3, [
    [0, "#a1a1aa"],
    [0.18, "#e4e4e7"],
    [0.45, "#52525b"],
    [1, "#27272a"],
  ]);
  g.fillStyle = sl;
  rr(g, -38, -15, 76, 13, 2.5);
  g.fill();
  g.strokeStyle = "#18181b";
  g.lineWidth = 0.8;
  g.stroke();
  // rear serrations + ejection port
  g.strokeStyle = "rgba(0,0,0,.55)";
  g.lineWidth = 0.9;
  for (let x = 22; x < 35; x += 2.6) {
    g.beginPath();
    g.moveTo(x, -13);
    g.lineTo(x - 1.5, -4);
    g.stroke();
  }
  g.fillStyle = "#0a0a0a";
  rr(g, -4, -13, 15, 5, 1);
  g.fill();
  g.fillStyle = "#b45309";
  g.fillRect(-1, -12, 7, 3);
  // barrel + muzzle
  g.fillStyle = "#3f3f46";
  g.fillRect(-42, -12, 6, 8);
  circle(g, -42, -8, 2.2, "#0a0a0a");
  // sights
  g.fillStyle = "#18181b";
  g.fillRect(-35, -18, 3, 3);
  g.fillRect(31, -18, 5, 3);
  circle(g, -33.5, -17, 0.9, "#4ade80");
  // gloved hand wrapped round the grip
  g.shadowColor = "rgba(0,0,0,.5)";
  g.shadowBlur = 6;
  rr(g, 14, -4, 62, 26, 11);
  g.fillStyle = vgrad(g, -4, 22, [
    [0, "#3f3f46"],
    [1, "#18181b"],
  ]);
  g.fill();
  g.shadowColor = "transparent";
  g.strokeStyle = "rgba(255,255,255,.1)";
  g.lineWidth = 1;
  for (const y of [3, 9, 15]) {
    g.beginPath();
    g.moveTo(16, y);
    g.quadraticCurveTo(24, y + 2, 34, y);
    g.stroke();
  }
  // trigger finger
  rr(g, -2, 4, 24, 7, 3.5);
  g.fillStyle = "#27272a";
  g.fill();
  g.restore();
}

/* ── 🥫 juggle ─────────────────────────────────────────────────────── */

function drawJuggle(g: G, st: JuggleStage) {
  const t = st.t + st.after;
  if (!backdrop(g, "juggle")) {
    g.fillStyle = vgrad(g, 0, H, [
      [0, "#7c2d12"],
      [0.7, "#431407"],
      [1, "#1c0a03"],
    ]);
    g.fillRect(0, 0, W, H);
    // brick wall
    for (let row = 0; row < 18; row++) {
      const y = row * 26;
      for (let x = row % 2 ? -26 : 0; x < W; x += 52) {
        rr(g, x + 2, y + 2, 48, 22, 3);
        g.fillStyle = (row * 7 + x) % 3 === 0 ? "rgba(255,255,255,.06)" : "rgba(0,0,0,.12)";
        g.fill();
      }
    }
    // graffiti target
    circle(g, 270, 150, 46, "rgba(250,204,21,.08)", "rgba(250,204,21,.25)", 4);
    circle(g, 270, 150, 24, "transparent", "rgba(250,204,21,.25)", 4);
  }
  // ground
  g.fillStyle = hasBg("juggle") ? "rgba(24,24,27,.55)" : "#3f3f46";
  g.fillRect(0, GROUND_Y, W, H - GROUND_Y);
  g.fillStyle = hasBg("juggle") ? "rgba(161,161,170,.45)" : "#52525b";
  g.fillRect(0, GROUND_Y, W, 6);
  // goal bar
  g.fillStyle = "rgba(0,0,0,.45)";
  rr(g, 10, 12, 140, 24, 12);
  g.fill();
  g.fillStyle = "#86efac";
  rr(g, 10, 12, 140 * Math.min(1, st.hits / st.goal), 24, 12);
  g.fill();
  g.fillStyle = "#fff";
  g.font = "bold 13px system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(`🥫 ${st.hits} / ${st.goal}`, 80, 24);
  // the can
  const c = st.can;
  g.save();
  g.translate(c.x, c.y);
  g.rotate(c.rot);
  if (c.down) g.scale(1, 0.9);
  const body = g.createLinearGradient(-13, 0, 13, 0);
  body.addColorStop(0, "#991b1b");
  body.addColorStop(0.4, "#f87171");
  body.addColorStop(1, "#7f1d1d");
  rr(g, -13, -18, 26, 36, 5);
  g.fillStyle = body;
  g.fill();
  g.fillStyle = "#e5e7eb";
  g.fillRect(-13, -18, 26, 4);
  g.fillRect(-13, 14, 26, 4);
  g.fillStyle = "#fff";
  g.font = "bold 9px system-ui";
  g.fillText("POP", 0, 0);
  // dents from hits
  for (let i = 0; i < Math.min(6, st.hits); i++) circle(g, -6 + ((i * 7) % 13), -9 + ((i * 11) % 20), 2, "#1f2937");
  g.restore();
  if (!c.up && !c.down) {
    // a hand ready to toss it
    rr(g, c.x - 20, c.y + 14, 40, 22, 10);
    g.fillStyle = "#f1c9a5";
    g.fill();
  }
  // shadow on the ground
  g.fillStyle = "rgba(0,0,0,.35)";
  g.beginPath();
  g.ellipse(c.x, GROUND_Y + 3, 18 * (0.4 + (0.6 * c.y) / GROUND_Y), 4, 0, 0, TAU);
  g.fill();
  void t;
}

/* ── 🤠 saloon ─────────────────────────────────────────────────────── */

function drawSaloon(g: G, st: SaloonStage) {
  const t = st.t + st.after;
  if (!backdrop(g, "saloon")) {
    g.fillStyle = vgrad(g, 0, H, [
      [0, "#fb923c"],
      [0.35, "#fdba74"],
      [1, "#fde68a"],
    ]);
    g.fillRect(0, 0, W, H);
    circle(g, 300, 70, 28, "rgba(255,247,237,.8)");
  }
  // facade — weathered planks lit by the low sun
  g.save();
  g.shadowColor = "rgba(0,0,0,.55)";
  g.shadowBlur = 18;
  g.shadowOffsetY = 6;
  g.fillStyle = "#92400e";
  g.fillRect(14, 90, W - 28, 380);
  g.restore();
  const wood = g.createLinearGradient(14, 0, W - 14, 0);
  wood.addColorStop(0, "#5c2a0a");
  wood.addColorStop(0.35, "#9a4a14");
  wood.addColorStop(0.7, "#7c3a0e");
  wood.addColorStop(1, "#4a2108");
  g.fillStyle = wood;
  g.fillRect(14, 90, W - 28, 380);
  for (let y = 90; y < 470; y += 18) {
    g.fillStyle = "rgba(40,16,2,.55)";
    g.fillRect(14, y, W - 28, 2);
    g.fillStyle = "rgba(255,200,140,.08)";
    g.fillRect(14, y + 2, W - 28, 1);
  }
  const glow = g.createLinearGradient(0, 90, 0, 470);
  glow.addColorStop(0, "rgba(255,170,90,.18)");
  glow.addColorStop(1, "rgba(0,0,0,.25)");
  g.fillStyle = glow;
  g.fillRect(14, 90, W - 28, 380);
  g.fillStyle = "#451a03";
  g.fillRect(4, 80, W - 8, 16);
  g.font = "900 18px Georgia, serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#fde68a";
  g.fillText("★ DUSTY GULCH HOTEL ★", W / 2, 116);
  // ground + porch
  g.fillStyle = hasBg("saloon") ? "rgba(120,53,15,.45)" : "#d97706";
  g.fillRect(0, 470, W, H - 470);
  g.fillStyle = "#b45309";
  g.fillRect(0, 470, W, 8);
  // windows + people
  WINDOWS.forEach((w, i) => {
    // dark room
    rr(g, w.x - 36, w.y - 52, 72, 100, 4);
    g.fillStyle = "#1c1917";
    g.fill();
    const pop = st.pops.find((p) => p.w === i && (p.state === "up" || ((p.state === "down" || p.state === "fled") && p.tState < 0.4)));
    if (pop) {
      g.save();
      g.beginPath();
      g.rect(w.x - 36, w.y - 52, 72, 100);
      g.clip();
      const k = st.rise(pop);
      g.translate(w.x, w.y + (1 - k) * 90 + (pop.state === "down" ? pop.tState * 120 : 0));
      if (pop.state === "down") g.rotate(pop.tState * 2);
      drawPop(g, st, pop, t);
      g.restore();
      // countdown ring above a bandit about to shoot back
      if (pop.state === "up" && pop.type !== "civilian") {
        const left = 1 - pop.tState / pop.dur;
        g.strokeStyle = left < 0.35 ? "#ef4444" : "#fde68a";
        g.lineWidth = 3;
        g.beginPath();
        g.arc(w.x + 28, w.y - 44, 7, -Math.PI / 2, -Math.PI / 2 + TAU * left);
        g.stroke();
      }
    }
    // window frame + swinging shutters
    g.strokeStyle = "#451a03";
    g.lineWidth = 5;
    g.strokeRect(w.x - 36, w.y - 52, 72, 100);
    const open = pop ? 1 : 0.15 + 0.05 * Math.sin(t * 2 + i);
    g.fillStyle = "#b45309";
    g.fillRect(w.x - 36 - 16 * open, w.y - 52, 16 * open, 100);
    g.fillRect(w.x + 36, w.y - 52, 16 * open, 100);
  });
  // wanted posters
  for (const [x, y] of [
    [126, 274],
    [234, 274],
  ]) {
    g.fillStyle = "#fef3c7";
    g.fillRect(x - 12, y - 16, 24, 30);
    g.fillStyle = "#78350f";
    g.font = "bold 6px system-ui";
    g.fillText("WANTED", x, y - 10);
    circle(g, x, y + 2, 6, "#78350f");
  }
  // tally
  g.fillStyle = "rgba(0,0,0,.45)";
  rr(g, 10, 12, 132, 24, 12);
  g.fill();
  g.fillStyle = "#fff";
  g.font = "bold 13px system-ui, sans-serif";
  g.fillText(`🤠 ${st.down} / ${st.bandits} 소탕`, 76, 24);
}

function drawPop(g: G, st: SaloonStage, p: Pop, t: number) {
  if (p.type === "civilian") {
    // townsperson with hands up
    const hat = p.look < 0.5;
    g.fillStyle = hat ? "#fbcfe8" : "#bbf7d0";
    rr(g, -18, -4, 36, 50, 8);
    g.fill();
    g.strokeStyle = "#f8d5b5";
    g.lineWidth = 6;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(-14, 4);
    g.lineTo(-24, -24);
    g.moveTo(14, 4);
    g.lineTo(24, -24);
    g.stroke();
    circle(g, 0, -18, 13, "#f8d5b5", "#7c5a3c", 1.5);
    circle(g, -4.5, -19, 2, "#1f2937");
    circle(g, 4.5, -19, 2, "#1f2937");
    g.strokeStyle = "#1f2937";
    g.lineWidth = 1.6;
    g.beginPath();
    g.ellipse(0, -11, 2.4, 3, 0, 0, TAU);
    g.stroke();
    if (hat) {
      g.fillStyle = "#f472b6";
      g.beginPath();
      g.ellipse(0, -30, 18, 6, 0, Math.PI, TAU);
      g.fill();
    } else {
      g.fillStyle = "#fde68a";
      g.beginPath();
      g.ellipse(0, -28, 20, 5, 0, 0, TAU);
      g.fill();
      rr(g, -10, -40, 20, 12, 4);
      g.fill();
    }
    g.fillStyle = "#fff";
    g.font = "bold 10px system-ui";
    g.fillText("🙋", 0, 30);
    return;
  }
  if (p.type === "hostage") {
    // bandit peeking from behind
    const px = st.peekX(p, t);
    g.save();
    g.translate(px, -24);
    drawBanditHead(g, 0.85);
    g.restore();
    // gagged hostage in front
    g.fillStyle = "#bae6fd";
    rr(g, -17, -4, 34, 50, 8);
    g.fill();
    circle(g, 0, -16, 12, "#f8d5b5", "#7c5a3c", 1.5);
    circle(g, -4, -18, 2, "#1f2937");
    circle(g, 4, -18, 2, "#1f2937");
    g.fillStyle = "#e5e7eb";
    g.fillRect(-12, -13, 24, 5);
    g.strokeStyle = "#a16207";
    g.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.ellipse(0, 6 + i * 8, 19, 3, 0, 0, TAU);
      g.stroke();
    }
    return;
  }
  // bandit: body + gun + head
  g.fillStyle = "#3f3f46";
  rr(g, -19, -4, 38, 50, 8);
  g.fill();
  g.fillStyle = "#18181b";
  rr(g, 12, 4, 22, 8, 2);
  g.fill();
  g.save();
  g.translate(0, -18);
  drawBanditHead(g, 1);
  g.restore();
}

function drawBanditHead(g: G, s: number) {
  g.save();
  g.scale(s, s);
  circle(g, 0, 0, 13, "#e7b38b", "#7c5a3c", 1.5);
  g.fillStyle = "#dc2626";
  g.beginPath();
  g.moveTo(-13, 1);
  g.lineTo(13, 1);
  g.lineTo(0, 14);
  g.fill();
  g.fillStyle = "#111";
  g.fillRect(-7, -5, 4, 3);
  g.fillRect(3, -5, 4, 3);
  g.fillStyle = "#292524";
  g.beginPath();
  g.ellipse(0, -9, 22, 5, 0, 0, TAU);
  g.fill();
  rr(g, -11, -22, 22, 14, 5);
  g.fill();
  g.restore();
}

/* ── 🍉 fruit ──────────────────────────────────────────────────────── */

function drawFruitBody(g: G, f: Fruit, t: number) {
  const r = f.r;
  switch (f.type) {
    case "melon": {
      circle(g, 0, 0, r, "#15803d");
      g.strokeStyle = "#14532d";
      g.lineWidth = 3;
      for (let i = -2; i <= 2; i++) {
        g.beginPath();
        g.ellipse(i * 7, 0, 3, r - 2, 0, 0, TAU);
        g.stroke();
      }
      break;
    }
    case "orange":
      circle(g, 0, 0, r, "#f97316", "#c2410c", 2);
      g.fillStyle = "#16a34a";
      g.beginPath();
      g.ellipse(4, -r, 6, 3, -0.4, 0, TAU);
      g.fill();
      break;
    case "apple":
      drawApple(g, "red", r, t);
      break;
    case "kiwi":
      circle(g, 0, 0, r, "#92400e", "#78350f", 2);
      break;
    case "golden": {
      const gr = g.createRadialGradient(-6, -6, 2, 0, 0, r + 4);
      gr.addColorStop(0, "#fef9c3");
      gr.addColorStop(1, "#ca8a04");
      circle(g, 0, 0, r + 6, `rgba(250,204,21,${0.25 + 0.15 * Math.sin(t * 10)})`);
      g.fillStyle = gr;
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
      g.fill();
      break;
    }
    case "bomb": {
      circle(g, 0, 0, r, "#1f2937", "#030712", 2);
      circle(g, -6, -6, 5, "rgba(255,255,255,.25)");
      rr(g, -5, -r - 6, 10, 7, 2);
      g.fillStyle = "#6b7280";
      g.fill();
      g.strokeStyle = "#a8a29e";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(0, -r - 6);
      g.quadraticCurveTo(8, -r - 14, 4, -r - 20);
      g.stroke();
      const sp = (Math.sin(t * 40) + 1) / 2;
      circle(g, 4, -r - 21, 3 + sp * 3, sp > 0.5 ? "#fde047" : "#f97316");
      g.fillStyle = "#ef4444";
      g.font = "bold 11px system-ui";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("✕", 0, 2);
      break;
    }
  }
}

const FLESH: Record<string, string> = { melon: "#f87171", orange: "#fdba74", apple: "#fef3c7", kiwi: "#84cc16", golden: "#fef08a", bomb: "#000" };

function drawFruit(g: G, st: FruitStage) {
  const t = st.t + st.after;
  if (!backdrop(g, "fruit")) {
    g.fillStyle = vgrad(g, 0, H, [
      [0, "#1e1b4b"],
      [0.6, "#312e81"],
      [1, "#1e1b4b"],
    ]);
    g.fillRect(0, 0, W, H);
    // paper lanterns
    for (let i = 0; i < 5; i++) {
      const x = 36 + i * 72;
      const y = 50 + Math.sin(t * 1.5 + i) * 3;
      g.strokeStyle = "rgba(255,255,255,.2)";
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, y - 14);
      g.stroke();
      g.fillStyle = "rgba(251,113,133,.25)";
      circle(g, x, y, 22, "rgba(251,113,133,.12)");
      g.fillStyle = i % 2 ? "#fb7185" : "#fbbf24";
      g.beginPath();
      g.ellipse(x, y, 11, 15, 0, 0, TAU);
      g.fill();
    }
  }
  // stall counter
  g.fillStyle = "#7c2d12";
  g.fillRect(0, 520, W, H - 520);
  g.fillStyle = "#9a3412";
  g.fillRect(0, 520, W, 10);
  for (const f of st.fruits) {
    if (f.state === "fly") {
      g.save();
      g.translate(f.x, f.y);
      g.rotate((t - f.t0) * (f.vx > 0 ? 3 : -3));
      drawFruitBody(g, f, t);
      g.restore();
    } else if (f.state === "hit" && f.type !== "bomb" && f.tHit < 1.4) {
      const k = f.tHit;
      for (const side of [-1, 1]) {
        g.save();
        g.translate(f.x + side * (40 + f.vx * 0.2) * k, f.y - 80 * k + 450 * k * k);
        g.rotate(side * k * 5);
        g.beginPath();
        g.arc(0, 0, f.r, side < 0 ? Math.PI / 2 : -Math.PI / 2, side < 0 ? (Math.PI * 3) / 2 : Math.PI / 2);
        g.closePath();
        g.fillStyle = f.type === "melon" ? "#15803d" : f.type === "kiwi" ? "#92400e" : FRUIT_COLOR[f.type];
        g.fill();
        g.beginPath();
        g.arc(0, 0, f.r - 3, side < 0 ? Math.PI / 2 : -Math.PI / 2, side < 0 ? (Math.PI * 3) / 2 : Math.PI / 2);
        g.closePath();
        g.fillStyle = FLESH[f.type];
        g.fill();
        if (f.type === "melon" || f.type === "kiwi") {
          g.fillStyle = "#111";
          for (let i = 0; i < 4; i++) circle(g, side * (4 + (i % 2) * 6), -8 + i * 5, 1.5, "#111");
        }
        g.restore();
      }
    }
  }
  g.fillStyle = "rgba(0,0,0,.45)";
  rr(g, 10, 12, 112, 24, 12);
  g.fill();
  g.fillStyle = "#fff";
  g.font = "bold 13px system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(`🍉 ${st.got} / ${st.total}`, 66, 24);
}

/* ── 🛸 ufo ────────────────────────────────────────────────────────── */

function drawUfo(g: G, st: UfoStage) {
  const t = st.t + st.after;
  if (!backdrop(g, "ufo")) {
    g.fillStyle = vgrad(g, 0, H, [
      [0, "#020617"],
      [0.65, "#1e1b4b"],
      [1, "#14532d"],
    ]);
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 40; i++) {
      const x = (i * 97) % W;
      const y = (i * 53) % 330;
      g.fillStyle = `rgba(255,255,255,${0.3 + 0.3 * Math.sin(t * 2 + i)})`;
      g.fillRect(x, y, 1.6, 1.6);
    }
    circle(g, 60, 70, 20, "#fef9c3");
    circle(g, 68, 64, 18, "#020617");
    // farm
    g.fillStyle = "#14532d";
    g.fillRect(0, 470, W, H - 470);
    g.fillStyle = "#7f1d1d";
    g.beginPath();
    g.moveTo(250, 470);
    g.lineTo(250, 400);
    g.lineTo(290, 370);
    g.lineTo(330, 400);
    g.lineTo(330, 470);
    g.fill();
    g.strokeStyle = "#fef3c7";
    g.lineWidth = 2;
    g.strokeRect(278, 425, 24, 45);
    g.strokeStyle = "#a16207";
    for (let x = 0; x < 240; x += 24) {
      g.beginPath();
      g.moveTo(x, 470);
      g.lineTo(x, 448);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(0, 456);
    g.lineTo(240, 456);
    g.stroke();
  }
  // haystack under the cow once rescued
  const c = st.cow;
  if (c.state === "fall" || c.state === "safe") {
    g.fillStyle = "#facc15";
    g.beginPath();
    g.ellipse(c.x, 470, 42, 22, 0, Math.PI, TAU);
    g.fill();
  }
  const u = st.ufo;
  // tractor beam
  if (c.state === "beam" && u.state === "fly") {
    const gr = g.createLinearGradient(0, u.y, 0, 470);
    gr.addColorStop(0, "rgba(134,239,172,.55)");
    gr.addColorStop(1, "rgba(134,239,172,.05)");
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(u.x - 18, u.y + 10);
    g.lineTo(u.x + 18, u.y + 10);
    g.lineTo(c.x + 50, 475);
    g.lineTo(c.x - 50, 475);
    g.fill();
    g.strokeStyle = "rgba(187,247,208,.35)";
    for (let i = 0; i < 4; i++) {
      const k = (t * 0.8 + i / 4) % 1;
      const y = 470 - k * (470 - u.y);
      g.beginPath();
      g.ellipse(lerpN(c.x, u.x, k), y, 12 + 36 * (1 - k), 4, 0, 0, TAU);
      g.stroke();
    }
  }
  // cow
  if (c.state !== "taken" || u.tState < 0.6) {
    g.save();
    g.translate(c.x, c.y);
    g.rotate(c.rot);
    drawCow(g, c.state === "beam" ? "scared" : "ok", t);
    g.restore();
  }
  // saucer
  if (u.state !== "boom") {
    g.save();
    g.translate(u.x, u.y);
    g.rotate(u.state === "fly" ? Math.sin(t * 3) * 0.06 : -0.3);
    const flash = t - u.hitFlash < 0.12;
    // dome (the core)
    const shield = st.shielded(t);
    const dome = g.createRadialGradient(-3, -20, 2, 0, -15, 16);
    dome.addColorStop(0, flash ? "#fff" : "#cffafe");
    dome.addColorStop(1, flash ? "#fca5a5" : "#06b6d4");
    g.fillStyle = dome;
    g.beginPath();
    g.ellipse(0, -12, 17, 16, 0, Math.PI, TAU);
    g.fill();
    // alien pilot
    circle(g, 0, -16, 6, "#4ade80");
    circle(g, -2.5, -17, 1.6, "#000");
    circle(g, 2.5, -17, 1.6, "#000");
    // hull
    const hull = g.createLinearGradient(0, -12, 0, 14);
    hull.addColorStop(0, "#e2e8f0");
    hull.addColorStop(1, "#475569");
    g.fillStyle = hull;
    g.beginPath();
    g.ellipse(0, 0, 60, 15, 0, 0, TAU);
    g.fill();
    for (let i = 0; i < 7; i++) {
      const on = Math.floor(t * 6 + i) % 3 === 0;
      circle(g, -45 + i * 15, 2, 3, on ? "#fde047" : "#f97316");
    }
    if (shield) {
      g.strokeStyle = "rgba(103,232,249,.9)";
      g.lineWidth = 2.5;
      g.beginPath();
      for (let i = 0; i <= 6; i++) {
        const a = Math.PI + (i * Math.PI) / 6;
        g.lineTo(Math.cos(a) * 24, -12 + Math.sin(a) * 23);
      }
      g.stroke();
      g.fillStyle = "rgba(103,232,249,.25)";
      g.fill();
    }
    g.restore();
    // HP pips
    for (let i = 0; i < u.maxHp; i++) {
      rr(g, u.x - u.maxHp * 6 + i * 12, u.y - 48, 10, 5, 2);
      g.fillStyle = i < u.hp ? "#22d3ee" : "rgba(255,255,255,.2)";
      g.fill();
    }
  } else if (u.tState < 2) {
    // smoke column where it blew up
    for (let i = 0; i < 6; i++) circle(g, u.x + Math.sin(i * 2 + t) * 14, u.y - i * 14 - u.tState * 30, 10 + i * 3, `rgba(100,116,139,${0.35 * (1 - u.tState / 2)})`);
  }
  g.fillStyle = "rgba(0,0,0,.45)";
  rr(g, 10, 12, 150, 24, 12);
  g.fill();
  g.fillStyle = "#fff";
  g.font = "bold 13px system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  const lift = Math.round(st.cowLift() * 100);
  g.fillText(c.state === "beam" ? `🐄 납치 ${lift}%` : c.state === "taken" ? "🐄 납치됨" : "🐄 무사!", 85, 24);
  if (c.state === "beam" && lift > 70) bubble(g, c.x, c.y - 26, "음메에!!");
}

const lerpN = (a: number, b: number, k: number) => a + (b - a) * k;

function drawCow(g: G, mood: "scared" | "ok", t: number) {
  rr(g, -22, -12, 44, 24, 10);
  g.fillStyle = "#fff";
  g.fill();
  g.fillStyle = "#111";
  g.beginPath();
  g.ellipse(-8, -4, 7, 5, 0.4, 0, TAU);
  g.ellipse(9, 4, 6, 4, -0.3, 0, TAU);
  g.fill();
  g.strokeStyle = "#fff";
  g.lineWidth = 5;
  g.lineCap = "round";
  const kick = mood === "scared" ? Math.sin(t * 14) * 5 : 0;
  g.beginPath();
  g.moveTo(-14, 10);
  g.lineTo(-14 + kick, 22);
  g.moveTo(14, 10);
  g.lineTo(14 - kick, 22);
  g.stroke();
  circle(g, 24, -8, 10, "#fff", "#d4d4d4", 1);
  rr(g, 26, -6, 12, 9, 4);
  g.fillStyle = "#fda4af";
  g.fill();
  circle(g, 22, -11, 1.8, "#111");
  g.strokeStyle = "#a8a29e";
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(18, -16);
  g.lineTo(15, -22);
  g.moveTo(26, -17);
  g.lineTo(28, -23);
  g.stroke();
}

/* ── bottom-centre gun for "aim" stages ───────────────────────────── */

export function drawAimGun(g: G, aimX: number, aimY: number, recoil: number) {
  const px = MUZZLE.x;
  const py = H + 30;
  const ang = Math.atan2(aimY - py, aimX - px) + Math.PI / 2;
  g.save();
  g.translate(px, py + recoil * 18);
  g.rotate(Math.max(-0.7, Math.min(0.7, ang)) - recoil * 0.12);
  // forearms in a dark jacket, lit from above
  for (const sx of [-1, 1]) {
    const sleeve = g.createLinearGradient(sx * 70, 40, sx * 14, -55);
    sleeve.addColorStop(0, "#020617");
    sleeve.addColorStop(0.7, "#1e293b");
    sleeve.addColorStop(1, "#334155");
    g.fillStyle = sleeve;
    g.beginPath();
    g.moveTo(sx * -74, 44);
    g.lineTo(sx * -26, -58);
    g.lineTo(sx * -4, -48);
    g.lineTo(sx * -30, 54);
    g.closePath();
    g.fill();
    // cuff
    g.strokeStyle = "#475569";
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(sx * -27, -54);
    g.lineTo(sx * -6, -45);
    g.stroke();
  }
  // gloves cupping the grip
  g.shadowColor = "rgba(0,0,0,.55)";
  g.shadowBlur = 10;
  rr(g, -27, -94, 54, 46, 15);
  g.fillStyle = vgrad(g, -94, -48, [
    [0, "#3f3f46"],
    [1, "#111114"],
  ]);
  g.fill();
  g.shadowColor = "transparent";
  // knuckles + thumbs
  g.strokeStyle = "rgba(255,255,255,.12)";
  g.lineWidth = 1.4;
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.arc(-15 + i * 10, -62, 5, Math.PI * 1.1, Math.PI * 1.9);
    g.stroke();
  }
  g.fillStyle = "#27272a";
  rr(g, -31, -72, 22, 28, 9);
  g.fill();
  rr(g, 9, -72, 22, 28, 9);
  g.fill();
  rr(g, -16, -100, 13, 20, 6);
  g.fillStyle = "#3f3f46";
  g.fill();
  // frame + beavertail between the hands
  g.fillStyle = "#18181b";
  rr(g, -10, -104, 20, 20, 4);
  g.fill();
  // slide seen from behind — steel with a bright top edge
  const sl = g.createLinearGradient(-13, 0, 13, 0);
  sl.addColorStop(0, "#18181b");
  sl.addColorStop(0.3, "#71717a");
  sl.addColorStop(0.5, "#d4d4d8");
  sl.addColorStop(0.7, "#71717a");
  sl.addColorStop(1, "#18181b");
  g.fillStyle = sl;
  rr(g, -13, -134, 26, 34, 4);
  g.fill();
  g.strokeStyle = "#09090b";
  g.lineWidth = 1;
  g.stroke();
  // rear serrations
  g.strokeStyle = "rgba(0,0,0,.45)";
  g.lineWidth = 1;
  for (let y = -110; y < -102; y += 2.4) {
    g.beginPath();
    g.moveTo(-12, y);
    g.lineTo(12, y);
    g.stroke();
  }
  // hammer
  g.fillStyle = "#27272a";
  rr(g, -4, -104, 8, 8, 2);
  g.fill();
  // rear sight with two glowing dots, front post (green dot) in the notch
  g.fillStyle = "#09090b";
  rr(g, -14, -142, 28, 9, 2);
  g.fill();
  g.fillStyle = "#3f3f46";
  g.fillRect(-3.5, -142, 7, 6);
  g.fillStyle = "#09090b";
  g.fillRect(-2, -150, 4, 10);
  circle(g, -8.5, -138, 1.9, "#fef9c3");
  circle(g, 8.5, -138, 1.9, "#fef9c3");
  circle(g, 0, -146, 1.8, "#4ade80");
  g.restore();
}

/** Where the aim-gun's muzzle currently is (for tracers / flashes). */
export function aimMuzzle(aimX: number, aimY: number) {
  const px = MUZZLE.x;
  const py = H + 30;
  const ang = Math.max(-0.7, Math.min(0.7, Math.atan2(aimY - py, aimX - px) + Math.PI / 2));
  return { x: px + Math.sin(ang) * 168, y: py - Math.cos(ang) * 168, ang };
}
