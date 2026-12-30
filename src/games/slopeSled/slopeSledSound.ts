import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";

/**
 * 비탈길 썰매 "눈사태 폴카" — 사장조 152 BPM. 쿵짝 만돌린과 피치카토 위로 휘파람 가락이 신나게 미끄러진다.
 *   0 출발선 — 쿵짝만 · 1 활강 — 가락·방울 · 2 눈사태가 코앞이거나 결승이 가까울 때 — 북과 금관이 몰아친다.
 * 소리로만 알리는 신호는 없다: 눈사태는 거리 숫자·뒤 거울·흐려지는 화면으로, 눈덩이는 바닥의 빨간 줄로도 보인다(접근성).
 * 휴대폰 스피커는 400Hz 아래가 잘 안 들려서, 낮은 소리에는 늘 높은 눈 갈리는 소리를 겹친다.
 */
const spray = (at: number, dur: number, peak: number, freq = 2600) => ({ wave: "noise" as const, at, dur, peak, attack: 0.008, filter: { type: "bandpass" as const, freq, to: freq * 0.5, q: 0.7 } });

const SFX = {
  tick: [{ inst: "woodblock", note: "C5", dur: 0.1, gain: 0.9 }, { inst: "bell", note: "G5", dur: 0.18, gain: 0.25 }],
  go: [...fx.chord("brass", ["G3", "D4", "G4", "B4"], 0.5, 0.45), spray(0, 0.5, 0.16), { inst: "bell", note: "D6", at: 0.05, dur: 0.4, gain: 0.35 }],
  jump: [fx.whoosh(600, 2600, 0.3, 0.15), { wave: "triangle", freq: 330, to: 760, glide: 0.2, dur: 0.26, peak: 0.14, attack: 0.005 }],
  land: [fx.thud(110, 0.16, 0.34), spray(0, 0.22, 0.2, 1900)],
  /** 몸이 돌 때 */
  spin: [fx.whoosh(1200, 3200, 0.22, 0.12), fx.whoosh(1400, 3600, 0.22, 0.1)],
  trick: (n: number) => [...fx.arp("glock", n > 1 ? ["G5", "B5", "D6", "G6", "B6"] : ["G5", "B5", "D6"], 0.05, 0.25, 0.6), spray(0, 0.2, 0.14)],
  snack: [...fx.arp("marimba", ["D5", "G5", "B5"], 0.04, 0.2, 0.6), fx.whoosh(900, 2400, 0.2, 0.07)],
  near: [fx.whoosh(3000, 900, 0.16, 0.13)],
  crash: [fx.thud(130, 0.22, 0.45), { ...fx.click(700, 0.24) }, spray(0.02, 0.4, 0.26, 1500), { inst: "woodblock", note: "G3", at: 0.02, dur: 0.1, gain: 0.7 }, { wave: "triangle", freq: 700, to: 260, glide: 0.35, at: 0.08, dur: 0.4, peak: 0.08, attack: 0.01 }],
  crashOther: [{ ...fx.click(700, 0.08) }, spray(0, 0.18, 0.07, 1500)],
  smash: [spray(0, 0.16, 0.28, 3000), fx.thud(240, 0.08, 0.26), { inst: "marimba", note: "E5", dur: 0.1, gain: 0.35 }],
  /** 밀치기: 내가 밀었다 / 내가 밀렸다 / 헛손질 */
  shove: [fx.thud(190, 0.12, 0.42), { ...fx.click(1100, 0.2) }, fx.whoosh(1900, 700, 0.15, 0.14)],
  shoved: [fx.thud(150, 0.16, 0.45), spray(0.02, 0.25, 0.18, 1800), { wave: "triangle", freq: 520, to: 330, glide: 0.18, dur: 0.22, peak: 0.12, attack: 0.004 }],
  miss: [fx.whoosh(1500, 700, 0.13, 0.08)],
  bump: [fx.thud(260, 0.06, 0.2), { ...fx.click(900, 0.08) }],
  ko: [{ inst: "glock", note: "D6", dur: 0.2, gain: 0.45 }, { inst: "glock", note: "G6", at: 0.06, dur: 0.3, gain: 0.45 }],
  /** 빙하 틈에 빠짐: 아아아— */
  fall: [{ wave: "triangle", freq: 1100, to: 260, glide: 0.85, dur: 0.95, peak: 0.16, attack: 0.01, vibrato: { rate: 9, depth: 0.03 } }, { ...spray(0.8, 0.3, 0.18, 1700) }],
  out: [fx.whoosh(500, 2200, 0.2, 0.12), { inst: "marimba", note: "D5", at: 0.1, dur: 0.15, gain: 0.4 }],
  /** 눈사태가 가까울 때 우르릉. arg = 0~1 얼마나 가까운가 */
  rumble: (k: number) => [
    { wave: "noise", dur: 0.75, peak: 0.1 + 0.22 * k, attack: 0.18, filter: { type: "lowpass", freq: 240 + 260 * k } },
    { wave: "noise", dur: 0.7, peak: 0.02 + 0.07 * k, attack: 0.2, filter: { type: "bandpass", freq: 900, to: 600, q: 0.6 } },
  ],
  buried: [{ wave: "noise", dur: 1.3, peak: 0.42, attack: 0.02, filter: { type: "lowpass", freq: 1900, to: 180 } }, fx.thud(80, 0.5, 0.5), { inst: "marimba", note: "D4", at: 0.55, dur: 0.4, gain: 0.5 }, { inst: "marimba", note: "G3", at: 0.8, dur: 0.6, gain: 0.5 }],
  buriedOther: [spray(0, 0.4, 0.1, 1100), { inst: "bell", note: "D5", at: 0.08, dur: 0.3, gain: 0.22 }],
  roll: [{ wave: "noise", dur: 0.6, peak: 0.16, attack: 0.05, tremolo: 11, filter: { type: "bandpass", freq: 700, to: 1100, q: 0.8 } }, { inst: "woodblock", note: "C4", dur: 0.1, gain: 0.5 }],
  /** 내 뒤로 눈덩이가 온다 */
  warn: [{ inst: "chip", note: "B5", dur: 0.08, gain: 0.7 }, { inst: "chip", note: "B5", at: 0.13, dur: 0.08, gain: 0.7 }],
  ballHit: [fx.thud(140, 0.2, 0.42), spray(0, 0.35, 0.3, 2200)],
  done: [...fx.arp("brass", ["G3", "B3", "D4", "G4"], 0.07, 0.4), { inst: "bell", note: "G5", at: 0.28, dur: 0.7, gain: 0.5 }, { inst: "bell", note: "D6", at: 0.38, dur: 0.7, gain: 0.4 }],
  doneOther: [{ inst: "bell", note: "G5", dur: 0.4, gain: 0.3 }],
  mark: [{ inst: "glock", note: "B5", dur: 0.2, gain: 0.35 }, { inst: "glock", note: "D6", at: 0.07, dur: 0.25, gain: 0.35 }],
  record: [...fx.arp("brass", ["G3", "B3", "D4", "G4", "B4"], 0.08, 0.45), ...fx.chord("strings", ["G3", "B3", "D4", "G4"], 1.5, 0.5, 0.4)],
  victory: [...fx.arp("brass", ["G3", "D4", "G4", "B4", "D5"], 0.09, 0.5), ...fx.chord("strings", ["G3", "B3", "D4", "G4"], 1.8, 0.6, 0.45), { inst: "triangle", note: "G5", at: 0.45, gain: 0.6 }],
  defeat: [{ inst: "marimba", note: "D5", dur: 0.3, gain: 0.5 }, { inst: "marimba", note: "B4", at: 0.18, dur: 0.3, gain: 0.5 }, { inst: "marimba", note: "G4", at: 0.36, dur: 0.7, gain: 0.5 }],
  ready: [{ inst: "vibes", note: "D5", dur: 0.2, gain: 0.35 }],
  denied: [{ wave: "square", freq: 200, to: 160, glide: 0.06, dur: 0.07, peak: 0.08, attack: 0.002, filter: { type: "lowpass", freq: 1100 } }],
  ui: [fx.click(1200, 0.12)],
} satisfies Record<string, SfxRecipe>;

export const SLOPE_SLED_SUITE: SuiteConfig = {
  bpm: 152,
  bgmLevel: 0.2,
  tracks: [
    { voice: "upright", div: 2, pattern: "G2 . D3 . G2 . D3 . | C3 . G2 . C3 . G2 . | D3 . A2 . D3 . A2 . | G2 . D3 . G2 . D3 .", gain: 0.42 },
    { voice: "pizz", div: 2, pattern: ". B3 . B3 . B3 . B3 | . E4 . E4 . E4 . E4 | . F#4 . F#4 . F#4 . F#4 | . B3 . B3 . B3 . B3", gain: 0.2 },
    { voice: "mandolin", div: 2, pattern: ". D4 . D4 . D4 . D4 | . G4 . G4 . G4 . G4 | . A4 . A4 . A4 . A4 | . D4 . D4 . D4 . D4", gain: 0.1 },
    { voice: "whistle", div: 2, pattern: "D5 . B4 D5 G5 - D5 . | E5 . C5 E5 G5 - E5 . | F#5 . D5 F#5 A5 - F#5 . | G5 F#5 E5 D5 B4 - . . | D5 . B4 D5 G5 - B5 . | A5 G5 E5 C5 E5 - G5 . | F#5 . A5 F#5 D5 - F#5 . | G5 - . D5 G5 - . .", gain: 0.12, level: 1 },
    { voice: "shaker", div: 2, pattern: "x x x x x x x x", gain: 0.12, level: 1 },
    { voice: "triangle", div: 2, pattern: "x . . . x . . .", gain: 0.16, level: 1 },
    { voice: "snare", div: 2, pattern: ". . x . . . x x", gain: 0.13, level: 2 },
    { voice: "kick", div: 2, pattern: "x . x . x . x .", gain: 0.34, level: 2 },
    { voice: "brass", div: 2, pattern: "G3 . . G3 . . G3 . | C4 . . C4 . . C4 . | D4 . . D4 . . D4 . | G3 . . G3 . D4 G4 .", gain: 0.12, level: 2 },
  ],
  sfx: SFX,
};

export const getSlopeSledSound = defineSuite(SLOPE_SLED_SUITE);
