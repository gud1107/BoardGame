import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { EscapeState } from "./engine";

/**
 * 방탈출 "째깍째깍" (Tick Tock) suite — a D-minor suspense groove at 104 BPM:
 * music-box + vibes over a pulsing synth bass and a clock-tick hat. Intensity 1
 * (under two minutes left) adds a nervous string ostinato and a heartbeat kick.
 *
 * SFX: keypad press, lock opens, wrong entry, hint, key fragment, new device,
 * last-10-s tick, escape fanfare, time-up.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  press: [fx.click(2200, 0.1), { inst: "tick", note: "C5", at: 0, dur: 0.05, gain: 0.4 }],
  unlock: [fx.thud(180, 0.18, 0.35), fx.click(900, 0.16, 0.08), ...fx.arp("musicbox", ["D5", "F5", "A5", "D6"], 0.07, 0.5, 0.8)],
  wrong: [fx.buzz(260, 120, 0.35, 0.13), fx.thud(110, 0.25, 0.35, 0.05)],
  hint: [...fx.arp("vibes", ["A5", "E6"], 0.1, 0.6, 0.6), fx.whoosh(800, 2400, 0.3, 0.06)],
  fragment: [...fx.coin(0, 2600, 0.12), ...fx.chord("bell", ["D6", "A6"], 0.9, 0.45, 0.08)],
  stage: [fx.whoosh(300, 1200, 0.35, 0.08), ...fx.chord("pad", ["D4", "F4", "A4"], 1.2, 0.35)],
  tick: [{ inst: "tock", note: "C5", at: 0, dur: 0.08, gain: 0.7 }],
  escape: [...fx.arp("musicbox", ["D5", "F5", "A5", "D6", "F6", "A6"], 0.08, 0.7, 0.9), ...fx.chord("strings", ["D4", "F#4", "A4", "D5"], 2.2, 0.5, 0.5), { inst: "timpani", note: "D2", at: 0.5, dur: 0.8, gain: 0.8 }],
  timeUp: [{ inst: "gong", note: "D2", at: 0, dur: 2.5, gain: 0.9 }, fx.buzz(200, 60, 1.2, 0.12, 0.1)],
} satisfies Record<string, SfxRecipe>;

export type EscapeCue = keyof typeof SFX;

export const SPLIT_CLUE_ESCAPE_SUITE: SuiteConfig = {
  bpm: 104,
  tracks: [
    { voice: "musicbox", div: 2, pattern: "D5 . F5 . A5 . . . | G5 . F5 . E5 . . . | D5 . F5 . A5 . C6 . | A5 . . . - . . .", gain: 0.24 },
    { voice: "vibes", div: 4, pattern: "D4 . . . | C4 . . . | A3 . . . | A3 . . .", gain: 0.22 },
    { voice: "synthBass", div: 2, pattern: "D2 . D2 . D2 . D2 . | C2 . C2 . C2 . C2 . | A#1 . A#1 . A#1 . A#1 . | A1 . A1 . A1 . A1 .", gain: 0.36 },
    { voice: "tick", div: 2, pattern: "x . x . x . x .", gain: 0.16 },
    { voice: "softKick", div: 2, pattern: "x . . . . . . .", gain: 0.3 },
    { voice: "strings", div: 4, pattern: "D5 F5 D5 F5 | E5 G5 E5 G5 | D5 F5 D5 F5 | C#5 E5 C#5 E5", gain: 0.14, level: 1 },
    { voice: "kick", div: 4, pattern: "X . x . X . x .", gain: 0.3, level: 1 },
  ],
  sfx: SFX,
};

export const getSplitClueEscapeSound = defineSuite(SPLIT_CLUE_ESCAPE_SUITE);

/** BGM intensity: 1 under two minutes left. */
export function escapeIntensity(remainingMs: number, over: boolean): number {
  return !over && remainingMs < 120_000 ? 1 : 0;
}

/** Sounds for one engine step — every client hears the same. */
export function escapeSoundCues(prev: EscapeState, next: EscapeState): EscapeCue[] {
  if (prev === next) return [];
  const cues: EscapeCue[] = [];
  for (const e of next.log.filter((x) => x.seq > prev.seq)) {
    if (e.kind === "solve") cues.push("unlock");
    else if (e.kind === "wrong") cues.push("wrong");
    else if (e.kind === "hint") cues.push("hint");
    else if (e.kind === "fragment") cues.push("fragment");
    else if (e.kind === "escape") cues.push("escape");
    else if (e.kind === "timeUp") cues.push("timeUp");
  }
  if (next.phase === "playing" && next.stage !== prev.stage) cues.push("stage");
  return [...new Set(cues)];
}
