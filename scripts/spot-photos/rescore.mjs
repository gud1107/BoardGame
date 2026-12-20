// Re-measures which edits show at each pool spot of the committed photos
// (public/spot-difference/photos/*.webp) and rewrites photoPack.generated.ts —
// no downloads. Spots already in the pack are re-judged first; if fewer than
// POOL pass, the next-busiest regions of the photo fill in. Run after changing src/games/spot-difference/photoEdits.ts:
//   node scripts/spot-photos/rescore.mjs [sheetDir]
// With sheetDir, also writes before/after crops of every edit for a visual check.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { PHOTO_PACK } from "../../src/games/spot-difference/photoPack.generated.ts";
import { applyPhotoEdits, editRadiusPx } from "../../src/games/spot-difference/photoEdits.ts";
import { detailCandidates, pickApart, R_PCT, scorePool, writeGenerated } from "./pack.mjs";

const POOL = 12;
const CANDIDATES = 40;

const [sheetDir] = process.argv.slice(2);
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
const root = path.resolve(here, "../..");

const entries = [];
const tiles = [];
for (const scene of PHOTO_PACK) {
  const file = path.join(root, "public", scene.src);
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const rgba = new Uint8ClampedArray(data.buffer, data.byteOffset, data.length);
  const gray = await sharp(file).resize(160, 120).greyscale().raw().toBuffer();
  const fresh = detailCandidates(gray, 160, 120, CANDIDATES);
  const passed = scorePool(rgba, info.width, info.height, [...scene.pool, ...fresh]);
  const pool = pickApart(passed, POOL);
  entries.push({ ...scene, pool });
  console.log(scene.id, pool.length, pool.map((s) => s.fx.join("+")).join(" "));

  if (sheetDir) {
    for (const [k, s] of pool.entries()) {
      for (const effect of s.fx) {
        const spot = { ...s, rPct: R_PCT, effect, intensity: 0.75 };
        const edited = applyPhotoEdits(rgba, info.width, info.height, [spot]);
        const r = Math.ceil(editRadiusPx(spot, info.width, info.height) * 2.2);
        const left = Math.max(0, Math.min(info.width - 2 * r, Math.round((s.xPct / 100) * info.width) - r));
        const top = Math.max(0, Math.min(info.height - 2 * r, Math.round((s.yPct / 100) * info.height) - r));
        const crop = (buf) => sharp(Buffer.from(buf.buffer, buf.byteOffset, buf.length), { raw: { width: info.width, height: info.height, channels: 4 } }).extract({ left, top, width: 2 * r, height: 2 * r }).resize(160, 160).png().toBuffer();
        tiles.push({ label: `${scene.id}#${k} ${effect}`, a: await crop(rgba), b: await crop(edited) });
      }
    }
  }
}
writeGenerated(root, entries);

if (sheetDir) {
  fs.mkdirSync(sheetDir, { recursive: true });
  const perSheet = 40; // 4 columns of before|after pairs, 10 rows
  for (let s = 0; s * perSheet < tiles.length; s++) {
    const part = tiles.slice(s * perSheet, (s + 1) * perSheet);
    const comp = [];
    for (const [i, t] of part.entries()) {
      const x = (i % 4) * 340;
      const y = Math.floor(i / 4) * 185;
      const label = Buffer.from(`<svg width="330" height="18"><text x="2" y="14" fill="#fff" font-size="13" font-family="Arial">${t.label}</text></svg>`);
      comp.push({ input: label, left: x, top: y }, { input: t.a, left: x, top: y + 20 }, { input: t.b, left: x + 165, top: y + 20 });
    }
    await sharp({ create: { width: 4 * 340, height: Math.ceil(part.length / 4) * 185, channels: 3, background: "#222" } })
      .composite(comp)
      .jpeg({ quality: 80 })
      .toFile(path.join(sheetDir, `edits-${s}.jpg`));
  }
  console.log("sheets", Math.ceil(tiles.length / perSheet), "→", sheetDir);
}
console.log("done", entries.length);
