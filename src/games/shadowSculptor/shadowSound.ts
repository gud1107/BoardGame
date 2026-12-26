import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { TIERS, type GameState, type Seat } from "./engine";

/**
 * 그림자 조각가 "Lamplight Theatre" suite — a hushed A-pentatonic night tune at
 * 76 BPM: koto figures over a warm pad, a breathy shakuhachi line, soft tocks
 * like a workshop clock. Intensity 1 (last round) adds strings and taiko.
 *
 * SFX: one lamp lights / goes out as the shadow gets closer or drifts off, the
 * shadow locks, picture comes alive, someone else finished, lamp swung (mine /
 * theirs), pick a sculpture, hint, round start, reveal, last-5-s tick, fanfare.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  pick: [fx.click(1900, 0.08), { inst: "koto", note: "E5", at: 0, dur: 0.3, gain: 0.35 }],
  lampOn: [{ inst: "kalimba", note: "A5", at: 0, dur: 0.4, gain: 0.42 }, { inst: "glock", note: "E6", at: 0.05, dur: 0.3, gain: 0.18 }],
  lampOff: [{ inst: "kalimba", note: "D5", at: 0, dur: 0.25, gain: 0.2 }],
  solved: [fx.whoosh(500, 3200, 0.45, 0.16), ...fx.arp("koto", ["A4", "C5", "E5", "A5", "C6", "E6"], 0.06, 0.7, 0.75), ...fx.chord("bell", ["A4", "E5", "A5"], 1.9, 0.5, 0.4)],
  other: [fx.click(1300, 0.06), { inst: "vibes", note: "G5", at: 0.02, dur: 0.4, gain: 0.28 }],
  shaken: [fx.whoosh(300, 1400, 0.35, 0.22), fx.whoosh(1400, 300, 0.4, 0.2, 0.3), { inst: "taiko", note: "A2", at: 0, dur: 0.4, gain: 0.45 }],
  shakeSent: [fx.whoosh(900, 2600, 0.3, 0.16), { inst: "koto", note: "A5", at: 0.08, dur: 0.3, gain: 0.4 }],
  hint: fx.arp("harp", ["E5", "G5", "C6"], 0.08, 0.45, 0.5),
  start: [fx.whoosh(2400, 700, 0.35, 0.12), ...fx.arp("koto", ["A3", "E4", "A4"], 0.09, 0.5, 0.55)],
  reveal: fx.arp("vibes", ["E4", "A4", "C5", "E5"], 0.09, 0.6, 0.5),
  tick: [fx.click(2100, 0.1)],
  victory: [...fx.arp("shakuhachi", ["A4", "C5", "D5", "E5", "G5", "A5"], 0.11, 0.7, 0.7), ...fx.chord("bell", ["A4", "C5", "E5", "A5"], 2.4, 0.7, 0.5), { inst: "gong", note: "A2", at: 0.7, dur: 2, gain: 0.35 }],
} satisfies Record<string, SfxRecipe>;

export type ShadowCue = keyof typeof SFX;

export const SHADOW_SCULPTOR_SUITE: SuiteConfig = {
  bpm: 76,
  swing: 0.04,
  tracks: [
    { voice: "koto", div: 2, pattern: "A3 . E4 . A4 . G4 . | E4 . . . D4 . E4 . | G3 . D4 . G4 . E4 . | D4 . . . C4 . D4 . | F3 . C4 . A4 . G4 . | E4 . . . C4 . A3 . | D4 . E4 . G4 . A4 . | E4 . . . - . . .", gain: 0.26 },
    { voice: "shakuhachi", div: 4, pattern: ". . . . | . . E5 - | - . D5 . | . . . . | . . C5 - | - . A4 . | G4 - A4 - | - . . .", gain: 0.15 },
    { voice: "pad", div: 8, pattern: "A3+C4+E4 A3+C4+E4 G3+B3+D4 G3+B3+D4 F3+A3+C4 F3+A3+C4 G3+D4+G4 A3+C4+E4", gain: 0.16 },
    { voice: "upright", div: 8, pattern: "A2 E2 G2 D2 F2 C2 G2 A2", gain: 0.32 },
    { voice: "tock", div: 4, pattern: "x . . . x . x .", gain: 0.1 },
    { voice: "strings", div: 8, pattern: "A3+E4 A3+E4 G3+D4 G3+D4 F3+C4 F3+C4 G3+D4 A3+E4", gain: 0.18, level: 1 },
    { voice: "taiko", div: 4, pattern: "A2 . . A2 . . A2 .", gain: 0.22, level: 1 },
  ],
  sfx: SFX,
};

export const getShadowSound = defineSuite(SHADOW_SCULPTOR_SUITE);

/** BGM intensity: 1 in the last round. */
export function shadowIntensity(state: GameState): number {
  return state.phase === "solve" && (state.round >= state.options.rounds || state.tier === TIERS.length - 1) ? 1 : 0;
}

/** Sounds for one engine step, from my seat's point of view (my own turning plays its own cues). */
export function shadowSoundCuesFor(me: Seat) {
  return (prev: GameState, next: GameState): ShadowCue[] => {
    if (prev === next) return [];
    if (prev.stage === next.stage) return next.subs.some((x, i) => i !== me && x?.solved && !prev.subs[i]) ? ["other"] : [];
    if (next.phase === "solve") return ["start"];
    return [next.phase === "ended" ? "victory" : "reveal"];
  };
}
