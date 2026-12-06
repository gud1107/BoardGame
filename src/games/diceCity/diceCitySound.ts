import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { ROUNDS, type CityState } from "./engine";

/**
 * 주사위 도시계획 "Blueprint Morning" suite — a bright F-major marimba groove
 * at 108 BPM over electric-piano chords, upright bass, soft kick, rim and
 * shaker. Intensity 1 (the last three rounds) adds glockenspiel sparkle.
 *
 * SFX: dice roll, die pick, building placed (pitch by type), undo, build
 * confirmed, round start, public goal reached, 🔧 permit, hint, last-5-s
 * tick, timeout, invalid tap, final fanfare.
 */

const PLACE_NOTE: Record<string, string> = { house: "C5", park: "E5", shop: "G5", factory: "C4", plaza: "A5" };

const SFX = {
  ui: [fx.click(1500, 0.08)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  roll: [fx.click(900, 0.06), fx.click(1300, 0.06, 0.07), fx.click(1100, 0.06, 0.14), fx.click(1500, 0.06, 0.21), fx.thud(180, 0.15, 0.3, 0.28)],
  pick: [fx.pop(600, 1400, 0.12)],
  place: (n: number) => [fx.thud(220, 0.18, 0.25), { inst: "marimba", note: Object.values(PLACE_NOTE)[n] ?? "C5", at: 0.02, dur: 0.35, gain: 0.7 }],
  undo: [fx.whoosh(2400, 700, 0.18, 0.05)],
  confirm: fx.arp("epiano", ["F4", "A4", "C5"], 0.06, 0.4, 0.6),
  round: [fx.whoosh(700, 2200, 0.25, 0.06), ...fx.arp("marimba", ["C5", "F5"], 0.08, 0.3, 0.5)],
  goal: [...fx.arp("glock", ["C6", "E6", "G6", "C7"], 0.06, 0.4, 0.7), ...fx.coin(0.2, 2400, 0.12)],
  permit: [fx.click(2200, 0.08), ...fx.arp("vibes", ["A5", "D6"], 0.07, 0.3, 0.5)],
  hint: fx.arp("glock", ["G5", "D6"], 0.07, 0.3, 0.45),
  tick: [fx.click(2100, 0.1)],
  timeout: [fx.buzz(330, 200, 0.3, 0.1)],
  victory: [...fx.arp("marimba", ["F4", "A4", "C5", "F5", "A5", "C6"], 0.08, 0.6, 0.9), ...fx.chord("bell", ["F5", "A5", "C6"], 2.2, 0.6, 0.5)],
} satisfies Record<string, SfxRecipe>;

export type CityCue = keyof typeof SFX | { name: keyof typeof SFX; arg: number };
export const placeCue = (type: string): CityCue => ({ name: "place", arg: Math.max(0, Object.keys(PLACE_NOTE).indexOf(type)) });

export const DICE_CITY_SUITE: SuiteConfig = {
  bpm: 108,
  swing: 0.08,
  tracks: [
    { voice: "marimba", div: 2, pattern: "F5 . A5 . C6 . A5 . | G5 . E5 . C5 . . . | D5 . F5 . A5 . F5 . | E5 . G5 . C6 . . . | F5 . A5 . C6 . D6 . | C6 . A5 . F5 . G5 . | A5 . G5 . E5 . C5 . | F5 . . . - . . .", gain: 0.38 },
    { voice: "epiano", div: 8, pattern: "F3+A3+C4+E4 C3+E3+G3+B3 D3+F3+A3+C4 C3+E3+G3+B3 Bb2+D3+F3+A3 F3+A3+C4+E4 G3+Bb3+D4+F4 C3+E3+G3+Bb3", gain: 0.2 },
    { voice: "upright", div: 4, pattern: "F1 . C2 . | C2 . G1 . | D2 . A1 . | C2 . G1 . | Bb1 . F2 . | F1 . C2 . | G1 . D2 . | C2 . E2 .", gain: 0.55 },
    { voice: "softKick", div: 4, pattern: "x . . . x . . .", gain: 0.5 },
    { voice: "rim", div: 4, pattern: ". . x . . . x .", gain: 0.26 },
    { voice: "shaker", div: 2, pattern: "x x x x x x x x", gain: 0.13 },
    { voice: "glock", div: 4, pattern: "C6 . . . A5 . . . | D6 . . . C6 . . .", gain: 0.18, level: 1 },
  ],
  sfx: SFX,
};

export const getDiceCitySound = defineSuite(DICE_CITY_SUITE);

/** BGM intensity: 1 in the last three rounds. */
export function cityIntensity(state: CityState): number {
  return state.phase === "build" && state.round > ROUNDS - 3 ? 1 : 0;
}

/** Sounds for one engine step (all clients hear the same thing). */
export function citySoundCues(prev: CityState, next: CityState): CityCue[] {
  if (prev === next) return [];
  const cues: CityCue[] = [];
  const fresh = next.log.filter((e) => e.seq > prev.seq);
  for (const e of fresh) {
    if (e.kind === "goal") cues.push("goal");
    else if (e.kind === "timeout") cues.push("timeout");
  }
  if (next.round !== prev.round && next.phase === "build") cues.push("roll");
  if (prev.phase !== "gameOver" && next.phase === "gameOver") cues.push("victory");
  const seen = new Set<string>();
  return cues.filter((c) => {
    const k = typeof c === "string" ? c : `${c.name}:${c.arg}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
