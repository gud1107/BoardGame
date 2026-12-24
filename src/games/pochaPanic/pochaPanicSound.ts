import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { impactLayers } from "@/games/shared/impact";

/**
 * 포장마차 대소동 "Pocha Night" — A 단조 124 BPM 뽕짝 셔플: 쿵(킥)·짝(오르간 뒷박) 위로 베이스가 근음-5도를 오가고,
 * 마림바·플루트가 포장마차 골목 같은 꺾이는 선율을 부른다. 영업 상황에 따라 3단계로 두꺼워진다 (보드가 `setIntensity`):
 *   0 평소 · 1 🔥 불이 났거나 🚨 사건 중이거나 인내심 절반 아래 손님이 셋 이상 — 브라스 스탭·클랩·셰이커 ·
 *   2 마지막 20초 — 리드 선율·스네어 필·오픈 하이햇.
 *
 * 효과음은 모든 동작에 있다(룰북 §14): 집기·놓기·넣기(지글/퐁당)·썰기(칼 한 번마다 탁 — 타격 레이어)·다 익음 띵·
 * 탐·불(화르륵)·소화기 분사·담기(사기 접시 쨍)·서빙(동전 + 연속일수록 높게)·손님 화남·설거지(촵촵)·던지기·받기·골인·
 * 계란 깨짐·돌진·부딪힘·고양이(야옹)·사건마다 따로. 소리로만 알리는 신호는 없다(화면 글자·아이콘이 함께 나온다).
 */

const SERVE_NOTES = ["A5", "C6", "D6", "E6", "G6", "A6", "C7", "D7", "E7", "A7"];

const meow = (at = 0, peak = 0.07) => [
  { wave: "triangle" as const, freq: 620, to: 1050, glide: 0.12, dur: 0.14, peak, attack: 0.01, at, filter: { type: "lowpass" as const, freq: 3200 } },
  { wave: "triangle" as const, freq: 1050, to: 560, glide: 0.22, dur: 0.24, peak, attack: 0.005, at: at + 0.13, filter: { type: "lowpass" as const, freq: 2800 } },
];

const sizzle = (dur = 0.5, peak = 0.06, at = 0) => ({ wave: "noise" as const, dur, peak, attack: 0.02, at, filter: { type: "highpass" as const, freq: 3800 } });
const splash = (at = 0, peak = 0.08) => ({ wave: "noise" as const, dur: 0.22, peak, attack: 0.005, at, filter: { type: "bandpass" as const, freq: 1400 } });

const SFX = {
  /** 재료 집기 (툭) */
  grab: [fx.pop(320, 700, 0.09), fx.click(1800, 0.03, 0.01)],
  /** 접시 집기 (사기 달그락) */
  grabPlate: [{ inst: "glock", note: "E6", dur: 0.12, gain: 0.25 }, fx.click(3200, 0.04, 0.01)],
  /** 소화기 들기 (철컥) */
  grabExt: [fx.click(900, 0.12), fx.thud(260, 0.1, 0.25, 0.03)],
  /** 조리대에 놓기 (탁) */
  put: [fx.thud(260, 0.07, 0.28), fx.click(2200, 0.03, 0.01)],
  /** 바닥에 떨굼 (퍽) */
  drop: [fx.thud(170, 0.14, 0.32)],
  /** 기구에 재료 넣기 (퐁당). arg = 1이면 마지막 재료 — 조리 시작 */
  insert: (start: number) => (start ? [fx.pop(260, 520, 0.12), sizzle(0.55, 0.07, 0.05), { inst: "marimba", note: "E5", at: 0.05, dur: 0.15, gain: 0.35 }] : [fx.pop(260, 520, 0.12), fx.click(1500, 0.04, 0.02)]),
  /** 다 익음 (띵!) */
  ding: [{ inst: "bell", note: "E6", dur: 0.5, gain: 0.55 }, { inst: "bell", note: "A6", at: 0.09, dur: 0.6, gain: 0.45 }],
  /** 탐 / 퉁퉁 불음 (치이익 — 뚜) */
  burnt: [sizzle(0.7, 0.1), { inst: "brass", note: "C4", at: 0.15, dur: 0.35, gain: 0.35 }, { inst: "brass", note: "B3", at: 0.38, dur: 0.45, gain: 0.35 }],
  /** 🔥 불 (화르륵 + 경보) — 타격 레이어 */
  fire: [fx.whoosh(200, 1400, 0.45, 0.16), { wave: "noise", dur: 0.9, peak: 0.12, attack: 0.04, filter: { type: "lowpass", freq: 1200 } }, ...impactLayers("boom", 0.55, 0, 0.7), { wave: "square", freq: 880, at: 0.3, dur: 0.12, peak: 0.05, attack: 0.002, filter: { type: "lowpass", freq: 2600 } }, { wave: "square", freq: 660, at: 0.45, dur: 0.12, peak: 0.05, attack: 0.002, filter: { type: "lowpass", freq: 2600 } }],
  /** 불이 옆으로 번짐 */
  spread: [fx.whoosh(300, 1000, 0.35, 0.14), { wave: "noise", dur: 0.5, peak: 0.1, attack: 0.03, filter: { type: "lowpass", freq: 1000 } }],
  /** 소화기 분사 (치익) — 누르고 있는 동안 반복 */
  spray: [{ wave: "noise", dur: 0.22, peak: 0.08, attack: 0.01, filter: { type: "highpass", freq: 2000 } }],
  /** 불 꺼짐 (쉬익 + 안도) */
  out: [{ wave: "noise", dur: 0.6, peak: 0.1, attack: 0.01, filter: { type: "highpass", freq: 1500 } }, ...fx.arp("vibes", ["A5", "C6", "E6"], 0.07, 0.35, 0.45)],
  /** 접시에 담기 (쨍) */
  plate: [{ inst: "glock", note: "A6", dur: 0.2, gain: 0.35 }, { inst: "vibes", note: "E6", at: 0.04, dur: 0.3, gain: 0.35 }, fx.click(4200, 0.04, 0.0)],
  /** 서빙 (동전 + 종). arg = 연속 서빙 — 이어 낼수록 높게 */
  serve: (n: number) => {
    const note = SERVE_NOTES[Math.min(SERVE_NOTES.length - 1, Math.max(0, n - 1))];
    return [fx.thud(220, 0.08, 0.25), ...fx.coin(0.03, 2600, 0.12), { inst: "bell", note, at: 0.06, dur: 0.4, gain: 0.45 }];
  },
  /** 손님이 다 받고 웃음 (팁 많음) */
  happy: [...fx.arp("marimba", ["A5", "C6", "E6", "A6"], 0.05, 0.25, 0.5), ...fx.coin(0.18, 3000, 0.1)],
  /** 손님 화나서 떠남 (흥!) */
  angry: [{ inst: "brass", note: "E3", dur: 0.25, gain: 0.5 }, { inst: "brass", note: "D#3", at: 0.2, dur: 0.5, gain: 0.5 }, ...impactLayers("thump", 0.5, 0.05, 0.6)],
  /** 손님 들어옴 (가게 방울 딸랑) */
  guest: [{ inst: "bell", note: "A6", dur: 0.25, gain: 0.25 }, { inst: "bell", note: "E7", at: 0.08, dur: 0.3, gain: 0.2 }],
  /** 손님 다 먹고 일어남 */
  leave: [{ inst: "woodblock", note: "C5", dur: 0.06, gain: 0.3 }, { inst: "woodblock", note: "G4", at: 0.08, dur: 0.06, gain: 0.3 }],
  /** 칼질 한 번 (탁) — 타격 레이어 */
  chop: [fx.thud(320, 0.05, 0.3), fx.click(2600, 0.06), ...impactLayers("slash", 0.35, 0, 0.5)],
  /** 손질 끝 */
  chopped: [{ inst: "marimba", note: "A5", dur: 0.12, gain: 0.45 }, { inst: "marimba", note: "E6", at: 0.06, dur: 0.18, gain: 0.45 }],
  /** 설거지 한 번 (촵) */
  scrub: [splash(0, 0.07)],
  /** 접시 하나 다 씻음 (뽀득) */
  washed: [{ wave: "sine", freq: 1800, to: 2600, glide: 0.08, dur: 0.1, peak: 0.06, attack: 0.005 }, { inst: "glock", note: "C7", at: 0.06, dur: 0.15, gain: 0.22 }],
  /** 더러운 접시가 개수대에 쌓임 (달그락) */
  dirty: [fx.click(2800, 0.06), fx.click(2300, 0.06, 0.05), fx.click(3100, 0.05, 0.1)],
  /** 쓰레기통 (털썩) */
  trash: [fx.thud(140, 0.12, 0.3), { wave: "noise", dur: 0.12, peak: 0.05, attack: 0.005, filter: { type: "lowpass", freq: 1800 } }],
  throw: [fx.whoosh(400, 1800, 0.2, 0.09)],
  catch: [fx.pop(500, 1100, 0.08), { inst: "marimba", note: "E6", at: 0.03, dur: 0.15, gain: 0.4 }],
  land: [fx.thud(200, 0.08, 0.2)],
  /** 🎯 던져서 기구에 골인 */
  goal: [fx.whoosh(600, 2400, 0.16, 0.08), ...fx.arp("vibes", ["E6", "A6", "C7"], 0.05, 0.3, 0.55), { inst: "triangle", note: "E7", at: 0.14, gain: 0.3 }],
  /** 🥚 계란 깨짐 (철퍽) — 타격 레이어 */
  eggBreak: [...impactLayers("splat", 0.7, 0, 0.9), ...fx.crack(0.02, 0.25)],
  /** 안 됨 (삐빅) */
  blocked: [{ wave: "square", freq: 210, to: 170, glide: 0.08, dur: 0.1, peak: 0.05, attack: 0.002, filter: { type: "lowpass", freq: 900 } }, { wave: "square", freq: 210, to: 170, glide: 0.08, at: 0.12, dur: 0.1, peak: 0.05, attack: 0.002, filter: { type: "lowpass", freq: 900 } }],
  dash: [fx.whoosh(500, 2400, 0.18, 0.11)],
  /** 부딪힘. arg = 세기 — 타격 레이어 */
  bump: (p: number) => {
    const k = Math.min(1, p / 8);
    return [{ wave: "sine", freq: 220 + k * 80, to: 110, glide: 0.1, dur: 0.12, peak: 0.1 + k * 0.1, attack: 0.002 }, ...impactLayers("thump", 0.3 + k * 0.5, 0, 0.6)];
  },
  /** 🚨 사건 알림 (딩동) */
  incident: [{ inst: "bell", note: "E6", dur: 0.3, gain: 0.5 }, { inst: "bell", note: "C6", at: 0.25, dur: 0.45, gain: 0.5 }],
  /** 🌧️ 소나기 (쏴아) */
  rain: [{ wave: "noise", dur: 1.6, peak: 0.08, attack: 0.4, filter: { type: "bandpass", freq: 3000 } }, { inst: "bell", note: "E6", dur: 0.3, gain: 0.35 }],
  /** 🔥 화력 약해짐 (피시식) */
  gas: [{ wave: "sine", freq: 520, to: 140, glide: 0.7, dur: 0.75, peak: 0.08, attack: 0.01 }, sizzle(0.6, 0.05)],
  /** 👥 단체 손님 (왁자지껄) */
  group: [...fx.arp("marimba", ["A4", "C5", "E5", "A5", "C6"], 0.05, 0.3, 0.45), { inst: "clap", note: "C4", at: 0.3, gain: 0.4 }],
  /** 🐈 고양이 (야옹) */
  cat: meow(0, 0.08),
  catSteal: [...meow(0, 0.07), fx.whoosh(700, 2200, 0.15, 0.07, 0.2)],
  catDrop: [...meow(0, 0.09), fx.thud(220, 0.08, 0.25, 0.1)],
  /** 📦 품절 */
  soldout: [{ inst: "woodblock", note: "G4", dur: 0.08, gain: 0.45 }, { inst: "woodblock", note: "D4", at: 0.12, dur: 0.1, gain: 0.45 }],
  /** 📺 맛집 촬영 (카메라 셔터 + 팡파레) */
  tv: [fx.click(3000, 0.12), fx.click(2400, 0.1, 0.06), ...fx.chord("brass", ["A4", "C#5", "E5"], 0.45, 0.45, 0.12)],
  /** ★ 별 하나 더 */
  star: [...fx.arp("harp", ["A5", "C6", "E6", "A6", "C7"], 0.05, 0.6, 0.5), ...fx.coin(0.25, 2600, 0.12), { inst: "triangle", note: "A7", at: 0.35, gain: 0.4 }],
  ready: [{ inst: "glock", note: "A6", dur: 0.16, gain: 0.22 }],
  /** 기구 하나가 곧 탐 (다 익고 60% 지남) — 짧은 두 번 삑 */
  warn: [{ wave: "square", freq: 1320, dur: 0.07, peak: 0.045, attack: 0.002, filter: { type: "lowpass", freq: 3200 } }, { wave: "square", freq: 1320, at: 0.12, dur: 0.07, peak: 0.045, attack: 0.002, filter: { type: "lowpass", freq: 3200 } }],
  denied: [{ wave: "square", freq: 180, to: 150, glide: 0.06, dur: 0.07, peak: 0.04, attack: 0.002, filter: { type: "lowpass", freq: 900 } }],
  tick: [{ inst: "bell", note: "A5", dur: 0.25, gain: 0.55 }],
  clock: (n: number) => [{ inst: "woodblock", note: n <= 5 ? "E6" : "A5", dur: 0.08, gain: 0.5 }],
  /** 개점! */
  go: [...fx.chord("brass", ["A4", "C5", "E5", "A5"], 0.6, 0.65), { inst: "clap", note: "C4", gain: 0.5 }, { inst: "bell", note: "A6", at: 0.05, dur: 0.4, gain: 0.35 }],
  victory: [...fx.arp("brass", ["A4", "C5", "E5", "A5", "C6"], 0.09, 0.5), ...fx.chord("strings", ["A4", "C5", "E5", "A5"], 2, 0.7, 0.45), { inst: "triangle", note: "E7", at: 0.45, gain: 0.6 }],
  defeat: [{ inst: "brass", note: "E5", dur: 0.4, gain: 0.5 }, { inst: "brass", note: "C5", at: 0.3, dur: 0.4, gain: 0.5 }, { inst: "brass", note: "A4", at: 0.6, dur: 0.9, gain: 0.5 }],
  ui: [fx.click(1200, 0.06)],
} satisfies Record<string, SfxRecipe>;

export const POCHA_PANIC_SUITE: SuiteConfig = {
  bpm: 124,
  swing: 0.12,
  tracks: [
    // 쿵 · 짝
    { voice: "softKick", pattern: "x . . . x . . . x . . . x . . .", gain: 0.42 },
    { voice: "snare", pattern: ". . . . x . . . . . . . x . . .", gain: 0.12 },
    { voice: "hat", pattern: ". . x . . . x . . . x . . . x .", gain: 0.06 },
    { voice: "shaker", pattern: "x x x x x x x x x x x x x x x x", gain: 0.035, level: 1 },
    { voice: "clap", pattern: ". . . . x . . . . . . . x . x .", gain: 0.12, level: 1 },
    { voice: "snare", div: 2, pattern: ". . . . . . . . . . . . . . . . . . . . . . . . x . x . x x x x", gain: 0.1, level: 2 },
    { voice: "openHat", pattern: ". . x . . . x . . . x . . . x .", gain: 0.07, level: 2 },
    // 베이스: 근음-5도
    { voice: "upright", pattern: "A2 . . . E2 . . . A2 . . . E2 . . . | D2 . . . A2 . . . D2 . . . A2 . . . | E2 . . . B2 . . . E2 . . . G#2 . . . | A2 . . . E2 . . . A2 . C3 . E3 . . .", gain: 0.36 },
    // 오르간 뒷박 (짝)
    { voice: "organ", pattern: ". . A3+C4+E4 . . . A3+C4+E4 . . . A3+C4+E4 . . . A3+C4+E4 . | . . D3+F3+A3 . . . D3+F3+A3 . . . D3+F3+A3 . . . D3+F3+A3 . | . . E3+G#3+B3 . . . E3+G#3+B3 . . . E3+G#3+B3 . . . E3+G#3+B3 . | . . A3+C4+E4 . . . A3+C4+E4 . . . A3+C4+E4 . . . A3+C4+E4 .", gain: 0.07 },
    // 골목 선율 (마림바)
    { voice: "marimba", pattern: "E5 . . E5 A5 . G5 . E5 . D5 . C5 . . . | D5 . . F5 A5 . G5 . F5 . E5 . D5 . . . | E5 . . G#5 B5 . A5 . G#5 . F5 . E5 . . . | A5 . . E5 C5 . D5 . E5 . . . A4 . . .", gain: 0.09, maxLevel: 1 },
    // 1단계: 바빠짐 — 브라스 스탭
    { voice: "stab", pattern: "A4+C5+E5 . . . . . . . . . . . . . . . | D4+F4+A4 . . . . . . . . . . . . . . . | E4+G#4+B4 . . . . . . . . . . E4+G#4+B4 . . . | A4+C5+E5 . . . . . . . . . . . . . . .", gain: 0.07, level: 1 },
    { voice: "flute", pattern: "E6 . . E6 A6 . G6 . E6 . D6 . C6 . . . | D6 . . F6 A6 . G6 . F6 . E6 . D6 . . . | E6 . . G#6 B6 . A6 . G#6 . F6 . E6 . . . | A6 . . E6 C6 . D6 . E6 . . . A5 . . .", gain: 0.05, level: 1, maxLevel: 1 },
    // 2단계: 마지막 20초 — 리드
    { voice: "lead", pattern: "A5 . C6 . E6 . A6 . G6 . E6 . C6 . E6 . | F6 . A6 . D7 . A6 . F6 . D6 . F6 . A6 . | E6 . G#6 . B6 . E7 . D7 . B6 . G#6 . B6 . | A6 . E6 . C6 . E6 . A6 . . . A5 . . .", gain: 0.05, level: 2 },
  ],
  sfx: SFX,
};

export const getPochaPanicSound = defineSuite(POCHA_PANIC_SUITE);
