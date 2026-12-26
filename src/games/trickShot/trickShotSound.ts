import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { SoundCue } from "@/lib/audio/useProceduralSuite";
import { tierOf, type ShotState } from "./engine";

/**
 * 트릭샷 쇼 "Showtime Shootout" (rulebook §9) — an original surf-western
 * loop at 138 BPM: twangy guitar riff, galloping bass, snare on 2 and 4,
 * hat; intensity 1 (last seconds / slow-mo finale) adds brass stabs and a
 * tremolo mandolin. Plus a full gun-range SFX kit — every sound the stage
 * sim asks for by name in its FxEvents; the gunshots themselves are a real
 * recording (see `samples`).
 */

const PISTOL = "/games/trick-shot/sfx/pistol.mp3";

const noise = (dur: number, peak: number, from: number, to: number, at = 0, type: BiquadFilterType = "lowpass") => ({ wave: "noise" as const, at, dur, peak, attack: 0.002, filter: { type, freq: from, to } });

const SFX = {
  /* guns */
  shot: [noise(0.22, 0.5, 6000, 500), { wave: "triangle", freq: 180, to: 60, glide: 0.12, dur: 0.16, peak: 0.45, attack: 0.001 }, fx.click(3200, 0.12, 0.05)],
  shotHeavy: [...fx.crack(0, 0.5), noise(0.35, 0.25, 2500, 300, 0.04)],
  dry: [fx.click(2400, 0.25), fx.click(1800, 0.18, 0.06)],
  enemyShot: [...fx.crack(0, 0.6), noise(0.5, 0.25, 1800, 200, 0.02), fx.buzz(300, 120, 0.3, 0.1, 0.05)],
  /* hits */
  hit: [fx.thud(160, 0.18, 0.5), fx.pop(500, 260, 0.2)],
  headshot: [fx.thud(120, 0.22, 0.55), { inst: "bell", note: "E6", at: 0.03, gain: 0.55 }, { inst: "bell", note: "B6", at: 0.1, gain: 0.4 }, ...fx.coin(0.06, 3200, 0.1)],
  ting: [{ wave: "sine", freq: 2600, to: 2400, glide: 0.4, dur: 0.45, peak: 0.16, attack: 0.001 }, { wave: "sine", freq: 3900, dur: 0.25, peak: 0.08, attack: 0.001 }, noise(0.05, 0.15, 8000, 3000, 0, "highpass")],
  thunk: [fx.thud(220, 0.12, 0.35), noise(0.08, 0.18, 1800, 600)],
  snap: [noise(0.08, 0.4, 5000, 1200, 0, "highpass"), fx.pop(900, 300, 0.25, 0.02), fx.whoosh(1200, 400, 0.3, 0.06, 0.05)],
  apple: [noise(0.18, 0.3, 3000, 600), fx.pop(300, 700, 0.25), { inst: "marimba", note: "G5", at: 0.05, gain: 0.5 }],
  gold: [noise(0.15, 0.25, 3000, 600), ...fx.arp("glock", ["C6", "E6", "G6", "C7"], 0.05, 0.4, 0.7), ...fx.coin(0.1, 2800, 0.12)],
  splat: [noise(0.2, 0.35, 2200, 400), fx.pop(250, 120, 0.25)],
  can: [{ wave: "triangle", freq: 1400, to: 900, glide: 0.08, dur: 0.18, peak: 0.25, attack: 0.001 }, { wave: "square", freq: 2300, dur: 0.06, peak: 0.05, attack: 0.001 }, fx.thud(260, 0.1, 0.25)],
  clank: [{ wave: "triangle", freq: 900, to: 500, glide: 0.1, dur: 0.22, peak: 0.25, attack: 0.001 }, noise(0.1, 0.2, 3000, 800)],
  zap: [{ wave: "sawtooth", freq: 1600, to: 300, glide: 0.18, dur: 0.22, peak: 0.12, attack: 0.002, filter: { type: "lowpass", freq: 4000 } }, fx.thud(140, 0.15, 0.4)],
  boom: [noise(0.9, 0.6, 1500, 80), fx.thud(70, 0.7, 0.7), fx.thud(45, 0.9, 0.5, 0.05)],
  ufoBoom: [noise(1.2, 0.6, 2000, 60), fx.thud(60, 0.9, 0.7), { wave: "sawtooth", freq: 900, to: 80, glide: 0.8, dur: 0.9, peak: 0.12, attack: 0.002, filter: { type: "lowpass", freq: 2500 } }],
  /* story */
  saved: [...fx.arp("pluck", ["C5", "E5", "G5", "C6"], 0.06, 0.4, 0.75), ...fx.coin(0.24, 2600, 0.1)],
  chomp: [noise(0.4, 0.3, 1400, 200), fx.thud(110, 0.25, 0.5, 0.05), fx.thud(110, 0.2, 0.45, 0.22)],
  oops: [fx.buzz(280, 140, 0.3, 0.12), fx.pop(700, 1100, 0.18, 0.02)],
  toss: [fx.whoosh(500, 1400, 0.22, 0.08)],
  fuse: [{ wave: "noise", dur: 0.5, peak: 0.08, attack: 0.02, tremolo: 30, filter: { type: "highpass", freq: 5000 } }],
  gasp: [{ wave: "triangle", freq: 600, to: 950, glide: 0.15, dur: 0.2, peak: 0.12, attack: 0.01 }],
  shutter: [fx.click(700, 0.18), fx.thud(260, 0.08, 0.2, 0.02)],
  moo: [{ wave: "sawtooth", freq: 190, to: 150, glide: 0.6, dur: 0.75, peak: 0.12, attack: 0.05, vibrato: { rate: 6, depth: 0.03 }, filter: { type: "lowpass", freq: 900 } }],
  ufoAway: [{ wave: "sine", freq: 300, to: 1800, glide: 0.8, dur: 0.9, peak: 0.16, attack: 0.02, vibrato: { rate: 14, depth: 0.05 } }],
  clear: [...fx.arp("brass", ["C5", "E5", "G5", "C6"], 0.08, 0.5, 0.65), { inst: "snare", note: 1, at: 0.3, gain: 0.6 }],
  perfect: [...fx.arp("brass", ["C5", "E5", "G5", "C6", "E6", "G6"], 0.07, 0.6, 0.7), ...fx.coin(0.4, 3200, 0.12), ...fx.coin(0.55, 2600, 0.1)],
  fail: [{ inst: "guitar", note: "E4", gain: 0.6 }, { inst: "guitar", note: "D#4", at: 0.22, gain: 0.6 }, { inst: "guitar", note: "D4", at: 0.44, gain: 0.6 }, { inst: "guitar", note: "C#4", at: 0.66, dur: 0.9, gain: 0.6 }],
  /* room */
  card: [fx.whoosh(400, 1800, 0.3, 0.08), { inst: "snare", note: 1, at: 0.2, gain: 0.5 }],
  count: [{ inst: "woodblock", note: 1, gain: 0.8 }],
  go: [...fx.crack(0, 0.35), ...fx.chord("brass", ["C5", "G5"], 0.4, 0.5, 0.02)],
  locked: [{ inst: "rim", note: 1, gain: 0.35 }],
  reveal: [...Array.from({ length: 6 }, (_, i) => ({ inst: "snare", note: 1, at: i * 0.06, gain: 0.25 + i * 0.08 })), fx.crack(0.4, 0.3)[0]],
  great: [...fx.arp("pluck", ["E5", "G#5", "B5"], 0.07, 0.4, 0.6)],
  good: [...fx.arp("pluck", ["C5", "E5"], 0.08, 0.4, 0.5)],
  meh: [{ inst: "guitar", note: "A3", gain: 0.5 }],
  miss: [fx.buzz(240, 120, 0.35, 0.08)],
  tick: [{ inst: "woodblock", note: 1, gain: 0.5 }],
  victory: [...fx.arp("brass", ["C4", "E4", "G4", "C5", "E5"], 0.11, 0.8, 0.7), ...fx.chord("strings", ["C3", "G3", "E4"], 2, 0.5, 0.5), ...fx.coin(0.6, 3000, 0.1)],
} satisfies Record<string, SfxRecipe>;

export const TRICK_SHOT_SUITE: SuiteConfig = {
  bpm: 138,
  bgmLevel: 0.48,
  tracks: [
    { voice: "guitar", div: 2, pattern: "E3 . E3 G3 . E3 A3 . | E3 . E3 G3 . B3 A3 G3 | D3 . D3 F#3 . D3 G3 . | B2 . B2 D3 . F#3 E3 . ", gain: 0.1 },
    { voice: "bass", div: 2, pattern: "E2 . . E2 B1 . . . | E2 . . E2 B1 . . . | D2 . . D2 A1 . . . | B1 . . B1 F#1 . . . ", gain: 0.17 },
    { voice: "kick", div: 4, pattern: "x . . x x . . . ", gain: 0.22 },
    { voice: "snare", div: 4, pattern: ". . x . . . x . ", gain: 0.13 },
    { voice: "hat", div: 2, pattern: "x x x x x x x x ", gain: 0.05 },
    { voice: "stab", div: 4, pattern: "E4+G4+B4 . . . . . . . | . . . . E4+G4+B4 . . . ", gain: 0.06, level: 1 },
    { voice: "mandolin", div: 8, pattern: "B4 - G4 - | A4 - F#4 - ", gain: 0.05, level: 1 },
  ],
  sfx: SFX,
  // a real recorded pistol (BigSoundBank #0438, CC0) — the recipes above stay as the fallback
  samples: {
    shot: { src: PISTOL, gain: 0.9, jitter: 0.05, with: [fx.click(3200, 0.08, 0.04)] },
    shotHeavy: { src: PISTOL, gain: 1, rate: 0.82, jitter: 0.04 },
    enemyShot: { src: PISTOL, gain: 0.75, rate: 0.9, jitter: 0.06, lowpass: 2600 },
    go: { src: PISTOL, gain: 0.7, rate: 1.05, with: fx.chord("brass", ["C5", "G5"], 0.4, 0.5, 0.05) },
  },
};

export const getTrickShotSound = defineSuite(TRICK_SHOT_SUITE);

export function trickShotCues(viewer: number) {
  return (prev: ShotState, next: ShotState): SoundCue[] => {
    const cues: SoundCue[] = [];
    if (next.last && next.last !== prev.last) {
      cues.push("reveal");
      const r = next.last;
      if (viewer >= 0 && viewer < next.playerCount && r.moves[viewer]) {
        const tier = tierOf(r.points[viewer]);
        cues.push(tier === "perfect" ? "perfect" : tier);
      }
    } else if (next.phase !== prev.phase) {
      if (next.phase === "ready") cues.push("card");
      else if (next.phase === "make") cues.push("go");
    } else if (next.step === prev.step) {
      const was = prev.commits.filter((c) => c !== null).length;
      const now = next.commits.filter((c) => c !== null).length;
      if (now > was) cues.push("locked");
    }
    if (prev.phase !== "ended" && next.phase === "ended") cues.push("victory");
    return cues;
  };
}
