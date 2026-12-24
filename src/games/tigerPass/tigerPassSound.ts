import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { impactLayers } from "@/games/shared/impact";
import { COMPASS, FOX, isBomb, ROPE, teamOf, TIGER, type GameState, type LogEntry } from "./engine";

/**
 * 호랑이 고개 "Tiger Pass" suite — a mountain-folk groove at 96 BPM in D minor
 * pentatonic (D F G A C): koto (gayageum-like) riffs and a shakuhachi
 * (daegeum-like) line over taiko/doum hand drums and an upright bass, with a
 * 굿거리-ish swing. Intensity 1 (somebody is down to their last cards) adds
 * driving tom rolls and low strings.
 *
 * SFX — every action has its own sound: card select/deselect, single/pair/
 * run plays (weightier for bigger sets), pass knock, trick sweep (+coins when
 * it carries points), 🧭 compass chime + wish bell + wish fulfilled, 🪢 rope
 * swish, 🦊 fox shimmer, 🐯 tiger roar, 💣 avalanche bomb (layered impact),
 * 🗣 call gong, 📣 big-call double gong, exchange whoosh, gift toss, going out
 * fanfare, 쌍봉 double victory, round end, my turn, last-5-s tick, timeout,
 * invalid, victory and defeat.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  select: [fx.cardSlide(0, 0.08), fx.click(2400, 0.05)],
  deselect: [fx.click(1300, 0.05)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  deal: [fx.cardSlide(0, 0.1), fx.cardSlide(0.06, 0.1), fx.cardSlide(0.12, 0.1), fx.cardSlide(0.18, 0.1), { inst: "koto", note: "D5", at: 0.25, dur: 0.4, gain: 0.4 }],
  single: [fx.cardSlide(0, 0.14), fx.thud(220, 0.12, 0.25, 0.04), fx.click(1900, 0.08, 0.05)],
  multi: [fx.cardSlide(0, 0.14), fx.cardSlide(0.04, 0.12), fx.thud(180, 0.16, 0.35, 0.06), { inst: "doum", note: "D3", at: 0.06, dur: 0.2, gain: 0.5 }],
  run: [
    ...[0, 0.035, 0.07, 0.105, 0.14].map((at) => fx.cardSlide(at, 0.1)),
    fx.thud(160, 0.2, 0.4, 0.16),
    ...fx.arp("koto", ["D5", "F5", "G5", "A5", "C6"], 0.035, 0.3, 0.35),
  ],
  pass: [{ inst: "woodblock", note: "A4", dur: 0.06, gain: 0.5 }, { inst: "woodblock", note: "F4", at: 0.09, dur: 0.06, gain: 0.4 }],
  trick: [fx.whoosh(900, 2800, 0.28, 0.08), fx.cardSlide(0.05, 0.09)],
  trickPoints: [fx.whoosh(900, 2800, 0.28, 0.08), fx.cardSlide(0.05, 0.09), ...fx.coin(0.18, 2400, 0.1), ...fx.coin(0.26, 2800, 0.08)],
  compass: [fx.cardSlide(0, 0.12), { inst: "bell", note: "A5", at: 0.03, dur: 0.6, gain: 0.45 }, { inst: "glock", note: "D6", at: 0.1, dur: 0.5, gain: 0.35 }],
  wish: [...fx.arp("bell", ["D5", "A5", "D6"], 0.09, 0.9, 0.5), fx.whoosh(2000, 6000, 0.5, 0.04, 0.1)],
  wishDone: [...fx.chord("bell", ["D6", "A6"], 0.8, 0.4), { inst: "glock", note: "F6", at: 0.08, dur: 0.6, gain: 0.35 }],
  rope: [fx.whoosh(500, 3200, 0.32, 0.14), fx.whoosh(3200, 900, 0.25, 0.08, 0.22), { inst: "pluck", note: "G4", at: 0.3, dur: 0.3, gain: 0.4 }],
  fox: [fx.whoosh(1800, 7000, 0.4, 0.07), ...fx.arp("glock", ["A5", "C6", "D6", "F6"], 0.05, 0.4, 0.4), fx.cardSlide(0, 0.1)],
  tiger: [
    { wave: "sawtooth", freq: 140, to: 70, glide: 0.7, dur: 0.85, peak: 0.22, attack: 0.04, filter: { type: "lowpass", freq: 900, to: 300 } },
    { wave: "noise", dur: 0.7, peak: 0.16, attack: 0.05, filter: { type: "bandpass", freq: 500, to: 200, q: 1.4 } },
    { inst: "taiko", note: "D2", at: 0.05, dur: 0.6, gain: 0.95 },
    ...impactLayers("thump", 0.8, 0.02, 0.8),
  ],
  bomb: [
    ...impactLayers("boom", 1, 0, 1),
    { inst: "taiko", note: "A1", at: 0.02, dur: 0.9, gain: 1 },
    { inst: "taiko", note: "D2", at: 0.16, dur: 0.7, gain: 0.8 },
    fx.whoosh(4000, 300, 0.9, 0.12, 0.05),
    ...fx.chord("strings", ["D2", "A2", "D3"], 1.1, 0.35, 0.15),
  ],
  call: [{ inst: "gong", note: "D3", dur: 1.6, gain: 0.7 }, ...fx.arp("koto", ["D5", "F5", "A5"], 0.06, 0.4, 0.4)],
  grandCall: [{ inst: "gong", note: "A2", dur: 2, gain: 0.85 }, { inst: "gong", note: "D3", at: 0.35, dur: 1.8, gain: 0.75 }, ...fx.chord("brass", ["D4", "A4", "D5"], 0.9, 0.3, 0.3)],
  exchange: [fx.whoosh(700, 2600, 0.3, 0.1), fx.whoosh(2600, 700, 0.3, 0.08, 0.2), fx.cardSlide(0.35, 0.1)],
  gift: [fx.whoosh(600, 2200, 0.35, 0.1), ...fx.coin(0.3, 2000, 0.1), { inst: "taiko", note: "D2", at: 0.05, dur: 0.4, gain: 0.5 }],
  out: [...fx.arp("koto", ["D5", "F5", "G5", "A5", "D6"], 0.06, 0.6, 0.55), { inst: "bell", note: "D6", at: 0.32, dur: 0.9, gain: 0.4 }],
  outFirst: [...fx.arp("koto", ["D5", "F5", "G5", "A5", "C6", "D6"], 0.06, 0.7, 0.6), ...fx.chord("bell", ["D6", "A6"], 1.2, 0.45, 0.38), { inst: "gong", note: "D3", at: 0.36, dur: 1.2, gain: 0.5 }],
  double: [
    ...fx.arp("koto", ["D5", "F5", "G5", "A5", "C6", "D6", "F6", "A6"], 0.05, 0.7, 0.6),
    ...fx.chord("brass", ["D4", "F4", "A4", "D5"], 1.4, 0.45, 0.4),
    { inst: "gong", note: "D3", at: 0.4, dur: 2, gain: 0.7 },
    ...impactLayers("crit", 0.7, 0.4, 0.6),
  ],
  roundEnd: [...fx.chord("koto", ["D4", "A4", "D5"], 1.2, 0.5), { inst: "shakuhachi", note: "A4", at: 0.15, dur: 0.9, gain: 0.4 }],
  myTurn: fx.arp("koto", ["A5", "D6"], 0.08, 0.4, 0.55),
  tick: [fx.click(2100, 0.1)],
  timeout: [fx.buzz(330, 200, 0.3, 0.1)],
  victory: [...fx.arp("koto", ["D5", "F5", "G5", "A5", "C6", "D6"], 0.08, 0.8, 0.8), ...fx.chord("brass", ["D4", "A4", "D5", "F5"], 2, 0.5, 0.5), { inst: "gong", note: "D3", at: 0.5, dur: 2.4, gain: 0.7 }],
  defeat: [...fx.chord("strings", ["D3", "F3", "A3"], 2, 0.45), { inst: "shakuhachi", note: "A4", at: 0.2, dur: 0.6, gain: 0.45 }, { inst: "shakuhachi", note: "F4", at: 0.8, dur: 1.2, gain: 0.45 }, { inst: "taiko", note: "D2", at: 0.1, dur: 1, gain: 0.6 }],
} satisfies Record<string, SfxRecipe>;

export type TigerCue = keyof typeof SFX;

export const TIGER_PASS_SUITE: SuiteConfig = {
  bpm: 96,
  swing: 0.16,
  tracks: [
    { voice: "koto", div: 4, pattern: "D4 . A4 D5 | C5 . A4 G4 | F4 . G4 A4 | D4 . . . | D4 . A4 D5 | F5 . D5 C5 | A4 . G4 F4 | G4 . . .", gain: 0.3 },
    { voice: "shakuhachi", div: 2, pattern: "A4 . . . | C5 . A4 . | G4 . . F4 | D4 . . . | F4 . G4 . | A4 . . C5 | D5 . C5 A4 | G4 . . . | A4 . . D5 | C5 . A4 . | G4 . F4 . | D4 . . . | F4 . . . | G4 . A4 . | C5 . A4 G4 | D4 . . .", gain: 0.22 },
    { voice: "upright", div: 2, pattern: "D2 . A1 . | C2 . G1 . | F1 . C2 . | D2 . A1 . | D2 . A1 . | F2 . C2 . | A1 . G1 . | G1 . D2 .", gain: 0.5 },
    { voice: "taiko", div: 4, pattern: "D2 . . D2 . . D2 . | D2 . . . D2 . . .", gain: 0.35 },
    { voice: "doum", div: 4, pattern: ". D3 . . D3 . . D3", gain: 0.3 },
    { voice: "tek", div: 4, pattern: ". . x . . x . x", gain: 0.12 },
    { voice: "tom", div: 4, pattern: "D3 D3 . D3 D3 . D3 D3", gain: 0.24, level: 1 },
    { voice: "strings", div: 8, pattern: "D3+A3 C3+G3 F3+C4 D3+A3", gain: 0.2, level: 1 },
  ],
  sfx: SFX,
};

export const getTigerPassSound = defineSuite(TIGER_PASS_SUITE);

/** BGM intensity: 1 while somebody still in the round holds 3 cards or fewer. */
export function tigerIntensity(state: GameState): number {
  if (state.phase !== "play" && state.phase !== "gift") return 0;
  return state.hands.some((h) => h.length > 0 && h.length <= 3) ? 1 : 0;
}

function playCue(e: LogEntry): TigerCue {
  const c = e.combo!;
  if (isBomb(c)) return "bomb";
  if (c.type === "rope" || c.cards[0] === ROPE) return "rope";
  if (c.type === "single") {
    if (c.cards[0] === TIGER) return "tiger";
    if (c.cards[0] === FOX) return "fox";
    if (c.cards[0] === COMPASS) return "compass";
    return "single";
  }
  if (c.type === "pair" || c.type === "triple") return c.cards.includes(FOX) ? "fox" : "multi";
  return "run";
}

/** Sounds for one engine step (every client hears the same table, outcome cues use the viewer's team). */
export function tigerSoundCues(prev: GameState, next: GameState): TigerCue[] {
  if (prev === next || prev.seq === next.seq) return [];
  const cues: TigerCue[] = [];
  for (const e of next.events) {
    switch (e.kind) {
      case "round":
        cues.push("deal");
        break;
      case "grand":
        cues.push("grandCall");
        break;
      case "call":
        cues.push("call");
        break;
      case "exchanged":
        cues.push("exchange");
        break;
      case "play":
      case "bomb":
      case "rope":
        cues.push(playCue(e));
        break;
      case "pass":
        cues.push("pass");
        break;
      case "trick":
        cues.push((e.points ?? 0) > 0 ? "trickPoints" : "trick");
        break;
      case "gift":
        cues.push("gift");
        break;
      case "wish":
        cues.push("wish");
        break;
      case "wishDone":
        cues.push("wishDone");
        break;
      case "out":
        cues.push(e.n === 1 ? "outFirst" : "out");
        break;
      case "double":
        cues.push("double");
        break;
      case "roundEnd":
        if (!next.events.some((x) => x.kind === "double")) cues.push("roundEnd");
        break;
      case "timeout":
        if (!cues.includes("timeout")) cues.push("timeout");
        break;
      case "gameEnd":
        cues.push(next.viewer >= 0 && teamOf(next.viewer) === e.n ? "victory" : next.viewer >= 0 ? "defeat" : "victory");
        break;
    }
  }
  return cues;
}
