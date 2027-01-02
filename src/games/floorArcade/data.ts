/**
 * 바닥 오락실 — 규칙 수치와 공용 타입 (룰북: boardGameRule/바닥오락실/바닥오락실.md).
 *
 * 단위: 거리 m, 속도 m/s, 시간 ms(시뮬 시각). 수치는 `balance.sim.test.ts` 셀프플레이로 맞췄다.
 * 좌표: 무대는 x ∈ [−hw, hw], z ∈ [−hd, hd], 칸 위가 y = 0.
 */

export const GAME_ID = "floor-arcade";
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;

/* ── 모드 ───────────────────────────────────────────────────────────── */

export type ModeId = "drop" | "holes" | "gap" | "color" | "mole" | "path" | "freeze" | "ball";
export const MODES: readonly ModeId[] = ["drop", "holes", "gap", "color", "mole", "path", "freeze", "ball"];

export const MODE_INFO: Record<ModeId, { emoji: string; name: string; rule: string; tip: string }> = {
  drop: { emoji: "🕳️", name: "바닥 낙하", rule: "💎를 줍다가 3·2·1이 끝나기 전에 초록 칸으로!", tip: "초록 칸에서 버텨야 든 💎가 내 점수가 돼요" },
  holes: { emoji: "🌀", name: "움직이는 구멍", rule: "돌아다니는 구멍을 피해 💎를 주워요", tip: "붉어지는 칸이 곧 사라질 칸이에요" },
  gap: { emoji: "🪢", name: "지나가는 틈", rule: "틈이 밀려오면 뛰어넘어요! 사이사이 💎 줍기", tip: "틈을 마주 보고 달리며 뛰면 더 쉬워요" },
  color: { emoji: "🎨", name: "내 색 밟기", rule: "내 색 · 내 무늬 칸만 골라 밟아요. 💣는 피하기!", tip: "내 칸을 가장 먼저 다 밟으면 +2" },
  mole: { emoji: "🔨", name: "두더지 잡기", rule: "불이 켜진 칸을 남보다 먼저 밟아요. ⭐는 3점!", tip: "💣 가짜 두더지를 밟으면 발밑이 꺼져요" },
  path: { emoji: "🧠", name: "길 외우기", rule: "잠깐 보이는 길을 외워 건너편까지! 틀린 칸은 꺼져요", tip: "누가 떨어진 구멍도 힌트예요" },
  freeze: { emoji: "🚦", name: "빨간불 멈춤", rule: "초록불에만 움직여 💎를 주워요. 빨간불엔 얼음!", tip: "빨간불에 밀려도 움직인 거예요 👊" },
  ball: { emoji: "🏓", name: "빛 공 치기", rule: "👊로 공을 쳐서 내 공으로! 내 공에 남이 맞으면 +3", tip: "공이 지나간 자리는 잠깐 구멍이 돼요" },
};
export const MASH = { emoji: "🎪", name: "총출동", rule: "10초마다 모드가 바뀌어요! 점수는 2배", tip: "벽에 뜨는 그림을 보고 바로 적응하세요" } as const;

/** 첫 라운드는 설명 없이도 되는 모드로 */
export const EASY_MODES: readonly ModeId[] = ["drop", "holes", "mole"];
/** 총출동에 나오는 모드 (길 외우기는 한 번이 길어서 빠진다) */
export const MASH_MODES: readonly ModeId[] = ["holes", "gap", "color", "mole", "freeze", "ball", "drop"];
export const MASH_SEGS = 4;

/* ── 옵션 ───────────────────────────────────────────────────────────── */

export interface GameOptions {
  /** 라운드 수 (마지막은 늘 총출동) */
  rounds: 4 | 6 | 9;
  /** 뺀 모드 */
  off: ModeId[];
}
export const DEFAULT_OPTIONS: GameOptions = { rounds: 6, off: [] };
/** 모드는 적어도 이만큼 남긴다 */
export const MIN_MODES = 2;

export function sanitizeOptions(o: Partial<GameOptions> | null | undefined): GameOptions {
  const rounds = o?.rounds === 4 || o?.rounds === 9 ? o.rounds : 6;
  const off = MODES.filter((m) => Array.isArray(o?.off) && o.off.includes(m));
  return { rounds, off: MODES.length - off.length >= MIN_MODES ? off : [] };
}

/* ── 사람 ───────────────────────────────────────────────────────────── */

/** 위험(빨강) · 안전(초록) · 💎(파랑)과 안 겹치는 색 + 색을 못 갈라도 보이는 무늬 */
export const SEAT_COLORS = ["#ff8a1f", "#ff5fb0", "#12b5ad", "#f6c628", "#9a63ff", "#a3663a", "#55c8ff", "#e8e4f2"] as const;
export const SEAT_SYMBOLS = ["●", "▲", "■", "★", "◆", "✚", "♥", "☾"] as const;

/* ── 시간 ───────────────────────────────────────────────────────────── */

export const STEP_MS = 1000 / 60;
export const INTRO_FIRST_MS = 7000;
export const INTRO_MS = 4800;
export const RESULT_MS = 6000;
/** 총출동에서 모드와 모드 사이 */
export const SEG_BREAK_MS = 1900;

/* ── 무대 ───────────────────────────────────────────────────────────── */

export const CELL = 1.2;
export const sizeFor = (seatCount: number) => (seatCount >= 5 ? { w: 14, d: 12 } : { w: 12, d: 10 });
/** 구덩이 깊이 */
export const DEEP = 12;

/* ── 몸 ─────────────────────────────────────────────────────────────── */

export const BODY_R = 0.34;
export const SPEED = 4.8;
export const ACCEL = 40;
export const AIR_ACCEL = 17;
export const GRAVITY = 21;
export const JUMP_V = 7.8;
/** 칸이 사라진 뒤에도 이만큼은 서 있는 걸로 친다 */
export const COYOTE_MS = 140;
/** 미리 누른 점프를 기억하는 시간 */
export const JUMP_BUFFER_MS = 130;
/** 이보다 내려가면 떨어진 것 */
export const FALL_Y = -0.35;
export const OUT_MS = 2000;
export const PATH_OUT_MS = 1400;
export const DROP_IN_Y = 5.5;

export const SHOVE = { range: 1.55, arc: 1.25, v: 7.6, up: 2.2, cd: 2000, stun: 300, ballRange: 1.75 } as const;

/* ── 점수 ───────────────────────────────────────────────────────────── */

export const FALL_COST = 3;
export const SURVIVE_BONUS = 2;
export const GOLD = 3;
export const COLOR_CLEAR = 2;
export const BALL_HIT = 3;
export const BALL_LOSS = 1;
export const ARRIVE = [5, 3, 2] as const;
/** 라운드 등수 점수 (같은 등수는 같은 점수) */
export const RANK_POINTS = [10, 7, 5, 4, 3, 2, 1, 0] as const;
export const FINAL_K = 2;
