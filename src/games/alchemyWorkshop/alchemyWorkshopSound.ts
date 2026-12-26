import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { GOAL_STARS, type AlchemyState } from "./engine";

/**
 * 연금술 공방 "Bubbling Cauldron" suite — a candle-lit workshop waltz at
 * 104 BPM: harpsichord arpeggios in D dorian over a plucked lute bass,
 * woodblock and shaker like glassware clinking. Intensity 1 (someone is
 * within 6 ⭐ of the goal) adds a flute melody.
 *
 * SFX: card select, buy, brew, resonance, melt, my turn, turn passes,
 * hint, last-5-s tick, timeout, final fanfare.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  select: [fx.pop(600, 1300, 0.12)],
  buy: [...fx.coin(0, 2300, 0.11), fx.cardSlide(0.06, 0.12)],
  brew: [fx.pop(300, 700, 0.18), fx.pop(380, 900, 0.16, 0.08), fx.pop(460, 1100, 0.14, 0.16), ...fx.arp("bell", ["D5", "F5", "A5", "D6"], 0.07, 0.5, 0.6)],
  resonance: [fx.whoosh(500, 2400, 0.25, 0.07), ...fx.chord("glock", ["D5", "A5", "E6"], 0.6, 0.5, 0.05)],
  melt: [fx.whoosh(1800, 300, 0.35, 0.08), fx.thud(140, 0.2, 0.2, 0.1)],
  myTurn: fx.arp("harp", ["A4", "D5", "F5", "A5"], 0.06, 0.5, 0.55),
  turn: [fx.cardSlide(0, 0.1), fx.cardSlide(0.06, 0.1)],
  hint: fx.arp("glock", ["E5", "B5"], 0.07, 0.3, 0.45),
  tick: [fx.click(2100, 0.1)],
  timeout: [fx.buzz(330, 200, 0.3, 0.1)],
  victory: [...fx.arp("harpsichord", ["D4", "F4", "A4", "D5", "F5", "A5"], 0.08, 0.7, 0.8), ...fx.chord("choir", ["D4", "A4", "D5", "F#5"], 2.2, 0.5, 0.5)],
} satisfies Record<string, SfxRecipe>;

export type AlchemyCue = keyof typeof SFX;

export const ALCHEMY_WORKSHOP_SUITE: SuiteConfig = {
  bpm: 104,
  bgmLevel: 0.48,
  swing: 0.08,
  tracks: [
    { voice: "harpsichord", div: 4, pattern: "D4+F4+A4 . . C4+E4+G4 . . | D4+F4+A4 . . A3+C4+E4 . .", gain: 0.24 },
    { voice: "harp", div: 4, pattern: "D5 A4 F4 A4 D5 E5 | C5 G4 E4 G4 C5 D5 | D5 A4 F4 A4 F5 E5 | C#5 A4 E4 A4 C#5 E5", gain: 0.2 },
    { voice: "lute", div: 4, pattern: "D3 . A2 C3 . G2 | D3 . A2 A2 . E2", gain: 0.4 },
    { voice: "woodblock", div: 4, pattern: "x . . x . . x . . x . x", gain: 0.25 },
    { voice: "shaker", div: 4, pattern: ". x x . x x", gain: 0.22 },
    { voice: "flute", div: 2, pattern: "A5 . F5 . D5 . | E5 . G5 . E5 . | F5 . A5 . D6 . | C#6 . A5 . . .", gain: 0.2, level: 1 },
  ],
  sfx: SFX,
};

export const getAlchemyWorkshopSound = defineSuite(ALCHEMY_WORKSHOP_SUITE);

/** BGM intensity: 1 once someone is within 6 ⭐ of the goal. */
export function alchemyIntensity(state: AlchemyState): number {
  return state.phase !== "gameOver" && state.players.some((p) => p.stars >= GOAL_STARS - 6) ? 1 : 0;
}

/** Sounds for one engine step (all clients hear the same thing, plus the viewer's own turn chime). */
export function alchemySoundCues(prev: AlchemyState, next: AlchemyState, viewerSeat?: number): AlchemyCue[] {
  if (prev === next) return [];
  const cues: AlchemyCue[] = [];
  const fresh = next.log.filter((e) => e.seq > prev.seq);
  for (const e of fresh) {
    if (e.kind === "timeout") cues.push("timeout");
    else if (e.kind === "buy") cues.push("buy");
    else if (e.kind === "brew") cues.push("brew");
    else if (e.kind === "purge") cues.push("melt");
    else if (e.kind === "resonance") cues.push("resonance");
    else if (e.kind === "turn") cues.push(e.seat === viewerSeat ? "myTurn" : "turn");
  }
  if (prev.phase !== "gameOver" && next.phase === "gameOver") cues.push("victory");
  return [...new Set(cues)];
}
