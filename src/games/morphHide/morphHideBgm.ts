import { defineSuite, fx, type SuiteConfig } from "@/lib/audio/proceduralSuite";

/**
 * 변신 숨바꼭질 "Sneaky Props" BGM — a tiptoeing cartoon-caper at 112 BPM in
 * E minor: staccato pizzicato, a woodblock tick and a glockenspiel tune while
 * hiders pick and hide (intensity 0). The hunt (1) swaps the tune for a
 * kick/snare/hat drive and a pumping synth bass; the last 30 seconds of a
 * hunt (2) add string stabs and open hats. Procedural, no audio files; the
 * game's own sound.ts keeps every SFX and voice line.
 */
export const MORPH_HIDE_BGM: SuiteConfig = {
  bpm: 112,
  tracks: [
    { voice: "pizz", div: 2, pattern: "E3 . G3 . B3 . G3 . | E3 . G3 . C4 . B3 . | A2 . C3 . E3 . C3 . | B2 . D#3 . F#3 . B3 .", gain: 0.6 },
    { voice: "upright", div: 4, pattern: "E2 . B1 . | E2 . B1 . | A1 . E2 . | B1 . F#1 .", gain: 0.6, maxLevel: 1 },
    { voice: "woodblock", div: 2, pattern: "x . . x . . x .", gain: 0.45 },
    { voice: "glock", div: 2, pattern: "B4 . . . G4 . . . | C5 . B4 . . . . . | A4 . . . E4 . . . | F#4 . D#4 . B3 . . .", gain: 0.35, maxLevel: 1 },
    { voice: "kick", div: 4, pattern: "X . x .", gain: 0.55, level: 1 },
    { voice: "snare", div: 4, pattern: ". x . x", gain: 0.45, level: 1 },
    { voice: "hat", div: 2, pattern: "x x x x x x x x", gain: 0.45, level: 1 },
    { voice: "synthBass", div: 2, pattern: "E2 E2 . E2 E2 . G2 . | C2 C2 . C2 C2 . B1 . | A1 A1 . A1 A1 . C2 . | B1 B1 . B1 F#1 . B1 .", gain: 0.5, level: 1 },
    { voice: "strings", div: 4, pattern: "E4+G4+B4 . E4+G4+B4 . | C4+E4+G4 . C4+E4+G4 . | A3+C4+E4 . A3+C4+E4 . | B3+D#4+F#4 . B3+D#4+F#4 .", gain: 0.3, level: 2 },
    { voice: "openHat", div: 2, pattern: ". x . x . x . x", gain: 0.6, level: 2 },
  ],
  sfx: { preview: fx.arp("pizz", ["E4", "G4", "B4"], 0.1, 0.3) },
};
export const getMorphHideBgm = defineSuite(MORPH_HIDE_BGM);
