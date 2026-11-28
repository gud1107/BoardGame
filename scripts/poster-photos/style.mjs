// Game-poster treatment for a lobby card photo (2026-11-29): the photo is
// graded in the game's own two colors and dressed like game key art —
// light burst from the top, rays, sparkles, vignette and a neon UI frame
// with corner brackets. Everything is baked into the webp so the card
// itself stays a plain <Image>.
import sharp from "sharp";

export const W = 480;
export const H = 640;
/** Frame inset: past the card's hover zoom (scale 1.06 crops ~3% a side). */
const INSET = 24;

// Deterministic per-game randomness so rebuilding gives the same sparkles.
function rng(seed) {
  let s = [...seed].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

function overlays(id, [a, b]) {
  const r = rng(id);
  const rays = Array.from({ length: 9 }, (_, i) => {
    const ang = -70 + i * 17.5 + (r() - 0.5) * 8;
    const w = 3 + r() * 5;
    const rad = (d) => (d * Math.PI) / 180;
    const x1 = W / 2 + Math.sin(rad(ang - w)) * 900, y1 = -60 + Math.cos(rad(ang - w)) * 900;
    const x2 = W / 2 + Math.sin(rad(ang + w)) * 900, y2 = -60 + Math.cos(rad(ang + w)) * 900;
    return `<polygon points="${W / 2},-60 ${x1.toFixed(0)},${y1.toFixed(0)} ${x2.toFixed(0)},${y2.toFixed(0)}" fill="${a}" opacity="${(0.05 + r() * 0.07).toFixed(2)}"/>`;
  }).join("");
  const sparks = Array.from({ length: 26 }, () => {
    const x = INSET + r() * (W - 2 * INSET), y = INSET + r() * (H * 0.62);
    const s = 1 + r() * 2.6;
    return `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${s.toFixed(1)}" fill="${r() < 0.6 ? "#fff" : a}" opacity="${(0.35 + r() * 0.55).toFixed(2)}"/>`;
  }).join("");
  // Bigger four-point glints.
  const glints = Array.from({ length: 4 }, () => {
    const x = INSET + 20 + r() * (W - 2 * INSET - 40), y = INSET + 20 + r() * (H * 0.45);
    const s = 7 + r() * 9;
    return `<path d="M${x} ${y - s}L${x + s * 0.18} ${y - s * 0.18}L${x + s} ${y}L${x + s * 0.18} ${y + s * 0.18}L${x} ${y + s}L${x - s * 0.18} ${y + s * 0.18}L${x - s} ${y}L${x - s * 0.18} ${y - s * 0.18}Z" fill="#fff" opacity="0.85"/>`;
  }).join("");

  const glow = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <radialGradient id="g" cx="50%" cy="0%" r="75%"><stop offset="0" stop-color="${a}" stop-opacity="0.75"/><stop offset="0.55" stop-color="${a}" stop-opacity="0.12"/><stop offset="1" stop-color="${a}" stop-opacity="0"/></radialGradient>
      <filter id="b"><feGaussianBlur stdDeviation="1.2"/></filter>
      <filter id="b2"><feGaussianBlur stdDeviation="6"/></filter>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/>
    <g filter="url(#b2)">${rays}</g>
    <g filter="url(#b)">${sparks}</g>
    <g filter="url(#b)">${glints}</g>
  </svg>`;

  const grade = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="0.5" stop-color="${a}" stop-opacity="0.25"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#t)"/>
  </svg>`;

  const vignette = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <defs><radialGradient id="v" cx="50%" cy="42%" r="72%"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.78"/></radialGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#v)"/>
  </svg>`;

  // Halftone dots fading in from the lower corners — a printed-poster feel.
  const dots = [];
  for (let y = H * 0.55; y < H; y += 9)
    for (let x = 0; x < W; x += 9) {
      const k = (y - H * 0.55) / (H * 0.45);
      dots.push(`<circle cx="${x}" cy="${y.toFixed(0)}" r="${(0.4 + k * 1.6).toFixed(2)}" fill="${a}"/>`);
    }
  const halftone = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><g opacity="0.22">${dots.join("")}</g></svg>`;

  const i = INSET, L = 34, R = 14;
  const brackets = [
    `M${i} ${i + L}V${i + 6}Q${i} ${i} ${i + 6} ${i}H${i + L}`,
    `M${W - i - L} ${i}H${W - i - 6}Q${W - i} ${i} ${W - i} ${i + 6}V${i + L}`,
    `M${W - i} ${H - i - L}V${H - i - 6}Q${W - i} ${H - i} ${W - i - 6} ${H - i}H${W - i - L}`,
    `M${i + L} ${H - i}H${i + 6}Q${i} ${H - i} ${i} ${H - i - 6}V${H - i - L}`,
  ].join("");
  const frame = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <defs><filter id="n" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="4" result="g"/><feMerge><feMergeNode in="g"/><feMergeNode in="g"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
    <g filter="url(#n)" fill="none" stroke-linecap="round">
      <rect x="${i}" y="${i}" width="${W - 2 * i}" height="${H - 2 * i}" rx="${R}" stroke="${a}" stroke-width="1.4" opacity="0.7"/>
      <path d="${brackets}" stroke="#fff" stroke-width="3.2" opacity="0.95"/>
      <path d="${brackets}" stroke="${a}" stroke-width="6" opacity="0.55"/>
    </g>
    <g fill="${a}" opacity="0.9">
      <rect x="${W / 2 - 22}" y="${i - 2}" width="44" height="4" rx="2"/>
      <circle cx="${W / 2 - 32}" cy="${i}" r="2.2"/><circle cx="${W / 2 + 32}" cy="${i}" r="2.2"/>
    </g>
  </svg>`;

  return { glow, grade, vignette, halftone, frame };
}

/** Crop, grade and dress one photo; returns webp bytes. */
export async function stylize(input, id, colors, pos) {
  const base = await sharp(input)
    .rotate()
    .resize(W, H, { fit: "cover", position: pos ?? sharp.strategy.attention })
    .modulate({ saturation: 1.3, brightness: 1.03 })
    .linear(1.16, -14)
    .toBuffer();
  const o = overlays(id, colors);
  return sharp(base)
    .composite([
      { input: Buffer.from(o.grade), blend: "soft-light" },
      { input: Buffer.from(o.grade.replace("<rect ", '<rect opacity="0.3" ')), blend: "overlay" },
      { input: Buffer.from(o.vignette) },
      { input: Buffer.from(o.halftone), blend: "screen" },
      { input: Buffer.from(o.glow), blend: "screen" },
      { input: Buffer.from(o.frame) },
    ])
    .webp({ quality: 80 })
    .toBuffer();
}
