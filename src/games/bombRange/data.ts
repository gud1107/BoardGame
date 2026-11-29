/**
 * 시한폭탄 사격장 — 규칙 수치와 공용 타입 (룰북: boardGameRule/시한폭탄사격장/시한폭탄사격장.md).
 *
 * 좌표: 가로 사격장 640×480 (x→오른쪽, y→아래), 속도 px/s, 시간 ms(시뮬 시각).
 * 수치는 `balance.sim.test.ts` 셀프플레이로 맞췄다(레벨·인원별 성공률, 판 길이).
 */

export const GAME_ID = "bomb-range";
export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 4;

export const W = 640;
export const H = 480;
/** 바닥(카운터) 위쪽 — 폭탄은 여기 아래로 내려가지 않는다 */
export const FLOOR = H - 56;
export const STEP_MS = 1000 / 60;

export type Difficulty = "easy" | "normal" | "hard";

export interface GameOptions {
  /** 스테이지 수: 1 = 부두 창고만 (짧은 판) · 3 = 전체 */
  stages: 1 | 3;
  difficulty: Difficulty;
}

export const DEFAULT_OPTIONS: GameOptions = { stages: 3, difficulty: "normal" };

export function sanitizeOptions(o: Partial<GameOptions> | null | undefined): GameOptions {
  const stages = o?.stages === 1 ? 1 : 3;
  const difficulty: Difficulty = o?.difficulty === "easy" || o?.difficulty === "hard" ? o.difficulty : "normal";
  return { stages, difficulty };
}

export const DIFF: Record<Difficulty, { label: string; lives: number; fuse: number; density: number }> = {
  easy: { label: "견습", lives: 5, fuse: 1.25, density: 0.8 },
  normal: { label: "요원", lives: 3, fuse: 1, density: 1 },
  hard: { label: "베테랑", lives: 2, fuse: 0.85, density: 1.15 },
};

/** 인원수 보정: 나오는 표적 수 × (0.6 + 0.4 × 인원) — 혼자 1배, 4명 2.2배 */
export const crowdScale = (players: number) => 0.6 + 0.4 * players;

/* ── 사격 ───────────────────────────────────────────────────────────── */

export const MAG = 6;
export const RELOAD_MS = 1000;
export const FIRE_GAP_MS = 110;
/** 손가락(터치)은 판정 반지름을 이만큼 넓혀 준다 */
export const TOUCH_SLOP = 10;
/** 방장이 받아 주는 위치 오차 (손님 화면과 방장 시각 차이) */
export const HIT_TOLERANCE = 26;
/** 손님이 보낸 발사 시각을 이만큼 과거까지 되감아 판정 */
export const REWIND_MS = 400;

/** 시간이 0이 된 폭탄이 터지기 전 깜빡이는 틈 — "막판 해체" 여유 */
export const CRITICAL_MS = 250;
/** 쌍둥이 폭탄: 한쪽을 맞힌 뒤 이 안에 다른 쪽을 맞혀야 해체 */
export const TWIN_WINDOW_MS = 900;
/** ⏱️ 시계: 모든 폭탄 시간이 멈춘다 */
export const FREEZE_MS = 3000;
/** 💥 폭발탄: 다음 n발이 주변 폭탄까지 (풍선 친구는 안 다침) */
export const BLAST_SHOTS = 4;
export const BLAST_R = 70;
/** 아슬아슬 해체 (남은 시간이 이보다 적을 때) */
export const CLUTCH_MS = 1000;

/* ── 표적 ───────────────────────────────────────────────────────────── */

export type TargetKind = "bomb" | "armor" | "cluster" | "mini" | "twin" | "civ" | "clock" | "med" | "blast" | "wire";
/** 시간이 다 되면 터지는 종류 */
export const EXPLOSIVE: Record<TargetKind, boolean> = { bomb: true, armor: true, cluster: true, mini: true, twin: true, civ: false, clock: false, med: false, blast: false, wire: false };

export interface TargetDef {
  name: string;
  r: number;
  hp: number;
  /** 시간 (기본 폭탄 대비 배율 · 0 = 시간 없음) */
  fuseK: number;
  /** 해체 점수 */
  score: number;
  desc: string;
}

export const TARGETS: Record<TargetKind, TargetDef> = {
  bomb: { name: "시한폭탄", r: 25, hp: 1, fuseK: 1, score: 100, desc: "한 발이면 해체. 시간이 0이 되면 쾅 — 목숨 1개." },
  armor: { name: "장갑 폭탄", r: 31, hp: 3, fuseK: 1.45, score: 200, desc: "세 발을 맞혀야 해체 (한 발마다 +30)." },
  cluster: { name: "분열 폭탄", r: 27, hp: 1, fuseK: 1.1, score: 120, desc: "맞히면 꼬마 폭탄 2개로 쪼개져 튀어요 (3.6초)." },
  mini: { name: "꼬마 폭탄", r: 17, hp: 1, fuseK: 0, score: 60, desc: "분열 폭탄에서 나온 작은 폭탄." },
  twin: { name: "쌍둥이 폭탄", r: 23, hp: 1, fuseK: 1.3, score: 150, desc: "사슬로 이어진 두 개 — 0.9초 안에 둘 다 맞혀야 해체. 늦으면 다시 잠겨요." },
  civ: { name: "풍선 친구", r: 25, hp: 1, fuseK: 0, score: -300, desc: "쏘지 마세요! 맞히면 목숨 1개 · −300점." },
  clock: { name: "멈춤 시계", r: 20, hp: 1, fuseK: 0, score: 50, desc: "모든 폭탄 시간이 3초 멈춰요." },
  med: { name: "구급 상자", r: 20, hp: 1, fuseK: 0, score: 50, desc: "목숨 +1 (처음 목숨까지)." },
  blast: { name: "폭발탄 상자", r: 20, hp: 1, fuseK: 0, score: 50, desc: "다음 4발이 둘레 폭탄까지 해체 (풍선 친구는 안전)." },
  wire: { name: "전선", r: 19, hp: 1, fuseK: 0, score: 150, desc: "보스 폭탄의 전선 — 위에 보이는 순서대로 끊어요." },
};

export const MINI_FUSE_MS = 3600;

/* ── 스테이지 ───────────────────────────────────────────────────────── */

export type WaveMix = Partial<Record<"bomb" | "armor" | "cluster" | "twin" | "civ" | "clock" | "med" | "blast", number>>;

export interface StageDef {
  id: "dock" | "market" | "tower";
  name: string;
  sub: string;
  /** 기본 폭탄 시간 ms */
  fuse: number;
  /** 웨이브마다 (길이 ms, 나오는 간격 ms, 섞임) */
  waves: { ms: number; gap: number; mix: WaveMix }[];
  boss: { name: string; wires: number; fuse: number; spin: number; shuffleMs: number; gap: number; mix: WaveMix };
}

export const STAGES: StageDef[] = [
  {
    id: "dock",
    name: "부두 창고",
    sub: "STAGE 1 · HARBOR DOCK",
    fuse: 7000,
    waves: [
      { ms: 17000, gap: 1500, mix: { bomb: 10, civ: 3 } },
      { ms: 19000, gap: 1350, mix: { bomb: 8, armor: 2.5, civ: 3.5, clock: 0.6 } },
      { ms: 21000, gap: 1250, mix: { bomb: 7, armor: 3, civ: 4, clock: 0.6, blast: 0.7, med: 0.35 } },
    ],
    boss: { name: "크레인 대폭탄", wires: 3, fuse: 26000, spin: 0, shuffleMs: 0, gap: 2600, mix: { bomb: 6, civ: 3 } },
  },
  {
    id: "market",
    name: "야시장",
    sub: "STAGE 2 · NIGHT MARKET",
    fuse: 6200,
    waves: [
      { ms: 18000, gap: 1300, mix: { bomb: 7, cluster: 3, civ: 4, clock: 0.6 } },
      { ms: 20000, gap: 1250, mix: { bomb: 6, twin: 2.5, armor: 1.5, civ: 4, blast: 0.6, med: 0.3 } },
      { ms: 22000, gap: 1150, mix: { bomb: 5, cluster: 2.5, twin: 2.5, armor: 2, civ: 5, clock: 0.6, blast: 0.6, med: 0.35 } },
    ],
    boss: { name: "회전목마 대폭탄", wires: 4, fuse: 28000, spin: 0.55, shuffleMs: 0, gap: 2400, mix: { bomb: 5, cluster: 2, civ: 4 } },
  },
  {
    id: "tower",
    name: "시계탑",
    sub: "STAGE 3 · CLOCK TOWER",
    fuse: 5500,
    waves: [
      { ms: 19000, gap: 1150, mix: { bomb: 6, armor: 2, twin: 2, civ: 6, clock: 0.6 } },
      { ms: 21000, gap: 1100, mix: { bomb: 5, cluster: 3, twin: 2.5, armor: 2, civ: 6, blast: 0.7, med: 0.35 } },
      { ms: 23000, gap: 1000, mix: { bomb: 5, armor: 3, cluster: 3, twin: 3, civ: 7, clock: 0.7, blast: 0.7, med: 0.4 } },
    ],
    boss: { name: "시계탑 대폭탄", wires: 5, fuse: 30000, spin: 0.9, shuffleMs: 7000, gap: 2100, mix: { bomb: 5, armor: 1.5, twin: 1.5, civ: 6 } },
  },
];

export const INTRO_MS = 2600;
export const WAVE_BREAK_MS = 1400;
export const STAGE_CLEAR_MS = 3600;
export const BOSS_WARN_MS = 2200;
/** 보스 폭탄이 터지면 목숨 −2 → 전선을 새 순서로 다시 감는다 */
export const BOSS_BOOM_LIVES = 2;
/** 잘못된 전선 → 보스 시간 −4초 */
export const WRONG_WIRE_MS = 4000;

/* ── 전선 · 좌석 표시 (색 + 모양: 색각 이상 대응) ───────────────────── */

export const WIRE_LOOKS: { color: string; shape: "tri" | "circle" | "square" | "diamond" | "star"; label: string }[] = [
  { color: "#ff5a4f", shape: "tri", label: "▲ 빨강" },
  { color: "#3fa7ff", shape: "circle", label: "● 파랑" },
  { color: "#ffd23f", shape: "square", label: "■ 노랑" },
  { color: "#55d98a", shape: "diamond", label: "◆ 초록" },
  { color: "#c08cff", shape: "star", label: "★ 보라" },
];

export const SEAT_COLORS = ["#ff7a59", "#4db8ff", "#ffd23f", "#8be37a"];
export const SEAT_SHAPES = ["circle", "tri", "square", "diamond"] as const;
export const SEAT_SYMBOLS = ["●", "▲", "■", "◆"];

/* ── 점수 ───────────────────────────────────────────────────────────── */

export const SCORE = {
  armorHit: 30,
  clutch: 50,
  twinBonus: 100,
  wireWrong: -100,
  bossTeam: 800,
  bossLastCut: 400,
  stageClear: 500,
  perLife: 300,
};

/** 연속 명중 배율: 5발마다 +0.1, 최대 ×2.0 */
export const comboMult = (combo: number) => 1 + Math.min(10, Math.floor(combo / 5)) * 0.1;
