import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { GameState } from "./engine";

/**
 * 야구 수싸움 "Ballpark Organ" suite — an original stadium-organ shuffle at
 * 120 BPM in F: walking organ bass, offbeat organ stabs, handclaps on 2 and 4
 * and a soft pad. Intensity 1 (two outs with a runner in scoring position, or
 * the last inning onward in a close game) adds a rising organ "charge" riff
 * and a tom drive.
 *
 * SFX: glove pop (strike), soft thud (ball), bat crack + whoosh (contact),
 * foul tick, crowd swell for hits, fanfare for a home run, umpire buzz for
 * the strikeout, sliding dust for a steal, a coin chime per run, victory organ.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  lock: [fx.click(2200, 0.1), fx.pop(500, 800, 0.08, 0.03)],
  strike: [fx.thud(180, 0.12, 0.5), { wave: "noise", dur: 0.06, peak: 0.25, filter: { type: "bandpass", freq: 900, q: 1.5 } }],
  ball: [fx.thud(110, 0.2, 0.25)],
  crack: [...fx.crack(0, 0.35), fx.whoosh(1800, 5200, 0.35, 0.06, 0.05)],
  foul: [fx.click(2600, 0.12), fx.whoosh(3000, 1200, 0.25, 0.05, 0.03)],
  hit: [...fx.crack(0, 0.3), fx.whoosh(600, 1400, 1.0, 0.09, 0.1), fx.whoosh(900, 2200, 0.9, 0.07, 0.35), ...fx.arp("organ", ["F4", "A4", "C5"], 0.1, 0.4, 0.4)],
  homer: [
    ...fx.crack(0, 0.4),
    fx.whoosh(500, 1800, 1.6, 0.12, 0.15),
    ...fx.arp("organ", ["C4", "F4", "A4", "C5", "F5"], 0.12, 0.6, 0.55),
    ...fx.chord("brass", ["F4", "A4", "C5", "F5"], 1.2, 0.4, 0.7),
    fx.crack(1.1, 0.15)[0],
    fx.crack(1.4, 0.12)[0],
  ],
  out: [fx.thud(160, 0.18, 0.35), ...fx.chord("organ", ["C4", "E4"], 0.3, 0.2, 0.15)],
  strikeout: [fx.thud(200, 0.12, 0.5), fx.buzz(330, 200, 0.35, 0.1, 0.12), ...fx.arp("organ", ["C5", "A4", "F4"], 0.09, 0.3, 0.3)],
  steal: [fx.whoosh(1200, 400, 0.45, 0.1), fx.thud(90, 0.3, 0.3, 0.35)],
  run: [...fx.coin(0, 2400, 0.1), ...fx.coin(0.08, 3000, 0.08)],
  side: [...fx.arp("organ", ["F4", "G4", "A4", "C5", "A4", "C5"], 0.11, 0.35, 0.45)],
  tick: [fx.click(2100, 0.1)],
  victory: [...fx.arp("organ", ["F4", "A4", "C5", "F5", "A5"], 0.13, 0.9, 0.6), ...fx.chord("brass", ["F4", "A4", "C5", "F5"], 1.8, 0.45, 0.65)],
} satisfies Record<string, SfxRecipe>;

export type DuelCue = keyof typeof SFX;

export const DIAMOND_DUEL_SUITE: SuiteConfig = {
  bpm: 120,
  tracks: [
    { voice: "organ", div: 4, pattern: "F2 A2 C3 D3 | A#2 D3 F3 G3 | F2 A2 C3 A2 | C3 E3 G3 E3", gain: 0.14 },
    { voice: "organ", div: 4, pattern: ". F4+A4+C5 . F4+A4+C5 | . F4+A#4+D5 . F4+A#4+D5 | . F4+A4+C5 . F4+A4+C5 | . E4+G4+C5 . E4+G4+C5", gain: 0.07 },
    { voice: "clap", div: 4, pattern: ". x . x", gain: 0.12 },
    { voice: "softKick", div: 4, pattern: "x . x .", gain: 0.3 },
    { voice: "pad", div: 16, pattern: "F3+A3+C4 A#2+D3+F3 F3+A3+C4 C3+E3+G3", gain: 0.05 },
    { voice: "organ", div: 8, pattern: "C5 C5 D5 E5 F5 . F5 . | C5 C5 D5 E5 G5 . G5 .", gain: 0.1, level: 1 },
    { voice: "tom", div: 4, pattern: "x x . x", gain: 0.22, level: 1 },
  ],
  sfx: SFX,
};

export const getDiamondDuelSound = defineSuite(DIAMOND_DUEL_SUITE);

/** BGM intensity 1: a big spot — two outs with a runner in scoring position, or a close late game. */
export function duelIntensity(s: GameState): number {
  if (s.phase === "ended") return 0;
  if (s.outs === 2 && (s.bases[1] !== null || s.bases[2] !== null)) return 1;
  return s.inning >= s.options.innings && Math.abs(s.score[0] - s.score[1]) <= 1 ? 1 : 0;
}

/** Sounds for one step — from public fields only, so every device hears the same thing. */
export function duelSoundCues(prev: GameState, next: GameState): DuelCue[] {
  if (prev === next) return [];
  const cues: DuelCue[] = [];
  if (next.phase === "result" && next.last && next.last.no !== prev.last?.no) {
    const r = next.last;
    if (r.play === "HR") cues.push("homer");
    else if (r.play === "1B" || r.play === "2B" || r.play === "3B" || r.play === "BH") cues.push("hit");
    else if (r.play === "K") cues.push("strikeout");
    else if (r.kind === "inplay" || r.kind === "bunt") cues.push("crack", "out");
    else if (r.kind === "foul") cues.push("foul");
    else if (r.kind === "called" || r.kind === "swinging") cues.push("strike");
    else cues.push("ball");
    if (r.steal) cues.push("steal");
    if (r.runs > 0 && r.play !== "HR") cues.push("run");
    if (r.halfOver && !r.gameOver) cues.push("side");
  }
  if (next.phase === "ended" && prev.phase !== "ended") cues.push("victory");
  return cues.slice(0, 3);
}
