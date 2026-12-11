import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { ROUNDS, toppingOf, type TrickState } from "./engine";

/**
 * 야식 트릭 "Midnight Delivery" suite — a late-night lo-fi jazz loop at 84 BPM:
 * electric-piano ii-V-I-VI chords over walking upright bass, brushes, rim and
 * vinyl crackle. Intensity 1 (the last round) adds a vibraphone melody.
 *
 * SFX: card select, card played, bid locked, bids revealed, trick won (mine) /
 * taken by someone else, trump cut, round deal, exact bid / missed bid, hint,
 * last-5-s tick, timeout, final fanfare.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  select: [fx.pop(600, 1300, 0.12)],
  play: [fx.cardSlide(0, 0.14), fx.thud(220, 0.1, 0.16, 0.05)],
  bid: [fx.pop(500, 1000, 0.14), { inst: "vibes", note: "A5", at: 0.03, dur: 0.35, gain: 0.5 }],
  reveal: fx.arp("epiano", ["D4", "F4", "A4", "C5"], 0.06, 0.6, 0.6),
  trickWin: [...fx.coin(0, 2200, 0.1), ...fx.arp("vibes", ["C5", "E5", "G5"], 0.06, 0.4, 0.55)],
  trickTaken: [fx.cardSlide(0, 0.1), fx.whoosh(1400, 500, 0.2, 0.05, 0.04)],
  trump: [fx.whoosh(500, 2000, 0.18, 0.08), ...fx.chord("brass", ["D4", "A4"], 0.3, 0.35, 0.05)],
  deal: [fx.cardSlide(0, 0.1), fx.cardSlide(0.07, 0.1), fx.cardSlide(0.14, 0.1), ...fx.arp("epiano", ["G4", "B4", "D5"], 0.08, 0.4, 0.45)],
  exact: [...fx.arp("bell", ["C5", "E5", "G5", "C6"], 0.07, 0.5, 0.6), ...fx.coin(0.25, 2600, 0.12)],
  miss: [fx.buzz(300, 190, 0.25, 0.07)],
  hint: fx.arp("vibes", ["E5", "B5"], 0.07, 0.3, 0.45),
  tick: [fx.click(2100, 0.1)],
  timeout: [fx.buzz(330, 200, 0.3, 0.1)],
  victory: [...fx.arp("epiano", ["C4", "E4", "G4", "B4", "D5", "G5"], 0.08, 0.7, 0.8), ...fx.chord("vibes", ["C5", "E5", "G5", "B5"], 2.2, 0.6, 0.5)],
} satisfies Record<string, SfxRecipe>;

export type TrickCue = keyof typeof SFX;

export const MIDNIGHT_TRICK_SUITE: SuiteConfig = {
  bpm: 84,
  swing: 0.18,
  tracks: [
    { voice: "epiano", div: 8, pattern: "D4+F4+A4+C5 - | G3+B3+D4+F4 - | C4+E4+G4+B4 - | A3+C#4+E4+G4 -", gain: 0.3 },
    { voice: "upright", div: 4, pattern: "D2 . A2 C3 | G2 . D2 F2 | C2 . G2 E2 | A1 . E2 C#2", gain: 0.5 },
    { voice: "brush", div: 4, pattern: "x x x x", gain: 0.35 },
    { voice: "rim", div: 4, pattern: ". x . x", gain: 0.15 },
    { voice: "softKick", div: 4, pattern: "x . . . x . . .", gain: 0.35 },
    { voice: "crackle", div: 1, pattern: "x . . x . . . x . x . . . . x .", gain: 0.5 },
    { voice: "vibes", div: 2, pattern: "A4 . C5 . F5 . E5 . | D5 . B4 . G4 . . . | E5 . G5 . B5 . G5 . | E5 . C#5 . A4 . . .", gain: 0.22, level: 1 },
  ],
  sfx: SFX,
};

export const getMidnightTrickSound = defineSuite(MIDNIGHT_TRICK_SUITE);

/** BGM intensity: 1 in the last round. */
export function trickIntensity(state: TrickState): number {
  return state.phase !== "gameOver" && state.round >= ROUNDS ? 1 : 0;
}

/** Sounds for one engine step (all clients hear the same thing, plus the viewer's own win/miss). */
export function trickSoundCues(prev: TrickState, next: TrickState, viewerSeat?: number): TrickCue[] {
  if (prev === next) return [];
  const cues: TrickCue[] = [];
  const fresh = next.log.filter((e) => e.seq > prev.seq);
  if (fresh.some((e) => e.kind === "timeout")) cues.push("timeout");
  if (prev.phase === "bid" && next.phase === "play") cues.push("reveal");
  else if (prev.phase === "bid" && next.bids.filter((b) => b !== null).length > prev.bids.filter((b) => b !== null).length) cues.push("bid");
  if (next.trick.length > prev.trick.length) cues.push("play");
  const trick = fresh.find((e) => e.kind === "trick");
  if (trick) {
    cues.push("play", trick.seat === viewerSeat ? "trickWin" : "trickTaken");
    const top = toppingOf(prev);
    const lead = prev.trick[0]?.card.suit;
    if (top.trump && trick.card?.suit === top.trump && lead !== top.trump) cues.push("trump");
  }
  if (next.history.length > prev.history.length) {
    const h = next.history[next.history.length - 1];
    const seat = viewerSeat ?? 0;
    if (h.bids[seat] !== undefined) cues.push(h.bids[seat] === h.taken[seat] ? "exact" : "miss");
    if (next.phase !== "gameOver") cues.push("deal");
  }
  if (prev.phase !== "gameOver" && next.phase === "gameOver") cues.push("victory");
  return [...new Set(cues)];
}
