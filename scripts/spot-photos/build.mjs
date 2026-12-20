// Builds the "📷 실사 사진" stage pack for 틀린 그림 찾기.
//   node scripts/spot-photos/build.mjs <cacheDir>
// For every entry in picks.json (CC0 / public-domain Wikimedia Commons
// photos picked from fetch.mjs contact sheets) it
//   1. downloads a 1600px rendition (cached in <cacheDir>/raw),
//   2. crops it to the board's 4:3 frame -> public/spot-difference/photos/<id>.webp (1200x900),
//   3. scores local detail (Sobel edge energy), runs the game's own edits
//      (photoEdits.ts, via pack.mjs) on the busiest regions and keeps up to
//      POOL non-overlapping ones where an edit shows without a visible seam,
// and rewrites src/games/spot-difference/photoPack.generated.ts.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { detailCandidates, pickApart, R_PCT, scorePool, writeGenerated } from "./pack.mjs";

const [cacheDir] = process.argv.slice(2);
if (!cacheDir) throw new Error("usage: build.mjs <cacheDir>");
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
const root = path.resolve(here, "../..");
const picks = JSON.parse(fs.readFileSync(path.join(here, "picks.json")));
const names = JSON.parse(fs.readFileSync(path.join(here, "names.json")));
const UA = "boardgame-spot-photos/1.0 (https://www.mediawiki.org/wiki/API:Etiquette)";
const OUT_W = 1200;
const OUT_H = 900;
const POOL = 12;
const CANDIDATES = 40;

fs.mkdirSync(path.join(cacheDir, "raw"), { recursive: true });
fs.mkdirSync(path.join(root, "public/spot-difference/photos"), { recursive: true });
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function download(title, file) {
  if (fs.existsSync(file)) return;
  const name = title.replace(/^File:/, "");
  const url = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(name)}?width=1600`;
  for (let t = 0; t < 4; t++) {
    const r = await fetch(url, { headers: { "User-Agent": UA } });
    if (r.status === 429) { await sleep(4000 * (t + 1)); continue; }
    if (!r.ok) throw new Error(`${r.status} ${name}`);
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    return;
  }
  throw new Error(`429 ${name}`);
}

const entries = [];
for (const p of picks) {
  const meta = names[p.key];
  if (!meta) throw new Error(`names.json missing ${p.key}`);
  const raw = path.join(cacheDir, "raw", `${p.key}.img`);
  await download(p.title, raw);
  const cropped = await sharp(raw).rotate().resize(OUT_W, OUT_H, { fit: "cover", position: meta.pos ?? "attention" }).toBuffer();
  await sharp(cropped).webp({ quality: 76 }).toFile(path.join(root, "public/spot-difference/photos", `${meta.id}.webp`));
  // Spots where no edit would show are dropped; the engine needs >= 5 left.
  const { data, info } = await sharp(cropped).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const rgba = new Uint8ClampedArray(data.buffer, data.byteOffset, data.length);
  const gray = await sharp(cropped).resize(160, 120).greyscale().raw().toBuffer();
  const pool = pickApart(scorePool(rgba, info.width, info.height, detailCandidates(gray, 160, 120, CANDIDATES)), POOL);
  entries.push({ id: meta.id, name: meta.name, emoji: meta.emoji, src: `/spot-difference/photos/${meta.id}.webp`, credit: `${p.artist} · ${p.license} · Wikimedia Commons`, pool });
  console.log(meta.id, pool.length, pool.map((s) => s.fx.join("+")).join(" "));
}

writeGenerated(root, entries);

// Contact sheet with the pools drawn, for a visual check.
const thumbs = [];
for (const [i, e] of entries.entries()) {
  const circles = e.pool.map((q, k) => `<circle cx="${(q.xPct / 100) * 400}" cy="${(q.yPct / 100) * 300}" r="${(R_PCT / 100) * 300}" fill="none" stroke="#ff0" stroke-width="2"/><text x="${(q.xPct / 100) * 400 - 4}" y="${(q.yPct / 100) * 300 + 5}" fill="#ff0" font-size="13" font-family="Arial">${k}</text>`).join("");
  const svg = Buffer.from(`<svg width="400" height="300">${circles}<text x="6" y="20" fill="#fff" font-size="16" font-family="Arial" stroke="#000" stroke-width="0.6">${e.id}</text></svg>`);
  const img = await sharp(path.join(root, "public", e.src)).resize(400, 300).composite([{ input: svg }]).toBuffer();
  thumbs.push({ input: img, left: (i % 4) * 405, top: Math.floor(i / 4) * 305 });
}
await sharp({ create: { width: 4 * 405, height: Math.ceil(entries.length / 4) * 305, channels: 3, background: "#222" } })
  .composite(thumbs).jpeg({ quality: 70 }).toFile(path.join(cacheDir, "pool-sheet.jpg"));
console.log("done", entries.length);
