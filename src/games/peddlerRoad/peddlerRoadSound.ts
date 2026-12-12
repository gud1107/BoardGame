import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { PeddlerState } from "./engine";

/**
 * 보부상 장돌림 "Five-Day Market" suite — a walking-pace road song at 96 BPM
 * in D major pentatonic: koto picking over an upright-bass stroll, a
 * woodblock like straw sandals on the road. Intensity 1 (the last round)
 * adds a flute line.
 *
 * SFX: select, walk, sale (coins), big sale, buy, ledger strike, extra draw,
 * my turn, turn passes, hint, last-5-s tick, timeout, 장날 bell, last round,
 * final fanfare.
 */

const SFX = {
  ui: [fx.click(1400, 0.08)],
  select: [fx.pop(520, 1100, 0.12)],
  walk: [fx.thud(220, 0.12, 0.18), fx.thud(200, 0.12, 0.16, 0.14), fx.thud(220, 0.12, 0.14, 0.28)],
  sell: [...fx.coin(0, 2400, 0.12), ...fx.coin(0.08, 2900, 0.1)],
  bigSale: [...fx.coin(0, 2400, 0.13), ...fx.coin(0.07, 2900, 0.12), ...fx.coin(0.14, 3300, 0.11), ...fx.arp("koto", ["D5", "F#5", "A5", "D6"], 0.06, 0.45, 0.5)],
  buy: [fx.cardSlide(0, 0.12), fx.click(900, 0.1, 0.05)],
  trash: [fx.whoosh(1400, 400, 0.25, 0.08), fx.click(600, 0.1, 0.1)],
  draw: [fx.cardSlide(0, 0.1), fx.cardSlide(0.08, 0.09)],
  myTurn: fx.arp("koto", ["A4", "D5", "E5", "A5"], 0.06, 0.5, 0.55),
  turn: [fx.click(800, 0.09)],
  hint: fx.arp("glock", ["E5", "B5"], 0.07, 0.3, 0.45),
  tick: [fx.click(2100, 0.1)],
  timeout: [fx.buzz(300, 200, 0.3, 0.1)],
  fair: fx.arp("bell", ["D5", "A5", "D6"], 0.12, 0.6, 0.5),
  last: [fx.thud(90, 0.4, 0.4), ...fx.chord("brass", ["D4", "A4", "D5"], 0.9, 0.4, 0.05)],
  victory: [...fx.arp("koto", ["D4", "E4", "F#4", "A4", "B4", "D5", "E5", "F#5", "A5"], 0.07, 0.7, 0.8), ...fx.chord("choir", ["D3", "A3", "D4", "F#4"], 2.2, 0.5, 0.6)],
} satisfies Record<string, SfxRecipe>;

export type PeddlerCue = keyof typeof SFX;

export const PEDDLER_ROAD_SUITE: SuiteConfig = {
  bpm: 96,
  swing: 0.08,
  tracks: [
    { voice: "koto", div: 4, pattern: "D5 . A4 B4 | D5 E5 . D5 | F#5 . E5 D5 | B4 . A4 .", gain: 0.24 },
    { voice: "upright", div: 2, pattern: "D2 A2 D3 A2 | G2 D3 G2 A2 | D2 A2 B2 A2 | G2 . A2 .", gain: 0.36 },
    { voice: "woodblock", div: 4, pattern: "x . x . x . x . | x . x . x . . x", gain: 0.18 },
    { voice: "shaker", div: 4, pattern: ". x . x . x . x", gain: 0.12 },
    { voice: "flute", div: 2, pattern: "A5 . F#5 . | E5 . D5 E5 | F#5 . A5 . | B5 . A5 .", gain: 0.18, level: 1 },
  ],
  sfx: SFX,
};

export const getPeddlerRoadSound = defineSuite(PEDDLER_ROAD_SUITE);

/** BGM intensity: 1 in the last round. */
export function peddlerIntensity(state: PeddlerState): number {
  return state.phase !== "gameOver" && state.lastRound ? 1 : 0;
}

/** Sounds for one engine step (all clients hear the same thing, plus the viewer's own turn chime). */
export function peddlerSoundCues(prev: PeddlerState, next: PeddlerState, viewerSeat?: number): PeddlerCue[] {
  if (prev === next) return [];
  const cues: PeddlerCue[] = [];
  for (const e of next.log.filter((x) => x.seq > prev.seq)) {
    if (e.kind === "timeout") cues.push("timeout");
    else if (e.kind === "move") cues.push("walk");
    else if (e.kind === "sell") cues.push((e.n ?? 0) >= 6 ? "bigSale" : "sell");
    else if (e.kind === "buy") cues.push("buy");
    else if (e.kind === "trash") cues.push("trash");
    else if (e.kind === "draw" && e.seat === viewerSeat) cues.push("draw");
    else if (e.kind === "fair" && prev.seq > 0) cues.push("fair");
    else if (e.kind === "last") cues.push("last");
    else if (e.kind === "turn") cues.push(e.seat === viewerSeat ? "myTurn" : "turn");
  }
  if (prev.phase !== "gameOver" && next.phase === "gameOver") cues.push("victory");
  return [...new Set(cues)];
}
