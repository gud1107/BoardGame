import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { ClawState } from "./engine";

/**
 * 인형뽑기 한판 "Coin Row Arcade" suite (rulebook §7) — a bouncy arcade
 * corner in C major at 126 BPM: chip lead over a plucky bass, claps and a
 * music-box answer. On the last coins (intensity 1) an arpeggio and open
 * hats push it along. The claw itself (motor, whirr, clunk, squeeze, slip,
 * plush thuds) is played by the replay as it happens.
 */

const SFX = {
  coin: [...fx.coin(0, 2100, 0.13), ...fx.coin(0.09, 2800, 0.1), { inst: "chip", note: "E5", at: 0.16, dur: 0.12, gain: 0.5 }],
  /** One notch of the trolley motor. */
  motor: [{ wave: "square", freq: 92, to: 98, glide: 0.05, dur: 0.07, peak: 0.028, attack: 0.01, filter: { type: "lowpass", freq: 620 } }, fx.click(1500, 0.018)],
  drop: [
    { wave: "sawtooth", freq: 520, to: 190, glide: 1.0, dur: 1.05, peak: 0.05, attack: 0.03, filter: { type: "lowpass", freq: 1300 } },
    fx.click(1900, 0.12),
    fx.thud(160, 0.12, 0.2),
  ],
  // thuds alone vanish on a phone speaker (nothing below ~400 Hz): each gets a mid knock and a cloth puff on top
  touch: [fx.thud(190, 0.12, 0.2), { wave: "triangle", freq: 720, to: 430, glide: 0.05, dur: 0.09, peak: 0.12, attack: 0.002 }, { wave: "noise", dur: 0.09, peak: 0.12, filter: { type: "bandpass", freq: 1100, q: 0.8 } }],
  grab: [fx.click(2500, 0.12), fx.click(2100, 0.12, 0.05), fx.click(1800, 0.12, 0.1), { wave: "noise", at: 0.05, dur: 0.12, peak: 0.05, attack: 0.02, filter: { type: "bandpass", freq: 1800, q: 1 } }, ...fx.arp("pizz", ["G4", "C5"], 0.08, 0.3, 0.6)],
  empty: [fx.click(2300, 0.1), fx.click(1700, 0.08, 0.06), { inst: "pizz", note: "D4", at: 0.1, dur: 0.3, gain: 0.6 }, { inst: "pizz", note: "Bb3", at: 0.24, dur: 0.4, gain: 0.6 }],
  lift: [{ wave: "sawtooth", freq: 190, to: 430, glide: 1.2, dur: 1.25, peak: 0.035, attack: 0.05, filter: { type: "lowpass", freq: 1200 } }],
  perfect: [fx.pop(500, 1300, 0.24), ...fx.arp("glock", ["E6", "B6", "E7"], 0.045, 0.4, 0.7), fx.thud(150, 0.15, 0.32)],
  good: [fx.pop(420, 850, 0.2), { inst: "glock", note: "B5", at: 0.03, dur: 0.3, gain: 0.5 }],
  fumble: [fx.buzz(330, 200, 0.22, 0.22), fx.click(1100, 0.16), fx.click(800, 0.14, 0.07)],
  /** The prongs let go in mid-air. */
  slip: [{ wave: "triangle", freq: 980, to: 210, glide: 0.42, dur: 0.46, peak: 0.2, attack: 0.005 }, fx.whoosh(1500, 400, 0.35, 0.12)],
  /** arg = landing speed — soft, stuffed. */
  land: (v: number) => {
    const k = Math.min(1, Math.max(0, v) / 16);
    return [
      fx.thud(120 + k * 25, 0.16, 0.08 + k * 0.2),
      { wave: "triangle", freq: 520 + k * 120, to: 300, glide: 0.06, dur: 0.1, peak: 0.03 + k * 0.13, attack: 0.003 },
      { wave: "noise", dur: 0.12, peak: 0.035 + k * 0.13, attack: 0.004, filter: { type: "bandpass", freq: 850, q: 0.7 } },
    ];
  },
  /** arg = stars. */
  catch: (n: number) => [
    fx.thud(130, 0.22, 0.32),
    ...fx.arp("glock", n >= 5 ? ["C5", "E5", "G5", "C6", "E6", "G6"] : ["C5", "E5", "G5", "C6"], 0.06, 0.45, 0.8),
    ...fx.chord("brass", ["C4", "E4", "G4"], 0.5, 0.4, 0.28),
    ...fx.coin(0.34, 2600, 0.1),
  ],
  gold: [...fx.arp("glock", ["G5", "C6", "E6", "G6", "C7"], 0.07, 0.7, 0.9), ...fx.chord("brass", ["C4", "E4", "G4", "C5"], 1.1, 0.5, 0.35), ...fx.coin(0.2), ...fx.coin(0.34, 2900), ...fx.coin(0.5, 3300)],
/** The signature moment: a falling "아—아—아…" an octave up, so a phone plays it too. */
  nearMiss: ["E5", "Eb5", "D5"].flatMap((note, i) => [
    { inst: "brass" as const, note, at: i * 0.22, dur: i === 2 ? 0.7 : 0.24, gain: 0.8 },
    { inst: "pizz" as const, note, at: i * 0.22, dur: 0.4, gain: 0.55 },
  ]),
  refill: [fx.whoosh(500, 1600, 0.4, 0.09), ...fx.arp("marimba", ["C5", "G4", "E5", "C5", "G5"], 0.09, 0.3, 0.6)],
  goldIn: [...fx.arp("musicbox", ["E5", "G5", "C6", "E6", "G6"], 0.09, 0.8, 0.9), { inst: "bell", note: "C6", at: 0.45, dur: 1.2, gain: 0.4 }],
  guess: [fx.pop(600, 1000, 0.13)],
  ticket: [fx.cardSlide(0, 0.1), { inst: "glock", note: "G5", at: 0.06, dur: 0.2, gain: 0.5 }, { inst: "glock", note: "C6", at: 0.13, dur: 0.3, gain: 0.5 }],
  strong: [fx.whoosh(300, 1900, 0.3, 0.2), { inst: "brass", note: "G4", at: 0.12, dur: 0.35, gain: 1 }, { inst: "brass", note: "D5", at: 0.2, dur: 0.35, gain: 1 }, { inst: "glock", note: "G6", at: 0.24, dur: 0.4, gain: 0.5 }],
  hurry: [{ inst: "woodblock", note: 1, dur: 0.1, gain: 0.8 }],
  turn: [{ inst: "chip", note: "G5", dur: 0.12, gain: 0.6 }, { inst: "chip", note: "C6", at: 0.1, dur: 0.25, gain: 0.6 }],
  pass: [{ inst: "pizz", note: "F4", dur: 0.3, gain: 0.6 }, { inst: "pizz", note: "D4", at: 0.13, dur: 0.4, gain: 0.5 }],
  victory: [
    ...fx.arp("chip", ["C5", "E5", "G5", "C6", "E6", "G6"], 0.07, 0.3, 0.6),
    ...fx.chord("brass", ["C4", "E4", "G4", "C5"], 1.6, 0.6, 0.42),
    ...fx.arp("glock", ["C6", "E6", "G6", "C7"], 0.08, 0.7, 0.8),
    ...fx.coin(0.6),
    ...fx.coin(0.75, 2900),
  ],
  ui: [fx.click(2200, 0.06)],
} satisfies Record<string, SfxRecipe>;

export const CLAW_SUITE: SuiteConfig = {
  bpm: 126,
  swing: 0.1,
  tracks: [
    { voice: "synthBass", div: 2, pattern: "C2 . C3 . G2 . C3 . | A1 . A2 . E2 . A2 . | F2 . F3 . C3 . F3 . | G2 . G3 . D3 . B2 .", gain: 0.3 },
    { voice: "softKick", div: 4, pattern: "x x x x", gain: 0.4 },
    { voice: "clap", div: 4, pattern: ". x . x", gain: 0.2 },
    { voice: "hat", div: 2, pattern: ". x . x . x . x", gain: 0.12 },
    { voice: "chip", div: 2, pattern: "E5 . G5 E5 . C5 . . | E5 . A5 E5 . C5 . . | F5 . A5 F5 . C5 . D5 | B4 . D5 . G5 - . . | E5 . G5 E5 . C5 . . | A5 . G5 E5 . C5 . . | F5 . E5 D5 . C5 . A4 | B4 . D5 . C5 - . .", gain: 0.1 },
    { voice: "musicbox", div: 4, pattern: ". . . . | . . . . | . . . . | . . . . | . G5 . E6 | . A5 . E6 | . A5 . C6 | . B5 . G5", gain: 0.24 },
    { voice: "pizz", div: 4, pattern: ". E4+G4 . E4+G4 | . C4+E4 . C4+E4 | . A3+C4 . A3+C4 | . B3+D4 . B3+D4", gain: 0.2 },
    { voice: "arp", pattern: "C5 E5 G5 E5 C5 E5 G5 E5 C5 E5 G5 E5 C5 E5 G5 E5 | A4 C5 E5 C5 A4 C5 E5 C5 A4 C5 E5 C5 A4 C5 E5 C5 | F4 A4 C5 A4 F4 A4 C5 A4 F4 A4 C5 A4 F4 A4 C5 A4 | G4 B4 D5 B4 G4 B4 D5 B4 G4 B4 D5 B4 G4 B4 D5 B4", gain: 0.07, level: 1 },
    { voice: "openHat", div: 4, pattern: ". x . x", gain: 0.07, level: 1 },
  ],
  sfx: SFX,
};

export const getClawSound = defineSuite(CLAW_SUITE);

/** State-diff cues (the claw's own sounds come from the replay). */
export function clawCues(viewer: number) {
  return (prev: ClawState, next: ClawState) => {
    const cues: string[] = [];
    if (next.lastPass && next.lastPass !== prev.lastPass) cues.push("pass");
    if (viewer >= 0 && next.guesses[viewer] !== prev.guesses[viewer] && next.guesses[viewer]) cues.push("guess");
    return cues;
  };
}
