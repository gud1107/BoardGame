/**
 * 과일 종 땡! (fruit-bell) 숫자·표 — 룰북 boardGameRule/과일종땡/과일종땡.md 와 같은 값.
 * 엔진·봇·보드·3D·룰북 모달이 모두 여기서 읽어서 서로 어긋나지 않는다.
 *
 * 자체 구성: 과일 4종(사과·바나나·포도·귤), 과일마다 1개×4 · 2개×4 · 3개×3 · 4개×2 · 5개×1 = 14장, 모두 56장.
 * 🐒 원숭이 소동 모드는 원숭이 카드 4장을 더해 60장.
 */

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

export type Mode = "classic" | "monkey";

export const MODE_INFO: Record<Mode, { emoji: string; label: string; short: string }> = {
  classic: { emoji: "🔔", label: "정석", short: "펼친 카드들 중 한 과일이 딱 5개가 되면 종을 쳐요" },
  monkey: { emoji: "🐒", label: "원숭이 소동", short: "정석 규칙 + 원숭이 카드 4장 — 원숭이가 보이면 과일과 상관없이 종을 쳐요" },
};

/** 판 길이 (분). 0 = 끝까지 (한 명만 남을 때까지, 최대 {@link HARD_CAP_MIN}분). */
export const TIME_LIMITS = [3, 5, 8, 0] as const;
export type TimeLimit = (typeof TIME_LIMITS)[number];
export const HARD_CAP_MIN = 15;
export function timeLimitLabel(t: TimeLimit): string {
  return t === 0 ? "끝까지" : `${t}분`;
}

export type Fruit = 0 | 1 | 2 | 3;
export const FRUITS: Fruit[] = [0, 1, 2, 3];
export const FRUIT_NAMES = ["사과", "바나나", "포도", "귤"] as const;
export const FRUIT_EMOJI = ["🍎", "🍌", "🍇", "🍊"] as const;
/** 카드 테두리·점수판 색 (모양으로도 구분되므로 색은 보조). */
export const FRUIT_COLORS = ["#e2453c", "#f2c230", "#7b4bb7", "#f58a1f"] as const;
export const MONKEY = -1;

/** 종을 치는 과일 수. */
export const BELL_COUNT = 5;

export interface CardDef {
  /** 0~3 과일, -1 원숭이 */
  fruit: Fruit | typeof MONKEY;
  /** 과일 수 (원숭이는 0) */
  n: number;
}

/** 과일마다 장 수: 1개 4장, 2개 4장, 3개 3장, 4개 2장, 5개 1장. */
export const COUNT_COPIES: Record<number, number> = { 1: 4, 2: 4, 3: 3, 4: 2, 5: 1 };
export const MONKEY_CARDS = 4;

function buildCards(): CardDef[] {
  const out: CardDef[] = [];
  for (const fruit of FRUITS) for (let n = 1; n <= 5; n++) for (let k = 0; k < COUNT_COPIES[n]; k++) out.push({ fruit, n });
  for (let k = 0; k < MONKEY_CARDS; k++) out.push({ fruit: MONKEY, n: 0 });
  return out;
}

/** 카드 번호 → 내용. 0~55 과일, 56~59 원숭이. */
export const CARDS: CardDef[] = buildCards();
export const FRUIT_CARD_COUNT = CARDS.length - MONKEY_CARDS;

export function deckFor(mode: Mode): number[] {
  const n = mode === "monkey" ? CARDS.length : FRUIT_CARD_COUNT;
  return Array.from({ length: n }, (_, i) => i);
}

export function isMonkey(card: number): boolean {
  return CARDS[card].fruit === MONKEY;
}

/* ── 시간 (ms) ─────────────────────────────────────────────────────── */

/** 판 시작 전 3·2·1. */
export const INTRO_MS = 3000;
/** 테이블이 바뀐 뒤 다음 카드를 뒤집을 수 있기까지 — 너무 빨리 넘겨 5를 지나쳐 버리지 않게. */
export const FLIP_GAP_MS = 450;
/** 내 차례에 이만큼 안 뒤집으면 자동으로 뒤집힌다. */
export const TURN_MS = 4000;
/** 첫 종이 방장에게 도착한 뒤, 더 빨리 쳤지만 늦게 도착한 종을 기다리는 시간. */
export const CLAIM_WINDOW_MS = 350;
/** 내 기기 반응 시간을 믿어 주는 한도 (핑은 빼 주되, 거짓으로 줄여 보내는 효과를 이 안으로 묶는다). */
export const LATENCY_ALLOW_MS = 700;
/** 사람이 카드를 보고 종을 치는 가장 빠른 시간 — 이보다 짧은 값은 이 값으로 친다. */
export const MIN_RING_MS = 250;
/**
 * 바로 전 테이블에 대고 친 종도 이 안에 도착하면 그 테이블로 판정한다 — 5가 보이는 순간 다음 사람이 뒤집어
 * 버려도, 이미 친 사람은 억울하지 않게.
 */
export const STALE_GRACE_MS = 350;
/** 잘못 친 뒤 다시 칠 수 없는 시간. */
export const WRONG_LOCK_MS = 1000;
/** 종 결과(카드 쓸어 가기)를 보여 주는 시간. */
export const REVEAL_MS = 1500;
/** 아무도 뒤집을 카드가 없을 때 섞기 연출 시간. */
export const RESHUFFLE_MS = 1400;
/** 아무도 뒤집을 카드가 없는데 종칠 조건이 보이면 이만큼 기다렸다가 섞는다. */
export const STALL_RING_MS = 3000;
/** 이보다 빨리 맞게 치면 ⚡ 번개 손 (기록용). */
export const SWIFT_MS = 600;
/** 자리 비움 투표 — 이만큼 아무것도 안 하면 (자동 뒤집기는 치지 않음). */
export const IDLE_MS = 45_000;
/** 남은 시간이 이보다 적으면 BGM이 급해지고 초읽기 소리. */
export const HURRY_MS = 30_000;

export const SEAT_COLORS = ["#ef4444", "#3b82f6", "#22c55e", "#eab308", "#a855f7", "#06b6d4"];
/** 색만으로 구분하지 않도록 이름표에 붙는 모양 기호. */
export const SEAT_SYMBOLS = ["●", "■", "▲", "◆", "★", "✚"];

/* ── 카드 그림 배치 ────────────────────────────────────────────────── */

/** 카드(가로 1 × 세로 1.5) 안 과일 위치, 0~1 비율. 주사위 눈처럼 수를 한눈에 셀 수 있게. */
export const PIP_LAYOUT: Record<number, [number, number][]> = {
  1: [[0.5, 0.5]],
  2: [
    [0.5, 0.27],
    [0.5, 0.73],
  ],
  3: [
    [0.5, 0.2],
    [0.5, 0.5],
    [0.5, 0.8],
  ],
  4: [
    [0.29, 0.27],
    [0.71, 0.27],
    [0.29, 0.73],
    [0.71, 0.73],
  ],
  5: [
    [0.29, 0.2],
    [0.71, 0.2],
    [0.5, 0.5],
    [0.29, 0.8],
    [0.71, 0.8],
  ],
};
/** 과일 그림 크기 (카드 가로 대비). */
export const PIP_SIZE: Record<number, number> = { 1: 0.62, 2: 0.5, 3: 0.4, 4: 0.4, 5: 0.36 };

/** 카드 설명 글 (스크린리더·로그). */
export function cardLabel(card: number): string {
  const c = CARDS[card];
  return c.fruit === MONKEY ? "원숭이" : `${FRUIT_NAMES[c.fruit]} ${c.n}개`;
}
