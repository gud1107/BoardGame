import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { ROUNDS, type LunchState } from "./engine";

/**
 * 도시락 가게 "Lunch Rush" suite — a cheerful D-major kalimba/pizzicato tune
 * at 112 BPM over upright bass, woodblock and shaker. Intensity 1 (the last
 * round) adds a glockenspiel line.
 *
 * SFX: card select, card kept, hand passed, round start (deal), round tally,
 * five-colour set, ripe kimchi, order done / failed, hint, last-5-s tick,
 * timeout, final fanfare.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  select: [fx.pop(700, 1500, 0.12)],
  keep: [fx.thud(260, 0.14, 0.22), { inst: "kalimba", note: "A5", at: 0.02, dur: 0.3, gain: 0.6 }],
  pass: [fx.whoosh(1800, 600, 0.22, 0.05)],
  deal: [fx.click(1100, 0.06), fx.click(1300, 0.06, 0.06), fx.click(1200, 0.06, 0.12), fx.click(1400, 0.06, 0.18), ...fx.arp("kalimba", ["D5", "F#5", "A5"], 0.07, 0.3, 0.5)],
  tally: [...fx.coin(0.05, 2200, 0.1), ...fx.arp("vibes", ["D5", "A5", "D6"], 0.08, 0.4, 0.5)],
  set: [...fx.arp("glock", ["D6", "F#6", "A6", "D7"], 0.06, 0.4, 0.7), ...fx.coin(0.2, 2600, 0.12)],
  ripe: [fx.buzz(520, 700, 0.12, 0.06), ...fx.arp("marimba", ["A4", "D5"], 0.07, 0.3, 0.5)],
  orderDone: fx.arp("bell", ["A5", "D6"], 0.08, 0.5, 0.5),
  orderFail: [fx.buzz(300, 200, 0.25, 0.08)],
  hint: fx.arp("glock", ["A5", "E6"], 0.07, 0.3, 0.45),
  tick: [fx.click(2100, 0.1)],
  timeout: [fx.buzz(330, 200, 0.3, 0.1)],
  victory: [...fx.arp("kalimba", ["D5", "F#5", "A5", "D6", "F#6", "A6"], 0.08, 0.6, 0.9), ...fx.chord("bell", ["D5", "F#5", "A5"], 2.2, 0.6, 0.5)],
} satisfies Record<string, SfxRecipe>;

export type LunchCue = keyof typeof SFX;

export const LUNCHBOX_SHOP_SUITE: SuiteConfig = {
  bpm: 112,
  swing: 0.1,
  tracks: [
    { voice: "kalimba", div: 2, pattern: "D5 . F#5 . A5 . F#5 . | E5 . G5 . B5 . . . | F#5 . A5 . D6 . A5 . | G5 . E5 . C#5 . . . | D5 . F#5 . A5 . B5 . | A5 . F#5 . D5 . E5 . | F#5 . E5 . C#5 . A4 . | D5 . . . - . . .", gain: 0.36 },
    { voice: "pizz", div: 4, pattern: "D4 . A4 . | E4 . B4 . | F#4 . A4 . | A3 . C#4 . | D4 . A4 . | G3 . B3 . | A3 . E4 . | D4 . A3 .", gain: 0.3 },
    { voice: "upright", div: 4, pattern: "D2 . A1 . | E2 . B1 . | F#2 . A1 . | A1 . E2 . | D2 . A1 . | G1 . D2 . | A1 . E2 . | D2 . A1 .", gain: 0.5 },
    { voice: "woodblock", div: 4, pattern: ". . x . . . x x", gain: 0.22 },
    { voice: "softKick", div: 4, pattern: "x . . . x . . .", gain: 0.45 },
    { voice: "shaker", div: 2, pattern: "x x x x x x x x", gain: 0.12 },
    { voice: "glock", div: 4, pattern: "D6 . . . A5 . . . | B5 . . . A5 . . .", gain: 0.18, level: 1 },
  ],
  sfx: SFX,
};

export const getLunchboxShopSound = defineSuite(LUNCHBOX_SHOP_SUITE);

/** BGM intensity: 1 in the last round. */
export function lunchIntensity(state: LunchState): number {
  return state.phase === "draft" && state.round >= ROUNDS ? 1 : 0;
}

/** Sounds for one engine step (all clients hear the same thing). */
export function lunchSoundCues(prev: LunchState, next: LunchState, viewerSeat?: number): LunchCue[] {
  if (prev === next) return [];
  const cues: LunchCue[] = [];
  const fresh = next.log.filter((e) => e.seq > prev.seq);
  if (fresh.some((e) => e.kind === "timeout")) cues.push("timeout");
  if (next.step !== prev.step && next.phase === "draft") cues.push(next.round !== prev.round ? "deal" : "pass");
  if (next.history.length > prev.history.length) {
    cues.push("tally");
    const sc = next.history[next.history.length - 1].scores[viewerSeat ?? 0];
    if (sc) {
      if (sc.sets) cues.push("set");
      if (sc.kimchi >= 9) cues.push("ripe");
      if (sc.orders.some((o) => o.met)) cues.push("orderDone");
      if (sc.orders.some((o) => !o.met)) cues.push("orderFail");
    }
  }
  if (prev.phase !== "gameOver" && next.phase === "gameOver") cues.push("victory");
  return [...new Set(cues)];
}
