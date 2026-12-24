import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { cardType } from "./cards";
import type { Ev, GameState, Seat } from "./engine";

/**
 * 반딧불 정원 "Firefly Night" suite — a hushed D-major lullaby at 76 BPM:
 * music box + harp over a soft upright and pad, a shaker for crickets and a
 * triangle for fireflies. Intensity 1 (the last two nights) adds strings and a
 * glockenspiel counter-melody.
 *
 * SFX — every action has its own sound, layered so it lands with some weight:
 *  select / deselect / invalid, plant (soil thump + bloom chime; mine brighter),
 *  someone else plants, pay seeds (cards flutter away), stroll (card slides per
 *  card), compost (leaf rustle + soft soil), gains (🌟 twinkle rising with the
 *  amount, 🌰 seed clink, 🃏 card slide), 👀 watch trigger (bird chirp), night
 *  falls (owl + celesta chord), night glow per producing card, path wither,
 *  wish chosen, my turn, last-5-s tick, hand full, final fanfare / loss.
 */

const SFX = {
  select: [fx.click(1700, 0.1), { inst: "musicbox", note: "A5", at: 0.01, dur: 0.18, gain: 0.35 }],
  deselect: [fx.click(1100, 0.08)],
  invalid: [fx.buzz(260, 150, 0.2, 0.1), fx.thud(110, 0.15, 0.25)],
  plant: [fx.thud(95, 0.32, 0.6), fx.whoosh(900, 300, 0.22, 0.09), ...fx.arp("harp", ["D5", "F#5", "A5", "D6"], 0.05, 0.6, 0.7), { inst: "glock", note: "A6", at: 0.2, dur: 0.6, gain: 0.45 }, { inst: "triangle", note: "C7", at: 0.24, dur: 0.6, gain: 0.25 }],
  plantBig: [fx.thud(70, 0.45, 0.75), fx.thud(140, 0.2, 0.35, 0.05), fx.whoosh(700, 200, 0.3, 0.12), ...fx.arp("harp", ["D4", "A4", "D5", "F#5", "A5", "D6"], 0.045, 0.8, 0.8), ...fx.chord("bell", ["D6", "A6"], 1.2, 0.4, 0.26)],
  plantOther: [fx.thud(120, 0.2, 0.3), ...fx.arp("musicbox", ["A4", "D5"], 0.06, 0.4, 0.35)],
  pay: [fx.cardSlide(0, 0.1), fx.cardSlide(0.05, 0.08), fx.whoosh(2400, 900, 0.18, 0.05, 0.02)],
  stroll: (n: number) => [...Array.from({ length: Math.max(1, Math.min(4, n)) }, (_, i) => fx.cardSlide(i * 0.08, 0.13)), { inst: "kalimba", note: "E5", at: 0.05, dur: 0.3, gain: 0.4 }, { inst: "kalimba", note: "A5", at: 0.05 + 0.08 * Math.min(3, n), dur: 0.35, gain: 0.4 }],
  strollOther: [fx.cardSlide(0, 0.07), fx.cardSlide(0.07, 0.06)],
  compost: (n: number) => [...Array.from({ length: Math.max(1, Math.min(3, n)) }, (_, i) => fx.whoosh(1800 - i * 300, 500, 0.28, 0.1, i * 0.09)), fx.thud(80, 0.3, 0.45, 0.12), { inst: "marimba", note: "D4", at: 0.15, dur: 0.4, gain: 0.5 }],
  compostOther: [fx.whoosh(1500, 500, 0.25, 0.06), fx.thud(90, 0.2, 0.25, 0.08)],
  vp: (n: number) => fx.arp("glock", ["A5", "B5", "D6", "E6", "F#6", "A6"].slice(0, Math.max(1, Math.min(6, n + 1))), 0.06, 0.45, 0.55),
  seed: [...fx.coin(0, 2100, 0.1), { inst: "woodblock", note: "D5", at: 0.02, dur: 0.1, gain: 0.35 }],
  card: [fx.cardSlide(0, 0.12), { inst: "kalimba", note: "B5", at: 0.03, dur: 0.25, gain: 0.35 }],
  watch: [{ inst: "whistle", note: "E6", at: 0, dur: 0.08, gain: 0.35 }, { inst: "whistle", note: "A6", at: 0.09, dur: 0.1, gain: 0.35 }, { inst: "whistle", note: "F#6", at: 0.2, dur: 0.12, gain: 0.3 }],
  night: [{ inst: "flute", note: "A4", at: 0, dur: 0.35, gain: 0.45 }, { inst: "flute", note: "F#4", at: 0.4, dur: 0.6, gain: 0.45 }, ...fx.chord("pad", ["D4", "F#4", "A4", "D5"], 1.8, 0.4, 0.3), ...fx.arp("musicbox", ["D6", "A5", "F#5", "D5", "A5", "D6"], 0.11, 0.6, 0.45)],
  glow: (i: number) => [{ inst: "glock", note: ["D6", "E6", "F#6", "A6", "B6", "D7"][i % 6], at: 0, dur: 0.5, gain: 0.4 }, { inst: "triangle", note: "C7", at: 0.02, dur: 0.3, gain: 0.15 }],
  wither: [fx.whoosh(1200, 300, 0.4, 0.05), ...fx.arp("musicbox", ["F#5", "D5", "A4"], 0.09, 0.5, 0.25)],
  wish: [...fx.arp("harp", ["A4", "D5", "F#5", "A5", "D6"], 0.06, 0.6, 0.6), { inst: "bell", note: "D6", at: 0.32, dur: 1, gain: 0.45 }],
  myTurn: [...fx.arp("musicbox", ["D5", "F#5", "A5", "D6"], 0.08, 0.5, 0.6), { inst: "triangle", note: "C7", at: 0.3, dur: 0.6, gain: 0.25 }],
  tick: [fx.click(2200, 0.1)],
  full: [fx.buzz(300, 220, 0.15, 0.06)],
  victory: [...fx.arp("harp", ["D5", "F#5", "A5", "D6", "F#6", "A6"], 0.08, 0.9, 0.8), ...fx.chord("bell", ["D6", "F#6", "A6", "D7"], 2.4, 0.55, 0.5), ...fx.chord("strings", ["D4", "A4", "F#5"], 2.2, 0.3, 0.45)],
  defeat: [...fx.arp("musicbox", ["A5", "F#5", "E5", "D5"], 0.16, 0.8, 0.55), ...fx.chord("pad", ["B3", "D4", "F#4"], 2, 0.35, 0.5)],
} satisfies Record<string, SfxRecipe>;

export type GardenCue = keyof typeof SFX | { name: keyof typeof SFX; arg: number };

export const FIREFLY_GARDEN_SUITE: SuiteConfig = {
  bpm: 76,
  swing: 0.08,
  tracks: [
    { voice: "musicbox", div: 2, pattern: "F#5 . A5 . D6 . A5 . | B5 . A5 . F#5 . . . | E5 . F#5 . A5 . B5 . | A5 . . . - . . . | F#5 . A5 . D6 . E6 . | F#6 . E6 . D6 . B5 . | A5 . F#5 . E5 . F#5 . | D5 . . . - . . .", gain: 0.3 },
    { voice: "harp", div: 2, pattern: "D4 A4 D5 A4 F#4 A4 D5 A4 | G3 D4 G4 D4 B3 D4 G4 D4 | A3 E4 A4 E4 C#4 E4 A4 E4 | D4 A4 D5 A4 F#4 A4 D5 A4", gain: 0.16 },
    { voice: "upright", div: 4, pattern: "D2 . A2 . | G2 . D3 . | A2 . E2 . | D2 . A2 .", gain: 0.42 },
    { voice: "pad", div: 16, pattern: "D3+F#3+A3 G3+B3+D4 A3+C#4+E4 D3+F#3+A3", gain: 0.12 },
    { voice: "shaker", div: 1, pattern: ". . x . . x . . . . x . . x . x", gain: 0.05 },
    { voice: "triangle", div: 8, pattern: ". . . C7 . . . . . . C7 . . . . .", gain: 0.06 },
    { voice: "strings", div: 8, pattern: "D4+F#4 E4+G4 C#4+E4 D4+F#4", gain: 0.16, level: 1 },
    { voice: "glock", div: 2, pattern: ". . . . A6 . . . | . . . . F#6 . . . | . . . . E6 . . . | . . . . D6 . . .", gain: 0.14, level: 1 },
    { voice: "softKick", div: 4, pattern: "x . . . x . . .", gain: 0.22, level: 1 },
  ],
  sfx: SFX,
};

export const getFireflyGardenSound = defineSuite(FIREFLY_GARDEN_SUITE);

/** BGM intensity: 1 on the last two nights. */
export function gardenIntensity(state: GameState): number {
  if (state.phase !== "turn") return 0;
  return state.options.rounds - state.round <= 1 ? 1 : 0;
}

/** New events between two views. */
export const newEvents = (prev: GameState, next: GameState): Ev[] => (next.evSeq > prev.evSeq ? next.events.filter((e) => e.id > prev.evSeq) : []);

/** Sounds for one engine step, from my seat's point of view. */
export function gardenSoundCuesFor(me: Seat) {
  return (prev: GameState, next: GameState): GardenCue[] => {
    if (prev === next) return [];
    const cues: GardenCue[] = [];
    let glow = 0;
    for (const e of newEvents(prev, next)) {
      switch (e.k) {
        case "plant":
          if (e.seat === me) {
            cues.push(cardType(e.card).cost >= 5 ? "plantBig" : "plant");
            if (e.paid.length + e.seeds > 0) cues.push("pay");
          } else cues.push("plantOther");
          break;
        case "stroll":
          cues.push(e.seat === me ? { name: "stroll", arg: e.took.length } : "strollOther");
          break;
        case "compost":
          cues.push(e.seat === me ? { name: "compost", arg: e.hosts.length } : "compostOther");
          break;
        case "gain":
          if (e.seat !== me) break;
          if (e.why === "watch") cues.push("watch");
          if (e.why === "night") {
            cues.push({ name: "glow", arg: glow++ });
            break;
          }
          if (e.g.vp > 0) cues.push({ name: "vp", arg: e.g.vp });
          if (e.g.seed > 0) cues.push("seed");
          if (e.g.card > 0) cues.push("card");
          break;
        case "night":
          cues.unshift("night");
          break;
        case "wither":
          cues.push("wither");
          break;
        case "full":
          if (e.seat === me) cues.push("full");
          break;
      }
    }
    if (prev.phase === "wish" && prev.wish[me] === null && next.wish[me] !== null) cues.push("wish");
    if (prev.phase !== "ended" && next.phase === "ended") cues.push(next.outcome?.winners.includes(me) ? "victory" : "defeat");
    const seen = new Set<string>();
    return cues
      .filter((c) => {
        const k = typeof c === "string" ? c : `${c.name}:${c.arg}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, 8);
  };
}
