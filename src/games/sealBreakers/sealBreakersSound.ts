import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { GameState } from "./engine";

/**
 * 봉인 해제단 "Rune Library" suite — a hushed E-minor study at 84 BPM: harp
 * arpeggios and a music-box melody over an upright bass, brush and soft
 * shaker. Intensity 1 (one crack from breaking) adds low strings and a
 * heartbeat timpani.
 *
 * SFX: 공명 pair chime (higher for bigger numbers), 단독 해제 cascade, miss
 * crack + ↑/↓ glide, ☠ curse stone, my-turn chime, last-5-s tick, timeout,
 * victory and seal-break defeat.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  select: [fx.click(2200, 0.06), { inst: "musicbox", note: "B5", dur: 0.2, gain: 0.35 }],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  pair: (v: number) => [
    ...fx.arp("harp", ["E5", "G5", "B5"], 0.05, 0.5, 0.55),
    { inst: "bell", note: ["E5", "F#5", "G5", "A5", "B5", "C6", "D6", "E6", "F#6", "G6", "A6", "B6"][Math.max(0, Math.min(11, v - 1))], at: 0.12, dur: 1, gain: 0.55 },
    fx.whoosh(1200, 4200, 0.35, 0.05),
  ],
  solo: [...fx.arp("harp", ["E5", "G5", "B5", "E6", "G6", "B6"], 0.05, 0.6, 0.6), ...fx.chord("bell", ["E5", "B5", "E6"], 1.4, 0.45, 0.3), fx.whoosh(800, 5000, 0.5, 0.06)],
  missUp: [fx.crack(0, 0.35)[0], fx.thud(110, 0.25, 0.35), { inst: "vibes", note: "E4", at: 0.1, dur: 0.25, gain: 0.5 }, { inst: "vibes", note: "B4", at: 0.22, dur: 0.4, gain: 0.5 }],
  missDown: [fx.crack(0, 0.35)[0], fx.thud(110, 0.25, 0.35), { inst: "vibes", note: "B4", at: 0.1, dur: 0.25, gain: 0.5 }, { inst: "vibes", note: "E4", at: 0.22, dur: 0.4, gain: 0.5 }],
  curse: [fx.crack(0, 0.6)[0], fx.thud(55, 0.8, 0.6, 0.04), fx.buzz(200, 50, 0.9, 0.12, 0.06), ...fx.chord("strings", ["E2", "A#2", "E3"], 1.3, 0.45, 0.1), { inst: "taiko", note: "B1", at: 0.12, dur: 0.6, gain: 0.85 }],
  myTurn: fx.arp("musicbox", ["E5", "G5", "B5"], 0.07, 0.45, 0.55),
  tick: [fx.click(2100, 0.1)],
  timeout: [fx.buzz(330, 200, 0.3, 0.1)],
  victory: [...fx.arp("harp", ["E5", "G5", "B5", "E6", "G6", "B6"], 0.08, 0.7, 0.9), ...fx.chord("bell", ["E5", "G5", "B5", "E6"], 2.2, 0.6, 0.5), ...fx.chord("choir", ["E4", "B4", "E5"], 2, 0.3, 0.4)],
  defeat: [fx.crack(0, 0.7)[0], fx.thud(45, 1, 0.6, 0.05), ...fx.chord("strings", ["E2", "G2", "A#2"], 2, 0.45, 0.15), { inst: "timpani", note: "E2", at: 0.2, dur: 1.2, gain: 0.8 }],
} satisfies Record<string, SfxRecipe>;

export type SealCue = keyof typeof SFX | { name: keyof typeof SFX; arg: number };

export const SEAL_BREAKERS_SUITE: SuiteConfig = {
  bpm: 84,
  swing: 0.06,
  tracks: [
    { voice: "harp", div: 4, pattern: "E4 G4 B4 E5 | C4 E4 G4 C5 | D4 F#4 A4 D5 | B3 D#4 F#4 B4 | E4 G4 B4 E5 | A3 C4 E4 A4 | C4 E4 G4 B4 | B3 D#4 F#4 A4", gain: 0.24 },
    { voice: "musicbox", div: 2, pattern: "B5 . . G5 | . . E5 . | C6 . . B5 | A5 . G5 . | F#5 . . A5 | . . D6 . | B5 . A5 G5 | F#5 . . . | B5 . . G5 | . . E6 . | D6 . C6 B5 | A5 . . . | G5 . E5 G5 | B5 . A5 . | G5 . F#5 . | E5 . . .", gain: 0.2 },
    { voice: "upright", div: 2, pattern: "E2 . B1 . | C2 . G1 . | D2 . A1 . | B1 . F#1 . | E2 . B1 . | A1 . E2 . | C2 . G1 . | B1 . D#2 .", gain: 0.5 },
    { voice: "brush", div: 4, pattern: ". . x . . . x .", gain: 0.2 },
    { voice: "shaker", div: 2, pattern: "x . x . x . x .", gain: 0.08 },
    { voice: "strings", div: 8, pattern: "E3+G3+B3 C3+E3+G3 D3+F#3+A3 B2+D#3+F#3", gain: 0.2, level: 1 },
    { voice: "timpani", div: 4, pattern: "E2 . E2 . . . . .", gain: 0.32, level: 1 },
  ],
  sfx: SFX,
};

export const getSealBreakersSound = defineSuite(SEAL_BREAKERS_SUITE);

/** BGM intensity: 1 while the next miss would break the seal. */
export function sealIntensity(state: GameState): number {
  return state.phase === "play" && state.crackLimit - state.cracks <= 1 ? 1 : 0;
}

/** Sounds for one engine step (all clients hear the same thing). */
export function sealSoundCues(prev: GameState, next: GameState): SealCue[] {
  if (prev === next || prev.stage === next.stage) return [];
  const cues: SealCue[] = [];
  const rec = next.last;
  if (rec && prev.last !== rec) {
    if (rec.kind === "pair") cues.push({ name: "pair", arg: rec.value ?? 1 });
    else if (rec.kind === "solo") cues.push("solo");
    else if (rec.kind === "miss") cues.push(rec.dir === "up" ? "missUp" : "missDown");
    else if (rec.kind === "curse") cues.push("curse");
    else if (rec.kind === "timeout") cues.push("timeout");
  }
  if (prev.phase !== "ended" && next.phase === "ended") cues.push(next.outcome?.won ? "victory" : "defeat");
  return cues;
}
