/**
 * 공벼락 — 규칙 수치와 공용 타입 (룰북: boardGameRule/공벼락/공벼락.md).
 *
 * 사방의 대포가 쏘는 공이 벽·기둥에 튕기며 점점 빨라지는 경기장에서, 한 대도 안 맞고 끝까지 버티는
 * 실시간 3D 서바이벌. 라운드 사이 상점에서 코인으로 몸놀림을 올리고 도구 상자를 연다.
 * 단위: 거리 m, 속도 m/s, 시간 ms(시뮬 시각). 물리 상수만 초 단위로 적는다.
 * 수치는 `balance.sim.test.ts` 셀프플레이로 맞췄다(라운드 길이 · 레벨 차이 · 도구별 승률).
 *
 * 좌표: 경기장 한가운데가 (0,0). x = 오른쪽 +, z = 카메라 쪽 +.
 */

export const GAME_ID = "ball-storm";
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;

export type Mode = "solo" | "party";
export type ArenaKind = "court" | "pillars" | "ring";
export type ArenaChoice = "mix" | ArenaKind;

export interface GameOptions {
  /** 혼자 기록 도전(1명, 무한) / 파티 생존(2~8명, 라운드) */
  mode: Mode;
  rounds: 3 | 5 | 7;
  /** 경기장 (mix = 라운드마다 바뀜) */
  arena: ArenaChoice;
  /** 라운드 사이 상점 (끄면 모두 방망이 Lv.1 그대로) */
  shop: boolean;
  /** 탈락한 사람이 🎪 관중 대포를 쏘나 */
  cannon: boolean;
}

export const DEFAULT_OPTIONS: GameOptions = { mode: "party", rounds: 5, arena: "mix", shop: true, cannon: true };

export const ARENA_INFO: Record<ArenaKind, { emoji: string; name: string; desc: string }> = {
  court: { emoji: "🟦", name: "네모 코트", desc: "탁 트인 네모. 공이 벽에 반듯하게 튕겨요" },
  pillars: { emoji: "🏛️", name: "기둥 광장", desc: "기둥 뒤에 숨을 수 있지만 공도 기둥에 튕겨요" },
  ring: { emoji: "⭕", name: "원형 투기장", desc: "둥근 벽이라 공이 튀는 방향을 읽기 어려워요" },
};
export const ARENA_KINDS = Object.keys(ARENA_INFO) as ArenaKind[];

export function sanitizeOptions(o: Partial<GameOptions> | null | undefined): GameOptions {
  const mode: Mode = o?.mode === "solo" ? "solo" : "party";
  const rounds = o?.rounds === 3 || o?.rounds === 7 ? o.rounds : 5;
  const arena: ArenaChoice = o?.arena && (ARENA_KINDS as string[]).includes(o.arena) ? o.arena : "mix";
  return { mode, rounds, arena, shop: mode === "party" && o?.shop !== false, cannon: mode === "party" && o?.cannon !== false };
}

/* ── 자리 표시: 색 + 모양(색각 이상이어도 모양으로 구분) ───────────────── */

export const SEAT_COLORS = ["#f97316", "#3b82f6", "#eab308", "#10b981", "#a855f7", "#ec4899", "#22d3ee", "#a3a3a3"] as const;
export const SEAT_SYMBOLS = ["●", "▲", "■", "◆", "★", "♥", "✚", "⬟"] as const;
export const SEAT_COLOR_NAMES = ["주황", "파랑", "노랑", "초록", "보라", "분홍", "하늘", "회색"] as const;

/* ── 시간 ───────────────────────────────────────────────────────────── */

export const STEP_MS = 1000 / 60;
export const COUNTDOWN_FIRST_MS = 4000;
export const COUNTDOWN_MS = 3000;
export const ROUND_END_MS = 4000;
export const SHOP_MS = 15_000;
/** 모두 준비를 누르면 남은 시간이 이만큼으로 줄어든다 */
export const SHOP_READY_MS = 600;
/** 이때부터 ⛈️ 공벼락: 공이 훨씬 자주·빨리 온다 (라운드가 반드시 끝나게) */
export const STORM_MS = 75_000;
/** 안전장치: 이때까지 안 끝나면 남은 사람끼리 무승부 */
export const FIGHT_MAX_MS = 180_000;

/* ── 경기장 ─────────────────────────────────────────────────────────── */

export interface Arena {
  kind: ArenaKind;
  /** 네모는 가운데→벽 거리, 원형은 반지름 */
  half: number;
  pillars: { x: number; z: number; r: number }[];
}

export function arenaHalf(seatCount: number): number {
  return 6.4 + Math.max(1, Math.min(MAX_PLAYERS, seatCount)) * 0.35;
}

export function makeArena(kind: ArenaKind, seatCount: number): Arena {
  const half = arenaHalf(seatCount);
  if (kind === "ring") return { kind, half: half * 1.12, pillars: [] };
  if (kind === "pillars") {
    const d = half * 0.5;
    return { kind, half, pillars: [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => ({ x: a * d, z: b * d, r: 0.62 })) };
  }
  return { kind, half, pillars: [] };
}

/* ── 몸 ─────────────────────────────────────────────────────────────── */

export const BODY_R = 0.32;
export const BODY_H = 1.4;
/** 가속 38, 마찰 7.5 → 최고 속도 약 5.1m/s. 👟 업그레이드가 가속에 곱해진다 */
export const ACCEL = 38;
export const DRAG = 7.5;
export const AIR_ACCEL = 14;
export const JUMP_MS = 620;
export const JUMP_H = 1.1;
export const JUMP_CD_MS = 380;
/** 구르기: 짧게 휙 + 구르는 동안은 공이 몸을 통과한다 */
export const ROLL_MS = 260;
export const ROLL_SPEED = 10.5;
/** 판정은 너그럽게: 몸 반지름의 이만큼만 맞은 걸로 본다 */
export const HIT_SHRINK = 0.72;
/** 공이 이 거리 안으로 스쳐 지나가면 아슬아슬 */
export const CLOSE_GAP = 0.42;
export const CLOSE_CD_MS = 500;
/** 구르며 들이받으면 상대가 밀려나는 속도 · 휘청 시간 */
export const KNOCK_SPEED = 6;
export const STAGGER_MS = 380;
export const GRAVITY = 18;

export type UpKind = "speed" | "roll";
export const UP_MAX = 3;
export const UP_INFO: Record<UpKind, { emoji: string; name: string; desc: string }> = {
  speed: { emoji: "👟", name: "빠른 발", desc: "단계마다 달리기 +7%" },
  roll: { emoji: "🌀", name: "날쌘 구르기", desc: "단계마다 구르기 대기 −0.5초" },
};
/** 지금 단계(0~2)에서 다음 단계로 올리는 값 */
export const UP_COST = [4, 6, 8] as const;
export function speedOf(up: number): number {
  return (ACCEL / DRAG) * (1 + 0.07 * up);
}
export function rollCdMs(up: number): number {
  return 3200 - 500 * up;
}

/* ── 공 ─────────────────────────────────────────────────────────────── */

export type BallKind = "basic" | "zip" | "big" | "split" | "seek" | "bomb";

export interface BallSpec {
  emoji: string;
  name: string;
  desc: string;
  r: number;
  speed: number;
  /** 등장 시작 (싸움 시작 후 초 — 뒤 라운드일수록 당겨진다) */
  unlock: number;
  weight: number;
  /** 이만큼 튕기면 터져 사라진다 */
  life: number;
  color: string;
}

export const BALL_INFO: Record<BallKind, BallSpec> = {
  basic: { emoji: "🔴", name: "빨간 공", desc: "벽에 튕길 때마다 조금씩 빨라져요. 점프로 넘을 수 있어요", r: 0.38, speed: 6.4, unlock: 0, weight: 10, life: 9, color: "#ef4444" },
  zip: { emoji: "⚡", name: "번개 공", desc: "작고 아주 빨라요. 점프로 넘을 수 있어요", r: 0.26, speed: 10.5, unlock: 9, weight: 5, life: 9, color: "#facc15" },
  big: { emoji: "🌑", name: "바위 공", desc: "크고 느려요. 점프로 못 넘어요 — 옆으로 피하거나 굴러서 통과", r: 0.95, speed: 4.4, unlock: 18, weight: 3, life: 6, color: "#64748b" },
  split: { emoji: "💠", name: "분열 공", desc: "두 번 튕기면 셋으로 갈라져요", r: 0.46, speed: 5.8, unlock: 28, weight: 3, life: 5, color: "#10b981" },
  seek: { emoji: "👁️", name: "추적 공", desc: "가까운 사람 쪽으로 휘어 와요. 8초 뒤 사라져요", r: 0.4, speed: 4.6, unlock: 38, weight: 3, life: 99, color: "#a855f7" },
  bomb: { emoji: "💣", name: "폭탄 공", desc: "바닥의 붉은 원이 다 차면 펑! 원 밖으로 나가세요", r: 0.42, speed: 4.2, unlock: 48, weight: 3, life: 99, color: "#f97316" },
};
export const BALL_KINDS = Object.keys(BALL_INFO) as BallKind[];

/** 튕길 때마다 빨라지는 배수 · 상한 */
export const BOUNCE_GAIN = 1.04;
export const BALL_SPEED_MAX = 15;
export const SPLIT_AFTER = 2;
export const SEEK_TURN = 1.35;
export const SEEK_MS = 8000;
export const BOMB_MS = 4200;
export const BOMB_R = 2.1;
/** 대포가 조준선을 보여 주고 쏘기까지 */
export const AIM_MS = 950;
/** 라운드가 지날수록 새 공이 이만큼씩 일찍 나온다 (초) */
export const ROUND_HEAD_START = 9;
/** 대포가 살아 있는 사람을 노릴 확률 */
export const AIM_CHANCE = 0.5;

export function maxBalls(seatCount: number): number {
  return 12 + Math.min(MAX_PLAYERS, seatCount) * 2;
}
/** 공 속도 배수: 75초까지 1→1.45, 공벼락 뒤엔 초마다 +1.2% */
export function speedMul(elSec: number): number {
  return 1 + (Math.min(elSec, 75) / 75) * 0.45 + Math.max(0, Math.min(elSec - 75, 60)) * 0.012;
}
/** 대포 간격 */
export function gapMs(elSec: number, seatCount: number): number {
  const base = Math.max(850, 2000 - elSec * 22) / (1 + 0.045 * Math.max(0, seatCount - 1));
  return elSec * 1000 >= STORM_MS ? base * 0.55 : base;
}

/* ── 도구 ───────────────────────────────────────────────────────────── */

export type ToolKind = "bat" | "shield" | "frost" | "blink" | "wave";
export const TOOL_MAX = 3;

export const TOOL_INFO: Record<ToolKind, { emoji: string; name: string; desc: string; color: string; cd: readonly [number, number, number]; power: readonly [number, number, number]; levels: string }> = {
  bat: { emoji: "🏏", name: "방망이", desc: "앞의 공을 가까운 상대에게 되받아쳐요", color: "#fbbf24", cd: [4800, 4200, 3700], power: [1.9, 2.2, 2.5], levels: "닿는 거리 1.9 → 2.2 → 2.5m · 대기 4.8 → 4.2 → 3.7초" },
  shield: { emoji: "🛡️", name: "거울 방패", desc: "잠깐 몸에 닿는 공을 모두 튕겨 내요", color: "#38bdf8", cd: [6000, 5400, 4800], power: [1000, 1300, 1600], levels: "지속 1.0 → 1.3 → 1.6초 · 대기 6 → 5.4 → 4.8초" },
  frost: { emoji: "❄️", name: "얼음 종", desc: "주변 공을 느리게 얼려 바깥으로 돌려놓아요. 녹으면 내 공이 되어 상대에게 날아가요", color: "#a5f3fc", cd: [5400, 4800, 4200], power: [3.2, 3.8, 4.4], levels: "반경 3.2 → 3.8 → 4.4m · 대기 5.4 → 4.8 → 4.2초" },
  blink: { emoji: "✨", name: "순간이동", desc: "움직이는 쪽으로 휙! 떠난 자리 곁의 공은 튕겨 나가요", color: "#e879f9", cd: [4400, 3800, 3200], power: [3.4, 4.0, 4.6], levels: "거리 3.4 → 4.0 → 4.6m · 대기 4.4 → 3.8 → 3.2초" },
  wave: { emoji: "💥", name: "충격파", desc: "주변의 공과 사람을 한꺼번에 밀어내요", color: "#fb7185", cd: [7600, 6900, 6200], power: [2.4, 2.8, 3.2], levels: "반경 2.4 → 2.8 → 3.2m · 대기 7.6 → 6.9 → 6.2초" },
};
export const TOOL_KINDS = Object.keys(TOOL_INFO) as ToolKind[];
export const SWING_MS = 260;
/** 방망이가 닿는 앞쪽 각도 (한쪽) */
export const BAT_HALF_ANGLE = 1.75;
/** 되받아친 공의 최소 속도 · 배수 */
export const RETURN_MIN = 9;
export const RETURN_MUL = 1.2;
/** 되받아친 공이 이만큼 튕길 때까지는 친 사람의 공 */
export const OWN_BOUNCES = 3;
export const FROST_MS = 3000;
export const FROST_SCALE = 0.25;
export const BLINK_GRACE_MS = 350;
/** 순간이동으로 떠난 자리에서 이 안의 공을 튕겨 낸다 */
export const BLINK_POP_R = 1.7;

/* ── 코인 · 상점 ────────────────────────────────────────────────────── */

export const COIN_EVERY_MS = 2600;
export const COIN_LIFE_MS = 8000;
export const COIN_MAX = 3;
export const COIN_PICK_R = 0.55;
export const CRATE_COST = 5;
/** 라운드 수입: 기본 + 버틴 시간(10초마다 1, 최대 4) + 꼴찌 보조금 */
export const PAY_BASE = 3;
export const PAY_SURVIVE_MS = 10_000;
export const PAY_SURVIVE_MAX = 4;
export const PAY_LAST = 2;
/** 되받아친 공·관중 대포로 맞히면 코인 */
export const PAY_KO = 1;
/** 혼자 기록 도전: 코인 이만큼 모을 때마다 상자·업그레이드가 저절로 */
export const SOLO_REWARD_COINS = 4;

/* ── 🎪 관중 대포 ──────────────────────────────────────────────────── */

export const CANNON_CD_MS = 4200;
export const CANNON_MIN_EL_MS = 4000;
/** 조준이 벽을 따라 도는 빠르기 (rad/s) */
export const CANNON_TURN = 1.7;

/* ── 점수 (파티) ───────────────────────────────────────────────────── */

export const PTS_PLACE = [3, 2, 1] as const;
/** 되받아친 공으로 맞히면 */
export const PTS_KO = 1;
/** 같은 순간 쓰러지거나 시간 종료면 남은 사람끼리 */
export const PTS_DRAW = 2;

export function placePoints(rank: number, seatCount: number): number {
  if (rank === 1) return PTS_PLACE[0];
  if (rank === 2 && seatCount >= 3) return PTS_PLACE[1];
  if (rank === 3 && seatCount >= 4) return PTS_PLACE[2];
  return 0;
}

/** 혼자 기록 도전 최고 기록 (이 기기) */
export const SOLO_BEST_KEY = "ball-storm:solo-best";
