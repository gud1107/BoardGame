import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";

/**
 * "똑딱상회의 밤" — 창작 오르골 모음곡, F 장조 104 BPM. 단계 0~3은 라운드가 흐르며 차례로 바뀌는 분위기일 뿐
 * 아무 신호도 아니고, 4는 문이 열렸거나 시간이 얼마 안 남았을 때다. 똑딱 시계 소리만 늘 깔린다.
 * 소리로만 알리는 신호는 없다 — 종·장난·단지는 모두 글자와 그림으로도 나온다. arg = 크기 0~1.
 */
const vol = (v: number) => (v > 0 && v <= 1 ? v : 1);

const SFX = {
  step: [fx.click(520, 0.05), { wave: "noise", dur: 0.04, peak: 0.025, filter: { type: "bandpass", freq: 1900, q: 2 } }],
  keeperStep: [fx.thud(74, 0.12, 0.2)],
  /** 내 몸이 움찔 */
  twitch: [fx.pop(520, 760, 0.1), { ...fx.pop(560, 820, 0.08), at: 0.12 }],
  chicken: (v: number) => [0, 0.32, 0.64, 1.1, 1.42, 1.74, 2.2].map((at) => ({ wave: "sawtooth" as const, freq: 620, to: 980, glide: 0.09, at, dur: 0.15, peak: 0.12 * vol(v), attack: 0.005, filter: { type: "bandpass" as const, freq: 1500, q: 3 } })),
  whirl: (v: number) => [{ wave: "triangle", freq: 300, to: 1100, glide: 2, dur: 2.3, peak: 0.1 * vol(v), attack: 0.05, vibrato: { rate: 14, depth: 0.1 } }],
  hiccup: (v: number) => [fx.pop(360, 1250, 0.32 * vol(v)), { ...fx.pop(330, 1150, 0.26 * vol(v)), at: 0.6 }, { ...fx.pop(380, 1320, 0.3 * vol(v)), at: 1.2 }],
  nut: (v: number) => [
    { wave: "square", freq: 150, to: 92, glide: 1.2, dur: 1.4, peak: 0.08 * vol(v), attack: 0.02, vibrato: { rate: 21, depth: 0.12 }, filter: { type: "lowpass", freq: 700 } },
    { inst: "glock", note: "A5", at: 1.65, dur: 0.2, gain: 0.5 * vol(v) },
    { inst: "glock", note: "E5", at: 1.81, dur: 0.2, gain: 0.35 * vol(v) },
  ],
  boogie: (v: number) => [0, 0.3, 0.6, 0.9, 1.2, 1.5, 1.8, 2.1, 2.4].map((at, i) => ({ inst: "marimba", note: i % 2 ? "A4" : "F4", at, dur: 0.2, gain: 0.45 * vol(v) })),
  burst: (v: number) => [fx.whoosh(300, 2400, 0.5, 0.2 * vol(v)), ...fx.arp("marimba", ["F4", "B4", "F5", "B5", "F4", "B4"], 0.13, 0.25, 0.5 * vol(v))],
  candy: [...fx.arp("glock", ["F5", "A5", "C6", "F6"], 0.06, 0.6, 0.55)],
  /** 시계공이 듣는 단지 소리 */
  jar: (v: number) => [fx.click(1700, 0.2 * vol(v)), { inst: "glock", note: "C6", at: 0.05, dur: 0.6, gain: 0.5 * vol(v) }],
  /** 간지럼 종: 땡 — 하고 킥킥 */
  bell: [{ inst: "bell", note: "C5", dur: 2.2, gain: 0.9 }, { inst: "bell", note: "G5", at: 0.02, dur: 1.8, gain: 0.5 }, fx.click(2200, 0.2), ...[0.3, 0.42, 0.54, 0.66].map((at, i) => ({ ...fx.pop(700 + (i % 2) * 180, 980, 0.1), at }))],
  wind: [0, 0.07, 0.14, 0.21, 0.28].map((at, i) => fx.click(800 + i * 160, 0.16, at)),
  wrong: [{ wave: "sawtooth", freq: 240, to: 900, glide: 0.5, dur: 0.6, peak: 0.12, attack: 0.01, vibrato: { rate: 26, depth: 0.2 } }, fx.buzz(200, 120, 0.4, 0.1, 0.4)],
  caught: [fx.pop(700, 240, 0.3), fx.thud(80, 0.4, 0.5, 0.18), ...fx.arp("marimba", ["C5", "A4", "F4", "C4"], 0.1, 0.4, 0.5)],
  doorsOpen: [fx.whoosh(260, 2000, 0.8, 0.16), ...fx.arp("harp", ["F4", "A4", "C5", "F5", "A5", "C6"], 0.08, 1.4, 0.6)],
  escape: [fx.whoosh(500, 3000, 0.5, 0.14), ...fx.arp("glock", ["C6", "F6", "A6"], 0.07, 0.7, 0.5)],
  prank: [fx.pop(420, 900, 0.16), { inst: "marimba", note: "C5", at: 0.1, dur: 0.3, gain: 0.4 }],
  heart: (v: number) => [fx.thud(58, 0.13, 0.35 * vol(v)), fx.thud(50, 0.15, 0.25 * vol(v), 0.17)],
  denied: [fx.buzz(180, 140, 0.1, 0.06)],
  ui: [fx.click(900, 0.05)],
  round: [...fx.arp("glock", ["F5", "C6", "A5", "F6"], 0.12, 0.8, 0.5)],
  victory: [...fx.arp("harp", ["F4", "A4", "C5", "F5", "A5", "C6", "F6"], 0.09, 1.6, 0.6), ...fx.chord("strings", ["F4", "A4", "C5"], 2.6, 0.45, 0.5)],
  defeat: [...fx.arp("musicbox", ["C5", "Bb4", "G4", "F4"], 0.28, 1.2, 0.6), fx.thud(60, 0.6, 0.3, 1.1)],
} satisfies Record<string, SfxRecipe>;

export const WINDUP_PRETEND_SUITE: SuiteConfig = {
  bpm: 104,
  bgmLevel: 1,
  tracks: [
    { voice: "tock", div: 4, pattern: "x . x .", gain: 0.05 },
    // 0: 뒤뚱뒤뚱 걷는 저음과 짧은 가락
    { voice: "marimba", div: 4, pattern: "F3 C4 F3 C4 | Bb2 F3 C3 G3 | F3 C4 D3 A3 | G3 C3 F3 .", gain: 0.12, maxLevel: 1 },
    { voice: "musicbox", div: 4, pattern: "A5 . C6 A5 F5 . G5 . | D5 . F5 D5 E5 . . . | A5 . C6 D6 A5 . F5 . | G5 E5 C5 E5 F5 . . .", gain: 0.13, maxLevel: 1 },
    // 1: 길게 도는 가락
    { voice: "pad", div: 16, pattern: "F3+C4 | D3+A3 | Bb2+F3 | C3+G3", gain: 0.13, level: 1, maxLevel: 2 },
    { voice: "musicbox", div: 4, pattern: "C6 . A5 . | F5 . A5 . | D6 . Bb5 . | G5 . . .", gain: 0.19, level: 1, maxLevel: 2 },
    // 2: 두 음씩 꾸벅
    { voice: "glock", div: 4, pattern: "F6 C6 . . | F6 C6 . . | E6 Bb5 . . | D6 A5 . .", gain: 0.15, level: 2, maxLevel: 3 },
    { voice: "marimba", div: 4, pattern: "F3 . A3 . | Bb3 . G3 .", gain: 0.165, level: 2, maxLevel: 3 },
    // 3: 띄엄띄엄 졸린 자장가
    { voice: "pad", div: 16, pattern: "Bb2+F3 | F2+C3", gain: 0.2, level: 3, maxLevel: 4 },
    { voice: "musicbox", div: 4, pattern: "D5 . . . | C5 . . A4 | Bb4 . . . | A4 . . .", gain: 0.21, level: 3, maxLevel: 4 },
    // 4 막판: 위로 튀어 오르는 팡파르
    { voice: "marimba", div: 2, pattern: "F3 F3 C4 F3 A3 F3 C4 F3 | Bb3 Bb3 D4 Bb3 C4 C4 G3 C4", gain: 0.1, level: 4 },
    { voice: "glock", div: 2, pattern: "F5 A5 C6 F6 . F6 . . | G5 Bb5 D6 G6 . E6 . .", gain: 0.09, level: 4 },
  ],
  sfx: SFX,
};

export const getWindupPretendSound = defineSuite(WINDUP_PRETEND_SUITE);
