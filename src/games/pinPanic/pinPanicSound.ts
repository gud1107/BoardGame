import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";

/**
 * 핀의 반격 "Strike Alley" — E 도리안 124 BPM 볼링장 디스코 펑크: 슬랩 베이스·일렉 피아노 스탭 위로
 * 핸드클랩과 하이햇이 달린다. 판 상황에 따라 3단계로 두꺼워진다 (PinPanicBoard가 `setIntensity`):
 *   0 평소 · 1 공이 빨라짐(45초~) 또는 최후의 2인 — 현악 화음·오픈 하이햇·16분 셰이커 ·
 *   2 광란(90초~) — 신스 아르페지오·리드 멜로디·탐 필인.
 *
 * 효과음은 스냅샷 이벤트(sim.ts `GameEvent`)마다 PinPanicBoard가 울린다.
 * 소리로만 알리는 신호는 없다 — 다가오는 공은 바닥의 지나갈 길·화면 가장자리 화살표로, 아슬아슬·쓰러짐은 글자로도 나온다(접근성).
 */

const SFX = {
  /** 점프 */
  jump: [{ wave: "sine", freq: 420, to: 980, glide: 0.16, dur: 0.18, peak: 0.12, attack: 0.004 }, fx.whoosh(900, 2000, 0.16, 0.05)],
  /** 착지 — 나무 레인에 톡 */
  land: [fx.thud(190, 0.1, 0.2), { inst: "woodblock", note: "C5", gain: 0.25 }],
  /** 대시 */
  dash: [fx.whoosh(500, 2600, 0.2, 0.12), { wave: "noise", dur: 0.12, peak: 0.05, filter: { type: "bandpass", freq: 3000, q: 1 } }],
  /** 대시 재사용 대기 중에 누름 */
  denied: [{ wave: "square", freq: 180, to: 150, glide: 0.06, dur: 0.07, peak: 0.04, attack: 0.002, filter: { type: "lowpass", freq: 900 } }],
  /** 대시 다시 쓸 수 있음 */
  ready: [{ inst: "vibes", note: "B5", dur: 0.2, gain: 0.3 }, { inst: "vibes", note: "E6", at: 0.06, dur: 0.25, gain: 0.25 }],
  /** 공이 레인에 떨어져 구르기 시작 (멀리서 쿵 + 우르릉). arg = 크기 0~1 */
  roll: (v: number) => {
    const k = v > 0 && v <= 1 ? v : 0.5;
    return [fx.thud(70, 0.3, 0.25 * k), { wave: "noise", dur: 0.7, peak: 0.05 * k, attack: 0.08, filter: { type: "lowpass", freq: 420, to: 260 } }];
  },
  /** 공이 내 옆을 스쳐 감 — 바람 */
  close: [fx.whoosh(2200, 500, 0.3, 0.12), { inst: "glock", note: "E6", at: 0.05, dur: 0.12, gain: 0.25 }],
  /** 공을 점프로 넘음 */
  hurdle: [...fx.arp("vibes", ["E5", "B5", "E6"], 0.05, 0.3, 0.45), fx.whoosh(600, 1600, 0.25, 0.06)],
  /** 핀이 맞아 날아감 — 와장창 */
  strike: [
    fx.thud(110, 0.25, 0.55),
    { wave: "noise", dur: 0.45, peak: 0.18, attack: 0.002, filter: { type: "bandpass", freq: 1800, to: 700, q: 0.7 } },
    ...[0.03, 0.08, 0.14, 0.21].map((at, i) => ({ inst: "woodblock", note: ["A4", "E5", "C5", "G4"][i], at, gain: 0.45 })),
  ],
  /** 내가 쓰러짐 */
  myOut: [fx.buzz(330, 110, 0.6, 0.14), { inst: "marimba", note: "E3", at: 0.12, dur: 0.5, gain: 0.5 }],
  /** 🛡️ 방패로 막음 */
  block: [{ inst: "bell", note: "B5", dur: 0.5, gain: 0.5 }, fx.thud(260, 0.15, 0.35), { wave: "noise", dur: 0.2, peak: 0.07, filter: { type: "highpass", freq: 3000 } }],
  /** 분열 볼이 갈라짐 */
  split: [fx.pop(300, 900, 0.18), fx.whoosh(1200, 400, 0.25, 0.08)],
  /** 볼 벽이 온다 */
  wall: [...fx.arp("brass", ["E4", "E4", "G4"], 0.12, 0.18, 0.5), { inst: "timpani", note: "E2", at: 0.3, dur: 0.5, gain: 0.45 }],
  /** 새 공 종류 등장 */
  unlock: [...fx.arp("stab", ["E4", "G4", "B4", "D5"], 0.06, 0.25, 0.5), { inst: "clap", note: "C4", at: 0.24, gain: 0.5 }],
  /** 몸끼리 부딪힘 (대시로 밀침) */
  bump: [{ wave: "sine", freq: 280, to: 120, glide: 0.1, dur: 0.14, peak: 0.25, attack: 0.002 }, { wave: "noise", dur: 0.06, peak: 0.07, filter: { type: "lowpass", freq: 1800 } }],
  /** 아이템 */
  spawn: [fx.pop(700, 1400, 0.14), ...fx.arp("glock", ["B5", "E6"], 0.07, 0.3, 0.4)],
  expire: [{ wave: "noise", dur: 0.35, peak: 0.05, attack: 0.02, filter: { type: "highpass", freq: 5000, to: 2500 } }],
  shield: [...fx.arp("vibes", ["E5", "G#5", "B5", "E6"], 0.04, 0.4, 0.55), fx.click(1800, 0.08)],
  slow: [{ wave: "sine", freq: 900, to: 220, glide: 0.6, dur: 0.7, peak: 0.12, attack: 0.01 }, ...fx.arp("pad", ["E4", "B4"], 0.2, 0.8, 0.4)],
  star: [...fx.coin(0, 2000, 0.13), ...fx.arp("glock", ["E6", "G6", "B6"], 0.05, 0.3, 0.45)],
  /** 😈 볼러가 굴림 */
  bowl: [fx.whoosh(300, 900, 0.3, 0.08), fx.thud(90, 0.3, 0.3, 0.15)],
  /** 카운트다운 3·2·1 / 시작 */
  tick: [{ inst: "bell", note: "E5", dur: 0.25, gain: 0.55 }],
  go: [...fx.chord("brass", ["E4", "G4", "B4", "E5"], 0.5, 0.65), { inst: "clap", note: "C4", gain: 0.7 }],
  roundStart: [fx.whoosh(400, 2400, 0.5, 0.08), ...fx.arp("pizz", ["E3", "B3", "E4"], 0.08, 0.3, 0.6)],
  finalTwo: [...fx.chord("brass", ["E3", "B3", "E4"], 0.5, 0.55), { inst: "timpani", note: "E2", at: 0.05, dur: 0.6, gain: 0.5 }],
  roundWin: [...fx.arp("glock", ["E5", "G#5", "B5", "E6"], 0.07, 0.4, 0.8), { inst: "clap", note: "C4", at: 0.3, gain: 0.7 }],
  roundLose: [{ inst: "marimba", note: "B4", dur: 0.3, gain: 0.5 }, { inst: "marimba", note: "G4", at: 0.16, dur: 0.3, gain: 0.5 }, { inst: "marimba", note: "E4", at: 0.32, dur: 0.6, gain: 0.5 }],
  draw: [...fx.arp("marimba", ["E4", "B4", "E4"], 0.1, 0.3, 0.6)],
  /** 혼자 기록 도전: 새 최고 기록 */
  record: [...fx.arp("brass", ["E4", "G#4", "B4", "E5", "G#5"], 0.08, 0.5), ...fx.chord("strings", ["E4", "G#4", "B4", "E5"], 1.6, 0.6, 0.4), { inst: "triangle", note: "C6", at: 0.4, gain: 0.6 }],
  /** 10초마다 (혼자 기록 도전 이정표) */
  milestone: [{ inst: "vibes", note: "B5", dur: 0.25, gain: 0.35 }, { inst: "vibes", note: "E6", at: 0.08, dur: 0.3, gain: 0.3 }],
  victory: [...fx.arp("brass", ["E4", "G#4", "B4", "E5", "G#5"], 0.09, 0.5), ...fx.chord("strings", ["E4", "G#4", "B4", "E5"], 2, 0.7, 0.45), { inst: "triangle", note: "C6", at: 0.45, gain: 0.6 }],
  defeat: [{ inst: "brass", note: "B3", dur: 0.4, gain: 0.5 }, { inst: "brass", note: "G3", at: 0.3, dur: 0.4, gain: 0.5 }, { inst: "brass", note: "E3", at: 0.6, dur: 0.9, gain: 0.5 }],
  ui: [fx.click(1200, 0.06)],
} satisfies Record<string, SfxRecipe>;

export const PIN_PANIC_SUITE: SuiteConfig = {
  bpm: 124,
  swing: 0.06,
  tracks: [
    { voice: "kick", pattern: "x . . . x . . . x . . . x . . .", gain: 0.42 },
    { voice: "clap", pattern: ". . . . x . . . . . . . x . . .", gain: 0.24 },
    { voice: "hat", pattern: ". . x . . . x . . . x . . . x .", gain: 0.12 },
    { voice: "shaker", div: 2, pattern: "x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x x", gain: 0.06, level: 1 },
    { voice: "openHat", pattern: ". . . . . . . x . . . . . . . x", gain: 0.12, level: 1 },
    { voice: "synthBass", pattern: "E2 . E3 . . E2 . D3 | E2 . G2 . A2 . B2 . | C3 . C3 . . G2 . B2 | A2 . A2 . D3 . B2 .", gain: 0.3 },
    { voice: "epiano", pattern: ". . E4+G4+B4+D5 . . . E4+G4+B4+D5 . | . . E4+G4+B4+D5 . . . . . | . . C4+E4+G4+B4 . . . C4+E4+G4+B4 . | . . A3+C4+E4+G4 . . . D4+F#4+A4 .", gain: 0.12 },
    { voice: "woodblock", pattern: ". x . . . . . . . x . . . . x .", gain: 0.1, maxLevel: 1 },
    { voice: "strings", div: 2, pattern: "E4+B4 - - - - - - - | G4+D5 - - - - - - - | C4+G4 - - - - - - - | D4+A4 - - - - - - -", gain: 0.07, level: 1 },
    { voice: "arp", pattern: "E4 G4 B4 E5 B4 G4 E4 G4 B4 E5 B4 G4 E4 G4 B4 E5 | C4 E4 G4 C5 G4 E4 C4 E4 D4 F#4 A4 D5 A4 F#4 D4 F#4", gain: 0.06, level: 2 },
    { voice: "lead", div: 2, pattern: "B5 - A5 - G5 - E5 - | D5 - E5 - G5 - - - | E5 - G5 - A5 - B5 - | A5 - - - F#5 - - -", gain: 0.055, level: 2 },
    { voice: "tom", pattern: ". . . . . . . . . . . . x . x x", gain: 0.22, level: 2 },
  ],
  sfx: SFX,
};

export const getPinPanicSound = defineSuite(PIN_PANIC_SUITE);
