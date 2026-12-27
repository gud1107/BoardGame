/**
 * 탄막 택배 — 규칙 수치와 공용 타입 (룰북: boardGameRule/탄막택배/탄막택배.md).
 *
 * 좌표: 정사각형 마당 300×300 (x→오른쪽, y→아래), 속도 단위/초, 시간 ms(시뮬 시각).
 * 사람마다 자기 배송 구역이 따로 있다. 📦 상자를 들고 송장에 적힌 호수 문 앞까지 나르면 ⭐ 실적이 되고,
 * 모은 ⭐를 "발송"하면 그만큼 물량(탄막)이 상대 구역으로 넘어간다.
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
export const ghostSeatOf = (from: number) => (from <= -2 && from >= -1 - MAX_PLAYERS ? -2 - from : -1);
/** 🐕 개가 달려드는 탄 · 📞 클레임 탄 (기본 탄과 같은 동그라미, 안내 글만 다르다. KO 기록에 안 잡힌다) */
export const DOG_FROM = -20;
export const CLAIM_FROM = -21;
export const GHOST_COLOR = "#b197fc";
export const BUBBLE_INVULN_MS = 1200;

export const MAX_STARS = 5;
/** 스침 몇 번에 ⭐ 하나 */
export const GRAZE_PER_STAR = 10;

/* ── 📦 배송 업무 (룰북 §5) ─────────────────────────────────────────── */

export type BoxKind = "small" | "box" | "water" | "fresh" | "fragile";

export interface BoxInfo {
  name: string;
  emoji: string;
  /** 업무 일지에 적는 무게 (게임 속 값) */
  kg: number;
  /** 들고 있을 때 걸음이 느려지는 비율 */
  slow: number;
  /** 배송하면 받는 ⭐ */
  stars: number;
  desc: string;
}

export const BOXES: Record<BoxKind, BoxInfo> = {
  small: { name: "소형 택배", emoji: "✉️", kg: 1, slow: 0.04, stars: 1, desc: "가벼워요" },
  box: { name: "일반 상자", emoji: "📦", kg: 8, slow: 0.1, stars: 1, desc: "조금 느려져요" },
  water: { name: "생수 묶음", emoji: "💧", kg: 12, slow: 0.24, stars: 2, desc: "무거워서 많이 느려져요" },
  fresh: { name: "신선식품", emoji: "🧊", kg: 5, slow: 0.08, stars: 2, desc: "8초 안에 배송해야 ⭐2, 늦으면 ⭐1" },
  fragile: { name: "파손주의", emoji: "🏺", kg: 3, slow: 0.04, stars: 2, desc: "들고 있다가 맞으면 무조건 깨져요" },
};

/** 한 번에 들 수 있는 상자 */
export const MAX_CARRY = 3;
export const BOX_EVERY_MS = 2300;
/** 이 시간 안에 아무도 안 들면 미배송 */
export const BOX_LIFE_MS = 13000;
export const MAX_FIELD_BOXES = 3;
export const FRESH_MS = 8000;
/** 아무리 무거워도 이만큼은 움직인다 */
export const MIN_SPEED_K = 0.55;

/** 문 (0~3 = 호수, 4 = 무인 택배함) */
export const DOORS = [
  { x: 26, y: 74, label: "101" },
  { x: W - 26, y: 74, label: "102" },
  { x: 26, y: 212, label: "201" },
  { x: W - 26, y: 212, label: "202" },
  { x: W / 2, y: H - 24, label: "택배함" },
] as const;
export const LOCKER = 4;
/** 문 앞 발판 반지름 — 이 안에 서 있으면 내려놓는다 */
export const DOOR_R = 24;
/** 내려놓고 📷 사진 찍는 시간 */
export const DROP_MS = 350;
/** 🛗 엘리베이터 점검 중 — 계단으로 오르내리는 시간 */
export const STAIRS_MS = 850;
/** 부재중이라 무인 택배함으로 다시 가야 할 확률 */
export const ABSENT_P = 0.12;
/** 미배송이 이만큼 쌓이면 📞 클레임 탄막 */
export const CLAIM_AT = 3;
/** 배송 몇 건마다 고객이 문 앞에 둔 🥤 음료수 */
export const DRINK_EVERY = 5;
export const DRINK_MS = 6000;
export const DRINK_K = 1.1;
/** 혼자 버티기: ⭐ 5개 = 🫧 뽁뽁이 1개로 바꾼다 */
export const SOLO_BUBBLE_COST = 5;
/** 업무 일지의 건당 수수료 (게임 속 값) */
export const FEE_PER_BOX = 800;

export type SceneId = "sort" | "dog" | "stairs" | "heat" | "rain" | "traffic" | "night";

export interface Scene {
  id: SceneId;
  emoji: string;
  name: string;
  desc: string;
  /** 구역 바닥 색 (위 → 아래) */
  floor: [string, string];
}

/** 근무 시간표 — 20초마다 다음 상황, 2분부터는 끝까지 야간 (룰북 §6) */
export const SCENES: Scene[] = [
  { id: "sort", emoji: "🏭", name: "터미널 까대기", desc: "상자가 위쪽 레일에서 쏟아져 나와요", floor: ["#1a2338", "#0e1628"] },
  { id: "dog", emoji: "🐕", name: "개 조심", desc: "개가 있는 집은 내려놓는 순간 달려들어요", floor: ["#14283a", "#0c1a28"] },
  { id: "stairs", emoji: "🛗", name: "엘리베이터 점검 중", desc: "계단으로! 문 앞에서 내려놓는 데 오래 걸려요", floor: ["#22243a", "#12142a"] },
  { id: "heat", emoji: "🥵", name: "폭염 특보", desc: "걸음이 느려져요 — 🥤 음료수를 마시면 멀쩡", floor: ["#3a2416", "#24140e"] },
  { id: "rain", emoji: "🌧️", name: "소나기", desc: "상자가 젖기 전에! 놓인 상자가 빨리 사라져요", floor: ["#12263c", "#0a1828"] },
  { id: "traffic", emoji: "🚗", name: "퇴근길 주차장", desc: "차량 행렬이 자주 지나가요 — 틈으로", floor: ["#2a1f34", "#171126"] },
  { id: "night", emoji: "🌙", name: "야간 배송 · 특수기 물량", desc: "상자도 탄도 쏟아져요. 아직 퇴근이 멀었어요", floor: ["#0a0f22", "#060914"] },
];

export const NIGHT_SCENE = SCENES.length - 1;
export const sceneOf = (s: { level: number; rush: boolean }): Scene => (s.rush ? SCENES[NIGHT_SCENE] : SCENES[Math.min(NIGHT_SCENE - 1, Math.max(0, s.level))]);

/** 근무 시계: 07:00 출근, 20초 = 2시간 (2분 = 19:00, 4분 = 다음 날 07:00) */
export function shiftClock(playMs: number): string {
  const min = 7 * 60 + Math.floor(Math.max(0, playMs) / 1000) * 6;
  return `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

/** 발송 → 도착까지 (이 사이에 받는 사람이 맞발송하면 상쇄) */
export const ARRIVE_MS = 1800;
/** 탄막이 쏘기 전에 발사 지점을 보여 주는 시간 */
export const TELEGRAPH_MS = 450;
export const LASER_WARN_MS = 900;
export const LASER_ON_MS = 550;

export const INTRO_MS = 3000;
/** 기본 탄막(물량)이 한 단계 오르고 현장 상황이 바뀌는 간격 */
export const LEVEL_MS = 20000;
/** 야간 배송·특수기 물량 (서든데스) 시작 */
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
