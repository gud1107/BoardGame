import * as THREE from "three";
import type { Look, Sign } from "../engine";

/**
 * How each passenger is dressed on a photo-real Rocketbox body (public/models/vrm/rb-*.vrm, MIT).
 *
 * A person is one of the six bodies with its clothes re-dyed from `look`. A monster shows its
 * true form from the far end of the hall — the face and skin are re-painted on a copy of the
 * model's own photo textures (black eyes, a grin to the ears, ash-grey skin with veins, a blank
 * egg face…), the clothes re-dyed (white burial dress, black mourning robe, red coat…), and the
 * figure gets props (long hair over the face, a gat, fox ears and nine tails) and its own way of
 * moving (gliding, shambling, crawling, walking backwards…).
 *
 * Texture layout (all six bodies share it, 1024² units): the head texture is the face unwrapped
 * flat — eyes at (440, 292) / (582, 292), mouth (512, 410), ears (258 / 768, 375); the eyeball
 * (both eyes share it) is the iris at (270, 950). The body texture holds the clothes and both hands.
 */

export type RbModel = "rb-track" | "rb-stripe" | "rb-suit-m" | "rb-denim" | "rb-suit-f" | "rb-leather";
export const RB_MODELS: readonly RbModel[] = ["rb-track", "rb-stripe", "rb-suit-m", "rb-denim", "rb-suit-f", "rb-leather"];
/** blonde hair reads as skin to the recolouring below — never a body for skin-changing forms */
const SKIN_SAFE: readonly RbModel[] = ["rb-track", "rb-stripe", "rb-suit-m", "rb-denim", "rb-suit-f"];

export type Motion =
  | "walk" // a person
  | "glide" // floats, no steps (처녀귀신, 유령, 저승사자)
  | "shamble" // arms out, dragging (좀비)
  | "backward" // body turned away, head turned round, walking backwards (역족귀)
  | "crawl" // hunched low, fast (장산범)
  | "stutter" // frozen, jumps forward when the lights blink (마네킹)
  | "glitch" // skips ahead in jerks (거울 귀신, 도플갱어, 그림자)
  | "limp" // broken neck, lurching (옥상의 원혼)
  | "stalk"; // slow heavy steps (팔척귀신, 흉내쟁이)

export type Hair = "none" | "long-black" | "veil-black" | "long-white" | "wet-black";
export type Prop = "gat" | "mask" | "fox" | "hat" | "eyesGlow" | "umbrella" | "badge" | "egg" | "sack";

export interface FormSpec {
  model: RbModel;
  /** head-bone height in metres (≈ chin), a person ~1.45 */
  headY: number;
  motion: Motion;
  hair: Hair;
  props: Prop[];
  /** how the head sits (radians): neck tilt for 꺾인 목 */
  tilt: number;
  /** hover above the floor (m) */
  hover: number;
  /** hangs upside down from the ceiling (🕳 the hidden one) */
  invert: boolean;
  /** see-through (1 = solid) */
  opacity: number;
  /** legs fade to nothing below the knee */
  fadeLegs: boolean;
  /** forearms + hands scaled (흉내쟁이) */
  longArms: boolean;
  /** a fresh glossy wet look */
  wet: boolean;
  /** chrome, like a walking mirror */
  metal: boolean;
  /** material roughness override (mannequin plastic, wet skin) */
  roughness: number | null;
  /** glow over the whole body (ghosts) */
  emissive: string | null;
  paint: Paint;
}

type Rgb = readonly [number, number, number];

export interface Paint {
  /** skin re-tinted toward this colour (luminance kept) */
  skin?: Rgb;
  skinMix?: number;
  /** clothes re-tinted toward this colour (luminance kept), `clothMix` how much */
  cloth?: Rgb;
  clothMix?: number;
  /** clothes brightness lift (0 = as is, 1 = paper white) */
  clothLift?: number;
  eyes?: "black" | "gold" | "milk" | "skin" | "red" | "white";
  tears?: "black" | "blood";
  mouth?: "grin" | "slit" | "stitched" | "blood" | "black";
  face?: "blank" | "peel" | "cracks" | "veins" | "charred" | "bruised" | "stitched";
  /** hide the eyelashes (blank faces) */
  noLash?: boolean;
}

const PALE: Rgb = [214, 220, 222];
const ASH: Rgb = [138, 150, 128];
const DROWNED: Rgb = [120, 140, 150];
const WHITE_DRESS: Rgb = [236, 234, 226];
const BLACK: Rgb = [16, 15, 18];
const RED_COAT: Rgb = [150, 18, 24];

/** clothes dyes for people — a third keep the model's own clothes */
const DYES: readonly Rgb[] = [
  [58, 74, 107],
  [122, 46, 46],
  [47, 93, 80],
  [170, 140, 60],
  [91, 75, 138],
  [205, 200, 188],
  [43, 43, 43],
  [156, 90, 60],
  [77, 126, 168],
];

const pick = <T>(arr: readonly T[], n: number): T => arr[((n % arr.length) + arr.length) % arr.length];

function base(model: RbModel): FormSpec {
  return { model, headY: 1.45, motion: "walk", hair: "none", props: [], tilt: 0, hover: 0, invert: false, opacity: 1, fadeLegs: false, longArms: false, wet: false, metal: false, roughness: null, emissive: null, paint: {} };
}

/** The body + dress for a passenger. `form` is its true form (null = a person). */
export function formFor(look: Look, form: Sign | null, extra: { wet?: boolean; badge?: boolean } = {}): FormSpec {
  const seed = look.hair * 7 + look.top * 3 + look.skin * 5 + look.bottom;
  const any = pick(RB_MODELS, seed);
  const safe = pick(SKIN_SAFE, seed);
  const female = pick(["rb-denim", "rb-suit-f"] as const, seed);
  const male = pick(["rb-track", "rb-suit-m", "rb-stripe"] as const, seed);
  const tall = (h: number) => 1.36 + look.height * 0.06 + h;
  if (!form) {
    const f = base(any);
    f.headY = tall(0);
    if (look.top % 3 !== 0) f.paint = { cloth: pick(DYES, look.top + look.bottom), clothMix: 0.55 };
    if (extra.wet) {
      f.wet = true;
      if (look.acc === "umbrella") f.props.push("umbrella");
    }
    if (extra.badge) f.props.push("badge");
    return f;
  }
  const f = base(safe);
  f.headY = tall(0);
  switch (form) {
    case "eyes": // 검은 눈의 아이
      f.headY = 1.02;
      f.motion = "walk";
      f.paint = { skin: PALE, skinMix: 0.7, eyes: "black", tears: "black", face: "bruised" };
      break;
    case "smile": // 웃는 사내
      f.model = male;
      f.paint = { skin: PALE, skinMix: 0.55, mouth: "grin", eyes: "milk" };
      f.motion = "stalk";
      break;
    case "neck": // 옥상의 원혼
      f.tilt = (look.skin % 2 ? 1 : -1) * 1.35;
      f.motion = "limp";
      f.paint = { skin: PALE, skinMix: 0.6, face: "bruised", tears: "blood", mouth: "blood", cloth: [90, 70, 66], clothMix: 0.45 };
      break;
    case "faceless": // 달걀귀신
      f.paint = { face: "blank", eyes: "skin", noLash: true, skin: [236, 226, 214], skinMix: 0.6, cloth: WHITE_DRESS, clothMix: 0.7, clothLift: 0.4 };
      f.props.push("egg");
      f.motion = "glide";
      break;
    case "badFloor": // 13층 손님 — burnt in the fire on a floor that doesn't exist
      f.paint = { face: "charred", eyes: "red", skin: [40, 30, 26], skinMix: 0.85, cloth: [30, 24, 20], clothMix: 0.8 };
      f.motion = "stalk";
      break;
    case "echo": // 장산범 — white mane, on all fours
      f.model = "rb-denim";
      f.hair = "long-white";
      f.motion = "crawl";
      f.paint = { skin: PALE, skinMix: 0.7, eyes: "white", mouth: "black", cloth: [200, 198, 190], clothMix: 0.7, clothLift: 0.3 };
      break;
    case "reaper": // 저승사자 — black robe, gat, chalk-white face
      f.model = "rb-suit-m";
      f.motion = "glide";
      f.hover = 0.04;
      f.props.push("gat");
      f.paint = { skin: [236, 236, 238], skinMix: 0.8, mouth: "black", eyes: "black", cloth: BLACK, clothMix: 0.92 };
      break;
    case "redMask": // 빨간 마스크
      f.model = female;
      f.hair = "long-black";
      f.props.push("mask");
      f.motion = "stalk";
      f.paint = { mouth: "slit", skin: PALE, skinMix: 0.4, cloth: RED_COAT, clothMix: 0.85 };
      break;
    case "fingers": // 흉내쟁이 — arms too long, claws
      f.longArms = true;
      f.motion = "stalk";
      f.headY = tall(0.12);
      f.paint = { skin: [170, 170, 165], skinMix: 0.65, eyes: "black", mouth: "black", cloth: [50, 48, 46], clothMix: 0.6 };
      break;
    case "feet": // 역족귀 — walks backwards, head turned round
      f.motion = "backward";
      f.paint = { skin: PALE, skinMix: 0.7, eyes: "milk", face: "bruised", cloth: [70, 66, 60], clothMix: 0.5 };
      break;
    case "float": // 처녀귀신 — white sobok, hair over the face, never touches the floor
      f.model = "rb-denim";
      f.hair = "veil-black";
      f.motion = "glide";
      f.hover = 0.32;
      f.emissive = "#9fb4c8";
      f.paint = { skin: [230, 236, 240], skinMix: 0.8, eyes: "white", tears: "blood", cloth: WHITE_DRESS, clothMix: 0.95, clothLift: 0.65 };
      break;
    case "noFeet": // 유령 — see-through, legs gone to mist
      f.motion = "glide";
      f.opacity = 0.55;
      f.fadeLegs = true;
      f.emissive = "#7fa6c4";
      f.paint = { skin: [200, 220, 235], skinMix: 0.8, eyes: "black", cloth: [180, 200, 215], clothMix: 0.85, clothLift: 0.4 };
      break;
    case "tall": // 팔척귀신 — 2.4 m, white dress, wide hat
      f.model = "rb-denim";
      f.headY = 2.25;
      f.hair = "long-black";
      f.props.push("hat");
      f.motion = "stalk";
      f.paint = { skin: PALE, skinMix: 0.75, eyes: "black", mouth: "grin", cloth: WHITE_DRESS, clothMix: 0.9, clothLift: 0.55 };
      break;
    case "ashen": // 좀비
      f.motion = "shamble";
      f.paint = { skin: ASH, skinMix: 0.85, face: "veins", eyes: "milk", mouth: "blood", cloth: [80, 72, 60], clothMix: 0.5 };
      break;
    case "wet": // 물귀신 — drowned, dripping, weeds in the hair
      f.model = "rb-denim";
      f.hair = "wet-black";
      f.wet = true;
      f.motion = "glide";
      f.roughness = 0.18;
      f.paint = { skin: DROWNED, skinMix: 0.85, eyes: "milk", face: "veins", cloth: [40, 58, 60], clothMix: 0.8 };
      break;
    case "noShadow": // 그림자 없는 자 — a man-shaped hole in the light
      f.motion = "glitch";
      f.props.push("eyesGlow");
      f.paint = { skin: [8, 8, 10], skinMix: 1, cloth: [6, 6, 8], clothMix: 1, eyes: "black", noLash: true };
      f.roughness = 1;
      break;
    case "notOnList": // 낯선 이웃 — eyes and mouth sewn shut
      f.model = male;
      f.motion = "stalk";
      f.props.push("sack");
      f.paint = { face: "stitched", mouth: "stitched", eyes: "skin", skin: [170, 165, 160], skinMix: 0.7, cloth: [40, 38, 40], clothMix: 0.75 };
      break;
    case "noBlink": // 마네킹 — plastic, painted face
      f.model = "rb-suit-f";
      f.motion = "stutter";
      f.roughness = 0.28;
      f.paint = { face: "blank", eyes: "black", noLash: true, skin: [232, 220, 206], skinMix: 1, cloth: [190, 186, 180], clothMix: 0.6, clothLift: 0.2 };
      break;
    case "mirror": // 거울 귀신 — cracked like a broken mirror
      f.motion = "glitch";
      f.roughness = 0.12;
      f.metal = true;
      f.paint = { skin: [225, 228, 232], skinMix: 0.85, face: "cracks", eyes: "black", tears: "black", cloth: [150, 155, 160], clothMix: 0.6 };
      break;
    case "tails": // 구미호
      f.model = female;
      f.props.push("fox");
      f.motion = "stalk";
      f.paint = { eyes: "gold", skin: [246, 232, 222], skinMix: 0.4, cloth: [196, 60, 50], clothMix: 0.7, mouth: "blood" };
      break;
    case "wrongFloor": // 사칭꾼 — the borrowed face is peeling off
      f.motion = "walk";
      f.paint = { face: "peel", eyes: "red", cloth: pick(DYES, look.top), clothMix: 0.4 };
      break;
    case "fifth": // 🕳 5층의 여자 (hidden) — black mourning dress, hanging upside down from the ceiling, red eyes
      f.model = "rb-suit-f";
      f.invert = true;
      f.motion = "glide";
      f.paint = { skin: [150, 160, 168], skinMix: 0.85, eyes: "red", tears: "blood", mouth: "black", face: "bruised", cloth: BLACK, clothMix: 0.95 };
      break;
    case "twin": // 도플갱어 — the same person, but wrong
      f.model = any;
      f.headY = tall(0);
      f.motion = "glitch";
      f.paint = { cloth: look.top % 3 !== 0 ? pick(DYES, look.top + look.bottom) : undefined, clothMix: 0.55, eyes: "black", tears: "black", skin: [190, 196, 200], skinMix: 0.45 };
      break;
  }
  return f;
}

// ───────────────────────── painting ─────────────────────────

/** skin-looking pixel (warm, mid-bright) — hair, clothes and shadow stay out */
function isSkin(r: number, g: number, b: number) {
  return r > 100 && r >= g && g >= b * 0.9 && r - b > 28 && r - b < 150;
}

function lum(r: number, g: number, b: number) {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/** Re-tint one pixel toward `c` keeping its light and shade. */
function toward(d: Uint8ClampedArray, i: number, c: Rgb, mix: number, lift = 0, avgL = 0.55) {
  const L = lum(d[i], d[i + 1], d[i + 2]);
  const k = Math.min(1.6, (0.25 + L) / (0.25 + avgL));
  for (let ch = 0; ch < 3; ch++) {
    let v = c[ch] * k;
    v += (255 - v) * lift * (0.4 + L);
    d[i + ch] = d[i + ch] + (v - d[i + ch]) * mix;
  }
}

function srcCanvas(img: CanvasImageSource & { width: number; height: number }) {
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  return { c, ctx };
}

/** seeded PRNG for cracks / veins (same drawing on every device) */
function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function branches(ctx: CanvasRenderingContext2D, rnd: () => number, x: number, y: number, ang: number, len: number, w: number, depth: number) {
  if (depth <= 0 || len < 4) return;
  let cx = x, cy = y;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  const steps = 4 + Math.floor(rnd() * 4);
  for (let i = 0; i < steps; i++) {
    ang += (rnd() - 0.5) * 0.9;
    cx += Math.cos(ang) * (len / steps);
    cy += Math.sin(ang) * (len / steps);
    ctx.lineTo(cx, cy);
    if (rnd() < 0.35) branches(ctx, rnd, cx, cy, ang + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.6), len * 0.55, w * 0.65, depth - 1);
  }
  ctx.stroke();
}

/** average colour of a patch (forehead skin for blank faces) */
function sample(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): Rgb {
  const d = ctx.getImageData(Math.round(x - r), Math.round(y - r), Math.round(r * 2), Math.round(r * 2)).data;
  let R = 0, G = 0, B = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) {
    R += d[i];
    G += d[i + 1];
    B += d[i + 2];
    n++;
  }
  return [R / n, G / n, B / n];
}

const css = (c: Rgb, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

/** Paint a passenger's head (face) texture. Returns a canvas the size of the source. */
export function paintHead(img: CanvasImageSource & { width: number; height: number }, p: Paint, seed: number): HTMLCanvasElement {
  const { c, ctx } = srcCanvas(img);
  const s = c.width / 1024;
  const W = c.width, H = c.height;
  const rnd = rng(seed);
  // the face's own skin before any re-tint (for blank / sewn-shut patches)
  const forehead = sample(ctx, 512 * s, 205 * s, 18 * s);

  if (p.skin || p.face === "charred") {
    const im = ctx.getImageData(0, 0, W, H);
    const d = im.data;
    const tone = p.skin ?? [40, 30, 26];
    const mix = p.skinMix ?? 0.7;
    // only the face block (top ~85%): the eyeball / mouth-bag atlas below keeps its colours
    const yMax = Math.round(H * 0.84);
    for (let y = 0; y < yMax; y++)
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        if (d[i + 3] < 8 || !isSkin(d[i], d[i + 1], d[i + 2])) continue;
        toward(d, i, tone, mix);
      }
    ctx.putImageData(im, 0, 0);
  }
  const skinNow = sample(ctx, 512 * s, 205 * s, 18 * s);

  ctx.save();
  ctx.scale(s, s);
  const eyeL = [440, 292] as const, eyeR = [582, 292] as const;
  switch (p.face) {
    case "blank": {
      // smooth the whole face over: eyes, nose, mouth gone
      const g = ctx.createRadialGradient(512, 320, 40, 512, 330, 185);
      g.addColorStop(0, css(skinNow));
      g.addColorStop(0.78, css(skinNow, 0.97));
      g.addColorStop(1, css(skinNow, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(512, 330, 175, 200, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "peel": {
      // the left half of the face hangs off: raw flesh, a lidless eye, teeth through the cheek
      ctx.beginPath();
      ctx.moveTo(512, 150);
      for (let y = 150; y <= 520; y += 22) ctx.lineTo(500 + (rnd() - 0.5) * 50, y);
      ctx.lineTo(330, 520);
      ctx.lineTo(300, 300);
      ctx.lineTo(360, 160);
      ctx.closePath();
      const g = ctx.createLinearGradient(330, 0, 510, 0);
      g.addColorStop(0, "#4a0808");
      g.addColorStop(0.6, "#8c1a14");
      g.addColorStop(1, "#b5382a");
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = "rgba(240,210,190,.85)";
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.strokeStyle = "rgba(40,0,0,.5)";
      ctx.lineWidth = 3;
      for (let i = 0; i < 14; i++) {
        ctx.beginPath();
        const y = 180 + i * 24;
        ctx.moveTo(350 + rnd() * 30, y);
        ctx.bezierCurveTo(400, y + 10, 440, y - 6, 495, y + 4);
        ctx.stroke();
      }
      ctx.fillStyle = "#efe6cf";
      for (let i = 0; i < 6; i++) ctx.fillRect(420 + i * 13, 405, 10, 16);
      break;
    }
    case "cracks": {
      ctx.strokeStyle = "rgba(20,24,30,.85)";
      for (let i = 0; i < 9; i++) branches(ctx, rnd, 512 + (rnd() - 0.5) * 120, 300 + (rnd() - 0.5) * 140, rnd() * Math.PI * 2, 140 + rnd() * 120, 3.2, 3);
      ctx.strokeStyle = "rgba(255,255,255,.55)";
      for (let i = 0; i < 6; i++) branches(ctx, rnd, 512 + (rnd() - 0.5) * 200, 330 + (rnd() - 0.5) * 200, rnd() * Math.PI * 2, 90, 1.4, 2);
      break;
    }
    case "veins": {
      ctx.strokeStyle = "rgba(48,22,60,.7)";
      for (let i = 0; i < 12; i++) branches(ctx, rnd, 300 + rnd() * 424, 380 + rnd() * 300, -Math.PI / 2 + (rnd() - 0.5) * 1.6, 120 + rnd() * 90, 3, 3);
      // sunken dark eyes
      for (const [x, y] of [eyeL, eyeR]) {
        const g = ctx.createRadialGradient(x, y, 8, x, y, 60);
        g.addColorStop(0, "rgba(30,10,30,.75)");
        g.addColorStop(1, "rgba(30,10,30,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(x, y, 64, 44, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "charred": {
      ctx.strokeStyle = "rgba(255,110,30,.9)";
      ctx.shadowColor = "rgba(255,80,0,.9)";
      ctx.shadowBlur = 8;
      for (let i = 0; i < 14; i++) branches(ctx, rnd, 250 + rnd() * 520, 150 + rnd() * 500, rnd() * Math.PI * 2, 90 + rnd() * 80, 2.4, 2);
      ctx.shadowBlur = 0;
      break;
    }
    case "bruised": {
      for (const [x, y] of [eyeL, eyeR]) {
        const g = ctx.createRadialGradient(x, y + 6, 6, x, y + 6, 58);
        g.addColorStop(0, "rgba(40,20,40,.8)");
        g.addColorStop(1, "rgba(60,30,60,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(x, y + 6, 60, 46, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "stitched": {
      // eyes sewn shut: lids painted over, thick black thread
      for (const [x, y] of [eyeL, eyeR]) {
        ctx.fillStyle = css(forehead);
        ctx.beginPath();
        ctx.ellipse(x, y, 42, 18, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#140c0c";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(x - 38, y);
        ctx.lineTo(x + 38, y);
        ctx.stroke();
        ctx.lineWidth = 3.4;
        for (let k = -30; k <= 30; k += 12) {
          ctx.beginPath();
          ctx.moveTo(x + k - 5, y - 12);
          ctx.lineTo(x + k + 5, y + 12);
          ctx.stroke();
        }
      }
      break;
    }
  }

  if (p.tears) {
    ctx.strokeStyle = p.tears === "black" ? "rgba(6,4,6,.9)" : "rgba(110,6,6,.9)";
    ctx.lineCap = "round";
    for (const [x, y] of [eyeL, eyeR])
      for (let k = 0; k < 3; k++) {
        ctx.lineWidth = 7 - k * 2;
        ctx.beginPath();
        const ox = x + (k - 1) * 12;
        ctx.moveTo(ox, y + 10);
        ctx.bezierCurveTo(ox + 4, y + 60, ox - 6, y + 110, ox + (rnd() - 0.5) * 10, y + 130 + k * 30);
        ctx.stroke();
      }
    // the sockets darken too
    for (const [x, y] of [eyeL, eyeR]) {
      const g = ctx.createRadialGradient(x, y, 4, x, y, 44);
      g.addColorStop(0, p.tears === "black" ? "rgba(0,0,0,.95)" : "rgba(70,0,0,.7)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x, y, 46, 28, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  switch (p.mouth) {
    case "grin": {
      // a smile that ends under the ears — black gash, rows of teeth
      ctx.fillStyle = "#5a0606";
      ctx.beginPath();
      ctx.moveTo(290, 330);
      ctx.quadraticCurveTo(512, 540, 734, 330);
      ctx.quadraticCurveTo(512, 400, 290, 330);
      ctx.fill();
      ctx.fillStyle = "#0c0101";
      ctx.beginPath();
      ctx.moveTo(305, 338);
      ctx.quadraticCurveTo(512, 515, 719, 338);
      ctx.quadraticCurveTo(512, 425, 305, 338);
      ctx.fill();
      ctx.fillStyle = "#ece2c8";
      for (let i = 0; i < 26; i++) {
        const t = i / 25;
        const x = 320 + t * 384;
        const yTop = 338 + Math.sin(t * Math.PI) * 58;
        const yBot = 338 + Math.sin(t * Math.PI) * 96;
        ctx.beginPath();
        ctx.moveTo(x - 7, yTop);
        ctx.lineTo(x + 7, yTop);
        ctx.lineTo(x, yTop + 16);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(x - 6, yBot);
        ctx.lineTo(x + 6, yBot);
        ctx.lineTo(x, yBot - 13);
        ctx.fill();
      }
      ctx.strokeStyle = "rgba(120,8,8,.9)";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(296, 343);
      ctx.quadraticCurveTo(512, 512, 728, 343);
      ctx.stroke();
      break;
    }
    case "slit": {
      // cut from the corners of the mouth up to the ears (shows past the mask)
      ctx.strokeStyle = "#5e0606";
      ctx.lineWidth = 9;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(460, 412);
      ctx.quadraticCurveTo(360, 405, 285, 350);
      ctx.moveTo(564, 412);
      ctx.quadraticCurveTo(664, 405, 739, 350);
      ctx.stroke();
      ctx.strokeStyle = "rgba(150,10,10,.7)";
      ctx.lineWidth = 4;
      for (const x of [330, 380, 640, 690]) {
        ctx.beginPath();
        ctx.moveTo(x, 396);
        ctx.lineTo(x + 2, 430 + rnd() * 30);
        ctx.stroke();
      }
      break;
    }
    case "stitched": {
      ctx.fillStyle = css(forehead);
      ctx.beginPath();
      ctx.ellipse(512, 410, 60, 22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#140c0c";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(452, 410);
      ctx.lineTo(572, 410);
      ctx.stroke();
      ctx.lineWidth = 3.4;
      for (let k = -50; k <= 50; k += 14) {
        ctx.beginPath();
        ctx.moveTo(512 + k - 4, 396);
        ctx.lineTo(512 + k + 4, 424);
        ctx.stroke();
      }
      break;
    }
    case "blood": {
      ctx.fillStyle = "rgba(95,4,4,.92)";
      ctx.beginPath();
      ctx.ellipse(512, 412, 62, 22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(95,4,4,.9)";
      ctx.lineCap = "round";
      for (let k = 0; k < 6; k++) {
        ctx.lineWidth = 6 + rnd() * 6;
        const x = 470 + k * 17;
        ctx.beginPath();
        ctx.moveTo(x, 420);
        ctx.lineTo(x + (rnd() - 0.5) * 8, 470 + rnd() * 90);
        ctx.stroke();
      }
      break;
    }
    case "black": {
      ctx.fillStyle = "rgba(10,6,8,.95)";
      ctx.beginPath();
      ctx.ellipse(512, 412, 52, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  // the eyeball (both eyes use it)
  if (p.eyes) {
    const [x, y] = [270, 950];
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(x, y, 92, 92, 0, 0, Math.PI * 2);
    ctx.clip();
    switch (p.eyes) {
      case "black":
        ctx.fillStyle = "#020202";
        ctx.fillRect(x - 100, y - 100, 200, 200);
        ctx.fillStyle = "rgba(255,255,255,.18)";
        ctx.beginPath();
        ctx.ellipse(x - 14, y - 16, 10, 7, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      case "gold": {
        const g = ctx.createRadialGradient(x, y, 4, x, y, 60);
        g.addColorStop(0, "#ffe27a");
        g.addColorStop(0.6, "#e09a12");
        g.addColorStop(1, "#7a4200");
        ctx.fillStyle = g;
        ctx.fillRect(x - 100, y - 100, 200, 200);
        ctx.fillStyle = "#060300";
        ctx.beginPath();
        ctx.ellipse(x, y, 6, 30, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case "red": {
        const g = ctx.createRadialGradient(x, y, 2, x, y, 70);
        g.addColorStop(0, "#ffd0a0");
        g.addColorStop(0.25, "#ff3a10");
        g.addColorStop(1, "#300000");
        ctx.fillStyle = g;
        ctx.fillRect(x - 100, y - 100, 200, 200);
        break;
      }
      case "milk": {
        ctx.fillStyle = "#d9dbd2";
        ctx.fillRect(x - 100, y - 100, 200, 200);
        const g = ctx.createRadialGradient(x, y, 4, x, y, 30);
        g.addColorStop(0, "rgba(180,190,190,.9)");
        g.addColorStop(1, "rgba(200,205,200,0)");
        ctx.fillStyle = g;
        ctx.fillRect(x - 100, y - 100, 200, 200);
        break;
      }
      case "white":
        ctx.fillStyle = "#f4f6f8";
        ctx.fillRect(x - 100, y - 100, 200, 200);
        break;
      case "skin":
        ctx.fillStyle = css(skinNow);
        ctx.fillRect(x - 100, y - 100, 200, 200);
        break;
    }
    ctx.restore();
  }
  ctx.restore();
  return c;
}

/** Paint a passenger's body texture: clothes re-dyed, hands re-tinted like the face. */
export function paintBody(img: CanvasImageSource & { width: number; height: number }, p: Paint, wet: boolean): HTMLCanvasElement {
  const { c, ctx } = srcCanvas(img);
  const W = c.width, H = c.height;
  const im = ctx.getImageData(0, 0, W, H);
  const d = im.data;
  const skinTone = p.skin ?? (p.face === "charred" ? ([40, 30, 26] as Rgb) : null);
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue;
    const skin = isSkin(d[i], d[i + 1], d[i + 2]);
    if (skin) {
      if (skinTone) toward(d, i, skinTone, p.skinMix ?? 0.7);
    } else {
      if (p.cloth) toward(d, i, p.cloth, p.clothMix ?? 0.6, p.clothLift ?? 0, 0.3);
      else if (p.clothLift) toward(d, i, [d[i], d[i + 1], d[i + 2]], 1, p.clothLift, 0.3);
      if (wet) {
        d[i] *= 0.62;
        d[i + 1] *= 0.66;
        d[i + 2] *= 0.7;
      }
    }
  }
  ctx.putImageData(im, 0, 0);
  return c;
}

// ───────────────────────── strands for long hair ─────────────────────────

let strandTex: THREE.CanvasTexture | null = null;
/** A curtain of hair strands (alpha) — tinted by the material colour. */
export function hairStrands(): THREE.CanvasTexture {
  if (strandTex) return strandTex;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext("2d")!;
  const rnd = rng(77);
  for (let i = 0; i < 340; i++) {
    const x = rnd() * 256;
    const w = 0.6 + rnd() * 1.8;
    const l = 0.55 + rnd() * 0.45;
    const g = ctx.createLinearGradient(0, 0, 0, 512 * l);
    const v = 150 + rnd() * 105;
    g.addColorStop(0, `rgba(${v},${v},${v},1)`);
    g.addColorStop(0.85, `rgba(${v},${v},${v},.9)`);
    g.addColorStop(1, `rgba(${v},${v},${v},0)`);
    ctx.strokeStyle = g;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + (rnd() - 0.5) * 14, 170, x + (rnd() - 0.5) * 18, 340, x + (rnd() - 0.5) * 22, 512 * l);
    ctx.stroke();
  }
  strandTex = new THREE.CanvasTexture(c);
  strandTex.colorSpace = THREE.SRGBColorSpace;
  strandTex.anisotropy = 4;
  return strandTex;
}
