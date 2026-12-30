import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";

/**
 * 벨튀 대작전 "골목 대장" — 마단조 132 BPM. 살금살금 피치카토에서 시작해 추격이 붙으면 드럼과 금관이 몰아친다.
 *   0 장소 고르기·결과 — 살금살금 · 1 벨 앞 — 똑딱거리는 긴장 · 2 추격 — 전속력.
 * 소리로만 알리는 신호는 없다: 문 덜컹거림은 창문 불빛과 글자로, 쫓아오는 거리는 화면 가장자리와 화살표로도 보인다(접근성).
 */
const dust = (at: number, dur: number, peak: number, from = 1600, to = 500) => ({ wave: "noise" as const, at, dur, peak, attack: 0.004, filter: { type: "bandpass" as const, freq: from, to, q: 0.9 } });

const SFX = {
  /** 딩동— */
  bell: [{ inst: "bell", note: "E5", dur: 0.7, gain: 0.95 }, { inst: "vibes", note: "E5", dur: 0.6, gain: 0.5 }, { inst: "bell", note: "C5", at: 0.26, dur: 0.95, gain: 0.95 }, { inst: "vibes", note: "C5", at: 0.26, dur: 0.8, gain: 0.5 }],
  bellFar: [{ inst: "vibes", note: "E5", dur: 0.5, gain: 0.45 }, { inst: "vibes", note: "C5", at: 0.22, dur: 0.7, gain: 0.45 }],
  /** 집 안에서 쿵쿵 다가오는 발소리 (k = 얼마나 가까운가) */
  steps: (k: number) => [fx.thud(170, 0.13, 0.2 + k * 0.2), fx.click(520, 0.05 + k * 0.06), { ...fx.thud(150, 0.13, 0.17 + k * 0.18), at: 0.24 }, { ...fx.click(470, 0.04 + k * 0.06), at: 0.24 }],
  /** 문고리가 덜컹덜컹 */
  tell: [0, 0.09, 0.2, 0.29, 0.42].flatMap((at) => [{ ...fx.click(1250, 0.22), at }, dust(at, 0.06, 0.2, 2600, 1200)]),
  fake: [{ wave: "noise", dur: 0.16, peak: 0.24, attack: 0.02, filter: { type: "bandpass", freq: 700, to: 480, q: 1.4 } }, { wave: "noise", at: 0.24, dur: 0.2, peak: 0.24, attack: 0.02, filter: { type: "bandpass", freq: 760, to: 430, q: 1.4 } }],
  /** 문 벌컥! */
  burst: [fx.thud(120, 0.35, 0.5), ...fx.crack(0, 0.3), dust(0.02, 0.4, 0.28, 2400, 350), ...fx.chord("brass", ["E3", "A#3", "E4"], 0.8, 0.7, 0.08)],
  /** 화면이 멈춘다 */
  freeze: [fx.whoosh(3200, 260, 0.5, 0.2), { inst: "gong", note: "E3", at: 0.1, dur: 1.4, gain: 0.35 }],
  card: [fx.cardSlide(0, 0.2), { inst: "glock", note: "B5", at: 0.1, dur: 0.4, gain: 0.55 }, { inst: "glock", note: "E6", at: 0.18, dur: 0.5, gain: 0.55 }],
  ready: [fx.pop(520, 1100, 0.2)],
  go: [{ inst: "whistle", note: "B5", dur: 0.35, gain: 0.85 }, ...fx.chord("brass", ["E4", "B4", "E5"], 0.5, 0.6), { inst: "snare", note: 1, at: 0, dur: 0.12, gain: 0.5 }, { inst: "snare", note: 1, at: 0.1, dur: 0.12, gain: 0.6 }],
  shoes: [0, 0.16, 0.34].flatMap((at) => [dust(at, 0.09, 0.18, 1500, 700), { ...fx.thud(160, 0.09, 0.2), at }]),
  dash: [fx.whoosh(600, 2400, 0.26, 0.16)],
  tired: [{ wave: "noise", dur: 0.3, peak: 0.13, attack: 0.12, filter: { type: "bandpass", freq: 900, to: 1500, q: 0.8 } }, { wave: "noise", at: 0.36, dur: 0.32, peak: 0.11, attack: 0.1, filter: { type: "bandpass", freq: 1300, to: 700, q: 0.8 } }],
  lunge: [fx.whoosh(380, 1700, 0.24, 0.22), { ...fx.thud(130, 0.18, 0.32), at: 0.26 }, dust(0.27, 0.2, 0.18)],
  bin: [...[0, 0.08, 0.2].map((at) => ({ ...fx.thud(210, 0.12, 0.3), at })), { wave: "square", freq: 310, to: 170, glide: 0.1, dur: 0.16, peak: 0.12, attack: 0.002, filter: { type: "bandpass", freq: 900, q: 1.2 } }, dust(0.05, 0.5, 0.2, 2600, 600)],
  slip: [{ wave: "sine", freq: 1100, to: 260, glide: 0.35, dur: 0.38, peak: 0.24, attack: 0.004 }, { ...fx.thud(110, 0.25, 0.45), at: 0.36 }, dust(0.37, 0.18, 0.2)],
  slipper: [fx.whoosh(700, 2000, 0.3, 0.15)],
  smack: [...fx.crack(0, 0.22), { wave: "noise", dur: 0.07, peak: 0.32, attack: 0.001, filter: { type: "bandpass", freq: 1900, to: 900, q: 1 } }],
  bark: [0, 0.17].map((at) => ({ wave: "sawtooth" as const, at, freq: 430, to: 250, glide: 0.09, dur: 0.12, peak: 0.24, attack: 0.004, filter: { type: "bandpass" as const, freq: 950, to: 620, q: 1.6 } })),
  bite: [0, 0.1].map((at) => ({ wave: "sawtooth" as const, at, freq: 300, to: 180, glide: 0.08, dur: 0.1, peak: 0.26, attack: 0.003, filter: { type: "bandpass" as const, freq: 760, q: 1.4 } })),
  yell: [...fx.chord("brass", ["E4", "F4", "A#4"], 0.6, 0.7), { wave: "sawtooth", freq: 330, to: 240, glide: 0.4, dur: 0.5, peak: 0.18, attack: 0.02, tremolo: 22, filter: { type: "bandpass", freq: 1100, q: 0.9 } }],
  cloak: [fx.whoosh(2600, 900, 0.5, 0.12), ...fx.arp("vibes", ["B5", "F#5", "D#5"], 0.08, 0.5, 0.4)],
  lucky: [...fx.arp("glock", ["E5", "G#5", "B5", "E6"], 0.05, 0.4, 0.7), fx.pop(600, 1500, 0.2)],
  open: [...fx.arp("marimba", ["B4", "E5", "G#5"], 0.07, 0.4, 0.8), { inst: "bell", note: "E6", at: 0.2, dur: 0.5, gain: 0.4 }],
  caught: [fx.thud(140, 0.2, 0.45), { wave: "triangle", freq: 700, to: 420, glide: 0.06, dur: 0.12, peak: 0.26, attack: 0.002 }, ...fx.arp("marimba", ["G4", "D#4", "C4"], 0.12, 0.35, 0.7)],
  gotcha: [fx.thud(140, 0.2, 0.4), ...fx.arp("brass", ["E4", "G#4", "B4", "E5"], 0.06, 0.4, 0.65)],
  far: [fx.thud(150, 0.16, 0.2), dust(0, 0.12, 0.1)],
  safe: [...fx.arp("marimba", ["E5", "G#5", "B5", "E6"], 0.06, 0.4, 0.85), { inst: "shaker", note: 1, at: 0.05, dur: 0.1, gain: 0.4 }],
  safeOther: [...fx.arp("marimba", ["E5", "B5"], 0.07, 0.3, 0.45)],
  /** 심장 (k = 얼마나 가까운가) */
  heart: (k: number) => [fx.thud(95, 0.13, 0.25 + k * 0.3), fx.click(210, 0.12 + k * 0.12), { ...fx.thud(80, 0.12, 0.2 + k * 0.25), at: 0.15 }],
  tick: [{ inst: "woodblock", note: "E5", dur: 0.1, gain: 0.9 }],
  vote: [fx.pop(420, 820, 0.2)],
  place: [...fx.arp("pizz", ["E4", "G4", "B4", "E5"], 0.08, 0.3, 0.8), { inst: "gong", note: "E3", at: 0.3, dur: 1, gain: 0.25 }],
  round: [...fx.arp("pizz", ["E4", "D4", "E4", "B3"], 0.14, 0.25, 0.8)],
  result: [...fx.arp("brass", ["E4", "G#4", "B4"], 0.1, 0.5, 0.6)],
  victory: [...fx.arp("brass", ["E4", "G#4", "B4", "E5", "G#5"], 0.09, 0.5, 0.75), ...fx.chord("strings", ["E4", "G#4", "B4", "E5"], 1.8, 0.6, 0.45), { inst: "bell", note: "E6", at: 0.5, dur: 1, gain: 0.5 }],
  defeat: [...fx.arp("marimba", ["B4", "G4", "F#4", "E4"], 0.17, 0.5, 0.6)],
  denied: [fx.buzz(240, 170, 0.14, 0.09)],
  ui: [fx.click(1500, 0.1)],
} satisfies Record<string, SfxRecipe>;

export const DING_SUITE: SuiteConfig = {
  bpm: 132,
  swing: 0.16,
  bgmLevel: 0.2,
  tracks: [
    { voice: "pizz", pattern: "E3 . G3 . B3 . G3 . | E3 . G3 . A#3 . A3 . | D3 . F#3 . A3 . F#3 . | B2 . D#3 . F#3 . B3 .", gain: 0.42 },
    { voice: "woodblock", pattern: "E5 . . . B4 . . . E5 . . . B4 . B4 .", gain: 0.14 },
    { voice: "flute", pattern: ". . . . B4 - . . | . . . . A#4 - A4 . | . . . . F#4 - . . | . . D#5 . B4 - . .", gain: 0.12 },
    { voice: "tick", pattern: "x . x . x . x . x . x . x . x .", gain: 0.16, level: 1 },
    { voice: "bass", pattern: "E2 . . . E2 . . . | E2 . . . F2 . . . | D2 . . . D2 . . . | B1 . . . B1 . D#2 .", gain: 0.36, level: 1 },
    { voice: "kick", pattern: "x . . . x . . . x . . . x . x .", gain: 0.42, level: 2 },
    { voice: "snare", pattern: ". . . . x . . . . . . . x . . x", gain: 0.24, level: 2 },
    { voice: "hat", pattern: "x x x x x x x x x x x x x x x x", gain: 0.12, level: 2 },
    { voice: "brass", pattern: "E4+B4 . . E4+B4 . . G4+B4 . | . . E4+A#4 . . . A4 . | D4+A4 . . D4+A4 . . F#4+A4 . | D#4+B4 . D#4+B4 . F#4 . B4 .", gain: 0.17, level: 2 },
    { voice: "synthBass", pattern: "E2 E2 . E2 E2 . E2 G2 | E2 E2 . E2 F2 . F2 E2 | D2 D2 . D2 D2 . D2 F#2 | B1 B1 . B1 D#2 . F#2 B1", gain: 0.24, level: 2 },
  ],
  sfx: SFX,
};

export const getDingSound = defineSuite(DING_SUITE);
