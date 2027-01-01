import { defineSuite, fx, type SfxPart, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { impactLayers } from "@/games/shared/impact";
import { activeSeats, type GameState, type Rec } from "./engine";

/**
 * 원카드 "Card Club Swing" suite — a smoky card-club jazz combo at 128 BPM
 * with a heavy swing: walking upright bass, brushed snare and ride, piano
 * comping on the off-beats over I–vi–ii–V, and a vibraphone tune. Intensity 1
 * (someone is down to two cards, or a 5+ attack is stacked) adds muted brass
 * stabs, open hats, claps and a string pad.
 *
 * SFX (every action has one, attacks carry real hit layers from the impact
 * kit): deal, card slap (pitch follows the rank), attack (heavier with power:
 * 2 → 2장 … 컬러 조커 → 7장), counter clash, 3 block clang, J skip, Q reverse,
 * K one more, 7 suit change, draw, penalty pile-up (one thud per card), the
 * 원카드 alarm, 원카드! call, 잡았다! whistle, safe, reshuffle, bankruptcy
 * crash, going out, my turn, last-5-s tick, timeout, victory and defeat.
 */

/** C-major-ish pitch per rank A..K (vibes) */
const RANK_PITCH = ["C5", "D5", "E5", "F5", "G5", "A5", "B5", "C6", "D6", "E6", "F6", "G6", "A6"];
const pitchOf = (rank: number) => RANK_PITCH[Math.max(0, Math.min(12, Math.round(rank) - 1))] ?? "C5";
const SUIT_CHORDS = [
  ["C5", "E5", "G5", "B5"],
  ["D5", "F#5", "A5", "C#6"],
  ["E5", "G#5", "B5", "D#6"],
  ["F5", "A5", "C6", "E6"],
];

const at = (parts: SfxPart[], t: number): SfxPart[] => parts.map((p) => ({ ...p, at: (("at" in p && p.at) || 0) + t }));

/** a card slapped on the felt: paper snap + table knock */
function slap(t = 0, gain = 1): SfxPart[] {
  return [
    { wave: "noise", at: t, dur: 0.06, peak: 0.26 * gain, attack: 0.001, filter: { type: "bandpass", freq: 3200, q: 0.9 } },
    { wave: "noise", at: t + 0.003, dur: 0.12, peak: 0.12 * gain, attack: 0.002, filter: { type: "lowpass", freq: 1400, to: 300 } },
    fx.thud(170, 0.1, 0.26 * gain, t),
    fx.click(2400, 0.08 * gain, t),
  ];
}

/** a riffle shuffle: a burst of tiny card slides */
function riffle(t = 0, n = 14): SfxPart[] {
  return Array.from({ length: n }, (_, i) => fx.cardSlide(t + i * 0.028, 0.06 + (i % 3) * 0.015));
}

const SFX = {
  ui: [fx.click(1500, 0.08)],
  select: [fx.pop(560, 1040, 0.14), fx.click(2300, 0.05, 0.02)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  deal: [...riffle(0, 18), ...riffle(0.6, 12), { inst: "piano", note: "C4", at: 1.0, dur: 0.6, gain: 0.5 }, ...fx.chord("piano", ["E4", "A4", "D5"], 0.8, 0.4, 1.0), { inst: "ride", note: "C5", at: 1.0, dur: 0.4, gain: 0.5 }],
  /** a plain card */
  play: (rank: number) => [...slap(), { inst: "vibes", note: pitchOf(rank), at: 0.03, dur: 0.5, gain: 0.45 }],
  /** an attack card — weight grows with the attack (2, 3, 5, 7) */
  attack: (power: number) => {
    const p = Math.min(1, power / 7);
    const stab = power >= 7 ? ["C4", "E4", "G4", "Bb4", "D5"] : power >= 5 ? ["C4", "E4", "G4", "Bb4"] : power >= 3 ? ["C4", "E4", "G4"] : ["C4", "G4"];
    return [
      ...slap(0, 1.2),
      fx.whoosh(500, 3400, 0.16, 0.12 + 0.08 * p),
      ...impactLayers(power >= 7 ? "crit" : power >= 5 ? "smash" : "thump", 0.45 + 0.5 * p, 0.02, 0.9),
      ...fx.chord("brass", stab, 0.35 + 0.25 * p, 0.42 + 0.2 * p, 0.05),
      ...(power >= 5 ? [{ inst: "timpani", note: "C2", at: 0.05, dur: 0.6, gain: 0.8 }] : []),
      ...(power >= 7 ? [{ inst: "gong", note: "C3", at: 0.08, dur: 1.6, gain: 0.55 }] : []),
    ];
  },
  /** an attack stacked on an attack — a metal clash */
  counter: (power: number) => [
    ...slap(0, 1.2),
    ...fx.crack(0.02, 0.32),
    { inst: "bell", note: "A5", at: 0.03, dur: 0.6, gain: 0.55 },
    { inst: "bell", note: "D#6", at: 0.05, dur: 0.5, gain: 0.4 },
    ...impactLayers("smash", 0.55 + 0.06 * power, 0.02, 0.9),
    ...fx.chord("brass", ["D4", "F#4", "A4", "C5"], 0.5, 0.5, 0.1),
    fx.whoosh(1200, 4800, 0.22, 0.12, 0.08),
  ],
  /** the 3 that blocks a 2 — shield clang */
  block: [...slap(), ...impactLayers("clack", 0.8, 0.02), { inst: "bell", note: "E5", at: 0.03, dur: 1.0, gain: 0.6 }, { inst: "bell", note: "B5", at: 0.03, dur: 0.9, gain: 0.45 }, { inst: "gong", note: "E3", at: 0.05, dur: 0.9, gain: 0.3 }, fx.whoosh(3000, 900, 0.3, 0.08, 0.1)],
  /** J — the next player is jumped */
  skip: [...slap(), fx.whoosh(600, 5200, 0.24, 0.16, 0.04), { inst: "woodblock", note: "G5", at: 0.1, dur: 0.1, gain: 0.55 }, { inst: "woodblock", note: "C6", at: 0.2, dur: 0.12, gain: 0.55 }, { inst: "vibes", note: "G5", at: 0.24, dur: 0.4, gain: 0.4 }],
  /** Q — the order turns around */
  reverse: [...slap(), fx.whoosh(4200, 700, 0.22, 0.14, 0.03), fx.whoosh(700, 4200, 0.22, 0.12, 0.25), ...at(fx.arp("vibes", ["C6", "A5", "F5", "D5", "F5", "A5"], 0.06, 0.4, 0.4), 0.08)],
  /** K — one more turn */
  again: [...slap(), ...at(fx.arp("piano", ["G4", "C5", "E5", "G5"], 0.05, 0.5, 0.5), 0.05), { inst: "bell", note: "C6", at: 0.28, dur: 0.8, gain: 0.5 }],
  /** 7 — the suit changes (chord per suit) */
  change: (suit: number) => [...slap(), fx.whoosh(800, 6000, 0.35, 0.1, 0.03), ...at(fx.arp("glock", SUIT_CHORDS[Math.max(0, Math.min(3, suit))], 0.05, 0.6, 0.5), 0.08), ...fx.chord("pad", SUIT_CHORDS[Math.max(0, Math.min(3, suit))].slice(0, 3), 0.9, 0.3, 0.12)],
  /** a joker hit: the colorful laugh on top of the attack */
  jokerLaugh: [...fx.arp("lead", ["G5", "E5", "G5", "C6"], 0.07, 0.15, 0.3), { inst: "whistle", note: "C6", at: 0.32, dur: 0.25, gain: 0.3 }],
  /** one card off the deck */
  draw: (n: number) => Array.from({ length: Math.max(1, Math.min(4, n)) }, (_, i) => [fx.cardSlide(i * 0.08, 0.13), fx.click(1100, 0.05, i * 0.08 + 0.05)]).flat(),
  /** taking an attack: a thud per card, piling up (capped), and a sad trombone for big ones */
  penalty: (n: number) => {
    const k = Math.max(1, Math.min(12, n));
    const parts: SfxPart[] = [];
    for (let i = 0; i < k; i++) parts.push(fx.cardSlide(i * 0.07, 0.12), fx.thud(150 - i * 6, 0.12, 0.2 + i * 0.02, i * 0.07 + 0.03));
    parts.push(...impactLayers(k >= 7 ? "smash" : "thump", Math.min(1, 0.35 + k * 0.07), k * 0.07, 0.9));
    if (k >= 5) parts.push(...at(fx.arp("brass", ["G3", "F#3", "F3", "E3"], 0.16, 0.3, 0.35), k * 0.07 + 0.05));
    return parts;
  },
  /** someone is down to one card — the window opens */
  alarm: [{ inst: "lead", note: "E6", dur: 0.09, gain: 0.32 }, { inst: "lead", note: "A6", at: 0.11, dur: 0.12, gain: 0.32 }, { inst: "openHat", note: "C5", at: 0.0, dur: 0.2, gain: 0.25 }],
  /** 원카드! */
  call: [...fx.chord("brass", ["C5", "E5", "G5"], 0.22, 0.55), ...fx.chord("brass", ["D5", "F5", "A5", "C6"], 0.5, 0.6, 0.18), { inst: "clap", note: "C4", at: 0.18, dur: 0.2, gain: 0.8 }, { inst: "crackle", note: "C4", at: 0.18, dur: 0.4, gain: 0.25 }, { inst: "bell", note: "C6", at: 0.2, dur: 0.8, gain: 0.45 }],
  /** 잡았다! — referee whistle + snare roll + sting */
  catch: [
    { inst: "whistle", note: "A6", dur: 0.12, gain: 0.55 },
    { inst: "whistle", note: "A6", at: 0.16, dur: 0.3, gain: 0.6 },
    ...Array.from({ length: 6 }, (_, i) => ({ inst: "snare", note: "C4", at: 0.05 + i * 0.045, dur: 0.08, gain: 0.35 + i * 0.05 })),
    ...impactLayers("thump", 0.7, 0.34),
    ...fx.chord("brass", ["C4", "F#4", "C5"], 0.5, 0.5, 0.34),
  ],
  /** the window closed with nobody pressing */
  safe: [{ inst: "vibes", note: "G5", dur: 0.3, gain: 0.35 }, { inst: "vibes", note: "C6", at: 0.12, dur: 0.4, gain: 0.35 }],
  shuffle: [...riffle(0, 16), fx.whoosh(1200, 3000, 0.3, 0.06, 0.1)],
  /** bankruptcy — the pile collapses */
  broke: [...impactLayers("rumble", 0.85), ...impactLayers("smash", 0.8, 0.05), ...riffle(0.1, 20), ...at(fx.arp("brass", ["Bb3", "A3", "Ab3", "G3"], 0.22, 0.45, 0.45), 0.3), { inst: "gong", note: "A2", at: 0.1, dur: 1.8, gain: 0.4 }],
  /** someone emptied their hand (끝까지 mode) */
  out: [...fx.arp("vibes", ["C5", "E5", "G5", "C6", "E6"], 0.06, 0.5, 0.45), { inst: "clap", note: "C4", at: 0.3, dur: 0.2, gain: 0.6 }, { inst: "clap", note: "C4", at: 0.45, dur: 0.2, gain: 0.6 }],
  myTurn: [...fx.arp("vibes", ["G5", "C6", "E6"], 0.06, 0.45, 0.5), { inst: "ride", note: "C5", dur: 0.3, gain: 0.3 }],
  tick: [{ inst: "woodblock", note: "C6", dur: 0.08, gain: 0.45 }],
  timeout: [fx.buzz(330, 200, 0.3, 0.1), { inst: "woodblock", note: "C4", at: 0.1, dur: 0.2, gain: 0.4 }],
  victory: [
    ...impactLayers("crit", 0.6),
    ...fx.arp("piano", ["C4", "E4", "G4", "C5", "E5", "G5", "C6"], 0.05, 0.8, 0.55),
    ...fx.chord("brass", ["C4", "E4", "G4", "B4", "D5"], 1.6, 0.55, 0.35),
    ...[0.4, 0.55, 0.7, 0.82, 0.94].map((t) => ({ inst: "clap", note: "C4", at: t, dur: 0.2, gain: 0.7 })),
    { inst: "ride", note: "C5", at: 0.35, dur: 1.2, gain: 0.5 },
    { inst: "gong", note: "C3", at: 0.35, dur: 2.0, gain: 0.4 },
  ],
  defeat: [...fx.arp("brass", ["G3", "F#3", "F3", "E3"], 0.25, 0.5, 0.45), { inst: "upright", note: "C2", at: 1.0, dur: 0.8, gain: 0.6 }, { inst: "piano", note: "C3", at: 1.0, dur: 1.2, gain: 0.35 }],
} satisfies Record<string, SfxRecipe>;

export type OneCardCue = keyof typeof SFX | { name: keyof typeof SFX; arg: number };

/**
 * The board flies a played card to the pile for about 0.3 s, so every sound that
 * starts with the card slap waits until it lands.
 */
const LAND_S = 0.2;
const LANDING: ReadonlySet<string> = new Set(["play", "attack", "counter", "block", "skip", "reverse", "again", "change", "jokerLaugh"]);
const LANDED_SFX: Record<string, SfxRecipe> = Object.fromEntries(
  Object.entries(SFX as Record<string, SfxRecipe>).map(([name, r]) => [name, !LANDING.has(name) ? r : typeof r === "function" ? (arg: number) => at(r(arg), LAND_S) : at(r, LAND_S)]),
);

export const ONE_CARD_SUITE: SuiteConfig = {
  bpm: 128,
  swing: 0.3,
  bgmLevel: 0.3,
  tracks: [
    { voice: "upright", div: 4, pattern: "C2 E2 G2 A2 | A1 C#2 E2 G2 | D2 F2 A2 C3 | G1 B1 D2 F2", gain: 0.46 },
    { voice: "piano", div: 4, pattern: ". E3+A3+D4 . E3+A3+D4 | . C#3+G3+B3 . C#3+G3+B3 | . F3+A3+C4 . F3+A3+C4 | . F3+B3+E4 . F3+B3+D4", gain: 0.2 },
    {
      voice: "vibes",
      div: 2,
      pattern:
        "E5 G5 A5 G5 E5 - C5 D5 | E5 - C#5 E5 G5 - A5 . | F5 A5 C6 A5 F5 - D5 E5 | F5 - D5 B4 G4 - - . | G5 A5 C6 A5 G5 E5 D5 C5 | C#5 E5 G5 A5 Bb5 A5 G5 E5 | F5 - A5 - D6 C6 A5 F5 | D5 F5 E5 D5 C5 - - .",
      gain: 0.15,
    },
    { voice: "ride", div: 2, pattern: "x . x x x . x x", gain: 0.1 },
    { voice: "brush", div: 4, pattern: ". x . x", gain: 0.22 },
    { voice: "softKick", div: 4, pattern: "x . . . | x . . x", gain: 0.3 },
    { voice: "brass", div: 2, pattern: ". . . C4+E4+A4 . . C4+E4+A4 . | . . . C#4+G4+B4 . . . . | . . . D4+F4+A4 . . D4+F4+A4 . | . . . D4+F4+B4 . F4+B4+D5 . .", gain: 0.14, level: 1 },
    { voice: "openHat", div: 4, pattern: ". x . x", gain: 0.08, level: 1 },
    { voice: "clap", div: 4, pattern: ". x . x", gain: 0.14, level: 1 },
    { voice: "strings", div: 16, pattern: "C3+E3+A3 A2+C#3+G3 D3+F3+A3 G2+B2+F3", gain: 0.12, level: 1 },
  ],
  sfx: LANDED_SFX,
};

export const getOneCardSound = defineSuite(ONE_CARD_SUITE);

/** BGM intensity: 1 while someone still in is down to two cards, or a 5+ attack is stacked. */
export function oneCardIntensity(state: GameState): number {
  if (state.phase === "ended") return 0;
  if (state.pending >= 5) return 1;
  return activeSeats(state).some((s) => (state.hands[s]?.length ?? 9) <= 2) ? 1 : 0;
}

/** Records added between two states, oldest first. */
export function newRecords(prev: GameState, next: GameState): Rec[] {
  const lastId = prev.log[0]?.id ?? -1;
  return next.log.filter((r) => r.id > lastId).reverse();
}

/** Sounds for one engine step (every client hears the same thing). */
export function oneCardSoundCues(prev: GameState, next: GameState): OneCardCue[] {
  if (prev === next || prev.seq === next.seq) return [];
  const cues: OneCardCue[] = [];
  for (const r of newRecords(prev, next)) {
    switch (r.kind) {
      case "play": {
        const c = r.card ?? 0;
        const rank = c >= 52 ? 0 : (c % 13) + 1;
        if (r.effect === "attack") cues.push({ name: "attack", arg: c >= 52 ? (c === 53 ? 7 : 5) : rank === 1 ? (Math.floor(c / 13) === 0 ? 5 : 3) : 2 });
        else if (r.effect === "counter") cues.push({ name: "counter", arg: r.count ?? 4 });
        else if (r.effect === "block") cues.push("block");
        else if (r.effect === "skip") cues.push("skip");
        else if (r.effect === "reverse") cues.push("reverse");
        else if (r.effect === "again") cues.push("again");
        else if (r.effect === "change") cues.push({ name: "change", arg: r.suit ?? 0 });
        else cues.push({ name: "play", arg: rank });
        if (c >= 52) cues.push("jokerLaugh");
        if (r.armed) cues.push("call");
        break;
      }
      case "draw":
        if (r.reason === "attack") cues.push({ name: "penalty", arg: r.count ?? 1 });
        else if (r.reason === "timeout") cues.push("timeout", { name: "draw", arg: r.count ?? 1 });
        else if (r.reason !== "caught") cues.push({ name: "draw", arg: r.count ?? 1 });
        break;
      case "call":
        cues.push("call");
        break;
      case "catch":
        cues.push("catch");
        break;
      case "safe":
        cues.push("safe");
        break;
      case "reshuffle":
        cues.push("shuffle");
        break;
      case "broke":
        cues.push("broke");
        break;
      case "out":
        cues.push("out");
        break;
      case "stall":
        cues.push("timeout");
        break;
    }
  }
  // duplicate "call" from an armed play (play rec + call rec): keep one
  const calls = cues.filter((c) => c === "call").length;
  const deduped = calls > 1 ? cues.filter((c, i) => c !== "call" || cues.indexOf("call") === i) : cues;
  if (prev.phase !== "call" && next.phase === "call") deduped.push("alarm");
  if (prev.phase !== "ended" && next.phase === "ended") deduped.push(next.viewer < 0 || next.winner === next.viewer ? "victory" : "defeat");
  return deduped;
}
