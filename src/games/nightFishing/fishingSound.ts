import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { WOLCHEOK_MM } from "./data";
import type { FishingState } from "./engine";

/**
 * 밤낚시 대물 대회 "Lantern on the Water" suite (rulebook §9) — a slow night
 * in A minor at 72 BPM: kalimba over a soft pad, crickets and a far-off frog.
 * At dawn (intensity 1) hand drums and strings pull it tight. Every "bite"
 * cue also shows on the float, so nothing is told by sound alone.
 */

const SFX = {
  /** The tip of the rod cutting the air, then the reel running out. */
  cast: (power: number) => [fx.whoosh(700, 2600, 0.26, 0.2 + power * 0.08), ...[0, 1, 2, 3, 4, 5].map((i) => fx.click(2600 - i * 160, 0.05, 0.2 + i * 0.07))],
  plop: [{ wave: "sine", freq: 640, to: 1500, glide: 0.08, dur: 0.12, peak: 0.16, attack: 0.002 }, { wave: "noise", dur: 0.16, peak: 0.09, filter: { type: "bandpass", freq: 1500, q: 0.8 } }],
  /** 예신: a tiny tap on the line. */
  nibble: [{ wave: "sine", freq: 980, to: 760, glide: 0.05, dur: 0.07, peak: 0.1, attack: 0.002 }, fx.click(1800, 0.04)],
  /** The real take: a small bell on the rod. */
  take: [{ inst: "glock", note: "E6", dur: 0.25, gain: 0.55 }, { inst: "glock", note: "A6", at: 0.09, dur: 0.35, gain: 0.55 }, { wave: "noise", dur: 0.18, peak: 0.08, filter: { type: "bandpass", freq: 1300, q: 0.8 } }],
  hook: [fx.whoosh(500, 2400, 0.16, 0.24), fx.thud(170, 0.14, 0.26), { wave: "triangle", freq: 760, to: 480, glide: 0.06, dur: 0.12, peak: 0.16, attack: 0.002 }, ...fx.arp("pizz", ["A4", "E5"], 0.06, 0.3, 0.7)],
  perfect: [fx.whoosh(500, 3000, 0.16, 0.26), fx.thud(150, 0.16, 0.3), ...fx.arp("glock", ["A5", "E6", "A6"], 0.05, 0.45, 0.75)],
  early: [fx.whoosh(900, 500, 0.2, 0.14), { inst: "pizz", note: "F4", at: 0.1, dur: 0.3, gain: 0.7 }, { inst: "pizz", note: "D4", at: 0.24, dur: 0.4, gain: 0.6 }],
  blank: [fx.whoosh(800, 1600, 0.2, 0.13)],
  /** One turn of the handle; arg = tension 0..1. */
  reel: (k: number) => [fx.click(1500 + k * 1300, 0.07 + k * 0.05), { wave: "square", freq: 210 + k * 190, dur: 0.03, peak: 0.02, filter: { type: "lowpass", freq: 1500 } }],
  /** Line screaming off the reel. */
  drag: [{ wave: "sawtooth", freq: 1250, to: 1500, glide: 0.09, dur: 0.1, peak: 0.045, attack: 0.004, filter: { type: "bandpass", freq: 2100, q: 1.4 } }],
  creak: [{ wave: "sawtooth", freq: 520, to: 690, glide: 0.12, dur: 0.16, peak: 0.08, attack: 0.01, filter: { type: "bandpass", freq: 1100, q: 3 } }],
  jump: [{ wave: "noise", dur: 0.42, peak: 0.24, attack: 0.004, filter: { type: "bandpass", freq: 1500, to: 600, q: 0.6 } }, { wave: "sine", freq: 420, to: 950, glide: 0.12, dur: 0.18, peak: 0.12 }],
  dash: [fx.buzz(420, 260, 0.2, 0.16), { inst: "taiko", note: 1, dur: 0.4, gain: 0.8 }, { inst: "brass", note: "E4", at: 0.05, dur: 0.3, gain: 0.7 }],
  snap: [{ wave: "triangle", freq: 2300, to: 300, glide: 0.16, dur: 0.22, peak: 0.26, attack: 0.001 }, fx.click(3000, 0.2), { inst: "pizz", note: "C4", at: 0.24, dur: 0.4, gain: 0.7 }, { inst: "pizz", note: "A3", at: 0.42, dur: 0.6, gain: 0.7 }],
  slip: [{ wave: "triangle", freq: 900, to: 420, glide: 0.3, dur: 0.34, peak: 0.16 }, { inst: "pizz", note: "E4", at: 0.2, dur: 0.4, gain: 0.6 }],
  /** arg = points. */
  land: (pts: number) => [
    { wave: "noise", dur: 0.4, peak: 0.18, filter: { type: "bandpass", freq: 1200, to: 500, q: 0.6 } },
    ...fx.arp("glock", pts >= 800 ? ["A4", "C5", "E5", "A5", "C6", "E6"] : pts >= 450 ? ["A4", "C5", "E5", "A5"] : ["E5", "A5"], 0.07, 0.5, 0.8),
    ...(pts >= 450 ? fx.chord("brass", ["A3", "E4", "A4"], 0.7, 0.4, 0.3) : []),
  ],
  wolcheok: [{ inst: "gong", note: 1, dur: 1.6, gain: 0.7 }, ...fx.arp("glock", ["E5", "A5", "C6", "E6", "A6"], 0.08, 0.7, 0.9), ...fx.chord("brass", ["A3", "C4", "E4", "A4"], 1, 0.45, 0.3)],
  boot: [fx.thud(180, 0.2, 0.24), fx.buzz(300, 190, 0.3, 0.14, 0.12), { inst: "pizz", note: "Eb4", at: 0.3, dur: 0.4, gain: 0.7 }],
  others: [{ inst: "marimba", note: "A5", dur: 0.2, gain: 0.35 }, { inst: "marimba", note: "E5", at: 0.1, dur: 0.25, gain: 0.3 }],
  flash: [fx.click(2400, 0.16), { wave: "sine", freq: 2600, to: 3200, glide: 0.1, dur: 0.3, peak: 0.07 }, fx.buzz(520, 360, 0.24, 0.1, 0.05)],
  school: [0, 1, 2, 3].map((i) => ({ wave: "sine" as const, freq: 620 + i * 170, to: 1100 + i * 190, glide: 0.07, at: i * 0.09, dur: 0.09, peak: 0.07, attack: 0.003 })),
  lordIn: [{ inst: "gong", note: 1, dur: 2.4, gain: 0.9 }, { inst: "strings", note: "A3", dur: 1.8, gain: 1 }, { inst: "strings", note: "Bb3", at: 0.5, dur: 1.4, gain: 0.9 }, { inst: "brass", note: "E4", at: 0.9, dur: 0.9, gain: 0.7 }],
  lord: [{ inst: "gong", note: 1, dur: 2, gain: 0.9 }, ...fx.arp("glock", ["A4", "C5", "E5", "A5", "C6", "E6", "A6"], 0.08, 0.9, 0.9), ...fx.chord("brass", ["A3", "C#4", "E4", "A4"], 1.6, 0.6, 0.5)],
  dawn: [{ inst: "bell", note: "A4", dur: 1.6, gain: 0.7 }, { inst: "bell", note: "E5", at: 0.35, dur: 1.6, gain: 0.6 }],
  tick: [{ inst: "woodblock", note: 1, dur: 0.1, gain: 0.8 }],
  start: [...fx.arp("kalimba", ["A4", "C5", "E5", "A5"], 0.1, 0.6, 0.9), { inst: "bell", note: "A5", at: 0.45, dur: 1.2, gain: 0.45 }],
  over: [{ inst: "gong", note: 1, dur: 2.4, gain: 0.8 }, { inst: "bell", note: "A4", at: 0.2, dur: 1.8, gain: 0.6 }],
  reveal: [{ inst: "taiko", note: 1, dur: 0.4, gain: 0.7 }, { inst: "glock", note: "A5", at: 0.05, dur: 0.4, gain: 0.5 }],
  victory: [...fx.arp("glock", ["A4", "C#5", "E5", "A5", "C#6", "E6"], 0.08, 0.6, 0.8), ...fx.chord("brass", ["A3", "C#4", "E4", "A4"], 1.6, 0.6, 0.45), { inst: "bell", note: "A5", at: 0.7, dur: 1.6, gain: 0.4 }],
  ui: [fx.click(2200, 0.06)],
} satisfies Record<string, SfxRecipe>;

export const FISHING_SUITE: SuiteConfig = {
  bpm: 72,
  swing: 0.12,
  instruments: {
    // two short chirps; a frog's low croak with a knock a phone can play
    cricket: [
      { wave: "sine", freq: 4300, dur: 0.05, peak: 0.022, attack: 0.008, tremolo: 60 },
      { wave: "sine", freq: 4380, at: 0.08, dur: 0.06, peak: 0.022, attack: 0.008, tremolo: 60 },
    ],
    frog: [{ wave: "sawtooth", freq: 230, to: 180, glide: 0.14, dur: 0.2, peak: 0.05, attack: 0.02, tremolo: 34, filter: { type: "bandpass", freq: 620, q: 2 } }],
  },
  tracks: [
    { voice: "pad", div: 16, pattern: "A3+C4+E4 | A3+C4+E4 | F3+A3+C4 | F3+A3+C4 | C4+E4+G4 | C4+E4+G4 | E3+G3+B3 | E3+G#3+B3", gain: 0.5 },
    { voice: "upright", div: 2, pattern: "A2 . . . E2 . . . | A2 . . . . . C3 . | F2 . . . C3 . . . | F2 . . . . . G2 . | C3 . . . G2 . . . | C3 . . . . . D3 . | E2 . . . B2 . . . | E2 . . . . . G#2 .", gain: 0.32 },
    { voice: "kalimba", div: 2, pattern: "A4 . E5 . C5 . . . | . . B4 . C5 . E5 . | F4 . C5 . A4 . . . | . . G4 . A4 . C5 . | G4 . E5 . C5 . . . | . . D5 . E5 . G5 . | E5 . . . B4 . . . | G#4 . B4 . E5 . . .", gain: 0.34 },
    { voice: "cricket", div: 2, pattern: "x . . x . . x . | . . x . . x . .", gain: 0.9 },
    { voice: "frog", div: 4, pattern: ". . . . | . . x . | . . . . | . . . . | . . . . | x . x . | . . . . | . . . .", gain: 0.8 },
    { voice: "strings", div: 2, pattern: "A4 - - - C5 - - - | E5 - - - D5 - C5 - | C5 - - - A4 - - - | F4 - - - G4 - A4 - | G4 - - - E5 - - - | D5 - - - C5 - D5 - | B4 - - - E5 - - - | G#4 - - - B4 - - -", gain: 0.42, level: 1 },
    { voice: "doum", div: 2, pattern: "x . . x . . x . | x . . x . x . .", gain: 0.34, level: 1 },
    { voice: "shaker", div: 2, pattern: ". x x . x x . x", gain: 0.3, level: 1 },
  ],
  sfx: SFX,
};

export const getFishingSound = defineSuite(FISHING_SUITE);

/** Cues from what the engine wrote down (my own hands play theirs straight away). */
export function fishingCues(viewer: number) {
  return (prev: FishingState, next: FishingState) => {
    const cues: { name: string; arg?: number }[] = [];
    if (prev.seed !== next.seed) return cues;
    for (const e of next.log) {
      if (e.id < prev.nextLog) continue;
      if (e.kind === "land") {
        if (e.species === "lord") cues.push({ name: "lord" });
        else if (e.seat !== viewer) cues.push({ name: "others" });
        else if (e.species === "boot") cues.push({ name: "boot" });
        else if (e.species === "crucian" && (e.mm ?? 0) >= WOLCHEOK_MM) cues.push({ name: "wolcheok" });
        else cues.push({ name: "land", arg: e.mm ?? 0 });
      } else if (e.kind === "flash") cues.push({ name: "flash" });
      else if (e.kind === "lordBack") cues.push({ name: "lordIn" });
    }
    return cues;
  };
}
