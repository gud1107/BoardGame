import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import type { FxEvent, GameState, Seat } from "./engine";

/**
 * 횃불 원정대 "Torchlit Depths" — D 단조 92 BPM 던전 탐험곡. 하프 아르페지오와 낮은 현,
 * 콘트라베이스, 횃불이 타닥이는 듯한 셰이커. 강도 1(전투)엔 타이코 북·금관 스탭·현 오스티나토,
 * 강도 2(수문장·보스)엔 팀파니 심장 박동과 합창이 더해진다.
 *
 * 효과음: 모든 행동에 하나씩 — 카드 내기, 베기/연타/큰 타격, 방어 막힘(쨍), 회복, 강화·약화,
 * 화상, 기절, 적 처치, 영웅이 맞음/쓰러짐/일어남, 적 행동, 소환, 횃불 증감, 어둠, 문 열기,
 * 층 이동, 투표, 영웅 선택, 보상·골드·유물, 모닥불(휴식/연마/장작), 상점, 사건, 턴 종료,
 * 라운드 시작, 마지막 5초 째깍, 전투 승리, 원정 성공/실패.
 */

const SFX = {
  ui: [fx.click(1500, 0.08)],
  invalid: [fx.buzz(240, 150, 0.18, 0.09)],
  select: [fx.pop(500, 800, 0.12)],
  card: [fx.cardSlide(0, 0.14), fx.whoosh(1800, 3800, 0.14, 0.05, 0.02)],
  // 맞는 소리: arg = 피해량
  slash: (n: number) => [fx.whoosh(4200, 900, 0.16, 0.12), fx.thud(170 - Math.min(60, n * 3), 0.2, 0.3 + Math.min(0.3, n * 0.02), 0.03), { wave: "noise" as const, at: 0.03, dur: 0.06, peak: 0.12, filter: { type: "highpass" as const, freq: 3500 } }],
  bigHit: [...fx.crack(0, 0.4), fx.thud(60, 0.5, 0.6, 0.02), fx.whoosh(600, 120, 0.5, 0.1, 0.05)],
  clang: [{ wave: "triangle" as const, freq: 1900, dur: 0.35, peak: 0.12, attack: 0.001 }, { wave: "triangle" as const, freq: 2870, dur: 0.25, peak: 0.08, attack: 0.001 }, { wave: "noise" as const, dur: 0.05, peak: 0.1, filter: { type: "highpass" as const, freq: 5000 } }],
  block: [fx.thud(220, 0.18, 0.25), { wave: "triangle" as const, freq: 900, to: 700, glide: 0.1, dur: 0.2, peak: 0.1, at: 0.02, attack: 0.002 }],
  heal: [...fx.arp("bell", ["A5", "C#6", "E6"], 0.06, 0.6, 0.45), fx.whoosh(1200, 4000, 0.4, 0.04)],
  buff: [...fx.arp("brass", ["D4", "A4", "D5"], 0.05, 0.35, 0.5)],
  debuff: [{ wave: "sawtooth" as const, freq: 400, to: 180, glide: 0.3, dur: 0.32, peak: 0.08, filter: { type: "lowpass" as const, freq: 1200 } }, ...fx.chord("strings", ["D3", "G#3"], 0.4, 0.25)],
  burn: [fx.whoosh(700, 2600, 0.45, 0.12), { wave: "noise" as const, at: 0.05, dur: 0.35, peak: 0.06, filter: { type: "bandpass" as const, freq: 1800, q: 0.6 } }],
  burnTick: [fx.whoosh(1400, 500, 0.25, 0.08), fx.thud(120, 0.12, 0.15, 0.02)],
  stun: [...fx.arp("glock", ["E6", "C6", "E6", "C6"], 0.05, 0.2, 0.5), fx.thud(200, 0.15, 0.3)],
  power: [...fx.arp("choir", ["D4", "F4", "A4"], 0.08, 0.7, 0.4), fx.whoosh(500, 3000, 0.6, 0.06)],
  energy: [fx.pop(600, 1600, 0.14), fx.pop(900, 2000, 0.1, 0.05)],
  draw: [fx.cardSlide(0, 0.1), fx.cardSlide(0.06, 0.08)],
  die: [fx.thud(90, 0.45, 0.5), fx.whoosh(2500, 300, 0.5, 0.1), ...fx.arp("pizz", ["A3", "F3", "D3"], 0.07, 0.3, 0.5)],
  heroHit: (n: number) => [fx.thud(110 - Math.min(40, n * 2), 0.28, 0.45 + Math.min(0.25, n * 0.015)), { wave: "noise" as const, dur: 0.12, peak: 0.1, attack: 0.002, filter: { type: "lowpass" as const, freq: 1800 } }],
  down: [fx.thud(55, 0.8, 0.6), ...fx.chord("strings", ["D3", "F3", "G#3"], 1.1, 0.4, 0.05), fx.buzz(200, 70, 0.7, 0.08, 0.1)],
  revive: [...fx.arp("harp", ["D5", "F5", "A5", "D6", "F6"], 0.05, 0.8, 0.5), ...fx.chord("choir", ["D4", "A4", "D5"], 1, 0.3, 0.15)],
  phoenix: [fx.whoosh(400, 5000, 0.6, 0.12), ...fx.arp("bell", ["A5", "D6", "F#6", "A6"], 0.06, 1, 0.5)],
  enemyAct: [fx.whoosh(300, 900, 0.22, 0.07), { inst: "taiko", note: "D2", at: 0, dur: 0.3, gain: 0.5 }],
  enemyTurn: [{ inst: "taiko", note: "D2", at: 0, dur: 0.4, gain: 0.8 }, { inst: "taiko", note: "D2", at: 0.18, dur: 0.4, gain: 0.6 }, ...fx.chord("brass", ["D3", "A3"], 0.4, 0.4, 0.05)],
  summon: [fx.whoosh(200, 1200, 0.6, 0.1), ...fx.chord("strings", ["C3", "F#3"], 0.6, 0.35)],
  torchUp: [fx.whoosh(500, 2800, 0.35, 0.1), ...fx.arp("kalimba", ["D5", "A5"], 0.06, 0.3, 0.5)],
  torchDown: [fx.whoosh(1800, 300, 0.4, 0.09), { wave: "noise" as const, at: 0.05, dur: 0.2, peak: 0.05, filter: { type: "lowpass" as const, freq: 900 } }],
  dark: [...fx.chord("strings", ["D2", "G#2", "D3"], 1.6, 0.45), fx.whoosh(800, 100, 1.2, 0.1), { inst: "timpani", note: "D1", at: 0.05, dur: 0.8, gain: 0.7 }],
  door: [fx.thud(80, 0.5, 0.35), { wave: "sawtooth" as const, freq: 90, to: 140, glide: 0.5, dur: 0.6, peak: 0.05, at: 0.05, filter: { type: "lowpass" as const, freq: 600 } }, fx.whoosh(300, 1200, 0.5, 0.06, 0.2)],
  combat: [...fx.chord("brass", ["D3", "A3", "D4"], 0.5, 0.55), { inst: "taiko", note: "D2", at: 0, dur: 0.4, gain: 0.8 }, { inst: "taiko", note: "D2", at: 0.25, dur: 0.4, gain: 0.8 }],
  boss: [{ inst: "timpani", note: "D1", at: 0, dur: 1.2, gain: 0.9 }, ...fx.chord("brass", ["D2", "A2", "D3", "F3"], 1.6, 0.6, 0.1), ...fx.chord("choir", ["D4", "F4", "A4"], 1.8, 0.35, 0.3)],
  floor: [...fx.arp("harp", ["D4", "A4", "D5", "F5", "A5"], 0.07, 0.9, 0.55), ...fx.chord("strings", ["D3", "A3", "F4"], 1.4, 0.3, 0.2)],
  vote: [fx.click(1100, 0.09), fx.pop(700, 1000, 0.07, 0.02)],
  pick: [...fx.arp("brass", ["A3", "D4", "F4", "A4"], 0.06, 0.4, 0.5)],
  reward: [...fx.arp("harp", ["F5", "A5", "D6"], 0.06, 0.5, 0.5), fx.cardSlide(0, 0.1)],
  skip: [fx.whoosh(1500, 600, 0.2, 0.05)],
  gold: [...fx.coin(0, 2400, 0.1), ...fx.coin(0.07, 2900, 0.09)],
  goldLoss: [...fx.coin(0, 1600, 0.08), fx.buzz(300, 200, 0.2, 0.05, 0.05)],
  relic: [...fx.arp("bell", ["D6", "F#6", "A6", "D7"], 0.07, 1.2, 0.45), ...fx.chord("choir", ["D4", "F#4", "A4"], 1.4, 0.3, 0.1)],
  rest: [{ wave: "noise" as const, dur: 0.9, peak: 0.05, attack: 0.2, filter: { type: "bandpass" as const, freq: 900, q: 0.5 } }, ...fx.arp("harp", ["D5", "A4", "F4"], 0.12, 0.8, 0.45)],
  smith: [{ wave: "triangle" as const, freq: 1650, dur: 0.5, peak: 0.14, attack: 0.001 }, { wave: "triangle" as const, freq: 2480, dur: 0.4, peak: 0.08, attack: 0.001 }, fx.thud(160, 0.15, 0.4), { wave: "triangle" as const, freq: 1650, dur: 0.4, peak: 0.1, at: 0.28, attack: 0.001 }],
  wood: [fx.thud(180, 0.12, 0.3), fx.thud(150, 0.12, 0.3, 0.14), fx.whoosh(600, 2400, 0.4, 0.07, 0.2)],
  buy: [...fx.coin(0, 2600, 0.1), ...fx.arp("kalimba", ["A5", "D6"], 0.06, 0.3, 0.5)],
  remove: [{ wave: "noise" as const, dur: 0.25, peak: 0.12, attack: 0.005, filter: { type: "bandpass" as const, freq: 2600, to: 900, q: 1 } }, fx.whoosh(3000, 600, 0.3, 0.06, 0.05)],
  eventGood: [...fx.arp("harp", ["D5", "F#5", "A5"], 0.07, 0.6, 0.5)],
  eventBad: [...fx.chord("strings", ["D3", "G#3"], 0.8, 0.4), fx.thud(70, 0.4, 0.4)],
  endTurn: [fx.click(900, 0.1), fx.whoosh(2000, 800, 0.16, 0.04)],
  round: [...fx.arp("pizz", ["D4", "A4"], 0.06, 0.3, 0.55)],
  tick: [fx.click(2100, 0.1)],
  win: [...fx.arp("brass", ["D4", "F#4", "A4", "D5"], 0.08, 0.5, 0.6), ...fx.chord("strings", ["D4", "F#4", "A4"], 1.1, 0.35, 0.3)],
  lose: [...fx.chord("strings", ["D3", "F3", "A#3"], 2, 0.45), fx.buzz(180, 60, 1.4, 0.08), { inst: "timpani", note: "D1", at: 0, dur: 1, gain: 0.8 }],
  victory: [...fx.arp("brass", ["D4", "F#4", "A4", "D5", "F#5", "A5"], 0.09, 0.7, 0.65), ...fx.chord("choir", ["D4", "F#4", "A4", "D5"], 2.4, 0.45, 0.5), ...fx.chord("bell", ["D6", "F#6", "A6"], 2, 0.35, 0.6)],
} satisfies Record<string, SfxRecipe>;

export type TorchCueName = keyof typeof SFX;

export const TORCH_EXPEDITION_SUITE: SuiteConfig = {
  bpm: 92,
  swing: 0.04,
  tracks: [
    { voice: "harp", div: 2, pattern: "D4 A4 D5 F5 A5 F5 D5 A4 | A#3 F4 A#4 D5 F5 D5 A#4 F4 | C4 G4 C5 E5 G5 E5 C5 G4 | A3 E4 A4 C#5 E5 C#5 A4 E4", gain: 0.24 },
    { voice: "strings", div: 16, pattern: "D3+F3+A3 A#2+D3+F3 C3+E3+G3 A2+C#3+E3", gain: 0.2 },
    { voice: "upright", div: 4, pattern: "D2 . A2 . | A#1 . F2 . | C2 . G2 . | A1 . E2 .", gain: 0.45 },
    { voice: "shaker", div: 2, pattern: ". x . x . x . x", gain: 0.06 },
    { voice: "flute", div: 4, pattern: ". . . . | F5 . E5 D5 | . . . . | E5 . C#5 . | . . . . | D5 . F5 A5 | G5 . F5 E5 | D5 . . .", gain: 0.12, maxLevel: 1 },
    { voice: "taiko", div: 4, pattern: "D2 . . D2 | D2 . . . | D2 . . D2 | D2 . D2 .", gain: 0.42, level: 1 },
    { voice: "pizz", div: 2, pattern: "D4 D4 A3 D4 D4 D4 A3 D4 | A#3 A#3 F3 A#3 A#3 A#3 F3 A#3 | C4 C4 G3 C4 C4 C4 G3 C4 | A3 A3 E3 A3 C#4 C#4 E4 C#4", gain: 0.2, level: 1 },
    { voice: "brass", div: 8, pattern: "D4+A4 . A#3+F4 . C4+G4 . A3+E4 .", gain: 0.14, level: 1 },
    { voice: "timpani", div: 4, pattern: "D2 . D2 . | . . . . | D2 . D2 . | . . A1 .", gain: 0.35, level: 2 },
    { voice: "choir", div: 16, pattern: "D4+F4+A4 A#3+D4+F4 C4+E4+G4 A3+C#4+E4", gain: 0.16, level: 2 },
  ],
  sfx: SFX,
};

export const getTorchExpeditionSound = defineSuite(TORCH_EXPEDITION_SUITE);

/** BGM 강도: 0 탐험 · 1 전투 · 2 수문장/보스 전투. */
export function torchIntensity(state: GameState): number {
  if (state.phase !== "combat" || !state.combat) return 0;
  return state.combat.kind === "guardian" || state.combat.kind === "boss" ? 2 : 1;
}

/** 연출 사건 하나에 붙는 소리(내 좌석 기준 — 남의 카드 내기는 조금 덜 요란하게). */
export function cueForFx(f: FxEvent, me: Seat): { name: TorchCueName; arg?: number } | null {
  switch (f.t) {
    case "play":
      return { name: "card" };
    case "hit":
      if (f.to.startsWith("h")) return f.n > 0 ? { name: "heroHit", arg: f.n } : { name: "clang" };
      if (f.n <= 0) return { name: "clang" };
      return f.n >= 15 ? { name: "bigHit" } : { name: "slash", arg: f.n };
    case "block":
      return { name: "block" };
    case "heal":
      return { name: "heal" };
    case "status":
      switch (f.s) {
        case "burn":
          return { name: "burn" };
        case "weak":
        case "vuln":
          return { name: "debuff" };
        case "stun":
          return { name: "stun" };
        case "power":
          return { name: "power" };
        case "energy":
          return { name: "energy" };
        case "draw":
          return { name: "draw" };
        case "cleanse":
          return { name: "heal" };
        default:
          return { name: "buff" };
      }
    case "burnTick":
      return { name: "burnTick" };
    case "die":
      return { name: "die" };
    case "down":
      return { name: "down" };
    case "revive":
      return { name: "revive" };
    case "phoenix":
      return { name: "phoenix" };
    case "summon":
      return { name: "summon" };
    case "act":
      return { name: "enemyAct" };
    case "torch":
      return { name: f.n > 0 ? "torchUp" : "torchDown" };
    case "dark":
      return { name: "dark" };
    case "enemyTurn":
      return { name: "enemyTurn" };
    case "round":
      return f.n > 1 ? { name: "round" } : null;
    case "combat":
      return { name: f.kind === "boss" || f.kind === "guardian" ? "boss" : "combat" };
    case "win":
      return { name: "win" };
    case "lose":
      return { name: "lose" };
    case "gold":
      return { name: f.n >= 0 ? "gold" : "goldLoss" };
    case "relic":
      return { name: "relic" };
    case "door":
      return { name: "door" };
    case "floor":
      return { name: "floor" };
    case "pick":
      return { name: "pick" };
    case "vote":
      return { name: "vote" };
    case "reward":
      return f.seat === me ? { name: f.card ? "reward" : "skip" } : null;
    case "camp":
      return { name: f.choice === "rest" ? "rest" : f.choice === "smith" ? "smith" : "wood" };
    case "buy":
      return f.seat === me ? { name: f.what === "remove" ? "remove" : "buy" } : null;
    case "event":
      return { name: f.good ? "eventGood" : "eventBad" };
    case "endTurn":
      return f.seat === me ? { name: "endTurn" } : null;
    case "victory":
      return { name: "victory" };
  }
}
