/**
 * 탄막 택배 — 규칙 수치와 공용 타입 (룰북: boardGameRule/탄막택배/탄막택배.md).
 *
 * 좌표: 정사각형 마당 300×300 (x→오른쪽, y→아래), 속도 단위/초, 시간 ms(시뮬 시각).
 * 사람마다 자기 마당이 따로 있고, 주운 ⭐를 "발송"하면 그만큼 탄막이 상대 마당으로 배송된다.
 * 수치는 `balance.sim.test.ts` 셀프플레이로 맞췄다(레벨 차이, 판 길이, 상쇄 효과).
 */

export const GAME_ID = "bullet-parcel";
/** 방은 2명부터 (혼자 연습은 봇 0명 = 기록 도전도 된다) */
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

export const W = 300;
export const H = 300;
export const STEP_MS = 1000 / 60;

/** 판정점 반지름 — 캐릭터 가운데 흰 점 */
export const HIT_R = 3.2;
/** 캐릭터 그림 반지름 (판정 아님) */
export const BODY_R = 9;
export const GRAZE_R = 15;
export const PICK_R = 17;
export const SPEED = 165;
export const FOCUS_SPEED = 72;
export const EDGE = 8;

export const INVULN_MS = 1500;

/** 👻 유령 돌풍: 탈락 3초 뒤부터, 10초마다 (살아 있는 모두에게 같은 탄 비 6발) */
export const GUST_FIRST_MS = 3000;
export const GUST_CD_MS = 10000;
/**
 * 탄의 from 값: 0 이상 = 그 자리가 보낸 택배 탄, -1 = 기본 탄, -2 - seat = 그 자리의 👻 유령 돌풍 탄.
 * 음수라서 KO 기록(lastHitFrom)에는 안 잡힌다 — 탈락자가 승부를 정하지 못하게.
 */
export const ghostFrom = (seat: number) => -2 - seat;
/** 유령 돌풍 탄이면 쏜 자리, 아니면 -1 */
export const ghostSeatOf = (from: number) => (from <= -2 ? -2 - from : -1);
export const GHOST_COLOR = "#b197fc";
export const BUBBLE_INVULN_MS = 1200;

export const MAX_STARS = 5;
/** 스침 몇 번에 ⭐ 하나 */
export const GRAZE_PER_STAR = 10;
export const STAR_EVERY_MS = 1900;
export const STAR_LIFE_MS = 7000;
export const MAX_FIELD_STARS = 3;

/** 발송 → 도착까지 (이 사이에 받는 사람이 맞발송하면 상쇄) */
export const ARRIVE_MS = 1800;
/** 탄막이 쏘기 전에 발사 지점을 보여 주는 시간 */
export const TELEGRAPH_MS = 450;
export const LASER_WARN_MS = 900;
export const LASER_ON_MS = 550;

export const INTRO_MS = 3000;
/** 기본 탄막(물량)이 한 단계 오르는 간격 */
export const LEVEL_MS = 20000;
/** 택배 폭주 (서든데스) 시작 */
export const RUSH_AT_MS = 120000;
/** 이때까지 안 끝나면 체력 → 보낸 ⭐ 순으로 순위 */
export const HARD_CAP_MS = 240000;

export type Pace = "mild" | "normal" | "spicy";

export interface GameOptions {
  /** 시작 체력 */
  hp: 3 | 5;
  /** 기본 탄막 세기 */
  pace: Pace;
}

export const DEFAULT_OPTIONS: GameOptions = { hp: 3, pace: "normal" };

export function sanitizeOptions(o: Partial<GameOptions> | null | undefined): GameOptions {
  const hp = o?.hp === 5 ? 5 : 3;
  const pace: Pace = o?.pace === "mild" || o?.pace === "spicy" ? o.pace : "normal";
  return { hp, pace };
}

export const PACE: Record<Pace, { label: string; period: number; speed: number }> = {
  mild: { label: "순한맛", period: 1.3, speed: 0.88 },
  normal: { label: "보통맛", period: 1, speed: 1 },
  spicy: { label: "매운맛", period: 0.78, speed: 1.12 },
};

/**
 * ⭐ 몇 개를 한 번에 보내면 공격력이 얼마인가 (모아 보낼수록 이득 — 대신 맞으면 든 ⭐ 절반을 잃는다).
 * 상쇄(반송)도 이 공격력 단위로 지운다.
 */
export const POWER = [0, 1, 2, 4, 5, 7] as const;
export const MAX_POWER = 7;
export const powerOf = (stars: number) => POWER[Math.max(0, Math.min(MAX_STARS, Math.floor(stars)))];

/** 공격력별 택배 이름·도착 탄막 */
export const TIERS: Record<number, { name: string; emoji: string; desc: string }> = {
  1: { name: "편지 봉투", emoji: "✉️", desc: "조준 부채꼴 2번" },
  2: { name: "소포", emoji: "📮", desc: "넓은 조준 부채꼴 3번" },
  3: { name: "작은 상자", emoji: "📦", desc: "고리 2겹 + 탄 벽" },
  4: { name: "상자", emoji: "📦", desc: "고리 3겹 + 탄 벽" },
  5: { name: "큰 상자", emoji: "🗃️", desc: "고리 3겹 + 조준 부채꼴 + 탄 벽" },
  6: { name: "컨테이너", emoji: "🚛", desc: "회오리 + 테이프 레이저 2줄" },
  7: { name: "특급 컨테이너", emoji: "🚛", desc: "회오리 + 고리 + 테이프 레이저 2줄" },
};

export const tierOf = (power: number) => TIERS[Math.max(1, Math.min(MAX_POWER, Math.round(power)))];

/** 자리 색 (판정은 색이 아니라 모양: 기본 탄 = 동그라미, 택배 탄 = 네모 상자) */
export const SEAT_COLORS = ["#ff6b6b", "#4dabf7", "#ffd43b", "#69db7c", "#da77f2", "#ff922b"] as const;
export const SEAT_SYMBOLS = ["●", "▲", "■", "◆", "★", "♥"] as const;
