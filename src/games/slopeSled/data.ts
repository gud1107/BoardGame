/**
 * 비탈길 썰매 — 규칙 수치와 공용 타입 (룰북: boardGameRule/비탈길썰매/비탈길썰매.md).
 *
 * 단위: 거리 u(= 화면의 1m), 속도 u/s, 시간 ms(판이 시작된 뒤 지난 시각).
 * 자리는 (s, x)로 센다: s = 코스를 따라 내려온 거리, x = 코스 한가운데에서 옆으로 벗어난 거리(오른쪽이 +).
 * 수치는 `balance.sim.test.ts` 셀프플레이로 맞췄다.
 */

export const GAME_ID = "slope-sled";
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;

/** race = 산장까지 경주 · last = 마지막까지 버티기 · endless = 혼자 끝없는 비탈 */
export type Mode = "race" | "last" | "endless";
export const isSolo = (m: Mode) => m === "endless";

export interface GameOptions {
  mode: Mode;
  rounds: 1 | 2 | 3;
  /** ⛄ 눈덩이 복수: 눈에 묻힌 사람이 눈덩이를 굴린다 */
  revenge: boolean;
}
export const DEFAULT_OPTIONS: GameOptions = { mode: "race", rounds: 2, revenge: true };

export function sanitizeOptions(o: Partial<GameOptions> | null | undefined): GameOptions {
  const mode: Mode = o?.mode === "last" || o?.mode === "endless" ? o.mode : "race";
  const rounds = mode === "endless" ? 1 : o?.rounds === 1 || o?.rounds === 3 ? o.rounds : 2;
  return { mode, rounds, revenge: o?.revenge !== false };
}

export const MODE_INFO: Record<Mode, { emoji: string; name: string; desc: string }> = {
  race: { emoji: "🏠", name: "산장까지 경주", desc: "먼저 산장에 닿는 사람이 1등. 눈사태에 묻히면 거기까지" },
  last: { emoji: "🌨️", name: "마지막 썰매", desc: "끝이 없는 비탈. 점점 빨라지는 눈사태에서 마지막까지 남기" },
  endless: { emoji: "♾️", name: "끝없는 비탈", desc: "혼자서 몇 m까지 달아나나" },
};

/* ── 탈것 ───────────────────────────────────────────────────────────── */

export type Ride = "wood" | "sack" | "basin";
export const RIDES: Ride[] = ["wood", "sack", "basin"];
export const isRide = (v: unknown): v is Ride => RIDES.includes(v as Ride);
export const RIDE_INFO: Record<Ride, { emoji: string; name: string; desc: string; vmax: number; accel: number; turn: number; push: number; pushed: number }> = {
  wood: { emoji: "🛷", name: "나무 썰매", desc: "핸들이 가장 잘 들어요", vmax: 0.18, accel: 1.03, turn: 1.12, push: 1, pushed: 1 },
  sack: { emoji: "🛍️", name: "비료 포대", desc: "가장 빠르지만 가벼워서 멀리 밀려나요", vmax: 0.38, accel: 1.05, turn: 0.96, push: 0.9, pushed: 1.35 },
  basin: { emoji: "🔴", name: "빨간 대야", desc: "묵직해서 세게 밀치고 잘 안 밀려요", vmax: 0.02, accel: 0.92, turn: 0.96, push: 1.25, pushed: 0.72 },
};

/* ── 자리 표시: 색 + 모양 (색각 이상이어도 구분) ─────────────────────── */

export const SEAT_COLORS = ["#ef4444", "#3b82f6", "#f59e0b", "#10b981", "#a855f7", "#ec4899", "#06b6d4", "#84cc16"] as const;
export const SEAT_SYMBOLS = ["●", "▲", "■", "◆", "★", "♥", "✚", "⬟"] as const;
export const SEAT_COLOR_NAMES = ["빨강", "파랑", "주황", "초록", "보라", "분홍", "하늘", "연두"] as const;

/* ── 시간 ───────────────────────────────────────────────────────────── */

export const STEP_MS = 1000 / 60;
export const COUNTDOWN_MS = 4200;
export const SETTLE_MS = 1700;
export const ROUND_END_MS = 5500;
/** 소식이 이만큼 끊기면 방장이 그 썰매를 대신 몬다 */
export const SILENT_MS = 1300;
/** 등수 점수 */
export const RANK_POINTS = [10, 7, 5, 4, 3, 2, 1, 1] as const;

/* ── 코스 ───────────────────────────────────────────────────────────── */

export const CHUNK = 40;
/** 산장까지의 거리 */
export const RACE_LEN = 1400;

/* ── 썰매 ───────────────────────────────────────────────────────────── */

export const V_BASE = 21;
/** 비탈이 가파르면 빨라진다 (기준 경사 0.32에서 벗어난 만큼) */
export const V_GRADE = 16;
/** 최고 속도로 다가가는 빠르기 /s */
export const ACCEL = 0.85;
/** 최고 속도보다 빠를 때 식는 빠르기 /s */
export const COOL = 1.3;
/** 💨 웅크리기: 빨라지지만 핸들이 둔하다 */
export const TUCK_V = 3;
export const TUCK_TURN = 0.6;
/** 핸들 최대 옆 속도 · 눈 위에서 붙는 빠르기 · 얼음 · 공중 */
export const LAT = 11.5;
export const GRIP = 6.5;
export const ICE_GRIP = 1.5;
export const AIR_GRIP = 1;
export const ICE_V = 2.5;
/** 핸들을 꺾는 동안 잃는 최고 속도 */
export const STEER_COST = 1.4;
/** 굽잇길에서 바깥으로 쏠리는 정도 */
export const CURVE_PULL = 0.55;
/** 다져진 길 밖 푹신한 눈: 최고 속도 배수, 폭 */
export const POWDER = 0.62;
export const BANK = 3.2;

export const BOOST_V = 7;
export const SNACK_BOOST_MS = 420;
export const TRICK_BOOST_MS = 950;
export const NEAR_BOOST_MS = 260;

export const GRAV = 18;
/** 🌀 공중 회전 한 바퀴 */
export const TRICK_MS = 640;
/** 넘어져 구르는 시간 · 그 뒤 안 부딪히는 시간 */
export const CRASH_MS = 950;
export const SAFE_MS = 1300;
export const CRASH_V = 4;
/** 빙하 틈에 빠졌다 기어 나오는 시간 */
export const FALL_MS = 1500;
export const FALL_OUT_V = 9;
/** 나무 옆을 이만큼 가까이 스치면 💨 아슬 */
export const NEAR_GAP = 0.75;
export const SLED_R = 0.55;

/* ── 밀치기 ─────────────────────────────────────────────────────────── */

export const SHOVE_CD_MS = 1400;
export const SHOVE_MISS_CD_MS = 800;
export const SHOVE_DS = 2.9;
export const SHOVE_DX = 3.3;
export const SHOVE_POWER = 10.5;
/** 공중에서 맞으면 */
export const SHOVE_AIR_MULT = 1.25;
export const WOBBLE_MS = 420;
export const WOBBLE_AIR_MS = 800;
/** 한 번 밀린 뒤 다시 안 밀리는 시간 */
export const SHOVE_IMMUNE_MS = 2200;
/** 밀린 뒤 이 안에 넘어지거나 빠지면 민 사람 덕 */
export const CREDIT_MS = 3000;

/* ── 바람막이 · 뒤처짐 바람 ─────────────────────────────────────────── */

export const DRAFT_DS = 9;
export const DRAFT_DX = 1.5;
export const DRAFT_V = 1.6;
export const CATCHUP_FREE = 18;
export const CATCHUP_RANGE = 60;
export const CATCHUP_V = 2;

/* ── 눈사태 ─────────────────────────────────────────────────────────── */

export const AVA_START = -34;
/** 맨 뒤 썰매보다 이만큼 넘게 처지면 따라붙는다 */
export const AVA_LEASH: Record<Mode, number> = { race: 58, last: 44, endless: 48 };

/** t초일 때 눈사태의 빠르기 (따라붙기·봐주기 전) */
export function avalancheSpeed(mode: Mode, t: number): number {
  const wake = Math.min(1, 0.45 + t * 0.16);
  if (mode === "race") return wake * (19.4 + 3.8 * Math.min(1, t / 40));
  if (mode === "last") return wake * (19.5 + t * 0.15);
  return wake * (18.6 + 4.4 * (1 - Math.exp(-t / 45)) + t * 0.032);
}

/* ── ⛄ 눈덩이 복수 ─────────────────────────────────────────────────── */

export const BALL_CD_MS = 5500;
export const BALL_WARN_MS = 700;
export const BALL_V = 41;
export const BALL_LIFE_MS = 4200;
export const BALL_R = 1.7;

/** 이 기기 최고 기록 저장 이름 */
export const BEST_KEY = `${GAME_ID}:best-endless`;
export const RIDE_KEY = `${GAME_ID}:ride`;
