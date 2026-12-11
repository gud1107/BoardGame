import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { overChance, type GameState, type Seat } from "./engine";

/**
 * 탕약 달이기 "Simmering Clinic" suite — a cosy G-major pentatonic shuffle at
 * 84 BPM: koto + flute melody over an upright bass, marimba off-beats, brushes
 * and a soft shaker like bubbling broth. Intensity 1 (my next herb could boil
 * the pot over with ≥30%) adds low strings and a timpani heartbeat.
 *
 * SFX: herb plop (brighter for strong herbs), poison hiss, honey/coin clink,
 * 🔥 fire off, 💥 boil-over, decide chime, last-5-s tick, day result,
 * shop purchase, final fanfare.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  plop: (p: number) => [fx.pop(260, 520 + Math.min(10, p) * 50, 0.2), { inst: "marimba", note: p >= 6 ? "D6" : p >= 3 ? "B5" : "G5", at: 0.03, dur: 0.3, gain: 0.55 }],
  poison: [fx.whoosh(3000, 900, 0.35, 0.08), ...fx.chord("strings", ["G2", "C#3"], 0.5, 0.3, 0.04)],
  coin: [...fx.coin(0, 2400, 0.1), ...fx.coin(0.06, 2900, 0.09)],
  stop: [fx.whoosh(1400, 400, 0.3, 0.07), ...fx.arp("koto", ["D5", "G4"], 0.08, 0.35, 0.55)],
  over: [fx.crack(0, 0.35)[0], fx.thud(70, 0.6, 0.55, 0.03), fx.whoosh(500, 3500, 0.7, 0.14, 0.05), ...fx.chord("strings", ["G2", "C#3", "G3"], 1.1, 0.4, 0.08), { inst: "timpani", note: "G1", at: 0.1, dur: 0.6, gain: 0.8 }],
  decide: fx.arp("koto", ["G5", "B5", "D6"], 0.07, 0.4, 0.6),
  tick: [fx.click(2100, 0.1)],
  day: [...fx.coin(0, 2200, 0.1), ...fx.coin(0.08, 2600, 0.1), ...fx.chord("koto", ["G4", "D5", "G5"], 0.9, 0.5, 0.1)],
  buy: [...fx.arp("kalimba", ["B5", "D6", "G6"], 0.06, 0.35, 0.6), ...fx.coin(0.05, 2600, 0.1)],
  victory: [...fx.arp("flute", ["G5", "A5", "B5", "D6", "E6", "G6"], 0.08, 0.6, 0.8), ...fx.chord("bell", ["G5", "B5", "D6", "G6"], 2.2, 0.6, 0.5)],
} satisfies Record<string, SfxRecipe>;

export type BrewCue = keyof typeof SFX | { name: keyof typeof SFX; arg: number };

export const HERBAL_BREW_SUITE: SuiteConfig = {
  bpm: 84,
  swing: 0.12,
  tracks: [
    { voice: "koto", div: 2, pattern: "G5 . A5 . B5 . D6 . | B5 . A5 . G5 . . . | E5 . G5 . A5 . B5 . | A5 . G5 . E5 . . . | G5 . A5 . B5 . D6 . | E6 . D6 . B5 . A5 . | B5 . A5 . G5 . E5 . | G5 . . . - . . .", gain: 0.34 },
    { voice: "flute", div: 4, pattern: ". . D6 . | . . B5 . | . . A5 . | . . G5 . | . . D6 . | . . E6 . | . . B5 . | . . G5 .", gain: 0.16 },
    { voice: "upright", div: 4, pattern: "G2 . D3 . | G2 . D3 . | C3 . G2 . | C3 . G2 . | E2 . B2 . | E2 . B2 . | D2 . A2 . | D2 . F#2 .", gain: 0.5 },
    { voice: "marimba", div: 4, pattern: ". B4 . D5 . B4 . D5", gain: 0.18 },
    { voice: "brush", div: 4, pattern: "x . x . x . x .", gain: 0.16 },
    { voice: "shaker", div: 2, pattern: ". x . x . x . x", gain: 0.1 },
    { voice: "strings", div: 8, pattern: "G3+B3+D4 C3+E3+G3 E3+G3+B3 D3+F#3+A3", gain: 0.2, level: 1 },
    { voice: "timpani", div: 4, pattern: "G2 . G2 . . . . .", gain: 0.32, level: 1 },
  ],
  sfx: SFX,
};

export const getHerbalBrewSound = defineSuite(HERBAL_BREW_SUITE);

/** BGM intensity: 1 while my next herb could boil my pot over with ≥30%. */
export function brewIntensity(state: GameState, me: Seat): number {
  if (state.phase !== "brew" || state.status[me] !== "brewing") return 0;
  return overChance(state.remaining[me] ?? [], state.pots[me] ?? []) >= 0.3 ? 1 : 0;
}

/** Sounds for one engine step, from my seat's point of view. */
export function brewSoundCuesFor(me: Seat) {
  return (prev: GameState, next: GameState): BrewCue[] => {
    if (prev === next || prev.stage === next.stage) return [];
    const cues: BrewCue[] = [];
    const rec = next.last;
    if (rec && prev.last !== rec && next.phase === "brew") {
      const mine = rec.draws.filter((d) => d.seat === me).flatMap((d) => d.herbs);
      const last = mine[mine.length - 1];
      if (rec.over.includes(me)) cues.push("over");
      else if (last?.k === "poison") cues.push("poison");
      else if (last) cues.push({ name: "plop", arg: last.k === "ginseng" || last.k === "aconite" ? 7 : last.k === "reishi" || last.k === "angelica" ? 4 : 1 });
      if (mine.some((h) => h.k === "honey")) cues.push("coin");
      if (rec.stopped.includes(me)) cues.push("stop");
    }
    if (prev.phase === "brew" && next.phase !== "brew") {
      const h = next.history[next.history.length - 1];
      if (h?.seats[me]?.over && prev.status[me] !== "over") cues.push("over");
      cues.push(next.phase === "ended" ? "victory" : "day");
    }
    if (prev.phase === "shop" && next.phase === "brew" && (next.boughtLog[next.boughtLog.length - 1]?.[me]?.length ?? 0) > 0) cues.push("buy");
    const seen = new Set<string>();
    return cues.filter((c) => {
      const k = typeof c === "string" ? c : `${c.name}:${c.arg}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };
}

