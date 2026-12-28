import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";

/**
 * 묵사발은 싫어! "도마 자진모리" — 라 단조 5음(라·도·레·미·솔) 132 BPM.
 * 장구 장단(낮은 북 + 나무 딱)과 피치카토가 도마질처럼 굴러가고, 토막이 바뀔수록 두꺼워진다:
 *   0 준비 · 1 앞 토막 — 셰이커·가락 · 2 뒤 토막(헛칼·난도질)이나 묵이 얼마 안 남았을 때 — 빠른 북·높은 가락.
 * 소리로만 알리는 신호는 없다: 칼은 도마의 선으로, 헛칼은 선이 흐려지는 것으로도 보인다(접근성).
 */
const chop = (at = 0, g = 1) => [fx.thud(150, 0.09, 0.42 * g, at), { ...fx.click(1500, 0.16 * g), at }, { wave: "noise" as const, at, dur: 0.05, peak: 0.12 * g, attack: 0.001, filter: { type: "bandpass" as const, freq: 2100, q: 1.2 } }];

const SFX = {
  /** 칼이 도마를 때림. arg = 한꺼번에 몇 줄 */
  chop: (n: number) => chop(0, Math.min(1.25, 0.75 + n * 0.12)),
  /** 칼 예고 — 스릉 */
  draw: [{ wave: "triangle", freq: 2300, to: 3300, glide: 0.14, dur: 0.16, peak: 0.035, attack: 0.01 }],
  /** 헛칼이 사라짐 */
  fizzle: [fx.whoosh(1800, 500, 0.18, 0.06)],
  /** 내가 베임. arg = 잃은 % */
  slice: (lost: number) => [fx.whoosh(3200, 700, 0.13, 0.2), { wave: "sine", freq: 300, to: 90, glide: 0.18, dur: 0.24, peak: 0.2 + Math.min(0.2, lost / 200), attack: 0.002 }, { wave: "noise", at: 0.03, dur: 0.12, peak: 0.12, attack: 0.004, filter: { type: "lowpass", freq: 700 } }],
  /** 남이 베임 */
  sliceOther: [fx.whoosh(2400, 900, 0.1, 0.05)],
  close: [fx.whoosh(2400, 700, 0.2, 0.09), { inst: "glock", note: "E6", at: 0.03, dur: 0.12, gain: 0.25 }],
  acorn: [...fx.arp("marimba", ["A5", "C6", "E6"], 0.045, 0.25, 0.6)],
  /** 묵사발 */
  bowl: [fx.thud(90, 0.4, 0.5), { wave: "sine", freq: 420, to: 70, glide: 0.5, at: 0.05, dur: 0.6, peak: 0.2, attack: 0.004 }, { inst: "bell", note: "A4", at: 0.36, dur: 0.6, gain: 0.45 }, { inst: "marimba", note: "A2", at: 0.42, dur: 0.6, gain: 0.5 }],
  bowlOther: [{ inst: "bell", note: "D5", dur: 0.35, gain: 0.25 }, fx.thud(120, 0.18, 0.2)],
  /** 내 칼에 누가 베임 */
  mine: [{ inst: "glock", note: "A5", dur: 0.2, gain: 0.45 }, { inst: "glock", note: "E6", at: 0.05, dur: 0.25, gain: 0.4 }],
  place: [{ wave: "triangle", freq: 1500, to: 2700, glide: 0.12, dur: 0.15, peak: 0.08, attack: 0.004 }, fx.click(1900, 0.08)],
  denied: [{ wave: "square", freq: 180, to: 150, glide: 0.06, dur: 0.07, peak: 0.08, attack: 0.002, filter: { type: "lowpass", freq: 900 } }],
  ready: [{ inst: "vibes", note: "A5", dur: 0.2, gain: 0.3 }],
  section: [...fx.arp("pizz", ["A3", "D4", "E4", "A4"], 0.06, 0.3, 0.7), { inst: "clap", note: "C4", at: 0.24, gain: 0.5 }],
  tick: [...chop(0, 0.7)],
  go: [...chop(0, 1), ...chop(0.09, 1.1), ...fx.chord("brass", ["A3", "E4", "A4"], 0.4, 0.4)],
  /** 할머니 앞에 도착 */
  arrive: [...fx.arp("marimba", ["A4", "C5", "D5", "E5", "A5"], 0.07, 0.35, 0.7), { inst: "bell", note: "E5", at: 0.36, dur: 0.6, gain: 0.4 }],
  record: [...fx.arp("brass", ["A3", "C4", "E4", "A4", "C5"], 0.08, 0.45), ...fx.chord("strings", ["A3", "C4", "E4", "A4"], 1.5, 0.5, 0.4)],
  victory: [...fx.arp("brass", ["A3", "D4", "E4", "A4", "D5"], 0.09, 0.5), ...fx.chord("strings", ["A3", "D4", "E4", "A4"], 1.8, 0.6, 0.45), { inst: "triangle", note: "A5", at: 0.45, gain: 0.6 }],
  defeat: [{ inst: "marimba", note: "E4", dur: 0.3, gain: 0.5 }, { inst: "marimba", note: "D4", at: 0.18, dur: 0.3, gain: 0.5 }, { inst: "marimba", note: "A3", at: 0.36, dur: 0.7, gain: 0.5 }],
  ui: [fx.click(1200, 0.12)],
} satisfies Record<string, SfxRecipe>;

export const MUK_ESCAPE_SUITE: SuiteConfig = {
  bpm: 132,
  // 도마질 소리와 칼 예고가 먼저 들리게 배경음은 낮게
  bgmLevel: 0.17,
  swing: 0.12,
  tracks: [
    { voice: "doum", pattern: "x . . x . . x . x . . x . x . .", gain: 0.3 },
    { voice: "tek", pattern: ". . . . x . . . . . . . x . . .", gain: 0.1 },
    { voice: "pizz", pattern: "A2 . . A2 . E3 . . | D3 . . D3 . A2 . . | G2 . . G2 . D3 . . | E3 . . E3 . . A2 .", gain: 0.36 },
    { voice: "marimba", pattern: "A4 . C5 A4 . G4 E4 . | D4 . E4 G4 . A4 . . | G4 . A4 C5 . D5 C5 . | A4 . G4 E4 . D4 E4 .", gain: 0.13 },
    { voice: "shaker", div: 2, pattern: "x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x", gain: 0.05, level: 1 },
    { voice: "pizz", pattern: ". . E4 . . . A4 . | . . D4 . . . A4 . | . . D4 . . . G4 . | . . E4 . . . E4 .", gain: 0.14, level: 1 },
    { voice: "kick", pattern: "x . . . x . . . x . . . x . x .", gain: 0.32, level: 2 },
    { voice: "lead", div: 2, pattern: "A5 - G5 E5 | D5 - E5 G5 | A5 - C6 A5 | G5 - E5 -", gain: 0.05, level: 2 },
  ],
  sfx: SFX,
};

export const getMukEscapeSound = defineSuite(MUK_ESCAPE_SUITE);
