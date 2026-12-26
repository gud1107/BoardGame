import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";

/**
 * 공벼락 "Thunder Court" — A 단조 138 BPM 전자 록: 달리는 신스 베이스와 킥 위로 오르간 스탭이 몰아친다.
 * 판 상황에 따라 두꺼워진다 (BallStormBoard가 레벨을 넘긴다):
 *   0 상점·카운트다운 · 1 싸움 — 하이햇·아르페지오 · 2 최후의 2인 또는 ⛈️ 공벼락 — 리드 멜로디·탐 필인.
 *
 * 효과음은 시뮬 이벤트(sim.ts `GameEvent`)마다 보드가 울린다.
 * 소리로만 알리는 신호는 없다 — 대포 조준은 바닥의 빨간 선, 공벼락·새 공은 배너, 폭탄은 바닥 원으로도 보인다(접근성).
 */

const SFX = {
  jump: [{ wave: "sine", freq: 400, to: 940, glide: 0.15, dur: 0.17, peak: 0.12, attack: 0.004 }, fx.whoosh(900, 2000, 0.15, 0.05)],
  land: [fx.thud(170, 0.1, 0.22)],
  roll: [fx.whoosh(400, 2200, 0.24, 0.13), fx.thud(140, 0.08, 0.12, 0.18)],
  /** 대기 중인데 누름 */
  denied: [{ wave: "square", freq: 180, to: 150, glide: 0.06, dur: 0.07, peak: 0.09, attack: 0.002, filter: { type: "lowpass", freq: 900 } }],
  /** 구르기·도구를 다시 쓸 수 있음 */
  ready: [{ inst: "vibes", note: "A5", dur: 0.2, gain: 0.3 }, { inst: "vibes", note: "E6", at: 0.06, dur: 0.25, gain: 0.25 }],
  /** 대포가 조준 — 위이잉 */
  aim: [{ wave: "sawtooth", freq: 220, to: 660, glide: 0.7, dur: 0.75, peak: 0.08, attack: 0.05, filter: { type: "lowpass", freq: 1600 } }],
  /** 대포 발사 — 뻥 */
  fire: [fx.pop(520, 130, 0.2), fx.thud(95, 0.22, 0.3), { wave: "noise", dur: 0.12, peak: 0.08, attack: 0.002, filter: { type: "lowpass", freq: 1500 } }],
  /** 벽에 튕김. arg = 세기 0~1 */
  bounce: (v: number) => {
    const k = v > 0 && v <= 1 ? v : 0.5;
    return [{ wave: "sine", freq: 340 - 160 * k, to: 110, glide: 0.07, dur: 0.1, peak: 0.2 * k, attack: 0.002 }];
  },
  pop: [fx.pop(700, 1300, 0.1)],
  split: [fx.pop(300, 900, 0.18), ...fx.arp("glock", ["A5", "C6", "E6"], 0.04, 0.2, 0.35)],
  /** 💣 폭탄 */
  boom: [fx.thud(58, 0.6, 0.5), { wave: "noise", dur: 0.6, peak: 0.2, attack: 0.003, filter: { type: "lowpass", freq: 1800, to: 120 } }],
  close: [fx.whoosh(2200, 500, 0.28, 0.12), { inst: "glock", note: "E6", at: 0.04, dur: 0.12, gain: 0.25 }],
  hurdle: [...fx.arp("vibes", ["A5", "C6", "E6"], 0.05, 0.3, 0.42)],
  /** 누가 맞음 / 내가 맞음 */
  strike: [fx.thud(110, 0.25, 0.5), { wave: "noise", dur: 0.3, peak: 0.16, attack: 0.002, filter: { type: "bandpass", freq: 1500, to: 600, q: 0.7 } }],
  myOut: [fx.buzz(330, 110, 0.6, 0.14), { inst: "marimba", note: "A2", at: 0.12, dur: 0.5, gain: 0.5 }],
  bump: [{ wave: "sine", freq: 280, to: 120, glide: 0.1, dur: 0.14, peak: 0.25, attack: 0.002 }, { wave: "noise", dur: 0.06, peak: 0.07, filter: { type: "lowpass", freq: 1800 } }],
  /** 도구 */
  bat: [fx.whoosh(700, 3200, 0.18, 0.32)],
  shield: [{ inst: "bell", note: "A5", dur: 0.5, gain: 0.4 }, { wave: "sine", freq: 300, to: 900, glide: 0.25, dur: 0.35, peak: 0.08, attack: 0.01 }],
  frost: [...fx.arp("glock", ["E6", "D6", "B5", "A5"], 0.05, 0.4, 0.4), { wave: "noise", dur: 0.5, peak: 0.06, attack: 0.02, filter: { type: "highpass", freq: 4500 } }],
  blink: [{ wave: "sine", freq: 1400, to: 300, glide: 0.1, dur: 0.12, peak: 0.12, attack: 0.002 }, { wave: "sine", freq: 300, to: 1600, glide: 0.12, at: 0.11, dur: 0.15, peak: 0.12, attack: 0.002 }],
  wave: [fx.thud(75, 0.4, 0.45), fx.whoosh(300, 1400, 0.35, 0.14)],
  /** 공을 되받아침 — 깡! */
  smack: [{ wave: "triangle", freq: 820, to: 640, glide: 0.05, dur: 0.16, peak: 0.24, attack: 0.001 }, fx.click(2600, 0.1), fx.thud(200, 0.1, 0.3)],
  coin: [...fx.coin(0, 1900, 0.13)],
  shot: [fx.thud(80, 0.3, 0.35), fx.whoosh(300, 900, 0.25, 0.08)],
  /** 새 공 종류 · 공벼락 */
  unlock: [...fx.arp("stab", ["A4", "C5", "E5", "G5"], 0.06, 0.3, 1.3)],
  storm: [fx.thud(45, 1.1, 0.55), { wave: "noise", dur: 1.4, peak: 0.16, attack: 0.02, filter: { type: "lowpass", freq: 900, to: 90 } }, ...fx.chord("brass", ["A3", "C4", "E4"], 0.7, 0.55, 0.1)],
  /** 상점 */
  shop: [...fx.arp("marimba", ["A4", "C5", "E5", "A5"], 0.07, 0.3, 0.5)],
  buy: [...fx.coin(0, 1500, 0.12), { inst: "bell", note: "E5", at: 0.05, dur: 0.3, gain: 0.35 }],
  crate: [fx.thud(160, 0.12, 0.3), ...fx.arp("glock", ["A5", "C6", "E6", "A6"], 0.06, 0.4, 0.5).map((n) => ({ ...n, at: (n.at ?? 0) + 0.1 }))],
  tick: [{ inst: "bell", note: "A5", dur: 0.25, gain: 0.5 }],
  go: [...fx.chord("brass", ["A3", "E4", "A4", "C5"], 0.5, 0.65), { inst: "clap", note: "C4", gain: 0.7 }],
  roundStart: [fx.whoosh(400, 2400, 0.5, 0.08), ...fx.arp("pizz", ["A3", "E4", "A4"], 0.08, 0.3, 0.6)],
  finalTwo: [...fx.chord("brass", ["A3", "E4", "A4"], 0.5, 0.55), { inst: "timpani", note: "A2", at: 0.05, dur: 0.6, gain: 0.5 }],
  roundWin: [...fx.arp("glock", ["A5", "C#6", "E6", "A6"], 0.07, 0.4, 0.8), { inst: "clap", note: "C4", at: 0.3, gain: 0.7 }],
  roundLose: [{ inst: "marimba", note: "E4", dur: 0.3, gain: 0.5 }, { inst: "marimba", note: "C4", at: 0.16, dur: 0.3, gain: 0.5 }, { inst: "marimba", note: "A3", at: 0.32, dur: 0.6, gain: 0.5 }],
  draw: [...fx.arp("marimba", ["A4", "E4", "A4"], 0.1, 0.3, 0.6)],
  record: [...fx.arp("brass", ["A3", "C#4", "E4", "A4", "C#5"], 0.08, 0.5), ...fx.chord("strings", ["A3", "C#4", "E4", "A4"], 1.6, 0.6, 0.4)],
  milestone: [{ inst: "vibes", note: "A5", dur: 0.25, gain: 0.35 }, { inst: "vibes", note: "E6", at: 0.08, dur: 0.3, gain: 0.3 }],
  victory: [...fx.arp("brass", ["A3", "C#4", "E4", "A4", "C#5"], 0.09, 0.5), ...fx.chord("strings", ["A3", "C#4", "E4", "A4"], 2, 0.7, 0.45), { inst: "triangle", note: "C6", at: 0.45, gain: 0.6 }],
  defeat: [{ inst: "brass", note: "E4", dur: 0.4, gain: 0.5 }, { inst: "brass", note: "C4", at: 0.3, dur: 0.4, gain: 0.5 }, { inst: "brass", note: "A3", at: 0.6, dur: 0.9, gain: 0.5 }],
  ui: [fx.click(1200, 0.12)],
} satisfies Record<string, SfxRecipe>;

export const BALL_STORM_SUITE: SuiteConfig = {
  bpm: 138,
  // 조준·새 공 같은 경고음이 묻히지 않게 배경음을 기본(0.25)보다 낮춘다
  bgmLevel: 0.17,
  tracks: [
    { voice: "kick", pattern: "x . . . x . . . x . . . x . x .", gain: 0.44 },
    { voice: "clap", pattern: ". . . . x . . . . . . . x . . .", gain: 0.22 },
    { voice: "hat", pattern: ". . x . . . x . . . x . . . x .", gain: 0.12, level: 1 },
    { voice: "shaker", div: 2, pattern: "x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x", gain: 0.05, level: 1 },
    { voice: "synthBass", pattern: "A2 . A2 A2 . A2 . A2 | A2 . A2 A2 . C3 . B2 | F2 . F2 F2 . F2 . F2 | G2 . G2 G2 . B2 . G2", gain: 0.3 },
    { voice: "stab", pattern: "A3+C4+E4 . . . . . A3+C4+E4 . | . . . . A3+C4+E4 . . . | F3+A3+C4 . . . . . F3+A3+C4 . | . . . . G3+B3+D4 . . .", gain: 0.12 },
    { voice: "strings", div: 2, pattern: "A4 - - - - - - - | E4 - - - - - - - | F4 - - - - - - - | D4 - - - - - - -", gain: 0.07 },
    { voice: "arp", pattern: "A4 C5 E5 A5 E5 C5 A4 C5 E5 A5 E5 C5 A4 C5 E5 C5 | F4 A4 C5 F5 C5 A4 F4 A4 G4 B4 D5 G5 D5 B4 G4 B4", gain: 0.055, level: 1 },
    { voice: "lead", div: 2, pattern: "E5 - A5 - G5 - E5 - | C5 - D5 - E5 - - - | F5 - A5 - C6 - A5 - | B5 - G5 - D5 - - -", gain: 0.06, level: 2 },
    { voice: "tom", pattern: ". . . . . . x . . . . . x . x x", gain: 0.22, level: 2 },
  ],
  sfx: SFX,
};

export const getBallStormSound = defineSuite(BALL_STORM_SUITE);
