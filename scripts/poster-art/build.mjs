// Lobby card key art from the real in-game captures (2026-11-29).
//
//   node scripts/poster-art/build.mjs [id ...]   (no ids = every capture)
//
// Reads public/posters/<id>.webp (the raw 480×600 capture, which the spotlight
// banner and the rules explainer keep using) and writes a dressed-up copy to
// public/posters/art/<id>.webp (480×640) for the lobby poster card only:
// punchier grade in the game's own two thumbnail colors, a light burst with
// rays from the top, a lens-flare streak, sparkles and glints, a colored glow
// rising from the bottom (behind the card's title), and a double neon frame
// with corner brackets. Every capture listed in src/constants/posterImages.ts
// must have its art (`getPosterKeyArt`), so rebuild it whenever a capture changes.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..", "..");
const colors = JSON.parse(fs.readFileSync(path.join(root, "scripts/poster-photos/colors.json"), "utf8"));
const W = 480;
const H = 640;
/** Frame inset: past the card's hover zoom (scale 1.06 crops ~3% a side). */
const INSET = 22;

function rng(seed) {
  let s = [...seed].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 11);
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const svg = (body, defs = "") => Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><defs>${defs}</defs>${body}</svg>`);

function layers(id, [a, b]) {
  const r = rng(id);
  const rad = (d) => (d * Math.PI) / 180;
  const rays = Array.from({ length: 11 }, (_, i) => {
    const ang = -75 + i * 15 + (r() - 0.5) * 8;
    const w = 2.5 + r() * 5;
    const p = (d) => `${(W / 2 + Math.sin(rad(d)) * 950).toFixed(0)},${(-80 + Math.cos(rad(d)) * 950).toFixed(0)}`;
    return `<polygon points="${W / 2},-80 ${p(ang - w)} ${p(ang + w)}" fill="${i % 2 ? "#fff" : a}" opacity="${(0.06 + r() * 0.08).toFixed(2)}"/>`;
  }).join("");
  const sparks = Array.from({ length: 34 }, () => {
    const x = INSET + r() * (W - 2 * INSET), y = INSET + r() * (H * 0.7);
    return `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(0.8 + r() * 2.4).toFixed(1)}" fill="${r() < 0.55 ? "#fff" : a}" opacity="${(0.4 + r() * 0.55).toFixed(2)}"/>`;
  }).join("");
  const star = (x, y, s) =>
    `<path d="M${x} ${y - s}L${x + s * 0.16} ${y - s * 0.16}L${x + s} ${y}L${x + s * 0.16} ${y + s * 0.16}L${x} ${y + s}L${x - s * 0.16} ${y + s * 0.16}L${x - s} ${y}L${x - s * 0.16} ${y - s * 0.16}Z" fill="#fff"/>`;
  const glints = Array.from({ length: 5 }, () => star(INSET + 24 + r() * (W - 2 * INSET - 48), INSET + 24 + r() * (H * 0.5), 6 + r() * 11)).join("");
  // lens flare: a soft streak through a bright core plus a few ghost discs
  const fx = W * (0.62 + r() * 0.22), fy = H * (0.1 + r() * 0.1);
  const ghosts = [0.35, 0.6, 0.85].map((t, k) => {
    const gx = fx + (W * 0.3 - fx) * t * 1.4, gy = fy + (H * 0.55 - fy) * t * 1.4;
    return `<circle cx="${gx.toFixed(0)}" cy="${gy.toFixed(0)}" r="${(10 + k * 9).toFixed(0)}" fill="${k === 1 ? b : a}" opacity="0.16"/>`;
  }).join("");

  const glow = svg(
    `<rect width="${W}" height="${H}" fill="url(#top)"/>
     <g filter="url(#b6)">${rays}</g>
     <g filter="url(#b1)">${sparks}</g>
     <g filter="url(#b1)" opacity="0.9">${glints}</g>
     <g filter="url(#b8)"><ellipse cx="${fx.toFixed(0)}" cy="${fy.toFixed(0)}" rx="230" ry="5" fill="#fff" opacity="0.55" transform="rotate(-14 ${fx.toFixed(0)} ${fy.toFixed(0)})"/></g>
     <circle cx="${fx.toFixed(0)}" cy="${fy.toFixed(0)}" r="26" fill="url(#core)"/>
     <g filter="url(#b2)">${ghosts}</g>
     <rect width="${W}" height="${H}" fill="url(#bottom)"/>`,
    `<radialGradient id="top" cx="50%" cy="0%" r="80%"><stop offset="0" stop-color="${a}" stop-opacity="0.8"/><stop offset="0.5" stop-color="${a}" stop-opacity="0.14"/><stop offset="1" stop-color="${a}" stop-opacity="0"/></radialGradient>
     <radialGradient id="core"><stop offset="0" stop-color="#fff" stop-opacity="0.95"/><stop offset="0.35" stop-color="${a}" stop-opacity="0.5"/><stop offset="1" stop-color="${a}" stop-opacity="0"/></radialGradient>
     <linearGradient id="bottom" x1="0" y1="0" x2="0" y2="1"><stop offset="0.55" stop-color="${b}" stop-opacity="0"/><stop offset="1" stop-color="${b}" stop-opacity="0.65"/></linearGradient>
     <filter id="b1"><feGaussianBlur stdDeviation="1"/></filter>
     <filter id="b2"><feGaussianBlur stdDeviation="3"/></filter>
     <filter id="b6"><feGaussianBlur stdDeviation="6"/></filter>
     <filter id="b8" x="-50%" y="-500%" width="200%" height="1100%"><feGaussianBlur stdDeviation="4"/></filter>`,
  );

  const grade = (op) =>
    svg(
      `<rect width="${W}" height="${H}" fill="url(#t)" opacity="${op}"/>`,
      `<linearGradient id="t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="0.5" stop-color="${a}" stop-opacity="0.2"/><stop offset="1" stop-color="${b}"/></linearGradient>`,
    );

  const vignette = svg(
    `<rect width="${W}" height="${H}" fill="url(#v)"/>`,
    `<radialGradient id="v" cx="50%" cy="40%" r="74%"><stop offset="0.5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.8"/></radialGradient>`,
  );

  const i = INSET, L = 40, R = 14;
  const brackets = [
    `M${i} ${i + L}V${i + 6}Q${i} ${i} ${i + 6} ${i}H${i + L}`,
    `M${W - i - L} ${i}H${W - i - 6}Q${W - i} ${i} ${W - i} ${i + 6}V${i + L}`,
    `M${W - i} ${H - i - L}V${H - i - 6}Q${W - i} ${H - i} ${W - i - 6} ${H - i}H${W - i - L}`,
    `M${i + L} ${H - i}H${i + 6}Q${i} ${H - i} ${i} ${H - i - 6}V${H - i - L}`,
  ].join("");
  const frame = svg(
    `<g filter="url(#n)" fill="none" stroke-linecap="round">
       <rect x="${i}" y="${i}" width="${W - 2 * i}" height="${H - 2 * i}" rx="${R}" stroke="${a}" stroke-width="1.6" opacity="0.85"/>
       <rect x="${i + 6}" y="${i + 6}" width="${W - 2 * i - 12}" height="${H - 2 * i - 12}" rx="${R - 4}" stroke="${b}" stroke-width="1" opacity="0.6"/>
       <path d="${brackets}" stroke="${a}" stroke-width="7" opacity="0.6"/>
       <path d="${brackets}" stroke="#fff" stroke-width="3.2"/>
     </g>
     <g fill="${a}">
       <rect x="${W / 2 - 26}" y="${i - 2}" width="52" height="4" rx="2"/>
       <circle cx="${W / 2 - 38}" cy="${i}" r="2.4"/><circle cx="${W / 2 + 38}" cy="${i}" r="2.4"/>
       <path d="M${i - 2} ${H / 2 - 18}h4v36h-4z M${W - i - 2} ${H / 2 - 18}h4v36h-4z"/>
     </g>`,
    `<filter id="n" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="4.5" result="g"/><feMerge><feMergeNode in="g"/><feMergeNode in="g"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`,
  );
  return { glow, grade, vignette, frame };
}

export async function keyArt(input, id) {
  const pair = colors[id];
  if (!pair) throw new Error(`no colors for ${id} in scripts/poster-photos/colors.json`);
  const base = await sharp(input)
    .resize(W, H, { fit: "cover", position: "centre", kernel: "lanczos3" })
    .modulate({ saturation: 1.45, brightness: 1.06 })
    .linear(1.22, -18)
    .sharpen({ sigma: 0.8 })
    .toBuffer();
  const o = layers(id, pair);
  return sharp(base)
    .composite([
      { input: o.grade(1), blend: "soft-light" },
      { input: o.grade(0.28), blend: "overlay" },
      { input: o.vignette },
      { input: o.glow, blend: "screen" },
      { input: o.frame },
    ])
    .webp({ quality: 80 })
    .toBuffer();
}

const src = path.join(root, "public/posters");
const out = path.join(src, "art");
fs.mkdirSync(out, { recursive: true });
const ids = process.argv.slice(2).length
  ? process.argv.slice(2)
  : fs.readdirSync(src).filter((f) => f.endsWith(".webp")).map((f) => f.slice(0, -5));
for (const id of ids) {
  const buf = await keyArt(path.join(src, `${id}.webp`), id);
  fs.writeFileSync(path.join(out, `${id}.webp`), buf);
  console.log(`${id}: ${Math.round(buf.length / 1024)}KB`);
}
