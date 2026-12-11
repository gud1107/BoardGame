import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { collapseChance, type GameState } from "./engine";

/**
 * 도깨비 동굴 "Goblin Lantern" suite — a sneaky D-minor cave walk at 92 BPM:
 * koto + kalimba melody over a pizzicato bass, woodblock and soft taiko, with
 * a shaker like dripping water. Intensity 1 (a deadly card could turn up next
 * at ≥20%) adds low strings and a heartbeat timpani.
 *
 * SFX: 💎 gems (brighter for big cards), 🔨 뚝딱, relic shimmer, first-seen
 * hazard warning, path pick-up coins, solo relic jackpot fanfare, 💥 collapse, 🧧 talisman, 🏃 walking back, decide chime,
 * last-5-s tick, night result, final fanfare.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  gem: (v: number) => [...fx.coin(0, 1800 + Math.min(15, v) * 80, 0.1), ...(v >= 9 ? fx.coin(0.07, 2600 + v * 40, 0.1) : []), { inst: "kalimba", note: v >= 9 ? "A5" : v >= 5 ? "F5" : "D5", at: 0.02, dur: 0.35, gain: 0.6 }],
  bonk: [fx.thud(120, 0.25, 0.5), { inst: "taiko", note: "D2", dur: 0.4, gain: 0.8 }, ...fx.arp("glock", ["D6", "F6", "A6", "D7"], 0.05, 0.3, 0.5)],
  relic: [...fx.arp("bell", ["A5", "D6", "F6", "A6"], 0.08, 0.8, 0.5), fx.whoosh(2000, 5000, 0.4, 0.05)],
  warn: [fx.thud(90, 0.3, 0.35), ...fx.chord("strings", ["D3", "G#3"], 0.6, 0.35, 0.05)],
  collapse: [fx.crack(0, 0.5)[0], fx.thud(60, 0.7, 0.6, 0.05), fx.buzz(220, 60, 0.8, 0.12, 0.08), ...fx.chord("strings", ["D2", "G#2", "D3"], 1.2, 0.45, 0.1), { inst: "taiko", note: "A1", at: 0.15, dur: 0.6, gain: 0.9 }],
  pickup: [...fx.coin(0, 2000, 0.12), ...fx.coin(0.06, 2400, 0.12), ...fx.coin(0.12, 2800, 0.1), ...fx.arp("koto", ["D5", "A5"], 0.08, 0.35, 0.5)],
  jackpot: [...fx.arp("kalimba", ["D5", "F5", "A5", "D6", "F6"], 0.06, 0.5, 0.8), ...fx.chord("bell", ["D5", "A5", "D6"], 1.4, 0.5, 0.25), ...fx.coin(0.1, 2600, 0.12), ...fx.coin(0.2, 3000, 0.12), fx.whoosh(1500, 5000, 0.45, 0.06)],
  talisman: [...fx.arp("vibes", ["D5", "F5", "A5", "D6"], 0.06, 0.4, 0.6), fx.whoosh(600, 3000, 0.35, 0.08)],
  leave: [fx.whoosh(1600, 500, 0.3, 0.08), ...fx.arp("koto", ["A4", "D5"], 0.08, 0.35, 0.6)],
  decide: fx.arp("koto", ["D5", "F5", "A5"], 0.07, 0.4, 0.6),
  tick: [fx.click(2100, 0.1)],
  timeout: [fx.buzz(330, 200, 0.3, 0.1)],
  night: [...fx.coin(0, 2200, 0.1), ...fx.coin(0.08, 2600, 0.1), ...fx.chord("koto", ["D4", "A4", "D5"], 0.9, 0.5, 0.1)],
  victory: [...fx.arp("kalimba", ["D5", "F5", "A5", "D6", "F6", "A6"], 0.08, 0.6, 0.9), ...fx.chord("bell", ["D5", "F5", "A5", "D6"], 2.2, 0.6, 0.5)],
} satisfies Record<string, SfxRecipe>;

export type CaveCue = keyof typeof SFX | { name: keyof typeof SFX; arg: number };

export const DOKKAEBI_CAVE_SUITE: SuiteConfig = {
  bpm: 92,
  swing: 0.08,
  tracks: [
    { voice: "koto", div: 2, pattern: "D5 . F5 . A5 . G5 . | F5 . E5 . D5 . . . | C5 . E5 . G5 . F5 . | E5 . D5 . C5 . . . | D5 . F5 . A5 . C6 . | A5 . G5 . F5 . E5 . | F5 . E5 . D5 . C#5 . | D5 . . . - . . .", gain: 0.36 },
    { voice: "kalimba", div: 4, pattern: ". . A5 . | . . F5 . | . . G5 . | . . E5 . | . . A5 . | . . C6 . | . . A5 . | . . D5 .", gain: 0.22 },
    { voice: "pizz", div: 4, pattern: "D2 . A2 . | D2 . A2 . | C2 . G2 . | C2 . G2 . | Bb1 . F2 . | Bb1 . F2 . | A1 . E2 . | A1 . C#2 .", gain: 0.55 },
    { voice: "woodblock", div: 4, pattern: ". x . . . x . x", gain: 0.22 },
    { voice: "taiko", div: 4, pattern: "x . . . . . . .", gain: 0.3 },
    { voice: "shaker", div: 2, pattern: "x . . x . . x .", gain: 0.12 },
    { voice: "strings", div: 8, pattern: "D3+F3+A3 C3+E3+G3 Bb2+D3+F3 A2+C#3+E3", gain: 0.2, level: 1 },
    { voice: "timpani", div: 4, pattern: "D2 . D2 . . . . .", gain: 0.35, level: 1 },
  ],
  sfx: SFX,
};

export const getDokkaebiCaveSound = defineSuite(DOKKAEBI_CAVE_SUITE);

/** BGM intensity: 1 while the next card could collapse the cave with ≥20%. */
export function caveIntensity(state: GameState): number {
  return state.phase === "choose" && collapseChance(state) >= 0.2 ? 1 : 0;
}

/** Sounds for one engine step (all clients hear the same thing). */
export function caveSoundCues(prev: GameState, next: GameState): CaveCue[] {
  if (prev === next || prev.stage === next.stage) return [];
  const cues: CaveCue[] = [];
  const rec = next.last;
  if (rec && prev.last !== rec) {
    if (rec.relicsTaken.length > 0) cues.push("jackpot");
    else if (rec.leaveShare > 0) cues.push("pickup");
    else if (rec.leavers.length > 0) cues.push("leave");
    const c = rec.card;
    if (rec.bust) {
      cues.push("collapse");
      if (rec.saved.length > 0) cues.push("talisman");
    } else if (c?.kind === "gem") cues.push({ name: "gem", arg: c.v });
    else if (c?.kind === "bonk") cues.push("bonk");
    else if (c?.kind === "relic") cues.push("relic");
    else if (c?.kind === "hazard") cues.push("warn");
  }
  if (prev.phase === "choose" && next.phase === "review") cues.push("night");
  if (prev.phase !== "ended" && next.phase === "ended") cues.push("victory");
  if (prev.phase === "review" && next.phase === "choose") cues.push("decide");
  const seen = new Set<string>();
  return cues.filter((c) => {
    const k = typeof c === "string" ? c : `${c.name}:${c.arg}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
