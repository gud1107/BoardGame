// Landscape share-preview cards (Open Graph, 1200×630) for every game (2026-12-25).
//
//   node scripts/og-images/build.mjs [id ...]   (no ids = every playable game + hub)
//   node scripts/og-images/build.mjs hub        (only the site-wide card)
//
// KakaoTalk/Discord/X crop portrait images into a letterboxed square, so the
// 480×600 captures made poor link previews. Each card here: the game's real
// capture (public/posters/<id>.webp) blurred as the backdrop and framed on the
// right, the game name, its poster tagline, players · play time and a
// "링크 누르면 바로 입장" call-to-action on the left, tinted with the game's
// colors (scripts/poster-photos/colors.json, else its thumbnail colors).
// Games with no capture get a gradient card with the same text.
//
// Writes public/og/<id>.jpg and src/constants/ogImages.generated.ts (the ids
// that have a card — games/[gameId]/layout.tsx falls back to the capture for
// any other id). Text is rendered by librsvg through sharp with the system's
// "Noto Sans KR" (SIL OFL; installed with Windows 11), so run it on a machine
// that has that font. Rerun for a game when its capture, name or tagline changes.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { GAME_REGISTRY } from "../../src/games/registry.ts";
import { getPosterTagline } from "../../src/constants/posterTaglines.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const OUT_DIR = path.join(root, "public/og");
const LIST = path.join(root, "src/constants/ogImages.generated.ts");
const W = 1200;
const H = 630;
const FONT = "Noto Sans KR";

const colors = JSON.parse(fs.readFileSync(path.join(root, "scripts/poster-photos/colors.json"), "utf8"));

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Rough advance width in em: Hangul/CJK full, ASCII narrow. Good enough for wrapping. */
function emWidth(text) {
  let w = 0;
  for (const ch of text) {
    if (ch === " ") w += 0.28;
    else if (/[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch)) w += 0.98;
    else if (/[A-Z0-9]/.test(ch)) w += 0.64;
    else w += 0.52;
  }
  return w;
}

/** Greedy wrap at spaces (or anywhere for long unbroken runs) into ≤ maxLines lines. */
function wrap(text, size, maxWidth, maxLines) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (const word of words) {
    const next = cur ? `${cur} ${word}` : word;
    if (emWidth(next) * size <= maxWidth) {
      cur = next;
      continue;
    }
    if (cur) lines.push(cur);
    cur = word;
    while (emWidth(cur) * size > maxWidth) {
      let cut = cur.length;
      while (cut > 1 && emWidth(cur.slice(0, cut)) * size > maxWidth) cut--;
      lines.push(cur.slice(0, cut));
      cur = cur.slice(cut);
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last.length > 1 && emWidth(`${last}…`) * size > maxWidth) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last}…`;
    return kept;
  }
  return lines;
}

/** Largest title size (92→56) that fits in ≤ 2 lines. */
function fitTitle(name, maxWidth) {
  for (let size = 92; size >= 56; size -= 4) {
    const lines = wrap(name, size, maxWidth, 3);
    if (lines.length === 1 || (lines.length === 2 && size <= 80)) return { size, lines };
  }
  return { size: 56, lines: wrap(name, 56, maxWidth, 2) };
}

function playersLabel(p) {
  return p.min === p.max ? `${p.min}인` : `${p.min}~${p.max}인`;
}
function timeLabel(t) {
  return t.minMinutes === t.maxMinutes ? `${t.minMinutes}분` : `${t.minMinutes}~${t.maxMinutes}분`;
}

function overlaySvg(game, [ca, cb], hasPoster) {
  const textW = hasPoster ? 600 : 1000;
  const x = 72;
  const title = fitTitle(game.name, textW);
  const tagSize = 34;
  const tagline = wrap(getPosterTagline(game), tagSize, textW, 2);
  const titleTop = 216;
  const titleLineH = Math.round(title.size * 1.16);
  const titleEnd = titleTop + titleLineH * (title.lines.length - 1);
  const tagTop = titleEnd + 64;
  const metaTop = tagTop + 48 * (tagline.length - 1) + 66;
  const meta = `${playersLabel(game.players)}  ·  ${timeLabel(game.playTime)}  ·  폰·PC 설치 없이`;
  const cta = "링크 누르면 바로 입장 →";
  const ctaW = Math.round(emWidth(cta) * 28 + 56);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs>
    <linearGradient id="shade" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#050505" stop-opacity="0.94"/>
      <stop offset="${hasPoster ? 0.55 : 0.8}" stop-color="#050505" stop-opacity="0.78"/>
      <stop offset="1" stop-color="#050505" stop-opacity="${hasPoster ? 0.35 : 0.6}"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.18" cy="0.12" r="0.75">
      <stop offset="0" stop-color="${ca}" stop-opacity="0.42"/>
      <stop offset="1" stop-color="${ca}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="bar" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${ca}"/>
      <stop offset="1" stop-color="${cb}"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#shade)"/>
  <rect width="${W}" height="${H}" fill="url(#glow)"/>
  <rect x="0" y="0" width="${W}" height="8" fill="url(#bar)"/>
  <g font-family="${FONT}">
    <rect x="${x}" y="64" width="196" height="46" rx="23" fill="#f59e0b" fill-opacity="0.16" stroke="#fbbf24" stroke-opacity="0.55"/>
    <text x="${x + 98}" y="95" text-anchor="middle" font-size="23" font-weight="700" fill="#fcd34d">보드게임 허브</text>
    ${title.lines
      .map((l, i) => `<text x="${x}" y="${titleTop + i * titleLineH}" font-size="${title.size}" font-weight="900" fill="#ffffff">${esc(l)}</text>`)
      .join("\n    ")}
    ${tagline
      .map((l, i) => `<text x="${x}" y="${tagTop + i * 48}" font-size="${tagSize}" font-weight="500" fill="#e7e5e4">${esc(l)}</text>`)
      .join("\n    ")}
    <text x="${x}" y="${metaTop}" font-size="28" font-weight="700" fill="#fbbf24">${esc(meta)}</text>
    <rect x="${x}" y="${H - 116}" width="${ctaW}" height="62" rx="31" fill="#fbbf24"/>
    <text x="${x + ctaW / 2}" y="${H - 75}" text-anchor="middle" font-size="28" font-weight="800" fill="#111111">${esc(cta)}</text>
  </g>
</svg>`;
}

const roundedMask = (w, h, r) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" fill="#fff"/></svg>`);

async function buildOne(game) {
  const capture = path.join(root, "public/posters", `${game.id}.webp`);
  const hasPoster = fs.existsSync(capture);
  const [ca, cb] = colors[game.id] ?? [game.thumbnail?.gradient?.[0] ?? "#f59e0b", game.thumbnail?.gradient?.[1] ?? "#1c1917"];
  let base;
  const layers = [];
  if (hasPoster) {
    base = sharp(capture).resize(W, H, { fit: "cover" }).blur(26).modulate({ brightness: 0.8, saturation: 1.25 });
    // Framed capture on the right, 4:5 like the source.
    const cw = 400;
    const ch = 500;
    const cx = W - cw - 64;
    const cy = Math.round((H - ch) / 2);
    const card = await sharp(capture)
      .resize(cw, ch, { fit: "cover" })
      .composite([{ input: roundedMask(cw, ch, 26), blend: "dest-in" }])
      .png()
      .toBuffer();
    const shadow = await sharp({ create: { width: cw + 80, height: ch + 80, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${cw + 80}" height="${ch + 80}"><rect x="40" y="52" width="${cw}" height="${ch}" rx="26" fill="#000" fill-opacity="0.75"/></svg>`) }])
      .blur(18)
      .png()
      .toBuffer();
    const ring = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${cw + 8}" height="${ch + 8}"><rect x="2" y="2" width="${cw + 4}" height="${ch + 4}" rx="29" fill="none" stroke="${ca}" stroke-opacity="0.9" stroke-width="3"/></svg>`,
    );
    layers.push({ input: Buffer.from(overlaySvg(game, [ca, cb], true)), top: 0, left: 0 });
    layers.push({ input: shadow, top: cy - 40, left: cx - 40 });
    layers.push({ input: card, top: cy, left: cx });
    layers.push({ input: ring, top: cy - 4, left: cx - 4 });
  } else {
    base = sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${ca}"/><stop offset="1" stop-color="${cb}"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/></svg>`,
      ),
    );
    layers.push({ input: Buffer.from(overlaySvg(game, [ca, cb], false)), top: 0, left: 0 });
  }
  const flat = await base.png().toBuffer();
  await sharp(flat)
    .composite(layers)
    .jpeg({ quality: 80, mozjpeg: true, chromaSubsampling: "4:2:0" })
    .toFile(path.join(OUT_DIR, `${game.id}.jpg`));
}

function wantedHub() {
  const args = process.argv.slice(2);
  return args.length === 0 || args.includes("hub");
}

/** Site-wide card (public/og/hub.jpg): lobby link previews. Three captures fanned on the right. */
async function buildHub() {
  const picks = ["five-cucumbers", "avalon", "mafia"].filter((id) => fs.existsSync(path.join(root, "public/posters", `${id}.webp`)));
  const fake = { name: "보드게임 허브", players: { min: 1, max: 10 }, playTime: { minMinutes: 5, maxMinutes: 60 } };
  const svg = overlaySvg({ ...fake, id: "__hub", description: "설치 없이 친구들과 바로 · 100종 넘게" }, ["#f59e0b", "#7c2d12"], true)
    .replace(/<rect x="72" y="64"[\s\S]*?보드게임 허브<\/text>/, "")
    .replace(/(font-size="28" font-weight="700" fill="#fbbf24">)[^<]*/, "$11~10명  ·  파티 · 추리 · 전략 · 실시간");
  const base = sharp({ create: { width: W, height: H, channels: 3, background: "#1a1208" } });
  const layers = [{ input: Buffer.from(svg), top: 0, left: 0 }];
  const cw = 270;
  const ch = 338;
  for (const [i, id] of picks.entries()) {
    const angle = [-8, 0, 8][i];
    // Mask first, rotate in a second pass: sharp runs rotate before composite.
    const masked = await sharp(path.join(root, "public/posters", `${id}.webp`))
      .resize(cw, ch, { fit: "cover" })
      .composite([{ input: roundedMask(cw, ch, 22), blend: "dest-in" }])
      .png()
      .toBuffer();
    const card = await sharp(masked).rotate(angle, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
    const { width, height } = await sharp(card).metadata();
    layers.push({ input: card, left: Math.round(660 + i * 140 - (width - cw) / 2), top: Math.round(H / 2 - height / 2 + (i === 1 ? -14 : 18)) });
  }
  await sharp(await base.png().toBuffer())
    .composite(layers)
    .jpeg({ quality: 80, mozjpeg: true })
    .toFile(path.join(OUT_DIR, "hub.jpg"));
}

fs.mkdirSync(OUT_DIR, { recursive: true });
if (wantedHub()) await buildHub();
const wanted = new Set(process.argv.slice(2).filter((a) => a !== "hub"));
const onlyHub = process.argv.length > 2 && wanted.size === 0;
const games = onlyHub ? [] : GAME_REGISTRY.filter((g) => g.playable && (wanted.size === 0 || wanted.has(g.id)));
for (const g of games) {
  await buildOne(g);
  process.stdout.write(".");
}
const ids = fs
  .readdirSync(OUT_DIR)
  .filter((f) => f.endsWith(".jpg"))
  .map((f) => f.slice(0, -4))
  .filter((id) => GAME_REGISTRY.some((g) => g.id === id))
  .sort();
fs.writeFileSync(
  LIST,
  `// AUTO-GENERATED by scripts/og-images/build.mjs — do not edit by hand.
import type { GameId } from "@/games/types";

/** Games with a 1200×630 share card at public/og/<id>.jpg. */
export const OG_IMAGE_IDS: ReadonlySet<GameId> = new Set<GameId>([
${ids.map((id) => `  "${id}",`).join("\n")}
]);
`,
);
console.log(`\nog-images: ${games.length} built, ${ids.length} listed`);
