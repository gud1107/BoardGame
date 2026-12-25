import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { GameState } from "./engine";

/**
 * 꿈결 화첩 "Moonlit Sketchbook" suite — a slow music-box waltz at 72 BPM in
 * C (3/4): harp off-beat chords over pizzicato roots, a music-box melody, a
 * soft pad and a few glockenspiel sparkles. Intensity 1 (last two rounds, and
 * every reveal) adds a string choir and a timpani heartbeat on each downbeat.
 *
 * SFX — every action (rulebook §12): ui tap, card select / deselect, zoom
 * open, clue typing key, invalid buzz, story told (page turn + harp gliss),
 * dream swap (shuffle), my submit / someone's submit, table deal, my vote /
 * someone's vote, my turn, last-5-s tick, timeout, card flip per owner (pitch
 * climbs), vote token landing, teller-card glow, split chime, all/none sigh,
 * decoy hit, points pop (by size), next-round page, victory and defeat.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  select: [fx.cardSlide(0, 0.09), { inst: "musicbox", note: "G6", at: 0.02, dur: 0.25, gain: 0.35 }],
  deselect: [fx.cardSlide(0, 0.06), { inst: "musicbox", note: "D6", at: 0.02, dur: 0.2, gain: 0.25 }],
  zoom: [fx.whoosh(700, 2600, 0.22, 0.06), { inst: "glock", note: "E6", at: 0.08, dur: 0.3, gain: 0.25 }],
  key: [fx.click(2700, 0.03)],
  invalid: [fx.buzz(250, 160, 0.18, 0.08)],
  tell: [
    { wave: "noise", dur: 0.28, peak: 0.08, attack: 0.04, filter: { type: "bandpass", freq: 1200, to: 3800, q: 0.8 } },
    ...fx.arp("harp", ["C5", "E5", "G5", "C6", "E6", "G6"], 0.045, 0.7, 0.55),
    ...fx.chord("pad", ["C4", "G4", "E5"], 1.4, 0.3, 0.2),
    { inst: "triangle", note: "C6", at: 0.28, dur: 0.6, gain: 0.45 },
  ],
  swap: [fx.cardSlide(0, 0.12), fx.cardSlide(0.07, 0.1), fx.whoosh(2400, 600, 0.25, 0.06, 0.12), { inst: "musicbox", note: "A6", at: 0.3, dur: 0.3, gain: 0.3 }],
  otherSwap: [fx.cardSlide(0, 0.06), fx.cardSlide(0.06, 0.05)],
  submit: [fx.cardSlide(0, 0.12), fx.thud(220, 0.12, 0.22, 0.06), ...fx.arp("harp", ["G5", "C6"], 0.07, 0.5, 0.5)],
  otherSubmit: [fx.cardSlide(0, 0.07), { inst: "pizz", note: "G4", at: 0.04, dur: 0.2, gain: 0.35 }],
  tableDeal: (n: number) => [
    ...Array.from({ length: Math.max(3, Math.min(15, n)) }, (_, i) => fx.cardSlide(i * 0.07, 0.08)),
    ...fx.arp("glock", ["C6", "E6", "G6"], 0.09, 0.4, 0.3).map((p) => ({ ...p, at: (p.at ?? 0) + Math.min(15, n) * 0.07 })),
  ],
  vote: [fx.thud(320, 0.12, 0.25), fx.click(2000, 0.08, 0.02), { inst: "bell", note: "E6", at: 0.04, dur: 0.6, gain: 0.35 }],
  otherVote: [{ inst: "tock", note: "C6", at: 0, dur: 0.05, gain: 0.4 }, { inst: "musicbox", note: "E6", at: 0.03, dur: 0.2, gain: 0.2 }],
  myTurn: [...fx.arp("musicbox", ["C6", "E6", "G6"], 0.09, 0.5, 0.55), fx.pop(700, 1300, 0.08, 0.22)],
  tick: [fx.click(2100, 0.1)],
  timeout: [fx.buzz(330, 210, 0.3, 0.09), { wave: "noise", dur: 0.35, peak: 0.05, attack: 0.02, filter: { type: "bandpass", freq: 1600, q: 1.5 } }],
  flip: (i: number) => {
    const scale = ["C5", "D5", "E5", "G5", "A5", "C6", "D6", "E6", "G6", "A6", "C7", "D7", "E7", "G7", "A7"];
    return [fx.cardSlide(0, 0.1), { wave: "noise", at: 0.03, dur: 0.08, peak: 0.06, attack: 0.01, filter: { type: "highpass", freq: 3000 } }, { inst: "musicbox", note: scale[Math.max(0, Math.min(scale.length - 1, i))], at: 0.05, dur: 0.4, gain: 0.45 }];
  },
  voteLand: (n: number) => Array.from({ length: Math.max(1, Math.min(7, n)) }, (_, i) => [fx.pop(500 + i * 90, 1000 + i * 120, 0.09, i * 0.08), fx.click(1700 + i * 100, 0.06, i * 0.08 + 0.02)]).flat(),
  tellerGlow: [fx.whoosh(500, 5200, 0.6, 0.06), ...fx.chord("choir", ["C4", "G4", "E5"], 1.4, 0.3, 0.1), ...fx.arp("glock", ["G6", "C7", "E7"], 0.07, 0.6, 0.35)],
  split: [...fx.arp("harp", ["C5", "E5", "G5", "B5", "D6"], 0.06, 0.9, 0.6), ...fx.chord("bell", ["C6", "E6", "G6"], 1.4, 0.4, 0.3), { inst: "triangle", note: "C6", at: 0.3, dur: 0.8, gain: 0.5 }],
  allNone: [...fx.arp("musicbox", ["G5", "E5", "C5"], 0.14, 0.6, 0.5), ...fx.chord("pad", ["A3", "C4", "E4"], 1.4, 0.3, 0.25), { wave: "sine", freq: 520, to: 340, glide: 0.6, dur: 0.7, peak: 0.05, attack: 0.05, at: 0.1 }],
  decoyHit: [fx.pop(380, 1400, 0.14), ...fx.coin(0.06, 2600, 0.1), { inst: "pizz", note: "E5", at: 0.06, dur: 0.25, gain: 0.45 }],
  points: (n: number) => {
    if (n >= 5) return [...fx.coin(0, 2400, 0.12), ...fx.coin(0.07, 2900, 0.11), ...fx.coin(0.14, 3400, 0.1), ...fx.arp("glock", ["C6", "E6", "G6", "C7"], 0.05, 0.4, 0.4)];
    if (n >= 3) return [...fx.coin(0, 2400, 0.11), ...fx.coin(0.08, 3000, 0.1), { inst: "glock", note: "G6", at: 0.1, dur: 0.4, gain: 0.35 }];
    if (n >= 1) return [...fx.coin(0, 2600, 0.1)];
    return [{ inst: "pizz", note: "C4", at: 0, dur: 0.2, gain: 0.3 }];
  },
  nextRound: [{ wave: "noise", dur: 0.35, peak: 0.07, attack: 0.05, filter: { type: "bandpass", freq: 900, to: 3200, q: 0.7 } }, ...fx.arp("harp", ["G4", "C5", "E5", "G5"], 0.08, 0.7, 0.45)],
  victory: [
    ...fx.arp("musicbox", ["C6", "E6", "G6", "C7", "E7", "G7"], 0.08, 0.8, 0.7),
    ...fx.chord("strings", ["C4", "E4", "G4", "C5"], 1.8, 0.4, 0.45),
    ...fx.chord("choir", ["C4", "G4", "E5"], 2, 0.3, 0.45),
    ...fx.arp("harp", ["C4", "G4", "C5", "E5", "G5", "C6", "E6", "G6"], 0.04, 1, 0.5),
    { inst: "timpani", note: "C2", at: 0.45, dur: 1, gain: 0.6 },
    { inst: "triangle", note: "C6", at: 0.45, dur: 1, gain: 0.5 },
  ],
  defeat: [...fx.arp("musicbox", ["E6", "C6", "A5", "F5", "E5"], 0.18, 0.9, 0.5), ...fx.chord("pad", ["F3", "A3", "C4"], 1.8, 0.35, 0.45), ...fx.chord("pad", ["C3", "G3", "E4"], 1.8, 0.3, 1.3)],
} satisfies Record<string, SfxRecipe>;

export type DreamCueName = keyof typeof SFX;
export type DreamCue = DreamCueName | { name: DreamCueName; arg: number };

const BARS_CHORDS = [
  ["C3", "E4+G4"],
  ["A2", "C4+E4"],
  ["F2", "A3+C4"],
  ["G2", "B3+D4"],
  ["C3", "E4+G4"],
  ["E2", "G3+B3"],
  ["F2", "A3+C4"],
  ["G2", "B3+D4"],
  ["A2", "C4+E4"],
  ["F2", "A3+C4"],
  ["C3", "E4+G4"],
  ["G2", "B3+D4"],
  ["F2", "A3+C4"],
  ["G2", "B3+D4"],
  ["C3", "E4+G4"],
  ["C3", "E4+G4"],
] as const;

const PADS = ["C4+E4+G4", "A3+C4+E4", "F3+A3+C4", "G3+B3+D4", "C4+E4+G4", "E3+G3+B3", "F3+A3+C4", "G3+B3+D4", "A3+C4+E4", "F3+A3+C4", "C4+E4+G4", "G3+B3+D4", "F3+A3+C4", "G3+B3+D4", "C4+E4+G4", "C4+E4+G4"];

export const DREAM_SKETCHBOOK_SUITE: SuiteConfig = {
  bpm: 72,
  swing: 0,
  tracks: [
    // 3/4 — one token per quarter (div 4), 16 bars = 48 tokens = 192 steps
    { voice: "pizz", div: 4, pattern: BARS_CHORDS.map(([root]) => `${root} . .`).join(" | "), gain: 0.42 },
    { voice: "harp", div: 4, pattern: BARS_CHORDS.map(([, chord]) => `. ${chord} ${chord}`).join(" | "), gain: 0.16 },
    {
      voice: "musicbox",
      div: 2,
      pattern:
        "E5 - G5 - C6 - | B5 - A5 - E5 - | F5 - A5 - C6 - | D6 - B5 - G5 - | E5 - G5 - E6 - | D6 - B5 - G5 - | A5 - C6 - F5 - | G5 - - - . . | " +
        "C6 - B5 - A5 - | A5 - F5 - C5 - | E5 - G5 - C6 - | B5 - D6 - G5 - | A5 - C6 - F6 - | E6 - D6 - B5 - | C6 - - - G5 - | C6 - - - . .",
      gain: 0.2,
    },
    { voice: "pad", div: 12, pattern: PADS.join(" "), gain: 0.07 },
    { voice: "glock", div: 4, pattern: ". . . | . . . | . . . | . . G6 | . . . | . . . | . . . | . E6 . | . . . | . . . | . . . | . . D6 | . . . | . . . | . . . | . C7 .", gain: 0.1 },
    { voice: "strings", div: 12, pattern: PADS.join(" "), gain: 0.15, level: 1 },
    { voice: "timpani", div: 12, pattern: BARS_CHORDS.map(([root]) => root.replace(/\d$/, (d) => String(Number(d) - 1))).join(" "), gain: 0.26, level: 1 },
    { voice: "triangle", div: 4, pattern: "x . . | . . . | . . . | . . .", gain: 0.25, level: 1 },
  ],
  sfx: SFX,
};

export const getDreamSketchbookSound = defineSuite(DREAM_SKETCHBOOK_SUITE);

/** BGM intensity: 1 in the last two rounds and during every reveal. */
export function dreamIntensity(state: GameState): number {
  if (state.phase === "ended") return 0;
  if (state.phase === "reveal") return 1;
  return state.totalRounds - state.round <= 2 ? 1 : 0;
}

const filled = (xs: ReadonlyArray<unknown>) => xs.filter((x) => x !== null).length;

/**
 * Sounds every client hears for one engine step. The viewer's own actions
 * already played locally (select → submit / vote / swap), so those are
 * skipped here. The staged reveal (flips, vote tokens, outcome, points) is
 * timed by the board instead, and so are my-turn, victory and defeat.
 */
export function dreamSoundCues(prev: GameState, next: GameState): DreamCue[] {
  if (prev === next || prev.version === next.version) return [];
  const me = next.viewer;
  const cues: DreamCue[] = [];
  if (prev.phase === "story" && next.phase === "pick") cues.push(next.autoClue ? "timeout" : "tell");
  if (prev.phase === next.phase && prev.step === next.step) {
    // someone else swapped
    for (let seat = 0; seat < next.seatCount; seat++) {
      if (seat !== me && next.swapsLeft[seat] < prev.swapsLeft[seat]) {
        cues.push("otherSwap");
        break;
      }
    }
    if (next.phase === "pick" && filled(next.submissions) > filled(prev.submissions) && !(me >= 0 && prev.submissions[me] === null && next.submissions[me] !== null)) cues.push("otherSubmit");
    if (next.phase === "vote" && filled(next.votes) > filled(prev.votes) && !(me >= 0 && prev.votes[me] === null && next.votes[me] !== null)) cues.push("otherVote");
  }
  if (prev.phase === "pick" && next.phase === "vote") {
    if (prev.submissions.some((x, seat) => x === null && seat !== prev.teller && seat !== me)) cues.push("timeout");
    cues.push({ name: "tableDeal", arg: next.table.length });
  }
  if (prev.phase === "vote" && next.phase === "reveal" && prev.votes.some((v, seat) => v === null && seat !== prev.teller)) cues.push("timeout");
  if (prev.phase === "reveal" && next.phase === "story") cues.push("nextRound");
  return cues;
}
