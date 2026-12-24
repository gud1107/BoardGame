import { defineSuite, fx, type Layer, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { Ev, GameState, Seat } from "./engine";

/**
 * 로봇청소기 대소동 "Dust Bunny Funk" suite — a bouncy 116 BPM house-chores funk:
 * slap synth bass, chip arpeggio, e-piano stabs, kick/clap/hat groove.
 * Intensity 1 (last round) adds a brass riff, open hats and a lead.
 *
 * SFX — every action has its own sound (the board plays them beat by beat
 * during the replay): motor drive 1/2/3, reverse beeper, turn servo, U-turn,
 * wall/robot bump (heavy), shove, dust spill puff, dust suck-up, bin full
 * alarm, dock charge chime, strong suction roar, whirl brush, wet slide
 * squeak, toy rail clatter, rug spin, sock gulp + tangle, jam grind, stairs
 * fall, reboot, cat meow / cat steps, dust drift, card pick/return, lock-in,
 * register reveal, round start, last-5-s tick, victory.
 */

const motor = (from: number, to: number, dur: number, peak = 0.07, at = 0): Layer => ({ wave: "sawtooth", freq: from, to, glide: dur * 0.8, dur, peak, at, attack: 0.02, filter: { type: "lowpass", freq: 900, to: 1600 } });
const hum = (freq: number, dur: number, peak = 0.05, at = 0): Layer => ({ wave: "square", freq, dur, peak, at, attack: 0.01, tremolo: 38, filter: { type: "lowpass", freq: 700 } });
const noise = (dur: number, peak: number, freq: number, to: number, at = 0, type: BiquadFilterType = "bandpass"): Layer => ({ wave: "noise", dur, peak, at, attack: 0.005, filter: { type, freq, to, q: 0.9 } });

const SFX = {
  ui: [fx.click(1500, 0.08)],
  invalid: [fx.buzz(240, 160, 0.16, 0.08), fx.click(500, 0.06)],
  // ── cards ──
  cardPick: [fx.cardSlide(0, 0.1), fx.pop(520, 880, 0.12, 0.02)],
  cardBack: [fx.cardSlide(0, 0.08), fx.pop(760, 420, 0.1, 0.02)],
  submit: [fx.click(2200, 0.1), ...fx.arp("epiano", ["C5", "E5", "G5"], 0.05, 0.35, 0.5), hum(110, 0.18, 0.04, 0.02)],
  reveal: [fx.cardSlide(0, 0.12), fx.cardSlide(0.05, 0.1), { inst: "vibes", note: "G5", at: 0.03, dur: 0.25, gain: 0.35 }],
  register: (n: number) => [fx.click(1200 + n * 160, 0.1), { inst: "chip", note: ["C5", "D5", "E5", "G5", "A5"][Math.max(0, Math.min(4, n))], at: 0, dur: 0.12, gain: 0.22 }],
  // ── driving ──
  drive: [motor(150, 260, 0.26, 0.09), hum(95, 0.24, 0.045), fx.click(900, 0.05)],
  drive2: [motor(150, 300, 0.42), hum(95, 0.4, 0.04), fx.click(900, 0.04), fx.click(1000, 0.03, 0.2)],
  drive3: [motor(140, 380, 0.6, 0.08), hum(100, 0.58, 0.045), noise(0.5, 0.04, 400, 1400), fx.click(1100, 0.04, 0.3)],
  back: [motor(220, 140, 0.3), { wave: "square", freq: 1560, dur: 0.07, peak: 0.05, at: 0.02 }, { wave: "square", freq: 1560, dur: 0.07, peak: 0.05, at: 0.17 }],
  turn: [{ wave: "square", freq: 420, to: 640, glide: 0.14, dur: 0.16, peak: 0.08, attack: 0.01, filter: { type: "lowpass", freq: 1800 } }, fx.click(1600, 0.08, 0.14)],
  uturn: [{ wave: "square", freq: 380, to: 820, glide: 0.3, dur: 0.32, peak: 0.085, attack: 0.01, filter: { type: "lowpass", freq: 2000 } }, fx.click(1800, 0.08, 0.3)],
  // ── hits (타격감) ──
  bump: [fx.thud(110, 0.22, 0.26), noise(0.08, 0.11, 2500, 800, 0, "lowpass"), fx.click(320, 0.08)],
  bumpRobot: [fx.thud(150, 0.18, 0.24), { wave: "triangle", freq: 880, to: 620, glide: 0.05, dur: 0.09, peak: 0.1 }, noise(0.06, 0.09, 3200, 1800)],
  push: [fx.thud(95, 0.3, 0.28), ...fx.crack(0.01, 0.12), motor(120, 90, 0.3, 0.08, 0.02), { wave: "triangle", freq: 700, to: 450, glide: 0.06, dur: 0.12, peak: 0.08, at: 0.01 }],
  spill: [noise(0.28, 0.14, 1800, 500), fx.pop(500, 260, 0.08, 0.04)],
  // ── dust ──
  collect: (n: number) => [noise(0.16 + n * 0.04, 0.09, 900, 4200), ...fx.arp("glock", ["E6", "G6", "B6"].slice(0, Math.max(1, Math.min(3, n))), 0.045, 0.22, 0.35)],
  full: [{ wave: "square", freq: 880, dur: 0.08, peak: 0.13 }, { wave: "square", freq: 660, dur: 0.08, peak: 0.13, at: 0.1 }, { wave: "square", freq: 880, dur: 0.08, peak: 0.13, at: 0.2 }],
  bank: (n: number) => [
    ...fx.arp("bell", ["C6", "E6", "G6", "C7"].slice(0, Math.max(2, Math.min(4, 1 + Math.ceil(n / 2)))), 0.07, 0.6, 0.45),
    ...fx.coin(0.05),
    ...fx.coin(0.16, 2900, 0.1),
    { wave: "sine", freq: 220, to: 880, glide: 0.35, dur: 0.4, peak: 0.06, attack: 0.05 },
  ],
  suck: [noise(0.75, 0.16, 300, 3800), { wave: "sawtooth", freq: 90, to: 160, glide: 0.6, dur: 0.75, peak: 0.07, attack: 0.08, filter: { type: "lowpass", freq: 600 } }, fx.pop(300, 1200, 0.1, 0.65)],
  spin: [noise(0.55, 0.12, 2400, 2400), { wave: "square", freq: 240, dur: 0.55, peak: 0.05, tremolo: 22, filter: { type: "lowpass", freq: 1200 } }, fx.whoosh(800, 3000, 0.4, 0.1, 0.1)],
  // ── floor ──
  slide: [{ wave: "sine", freq: 1900, to: 1200, glide: 0.25, dur: 0.28, peak: 0.07, attack: 0.01 }, fx.whoosh(3000, 1200, 0.3, 0.1)],
  rail: [fx.click(700, 0.1), fx.click(720, 0.1, 0.11), fx.click(680, 0.09, 0.22), { wave: "triangle", freq: 330, dur: 0.3, peak: 0.05, tremolo: 9 }],
  rug: [fx.whoosh(600, 1600, 0.35, 0.09), { inst: "marimba", note: "D5", at: 0.05, dur: 0.18, gain: 0.25 }, { inst: "marimba", note: "A5", at: 0.13, dur: 0.18, gain: 0.25 }],
  sock: [noise(0.12, 0.12, 1200, 4000), { wave: "sawtooth", freq: 160, to: 70, glide: 0.25, dur: 0.3, peak: 0.08, at: 0.08, filter: { type: "lowpass", freq: 700 } }, fx.pop(400, 160, 0.1, 0.05)],
  jam: [{ wave: "sawtooth", freq: 70, dur: 0.4, peak: 0.08, tremolo: 16, filter: { type: "lowpass", freq: 500 } }, noise(0.35, 0.06, 500, 300)],
  fall: [
    { wave: "sine", freq: 1400, to: 180, glide: 0.55, dur: 0.6, peak: 0.12, attack: 0.01 },
    fx.thud(80, 0.4, 0.32, 0.55),
    ...fx.crack(0.58, 0.15),
    fx.thud(70, 0.3, 0.22, 0.75),
    fx.thud(60, 0.3, 0.16, 0.92),
  ],
  reboot: [...fx.arp("chip", ["C5", "G5", "C6"], 0.08, 0.2, 0.55), hum(80, 0.3, 0.06)],
  // ── cat & room ──
  cat: [
    { wave: "triangle", freq: 620, to: 980, glide: 0.12, dur: 0.18, peak: 0.1, attack: 0.02, vibrato: { rate: 7, depth: 12 } },
    { wave: "triangle", freq: 980, to: 540, glide: 0.24, dur: 0.3, peak: 0.09, at: 0.16, attack: 0.01, vibrato: { rate: 6, depth: 10 } },
  ],
  catMove: [fx.click(380, 0.11), fx.click(420, 0.11, 0.12), fx.click(360, 0.09, 0.24)],
  dust: [fx.whoosh(500, 1600, 0.5, 0.18), { inst: "glock", note: "E6", at: 0.12, dur: 0.2, gain: 0.25 }],
  start: [fx.whoosh(1200, 3600, 0.3, 0.1), ...fx.arp("chip", ["C5", "E5", "G5", "C6"], 0.06, 0.25, 0.4), hum(120, 0.35, 0.04)],
  tick: [fx.click(2100, 0.1)],
  victory: [...fx.arp("brass", ["C5", "E5", "G5", "C6"], 0.1, 0.5, 0.6), ...fx.chord("bell", ["C5", "G5", "C6", "E6"], 2, 0.5, 0.45), ...fx.coin(0.4), ...fx.coin(0.55, 2900)],
} satisfies Record<string, SfxRecipe>;

export type RoboCue = keyof typeof SFX;

export const ROBO_VACUUM_SUITE: SuiteConfig = {
  bpm: 116,
  swing: 0.1,
  tracks: [
    { voice: "synthBass", div: 4, pattern: "C2 . C3 . . C2 Bb2 . | C2 . C3 . G2 . Bb2 C3 | F1 . F2 . . F1 Eb2 . | G1 . G2 . F2 . D2 . | C2 . C3 . . C2 Bb2 . | C2 . C3 . G2 . Bb2 C3 | Ab1 . Ab2 . Bb1 . Bb2 . | C2 . G2 . C3 . . .", gain: 0.42 },
    { voice: "epiano", div: 2, pattern: ". Eb4+G4+Bb4 . . . Eb4+G4+Bb4 . . | . Eb4+G4+Bb4 . . . F4+A4+C5 . . | . Ab4+C5+Eb5 . . . Ab4+C5+Eb5 . . | . G4+B4+D5 . . . F4+A4+C5 . . ", gain: 0.13 },
    { voice: "chip", div: 4, pattern: "G5 C6 Eb6 C6 G5 C6 Eb6 G6 | F5 Ab5 C6 Ab5 F5 Ab5 C6 F6 | G5 C6 Eb6 C6 G5 Bb5 D6 Bb5 | Ab5 C6 Eb6 C6 Bb5 D6 F6 D6", gain: 0.06 },
    { voice: "kick", div: 4, pattern: "x . . . x . . . x . . . x . x .", gain: 0.42 },
    { voice: "clap", div: 4, pattern: ". . . . x . . . . . . . x . . x", gain: 0.16 },
    { voice: "hat", div: 4, pattern: "x x x x x x x x x x x x x x x x", gain: 0.05 },
    { voice: "brass", div: 4, pattern: ". . . . . . C5 . Eb5 . . . G5 . F5 . | . . . . . . Eb5 . C5 . . . Bb4 . C5 .", gain: 0.24, level: 1 },
    { voice: "clap", div: 4, pattern: ". . . . x . . x . . . . x . x x", gain: 0.12, level: 1 },
    { voice: "kick", div: 4, pattern: ". . . . . . x . . . . . . . . x", gain: 0.3, level: 1 },
    { voice: "openHat", div: 4, pattern: ". . x . . . x . . . x . . . x .", gain: 0.09, level: 1 },
    { voice: "lead", div: 2, pattern: "C5 . Eb5 G5 . F5 Eb5 . | C5 . Bb4 . C5 . . .", gain: 0.14, level: 1 },
  ],
  sfx: SFX,
};

export const getRoboVacuumSound = defineSuite(ROBO_VACUUM_SUITE);

/** BGM intensity: 1 in the last round. */
export function roboIntensity(state: GameState): number {
  return state.phase !== "ended" && state.round >= state.options.rounds ? 1 : 0;
}

/** The sound of one replay event (the board plays these beat by beat). */
export function cueForEvent(e: Ev, card?: string | null): { name: RoboCue; arg?: number } | null {
  switch (e.t) {
    case "move":
      if (e.via === "push") return { name: "push" };
      if (e.via === "slide") return { name: "slide" };
      if (e.via === "rail") return { name: "rail" };
      return { name: card === "M3" ? "drive3" : card === "M2" ? "drive2" : card === "BK" ? "back" : "drive" };
    case "turn":
      return { name: e.via === "rug" ? "rug" : card === "UT" ? "uturn" : "turn" };
    case "bump":
      return { name: e.into === "robot" ? "bumpRobot" : "bump" };
    case "fall":
      return { name: "fall" };
    case "collect":
      return { name: "collect", arg: e.n };
    case "full":
      return { name: "full" };
    case "spill":
      return { name: "spill" };
    case "bank":
      return { name: "bank", arg: e.n };
    case "sock":
      return { name: "sock" };
    case "jam":
      return { name: "jam" };
    case "suck":
      return { name: "suck" };
    case "spin":
      return { name: "spin" };
  }
}

/** Sounds for one engine step (phase changes), from my seat's point of view. The replay plays its own. */
export function roboSoundCuesFor(me: Seat) {
  return (prev: GameState, next: GameState): RoboCue[] => {
    if (prev === next) return [];
    const cues: RoboCue[] = [];
    if (prev.stage === next.stage) {
      if (next.phase === "program" && next.submitted.some((x, i) => x && !prev.submitted[i] && i !== me)) cues.push("ui");
      return cues;
    }
    if (next.phase === "replay" || (next.phase === "ended" && prev.phase === "program")) cues.push("reveal");
    else if (next.phase === "program") cues.push("start");
    return cues;
  };
}
