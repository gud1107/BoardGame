import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { GameState } from "./engine";

/**
 * 마음 주파수 "Late Night Radio" suite — a lo-fi late-night radio show at
 * 84 BPM in F: electric-piano seventh chords, upright bass, soft kick and
 * brushed snare, a vibraphone melody. Intensity 1 (last two rounds, or the
 * reveal of a round) adds a string pad and a heartbeat timpani.
 *
 * SFX — every action (rulebook §12): ui click, channel-card flip, clue-typing
 * tick, ON AIR clue jingle, dial tuning static (pitch follows the needle),
 * fine-tune click, lock clunk, boost charge, someone-else-locked tock,
 * my-turn chime, last-5-s tick, timeout, reveal static sweep, one result per
 * needle by points (4 bell … 0 buzz), boost hit / boost miss, all-tuned
 * fanfare, next-round station ident, victory and sign-off.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  select: [fx.cardSlide(0, 0.1), fx.click(2300, 0.06, 0.04), { inst: "vibes", note: "C6", at: 0.03, dur: 0.18, gain: 0.3 }],
  key: [fx.click(2600, 0.035)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  onAir: [
    fx.pop(500, 1100, 0.18),
    ...fx.arp("vibes", ["F5", "A5", "C6", "E6"], 0.06, 0.45, 0.55),
    { inst: "epiano", note: "F4", at: 0.24, dur: 0.6, gain: 0.4 },
    { inst: "epiano", note: "C5", at: 0.24, dur: 0.6, gain: 0.35 },
    fx.whoosh(900, 3200, 0.3, 0.05, 0.05),
  ],
  dial: (pos: number) => [
    { wave: "noise", dur: 0.07, peak: 0.035, attack: 0.01, filter: { type: "bandpass", freq: 900 + pos * 35, q: 6 } },
    { wave: "sine", freq: 500 + pos * 9, to: 520 + pos * 9, glide: 0.05, dur: 0.06, peak: 0.025, attack: 0.005 },
  ],
  nudge: [fx.click(1900, 0.07), { inst: "tock", note: "C6", at: 0, dur: 0.05, gain: 0.4 }],
  lock: [fx.thud(160, 0.18, 0.4), fx.click(1200, 0.14, 0.01), { inst: "woodblock", note: "C5", at: 0.03, dur: 0.08, gain: 0.7 }, { inst: "vibes", note: "A5", at: 0.08, dur: 0.3, gain: 0.35 }],
  boost: [fx.whoosh(400, 4200, 0.35, 0.09), ...fx.arp("glock", ["C6", "E6", "G6", "C7"], 0.05, 0.3, 0.45), fx.thud(90, 0.3, 0.35, 0.18)],
  otherLock: [{ inst: "tock", note: "C6", at: 0, dur: 0.05, gain: 0.45 }, fx.click(900, 0.05, 0.02)],
  myTurn: [...fx.arp("vibes", ["C5", "F5", "A5"], 0.08, 0.5, 0.55), fx.pop(700, 1300, 0.08, 0.2)],
  tick: [fx.click(2100, 0.1)],
  timeout: [fx.buzz(330, 200, 0.3, 0.1), { wave: "noise", dur: 0.35, peak: 0.05, attack: 0.02, filter: { type: "bandpass", freq: 1800, q: 1.5 } }],
  sweep: [
    { wave: "noise", dur: 0.9, peak: 0.09, attack: 0.15, filter: { type: "bandpass", freq: 300, to: 6000, q: 2.5 } },
    { wave: "sine", freq: 300, to: 1600, glide: 0.8, dur: 0.85, peak: 0.04, attack: 0.05 },
    fx.thud(70, 0.4, 0.35, 0.82),
  ],
  needle: (points: number) => {
    if (points >= 4) return [...fx.chord("bell", ["F5", "A5", "C6"], 1.3, 0.55), ...fx.arp("glock", ["C6", "F6", "A6", "C7"], 0.05, 0.4, 0.4), fx.thud(120, 0.25, 0.4)];
    if (points === 3) return [...fx.arp("vibes", ["F5", "A5", "C6"], 0.05, 0.5, 0.6), fx.thud(130, 0.2, 0.3)];
    if (points === 2) return [...fx.arp("marimba", ["C5", "F5"], 0.06, 0.35, 0.6), fx.click(1400, 0.08)];
    if (points === 1) return [{ inst: "pluck", note: "C5", at: 0, dur: 0.3, gain: 0.55 }, { wave: "noise", dur: 0.25, peak: 0.04, attack: 0.02, filter: { type: "bandpass", freq: 2200, q: 2 } }];
    return [fx.buzz(200, 110, 0.32, 0.11), { wave: "noise", dur: 0.3, peak: 0.06, attack: 0.01, filter: { type: "highpass", freq: 2500 } }];
  },
  boostHit: [...fx.coin(0, 2400, 0.12), ...fx.coin(0.08, 2900, 0.1), ...fx.coin(0.16, 3400, 0.09), fx.whoosh(1500, 6000, 0.25, 0.06, 0.05)],
  boostMiss: [fx.buzz(300, 90, 0.5, 0.12), fx.thud(70, 0.5, 0.4, 0.05)],
  allTuned: [...fx.chord("brass", ["F4", "A4", "C5"], 0.5, 0.5), ...fx.chord("brass", ["G4", "C5", "E5"], 0.9, 0.5, 0.22), ...fx.chord("choir", ["F4", "C5", "F5"], 1.2, 0.3, 0.22), { inst: "triangle", note: "C6", at: 0.22, dur: 0.7, gain: 0.6 }],
  nextRound: [...fx.arp("epiano", ["F4", "A4", "C5", "E5"], 0.09, 0.6, 0.45), fx.whoosh(2000, 600, 0.3, 0.04)],
  victory: [...fx.arp("vibes", ["F5", "A5", "C6", "F6", "A6", "C7"], 0.08, 0.7, 0.8), ...fx.chord("brass", ["F4", "A4", "C5", "F5"], 1.6, 0.5, 0.48), ...fx.chord("choir", ["F4", "C5", "A5"], 2, 0.3, 0.48), { inst: "timpani", note: "F2", at: 0.48, dur: 1, gain: 0.7 }],
  defeat: [...fx.arp("epiano", ["A4", "F4", "D4", "C4"], 0.16, 0.9, 0.5), ...fx.chord("pad", ["D3", "F3", "A3"], 1.8, 0.35, 0.3), { wave: "noise", at: 0.9, dur: 1, peak: 0.04, attack: 0.3, filter: { type: "bandpass", freq: 1500, q: 1.2 } }],
} satisfies Record<string, SfxRecipe>;

export type FreqCue = keyof typeof SFX | { name: keyof typeof SFX; arg: number };

export const MIND_FREQUENCY_SUITE: SuiteConfig = {
  bpm: 84,
  swing: 0.12,
  tracks: [
    { voice: "epiano", div: 8, pattern: "F3+A3+C4+E4 E3+G3+B3+D4 D3+F3+A3+C4 C3+E3+G3+B3 A2+C3+E3+G3 D3+F3+A3+C4 G2+B2+D3+F3 C3+E3+G3+B3", gain: 0.2 },
    { voice: "vibes", div: 2, pattern: "A5 . C6 . | . . G5 . | F5 . . E5 | D5 . . . | E5 . G5 . | A5 . . C6 | B5 . A5 G5 | E5 . . . | A5 . C6 . | D6 . C6 . | A5 . G5 . | F5 . . . | E5 . . G5 | A5 . F5 . | G5 . . E5 | C5 . . .", gain: 0.16 },
    { voice: "upright", div: 2, pattern: "F2 . C2 . | E2 . B1 . | D2 . A1 . | C2 . G1 . | A1 . E2 . | D2 . A1 . | G1 . D2 . | C2 . G1 .", gain: 0.45 },
    { voice: "softKick", div: 2, pattern: "x . . x . . x .", gain: 0.3 },
    { voice: "brush", div: 4, pattern: ". x . x", gain: 0.22 },
    { voice: "hat", div: 2, pattern: "x x x x x x x x", gain: 0.07 },
    { voice: "crackle", div: 1, pattern: "x . . . . . . x . . . . x . . . . . x . . . . . . x . . . . . .", gain: 0.6 },
    { voice: "strings", div: 8, pattern: "F3+A3+C4 E3+G3+B3 D3+F3+A3 C3+E3+G3", gain: 0.18, level: 1 },
    { voice: "timpani", div: 4, pattern: "F2 . F2 . . . . .", gain: 0.3, level: 1 },
  ],
  sfx: SFX,
};

export const getMindFrequencySound = defineSuite(MIND_FREQUENCY_SUITE);

/** BGM intensity: 1 in the last two rounds. */
export function freqIntensity(state: GameState): number {
  return state.phase !== "ended" && state.totalRounds - state.round <= 2 ? 1 : 0;
}

/**
 * Sounds every client hears for one engine step. Per-needle results are
 * staggered by the board's reveal animation instead (MindFrequencyBoard).
 */
export function freqSoundCues(prev: GameState, next: GameState): FreqCue[] {
  if (prev === next || prev.stage === next.stage) return [];
  const cues: FreqCue[] = [];
  if (prev.phase === "clue" && next.phase === "tune") cues.push(next.autoClue ? "timeout" : "onAir");
  if (prev.phase === "tune" && next.phase === "tune") {
    const was = prev.tunes.filter(Boolean).length;
    const now = next.tunes.filter(Boolean).length;
    // my own lock already clicked locally
    if (now > was && !(next.viewer >= 0 && !prev.tunes[next.viewer] && next.tunes[next.viewer])) cues.push("otherLock");
  }
  if (prev.phase === "tune" && next.phase === "reveal") cues.push("sweep");
  if (prev.phase === "reveal" && next.phase === "clue") cues.push("nextRound");
  return cues;
}
