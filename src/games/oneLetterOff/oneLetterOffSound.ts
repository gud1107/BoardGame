import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { GameState } from "./engine";

/**
 * 한끗 차이 "Whiteboard Quiz" suite — an original light quiz-show loop at
 * 108 BPM in C: marimba hook, pizzicato bass, woodblock tick-tock and a soft
 * pad. Intensity 1 (someone has found the changed letter, or the last step of
 * a round) adds a vibes counter-line and a shaker so the race feels tighter.
 *
 * SFX: marker squeak (a puzzle is written), lock-in click, probe hit sparkle /
 * miss knock, correct fanfare, wrong buzzer, whisper hiss, countdown tick.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  lock: [fx.click(2200, 0.1), fx.pop(500, 800, 0.08, 0.03)],
  marker: [
    { wave: "noise", dur: 0.12, peak: 0.08, filter: { type: "bandpass", freq: 3200, q: 3 } },
    { wave: "noise", dur: 0.1, peak: 0.07, at: 0.16, filter: { type: "bandpass", freq: 3600, q: 3 } },
    { wave: "noise", dur: 0.14, peak: 0.08, at: 0.3, filter: { type: "bandpass", freq: 3000, q: 3 } },
  ],
  hand: [fx.whoosh(500, 1400, 0.18, 0.06)],
  probeHit: [...fx.arp("glock", ["E6", "G6", "C7"], 0.06, 0.5, 0.5)],
  probeMiss: [fx.thud(320, 0.12, 0.25), ...fx.arp("woodblock", ["C5"], 0.05, 0.1, 0.4)],
  correct: [...fx.arp("marimba", ["C5", "E5", "G5", "C6"], 0.08, 0.5, 0.6), ...fx.chord("brass", ["C4", "E4", "G4", "C5"], 1.0, 0.35, 0.32), ...fx.coin(0.5, 2600, 0.1)],
  wrong: [fx.buzz(220, 140, 0.45, 0.13), fx.buzz(180, 110, 0.4, 0.1, 0.1)],
  whisper: [fx.whoosh(2500, 4200, 0.55, 0.05), fx.whoosh(3800, 2200, 0.5, 0.04, 0.35)],
  tick: [fx.click(2100, 0.1)],
  roundEnd: [...fx.arp("vibes", ["G4", "C5", "E5", "G5"], 0.1, 0.6, 0.45)],
  victory: [...fx.arp("marimba", ["C5", "E5", "G5", "C6", "E6"], 0.11, 0.8, 0.6), ...fx.chord("brass", ["C4", "E4", "G4", "C5"], 1.6, 0.4, 0.6)],
} satisfies Record<string, SfxRecipe>;

export type OneLetterCue = keyof typeof SFX;

export const ONE_LETTER_OFF_SUITE: SuiteConfig = {
  bpm: 108,
  bgmLevel: 0.79,
  tracks: [
    { voice: "marimba", div: 8, pattern: "C5 . E5 G5 . E5 D5 . | C5 . E5 G5 A5 G5 E5 . | F5 . A5 C6 . A5 G5 . | E5 . D5 C5 . D5 E5 .", gain: 0.12 },
    { voice: "pizz", div: 4, pattern: "C3 G2 C3 G2 | A2 E2 A2 E2 | F2 C3 F2 C3 | G2 D3 G2 B2", gain: 0.16 },
    { voice: "woodblock", div: 4, pattern: "x . x .", gain: 0.12 },
    { voice: "pad", div: 16, pattern: "C4+E4+G4 A3+C4+E4 F3+A3+C4 G3+B3+D4", gain: 0.045 },
    { voice: "vibes", div: 8, pattern: ". G5 . E5 . G5 . C6 | . A5 . E5 . A5 . C6", gain: 0.07, level: 1 },
    { voice: "shaker", div: 8, pattern: "x x x x", gain: 0.1, level: 1 },
  ],
  sfx: SFX,
};

export const getOneLetterOffSound = defineSuite(ONE_LETTER_OFF_SUITE);

/** BGM intensity 1: someone found the changed letter, or the round's last step. */
export function oneLetterIntensity(s: GameState): number {
  if (s.phase !== "step" && s.phase !== "reveal") return 0;
  return s.found.some(Boolean) || s.step >= s.maxSteps ? 1 : 0;
}

/** Sounds for phase changes (public fields only). Per-event reveal sounds are played by the board's reveal sequence. */
export function oneLetterSoundCues(prev: GameState, next: GameState): OneLetterCue[] {
  if (prev === next) return [];
  if (next.phase === "ended" && prev.phase !== "ended") return ["victory"];
  if (next.phase === "roundEnd" && prev.phase !== "roundEnd") return ["roundEnd"];
  if (next.phase === "step" && next.step === 1 && (prev.round !== next.round || prev.phase === "compose")) return ["marker"];
  return [];
}
