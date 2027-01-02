import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";

/**
 * 바닥 오락실 "네온 점프" — 마단조 132 BPM. 오락실 칩 소리와 통통 튀는 베이스.
 *   0 준비·결과 — 베이스와 하이햇 · 1 라운드 — 드럼과 가락 · 2 총출동 — 금관과 빠른 셰이커.
 * 소리로만 알리는 신호는 없다: 카운트다운은 벽 숫자와 칸 색 · 흔들림으로, 신호등은 벽과 화면 테두리로도 보인다.
 */
const chip = (at: number, freq: number, dur = 0.07, peak = 0.09) => ({ wave: "square" as const, at, freq, dur, peak, attack: 0.002 });
const air = (at: number, dur: number, peak: number, from: number, to: number) => ({ wave: "noise" as const, at, dur, peak, attack: 0.004, filter: { type: "bandpass" as const, freq: from, to, q: 0.9 } });

const SFX = {
  tick: [chip(0, 880, 0.07, 0.1), { inst: "woodblock", note: "E5", dur: 0.1, gain: 0.7 }],
  /** 바닥이 떨어지기 전 3·2·1 */
  warn: (k: number) => [chip(0, 520 + k * 360, 0.12, 0.12), { inst: "woodblock", note: "B4", dur: 0.1, gain: 0.8 }],
  go: [...fx.chord("brass", ["E4", "B4", "E5"], 0.4, 0.5), chip(0, 1320, 0.16, 0.08), { inst: "whistle", note: "B5", dur: 0.35, gain: 0.5 }],
  /** 줍기: 이어서 주울수록 높아진다 */
  pick: (k: number) => [chip(0, 780 + k * 620, 0.05, 0.07), { inst: "glock", note: "E6", at: 0.02, dur: 0.2, gain: 0.22 + k * 0.1 }],
  gold: [...fx.arp("glock", ["E6", "G#6", "B6"], 0.05, 0.3, 0.5), chip(0, 1560, 0.1, 0.07)],
  bank: [...fx.arp("marimba", ["E5", "G5", "B5", "E6"], 0.055, 0.25, 0.55)],
  jump: [{ wave: "triangle", freq: 330, to: 720, glide: 0.1, dur: 0.12, peak: 0.13, attack: 0.003 }],
  land: [fx.thud(170, 0.08, 0.2), air(0, 0.05, 0.07, 900, 400)],
  shove: [fx.whoosh(600, 2100, 0.14, 0.15)],
  hit: [fx.thud(150, 0.14, 0.36), air(0, 0.09, 0.18, 1900, 600)],
  ouch: [fx.thud(190, 0.14, 0.32), { wave: "square", freq: 420, to: 190, glide: 0.1, dur: 0.14, peak: 0.07, attack: 0.002 }],
  /** 내가 떨어진다: 휘이이 */
  fall: [{ wave: "triangle", freq: 980, to: 170, glide: 0.85, dur: 0.9, peak: 0.15, attack: 0.01 }, air(0, 0.9, 0.11, 2200, 300)],
  fallOther: [{ wave: "triangle", freq: 760, to: 260, glide: 0.4, dur: 0.42, peak: 0.05, attack: 0.01 }],
  back: [fx.pop(420, 980, 0.18), { inst: "glock", note: "B5", at: 0.08, dur: 0.3, gain: 0.3 }],
  /** 바닥 전체가 우르르 */
  quake: [fx.thud(75, 0.7, 0.5), air(0, 1.0, 0.24, 700, 180), ...Array.from({ length: 9 }, (_, i) => ({ inst: "woodblock", note: i % 2 ? "G4" : "D4", at: 0.05 + i * 0.07, dur: 0.08, gain: 0.6 - i * 0.045 }))],
  rise: [fx.whoosh(300, 1500, 0.5, 0.12), { inst: "marimba", note: "E4", at: 0.3, dur: 0.25, gain: 0.4 }],
  bomb: [fx.thud(110, 0.25, 0.42), air(0, 0.3, 0.26, 1600, 260)],
  clear: [...fx.arp("glock", ["B5", "E6", "G6", "B6"], 0.05, 0.35, 0.55)],
  arrive: [...fx.arp("brass", ["E4", "G4", "B4", "E5"], 0.06, 0.3, 0.55)],
  yellow: [chip(0, 660, 0.09, 0.1), chip(0.14, 660, 0.09, 0.1)],
  red: [{ wave: "square", freq: 300, to: 220, glide: 0.18, dur: 0.24, peak: 0.13, attack: 0.002 }, fx.thud(140, 0.16, 0.3)],
  green: [chip(0, 880, 0.08, 0.1), chip(0.08, 1320, 0.12, 0.1)],
  caught: [fx.buzz(260, 150, 0.3, 0.1)],
  bat: [{ inst: "woodblock", note: "G5", dur: 0.1, gain: 1 }, chip(0, 1100, 0.06, 0.09), air(0, 0.08, 0.12, 2400, 900)],
  ball: [fx.thud(210, 0.12, 0.32), chip(0.02, 330, 0.14, 0.09)],
  /** 모드가 바뀐다 */
  swap: [fx.whoosh(400, 2400, 0.35, 0.13), ...fx.arp("organ", ["E4", "B4", "E5"], 0.07, 0.25, 0.4)],
  reel: Array.from({ length: 12 }, (_, i) => chip(i * 0.075, [660, 880, 740, 990][i % 4], 0.045, 0.06)),
  end: [{ inst: "whistle", note: "B5", dur: 0.22, gain: 0.7 }, { inst: "whistle", note: "B5", at: 0.3, dur: 0.6, gain: 0.7 }],
  first: [...fx.arp("brass", ["E4", "G#4", "B4", "E5"], 0.08, 0.5, 0.65), { inst: "crackle", note: 1, at: 0.2, gain: 0.35 }],
  result: [...fx.arp("marimba", ["E5", "D5", "B4"], 0.13, 0.35, 0.5)],
  victory: [...fx.arp("brass", ["E4", "G#4", "B4", "E5", "G#5"], 0.09, 0.5, 0.7), ...fx.chord("strings", ["E4", "G#4", "B4", "E5"], 1.8, 0.55, 0.45)],
  defeat: [...fx.arp("marimba", ["B4", "G4", "F#4", "E4"], 0.17, 0.5, 0.55)],
  denied: [fx.buzz(240, 170, 0.12, 0.06)],
  ui: [fx.click(1500, 0.1)],
} satisfies Record<string, SfxRecipe>;

export const FLOOR_SUITE: SuiteConfig = {
  bpm: 132,
  swing: 0.06,
  bgmLevel: 0.2,
  tracks: [
    { voice: "bass", pattern: "E2 . E3 . E2 . G2 . | E2 . E3 . D3 . B2 . | C2 . C3 . C2 . E2 . | D2 . D3 . D2 . B2 .", gain: 0.42 },
    { voice: "hat", pattern: "x . x x x . x . x . x x x . x x", gain: 0.12 },
    { voice: "organ", pattern: ". . E4+G4+B4 . . . E4+G4+B4 . | . . . . D4+G4+B4 . . . | . . C4+E4+G4 . . . C4+E4+G4 . | . . . . D4+F#4+A4 . . .", gain: 0.12 },
    { voice: "kick", pattern: "x . . . x . . . x . . . x . . .", gain: 0.38, level: 1 },
    { voice: "clap", pattern: ". . . . x . . . . . . . x . . x", gain: 0.2, level: 1 },
    { voice: "marimba", pattern: "E5 . G5 . B5 . G5 . | A5 - G5 . E5 . D5 . | E5 . G5 . C6 . B5 . | A5 - F#5 . D5 . . . | E5 . G5 . B5 . E6 . | D6 - B5 . G5 . A5 . | G5 . E5 . C5 . E5 . | F#5 - - . . . . .", gain: 0.24, level: 1 },
    { voice: "shaker", pattern: "x x x x x x x x x x x x x x x x", gain: 0.12, level: 2 },
    { voice: "brass", pattern: "E4+B4 . . E4+B4 . . . . | . . D4+B4 . . . . . | C4+G4 . . C4+G4 . . . . | . . D4+A4 . D4+A4 . . .", gain: 0.16, level: 2 },
  ],
  sfx: SFX,
};

export const getFloorSound = defineSuite(FLOOR_SUITE);
