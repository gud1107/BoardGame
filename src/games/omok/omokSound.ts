import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { BLACK, type OmokState } from "./engine";

/**
 * 오목 "솔바람 기원" (Pine-breeze Go Parlour) suite — a calm D minor
 * pentatonic at 72 BPM: koto plucks and a shakuhachi line over a soft pad,
 * woodblock on the off-beats. Intensity 1 (someone has a four or an open
 * three on the board — the game is about to be decided) adds a taiko pulse
 * and a bell.
 *
 * SFX: the stone "딱" (black a touch lower than white), an open three
 * chime, a four warning, a block, a forbidden-point buzz, takeback, offers,
 * my turn, last-3-s tick, timeout, resign, draw, victory.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  black: [fx.click(2600, 0.16), fx.thud(260, 0.06, 0.45), { inst: "woodblock", note: "C5", at: 0, dur: 0.06, gain: 0.5 }],
  white: [fx.click(3000, 0.16), fx.thud(300, 0.06, 0.4), { inst: "woodblock", note: "E5", at: 0, dur: 0.06, gain: 0.5 }],
  three: fx.arp("koto", ["A4", "D5"], 0.07, 0.4, 0.45),
  four: [...fx.arp("koto", ["D5", "F5", "A5"], 0.05, 0.4, 0.55), { inst: "taiko", note: "D2", at: 0.05, dur: 0.4, gain: 0.7 }],
  block: [fx.thud(150, 0.25, 0.5, 0.04), { inst: "tom", note: "A2", at: 0.04, dur: 0.3, gain: 0.6 }],
  takeback: [fx.whoosh(1800, 500, 0.22, 0.07), fx.click(900, 0.08, 0.1)],
  offer: fx.arp("bell", ["A5", "E5"], 0.12, 0.5, 0.35),
  decline: [fx.buzz(330, 220, 0.2, 0.06)],
  myTurn: fx.arp("koto", ["D5", "G5"], 0.08, 0.35, 0.4),
  tick: [fx.click(2100, 0.1)],
  timeout: [fx.buzz(330, 200, 0.3, 0.1)],
  resign: [...fx.arp("shakuhachi", ["A4", "G4", "D4"], 0.18, 0.6, 0.5)],
  draw: [...fx.chord("pad", ["D4", "A4", "D5"], 1.6, 0.35), ...fx.arp("koto", ["D5", "A4"], 0.12, 0.4, 0.4)],
  victory: [
    ...fx.arp("koto", ["D4", "F4", "G4", "A4", "C5", "D5", "F5", "A5"], 0.06, 0.45, 0.7),
    ...fx.chord("strings", ["D4", "A4", "D5", "F5"], 2.2, 0.45, 0.5),
    ...fx.chord("bell", ["D5", "A5", "D6"], 2, 0.5, 0.55),
    { inst: "taiko", note: "D2", at: 0.5, dur: 0.6, gain: 1 },
  ],
} satisfies Record<string, SfxRecipe>;

export type OmokCue = keyof typeof SFX;

export const OMOK_SUITE: SuiteConfig = {
  bpm: 72,
  bgmLevel: 0.4,
  swing: 0.06,
  tracks: [
    { voice: "koto", div: 2, pattern: "D5 . A4 . | C5 . . A4 | G4 . A4 . | D4 . . . | F4 . G4 A4 | C5 . A4 . | G4 . F4 . | D4 . . .", gain: 0.3 },
    { voice: "shakuhachi", div: 8, pattern: "A4 . . . C5 . . . | D5 . . . . . C5 . | A4 . . . G4 . . . | A4 . . . . . . .", gain: 0.16 },
    { voice: "pad", div: 16, pattern: "D3+A3+F4 . . . C3+G3+E4 . . . | Bb2+F3+D4 . . . A2+E3+C4 . . .", gain: 0.12 },
    { voice: "upright", div: 4, pattern: "D2 . . . | C2 . . . | Bb1 . . . | A1 . . .", gain: 0.32 },
    { voice: "woodblock", div: 2, pattern: ". . x . . . x . | . . x . . x . .", gain: 0.1 },
    { voice: "taiko", div: 4, pattern: "X . . x | X . x .", gain: 0.3, level: 1 },
    { voice: "bell", div: 16, pattern: "D6 . . . A5 . . .", gain: 0.07, level: 1 },
  ],
  sfx: SFX,
};

export const getOmokSound = defineSuite(OMOK_SUITE);

/** BGM intensity: 1 once a four or an open three has been played in the last two stones. */
export function omokIntensity(state: OmokState): number {
  if (state.phase !== "play") return 0;
  const recent = state.log.filter((e) => e.kind === "place").slice(-2);
  return recent.some((e) => e.four || e.openThree) ? 1 : 0;
}

/** Sounds for one engine step (every client hears the same). */
export function omokSoundCues(prev: OmokState, next: OmokState): OmokCue[] {
  if (prev === next) return [];
  const cues: OmokCue[] = [];
  for (const e of next.log.filter((x) => x.seq > prev.seq)) {
    switch (e.kind) {
      case "place":
        cues.push(e.color === BLACK ? "black" : "white");
        if (e.block) cues.push("block");
        if (e.four) cues.push("four");
        else if (e.openThree) cues.push("three");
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
      case "draw":
        cues.push("draw");
        break;
      case "win":
        cues.push("victory");
        break;
    }
  }
  return [...new Set(cues)];
}
