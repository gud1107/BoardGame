import { seededRng, shuffle } from "@/lib/rng";
import {
  BELL_COUNT,
  CARDS,
  CLAIM_WINDOW_MS,
  deckFor,
  FLIP_GAP_MS,
  HARD_CAP_MIN,
  INTRO_MS,
  LATENCY_ALLOW_MS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  MIN_RING_MS,
  MONKEY,
  RESHUFFLE_MS,
  REVEAL_MS,
  STALE_GRACE_MS,
  STALL_RING_MS,
  SWIFT_MS,
  TURN_MS,
  WRONG_LOCK_MS,
  type Fruit,
  type Mode,
  type TimeLimit,
} from "./data";

/**
 * 과일 종 땡! 엔진 (룰북 §3~§9). 방장 권위 실시간 — 방장이 20ms마다 `tick`, 입력(뒤집기·종)은 도착하는 대로 `applyAction`.
 * 순수 함수: 벽시계·Math.random을 직접 부르지 않고 `now`를 인자로 받는다. 같은 객체를 돌려주면 "바뀐 것 없음".
 *
 * 공정성 (룰북 §6):
 * - 종을 친 시각은 **각자 기기에서** 잰다 — 지금 테이블(`seq`)이 내 화면에 그려진 순간부터 종을 누른 순간까지(`rt`).
 *   방장은 그 테이블이 바뀐 방장 시각(`changedAt`) + rt 를 "친 시각"으로 보고, 첫 종이 도착하면 {@link CLAIM_WINDOW_MS}
 *   더 기다렸다가 가장 먼저 친 사람에게 준다. 방장 도착 시각보다 {@link LATENCY_ALLOW_MS} 넘게 이르다고 하면 끌어올린다.
 * - 5가 보이는 순간 다음 사람이 뒤집어 버려도, **바로 전 테이블**에 대고 친 종은 {@link STALE_GRACE_MS} 안에 도착하면 그
 *   테이블로 판정한다.
 * - 종이 판정을 기다리는 동안(창이 열린 동안)에는 아무도 뒤집을 수 없다.
 * 숨길 정보는 없다: 뒤집힌 카드만 의미가 있고, 엎어진 더미 순서를 알아도 반응 속도에는 도움이 안 된다.
 */

export type SeatIndex = number;

export interface SeatStats {
  /** 맞게 친 종 (이긴 것) */
  rings: number;
  /** 잘못 친 종 */
  wrongs: number;
  /** 맞게 쳤지만 더 빠른 사람에게 진 횟수 */
  close: number;
  /** 직접 뒤집은 카드 (자동 뒤집기 제외) */
  flips: number;
  /** 종으로 쓸어 온 카드 합 */
  cardsWon: number;
  /** 한 번에 쓸어 온 가장 많은 카드 */
  bigWin: number;
  /** 벌칙으로 나눠 준 카드 */
  given: number;
  rtSum: number;
  /** 가장 빠른 맞은 종 (없으면 0) */
  minRt: number;
  swift: number;
  /** 원숭이로 친 종 */
  monkeys: number;
  /** 한 판 중 가장 많이 가졌던 카드 (엎은 더미 + 펼친 더미) */
  maxHeld: number;
}

export interface Pending {
  seat: SeatIndex;
  /** 방장 시각으로 어림한 종 친 순간 */
  pressAt: number;
  rt: number;
  /** 방장 도착 시각 */
  at: number;
  /** 바로 전 테이블에 대고 친 종 (유예 안에 도착) */
  stale: boolean;
}

/** 종이 울린 이유 — 과일 하나가 딱 5개, 또는 원숭이. */
export type BellReason = { kind: "five"; fruit: Fruit; parts: { seat: SeatIndex; n: number }[] } | { kind: "monkey"; seats: SeatIndex[] };

export interface LastRing {
  seq: number;
  winner: SeatIndex;
  reason: BellReason;
  /** 쓸어 온 카드 수 */
  gained: number;
  rt: number;
  /** 같이 맞게 쳤지만 진 자리 */
  rivals: SeatIndex[];
  /** rivals와 같은 순서로, 이긴 사람보다 몇 ms 늦게 쳤는지 (연출용 — 옛 방장 상태엔 없을 수 있다) */
  rivalGaps?: number[];
  /** 판정에 쓴 테이블 (자리별 맨 위 카드) */
  tops: (number | null)[];
  /** 쓸어 가기 직전 자리별 펼친 더미 장 수 (연출용) */
  piles: number[];
  pot: number;
}

export interface LastWrong {
  seat: SeatIndex;
  at: number;
  /** 카드를 받은 자리 */
  to: SeatIndex[];
}

export interface FlipEvent {
  seq: number;
  seat: SeatIndex;
  card: number;
  auto: boolean;
}

export interface BellState {
  mode: Mode;
  timeLimit: TimeLimit;
  playerCount: number;
  phase: "intro" | "play" | "reveal" | "reshuffle" | "finished";
  phaseAt: number;
  /** 첫 카드를 뒤집을 수 있게 된 방장 시각 */
  startAt: number;
  /** 시간이 다 되는 방장 시각 */
  endAt: number;
  /** 테이블(맨 위 카드들)이 바뀔 때마다 +1 */
  seq: number;
  changedAt: number;
  prevChangedAt: number;
  /** 바로 전 테이블 — 늦게 도착한 종을 판정할 때 쓴다 */
  prevTops: (number | null)[];
  /** 엎은 더미, 맨 위 = 마지막 */
  decks: number[][];
  /** 펼친 더미, 맨 위 = 마지막 */
  piles: number[][];
  /** 나눠 떨어지지 않아 종 아래에 둔 카드 — 처음 종을 맞게 친 사람이 가져간다 */
  pot: number[];
  turn: SeatIndex;
  /** 지금 차례가 시작된 방장 시각 (자동 뒤집기) */
  turnAt: number;
  /** 잘못 친 뒤 종을 못 치는 시각까지 */
  lockUntil: number[];
  /** 마지막으로 직접 뭔가 한 방장 시각 (자리 비움 판정) */
  lastActAt: number[];
  /** 탈락한 순서 */
  outOrder: SeatIndex[];
  pending: Pending[];
  windowEnd: number | null;
  last: LastRing | null;
  lastWrong: LastWrong | null;
  lastFlip: FlipEvent | null;
  /** 카드 섞기에 쓰는 시드 — 바뀔 때마다 다음 값으로 */
  rngSeed: number;
  stats: SeatStats[];
  ranking: SeatIndex[] | null;
  /** 끝난 이유 */
  endReason: "last-one" | "time" | null;
}

export type BellAction = { type: "flip"; seat: SeatIndex } | { type: "ring"; seat: SeatIndex; seq: number; rt?: number };

function emptyStats(): SeatStats {
  return { rings: 0, wrongs: 0, close: 0, flips: 0, cardsWon: 0, bigWin: 0, given: 0, rtSum: 0, minRt: 0, swift: 0, monkeys: 0, maxHeld: 0 };
}

export function createGame(o: { playerCount: number; mode: Mode; timeLimit: TimeLimit; seed: number; now: number; rng: () => number }): BellState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, o.playerCount));
  const deck = shuffle(deckFor(o.mode), o.rng);
  const each = Math.floor(deck.length / n);
  const decks: number[][] = [];
  for (let i = 0; i < n; i++) decks.push(deck.slice(i * each, (i + 1) * each));
  const pot = deck.slice(n * each);
  const startAt = o.now + INTRO_MS;
  const stats = Array.from({ length: n }, emptyStats);
  for (let i = 0; i < n; i++) stats[i].maxHeld = each;
  return {
    mode: o.mode,
    timeLimit: o.timeLimit,
    playerCount: n,
    phase: "intro",
    phaseAt: o.now,
    startAt,
    endAt: startAt + (o.timeLimit === 0 ? HARD_CAP_MIN : o.timeLimit) * 60_000,
    seq: 0,
    changedAt: startAt,
    prevChangedAt: startAt,
    prevTops: Array(n).fill(null),
    decks,
    piles: Array.from({ length: n }, () => []),
    pot,
    turn: Math.floor(o.rng() * n),
    turnAt: startAt,
    lockUntil: Array(n).fill(0),
    lastActAt: Array(n).fill(o.now),
    outOrder: [],
    pending: [],
    windowEnd: null,
    last: null,
    lastWrong: null,
    lastFlip: null,
    rngSeed: Math.floor(o.rng() * 2 ** 31),
    stats,
    ranking: null,
    endReason: null,
  };
}

/* ── 읽기 전용 헬퍼 (파생 상태는 저장하지 않고 매번 계산) ─────────── */

export function isFinished(s: BellState): boolean {
  return s.phase === "finished";
}

export function topOf(pile: readonly number[]): number | null {
  return pile.length ? pile[pile.length - 1] : null;
}

export function tops(s: BellState): (number | null)[] {
  return s.piles.map(topOf);
}

/** 가진 카드 = 엎은 더미 + 펼친 더미. */
export function held(s: BellState, seat: SeatIndex): number {
  return s.decks[seat].length + s.piles[seat].length;
}

export function isOut(s: BellState, seat: SeatIndex): boolean {
  return s.outOrder.includes(seat);
}

export function aliveSeats(s: BellState): SeatIndex[] {
  return Array.from({ length: s.playerCount }, (_, i) => i).filter((i) => !isOut(s, i));
}

/** 과일별 합 (원숭이 제외). */
export function fruitTotals(t: readonly (number | null)[]): number[] {
  const sum = [0, 0, 0, 0];
  for (const c of t) if (c !== null && CARDS[c].fruit !== MONKEY) sum[CARDS[c].fruit] += CARDS[c].n;
  return sum;
}

/** 이 테이블에서 종을 쳐도 되는가 — 원숭이가 보이거나, 한 과일이 딱 5개. 아니면 null. */
export function bellReason(t: readonly (number | null)[]): BellReason | null {
  const monkeys = t.map((c, seat) => (c !== null && CARDS[c].fruit === MONKEY ? seat : -1)).filter((x) => x >= 0);
  if (monkeys.length) return { kind: "monkey", seats: monkeys };
  const sum = fruitTotals(t);
  const fruit = sum.findIndex((v) => v === BELL_COUNT);
  if (fruit < 0) return null;
  const parts = t
    .map((c, seat) => ({ c, seat }))
    .filter((x): x is { c: number; seat: number } => x.c !== null && CARDS[x.c].fruit === fruit)
    .map((x) => ({ seat: x.seat, n: CARDS[x.c].n }));
  return { kind: "five", fruit: fruit as Fruit, parts };
}

export function canFlipSeat(s: BellState, seat: SeatIndex): boolean {
  return !isOut(s, seat) && s.decks[seat].length > 0;
}

/** seat 다음(시계 방향)으로 뒤집을 수 있는 자리. 없으면 null. `includeSelf`면 seat 자신부터 본다. */
export function nextFlipper(s: BellState, seat: SeatIndex, includeSelf = false): SeatIndex | null {
  for (let k = includeSelf ? 0 : 1; k <= s.playerCount; k++) {
    const i = (seat + k) % s.playerCount;
    if (canFlipSeat(s, i)) return i;
  }
  return null;
}

/** 지금 seat가 뒤집을 수 있는가 (차례·간격·판정 대기 모두 확인). */
export function canFlipNow(s: BellState, seat: SeatIndex, now: number): boolean {
  return s.phase === "play" && s.turn === seat && canFlipSeat(s, seat) && s.windowEnd === null && now >= s.changedAt + FLIP_GAP_MS;
}

export function avgRt(st: SeatStats): number | null {
  return st.rings ? Math.round(st.rtSum / st.rings) : null;
}

/**
 * 순위: 살아남은 사람(가진 카드 많은 순) → 탈락한 사람(늦게 탈락한 순).
 * 같으면 잘못 친 종이 적은 순 → 맞게 친 종이 많은 순 → 자리 순.
 */
export function computeRanking(s: BellState): SeatIndex[] {
  const seats = Array.from({ length: s.playerCount }, (_, i) => i);
  const outRank = (seat: number) => {
    const k = s.outOrder.indexOf(seat);
    return k < 0 ? Infinity : k;
  };
  return seats.sort((a, b) => {
    const oa = outRank(a);
    const ob = outRank(b);
    if (oa !== ob) return ob - oa;
    const d = held(s, b) - held(s, a);
    if (d) return d;
    if (s.stats[a].wrongs !== s.stats[b].wrongs) return s.stats[a].wrongs - s.stats[b].wrongs;
    if (s.stats[a].rings !== s.stats[b].rings) return s.stats[b].rings - s.stats[a].rings;
    return a - b;
  });
}

/* ── 내부 상태 전이 ───────────────────────────────────────────────── */

function bumpHeld(stats: SeatStats[], s: Pick<BellState, "decks" | "piles">): SeatStats[] {
  let out = stats;
  for (let i = 0; i < stats.length; i++) {
    const h = s.decks[i].length + s.piles[i].length;
    if (h > stats[i].maxHeld) {
      if (out === stats) out = stats.map((x) => ({ ...x }));
      out[i].maxHeld = h;
    }
  }
  return out;
}

/** 카드가 하나도 없는 자리를 탈락시키고, 한 명만 남으면 끝낸다. */
function settle(s: BellState, now: number): BellState {
  let outOrder = s.outOrder;
  for (let i = 0; i < s.playerCount; i++) {
    if (!outOrder.includes(i) && s.decks[i].length === 0 && s.piles[i].length === 0) outOrder = [...outOrder, i];
  }
  let next = outOrder === s.outOrder ? s : { ...s, outOrder };
  if (next.playerCount - next.outOrder.length <= 1) next = finish(next, now, "last-one");
  return next;
}

function finish(s: BellState, now: number, reason: "last-one" | "time"): BellState {
  const done: BellState = { ...s, phase: "finished", phaseAt: now, pending: [], windowEnd: null, endReason: reason };
  return { ...done, ranking: computeRanking(done) };
}

/** 테이블이 바뀜: seq +1, 바로 전 테이블을 기억. */
function changed(s: BellState, before: (number | null)[], now: number): Pick<BellState, "seq" | "changedAt" | "prevChangedAt" | "prevTops"> {
  return { seq: s.seq + 1, changedAt: now, prevChangedAt: s.changedAt, prevTops: before };
}

function doFlip(s: BellState, seat: SeatIndex, now: number, auto: boolean): BellState {
  const before = tops(s);
  const decks = s.decks.map((d) => d);
  const piles = s.piles.map((p) => p);
  decks[seat] = s.decks[seat].slice(0, -1);
  const card = s.decks[seat][s.decks[seat].length - 1];
  piles[seat] = [...s.piles[seat], card];
  const stats = auto ? s.stats : s.stats.map((x, i) => (i === seat ? { ...x, flips: x.flips + 1 } : x));
  const lastActAt = auto ? s.lastActAt : s.lastActAt.map((t, i) => (i === seat ? now : t));
  const base: BellState = { ...s, decks, piles, stats, lastActAt, ...changed(s, before, now), lastFlip: { seq: s.seq + 1, seat, card, auto } };
  const nxt = nextFlipper(base, seat);
  return { ...base, turn: nxt ?? seat, turnAt: now };
}

/** 첫 판정 창이 닫힘: 가장 먼저 친 사람이 펼친 더미 전부(+ 종 아래 카드)를 가져간다. */
function resolve(s: BellState, now: number): BellState {
  const pend = [...s.pending].sort((a, b) => a.pressAt - b.pressAt || a.at - b.at);
  const win = pend[0];
  const judged = win.stale ? s.prevTops : tops(s);
  // 창에 들어온 종은 모두 판정 테이블에서 조건이 맞은 것뿐이다 (applyAction이 거른다).
  const reason = bellReason(judged)!;
  const collected = [...s.piles.flat(), ...s.pot];
  const rng = seededRng(s.rngSeed);
  const mixed = shuffle(collected, rng);
  const decks = s.decks.map((d, i) => (i === win.seat ? [...mixed, ...d] : d));
  const stats = s.stats.map((x) => ({ ...x }));
  const w = stats[win.seat];
  w.rings++;
  w.cardsWon += collected.length;
  w.bigWin = Math.max(w.bigWin, collected.length);
  w.rtSum += win.rt;
  if (!w.minRt || win.rt < w.minRt) w.minRt = win.rt;
  if (win.rt < SWIFT_MS) w.swift++;
  if (reason.kind === "monkey") w.monkeys++;
  const rivals = pend.slice(1).map((p) => p.seat);
  for (const r of rivals) stats[r].close++;
  const before = tops(s);
  const last: LastRing = {
    seq: s.seq,
    winner: win.seat,
    reason,
    gained: collected.length,
    rt: win.rt,
    rivals,
    rivalGaps: pend.slice(1).map((p) => Math.max(0, Math.round(p.pressAt - win.pressAt))),
    tops: judged,
    piles: s.piles.map((p) => p.length),
    pot: s.pot.length,
  };
  const piles = s.piles.map(() => [] as number[]);
  const next: BellState = {
    ...s,
    decks,
    piles,
    pot: [],
    phase: "reveal",
    phaseAt: now,
    pending: [],
    windowEnd: null,
    last,
    stats: bumpHeld(stats, { decks, piles }),
    rngSeed: Math.floor(rng() * 2 ** 31),
    ...changed(s, before, now),
  };
  return settle(next, now);
}

/** 아무도 뒤집을 카드가 없음: 살아 있는 사람마다 자기 펼친 더미를 섞어 엎는다. */
function reshuffle(s: BellState, now: number): BellState {
  const rng = seededRng(s.rngSeed);
  const decks = s.decks.map((d, i) => (isOut(s, i) ? d : [...shuffle(s.piles[i], rng), ...d]));
  const piles = s.piles.map((p, i) => (isOut(s, i) ? p : []));
  const before = tops(s);
  const next: BellState = { ...s, decks, piles, phase: "reshuffle", phaseAt: now, rngSeed: Math.floor(rng() * 2 ** 31), ...changed(s, before, now) };
  return settle(next, now);
}

/** 판정 창·시간 끝·자동 뒤집기·막힘을 처리. */
export function tick(s: BellState, now: number): BellState {
  if (s.phase === "intro") {
    if (now < s.startAt) return s;
    return { ...s, phase: "play", phaseAt: now, turnAt: now, changedAt: now, prevChangedAt: now, lastActAt: s.lastActAt.map(() => now) };
  }
  if (s.phase === "finished") return s;
  if (s.windowEnd !== null && now >= s.windowEnd) return resolve(s, now);
  if (now >= s.endAt && s.windowEnd === null) return finish(s, now, "time");
  if (s.phase === "reveal" || s.phase === "reshuffle") {
    if (now < s.phaseAt + (s.phase === "reveal" ? REVEAL_MS : RESHUFFLE_MS)) return s;
    const from = s.phase === "reveal" && s.last ? s.last.winner : s.turn;
    const turn = nextFlipper(s, from, true) ?? s.turn;
    return { ...s, phase: "play", phaseAt: now, turn, turnAt: now, changedAt: now };
  }
  // play
  if (s.windowEnd !== null) return s;
  if (!canFlipSeat(s, s.turn)) {
    const nxt = nextFlipper(s, s.turn);
    if (nxt !== null) return { ...s, turn: nxt, turnAt: now };
    // 아무도 뒤집을 수 없음 — 종칠 조건이 보이면 조금 기다린다.
    if (bellReason(tops(s)) && now < s.changedAt + STALL_RING_MS) return s;
    return reshuffle(s, now);
  }
  if (now >= s.turnAt + TURN_MS && now >= s.changedAt + FLIP_GAP_MS) return doFlip(s, s.turn, now, true);
  return s;
}

export function applyAction(s: BellState, a: BellAction, now: number): BellState {
  const seat = a.seat;
  if (!Number.isInteger(seat) || seat < 0 || seat >= s.playerCount) return s;
  if (s.phase !== "play" || isOut(s, seat)) return s;

  if (a.type === "flip") {
    if (!canFlipNow(s, seat, now)) return s;
    return doFlip(s, seat, now, false);
  }

  if (a.type !== "ring") return s;
  if (s.lockUntil[seat] > now || s.pending.some((p) => p.seat === seat)) return s;
  // 어느 테이블에 대고 쳤나: 지금 것, 또는 방금 바뀌기 전 것(유예 안).
  let judged: (number | null)[];
  let base: number;
  const stale = a.seq !== s.seq;
  if (!stale) {
    judged = tops(s);
    base = s.changedAt;
  } else if (a.seq === s.seq - 1 && now - s.changedAt <= STALE_GRACE_MS) {
    judged = s.prevTops;
    base = s.prevChangedAt;
  } else return s; // 지난 테이블 — 벌 없이 버린다.
  const lastActAt = s.lastActAt.map((t, i) => (i === seat ? now : t));

  if (!bellReason(judged)) {
    // 잘못 침: 내 엎은 더미 맨 위에서 다른 살아 있는 사람마다 1장씩 (받은 카드는 그 사람 엎은 더미 맨 아래로).
    const decks = s.decks.map((d) => d);
    const to: SeatIndex[] = [];
    for (let k = 1; k < s.playerCount; k++) {
      const r = (seat + k) % s.playerCount;
      if (isOut(s, r)) continue;
      if (decks[seat].length === 0) break;
      const card = decks[seat][decks[seat].length - 1];
      decks[seat] = decks[seat].slice(0, -1);
      decks[r] = [card, ...decks[r]];
      to.push(r);
    }
    const stats = s.stats.map((x, i) => (i === seat ? { ...x, wrongs: x.wrongs + 1, given: x.given + to.length } : x));
    const lockUntil = s.lockUntil.map((t, i) => (i === seat ? now + WRONG_LOCK_MS : t));
    let next: BellState = { ...s, decks, stats: bumpHeld(stats, { decks, piles: s.piles }), lockUntil, lastActAt, lastWrong: { seat, at: now, to } };
    // 벌칙으로 내 차례 카드가 바닥나면 다음 사람에게 차례가 간다 (tick이 처리).
    next = settle(next, now);
    return next;
  }

  const claimed = base + Math.max(MIN_RING_MS, typeof a.rt === "number" && Number.isFinite(a.rt) ? a.rt : now - base);
  const pressAt = Math.round(Math.min(now, Math.max(claimed, now - LATENCY_ALLOW_MS)));
  return {
    ...s,
    pending: [...s.pending, { seat, pressAt, rt: Math.max(MIN_RING_MS, pressAt - base), at: now, stale }],
    windowEnd: s.windowEnd ?? now + CLAIM_WINDOW_MS,
    lastActAt,
  };
}

/** 남은 시간 (ms, 방장 시각 기준). */
export function timeLeft(s: BellState, hostNow: number): number {
  if (s.phase === "intro") return s.endAt - s.startAt;
  return Math.max(0, s.endAt - hostNow);
}
