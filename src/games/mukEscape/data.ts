/**
 * 묵사발은 싫어! — 규칙 수치와 공용 타입 (룰북: boardGameRule/묵사발은싫어/묵사발은싫어.md).
 *
 * 도마 위의 도토리묵이 저절로 앞으로 나아가고, 나는 좌우로만 움직여 묵집 할머니의 칼질을 피한다.
 * 베이면 칼선 그대로 잘려 나가고 큰 쪽이 남는다. 10%도 안 남으면 묵사발.
 * 단위: 거리는 도마 단위(도마 폭 6), 시간 ms. 수치는 `balance.sim.test.ts` 셀프플레이로 맞췄다.
 *
 * 좌표: 묵이 있는 자리가 z = 0 (묵이 나아가는 대신 도마가 흐른다). x = 오른쪽 +, z = 화면 앞쪽 +.
 */

export const GAME_ID = "muk-escape";
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

/** solo = 혼자 완주(남은 %) · endless = 혼자 끝없는 도마(버틴 초) · race = 다 함께 같은 칼질 · chef = 돌아가며 주방장 */
export type Mode = "solo" | "endless" | "race" | "chef";
export type Heat = "mild" | "spicy" | "fire";

export interface GameOptions {
  mode: Mode;
  heat: Heat;
  /** race: 판 수 · chef: 바퀴 수(3은 2로 친다) */
  rounds: 1 | 2 | 3;
  /** race에서 묵사발이 된 사람이 칼을 한 번씩 놓나 */
  revenge: boolean;
}

export const DEFAULT_OPTIONS: GameOptions = { mode: "race", heat: "spicy", rounds: 2, revenge: true };

export const HEATS: Heat[] = ["mild", "spicy", "fire"];
/** gap = 칼질 간격 배수, warn = 예고 시간 배수, extra = 빈틈을 메우는 칼을 덧붙일 확률 */
export const HEAT_INFO: Record<Heat, { emoji: string; name: string; desc: string; gap: number; warn: number; extra: number }> = {
  mild: { emoji: "🌱", name: "순한맛", desc: "칼이 느긋하고 예고가 길어요", gap: 1.3, warn: 1.3, extra: 0 },
  spicy: { emoji: "🌶️", name: "매운맛", desc: "기본 빠르기", gap: 1, warn: 1, extra: 0.55 },
  fire: { emoji: "🔥", name: "불맛", desc: "칼이 쉴 새 없고 예고가 짧아요", gap: 0.84, warn: 0.86, extra: 1 },
};

export function sanitizeOptions(o: Partial<GameOptions> | null | undefined): GameOptions {
  const mode: Mode = o?.mode === "solo" || o?.mode === "endless" || o?.mode === "chef" ? o.mode : "race";
  const heat: Heat = o?.heat && HEATS.includes(o.heat) ? o.heat : "spicy";
  const rounds = o?.rounds === 1 || o?.rounds === 3 ? o.rounds : 2;
  return { mode, heat, rounds, revenge: mode === "race" && o?.revenge !== false };
}

export const isSolo = (m: Mode) => m === "solo" || m === "endless";
export const bestKey = (o: Pick<GameOptions, "mode" | "heat">) => `${GAME_ID}:best:${o.mode}:${o.heat}`;

/* ── 자리 표시: 색 + 모양(색각 이상이어도 모양으로 구분) ───────────────── */

export const SEAT_COLORS = ["#f97316", "#3b82f6", "#eab308", "#10b981", "#a855f7", "#ec4899"] as const;
export const SEAT_SYMBOLS = ["●", "▲", "■", "◆", "★", "♥"] as const;
export const SEAT_COLOR_NAMES = ["주황", "파랑", "노랑", "초록", "보라", "분홍"] as const;

/* ── 도마와 묵 ───────────────────────────────────────────────────────── */

/** 도마 가운데→옆 끝 */
export const BOARD_HALF = 3;
export const MUK_W = 1.3;
export const MUK_D = 1.3;
export const MUK_H = 1.05;
export const BASE_AREA = MUK_W * MUK_D;
/** 이만큼도 안 남으면 묵사발 (%) */
export const DEAD_PCT = 10;
export const MAX_SPEED = 4.8;
export const ACCEL = 44;
/** 칼날 두께의 절반 */
export const BLADE_H = 0.05;
/** 이만큼 파고들기 전에는 안 베인 걸로 친다 (너그러운 판정) */
export const GRAZE = 0.05;
/** 이 거리 안으로 칼이 지나가면 💨 아슬! */
export const CLOSE_GAP = 0.2;
/** 도토리 하나에 자라는 양 (%p) */
export const ACORN_GAIN = 4;
export const ACORN_REACH = 0.22;
/** 도토리가 화면에 보이기 시작하는 때 (지나가기 전 ms) */
export const ACORN_SHOW_MS = 2200;

/* ── 시간 ───────────────────────────────────────────────────────────── */

export const STEP_MS = 1000 / 60;
export const RUN_MS = 60_000;
export const ENDLESS_MS = 300_000;
export const CHEF_RUN_MS = 40_000;
export const COUNTDOWN_MS = 3600;
/** 칼질이 끝난 뒤 늦게 오는 손님 소식을 기다리는 시간 */
export const SETTLE_MS = 1300;
export const ROUND_END_MS = 5000;
/** 이만큼 소식이 없으면 방장이 그 묵을 대신 판정한다 */
export const SILENT_MS = 1600;
/** 도마 길이 — 화면에는 "할머니까지 N뼘"으로 보인다 */
export const BOARD_SPANS = 12;

/* ── 칼질 ───────────────────────────────────────────────────────────── */

export type CutKind = "slice" | "bias" | "grid" | "cross" | "mince" | "hand";

/** 칼 하나. (x, z)를 지나는 길이 2·half의 선, a = 도마 세로축에서 기운 각(라디안) */
export interface Cut {
  id: number;
  /** 내려치는 때 (판 시작부터 ms) */
  t: number;
  /** 예고가 보이는 시간 (ms) */
  warn: number;
  x: number;
  z: number;
  a: number;
  half: number;
  kind: CutKind;
  /** 헛칼 — 내려오기 직전에 사라진다 */
  fake?: boolean;
  /** 김 서린 칼 — 처음엔 흐린 띠로만 보인다 */
  veil?: boolean;
  /** 사람이 놓은 칼이면 그 자리 */
  by?: number;
}

export interface Acorn {
  id: number;
  t: number;
  x: number;
}

/** 헛칼이 들통나는 때 · 김이 걷히는 때 (내려치기 전 ms) */
export const FAKE_REVEAL_MS = 380;
export const VEIL_CLEAR_MS = 460;
/** 선이 기울 수 있는 한도 — 더 누우면 좌우로 피할 수 없다 */
export const MAX_ANGLE = 1.02;

export interface SectionInfo {
  emoji: string;
  name: string;
  tip: string;
  gap: number;
  warn: number;
}
/** 여섯 토막 (완주는 10초씩 차례로, 끝없는 도마는 한 바퀴 뒤부터 섞어서) */
export const SECTIONS: SectionInfo[] = [
  { emoji: "🔪", name: "썰기", tip: "칼이 하나씩 — 빨간 선에서 비켜나기", gap: 1100, warn: 820 },
  { emoji: "📐", name: "어슷썰기", tip: "비스듬한 칼 — 선이 닿지 않는 쪽으로", gap: 960, warn: 780 },
  { emoji: "🧊", name: "깍둑썰기", tip: "여러 줄이 한꺼번에 — 칸 사이로 쏙", gap: 980, warn: 800 },
  { emoji: "♨️", name: "김 서림", tip: "흐린 띠가 먼저 — 선은 늦게 또렷해져요", gap: 900, warn: 860 },
  { emoji: "🎭", name: "헛칼", tip: "가짜 칼이 섞여요 — 직전에 사라지면 가짜", gap: 860, warn: 780 },
  { emoji: "💥", name: "난도질", tip: "마지막 고비 — 크게 말고 조금씩 움직이기", gap: 620, warn: 720 },
];
export const SECTION_MS = 10_000;

/* ── 주방장(사람) 칼 ────────────────────────────────────────────────── */

export const HAND_WARN_MS = 640;
export const HAND_BIAS_WARN_MS = 700;
export const HAND_GRID_WARN_MS = 840;
export const HAND_MIN_GAP_MS = 260;
export const CHARGE_MAX = 3;
export const CHARGE_MS = 720;
export const GRID_CD_MS = 7000;
export const GRID_SPACING = 1.7;
/** 헛칼은 기운을 절반만 쓴다 */
export const FAKE_COST = 0.5;
/** 묵사발이 된 사람이 칼을 놓는 간격 */
export const REVENGE_CD_MS = 5000;
export const REVENGE_WARN_MS = 950;
