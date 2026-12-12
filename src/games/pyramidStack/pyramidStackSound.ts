import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { LIGHT, LV, type PyramidState } from "./engine";

/**
 * 피라미드 쌓기 "나무 구슬 공방" (Wooden Marble Workshop) suite — a warm
 * F major pentatonic at 88 BPM: marimba and kalimba over an upright bass and
 * a soft pad, woodblock and shaker on the off-beats. Intensity 1 (the end is
 * near: someone has 4 or fewer balls, or the third level has started) adds a
 * tom pulse and a vibraphone line.
 *
 * SFX: the ball "톡" (light a touch higher than dark, higher on upper levels),
 * a raise swoosh, a square chime, a take-back pluck, the top-ball fanfare,
 * my turn, last-3-s tick, timeout, takeback offer/decline, resign, victory.
 */

const SFX = {
  ui: [fx.click(1400, 0.08)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  light0: [fx.click(2400, 0.14), fx.thud(320, 0.07, 0.45), { inst: "woodblock", note: "G5", at: 0, dur: 0.06, gain: 0.55 }],
  light1: [fx.click(2600, 0.14), fx.thud(340, 0.07, 0.42), { inst: "woodblock", note: "A5", at: 0, dur: 0.06, gain: 0.55 }],
  light2: [fx.click(2800, 0.14), fx.thud(360, 0.07, 0.4), { inst: "woodblock", note: "C6", at: 0, dur: 0.06, gain: 0.55 }],
  dark0: [fx.click(2000, 0.14), fx.thud(260, 0.08, 0.5), { inst: "woodblock", note: "D5", at: 0, dur: 0.06, gain: 0.55 }],
  dark1: [fx.click(2200, 0.14), fx.thud(280, 0.08, 0.47), { inst: "woodblock", note: "F5", at: 0, dur: 0.06, gain: 0.55 }],
  dark2: [fx.click(2400, 0.14), fx.thud(300, 0.08, 0.44), { inst: "woodblock", note: "G5", at: 0, dur: 0.06, gain: 0.55 }],
  raise: [fx.whoosh(500, 1800, 0.28, 0.08), ...fx.arp("marimba", ["F4", "A4", "C5"], 0.05, 0.3, 0.45)],
  shape: [...fx.arp("kalimba", ["C5", "F5", "A5", "C6"], 0.06, 0.45, 0.55), { inst: "bell", note: "F6", at: 0.2, dur: 0.6, gain: 0.35 }],
  remove: [...fx.arp("marimba", ["C5", "A4"], 0.07, 0.3, 0.45), fx.click(1100, 0.1, 0.05)],
  top: [...fx.arp("vibes", ["F4", "A4", "C5", "F5", "A5", "C6"], 0.07, 0.5, 0.55), { inst: "timpani", note: "F2", at: 0.4, dur: 0.6, gain: 0.7 }],
  takeback: [fx.whoosh(1800, 500, 0.22, 0.07), fx.click(900, 0.08, 0.1)],
  offer: fx.arp("bell", ["A5", "E5"], 0.12, 0.5, 0.35),
  decline: [fx.buzz(330, 220, 0.2, 0.06)],
  myTurn: fx.arp("kalimba", ["F5", "C6"], 0.08, 0.35, 0.4),
  tick: [fx.click(2100, 0.1)],
  timeout: [fx.buzz(330, 200, 0.3, 0.1)],
  resign: [...fx.arp("marimba", ["A4", "G4", "D4"], 0.18, 0.5, 0.5)],
  victory: [
    ...fx.arp("marimba", ["F4", "G4", "A4", "C5", "D5", "F5", "A5", "C6"], 0.06, 0.45, 0.7),
    ...fx.chord("strings", ["F4", "C5", "F5", "A5"], 2.2, 0.45, 0.5),
    ...fx.chord("bell", ["F5", "C6", "F6"], 2, 0.5, 0.55),
    { inst: "timpani", note: "F2", at: 0.5, dur: 0.6, gain: 1 },
  ],
} satisfies Record<string, SfxRecipe>;

export type PyramidCue = keyof typeof SFX;

export const PYRAMID_STACK_SUITE: SuiteConfig = {
  bpm: 88,
  swing: 0.08,
  tracks: [
    { voice: "marimba", div: 2, pattern: "F4 . A4 C5 | . A4 G4 . | D4 . F4 G4 | A4 . . . | C5 . A4 G4 | F4 . D4 . | G4 . A4 . | F4 . . .", gain: 0.3 },
    { voice: "kalimba", div: 4, pattern: ". . C6 . | . A5 . . | . . G5 . | F5 . . . | . . A5 . | . C6 . . | . . D6 . | C6 . . .", gain: 0.16 },
    { voice: "pad", div: 16, pattern: "F3+A3+C4 . . . D3+F3+A3 . . . | Bb2+D3+F3 . . . C3+E3+G3 . . .", gain: 0.11 },
    { voice: "upright", div: 4, pattern: "F2 . C2 . | D2 . A1 . | Bb1 . F1 . | C2 . G1 .", gain: 0.32 },
    { voice: "woodblock", div: 2, pattern: ". . x . . . x . | . . x . . x . .", gain: 0.1 },
    { voice: "shaker", div: 2, pattern: "x . x x x . x x", gain: 0.08 },
    { voice: "tom", div: 4, pattern: "X . . x | X . x .", gain: 0.26, level: 1 },
    { voice: "vibes", div: 8, pattern: "A5 . . . C6 . . . | D6 . . . C6 . . .", gain: 0.09, level: 1 },
  ],
  sfx: SFX,
};

export const getPyramidStackSound = defineSuite(PYRAMID_STACK_SUITE);

/** BGM intensity: 1 once someone is down to 4 balls or the third level has begun. */
export function pyramidStackIntensity(state: PyramidState): number {
  if (state.phase !== "play") return 0;
  const lowBalls = state.reserve.some((r) => r <= 4);
  const thirdLevel = state.board.some((v, c) => v !== 0 && LV[c] >= 2);
  return lowBalls || thirdLevel ? 1 : 0;
}

/** Sounds for one engine step (every client hears the same). */
export function pyramidStackSoundCues(prev: PyramidState, next: PyramidState): PyramidCue[] {
  if (prev === next) return [];
  const cues: PyramidCue[] = [];
  for (const e of next.log.filter((x) => x.seq > prev.seq)) {
    switch (e.kind) {
      case "place": {
        const lv = Math.min(2, LV[e.cell ?? 0]) as 0 | 1 | 2;
        cues.push(`${e.color === LIGHT ? "light" : "dark"}${lv}`);
        break;
      }
      case "raise":
        cues.push("raise");
        break;
      case "shape":
        cues.push("shape");
        break;
      case "remove":
        cues.push("remove");
        break;
      case "timeout":
        cues.push("timeout");
        break;
      case "offer":
        cues.push("offer");
        break;
      case "decline":
        cues.push("decline");
        break;
      case "takeback":
        cues.push("takeback");
        break;
      case "resign":
        cues.push("resign");
        break;
      case "win":
        if (next.endReason === "top") cues.push("top");
        cues.push("victory");
        break;
    }
  }
  return [...new Set(cues)];
}
