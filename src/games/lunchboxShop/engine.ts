import { seededRng, shuffle } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 도시락 가게 (Lunchbox Shop) — original 2-7p simultaneous card draft.
 * Rules: boardGameRule/도시락가게/도시락가게.md.
 *
 * Three rounds (아침·점심·저녁 장사). Each round everyone gets a hand of 반찬
 * cards; everyone at once keeps one card in their lunchbox tray and passes
 * the rest on (left in rounds 1 and 3, right in round 2). The last card of a
 * hand is kept automatically. When the hands run out the trays are scored
 * and cleared. Five 반찬 come in the five 오방색 colours and each scores by its
 * own rule; a full five-colour set is a bonus, and 📝 order cards are a bet
 * on what you will still collect. Pure + deterministic for lockstep: all
 * randomness is `state.rng`.
 */

export type SeatIndex = number;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 7;
export const ROUNDS = 3;
/** hand size by player count */
export const handSizeFor = (playerCount: number) => (playerCount <= 2 ? 10 : playerCount <= 4 ? (playerCount === 3 ? 9 : 8) : 7);
/** the first two picks of the game get extra time so a first-timer can read the cards */
export const FIRST_PICK_MS = 45_000;
export const PICK_MS = 25_000;
export const pickMs = (round: number, pick: number) => (round === 1 && pick <= 2 ? FIRST_PICK_MS : PICK_MS);

export type Food = "kimchi" | "egg" | "namul" | "bulgogi" | "rice";
export const FOOD_IDS: readonly Food[] = ["kimchi", "egg", "namul", "bulgogi", "rice"];
export type Dish = Food | "order";

export const DISHES: Record<Dish, { emoji: string; name: string; colorName: string; color: string; short: string; rule: string }> = {
  kimchi: { emoji: "🌶️", name: "김치", colorName: "빨강", color: "#ef4444", short: "1~2장 1점씩 · 3장부터 장당 3점", rule: "1장 1점, 2장 2점. 3장 이상 모이면 '잘 익은 김치' — 장당 3점(3장 9점, 4장 12점…)." },
  egg: { emoji: "🍳", name: "계란말이", colorName: "노랑", color: "#facc15", short: "장당 2점", rule: "언제나 장당 2점. 무난하고 안전한 반찬." },
  namul: { emoji: "🥬", name: "나물", colorName: "초록", color: "#22c55e", short: "장당 1점 · 불고기와 짝 +3", rule: "장당 1점. 🍖 불고기 1장과 나물 1장이 '고기+채소' 짝이 되면 짝마다 +3점." },
  bulgogi: { emoji: "🍖", name: "불고기", colorName: "검정", color: "#57534e", short: "장당 2점 · 나물과 짝 +3", rule: "장당 2점. 🥬 나물과 1:1로 짝지으면 짝마다 +3점(나물 쪽 짝 보너스와 같은 것 — 한 번만 받아요)." },
  rice: { emoji: "🍙", name: "주먹밥", colorName: "흰색", color: "#e5e7eb", short: "가장 많으면 +6 · 2등 +3", rule: "주먹밥 자체는 0점. 라운드 끝에 주먹밥이 가장 많은 사람 +6, 두 번째로 많은 사람 +3(3인 이상, 1장 이상일 때). 동점이면 나눠 가져요(내림)." },
  order: { emoji: "📝", name: "주문서", colorName: "없음", color: "#a78bfa", short: "적힌 반찬을 모으면 +5 · 못 모으면 −2", rule: "카드에 적힌 반찬을 라운드 끝까지 모두 모으면 +5점, 못 모으면 −2점. 같은 반찬을 여러 주문서에 함께 써도 돼요." },
};

export type OrderId = 0 | 1 | 2 | 3 | 4 | 5;
/** what each 📝 order asks for (counts of each food) */
export const ORDERS: Record<OrderId, Partial<Record<Food, number>>> = {
  0: { kimchi: 2, bulgogi: 1 },
  1: { egg: 2, namul: 1 },
  2: { rice: 2, kimchi: 1 },
  3: { namul: 2, egg: 1 },
  4: { bulgogi: 2, rice: 1 },
  5: { kimchi: 1, egg: 1, namul: 1, rice: 1 },
};
export const ORDER_IDS = Object.keys(ORDERS).map(Number) as OrderId[];
export const orderText = (o: OrderId) =>
  FOOD_IDS.filter((f) => ORDERS[o][f])
    .map((f) => DISHES[f].emoji.repeat(ORDERS[o][f]!))
    .join(" ");

/** Numbers tuned by self-play (rulebook §8). */
export const TUNING = {
  egg: 2,
  kimchiLow: 1,
  kimchiRipeAt: 3,
  kimchiRipe: 3,
  namul: 1,
  bulgogi: 2,
  pairBonus: 3,
  riceFirst: 6,
  riceSecond: 3,
  setBonus: 6,
  orderDone: 5,
  orderFail: -2,
};

/** cards of each kind in the (per-round, reshuffled) deck */
export const DECK: Record<Dish, number> = { kimchi: 14, egg: 14, namul: 14, bulgogi: 12, rice: 14, order: 6 };

export interface Card {
  id: number;
  dish: Dish;
  order?: OrderId;
}

// ───────────────────────── scoring ─────────────────────────

export type Counts = Record<Food, number>;
export const countFoods = (tray: readonly Card[]): Counts => {
  const c: Counts = { kimchi: 0, egg: 0, namul: 0, bulgogi: 0, rice: 0 };
  for (const x of tray) if (x.dish !== "order") c[x.dish]++;
  return c;
};
export const kimchiPoints = (n: number) => (n >= TUNING.kimchiRipeAt ? n * TUNING.kimchiRipe : n * TUNING.kimchiLow);
export const orderMet = (o: OrderId, c: Counts) => FOOD_IDS.every((f) => c[f] >= (ORDERS[o][f] ?? 0));

export interface TrayScore {
  kimchi: number;
  egg: number;
  namul: number;
  bulgogi: number;
  pairs: number;
  pairPoints: number;
  rice: number;
  sets: number;
  setPoints: number;
  orders: { order: OrderId; met: boolean }[];
  orderPoints: number;
  total: number;
}

/**
 * Rice majority prize for every seat given every tray's rice count.
 * Tied firsts split the first prize (no second prize then); tied seconds split the second.
 */
export function ricePrizes(riceCounts: readonly number[]): number[] {
  const out = riceCounts.map(() => 0);
  const positive = [...new Set(riceCounts.filter((n) => n > 0))].sort((a, b) => b - a);
  if (!positive.length) return out;
  const firsts = riceCounts.map((n, i) => (n === positive[0] ? i : -1)).filter((i) => i >= 0);
  for (const i of firsts) out[i] = Math.floor(TUNING.riceFirst / firsts.length);
  if (firsts.length === 1 && riceCounts.length >= 3 && positive.length > 1) {
    const seconds = riceCounts.map((n, i) => (n === positive[1] ? i : -1)).filter((i) => i >= 0);
    for (const i of seconds) out[i] = Math.floor(TUNING.riceSecond / seconds.length);
  }
  return out;
}

/** Score one tray; `rice` is this seat's majority prize (see `ricePrizes`). */
export function scoreTray(tray: readonly Card[], rice: number): TrayScore {
  const c = countFoods(tray);
  const pairs = Math.min(c.namul, c.bulgogi);
  const sets = Math.min(...FOOD_IDS.map((f) => c[f]));
  const orders = tray.filter((x) => x.dish === "order").map((x) => ({ order: x.order!, met: orderMet(x.order!, c) }));
  const s = {
    kimchi: kimchiPoints(c.kimchi),
    egg: c.egg * TUNING.egg,
    namul: c.namul * TUNING.namul,
    bulgogi: c.bulgogi * TUNING.bulgogi,
    pairs,
    pairPoints: pairs * TUNING.pairBonus,
    rice,
    sets,
    setPoints: sets * TUNING.setBonus,
    orders,
    orderPoints: orders.reduce((a, o) => a + (o.met ? TUNING.orderDone : TUNING.orderFail), 0),
    total: 0,
  };
  s.total = s.kimchi + s.egg + s.namul + s.bulgogi + s.pairPoints + s.rice + s.setPoints + s.orderPoints;
  return s;
}

/** Every seat's score for the given trays (rice majority compares across trays). */
export function scoreAll(trays: readonly (readonly Card[])[]): TrayScore[] {
  const prizes = ricePrizes(trays.map((t) => countFoods(t).rice));
  return trays.map((t, i) => scoreTray(t, prizes[i]));
}

// ───────────────────────── state ─────────────────────────

export type LogKind = "round" | "reveal" | "timeout" | "score" | "end";
export interface LogEntry {
  seq: number;
  kind: LogKind;
  seat: SeatIndex;
  round?: number;
  dish?: Dish;
  n?: number;
}

export type Phase = "draft" | "gameOver";

export interface LunchState {
  playerCount: number;
  phase: Phase;
  round: number;
  /** 1-based pick number within the round */
  pick: number;
  /** bumps on every pick resolution ??actions carry it so a stale tap can't land on the next pick */
  step: number;
  /** hands[seat] = the hand that seat is holding right now */
  hands: Card[][];
  /** this round's kept cards */
  trays: Card[][];
  /** card id each seat chose this pick (applied when everyone is in) */
  chosen: (number | null)[];
  /** the card each seat kept on the last resolved pick (revealed to all) */
  lastKept: (Card | null)[];
  /** finished rounds' trays and scores, kept for the round summary + final panel */
  history: { trays: Card[][]; scores: TrayScore[] }[];
  totals: number[];
  rng: number;
  seq: number;
  log: LogEntry[];
  statTally: StatTally;
}

export type EngineAction =
  | { type: "pick"; seat: SeatIndex; step: number; cardId: number }
  | { type: "timeout"; seat: SeatIndex; step: number };

const LOG_KEEP = 120;

export function isStateSyncStale(current: LunchState | null, synced: LunchState): boolean {
  if (!current) return false;
  return synced.seq < current.seq;
}

function log(s: LunchState, e: Omit<LogEntry, "seq">) {
  s.seq++;
  s.log.push({ seq: s.seq, ...e });
  if (s.log.length > LOG_KEEP) s.log.splice(0, s.log.length - LOG_KEEP);
}

/** Pass direction this round: +1 = to the next seat (left), ?? = to the previous seat (right). */
export const passDir = (round: number) => (round % 2 === 1 ? 1 : -1);
export const passTarget = (state: { playerCount: number; round: number }, seat: SeatIndex) => (seat + passDir(state.round) + state.playerCount) % state.playerCount;

function buildDeck(): Omit<Card, "id">[] {
  const out: Omit<Card, "id">[] = [];
  for (const f of FOOD_IDS) for (let i = 0; i < DECK[f]; i++) out.push({ dish: f });
  for (let i = 0; i < DECK.order; i++) out.push({ dish: "order", order: ORDER_IDS[i % ORDER_IDS.length] });
  return out;
}

function deal(s: LunchState) {
  const rng = seededRng(s.rng);
  s.rng = (s.rng + 0x6d2b79f5 * (s.round + 1)) | 0;
  const deck = shuffle(buildDeck(), rng);
  const n = handSizeFor(s.playerCount);
  let id = s.round * 1000;
  s.hands = Array.from({ length: s.playerCount }, (_, seat) => deck.slice(seat * n, seat * n + n).map((c) => ({ ...c, id: id++ })));
  s.trays = Array.from({ length: s.playerCount }, () => []);
  s.chosen = s.hands.map(() => null);
  s.lastKept = s.hands.map(() => null);
  s.pick = 1;
}

export function startGame(playerCount: number, seed: number): LunchState {
  const s: LunchState = {
    playerCount,
    phase: "draft",
    round: 1,
    pick: 1,
    step: 1,
    hands: [],
    trays: [],
    chosen: [],
    lastKept: [],
    history: [],
    totals: Array.from({ length: playerCount }, () => 0),
    rng: (seed ^ 0x51ab3c6d) | 0,
    seq: 0,
    log: [],
    statTally: {},
  };
  deal(s);
  log(s, { kind: "round", seat: -1, round: 1 });
  return s;
}

function clone(state: LunchState): LunchState {
  return {
    ...state,
    hands: state.hands.map((h) => [...h]),
    trays: state.trays.map((t) => [...t]),
    chosen: [...state.chosen],
    lastKept: [...state.lastKept],
    history: [...state.history],
    totals: [...state.totals],
    log: [...state.log],
  };
}

export function pendingSeats(state: LunchState): SeatIndex[] {
  if (state.phase !== "draft") return [];
  const out: SeatIndex[] = [];
  state.chosen.forEach((c, seat) => {
    if (c === null) out.push(seat);
  });
  return out;
}

export function isLegal(state: LunchState, a: EngineAction): boolean {
  if (state.phase !== "draft" || a.step !== state.step) return false;
  if (!Number.isInteger(a.seat) || a.seat < 0 || a.seat >= state.playerCount) return false;
  if (state.chosen[a.seat] !== null) return false;
  if (a.type === "timeout") return true;
  return state.hands[a.seat].some((c) => c.id === a.cardId);
}

export function applyAction(state: LunchState, action: EngineAction): LunchState {
  if (!isLegal(state, action)) return state;
  const s = clone(state);
  if (action.type === "timeout") {
    log(s, { kind: "timeout", seat: action.seat });
    s.chosen[action.seat] = autoPick(s, action.seat);
  } else {
    s.chosen[action.seat] = action.cardId;
  }
  s.seq++;
  if (pendingSeats(s).length === 0) resolvePick(s);
  return s;
}

function keep(s: LunchState, seat: SeatIndex, cardId: number) {
  const hand = s.hands[seat];
  const idx = hand.findIndex((c) => c.id === cardId);
  const [card] = hand.splice(idx, 1);
  s.trays[seat].push(card);
  s.lastKept[seat] = card;
  s.statTally = tallyAdd(s.statTally, seat, "picks");
  log(s, { kind: "reveal", seat, dish: card.dish, round: s.round });
}

function resolvePick(s: LunchState) {
  s.chosen.forEach((id, seat) => keep(s, seat, id!));
  // pass the hands on
  const n = s.playerCount;
  const passed: Card[][] = Array.from({ length: n }, () => []);
  s.hands.forEach((h, seat) => (passed[passTarget(s, seat)] = h));
  s.hands = passed;
  s.pick++;
  // the last card of a hand is kept automatically
  if (s.hands.every((h) => h.length === 1)) {
    s.hands.forEach((h, seat) => {
      const card = h.pop()!;
      s.trays[seat].push(card);
      s.statTally = tallyAdd(s.statTally, seat, "picks");
    });
  }
  s.chosen = s.hands.map(() => null);
  s.step++;
  if (s.hands.every((h) => h.length === 0)) scoreRound(s);
}

function scoreRound(s: LunchState) {
  const scores = scoreAll(s.trays);
  scores.forEach((sc, seat) => {
    s.totals[seat] += sc.total;
    const c = countFoods(s.trays[seat]);
    s.statTally = tallyMax(s.statTally, seat, "maxRound", sc.total);
    if (sc.sets) s.statTally = tallyAdd(s.statTally, seat, "sets", sc.sets);
    if (c.kimchi >= TUNING.kimchiRipeAt) s.statTally = tallyAdd(s.statTally, seat, "ripeKimchi");
    if (sc.pairs) s.statTally = tallyAdd(s.statTally, seat, "pairs", sc.pairs);
    if (sc.rice >= TUNING.riceFirst) s.statTally = tallyAdd(s.statTally, seat, "riceKing");
    const done = sc.orders.filter((o) => o.met).length;
    if (done) s.statTally = tallyAdd(s.statTally, seat, "ordersDone", done);
    if (sc.orders.length - done) s.statTally = tallyAdd(s.statTally, seat, "ordersFailed", sc.orders.length - done);
    log(s, { kind: "score", seat, round: s.round, n: sc.total });
  });
  s.history = [...s.history, { trays: s.trays.map((t) => [...t]), scores }];
  if (s.round >= ROUNDS) {
    s.phase = "gameOver";
    s.step++;
    log(s, { kind: "end", seat: -1 });
    finishStats(s);
    return;
  }
  s.round++;
  deal(s);
  log(s, { kind: "round", seat: -1, round: s.round });
}

function finishStats(s: LunchState) {
  const ranks = computeRankings(s);
  s.totals.forEach((t, seat) => {
    s.statTally = tallyMax(s.statTally, seat, "maxScore", t);
    if (ranks.find((r) => r.seat === seat)?.rank === 1) s.statTally = tallyAdd(s.statTally, seat, "gamesWon");
  });
}

export interface RankedSeat {
  seat: SeatIndex;
  rank: number;
  score: number;
  sets: number;
}

export const totalSets = (state: LunchState, seat: SeatIndex) => state.history.reduce((a, h) => a + h.scores[seat].sets, 0);

/** Highest total wins; ties break on five-colour sets, then share the rank. */
export function computeRankings(state: LunchState): RankedSeat[] {
  const rows = state.totals.map((score, seat) => ({ seat, score, sets: totalSets(state, seat), rank: 0 }));
  rows.sort((a, b) => b.score - a.score || b.sets - a.sets || a.seat - b.seat);
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    r.rank = prev && prev.score === r.score && prev.sets === r.sets ? prev.rank : i + 1;
  });
  return rows;
}

// ───────────────────────── card evaluation (bots, hints, timeouts) ─────────────────────────

/** Points this card adds to `seat`'s tray right now, with everyone else's tray as it stands. */
export function immediateGain(state: LunchState, seat: SeatIndex, card: Card): number {
  const before = scoreAll(state.trays)[seat].total;
  const trays = state.trays.map((t, i) => (i === seat ? [...t, card] : t));
  return scoreAll(trays)[seat].total - before;
}

export interface EvalOpts {
  /** 0..1 ??how much the cards still to come are counted */
  lookahead: number;
  /** 0..1 ??weight on denying the seat this hand goes to next */
  deny: number;
}

/**
 * Heuristic value of keeping `card`: the points it adds now plus what it sets
 * up (kimchi ripening, pairs, the five-colour set, orders, rice race) given
 * how many more cards this seat will still keep this round.
 */
export function cardValue(state: LunchState, seat: SeatIndex, card: Card, opts: EvalOpts): number {
  const tray = state.trays[seat];
  const c = countFoods(tray);
  const left = Math.max(0, state.hands[seat].length - 1); // cards still to come after this one
  const reach = Math.min(1, left / 4) * opts.lookahead;
  let v = immediateGain(state, seat, card);
  if (card.dish === "rice") {
    // the race isn't settled yet ??the immediate swing over/under-states it
    const others = Math.max(0, ...state.trays.map((t, i) => (i === seat ? 0 : countFoods(t).rice)));
    const mine = c.rice + 1;
    v = v * (1 - 0.5 * reach) + (mine >= others ? 2.2 : mine + 1 >= others ? 1.2 : 0.3) * reach;
  } else if (card.dish === "kimchi") {
    if (c.kimchi === 0) v += 2.2 * reach;
    else if (c.kimchi === 1) v += 3.5 * Math.min(1, reach * 1.6);
  } else if (card.dish === "namul" && c.namul >= c.bulgogi) v += 1.4 * reach;
  else if (card.dish === "bulgogi" && c.bulgogi >= c.namul) v += 1.4 * reach;
  else if (card.dish === "order") {
    const after = { ...c };
    const need = FOOD_IDS.reduce((a, f) => a + Math.max(0, (ORDERS[card.order!][f] ?? 0) - after[f]), 0);
    const p = need === 0 ? 1 : left === 0 ? 0 : Math.max(0, Math.min(0.9, 1 - need / (left * 0.55 + 0.01)));
    // immediateGain already counted it as met/failed right now
    v = p * TUNING.orderDone + (1 - p) * TUNING.orderFail;
  }
  if (card.dish !== "order") {
    // five-colour set progress: a food at the current minimum count moves the next set along
    const setsNow = Math.min(...FOOD_IDS.map((f) => c[f]));
    if (c[card.dish] === setsNow) {
      const missingAfter = FOOD_IDS.filter((f) => f !== card.dish && c[f] === setsNow).length;
      if (missingAfter > 0 && left >= missingAfter) v += (TUNING.setBonus / 5) * (1 - missingAfter / (left + 1)) * opts.lookahead * 1.6;
    }
    // open orders this food helps
    for (const o of tray) {
      if (o.dish !== "order") continue;
      const want = ORDERS[o.order!][card.dish] ?? 0;
      if (want > c[card.dish] && !orderMet(o.order!, c)) v += 1.2 * opts.lookahead;
    }
  }
  if (opts.deny > 0 && state.playerCount > 2) {
    const next = passTarget(state, seat);
    v += opts.deny * Math.max(0, immediateGain(state, next, card));
  }
  return v;
}

/** Deterministic best card (timeouts and 💡 hints). */
export function autoPick(state: LunchState, seat: SeatIndex): number {
  const hand = state.hands[seat];
  let best = hand[0];
  let bestV = -Infinity;
  for (const card of hand) {
    const v = cardValue(state, seat, card, { lookahead: 1, deny: 0 });
    if (v > bestV + 1e-9) {
      bestV = v;
      best = card;
    }
  }
  return best.id;
}
