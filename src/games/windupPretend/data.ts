/**
 * 태엽 인형인 척 — 수치와 이름표 (룰북: boardGameRule/태엽인형인척/태엽인형인척.md).
 * 규칙 숫자의 원본은 이 파일이다. 바꾸면 룰북 표도 같이 고칠 것.
 */

export const GAME_ID = "windup-pretend";
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

/* ── 곡: 오르골이 트는 곡마다 태엽 인형 전부가 같은 행동을 한다 ── */

export const TUNES = ["march", "waltz", "bow", "sit", "cheer"] as const;
export type Tune = (typeof TUNES)[number];
export const TUNE_INFO: Record<Tune, { icon: string; name: string; todo: string }> = {
  march: { icon: "🚶", name: "행진", todo: "걸어 다녀요" },
  waltz: { icon: "💃", name: "왈츠", todo: "제자리에서 천천히 돌아요" },
  bow: { icon: "🙇", name: "인사", todo: "꾸벅꾸벅 인사해요" },
  sit: { icon: "🧎", name: "휴식", todo: "바닥에 앉아요" },
  cheer: { icon: "🙌", name: "만세", todo: "두 팔을 번쩍 들어요" },
};

/* ── 장난: 살아 있는 인형이 참지 못하는 버릇. 각각 한 곡에 묻힌다 ── */

export const GAGS = ["chicken", "whirl", "hiccup", "nut", "boogie"] as const;
export type Gag = (typeof GAGS)[number];
export const GAG_INFO: Record<Gag, { icon: string; name: string; cover: Tune; ms: number; desc: string; loud: number }> = {
  chicken: { icon: "🐔", name: "닭걸음", cover: "march", ms: 1900, desc: "날갯짓하며 꼬꼬 — 이 장난만 걸으면서 할 수 있어요", loud: 9 },
  whirl: { icon: "🌀", name: "뱅글뱅글", cover: "waltz", ms: 1700, desc: "팽이처럼 돌아요 — 왈츠 때는 티가 덜 나요", loud: 5 },
  hiccup: { icon: "🫨", name: "딸꾹질", cover: "bow", ms: 1200, desc: "금방 끝나지만 소리가 멀리 들려요", loud: 13 },
  nut: { icon: "🔩", name: "나사 응가", cover: "sit", ms: 1700, desc: "쪼그려 앉아 나사를 퐁! 바닥에 25초 남아요", loud: 6 },
  boogie: { icon: "🕺", name: "들썩춤", cover: "cheer", ms: 2000, desc: "엉덩이를 씰룩씰룩 — 눈에 제일 잘 띄어요", loud: 4 },
};

/* ── 움직임 (m/s) ── */
export const SPEED_WALK = 1.35;
export const SPEED_RUN = 3.3;
export const SPEED_KEEPER = 2.35;
export const BODY_R = 0.34;

/* ── 장난기 게이지 0~100 ── */
export const GAUGE_PER_SEC = 2.4;
/** 달리면 더 빨리 찬다 */
export const GAUGE_RUN_MUL = 2;
/** 이만큼은 차야 장난을 칠 수 있다 */
export const GAUGE_MIN = 30;
export const GAUGE_RELIEF = 45;
/** 꽉 차면 저절로 크게 터진다: 못 움직이고, 별사탕도 없다 */
export const BURST_MS = 4200;

/* ── 별사탕 ── */
export const JARS_LIT = 3;
export const JAR_RANGE = 2.4;
export const candyNeed = (live: number) => live * 2 + 3;
export const NUT_MS = 25_000;

/* ── 시계공 ── */
export const KEY_RANGE = 2.5;
export const KEY_MAX = 4;
export const KEY_REGEN_MS = 11_000;
/** 진짜 태엽 인형을 감았을 때 어질어질 */
export const DIZZY_MS = 1800;
export const KEY_COOL_MS = 700;
export const BELL_LEAD_MS = 450;
export const BELL_MS = 2600;
export const BELL_COOL_MS = 32_000;
/** 라운드 시작: 시계공이 안경을 닦는 동안 흩어진다 */
export const SCATTER_MS = 9000;

/* ── 무대 뒤(잡혔거나 탈출한 사람) ── */
export const PRANK_COOL_MS = 11_000;

export const EXIT_RANGE = 1.5;
export const ROUND_END_MS = 7000;

/* ── 점수 ── */
export const PT_CANDY = 1;
export const PT_ESCAPE = 3;
export const PT_LAST = 1;
export const PT_SWEEP = 2;
/** 인원이 적을수록 한 명 잡는 값이 크다 (전부 잡으면 약 8점) */
export const catchPoints = (live: number) => Math.max(1, Math.round(8 / Math.max(1, live)));

export const ROUND_MINUTES = [2, 3, 4] as const;
export const ROUND_CHOICES = [1, 2, 3, 0] as const;
export const CROWDS = [24, 36, 48] as const;

export interface GameOptions {
  minutes: (typeof ROUND_MINUTES)[number];
  /** 0 = 모두 한 번씩 시계공 */
  rounds: (typeof ROUND_CHOICES)[number];
  crowd: (typeof CROWDS)[number];
}
export const DEFAULT_OPTIONS: GameOptions = { minutes: 3, rounds: 0, crowd: 36 };

export function sanitizeOptions(o: Partial<GameOptions> | undefined | null): GameOptions {
  const pick = <T,>(list: readonly T[], v: unknown, d: T) => (list.includes(v as T) ? (v as T) : d);
  return {
    minutes: pick(ROUND_MINUTES, o?.minutes, DEFAULT_OPTIONS.minutes),
    rounds: pick(ROUND_CHOICES, o?.rounds, DEFAULT_OPTIONS.rounds),
    crowd: pick(CROWDS, o?.crowd, DEFAULT_OPTIONS.crowd),
  };
}
export const roundsFor = (o: GameOptions, seats: number) => (o.rounds === 0 ? seats : o.rounds);
export const timeLimitMs = (o: GameOptions) => o.minutes * 60_000;

/** 같은 편끼리만 보이는 표시 (색 + 모양) */
export const SEAT_COLORS = ["#f59e0b", "#38bdf8", "#f472b6", "#4ade80", "#c084fc", "#f87171"];
export const SEAT_SYMBOLS = ["●", "▲", "■", "◆", "★", "✚"];

export function timeText(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** 작고 빠른 시드 난수 (모든 기기가 같은 값) */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
