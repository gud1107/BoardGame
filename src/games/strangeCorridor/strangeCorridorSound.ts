import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { SoundCue } from "@/lib/audio/useProceduralSuite";
import { correctPick, type CorridorState } from "./engine";

/**
 * 이상한 복도 "Fluorescent Hum" (rulebook §10) — an original ambient loop at
 * 70 BPM: a buzzing fluorescent drone, a ticking wall clock, a detuned
 * electric piano dropping single notes in E phrygian. From the second half
 * of the game (intensity 1) a slow heartbeat and a high string cluster join.
 */

const SFX = {
  /** Footsteps down the hall — a new round starts. */
  steps: [0, 0.42, 0.84, 1.26].map((at, i) => fx.thud(i % 2 ? 120 : 105, 0.09, 0.22, at)),
  /** Tapping a prop to select it: the finger taps, then a marker scribbles a check. */
  select: [
    fx.thud(220, 0.08, 0.3),
    fx.click(2200, 0.1),
    { wave: "noise", at: 0.12, dur: 0.07, peak: 0.09, attack: 0.01, filter: { type: "bandpass", freq: 2400, to: 3400, q: 1.4 } },
    { wave: "noise", at: 0.2, dur: 0.16, peak: 0.11, attack: 0.02, filter: { type: "bandpass", freq: 3000, to: 5200, q: 1.4 } },
    { inst: "glock", note: "B5", at: 0.3, dur: 0.35, gain: 0.3 },
  ],
  /** Answering "nothing strange here". */
  calm: [fx.pop(520, 700, 0.14), { inst: "epiano", note: "E5", at: 0.06, dur: 0.5, gain: 0.3 }, { inst: "epiano", note: "B4", at: 0.14, dur: 0.5, gain: 0.25 }],
  /** One footstep; arg 1 = running (harder, brighter). Pitch wobbles so steps don't repeat. */
  step: (run: number) => {
    const p = 0.9 + Math.random() * 0.2;
    return [
      fx.thud((run ? 130 : 105) * p, run ? 0.08 : 0.1, run ? 0.32 : 0.22),
      { wave: "noise", dur: run ? 0.05 : 0.07, peak: run ? 0.07 : 0.045, attack: 0.004, filter: { type: "bandpass", freq: (run ? 1500 : 1100) * p, q: 0.9 } },
    ];
  },
  /** Jump take-off and landing. */
  jump: [fx.whoosh(500, 1600, 0.2, 0.08), fx.thud(150, 0.06, 0.18)],
  land: [fx.thud(90, 0.16, 0.42), { wave: "noise", dur: 0.09, peak: 0.07, attack: 0.003, filter: { type: "lowpass", freq: 900 } }],
  /** R — turning on the spot. */
  turn: [fx.whoosh(1800, 500, 0.3, 0.1), fx.thud(110, 0.07, 0.15, 0.18)],
  /** Walked into a wall / a prop. */
  bump: [fx.thud(75, 0.18, 0.35), { wave: "noise", dur: 0.05, peak: 0.04, filter: { type: "lowpass", freq: 600 } }],
  /** Tapped the floor — walking there. */
  moveTo: [{ inst: "tock", note: "C5", gain: 0.7 }, fx.click(1100, 0.07, 0.05)],
  /** Wheel zoom (arg 1 = out). */
  zoom: (out: number) => [{ wave: "sine", freq: out ? 900 : 1300, to: out ? 700 : 1600, glide: 0.04, dur: 0.05, peak: 0.05, attack: 0.002 }],
  /** 👤 / 👁️ camera switch. */
  cam: [fx.click(1400, 0.1), fx.whoosh(800, 2200, 0.18, 0.06, 0.02)],
  /** The arm swings out to touch something (the pick lands with "select" a beat later). */
  reach: [fx.whoosh(600, 1500, 0.16, 0.05), { wave: "noise", dur: 0.07, peak: 0.025, attack: 0.01, filter: { type: "bandpass", freq: 2400 } }],
  /** Right-click mouse lock on / off. */
  lock: [fx.click(900, 0.12), fx.click(1600, 0.1, 0.05)],
  unlock: [fx.click(1600, 0.1), fx.click(900, 0.1, 0.05)],
  /** Opening the rulebook. */
  page: [fx.cardSlide(0, 0.1)],
  /** Confirming an answer. */
  confirm: [fx.pop(380, 760, 0.16), { inst: "epiano", note: "B4", at: 0.05, dur: 0.4, gain: 0.35 }],
  /** I got it right. */
  right: [...fx.arp("vibes", ["E5", "G#5", "B5"], 0.07, 0.5, 0.6)],
  /** I got it wrong. */
  wrong: [fx.thud(70, 0.45, 0.5), { wave: "sawtooth", freq: 110, to: 98, glide: 0.4, dur: 0.6, peak: 0.06, attack: 0.01, filter: { type: "lowpass", freq: 600 } }],
  /** The anomaly is shown. */
  reveal: [{ inst: "strings", note: "F4", dur: 1.2, gain: 0.35 }, { inst: "strings", note: "E4", dur: 1.2, gain: 0.35 }, { inst: "bell", note: "F5", at: 0.05, dur: 1, gain: 0.3 }],
  /** It was a normal corridor. */
  clear: [{ inst: "epiano", note: "E4", dur: 0.6, gain: 0.35 }, { inst: "epiano", note: "B4", at: 0.12, dur: 0.6, gain: 0.3 }],
  /** 🧍 the figure at the end of the hall. */
  scare: [fx.thud(45, 1, 0.7), { wave: "sawtooth", freq: 740, to: 1100, glide: 0.2, dur: 0.5, peak: 0.05, attack: 0.005, filter: { type: "bandpass", freq: 1800, q: 2 } }, { inst: "gong", note: "C2", at: 0.05, gain: 0.6 }],
  /** A lamp flickers (also when the hall lamp actually cuts out). */
  flicker: [{ wave: "square", freq: 120, dur: 0.12, peak: 0.03, attack: 0.002 }, { wave: "square", freq: 120, dur: 0.08, peak: 0.03, at: 0.2, attack: 0.002 }],
  /** Somebody answered. */
  answered: [{ inst: "tock", note: "C5", gain: 0.5 }],
  ready: [{ inst: "bell", note: "E5", dur: 0.5, gain: 0.35 }],
  tick: [{ inst: "tick", note: "C6", gain: 0.6 }],
  victory: [...fx.arp("epiano", ["E4", "G#4", "B4", "E5"], 0.12, 0.8), ...fx.chord("pad", ["E3", "B3", "E4"], 2, 0.6, 0.4)],
} satisfies Record<string, SfxRecipe>;

export const STRANGE_CORRIDOR_SUITE: SuiteConfig = {
  bpm: 70,
  swing: 0,
  tracks: [
    { voice: "pad", div: 16, pattern: "E2+B2 - ", gain: 0.12 },
    { voice: "tock", div: 4, pattern: "x x x x", gain: 0.1 },
    { voice: "epiano", div: 2, pattern: "E4 . . . . . F4 . | . . . . B3 . . . | E4 . . . G4 . . F4 | . . . . . . . . ", gain: 0.12 },
    { voice: "bass", div: 8, pattern: "E1 - F1 - ", gain: 0.2 },
    { voice: "kick", div: 2, pattern: "x x . . . . . . x x . . . . . .", gain: 0.25, level: 1 },
    { voice: "strings", div: 8, pattern: "E5+F5 - . . ", gain: 0.05, level: 1 },
  ],
  sfx: SFX,
};

export const getStrangeCorridorSound = defineSuite(STRANGE_CORRIDOR_SUITE);

export function corridorIntensity(s: CorridorState, viewer = -1): number {
  if (s.escape) {
    // 탈출 모드: the heartbeat comes in near the exit (or down in the basement)
    const r = s.escape.runners[viewer] ?? s.escape.runners[0];
    return r && (r.sign >= 5 || r.floor === "B1") ? 1 : 0;
  }
  return s.round > s.options.rounds / 2 ? 1 : 0;
}

/** 탈출 모드: my own moves (right / wrong / what it was), anyone getting out, the end. */
function escapeCues(viewer: number, prev: CorridorState, next: CorridorState): SoundCue[] {
  const cues: SoundCue[] = [];
  const a = prev.escape;
  const b = next.escape;
  if (!a || !b) return cues;
  const mine = b.runners[viewer];
  if (mine && a.runners[viewer] && mine.steps !== a.runners[viewer].steps && mine.last) {
    const l = mine.last;
    if (!l.study) {
      cues.push(l.right ? "right" : "wrong");
      if (l.anomaly?.extra?.kind === "figure") cues.push("scare");
      else cues.push(l.anomaly ? "reveal" : "clear");
    }
    if (mine.escaped !== null) cues.push("victory");
  }
  if (b.out > a.out && !(mine && mine.escaped !== null && a.runners[viewer]?.escaped === null)) cues.push("ready");
  if (next.phase === "ended" && prev.phase !== "ended") cues.push("victory");
  return cues;
}

export function strangeCorridorCues(viewer: number) {
  return (prev: CorridorState, next: CorridorState): SoundCue[] => {
    if (next.escape) return escapeCues(viewer, prev, next);
    const cues: SoundCue[] = [];
    if (next.step !== prev.step) {
      if (next.phase === "look") cues.push("steps");
      if (next.phase === "study" && (next.zone ?? 0) !== (prev.zone ?? 0)) cues.push("ready");
      if (next.phase === "reveal") {
        const r = next.results[next.results.length - 1];
        cues.push(r.anomaly ? "reveal" : "clear");
        if (r.anomaly?.extra?.kind === "figure") cues.push("scare");
        const mine = r.answers[viewer];
        if (viewer >= 0 && viewer < next.playerCount) cues.push(mine && mine.pick === correctPick(r.anomaly) ? "right" : "wrong");
      }
      if (next.phase === "ended") cues.push("victory");
    } else {
      const was = prev.answers.filter(Boolean).length + prev.ready.filter(Boolean).length;
      const now = next.answers.filter(Boolean).length + next.ready.filter(Boolean).length;
      if (now > was) cues.push(next.phase === "study" ? "ready" : "answered");
    }
    return cues;
  };
}
