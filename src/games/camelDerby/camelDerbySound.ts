import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { CAMEL_IDS, locate, TRACK, type DerbyState } from "./engine";

/**
 * 낙타 경주 도박장 "Desert Derby Gallop" suite — A phrygian-dominant
 * (A B♭ C♯ D E F G) at 126 BPM: a galloping mandolin/oud riff over a
 * doum-tek-tek hoofbeat, a drone bass and camel-bell triangle. Once any camel
 * reaches the home stretch (space 13+) intensity 1 adds a brass fanfare line
 * and a busier shaker — the crowd smells the finish.
 *
 * SFX: dice rattle in the jar, hoof clops (one per space), a stack "pop" when a
 * camel lands on another, 🌴 splash, 🏜️ shimmer, ticket slide + coin, tile thud,
 * a face-down card, leg-end gong + coin shower, coin gain / loss, weather gust,
 * 💡 hint, last-5-s tick, timeout, finish-line fanfare (the my-turn chime is MyTurnOverlay's).
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  hint: fx.arp("mandolin", ["A4", "C#5", "E5"], 0.06, 0.35, 0.7),
  roll: [fx.click(800, 0.07), fx.click(1200, 0.07, 0.06), fx.click(950, 0.07, 0.12), fx.click(1400, 0.06, 0.18), fx.click(1050, 0.06, 0.24), fx.thud(170, 0.16, 0.35, 0.32)],
  gallop: (n: number) => Array.from({ length: Math.max(1, Math.min(6, n)) * 2 }, (_, i) => ({ inst: i % 2 ? "tek" : "doum", note: 1, at: 0.35 + i * 0.11, gain: i % 2 ? 0.45 : 0.6 })),
  stack: [fx.pop(500, 1200, 0.18), { inst: "woodblock", note: 1, at: 0.05, gain: 0.6 }],
  oasis: [fx.whoosh(600, 2600, 0.3, 0.1), ...fx.arp("harp", ["E5", "A5", "C#6"], 0.05, 0.4, 0.6).map((p) => ({ ...p, at: (p.at ?? 0) + 0.1 }))],
  mirage: [fx.whoosh(3000, 500, 0.4, 0.08), ...fx.arp("vibes", ["F5", "D5", "Bb4"], 0.07, 0.4, 0.55).map((p) => ({ ...p, at: (p.at ?? 0) + 0.08 }))],
  ticket: [fx.cardSlide(0, 0.12), ...fx.coin(0.1, 2600, 0.08)],
  tile: [fx.thud(150, 0.22, 0.4), fx.cardSlide(0.02, 0.08)],
  finalBet: [fx.cardSlide(0, 0.1), fx.click(700, 0.06, 0.12)],
  legEnd: [{ inst: "gong", note: 1, gain: 0.7 }, ...[0.15, 0.25, 0.33, 0.4, 0.46].flatMap((at, i) => fx.coin(at, 2400 + i * 200, 0.08))],
  gain: [...fx.coin(0, 2600, 0.12), ...fx.coin(0.08, 3000, 0.1)],
  loss: [fx.buzz(300, 180, 0.25, 0.08)],
  weather: [fx.whoosh(500, 2400, 0.5, 0.1), { inst: "triangle", note: 1, at: 0.25, gain: 0.5 }],
  tick: [fx.click(2100, 0.1)],
  timeout: [fx.buzz(330, 200, 0.3, 0.1)],
  victory: [{ inst: "gong", note: 1 }, ...fx.arp("brass", ["A4", "C#5", "E5", "A5"], 0.09, 0.6, 0.8).map((p) => ({ ...p, at: (p.at ?? 0) + 0.15 })), ...fx.chord("strings", ["A4", "C#5", "E5"], 2, 0.6, 0.6)],
} satisfies Record<string, SfxRecipe>;

export type DerbyCue = keyof typeof SFX | { name: keyof typeof SFX; arg: number };

export const CAMEL_DERBY_SUITE: SuiteConfig = {
  bpm: 126,
  swing: 0.12,
  tracks: [
    { voice: "mandolin", div: 2, pattern: "A4 Bb4 C#5 D5 E5 . D5 C#5 | Bb4 . A4 . . . E4 . | F4 G4 A4 Bb4 C#5 . Bb4 A4 | G4 F4 E4 . A4 . . .", gain: 0.5 },
    { voice: "oud", div: 4, pattern: "A3 . E3 . | Bb3 . A3 . | F3 . G3 . | A3 . . .", gain: 0.45 },
    { voice: "doum", pattern: "X . . x . . X . . x . . X . x .", gain: 0.55 },
    { voice: "tek", pattern: ". x x . x x . x x . x x . x x x", gain: 0.45 },
    { voice: "bass", div: 16, pattern: "A1 A1 Bb1 A1", gain: 0.45 },
    { voice: "triangle", div: 8, pattern: "x . . . x . . .", gain: 0.35 },
    { voice: "brass", div: 4, pattern: "A4 - C#5 - | E5 - D5 C#5 | Bb4 - - A4 | A4 - - .", gain: 0.32, level: 1 },
    { voice: "shaker", pattern: "x x X x x x X x x x X x x x X x", gain: 0.5, level: 1 },
  ],
  sfx: SFX,
};

export const getCamelDerbySound = defineSuite(CAMEL_DERBY_SUITE);

/** BGM intensity: 1 once a camel is in the home stretch. */
export function derbyIntensity(state: DerbyState): number {
  if (state.phase !== "play") return 0;
  return CAMEL_IDS.some((c) => locate(state.spaces, c).space >= TRACK - 3) ? 1 : 0;
}

/** Sounds for one engine step (all clients hear the same thing; coin cues are the viewer's own). */
export function derbySoundCues(prev: DerbyState, next: DerbyState, viewerSeat: number): DerbyCue[] {
  if (prev === next) return [];
  const cues: DerbyCue[] = [];
  const fresh = next.log.filter((e) => e.seq > prev.seq);
  for (const e of fresh) {
    switch (e.kind) {
      case "roll":
        cues.push("roll");
        if (next.lastMove) {
          cues.push({ name: "gallop", arg: next.lastMove.steps });
          if (next.lastMove.tile) cues.push(next.lastMove.tile.side);
          else if ((next.spaces[next.lastMove.to]?.length ?? 0) > next.lastMove.group.length) cues.push("stack");
        }
        break;
      case "legBet":
        cues.push("ticket");
        break;
      case "tile":
        cues.push("tile");
        break;
      case "finalBet":
        cues.push("finalBet");
        break;
      case "legScore":
        cues.push("legEnd");
        break;
      case "leg":
        if ((e.n ?? 1) > 1) cues.push("weather");
        break;
      case "timeout":
        cues.push("timeout");
        break;
    }
  }
  const mine = next.players[viewerSeat]?.coins ?? 0;
  const before = prev.players[viewerSeat]?.coins ?? 0;
  if (next.phase === "gameOver" && prev.phase !== "gameOver") cues.push("victory");
  else if (mine > before && fresh.some((e) => e.kind === "legScore" || e.kind === "tileHit")) cues.push("gain");
  else if (mine < before) cues.push("loss");
  const seen = new Set<string>();
  return cues.filter((c) => {
    const k = typeof c === "string" ? c : `${c.name}:${c.arg}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
