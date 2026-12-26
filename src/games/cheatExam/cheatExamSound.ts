import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { subjectOf, type GameState } from "./engine";

/**
 * 제1교시 부정행위 "Silent Exam Hall" suite — a hushed A-minor exam-room loop
 * at 84 BPM: a clock tick/tock, muted pizzicato walking under soft piano
 * fifths, a pad that barely breathes. Intensity 1 (the last 순간 of a 교시, or
 * someone in the room already on 🟨 경고) adds a tense string ostinato and a
 * heartbeat tom.
 *
 * SFX: the school bell (Westminster quarters, public domain) at each 교시,
 * pencil scratch on submit, 🫨 부스럭 rustle, 🚨 whistle on a catch, 😅 failed
 * 적발 buzz, 🎒 zipper search, 🚻 door creak, 📝 paper fold, review paper
 * shuffle, last-5-s tick, final fanfare — plus local-only cues: a heartbeat
 * while you're mid-커닝, a paper-edge 👀 peek, and a low swell when the
 * 감독관's gaze landed on your 분단.
 */

const SFX = {
  ui: [fx.click(1600, 0.08)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  submit: [fx.whoosh(3000, 5200, 0.12, 0.05), fx.click(2600, 0.06, 0.05), fx.whoosh(2800, 4600, 0.1, 0.04, 0.09)],
  bell: [...fx.arp("bell", ["E5", "C5", "D5", "G4"], 0.42, 1.4, 0.55), ...fx.arp("bell", ["G4", "D5", "E5", "C5"], 0.42, 1.6, 0.5).map((p) => ({ ...p, at: (p.at ?? 0) + 1.9 }))],
  rustle: [fx.whoosh(1200, 3800, 0.22, 0.09), fx.whoosh(2400, 900, 0.18, 0.07, 0.12)],
  catch: [{ inst: "whistle", note: "A6", dur: 0.18, gain: 1 }, { inst: "whistle", note: "A6", at: 0.24, dur: 0.5, gain: 1 }, ...fx.chord("brass", ["D4", "G#4"], 0.6, 0.5, 0.05)],
  miss: [fx.buzz(320, 160, 0.4, 0.1), ...fx.arp("pizz", ["E3", "C3"], 0.12, 0.3, 0.7)],
  search: [fx.whoosh(600, 5200, 0.35, 0.08), fx.whoosh(5200, 900, 0.2, 0.06, 0.32)],
  toilet: [fx.whoosh(300, 1400, 0.4, 0.05), fx.thud(120, 0.18, 0.25, 0.35)],
  note: [fx.cardSlide(0, 0.1), fx.cardSlide(0.1, 0.08)],
  safe: [...fx.arp("kalimba", ["A5", "C6"], 0.06, 0.25, 0.4)],
  review: [fx.cardSlide(0, 0.12), fx.cardSlide(0.08, 0.1), fx.cardSlide(0.16, 0.09), ...fx.chord("epiano", ["A3", "C4", "E4"], 0.9, 0.35, 0.2)],
  tick: [fx.click(2100, 0.1)],
  /** lub-dub while you're mid-커닝 */
  heartbeat: [fx.thud(62, 0.14, 0.55), fx.thud(54, 0.12, 0.4, 0.17)],
  /** a sly paper-edge peek */
  peek: [fx.whoosh(2200, 3600, 0.16, 0.05), fx.click(3200, 0.04, 0.12)],
  /** the 감독관's gaze swung onto your 분단 */
  gaze: [fx.whoosh(500, 180, 0.45, 0.07), ...fx.chord("strings", ["D#4", "A4"], 0.5, 0.18, 0.05)],
  timeout: [fx.buzz(330, 200, 0.3, 0.1)],
  victory: [...fx.arp("bell", ["C5", "E5", "G5", "C6"], 0.12, 0.8, 0.7), ...fx.chord("brass", ["C4", "E4", "G4", "C5"], 1.6, 0.45, 0.45)],
} satisfies Record<string, SfxRecipe>;

export type ExamCue = keyof typeof SFX;

export const CHEAT_EXAM_SUITE: SuiteConfig = {
  bpm: 84,
  bgmLevel: 0.53,
  tracks: [
    { voice: "tick", div: 4, pattern: "x . . . x . . .", gain: 0.3 },
    { voice: "tock", div: 4, pattern: ". . x . . . x .", gain: 0.25 },
    { voice: "pizz", div: 4, pattern: "A2 . E3 . | C3 . E3 . | F2 . C3 . | E2 . B2 . | A2 . E3 . | D3 . F3 . | E2 . G#2 . | A2 . . .", gain: 0.45 },
    { voice: "piano", div: 8, pattern: "A3+E4 . F3+C4 . D3+A3 . E3+B3 .", gain: 0.16 },
    { voice: "pad", div: 16, pattern: "A3+C4+E4 F3+A3+C4 D3+F3+A3 E3+G#3+B3", gain: 0.08 },
    { voice: "strings", div: 2, pattern: "A4 . A4 . C5 . A4 . | E4 . E4 . G#4 . E4 .", gain: 0.12, level: 1 },
    { voice: "tom", div: 4, pattern: "x . x . . . . .", gain: 0.3, level: 1 },
  ],
  sfx: SFX,
};

export const getCheatExamSound = defineSuite(CHEAT_EXAM_SUITE);

/** BGM intensity: 1 on a 교시's last 순간, or while someone sits on a 🟨 경고. */
export function examIntensity(state: GameState): number {
  if (state.phase !== "beat") return 0;
  if (state.beat >= subjectOf(state).beats - 1) return 1;
  return state.caughtTimes.some((c) => c > 0) ? 1 : 0;
}

/** Sounds for one step — derived from public records only, so every device hears the same thing. */
export function examSoundCues(prev: GameState, next: GameState): ExamCue[] {
  if (prev === next) return [];
  const cues: ExamCue[] = [];
  if (next.phase === "bell" && (prev.phase !== "bell" || prev.period !== next.period)) cues.push("bell");
  const fresh = next.period === prev.period ? next.records.slice(prev.records.length) : next.records;
  for (const r of fresh) {
    if (r.caught.length > 0) cues.push("catch");
    else if (r.accuse && !r.accuse.ok) cues.push("miss");
    if (r.search) cues.push("search");
    if (r.toilet.length > 0) cues.push("toilet");
    if (r.signals.length > 0) cues.push("rustle");
    if (r.timeouts.length > 0) cues.push("timeout");
    if (r.caught.length === 0 && r.signals.length === 0 && !r.accuse) cues.push("safe");
  }
  if (prev.phase === "beat" && next.phase === "review") cues.push("review");
  if (prev.phase !== "ended" && next.phase === "ended") cues.push("victory");
  return [...new Set(cues)].slice(0, 3);
}
