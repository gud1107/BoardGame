import { defineSuite, fx, type SuiteConfig } from "@/lib/audio/proceduralSuite";

/**
 * 묘수 도장 "Quiet Dojo" BGM — a calm, contemplative loop for puzzle
 * solving at 72 BPM in D minor pentatonic: a plucked koto figure, a breathy
 * shakuhachi line over eight bars, a soft pad and a distant temple bell once
 * per phrase. No drums, nothing that competes with thinking. Procedural, no
 * audio files; the game's own sound.ts keeps every SFX.
 */
export const MYOSU_DOJO_BGM: SuiteConfig = {
  bpm: 72,
  tracks: [
    { voice: "koto", div: 2, pattern: "D4 . A4 . D5 . C5 A4 | G4 . D4 . F4 . G4 . | A3 . D4 . F4 . A4 C5 | D5 . C5 . A4 . G4 .", gain: 0.45 },
    { voice: "shakuhachi", div: 4, pattern: "A4 - - - | G4 - F4 - | D4 - - - | . . . . | F4 - G4 - | A4 - C5 - | D5 - - C5 | A4 - - -", gain: 0.4 },
    { voice: "pad", div: 16, pattern: "D3+A3+F4 Bb2+F3+D4 F2+C3+A3 C3+G3+D4", gain: 0.28 },
    { voice: "bell", div: 16, pattern: "A5 . . . . . . .", gain: 0.2 },
  ],
  sfx: { preview: fx.arp("koto", ["D4", "F4", "A4", "D5"], 0.12, 0.6) },
};
export const getMyosuDojoBgm = defineSuite(MYOSU_DOJO_BGM);
