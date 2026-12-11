import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { type JogakboState } from "./engine";

/**
 * 조각보 공방 "Silk & Needle" suite — an unhurried sewing-room tune at 88
 * BPM in a G pentatonic (sol-la-do-re-mi): koto ostinato, harp answers,
 * upright bass, soft woodblock and shaker like a needle tapping a thimble.
 * Intensity 1 (the last round) adds a shakuhachi melody and a taiko pulse.
 *
 * SFX: select, take, floor drop, sew, row/column/colour bonus, thread,
 * my turn, turn passes, hint, last-5-s tick, timeout, final fanfare.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  select: [fx.pop(700, 1400, 0.1)],
  take: [fx.cardSlide(0, 0.1), fx.pop(500, 900, 0.1, 0.05)],
  drop: [fx.thud(160, 0.18, 0.25), fx.buzz(220, 160, 0.18, 0.06)],
  sew: [fx.whoosh(2600, 900, 0.18, 0.05), fx.click(2400, 0.1, 0.12), ...fx.arp("koto", ["G5", "D6"], 0.06, 0.4, 0.5)],
  bonus: [...fx.arp("koto", ["G4", "A4", "C5", "D5", "E5", "G5"], 0.055, 0.5, 0.6), ...fx.chord("bell", ["G5", "D6"], 0.9, 0.4, 0.35)],
  thread: [fx.whoosh(800, 2200, 0.3, 0.06), ...fx.arp("harp", ["E5", "G5"], 0.08, 0.3, 0.45)],
  myTurn: fx.arp("harp", ["D5", "E5", "G5", "A5"], 0.06, 0.5, 0.55),
  turn: [fx.cardSlide(0, 0.08)],
  hint: fx.arp("glock", ["E5", "A5"], 0.07, 0.3, 0.45),
  tick: [fx.click(2100, 0.1)],
  timeout: [fx.buzz(330, 200, 0.3, 0.1)],
  victory: [...fx.arp("koto", ["G3", "A3", "C4", "D4", "E4", "G4", "A4", "C5", "D5", "G5"], 0.07, 0.8, 0.8), ...fx.chord("gong", ["G2"], 2.4, 0.4, 0.75), ...fx.chord("strings", ["G3", "D4", "G4", "B4"], 2.2, 0.4, 0.7)],
} satisfies Record<string, SfxRecipe>;

export type JogakboCue = keyof typeof SFX;

export const JOGAKBO_WORKSHOP_SUITE: SuiteConfig = {
  bpm: 88,
  swing: 0.12,
  tracks: [
    { voice: "koto", div: 4, pattern: "G4 . D5 . C5 . A4 . | G4 . E5 . D5 . C5 . | A4 . E5 . D5 . C5 . | G4 . D5 . A4 . G4 .", gain: 0.24 },
    { voice: "harp", div: 2, pattern: "G3+D4 . C4+G4 . | A3+E4 . D4+A4 .", gain: 0.16 },
    { voice: "upright", div: 2, pattern: "G2 . . D3 | C3 . . G2 | A2 . . E3 | D3 . . G2", gain: 0.38 },
    { voice: "woodblock", div: 4, pattern: "x . . . x . x . | x . . . . . x .", gain: 0.2 },
    { voice: "shaker", div: 4, pattern: ". . x . . . x x", gain: 0.16 },
    { voice: "shakuhachi", div: 2, pattern: "D5 . . E5 | G5 . . . | E5 . D5 . | C5 . . . | A4 . C5 . | D5 . . . | E5 . D5 C5 | A4 . . .", gain: 0.34, level: 1 },
    { voice: "taiko", div: 4, pattern: "x . . . . . . . | x . . . x . . .", gain: 0.3, level: 1 },
  ],
  sfx: SFX,
};

export const getJogakboWorkshopSound = defineSuite(JOGAKBO_WORKSHOP_SUITE);

/** BGM intensity: 1 in the last round (someone finished a jogakbo row). */
export function jogakboIntensity(state: JogakboState): number {
  return state.phase !== "gameOver" && state.lastRound ? 1 : 0;
}

/** Sounds for one engine step (all clients hear the same thing, plus the viewer's own turn chime). */
export function jogakboSoundCues(prev: JogakboState, next: JogakboState, viewerSeat?: number): JogakboCue[] {
  if (prev === next) return [];
  const cues: JogakboCue[] = [];
  const fresh = next.log.filter((e) => e.seq > prev.seq);
  for (const e of fresh) {
    if (e.kind === "timeout") cues.push("timeout");
    else if (e.kind === "take") cues.push("take");
    else if (e.kind === "thread") cues.push("thread");
    else if (e.kind === "sew") cues.push("sew");
    else if (e.kind === "bonus") cues.push("bonus");
    else if (e.kind === "floor") cues.push("drop");
    else if (e.kind === "turn") cues.push(e.seat === viewerSeat ? "myTurn" : "turn");
  }
  if (prev.phase !== "gameOver" && next.phase === "gameOver") cues.push("victory");
  return [...new Set(cues)];
}
