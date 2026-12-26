import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { PART_IDS, scoreOf, type GameState, type Part } from "./engine";

/**
 * 눈 가린 악단 "Assembling Orchestra" suite — a C-major concert piece at 100
 * BPM that the band builds as it plays: intensity = cards on stage ÷ 5, and
 * each step adds a section (0 = pizzicato bass + brushes only, 1 piano
 * arpeggios, 2 string pad, 3 flute melody, 4 brass, 5 = 25 points: timpani
 * and glockenspiel). The music literally gets fuller as the score climbs.
 *
 * SFX: a correct play sounds that part's instrument on the scale degree of
 * its number (1→5 = C D E G A), a finished part plays a short run, a 삑사리 is
 * a sour cluster, a cue is a baton tap, putting a card away is a page turn.
 */

const PART_VOICE: Record<Part, string> = { strings: "strings", brass: "brass", wind: "flute", keys: "piano", drums: "marimba" };
const DEGREE = ["C5", "D5", "E5", "G5", "A5"];

/** arg = part index × 10 + number */
function playRecipe(arg: number) {
  const part = PART_IDS[Math.floor(arg / 10)] ?? "keys";
  const num = Math.min(5, Math.max(1, arg % 10));
  const inst = PART_VOICE[part];
  const note = DEGREE[num - 1];
  return [{ inst, note, dur: 0.6, gain: 0.85 }, ...fx.coin(0.02, 2200 + num * 120, 0.05)];
}

function finishRecipe(arg: number) {
  const part = PART_IDS[Math.floor(arg / 10)] ?? "keys";
  const inst = PART_VOICE[part];
  return [...fx.arp(inst, ["C5", "D5", "E5", "G5", "A5", "C6"], 0.07, 0.5, 0.75), ...fx.chord("bell", ["C5", "E5", "G5", "C6"], 1.4, 0.45, 0.45)];
}

const SFX = {
  ui: [fx.click(1500, 0.08)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  play: playRecipe,
  finish: finishRecipe,
  misplay: [fx.buzz(180, 120, 0.45, 0.12), ...fx.chord("brass", ["C4", "C#4", "F#4"], 0.7, 0.4, 0.02), fx.thud(80, 0.3, 0.35)],
  cue: [fx.click(2600, 0.1), fx.click(2100, 0.08, 0.09), { inst: "glock", note: "G6", at: 0.02, dur: 0.3, gain: 0.35 }],
  discard: [fx.whoosh(2400, 900, 0.22, 0.06), { inst: "pluck", note: "E4", at: 0.05, dur: 0.25, gain: 0.3 }],
  myTurn: fx.arp("vibes", ["G4", "C5", "E5"], 0.07, 0.4, 0.5),
  lastRound: [...fx.chord("bell", ["G4", "C5", "E5"], 1.2, 0.5, 0.05), { inst: "timpani", note: "G2", dur: 0.5, gain: 0.6 }],
  tick: [fx.click(2100, 0.1)],
  timeout: [fx.buzz(330, 200, 0.3, 0.1)],
  victory: [...fx.arp("brass", ["C4", "E4", "G4", "C5", "E5", "G5"], 0.09, 0.6, 0.85), ...fx.chord("strings", ["C4", "E4", "G4", "C5"], 2.4, 0.6, 0.55), { inst: "timpani", note: "C2", at: 0.5, dur: 0.8, gain: 0.8 }],
  curtain: [...fx.chord("strings", ["A3", "C4", "E4"], 1.6, 0.45, 0.05), ...fx.arp("piano", ["E5", "C5", "A4"], 0.2, 0.7, 0.5)],
} satisfies Record<string, SfxRecipe>;

export type BandCue = keyof typeof SFX | { name: keyof typeof SFX; arg: number };

export const BLINDFOLD_BAND_SUITE: SuiteConfig = {
  bpm: 100,
  bgmLevel: 0.35,
  swing: 0.04,
  tracks: [
    { voice: "pizz", div: 4, pattern: "C2 . G2 . | A1 . E2 . | F1 . C2 . | G1 . D2 .", gain: 0.55 },
    { voice: "brush", div: 2, pattern: "x . x . x . x .", gain: 0.12 },
    { voice: "piano", div: 2, pattern: "C4 E4 G4 E4 C5 G4 E4 G4 | A3 C4 E4 C4 A4 E4 C4 E4 | F3 A3 C4 A3 F4 C4 A3 C4 | G3 B3 D4 B3 G4 D4 B3 D4", gain: 0.22, level: 1 },
    { voice: "strings", div: 16, pattern: "C3+E3+G3 A2+C3+E3 F2+A2+C3 G2+B2+D3", gain: 0.2, level: 2 },
    { voice: "flute", div: 2, pattern: "E5 . G5 . C6 . B5 A5 | A5 . . . E5 . . . | F5 . A5 . C6 . A5 . | G5 . . . D5 . . . | E5 . G5 . C6 . D6 C6 | A5 . . . C6 . . . | F5 . E5 . D5 . C5 . | D5 . . . G5 . . .", gain: 0.3, level: 3 },
    { voice: "brass", div: 4, pattern: "C4 . E4 G4 | A3 . C4 E4 | F3 . A3 C4 | G3 . B3 D4", gain: 0.2, level: 4 },
    { voice: "timpani", div: 4, pattern: "C2 . . . | A1 . . . | F1 . . . | G1 . G1 G1", gain: 0.35, level: 5 },
    { voice: "glock", div: 2, pattern: ". . C6 . . . E6 . | . . A5 . . . C6 . | . . F6 . . . C6 . | . . G6 . . . D6 .", gain: 0.18, level: 5 },
  ],
  sfx: SFX,
};

export const getBlindfoldBandSound = defineSuite(BLINDFOLD_BAND_SUITE);

/** BGM intensity: one more section per 5 cards on stage. */
export function bandIntensity(state: Pick<GameState, "played">): number {
  return Math.min(5, Math.floor(scoreOf(state) / 5));
}

/** Sounds for one engine step (all clients hear the same thing). */
export function bandSoundCues(prev: GameState, next: GameState): BandCue[] {
  if (prev === next || prev.turn === next.turn) return [];
  const cues: BandCue[] = [];
  const m = next.last;
  if (m && m !== prev.last) {
    if (m.kind === "play" && m.card.part) {
      const arg = PART_IDS.indexOf(m.card.part) * 10 + (m.card.num ?? 1);
      if (!m.ok) cues.push("misplay");
      else if (m.finished) cues.push({ name: "finish", arg });
      else cues.push({ name: "play", arg });
    } else if (m.kind === "cue") cues.push("cue");
    else if (m.kind === "discard") cues.push("discard");
    if (m.timeout) cues.push("timeout");
  }
  if (prev.finalTurns === null && next.finalTurns !== null && next.phase !== "ended") cues.push("lastRound");
  if (prev.phase !== "ended" && next.phase === "ended") cues.push(next.outcome?.won ? "victory" : "curtain");
  return cues;
}
