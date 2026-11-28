// Turn the picks into lobby poster art:
//   node scripts/poster-photos/build.mjs <outDir>
// <outDir>/picks.json = { "<gameId>": <candidate index> | { "i": n, "pos": "top" } }
// Originals are cached in <outDir>/raw/. Writes public/posters/photos/<id>.webp
// (480×640, smart crop + game-poster treatment from style.mjs), the id list
// in src/constants/posterPhotos.ts and the source table in CREDITS.md.
import fs from "node:fs";
import path from "node:path";
import { stylize } from "./style.mjs";

const outDir = process.argv[2];
const root = path.resolve(new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const meta = JSON.parse(fs.readFileSync(path.join(outDir, "candidates.json")));
const picks = JSON.parse(fs.readFileSync(path.join(outDir, "picks.json")));
const UA = "boardgame-poster-photos/1.0 (lobby art picker; https://www.mediawiki.org/wiki/API:Etiquette)";
const dest = path.join(root, "public/posters/photos");
const colors = JSON.parse(fs.readFileSync(new URL("./colors.json", import.meta.url)));
const rawDir = path.join(outDir, "raw");
fs.mkdirSync(rawDir, { recursive: true });
fs.mkdirSync(dest, { recursive: true });

const rows = [];
for (const [id, pick] of Object.entries(picks).sort()) {
  const { i, pos } = typeof pick === "number" ? { i: pick } : pick;
  const c = meta[id].picks[i];
  const file = path.join(dest, `${id}.webp`);
  const raw = path.join(rawDir, `${id}-${i}.img`);
  if (!fs.existsSync(raw)) {
    const name = c.title.replace(/^File:/, "");
    const src = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(name)}?width=1200`;
    for (let t = 0; t < 4 && !fs.existsSync(raw); t++) {
      const r = await fetch(src, { headers: { "User-Agent": UA } });
      if (r.ok) fs.writeFileSync(raw, Buffer.from(await r.arrayBuffer()));
      else await new Promise((ok) => setTimeout(ok, 4000 * (t + 1)));
    }
    if (!fs.existsSync(raw)) { console.error("FAILED", id); continue; }
  }
  fs.writeFileSync(file, await stylize(fs.readFileSync(raw), id, colors[id], pos));
  rows.push({ id, c });
  console.log(id, fs.statSync(file).size);
}

// posterPhotos.ts id list
const ts = path.join(root, "src/constants/posterPhotos.ts");
const src = fs.readFileSync(ts, "utf8").replace(
  /const PHOTO_IDS: ReadonlySet<GameId> = new Set<GameId>\(\[[\s\S]*?\]\);/,
  `const PHOTO_IDS: ReadonlySet<GameId> = new Set<GameId>([\n${rows.map((r) => `  "${r.id}",`).join("\n")}\n]);`,
);
fs.writeFileSync(ts, src);

// CREDITS.md section
const cred = path.join(root, "CREDITS.md");
const head = "## 이미지 (로비 게임 카드 사진)";
const esc = (s) => String(s).replace(/\|/g, "\|").replace(/\s+/g, " ").trim();
const table = [
  head,
  "",
  "[src/constants/posterPhotos.ts](src/constants/posterPhotos.ts)가 로비 포스터 카드에 쓰는 게임별 대표 사진",
  "(`public/posters/photos/<게임 id>.webp`, 480×640으로 잘라 다시 인코딩). 모두 Wikimedia Commons의 CC0/퍼블릭 도메인",
  "파일이라 표기 의무는 없지만 출처를 기록해 둡니다. 알아볼 수 있는 인물·상표·로고가 없는 사진만 골랐습니다.",
  "고르는 도구: `scripts/poster-photos/` (fetch.mjs → 후보 시트 → picks.json → build.mjs).",
  "",
  "| 게임 id | 원본 | 작가 | 라이선스 |",
  "|---|---|---|---|",
  ...rows.map(({ id, c }) => `| \`${id}\` | ${c.landing} | ${esc(c.artist || "-").slice(0, 60)} | ${c.license} |`),
  "",
].join("\n");
let md = fs.readFileSync(cred, "utf8");
const at = md.indexOf(head);
if (at === -1) md = md.trimEnd() + "\n\n" + table;
else {
  const next = md.indexOf("\n## ", at + head.length);
  md = md.slice(0, at) + table + (next === -1 ? "" : "\n" + md.slice(next + 1));
}
fs.writeFileSync(cred, md);
console.log(rows.length, "photos");
