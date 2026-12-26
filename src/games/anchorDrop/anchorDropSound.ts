import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { GameState } from "./engine";

/**
 * 닻 내리기 "Harbor Fog" suite — a slow D-dorian harbour loop at 88 BPM: an
 * upright bass rocking like a moored boat, soft harp arpeggios, a foggy pad
 * and a ship's bell every other bar. Intensity 1 (estimating under the ⏱️
 * flash clock, or the ✨ last round) adds a low string pulse and a tom heartbeat.
 *
 * SFX: anchor chain rattle + splash when the anchor drops, roulette ticks and
 * a stop clunk, a pencil tap on submit, 🐑 crowd murmur for the herd median,
 * the ship's bell on the reveal, a coin chime for a 🎯 hit, a soft buzz for a
 * miss, last-5-s tick, final fanfare.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  submit: [fx.click(2400, 0.1), fx.whoosh(2600, 4200, 0.1, 0.04, 0.04)],
  anchor: [
    fx.whoosh(5200, 1800, 0.22, 0.07),
    fx.click(3200, 0.08, 0.04),
    fx.click(2800, 0.08, 0.1),
    fx.click(3000, 0.07, 0.16),
    fx.click(2600, 0.07, 0.22),
    fx.thud(90, 0.5, 0.5, 0.3),
    fx.whoosh(900, 300, 0.6, 0.08, 0.34),
  ],
  spin: [fx.click(2000, 0.08), fx.click(2100, 0.08, 0.12), fx.click(2200, 0.08, 0.26), fx.click(2300, 0.08, 0.42), fx.click(2400, 0.08, 0.62), fx.thud(220, 0.18, 0.3, 0.9)],
  herd: [fx.whoosh(500, 900, 0.7, 0.05), fx.whoosh(700, 1200, 0.6, 0.04, 0.2), ...fx.chord("choir", ["D4", "F4", "A4"], 0.8, 0.25, 0.3)],
  reveal: [...fx.chord("bell", ["D5", "A5"], 1.4, 0.55), ...fx.arp("harp", ["D4", "F4", "A4", "D5"], 0.07, 0.6, 0.45)],
  hit: [...fx.coin(0, 2600, 0.12), ...fx.coin(0.09, 3100, 0.1)],
  miss: [fx.buzz(300, 170, 0.3, 0.08)],
  tick: [fx.click(2100, 0.1)],
  victory: [...fx.arp("bell", ["D5", "F5", "A5", "D6"], 0.12, 0.9, 0.7), ...fx.chord("brass", ["D4", "F4", "A4", "D5"], 1.6, 0.45, 0.45)],
} satisfies Record<string, SfxRecipe>;

export type AnchorCue = keyof typeof SFX;

export const ANCHOR_DROP_SUITE: SuiteConfig = {
  bpm: 88,
  bgmLevel: 0.41,
  tracks: [
    { voice: "upright", div: 4, pattern: "D2 . . A2 | . . D2 . | C2 . . G2 | . . C2 . | A#1 . . F2 | . . A#1 . | A1 . . E2 | . . A1 .", gain: 0.45 },
    { voice: "harp", div: 8, pattern: "D4 F4 A4 C5 | C4 E4 G4 A4 | A#3 D4 F4 A4 | A3 C#4 E4 G4", gain: 0.12 },
    { voice: "pad", div: 16, pattern: "D3+F3+A3 C3+E3+G3 A#2+D3+F3 A2+C#3+E3", gain: 0.08 },
    { voice: "bell", div: 32, pattern: "A5 . . .", gain: 0.06 },
    { voice: "brush", div: 4, pattern: ". . x . . . x .", gain: 0.18 },
    { voice: "strings", div: 2, pattern: "D3 . D3 . D3 . F3 . | C3 . C3 . E3 . C3 .", gain: 0.1, level: 1 },
    { voice: "tom", div: 4, pattern: "x . x . . . . .", gain: 0.28, level: 1 },
  ],
  sfx: SFX,
};

export const getAnchorDropSound = defineSuite(ANCHOR_DROP_SUITE);

/** BGM intensity: 1 while estimating under the ⏱️ clock, and in the ✨ last round. */
export function anchorIntensity(s: GameState): number {
  if (s.phase === "ended") return 0;
  const kind = s.kinds[s.round];
  return kind === "double" || (kind === "flash" && s.phase === "estimate") ? 1 : 0;
}

/** Sounds for one step — from public fields only, so every device hears the same thing. */
export function anchorSoundCues(prev: GameState, next: GameState): AnchorCue[] {
  if (prev === next) return [];
  const cues: AnchorCue[] = [];
  if (next.phase === "spin" && prev.phase !== "spin") cues.push("spin");
  if (next.phase === "estimate" && prev.phase === "anchor") cues.push("anchor");
  if (next.phase === "herd" && prev.phase !== "herd") cues.push("herd");
  if (next.phase === "reveal" && prev.phase !== "reveal") {
    cues.push("reveal");
    const r = next.history[next.history.length - 1];
    if (r?.rows.some((row) => row.hit && row.width === 0)) cues.push("hit");
  }
  if (next.phase === "ended" && prev.phase !== "ended") cues.push("victory");
  return cues.slice(0, 3);
}
