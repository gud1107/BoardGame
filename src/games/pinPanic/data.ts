/**
 * 핀의 반격 — 규칙 수치와 공용 타입 (룰북: boardGameRule/핀의반격/핀의반격.md).
 *
 * 내가 볼링핀이 되어 거대한 레인 위에서 굴러오는 볼링공을 피하는 실시간 3D 서바이벌.
 * 단위: 거리 m, 속도 m/s, 시간 ms(시뮬 시각). 물리 상수만 초 단위로 적는다.
 * 수치는 `balance.sim.test.ts` 셀프플레이로 맞췄다(라운드 길이·레벨별 생존 시간).
 *
 * 좌표: x = 레인 가로(오른쪽 +), z = 레인 세로(공이 굴러오는 방향 +, 카메라 쪽이 +).
 * 공은 저 멀리 파울 라인 쪽(z = SPAWN_Z)에서 태어나 핀 쪽(+z)으로 굴러와 피트(PIT_Z)로 떨어진다.
 */

export const GAME_ID = "pin-panic";
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

export type Mode = "solo" | "party";

export interface GameOptions {
  /** 혼자 기록 도전(1명, 무한) / 파티 생존(2~6명, 라운드) */
  mode: Mode;
  /** 파티 라운드 수 */
  rounds: 1 | 3 | 5;
  /** 🛡️⏳⭐ 아이템이 나오나 */
  items: boolean;
  /** 쓰러진 사람이 😈 볼러가 되어 남은 사람에게 공을 굴리나 */
  bowlers: boolean;
}

export const DEFAULT_OPTIONS: GameOptions = { mode: "party", rounds: 3, items: true, bowlers: true };

export function sanitizeOptions(o: Partial<GameOptions> | null | undefined): GameOptions {
  const mode: Mode = o?.mode === "solo" ? "solo" : "party";
  const rounds = mode === "solo" ? 1 : o?.rounds === 1 || o?.rounds === 5 ? o.rounds : 3;
  return { mode, rounds, items: o?.items !== false, bowlers: mode === "party" && o?.bowlers !== false };
}

/* ── 자리 표시: 색 + 모양(색각 이상이어도 모양으로 구분) ───────────────── */

export const SEAT_COLORS = ["#f97316", "#3b82f6", "#eab308", "#10b981", "#a855f7", "#ec4899"] as const;
export const SEAT_SYMBOLS = ["●", "▲", "■", "◆", "★", "♥"] as const;
export const SEAT_COLOR_NAMES = ["주황", "파랑", "노랑", "초록", "보라", "분홍"] as const;

/* ── 시간 ───────────────────────────────────────────────────────────── */

export const STEP_MS = 1000 / 60;
export const COUNTDOWN_FIRST_MS = 4000;
export const COUNTDOWN_MS = 3000;
export const ROUND_END_MS = 5500;
/** 안전장치: 파티 라운드가 이때까지 안 끝나면 남은 사람끼리 무승부 */
export const FIGHT_MAX_MS = 240_000;

/* ── 레인 ───────────────────────────────────────────────────────────── */

/** 사람 수에 따라 레인이 넓어진다 (1명 7m … 6명 9.5m) */
export function laneWidth(seatCount: number): number {
  return 6.5 + Math.max(1, Math.min(6, seatCount)) * 0.5;
}
/** 핀이 움직일 수 있는 세로 구역 (핀 데크) */
export const ZONE_MIN_Z = -4.2;
export const ZONE_MAX_Z = 4.2;
/** 공이 태어나는 곳 (파울 라인 쪽) */
export const SPAWN_Z = -24;
/** 공이 떨어지는 피트 */
export const PIT_Z = 6.2;

/* ── 핀(플레이어) ──────────────────────────────────────────────────── */

export const BODY_R = 0.32;
/** 핀 키 — 이보다 높이 튄 공 밑으로는 지나갈 수 있다 */
export const PIN_H = 1.3;
/** 가속 38, 마찰 7.5 → 최고 속도 약 5.1m/s (얼음과 달리 바로 선다) */
export const ACCEL = 38;
export const DRAG = 7.5;
export const MAX_SPEED = ACCEL / DRAG;
export const AIR_ACCEL = 14;
export const JUMP_MS = 620;
export const JUMP_H = 1.05;
export const JUMP_CD_MS = 250;
/** 대시: 짧고 빠르게 미끄러진다 (무적은 아님) */
export const DASH_MS = 170;
export const DASH_SPEED = 12;
export const DASH_CD_MS = 2600;
/** 판정은 너그럽게: 몸 반지름의 이만큼만 맞은 걸로 본다 (스치면 "아슬!") */
export const HIT_SHRINK = 0.72;
/** 공이 이 거리 안으로 스쳐 지나가면 아슬아슬 기록 */
export const CLOSE_GAP = 0.45;
/** 대시로 들이받으면 상대가 밀려나는 속도 · 휘청 시간 (파티) */
export const KNOCK_SPEED = 6;
export const STAGGER_MS = 380;
export const RESTITUTION = 0.35;
export const GRAVITY = 18;
/** 🛡️ 방패로 막은 뒤 잠깐 무적 */
export const BLOCK_GRACE_MS = 700;

/* ── 공 ─────────────────────────────────────────────────────────────── */

export type BallKind = "normal" | "mini" | "hook" | "big" | "wall" | "bounce" | "split";

export interface BallSpec {
  emoji: string;
  name: string;
  desc: string;
  /** 반지름 m */
  r: number;
  /** 기본 속도 m/s (시간이 갈수록 배수가 붙는다) */
  speed: number;
  /** 등장 시작 (싸움 시작 후 초) */
  unlock: number;
  /** 뽑힐 무게 */
  weight: number;
  color: string;
}

export const BALL_INFO: Record<BallKind, BallSpec> = {
  normal: { emoji: "🎳", name: "볼링공", desc: "곧게 굴러와요. 점프로 넘을 수 있어요", r: 0.42, speed: 7.5, unlock: 0, weight: 10, color: "#2563eb" },
  mini: { emoji: "⚡", name: "총알 공", desc: "작고 아주 빨라요. 점프로 넘을 수 있어요", r: 0.28, speed: 12.5, unlock: 10, weight: 4, color: "#facc15" },
  hook: { emoji: "🌀", name: "훅 볼", desc: "옆으로 휘어 들어와요. 바닥의 휘는 선을 보세요", r: 0.42, speed: 7, unlock: 18, weight: 5, color: "#a855f7" },
  big: { emoji: "🌕", name: "왕 볼", desc: "너무 커서 못 넘어요. 옆으로 피하세요", r: 1.05, speed: 5.4, unlock: 28, weight: 3, color: "#ef4444" },
  wall: { emoji: "🧱", name: "볼 벽", desc: "공이 한 줄로 와요. 빈틈 하나를 찾아 들어가세요", r: 0.4, speed: 6.4, unlock: 40, weight: 2, color: "#64748b" },
  bounce: { emoji: "🏀", name: "통통 볼", desc: "통통 튀어요. 높이 떴을 때 밑으로 지나갈 수 있어요", r: 0.45, speed: 6.6, unlock: 52, weight: 3, color: "#f97316" },
  split: { emoji: "💥", name: "분열 볼", desc: "핀 데크 앞에서 둘로 갈라져 양옆으로 퍼져요", r: 0.5, speed: 7, unlock: 64, weight: 3, color: "#10b981" },
};
export const BALL_KINDS = Object.keys(BALL_INFO) as BallKind[];

/** 한 번에 레인 위에 있을 수 있는 공 (성능·공정성 상한) */
export const MAX_BALLS = 34;
/** 공 사이 간격: 처음 1.05초 → 초당 9ms씩 줄어 최소 0.3초 */
export const GAP_START_MS = 1050;
export const GAP_STEP_MS = 9;
export const GAP_MIN_MS = 300;
/** 사람이 많으면 공도 조금 더 자주 (살아 있는 사람 1명당 8%) */
export const GAP_PER_PLAYER = 0.08;
/** 이 확률로 살아 있는 핀 하나를 노리고 굴린다 (구석 버티기 방지) */
export const AIM_CHANCE = 0.42;
/** 속도 배수: 120초까지 1→1.8, 그 뒤 300초에 걸쳐 +0.4 */
export function speedMul(elSec: number): number {
  return 1 + (Math.min(elSec, 120) / 120) * 0.8 + (Math.max(0, Math.min(elSec - 120, 300)) / 300) * 0.4;
}
export function gapMs(elSec: number, alive: number): number {
  const g = Math.max(GAP_MIN_MS, GAP_START_MS - elSec * GAP_STEP_MS);
  return g / (1 + GAP_PER_PLAYER * Math.max(0, alive - 1));
}
/** 통통 볼 튀는 높이·주기 */
export const BOUNCE_AMP = 1.55;
export const BOUNCE_PERIOD = 0.62;
/** 분열 볼이 갈라지는 곳과 갈라진 공의 옆 속도 */
export const SPLIT_Z = -6.5;
export const SPLIT_VX = 2.6;

/* ── 아이템 ─────────────────────────────────────────────────────────── */

export type ItemKind = "shield" | "slow" | "star";
export const ITEM_FIRST_MS = 8000;
export const ITEM_EVERY_MS = 9000;
export const ITEM_LIFE_MS = 9000;
export const ITEM_MAX = 2;
export const ITEM_PICK_R = 0.6;
export const SLOW_MS = 4000;
export const SLOW_SCALE = 0.5;
export const SHIELD_MS = 15_000;

export const ITEM_INFO: Record<ItemKind, { emoji: string; name: string; desc: string; color: string }> = {
  shield: { emoji: "🛡️", name: "방패", desc: `${SHIELD_MS / 1000}초 동안 공 한 번을 막아 줘요`, color: "#38bdf8" },
  slow: { emoji: "⏳", name: "슬로모션", desc: `${SLOW_MS / 1000}초 동안 모든 공이 절반 속도로`, color: "#c084fc" },
  star: { emoji: "⭐", name: "별", desc: "바로 +1점! (파티 전용)", color: "#facc15" },
};

/* ── 볼러의 복수 (파티) ───────────────────────────────────────────── */

/** 쓰러진 볼러가 다시 굴리기까지 */
export const BOWL_CD_MS = 3800;
/** 볼러 공은 싸움 시작 후 이때부터 굴릴 수 있다 */
export const BOWL_MIN_EL_MS = 4000;

/* ── 점수 (파티) ───────────────────────────────────────────────────── */

/** 생존 순위 점수: 1등 +3 · 2등 +2(3인 이상) · 3등 +1(4인 이상) */
export const PTS_PLACE = [3, 2, 1] as const;
export const PTS_STAR = 1;
/** 볼러 공으로 남을 쓰러뜨리면 */
export const PTS_BOWL = 1;
/** 마지막 사람들이 같은 순간 쓰러지거나 시간 종료면 남은 사람끼리 +2씩 */
export const PTS_DRAW = 2;

export function placePoints(rank: number, seatCount: number): number {
  if (rank === 1) return PTS_PLACE[0];
  if (rank === 2 && seatCount >= 3) return PTS_PLACE[1];
  if (rank === 3 && seatCount >= 4) return PTS_PLACE[2];
  return 0;
}

/** 혼자 기록 도전 최고 기록 (이 기기) */
export const SOLO_BEST_KEY = "pin-panic:solo-best";
