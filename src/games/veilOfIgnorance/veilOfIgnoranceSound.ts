import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { GameState } from "./engine";

/**
 * 무지의 장막 "Behind the Veil" suite — a quiet assembly before dawn, 72 BPM in
 * D dorian: harp arpeggios, a low string pad, upright bass, a wandering flute.
 * Intensity 1 (the last two generations, when people know who they'll be) adds
 * a heartbeat timpani and a choir.
 *
 * SFX — every action (rulebook §12): ui click, creed picked and sealed, for /
 * against / abstain stamp, voice token on / off, ballot sealed, someone else's
 * ballot, my turn, last-5-s tick, timeout, invalid, ballot count per side, law
 * passed / rejected, veil lifting, birth by class (rich … sick), coins by
 * income, creed satisfied, revolution, next generation, victory, sign-off.
 */

const BIRTH = [
  ["D5", "F#5", "A5", "D6"],
  ["D5", "F5", "A5", "C6"],
  ["D5", "E5", "A5"],
  ["D4", "G4", "A4"],
  ["D4", "F4"],
];

const SFX = {
  ui: [fx.click(1400, 0.08)],
  invalid: [fx.buzz(230, 150, 0.18, 0.09)],
  creed: [fx.cardSlide(0, 0.1), { inst: "harp", note: "D5", at: 0.02, dur: 0.5, gain: 0.5 }, { inst: "harp", note: "A5", at: 0.08, dur: 0.5, gain: 0.4 }],
  creedSeal: [fx.thud(110, 0.3, 0.4), ...fx.chord("choir", ["D4", "A4", "D5"], 1.3, 0.35), ...fx.arp("harp", ["D5", "F5", "A5", "D6"], 0.07, 0.6, 0.45)],
  yes: [{ inst: "woodblock", note: "A5", at: 0, dur: 0.08, gain: 0.7 }, { inst: "harp", note: "A5", at: 0.03, dur: 0.35, gain: 0.45 }],
  no: [{ inst: "woodblock", note: "D5", at: 0, dur: 0.08, gain: 0.7 }, { inst: "harp", note: "D4", at: 0.03, dur: 0.35, gain: 0.45 }],
  loudOn: [...fx.arp("brass", ["A4", "D5"], 0.09, 0.3, 0.45), fx.whoosh(500, 3000, 0.25, 0.07)],
  loudOff: [fx.click(900, 0.08), fx.whoosh(2000, 500, 0.2, 0.04)],
  seal: [fx.cardSlide(0, 0.12), fx.thud(140, 0.22, 0.45, 0.1), { inst: "bell", note: "D5", at: 0.14, dur: 0.6, gain: 0.3 }],
  otherSeal: [{ inst: "tock", note: "A5", at: 0, dur: 0.05, gain: 0.45 }, fx.cardSlide(0.01, 0.05)],
  myTurn: [...fx.arp("harp", ["D5", "A5", "D6"], 0.09, 0.6, 0.55)],
  tick: [fx.click(2100, 0.1)],
  timeout: [fx.buzz(300, 180, 0.3, 0.1), { inst: "gong", note: "D3", at: 0.05, dur: 0.9, gain: 0.25 }],
  count: (yes: number) => [{ inst: "marimba", note: yes > 0 ? "A4" : "D4", at: 0, dur: 0.25, gain: 0.6 }, fx.click(yes > 0 ? 1900 : 1100, 0.07)],
  passed: [fx.thud(95, 0.35, 0.5), ...fx.chord("brass", ["D4", "F#4", "A4"], 0.7, 0.45, 0.04), { inst: "bell", note: "A5", at: 0.08, dur: 1, gain: 0.35 }],
  rejected: [fx.thud(75, 0.35, 0.45), ...fx.chord("strings", ["D3", "F3", "Ab3"], 0.6, 0.4, 0.04)],
  veil: [fx.whoosh(300, 5200, 1.1, 0.1), ...fx.arp("harp", ["D4", "F4", "A4", "C5", "E5", "G5", "B5", "D6"], 0.07, 0.8, 0.45), ...fx.chord("choir", ["D4", "A4", "E5"], 1.8, 0.3, 0.3)],
  birth: (c: number) => [...fx.arp(c <= 1 ? "brass" : c === 4 ? "flute" : "pluck", BIRTH[Math.max(0, Math.min(4, Math.round(c)))], 0.09, 0.5, 0.5), fx.thud(120, 0.2, 0.3)],
  coins: (income: number) => [...fx.coin(0, 2200, 0.1), ...(income >= 5 ? fx.coin(0.08, 2600, 0.1) : []), ...(income >= 9 ? fx.coin(0.16, 3100, 0.1) : []), fx.click(1500, 0.05)],
  creedMet: [...fx.arp("glock", ["D6", "F#6", "A6"], 0.06, 0.4, 0.45), ...fx.chord("choir", ["D4", "F#4", "A4"], 1, 0.25)],
  revolt: [fx.thud(55, 0.8, 0.6), ...fx.arp("taiko", ["D3", "D3", "D3", "D3"], 0.13, 0.3, 0.8), ...fx.chord("brass", ["D3", "Ab3", "D4"], 1, 0.5, 0.5), fx.whoosh(200, 3800, 0.9, 0.12, 0.1)],
  nextGen: [{ inst: "bell", note: "D4", at: 0, dur: 1.4, gain: 0.4 }, ...fx.arp("flute", ["A4", "D5"], 0.16, 0.5, 0.35), fx.whoosh(2600, 400, 0.7, 0.05)],
  victory: [...fx.arp("harp", ["D5", "F#5", "A5", "D6", "F#6", "A6"], 0.08, 0.8, 0.7), ...fx.chord("brass", ["D4", "F#4", "A4", "D5"], 1.6, 0.5, 0.48), ...fx.chord("choir", ["D4", "A4", "F#5"], 2, 0.3, 0.48), { inst: "timpani", note: "D2", at: 0.48, dur: 1, gain: 0.7 }],
  defeat: [...fx.arp("harp", ["A4", "F4", "E4", "D4"], 0.18, 0.9, 0.5), ...fx.chord("pad", ["D3", "F3", "A3"], 1.8, 0.35, 0.3)],
} satisfies Record<string, SfxRecipe>;

export type VeilCue = keyof typeof SFX;

export const VEIL_OF_IGNORANCE_SUITE: SuiteConfig = {
  bpm: 72,
  tracks: [
    { voice: "harp", div: 2, pattern: "D3 A3 D4 F4 A4 F4 D4 A3 | C3 G3 C4 E4 G4 E4 C4 G3 | G2 D3 G3 B3 D4 B3 G3 D3 | A2 E3 A3 C4 E4 C4 A3 E3", gain: 0.24 },
    { voice: "flute", div: 4, pattern: "A4 . D5 - | E5 - C5 . | B4 . D5 - | A4 - . . | F5 - E5 D5 | C5 - G4 . | B4 - D5 B4 | A4 - . .", gain: 0.13 },
    { voice: "strings", div: 16, pattern: "D3+F3+A3 C3+E3+G3 G2+B2+D3 A2+C3+E3", gain: 0.16 },
    { voice: "upright", div: 8, pattern: "D2 A2 C2 G2 G1 D2 A1 E2", gain: 0.36 },
    { voice: "shaker", div: 2, pattern: ". . x . . . x .", gain: 0.08 },
    { voice: "timpani", div: 4, pattern: "D2 D2 . .", gain: 0.24, level: 1 },
    { voice: "choir", div: 16, pattern: "D4+A4 C4+G4 B3+G4 C4+A4", gain: 0.12, level: 1 },
  ],
  sfx: SFX,
};

export const getVeilOfIgnoranceSound = defineSuite(VEIL_OF_IGNORANCE_SUITE);

/** BGM intensity: 1 in the last two generations. */
export function veilIntensity(state: GameState): number {
  return state.phase !== "ended" && state.phase !== "creed" && state.options.generations - state.gen <= 2 ? 1 : 0;
}

/** Sounds every client hears for one engine step. The staged reveal plays its own (VeilOfIgnoranceBoard). */
export function veilSoundCues(prev: GameState, next: GameState): VeilCue[] {
  if (prev === next || prev.seq === next.seq) return [];
  const cues: VeilCue[] = [];
  const me = next.viewer;
  const samePhase = prev.phase === next.phase;
  if (samePhase && next.phase === "vote") {
    // my own ballot already sounded locally
    if (next.ballots.some((b, i) => b && !prev.ballots[i] && i !== me)) cues.push("otherSeal");
  }
  if (samePhase && next.phase === "creed" && next.creedSet.some((b, i) => b && !prev.creedSet[i] && i !== me)) cues.push("otherSeal");
  if (!samePhase && next.phase === "vote") cues.push("nextGen");
  // a missed vote: I had no ballot when the count began
  if (prev.phase === "vote" && next.phase === "life" && me >= 0 && !prev.ballots[me] && next.idleStreak[me] > prev.idleStreak[me]) cues.push("timeout");
  return cues;
}
