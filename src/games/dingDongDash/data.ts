/**
 * 벨튀 대작전 — 규칙 수치와 공용 타입 (룰북: boardGameRule/벨튀대작전/벨튀대작전.md).
 *
 * 단위: 거리 m, 속도 m/s, 시간 ms(시뮬 시각). 수치는 `balance.sim.test.ts` 셀프플레이로 맞췄다.
 * 좌표: 동네는 x ∈ [−HW, HW], z ∈ [−HL, HL]. 벨을 누를 집은 늘 가운데에 있고 문은 +z를 본다.
 */

export const GAME_ID = "ding-dong-dash";
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

export interface GameOptions {
  /** 한 사람이 집주인을 맡는 횟수를 정하는 길이 */
  long: boolean;
  /** 증강을 확인하는 정지 시간 (초) */
  reveal: 4 | 6 | 9;
}
export const DEFAULT_OPTIONS: GameOptions = { long: false, reveal: 6 };

export function sanitizeOptions(o: Partial<GameOptions> | null | undefined): GameOptions {
  return { long: o?.long === true, reveal: o?.reveal === 4 || o?.reveal === 9 ? o.reveal : 6 };
}

/** 한 사람이 집주인을 맡는 횟수. 모두 똑같이 맡아야 공평하다 */
export const lapsFor = (seatCount: number, long: boolean) => (seatCount === 2 ? 2 : 1) * (long ? 2 : 1);

/* ── 자리 색 (색 + 모양으로 구분) ───────────────────────────────────── */

export const SEAT_COLORS = ["#f97316", "#3b82f6", "#22c55e", "#eab308", "#ec4899", "#a78bfa"] as const;
export const SEAT_SYMBOLS = ["●", "▲", "■", "★", "◆", "✚"] as const;

/* ── 시간 ───────────────────────────────────────────────────────────── */

export const STEP_MS = 1000 / 60;
export const PICK_MS = 10_000;
export const PICKED_MS = 1900;
/** 이때까지 아무도 안 누르면 벨이 저절로 울린다 */
export const BELL_AUTO_MS = 6000;
/** 첫 벨 뒤 이만큼은 문을 못 연다 */
export const DOOR_MIN_MS = 1500;
/** 첫 벨 뒤 이만큼 지나면 문이 저절로 열린다 */
export const DOOR_MAX_MS = 10_000;
export const FAKES = 2;
export const FAKE_CD_MS = 1300;
export const SHOUT_MS = 1500;
/** 모두 확인을 눌러도 이만큼은 보여 준다 */
export const REVEAL_MIN_MS = 1500;
export const CHASE_MS = 40_000;
export const RESULT_MS = 6500;
export const LAST_LAP_K = 1.5;

/* ── 몸 ─────────────────────────────────────────────────────────────── */

export const BODY_R = 0.4;
export const RUN = 5.2;
export const SPRINT_K = 1.28;
export const STAMINA = 100;
export const STAM_DRAIN = 30;
export const STAM_REGEN = 15;
/** 다 쓰면 이만큼 찰 때까지 전력질주를 못 한다 */
export const STAM_BACK = 25;
export const SNEAK = 3.4;
export const CHASE = 5.56;
/** 1:1이면 모든 추격이 나에게만 온다 — 집주인이 조금 느리다 */
export const DUEL_K = 0.975;
export const ACCEL = 34;
export const REACH = 1.15;
export const LUNGE = { ms: 290, speed: 10.4, rec: 430, recK: 0.35, cd: 4500, reach: 1.4 } as const;

/* ── 벨 · 배짱 ──────────────────────────────────────────────────────── */

export const BELL_R = 1.9;
export const BELL_FIRST = 10;
export const BELL_PTS = 4;
export const BELL_CD_MS = 850;
/** 문에서 이만큼 안이면 초당 이만큼 */
export const NERVE = [
  { r: 2.3, per: 8 },
  { r: 4.3, per: 4 },
  { r: 6.6, per: 2 },
] as const;
export const YARD_R = 9.5;
/** 문이 벌컥 열리면 이보다 가까운 사람은 여기까지 물러선다 */
export const BUMP_R = 1.9;

/* ── 추격 점수 ──────────────────────────────────────────────────────── */

export const ESCAPE_PTS = 20;
export const SURVIVE_PTS = 10;
export const CATCH_PTS = 25;
/** 잡으면 그 사람 배짱 점수의 절반을 가져온다 */
export const LOOT_K = 0.5;
export const SWEEP_PTS = 20;

/* ── 아지트 ─────────────────────────────────────────────────────────── */

export const HIDE_R = 1.15;
/** 추격이 시작되고 아지트가 열리는 때 (어느 곳이 먼저인지는 판마다 다르다) */
export const HIDE_OPEN_MS = [13_000, 13_000, 22_000] as const;
export const hideCap = (runners: number) => Math.max(1, Math.ceil(runners / 2));
export const HIDE_INFO = [
  { emoji: "🛝", name: "놀이터", color: "#22d3ee" },
  { emoji: "🏪", name: "편의점", color: "#a3e635" },
  { emoji: "🚌", name: "버스 정류장", color: "#f0abfc" },
] as const;

/* ── 쓰레기통 · 함정 ────────────────────────────────────────────────── */

export const BIN_R = 1.5;
export const SLICK = { r: 1.45, ms: 9000, k: 0.5, slow: 1100, again: 2600 } as const;
export const BANANA = { every: 6000, first: 1500, r: 0.75, ms: 14_000, stun: 900 } as const;

/* ── 장소 ───────────────────────────────────────────────────────────── */

export interface PlaceInfo {
  id: number;
  emoji: string;
  name: string;
  owner: string;
  ownerEmoji: string;
  /** 이 집에서 얻고 뺏는 점수의 배율 */
  mult: number;
  /** 집주인 빠르기 배율 */
  speed: number;
  /** 신발 신는 시간 */
  shoes: number;
  /** 문이 덜컹거리고 열리기까지 */
  tell: number;
  reach: number;
  dog: boolean;
  desc: string;
  shout: string;
}

export const PLACES: readonly PlaceInfo[] = [
  { id: 0, emoji: "🏚️", name: "할머니네 골목", owner: "욕쟁이 할머니", ownerEmoji: "👵", mult: 1, speed: 1.02, shoes: 1300, tell: 800, reach: 1.12, dog: false, desc: "신발 신는 데 오래 걸려요. 대신 빗자루가 길어요", shout: "이놈들아, 거기 안 서!!" },
  { id: 1, emoji: "🏋️", name: "원룸촌", owner: "체대생 형", ownerEmoji: "💪", mult: 1.25, speed: 1.07, shoes: 1000, tell: 700, reach: 1, dog: false, desc: "달리기가 빨라요. 골목이 촘촘해 따돌리기는 쉬워요", shout: "오늘 러닝은 너희로 정했다!!" },
  { id: 2, emoji: "🐕", name: "전원주택", owner: "개 키우는 아저씨", ownerEmoji: "🧔", mult: 1.5, speed: 1, shoes: 1050, tell: 700, reach: 1, dog: true, desc: "멍멍이가 같이 쫓아와요. 물리면 느려져요", shout: "뽀삐야, 물어!!" },
  { id: 3, emoji: "🥋", name: "태권도장", owner: "호랑이 관장님", ownerEmoji: "🐯", mult: 1.8, speed: 1.05, shoes: 750, tell: 480, reach: 1.05, dog: false, desc: "문도 빨리 열고 발도 빨라요. 점수가 제일 커요", shout: "차렷!! 전부 엎드려!!" },
];

/* ── 증강 ───────────────────────────────────────────────────────────── */

export type RunnerAug = "shoes" | "lungs" | "banana" | "fence" | "cloak" | "lucky" | "panic" | "brave" | "tiny" | "key";
export type ChaserAug = "slipper" | "legs" | "dog" | "ears" | "arms" | "yell" | "scooter" | "lock" | "tackle";
export type Aug = RunnerAug | ChaserAug;

export const RUNNER_AUGS: readonly RunnerAug[] = ["shoes", "lungs", "banana", "fence", "cloak", "lucky", "panic", "brave", "tiny", "key"];
export const CHASER_AUGS: readonly ChaserAug[] = ["slipper", "legs", "dog", "ears", "arms", "yell", "scooter", "lock", "tackle"];

export const AUG_INFO: Record<Aug, { emoji: string; name: string; desc: string }> = {
  shoes: { emoji: "👟", name: "새 운동화", desc: "달리기가 7% 빨라요" },
  lungs: { emoji: "🫁", name: "강철 폐", desc: "전력질주를 훨씬 오래 해요" },
  banana: { emoji: "🍌", name: "바나나 간식", desc: "달리면 껍질이 저절로 떨어져요. 밟으면 꽈당!" },
  fence: { emoji: "🤸", name: "담치기", desc: "낮은 울타리를 훌쩍 넘어가요" },
  cloak: { emoji: "👻", name: "투명 망토", desc: "가까이 오면 3초 동안 저절로 안 보여요" },
  lucky: { emoji: "🍀", name: "구사일생", desc: "한 번은 잡혀도 쏙 빠져나가요" },
  panic: { emoji: "⚡", name: "위기 본능", desc: "바짝 쫓기면 15% 빨라져요" },
  brave: { emoji: "😤", name: "간 큰 녀석", desc: "도망치면 배짱 점수가 1.4배예요" },
  tiny: { emoji: "🤏", name: "꼬마 몸집", desc: "몸이 작아져 손이 잘 안 닿아요" },
  key: { emoji: "🗝️", name: "비밀 열쇠", desc: "아지트에 3초 먼저 들어가요" },
  slipper: { emoji: "🩴", name: "날아가는 슬리퍼", desc: "슬리퍼가 저절로 날아가요. 맞으면 느려져요" },
  legs: { emoji: "🦵", name: "강철 다리", desc: "달리기가 5% 빨라요" },
  dog: { emoji: "🐕", name: "명견 출동", desc: "멍멍이가 같이 쫓아가요" },
  ears: { emoji: "👂", name: "소머즈 귀", desc: "모두가 어디 있는지 보여요. 투명 망토도 안 통해요" },
  arms: { emoji: "🦾", name: "긴 팔", desc: "손이 35% 더 멀리 닿아요" },
  yell: { emoji: "📢", name: "호통", desc: "8초마다 호통! 가까운 사람은 움찔해요" },
  scooter: { emoji: "🛴", name: "킥보드", desc: "곧게 달리면 점점 빨라져요" },
  lock: { emoji: "🔒", name: "문단속", desc: "아지트가 5초 늦게 열려요" },
  tackle: { emoji: "🏈", name: "태클왕", desc: "덮치기를 두 배 자주 써요" },
};

/** 도망치는 사람이 많으면 쫓는 사람은 증강을 더 받는다 */
export const chaserAugCount = (runners: number) => (runners >= 5 ? 3 : runners >= 3 ? 2 : 1);

export const AUG = {
  shoes: 1.07,
  lungsDrain: 0.55,
  lungsRegen: 1.4,
  panicK: 1.15,
  panicR: 5.5,
  brave: 1.4,
  tiny: 0.68,
  keyMs: 3000,
  legs: 1.05,
  arms: 1.35,
  scooterK: 1.11,
  scooterAfter: 1100,
  lockMs: 5000,
  tackleCd: 0.5,
} as const;
export const CLOAK = { r: 6, ms: 3200, cd: 13_000 } as const;
export const LUCKY = { stun: 1200, safe: 1400 } as const;
export const SLIPPER = { every: 4600, first: 2200, range: 10, speed: 13, r: 0.75, k: 0.55, slow: 1300 } as const;
export const YELL = { every: 8000, first: 3000, r: 7.5, k: 0.55, slow: 1000 } as const;
export const DOG = { speed: 6.1, r: 0.85, k: 0.52, slow: 1200, rest: 3600, first: 1500 } as const;
