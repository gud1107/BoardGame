import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { SoundCue } from "@/lib/audio/useProceduralSuite";
import { lastResult, type GameState, type Seat } from "./engine";

/**
 * 공포의 엘리베이터 "Night Shift" suite — an original elevator-muzak-gone-wrong
 * loop at 66 BPM: a detuned music box plays a polite lobby tune over a low
 * organ drone and the cable hum (bass pulse), a slow wall-clock tock. On the
 * last night (intensity 1) a heartbeat kick and a high string cluster creep in.
 *
 * SFX: doors sliding, floor ding, letting someone in (footsteps), shutting the
 * door (heavy clunk), flashlight click, mirror tilt, list page, the reveal
 * sting, the jump scare, a safe night, night start, last-seconds tick, finale.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  /** doors sliding open (and the soft bump at the end) */
  door: [fx.whoosh(500, 1300, 0.55, 0.07), { wave: "noise", dur: 0.5, peak: 0.035, attack: 0.08, filter: { type: "bandpass", freq: 900, q: 0.8 } }, fx.thud(110, 0.1, 0.18, 0.5)],
  /** floor arrival chime */
  ding: [{ inst: "bell", note: "E6", dur: 0.9, gain: 0.32 }, { inst: "bell", note: "C6", at: 0.32, dur: 1.1, gain: 0.28 }],
  /** someone steps in */
  board: [fx.thud(120, 0.09, 0.22), fx.thud(105, 0.09, 0.2, 0.32), fx.whoosh(1400, 500, 0.6, 0.05, 0.45), fx.thud(95, 0.12, 0.25, 1.0)],
  /** door slammed shut on them */
  shut: [fx.whoosh(1600, 400, 0.3, 0.09), fx.thud(70, 0.3, 0.55, 0.28), fx.click(900, 0.1, 0.3)],
  /** flashlight click on */
  flash: [fx.click(2600, 0.14), fx.click(1800, 0.08, 0.03), { wave: "noise", dur: 0.18, peak: 0.02, attack: 0.03, filter: { type: "highpass", freq: 5000 } }],
  /** convex mirror tilt */
  mirror: [{ inst: "glock", note: "B6", dur: 0.4, gain: 0.18 }, fx.whoosh(2200, 3400, 0.2, 0.04)],
  /** resident list page */
  page: [fx.cardSlide(0, 0.1)],
  /** timer almost out */
  tick: [{ inst: "tick", note: "C6", gain: 0.6 }],
  /** night start: the notice */
  night: [{ inst: "musicbox", note: "E5", dur: 0.7, gain: 0.35 }, { inst: "musicbox", note: "D#5", at: 0.25, dur: 0.7, gain: 0.3 }, { inst: "pad", note: "E3", dur: 2, gain: 0.25 }],
  /** results come in */
  reveal: [{ inst: "strings", note: "F4", dur: 1.4, gain: 0.32 }, { inst: "strings", note: "E4", dur: 1.4, gain: 0.32 }, { inst: "bell", note: "F5", at: 0.05, dur: 1.2, gain: 0.28 }],
  /** a monster you let in turns around */
  scare: [fx.thud(42, 1, 0.75), { wave: "sawtooth", freq: 620, to: 1250, glide: 0.25, dur: 0.6, peak: 0.06, attack: 0.004, filter: { type: "bandpass", freq: 1700, q: 2 } }, { wave: "noise", dur: 0.55, peak: 0.08, attack: 0.002, filter: { type: "bandpass", freq: 2600, q: 1.2 } }, { inst: "gong", note: "C2", at: 0.04, gain: 0.6 }],
  /** a monster you stopped bangs on the closed door */
  bang: [fx.thud(80, 0.2, 0.45), fx.thud(76, 0.2, 0.4, 0.26), fx.thud(72, 0.25, 0.42, 0.5)],
  /** nobody bad got in */
  safe: [...fx.arp("musicbox", ["E5", "G5", "B5", "E6"], 0.12, 0.7, 0.6), ...fx.chord("pad", ["E3", "B3", "E4"], 1.8, 0.3, 0.35)],
  victory: [...fx.arp("musicbox", ["E5", "G5", "B5", "E6", "G6"], 0.13, 0.9, 0.7), ...fx.chord("bell", ["E5", "B5", "E6"], 2.2, 0.45, 0.4)],
} satisfies Record<string, SfxRecipe>;

export type ElevatorCue = keyof typeof SFX;

export const HORROR_ELEVATOR_SUITE: SuiteConfig = {
  bpm: 66,
  swing: 0,
  tracks: [
    { voice: "organ", div: 16, pattern: "E2+B2 - ", gain: 0.08 },
    { voice: "musicbox", div: 2, pattern: "E5 . G5 . B5 . . . | A5 . G5 . E5 . . . | C5 . E5 . G5 . F#5 . | E5 . . . - . . . | E5 . G5 . B5 . C6 . | B5 . A5 . F5 . . . | E5 . D#5 . E5 . . . | . . . . . . . . ", gain: 0.12 },
    { voice: "bass", div: 4, pattern: "E1 . . . E1 . . . | F1 . . . E1 . . .", gain: 0.18 },
    { voice: "tock", div: 4, pattern: "x . x .", gain: 0.08 },
    { voice: "kick", div: 2, pattern: "x x . . . . . . x x . . . . . .", gain: 0.24, level: 1 },
    { voice: "strings", div: 8, pattern: "E5+F5 - . . ", gain: 0.05, level: 1 },
  ],
  sfx: SFX,
};

export const getHorrorElevatorSound = defineSuite(HORROR_ELEVATOR_SUITE);

/** BGM intensity: 1 on the last night. */
export function elevatorIntensity(state: GameState): number {
  return state.phase === "shift" && state.night >= state.options.nights ? 1 : 0;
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
