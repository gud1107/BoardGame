// Shared by build.mjs (full rebuild from Wikimedia downloads) and rescore.mjs
// (re-measure the committed webps in place): which edits are visible at each
// pool spot, and writing photoPack.generated.ts.
//
// Visibility is measured by running the game's own renderer code
// (src/games/spot-difference/photoEdits.ts, loaded through Node's type
// stripping) on the real 1200x900 photo, so "visible" means visible in game.
import fs from "node:fs";
import path from "node:path";
import { applyPhotoEdits, editRadiusPx, editVisibility } from "../../src/games/spot-difference/photoEdits.ts";

export const R_PCT = 6.5; // click radius, % of the image's shorter side (= PhotoStageCanvas convention)
const VISIBLE = 26; // mean per-channel change (0–255) inside the edit's solid core
const RECOLOR_SHARE = 0.3; // recolor: share of core pixels that changed clearly

const SEAM_MAX = 16; // extra colour jump across the edit's rim vs the untouched photo (0–255)
const KINDS = ["mirror", "turn", "recolor"];

/** 3×3 mean colour at (x, y). */
function px(p, w, x, y) {
  const h = p.length / 4 / w;
  const out = [0, 0, 0];
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const xi = Math.min(w - 1, Math.max(0, Math.round(x) + i));
      const yi = Math.min(h - 1, Math.max(0, Math.round(y) + j));
      const o = (yi * w + xi) * 4;
      out[0] += p[o] / 9;
      out[1] += p[o + 1] / 9;
      out[2] += p[o + 2] / 9;
    }
  return out;
}
const cdiff = (a, b) => (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 3;

/**
 * How much the edit adds to the colour jump across its rim: for 72 rays,
 * |edited just inside the fade − photo just outside| minus the same jump in
 * the untouched photo, averaged (positive part only).
 */
function rimSeam(orig, edited, w, cx, cy, r) {
  let s = 0;
  for (let k = 0; k < 72; k++) {
    const a = (k * Math.PI) / 36;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const inE = px(edited, w, cx + c * r * 0.78, cy + sn * r * 0.78);
    const inO = px(orig, w, cx + c * r * 0.78, cy + sn * r * 0.78);
    const outO = px(orig, w, cx + c * r * 1.1, cy + sn * r * 1.1);
    s += Math.max(0, cdiff(inE, outO) - cdiff(inO, outO));
  }
  return s / 72;
}

/** Mean neighbour-to-neighbour colour change inside a circle — how busy the patch is. */
function detail(p, w, cx, cy, r) {
  let s = 0;
  let n = 0;
  for (let y = -r; y <= r; y += 3)
    for (let x = -r; x <= r; x += 3) {
      if (x * x + y * y > r * r) continue;
      s += cdiff(px(p, w, cx + x, cy + y), px(p, w, cx + x + 3, cy + y));
      n++;
    }
  return n ? s / n : 0;
}

/** Adds `fx` (and clone's dxPct/dyPct) to each pool spot; spots with no visible edit are dropped. */
export function scorePool(rgba, w, h, pool) {
  return pool
    .map(({ xPct, yPct }) => {
      const base = { xPct, yPct, rPct: R_PCT };
      const r = editRadiusPx(base, w, h);
      const cx0 = (xPct / 100) * w;
      const cy0 = (yPct / 100) * h;
      // Visible inside, but no tell-tale circle at the rim: a pasted disc of sky
      // on a building, or a mirrored half-building, gives the spot away as a
      // cut-out instead of a changed detail.
      const judge = (effect, extra = {}) => {
        // The weakest intensity the game can roll (0.5) must still show.
        const spot = { ...base, effect, intensity: 0.5, ...extra };
        const edited = applyPhotoEdits(rgba, w, h, [spot]);
        const v = editVisibility(rgba, edited, w, h, spot);
        const shows = effect === "recolor" ? v.changedShare >= RECOLOR_SHARE : v.mean >= VISIBLE;
        return { shows, mean: v.mean, seam: rimSeam(rgba, edited, w, cx0, cy0, r) };
      };
      const fx = KINDS.filter((k) => {
        const j = judge(k);
        return j.shows && j.seam <= SEAM_MAX;
      });
      // clone: a neighbouring patch that's just as busy (another object, not
      // flat sky) and blends in at the rim; among those, the most different.
      const ownDetail = detail(rgba, w, cx0, cy0, r);
      let best = null;
      for (const dist of [2.4, 3.2, 4.2])
        for (let k = 0; k < 12; k++) {
          const a = (k * Math.PI) / 6;
          const dx = Math.cos(a) * r * dist;
          const dy = Math.sin(a) * r * dist;
          const cx = cx0 + dx;
          const cy = cy0 + dy;
          if (cx - r < 0 || cx + r > w || cy - r < 0 || cy + r > h) continue;
          if (detail(rgba, w, cx, cy, r) < ownDetail * 0.6) continue;
          const extra = { dxPct: +((dx / w) * 100).toFixed(2), dyPct: +((dy / h) * 100).toFixed(2) };
          const j = judge("clone", extra);
          if (!j.shows || j.seam > SEAM_MAX) continue;
          const score = j.mean - j.seam;
          if (!best || score > best.score) best = { score, extra };
        }
      const out = { xPct, yPct, fx };
      if (best) {
        fx.push("clone");
        Object.assign(out, best.extra);
      }
      return out;
    })
    .filter((s) => s.fx.length > 0);
}

export function writeGenerated(root, entries) {
  const ts = `// Generated by scripts/spot-photos/build.mjs / rescore.mjs — do not edit by hand.
// CC0 / public-domain photos from Wikimedia Commons (credits in CREDITS.md).
// \`pool\`: busiest non-overlapping detail regions (% coords, click radius PHOTO_PACK_R_PCT) — each stage draws its diffs from these.

import type { PhotoEditKind } from "./photoEdits";

export const PHOTO_PACK_R_PCT = ${R_PCT};

export type PhotoPackEffect = PhotoEditKind;

export interface PhotoPackSpot {
  xPct: number;
  yPct: number;
  /** Edits measured (photoEdits.ts, at the weakest intensity) to be clearly visible at this spot. */
  fx: PhotoPackEffect[];
  /** clone only: where the replacement patch is copied from, relative to the spot (% of width / height). */
  dxPct?: number;
  dyPct?: number;
}

export interface PhotoPackScene {
  id: string;
  name: string;
  emoji: string;
  src: string;
  credit: string;
  pool: PhotoPackSpot[];
}

export const PHOTO_PACK: PhotoPackScene[] = ${JSON.stringify(entries, null, 2)};
`;
  fs.writeFileSync(path.join(root, "src/games/spot-difference/photoPack.generated.ts"), ts);
}

/**
 * Busiest non-overlapping circles inside the 12–88% band, by summed Sobel
 * magnitude on a `gw`×`gh` greyscale grid (top `limit`), as % coords.
 */
export function detailCandidates(gray, gw, gh, limit) {
  const g = (x, y) => gray[Math.min(gh - 1, Math.max(0, y)) * gw + Math.min(gw - 1, Math.max(0, x))];
  const mag = new Float32Array(gw * gh);
  for (let y = 0; y < gh; y++)
    for (let x = 0; x < gw; x++) {
      const gx = g(x + 1, y - 1) + 2 * g(x + 1, y) + g(x + 1, y + 1) - g(x - 1, y - 1) - 2 * g(x - 1, y) - g(x - 1, y + 1);
      const gy = g(x - 1, y + 1) + 2 * g(x, y + 1) + g(x + 1, y + 1) - g(x - 1, y - 1) - 2 * g(x, y - 1) - g(x + 1, y - 1);
      mag[y * gw + x] = Math.hypot(gx, gy);
    }
  const rPx = (R_PCT / 100) * gh;
  const cands = [];
  for (let cy = Math.ceil(gh * 0.13); cy <= gh * 0.87; cy += 2)
    for (let cx = Math.ceil(gw * 0.13); cx <= gw * 0.87; cx += 2) {
      let s = 0;
      let n = 0;
      for (let y = Math.floor(cy - rPx); y <= cy + rPx; y++)
        for (let x = Math.floor(cx - rPx); x <= cx + rPx; x++) {
          if ((x - cx) ** 2 + (y - cy) ** 2 > rPx * rPx) continue;
          s += mag[y * gw + x];
          n++;
        }
      cands.push({ xPct: +((cx / gw) * 100).toFixed(1), yPct: +((cy / gh) * 100).toFixed(1), score: s / n });
    }
  cands.sort((a, b) => b.score - a.score);
  return pickApart(cands, limit).map(({ xPct, yPct }) => ({ xPct, yPct }));
}

/** Greedy: keep spots in order, skipping any that would overlap one already kept (distance in 4:3 pixel space). */
export function pickApart(spots, limit) {
  const minDist = R_PCT * 2.3; // in % of the shorter side
  const kept = [];
  for (const c of spots) {
    if (kept.length >= limit) break;
    if (kept.every((p) => Math.hypot(((p.xPct - c.xPct) * 4) / 3, p.yPct - c.yPct) >= minDist)) kept.push(c);
  }
  return kept;
}
