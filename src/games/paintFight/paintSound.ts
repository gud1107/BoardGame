import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";

/**
 * 물감 총싸움 "물감 펑크" — 라단조 126 BPM. 통통 튀는 베이스와 박수, 짧게 끊는 오르간.
 *   0 준비·결과 — 베이스와 하이햇 · 1 싸움 — 드럼과 가락 · 2 막판 30초 — 금관과 빠른 셰이커가 몰아친다.
 * 소리로만 알리는 신호는 없다: 물감 부족은 게이지와 글자로, 점수 가림은 배너로도 보인다(접근성).
 * 휴대폰 스피커는 400Hz 아래가 잘 안 들려서 낮은 소리에는 늘 높은 "철퍽"을 겹친다.
 */
const wet = (at: number, dur: number, peak: number, from = 1800, to = 500) => ({ wave: "noise" as const, at, dur, peak, attack: 0.003, filter: { type: "bandpass" as const, freq: from, to, q: 1.1 } });
const drip = (at: number, freq: number, peak = 0.1) => ({ wave: "sine" as const, at, freq, to: freq * 1.7, glide: 0.05, dur: 0.07, peak, attack: 0.002 });

const SFX = {
  tick: [{ inst: "woodblock", note: "D5", dur: 0.1, gain: 0.9 }, drip(0.02, 900, 0.06)],
  go: [...fx.chord("brass", ["D4", "A4", "D5"], 0.45, 0.5), { inst: "whistle", note: "A5", dur: 0.4, gain: 0.7 }, wet(0.05, 0.3, 0.16)],
  /** 물총 한 발: 퓻 */
  shot: (k: number) => [{ wave: "noise", dur: 0.055, peak: 0.1, attack: 0.002, filter: { type: "bandpass", freq: 2300 + k * 700, to: 1300, q: 1.6 } }, { wave: "triangle", freq: 620 + k * 160, to: 340, glide: 0.04, dur: 0.05, peak: 0.05, attack: 0.002 }],
  bucket: [fx.whoosh(500, 1900, 0.2, 0.13), wet(0.06, 0.24, 0.2, 2200, 500)],
  flick: [fx.whoosh(700, 2300, 0.14, 0.12), wet(0.05, 0.14, 0.14)],
  /** 롤러가 구르는 소리 */
  roll: [{ wave: "noise", dur: 0.2, peak: 0.13, attack: 0.05, tremolo: 17, filter: { type: "bandpass", freq: 1100, to: 850, q: 0.9 } }],
  splat: (k: number) => [wet(0, 0.08 + k * 0.05, 0.14 + k * 0.08, 1700, 600)],
  /** 물감이 바닥: 딸깍 */
  empty: [fx.click(1300, 0.12), { ...fx.click(900, 0.1), at: 0.05 }],
  slide: [{ wave: "noise", dur: 0.32, peak: 0.1, attack: 0.05, filter: { type: "bandpass", freq: 900, to: 2300, q: 0.8 } }, drip(0.05, 520, 0.06)],
  full: [drip(0, 620, 0.12), drip(0.07, 830, 0.12), drip(0.14, 1100, 0.1)],
  toss: [fx.whoosh(500, 1300, 0.22, 0.12)],
  boom: [fx.thud(130, 0.24, 0.42), wet(0, 0.38, 0.32, 2400, 320), drip(0.12, 700, 0.09), drip(0.2, 950, 0.07)],
  hit: [wet(0, 0.09, 0.2, 2100, 700), { wave: "triangle", freq: 880, to: 620, glide: 0.04, dur: 0.06, peak: 0.12, attack: 0.002 }],
  ouch: [fx.thud(180, 0.12, 0.34), wet(0, 0.14, 0.22, 1300, 420)],
  /** 상대를 흠뻑 */
  ko: [wet(0, 0.3, 0.26, 2600, 380), ...fx.arp("marimba", ["D5", "F5", "A5", "D6"], 0.05, 0.22, 0.6)],
  koOther: [wet(0, 0.22, 0.09, 1700, 420)],
  /** 내가 흠뻑 */
  out: [fx.thud(110, 0.3, 0.42), wet(0, 0.6, 0.3, 1900, 230), { inst: "marimba", note: "D4", at: 0.16, dur: 0.3, gain: 0.5 }, { inst: "marimba", note: "A3", at: 0.32, dur: 0.4, gain: 0.5 }],
  back: [fx.pop(420, 950, 0.18), drip(0.08, 800, 0.1), { inst: "glock", note: "A5", at: 0.1, dur: 0.3, gain: 0.35 }],
  ready: [...fx.arp("glock", ["A5", "D6", "F6"], 0.06, 0.35, 0.55), wet(0, 0.12, 0.08)],
  rain: [{ wave: "noise", dur: 1.6, peak: 0.16, attack: 0.25, filter: { type: "bandpass", freq: 1700, to: 1200, q: 0.5 } }, fx.thud(90, 0.5, 0.3), { inst: "timpani", note: "D2", gain: 0.5 }],
  final: [...fx.chord("brass", ["D4", "F4", "A4"], 0.3, 0.5), ...fx.chord("brass", ["E4", "G4", "C5"], 0.5, 0.5, 0.25), { inst: "whistle", note: "D6", dur: 0.3, gain: 0.5 }],
  hide: [fx.whoosh(2400, 500, 0.5, 0.12), { inst: "vibes", note: "A4", dur: 0.6, gain: 0.4 }, { inst: "vibes", note: "D#5", at: 0.12, dur: 0.8, gain: 0.4 }],
  end: [{ inst: "whistle", note: "A5", dur: 0.25, gain: 0.8 }, { inst: "whistle", note: "A5", at: 0.32, dur: 0.7, gain: 0.8 }],
  /** 결과 막대가 차오르는 두구두구 */
  drum: [...Array.from({ length: 16 }, (_, i) => ({ inst: "snare", note: 1, at: i * 0.085, dur: 0.08, gain: 0.14 + i * 0.022 })), { wave: "triangle", freq: 330, to: 700, glide: 1.3, dur: 1.4, peak: 0.05, attack: 0.3 }],
  roundWin: [...fx.arp("brass", ["D4", "F#4", "A4", "D5"], 0.08, 0.5, 0.7), wet(0.1, 0.4, 0.2), { inst: "crackle", note: 1, at: 0.2, gain: 0.4 }],
  roundLose: [...fx.arp("marimba", ["A4", "F4", "D4"], 0.15, 0.4, 0.6)],
  victory: [...fx.arp("brass", ["D4", "F#4", "A4", "D5", "F#5"], 0.09, 0.5, 0.75), ...fx.chord("strings", ["D4", "F#4", "A4", "D5"], 1.8, 0.6, 0.45), wet(0.4, 0.5, 0.2)],
  defeat: [...fx.arp("marimba", ["A4", "F4", "E4", "D4"], 0.17, 0.5, 0.6)],
  denied: [fx.buzz(240, 170, 0.14, 0.07)],
  ui: [fx.click(1500, 0.1)],
} satisfies Record<string, SfxRecipe>;

export const PAINT_SUITE: SuiteConfig = {
  bpm: 126,
  swing: 0.12,
  bgmLevel: 0.2,
  tracks: [
    { voice: "bass", pattern: "D2 . . D3 . . D2 . | . D2 F2 . G2 . A2 . | C2 . . C3 . . C2 . | . C2 E2 . G2 . A2 .", gain: 0.42 },
    { voice: "hat", pattern: "x . x . x . x x x . x . x . x .", gain: 0.12 },
    { voice: "organ", pattern: ". . D4+F4+A4 . . . D4+F4+A4 . | . . . . D4+G4+B4 . . . | . . C4+E4+G4 . . . C4+E4+G4 . | . . . . C4+F4+A4 . . .", gain: 0.12 },
    { voice: "kick", pattern: "x . . . x . . . x . . . x . x .", gain: 0.36, level: 1 },
    { voice: "clap", pattern: ". . . . x . . . . . . . x . . .", gain: 0.2, level: 1 },
    { voice: "marimba", pattern: "A4 . D5 . F5 . D5 . | G5 - F5 . D5 . . . | G4 . C5 . E5 . C5 . | D5 - C5 . A4 . . . | A4 . D5 . F5 . A5 . | G5 - F5 . D5 . F5 . | E5 . G5 . E5 . C5 . | D5 - - . . . . .", gain: 0.24, level: 1 },
    { voice: "shaker", pattern: "x x x x x x x x x x x x x x x x", gain: 0.12, level: 2 },
    { voice: "brass", pattern: "D4+A4 . . D4+A4 . . . . | . . D4+B4 . . . . . | C4+G4 . . C4+G4 . . . . | . . C4+A4 . D4+A4 . . .", gain: 0.16, level: 2 },
  ],
  sfx: SFX,
};

export const getPaintSound = defineSuite(PAINT_SUITE);
