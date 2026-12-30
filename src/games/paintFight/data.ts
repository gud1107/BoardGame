/**
 * 물감 총싸움 — 규칙 수치와 공용 타입 (룰북: boardGameRule/물감총싸움/물감총싸움.md).
 *
 * 단위: 거리 m, 속도 m/s, 시간 ms(시뮬 시각). 수치는 `balance.sim.test.ts` 셀프플레이로 맞췄다.
 * 좌표: 마당은 x ∈ [−hw, hw], z ∈ [−hl, hl]. 0팀(🍊 귤)은 z > 0 쪽, 1팀(🫐 블루베리)은 z < 0 쪽에서 나온다. 높이 y는 땅 = 0.
 */

export const GAME_ID = "paint-fight";
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;

export interface GameOptions {
  /** 판 수 (과반을 먼저 이긴 팀이 승리) */
  rounds: 1 | 3 | 5;
  /** 한 판 시간 (초) */
  secs: 60 | 90 | 120;
  /** 🌧️ 물감 먹구름 (필살기) */
  specials: boolean;
}

export const DEFAULT_OPTIONS: GameOptions = { rounds: 3, secs: 90, specials: true };

export function sanitizeOptions(o: Partial<GameOptions> | null | undefined): GameOptions {
  const rounds = o?.rounds === 1 || o?.rounds === 5 ? o.rounds : 3;
  const secs = o?.secs === 60 || o?.secs === 120 ? o.secs : 90;
  return { rounds, secs, specials: o?.specials !== false };
}

/* ── 팀 ─────────────────────────────────────────────────────────────── */

/** 주황 · 파랑: 적록 색각 이상에서도 갈리는 짝. 바닥에는 무늬(물방울 · 빗금)도 같이 깔린다 */
export const TEAM_COLORS = ["#ff7a1a", "#3f5bff"] as const;
/** 어두운 판 위 글자용 (파랑은 조금 밝게) */
export const TEAM_TEXT = ["#ffa45c", "#8fa2ff"] as const;
export const TEAM_NAMES = ["귤팀", "블루베리팀"] as const;
export const TEAM_EMOJI = ["🍊", "🫐"] as const;
export const TEAM_SYMBOLS = ["●", "▲"] as const;
export const TEAM_PATTERN = ["물방울 무늬", "빗금 무늬"] as const;

export const teamOf = (seat: number) => seat % 2;
export const sideSign = (team: number) => (team === 0 ? 1 : -1);

/* ── 시간 ───────────────────────────────────────────────────────────── */

export const STEP_MS = 1000 / 60;
export const COUNTDOWN_FIRST_MS = 5000;
export const COUNTDOWN_MS = 3500;
export const ROUND_END_MS = 8500;
/** 막판 스퍼트: 물감이 빨리 차고 필살기가 빨리 모인다 */
export const FINAL_MS = 30_000;
export const FINAL_K = 1.5;
/** 끝나기 이만큼 전부터 점수를 가린다 */
export const HIDE_MS = 20_000;

/* ── 몸 ─────────────────────────────────────────────────────────────── */

export const BODY_R = 0.42;
export const HP = 100;
/** 이만큼 안 맞으면 물감이 마르기(체력 회복) 시작 */
export const REGEN_AFTER_MS = 2000;
export const REGEN_PER_S = 30;
export const SPEED = 5;
export const SPEED_OWN = 5.7;
export const SPEED_ENEMY = 2.7;
export const SPEED_SLIDE = 9;
export const ACCEL = 42;
/** 우리 색을 벗어나도 이만큼은 미끄러진다 */
export const SLIDE_COAST_MS = 200;
export const RESPAWN_MS = 4000;
export const RESPAWN_SAFE_MS = 1600;

/** 적은 쪽 팀 보정: 빨리 돌아오고, 물감이 빨리 차고, 조금 넓게 칠한다 */
export const SMALL_TEAM_RESPAWN_K = 0.52;
export const SMALL_TEAM_REFILL_K = 1.3;
/** 인원 비율(많은 쪽 ÷ 적은 쪽)에 따라 칠하는 반지름을 키운다 */
export const smallTeamRadiusK = (mine: number, enemy: number) => (mine >= enemy ? 1 : 1 + 0.72 * (enemy / Math.max(1, mine) - 1) ** 1.25);

/* ── 물감통 ─────────────────────────────────────────────────────────── */

export const INK = 100;
export const REFILL_STAND = 12;
export const REFILL_ENEMY = 4;
export const REFILL_SLIDE = 55;
/** 쏜 뒤 이만큼은 안 찬다 */
export const REFILL_WAIT_MS = 350;

/* ── 도구 ───────────────────────────────────────────────────────────── */

export type Weapon = "gun" | "roller" | "bucket";
export const WEAPONS: readonly Weapon[] = ["gun", "roller", "bucket"];
export const isWeapon = (v: unknown): v is Weapon => typeof v === "string" && (WEAPONS as readonly string[]).includes(v);
export const WEAPON_KEY = "paint-fight:weapon";

export const WEAPON_INFO: Record<Weapon, { emoji: string; name: string; desc: string; how: string }> = {
  gun: { emoji: "🔫", name: "물총", desc: "멀리, 꾸준히", how: "누르고 있으면 계속 나가요. 멀리까지 닿고 다루기 쉬워요." },
  roller: { emoji: "🖌️", name: "롤러", desc: "넓게 칠하기", how: "누른 채 달리면 넓게 칠해요. 앞에 있는 상대는 롤러에 깔려요!" },
  bucket: { emoji: "🪣", name: "바가지", desc: "벽 너머로 촤악", how: "느리지만 한 번에 넓게 쏟아요. 낮은 벽을 넘어가요." },
};

export const GRAVITY = 16;
export const MUZZLE_Y = 1.0;
/** 총구가 몸 가운데에서 앞으로 나온 거리 */
export const MUZZLE_D = 0.55;
export const RANGE_MIN = 2;

export const GUN = { every: 105, cost: 1.05, dmg: 26, range: 9.5, r: 0.74, spread: 0.055 } as const;
export const BUCKET = { every: 640, cost: 7.5, dmg: 34, range: 7.4, r: 0.92, blobs: 7, spread: 0.2, cap: 2 } as const;
export const ROLLER = { flick: 5, flickCost: 6, flickDmg: 34, flickRange: 4, flickR: 0.8, flickCd: 700, half: 1.05, r: 0.63, reach: 0.75, dmg: 100, cost: 1.25, speed: 5.15, minSpeed: 1.6 } as const;

export const rangeOf = (w: Weapon) => (w === "gun" ? GUN.range : w === "bucket" ? BUCKET.range : ROLLER.flickRange);

/** 사거리 R로 쏠 때 나는 시간(초). 물총은 낮고 빠르게, 바가지는 벽을 넘게, 풍선은 더 높이 */
export type BallKind = 0 | 1 | 2;
export function flightTime(kind: BallKind, range: number): number {
  if (kind === 0) return 0.17 + range * 0.034;
  if (kind === 1) return 0.36 + range * 0.05;
  return 0.45 + range * 0.052;
}

/* ── 풍선 · 먹구름 ─────────────────────────────────────────────────── */

export const BOMB = { cost: 55, range: 10, r: 2.35, dmgR: 2.3, coreR: 1.15, core: 100, edge: 45, cd: 900 } as const;
/** 필살기 게이지(0~100)가 다 찬 값 */
export const SPECIAL_FULL = 100;
/** 필살기를 채우는 데 필요한 새로 칠한 칸 수 */
export const SPECIAL_NEED = 720;
/** 흠뻑 젖으면 모은 필살기가 이만큼 남는다 */
export const SPECIAL_KEEP = 0.6;
export const RAIN = { r: 2.7, ms: 5500, drift: 1.1, range: 9, every: 85, dropR: 0.72, dps: 26 } as const;

/** 상대를 흠뻑 적신 자리에 튀는 물감 */
export const KO_SPLASH_R = 2.0;

/* ── 마당 ───────────────────────────────────────────────────────────── */

export const CELL = 0.5;
export const BASE_R = 2.3;
/** 5명부터 넓은 마당 */
export const sizeFor = (seatCount: number) => (seatCount >= 5 ? { hw: 12, hl: 17 } : { hw: 9, hl: 12.5 });
/** 한 칸의 넓이 (㎡) */
export const CELL_M2 = CELL * CELL;
