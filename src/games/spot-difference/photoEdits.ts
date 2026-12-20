/**
 * Pixel-exact "📷 실사 사진" edits — pure, no DOM, so the renderer
 * (PhotoStageCanvas.tsx) and the pack builder (scripts/spot-photos/rescore.mjs,
 * which imports this file directly) apply literally the same change.
 *
 * Modelled on hand-made spot-the-difference puzzles: the change is a small,
 * crisp detail — a knob turned upside down, a label or stripe pattern flipped,
 * a cup in another colour, one jar replaced by its neighbour — never a smudge.
 * So:
 *   - the edit covers only {@link EDIT_R_FRAC} of the click radius (a detail,
 *     not a disc), and the hint ring is drawn at exactly that size;
 *   - every pixel is copied 1:1 from another pixel (no scaling or arbitrary
 *     rotation, which resample and blur) or colour-transformed in place;
 *   - the solid core reaches 80% of the edit radius, with only a thin rim fade,
 *     so there's no ghosted double exposure.
 *
 * Keep this file free of imports and non-erasable TS syntax: Node runs it
 * through type stripping in the build script.
 */

export type PhotoEditKind = "mirror" | "turn" | "recolor" | "clone";

/** Edit radius as a fraction of the spot's click radius (`rPct`). */
export const EDIT_R_FRAC = 0.6;
/** Solid core of the edit, as a fraction of the edit radius; beyond it the edit fades out. */
const CORE = 0.8;

export interface PhotoEditSpot {
  xPct: number;
  yPct: number;
  /** Click radius, % of the image's shorter side. */
  rPct: number;
  effect: PhotoEditKind | string;
  intensity: number;
  dxPct?: number;
  dyPct?: number;
}

/** Edit radius in pixels for a `width`×`height` image. */
export function editRadiusPx(spot: PhotoEditSpot, width: number, height: number): number {
  return ((spot.rPct * EDIT_R_FRAC) / 100) * Math.min(width, height);
}

/**
 * Returns a copy of `src` (RGBA, `width`×`height`) with every spot edited.
 * Each spot samples the untouched original, so edits never feed each other.
 */
export function applyPhotoEdits(src: Uint8ClampedArray, width: number, height: number, spots: readonly PhotoEditSpot[]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src);
  for (const spot of spots) editSpot(src, out, width, height, spot);
  return out;
}

function editSpot(src: Uint8ClampedArray, out: Uint8ClampedArray, w: number, h: number, spot: PhotoEditSpot) {
  const cx = Math.round((spot.xPct / 100) * w);
  const cy = Math.round((spot.yPct / 100) * h);
  const r = editRadiusPx(spot, w, h);
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(w - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(h - 1, Math.ceil(cy + r));
  const dx = Math.round(((spot.dxPct ?? 0) / 100) * w);
  const dy = Math.round(((spot.dyPct ?? 0) / 100) * h);

  // Colour edits need the spot's statistics first.
  const rim = rimMean(src, w, h, cx, cy, r);
  const hue = spot.effect === "recolor" ? hueMatrix(recolorDegrees(spot.intensity)) : null;

  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d > r) continue;
      const a = d <= r * CORE ? 1 : smooth((r - d) / (r * (1 - CORE)));
      const i = (y * w + x) * 4;
      let R: number;
      let G: number;
      let B: number;
      switch (spot.effect) {
        case "mirror":
        case "turn":
        case "clone": {
          const sx = spot.effect === "clone" ? x + dx : 2 * cx - x;
          const sy = spot.effect === "mirror" ? y : spot.effect === "turn" ? 2 * cy - y : y + dy;
          const j = (clamp(sy, 0, h - 1) * w + clamp(sx, 0, w - 1)) * 4;
          R = src[j];
          G = src[j + 1];
          B = src[j + 2];
          break;
        }
        case "recolor": {
          const r0 = src[i];
          const g0 = src[i + 1];
          const b0 = src[i + 2];
          const wgt = objectWeight(r0, g0, b0, rim);
          const m = hue!;
          let r2 = m[0] * r0 + m[1] * g0 + m[2] * b0;
          let g2 = m[3] * r0 + m[4] * g0 + m[5] * b0;
          let b2 = m[6] * r0 + m[7] * g0 + m[8] * b0;
          const l = 0.299 * r2 + 0.587 * g2 + 0.114 * b2;
          r2 = l + (r2 - l) * 1.15;
          g2 = l + (g2 - l) * 1.15;
          b2 = l + (b2 - l) * 1.15;
          R = r0 + (r2 - r0) * wgt;
          G = g0 + (g2 - g0) * wgt;
          B = b0 + (b2 - b0) * wgt;
          break;
        }
        default:
          continue;
      }
      out[i] = src[i] + (R - src[i]) * a;
      out[i + 1] = src[i + 1] + (G - src[i + 1]) * a;
      out[i + 2] = src[i + 2] + (B - src[i + 2]) * a;
    }
}

/**
 * A believable colour swap (a red cup turning green or blue), not a neon
 * inversion: 70–120° either way round the wheel, direction from the roll.
 */
function recolorDegrees(intensity: number): number {
  const deg = 70 + (intensity - 0.5) * 100;
  return Math.round(intensity * 1000) % 2 === 0 ? deg : -deg;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smooth(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
}

/** CSS hue-rotate matrix. */
function hueMatrix(deg: number): number[] {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [
    0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
    0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283,
    0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072,
  ];
}

/** Average colour of the ring between 85% and 100% of the radius — the spot's "background". */
function rimMean(p: Uint8ClampedArray, w: number, h: number, cx: number, cy: number, r: number): [number, number, number] {
  let n = 0;
  const sum = [0, 0, 0];
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(h - 1, Math.ceil(cy + r)); y++)
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(w - 1, Math.ceil(cx + r)); x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d < r * 0.85 || d > r) continue;
      const i = (y * w + x) * 4;
      sum[0] += p[i];
      sum[1] += p[i + 1];
      sum[2] += p[i + 2];
      n++;
    }
  return n ? [sum[0] / n, sum[1] / n, sum[2] / n] : [0, 0, 0];
}

/** 0 for background-coloured pixels, ramping to 1 for clearly different ones — only the *object* gets recoloured. */
function objectWeight(R: number, G: number, B: number, rim: [number, number, number]): number {
  const d = (Math.abs(R - rim[0]) + Math.abs(G - rim[1]) + Math.abs(B - rim[2])) / 3;
  return clamp((d - 18) / 30, 0, 1);
}

/**
 * How visible a spot's edit is: mean per-channel change (0–255) inside the
 * solid core, plus — for recolor, where a hue swing can be strong yet small —
 * the share of core pixels that changed clearly. Used by the pack builder to
 * keep only edits a player can actually spot.
 */
export function editVisibility(src: Uint8ClampedArray, edited: Uint8ClampedArray, width: number, height: number, spot: PhotoEditSpot): { mean: number; changedShare: number } {
  const cx = Math.round((spot.xPct / 100) * width);
  const cy = Math.round((spot.yPct / 100) * height);
  const r = editRadiusPx(spot, width, height) * CORE;
  let n = 0;
  let sum = 0;
  let changed = 0;
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if (x < 0 || y < 0 || x >= width || y >= height || Math.hypot(x - cx, y - cy) > r) continue;
      const i = (y * width + x) * 4;
      const d = (Math.abs(src[i] - edited[i]) + Math.abs(src[i + 1] - edited[i + 1]) + Math.abs(src[i + 2] - edited[i + 2])) / 3;
      sum += d;
      if (d > 40) changed++;
      n++;
    }
  return n ? { mean: sum / n, changedShare: changed / n } : { mean: 0, changedShare: 0 };
}
