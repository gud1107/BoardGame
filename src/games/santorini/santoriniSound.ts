import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { SantoriniState } from "./engine";

/**
 * 산토리니 "에게해의 바람" (Aegean Breeze) suite — a D Phrygian-dominant
 * (hijaz) island dance at 104 BPM: mandolin tremolo-ish runs as a bouzouki,
 * oud and harp answering, upright bass on the downbeats and doum/tek hand
 * drums. Intensity 1 (someone stands on level 2 next to a level 3 — a win is
 * one step away) adds a flute line and the bell.
 *
 * SFX: worker place, step/climb/drop, build per level, dome, Apollo swap,
 * Minotaur push, Hermes walk, undo, my turn, last-3-s tick, timeout, a side
 * out, god picked, victory.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  place: [fx.thud(220, 0.18, 0.35), fx.click(900, 0.08, 0.02)],
  step: [{ inst: "tek", note: "C5", at: 0, dur: 0.1, gain: 0.6 }, fx.thud(260, 0.12, 0.2, 0.05)],
  climb: [...fx.arp("mandolin", ["D5", "F#5", "A5"], 0.06, 0.3, 0.7), fx.thud(200, 0.15, 0.25, 0.18)],
  drop: [fx.whoosh(2200, 500, 0.25, 0.08), fx.thud(120, 0.25, 0.45, 0.2)],
  build: (level: number) => {
    const note = ["D3", "D3", "A3", "D4"][Math.max(0, Math.min(3, level))];
    return [fx.thud(170 + level * 40, 0.2, 0.5), { inst: "marimba", note, at: 0.02, dur: 0.3, gain: 0.7 }, fx.click(700 + level * 200, 0.08, 0.04)];
  },
  dome: [fx.thud(150, 0.25, 0.5), ...fx.chord("bell", ["D5", "A5"], 1.1, 0.5, 0.05), fx.whoosh(800, 2400, 0.3, 0.05)],
  swap: [fx.whoosh(600, 2400, 0.25, 0.09), fx.whoosh(2400, 600, 0.25, 0.09, 0.12), ...fx.arp("harp", ["A5", "D6"], 0.08, 0.3, 0.5)],
  push: [...fx.crack(0, 0.3), { inst: "doum", note: "D2", at: 0, dur: 0.4, gain: 1 }, fx.thud(110, 0.3, 0.5, 0.12)],
  hermes: [fx.whoosh(500, 3200, 0.35, 0.1), ...fx.arp("flute", ["D6", "E6", "F#6", "A6"], 0.05, 0.25, 0.45)],
  prebuild: [fx.whoosh(300, 1600, 0.3, 0.08), fx.thud(180, 0.2, 0.4, 0.12)],
  undo: [fx.whoosh(1800, 500, 0.2, 0.07), fx.click(900, 0.08, 0.1)],
  myTurn: fx.arp("harp", ["A4", "D5", "F#5"], 0.08, 0.4, 0.55),
  pick: [...fx.chord("choir", ["D4", "A4", "D5"], 1, 0.35), ...fx.arp("harp", ["D5", "F#5", "A5", "D6"], 0.06, 0.4, 0.5)],
  tick: [fx.click(2100, 0.1)],
  timeout: [fx.buzz(330, 200, 0.3, 0.1)],
  out: [fx.buzz(300, 90, 0.6, 0.12), ...fx.arp("oud", ["A4", "G4", "Eb4", "D4"], 0.1, 0.4, 0.6)],
  victory: [
    ...fx.arp("mandolin", ["D4", "Eb4", "F#4", "G4", "A4", "Bb4", "C5", "D5"], 0.06, 0.4, 0.8),
    ...fx.chord("strings", ["D4", "F#4", "A4", "D5"], 2.2, 0.45, 0.5),
    ...fx.chord("bell", ["D5", "A5", "D6"], 2, 0.5, 0.55),
    { inst: "doum", note: "D2", at: 0.5, dur: 0.6, gain: 1 },
  ],
} satisfies Record<string, SfxRecipe>;

export type SantoriniCue = keyof typeof SFX | { name: keyof typeof SFX; arg: number };

export const SANTORINI_SUITE: SuiteConfig = {
  bpm: 104,
  swing: 0.12,
  tracks: [
    { voice: "mandolin", div: 2, pattern: "D5 Eb5 F#5 G5 | A5 . G5 F#5 | Eb5 . D5 . | D5 . . . | A5 Bb5 A5 G5 | F#5 . Eb5 . | F#5 G5 A5 . | D5 . . .", gain: 0.3 },
    { voice: "oud", div: 4, pattern: "D4 . A3 . | Eb4 . D4 . | G4 . F#4 . | D4 . . . | A3 . D4 . | Eb4 . F#4 . | G4 . A4 . | D4 . . .", gain: 0.3 },
    { voice: "harp", div: 8, pattern: "D4+A4 . . . . . . . | C4+G4 . . . . . . . | Bb3+F4 . . . . . . . | A3+Eb4 . . . D4+A4 . . .", gain: 0.2 },
    { voice: "upright", div: 4, pattern: "D2 . A1 . | D2 . A1 . | G1 . D2 . | A1 . D2 .", gain: 0.45 },
    { voice: "doum", div: 2, pattern: "X . . x . . x . | X . . x . x . .", gain: 0.4 },
    { voice: "tek", div: 2, pattern: ". x x . x x . x | . x . x x . x x", gain: 0.18 },
    { voice: "flute", div: 8, pattern: "A5 . Bb5 . A5 . G5 . F#5 . . . D5 . . .", gain: 0.16, level: 1 },
    { voice: "bell", div: 16, pattern: "D6 . . . A5 . . .", gain: 0.08, level: 1 },
  ],
  sfx: SFX,
};

export const getSantoriniSound = defineSuite(SANTORINI_SUITE);

/** BGM intensity: 1 when some worker on level 2 has a level 3 next to it (a win is one step away). */
export function santoriniIntensity(state: SantoriniState): number {
  if (state.phase !== "play") return 0;
  for (const w of state.workers) {
    if (w.cell === null || state.heights[w.cell] !== 2) continue;
    const r = Math.floor(w.cell / 5);
    const c = w.cell % 5;
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr;
        const cc = c + dc;
        if ((dr || dc) && rr >= 0 && cc >= 0 && rr < 5 && cc < 5) {
          const n = rr * 5 + cc;
          if (state.heights[n] === 3 && !state.domes[n]) return 1;
        }
      }
  }
  return 0;
}

/** Sounds for one engine step (every client hears the same). */
export function santoriniSoundCues(prev: SantoriniState, next: SantoriniState): SantoriniCue[] {
  if (prev === next) return [];
  const cues: SantoriniCue[] = [];
  for (const e of next.log.filter((x) => x.seq > prev.seq)) {
    switch (e.kind) {
      case "place":
        cues.push("place");
        break;
      case "pick":
        cues.push("pick");
        break;
      case "move": {
        if (e.swapped !== undefined) cues.push("swap");
        if (e.pushed) cues.push("push");
        const h0 = next.heights[e.from!];
        const h1 = next.heights[e.to!];
        cues.push(h1 > h0 ? "climb" : h0 - h1 >= 2 ? "drop" : "step");
        break;
      }
      case "hermes":
        cues.push("hermes");
        break;
      case "build":
        cues.push(e.dome ? "dome" : { name: "build", arg: e.level ?? 1 });
        break;
      case "undo":
        cues.push("undo");
        break;
      case "timeout":
        cues.push("timeout");
        break;
      case "out":
        cues.push("out");
        break;
      case "win":
        cues.push("victory");
        break;
    }
  }
  const seen = new Set<string>();
  return cues.filter((c) => {
    const k = typeof c === "string" ? c : `${c.name}:${c.arg}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
