import { defineSuite, fx, type SfxRecipe, type SuiteConfig } from "@/lib/audio/proceduralSuite";
import { impactLayers } from "@/games/shared/impact";

/**
 * 탄막 택배 "Express Delivery" — E 단조 150 BPM 칩튠 펑크: 통통 튀는 슬랩 베이스 위로 칩 리드가
 * 달린다. 2단계 (BulletParcelBoard가 `setIntensity`):
 *   0 평소 · 1 택배 폭주(서든데스) 또는 마지막 두 명 — 16분 하이햇·스네어 필·높은 아르페지오.
 *
 * 효과음은 스냅샷 이벤트마다 울린다. 소리로만 알리는 신호는 없다 — 택배 도착 예정(딩동)은 마당
 * 가장자리 트럭 아이콘과 카운트다운 막대로, 레이저는 점선 예고로 같이 보인다(접근성).
 */

const SFX = {
  /** 발송 (박스 테이프 찍 + 휙) */
  send: [
    { wave: "noise", dur: 0.16, peak: 0.12, attack: 0.004, filter: { type: "bandpass", freq: 2400, to: 5200, q: 1.4 } },
    fx.whoosh(600, 2600, 0.28, 0.1, 0.08),
    ...fx.arp("chip", ["E5", "B5"], 0.05, 0.12, 0.5),
  ],
  /** 큰 발송 (⭐5 특급 컨테이너) — 트럭 경적 */
  container: [
    { wave: "sawtooth", freq: 330, dur: 0.22, peak: 0.08, attack: 0.01, filter: { type: "lowpass", freq: 1800 } },
    { wave: "sawtooth", freq: 415, dur: 0.22, peak: 0.07, attack: 0.01, filter: { type: "lowpass", freq: 1800 } },
    { wave: "sawtooth", freq: 330, at: 0.28, dur: 0.4, peak: 0.08, attack: 0.01, filter: { type: "lowpass", freq: 1800 } },
    { wave: "sawtooth", freq: 415, at: 0.28, dur: 0.4, peak: 0.07, attack: 0.01, filter: { type: "lowpass", freq: 1800 } },
    fx.whoosh(400, 3000, 0.5, 0.12, 0.1),
  ],
  /** 나에게 택배 발송됨 — 초인종 딩동 */
  dingdong: [{ inst: "bell", note: "E6", dur: 0.5, gain: 0.55 }, { inst: "bell", note: "C6", at: 0.32, dur: 0.8, gain: 0.55 }],
  /** 택배 도착 (상자 쿵) */
  arrive: [fx.thud(120, 0.3, 0.45), { wave: "noise", dur: 0.12, peak: 0.1, attack: 0.002, filter: { type: "lowpass", freq: 1400 } }],
  /** 반송·상쇄 — 거꾸로 휙 + 반짝 */
  offset: [fx.whoosh(3000, 700, 0.3, 0.12), ...fx.arp("glock", ["B5", "E6", "G6"], 0.05, 0.25, 0.55)],
  /** 상자 듦 — 골판지 툭 + 짧은 스캔음 */
  pick: [fx.thud(190, 0.09, 0.22), { wave: "square", freq: 2100, at: 0.05, dur: 0.05, peak: 0.035, attack: 0.001 }],
  /** 문 앞 배송 완료 — 내려놓기 + 📷 셔터 + 실적 */
  deliver: [fx.thud(150, 0.1, 0.26), fx.click(3200, 0.1), { wave: "noise", at: 0.09, dur: 0.05, peak: 0.07, attack: 0.001, filter: { type: "highpass", freq: 3000 } }, ...fx.coin(0.13, 2800, 0.08), { inst: "chip", note: "B6", at: 0.16, dur: 0.08, gain: 0.3 }],
  /** 부재중 — 초인종만 울리고 대답이 없다 */
  absent: [{ inst: "bell", note: "D5", dur: 0.3, gain: 0.35 }, { inst: "bell", note: "D5", at: 0.24, dur: 0.4, gain: 0.3 }],
  /** 🐕 멍! 멍! */
  dog: [0, 0.2].flatMap((at) => [{ wave: "sawtooth" as const, freq: 520, to: 210, glide: 0.09, at, dur: 0.12, peak: 0.12, attack: 0.004, filter: { type: "bandpass" as const, freq: 900, q: 1.6 } }]),
  /** 📞 미배송 한 건 */
  miss: [{ wave: "square", freq: 440, dur: 0.07, peak: 0.04, attack: 0.002, filter: { type: "lowpass", freq: 1600 } }, { wave: "square", freq: 350, at: 0.09, dur: 0.1, peak: 0.04, attack: 0.002, filter: { type: "lowpass", freq: 1600 } }],
  /** 📞 클레임 — 전화벨 */
  claim: [0, 0.07, 0.14, 0.21, 0.42, 0.49, 0.56, 0.63].map((at, i) => ({ wave: "square" as const, freq: i % 2 ? 1320 : 1050, at, dur: 0.065, peak: 0.055, attack: 0.002, filter: { type: "lowpass" as const, freq: 3000 } })),
  /** 맞아서 상자가 깨짐 */
  broken: [{ wave: "noise", dur: 0.2, peak: 0.12, attack: 0.002, filter: { type: "highpass", freq: 1800 } }, ...fx.arp("glock", ["F6", "C6"], 0.05, 0.1, 0.3)],
  /** 🥤 고객이 둔 음료수 */
  drink: [fx.pop(500, 1300, 0.12, 0), ...fx.arp("glock", ["E6", "G6", "B6", "E7"], 0.06, 0.2, 0.45)],
  /** 스침으로 ⭐ */
  grazeStar: [...fx.arp("chip", ["E6", "G6", "B6"], 0.04, 0.1, 0.45)],
  /** 스침 (겹치면 작게) */
  graze: [{ wave: "sine", freq: 2600, to: 3400, glide: 0.03, dur: 0.04, peak: 0.028, attack: 0.001 }],
  /** 내가 맞음 */
  hit: [
    { wave: "square", freq: 420, to: 110, glide: 0.22, dur: 0.24, peak: 0.1, attack: 0.002, filter: { type: "lowpass", freq: 2000 } },
    ...impactLayers("thump", 0.7),
  ],
  /** 남이 맞음 (작게) */
  otherHit: [{ wave: "square", freq: 360, to: 160, glide: 0.15, dur: 0.14, peak: 0.04, attack: 0.002, filter: { type: "lowpass", freq: 1500 } }],
  /** 누가 탈락 */
  out: [...impactLayers("smash", 0.6), ...fx.arp("chip", ["B4", "G4", "E4"], 0.09, 0.2, 0.5)],
  /** 내가 탈락 */
  myOut: [...impactLayers("crit", 0.9), { inst: "brass", note: "B3", at: 0.15, dur: 0.35, gain: 0.45 }, { inst: "brass", note: "G3", at: 0.45, dur: 0.35, gain: 0.45 }, { inst: "brass", note: "E3", at: 0.75, dur: 0.9, gain: 0.45 }],
  /** 내 택배로 탈락시킴 */
  ko: [...fx.arp("brass", ["E4", "B4", "E5"], 0.07, 0.4, 0.6), { inst: "clap", note: 1, at: 0.2, gain: 0.6 }],
  /** 🫧 뽁뽁이 — 톡톡톡 터짐 */
  bubble: [0, 0.04, 0.09, 0.13, 0.18, 0.24, 0.29].map((at, i) => fx.pop(700 + (i % 3) * 260, 1600 + (i % 2) * 500, 0.12, at)),
  /** 👻 유령 돌풍 (탈락자가 모두에게 탄 비) */
  gust: [fx.whoosh(300, 1800, 0.6, 0.12), { wave: "sine", freq: 520, to: 380, glide: 0.5, dur: 0.6, peak: 0.05, attack: 0.08, vibrato: { rate: 6, depth: 0.04 } }],
  /** 레이저 예고 */
  laserWarn: [{ wave: "sawtooth", freq: 900, to: 1800, glide: 0.6, dur: 0.7, peak: 0.07, attack: 0.05, filter: { type: "bandpass", freq: 1600, q: 3 } }],
  /** 물량 단계 오름 */
  level: [...fx.arp("chip", ["E5", "G5", "B5", "E6"], 0.06, 0.15, 0.5)],
  /** 택배 폭주 */
  rush: [0, 0.45, 0.9].flatMap((at) => [{ wave: "square" as const, freq: 520, to: 780, glide: 0.25, dur: 0.4, peak: 0.06, attack: 0.02, at, filter: { type: "lowpass" as const, freq: 2200 } }]),
  /** 카운트다운 */
  count: [{ inst: "chip", note: "B5", dur: 0.12, gain: 0.5 }],
  go: [...fx.arp("chip", ["E5", "B5", "E6"], 0.05, 0.2, 0.6), fx.whoosh(500, 3000, 0.3, 0.1)],
  victory: [...fx.arp("brass", ["E4", "G4", "B4", "E5", "G5"], 0.09, 0.5), ...fx.chord("strings", ["E4", "G4", "B4", "E5"], 2, 0.6, 0.45), { inst: "timpani", note: "E2", at: 0.45, dur: 1.2, gain: 0.55 }],
  defeat: [{ inst: "brass", note: "B3", dur: 0.4, gain: 0.45 }, { inst: "brass", note: "G3", at: 0.32, dur: 0.4, gain: 0.45 }, { inst: "brass", note: "E3", at: 0.64, dur: 1, gain: 0.45 }],
  target: [fx.click(1500, 0.1), { inst: "glock", note: "E6", dur: 0.12, gain: 0.25 }],
  denied: [{ wave: "square", freq: 180, to: 150, glide: 0.06, dur: 0.07, peak: 0.04, attack: 0.002, filter: { type: "lowpass", freq: 900 } }],
} satisfies Record<string, SfxRecipe>;

export const BULLET_PARCEL_SUITE: SuiteConfig = {
  bpm: 150,
  swing: 0,
  tracks: [
    { voice: "kick", pattern: "x . . x . . x . x . . x . . x .", gain: 0.34 },
    { voice: "snare", pattern: ". . . . x . . . . . . . x . . .", gain: 0.22 },
    { voice: "snare", pattern: ". . . . . . . . . . . . . x x x", gain: 0.14, level: 1 },
    { voice: "hat", pattern: "x . x . x . x . x . x . x . x .", gain: 0.1, maxLevel: 1 },
    { voice: "hat", pattern: "x x x x x x x x x x x x x x x x", gain: 0.09, level: 1 },
    { voice: "bass", pattern: "E2 . E3 E2 . E2 G2 . | C2 . C3 C2 . C2 D2 . | A1 . A2 A1 . A1 B1 . | B1 . B2 B1 . D2 D#2 .", gain: 0.32 },
    { voice: "chip", div: 2, pattern: "E5 - G5 B5 - A5 G5 . | C5 - E5 G5 - F#5 E5 . | A4 - C5 E5 - D5 C5 . | B4 - D#5 F#5 - - B4 .", gain: 0.05 },
    { voice: "arp", pattern: "E4 G4 B4 G4 E4 G4 B4 G4 | C4 E4 G4 E4 C4 E4 G4 E4 | A3 C4 E4 C4 A3 C4 E4 C4 | B3 D#4 F#4 D#4 B3 D#4 F#4 D#4", gain: 0.035, maxLevel: 1 },
    // 1단계: 폭주 · 결승
    { voice: "arp", pattern: "E5 G5 B5 E6 B5 G5 E5 B4 | C5 E5 G5 C6 G5 E5 C5 G4 | A4 C5 E5 A5 E5 C5 A4 E4 | B4 D#5 F#5 B5 F#5 D#5 B4 F#4", gain: 0.04, level: 1 },
    { voice: "lead", div: 2, pattern: "B5 - - A5 G5 - E5 - | G5 - - F#5 E5 - C5 - | E5 - - D5 C5 - A4 - | F#5 - - - D#5 - - -", gain: 0.04, level: 1 },
  ],
  sfx: SFX,
};

export const getBulletParcelSound = defineSuite(BULLET_PARCEL_SUITE);
