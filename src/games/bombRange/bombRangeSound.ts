import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";

/**
 * 시한폭탄 사격장 "Tick-Tock Carnival" — A 단조 138 BPM 첩보 스윙: 째깍거리는 하이햇과 림 같은 마림바
 * 위로 피치카토 베이스가 걷는다. 2단계 (BombRangeBoard가 `setIntensity`):
 *   0 웨이브 · 1 보스 폭탄 — 팀파니·낮은 금관 찌르기·빠른 하이햇.
 *
 * 효과음은 스냅샷 이벤트마다 울린다. 소리로만 알리는 신호는 없다 — 폭탄 시간은 숫자·고리 색,
 * 쌍둥이 짝·순서 틀림·폭발 모두 화면 글자·빛·흔들림으로 같이 나온다(접근성).
 */

const SFX = {
  /** 내 발사 */
  shot: [{ wave: "noise", dur: 0.12, peak: 0.16, attack: 0.001, filter: { type: "highpass", freq: 900 } }, fx.thud(180, 0.08, 0.2)],
  /** 동료 발사 (작게) */
  allyShot: [{ wave: "noise", dur: 0.07, peak: 0.05, attack: 0.001, filter: { type: "highpass", freq: 1400 } }],
  /** 빈 탄창 */
  dry: [fx.click(900, 0.1), fx.click(700, 0.06, 0.05)],
  reload: [fx.click(1200, 0.1), fx.click(800, 0.12, 0.35), { wave: "noise", dur: 0.08, peak: 0.06, at: 0.36, filter: { type: "bandpass", freq: 2400, q: 2 } }],
  /** 해체 */
  defuse: [fx.click(2400, 0.1), ...fx.arp("glock", ["E6", "A6"], 0.05, 0.25, 0.45)],
  clutch: [...fx.arp("glock", ["E6", "A6", "C#7"], 0.05, 0.3, 0.6), { inst: "triangle", note: 1, at: 0.1, gain: 0.5 }],
  armor: [{ wave: "square", freq: 1300, to: 900, glide: 0.05, dur: 0.12, peak: 0.07, attack: 0.001, filter: { type: "bandpass", freq: 2200, q: 3 } }, fx.thud(320, 0.08, 0.15)],
  split: [fx.pop(500, 1100, 0.15), fx.pop(600, 1300, 0.12, 0.06)],
  /** 폭발 (목숨 −1) */
  boom: [fx.thud(70, 0.7, 0.6), { wave: "noise", dur: 0.9, peak: 0.22, attack: 0.003, filter: { type: "lowpass", freq: 2600, to: 180 } }],
  /** 풍선 친구를 쐈다 */
  civ: [fx.pop(900, 300, 0.2), { inst: "brass", note: "E4", at: 0.1, dur: 0.3, gain: 0.35 }, { inst: "brass", note: "C4", at: 0.32, dur: 0.5, gain: 0.35 }],
  twinPrime: [{ inst: "bell", note: "E6", dur: 0.3, gain: 0.35 }],
  twinDone: [...fx.chord("vibes", ["A5", "C#6", "E6"], 0.6, 0.5), fx.click(2600, 0.08)],
  twinReset: [{ wave: "square", freq: 300, to: 200, glide: 0.1, dur: 0.12, peak: 0.05, attack: 0.002, filter: { type: "lowpass", freq: 1200 } }],
  clock: [fx.click(2000, 0.1), fx.click(1500, 0.1, 0.18), { inst: "bell", note: "A5", at: 0.3, dur: 0.8, gain: 0.45 }],
  med: [...fx.arp("vibes", ["A5", "E6", "A6"], 0.06, 0.4, 0.6)],
  blast: [...fx.arp("chip", ["A5", "E6", "A6"], 0.04, 0.12, 0.5), fx.thud(120, 0.2, 0.3)],
  blastFx: [fx.thud(100, 0.3, 0.4), { wave: "noise", dur: 0.35, peak: 0.12, attack: 0.002, filter: { type: "lowpass", freq: 3000, to: 400 } }],
  /** 전선 */
  snip: [fx.click(3000, 0.14), fx.click(2200, 0.1, 0.04), { inst: "glock", note: "A6", at: 0.05, dur: 0.2, gain: 0.35 }],
  wrong: [fx.buzz(220, 110, 0.4, 0.12)],
  warn: [0, 0.5, 1].flatMap((at) => [{ wave: "square" as const, freq: 880, to: 660, glide: 0.2, dur: 0.35, peak: 0.06, attack: 0.01, at, filter: { type: "lowpass" as const, freq: 2400 } }]),
  shuffle: [fx.whoosh(400, 1800, 0.35, 0.08)],
  bossBoom: [fx.thud(50, 1.2, 0.7), { wave: "noise", dur: 1.6, peak: 0.26, attack: 0.005, filter: { type: "lowpass", freq: 3000, to: 120 } }],
  bossDefused: [...fx.arp("brass", ["A4", "C#5", "E5", "A5"], 0.09, 0.5, 0.65), { inst: "timpani", note: "A2", at: 0.4, dur: 1, gain: 0.55 }],
  wave: [...fx.arp("marimba", ["A4", "E5"], 0.08, 0.3, 0.5)],
  stage: [...fx.arp("brass", ["A3", "E4", "A4", "C5"], 0.1, 0.45, 0.6)],
  clear: [...fx.arp("brass", ["A4", "C#5", "E5", "A5"], 0.1, 0.5), ...fx.chord("strings", ["A3", "C#4", "E4", "A4"], 1.8, 0.7, 0.45)],
  victory: [...fx.arp("brass", ["A4", "C#5", "E5", "A5", "C#6"], 0.09, 0.5), ...fx.chord("strings", ["A3", "C#4", "E4", "A4"], 2.2, 0.7, 0.5), { inst: "timpani", note: "A2", at: 0.45, dur: 1.4, gain: 0.6 }],
  defeat: [{ inst: "brass", note: "E4", dur: 0.4, gain: 0.5 }, { inst: "brass", note: "C4", at: 0.32, dur: 0.4, gain: 0.5 }, { inst: "brass", note: "A3", at: 0.64, dur: 1, gain: 0.5 }],
  /** 터지기 직전 깜빡임 */
  beep: [{ wave: "square", freq: 1760, dur: 0.05, peak: 0.035, attack: 0.001, filter: { type: "lowpass", freq: 4000 } }],
} satisfies Record<string, SfxRecipe>;

export const BOMB_RANGE_SUITE: SuiteConfig = {
  bpm: 138,
  swing: 0.12,
  tracks: [
    { voice: "kick", pattern: "x . . . . . x . x . . . . . . .", gain: 0.32 },
    { voice: "snare", pattern: ". . . . x . . . . . . . x . . .", gain: 0.2 },
    { voice: "hat", pattern: "x . x . x . x . x . x . x . x .", gain: 0.11, maxLevel: 1 },
    { voice: "hat", pattern: "x x x x x x x x x x x x x x x x", gain: 0.1, level: 1 },
    { voice: "pizz", pattern: "A2 . E2 . A2 . C3 . | F2 . C3 . F2 . A2 . | D2 . A2 . D2 . F2 . | E2 . B2 . E2 . G#2 .", gain: 0.3 },
    { voice: "marimba", pattern: "A4 . . E5 . . A4 . | . . C5 . B4 . A4 . | F4 . . C5 . . F4 . | E4 . G#4 . B4 . E5 .", gain: 0.12 },
    { voice: "glock", div: 2, pattern: ". . E6 . . . C6 . | . . A5 . . . F5 . | . . D6 . . . A5 . | . . B5 . G#5 . E5 .", gain: 0.05, maxLevel: 1 },
    // 1단계: 보스 폭탄
    { voice: "brass", div: 2, pattern: "A3+E4 . . . A3+E4 . . . | F3+C4 . . . F3+C4 . . . | D3+A3 . . . D3+A3 . . . | E3+B3 . . . E3+G#3 . . .", gain: 0.09, level: 1 },
    { voice: "timpani", pattern: "x . . . . . . . x . . . . . x .", gain: 0.28, level: 1 },
    { voice: "strings", div: 2, pattern: "A4 - - - C5 - - - | F4 - - - A4 - - - | D4 - - - F4 - - - | E4 - - - G#4 - B4 -", gain: 0.05, level: 1 },
  ],
  sfx: SFX,
};

export const getBombRangeSound = defineSuite(BOMB_RANGE_SUITE);
