import { defineSuite, fx, type SuiteConfig } from "@/lib/audio/proceduralSuite";

/**
 * 라이어 게임 "Who's Lying" BGM — a hushed noir-lounge groove at 92 BPM in
 * D minor: walking upright bass, brushed snare and a sly vibraphone motif
 * while everyone describes and discusses. Intensity 1 (voting) adds a pad
 * and a ticking clock; intensity 2 (the accused liar guessing the word) adds
 * a timpani heartbeat and a nervous pizzicato ostinato. Procedural, no audio
 * files. Phase SFX stay in the shared soundEngine.
 */
export const LIAR_GAME_BGM: SuiteConfig = {
  bpm: 92,
  swing: 0.2,
  tracks: [
    { voice: "upright", div: 2, pattern: "D2 . A2 . F2 . A2 . | Bb1 . F2 . D2 . F2 . | G1 . D2 . Bb1 . D2 . | A1 . E2 . C#2 . E2 .", gain: 0.75 },
    { voice: "brush", div: 2, pattern: ". x . x . x . x", gain: 0.6 },
    { voice: "vibes", div: 2, pattern: "D4 - F4 . A4 - . . | G4 - . F4 E4 - . . | D4 - F4 . Bb4 - A4 . | E4 - - - . . . .", gain: 0.5, maxLevel: 2 },
    { voice: "pad", div: 16, pattern: "D3+F3+A3 Bb2+D3+F3 G2+Bb2+D3 A2+C#3+E3", gain: 0.35, level: 1 },
    { voice: "tick", div: 2, pattern: "x x x x x x x x", gain: 0.35, level: 1 },
    { voice: "timpani", div: 4, pattern: "D2 . . . | . . . . | D2 . . . | A1 . . .", gain: 0.5, level: 2 },
    { voice: "pizz", pattern: "D5 . A4 . D5 . A4 . D5 . A4 . C#5 . A4 .", gain: 0.3, level: 2 },
  ],
  sfx: { preview: fx.chord("vibes", ["D4", "F4", "A4"], 0.7) },
};
export const getLiarGameBgm = defineSuite(LIAR_GAME_BGM);
