import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { YUT_VALUES, type TileKind, type Yut, type YutState } from "./engine";

/**
 * 윷판 대소동 "마당 잔치" (Courtyard Feast) suite — a D-pentatonic folk
 * groove at 96 BPM with a heavy swing (a nod to the 굿거리 lilt): koto as
 * 가야금, flute as 대금, taiko/tom/woodblock as 북·장구. Intensity 1 (someone
 * has a piece left to bring home… or fewer) adds a shakuhachi counter-line.
 *
 * SFX: sticks thrown + clatter, a result sting per 도·개·걸·윷·모·빽도, hop,
 * capture, stack, shortcut, piece home, the four 대소동 tiles, my turn, void,
 * last-3-s tick, timeout, victory.
 */

const RESULT_NOTES: Record<number, string[]> = {
  [-1]: ["A4", "E4"],
  1: ["D5"],
  2: ["D5", "E5"],
  3: ["D5", "E5", "G5"],
  4: ["D5", "E5", "G5", "A5"],
  5: ["D5", "E5", "G5", "A5", "D6"],
};

const SFX = {
  ui: [fx.click(1500, 0.08)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  throw: [fx.whoosh(500, 1800, 0.22, 0.08), fx.click(900, 0.1, 0.25), fx.click(1250, 0.1, 0.3), fx.click(1050, 0.1, 0.36), fx.click(1400, 0.09, 0.41), fx.thud(200, 0.14, 0.3, 0.45)],
  result: (n: number) => {
    const v = YUT_VALUES[n] ?? 1;
    const notes = RESULT_NOTES[v] ?? ["D5"];
    if (v === -1) return [fx.buzz(330, 180, 0.25, 0.08), ...fx.arp("koto", notes, 0.09, 0.4, 0.7)];
    if (v >= 4) return [...fx.arp("koto", notes, 0.06, 0.45, 0.8), { inst: "taiko", note: "D2", at: 0, dur: 0.4, gain: 0.8 }, ...fx.coin(0.32, 2600, 0.1)];
    return fx.arp("koto", notes, 0.07, 0.4, 0.75);
  },
  hop: (n: number) => [{ inst: "woodblock", note: ["D5", "E5", "G5", "A5", "B5"][n % 5], at: 0, dur: 0.12, gain: 0.55 }],
  capture: [...fx.crack(0, 0.4), { inst: "taiko", note: "A1", at: 0, dur: 0.5, gain: 1 }, fx.whoosh(2200, 500, 0.3, 0.1, 0.08)],
  stack: [fx.pop(500, 1100, 0.2), ...fx.chord("koto", ["D5", "A5"], 0.5, 0.6, 0.05)],
  shortcut: [fx.whoosh(600, 2600, 0.3, 0.09), ...fx.arp("flute", ["A5", "D6"], 0.08, 0.3, 0.5)],
  goal: [...fx.arp("koto", ["D5", "G5", "A5", "D6"], 0.06, 0.5, 0.8), ...fx.coin(0.25, 2400, 0.12)],
  tile: (n: number) => {
    const kind = (["bonus", "shield", "trap", "rocket"] as TileKind[])[n];
    if (kind === "bonus") return [...fx.arp("glock", ["D6", "A6", "D7"], 0.06, 0.35, 0.6)];
    if (kind === "shield") return [...fx.chord("bell", ["D5", "A5"], 0.9, 0.5)];
    if (kind === "trap") return [fx.buzz(300, 90, 0.4, 0.12), fx.thud(120, 0.25, 0.4, 0.1)];
    return [fx.whoosh(400, 3000, 0.4, 0.12), ...fx.arp("flute", ["D6", "E6", "A6"], 0.05, 0.25, 0.5)];
  },
  myTurn: fx.arp("flute", ["A5", "D6"], 0.1, 0.35, 0.55),
  void: [fx.buzz(260, 200, 0.25, 0.07)],
  tick: [fx.click(2100, 0.1)],
  timeout: [fx.buzz(330, 200, 0.3, 0.1)],
  victory: [...fx.arp("koto", ["D4", "E4", "G4", "A4", "D5", "E5", "G5", "A5", "D6"], 0.06, 0.6, 0.9), { inst: "taiko", note: "D2", at: 0.55, dur: 0.6, gain: 1 }, ...fx.chord("bell", ["D5", "A5", "D6"], 2.2, 0.55, 0.6)],
} satisfies Record<string, SfxRecipe>;

export type YutCue = keyof typeof SFX | { name: keyof typeof SFX; arg: number };
export const resultCue = (v: Yut): YutCue => ({ name: "result", arg: YUT_VALUES.indexOf(v) });
export const tileCue = (k: TileKind): YutCue => ({ name: "tile", arg: ["bonus", "shield", "trap", "rocket"].indexOf(k) });

export const YUT_PARTY_SUITE: SuiteConfig = {
  bpm: 96,
  swing: 0.3,
  tracks: [
    { voice: "koto", div: 2, pattern: "D5 . E5 . A5 . G5 . | E5 . D5 . B4 . . . | A4 . B4 . D5 . E5 . | D5 . . . - . . . | G5 . A5 . B5 . A5 . | G5 . E5 . D5 . E5 . | A4 . D5 . E5 . G5 . | D5 . . . - . . .", gain: 0.36 },
    { voice: "flute", div: 8, pattern: "A5 . B5 . D6 . B5 . A5 . G5 . E5 . . .", gain: 0.16 },
    { voice: "upright", div: 4, pattern: "D2 . A1 . | D2 . A1 . | G1 . D2 . | A1 . D2 . | G1 . D2 . | E2 . A1 . | G1 . A1 . | D2 . . .", gain: 0.5 },
    { voice: "taiko", div: 2, pattern: "X . . x . . x . | x . . x . x x .", gain: 0.42 },
    { voice: "woodblock", div: 2, pattern: ". x . . x . . x | . x x . x . . x", gain: 0.2 },
    { voice: "shaker", div: 2, pattern: "x . x x . x x .", gain: 0.1 },
    { voice: "shakuhachi", div: 4, pattern: "D6 . . . B5 . . . | A5 . . . G5 . . .", gain: 0.18, level: 1 },
  ],
  sfx: SFX,
};

export const getYutPartySound = defineSuite(YUT_PARTY_SUITE);

/** BGM intensity: 1 once some side has a single piece (or less) left to bring home. */
export function yutIntensity(state: YutState): number {
  if (state.phase === "gameOver") return 0;
  const sides = new Set(state.pieces.map((p) => p.side));
  for (const side of sides) {
    const left = state.pieces.filter((p) => p.side === side && p.pos !== -2).length;
    if (left <= 1) return 1;
  }
  return 0;
}

/** Sounds for one engine step (every client hears the same; hops are played by the board's animation). */
export function yutSoundCues(prev: YutState, next: YutState): YutCue[] {
  if (prev === next) return [];
  const cues: YutCue[] = [];
  for (const e of next.log.filter((x) => x.seq > prev.seq)) {
    if (e.kind === "throw") cues.push("throw", resultCue(e.value!));
    else if (e.kind === "move") {
      if (e.captured) cues.push("capture");
      if (e.stacked) cues.push("stack");
      if (e.shortcut) cues.push("shortcut");
      if (e.finished) cues.push("goal");
    } else if (e.kind === "tile") cues.push(tileCue(e.tile!));
    else if (e.kind === "void") cues.push("void");
    else if (e.kind === "timeout") cues.push("timeout");
    else if (e.kind === "end") cues.push("victory");
  }
  const seen = new Set<string>();
  return cues.filter((c) => {
    const k = typeof c === "string" ? c : `${c.name}:${c.arg}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
