import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 보부상 장돌림 (Peddler's Road) — original 2-4p deckbuilding trade game.
 * Rules: boardGameRule/보부상장돌림/보부상장돌림.md.
 *
 * Six 장터 (market towns) sit on a ring; each one makes one kind of goods.
 * Every peddler starts with 7 엽전 (1 냥) + 3 짚신 (1 발) and draws 5. On a
 * turn the whole hand is played at once: walk up to 발 steps along the ring
 * (either way), sell goods cards at the town you stop in — the further from
 * the goods' home town the better the price, and every sale gluts that
 * town's price for that goods — then buy up to 2 cards with 냥: tools from
 * the shared 5-card row, or the local goods (2 냥). Sold goods leave the deck
 * for good, so goods are both the cargo and the clog. One random town holds
 * 장날 (market day, +2 per sale) each round. Whoever reaches the fame target
 * ends the round; every seat gets the same number of turns.
 *
 * Pure + deterministic for lockstep: all randomness is `state.rng`.
 */

export type SeatIndex = number;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const HAND_SIZE = 5;
export const MAX_BUYS = 2;
export const GOODS_COST = 3;
export const GOODS_SUPPLY = 8;
export const MARKET_SLOTS = 5;
export const TOWN_COUNT = 6;
export const FAIR_BONUS = 2;
export const DEED_FAME = 3;
/** starting fame by turn order (0 = first player) — offsets the first pick of fresh prices, rulebook §7 */
export const ORDER_FAME: Record<number, readonly number[]> = { 2: [0, 1], 3: [0, 1, 2], 4: [0, 1, 1, 2] };
export const orderFame = (playerCount: number, k: number) => ORDER_FAME[playerCount]?.[k] ?? 0;
/** a game never runs past this many rounds even if nobody reaches the target */
export const MAX_ROUNDS = 22;
/** fame that triggers the last round — self-play tuned, rulebook §7 */
export const TARGET: Record<number, number> = { 2: 38, 3: 36, 4: 34 };
export const targetFor = (playerCount: number) => TARGET[playerCount] ?? 28;
export const FIRST_TURN_MS = 60_000;
export const TURN_MS = 45_000;
export const stepMs = (state: { round: number }) => (state.round <= 1 ? FIRST_TURN_MS : TURN_MS);

/** sale price by ring distance from the goods' home town (0 = home: can't sell there) */
export const BASE_PRICE = [0, 1, 3, 5] as const;

export type GoodKind = "fish" | "salt" | "rice" | "pot" | "herb" | "silk";
export const GOODS: readonly GoodKind[] = ["fish", "salt", "rice", "pot", "herb", "silk"];

export interface TownDef {
  name: string;
  icon: string;
  good: GoodKind;
}
/** ring order; town i makes GOODS[i] */
export const TOWNS: readonly TownDef[] = [
  { name: "포구", icon: "⚓", good: "fish" },
  { name: "염전", icon: "🌊", good: "salt" },
  { name: "들녘", icon: "🌾", good: "rice" },
  { name: "옹기골", icon: "🔥", good: "pot" },
  { name: "산골", icon: "⛰️", good: "herb" },
  { name: "읍내", icon: "🏯", good: "silk" },
];
export const homeOf = (g: GoodKind) => GOODS.indexOf(g);

export type ToolKind = "coin" | "sandal" | "silver" | "gold" | "donkey" | "horse" | "inn" | "guide" | "haggle" | "ledger" | "deed";
export type CardKind = ToolKind | GoodKind;

export interface CardDef {
  name: string;
  icon: string;
  /** 냥 when played */
  coin: number;
  /** 발 when played */
  step: number;
  /** extra cards drawn at the start of the turn */
  draw: number;
  /** price in the market (goods: GOODS_COST) */
  cost: number;
  /** copies in the market deck (0 = starting card / goods) */
  count: number;
  /** +1 fame per sale this turn */
  haggle?: boolean;
  /** may remove one other hand card from the deck */
  ledger?: boolean;
  /** fame at any time while owned */
  fame?: number;
  good?: GoodKind;
  text: string;
}

const C = (name: string, icon: string, coin: number, step: number, draw: number, cost: number, count: number, text: string, extra: Partial<CardDef> = {}): CardDef => ({
  name,
  icon,
  coin,
  step,
  draw,
  cost,
  count,
  text,
  ...extra,
});

export const CARDS: Record<CardKind, CardDef> = {
  coin: C("엽전", "🪙", 1, 0, 0, 0, 0, "1냥"),
  sandal: C("짚신", "🩴", 0, 1, 0, 0, 0, "1발"),
  silver: C("은전", "💰", 2, 0, 0, 3, 8, "2냥"),
  gold: C("금전", "🏅", 3, 0, 0, 5, 5, "3냥"),
  donkey: C("나귀", "🫏", 0, 2, 0, 3, 6, "2발"),
  horse: C("역마", "🐎", 0, 3, 0, 5, 4, "3발"),
  inn: C("주막", "🏮", 0, 0, 2, 3, 6, "차례 시작에 2장 더 뽑기"),
  guide: C("길잡이", "🧭", 0, 1, 1, 3, 5, "1발 + 차례 시작에 1장 더"),
  haggle: C("흥정꾼", "🗣️", 1, 0, 0, 4, 5, "1냥 · 이번 차례 판매마다 ⭐+1", { haggle: true }),
  ledger: C("장부", "📒", 1, 0, 0, 2, 5, "1냥 · 손패 1장을 덱에서 영영 빼기", { ledger: true }),
  deed: C("객주 증서", "📜", 0, 0, 0, 5, 6, `가지고만 있어도 ⭐${DEED_FAME}`, { fame: DEED_FAME }),
  fish: C("건어물", "🐟", 0, 0, 0, GOODS_COST, 0, "포구 특산", { good: "fish" }),
  salt: C("소금", "🧂", 0, 0, 0, GOODS_COST, 0, "염전 특산", { good: "salt" }),
  rice: C("쌀", "🍚", 0, 0, 0, GOODS_COST, 0, "들녘 특산", { good: "rice" }),
  pot: C("옹기", "🏺", 0, 0, 0, GOODS_COST, 0, "옹기골 특산", { good: "pot" }),
  herb: C("약초", "🌿", 0, 0, 0, GOODS_COST, 0, "산골 특산", { good: "herb" }),
  silk: C("비단", "🧶", 0, 0, 0, GOODS_COST, 0, "읍내 특산", { good: "silk" }),
};
export const TOOL_KINDS: readonly ToolKind[] = ["silver", "gold", "donkey", "horse", "inn", "guide", "haggle", "ledger", "deed"];
export const isGood = (k: CardKind): k is GoodKind => (GOODS as readonly string[]).includes(k);
export const STARTING_DECK: readonly CardKind[] = ["coin", "coin", "coin", "coin", "coin", "coin", "coin", "sandal", "sandal", "sandal"];

/** steps between two towns on the ring */
export const ringDist = (a: number, b: number) => {
  const d = Math.abs(a - b) % TOWN_COUNT;
  return Math.min(d, TOWN_COUNT - d);
};

// ───────────────────────── state ─────────────────────────

export type Phase = "play" | "gameOver";
export type LogKind = "turn" | "move" | "sell" | "buy" | "trash" | "timeout" | "draw" | "fair" | "last" | "end";
export interface LogEntry {
  seq: number;
  kind: LogKind;
  seat: SeatIndex;
  n?: number;
  card?: CardKind;
  town?: number;
  from?: number;
}

export interface Sale {
  good: GoodKind;
  price: number;
}

export interface PeddlerState {
  playerCount: number;
  phase: Phase;
  /** bumps on every applied action — actions carry it so a stale tap can't land twice */
  step: number;
  /** bumps once per turn (the turn clock keys on it) */
  turnNo: number;
  round: number;
  firstSeat: SeatIndex;
  turn: SeatIndex;
  towns: number[];
  /** draw piles (top = last) */
  decks: CardKind[][];
  discards: CardKind[][];
  hands: CardKind[][];
  market: (ToolKind | null)[];
  marketDeck: ToolKind[];
  goodsLeft: Record<GoodKind, number>;
  /** glut[town][goodIndex]: recent sales that lower the price */
  glut: number[][];
  /** the 장날 town this round */
  fair: number;
  /** fame from sales */
  fame: number[];
  /** someone reached the target — this is the last round */
  lastRound: boolean;
  /** what the last turn did (for the board's FX) */
  lastTurn: { seat: SeatIndex; from: number; to: number; sales: Sale[]; bought: CardKind[] } | null;
  rng: number;
  seq: number;
  log: LogEntry[];
  statTally: StatTally;
}

/** market slot 0..4, or -1 for the goods of the town you stop in */
export type BuyPick = number;

export interface TurnPlan {
  dest: number;
  sell: number[];
  buy: BuyPick[];
  trash: number | null;
}

export type EngineAction = ({ type: "turn"; seat: SeatIndex; step: number } & TurnPlan) | { type: "timeout"; seat: SeatIndex; step: number };

const LOG_KEEP = 160;

export function isStateSyncStale(current: PeddlerState | null, synced: PeddlerState): boolean {
  if (!current) return false;
  return synced.seq < current.seq;
}

function log(s: PeddlerState, e: Omit<LogEntry, "seq">) {
  s.seq++;
  s.log.push({ seq: s.seq, ...e });
  if (s.log.length > LOG_KEEP) s.log.splice(0, s.log.length - LOG_KEEP);
}

/** next random number from the state's stream (mulberry32 stepping) */
function rand(s: PeddlerState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

function shuffleInto<T>(s: PeddlerState, arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand(s) * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function drawCards(s: PeddlerState, seat: SeatIndex, n: number): number {
  let got = 0;
  for (let i = 0; i < n; i++) {
    if (s.decks[seat].length === 0) {
      if (s.discards[seat].length === 0) break;
      s.decks[seat] = shuffleInto(s, s.discards[seat]);
      s.discards[seat] = [];
    }
    s.hands[seat].push(s.decks[seat].pop()!);
    got++;
  }
  return got;
}

// ───────────────────────── reading the state ─────────────────────────

/** every card a seat owns (deck + discard + hand) */
export const ownedCards = (s: PeddlerState, seat: SeatIndex): CardKind[] => [...s.decks[seat], ...s.discards[seat], ...s.hands[seat]];

export const deedCount = (s: PeddlerState, seat: SeatIndex) => ownedCards(s, seat).filter((k) => k === "deed").length;

/** fame from sales + deeds */
export const scoreOf = (s: PeddlerState, seat: SeatIndex) => s.fame[seat] + deedCount(s, seat) * DEED_FAME;
export const scores = (s: PeddlerState) => s.fame.map((_, seat) => scoreOf(s, seat));

/** current sale price of `good` at `town` (0 = can't sell there), before haggle */
export function priceAt(s: Pick<PeddlerState, "glut" | "fair">, town: number, good: GoodKind, extraGlut = 0): number {
  const d = ringDist(town, homeOf(good));
  const base = BASE_PRICE[d];
  if (!base) return 0;
  return Math.max(1, base - s.glut[town][homeOf(good)] - extraGlut) + (town === s.fair ? FAIR_BONUS : 0);
}

export interface HandTotals {
  coin: number;
  step: number;
  haggle: number;
  ledgers: number;
}
/** what a hand is worth when played, leaving out the trashed card */
export function handTotals(hand: readonly CardKind[], trash: number | null = null): HandTotals {
  const t: HandTotals = { coin: 0, step: 0, haggle: 0, ledgers: 0 };
  hand.forEach((k, i) => {
    if (i === trash) return;
    const c = CARDS[k];
    t.coin += c.coin;
    t.step += c.step;
    if (c.haggle) t.haggle++;
    if (c.ledger) t.ledgers++;
  });
  return t;
}

/** fame from selling hand cards `sell` at `town`, in order (each sale gluts the next of the same goods) */
export function saleFame(s: Pick<PeddlerState, "glut" | "fair">, town: number, hand: readonly CardKind[], sell: readonly number[], haggle: number): Sale[] {
  const extra: Record<string, number> = {};
  const out: Sale[] = [];
  for (const i of sell) {
    const k = hand[i];
    if (!isGood(k)) return [];
    const p = priceAt(s, town, k, extra[k] ?? 0);
    if (!p) return [];
    extra[k] = (extra[k] ?? 0) + 1;
    out.push({ good: k, price: p + haggle });
  }
  return out;
}

export const buyCost = (s: Pick<PeddlerState, "market">, pick: BuyPick): number => (pick === -1 ? GOODS_COST : CARDS[s.market[pick]!].cost);

// ───────────────────────── game flow ─────────────────────────

export function startGame(playerCount: number, seed: number): PeddlerState {
  const rng = seededRng((seed ^ 0x7e11a9b3) | 0);
  const firstSeat = Math.floor(rng() * playerCount);
  const s: PeddlerState = {
    playerCount,
    phase: "play",
    step: 1,
    turnNo: 0,
    round: 1,
    firstSeat,
    turn: firstSeat,
    towns: Array(playerCount).fill(0),
    decks: Array.from({ length: playerCount }, () => []),
    discards: Array.from({ length: playerCount }, () => []),
    hands: Array.from({ length: playerCount }, () => []),
    market: Array(MARKET_SLOTS).fill(null),
    marketDeck: [],
    goodsLeft: Object.fromEntries(GOODS.map((g) => [g, GOODS_SUPPLY])) as Record<GoodKind, number>,
    glut: Array.from({ length: TOWN_COUNT }, () => Array(GOODS.length).fill(0)),
    fair: 0,
    fame: Array(playerCount).fill(0),
    lastRound: false,
    lastTurn: null,
    rng: (seed ^ 0x3c6ef372) | 0,
    seq: 0,
    log: [],
    statTally: {},
  };
  // peddlers start spread around the ring, the first player on a random town
  const startTown = Math.floor(rand(s) * TOWN_COUNT);
  for (let k = 0; k < playerCount; k++) {
    const seat = (firstSeat + k) % playerCount;
    s.towns[seat] = (startTown + Math.floor((k * TOWN_COUNT) / playerCount)) % TOWN_COUNT;
    s.fame[seat] = orderFame(playerCount, k);
    s.decks[seat] = shuffleInto(s, [...STARTING_DECK]);
    drawCards(s, seat, HAND_SIZE);
  }
  s.marketDeck = shuffleInto(
    s,
    TOOL_KINDS.flatMap((k) => Array<ToolKind>(CARDS[k].count).fill(k)),
  );
  refillMarket(s);
  s.fair = Math.floor(rand(s) * TOWN_COUNT);
  log(s, { kind: "fair", seat: -1, town: s.fair, n: s.round });
  beginTurn(s);
  return s;
}

function refillMarket(s: PeddlerState) {
  for (let i = 0; i < MARKET_SLOTS; i++) if (s.market[i] === null && s.marketDeck.length) s.market[i] = s.marketDeck.pop()!;
}

function clone(state: PeddlerState): PeddlerState {
  return {
    ...state,
    towns: [...state.towns],
    decks: state.decks.map((d) => [...d]),
    discards: state.discards.map((d) => [...d]),
    hands: state.hands.map((h) => [...h]),
    market: [...state.market],
    marketDeck: [...state.marketDeck],
    goodsLeft: { ...state.goodsLeft },
    glut: state.glut.map((r) => [...r]),
    fame: [...state.fame],
    log: [...state.log],
  };
}

export function pendingSeats(state: PeddlerState): SeatIndex[] {
  return state.phase === "play" ? [state.turn] : [];
}

/** Start `s.turn`'s turn: 주막 / 길잡이 in hand draw their extra cards (and ones drawn that way draw too). */
function beginTurn(s: PeddlerState) {
  const seat = s.turn;
  let resolved = 0;
  for (let guard = 0; guard < 40; guard++) {
    const want = s.hands[seat].reduce((a, k) => a + CARDS[k].draw, 0);
    if (want <= resolved) break;
    const got = drawCards(s, seat, want - resolved);
    if (got) log(s, { kind: "draw", seat, n: got });
    resolved = want;
    if (!got) break;
  }
  s.turnNo++;
  log(s, { kind: "turn", seat });
}

/** Why a plan is illegal (null = legal). */
export function planError(state: PeddlerState, seat: SeatIndex, p: TurnPlan): string | null {
  const hand = state.hands[seat];
  if (!hand) return "seat";
  if (!Number.isInteger(p.dest) || p.dest < 0 || p.dest >= TOWN_COUNT) return "dest";
  if (!Array.isArray(p.sell) || !Array.isArray(p.buy)) return "shape";
  const uniq = (a: number[]) => new Set(a).size === a.length;
  if (!uniq(p.sell) || p.sell.some((i) => !Number.isInteger(i) || i < 0 || i >= hand.length)) return "sell";
  if (p.trash !== null) {
    if (!Number.isInteger(p.trash) || p.trash < 0 || p.trash >= hand.length) return "trash";
    if (p.sell.includes(p.trash)) return "trash";
  }
  const t = handTotals(hand, p.trash);
  if (p.trash !== null && t.ledgers < 1) return "ledger";
  if (ringDist(state.towns[seat], p.dest) > t.step) return "far";
  if (p.sell.length && saleFame(state, p.dest, hand, p.sell, 0).length !== p.sell.length) return "sell";
  if (p.buy.length > MAX_BUYS) return "buys";
  const slots = p.buy.filter((b) => b !== -1);
  if (!uniq(slots) || slots.some((b) => !Number.isInteger(b) || b < 0 || b >= MARKET_SLOTS || state.market[b] === null)) return "slot";
  const goodsBuys = p.buy.length - slots.length;
  if (goodsBuys > state.goodsLeft[TOWNS[p.dest].good]) return "supply";
  const cost = p.buy.reduce((a, b) => a + buyCost(state, b), 0);
  if (cost > t.coin) return "coin";
  return null;
}

export function isLegal(state: PeddlerState, a: EngineAction): boolean {
  if (state.phase !== "play") return false;
  if (a.step !== state.step || a.seat !== state.turn) return false;
  if (a.type === "timeout") return true;
  if (a.type !== "turn") return false;
  return planError(state, a.seat, a) === null;
}

export function applyAction(state: PeddlerState, action: EngineAction): PeddlerState {
  if (!isLegal(state, action)) return state;
  const s = clone(state);
  s.step++;
  if (action.type === "timeout") {
    log(s, { kind: "timeout", seat: action.seat });
    doTurn(s, bestPlan(s, action.seat), true);
  } else {
    doTurn(s, action, false);
  }
  return s;
}

function doTurn(s: PeddlerState, p: TurnPlan, timedOut: boolean) {
  const seat = s.turn;
  const hand = s.hands[seat];
  const from = s.towns[seat];
  const t = handTotals(hand, p.trash);
  s.towns[seat] = p.dest;
  if (p.dest !== from) log(s, { kind: "move", seat, town: p.dest, from, n: ringDist(from, p.dest) });
  if (!timedOut) s.statTally = tallyAdd(s.statTally, seat, "turns");
  s.statTally = tallyAdd(s.statTally, seat, "steps", ringDist(from, p.dest));

  // sell
  const sales = saleFame(s, p.dest, hand, p.sell, t.haggle);
  for (const sale of sales) {
    s.fame[seat] += sale.price;
    s.glut[p.dest][homeOf(sale.good)]++;
    log(s, { kind: "sell", seat, card: sale.good, n: sale.price, town: p.dest });
    s.statTally = tallyAdd(s.statTally, seat, "sales");
    s.statTally = tallyAdd(s.statTally, seat, "saleFame", sale.price);
    s.statTally = tallyMax(s.statTally, seat, "maxSale", sale.price);
    if (ringDist(p.dest, homeOf(sale.good)) === 3) s.statTally = tallyAdd(s.statTally, seat, "farSales");
    if (p.dest === s.fair) s.statTally = tallyAdd(s.statTally, seat, "fairSales");
  }
  if (sales.length) s.statTally = tallyMax(s.statTally, seat, "maxTurnFame", sales.reduce((a, x) => a + x.price, 0));

  // trash
  const gone = new Set(p.sell);
  if (p.trash !== null) {
    gone.add(p.trash);
    log(s, { kind: "trash", seat, card: hand[p.trash] });
    s.statTally = tallyAdd(s.statTally, seat, "trashed");
  }

  // buy
  const bought: CardKind[] = [];
  for (const b of p.buy) {
    let card: CardKind;
    if (b === -1) {
      card = TOWNS[p.dest].good;
      s.goodsLeft[card]--;
      s.statTally = tallyAdd(s.statTally, seat, "goodsBought");
    } else {
      card = s.market[b]!;
      s.market[b] = null;
      s.statTally = tallyAdd(s.statTally, seat, card === "deed" ? "deeds" : "toolsBought");
    }
    s.discards[seat].push(card);
    bought.push(card);
    log(s, { kind: "buy", seat, card, town: p.dest });
  }
  refillMarket(s);

  // clean up and draw the next hand now (you see it while others play)
  hand.forEach((k, i) => {
    if (!gone.has(i)) s.discards[seat].push(k);
  });
  s.hands[seat] = [];
  drawCards(s, seat, HAND_SIZE);
  s.lastTurn = { seat, from, to: p.dest, sales, bought };

  if (!s.lastRound && scoreOf(s, seat) >= targetFor(s.playerCount)) {
    s.lastRound = true;
    log(s, { kind: "last", seat, n: scoreOf(s, seat) });
  }

  const next = (seat + 1) % s.playerCount;
  if (next === s.firstSeat) {
    if (s.lastRound || s.round >= MAX_ROUNDS) {
      finishGame(s);
      return;
    }
    s.round++;
    for (const row of s.glut) for (let g = 0; g < row.length; g++) row[g] = Math.max(0, row[g] - 1);
    let fair = Math.floor(rand(s) * (TOWN_COUNT - 1));
    if (fair >= s.fair) fair++;
    s.fair = fair;
    log(s, { kind: "fair", seat: -1, town: fair, n: s.round });
  }
  s.turn = next;
  beginTurn(s);
}

function finishGame(s: PeddlerState) {
  if (s.phase === "gameOver") return;
  s.phase = "gameOver";
  log(s, { kind: "end", seat: -1 });
  const ranks = computeRankings(s);
  s.fame.forEach((_, seat) => {
    s.statTally = tallyMax(s.statTally, seat, "maxScore", scoreOf(s, seat));
    s.statTally = tallyMax(s.statTally, seat, "maxDeeds", deedCount(s, seat));
    if (ranks.find((r) => r.seat === seat)?.rank === 1) s.statTally = tallyAdd(s.statTally, seat, "gamesWon");
  });
}

export interface RankedSeat {
  seat: SeatIndex;
  rank: number;
  score: number;
  sales: number;
}

/** Most fame wins; ties break on more sales, then share the rank. */
export function computeRankings(state: PeddlerState): RankedSeat[] {
  const rows = state.fame.map((_, seat) => ({ seat, score: scoreOf(state, seat), sales: state.statTally[seat]?.sales ?? 0, rank: 0 }));
  rows.sort((a, b) => b.score - a.score || b.sales - a.sales || a.seat - b.seat);
  rows.forEach((row, i) => {
    const prev = rows[i - 1];
    row.rank = prev && prev.score === row.score && prev.sales === row.sales ? prev.rank : i + 1;
  });
  return rows;
}

// ───────────────────────── judgement (bots, 💡 hints, timeouts) ─────────────────────────

/** best price `good` can fetch anywhere right now (no fair bonus) */
function bestPriceAnywhere(s: PeddlerState, good: GoodKind): number {
  let best = 0;
  for (let t = 0; t < TOWN_COUNT; t++) {
    const d = ringDist(t, homeOf(good));
    if (d) best = Math.max(best, Math.max(1, BASE_PRICE[d] - s.glut[t][homeOf(good)]));
  }
  return best;
}

/** how close the game is to its end, 0..1 */
export function endgame(s: PeddlerState): number {
  const top = Math.max(...scores(s));
  return Math.min(1, Math.max(top / targetFor(s.playerCount), s.round / MAX_ROUNDS));
}

/** Points-equivalent value of adding `card` to `seat`'s deck. */
export function cardUtility(s: PeddlerState, seat: SeatIndex, card: CardKind, owned: readonly CardKind[]): number {
  const e = endgame(s);
  const live = Math.max(0, 1 - e);
  if (s.lastRound) return card === "deed" ? DEED_FAME : 0;
  const size = owned.length;
  const goods = owned.filter(isGood).length;
  const steps = owned.reduce((a, k) => a + CARDS[k].step, 0);
  const coins = owned.reduce((a, k) => a + CARDS[k].coin, 0);
  if (isGood(card)) {
    const clog = goods >= Math.ceil(size / 3) ? 1.6 : goods >= 3 ? 0.6 : 0;
    return (bestPriceAnywhere(s, card) - 1.2) * Math.min(1, live * 1.3) - clog;
  }
  switch (card) {
    case "silver":
      return 0.4 + 2.0 * live * (coins / size < 1.1 ? 1 : 0.6);
    case "gold":
      return 0.6 + 3.2 * live;
    case "donkey":
      return 0.3 + (steps < 5 ? 2.2 : 0.9) * live;
    case "horse":
      return 0.4 + (steps < 6 ? 3.0 : 1.4) * live;
    case "inn":
      return 0.3 + 2.3 * live;
    case "guide":
      return 0.3 + (steps < 5 ? 2.4 : 1.6) * live;
    case "haggle":
      return 0.4 + (0.8 + 0.45 * goods) * live;
    case "ledger":
      return s.round < 7 ? 1.4 * live : 0.2;
    case "deed":
      return DEED_FAME - 1.6 * live;
    default:
      return 0;
  }
}

export interface ScoredPlan extends TurnPlan {
  v: number;
  fame: number;
}

/** Every sensible plan for `seat` with its value (sales + buys + position), best first. */
export function scorePlans(s: PeddlerState, seat: SeatIndex): ScoredPlan[] {
  const hand = s.hands[seat];
  const owned = ownedCards(s, seat);
  const from = s.towns[seat];
  const e = endgame(s);
  const trashOpts: (number | null)[] = [null];
  if (hand.some((k) => CARDS[k].ledger) && !s.lastRound) {
    const coinAt = hand.indexOf("coin");
    const sandalAt = hand.indexOf("sandal");
    if (coinAt >= 0) trashOpts.push(coinAt);
    if (sandalAt >= 0) trashOpts.push(sandalAt);
  }
  const trashValue = (k: CardKind) => (k === "coin" ? 1.1 : k === "sandal" ? 0.8 : 0) * Math.max(0, 1 - e * 1.4);
  const out: ScoredPlan[] = [];
  for (const trash of trashOpts) {
    const t = handTotals(hand, trash);
    for (let dest = 0; dest < TOWN_COUNT; dest++) {
      if (ringDist(from, dest) > t.step) continue;
      // sell every good worth selling here (price 1 only once the end is near)
      const sell: number[] = [];
      const extra: Record<string, number> = {};
      hand.forEach((k, i) => {
        if (i === trash || !isGood(k)) return;
        const p = priceAt(s, dest, k, extra[k] ?? 0);
        if (p >= 2 || (p === 1 && (e > 0.6 || s.lastRound))) {
          sell.push(i);
          extra[k] = (extra[k] ?? 0) + 1;
        }
      });
      const sales = saleFame(s, dest, hand, sell, t.haggle);
      const fame = sales.reduce((a, x) => a + x.price, 0);
      // buys: best affordable set of up to MAX_BUYS
      const picks: BuyPick[] = [];
      for (let i = 0; i < MARKET_SLOTS; i++) if (s.market[i] !== null) picks.push(i);
      const goodHere = TOWNS[dest].good;
      const util = (b: BuyPick, extraOwned: CardKind[]) => cardUtility(s, seat, b === -1 ? goodHere : s.market[b]!, [...owned, ...extraOwned]);
      let best: { buy: BuyPick[]; v: number } = { buy: [], v: 0 };
      const goodsOk = s.goodsLeft[goodHere];
      const options: BuyPick[] = [...picks, ...(goodsOk > 0 ? [-1] : [])];
      for (const a of options) {
        const ca = buyCost(s, a);
        if (ca > t.coin) continue;
        const ka: CardKind = a === -1 ? goodHere : s.market[a]!;
        const va = util(a, []);
        if (va > best.v) best = { buy: [a], v: va };
        for (const b of options) {
          if (b !== -1 && b <= a && a !== -1) continue;
          if (b === a && (a !== -1 || goodsOk < 2)) continue;
          if (a === -1 && b !== -1) continue; // ordered pairs: slots first, goods last
          if (ca + buyCost(s, b) > t.coin) continue;
          const v = va + util(b, [ka]);
          if (v > best.v) best = { buy: [a, b], v };
        }
      }
      // position: goods still in the deck want a market within reach next turn
      const keptHand = hand.filter((_, i) => i !== trash && !sell.includes(i));
      const goodsLeftInDeck = [...s.decks[seat], ...s.discards[seat], ...keptHand, ...best.buy.map((b): CardKind => (b === -1 ? goodHere : s.market[b]!))].filter(isGood);
      let pos = 0;
      for (const g of goodsLeftInDeck) {
        let near = 0;
        for (let town = 0; town < TOWN_COUNT; town++) if (ringDist(dest, town) <= 2) near = Math.max(near, priceAt(s, town, g));
        pos += near * 0.22;
      }
      const v = fame + best.v + (trash !== null ? trashValue(hand[trash]) : 0) + pos * Math.max(0.2, 1 - e);
      out.push({ dest, sell, buy: best.buy, trash, v, fame });
    }
  }
  out.sort((a, b) => b.v - a.v || b.fame - a.fame || a.dest - b.dest);
  return out;
}

/** The deterministic best plan (💡 hint and timeouts). */
export function bestPlan(s: PeddlerState, seat: SeatIndex): TurnPlan {
  const plans = scorePlans(s, seat);
  const p = plans[0] ?? { dest: s.towns[seat], sell: [], buy: [], trash: null };
  return { dest: p.dest, sell: p.sell, buy: p.buy, trash: p.trash };
}

export const planToAction = (state: PeddlerState, seat: SeatIndex, p: TurnPlan): EngineAction => ({ type: "turn", seat, step: state.step, dest: p.dest, sell: p.sell, buy: p.buy, trash: p.trash });
