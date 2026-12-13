import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { lastResult, type GameState, type Seat } from "./engine";

/**
 * 엉킨 줄 풀기 "Knot Workshop" suite — a light, curious D-dorian workshop tune at
 * 96 BPM: guitar + harp picking over an upright bass, wood-block ticks and a
 * shaker. Intensity 1 (last round) adds strings and timpani.
 *
 * SFX: rope lifted, swing (end flying) + land (peg thunk), a crossing undone (untie sparkle) / made, pinned
 * rope tapped, board untangled, someone else finished, round start, reveal,
 * last-5-s tick, final fanfare.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  invalid: [fx.buzz(220, 150, 0.18, 0.09), fx.thud(120, 0.08, 0.12)],
  lift: [fx.whoosh(1800, 3600, 0.14, 0.12), fx.pop(420, 700, 0.14)],
  drop: [fx.thud(160, 0.16, 0.16), fx.click(2400, 0.1, 0.03), { inst: "marimba", note: "D5", at: 0.03, dur: 0.2, gain: 0.35 }],
  swing: [fx.whoosh(700, 2400, 0.24, 0.15), fx.whoosh(2600, 1200, 0.18, 0.06, 0.08), { inst: "pizz", note: "D3", at: 0.02, dur: 0.18, gain: 0.22 }],
  land: [fx.thud(170, 0.14, 0.34), fx.click(2600, 0.12), fx.click(1700, 0.07, 0.035), { inst: "marimba", note: "A4", at: 0.01, dur: 0.22, gain: 0.42 }],
  untie: [...fx.arp("harp", ["A5", "D6", "F6"], 0.045, 0.4, 0.55), { inst: "glock", note: "A6", at: 0.12, dur: 0.35, gain: 0.3 }, fx.pop(600, 1400, 0.12, 0.02)],
  loosen: [...fx.arp("harp", ["D5", "A5"], 0.05, 0.3, 0.55)],
  tighten: [fx.buzz(300, 200, 0.16, 0.06), { inst: "pizz", note: "A3", at: 0, dur: 0.2, gain: 0.35 }],
  freed: fx.arp("glock", ["D6", "F6", "A6"], 0.05, 0.35, 0.45),
  solved: [...fx.arp("harp", ["D5", "F5", "A5", "D6", "F6", "A6"], 0.05, 0.5, 0.7), ...fx.chord("bell", ["D5", "A5", "D6"], 1.6, 0.5, 0.45)],
  other: [fx.click(1300, 0.08), { inst: "kalimba", note: "A5", at: 0.02, dur: 0.25, gain: 0.3 }],
  start: [fx.whoosh(2600, 900, 0.25, 0.14), ...fx.arp("guitar", ["D4", "A4", "D5"], 0.06, 0.35, 0.5)],
  reveal: fx.arp("marimba", ["A4", "D5", "F5", "A5"], 0.07, 0.4, 0.55),
  tick: [fx.click(2100, 0.1)],
  victory: [...fx.arp("flute", ["D5", "E5", "F5", "A5", "C6", "D6"], 0.08, 0.6, 0.8), ...fx.chord("bell", ["D5", "F5", "A5", "D6"], 2.2, 0.6, 0.5)],
} satisfies Record<string, SfxRecipe>;

export type RopeCue = keyof typeof SFX;

export const ROPE_UNTANGLE_SUITE: SuiteConfig = {
  bpm: 96,
  swing: 0.06,
  tracks: [
    { voice: "guitar", div: 2, pattern: "D4 . A4 . D5 . A4 . | C4 . G4 . C5 . G4 . | D4 . A4 . F5 . E5 . | D5 . A4 . F4 . . . | Bb3 . F4 . D5 . F4 . | C4 . G4 . E5 . G4 . | D4 . A4 . E5 . F5 . | D5 . . . - . . .", gain: 0.24 },
    { voice: "harp", div: 4, pattern: ". . F5 . | . . E5 . | . . A5 . | . . F5 . | . . D5 . | . . E5 . | . . F5 . | . . D5 .", gain: 0.2 },
    { voice: "upright", div: 4, pattern: "D2 . A2 . | C2 . G2 . | D2 . A2 . | D2 . F2 . | Bb1 . F2 . | C2 . G2 . | D2 . A2 . | D2 . A1 .", gain: 0.48 },
    { voice: "woodblock", div: 4, pattern: "x . . x . . x .", gain: 0.12 },
    { voice: "shaker", div: 2, pattern: ". x . x . x . x", gain: 0.08 },
    { voice: "strings", div: 8, pattern: "D3+F3+A3 C3+E3+G3 Bb2+D3+F3 A2+C#3+E3", gain: 0.2, level: 1 },
    { voice: "timpani", div: 4, pattern: "D2 . . . A1 . . .", gain: 0.3, level: 1 },
  ],
  sfx: SFX,
};

export const getRopeUntangleSound = defineSuite(ROPE_UNTANGLE_SUITE);

/** BGM intensity: 1 in the last round. */
export function ropeIntensity(state: GameState): number {
  return state.phase === "solve" && state.round >= state.options.rounds ? 1 : 0;
}

/** Sounds for one engine step, from my seat's point of view (moves on my own board play their own cues). */
export function ropeSoundCuesFor(me: Seat) {
  return (prev: GameState, next: GameState): RopeCue[] => {
    if (prev === next) return [];
    const cues: RopeCue[] = [];
    if (prev.stage === next.stage) {
      const newlyDone = next.subs.some((x, i) => i !== me && x?.solved && !prev.subs[i]);
      if (newlyDone) cues.push("other");
      return cues;
    }
    if (next.phase === "solve") cues.push("start");
    else if (next.phase === "reveal" && lastResult(next)) cues.push("reveal");
    else if (next.phase === "ended") cues.push("victory");
    return cues;
  };
}
