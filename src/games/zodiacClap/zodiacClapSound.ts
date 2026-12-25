import { defineSuite, fx, type SfxPart, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { pointsOf, type GameState } from "./engine";

/**
 * 짝짝짝 십이지 "Zodiac Festival" suite — a bright C-major-pentatonic village
 * festival at 100 BPM with a lilting swing: gayageum-like koto arpeggios, a
 * daegeum-like flute tune, janggu-style doum/tek drums and a walking bass.
 * Intensity 1 (someone is one trio — or the 올해의 띠 — away from winning)
 * adds taiko, off-beat claps and a string pad.
 *
 * SFX (every action has one): source pick, card flip (pitch follows the
 * animal number), "짝!" on a second match, "짝짝짝!" three-clap trio burst,
 * a bigger 올해의 띠 burst, 꽝 miss, cards sliding back, pass, my-turn,
 * last-5-s tick, timeout, game start, victory and defeat.
 */

/** pentatonic pitch per animal number 1..12 */
const PITCH = ["C4", "D4", "E4", "G4", "A4", "C5", "D5", "E5", "G5", "A5", "C6", "D6"];
const pitchOf = (v: number) => PITCH[Math.max(0, Math.min(11, Math.round(v) - 1))];

/** One punchy hand clap (the library clap plus a body thump and a bright snap). */
function clapHit(at: number, gain = 1): SfxPart[] {
  return [
    { inst: "clap", note: "C4", at, dur: 0.2, gain: 1.1 * gain },
    { wave: "noise", at, dur: 0.07, peak: 0.22 * gain, attack: 0.001, filter: { type: "bandpass", freq: 2400, q: 0.8 } },
    { wave: "noise", at: at + 0.004, dur: 0.12, peak: 0.12 * gain, attack: 0.002, filter: { type: "highpass", freq: 5200 } },
    fx.thud(190, 0.09, 0.22 * gain, at),
  ];
}

/** A card turning over: paper slide + wooden tap + a koto pluck of its number. */
function flipCard(v: number, at = 0): SfxPart[] {
  return [fx.cardSlide(at, 0.14), fx.click(1400, 0.1, at + 0.05), fx.thud(260, 0.08, 0.16, at + 0.05), { inst: "koto", note: pitchOf(v), at: at + 0.06, dur: 0.45, gain: 0.55 }];
}

const SFX = {
  ui: [fx.click(1500, 0.08)],
  /** hovering/choosing a source on my turn */
  select: [fx.pop(520, 980, 0.14), fx.click(2300, 0.05, 0.02)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  flip: (v: number) => flipCard(v),
  /** second card matched the first — one clap + rising pluck */
  match: (v: number) => [...flipCard(v), ...clapHit(0.14, 1), { inst: "koto", note: pitchOf(v), at: 0.18, dur: 0.3, gain: 0.5 }, { inst: "bell", note: pitchOf(Math.min(12, v + 2)), at: 0.22, dur: 0.6, gain: 0.5 }, fx.whoosh(900, 2600, 0.22, 0.05, 0.12)],
  /** 짝짝짝! — three claps, then a festival hit */
  trio: (v: number) => [
    ...flipCard(v),
    ...clapHit(0.12),
    ...clapHit(0.3),
    ...clapHit(0.48, 1.15),
    { inst: "taiko", note: "C2", at: 0.48, dur: 0.6, gain: 0.85 },
    fx.whoosh(700, 4200, 0.4, 0.08, 0.46),
    ...fx.arp("koto", ["C5", "D5", "E5", "G5", "A5", "C6"], 0.045, 0.5, 0.5).map((p) => ({ ...p, at: (("at" in p && p.at) || 0) + 0.56 })),
    ...fx.chord("bell", [pitchOf(v), "G5", "C6"], 1.2, 0.4, 0.6),
  ],
  /** 올해의 띠 trio — a bigger burst: claps, gong, brass and taiko */
  luckyTrio: [
    ...flipCard(6),
    ...clapHit(0.12, 1.1),
    ...clapHit(0.3, 1.1),
    ...clapHit(0.48, 1.25),
    ...clapHit(0.62, 0.7),
    ...clapHit(0.7, 0.7),
    ...clapHit(0.78, 0.8),
    { inst: "gong", note: "C3", at: 0.48, dur: 2.2, gain: 0.7 },
    { inst: "taiko", note: "C2", at: 0.48, dur: 0.6, gain: 0.95 },
    { inst: "taiko", note: "G1", at: 0.7, dur: 0.6, gain: 0.8 },
    ...fx.chord("brass", ["C4", "E4", "G4", "C5"], 1.3, 0.45, 0.6),
    ...fx.arp("koto", ["C5", "E5", "G5", "C6", "E6", "G6"], 0.05, 0.6, 0.5).map((p) => ({ ...p, at: (("at" in p && p.at) || 0) + 0.6 })),
    fx.whoosh(500, 5000, 0.7, 0.1, 0.45),
  ],
  /** 꽝 — the card didn't match */
  fail: (v: number) => [...flipCard(v), fx.buzz(300, 120, 0.42, 0.11, 0.14), { inst: "tom", note: "G2", at: 0.14, dur: 0.3, gain: 0.7 }, { inst: "woodblock", note: "C5", at: 0.32, dur: 0.15, gain: 0.5 }, { inst: "koto", note: "E4", at: 0.36, dur: 0.25, gain: 0.35 }, { inst: "koto", note: "C4", at: 0.5, dur: 0.5, gain: 0.35 }],
  /** the shown cards slide back face down */
  flipBack: (n: number) => Array.from({ length: Math.max(1, Math.min(6, n)) }, (_, i) => [fx.cardSlide(i * 0.07, 0.1), fx.click(900, 0.05, i * 0.07 + 0.04)]).flat(),
  /** the trio flies to its owner */
  collect: [fx.whoosh(1800, 600, 0.3, 0.08), ...fx.coin(0.22, 2600, 0.1), ...fx.coin(0.3, 3100, 0.08)],
  pass: [{ inst: "woodblock", note: "G4", dur: 0.15, gain: 0.5 }, { inst: "woodblock", note: "C4", at: 0.12, dur: 0.2, gain: 0.45 }],
  myTurn: fx.arp("koto", ["C5", "E5", "G5", "C6"], 0.06, 0.45, 0.55),
  tick: [{ inst: "woodblock", note: "C6", dur: 0.08, gain: 0.45 }],
  timeout: [fx.buzz(330, 200, 0.3, 0.1), { inst: "woodblock", note: "C4", at: 0.1, dur: 0.2, gain: 0.4 }],
  start: [{ inst: "gong", note: "C3", dur: 1.8, gain: 0.55 }, { inst: "taiko", note: "C2", at: 0.05, dur: 0.5, gain: 0.8 }, ...clapHit(0.4, 0.7), ...clapHit(0.58, 0.7), ...clapHit(0.76, 0.85)],
  victory: [
    { inst: "taiko", note: "C2", dur: 0.4, gain: 0.9 },
    { inst: "taiko", note: "C2", at: 0.15, dur: 0.4, gain: 0.8 },
    { inst: "taiko", note: "G1", at: 0.3, dur: 0.6, gain: 0.95 },
    ...[0.45, 0.6, 0.75, 0.86, 0.97, 1.08].flatMap((t) => clapHit(t, 0.85)),
    ...fx.arp("koto", ["C5", "D5", "E5", "G5", "A5", "C6", "D6", "E6"], 0.06, 0.6, 0.55).map((p) => ({ ...p, at: (("at" in p && p.at) || 0) + 0.4 })),
    ...fx.chord("brass", ["C4", "G4", "C5", "E5"], 1.8, 0.5, 0.45),
    { inst: "gong", note: "C3", at: 0.45, dur: 2.5, gain: 0.6 },
  ],
  defeat: [...fx.arp("koto", ["A4", "G4", "E4", "D4", "C4"], 0.11, 0.6, 0.5), { inst: "gong", note: "A2", at: 0.3, dur: 1.8, gain: 0.35 }, { inst: "flute", note: "A4", at: 0.6, dur: 0.9, gain: 0.3 }],
} satisfies Record<string, SfxRecipe>;

export type ClapCue = keyof typeof SFX | { name: keyof typeof SFX; arg: number };

export const ZODIAC_CLAP_SUITE: SuiteConfig = {
  bpm: 100,
  swing: 0.18,
  bgmLevel: 0.32,
  tracks: [
    { voice: "koto", div: 2, pattern: "C4 E4 G4 A4 G4 E4 D4 E4 | G3 C4 D4 E4 G4 E4 D4 C4 | A3 C4 E4 G4 A4 G4 E4 C4 | D4 G4 A4 G4 E4 D4 C4 D4", gain: 0.2 },
    { voice: "flute", div: 4, pattern: "E5 - G5 A5 | G5 - E5 D5 | C5 - D5 E5 | D5 - - . | E5 - G5 A5 | C6 - A5 G5 | A5 G5 E5 D5 | C5 - - . | G5 - A5 C6 | A5 - G5 E5 | D5 E5 G5 E5 | D5 - - . | E5 - D5 C5 | A4 - C5 D5 | E5 D5 C5 A4 | C5 - - .", gain: 0.17 },
    { voice: "upright", div: 4, pattern: "C2 . G2 . | A1 . E2 . | F1 . C2 . | G1 . D2 .", gain: 0.42 },
    { voice: "doum", div: 2, pattern: "x . . x x . . . x . . x x . x .", gain: 0.34 },
    { voice: "tek", div: 2, pattern: ". . x . . x x . . . x . . x . x", gain: 0.16 },
    { voice: "shaker", div: 2, pattern: "x . x . x . x .", gain: 0.06 },
    { voice: "taiko", div: 4, pattern: "C2 . . C2 | . . C2 .", gain: 0.36, level: 1 },
    { voice: "clap", div: 4, pattern: ". x . x", gain: 0.22, level: 1 },
    { voice: "strings", div: 16, pattern: "C3+E3+G3 A2+C3+E3 F2+A2+C3 G2+B2+D3", gain: 0.16, level: 1 },
  ],
  sfx: SFX,
};

export const getZodiacClapSound = defineSuite(ZODIAC_CLAP_SUITE);

/** BGM intensity: 1 while somebody could win with their next trio (or the 올해의 띠 trio). */
export function clapIntensity(state: GameState): number {
  if (state.phase === "ended") return 0;
  for (let seat = 0; seat < state.seatCount; seat++) if (pointsOf(state, seat) >= state.options.target - 1) return 1;
  return 0;
}

/** Sounds for one engine step (every client hears the same thing). */
export function clapSoundCues(prev: GameState, next: GameState): ClapCue[] {
  if (prev === next || prev.stage === next.stage) return [];
  const cues: ClapCue[] = [];
  // a new card turned over this step
  if (next.reveals.length > prev.reveals.length) {
    const r = next.reveals[next.reveals.length - 1];
    const first = next.reveals[0].value;
    const n = next.reveals.length;
    if (r.value !== first) cues.push({ name: "fail", arg: r.value });
    else if (n >= 3) cues.push(r.value === next.lucky ? "luckyTrio" : { name: "trio", arg: r.value });
    else if (n === 2) cues.push({ name: "match", arg: r.value });
    else cues.push({ name: "flip", arg: r.value });
  }
  // a turn ended
  const rec = next.last;
  if (rec && prev.last !== rec) {
    if (rec.result === "trio") cues.push("collect");
    else if (rec.result === "fail") cues.push({ name: "flipBack", arg: rec.count });
    else if (rec.result === "timeout") cues.push("timeout", { name: "flipBack", arg: rec.count });
    else if (rec.result === "pass") cues.push("pass");
  }
  if (prev.phase !== "ended" && next.phase === "ended") cues.push(next.winner !== null && next.winner === next.viewer ? "victory" : next.viewer < 0 ? "victory" : "defeat");
  return cues;
}
