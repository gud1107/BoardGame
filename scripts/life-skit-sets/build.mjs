// Build the 인생 상황극 stage backdrops (public/images/life-skit/sets/<set>.webp, 1600×800) from
// CC0 / public-domain Wikimedia Commons photos picked out of fetch.mjs's contact sheets.
//   node scripts/life-skit-sets/build.mjs <outDir>      (<outDir> = the fetch.mjs output: candidates.json)
// `y` = where the 2:1 crop sits vertically (0 top … 1 bottom); `grade` = a light colour pass so the
// photo reads as a lit stage backdrop behind the actors, not a snapshot.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const PICKS = {
  hut: { from: "hut-c", i: 2, y: 0.55 },
  hanok: { from: "hut-b", i: 4, y: 0.6 },
  palace: { from: "palace-a", i: 0, y: 0.3 },
  market: { from: "market-a", i: 0, y: 0.55 },
  office: { from: "office-b", i: 2, y: 0.5 },
  home: { from: "home-a", i: 0, y: 0.55 },
  school: { from: "school-b", i: 1, y: 0.5 },
  street: { from: "street-a", i: 3, y: 0.45 },
  stage: { from: "stage-a", i: 3, y: 0.4 },
};
const [outDir] = process.argv.slice(2);
if (!outDir) throw new Error("usage: build.mjs <outDir>");
const meta = JSON.parse(fs.readFileSync(path.join(outDir, "candidates.json")));
const UA = "boardgame-life-skit-sets/1.0 (stage backdrop builder; https://www.mediawiki.org/wiki/API:Etiquette)";
const dest = new URL("../../public/images/life-skit/sets/", import.meta.url);
fs.mkdirSync(dest, { recursive: true });
fs.mkdirSync(path.join(outDir, "raw"), { recursive: true });
const rows = [];
for (const [set, { from, i, y }] of Object.entries(PICKS)) {
  const p = meta[from].picks[i];
  const raw = path.join(outDir, "raw", `${set}.jpg`);
  if (!fs.existsSync(raw)) {
    const r = await fetch(p.url, { headers: { "User-Agent": UA } });
    if (!r.ok) throw new Error(`${r.status} ${p.url}`);
    fs.writeFileSync(raw, Buffer.from(await r.arrayBuffer()));
  }
  const buf = await sharp(raw).rotate().toBuffer();
  const { width: w, height: h } = await sharp(buf).metadata();
  const cw = Math.min(w, h * 2);
  const ch = Math.floor(cw / 2);
  const top = Math.round((h - ch) * y);
  await sharp(buf)
    .extract({ left: Math.round((w - cw) / 2), top, width: cw, height: ch })
    .resize(1600, 800)
    .modulate({ saturation: 1.06 })
    .webp({ quality: 78 })
    .toFile(new URL(`${set}.webp`, dest).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  rows.push(`| \`${set}.webp\` | ${p.landing ?? `https://commons.wikimedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, "_"))}`} | ${p.artist} | ${p.license} |`);
  console.log(set, "ok");
}
console.log(rows.join("\n"));
