import { defineSuite, fx, type SfxPart, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { GameState, PitchResult } from "./engine";
import type { ReplayBeats } from "./replayTiming";
import { impactLayers } from "@/games/shared/impact";

/**
 * 야구 수싸움 "Ballpark Organ" suite — an original stadium-organ shuffle at
 * 120 BPM in F: walking organ bass, offbeat organ stabs, handclaps on 2 and 4,
 * a soft pad and an 8-bar organ tune over the four-bar changes (F–B♭–F–C).
 * Intensity 1 (two outs with a runner in scoring position, or the last inning
 * onward in a close game) swaps the tune for a rising eighth-note organ
 * "charge" riff and adds a tom drive.
 *
 * SFX follow the ball on the field (see `duelReplayCues`): the pitch's whoosh,
 * the mitt's pop and the umpire's call, a bat swish on a miss, the crack, the
 * crowd's "ooh" on a foul, a catch and a groan for an out, a roar for a hit,
 * fanfare for a home run, a coin chime per run, an organ walk-up for a walk.
 */

/** The catcher's mitt: a leathery pop. */
const mitt = (at = 0, peak = 1): SfxPart[] => [
  fx.thud(185, 0.1, 0.5 * peak, at),
  { wave: "noise", at, dur: 0.05, peak: 0.3 * peak, attack: 0.001, filter: { type: "bandpass", freq: 1100, q: 1.4 } },
];
/** A stylised umpire's shout (two vocal formants on a falling pitch) — no words, just the bark. */
const ump = (at = 0, long = 0.42, peak = 1): SfxPart[] => [
  { wave: "sawtooth", freq: 230, to: 165, glide: long, dur: long, peak: 0.075 * peak, at, attack: 0.03, filter: { type: "bandpass", freq: 760, q: 3 } },
  { wave: "sawtooth", freq: 230, to: 165, glide: long, dur: long, peak: 0.05 * peak, at, attack: 0.03, filter: { type: "bandpass", freq: 1450, q: 4 } },
];
/** The crowd: a roar (cheer), an "ooh" (near miss) and a groan. */
const cheer = (at = 0, dur = 1.6, peak = 0.12): SfxPart => ({ wave: "noise", at, dur, peak, attack: 0.18, filter: { type: "bandpass", freq: 1300, to: 1700, q: 0.6 } });
const ooh = (at = 0): SfxPart => ({ wave: "noise", at, dur: 0.9, peak: 0.08, attack: 0.25, filter: { type: "bandpass", freq: 480, to: 900, q: 1.6 } });
const groan = (at = 0): SfxPart => ({ wave: "noise", at, dur: 0.8, peak: 0.07, attack: 0.15, filter: { type: "bandpass", freq: 700, to: 380, q: 1.8 } });

const SFX = {
  ui: [fx.click(1500, 0.08)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  lock: [fx.click(2200, 0.1), fx.pop(500, 800, 0.08, 0.03)],
  pitch: [fx.whoosh(1500, 3600, 0.32, 0.06)],
  strike: [...mitt(), ...ump(0.12)],
  swingMiss: [fx.whoosh(700, 2600, 0.2, 0.13), ...mitt(0.06), ...ump(0.22, 0.3)],
  ball: [...mitt(0, 0.6), { wave: "sine", freq: 330, to: 300, glide: 0.2, dur: 0.22, peak: 0.07, at: 0.14, attack: 0.01 }],
  checkBall: [fx.whoosh(900, 1800, 0.12, 0.06), ...mitt(0.04, 0.6)],
  walk: [...fx.arp("organ", ["C4", "F4", "A4"], 0.13, 0.3, 0.35), cheer(0.1, 0.9, 0.05)],
  crack: [...fx.crack(0, 0.35), fx.whoosh(1800, 5200, 0.35, 0.06, 0.05), ...impactLayers("clack", 1, 0, 0.9), ...impactLayers("thump", 0.7, 0, 0.5)],
  bunt: [fx.click(900, 0.2), fx.thud(320, 0.08, 0.28)],
  foul: [fx.click(2600, 0.12), fx.whoosh(3000, 1200, 0.25, 0.05, 0.03), ooh(0.15)],
  catch: [...mitt(0, 0.8)],
  out: [...mitt(0, 0.8), groan(0.1), ...fx.chord("organ", ["C4", "E4"], 0.3, 0.2, 0.15)],
  groundOut: [...mitt(0, 0.6), ...mitt(0.45, 0.9), ...ump(0.55, 0.3), groan(0.6)],
  doublePlay: [...mitt(0, 0.6), ...mitt(0.4, 0.8), ...mitt(0.8, 0.9), ...ump(0.9, 0.3), groan(0.9)],
  hit: [cheer(0, 1.5, 0.12), ...fx.arp("organ", ["F4", "A4", "C5"], 0.1, 0.4, 0.4)],
  extraBase: [cheer(0, 2, 0.14), ...fx.arp("organ", ["F4", "A4", "C5", "F5"], 0.1, 0.45, 0.45)],
  homer: [
    cheer(0, 2.6, 0.16),
    ...fx.arp("organ", ["C4", "F4", "A4", "C5", "F5"], 0.12, 0.6, 0.55),
    ...fx.chord("brass", ["F4", "A4", "C5", "F5"], 1.2, 0.4, 0.7),
    fx.crack(1.1, 0.15)[0],
    fx.crack(1.4, 0.12)[0],
  ],
  strikeout: [...mitt(), ...ump(0.1, 0.6, 1.3), fx.buzz(330, 200, 0.35, 0.08, 0.12), ...fx.arp("organ", ["C5", "A4", "F4"], 0.09, 0.3, 0.3)],
  steal: [fx.whoosh(1200, 400, 0.45, 0.1), fx.thud(90, 0.3, 0.3, 0.35), cheer(0.4, 0.9, 0.07)],
  stealOut: [fx.whoosh(1200, 400, 0.45, 0.1), ...mitt(0.35), ...ump(0.45, 0.3), groan(0.5)],
  run: [...fx.coin(0, 2400, 0.1), ...fx.coin(0.08, 3000, 0.08)],
  side: [...fx.arp("organ", ["F4", "G4", "A4", "C5", "A4", "C5"], 0.11, 0.35, 0.45)],
  tick: [fx.click(2100, 0.1)],
  victory: [...fx.arp("organ", ["F4", "A4", "C5", "F5", "A5"], 0.13, 0.9, 0.6), ...fx.chord("brass", ["F4", "A4", "C5", "F5"], 1.8, 0.45, 0.65)],
} satisfies Record<string, SfxRecipe>;

export type DuelCue = keyof typeof SFX;

export const DIAMOND_DUEL_SUITE: SuiteConfig = {
  bpm: 120,
  bgmLevel: 0.5,
  tracks: [
    { voice: "organ", div: 4, pattern: "F2 A2 C3 D3 | A#2 D3 F3 G3 | F2 A2 C3 A2 | C3 E3 G3 E3", gain: 0.14 },
    { voice: "organ", div: 4, pattern: ". F4+A4+C5 . F4+A4+C5 | . F4+A#4+D5 . F4+A#4+D5 | . F4+A4+C5 . F4+A4+C5 | . E4+G4+C5 . E4+G4+C5", gain: 0.07 },
    { voice: "clap", div: 4, pattern: ". x . x", gain: 0.12 },
    { voice: "softKick", div: 4, pattern: "x . x .", gain: 0.3 },
    { voice: "pad", div: 16, pattern: "F3+A3+C4 A#2+D3+F3 F3+A3+C4 C3+E3+G3", gain: 0.05 },
    // the tune: eight bars of eighths over two passes of the changes (drops out for the charge)
    {
      voice: "organ",
      div: 2,
      pattern:
        "C5 . A4 C5 F5 - - . | D5 . A#4 D5 F5 - D5 . | C5 . A4 C5 A4 - G4 F4 | G4 - - . C5 . E5 . | F5 . E5 F5 A5 - F5 . | F5 . D5 F5 A#5 - A5 G5 | A5 - F5 . C5 - A4 . | G4 . A4 A#4 C5 - - .",
      gain: 0.055,
      maxLevel: 1,
    },
    // the charge: eighth notes rising to each bar's chord tone (was half notes — an E held over B♭)
    { voice: "organ", div: 2, pattern: "C5 C5 D5 E5 F5 . F5 . | A#4 A#4 C5 D5 F5 . F5 . | C5 C5 D5 E5 F5 . F5 . | C5 C5 D5 E5 G5 . G5 .", gain: 0.085, level: 1 },
    { voice: "tom", div: 4, pattern: "x x . x", gain: 0.22, level: 1 },
  ],
  sfx: SFX,
};

export const getDiamondDuelSound = defineSuite(DIAMOND_DUEL_SUITE);

/** BGM intensity 1: a big spot — two outs with a runner in scoring position, or a close late game. */
export function duelIntensity(s: GameState): number {
  if (s.phase === "ended") return 0;
  if (s.outs === 2 && (s.bases[1] !== null || s.bases[2] !== null)) return 1;
  return s.inning >= s.options.innings && Math.abs(s.score[0] - s.score[1]) <= 1 ? 1 : 0;
}

/** Sounds for one step that aren't tied to the replay (the result's own sounds run on its clock: `duelReplayCues`). */
export function duelSoundCues(prev: GameState, next: GameState): DuelCue[] {
  if (prev === next) return [];
  return next.phase === "ended" && prev.phase !== "ended" ? ["victory"] : [];
}

export type CalloutTone = "strike" | "ball" | "foul" | "hit" | "out" | "homer" | "info";

/** One moment of a revealed pitch: sounds and (optionally) a big call-out, at a beat of the replay clock. */
export interface ReplayCue {
  beat: keyof ReplayBeats;
  /** Seconds after the beat. */
  delay?: number;
  sfx: DuelCue[];
  text?: string;
  sub?: string;
  tone?: CalloutTone;
}

const HIT_SFX: Partial<Record<string, DuelCue>> = { "1B": "hit", BH: "hit", "2B": "extraBase", "3B": "extraBase", HR: "homer" };

/**
 * Every sound and call-out of one revealed pitch, in replay order: the pitch, the call at the
 * plate (스트라이크 / 볼 / 파울 / 헛스윙 / 삼진 / 볼넷), the batted ball's fate when it comes
 * down (안타 / 아웃 / 홈런 …), a steal, the runs and the side retired. Public fields only, so
 * every device hears and sees the same thing.
 */
export function duelReplayCues(r: PitchResult): ReplayCue[] {
  const cues: ReplayCue[] = [{ beat: "release", sfx: ["pitch"] }];
  const walkOff = r.gameOver && r.half === 1 && r.runs > 0;
  const runsSub = r.runs > 0 ? `+${r.runs}점` : undefined;
  const count = `${r.balls}볼 ${r.strikes}스트라이크`;
  const play = r.play;
  if (r.kind === "ibb") {
    cues.push({ beat: "plate", sfx: ["walk"], text: "🙅 고의4구", sub: "1루로", tone: "ball" });
  } else if (r.kind === "called" || r.kind === "swinging") {
    const miss = r.kind === "swinging";
    if (play === "K") cues.push({ beat: "plate", sfx: miss ? ["swingMiss", "strikeout"] : ["strikeout"], text: miss ? "🔥 헛스윙 삼진!" : "🧊 루킹 삼진!", sub: `${r.outs === 0 && r.halfOver ? 3 : r.outs}아웃`, tone: "out" });
    else cues.push({ beat: "plate", sfx: [miss ? "swingMiss" : "strike"], text: miss ? "💨 헛스윙!" : "스트라이크!", sub: count, tone: "strike" });
  } else if (r.kind === "ball") {
    if (play === "BB") cues.push({ beat: "plate", sfx: [r.checked ? "checkBall" : "ball", "walk"], text: "🚶 볼넷!", sub: runsSub ? `밀어내기 ${runsSub}` : "1루로", tone: "ball" });
    else cues.push({ beat: "plate", sfx: [r.checked ? "checkBall" : "ball"], text: r.checked ? "체크 스윙 — 볼" : "볼", sub: count, tone: "ball" });
  } else if (r.kind === "foul") {
    cues.push({ beat: "plate", sfx: ["foul"], text: "파울!", sub: count, tone: "foul" });
  } else {
    // hit into play: the crack now, the verdict when it comes down
    cues.push({ beat: "plate", sfx: [r.kind === "bunt" ? "bunt" : "crack"] });
    if (play) {
      const info = PLAY_INFO_LABEL[play];
      const hitSfx = HIT_SFX[play];
      const sfx: DuelCue[] = hitSfx ? [hitSfx] : play === "DP" ? ["doublePlay"] : play === "GO" || play === "SAC" || play === "FC" ? ["groundOut"] : ["out"];
      const text = play === "HR" ? (r.before.bases.every((b) => b !== null) ? "🎆 만루 홈런!!" : "🎆 홈런!!") : info;
      const tone: CalloutTone = play === "HR" ? "homer" : hitSfx ? "hit" : play === "FC" ? "info" : "out";
      cues.push({ beat: "land", sfx, text, sub: runsSub ?? (tone === "out" ? `${r.halfOver ? 3 : r.outs}아웃` : undefined), tone });
    }
  }
  if (r.steal) {
    const base = r.steal.to === 1 ? "2루" : "3루";
    cues.push({ beat: "plate", delay: 0.8, sfx: [r.steal.ok ? "steal" : "stealOut"], text: r.steal.ok ? `🏃 ${base} 도루 성공!` : "🚫 도루 저지!", tone: r.steal.ok ? "hit" : "out" });
  }
  if (r.runs > 0) cues.push({ beat: "settle", sfx: ["run"] });
  if (walkOff) cues.push({ beat: "settle", delay: 0.2, sfx: ["homer"], text: "🎉 끝내기!", sub: runsSub, tone: "homer" });
  else if (r.halfOver && !r.gameOver) cues.push({ beat: "settle", delay: 0.5, sfx: ["side"], text: "쓰리아웃 — 공수 교대", tone: "info" });
  return cues;
}

const PLAY_INFO_LABEL: Record<string, string> = {
  "1B": "🏏 안타!",
  BH: "🐇 번트 안타!",
  "2B": "💥 2루타!",
  "3B": "⚡ 3루타!",
  GO: "땅볼 아웃",
  FO: "뜬공 아웃",
  LO: "직선타 아웃",
  PO: "내야 뜬공 아웃",
  DP: "✌️ 병살!",
  SF: "🙏 희생플라이",
  SAC: "🤏 희생번트",
  FC: "🔀 야수 선택",
};
