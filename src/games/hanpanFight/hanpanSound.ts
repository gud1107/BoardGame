import { defineSuite, fx, type SfxPart, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { Ev } from "./sim";
import { IMPACTS, SHOT_KINDS } from "./sim";
import { SLOTS, fighterAt } from "./data";

/**
 * 한판 붙자! "Moonlit Ring" — 미 계면조(E G A B D) 148 BPM. 북과 장구 위로 가야금 같은 줄 소리가 몰아치고
 * 판이 뜨거워지면 대금 같은 피리가 올라탄다.
 *   0 선수 고르기·결과 · 1 싸움 · 2 마지막 라운드나 위험한 체력
 *
 * 효과음은 시합의 사건(sim.ts `Ev`)마다 `cueOf`가 고른다. 소리로만 알리는 신호는 없다 — 벼락 자리·봉인진·
 * 기력 가득·시간 부족은 모두 화면에도 보인다(접근성).
 */

const noise = (peak: number, dur: number, freq: number, to: number, type: BiquadFilterType = "bandpass", q = 0.8, at = 0): SfxPart => ({ wave: "noise", at, dur, peak, attack: 0.001, filter: { type, freq, to, q } });

/** 때리는 소리: 짧고 마른 "딱" + 낮은 "퍽". p = 세기 0~1 */
const smack = (p: number, snap: number, body: number): SfxPart[] => [
  noise(0.16 + 0.16 * p, 0.05 + 0.03 * p, snap, snap * 0.5, "bandpass", 1.1),
  { wave: "sine", freq: body * (1.6 - 0.35 * p), to: body * 0.55, glide: 0.07 + 0.05 * p, dur: 0.11 + 0.13 * p, peak: 0.24 + 0.24 * p, attack: 0.001 },
  noise(0.06 + 0.1 * p, 0.1 + 0.12 * p, 900, 180, "lowpass", 0.5, 0.006),
];

const SFX = {
  /* 휘두름 */
  swingL: [fx.whoosh(1400, 3200, 0.1, 0.09)],
  swingH: [fx.whoosh(600, 2300, 0.2, 0.14)],
  swingS: [fx.whoosh(420, 2900, 0.3, 0.14), { wave: "triangle", freq: 260, to: 620, glide: 0.2, dur: 0.24, peak: 0.05, attack: 0.02 }],
  swingB: [fx.whoosh(2400, 6200, 0.16, 0.09)],
  /* 맞음 (arg = 세기 0~1) */
  fist: (p: number) => smack(p, 2300, 150),
  kick: (p: number) => [...smack(p, 1700, 118), noise(0.07, 0.04, 3600, 2400, "bandpass", 2)],
  body: (p: number) => [...smack(p, 900, 92), fx.thud(70, 0.22, 0.2 + 0.2 * p)],
  blade: (p: number) => [noise(0.2 + 0.1 * p, 0.14, 5200, 1500, "bandpass", 1.6), { wave: "triangle", freq: 1900, to: 760, glide: 0.09, dur: 0.16, peak: 0.1, attack: 0.001 }, ...smack(p * 0.7, 2600, 170)],
  magic: (p: number) => [...fx.arp("glock", ["E6", "B5", "G5"], 0.03, 0.22, 0.4), { wave: "sine", freq: 760, to: 170, glide: 0.18, dur: 0.24, peak: 0.16 + 0.12 * p, attack: 0.002 }, noise(0.1, 0.12, 3000, 700)],
  counter: [{ wave: "square", freq: 1320, to: 660, glide: 0.1, dur: 0.14, peak: 0.06, attack: 0.001, filter: { type: "lowpass", freq: 3200 } }, { inst: "bell", note: "E6", dur: 0.5, gain: 0.45 }],
  /* 막음 */
  guard: [noise(0.13, 0.07, 1100, 420, "bandpass", 1.2), { wave: "triangle", freq: 300, to: 190, glide: 0.05, dur: 0.1, peak: 0.15, attack: 0.001 }],
  just: [{ inst: "bell", note: "B5", dur: 0.7, gain: 0.7 }, { inst: "glock", note: "E6", at: 0.05, dur: 0.6, gain: 0.7 }, noise(0.1, 0.05, 5200, 3600)],
  armor: [fx.thud(120, 0.16, 0.34), { wave: "square", freq: 210, to: 150, glide: 0.08, dur: 0.12, peak: 0.06, attack: 0.001, filter: { type: "lowpass", freq: 900 } }],
  parry: [fx.whoosh(5200, 500, 0.26, 0.16), ...fx.arp("koto", ["E5", "G5", "B5", "E6"], 0.04, 0.4, 0.7)],
  /* 잡기 */
  grab: [noise(0.14, 0.08, 700, 260, "lowpass"), { wave: "triangle", freq: 210, to: 130, glide: 0.08, dur: 0.12, peak: 0.2, attack: 0.002 }],
  slam: [fx.thud(52, 0.5, 0.62), noise(0.26, 0.3, 1600, 110, "lowpass", 0.6), { inst: "taiko", note: "C4", gain: 0.8 }],
  tech: [{ inst: "clap", note: "C4", gain: 0.8 }, { inst: "bell", note: "G5", dur: 0.35, gain: 0.45 }],
  /* 몸 */
  jump: [fx.whoosh(500, 1700, 0.15, 0.15)],
  land: [fx.thud(130, 0.08, 0.14)],
  dash: [fx.whoosh(380, 1700, 0.18, 0.17)],
  roll: [fx.whoosh(300, 1100, 0.3, 0.09), fx.thud(110, 0.1, 0.14, 0.2)],
  trip: [fx.whoosh(1300, 380, 0.16, 0.15)],
  ground: [fx.thud(74, 0.26, 0.4), noise(0.1, 0.16, 800, 160, "lowpass")],
  wall: [fx.thud(60, 0.38, 0.52), noise(0.2, 0.2, 2200, 260, "lowpass"), { inst: "taiko", note: "C4", gain: 0.6 }],
  burst: [{ wave: "sine", freq: 120, to: 1100, glide: 0.22, dur: 0.3, peak: 0.2, attack: 0.002 }, noise(0.24, 0.42, 5200, 400), ...fx.chord("brass", ["E4", "B4", "E5"], 0.4, 0.6, 0.06)],
  deny: [{ wave: "square", freq: 170, to: 140, glide: 0.05, dur: 0.07, peak: 0.07, attack: 0.002, filter: { type: "lowpass", freq: 900 } }],
  /* 초필살: 숨을 모으는 소리 + 징 */
  super: [{ inst: "gong", note: "C4", gain: 0.9 }, { wave: "sawtooth", freq: 82, to: 330, glide: 0.62, dur: 0.7, peak: 0.12, attack: 0.05, filter: { type: "lowpass", freq: 500, to: 3600 } }, noise(0.12, 0.7, 400, 5200, "bandpass", 0.7), ...fx.arp("koto", ["E4", "G4", "B4", "E5", "G5"], 0.06, 0.5, 0.8)],
  /** 기력이 가득 참 */
  ready: [{ inst: "koto", note: "E5", dur: 0.4, gain: 0.7 }, { inst: "koto", note: "B5", at: 0.07, dur: 0.5, gain: 0.7 }],
  /* 날아가는 것 */
  wind: [fx.whoosh(700, 4200, 0.34, 0.16)],
  charm: [fx.whoosh(2200, 3800, 0.2, 0.08), { inst: "glock", note: "B5", dur: 0.25, gain: 0.35 }],
  moon: [fx.whoosh(3000, 1200, 0.4, 0.11), { inst: "bell", note: "D6", dur: 0.5, gain: 0.25 }],
  boltAim: [{ wave: "sawtooth", freq: 900, to: 1500, glide: 0.4, dur: 0.46, peak: 0.075, attack: 0.05, filter: { type: "bandpass", freq: 1800, q: 3 } }],
  bolt: [noise(0.34, 0.09, 6400, 1400, "highpass", 0.4), noise(0.26, 0.7, 1500, 80, "lowpass", 0.5, 0.03), fx.thud(48, 0.55, 0.5)],
  seal: [...fx.arp("vibes", ["E4", "B4", "D5"], 0.06, 0.4, 0.5)],
  tiger: [{ wave: "sawtooth", freq: 96, to: 58, glide: 0.8, dur: 0.95, peak: 0.24, attack: 0.05, tremolo: 34, filter: { type: "lowpass", freq: 900, to: 380 } }, noise(0.14, 0.8, 520, 190, "bandpass", 0.8)],
  clash: [{ inst: "bell", note: "E5", dur: 0.4, gain: 0.5 }, noise(0.2, 0.16, 3800, 700)],
  /* 진행 */
  round: [{ inst: "taiko", note: "C4", gain: 0.9 }, { inst: "taiko", note: "C4", at: 0.16, gain: 0.7 }, { inst: "taiko", note: "C4", at: 0.32, gain: 1 }],
  fight: [{ inst: "gong", note: "C4", gain: 0.7 }, ...fx.chord("brass", ["E3", "B3", "E4"], 0.45, 0.7), { inst: "clap", note: "C4", gain: 0.7 }],
  /** 마지막 5초 */
  tick: [{ inst: "woodblock", note: "C5", gain: 0.9 }],
  time: [{ inst: "gong", note: "C4", gain: 1 }],
  ko: [fx.thud(40, 0.9, 0.7), noise(0.32, 0.6, 2600, 90, "lowpass", 0.5), { inst: "gong", note: "C4", at: 0.05, gain: 1.1 }, { inst: "taiko", note: "C4", gain: 1 }],
  /** 관중: arg = 세기 0~1 */
  cheer: (p: number) => [
    { wave: "noise", dur: 1.1 + p * 0.9, peak: 0.05 + 0.09 * p, attack: 0.16, filter: { type: "bandpass", freq: 720, to: 1250, q: 0.9 } },
    { wave: "noise", at: 0.05, dur: 0.9 + p * 0.7, peak: 0.03 + 0.05 * p, attack: 0.2, filter: { type: "bandpass", freq: 1900, to: 2500, q: 1.4 } },
  ],
  roundWin: [...fx.arp("koto", ["E5", "G5", "A5", "B5", "E6"], 0.06, 0.5, 0.8), { inst: "taiko", note: "C4", at: 0.3, gain: 0.7 }],
  roundLose: [{ inst: "koto", note: "B4", dur: 0.5, gain: 0.7 }, { inst: "koto", note: "G4", at: 0.16, dur: 0.5, gain: 0.7 }, { inst: "koto", note: "E4", at: 0.34, dur: 0.8, gain: 0.7 }],
  victory: [...fx.arp("brass", ["E4", "G4", "B4", "E5"], 0.1, 0.5, 0.8), ...fx.chord("strings", ["E4", "G#4", "B4", "E5"], 1.8, 0.7, 0.4), { inst: "gong", note: "C4", at: 0.4, gain: 0.7 }],
  defeat: [{ inst: "shakuhachi", note: "B4", dur: 0.5, gain: 0.6 }, { inst: "shakuhachi", note: "A4", at: 0.45, dur: 0.5, gain: 0.6 }, { inst: "shakuhachi", note: "E4", at: 0.9, dur: 1.2, gain: 0.6 }],
  record: [...fx.arp("koto", ["E5", "G5", "B5", "D6", "E6"], 0.06, 0.6, 0.9), ...fx.chord("strings", ["E4", "G#4", "B4"], 1.6, 0.6, 0.3)],
  /** 도전자 등장 · 다음 상대 */
  versus: [{ inst: "taiko", note: "C4", gain: 1 }, fx.whoosh(300, 4200, 0.36, 0.16), ...fx.chord("brass", ["E3", "B3", "E4", "G4"], 0.6, 0.6, 0.3)],
  /* 고르기 화면 */
  move: [fx.click(900, 0.1)],
  pick: [{ inst: "koto", note: "E5", dur: 0.35, gain: 0.8 }, { inst: "koto", note: "B5", at: 0.06, dur: 0.5, gain: 0.8 }, { inst: "clap", note: "C4", gain: 0.4 }],
  shout: [{ wave: "noise", dur: 0.5, peak: 0.1, attack: 0.08, filter: { type: "bandpass", freq: 900, to: 1500, q: 1 } }, { inst: "clap", note: "C4", gain: 0.5 }],
  ui: [fx.click(1200, 0.12)],
} satisfies Record<string, SfxRecipe>;

export type HanpanSfx = keyof typeof SFX;

export const HANPAN_SUITE: SuiteConfig = {
  bpm: 148,
  // 타격음이 주인공이다: 배경음을 기본(0.25)보다 낮춘다
  bgmLevel: 0.13,
  swing: 0.06,
  tracks: [
    { voice: "taiko", pattern: "x . . x . . x . x . . x . x x .", gain: 0.34 },
    { voice: "woodblock", pattern: ". . x . . x . . . . x . . x . x", gain: 0.12 },
    { voice: "kick", pattern: "x . . . x . . . x . . . x . . .", gain: 0.36, level: 1 },
    { voice: "snare", pattern: ". . . . x . . . . . . . x . . x", gain: 0.2, level: 1 },
    { voice: "hat", pattern: "x . x . x . x . x . x . x . x x", gain: 0.1, level: 1 },
    { voice: "synthBass", pattern: "E2 . E2 E2 . E2 G2 . | E2 . E2 E2 . A2 G2 . | D2 . D2 D2 . D2 E2 . | A2 . A2 A2 . B2 G2 .", gain: 0.28 },
    { voice: "koto", pattern: "E4 . G4 A4 . B4 . A4 | G4 . E4 . D4 . E4 . | D4 . E4 G4 . A4 . G4 | A4 . B4 . A4 G4 E4 .", gain: 0.16 },
    { voice: "koto", div: 2, pattern: "B4 - E5 - D5 B4 A4 - | B4 - A4 - G4 - E4 - | A4 - D5 - B4 A4 G4 - | E5 - D5 - B4 - A4 -", gain: 0.09, level: 1 },
    { voice: "stab", pattern: "E3+B3+E4 . . . . . . . | . . . . . . E3+B3+E4 . | D3+A3+D4 . . . . . . . | . . . . . . A3+E4 .", gain: 0.12, level: 1 },
    { voice: "shakuhachi", div: 2, pattern: "E5 - - - D5 - B4 - | A4 - B4 - D5 - - - | G5 - - - E5 - D5 - | B4 - - - - - . .", gain: 0.09, level: 2 },
    { voice: "tom", pattern: ". . . . . . x . . . . x . x x x", gain: 0.24, level: 2 },
  ],
  sfx: SFX,
};

export const getHanpanSound = defineSuite(HANPAN_SUITE);

/** 시합의 사건 → 울릴 소리들 [이름, 세기] */
export function cueOf(e: Ev, chars: readonly [number, number]): [HanpanSfx, number?][] {
  switch (e.k) {
    case "swing": {
      const m = fighterAt(chars[e.s] ?? 0).moves[SLOTS[e.a]];
      if (m.hits[0]?.fx === "blade") return [["swingB"]];
      return [[m.kind === "light" ? "swingL" : m.kind === "special" ? "swingS" : "swingH"]];
    }
    case "hit": {
      const p = Math.min(1, e.a / 120);
      const out: [HanpanSfx, number?][] = [[IMPACTS[Math.floor(e.b / 10)] ?? "fist", p]];
      if (e.b % 10 === 1) out.push(["counter"]);
      if (e.a >= 90) out.push(["cheer", 0.35]);
      return out;
    }
    case "shot": {
      const kind = SHOT_KINDS[e.a];
      return [[kind === "bolt" ? "boltAim" : kind]];
    }
    case "ko":
      return [["ko"], ["cheer", 1]];
    case "super":
      return [["super"], ["cheer", 0.5]];
    case "slam":
      return [["slam"], ["cheer", 0.45]];
    case "just":
    case "parry":
    case "burst":
      return [[e.k], ["cheer", 0.4]];
    case "guard": case "armor": case "ground": case "wall": case "trip": case "clash": case "seal": case "bolt":
    case "jump": case "land": case "dash": case "roll": case "deny": case "grab": case "tech":
    case "round": case "fight": case "time":
      return [[e.k]];
    default:
      return [];
  }
}
