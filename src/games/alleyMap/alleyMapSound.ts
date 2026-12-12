import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { boardScore, type GameState, type Seat } from "./engine";

/**
 * 골목 지도 그리기 "Chalk Alley" suite — a light F-major after-school walk at
 * 100 BPM: kalimba + pizzicato melody over an upright bass, marimba off-beats,
 * brushes and shaker. Intensity 1 (the last two rounds) adds strings and a
 * soft timpani pulse.
 *
 * SFX: dice roll, road drawn (pencil scratch + marimba tap), rotate tick, more landmarks on one alley,
 * 🛵 order (first / later), all-drawn confirm, last-5-s tick, final fanfare.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  roll: [fx.thud(180, 0.12, 0.3), fx.click(900, 0.1, 0.06), fx.click(1200, 0.09, 0.13), fx.thud(150, 0.1, 0.25, 0.2)],
  draw: [fx.whoosh(5200, 2600, 0.16, 0.16), fx.pop(520, 880, 0.2, 0.03), { inst: "marimba", note: "C6", at: 0.04, dur: 0.25, gain: 0.45 }],
  rotate: [fx.click(1900, 0.16), fx.pop(700, 1050, 0.12)],
  link: fx.arp("kalimba", ["F5", "A5", "C6"], 0.06, 0.35, 0.6),
  order: [...fx.arp("marimba", ["C5", "F5", "A5", "C6"], 0.06, 0.4, 0.7), ...fx.coin(0.2, 2600, 0.1)],
  orderLate: [...fx.arp("marimba", ["C5", "F5"], 0.07, 0.35, 0.5)],
  confirm: fx.arp("pizz", ["F4", "C5"], 0.07, 0.3, 0.6),
  tick: [fx.click(2100, 0.1)],
  victory: [...fx.arp("flute", ["F5", "G5", "A5", "C6", "D6", "F6"], 0.08, 0.6, 0.8), ...fx.chord("bell", ["F5", "A5", "C6", "F6"], 2.2, 0.6, 0.5)],
} satisfies Record<string, SfxRecipe>;

export type AlleyCue = keyof typeof SFX;

export const ALLEY_MAP_SUITE: SuiteConfig = {
  bpm: 100,
  swing: 0.08,
  tracks: [
    { voice: "kalimba", div: 2, pattern: "F5 . A5 . C6 . A5 . | G5 . A5 . F5 . . . | D5 . F5 . A5 . G5 . | E5 . G5 . C6 . . . | F5 . A5 . C6 . D6 . | C6 . A5 . G5 . F5 . | D5 . E5 . F5 . G5 . | F5 . . . - . . .", gain: 0.32 },
    { voice: "pizz", div: 4, pattern: ". . C5 . | . . A4 . | . . F4 . | . . G4 . | . . C5 . | . . D5 . | . . A4 . | . . F4 .", gain: 0.2 },
    { voice: "upright", div: 4, pattern: "F2 . C3 . | F2 . C3 . | D2 . A2 . | C2 . G2 . | Bb2 . F2 . | F2 . C3 . | G2 . D3 . | C2 . E2 .", gain: 0.5 },
    { voice: "marimba", div: 4, pattern: ". A4 . C5 . A4 . C5", gain: 0.17 },
    { voice: "brush", div: 4, pattern: "x . x . x . x .", gain: 0.15 },
    { voice: "shaker", div: 2, pattern: ". x . x . x . x", gain: 0.09 },
    { voice: "strings", div: 8, pattern: "F3+A3+C4 D3+F3+A3 Bb2+D3+F3 C3+E3+G3", gain: 0.2, level: 1 },
    { voice: "timpani", div: 4, pattern: "F2 . . . C2 . . .", gain: 0.3, level: 1 },
  ],
  sfx: SFX,
};

export const getAlleyMapSound = defineSuite(ALLEY_MAP_SUITE);

/** BGM intensity: 1 in the last two rounds. */
export function alleyIntensity(state: GameState): number {
  return state.phase === "place" && state.round >= state.options.rounds - 1 ? 1 : 0;
}

/** Sounds for one engine step, from my seat's point of view. */
export function alleySoundCuesFor(me: Seat) {
  return (prev: GameState, next: GameState): AlleyCue[] => {
    if (prev === next) return [];
    const cues: AlleyCue[] = [];
    if (!prev.submitted[me] && next.submitted[me] && prev.stage === next.stage) cues.push("confirm");
    if (prev.stage !== next.stage && next.last && next.last !== prev.last) {
      const mine = next.last.claims.filter((c) => c.seat === me);
      if (mine.some((c) => c.points > 1)) cues.push("order");
      else if (mine.length) cues.push("orderLate");
      else if (boardScore(next.boards[me] ?? []).maxLinked > boardScore(prev.boards[me] ?? []).maxLinked) cues.push("link");
      if (next.phase === "ended") cues.push("victory");
      else cues.push("roll");
    }
    return cues;
  };
}
