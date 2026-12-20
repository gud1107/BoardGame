import { describe, expect, it } from "vitest";
import { applyPhotoEdits, editRadiusPx, EDIT_R_FRAC, type PhotoEditSpot } from "./photoEdits";
import { PHOTO_PACK, PHOTO_PACK_R_PCT } from "./photoPack.generated";

const W = 120;
const H = 90;

/** Every pixel a different colour, so any copy from elsewhere is detectable. */
function noisy(): Uint8ClampedArray {
  const p = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    p[i * 4] = (i * 37) % 256;
    p[i * 4 + 1] = (i * 91) % 256;
    p[i * 4 + 2] = (i * 53) % 256;
    p[i * 4 + 3] = 255;
  }
  return p;
}

const spot = (effect: string, extra: Partial<PhotoEditSpot> = {}): PhotoEditSpot => ({ xPct: 50, yPct: 50, rPct: PHOTO_PACK_R_PCT, effect, intensity: 0.7, ...extra });

describe("📷 photo edits", () => {
  it("only touches pixels inside the small edit radius, well within the click radius", () => {
    const src = noisy();
    for (const effect of ["mirror", "turn", "recolor", "clone"]) {
      const s = spot(effect, effect === "clone" ? { dxPct: 15, dyPct: 0 } : {});
      const out = applyPhotoEdits(src, W, H, [s]);
      const r = editRadiusPx(s, W, H);
      let changed = 0;
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          if (out[i] === src[i] && out[i + 1] === src[i + 1] && out[i + 2] === src[i + 2]) continue;
          changed++;
          expect(Math.hypot(x - W / 2, y - H / 2)).toBeLessThanOrEqual(r + 1);
        }
      expect(changed, effect).toBeGreaterThan(0);
    }
    expect(EDIT_R_FRAC).toBeLessThan(1);
  });

  it("copies pixels 1:1 in the solid core (no resampling blur)", () => {
    const src = noisy();
    const out = applyPhotoEdits(src, W, H, [spot("turn")]);
    const cx = Math.round(W / 2);
    const cy = Math.round(H / 2);
    for (const [x, y] of [[cx + 1, cy], [cx - 2, cy + 1], [cx, cy - 2]]) {
      const i = (y * W + x) * 4;
      const j = ((2 * cy - y) * W + (2 * cx - x)) * 4;
      expect([out[i], out[i + 1], out[i + 2]]).toEqual([src[j], src[j + 1], src[j + 2]]);
    }
  });

  it("the shipped pack only uses the edits the renderer knows", () => {
    for (const p of PHOTO_PACK) for (const s of p.pool) for (const f of s.fx) expect(["mirror", "turn", "recolor", "clone"]).toContain(f);
  });
});
