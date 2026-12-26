import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { HanyangState } from "./engine";

/**
 * 한양 성곽 잇기 "Stone & Gayageum" suite — a gentle court-garden walk at
 * 88 BPM in A minor pentatonic: plucked harp/koto-like arpeggios over a
 * soft lute bass, woodblock like a mason's mallet. Intensity 1 (the last
 * 8 tiles) adds a flute line.
 *
 * SFX: pick a tile, rotate, tile laid, banner planted, district closed,
 * road closed, my turn, turn passes, hint, last-5-s tick, timeout, discard,
 * final fanfare.
 */

const SFX = {
  ui: [fx.click(1400, 0.08)],
  select: [fx.pop(520, 1100, 0.12)],
  rotate: [fx.click(900, 0.1), fx.click(1300, 0.08, 0.04)],
  place: [fx.thud(170, 0.28, 0.22), fx.click(700, 0.12, 0.03)],
  banner: [fx.whoosh(600, 1800, 0.22, 0.08), ...fx.arp("glock", ["E5", "A5"], 0.06, 0.4, 0.4)],
  wall: [fx.thud(120, 0.3, 0.3), fx.thud(150, 0.25, 0.25, 0.1), ...fx.arp("harp", ["A4", "C5", "E5", "A5", "C6"], 0.07, 0.55, 0.6)],
  road: [fx.cardSlide(0, 0.12), ...fx.arp("bell", ["E5", "G5", "A5"], 0.07, 0.4, 0.5)],
  myTurn: fx.arp("harp", ["E4", "A4", "C5", "E5"], 0.06, 0.5, 0.55),
  turn: [fx.click(800, 0.09)],
  hint: fx.arp("glock", ["D5", "A5"], 0.07, 0.3, 0.45),
  tick: [fx.click(2100, 0.1)],
  timeout: [fx.buzz(300, 200, 0.3, 0.1)],
  discard: [fx.whoosh(1400, 400, 0.25, 0.08)],
  victory: [...fx.arp("harp", ["A3", "C4", "E4", "A4", "C5", "E5", "A5"], 0.08, 0.7, 0.8), ...fx.chord("choir", ["A3", "E4", "A4", "C5"], 2.2, 0.5, 0.5)],
} satisfies Record<string, SfxRecipe>;

export type HanyangCue = keyof typeof SFX;

export const HANYANG_WALLS_SUITE: SuiteConfig = {
  bpm: 88,
  bgmLevel: 0.5,
  swing: 0.06,
  tracks: [
    { voice: "harp", div: 4, pattern: "A4 C5 E5 C5 | G4 C5 D5 C5 | A4 C5 E5 G5 | E5 D5 C5 D5", gain: 0.22 },
    { voice: "lute", div: 2, pattern: "A2 . E3 . | C3 . G2 . | A2 . E3 . | D3 . E3 .", gain: 0.38 },
    { voice: "woodblock", div: 4, pattern: "x . . . x . x . | x . . . x . . .", gain: 0.22 },
    { voice: "shaker", div: 4, pattern: ". . x . . . x .", gain: 0.16 },
    { voice: "flute", div: 2, pattern: "E5 . . G5 | A5 . G5 E5 | D5 . . E5 | C5 . A4 .", gain: 0.18, level: 1 },
  ],
  sfx: SFX,
};

export const getHanyangWallsSound = defineSuite(HANYANG_WALLS_SUITE);

const tilesLeft = (s: HanyangState) => s.bagLeft + s.hands.reduce((a, h) => a + h.length, 0);

/** BGM intensity: 1 for the last 8 tiles. */
export function hanyangIntensity(state: HanyangState): number {
  return state.phase !== "gameOver" && tilesLeft(state) <= 8 ? 1 : 0;
}

/** Sounds for one engine step (all clients hear the same thing, plus the viewer's own turn chime). */
export function hanyangSoundCues(prev: HanyangState, next: HanyangState, viewerSeat?: number): HanyangCue[] {
  if (prev === next) return [];
  const cues: HanyangCue[] = [];
  for (const e of next.log.filter((x) => x.seq > prev.seq)) {
    if (e.kind === "timeout") cues.push("timeout");
    else if (e.kind === "place") cues.push(e.banner ? "banner" : "place");
    else if (e.kind === "score") cues.push(e.feature === "wall" ? "wall" : "road");
    else if (e.kind === "discard") cues.push("discard");
    else if (e.kind === "turn") cues.push(e.seat === viewerSeat ? "myTurn" : "turn");
  }
  if (prev.phase !== "gameOver" && next.phase === "gameOver") cues.push("victory");
  return [...new Set(cues)];
}
