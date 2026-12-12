import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { goodFor, remaining, teamOf, type GameState, type Seat } from "./engine";

/**
 * 암호 단어 작전 "Cipher Room" suite — a hushed D-minor spy lounge at 108 BPM:
 * walking upright bass, vibes motif, brushes, ride and rim clicks. Intensity 1
 * (either team down to its last two agents) adds strings and a timpani pulse.
 *
 * SFX: clue sent (typewriter + bell), vote tap, own card (vibes up), citizen
 * (soft thud), enemy card (falling buzz), 🗝️ key (coins + bell), 💣 bomb
 * (boom + crack), turn hand-over whoosh, last-5-s tick, win / lose.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  clue: [fx.click(2300, 0.22), fx.click(2000, 0.2, 0.06), fx.click(2400, 0.2, 0.12), fx.click(2100, 0.2, 0.18), { inst: "bell", note: "A5", at: 0.26, dur: 0.6, gain: 0.75 }],
  vote: [fx.click(1700, 0.12), fx.pop(500, 820, 0.14)],
  own: fx.arp("vibes", ["D5", "F5", "A5", "D6"], 0.06, 0.45, 0.75),
  civ: [fx.thud(210, 0.18, 0.32), { inst: "vibes", note: "A4", at: 0.05, dur: 0.35, gain: 0.3 }],
  enemy: [fx.buzz(330, 160, 0.3, 0.12), ...fx.arp("vibes", ["A5", "F5", "D5"], 0.07, 0.35, 0.5)],
  vault: [...fx.coin(0, 2600, 0.12), ...fx.coin(0.09, 3000, 0.1), ...fx.chord("bell", ["D6", "F#6", "A6"], 1.2, 0.5, 0.15)],
  bomb: [fx.thud(70, 0.6, 0.4), ...fx.crack(0.05, 0.28), fx.buzz(180, 60, 0.6, 0.1, 0.1)],
  turn: [fx.whoosh(1800, 600, 0.32, 0.34), { inst: "vibes", note: "D5", at: 0.12, dur: 0.4, gain: 0.35 }],
  tick: [fx.click(2100, 0.15)],
  victory: [...fx.arp("vibes", ["D5", "F5", "A5", "C6", "D6", "F6"], 0.08, 0.6, 0.8), ...fx.chord("bell", ["D5", "F#5", "A5", "D6"], 2.2, 0.6, 0.5)],
  defeat: [...fx.arp("vibes", ["A5", "F5", "D5", "A4"], 0.12, 0.6, 0.6), fx.thud(110, 0.4, 0.3, 0.45)],
} satisfies Record<string, SfxRecipe>;

export type CipherCue = keyof typeof SFX;

export const CIPHER_WORDS_SUITE: SuiteConfig = {
  bpm: 108,
  swing: 0.12,
  tracks: [
    { voice: "vibes", div: 2, pattern: "D5 . F5 . A5 . . . | G5 . F5 . E5 . . . | D5 . F5 . C6 . A5 . | G5 . . . - . . . | Bb4 . D5 . F5 . . . | A5 . G5 . F5 . E5 . | D5 . E5 . F5 . A5 . | D5 . . . - . . .", gain: 0.26 },
    { voice: "upright", div: 4, pattern: "D2 F2 A2 C3 | D3 C3 A2 F2 | G2 Bb2 D3 F3 | E3 D3 Bb2 G2 | Bb1 D2 F2 A2 | A1 C#2 E2 G2 | D2 F2 A2 C3 | D2 A1 D2 .", gain: 0.5 },
    { voice: "epiano", div: 8, pattern: "D3+F3+A3+C4 . G3+Bb3+D4+F4 . Bb2+D3+F3+A3 A2+C#3+E3+G3 D3+F3+A3+C4 .", gain: 0.14 },
    { voice: "brush", div: 4, pattern: "x . x . x . x .", gain: 0.14 },
    { voice: "ride", div: 4, pattern: "x . x x x . x x", gain: 0.07 },
    { voice: "rim", div: 4, pattern: ". . x . . . x .", gain: 0.1 },
    { voice: "strings", div: 8, pattern: "D4+F4+A4 G4+Bb4+D5 Bb3+D4+F4 A3+C#4+E4", gain: 0.34, level: 1 },
    { voice: "timpani", div: 4, pattern: "D2 . . . A1 . . .", gain: 0.45, level: 1 },
    { voice: "hat", div: 4, pattern: "x x x x x x x x", gain: 0.06, level: 1 },
  ],
  sfx: SFX,
};

export const getCipherWordsSound = defineSuite(CIPHER_WORDS_SUITE);

/** BGM intensity: 1 once either team is down to its last two agents. */
export function cipherIntensity(state: GameState): number {
  return state.phase !== "ended" && Math.min(remaining(state, 0), remaining(state, 1)) <= 2 ? 1 : 0;
}

/** Sounds for one engine step, from my seat's point of view. */
export function cipherSoundCuesFor(me: Seat) {
  return (prev: GameState, next: GameState): CipherCue[] => {
    if (prev === next) return [];
    const cues: CipherCue[] = [];
    if (prev.votes[me] !== next.votes[me] && next.votes[me] !== null && prev.stage === next.stage) cues.push("vote");
    const ev = next.last;
    if (ev && ev !== prev.last && ev.seq !== prev.last?.seq) {
      if (ev.type === "clue") cues.push("clue");
      else if (ev.type === "reveal") {
        const kind = next.cards[ev.card]?.kind;
        if (kind === "bomb") cues.push("bomb");
        else if (kind === "vault") cues.push("vault");
        else if (kind && goodFor(kind, ev.team)) cues.push("own");
        else if (kind === "civ") cues.push("civ");
        else cues.push("enemy");
      }
      if (next.phase === "clue" && prev.phase === "guess") cues.push("turn");
    }
    if (next.phase === "ended" && prev.phase !== "ended") cues.push(next.outcome?.winner === teamOf(me) ? "victory" : "defeat");
    return cues;
  };
}
