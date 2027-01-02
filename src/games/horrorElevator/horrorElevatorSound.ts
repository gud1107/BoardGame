import { defineSuite, fx, type Instrument, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { SoundCue } from "@/lib/audio/useProceduralSuite";
import { lastResult, type GameState, type Seat } from "./engine";

/**
 * 공포의 엘리베이터 "Night Shift" suite (v2, 2026-12-20) — an original dread
 * bed at 56 BPM. Never quite silent: a detuned saw drone with a sub an octave
 * below, a sweeping wind, a hiss of air in the shaft. Over it a music box that
 * has gone out of tune plays a lobby melody with wrong notes (minor seconds,
 * a tritone), a wall clock tocks, the cable creaks, water drips.
 *  - intensity 1 (rain / blackout nights): a slow heartbeat + a high string cluster
 *  - intensity 2 (last night): the heartbeat doubles, a low choir hum joins
 *
 * v1 measured −54 dBFS RMS with sound in only 8 % of 50 ms windows — too thin
 * to carry fear (the 이상한 복도 suite sits at −48.5 / 31 %). Measured again
 * after this rewrite; see boardGameRule/공포의엘리베이터 §10.
 *
 * SFX: doors, a sour floor chime, the car moving, let in / shut / banging,
 * flashlight, mirror, list, the timer heartbeat, night start, reveal sting,
 * the jump scare (shriek + static), a safe night, finale — and ambient scares
 * the board drops in at random during a shift (whisper, distant knocks, cable
 * creak, a lamp buzzing out, footsteps down the hall, breathing, a drip).
 */

const INSTRUMENTS: Record<string, Instrument> = {
  /** two detuned saws, low-passed, with a sub an octave down */
  drone: [
    { wave: "sawtooth", hold: true, dur: 1, peak: 0.075, attack: 1.4, detune: -7, filter: { type: "lowpass", freq: 3, q: 3, track: true } },
    { wave: "sawtooth", hold: true, dur: 1, peak: 0.07, attack: 1.7, detune: 9, filter: { type: "lowpass", freq: 2.4, q: 3, track: true } },
    { wave: "sine", freq: 0.5, hold: true, dur: 1, peak: 0.2, attack: 1.6 },
  ],
  /** filtered noise sweeping up through the note's band */
  wind: [{ wave: "noise", hold: true, dur: 1, peak: 0.11, attack: 1.8, filter: { type: "bandpass", freq: 1.6, to: 4.2, q: 4, track: true } }],
  /** air moving in the shaft */
  air: [{ wave: "noise", hold: true, dur: 1, peak: 0.022, attack: 2, filter: { type: "highpass", freq: 5200 } }],
  /** an out-of-tune music box */
  ghostbox: [
    { wave: "sine", dur: 1.9, peak: 0.17, attack: 0.002, detune: -32, vibrato: { rate: 4.4, depth: 0.012 } },
    { wave: "sine", freq: 2.004, dur: 0.75, peak: 0.06, attack: 0.002, detune: -32 },
    { wave: "sine", freq: 5.4, dur: 0.22, peak: 0.025, attack: 0.001 },
  ],
  /** lub (drum: absolute Hz) */
  heart: [
    { wave: "sine", freq: 58, to: 37, glide: 0.14, dur: 0.28, peak: 0.6, attack: 0.004 },
    { wave: "noise", dur: 0.05, peak: 0.03, filter: { type: "lowpass", freq: 220 } },
  ],
  /** high, beating string cluster */
  cluster: [
    { wave: "sawtooth", hold: true, dur: 1, peak: 0.03, attack: 2.2, vibrato: { rate: 5.5, depth: 0.01 }, filter: { type: "lowpass", freq: 2.5, track: true } },
    { wave: "triangle", hold: true, dur: 1, peak: 0.032, attack: 2.4, detune: 14 },
  ],
  /** a closed-mouth hum (last night) */
  hum: [
    { wave: "triangle", hold: true, dur: 1, peak: 0.07, attack: 1.5, vibrato: { rate: 4.8, depth: 0.008 }, filter: { type: "lowpass", freq: 2.2, track: true } },
    { wave: "sine", freq: 2, hold: true, dur: 1, peak: 0.03, attack: 1.8 },
  ],
  /** the cable creaking (drum) */
  creak: [{ wave: "sawtooth", freq: 150, to: 92, glide: 0.9, dur: 1.1, peak: 0.06, attack: 0.25, tremolo: 27, filter: { type: "bandpass", freq: 820, q: 7 } }],
  /** a drop of water (drum) */
  drip: [
    { wave: "sine", freq: 1300, to: 2700, glide: 0.04, dur: 0.09, peak: 0.08, attack: 0.002 },
    { wave: "sine", freq: 900, to: 1500, glide: 0.05, dur: 0.12, peak: 0.03, attack: 0.002, at: 0.12 },
  ],
};

/** a word-shaped burst of breathy noise */
const whisperBurst = (at: number, f: number, len: number) => ({
  wave: "noise" as const,
  at,
  dur: len,
  peak: 0.22,
  attack: len * 0.4,
  tremolo: 9 + f / 400,
  filter: { type: "bandpass" as BiquadFilterType, freq: f, to: f * 1.25, q: 5 },
});

const SFX = {
  ui: [fx.click(1500, 0.1)],
  /** a door button on the car panel: the plastic key bottoms out, the lamp beeps on */
  button: [fx.click(1900, 0.26), fx.thud(210, 0.05, 0.16), { wave: "sine", freq: 988, at: 0.04, dur: 0.12, peak: 0.07, attack: 0.003 }, fx.click(1300, 0.1, 0.12)],
  /** steel doors sliding (a rattle on the rail), then the stop */
  door: [
    fx.whoosh(420, 1100, 0.3, 0.12),
    { wave: "noise", dur: 0.28, peak: 0.06, attack: 0.03, tremolo: 34, filter: { type: "bandpass", freq: 1500, q: 2 } },
    fx.thud(95, 0.14, 0.3, 0.2),
    fx.click(700, 0.08, 0.21),
  ],
  /** floor chime — slightly sour (the second bell is detuned) */
  ding: [
    { inst: "bell", note: "E5", dur: 1.2, gain: 0.42 },
    { wave: "sine", freq: 659.3 * 1.028, dur: 1.1, peak: 0.05, attack: 0.002 },
    { inst: "bell", note: "C5", at: 0.36, dur: 1.4, gain: 0.38 },
    { wave: "sine", freq: 523.3 * 0.972, at: 0.36, dur: 1.3, peak: 0.05, attack: 0.002 },
  ],
  /** the car moving between passengers */
  move: [
    { wave: "sawtooth", freq: 55, dur: 0.9, peak: 0.07, attack: 0.3, filter: { type: "lowpass", freq: 180 } },
    { wave: "sine", freq: 110, to: 104, glide: 0.8, dur: 0.9, peak: 0.06, attack: 0.2 },
    { wave: "sawtooth", freq: 140, to: 96, glide: 0.5, at: 0.2, dur: 0.5, peak: 0.035, attack: 0.2, tremolo: 25, filter: { type: "bandpass", freq: 780, q: 7 } },
  ],
  /** someone dashes in */
  board: [fx.thud(120, 0.1, 0.3, 0.06), fx.thud(105, 0.1, 0.28, 0.18), fx.thud(112, 0.1, 0.28, 0.3), fx.whoosh(1400, 500, 0.25, 0.06, 0.32), fx.thud(80, 0.16, 0.34, 0.46)],
  /** door slammed shut on them */
  shut: [fx.whoosh(1600, 400, 0.14, 0.11), fx.thud(68, 0.32, 0.6, 0.13), fx.click(900, 0.12, 0.15), { wave: "noise", at: 0.15, dur: 0.25, peak: 0.05, tremolo: 40, filter: { type: "bandpass", freq: 1100, q: 2 } }],
  /** flashlight click on */
  flash: [fx.click(2600, 0.24), fx.click(1700, 0.16, 0.03), { wave: "sine", freq: 3400, at: 0.04, dur: 0.25, peak: 0.02, attack: 0.05 }],
  /** convex mirror catching the light */
  mirror: [{ inst: "glock", note: "B6", dur: 0.6, gain: 0.32 }, { wave: "sine", freq: 1975 * 1.03, dur: 0.5, peak: 0.04, attack: 0.002 }, fx.whoosh(2200, 3400, 0.25, 0.07)],
  /** resident list page */
  page: [fx.cardSlide(0, 0.2), fx.cardSlide(0.08, 0.12)],
  /** last seconds on a passenger: one heartbeat a second */
  tick: [{ wave: "sine", freq: 62, to: 40, glide: 0.12, dur: 0.24, peak: 0.55, attack: 0.004 }, { wave: "sine", freq: 58, to: 38, glide: 0.12, at: 0.2, dur: 0.22, peak: 0.4, attack: 0.004 }],
  /** night start: the notice */
  night: [{ inst: "gong", note: "C2", gain: 0.5 }, ...fx.arp("musicbox", ["E5", "D#5", "B4", "A#4"], 0.32, 0.9, 0.38), { inst: "pad", note: "E3", dur: 2.6, gain: 0.3 }],
  /** results come in */
  reveal: [
    { inst: "strings", note: "F4", dur: 1.6, gain: 0.4 },
    { inst: "strings", note: "E4", dur: 1.6, gain: 0.4 },
    { inst: "strings", note: "A#3", dur: 1.6, gain: 0.35 },
    { inst: "bell", note: "F5", at: 0.05, dur: 1.4, gain: 0.32 },
    fx.thud(50, 0.8, 0.4),
  ],
  /** a monster you let in turns around: hit, shriek, static, gong */
  scare: [
    fx.thud(40, 1, 0.8),
    { wave: "sawtooth", freq: 620, to: 1500, glide: 0.25, dur: 0.75, peak: 0.08, attack: 0.004, filter: { type: "bandpass", freq: 1800, q: 2.5 } },
    { wave: "sawtooth", freq: 930, to: 2100, glide: 0.3, dur: 0.7, peak: 0.05, attack: 0.004, detune: 30, filter: { type: "bandpass", freq: 2600, q: 3 } },
    { wave: "noise", dur: 0.7, peak: 0.1, attack: 0.002, tremolo: 55, filter: { type: "bandpass", freq: 3000, q: 0.8 } },
    { inst: "gong", note: "C2", at: 0.04, gain: 0.7 },
  ],
  /** a low growl under the reveal of the monster's name */
  growl: [{ wave: "sawtooth", freq: 72, to: 52, glide: 1.1, dur: 1.2, peak: 0.22, attack: 0.08, tremolo: 31, filter: { type: "lowpass", freq: 400 } }, { wave: "noise", dur: 1, peak: 0.05, attack: 0.1, filter: { type: "lowpass", freq: 600 } }],
  /** a monster you stopped bangs on the closed door */
  bang: [fx.thud(80, 0.2, 0.55), fx.thud(76, 0.2, 0.5, 0.26), fx.thud(72, 0.25, 0.52, 0.5), { wave: "noise", at: 0.5, dur: 0.2, peak: 0.05, tremolo: 40, filter: { type: "bandpass", freq: 1000, q: 2 } }],
  /** nobody bad got in */
  safe: [...fx.arp("musicbox", ["E5", "G5", "B5", "E6"], 0.14, 0.8, 0.55), ...fx.chord("pad", ["E3", "B3", "E4"], 2, 0.3, 0.35)],
  victory: [...fx.arp("musicbox", ["E5", "G5", "B5", "E6", "G6"], 0.14, 1, 0.65), ...fx.chord("bell", ["E5", "B5", "E6"], 2.4, 0.42, 0.45)],

  // ── ambient scares (the board drops one in every 7–15 s during a shift) ──
  whisper: [whisperBurst(0, 2400, 0.32), whisperBurst(0.38, 2900, 0.22), whisperBurst(0.66, 2200, 0.4), whisperBurst(1.15, 3100, 0.28)],
  knock: [0, 0.28, 0.56].map((at) => ({ wave: "noise" as const, at, dur: 0.12, peak: 0.42, attack: 0.002, filter: { type: "lowpass" as BiquadFilterType, freq: 380 } })),
  creak: [{ wave: "sawtooth", freq: 160, to: 88, glide: 1.2, dur: 1.4, peak: 0.4, attack: 0.3, tremolo: 24, filter: { type: "bandpass", freq: 760, q: 8 } }],
  buzz: [
    { wave: "square", freq: 120, dur: 0.12, peak: 0.05, attack: 0.002 },
    { wave: "square", freq: 120, at: 0.2, dur: 0.06, peak: 0.05, attack: 0.002 },
    { wave: "square", freq: 120, at: 0.34, dur: 0.22, peak: 0.04, attack: 0.002 },
    fx.click(3000, 0.12, 0.56),
  ],
  steps: [0, 0.55, 1.1, 1.65].map((at, i) => ({ wave: "noise" as const, at, dur: 0.08, peak: 0.32 - i * 0.05, attack: 0.004, filter: { type: "lowpass" as BiquadFilterType, freq: 520 } })),
  breath: [
    { wave: "noise", dur: 0.9, peak: 0.17, attack: 0.55, filter: { type: "bandpass", freq: 700, to: 950, q: 1.6 } },
    { wave: "noise", at: 1.1, dur: 1.1, peak: 0.15, attack: 0.15, filter: { type: "bandpass", freq: 900, to: 600, q: 1.6 } },
  ],
  drip: [{ wave: "sine", freq: 1300, to: 2700, glide: 0.04, dur: 0.09, peak: 0.1, attack: 0.002 }, { wave: "sine", freq: 950, to: 1600, glide: 0.05, at: 0.13, dur: 0.12, peak: 0.04, attack: 0.002 }],
  /** the lights cut out with a burst of static */
  static: [{ wave: "noise", dur: 0.45, peak: 0.08, attack: 0.002, tremolo: 60, filter: { type: "highpass", freq: 1800 } }, fx.thud(60, 0.2, 0.3)],
} satisfies Record<string, SfxRecipe>;

export type ElevatorCue = keyof typeof SFX;

/** ambient cues the board may drop in during a shift */
export const AMBIENT_CUES = ["whisper", "knock", "creak", "buzz", "steps", "breath", "drip"] as const satisfies readonly ElevatorCue[];

export const HORROR_ELEVATOR_SUITE: SuiteConfig = {
  bpm: 56,
  swing: 0,
  instruments: INSTRUMENTS,
  tracks: [
    { voice: "drone", div: 16, pattern: "E2 - - - F2 - - - E2 - - - A#1 - - - ", gain: 0.5 },
    { voice: "wind", div: 16, pattern: "D4 - - . A3 - - - . . G#3 - - . . . ", gain: 0.7 },
    { voice: "air", div: 16, pattern: "C4 - - - - - - - ", gain: 1 },
    {
      voice: "ghostbox",
      div: 2,
      pattern:
        "E5 . . . B4 . . . | C5 . . . . . . . | E5 . . . B4 . . . | A#4 . . . . . . . | . . . . . . . . | G5 . F#5 . . . . . | E5 . . . . . D#5 . | . . . . . . . . ",
      gain: 0.62,
    },
    { voice: "tock", div: 4, pattern: "x . . . x . . .", gain: 0.06 },
    { voice: "creak", div: 16, pattern: ". . . x . . . . . . x . . . . .", gain: 0.8 },
    { voice: "drip", div: 4, pattern: ". . . . . . . . . . . x . . . . . . . . . . . . . x . . . . . .", gain: 0.6 },
    { voice: "heart", div: 2, pattern: "x x . . . . . .", gain: 0.7, level: 1, maxLevel: 2 },
    { voice: "heart", div: 2, pattern: "x x . . x x . .", gain: 0.8, level: 2 },
    { voice: "cluster", div: 16, pattern: "E5+F5+A#5 - - - . . . . ", gain: 0.7, level: 1 },
    { voice: "hum", div: 16, pattern: "E3 - - - . . D#3 - - - . . ", gain: 0.6, level: 2 },
  ],
  sfx: SFX,
};

export const getHorrorElevatorSound = defineSuite(HORROR_ELEVATOR_SUITE);

/** BGM intensity: 1 on rain / blackout nights, 2 on the last night. */
export function elevatorIntensity(state: GameState): number {
  if (state.phase !== "shift") return 0;
  if (state.night >= state.options.nights) return 2;
  return state.tonight.rain || state.tonight.dark ? 1 : 0;
}

/** Engine-step sounds from my seat's point of view (door/board/shut play from the board itself). */
export function elevatorSoundCuesFor(me: Seat) {
  return (prev: GameState, next: GameState): SoundCue[] => {
    if (prev === next || prev.stage === next.stage) return [];
    const cues: SoundCue[] = [];
    if (next.phase === "shift") cues.push("night");
    else {
      const res = lastResult(next);
      if (res && res.night !== lastResult(prev)?.night) {
        cues.push("reveal");
        const row = res.rows[me];
        if (row && !row.auto && row.eaten === 0) cues.push("safe");
      }
      if (next.phase === "ended") cues.push("victory");
    }
    return cues;
  };
}
