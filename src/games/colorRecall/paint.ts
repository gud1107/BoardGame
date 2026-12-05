import { shuffle } from "@/lib/rng";
import { deltaE2000, rgbToHsb, rgbToLab, type Hsb } from "./color";

/**
 * 그 색 그대로 — 🎨 물감 섞기 (rulebook §3-1).
 *
 * Instead of hue / saturation / brightness sliders, players drip drops of
 * five paints into a cup: red, yellow, blue, white, black. The cup's colour
 * is the mix. Mixing has to feel like paint, not like light — yellow + blue
 * must make green, red + yellow orange, all three a muddy brown — so the
 * three colour paints mix in an RYB cube (the trilinear "paint inspired"
 * interpolation of Gossett & Chen 2004, with our own corner colours), and
 * white / black then tint and shade that colour by drop weight.
 *
 * Only the ratio of the colour paints matters for the hue (2 red + 2 blue =
 * 1 red + 1 blue), but the total colour drops still weigh against white and
 * black. Everything is plain arithmetic on small integers, so every client
 * computes the same colour for the same recipe.
 */

/** Drop counts in this order: red, yellow, blue, white, black. */
export type Mix = number[];
export const PAINTS = [
  { key: "red", name: "빨강", hex: "#E0201F" },
  { key: "yellow", name: "노랑", hex: "#FFD90D" },
  { key: "blue", name: "파랑", hex: "#1440B8" },
  { key: "white", name: "흰색", hex: "#FFFFFF" },
  { key: "black", name: "검정", hex: "#1F1A17" },
] as const;
export const PAINT_COUNT = PAINTS.length;
/**
 * Sanity cap on drops of one paint — only there so a reveal can't carry a
 * silly number. Players never meet it in practice (only the ratio matters),
 * so the UI shows no limit.
 */
export const MAX_DROPS = 99;
export const EMPTY_MIX: Mix = [0, 0, 0, 0, 0];

type Rgb = [number, number, number];
/** RYB cube corners (r, y, b ∈ {0,1}) → sRGB 0–1. White (0,0,0) is never reached: colour paints are normalised to max 1. */
const CORNER: Record<string, Rgb> = {
  "100": [0.88, 0.1, 0.12], // red
  "010": [1, 0.86, 0.05], // yellow
  "001": [0.08, 0.25, 0.72], // blue
  "110": [0.98, 0.5, 0.05], // orange
  "101": [0.45, 0.12, 0.55], // purple
  "011": [0.05, 0.55, 0.25], // green
  "111": [0.18, 0.13, 0.1], // brown-black mud
  "000": [1, 1, 1],
};
const WHITE: Rgb = [1, 1, 1];
const BLACK: Rgb = [0.12, 0.1, 0.09];

export function isValidMix(m: unknown): m is Mix {
  return Array.isArray(m) && m.length === PAINT_COUNT && m.every((v) => Number.isInteger(v) && v >= 0 && v <= MAX_DROPS) && (m as number[]).some((v) => v > 0);
}

export const mixTotal = (m: Mix) => m.reduce((a, b) => a + b, 0);

function ryb(r: number, y: number, b: number): Rgb {
  const out: Rgb = [0, 0, 0];
  for (const [key, c] of Object.entries(CORNER)) {
    const w = (key[0] === "1" ? r : 1 - r) * (key[1] === "1" ? y : 1 - y) * (key[2] === "1" ? b : 1 - b);
    if (w === 0) continue;
    out[0] += w * c[0];
    out[1] += w * c[1];
    out[2] += w * c[2];
  }
  return out;
}

/** Recipe → 0–255 sRGB (null for an empty cup). */
export function mixRgb(m: Mix): [number, number, number] | null {
  const [r, y, b, w, k] = m;
  const colour = r + y + b;
  const total = colour + w + k;
  if (total <= 0) return null;
  const top = Math.max(r, y, b);
  const chroma = colour > 0 ? ryb(r / top, y / top, b / top) : WHITE;
  const out = [0, 1, 2].map((i) => (colour * chroma[i] + w * WHITE[i] + k * BLACK[i]) / total);
  return [Math.round(out[0] * 255), Math.round(out[1] * 255), Math.round(out[2] * 255)];
}

export function mixToHsb(m: Mix): Hsb | null {
  const rgb = mixRgb(m);
  return rgb ? rgbToHsb(rgb[0], rgb[1], rgb[2]) : null;
}

/** "빨강 2 · 노랑 1 · 흰색 3" (only paints actually used). */
export function mixLabel(m: Mix): string {
  return m
    .map((v, i) => (v > 0 ? `${PAINTS[i].name} ${v}` : ""))
    .filter(Boolean)
    .join(" · ");
}

/**
 * Random recipe targets: 1–3 colour paints of 1–4 drops, sometimes white
 * (1–4) and black (1–2). Every target is a real recipe, so a perfect 100 is
 * always reachable. Too-dark results (brightness < 25) are rerolled — they
 * all look the same on a phone — and consecutive targets sit ≥ ΔE 20 apart.
 */
export function randomPaintTargets(count: number, rng: () => number): { color: Hsb; mix: Mix }[] {
  const out: { color: Hsb; mix: Mix }[] = [];
  for (let i = 0; i < count; i++) {
    let pick: { color: Hsb; mix: Mix } | null = null;
    for (let tries = 0; tries < 40; tries++) {
      const mix = [0, 0, 0, 0, 0];
      const roll = rng();
      const kinds = roll < 0.3 ? 1 : roll < 0.8 ? 2 : 3;
      const order = shuffle([0, 1, 2], rng);
      for (let j = 0; j < kinds; j++) mix[order[j]] = 1 + Math.floor(rng() * 4);
      if (rng() < 0.5) mix[3] = 1 + Math.floor(rng() * 4);
      if (rng() < 0.25) mix[4] = 1 + Math.floor(rng() * 2);
      const color = mixToHsb(mix)!;
      if (color.b < 25) continue;
      const prev = out[out.length - 1];
      if (prev && deltaE2000(rgbToLab(mixRgb(prev.mix)!), rgbToLab(mixRgb(mix)!)) < 20) continue;
      pick = { color, mix };
      break;
    }
    out.push(pick ?? { color: mixToHsb([2, 1, 0, 1, 0])!, mix: [2, 1, 0, 1, 0] });
  }
  return out;
}

/** Every recipe of ≤ 12 drops with its Lab colour — what a bot can think of mixing. */
let TABLE: { mix: Mix; lab: [number, number, number] }[] | null = null;
export function recipeTable() {
  if (TABLE) return TABLE;
  const t: { mix: Mix; lab: [number, number, number] }[] = [];
  const LIMIT = 12;
  for (let r = 0; r <= LIMIT; r++)
    for (let y = 0; r + y <= LIMIT; y++)
      for (let b = 0; r + y + b <= LIMIT; b++)
        for (let w = 0; r + y + b + w <= LIMIT; w++)
          for (let k = 0; r + y + b + w + k <= LIMIT; k++) {
            const mix = [r, y, b, w, k];
            const rgb = mixRgb(mix);
            if (rgb && mix.every((v) => v <= MAX_DROPS)) t.push({ mix, lab: rgbToLab(rgb) });
          }
  TABLE = t;
  return t;
}

/** The recipe whose colour is closest to `lab`. */
export function nearestRecipe(lab: [number, number, number]): Mix {
  let best = recipeTable()[0];
  let bestD = Infinity;
  for (const e of recipeTable()) {
    const d = deltaE2000(lab, e.lab);
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return [...best.mix];
}
