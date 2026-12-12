import { defineSuite, fx, type SuiteConfig } from "@/lib/audio/proceduralSuite";

/**
 * 한 발의 묘수 "High Noon Standoff" BGM — a slow desert-standoff loop at
 * 84 BPM in A minor: arpeggiated guitar over Am–G–F–E, a lonely whistled
 * melody across eight bars, upright bass, brush and tom, and a bell toll
 * every four bars. Sparse enough to keep the one-bullet tension. Procedural,
 * no audio files; the game's own audio.ts keeps every SFX.
 */
export const ONE_SHOT_BGM: SuiteConfig = {
  bpm: 84,
  tracks: [
    { voice: "guitar", div: 2, pattern: "A2 . E3 A3 C4 . A3 E3 | G2 . D3 G3 B3 . G3 D3 | F2 . C3 F3 A3 . F3 C3 | E2 . B2 E3 G#3 . E3 B2", gain: 0.45 },
    { voice: "whistle", div: 2, pattern: "E5 - - - A5 - - - | G5 - E5 - D5 - - - | C5 - D5 - E5 - - - | B4 - - - - - . . | E5 - - - A5 - - - | B5 - G5 - E5 - - - | F5 - E5 - D5 - C5 - | B4 - - - - - - .", gain: 0.32 },
    { voice: "upright", div: 4, pattern: "A1 . E2 . | G1 . D2 . | F1 . C2 . | E1 . B1 .", gain: 0.6 },
    { voice: "tom", div: 2, pattern: "x . . x . . x .", gain: 0.3 },
    { voice: "brush", div: 2, pattern: ". x . x . x . x", gain: 0.4 },
    { voice: "bell", div: 16, pattern: "A4 . . .", gain: 0.2 },
  ],
  sfx: { preview: fx.chord("guitar", ["A3", "C4", "E4"], 0.8) },
};
export const getOneShotBgm = defineSuite(ONE_SHOT_BGM);
