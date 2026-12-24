/**
 * 포장마차 대소동 — 규칙 수치와 공용 타입 (룰북: boardGameRule/포장마차대소동/포장마차대소동.md).
 *
 * 단위: 거리 m, 속도 m/s, 시간 ms(시뮬 시각), 매출 = 정수.
 * 수치는 `balance.sim.test.ts` 셀프플레이로 맞췄다(룰북 §13).
 */

export const GAME_ID = "pocha-panic";
/** 방 최소 인원 (봇 포함). 혼자 연습은 1명도 된다 */
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

export type Level = "easy" | "normal" | "hard";

export interface GameOptions {
  /** 영업 시간 (초) */
  seconds: 120 | 180 | 240;
  /** 손님 수 */
  level: Level;
  /** 🚨 돌발 사건 */
  incidents: boolean;
  /** 🎭 역할 */
  roles: boolean;
}

export const DEFAULT_OPTIONS: GameOptions = { seconds: 180, level: "normal", incidents: true, roles: true };

export function sanitizeOptions(o: Partial<GameOptions> | null | undefined): GameOptions {
  const seconds = o?.seconds === 120 || o?.seconds === 240 ? o.seconds : 180;
  const level: Level = o?.level === "easy" || o?.level === "hard" ? o.level : "normal";
  return { seconds, level, incidents: o?.incidents !== false, roles: o?.roles !== false };
}

export const LEVEL_INFO: Record<Level, { emoji: string; name: string; rate: number; patience: number }> = {
  easy: { emoji: "🌙", name: "한산", rate: 0.8, patience: 1.2 },
  normal: { emoji: "🏮", name: "보통", rate: 1, patience: 1 },
  hard: { emoji: "🔥", name: "대박", rate: 1.25, patience: 0.9 },
};

/* ── 자리 표시: 색 + 모양 ─────────────────────────────────────────── */

export const SEAT_COLORS = ["#f97316", "#3b82f6", "#eab308", "#10b981", "#a855f7", "#ec4899"] as const;
export const SEAT_SYMBOLS = ["●", "▲", "■", "◆", "★", "♥"] as const;
export const SEAT_COLOR_NAMES = ["주황", "파랑", "노랑", "초록", "보라", "분홍"] as const;

/* ── 재료 ─────────────────────────────────────────────────────────── */

export type IngKind = "tteok" | "eomuk" | "pa" | "egg" | "chicken" | "noodle" | "cider";
export const ING_KINDS: IngKind[] = ["tteok", "eomuk", "pa", "egg", "chicken", "noodle", "cider"];
/** 상자에서 꺼내는 재료 순서 (윗벽 왼쪽부터). 사이다는 오른쪽 아이스박스 */
export const CRATE_KINDS: IngKind[] = ["tteok", "eomuk", "pa", "egg", "chicken", "noodle"];

export const ING_INFO: Record<IngKind, { emoji: string; name: string; cutName?: string; cutEmoji?: string; color: string }> = {
  tteok: { emoji: "🍡", name: "떡", color: "#f8fafc" },
  eomuk: { emoji: "🍥", name: "어묵", cutName: "썬 어묵", cutEmoji: "🔪🍥", color: "#e8b46a" },
  pa: { emoji: "🌿", name: "파", cutName: "송송 파", cutEmoji: "🔪🌿", color: "#4ade80" },
  egg: { emoji: "🥚", name: "계란", color: "#fef9c3" },
  chicken: { emoji: "🍗", name: "닭", color: "#f9a8d4" },
  noodle: { emoji: "🍜", name: "면", color: "#fde047" },
  cider: { emoji: "🥤", name: "사이다", color: "#86efac" },
};

/** 썰 수 있는 재료 */
export const CUTTABLE: IngKind[] = ["eomuk", "pa"];
export const CHOP_MS = 1600;

/** 재료 이름 (썬 상태 포함) */
export function ingLabel(k: IngKind, cut: boolean): string {
  const i = ING_INFO[k];
  return cut && i.cutName ? i.cutName : i.name;
}
export function ingEmoji(k: IngKind, cut: boolean): string {
  const i = ING_INFO[k];
  return cut && i.cutEmoji ? i.cutEmoji : i.emoji;
}

/* ── 메뉴 · 조리 기구 ─────────────────────────────────────────────── */

export type DishId = "cider" | "eomuk" | "chicken" | "eggroll" | "tteok" | "ramen";
export const DISH_IDS: DishId[] = ["cider", "eomuk", "chicken", "eggroll", "tteok", "ramen"];
export type CookerKind = "pot" | "grill" | "pan" | "plate" | "noodlePot";

export interface Need {
  ing: IngKind;
  cut: boolean;
}

export interface DishInfo {
  emoji: string;
  name: string;
  price: number;
  /** 기본 인내심 (초) */
  patience: number;
  cooker: CookerKind | null;
  needs: Need[];
  color: string;
}

export const DISH_INFO: Record<DishId, DishInfo> = {
  cider: { emoji: "🥤", name: "사이다", price: 8, patience: 40, cooker: null, needs: [{ ing: "cider", cut: false }], color: "#22c55e" },
  eomuk: { emoji: "🍢", name: "어묵꼬치", price: 15, patience: 55, cooker: "pot", needs: [{ ing: "eomuk", cut: false }], color: "#d97706" },
  chicken: { emoji: "🍗", name: "닭꼬치", price: 20, patience: 65, cooker: "grill", needs: [{ ing: "chicken", cut: false }], color: "#b45309" },
  eggroll: {
    emoji: "🍳",
    name: "계란말이",
    price: 25,
    patience: 70,
    cooker: "pan",
    needs: [
      { ing: "egg", cut: false },
      { ing: "pa", cut: true },
    ],
    color: "#facc15",
  },
  tteok: {
    emoji: "🌶️",
    name: "떡볶이",
    price: 30,
    patience: 80,
    cooker: "plate",
    needs: [
      { ing: "tteok", cut: false },
      { ing: "eomuk", cut: true },
    ],
    color: "#dc2626",
  },
  ramen: {
    emoji: "🍜",
    name: "라면",
    price: 30,
    patience: 80,
    cooker: "noodlePot",
    needs: [
      { ing: "noodle", cut: false },
      { ing: "egg", cut: false },
    ],
    color: "#f97316",
  },
};

export interface CookerInfo {
  emoji: string;
  name: string;
  dish: DishId;
  cookMs: number;
  /** 다 익은 뒤 이만큼 지나면 탐(또는 불음) */
  burnMs: number;
  /** 탄 뒤 불이 나나 (솥·냄비는 불지 않고 불기만) */
  fire: boolean;
}

export const COOKER_INFO: Record<CookerKind, CookerInfo> = {
  pot: { emoji: "🍲", name: "육수 솥", dish: "eomuk", cookMs: 6000, burnMs: 12_000, fire: false },
  grill: { emoji: "🔥", name: "숯불 그릴", dish: "chicken", cookMs: 8000, burnMs: 7000, fire: true },
  pan: { emoji: "🍳", name: "프라이팬", dish: "eggroll", cookMs: 7000, burnMs: 7000, fire: true },
  plate: { emoji: "🥘", name: "떡볶이 철판", dish: "tteok", cookMs: 10_000, burnMs: 7000, fire: true },
  noodlePot: { emoji: "🍜", name: "라면 냄비", dish: "ramen", cookMs: 9000, burnMs: 12_000, fire: false },
};
export const COOKER_KINDS: CookerKind[] = ["pot", "plate", "pan", "grill", "noodlePot"];

export const cookerForDish = (d: DishId): CookerKind | null => DISH_INFO[d].cooker;

/** 탄 뒤 불이 나기까지 */
export const FIRE_AFTER_MS = 5000;
/** 불이 옆 기구로 번지기까지 */
export const FIRE_SPREAD_MS = 7000;
/** 끄는 데 드는 시간 (소화기 분사) */
export const EXTINGUISH_MS = 1400;
export const SPRAY_RANGE = 2.0;
export const FIRE_PENALTY = 10;

/** 메뉴 비율 (영업 초반 → 후반) */
export const MENU_EARLY: [DishId, number][] = [
  ["cider", 22],
  ["eomuk", 30],
  ["chicken", 26],
  ["eggroll", 12],
  ["tteok", 7],
  ["ramen", 3],
];
export const MENU_LATE: [DishId, number][] = [
  ["cider", 10],
  ["eomuk", 15],
  ["chicken", 18],
  ["eggroll", 19],
  ["tteok", 20],
  ["ramen", 18],
];

/* ── 접시 ───────────────────────────────────────────────────────────── */

export const WASH_MS = 1800;
/** 손님이 일어난 뒤 접시가 개수대에 쌓이기까지 */
export const DIRTY_RETURN_MS = 3000;

/* ── 손님 ───────────────────────────────────────────────────────────── */

export const EAT_MS = 7000;
export const TABLE_CLEAR_MS = 2000;
export const ANGRY_PENALTY = 10;
export const TIP_RATE = 0.6;
export const GROUP_BONUS = 15;
export const GROUP_PATIENCE = 1.35;
export const SERVE_R = 1.7;
/** 분당 손님 = 기본 × 인원 보정 × 손님 수 × 램프 */
export const BASE_PER_MIN = 4.8;
export const peopleFactor = (n: number) => 0.55 + 0.75 * n;
export const ramp = (u: number) => 0.75 + 0.45 * Math.min(1, Math.max(0, u));
export const FIRST_GUEST_MS = 1000;

/* ── 시간 ───────────────────────────────────────────────────────────── */

export const STEP_MS = 1000 / 60;
export const COUNTDOWN_MS = 4000;

/* ── 몸 ─────────────────────────────────────────────────────────────── */

export const BODY_R = 0.38;
export const ACCEL = 34;
export const DRAG = 6.8;
export const RESTITUTION = 0.35;
export const PLATE_MULT = 0.9;
export const DASH_SPEED = 9;
export const DASH_MS = 200;
export const DASH_CD_MS = 3000;
/** 🌧️ 소나기: 거리 바닥 */
export const WET_ACCEL = 14;
export const WET_DRAG = 2.6;

/* ── 잡기 · 던지기 ───────────────────────────────────────────────────── */

export const REACH = 1.35;
export const FLOOR_REACH = 0.95;
export const HOLD_AHEAD = 0.5;
export const THROW_RANGE = 4.5;
export const THROW_MIN = 1.2;
export const THROW_SPEED = 9;
export const CATCH_R = 0.85;
export const CATCH_GRACE_MS = 140;
/** 떨어진 자리에서 이 안에 받을 수 있는 칸이 있으면 들어간다 */
export const LAND_SNAP = 0.7;

/* ── 🎭 역할 ─────────────────────────────────────────────────────────── */

export type Role = "knife" | "chef" | "server" | "washer" | "none";
export const ROLES: Exclude<Role, "none">[] = ["knife", "chef", "server", "washer"];
export const ROLE_INFO: Record<Role, { emoji: string; name: string; desc: string }> = {
  knife: { emoji: "🔪", name: "칼잡이", desc: "손질 2배 빠름" },
  chef: { emoji: "🍳", name: "불맛 장인", desc: "내가 마지막 재료를 넣으면 25% 빨리 익고 4초 늦게 탐" },
  server: { emoji: "🏃", name: "서빙왕", desc: "15% 빠름 · 돌진 2초마다 · 팁 +20%" },
  washer: { emoji: "🧽", name: "설거지 요정", desc: "설거지·소화 2배 빠름" },
  none: { emoji: "🧑‍🍳", name: "알바", desc: "역할 없음" },
};
export const SERVER_SPEED = 0.15;
export const SERVER_DASH_CD_MS = 2000;
export const SERVER_TIP = 0.2;
export const CHEF_COOK = 1.25;
export const CHEF_BURN_EXTRA_MS = 4000;

/* ── 🚨 돌발 사건 ──────────────────────────────────────────────────── */

export type IncidentKind = "rain" | "gas" | "group" | "cat" | "soldout" | "tv";
export const INCIDENT_FIRST_MS = 25_000;
export const INCIDENT_EVERY_MS = 32_000;
export const INCIDENT_INFO: Record<IncidentKind, { emoji: string; name: string; ms: number; desc: string }> = {
  rain: { emoji: "🌧️", name: "소나기", ms: 12_000, desc: "천막 밖 거리가 미끄러워요 — 서빙할 때 조심!" },
  gas: { emoji: "🔥", name: "화력 약해짐", ms: 10_000, desc: "가스 압력이 떨어져 모든 기구가 절반 속도로 익어요" },
  group: { emoji: "👥", name: "단체 손님", ms: 3000, desc: "메뉴 두 개짜리 단체 주문! 다 내면 +15" },
  cat: { emoji: "🐈", name: "길고양이", ms: 9000, desc: "고양이가 조리대 위 재료를 물고 가요 — 닿으면 떨어뜨려요" },
  soldout: { emoji: "📦", name: "재료 품절", ms: 12_000, desc: "재료 상자 하나가 비었어요 — 배달 오는 중" },
  tv: { emoji: "📺", name: "맛집 촬영", ms: 14_000, desc: "방송 촬영 중! 서빙 팁 2배, 손님이 더 자주 와요" },
};
export const INCIDENT_KINDS = Object.keys(INCIDENT_INFO) as IncidentKind[];
export const CAT_SPEED = 3.2;
export const CAT_R = 0.35;
export const TV_RATE = 1.6;

/* ── ★ 별 ───────────────────────────────────────────────────────────── */

/**
 * 별 기준: 인원별 분당 기준 매출 × 영업 분 × 손님 수 보정 × [★1, ★2, ★3] 비율.
 * 셀프플레이(Lv.5 봇 팀이 ★2와 ★3 사이)로 인원마다 맞췄다 (룰북 §13).
 */
export const STAR_BASE_PER_MIN = [0, 100, 150, 200, 228, 255, 277] as const;
export const STAR_FRACTIONS = [0.45, 0.72, 0.98] as const;
export function starTargets(seatCount: number, seconds: number, level: Level): [number, number, number] {
  const n = Math.max(1, Math.min(MAX_PLAYERS, seatCount));
  const perMin = STAR_BASE_PER_MIN[n] * (level === "easy" ? 0.85 : level === "hard" ? 1.12 : 1);
  const base = (perMin * seconds) / 60;
  return STAR_FRACTIONS.map((f) => Math.round((base * f) / 5) * 5) as [number, number, number];
}
export const STAR_TITLES = ["😵 오늘 장사 망함", "🙂 단골 생김", "😎 동네 맛집", "🏆 전설의 포차"] as const;
