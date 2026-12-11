import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";

/**
 * 줄다리기 레이스 "운동회 한마당" — D 장조 120 BPM, 브라스·스네어 행진곡.
 * 보드가 `setIntensity`로 2단계를 고른다:
 *   0 소개·세트 사이 — 행진곡 · 1 당기는 중 — 음악이 빠지고 얇은 패드만 (박자 소리가 묻히지 않게, 박자는 점점 빨라진다).
 *
 * 박자는 소리로만 알리지 않는다 — 화면의 박자 줄(다가오는 동그라미)과 "영차!" 글자가 늘 같이 나온다(접근성).
 */

const SFX = {
  /** 박자 (보통) */
  beat: [{ inst: "woodblock", note: "A5", dur: 0.08, gain: 0.7 }],
  /** 영차 박자 */
  heave: [{ inst: "taiko", note: "D2", dur: 0.35, gain: 0.9 }, { inst: "woodblock", note: "D6", dur: 0.08, gain: 0.7 }],
  /** 준비 박자 하나·둘·셋 */
  count: [{ inst: "tick", note: "E6", dur: 0.05, gain: 0.8 }],
  /** 시작 휘슬 */
  whistle: [{ inst: "whistle", note: "B6", dur: 0.5, gain: 0.9 }, { inst: "whistle", note: "B6", at: 0.55, dur: 0.18, gain: 0.7 }],
  /** 내 판정 */
  perfect: [{ inst: "clap", note: "C4", dur: 0.1, gain: 0.7 }, { inst: "glock", note: "A6", dur: 0.25, gain: 0.45 }],
  great: [{ inst: "clap", note: "C4", dur: 0.1, gain: 0.55 }, { inst: "glock", note: "F#6", dur: 0.2, gain: 0.3 }],
  good: [{ inst: "clap", note: "C4", dur: 0.1, gain: 0.4 }],
  miss: [fx.thud(140, 0.15, 0.25)],
  slip: [fx.whoosh(2400, 500, 0.25, 0.12), fx.buzz(200, 110, 0.25, 0.1, 0.05)],
  /** 콤보 10 달성 */
  combo: [...fx.arp("brass", ["D5", "F#5", "A5"], 0.06, 0.25, 0.5)],
  /** 세트 이김 / 짐 */
  setWin: [...fx.arp("brass", ["D4", "F#4", "A4", "D5"], 0.08, 0.5, 0.7), { inst: "snare", note: "C4", dur: 0.1, gain: 0.6 }, { inst: "crackle", note: "C4", at: 0.2, dur: 0.8, gain: 0.4 }],
  setLose: [{ inst: "brass", note: "A3", dur: 0.4, gain: 0.5 }, { inst: "brass", note: "F3", at: 0.35, dur: 0.7, gain: 0.5 }],
  /** 줄이 끝선을 넘음 (모두에게) */
  over: [fx.thud(90, 0.5, 0.5), fx.whoosh(500, 2000, 0.35, 0.12)],
  victory: [...fx.arp("brass", ["D4", "F#4", "A4", "D5", "F#5", "A5"], 0.09, 0.8), ...fx.chord("strings", ["D3", "A3", "D4", "F#4"], 2, 0.4, 0.5), { inst: "timpani", note: "D2", at: 0.5, dur: 1.2, gain: 0.8 }],
  defeat: [{ inst: "brass", note: "A3", dur: 0.6, gain: 0.5 }, { inst: "brass", note: "G3", at: 0.5, dur: 0.6, gain: 0.5 }, { inst: "brass", note: "D3", at: 1, dur: 1.2, gain: 0.5 }],
  ui: [fx.click(1200, 0.06)],
} satisfies Record<string, SfxRecipe>;

export const TUG_RACE_SUITE: SuiteConfig = {
  bpm: 120,
  tracks: [
    // 0: 행진곡 (maxLevel은 미포함 — 1이면 0단계에서만)
    { voice: "snare", pattern: "x . x x x . x . x . x x x . x x", gain: 0.12, maxLevel: 1 },
    { voice: "kick", pattern: "x . . . x . . . x . . . x . . .", gain: 0.3, maxLevel: 1 },
    { voice: "brass", div: 2, pattern: "D4 F#4 A4 - A4 B4 A4 F#4 | G4 - E4 - F#4 - D4 - | D4 F#4 A4 - D5 - B4 A4 | G4 E4 C#4 E4 D4 - . .", gain: 0.1, maxLevel: 1 },
    { voice: "bass", pattern: "D2 . A1 . D2 . A1 . | G1 . D2 . A1 . D2 .", gain: 0.22, maxLevel: 1 },
    { voice: "glock", div: 2, pattern: ". . A5 . . . F#5 . | . . G5 . . . E5 .", gain: 0.05, maxLevel: 1 },
    // 1: 당기는 중 — 얇은 패드만
    { voice: "pad", div: 1, pattern: "D3+A3 - - - - - - - G2+D3 - - - - - - -", gain: 0.035, level: 1 },
  ],
  sfx: SFX,
};

export const getTugRaceSound = defineSuite(TUG_RACE_SUITE);
