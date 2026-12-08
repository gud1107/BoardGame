import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { SoundCue } from "@/lib/audio/useProceduralSuite";
import type { BellState } from "./engine";

/**
 * 과일 종 땡! "과수원 장날" (Orchard Market Day) — F 장조 132 BPM 마림바·우쿨렐레풍 발랄한 곡.
 * intensity 1 (남은 시간 30초 미만, 또는 누군가 카드가 3장 이하) → 하이햇·글로켄이 더해져 급해진다.
 *
 * **5가 나타난 순간에는 아무 소리도 내지 않는다** — 소리가 힌트가 되면 눈으로 세는 게임이 아니게 된다. 카드를 뒤집는
 * 소리는 5든 아니든 똑같다. 맞힘·틀림·쓸어 가기·탈락은 모두 화면 글자로도 뜬다(접근성).
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  count: [{ inst: "woodblock", note: "F5", dur: 0.1, gain: 0.7 }],
  go: [...fx.arp("marimba", ["F5", "A5", "C6"], 0.05, 0.25, 0.6), { inst: "bell", note: "F6", at: 0.15, dur: 0.6, gain: 0.35 }],
  /** 카드 한 장 뒤집기 — 내 것이든 남의 것이든 같은 소리 */
  flip: [fx.cardSlide(0, 0.12), fx.click(2600, 0.06, 0.04)],
  /** 종 "땡!" — 내가 누른 순간 바로 (판정 전) */
  ding: [
    { inst: "bell", note: "A6", dur: 1.1, gain: 0.9 },
    { inst: "bell", note: "E7", at: 0.005, dur: 0.8, gain: 0.35 },
    fx.click(4200, 0.12),
  ],
  /** 남이 종을 침 */
  dingOther: [{ inst: "bell", note: "F6", dur: 0.9, gain: 0.55 }, fx.click(3600, 0.07)],
  /** 내가 이겨서 카드를 쓸어 옴 */
  sweep: [fx.whoosh(500, 2400, 0.35, 0.1), ...fx.coin(0.2), ...fx.arp("marimba", ["F5", "A5", "C6", "F6"], 0.05, 0.35, 0.7)],
  /** 남이 쓸어 감 */
  sweepOther: [fx.whoosh(1600, 500, 0.3, 0.07), { inst: "marimba", note: "C4", at: 0.05, dur: 0.3, gain: 0.4 }],
  /** 맞게 쳤지만 아깝게 늦음 */
  close: [{ inst: "marimba", note: "A4", dur: 0.2, gain: 0.5 }, { inst: "marimba", note: "E4", at: 0.12, dur: 0.35, gain: 0.45 }],
  /** 잘못 친 종 (내가) */
  wrong: [fx.buzz(260, 110, 0.35, 0.14), { inst: "tom", note: "C3", at: 0.05, dur: 0.3, gain: 0.5 }],
  /** 남이 잘못 쳐서 나한테 카드가 옴 */
  gift: [fx.cardSlide(0, 0.1), { inst: "glock", note: "C6", at: 0.05, dur: 0.25, gain: 0.35 }],
  /** 누군가 탈락 */
  out: [...fx.arp("marimba", ["C5", "A4", "F4"], 0.09, 0.4, 0.5)],
  reshuffle: [fx.cardSlide(0, 0.1), fx.cardSlide(0.08, 0.1), fx.cardSlide(0.16, 0.1), fx.cardSlide(0.24, 0.1)],
  /** 마지막 10초 초읽기 */
  tick: [fx.click(2100, 0.1)],
  victory: [
    ...fx.arp("marimba", ["F5", "A5", "C6", "F6", "A6", "C7"], 0.06, 0.5, 0.8),
    ...fx.chord("bell", ["F6", "A6", "C7"], 1.6, 0.4, 0.1),
    ...fx.chord("strings", ["F4", "A4", "C5", "F5"], 1.8, 0.4, 0.3),
  ],
  defeat: [{ inst: "marimba", note: "C5", dur: 0.4, gain: 0.6 }, { inst: "marimba", note: "A4", at: 0.25, dur: 0.4, gain: 0.6 }, { inst: "marimba", note: "F4", at: 0.5, dur: 0.9, gain: 0.6 }],
} satisfies Record<string, SfxRecipe>;

export type FruitBellCue = keyof typeof SFX;

export const FRUIT_BELL_SUITE: SuiteConfig = {
  bpm: 132,
  swing: 0.1,
  tracks: [
    { voice: "softKick", pattern: "x . . . x . . . x . . . x . x .", gain: 0.26 },
    { voice: "bass", pattern: "F2 . . F2 . . C2 . | Bb1 . . Bb1 . . C2 .", gain: 0.2 },
    { voice: "marimba", div: 2, pattern: "F5 A5 C6 A5 F5 C5 A4 C5 | Bb4 D5 F5 D5 C5 E5 G5 E5", gain: 0.14 },
    { voice: "pluck", div: 4, pattern: "F4+A4+C5 . F4+A4+C5 . | Bb3+D4+F4 . C4+E4+G4 .", gain: 0.1 },
    { voice: "shaker", pattern: ". x . x . x . x . x . x . x . x", gain: 0.05 },
    { voice: "hat", pattern: "x x x x x x x x x x x x x x x x", gain: 0.06, level: 1 },
    { voice: "clap", pattern: ". . . . x . . . . . . . x . . .", gain: 0.14, level: 1 },
    { voice: "glock", div: 1, pattern: "C6 . A5 . F6 . C6 . | D6 . Bb5 . E6 . C6 .", gain: 0.05, level: 1 },
  ],
  sfx: SFX,
};

export const getFruitBellSound = defineSuite(FRUIT_BELL_SUITE);

/**
 * 상태 변화 → 소리 (모두에게 같은 것만 — "내가" 이긴/틀린 것은 보드가 mySeat로 따로 고른다).
 * 뒤집기·섞기·탈락만 여기서 낸다.
 */
export function fruitBellCommonCues(prev: BellState, next: BellState): SoundCue[] {
  const out: SoundCue[] = [];
  if (next.lastFlip && next.lastFlip.seq !== prev.lastFlip?.seq) out.push("flip");
  if (next.phase === "reshuffle" && prev.phase !== "reshuffle") out.push("reshuffle");
  if (next.outOrder.length > prev.outOrder.length && next.phase !== "finished") out.push("out");
  if (next.phase === "play" && prev.phase === "intro") out.push("go");
  return out;
}
