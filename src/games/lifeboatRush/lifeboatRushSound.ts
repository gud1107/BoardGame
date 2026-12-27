import { defineSuite, fx, type Instrument, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";

/**
 * 딱 맞춰 타! "Last Waltz" — D 화성단조 96 BPM 3박 자장가 왈츠(오리지널 가락, 2026-12-25 교체).
 * 데스게임 장르의 "아이 놀이 노래가 오히려 무서운" 분위기: 살짝 음이 어긋난 오르골이 동요 같은 가락을
 * 치고, 리코더가 한 옥타브 아래서 숨죽여 따라 부르고, 시계가 째깍거린다. 가락 곳곳에 증4도(G#)·반음
 * 미끄럼을 넣어 귀에 걸리게 했다. 의자 뺏기처럼 **호출 순간 노래가 뚝 끊기고** 심장박동으로 바뀐다.
 * 판 상황에 따라 4단계 (LifeboatRushBoard가 `setIntensity`):
 *   0 🎵 산책 — 오르골 왈츠 + 째깍 · 1 📢🏃 호출·질주 — 심장박동 + 반음 부딪는 낮은 현 + 높은 합창 ·
 *   2 질주 마지막 3초·결승 — 심장 두 배 + 째깍 16분 + 높은 현 비명 · 3 ⚖️ 판정 — 낮은 울림·합창만 ·
 *   4 🐦 탈락해 구경하는 사람의 호출·질주 — 심장박동 없이 낮은 울림·합창 + 멀리서 울리는 종.
 * 라운드마다 보드가 `seek`으로 왈츠를 4마디 악절 첫머리(라운드마다 다음 악절)에서 시작시킨다.
 * 심장박동 시각(`HEART_STEPS`)은 화면 가장자리 붉은 맥동(소리 없이도 보이게)과 같이 쓴다.
 * 폭풍 바람과 아주 낮은 D 웅웅거림은 모든 단계에 깔린다.
 *
 * 효과음은 스냅샷 이벤트(sim.ts `GameEvent`)마다 보드가 울린다. 소리로만 알리는 신호는 없다 —
 * 호출 숫자·뱃고동 횟수(점)·문 열림·잠금 게이지·파도 경고·판정 모두 화면 글자·아이콘과 같이 나온다(접근성).
 */

const INSTR: Record<string, Instrument> = {
  /** 음이 살짝 어긋난 오르골 (두 겹이 ±14센트 — 낡은 태엽 상자처럼 출렁인다) */
  toybox: [
    { wave: "sine", dur: 1.3, peak: 0.14, attack: 0.001, detune: -14 },
    { wave: "sine", dur: 1.1, peak: 0.1, attack: 0.001, detune: 14 },
    { wave: "sine", freq: 3, dur: 0.25, peak: 0.04 },
    { wave: "sine", freq: 5.4, dur: 0.08, peak: 0.025 },
  ],
  /** 바닥에 깔리는 낮은 웅웅거림 (천천히 숨 쉬듯) */
  drone: [
    { wave: "sawtooth", hold: true, dur: 1, peak: 0.05, attack: 1.5, detune: -5, filter: { type: "lowpass", freq: 260, q: 2 }, tremolo: 0.4 },
    { wave: "sine", hold: true, dur: 1, peak: 0.12, attack: 1.5 },
  ],
  /** 심장박동 (쿵-쿵) */
  heart: [
    { wave: "sine", freq: 62, to: 38, glide: 0.12, dur: 0.22, peak: 0.6, attack: 0.004 },
    { wave: "noise", dur: 0.05, peak: 0.05, filter: { type: "lowpass", freq: 220 } },
  ],
  /** 높은 현 비명 (빠른 떨림) */
  screech: [{ wave: "sawtooth", hold: true, dur: 1, peak: 0.05, attack: 0.04, vibrato: { rate: 9, depth: 0.012 }, filter: { type: "bandpass", freq: 2600, q: 1.5 } }],
  /** 아코디언: 살짝 어긋난 톱니파 두 겹 + 리드 떨림 */
  accordion: [
    { wave: "sawtooth", hold: true, dur: 1, peak: 0.06, attack: 0.02, detune: -7, filter: { type: "lowpass", freq: 3.2, track: true, q: 1 }, tremolo: 6 },
    { wave: "square", hold: true, dur: 1, peak: 0.035, attack: 0.02, detune: 7, filter: { type: "lowpass", freq: 2.5, track: true } },
  ],
  /** 폭풍 바람: 천천히 쓸리는 노이즈 */
  wind: [{ wave: "noise", hold: true, dur: 1, peak: 0.05, attack: 1.2, filter: { type: "bandpass", freq: 400, to: 900, q: 0.8 } }],
  /** 뱃고동 (큰 배 기적) */
  horn: [
    { wave: "sawtooth", hold: true, dur: 1, peak: 0.16, attack: 0.08, filter: { type: "lowpass", freq: 3, track: true, q: 2 } },
    { wave: "sawtooth", freq: 1.5, hold: true, dur: 1, peak: 0.1, attack: 0.1, filter: { type: "lowpass", freq: 2.5, track: true } },
    { wave: "sine", freq: 0.5, hold: true, dur: 1, peak: 0.12, attack: 0.08 },
  ],
  /** 탬버린 */
  tambourine: [
    { wave: "noise", dur: 0.12, peak: 0.05, attack: 0.002, filter: { type: "highpass", freq: 7000 } },
    { wave: "sine", freq: 5200, dur: 0.08, peak: 0.015, attack: 0.001, tremolo: 40 },
  ],
};

const SFX = {
  /** 📢 뱃고동 한 번 (뱃고동 세기는 숫자만큼, 숫자·계산식은 길게 한 번) */
  horn: (long: number) => [{ inst: "horn", note: "D2", dur: long ? 1.1 : 0.38, gain: 0.9 }, { inst: "horn", note: "A2", dur: long ? 1.1 : 0.38, gain: 0.5 }],
  /** 호출 발표 (노래가 끊기는 순간) */
  call: [fx.thud(90, 0.4, 0.5), { inst: "brass", note: "D4", dur: 0.25, gain: 0.5 }, { inst: "brass", note: "A4", at: 0.12, dur: 0.4, gain: 0.55 }, { wave: "noise", dur: 0.3, peak: 0.06, filter: { type: "highpass", freq: 4000 } }],
  /** 보트 문이 열림 (철컹 + 쇠사슬) */
  doors: [fx.thud(160, 0.18, 0.35), { wave: "square", freq: 300, to: 180, glide: 0.2, dur: 0.22, peak: 0.05, attack: 0.002, filter: { type: "bandpass", freq: 1200, q: 3 } }, ...[0, 0.05, 0.1, 0.15].map((at) => fx.click(2600 + at * 2000, 0.06, at + 0.08))],
  /** 보트에 뛰어듦 (나무 바닥 쿵) */
  enter: [fx.thud(200, 0.14, 0.32), { wave: "noise", dur: 0.06, peak: 0.05, filter: { type: "lowpass", freq: 1400 } }, { inst: "woodblock", note: "G4", at: 0.02, dur: 0.06, gain: 0.35 }],
  /** 보트에서 나감 */
  leave: [{ wave: "noise", dur: 0.08, peak: 0.04, filter: { type: "bandpass", freq: 900, q: 1.2 } }, fx.thud(170, 0.1, 0.2)],
  /** 🔒 잠김 (철컥 + 짧은 팡파르) — arg 1 = 내 보트 */
  lock: (mine: number) => [
    fx.thud(130, 0.2, 0.45),
    { wave: "square", freq: 900, to: 420, glide: 0.05, dur: 0.07, peak: 0.07, attack: 0.001, filter: { type: "bandpass", freq: 1800, q: 4 } },
    fx.click(3200, 0.12, 0.07),
    ...(mine ? fx.arp("glock", ["D6", "F#6", "A6"], 0.06, 0.35, 0.55) : fx.arp("glock", ["A5", "D6"], 0.06, 0.25, 0.35)),
  ],
  /** 잠금 게이지가 차는 중 (똑딱) — arg 0~1 */
  gauge: (k: number) => [{ inst: "tick", note: "C6", dur: 0.04, gain: 0.25 + k * 0.4 }],
  /** 잠금 게이지가 끊김 (누가 더 들어옴) */
  gaugeBreak: [{ wave: "square", freq: 400, to: 220, glide: 0.1, dur: 0.12, peak: 0.05, attack: 0.002, filter: { type: "lowpass", freq: 1200 } }],
  /** 정정 방송에 잠긴 문이 다시 열림 */
  unlock: [fx.click(2400, 0.1), fx.thud(150, 0.15, 0.3, 0.04), { wave: "square", freq: 260, to: 420, glide: 0.12, dur: 0.14, peak: 0.05, attack: 0.002, filter: { type: "bandpass", freq: 1000, q: 3 } }],
  /** 🕳️ 구멍 들킴 (펑 + 꼬르륵) */
  leak: [fx.pop(180, 90, 0.4), { wave: "noise", dur: 0.18, peak: 0.12, attack: 0.002, filter: { type: "lowpass", freq: 900 } }, ...[0.1, 0.22, 0.31, 0.45, 0.55].map((at, i) => ({ wave: "sine" as const, freq: 300 + i * 70, to: 700 + i * 90, glide: 0.06, dur: 0.07, peak: 0.08, at, attack: 0.002 }))],
  /** 🔁 정정 방송 (딩동 + 어긋난 금관) */
  correction: [{ inst: "vibes", note: "E5", dur: 0.4, gain: 0.6 }, { inst: "vibes", note: "C5", at: 0.25, dur: 0.6, gain: 0.6 }, { inst: "brass", note: "Eb4", at: 0.5, dur: 0.3, gain: 0.5 }, { inst: "brass", note: "D4", at: 0.7, dur: 0.5, gain: 0.5 }],
  /** 🌊 파도 경고 (우르릉) */
  waveWarn: [{ wave: "sawtooth", freq: 55, to: 80, glide: 1.1, dur: 1.2, peak: 0.1, attack: 0.3, filter: { type: "lowpass", freq: 300 } }, fx.whoosh(200, 700, 1.1, 0.08)],
  /** 🌊 파도가 덮침 (쏴아아) */
  wave: [{ wave: "noise", dur: 1.4, peak: 0.2, attack: 0.08, filter: { type: "lowpass", freq: 3500, to: 600 } }, fx.thud(70, 0.6, 0.5), fx.whoosh(3000, 500, 1.2, 0.12, 0.1)],
  /** 🤚 밀치기 헛손질 */
  push: [fx.whoosh(500, 1800, 0.16, 0.1)],
  /** 🤚 밀치기 맞음 — arg 1 = 내가 밀었거나 밀림 */
  shove: (mine: number) => [fx.thud(160, 0.16, mine ? 0.55 : 0.35), { wave: "triangle", freq: 380, to: 180, glide: 0.12, dur: 0.14, peak: mine ? 0.14 : 0.08, attack: 0.002 }, { wave: "noise", dur: 0.05, peak: 0.06, filter: { type: "bandpass", freq: 1500, q: 1 } }],
  /** 👊 헛주먹 */
  punch: [fx.whoosh(900, 2600, 0.1, 0.09)],
  /** 👊 맞음 — arg 1 = 내가 때렸거나 맞음 */
  hit: (mine: number) => [fx.thud(210, 0.1, mine ? 0.6 : 0.35), { wave: "noise", dur: 0.045, peak: mine ? 0.16 : 0.08, attack: 0.001, filter: { type: "bandpass", freq: 2100, q: 0.9 } }],
  /** 넘어짐 (털썩 + 어질어질) */
  down: (mine: number) => [fx.thud(95, 0.3, mine ? 0.7 : 0.4), { wave: "triangle", freq: 520, to: 160, glide: 0.35, dur: 0.38, peak: mine ? 0.13 : 0.07, attack: 0.003 }, { wave: "sine", freq: 1500, at: 0.3, dur: 0.6, peak: mine ? 0.05 : 0.02, attack: 0.02, vibrato: { rate: 7, depth: 0.05 } }],
  /** 🩹 붕대 감기 시작 (찌익) / 다 나음 */
  bandage: [{ wave: "noise", dur: 0.28, peak: 0.09, attack: 0.01, filter: { type: "bandpass", freq: 1400, to: 3200, q: 1.6 } }],
  heal: [...fx.arp("marimba", ["D5", "F#5", "A5"], 0.07, 0.3, 0.5), { inst: "glock", note: "D6", at: 0.22, dur: 0.3, gain: 0.3 }],
  /** 보트 밖으로 밀려남 (으악) */
  kick: [{ wave: "triangle", freq: 600, to: 200, glide: 0.3, dur: 0.32, peak: 0.12, attack: 0.003 }, fx.thud(120, 0.2, 0.35, 0.12)],
  /** 몸끼리 부딪힘. arg = 속도 */
  bump: (p: number) => {
    const k = Math.min(1, p / 7);
    return [{ wave: "sine", freq: 200 + k * 80, to: 100, glide: 0.1, dur: 0.12, peak: 0.12 + k * 0.14, attack: 0.002 }];
  },
  /** 내 발소리 (나무 갑판) */
  step: [{ wave: "noise", dur: 0.05, peak: 0.035, attack: 0.002, filter: { type: "bandpass", freq: 700, q: 1.4 } }, { wave: "sine", freq: 150, to: 90, glide: 0.04, dur: 0.05, peak: 0.06, attack: 0.002 }],
  /** 🎶 댄스 원 흥 ⭐ (1초마다 반짝) */
  dance: [{ inst: "glock", note: "A6", dur: 0.15, gain: 0.18 }],
  /** 🎩 모자 씌워짐 */
  hat: [fx.pop(500, 1000, 0.16), { inst: "musicbox", note: "E6", at: 0.06, dur: 0.3, gain: 0.35 }],
  /** ⚖️ 판정 북 롤 */
  judge: [...Array.from({ length: 12 }, (_, i) => ({ inst: "snare", note: "C4", at: i * 0.05, dur: 0.05, gain: 0.3 + i * 0.04 })), { inst: "timpani", note: "D2", at: 0.62, dur: 0.8, gain: 0.7 }],
  /** 살아남음 (내 보트) */
  saved: [...fx.arp("brass", ["D4", "F#4", "A4", "D5"], 0.08, 0.5, 0.65), ...fx.chord("strings", ["D4", "A4", "D5"], 1.2, 0.5, 0.25), { inst: "triangle", note: "C6", at: 0.3, gain: 0.5 }],
  /** 다른 보트가 살아남음 (멀리서) */
  savedOther: [...fx.arp("glock", ["D6", "A6"], 0.08, 0.3, 0.3)],
  /** 보트가 가라앉음 (꼬르륵 + 삐걱) */
  sink: [{ wave: "sine", freq: 320, to: 90, glide: 1.1, dur: 1.2, peak: 0.08, attack: 0.05 }, ...[0.2, 0.35, 0.5, 0.7, 0.85].map((at, i) => ({ wave: "sine" as const, freq: 220 + i * 50, to: 500 + i * 60, glide: 0.07, dur: 0.08, peak: 0.06, at, attack: 0.002 }))],
  /** 풍덩 (탈락자가 바다로) */
  splash: [{ wave: "noise", dur: 0.6, peak: 0.22, attack: 0.005, filter: { type: "lowpass", freq: 2600, to: 500 } }, fx.thud(90, 0.35, 0.5), fx.whoosh(1500, 300, 0.5, 0.08, 0.05)],
  /** 내가 탈락 (슬픈 트롬본) */
  out: [{ inst: "brass", note: "A3", dur: 0.35, gain: 0.5 }, { inst: "brass", note: "G#3", at: 0.32, dur: 0.35, gain: 0.5 }, { inst: "brass", note: "G3", at: 0.64, dur: 0.35, gain: 0.5 }, { wave: "sawtooth", freq: 196, to: 170, glide: 0.8, at: 0.96, dur: 0.9, peak: 0.07, attack: 0.02, filter: { type: "lowpass", freq: 900 }, vibrato: { rate: 6, depth: 0.02 } }],
  /** ❤️ 목숨 하나 잃음 */
  lifeLost: [{ inst: "bell", note: "E5", dur: 0.4, gain: 0.45 }, { inst: "bell", note: "C5", at: 0.18, dur: 0.6, gain: 0.45 }, fx.buzz(240, 140, 0.4, 0.07, 0.1)],
  /** 무효 (전원 실패 — 다시) */
  void: [{ inst: "vibes", note: "G4", dur: 0.3, gain: 0.5 }, { inst: "vibes", note: "G4", at: 0.3, dur: 0.3, gain: 0.5 }, fx.whoosh(1500, 600, 0.4, 0.06, 0.1)],
  /** 결승 (둘만 남음) */
  final: [{ inst: "gong", note: "D3", gain: 0.5 }, ...fx.arp("brass", ["D4", "A4", "D5"], 0.15, 0.6, 0.6), { inst: "timpani", note: "D2", at: 0.45, gain: 0.6 }],
  /** 🐦 갈매기 예측 / 적중 */
  bet: [fx.pop(700, 1200, 0.14), { wave: "sine", freq: 1800, to: 2400, glide: 0.08, at: 0.05, dur: 0.12, peak: 0.06, attack: 0.002 }],
  betWin: [...fx.coin(0, 2400, 0.12), ...fx.arp("marimba", ["D5", "A5", "D6"], 0.06, 0.3, 0.5)],
  /** 🐦 갈매기 울음 (유령이 되는 순간) */
  gull: [{ wave: "sine", freq: 1600, to: 2400, glide: 0.08, dur: 0.18, peak: 0.07, attack: 0.01, vibrato: { rate: 30, depth: 0.04 } }, { wave: "sine", freq: 2300, to: 1500, glide: 0.2, at: 0.18, dur: 0.25, peak: 0.06, attack: 0.01 }],
  /** 밀치기 다시 쓸 수 있음 */
  ready: [{ inst: "glock", note: "D7", dur: 0.16, gain: 0.22 }],
  /** 재사용 대기 중·밀 수 없는 때 누름 */
  denied: [{ wave: "square", freq: 180, to: 150, glide: 0.06, dur: 0.07, peak: 0.04, attack: 0.002, filter: { type: "lowpass", freq: 900 } }],
  /** 카운트다운 3·2·1 */
  tick: [{ inst: "bell", note: "D5", dur: 0.25, gain: 0.5 }],
  /** 질주 마지막 3초 (arg = 남은 초) */
  clock: (n: number) => [{ inst: "woodblock", note: n <= 1 ? "A5" : "D5", dur: 0.08, gain: 0.55 }],
  go: [...fx.arp("toybox", ["D5", "F5", "A5", "G#5"], 0.12, 0.9, 0.8), { inst: "horn", note: "D3", dur: 0.6, gain: 0.5 }],
  victory: [...fx.arp("brass", ["D4", "F#4", "A4", "D5", "F#5"], 0.09, 0.5), ...fx.chord("accordion", ["D4", "F#4", "A4", "D5"], 2, 0.8), { inst: "horn", note: "D3", at: 0.5, dur: 1.2, gain: 0.5 }, { inst: "triangle", note: "C6", at: 0.45, gain: 0.6 }],
  defeat: [{ inst: "accordion", note: "A3", dur: 0.4, gain: 0.7 }, { inst: "accordion", note: "F3", at: 0.35, dur: 0.4, gain: 0.7 }, { inst: "accordion", note: "D3", at: 0.7, dur: 1, gain: 0.7 }],
  ui: [fx.click(1200, 0.06)],
} satisfies Record<string, SfxRecipe>;

/** 배경음 빠르기 (화면 맥동도 이 박자) */
export const BGM_BPM = 96;
/** 왈츠 한 악절(4마디) = 48칸 · 한 바퀴 4악절 */
export const PHRASE_STEPS = 48;
export const PHRASES = 4;
/** 한 마디(12칸) 안 심장박동 칸 — 단계 1: 쿵-쿵 한 번, 단계 2: 두 번 */
export const HEART_STEPS: Record<1 | 2, number[]> = { 1: [0, 2], 2: [0, 2, 6, 8] };

// 3박(12칸 = 4분음표 3개) 마디, 16마디 = 192칸 한 바퀴.
export const LIFEBOAT_RUSH_SUITE: SuiteConfig = {
  bpm: BGM_BPM,
  instruments: INSTR,
  tracks: [
    // 모든 단계: 폭풍 바람 + 낮은 D 웅웅거림
    { voice: "wind", div: 12, pattern: "C4 - - - - - - -", gain: 0.55 },
    { voice: "drone", div: 12, pattern: "D1+A1 - - - - - - - - - - - - - - -", gain: 0.5 },
    // 0단계: 오르골 자장가 왈츠 (8분음표 6칸 = 한 마디) — 동요처럼 들리다가 G#·반음 미끄럼에서 귀가 걸린다
    {
      voice: "toybox",
      div: 2,
      pattern:
        "A4 - D5 - F5 E5 | D5 - C#5 - D5 - | A4 - Bb4 - A4 G4 | F4 - - - . . | F4 - G4 - A4 Bb4 | A4 - G#4 - A4 - | E5 - D5 - C#5 Bb4 | A4 - - - . . | D5 - F5 - A5 G5 | F5 - E5 - D5 - | Bb4 - A4 - G4 F4 | E4 - - - . . | D4 - F4 - E4 G4 | F4 - Bb4 - A4 G#4 | A4 - C#5 - E5 Eb5 | D5 - - - . .",
      gain: 0.55,
      maxLevel: 1,
    },
    // 리코더가 한 옥타브 아래서 숨죽여 같은 가락
    {
      voice: "recorder",
      div: 2,
      transpose: -12,
      pattern:
        "A4 - D5 - F5 E5 | D5 - C#5 - D5 - | A4 - Bb4 - A4 G4 | F4 - - - . . | F4 - G4 - A4 Bb4 | A4 - G#4 - A4 - | E5 - D5 - C#5 Bb4 | A4 - - - . . | D5 - F5 - A5 G5 | F5 - E5 - D5 - | Bb4 - A4 - G4 F4 | E4 - - - . . | D4 - F4 - E4 G4 | F4 - Bb4 - A4 G#4 | A4 - C#5 - E5 Eb5 | D5 - - - . .",
      gain: 0.05,
      maxLevel: 1,
    },
    // 피치카토 베이스 (첫 박만) + 둘째·셋째 박 오르골 화음 (쿵-짝-짝이지만 작고 차갑게)
    { voice: "pizz", div: 4, pattern: "D2 . . | D2 . . | G1 . . | D2 . . | Bb1 . . | A1 . . | A1 . . | D2 . . | D2 . . | Bb1 . . | G1 . . | A1 . . | Bb1 . . | G1 . . | A1 . . | D2 . .", gain: 0.5, maxLevel: 1 },
    {
      voice: "musicbox",
      div: 4,
      pattern:
        ". D4+F4 D4+F4 | . D4+F4 D4+F4 | . Bb3+D4 Bb3+D4 | . D4+F4 D4+F4 | . D4+F4 D4+F4 | . C#4+E4 C#4+E4 | . C#4+G4 C#4+G4 | . D4+F4 D4+F4 | . D4+F4 D4+F4 | . D4+F4 D4+F4 | . Bb3+D4 Bb3+D4 | . C#4+E4 C#4+E4 | . D4+F4 D4+F4 | . Bb3+D4 Bb3+D4 | . C#4+G4 C#4+G4 | . D4+F4 D4+F4",
      gain: 0.22,
      maxLevel: 1,
    },
    // 째깍째깍 (언제 부를지 모른다는 느낌)
    { voice: "tock", div: 4, pattern: "x x x", gain: 0.35, maxLevel: 1 },
    // 1~2단계: 호출·질주 — 노래가 끊기고 심장박동 + 반음으로 부딪는 낮은 현 + 높은 합창
    { voice: "heart", pattern: "x . x . . . . . . . . .", gain: 0.75, level: 1, maxLevel: 3 },
    { voice: "strings", div: 12, pattern: "D3+Eb3 - - - D3+Eb3 - - - C#3+D3 - - - D3+Eb3 - - -", gain: 0.09, level: 1, maxLevel: 3 },
    { voice: "choir", div: 12, pattern: "A5 - - - Bb5 - - - A5 - - - G#5 - - -", gain: 0.05, level: 1, maxLevel: 3 },
    { voice: "tick", div: 2, pattern: "x x x x x x", gain: 0.3, level: 1, maxLevel: 2 },
    // 2단계: 마지막 3초·결승 — 심장 두 배 + 째깍 16분 + 높은 현 비명
    { voice: "heart", pattern: ". . . . . . x . x . . .", gain: 0.7, level: 2, maxLevel: 3 },
    { voice: "tick", pattern: "x x x x x x x x x x x x", gain: 0.32, level: 2, maxLevel: 3 },
    { voice: "screech", pattern: "A5 Bb5 A5 Bb5 A5 Bb5 A5 Bb5 A5 Bb5 A5 Bb5", gain: 0.5, level: 2, maxLevel: 3 },
    // 3단계: 판정 — 낮은 울림과 합창만 (숨죽이고 결과를 기다림)
    { voice: "pad", div: 12, pattern: "D2+A2 - - - - - - -", gain: 0.3, level: 3 },
    { voice: "choir", div: 12, pattern: "D4+F4 - - - C#4+E4 - - -", gain: 0.06, level: 3 },
    // 4단계: 🐦 구경하는 사람 — 위의 낮은 울림·합창(3단계 이상)에 멀리서 울리는 종만 (심장박동·째깍 없음)
    { voice: "vibes", div: 12, pattern: "A5 . F5 . D5 . E5 . A5 . C6 . A5 . . .", gain: 0.18, level: 4 },
  ],
  sfx: SFX,
};

export const getLifeboatRushSound = defineSuite(LIFEBOAT_RUSH_SUITE);
