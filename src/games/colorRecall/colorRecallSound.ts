import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { SoundCue } from "@/lib/audio/useProceduralSuite";
import { tierOf } from "./color";
import type { ColorState } from "./engine";

/**
 * 그 색 그대로 "Paint Water" (rulebook §9) — an original calm lo-fi loop at
 * 86 BPM: electric-piano chords, a kalimba line, soft kick + rim, and a
 * shaker. While the target is on screen in 🧠 memory mode, and in the last
 * 5 seconds of making (intensity 1), a ticking music-box and held pad join.
 */

const SFX = {
  /** Slider moved (throttled by the board). */
  slide: [{ inst: "kalimba", note: "E6", gain: 0.12 }],
  /** Round card. */
  card: [fx.whoosh(500, 1600, 0.25, 0.08), { inst: "glock", note: "E6", at: 0.18, gain: 0.5 }],
  /** Target shown (🧠 memory). */
  show: [...fx.chord("vibes", ["C5", "E5", "G5"], 0.6, 0.4)],
  /** Target hidden — start making. */
  hide: [fx.whoosh(1600, 400, 0.3, 0.07), { inst: "kalimba", note: "C5", at: 0.2, gain: 0.5 }],
  /** My colour is locked in. */
  commit: [{ inst: "woodblock", note: 1, gain: 0.7 }, ...fx.arp("kalimba", ["C5", "G5", "C6"], 0.06, 0.3, 0.6)],
  /** Someone else locked in. */
  locked: [{ inst: "rim", note: 1, gain: 0.35 }],
  /** Reveal sweep. */
  reveal: [...Array.from({ length: 8 }, (_, i) => ({ inst: "glock", note: ["C5", "D5", "E5", "G5", "A5", "C6", "D6", "E6"][i], at: i * 0.05, gain: 0.25 + i * 0.03 }))],
  perfect: [...fx.arp("vibes", ["C5", "E5", "G5", "B5", "D6", "G6"], 0.07, 0.6, 0.85), ...fx.coin(0.4, 3200, 0.1)],
  great: [...fx.arp("vibes", ["C5", "E5", "G5", "C6"], 0.07, 0.5, 0.75)],
  good: [...fx.arp("marimba", ["C5", "E5", "G5"], 0.07, 0.4, 0.6)],
  close: [{ inst: "marimba", note: "G4", gain: 0.5 }, { inst: "marimba", note: "E4", at: 0.15, gain: 0.45 }],
  miss: [fx.buzz(260, 140, 0.4, 0.08), { inst: "marimba", note: "C4", at: 0.1, gain: 0.5 }, { inst: "marimba", note: "B3", at: 0.25, gain: 0.5 }],
  tick: [{ inst: "woodblock", note: 1, gain: 0.55 }],
  /** Last 3 seconds — a sharper tick. */
  tock: [{ inst: "woodblock", note: 1, gain: 0.8 }, fx.click(2400, 0.12, 0.01)],
  /** 🎨 Brush dipped into a paint pot. */
  dip: [fx.whoosh(900, 300, 0.12, 0.06), fx.thud(260, 0.12, 0.18, 0.05), { inst: "marimba", note: "G5", at: 0.06, gain: 0.25 }],
  /** 🎨 A drop dabbed onto the palette. */
  dab: [fx.thud(200, 0.14, 0.3), fx.pop(520, 260, 0.14, 0.01), fx.whoosh(2400, 1200, 0.08, 0.04, 0.02)],
  /** 🎨 Palette knife scraping round (throttled while stirring). */
  stir: [fx.whoosh(500, 1100, 0.2, 0.05)],
  /** 🎨 A drop has fully melted into the mix. */
  mixed: [...fx.arp("kalimba", ["E5", "G5", "C6"], 0.05, 0.3, 0.45)],
  /** ↩️ Undo. */
  undo: [fx.whoosh(1400, 500, 0.14, 0.07), { inst: "kalimba", note: "G4", at: 0.05, gain: 0.35 }],
  /** 🗑️ Palette wiped / a drop scooped out. */
  wipe: [fx.whoosh(900, 200, 0.3, 0.1), fx.thud(120, 0.2, 0.25, 0.08)],
  /** Not allowed (no paint on the brush, pot full). */
  nope: [fx.buzz(240, 180, 0.12, 0.06)],
  victory: [...fx.arp("brass", ["C4", "E4", "G4", "C5"], 0.12, 0.8, 0.7), ...fx.chord("strings", ["C3", "G3", "E4"], 2, 0.5, 0.5), ...fx.coin(0.6, 3000, 0.1)],
} satisfies Record<string, SfxRecipe>;

export const COLOR_RECALL_SUITE: SuiteConfig = {
  bpm: 86,
  bgmLevel: 0.66,
  swing: 0.18,
  tracks: [
    { voice: "epiano", div: 16, pattern: "F3+A3+C4+E4 - | E3+G3+B3+D4 - | D3+F3+A3+C4 - | G3+B3+D4+F4 - ", gain: 0.07 },
    { voice: "kalimba", div: 4, pattern: "E5 . G5 . A5 . . C6 | B5 . G5 . E5 . . . | D5 . F5 . A5 . . C6 | B5 . A5 G5 . . . . ", gain: 0.1 },
    { voice: "bass", div: 4, pattern: "F2 . . . . . F2 . | E2 . . . . . E2 . | D2 . . . . . D2 . | G2 . . . . . G2 . ", gain: 0.16 },
    { voice: "kick", div: 4, pattern: "x . . . . . x . . . x . . . . . ", gain: 0.22 },
    { voice: "rim", div: 4, pattern: ". . . . x . . . . . . . x . . . ", gain: 0.12 },
    { voice: "shaker", div: 4, pattern: ". x . x . x . x ", gain: 0.05 },
    { voice: "musicbox", div: 2, pattern: "C6 . G5 . C6 . G5 . ", gain: 0.06, level: 1 },
    { voice: "pad", div: 16, pattern: "C4+G4 - ", gain: 0.05, level: 1 },
  ],
  sfx: SFX,
};

export const getColorRecallSound = defineSuite(COLOR_RECALL_SUITE);

export function colorRecallCues(viewer: number) {
  return (prev: ColorState, next: ColorState): SoundCue[] => {
    const cues: SoundCue[] = [];
    if (next.last && next.last !== prev.last) {
      cues.push("reveal");
      const r = next.last;
      if (viewer >= 0 && viewer < next.playerCount && r.moves[viewer]) cues.push(tierOf(r.points[viewer]));
    } else if (next.phase !== prev.phase) {
      if (next.phase === "ready") cues.push("card");
      else if (next.phase === "memorize") cues.push("show");
      else if (next.phase === "make" && prev.phase === "memorize") cues.push("hide");
      else if (next.phase === "make") cues.push("card");
    } else if (next.step === prev.step) {
      const was = prev.commits.filter((c) => c !== null).length;
      const now = next.commits.filter((c) => c !== null).length;
      if (now > was) cues.push("locked");
    }
    if (prev.phase !== "ended" && next.phase === "ended") cues.push("victory");
    return cues;
  };
}
