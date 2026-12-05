// Builds the "📷 실사 사진" stage pack for 틀린 그림 찾기.
//   node scripts/spot-photos/build.mjs <cacheDir>
// For every entry in picks.json (CC0 / public-domain Wikimedia Commons
// photos picked from fetch.mjs contact sheets) it
//   1. downloads a 1600px rendition (cached in <cacheDir>/raw),
//   2. crops it to the board's 4:3 frame -> public/spot-difference/photos/<id>.webp (1200x900),
//   3. scores local detail (Sobel edge energy) and keeps the busiest
//      non-overlapping circles as that photo's difference-candidate pool, so
//      seeded diffs land on objects instead of flat sky or wall,
// and rewrites src/games/spot-difference/photoPack.generated.ts.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const [cacheDir] = process.argv.slice(2);
if (!cacheDir) throw new Error("usage: build.mjs <cacheDir>");
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
const root = path.resolve(here, "../..");
const picks = JSON.parse(fs.readFileSync(path.join(here, "picks.json")));
const names = JSON.parse(fs.readFileSync(path.join(here, "names.json")));
const UA = "boardgame-spot-photos/1.0 (https://www.mediawiki.org/wiki/API:Etiquette)";
const OUT_W = 1200;
const OUT_H = 900;
const GW = 160; // analysis grid
const GH = 120;
const R_PCT = 6.5; // spot radius, % of the image's shorter side (= PhotoStageCanvas convention)
const POOL = 12;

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

/** Busiest non-overlapping circles inside the 12–88% band, by summed Sobel magnitude. */
async function detailPool(buf) {
  const { data } = await sharp(buf).resize(GW, GH).greyscale().raw().toBuffer({ resolveWithObject: true });
  const g = (x, y) => data[Math.min(GH - 1, Math.max(0, y)) * GW + Math.min(GW - 1, Math.max(0, x))];
  const mag = new Float32Array(GW * GH);
  for (let y = 0; y < GH; y++)
    for (let x = 0; x < GW; x++) {
      const gx = g(x + 1, y - 1) + 2 * g(x + 1, y) + g(x + 1, y + 1) - g(x - 1, y - 1) - 2 * g(x - 1, y) - g(x - 1, y + 1);
      const gy = g(x - 1, y + 1) + 2 * g(x, y + 1) + g(x + 1, y + 1) - g(x - 1, y - 1) - 2 * g(x, y - 1) - g(x + 1, y - 1);
      mag[y * GW + x] = Math.hypot(gx, gy);
    }
  const rPx = (R_PCT / 100) * GH;
  const cands = [];
  for (let cy = Math.ceil(GH * 0.13); cy <= GH * 0.87; cy += 2)
    for (let cx = Math.ceil(GW * 0.13); cx <= GW * 0.87; cx += 2) {
      let s = 0;
      let n = 0;
      for (let y = Math.floor(cy - rPx); y <= cy + rPx; y++)
        for (let x = Math.floor(cx - rPx); x <= cx + rPx; x++) {
          if ((x - cx) ** 2 + (y - cy) ** 2 > rPx * rPx) continue;
          s += mag[y * GW + x];
          n++;
        }
      cands.push({ xPct: (cx / GW) * 100, yPct: (cy / GH) * 100, score: s / n });
    }
  cands.sort((a, b) => b.score - a.score);
  // Distance in pixel space (4:3), so the "no overlap" rule matches what players see.
  const pool = [];
  const minDist = R_PCT * 2.3; // in % of the shorter side
  for (const c of cands) {
    if (pool.length >= POOL) break;
    const ok = pool.every((p) => Math.hypot(((p.xPct - c.xPct) * 4) / 3, p.yPct - c.yPct) >= minDist);
    if (ok) pool.push(c);
  }
  return pool.map((p) => ({ xPct: +p.xPct.toFixed(1), yPct: +p.yPct.toFixed(1) }));
}

// ---------------------------------------------------------------------------
// Which edits would actually be *visible* at each pool spot. A recolor on a
// white bowl or a mirror of a symmetric jar changes nothing a player can see,
// so each spot keeps only the effects whose mean per-channel change inside the
// circle clears VISIBLE (0–255). Clone also stores its best source offset.
// Mirrors PhotoStageCanvas.tsx's realistic effects (approximately — feathering
// is ignored; only the inner 80% of the circle is measured).
// ---------------------------------------------------------------------------
const AW = 400;
const AH = 300;
const VISIBLE = 22;
const ENLARGE = 1.35;
const ROTATE_DEG = 40;

async function effectVisibility(buf, pool) {
  const { data } = await sharp(buf).resize(AW, AH).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = (x, y) => {
    const xi = Math.min(AW - 1, Math.max(0, Math.round(x)));
    const yi = Math.min(AH - 1, Math.max(0, Math.round(y)));
    const o = (yi * AW + xi) * 3;
    return [data[o], data[o + 1], data[o + 2]];
  };
  const r = (R_PCT / 100) * AH;
  return pool.map((spot) => {
    const cx = (spot.xPct / 100) * AW;
    const cy = (spot.yPct / 100) * AH;
    const pts = [];
    for (let y = -r; y <= r; y += 1.5) for (let x = -r; x <= r; x += 1.5) if (x * x + y * y <= (r * 0.8) ** 2) pts.push([x, y]);
    const diff = (map) => {
      let s = 0;
      for (const [x, y] of pts) {
        const a = px(cx + x, cy + y);
        const [sx, sy] = map(x, y);
        const b = px(cx + sx, cy + sy);
        s += (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 3;
      }
      return s / pts.length;
    };
    const fx = [];
    // mirror (flip horizontally around cx)
    if (diff((x, y) => [-x, y]) > VISIBLE) fx.push("mirror");
    // enlarge (sample closer to the centre)
    if (diff((x, y) => [x / ENLARGE, y / ENLARGE]) > VISIBLE) fx.push("enlarge");
    // rotate
    const th = (ROTATE_DEG * Math.PI) / 180;
    if (diff((x, y) => [x * Math.cos(th) - y * Math.sin(th), x * Math.sin(th) + y * Math.cos(th)]) > VISIBLE) fx.push("rotate");
    // recolor rotates only the *object* (pixels unlike the rim colour, same
    // weighting as PhotoStageCanvas's objectWeight) and needs colour to rotate:
    // mean of weight × saturation over the circle.
    const rim = [0, 0, 0];
    let rn = 0;
    for (let y = -r; y <= r; y += 1) for (let x = -r; x <= r; x += 1) {
      const d = Math.hypot(x, y);
      if (d < r * 0.85 || d > r) continue;
      const c = px(cx + x, cy + y);
      rim[0] += c[0]; rim[1] += c[1]; rim[2] += c[2]; rn++;
    }
    for (let k = 0; k < 3; k++) rim[k] /= rn || 1;
    let sat = 0;
    for (const [x, y] of pts) {
      const [R, G, B] = px(cx + x, cy + y);
      const mx = Math.max(R, G, B);
      const w = Math.min(1, Math.max(0, ((Math.abs(R - rim[0]) + Math.abs(G - rim[1]) + Math.abs(B - rim[2])) / 3 - 18) / 30));
      sat += w * (mx === 0 ? 0 : (mx - Math.min(R, G, B)) / mx);
    }
    if (sat / pts.length > 0.14) fx.push("recolor");
    // clone: best of 8 directions at 2.3r whose source circle stays inside the frame
    let best = null;
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const dx = Math.cos(a) * r * 2.3;
      const dy = Math.sin(a) * r * 2.3;
      if (cx + dx - r < 0 || cx + dx + r > AW || cy + dy - r < 0 || cy + dy + r > AH) continue;
      const d = diff((x, y) => [x + dx, y + dy]);
      if (!best || d > best.d) best = { d, dx, dy };
    }
    const out = { ...spot, fx };
    if (best && best.d > VISIBLE * 1.2) {
      fx.push("clone");
      out.dxPct = +((best.dx / AW) * 100).toFixed(1);
      out.dyPct = +((best.dy / AH) * 100).toFixed(1);
    }
    return out;
  });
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
  const pool = (await effectVisibility(cropped, await detailPool(cropped))).filter((s) => s.fx.length > 0);
  entries.push({ id: meta.id, name: meta.name, emoji: meta.emoji, src: `/spot-difference/photos/${meta.id}.webp`, credit: `${p.artist} · ${p.license} · Wikimedia Commons`, pool });
  console.log(meta.id, pool.length, pool.map((s) => s.fx.join("+")).join(" "));
}

const ts = `// Generated by scripts/spot-photos/build.mjs — do not edit by hand.
// CC0 / public-domain photos from Wikimedia Commons (credits in CREDITS.md).
// \`pool\`: busiest non-overlapping detail regions (% coords, radius PHOTO_PACK_R_PCT) — each stage draws its diffs from these.

export const PHOTO_PACK_R_PCT = ${R_PCT};

export type PhotoPackEffect = "mirror" | "enlarge" | "rotate" | "recolor" | "clone";

export interface PhotoPackSpot {
  xPct: number;
  yPct: number;
  /** Edits measured to be clearly visible at this spot (build-time). */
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
