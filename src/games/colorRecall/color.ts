/**
 * 그 색 그대로 — colour math (rulebook §4).
 *
 * Players build colours on HSB sliders (hue 0–359°, saturation 0–100,
 * brightness 0–100). Scoring compares the guess with the target in CIELAB
 * using CIEDE2000 (ΔE00), the standard "how different does this look to a
 * person" distance, so a 20° hue slip on a grey counts for little and the
 * same slip on a vivid red counts a lot.
 */

export interface Hsb {
  /** 0–359 */
  h: number;
  /** 0–100 */
  s: number;
  /** 0–100 */
  b: number;
}

export const clampHsb = (c: Hsb): Hsb => ({
  h: ((Math.round(c.h) % 360) + 360) % 360,
  s: Math.max(0, Math.min(100, Math.round(c.s))),
  b: Math.max(0, Math.min(100, Math.round(c.b))),
});

/** HSB → 0–255 sRGB. */
export function hsbToRgb({ h, s, b }: Hsb): [number, number, number] {
  const S = s / 100;
  const V = b / 100;
  const C = V * S;
  const hh = (((h % 360) + 360) % 360) / 60;
  const X = C * (1 - Math.abs((hh % 2) - 1));
  let r = 0;
  let g = 0;
  let bl = 0;
  if (hh < 1) [r, g, bl] = [C, X, 0];
  else if (hh < 2) [r, g, bl] = [X, C, 0];
  else if (hh < 3) [r, g, bl] = [0, C, X];
  else if (hh < 4) [r, g, bl] = [0, X, C];
  else if (hh < 5) [r, g, bl] = [X, 0, C];
  else [r, g, bl] = [C, 0, X];
  const m = V - C;
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((bl + m) * 255)];
}

export function rgbToHsb(r: number, g: number, b: number): Hsb {
  const R = r / 255;
  const G = g / 255;
  const B = b / 255;
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === R) h = 60 * (((G - B) / d) % 6);
    else if (max === G) h = 60 * ((B - R) / d + 2);
    else h = 60 * ((R - G) / d + 4);
  }
  return clampHsb({ h, s: max === 0 ? 0 : (d / max) * 100, b: max * 100 });
}

export function hexToHsb(hex: string): Hsb {
  const n = parseInt(hex.replace("#", ""), 16);
  return rgbToHsb((n >> 16) & 255, (n >> 8) & 255, n & 255);
}

export function hsbToHex(c: Hsb): string {
  return (
    "#" +
    hsbToRgb(c)
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

export const hsbCss = (c: Hsb) => hsbToHex(c);

/** sRGB (0–255) → CIELAB (D65). */
export function rgbToLab([r, g, b]: [number, number, number]): [number, number, number] {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const R = lin(r);
  const G = lin(g);
  const B = lin(b);
  const x = (R * 0.4124564 + G * 0.3575761 + B * 0.1804375) / 0.95047;
  const y = R * 0.2126729 + G * 0.7151522 + B * 0.072175;
  const z = (R * 0.0193339 + G * 0.119192 + B * 0.9503041) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export const hsbToLab = (c: Hsb) => rgbToLab(hsbToRgb(c));

/** CIEDE2000 colour difference (Sharma et al. 2005). */
export function deltaE2000(lab1: [number, number, number], lab2: [number, number, number]): number {
  const [L1, a1, b1] = lab1;
  const [L2, a2, b2] = lab2;
  const rad = Math.PI / 180;
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cb = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Math.pow(Cb, 7) / (Math.pow(Cb, 7) + Math.pow(25, 7))));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const hp = (a: number, b: number) => {
    if (a === 0 && b === 0) return 0;
    const h = Math.atan2(b, a) / rad;
    return h < 0 ? h + 360 : h;
  };
  const h1p = hp(a1p, b1);
  const h2p = hp(a2p, b2);
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * rad);
  const Lbp = (L1 + L2) / 2;
  const Cbp = (C1p + C2p) / 2;
  let hbp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) > 180) hbp = h1p + h2p < 360 ? (h1p + h2p + 360) / 2 : (h1p + h2p - 360) / 2;
    else hbp = (h1p + h2p) / 2;
  }
  const T = 1 - 0.17 * Math.cos((hbp - 30) * rad) + 0.24 * Math.cos(2 * hbp * rad) + 0.32 * Math.cos((3 * hbp + 6) * rad) - 0.2 * Math.cos((4 * hbp - 63) * rad);
  const dTheta = 30 * Math.exp(-Math.pow((hbp - 275) / 25, 2));
  const Rc = 2 * Math.sqrt(Math.pow(Cbp, 7) / (Math.pow(Cbp, 7) + Math.pow(25, 7)));
  const Sl = 1 + (0.015 * Math.pow(Lbp - 50, 2)) / Math.sqrt(20 + Math.pow(Lbp - 50, 2));
  const Sc = 1 + 0.045 * Cbp;
  const Sh = 1 + 0.015 * Cbp * T;
  const Rt = -Math.sin(2 * dTheta * rad) * Rc;
  return Math.sqrt(Math.pow(dLp / Sl, 2) + Math.pow(dCp / Sc, 2) + Math.pow(dHp / Sh, 2) + Rt * (dCp / Sc) * (dHp / Sh));
}

export const deltaE = (a: Hsb, b: Hsb) => deltaE2000(hsbToLab(a), hsbToLab(b));

/**
 * ΔE00 → 0–100 points, one decimal (rulebook §4 table):
 * ΔE 0 → 100 · 2 (barely visible) → 97.3 · 5 → 85.2 · 10 → 59 · 20 → 26.5 · 40 → 8.3.
 * Rounded to 0.1 so tiny float differences between browsers can't split the lockstep state.
 */
export const SCORE_K = 12;
export function pointsFor(dE: number): number {
  const p = 100 / (1 + Math.pow(dE / SCORE_K, 2));
  return Math.round(p * 10) / 10;
}

export type Tier = "perfect" | "great" | "good" | "close" | "miss";
export const TIER_INFO: Record<Tier, { icon: string; label: string; square: string; min: number }> = {
  perfect: { icon: "💎", label: "완벽해요!", square: "🟪", min: 97 },
  great: { icon: "🎯", label: "거의 똑같아요", square: "🟩", min: 90 },
  good: { icon: "👍", label: "비슷해요", square: "🟨", min: 75 },
  close: { icon: "🤔", label: "아쉬워요", square: "🟧", min: 50 },
  miss: { icon: "😵", label: "다른 색이에요", square: "🟥", min: 0 },
};
export function tierOf(points: number): Tier {
  if (points >= TIER_INFO.perfect.min) return "perfect";
  if (points >= TIER_INFO.great.min) return "great";
  if (points >= TIER_INFO.good.min) return "good";
  if (points >= TIER_INFO.close.min) return "close";
  return "miss";
}

/** Signed shortest hue difference target − mine, in (−180, 180]. */
export function hueDiff(target: number, mine: number): number {
  let d = (target - mine) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

const FAMILIES: [number, string][] = [
  [15, "빨강"],
  [45, "주황"],
  [70, "노랑"],
  [100, "연두"],
  [150, "초록"],
  [190, "청록"],
  [220, "하늘"],
  [255, "파랑"],
  [290, "보라"],
  [320, "자주"],
  [345, "분홍"],
  [360, "빨강"],
];
/** Rough colour family a person would name, for hints (greys / blacks first). */
export function familyOf(c: Hsb): string {
  if (c.b < 15) return "검정";
  if (c.s < 10) return c.b > 85 ? "흰색" : "회색";
  for (const [end, name] of FAMILIES) if (c.h < end) return name;
  return "빨강";
}

/** 이/가 by the last syllable's final consonant. */
export function withIga(word: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  const hasFinal = code >= 0 && code < 11172 && code % 28 !== 0;
  return word + (hasFinal ? "이" : "가");
}

/** What the guess got wrong, worst first (rulebook §5 "힌트"). */
export function hintsFor(target: Hsb, mine: Hsb): string[] {
  const out: { w: number; text: string }[] = [];
  const dh = hueDiff(target.h, mine.h);
  // hue only matters as much as both colours actually have colour
  const hueWeight = (Math.min(target.s, mine.s) / 100) * (Math.min(target.b, mine.b) / 100);
  if (Math.abs(dh) >= 6 && hueWeight > 0.08) {
    const tf = familyOf(target);
    const mf = familyOf(mine);
    out.push({ w: Math.abs(dh) * hueWeight * 1.4, text: tf !== mf ? `색상: ${withIga(mf)} 아니라 ${tf} 쪽 (${Math.round(Math.abs(dh))}° 차이)` : `색상: ${Math.round(Math.abs(dh))}° 어긋났어요` });
  }
  const ds = target.s - mine.s;
  if (Math.abs(ds) >= 5) out.push({ w: Math.abs(ds) * 0.6 * (target.b / 100), text: ds > 0 ? `채도: 더 진하게 (+${ds})` : `채도: 더 흐리게 (${ds})` });
  const db = target.b - mine.b;
  if (Math.abs(db) >= 5) out.push({ w: Math.abs(db) * 0.8, text: db > 0 ? `밝기: 더 밝게 (+${db})` : `밝기: 더 어둡게 (${db})` });
  return out.sort((a, b) => b.w - a.w).map((x) => x.text);
}

/** Readable text colour on top of a swatch. */
export function inkOn(c: Hsb): "#000000" | "#ffffff" {
  const [L] = hsbToLab(c);
  return L > 62 ? "#000000" : "#ffffff";
}
