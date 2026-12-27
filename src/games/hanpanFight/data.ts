/**
 * 한판 붙자! 선수·기술 자료 (룰북 §4~§7).
 *
 * 거리 = mm, 시간 = 프레임(1/60초). 모두 정수다 — 두 기기가 똑같은 시합을 따로 계산하기 때문에
 * (rollback.ts) 소수·삼각함수를 쓰지 않는다. `anim`과 색은 화면만 읽고 시뮬은 보지 않는다.
 *
 * 기술의 시간: t=0에 입력 → `at` 프레임부터 `len` 프레임 동안 맞는다 → `total`에 끝난다.
 * adv = [맞혔을 때, 막혔을 때] 내가 상대보다 몇 프레임 먼저 움직이나.
 */

import type { ClipName } from "./motion";

export const FPS = 60;
/** 무대 끝 (가운데에서) · 시작 위치 */
export const EDGE = 4600;
export const START_X = 1150;
/** 두 몸이 겹치지 않는 거리의 절반 */
export const BODY = 185;
export const STAND_H = 1620;
export const CROUCH_H = 1060;
export const GRAVITY = 6;

export const GAUGE_MAX = 1000;
export const BURST_COST = 500;
export const ROUND_SEC = 60;

/** 막는 법: mid 아무렇게나 · low 앉아 막기 · over 서서 막기 · grab 못 막음(잡기) · sky 공중의 상대만 */
export type Level = "mid" | "low" | "over" | "grab" | "sky";
export type Impact = "fist" | "kick" | "blade" | "magic" | "body";

export interface Hit {
  at: number;
  len: number;
  /** 몸 가운데에서 앞쪽으로 x0~x1, 발에서 위로 y0~y1 */
  box: [number, number, number, number];
  dmg: number;
  level: Level;
  adv: [number, number];
  /** 밀려나는 거리 (mm) */
  push: number;
  /** 띄우기: 뒤로 / 위로 속도 */
  launch?: [number, number];
  /** 다리가 걸려 넘어진다 */
  trip?: boolean;
  stop: number;
  fx: Impact;
  /** 연속 타격의 중간 한 대: adv를 "굳는 프레임"으로 그대로 쓴다 (다음 타격까지 이어지게) */
  flat?: boolean;
}

export type ShotKind = "wind" | "charm" | "bolt" | "seal" | "tiger" | "moon";

export interface Shot {
  at: number;
  kind: ShotKind;
  x: number;
  y: number;
}

export interface Grab {
  at: number;
  len: number;
  range: number;
  dmg: number;
  /** 던지는 장면: [프레임, 앞으로, 위로] — 상대가 이 길을 따라간다. 마지막에 놓는다 */
  path: [number, number, number][];
  /** 놓을 때 뒤로 / 위로 속도 */
  release: [number, number];
  /** 풀 수 있나 (필살·초필살 잡기는 못 푼다) */
  tech: boolean;
  /** 공중의 상대도 잡는다 */
  sky?: boolean;
  stop: number;
}

export type MoveKind = "light" | "heavy" | "special" | "super" | "throw";

export interface Move {
  id: Slot;
  ko: string;
  /** 기술표 한 줄 설명 */
  tip: string;
  kind: MoveKind;
  total: number;
  hits: Hit[];
  shot?: Shot;
  grab?: Grab;
  /** 앞으로 가는 구간 [시작, 끝, mm/프레임] */
  go?: [number, number, number][];
  /** 뛰어오르는 순간 [프레임, 위 속도] */
  hop?: [number, number];
  /** 무적 [시작, 끝, 1 타격 · 2 잡기 · 4 장풍 · 8 공중 공격 · 16 상단(몸을 숙임) — 더해서] */
  inv?: [number, number, number][];
  /** 한 번 맞아도 안 멈추는 구간 */
  armor?: [number, number];
  /** 되치기 구간 (맞으면 counter로 받아친다) */
  parry?: { from: number; to: number; dmg: number };
  /** 상대를 뚫고 지나간다 */
  pass?: [number, number];
  /** 앉은 자세로 하는 기술 (몸이 낮다) */
  low?: boolean;
  air?: boolean;
  /** 동작: [프레임, 동작, 표본] 사이를 잇는다. 없으면 clip으로 자동 */
  clip: ClipName;
  anim?: [number, ClipName, number][];
}

export const SLOTS = ["L1", "L2", "L3", "H", "FH", "CL", "CH", "JL", "JH", "S", "FS", "DS", "SUP", "THR"] as const;
export type Slot = (typeof SLOTS)[number];

export interface Fighter {
  id: string;
  name: string;
  style: string;
  /** 고르기 화면 한 줄 */
  line: string;
  emoji: string;
  color: string;
  accent: string;
  hp: number;
  walk: [number, number];
  dash: number;
  jump: number;
  jumpX: number;
  /** 키 배율 (화면) */
  size: number;
  idle: ClipName;
  /** 이긴 뒤 동작 · 등장 동작 */
  win: ClipName;
  intro: ClipName;
  /** 힘 · 빠르기 · 거리 · 쉬움 (1~5, 고르기 화면) */
  stat: [number, number, number, number];
  /** 약 → 약 → 약 다음에 이어지는 필살기 (가장 쉬운 이어 치기. 화면 도움말과 배우기가 쓴다) */
  finish: "S" | "FS" | "DS";
  moves: Record<Slot, Move>;
}

/* ── 기술 만들기 ────────────────────────────────────────────────────── */

type HitSpec = Partial<Omit<Hit, "at" | "len" | "box" | "dmg">> & { fx: Impact };

const STOP: Record<MoveKind, number> = { light: 7, heavy: 11, special: 11, super: 7, throw: 8 };

function strike(id: Slot, ko: string, tip: string, kind: MoveKind, clip: ClipName, [s, a, r]: [number, number, number], box: Hit["box"], dmg: number, h: HitSpec, o: Partial<Move> = {}): Move {
  const hit: Hit = { at: s, len: a, box, dmg, level: "mid", adv: [2, -4], push: kind === "light" ? 150 : 280, stop: STOP[kind], ...h };
  return { id, ko, tip, kind, total: s + a + r, hits: [hit], clip, ...o };
}

const multi = (id: Slot, ko: string, tip: string, kind: MoveKind, clip: ClipName, total: number, hits: [number, number, Hit["box"], number, HitSpec][], o: Partial<Move> = {}): Move => ({
  id,
  ko,
  tip,
  kind,
  total,
  clip,
  hits: hits.map(([at, len, box, dmg, h], i) => {
    const hit: Hit = { at, len, box, dmg, level: "mid", adv: [1, -4], push: 90, stop: 6, ...h };
    const next = hits[i + 1];
    // 마지막이 아닌 타격은 다음 타격이 닿을 때까지 굳는다
    return next ? { ...hit, flat: true, adv: [Math.max(hit.adv[0], next[0] - at + 6), Math.max(hit.adv[1], next[0] - at + 3)] } : hit;
  }),
  ...o,
});

/** 기본 잡기: 들어서 앞으로 메친다 (뒤+잡기는 뒤로) */
const THROW_PATH: Grab["path"] = [
  [0, 520, 0],
  [8, 430, 120],
  [18, 120, 1050],
  [27, 640, 420],
  [30, 760, 120],
];
const grabMove = (range: number, dmg: number, clip: ClipName = "scoop", ko = "잡기"): Move => ({
  id: "THR",
  ko,
  tip: "막기를 깨는 기술. 뒤+잡기는 뒤로 넘긴다",
  kind: "throw",
  total: 32,
  hits: [],
  clip,
  grab: { at: 5, len: 2, range, dmg, path: THROW_PATH, release: [22, 34], tech: true, stop: 8 },
});

/* ── 선수 ───────────────────────────────────────────────────────────── */

const F = (fx: Impact, o: Partial<HitSpec> = {}): HitSpec => ({ fx, ...o });

const hangyeol: Fighter = {
  id: "hangyeol",
  name: "한결",
  style: "태권도",
  line: "발차기 하나로 끝낸다. 무엇이든 고르게 잘하는 첫 선수",
  emoji: "🥋",
  color: "#3b82f6",
  accent: "#e0f2fe",
  hp: 1000,
  walk: [32, 25],
  dash: 62,
  jump: 130,
  jumpX: 34,
  size: 1,
  idle: "idleTkd",
  win: "backflip",
  intro: "bow",
  stat: [3, 3, 3, 5],
  finish: "S",
  moves: {
    L1: strike("L1", "빠른 지르기", "가장 빠른 손", "light", "jab", [4, 3, 9], [80, 690, 1050, 1450], 30, F("fist", { adv: [4, -1] })),
    L2: strike("L2", "바른 지르기", "약 두 번째", "light", "cross", [6, 3, 11], [80, 730, 1000, 1420], 35, F("fist", { adv: [4, -2] }), { go: [[0, 6, 22]] }),
    L3: strike("L3", "앞차기", "약 세 번째. 밀어낸다", "light", "snapKick", [9, 3, 18], [100, 880, 480, 1080], 55, F("kick", { adv: [2, -6], push: 420, stop: 9 }), { go: [[0, 9, 20]] }),
    H: strike("H", "옆차기", "멀리 닿는 묵직한 발", "heavy", "sideKick", [12, 4, 20], [120, 1010, 800, 1330], 85, F("kick", { adv: [2, -7], push: 480 }), { go: [[2, 12, 24]] }),
    FH: strike("FH", "내려찍기", "앉아 막으면 맞는다", "heavy", "jumpKick", [22, 3, 19], [120, 800, 350, 1700], 80, F("kick", { level: "over", adv: [4, -5] }), { go: [[4, 20, 14]], anim: [[0, "jumpKick", 10], [15, "jumpKick", 20], [23, "jumpKick", 26], [44, "jumpKick", 33]] }),
    CL: strike("CL", "앉아 지르기", "서서 막으면 맞는다", "light", "lowPunch", [5, 3, 9], [80, 760, 350, 780], 28, F("fist", { level: "low", adv: [3, -2] }), { low: true }),
    CH: strike("CH", "돌려 걸기", "다리를 걸어 넘어뜨린다", "heavy", "sweep", [11, 4, 23], [100, 900, 0, 360], 75, F("kick", { level: "low", adv: [0, -11], trip: true }), { low: true }),
    JL: strike("JL", "뛰어 무릎", "공중에서 빠르게", "light", "flyKick", [5, 9, 12], [60, 560, 250, 900], 40, F("kick", { level: "over", adv: [8, 3], push: 120 }), { air: true, anim: [[0, "flyKick", 4], [5, "flyKick", 10], [26, "flyKick", 11]] }),
    JH: strike("JH", "뛰어 옆차기", "공중에서 멀리", "heavy", "flyKick", [8, 7, 14], [100, 940, 350, 950], 75, F("kick", { level: "over", adv: [10, 4], push: 200 }), { air: true }),
    S: { id: "S", ko: "바람 가르기", tip: "발끝으로 바람 칼날을 날린다", kind: "special", total: 45, hits: [], clip: "roundKick", shot: { at: 14, kind: "wind", x: 700, y: 1000 } },
    FS: multi("FS", "돌개차기", "빙글 돌며 파고드는 두 번 차기", "special", "spinKick", 46, [
      [14, 4, [60, 820, 700, 1500], 50, F("kick", { adv: [12, 0] })],
      [22, 5, [60, 820, 600, 1500], 65, F("kick", { adv: [0, -9], launch: [34, 62], push: 260, stop: 11 })],
    ], { go: [[5, 26, 52]], inv: [[4, 16, 16]], anim: [[0, "spinKick", 4], [14, "spinKick", 24], [22, "spinKick", 34], [30, "spinKick", 46], [46, "spinKick", 53]] }),
    DS: strike("DS", "솟아 차기", "뛰어드는 상대를 띄운다", "special", "jumpKick", [5, 9, 31], [40, 720, 700, 2100], 100, F("kick", { adv: [0, -24], launch: [16, 118] }), { hop: [5, 74], go: [[3, 12, 26]], inv: [[0, 7, 9]], anim: [[0, "jumpKick", 11], [5, "jumpKick", 18], [14, "jumpKick", 22], [30, "jumpKick", 30], [45, "jumpKick", 33]] }),
    SUP: multi("SUP", "태극 연환각", "멈추지 않는 일곱 번의 발차기", "super", "roundKick", 104, [
      [8, 4, [60, 980, 500, 1400], 40, F("kick", { adv: [22, 6] })],
      [20, 4, [60, 980, 500, 1400], 36, F("kick", { adv: [22, 6] })],
      [30, 4, [60, 980, 500, 1500], 36, F("kick", { adv: [22, 6] })],
      [40, 4, [60, 980, 500, 1500], 36, F("kick", { adv: [22, 6] })],
      [51, 4, [60, 980, 400, 1500], 36, F("kick", { adv: [22, 6] })],
      [61, 4, [60, 980, 400, 1500], 36, F("kick", { adv: [22, 6] })],
      [72, 6, [60, 1050, 300, 2000], 110, F("kick", { adv: [0, -18], launch: [46, 104], push: 500, stop: 20 })],
    ], { go: [[2, 8, 130], [12, 70, 24]], inv: [[0, 12, 7]], anim: [[0, "snapKick", 10], [8, "snapKick", 23], [16, "roundKick", 14], [20, "roundKick", 22], [26, "sideKick", 12], [30, "sideKick", 20], [36, "roundKick", 15], [40, "roundKick", 22], [47, "sideKick", 12], [51, "sideKick", 20], [57, "snapKick", 16], [61, "snapKick", 23], [66, "butterfly", 4], [72, "butterfly", 12], [84, "butterfly", 26], [104, "butterfly", 43]] }),
    THR: grabMove(780, 115),
  },
};

const maru: Fighter = {
  id: "maru",
  name: "마루",
  style: "씨름",
  line: "붙으면 끝. 느리지만 한 번 잡히면 크게 메친다",
  emoji: "🐂",
  color: "#dc2626",
  accent: "#fee2e2",
  hp: 1050,
  walk: [27, 20],
  dash: 54,
  jump: 120,
  jumpX: 30,
  size: 1.1,
  idle: "idleSsi",
  win: "flex",
  intro: "flex",
  stat: [5, 2, 2, 3],
  finish: "FS",
  moves: {
    L1: strike("L1", "손바닥 밀기", "툭 밀어 본다", "light", "cross", [6, 3, 10], [80, 720, 950, 1400], 35, F("fist", { adv: [4, -1], push: 170 })),
    L2: strike("L2", "두 손 밀기", "약 두 번째", "light", "body", [8, 3, 12], [80, 760, 950, 1400], 42, F("fist", { adv: [4, -2] }), { go: [[0, 8, 24]] }),
    L3: strike("L3", "어깨 치기", "약 세 번째. 멀리 밀어낸다", "light", "shove", [11, 4, 18], [80, 760, 500, 1300], 66, F("body", { adv: [4, -6], push: 560, stop: 10 }), { go: [[2, 13, 34]], anim: [[0, "fold", 4], [11, "shove", 4], [16, "shove", 8], [33, "shove", 12]] }),
    H: strike("H", "들어 치기", "맞으면 붕 뜬다", "heavy", "scoop", [13, 4, 22], [60, 800, 600, 1700], 92, F("fist", { adv: [0, -9], launch: [20, 92] }), { go: [[2, 13, 20]] }),
    FH: strike("FH", "두 손 내려치기", "앉아 막으면 맞는다", "heavy", "chop", [24, 3, 20], [80, 860, 300, 1700], 100, F("fist", { level: "over", adv: [5, -5] }), { go: [[4, 22, 14]] }),
    CL: strike("CL", "앉아 밀기", "서서 막으면 맞는다", "light", "lowPunch", [6, 3, 10], [80, 770, 300, 780], 32, F("fist", { level: "low", adv: [3, -2] }), { low: true }),
    CH: strike("CH", "안다리 걸기", "다리를 걸어 넘어뜨린다", "heavy", "sweep", [12, 4, 24], [80, 880, 0, 380], 80, F("kick", { level: "low", adv: [0, -12], trip: true }), { low: true }),
    JL: strike("JL", "뛰어 손날", "공중에서 빠르게", "light", "cross", [6, 8, 12], [60, 660, 500, 1300], 42, F("fist", { level: "over", adv: [8, 2], push: 120 }), { air: true }),
    JH: strike("JH", "배치기", "온몸으로 덮친다", "heavy", "shove", [9, 12, 12], [-150, 620, 0, 900], 85, F("body", { level: "over", adv: [11, 4], push: 200 }), { air: true, anim: [[0, "jump", 16], [9, "shove", 6], [33, "shove", 12]] }),
    S: { id: "S", ko: "들배지기", tip: "막을 수도 풀 수도 없는 잡기", kind: "special", total: 41, hits: [], clip: "lift", grab: { at: 7, len: 3, range: 860, dmg: 172, path: [[0, 520, 0], [9, 380, 200], [24, 160, 1250], [36, 160, 1350], [44, 640, 700], [48, 820, 100]], release: [26, 40], tech: false, stop: 14 } },
    FS: strike("FS", "황소 돌진", "한 대 맞아도 멈추지 않는 돌진", "special", "shove", [16, 14, 24], [80, 700, 200, 1450], 94, F("body", { adv: [0, -10], launch: [58, 56], push: 500, stop: 14 }), { go: [[8, 30, 88]], armor: [3, 28], anim: [[0, "fold", 0], [9, "fold", 9], [16, "shove", 3], [30, "shove", 12], [54, "shove", 28]] }),
    DS: { id: "DS", ko: "공중 받아치기", tip: "뛰어드는 상대를 낚아채 메친다", kind: "special", total: 42, hits: [], clip: "raise", inv: [[0, 8, 8]], grab: { at: 5, len: 8, range: 960, dmg: 145, path: [[0, 420, 1300], [10, 200, 1450], [18, 520, 900], [24, 760, 100]], release: [26, 44], tech: false, sky: true, stop: 12 }, anim: [[0, "raise", 0], [6, "raise", 9], [16, "raise", 14], [42, "raise", 29]] },
    SUP: { id: "SUP", ko: "천하장사 메치기", tip: "거리 안이면 무조건 잡는 초필살 잡기", kind: "super", total: 58, hits: [], clip: "lift", inv: [[0, 9, 7]], go: [[1, 5, 90]], grab: { at: 5, len: 3, range: 980, dmg: 335, path: [[0, 520, 0], [12, 360, 260], [32, 120, 1500], [58, 60, 1650], [68, 60, 1750], [78, 700, 800], [82, 860, 60]], release: [30, 58], tech: false, stop: 24 } },
    THR: grabMove(860, 125),
  },
};

const beongae: Fighter = {
  id: "beongae",
  name: "번개",
  style: "복싱",
  line: "쉴 틈 없이 파고드는 주먹. 가장 빠르지만 팔이 짧다",
  emoji: "🥊",
  color: "#f59e0b",
  accent: "#fef3c7",
  hp: 970,
  walk: [38, 29],
  dash: 74,
  jump: 126,
  jumpX: 36,
  size: 0.99,
  idle: "idleBox",
  win: "raise",
  intro: "idleBox",
  stat: [3, 5, 1, 4],
  finish: "S",
  moves: {
    L1: strike("L1", "잽", "게임에서 가장 빠른 손", "light", "jab", [3, 3, 9], [80, 690, 1050, 1450], 28, F("fist", { adv: [4, 0] })),
    L2: strike("L2", "스트레이트", "약 두 번째", "light", "cross", [5, 3, 10], [80, 710, 1000, 1420], 34, F("fist", { adv: [4, -1] }), { go: [[0, 5, 26]] }),
    L3: strike("L3", "훅", "약 세 번째", "light", "hook", [7, 3, 16], [60, 700, 1050, 1500], 50, F("fist", { adv: [4, -4], stop: 9, push: 220 }), { go: [[0, 7, 28]] }),
    H: strike("H", "파고드는 보디", "몸통을 노리는 묵직한 주먹", "heavy", "body", [10, 4, 18], [80, 790, 700, 1300], 84, F("fist", { adv: [3, -5], push: 300 }), { go: [[1, 10, 32]] }),
    FH: strike("FH", "오버핸드", "앉아 막으면 맞는다", "heavy", "hook", [20, 3, 18], [60, 740, 500, 1650], 76, F("fist", { level: "over", adv: [5, -4] }), { go: [[4, 20, 18]] }),
    CL: strike("CL", "앉아 잽", "서서 막으면 맞는다", "light", "lowPunch", [4, 3, 9], [80, 740, 350, 780], 26, F("fist", { level: "low", adv: [3, -1] }), { low: true }),
    CH: strike("CH", "로 스매시", "발목을 노려 넘어뜨린다", "heavy", "lowPunch", [10, 4, 21], [80, 840, 0, 520], 70, F("fist", { level: "low", adv: [0, -10], trip: true }), { low: true, go: [[2, 10, 22]] }),
    JL: strike("JL", "뛰어 잽", "공중에서 빠르게", "light", "jab", [5, 8, 12], [60, 620, 500, 1250], 38, F("fist", { level: "over", adv: [8, 3], push: 120 }), { air: true }),
    JH: strike("JH", "뛰어 내려꽂기", "공중에서 강하게", "heavy", "hook", [8, 6, 14], [40, 700, 250, 1200], 72, F("fist", { level: "over", adv: [11, 4], push: 180 }), { air: true }),
    S: multi("S", "소나기 잽", "보이지 않을 만큼 빠른 다섯 방", "special", "jab", 50, [
      [8, 2, [60, 760, 900, 1450], 22, F("fist", { adv: [14, 6] })],
      [13, 2, [60, 760, 900, 1450], 20, F("fist", { adv: [14, 6] })],
      [18, 2, [60, 760, 900, 1450], 20, F("fist", { adv: [14, 6] })],
      [23, 2, [60, 760, 900, 1450], 20, F("fist", { adv: [14, 6] })],
      [29, 3, [60, 800, 800, 1450], 46, F("fist", { adv: [3, -7], push: 420, stop: 12 })],
    ], { go: [[2, 28, 22]], anim: [[0, "jab", 4], [8, "jab", 11], [10, "cross", 11], [13, "cross", 16], [15, "jab", 6], [18, "jab", 11], [20, "cross", 11], [23, "cross", 16], [25, "body", 8], [29, "body", 16], [50, "body", 34]] }),
    FS: strike("FS", "번개 스트레이트", "장풍 밑으로 파고드는 돌진 주먹", "special", "lunge", [14, 5, 23], [80, 820, 700, 1400], 88, F("fist", { adv: [2, -6], push: 420, stop: 13, launch: [40, 48] }), { go: [[3, 15, 112]], inv: [[3, 11, 4], [2, 12, 16]], anim: [[0, "fold", 2], [6, "fold", 9], [14, "lunge", 35], [20, "lunge", 38], [42, "lunge", 56]] }),
    DS: strike("DS", "번개 어퍼컷", "솟구치는 주먹. 뛰어드는 상대를 띄운다", "special", "upper", [5, 7, 31], [20, 660, 600, 2050], 104, F("fist", { adv: [0, -24], launch: [14, 122] }), { hop: [5, 82], go: [[2, 12, 24]], inv: [[0, 7, 9]] }),
    SUP: multi("SUP", "천둥 난타", "코앞까지 파고들어 퍼붓는 아홉 방", "super", "cross", 100, [
      [8, 4, [40, 900, 700, 1500], 34, F("fist", { adv: [20, 6] })],
      [16, 2, [40, 900, 700, 1500], 24, F("fist", { adv: [20, 6] })],
      [23, 2, [40, 900, 700, 1500], 24, F("fist", { adv: [20, 6] })],
      [30, 2, [40, 900, 700, 1500], 24, F("fist", { adv: [20, 6] })],
      [37, 2, [40, 900, 700, 1500], 24, F("fist", { adv: [20, 6] })],
      [44, 2, [40, 900, 700, 1500], 24, F("fist", { adv: [20, 6] })],
      [51, 2, [40, 900, 700, 1500], 24, F("fist", { adv: [20, 6] })],
      [58, 2, [40, 900, 700, 1500], 24, F("fist", { adv: [22, 6] })],
      [70, 6, [20, 900, 500, 2100], 122, F("fist", { adv: [0, -20], launch: [30, 122], push: 400, stop: 20 })],
    ], { go: [[1, 8, 150], [10, 68, 22]], inv: [[0, 12, 7]], hop: [70, 60], anim: [[0, "fold", 6], [8, "body", 16], [13, "jab", 6], [16, "jab", 11], [20, "cross", 11], [23, "cross", 16], [27, "hook", 9], [30, "hook", 14], [34, "cross", 11], [37, "cross", 16], [41, "jab", 6], [44, "jab", 11], [48, "body", 9], [51, "body", 16], [55, "hook", 9], [58, "hook", 14], [63, "upper", 8], [70, "upper", 22], [80, "upper", 30], [100, "upper", 44]] }),
    THR: grabMove(760, 108),
  },
};

const ara: Fighter = {
  id: "ara",
  name: "아라",
  style: "부적술",
  line: "부적과 벼락으로 다가오지 못하게 한다. 몸은 약하다",
  emoji: "🧿",
  color: "#8b5cf6",
  accent: "#ede9fe",
  hp: 980,
  walk: [30, 30],
  dash: 58,
  jump: 128,
  jumpX: 32,
  size: 0.96,
  idle: "idleMage",
  win: "palm",
  intro: "palm",
  stat: [3, 2, 5, 2],
  finish: "S",
  moves: {
    L1: strike("L1", "손끝 치기", "가까운 상대를 떼어 낸다", "light", "jab", [4, 3, 10], [80, 720, 1000, 1400], 30, F("fist", { adv: [4, -1], push: 170 })),
    L2: strike("L2", "부적 붙이기", "약 두 번째", "light", "toss", [7, 3, 12], [80, 780, 950, 1500], 34, F("magic", { adv: [4, -2], push: 180 }), { go: [[0, 7, 18]] }),
    L3: strike("L3", "부적 터뜨리기", "약 세 번째. 멀리 밀어낸다", "light", "cast", [11, 3, 19], [100, 940, 700, 1300], 54, F("magic", { adv: [6, -6], push: 540, stop: 10 }), { anim: [[0, "cast", 20], [11, "cast", 31], [16, "cast", 40], [33, "cast", 74]] }),
    H: strike("H", "기운 뻗기", "손끝에서 기운이 길게 뻗는다", "heavy", "palm", [11, 4, 19], [150, 1290, 850, 1350], 82, F("magic", { adv: [2, -5], push: 460 }), { anim: [[0, "palm", 6], [12, "palm", 38], [19, "palm", 44], [36, "palm", 56]] }),
    FH: strike("FH", "부적 내려치기", "앉아 막으면 맞는다", "heavy", "chop", [22, 3, 19], [80, 800, 350, 1650], 74, F("magic", { level: "over", adv: [4, -5] }), { go: [[4, 20, 12]] }),
    CL: strike("CL", "앉아 치기", "서서 막으면 맞는다", "light", "lowPunch", [5, 3, 10], [80, 750, 350, 780], 26, F("fist", { level: "low", adv: [3, -2] }), { low: true }),
    CH: strike("CH", "치마 돌려 걸기", "다리를 걸어 넘어뜨린다", "heavy", "sweep", [10, 4, 22], [80, 910, 0, 360], 70, F("kick", { level: "low", adv: [0, -11], trip: true }), { low: true }),
    JL: strike("JL", "뛰어 치기", "공중에서 빠르게", "light", "toss", [5, 8, 12], [60, 640, 400, 1250], 36, F("fist", { level: "over", adv: [8, 3], push: 120 }), { air: true }),
    JH: strike("JH", "공중 부적", "공중에서 부적을 터뜨린다", "heavy", "cast", [9, 6, 14], [60, 860, 150, 1050], 70, F("magic", { level: "over", adv: [10, 4], push: 240 }), { air: true, anim: [[0, "cast", 22], [9, "cast", 32], [29, "cast", 40]] }),
    S: { id: "S", ko: "부적 날리기", tip: "곧게 날아가는 부적", kind: "special", total: 38, hits: [], clip: "toss", shot: { at: 12, kind: "charm", x: 620, y: 1150 } },
    FS: { id: "FS", ko: "벼락 부적", tip: "상대가 선 자리에 잠시 뒤 벼락이 떨어진다", kind: "special", total: 36, hits: [], clip: "raise", shot: { at: 12, kind: "bolt", x: 0, y: 0 }, anim: [[0, "raise", 1], [12, "raise", 11], [26, "raise", 16], [36, "raise", 29]] },
    DS: { id: "DS", ko: "봉인진", tip: "바닥에 함정을 깐다. 밟으면 굳는다", kind: "special", total: 36, hits: [], clip: "lowPunch", low: true, shot: { at: 12, kind: "seal", x: 520, y: 0 } },
    SUP: { id: "SUP", ko: "호랑이 신령", tip: "커다란 호랑이가 무대를 가로지른다", kind: "super", total: 62, hits: [], clip: "cast", inv: [[0, 14, 7]], shot: { at: 10, kind: "tiger", x: 700, y: 0 }, anim: [[0, "cast", 8], [10, "cast", 31], [40, "cast", 60], [62, "cast", 76]] },
    THR: grabMove(760, 105),
  },
};

const deongsil: Fighter = {
  id: "deongsil",
  name: "덩실",
  style: "탈춤",
  line: "춤추듯 피하고 뒤에서 나타난다. 읽기 어려운 변칙형",
  emoji: "🎭",
  color: "#10b981",
  accent: "#d1fae5",
  hp: 1000,
  walk: [33, 29],
  dash: 66,
  jump: 134,
  jumpX: 36,
  size: 0.98,
  idle: "idleMask",
  win: "cossack",
  intro: "cartwheel",
  stat: [3, 4, 3, 2],
  finish: "S",
  moves: {
    L1: strike("L1", "발끝 툭", "가볍게 차 본다", "light", "snapKick", [5, 3, 11], [80, 750, 500, 1050], 28, F("kick", { adv: [4, -2] })),
    L2: strike("L2", "돌려 툭", "약 두 번째", "light", "roundKick", [7, 3, 13], [80, 800, 800, 1450], 34, F("kick", { adv: [4, -2] }), { go: [[0, 7, 18]] }),
    L3: strike("L3", "한삼 뿌리기", "약 세 번째", "light", "slash", [10, 3, 18], [60, 900, 700, 1450], 52, F("fist", { adv: [2, -5], push: 380, stop: 9 }), { go: [[0, 10, 16]] }),
    H: strike("H", "나비 차기", "몸을 뉘어 차는 큰 발", "heavy", "butterfly", [11, 5, 20], [60, 940, 700, 1550], 88, F("kick", { adv: [3, -5], push: 360 }), { go: [[2, 13, 28]], inv: [[4, 12, 2]] }),
    FH: strike("FH", "하늘 차기", "앉아 막으면 맞는다", "heavy", "jumpKick", [21, 4, 18], [100, 780, 350, 1800], 76, F("kick", { level: "over", adv: [5, -4] }), { go: [[4, 20, 16]], anim: [[0, "jumpKick", 10], [15, "jumpKick", 20], [22, "jumpKick", 26], [43, "jumpKick", 33]] }),
    CL: strike("CL", "앉아 차기", "서서 막으면 맞는다", "light", "sweep", [5, 3, 11], [80, 820, 0, 420], 27, F("kick", { level: "low", adv: [3, -2] }), { low: true, anim: [[0, "sweep", 13], [5, "sweep", 20], [19, "sweep", 34]] }),
    CH: strike("CH", "낮은 풍차", "길게 휘둘러 넘어뜨린다", "heavy", "sweep", [10, 6, 22], [60, 930, 0, 380], 72, F("kick", { level: "low", adv: [0, -11], trip: true }), { low: true }),
    JL: strike("JL", "뛰어 톡", "공중에서 빠르게", "light", "flyKick", [5, 9, 12], [40, 600, 250, 900], 38, F("kick", { level: "over", adv: [8, 3], push: 110 }), { air: true, anim: [[0, "flyKick", 4], [5, "flyKick", 10], [26, "flyKick", 11]] }),
    JH: strike("JH", "공중 나비", "앞뒤로 넓게 찬다", "heavy", "butterfly", [8, 9, 12], [-420, 760, 200, 1100], 72, F("kick", { level: "over", adv: [10, 3], push: 160 }), { air: true, anim: [[0, "butterfly", 5], [8, "butterfly", 12], [29, "butterfly", 30]] }),
    S: multi("S", "풍차돌리기", "몸을 낮춰 휘두르는 세 번의 발", "special", "windmill", 51, [
      [12, 4, [40, 830, 200, 1000], 34, F("kick", { adv: [16, 2] })],
      [20, 4, [40, 870, 200, 1200], 34, F("kick", { adv: [16, 2] })],
      [29, 5, [40, 870, 0, 1300], 54, F("kick", { adv: [0, -9], launch: [26, 80], stop: 11 })],
    ], { go: [[4, 32, 35]], inv: [[4, 28, 16]], low: true, anim: [[0, "windmill", 8], [12, "windmill", 21], [20, "windmill", 28], [29, "windmill", 40], [51, "windmill", 55]] }),
    FS: strike("FS", "공중제비", "상대를 넘어가 등 뒤에서 친다", "special", "cartwheel", [22, 6, 15], [-620, 620, 300, 1700], 84, F("kick", { level: "over", adv: [8, 0], push: 200 }), { go: [[3, 28, 76]], pass: [2, 28], inv: [[4, 19, 7]], anim: [[0, "cartwheel", 6], [22, "cartwheel", 44], [28, "cartwheel", 50], [43, "cartwheel", 60]] }),
    DS: { id: "DS", ko: "도깨비 되치기", tip: "이 춤을 추는 동안 때리면 되받아친다", kind: "special", total: 42, hits: [], clip: "sway", parry: { from: 3, to: 22, dmg: 130 }, anim: [[0, "sway", 0], [5, "sway", 9], [22, "sway", 14], [42, "sway", 33]] },
    SUP: multi("SUP", "신명 한마당", "탈이 바뀔 때마다 몰아치는 춤", "super", "spinKick", 112, [
      [9, 4, [40, 1000, 300, 1500], 38, F("kick", { adv: [24, 6] })],
      [20, 4, [-300, 1000, 300, 1500], 34, F("kick", { adv: [24, 6] })],
      [32, 4, [-300, 1000, 200, 1500], 34, F("kick", { adv: [24, 6] })],
      [44, 4, [-300, 1000, 200, 1500], 34, F("kick", { adv: [24, 6] })],
      [56, 4, [-300, 1000, 200, 1500], 34, F("kick", { adv: [24, 6] })],
      [66, 4, [-300, 1000, 200, 1500], 34, F("kick", { adv: [24, 6] })],
      [80, 6, [-300, 1050, 200, 2000], 114, F("kick", { adv: [0, -18], launch: [36, 112], stop: 20 })],
    ], { go: [[1, 9, 120], [12, 78, 22]], inv: [[0, 13, 7]], anim: [[0, "spinKick", 8], [9, "spinKick", 24], [20, "spinKick", 36], [26, "windmill", 12], [32, "windmill", 22], [44, "windmill", 34], [50, "butterfly", 4], [56, "butterfly", 12], [66, "butterfly", 18], [73, "jumpKick", 12], [80, "jumpKick", 20], [92, "jumpKick", 27], [112, "jumpKick", 33]] }),
    THR: grabMove(770, 110),
  },
};

const seorin: Fighter = {
  id: "seorin",
  name: "서린",
  style: "검술",
  line: "나무 칼의 긴 거리로 상대를 묶는다. 붙으면 약하다",
  emoji: "🗡️",
  color: "#64748b",
  accent: "#f1f5f9",
  hp: 950,
  walk: [30, 24],
  dash: 60,
  jump: 126,
  jumpX: 33,
  size: 0.98,
  idle: "idleSword",
  win: "raise",
  intro: "slash",
  stat: [4, 3, 4, 3],
  finish: "S",
  moves: {
    L1: strike("L1", "짧은 찌르기", "가볍게 견제한다", "light", "thrust", [7, 3, 12], [120, 980, 1000, 1350], 28, F("blade", { adv: [3, -3] })),
    L2: strike("L2", "가로 베기", "약 두 번째", "light", "slash", [8, 3, 14], [100, 1000, 850, 1400], 33, F("blade", { adv: [3, -4] }), { go: [[0, 8, 16]] }),
    L3: strike("L3", "올려 긋기", "약 세 번째", "light", "rise", [10, 3, 21], [80, 1020, 500, 1700], 48, F("blade", { adv: [1, -7], push: 420, stop: 9 }), { go: [[0, 11, 16]] }),
    H: strike("H", "깊은 찌르기", "모든 기본 기술 가운데 가장 멀리 닿는다", "heavy", "thrust", [15, 3, 25], [200, 1360, 950, 1350], 80, F("blade", { adv: [0, -11], push: 440 }), { go: [[4, 14, 26]] }),
    FH: strike("FH", "머리 치기", "앉아 막으면 맞는다", "heavy", "chop", [23, 3, 21], [100, 1160, 350, 1750], 84, F("blade", { level: "over", adv: [4, -6] }), { go: [[4, 22, 14]] }),
    CL: strike("CL", "앉아 찌르기", "서서 막으면 맞는다", "light", "lowThrust", [8, 3, 13], [120, 960, 300, 800], 26, F("blade", { level: "low", adv: [2, -3] }), { low: true }),
    CH: strike("CH", "발목 베기", "다리를 베어 넘어뜨린다", "heavy", "rise", [13, 4, 25], [100, 1200, 0, 420], 74, F("blade", { level: "low", adv: [0, -13], trip: true }), { low: true, anim: [[0, "rise", 6], [13, "rise", 24], [20, "rise", 30], [42, "rise", 40]] }),
    JL: strike("JL", "뛰어 찌르기", "공중에서 빠르게", "light", "thrust", [6, 7, 13], [80, 900, 300, 1100], 39, F("blade", { level: "over", adv: [8, 2], push: 120 }), { air: true }),
    JH: strike("JH", "뛰어 내려 베기", "공중에서 크게", "heavy", "chop", [9, 5, 15], [40, 1020, 0, 1300], 76, F("blade", { level: "over", adv: [10, 4], push: 200 }), { air: true }),
    S: { id: "S", ko: "달빛 검기", tip: "느리게 날아가다 사라지는 초승달", kind: "special", total: 45, hits: [], clip: "slash", shot: { at: 15, kind: "moon", x: 700, y: 1000 } },
    FS: strike("FS", "스쳐 베기", "상대를 스치고 지나가며 벤다", "special", "slash", [17, 6, 27], [-300, 860, 600, 1450], 82, F("blade", { adv: [1, -16], push: 60, stop: 13 }), { go: [[11, 24, 150]], pass: [10, 25], anim: [[0, "slash", 4], [11, "slash", 14], [17, "slash", 30], [25, "slash", 40], [50, "slash", 52]] }),
    DS: strike("DS", "솟구쳐 베기", "뛰어드는 상대를 벤다", "special", "rise", [6, 6, 31], [20, 960, 500, 2150], 100, F("blade", { adv: [0, -25], launch: [16, 116] }), { hop: [6, 68], go: [[2, 12, 20]], inv: [[0, 7, 9]] }),
    SUP: multi("SUP", "월광 일섬", "숨을 멈춘 한 번의 베기", "super", "slash", 78, [
      [14, 7, [-500, 1500, 200, 1700], 150, F("blade", { adv: [44, -14], stop: 12, push: 0 })],
      [40, 3, [-6000, 6000, 0, 2600], 190, F("blade", { adv: [0, -14], launch: [40, 96], stop: 24 })],
    ], { go: [[12, 20, 360]], pass: [10, 22], inv: [[0, 22, 7]], anim: [[0, "slash", 2], [12, "slash", 14], [16, "slash", 32], [40, "slash", 44], [78, "slash", 52]] }),
    THR: grabMove(760, 105),
  },
};

export const FIGHTERS: readonly Fighter[] = [hangyeol, maru, beongae, ara, deongsil, seorin];
export const fighterAt = (i: number): Fighter => FIGHTERS[((i % FIGHTERS.length) + FIGHTERS.length) % FIGHTERS.length];

/* ── 날아가는 것 ────────────────────────────────────────────────────── */

export interface ShotInfo {
  ko: string;
  speed: number;
  life: number;
  /** 가운데에서 앞뒤 반 · 위아래 (mm) */
  half: number;
  y0: number;
  y1: number;
  hits: number;
  gap: number;
  /** 나타나고 이만큼 뒤부터 맞는다 */
  arm: number;
  hit: Omit<Hit, "at" | "len" | "box">;
  /** 막아도 조금 닳는다 · 다른 장풍과 부딪혀 사라지나 */
  clash: number;
}

const shotHit = (dmg: number, o: Partial<Hit>): Omit<Hit, "at" | "len" | "box"> => ({ dmg, level: "mid", adv: [0, 0], push: 260, stop: 8, fx: "magic", ...o });

/** adv = [굳는 시간, 막고 굳는 시간] — 날아가는 것은 던진 사람의 회복과 상관없이 정한다 */
export const SHOTS: Record<ShotKind, ShotInfo> = {
  wind: { ko: "바람 칼날", speed: 50, life: 150, half: 190, y0: 650, y1: 1350, hits: 1, gap: 0, arm: 0, clash: 1, hit: shotHit(64, { adv: [24, 17], fx: "kick" }) },
  charm: { ko: "부적", speed: 60, life: 150, half: 170, y0: 850, y1: 1350, hits: 1, gap: 0, arm: 0, clash: 1, hit: shotHit(66, { adv: [24, 17] }) },
  bolt: { ko: "벼락", speed: 0, life: 42, half: 280, y0: 0, y1: 2600, hits: 1, gap: 0, arm: 28, clash: 0, hit: shotHit(96, { adv: [0, 20], launch: [10, 84], push: 160, stop: 10 }) },
  seal: { ko: "봉인진", speed: 0, life: 330, half: 300, y0: 0, y1: 260, hits: 1, gap: 0, arm: 14, clash: 0, hit: shotHit(40, { adv: [46, 18], push: 0, stop: 10 }) },
  tiger: { ko: "호랑이 신령", speed: 78, life: 110, half: 620, y0: 0, y1: 1700, hits: 5, gap: 7, arm: 0, clash: 9, hit: shotHit(62, { adv: [26, 18], push: 180, stop: 6 }) },
  moon: { ko: "초승달", speed: 36, life: 44, half: 240, y0: 600, y1: 1500, hits: 1, gap: 0, arm: 0, clash: 1, hit: shotHit(62, { adv: [24, 17], fx: "blade" }) },
};

/** 콤보가 길어질수록 줄어드는 피해 (%) */
export const COMBO_SCALE = [100, 100, 90, 78, 66, 56, 47, 40, 34, 29, 25] as const;
export const scaleAt = (combo: number, sup: boolean) => Math.max(sup ? 45 : 20, COMBO_SCALE[Math.min(COMBO_SCALE.length - 1, Math.max(0, combo - 1))]);

export const slotIndex = (s: Slot) => SLOTS.indexOf(s);

/** 자동 동작 구간: [프레임, 동작, 표본] 목록 */
export function animKeys(mv: Move, clipHit: number, clipN: number): [number, ClipName, number][] {
  if (mv.anim) return mv.anim;
  const h = mv.hits[0] ?? null;
  const s = h ? h.at : (mv.shot?.at ?? mv.grab?.at ?? 8);
  const a = h ? h.len : 3;
  const from = Math.max(0, clipHit - Math.max(5, Math.round(s * 1.4)));
  const end = Math.min(clipN - 1, clipHit + Math.round((mv.total - s) * 1.05));
  return [
    [0, mv.clip, from],
    [s, mv.clip, clipHit],
    [s + a, mv.clip, Math.min(end, clipHit + Math.max(1, Math.round(a * 0.5)))],
    [mv.total, mv.clip, end],
  ];
}

/* ── 무대 (모양만 다르고 규칙은 같다) ───────────────────────────────── */

export const STAGES = [
  { id: "market", ko: "야시장 골목", emoji: "🏮" },
  { id: "roof", ko: "네온 옥상", emoji: "🌃" },
  { id: "palace", ko: "달빛 궁궐", emoji: "🌕" },
  { id: "snow", ko: "눈 내리는 산사", emoji: "❄️" },
] as const;
export type StageId = (typeof STAGES)[number]["id"];
