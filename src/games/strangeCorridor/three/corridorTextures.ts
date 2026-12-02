import * as THREE from "three";
import { FONTS } from "@/games/shared/three/tableKit";
import type { CorridorTheme } from "../engine";

/**
 * 이상한 복도 — procedural surface textures for the four buildings (rulebook §7).
 * Everything is painted once on a canvas and cached (no image downloads): carpet tiles,
 * sheet vinyl, terrazzo, hotel carpet, painted plaster, damask wallpaper, acoustic
 * ceiling tiles, wood veneer, the night city behind the end window, print-like paintings,
 * paper posters and analogue clock faces. Surfaces reuse the colour map as a bump map —
 * grout and seams are darker, so they read as recessed under the hall lights.
 */

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number, rnd: () => number) => void;

const cache = new Map<string, THREE.CanvasTexture>();

/** Small deterministic PRNG so every client paints the same grain. */
function prng(seed: number) {
  let a = seed | 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h | 0;
}

export function canvasTex(key: string, w: number, h: number, draw: Draw, opts: { repeat?: [number, number]; srgb?: boolean } = {}): THREE.CanvasTexture {
  const k = `${key}|${opts.repeat?.join("x") ?? ""}`;
  let t = cache.get(k);
  if (t) return t;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!, w, h, prng(hash(key)));
  t = new THREE.CanvasTexture(c);
  t.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (opts.repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  cache.set(k, t);
  return t;
}

/** Per-pixel grain (±amt) — the difference between "flat colour" and "a real surface". */
function grain(ctx: CanvasRenderingContext2D, w: number, h: number, amt: number, rnd: () => number) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * amt;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

/** Large soft blotches (wear, uneven paint, sun-fade). */
function mottle(ctx: CanvasRenderingContext2D, w: number, h: number, n: number, color: string, alpha: number, rnd: () => number) {
  for (let i = 0; i < n; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const r = (0.08 + rnd() * 0.25) * w;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.globalAlpha = alpha * (0.4 + rnd() * 0.6);
    ctx.fillStyle = g;
    // wrap so the tile repeats without a visible edge
    for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) ctx.fillRect(x - r + ox, y - r + oy, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
}

/* ── floors ─────────────────────────────────────────────────────────── */

/** One canvas = 1 m × 1 m. */
export const FLOOR_TILE_M: Record<CorridorTheme, number> = { office: 1, hospital: 2, school: 1.2, hotel: 1.6 };

export function floorTexture(theme: CorridorTheme, repeat: [number, number]) {
  return canvasTex(`floor:${theme}`, 512, 512, FLOOR_DRAW[theme], { repeat });
}

const FLOOR_DRAW: Record<CorridorTheme, Draw> = {
  // 50 cm carpet tiles laid quarter-turn: alternating fibre direction, dark seams
  office: (ctx, w, h, rnd) => {
    const t = w / 2;
    for (let ty = 0; ty < 2; ty++)
      for (let tx = 0; tx < 2; tx++) {
        const v = 92 + Math.floor(rnd() * 10);
        ctx.fillStyle = `rgb(${v - 18},${v - 10},${v})`;
        ctx.fillRect(tx * t, ty * t, t, t);
        const horiz = (tx + ty) % 2 === 0;
        for (let i = 0; i < 900; i++) {
          const x = tx * t + rnd() * t;
          const y = ty * t + rnd() * t;
          const l = 2 + rnd() * 5;
          const c = 60 + rnd() * 70;
          ctx.strokeStyle = `rgba(${c - 12},${c - 6},${c + 6},0.55)`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(horiz ? x + l : x, horiz ? y : y + l);
          ctx.stroke();
        }
      }
    grain(ctx, w, h, 26, rnd);
    ctx.strokeStyle = "rgba(20,22,30,0.55)";
    ctx.lineWidth = 2;
    for (let i = 0; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(i * t, 0);
      ctx.lineTo(i * t, h);
      ctx.moveTo(0, i * t);
      ctx.lineTo(w, i * t);
      ctx.stroke();
    }
  },
  // pale sheet vinyl: soft mottling, multi-coloured speckle chips, a welded seam
  hospital: (ctx, w, h, rnd) => {
    ctx.fillStyle = "#cfdcd4";
    ctx.fillRect(0, 0, w, h);
    mottle(ctx, w, h, 14, "rgba(150,175,165,1)", 0.35, rnd);
    mottle(ctx, w, h, 8, "rgba(240,248,244,1)", 0.4, rnd);
    const chips = ["#8fa59a", "#e9f1ec", "#6f8a7e", "#b5c7bd", "#a3b3c2"];
    for (let i = 0; i < 2600; i++) {
      ctx.fillStyle = chips[Math.floor(rnd() * chips.length)];
      const s = 0.6 + rnd() * 1.8;
      ctx.fillRect(rnd() * w, rnd() * h, s, s * (0.5 + rnd()));
    }
    grain(ctx, w, h, 10, rnd);
    ctx.fillStyle = "rgba(90,110,100,0.5)";
    ctx.fillRect(0, 0, 2, h);
    // scuffs from trolley wheels
    ctx.strokeStyle = "rgba(60,70,66,0.13)";
    for (let i = 0; i < 10; i++) {
      ctx.lineWidth = 1 + rnd() * 2;
      ctx.beginPath();
      const x = rnd() * w;
      const y = rnd() * h;
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + (rnd() - 0.5) * 60, y + 30, x + (rnd() - 0.5) * 40, y + 40 + rnd() * 80);
      ctx.stroke();
    }
  },
  // 인조석 terrazzo with brass divider strips
  school: (ctx, w, h, rnd) => {
    ctx.fillStyle = "#8d8a84";
    ctx.fillRect(0, 0, w, h);
    mottle(ctx, w, h, 10, "rgba(120,116,108,1)", 0.5, rnd);
    const chips = ["#d8d3c8", "#5b5853", "#efe9dc", "#a49c8e", "#3d3b38", "#c2b39a", "#7d6f61"];
    for (let i = 0; i < 1500; i++) {
      ctx.fillStyle = chips[Math.floor(rnd() * chips.length)];
      const x = rnd() * w;
      const y = rnd() * h;
      const s = 1.5 + rnd() * rnd() * 9;
      ctx.beginPath();
      const k = 3 + Math.floor(rnd() * 3);
      for (let j = 0; j < k; j++) {
        const a = (j / k) * Math.PI * 2 + rnd();
        const r = s * (0.6 + rnd() * 0.5);
        if (j === 0) ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
        else ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
      ctx.fill();
    }
    grain(ctx, w, h, 14, rnd);
    ctx.fillStyle = "#b08a45";
    ctx.fillRect(0, 0, 3, h);
    ctx.fillRect(0, 0, w, 3);
  },
  // deep navy hotel carpet with a burgundy / gold lattice
  hotel: (ctx, w, h, rnd) => {
    ctx.fillStyle = "#1f2540";
    ctx.fillRect(0, 0, w, h);
    const cell = w / 4;
    for (let gy = 0; gy < 4; gy++)
      for (let gx = 0; gx < 4; gx++) {
        const cx = gx * cell + cell / 2;
        const cy = gy * cell + cell / 2;
        ctx.fillStyle = "#5b1f2b";
        ctx.beginPath();
        ctx.moveTo(cx, cy - cell * 0.42);
        ctx.lineTo(cx + cell * 0.42, cy);
        ctx.lineTo(cx, cy + cell * 0.42);
        ctx.lineTo(cx - cell * 0.42, cy);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#b8924a";
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = "#c9a35a";
        ctx.beginPath();
        ctx.arc(cx, cy, cell * 0.08, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(184,146,74,0.5)";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(gx * cell + 4, gy * cell + 4, cell - 8, cell - 8);
      }
    for (let i = 0; i < 6000; i++) {
      const c = rnd() < 0.5 ? "rgba(0,0,0,0.25)" : "rgba(255,255,255,0.06)";
      ctx.fillStyle = c;
      ctx.fillRect(rnd() * w, rnd() * h, 1, 1 + rnd() * 2);
    }
    grain(ctx, w, h, 22, rnd);
  },
};

/* ── walls ──────────────────────────────────────────────────────────── */

export const WALL_TILE_M = 2;

const WALL_BASE: Record<CorridorTheme, string> = { office: "#e4e1da", hospital: "#dfece6", school: "#e9e3cf", hotel: "#c8b48e" };

/** Painted plaster (or the hotel's damask paper). One canvas = 2 m × 2 m. */
export function wallTexture(theme: CorridorTheme, repeat: [number, number]) {
  return canvasTex(`wall:${theme}`, 512, 512, (ctx, w, h, rnd) => {
    ctx.fillStyle = WALL_BASE[theme];
    ctx.fillRect(0, 0, w, h);
    if (theme === "hotel") {
      // vertical damask stripes
      for (let x = 0; x < w; x += 64) {
        ctx.fillStyle = "rgba(120,92,52,0.18)";
        ctx.fillRect(x, 0, 30, h);
        for (let y = 16; y < h; y += 64) {
          ctx.fillStyle = "rgba(255,240,205,0.22)";
          ctx.beginPath();
          ctx.ellipse(x + 47, y, 9, 15, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(x + 47, y + 32, 4, 6, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    mottle(ctx, w, h, 16, "rgba(0,0,0,1)", 0.05, rnd);
    mottle(ctx, w, h, 10, "rgba(255,255,255,1)", 0.06, rnd);
    grain(ctx, w, h, 9, rnd);
    // a few scuffs near hip height
    ctx.strokeStyle = "rgba(60,50,40,0.08)";
    for (let i = 0; i < 6; i++) {
      ctx.lineWidth = 1 + rnd() * 3;
      const y = h * (0.62 + rnd() * 0.25);
      const x = rnd() * w;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 20 + rnd() * 50, y + (rnd() - 0.5) * 6);
      ctx.stroke();
    }
  }, { repeat });
}

/** Lower-wall finish: hospital PVC guard / school & hotel wood wainscot. One canvas = 1 m wide. */
export function wainscotTexture(theme: CorridorTheme, repeat: [number, number]) {
  return canvasTex(`wains:${theme}`, 256, 256, (ctx, w, h, rnd) => {
    if (theme === "hospital") {
      ctx.fillStyle = "#9fc2b4";
      ctx.fillRect(0, 0, w, h);
      grain(ctx, w, h, 8, rnd);
      return;
    }
    const base = theme === "school" ? [128, 86, 52] : [74, 48, 32];
    ctx.fillStyle = `rgb(${base.join(",")})`;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      const y = rnd() * h;
      ctx.strokeStyle = `rgba(${rnd() < 0.5 ? "30,18,10" : "200,150,100"},${0.08 + rnd() * 0.12})`;
      ctx.lineWidth = 0.5 + rnd() * 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(w * 0.3, y + (rnd() - 0.5) * 8, w * 0.7, y + (rnd() - 0.5) * 8, w, y);
      ctx.stroke();
    }
    // raised panel outline
    ctx.strokeStyle = "rgba(20,12,6,0.45)";
    ctx.lineWidth = 4;
    ctx.strokeRect(18, 22, w - 36, h - 44);
    ctx.strokeStyle = "rgba(255,220,170,0.18)";
    ctx.lineWidth = 2;
    ctx.strokeRect(22, 26, w - 44, h - 52);
    ctx.fillStyle = "rgba(20,12,6,0.55)";
    ctx.fillRect(0, 0, 3, h);
    grain(ctx, w, h, 12, rnd);
  }, { repeat });
}

/* ── ceiling ────────────────────────────────────────────────────────── */

/** 600 mm acoustic tiles in a T-bar grid (one canvas = 2×2 tiles = 1.2 m), or plain plaster. */
export function ceilingTexture(theme: CorridorTheme, repeat: [number, number]) {
  return canvasTex(`ceil:${theme}`, 512, 512, (ctx, w, h, rnd) => {
    ctx.fillStyle = theme === "hotel" ? "#ece6da" : "#e6e4de";
    ctx.fillRect(0, 0, w, h);
    if (theme === "hotel") {
      mottle(ctx, w, h, 10, "rgba(0,0,0,1)", 0.04, rnd);
      grain(ctx, w, h, 6, rnd);
      return;
    }
    // fissured mineral fibre
    for (let i = 0; i < 1800; i++) {
      ctx.fillStyle = `rgba(110,105,96,${0.15 + rnd() * 0.35})`;
      const l = 1 + rnd() * 4;
      ctx.fillRect(rnd() * w, rnd() * h, l, 1 + rnd());
    }
    grain(ctx, w, h, 12, rnd);
    const t = w / 2;
    for (let i = 0; i <= 2; i++) {
      ctx.fillStyle = "#f4f3ef";
      ctx.fillRect(i * t - 5, 0, 10, h);
      ctx.fillRect(0, i * t - 5, w, 10);
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      ctx.fillRect(i * t + 5, 0, 2, h);
      ctx.fillRect(0, i * t + 5, w, 2);
    }
  }, { repeat });
}

/* ── wood ───────────────────────────────────────────────────────────── */

/** Neutral vertical wood grain — tinted per door by the material colour. */
export function woodTexture() {
  return canvasTex("wood", 256, 512, (ctx, w, h, rnd) => {
    ctx.fillStyle = "#d8d2c8";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 140; i++) {
      const x = rnd() * w;
      ctx.strokeStyle = `rgba(${rnd() < 0.6 ? "60,40,25" : "255,245,230"},${0.05 + rnd() * 0.16})`;
      ctx.lineWidth = 0.5 + rnd() * 2.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      let cx = x;
      for (let y = 0; y <= h; y += 32) {
        cx += (rnd() - 0.5) * 4;
        ctx.lineTo(cx, y);
      }
      ctx.stroke();
    }
    // a couple of cathedral arches
    for (let k = 0; k < 3; k++) {
      const cx = 40 + rnd() * (w - 80);
      const cy = rnd() * h;
      for (let r = 6; r < 60; r += 5) {
        ctx.strokeStyle = `rgba(70,45,25,${0.05 + rnd() * 0.08})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(cx, cy, r * 0.5, r * 2.2, 0, Math.PI, Math.PI * 2);
        ctx.stroke();
      }
    }
    grain(ctx, w, h, 10, rnd);
  });
}

/** Brushed stainless (elevator doors, kick plates). */
export function brushedTexture() {
  return canvasTex("brushed", 256, 256, (ctx, w, h, rnd) => {
    ctx.fillStyle = "#b8bcc0";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 700; i++) {
      ctx.strokeStyle = `rgba(${rnd() < 0.5 ? "255,255,255" : "40,44,48"},${rnd() * 0.12})`;
      ctx.lineWidth = 0.6;
      const x = rnd() * w;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + (rnd() - 0.5) * 3, h);
      ctx.stroke();
    }
  });
}

/* ── pictures, posters, clocks, signs ───────────────────────────────── */

const SCENE_SKY: Record<string, [string, string, string]> = {
  "🌄": ["#f3b36b", "#d9734a", "#4b3a5a"],
  "🌊": ["#9cc7e3", "#4d86b5", "#1d3f63"],
  "🌻": ["#b7d4e8", "#e8d48a", "#55752f"],
  "⛵": ["#c6dcea", "#86b2cf", "#2d5a7b"],
  "🏔️": ["#cfe0ee", "#8ea9c4", "#3f5469"],
  "🐟": ["#7fc0c9", "#2e7d8c", "#103d48"],
  "🌳": ["#cfe4c4", "#86ae74", "#3c5a2d"],
  "🏠": ["#f0dcb4", "#c9a173", "#5d4632"],
};

/** A framed print: soft painted backdrop + the motif, then canvas weave + varnish sheen. */
export function paintingTexture(icon: string) {
  return canvasTex(`paint:${icon}`, 384, 288, (ctx, w, h, rnd) => {
    const sky = SCENE_SKY[icon] ?? ["#3a2a2a", "#1c1214", "#000000"];
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, sky[0]);
    g.addColorStop(0.6, sky[1]);
    g.addColorStop(1, sky[2]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // loose brush strokes
    for (let i = 0; i < 260; i++) {
      const y = rnd() * h;
      ctx.strokeStyle = `rgba(${rnd() < 0.5 ? "255,255,255" : "0,0,0"},${0.03 + rnd() * 0.07})`;
      ctx.lineWidth = 3 + rnd() * 9;
      ctx.lineCap = "round";
      ctx.beginPath();
      const x = rnd() * w;
      ctx.moveTo(x, y);
      ctx.lineTo(x + 12 + rnd() * 40, y + (rnd() - 0.5) * 8);
      ctx.stroke();
    }
    // horizon hills
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 24) ctx.lineTo(x, h * 0.72 + Math.sin(x * 0.02 + rnd()) * 14);
    ctx.lineTo(w, h);
    ctx.fill();
    ctx.save();
    ctx.filter = "saturate(0.75) contrast(1.05)";
    ctx.font = `${h * 0.58}px ${FONTS.emoji}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(icon, w / 2, h * 0.52);
    ctx.restore();
    // canvas weave
    ctx.fillStyle = "rgba(0,0,0,0.05)";
    for (let x = 0; x < w; x += 3) ctx.fillRect(x, 0, 1, h);
    for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
    grain(ctx, w, h, 14, rnd);
    const v = ctx.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, w * 0.7);
    v.addColorStop(0, "rgba(0,0,0,0)");
    v.addColorStop(1, "rgba(0,0,0,0.35)");
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, w, h);
  });
}

/** A printed notice on slightly yellowed paper, with tape on the corners. */
export function posterTexture(icon: string, label: string) {
  return canvasTex(`poster:${icon}:${label}`, 256, 352, (ctx, w, h, rnd) => {
    ctx.fillStyle = "#f7f4ec";
    ctx.fillRect(0, 0, w, h);
    mottle(ctx, w, h, 5, "rgba(200,180,120,1)", 0.12, rnd);
    const band = ["#1d4ed8", "#b91c1c", "#047857", "#7c3aed", "#c2410c"][Math.abs(hash(label)) % 5];
    ctx.fillStyle = band;
    ctx.fillRect(14, 14, w - 28, 54);
    ctx.fillStyle = "#fff";
    ctx.font = `800 26px ${FONTS.text}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("안 내", w / 2, 42);
    ctx.font = `${120}px ${FONTS.emoji}`;
    ctx.fillText(icon, w / 2, 160);
    ctx.fillStyle = "#1c1917";
    ctx.font = `800 36px ${FONTS.text}`;
    if (label) ctx.fillText(label, w / 2, 268, w - 24);
    ctx.fillStyle = "#78716c";
    ctx.font = `500 13px ${FONTS.text}`;
    ctx.fillText("관리사무소", w / 2, 318);
    grain(ctx, w, h, 10, rnd);
    ctx.fillStyle = "rgba(240,235,200,0.55)";
    for (const [x, y, a] of [[6, 6, -0.5], [w - 6, 6, 0.5], [6, h - 6, 0.5], [w - 6, h - 6, -0.5]] as const) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a);
      ctx.fillRect(-18, -7, 36, 14);
      ctx.restore();
    }
  });
}

const CLOCK_TIME: Record<string, [number, number]> = { "🕒": [3, 0], "🕘": [9, 0], "🕛": [12, 0], "🕞": [3, 30] };

/** Classic school/office wall clock face; the hands follow the emoji's time. */
export function clockTexture(icon: string) {
  return canvasTex(`clock:${icon}`, 256, 256, (ctx, w) => {
    const c = w / 2;
    ctx.fillStyle = "#fbfaf6";
    ctx.beginPath();
    ctx.arc(c, c, c - 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#111";
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const big = i % 5 === 0;
      ctx.lineWidth = big ? 6 : 2;
      const r0 = c - (big ? 26 : 16);
      ctx.beginPath();
      ctx.moveTo(c + Math.sin(a) * r0, c - Math.cos(a) * r0);
      ctx.lineTo(c + Math.sin(a) * (c - 8), c - Math.cos(a) * (c - 8));
      ctx.stroke();
    }
    ctx.fillStyle = "#111";
    ctx.font = `700 26px ${FONTS.text}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let n = 1; n <= 12; n++) {
      const a = (n / 12) * Math.PI * 2;
      ctx.fillText(String(n), c + Math.sin(a) * (c - 46), c - Math.cos(a) * (c - 46) + 1);
    }
    const t = CLOCK_TIME[icon];
    const hand = (a: number, len: number, wd: number, col: string) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = wd;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(c - Math.sin(a) * 14, c + Math.cos(a) * 14);
      ctx.lineTo(c + Math.sin(a) * len, c - Math.cos(a) * len);
      ctx.stroke();
    };
    if (t) {
      hand(((t[0] % 12) / 12 + t[1] / 720) * Math.PI * 2, c * 0.5, 9, "#111");
      hand((t[1] / 60) * Math.PI * 2, c * 0.75, 6, "#111");
      hand(0.9, c * 0.8, 2, "#c81e1e");
    } else {
      ctx.font = `${c}px ${FONTS.emoji}`;
      ctx.fillText(icon, c, c);
    }
    ctx.fillStyle = "#111";
    ctx.beginPath();
    ctx.arc(c, c, 8, 0, Math.PI * 2);
    ctx.fill();
  });
}

/** Green pictogram exit sign; red when altered. */
export function exitSignTexture(label: string, bg: string) {
  return canvasTex(`exit:${label}:${bg}`, 512, 180, (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    // running figure toward a doorway
    ctx.fillStyle = "#fff";
    ctx.fillRect(40, 30, 92, 120);
    ctx.fillStyle = bg;
    ctx.fillRect(52, 42, 68, 108);
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "#fff";
    ctx.lineCap = "round";
    ctx.lineWidth = 15;
    const fx = 175;
    ctx.beginPath();
    ctx.arc(fx + 22, 44, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(fx + 14, 66);
    ctx.lineTo(fx - 2, 108);
    ctx.moveTo(fx - 2, 108);
    ctx.lineTo(fx + 24, 128);
    ctx.lineTo(fx + 18, 152);
    ctx.moveTo(fx - 2, 108);
    ctx.lineTo(fx - 20, 132);
    ctx.lineTo(fx - 44, 136);
    ctx.moveTo(fx + 10, 74);
    ctx.lineTo(fx - 22, 80);
    ctx.lineTo(fx - 36, 98);
    ctx.moveTo(fx + 12, 76);
    ctx.lineTo(fx + 34, 92);
    ctx.lineTo(fx + 52, 82);
    ctx.stroke();
    ctx.font = `900 64px ${FONTS.text}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 360, h / 2 + 4, 250);
  });
}

/** The night outside the end window: sky, moon, a skyline with lit office windows. */
export function nightCityTexture() {
  return canvasTex("night-city", 512, 384, (ctx, w, h, rnd) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#050a18");
    g.addColorStop(0.65, "#1b2440");
    g.addColorStop(1, "#3a2c3a");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      ctx.fillStyle = `rgba(255,255,255,${rnd() * 0.7})`;
      ctx.fillRect(rnd() * w, rnd() * h * 0.5, 1.2, 1.2);
    }
    const mg = ctx.createRadialGradient(w * 0.78, h * 0.2, 4, w * 0.78, h * 0.2, 60);
    mg.addColorStop(0, "rgba(255,250,225,1)");
    mg.addColorStop(0.3, "rgba(255,245,210,0.9)");
    mg.addColorStop(0.32, "rgba(200,200,255,0.25)");
    mg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = mg;
    ctx.fillRect(0, 0, w, h);
    let x = -10;
    while (x < w) {
      const bw = 30 + rnd() * 60;
      const bh = h * (0.25 + rnd() * 0.45);
      ctx.fillStyle = `rgb(${10 + rnd() * 12},${12 + rnd() * 12},${22 + rnd() * 14})`;
      ctx.fillRect(x, h - bh, bw, bh);
      for (let wy = h - bh + 8; wy < h - 6; wy += 11)
        for (let wx = x + 5; wx < x + bw - 6; wx += 9) {
          if (rnd() < 0.32) {
            ctx.fillStyle = rnd() < 0.7 ? "rgba(255,214,140,0.9)" : "rgba(190,220,255,0.85)";
            ctx.fillRect(wx, wy, 4, 5);
          }
        }
      x += bw + rnd() * 6;
    }
  });
}

/** Vending machine product window: rows of cans and bottles with price tags. */
export function vendingTexture() {
  return canvasTex("vending-rows", 256, 384, (ctx, w, h, rnd) => {
    ctx.fillStyle = "#e9f4fb";
    ctx.fillRect(0, 0, w, h);
    const cols = ["#dc2626", "#2563eb", "#16a34a", "#f59e0b", "#7c3aed", "#0ea5e9", "#f97316", "#111827"];
    for (let row = 0; row < 5; row++) {
      const y = 16 + row * 72;
      ctx.fillStyle = "#94a3b8";
      ctx.fillRect(0, y + 52, w, 5);
      for (let c = 0; c < 6; c++) {
        const x = 12 + c * 40;
        const col = cols[Math.floor(rnd() * cols.length)];
        const bottle = rnd() < 0.4;
        const lg = ctx.createLinearGradient(x, 0, x + 26, 0);
        lg.addColorStop(0, col);
        lg.addColorStop(0.35, "#ffffff");
        lg.addColorStop(0.5, col);
        lg.addColorStop(1, "#000000");
        ctx.fillStyle = lg;
        if (bottle) {
          ctx.fillRect(x + 4, y + 4, 18, 48);
          ctx.fillRect(x + 9, y - 4, 8, 10);
        } else ctx.fillRect(x + 1, y + 14, 24, 38);
        ctx.fillStyle = "#111";
        ctx.font = `700 9px ${FONTS.text}`;
        ctx.fillText(`${(8 + Math.floor(rnd() * 12)) * 100}`, x + 2, y + 67);
      }
    }
    const v = ctx.createLinearGradient(0, 0, w, 0);
    v.addColorStop(0, "rgba(255,255,255,0.35)");
    v.addColorStop(0.3, "rgba(255,255,255,0)");
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, w, h);
  });
}

/** Turn an emoji into a flat stain of one colour (blood handprint, muddy footprints). */
export function stainTexture(icon: string, color: string) {
  return canvasTex(`stain:${icon}:${color}`, 256, 256, (ctx, w, h, rnd) => {
    ctx.font = `${w * 0.8}px ${FONTS.emoji}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(icon, w / 2, h / 2);
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "destination-out";
    for (let i = 0; i < 400; i++) {
      ctx.fillStyle = `rgba(0,0,0,${rnd() * 0.5})`;
      ctx.beginPath();
      ctx.arc(rnd() * w, rnd() * h, 1 + rnd() * 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";
  });
}

/** Door / room number plate. */
export function plateTexture(text: string, style: "metal" | "brass" | "school" | "white") {
  return canvasTex(`plate:${text}:${style}`, 256, 96, (ctx, w, h) => {
    const bg = style === "brass" ? ["#e7c36b", "#9a7428"] : style === "metal" ? ["#e5e7eb", "#9ca3af"] : style === "school" ? ["#f8fafc", "#e2e8f0"] : ["#ffffff", "#e5e7eb"];
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, bg[0]);
    g.addColorStop(1, bg[1]);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(2, 2, w - 4, h - 4, 10);
    ctx.fill();
    ctx.strokeStyle = style === "brass" ? "#6b4f1d" : "#64748b";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = style === "brass" ? "#2b1d08" : "#111827";
    ctx.font = `800 ${style === "school" ? 52 : 58}px ${FONTS.text}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(style === "school" ? `${text} 교실` : text, w / 2, h / 2 + 3, w - 20);
  });
}

/** "N층" / building sign by the elevator. */
export function floorSignTexture(text: string, sub: string) {
  return canvasTex(`floor-sign:${text}:${sub}`, 384, 192, (ctx, w, h) => {
    ctx.fillStyle = "#1f2937";
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, 14);
    ctx.fill();
    ctx.fillStyle = "#f9fafb";
    ctx.font = `900 92px ${FONTS.text}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, w / 2, h * 0.42);
    ctx.fillStyle = "#9ca3af";
    ctx.font = `600 28px ${FONTS.text}`;
    ctx.fillText(sub, w / 2, h * 0.8, w - 20);
  });
}

/** Louvred diffuser of a recessed troffer. */
export function louverTexture() {
  return canvasTex("louver", 256, 64, (ctx, w, h) => {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "rgba(150,160,170,0.55)";
    for (let x = 0; x < w; x += 16) ctx.fillRect(x, 0, 3, h);
    ctx.fillRect(0, h / 2 - 2, w, 4);
  });
}
