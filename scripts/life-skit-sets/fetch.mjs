// Search Wikimedia Commons for CC0 / public-domain photos that fit each
// game's theme (queries.json), save candidate thumbnails + metadata, and
// build labelled contact sheets so a person can pick one per game.
// Commons holds thousands of CC0 Unsplash imports ("... (Unsplash).jpg"),
// so each query first tries "<q> Unsplash", then the plain query.
//   node scripts/poster-photos/fetch.mjs <outDir> [id ...]
// <outDir>/requery.json ({id: "new query"}) overrides queries.json.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const [outDir, ...only] = process.argv.slice(2);
if (!outDir) throw new Error("usage: fetch.mjs <outDir> [id ...]");
const queries = JSON.parse(fs.readFileSync(new URL("./queries.json", import.meta.url)));
const reqPath = path.join(outDir, "requery.json");
const overrides = fs.existsSync(reqPath) ? JSON.parse(fs.readFileSync(reqPath)) : {};
const ids = only.length ? only : Object.keys(queries);
const UA = "boardgame-life-skit-sets/1.0 (lobby art picker; https://www.mediawiki.org/wiki/API:Etiquette)";
const N = 8;
const FREE = /^(CC0|Public domain)$/i;
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
fs.mkdirSync(path.join(outDir, "thumbs"), { recursive: true });

async function search(q) {
  const u = new URL("https://commons.wikimedia.org/w/api.php");
  u.search = new URLSearchParams({
    action: "query", format: "json", generator: "search", gsrnamespace: "6", gsrsearch: `${q} filetype:bitmap`, gsrlimit: "40",
    prop: "imageinfo", iiprop: "url|size|extmetadata", iiextmetadatafilter: "LicenseShortName|Artist", iiurlwidth: "640",
  });
  for (let t = 0; t < 4; t++) {
    const r = await fetch(u, { headers: { "User-Agent": UA } });
    if (r.status === 429) { await sleep(5000 * (t + 1)); continue; }
    if (!r.ok) throw new Error(`${r.status} ${q}`);
    const j = await r.json();
    const pages = Object.values(j.query?.pages ?? {}).sort((a, b) => a.index - b.index);
    return pages
      .map((p) => ({ title: p.title, ii: p.imageinfo?.[0] }))
      .filter(({ ii }) => ii && FREE.test(ii.extmetadata?.LicenseShortName?.value ?? "") && ii.width >= 1400 && ii.width > ii.height * 1.2);
  }
  throw new Error(`429 ${q}`);
}

const metaPath = path.join(outDir, "candidates.json");
const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath)) : {};
for (const id of ids) {
  const q = overrides[id] ?? queries[id];
  let res = [];
  try {
    const seen = new Set();
    for (const x of [...(await search(`${q} Unsplash`)), ...(await search(q))]) if (!seen.has(x.title)) { seen.add(x.title); res.push(x); }
  } catch (e) { console.error(id, e.message); continue; }
  const picks = [];
  for (const { title, ii } of res) {
    if (picks.length >= N) break;
    try {
      const r = await fetch(ii.thumburl, { headers: { "User-Agent": UA } });
      if (!r.ok) continue;
      const file = path.join(outDir, "thumbs", `${id}-${picks.length}.jpg`);
      await sharp(Buffer.from(await r.arrayBuffer())).resize(320, 180, { fit: "cover" }).jpeg({ quality: 70 }).toFile(file);
      const artist = (ii.extmetadata?.Artist?.value ?? "").replace(/<[^>]+>/g, "").trim();
      picks.push({ i: picks.length, title, url: ii.url, landing: ii.descriptionurl, artist, license: ii.extmetadata.LicenseShortName.value, w: ii.width, h: ii.height });
    } catch {}
  }
  meta[id] = { q, picks };
  console.log(id, picks.length);
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 1));
}

// contact sheets: 6 games per sheet, up to 8 candidates per row
const all = ids.filter((id) => meta[id]);
const sheetDir = path.join(outDir, only.length ? "resheets" : "sheets");
fs.rmSync(sheetDir, { recursive: true, force: true });
fs.mkdirSync(sheetDir, { recursive: true });
for (let s = 0; s * 6 < all.length; s++) {
  const rows = all.slice(s * 6, s * 6 + 6);
  const comps = [];
  rows.forEach((id, r) => {
    const label = `<svg width="120" height="180"><text x="4" y="80" font-size="15" fill="#fff" font-family="Arial">${id.slice(0, 14)}</text><text x="4" y="100" font-size="15" fill="#fff" font-family="Arial">${id.slice(14, 28)}</text></svg>`;
    comps.push({ input: Buffer.from(label), left: 0, top: r * 200 });
    for (const p of meta[id].picks) {
      comps.push({ input: path.join(outDir, "thumbs", `${id}-${p.i}.jpg`), left: 120 + p.i * 325, top: r * 200 + 20 });
      comps.push({ input: Buffer.from(`<svg width="30" height="20"><text x="2" y="16" font-size="16" fill="#ff0" font-family="Arial">${p.i}</text></svg>`), left: 120 + p.i * 325, top: r * 200 });
    }
  });
  await sharp({ create: { width: 120 + N * 325, height: rows.length * 200, channels: 3, background: "#222" } })
    .composite(comps).jpeg({ quality: 70 }).toFile(path.join(sheetDir, `sheet-${String(s).padStart(2, "0")}.jpg`));
}
