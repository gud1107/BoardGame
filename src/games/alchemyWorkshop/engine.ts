import { seededRng, shuffle } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 연금술 공방 (Alchemy Workshop) — original 2-4p deck-building race.
 * Rules: boardGameRule/연금술공방/연금술공방.md.
 *
 * Everyone starts with the same 10-card deck (coin pouches, one of each
 * element, a cracked flask). On your turn the 6 cards in your hand are all
 * used at once: their 💰 coins buy up to two new cards (the market row or
 * the unlimited silver/gold stock) and their 🔥💧🌿 elements (✨ is any
 * element) brew potion orders for ⭐ stars. Three or more icons of one
 * element in one hand resonate for bonus stars. Some cards draw more cards
 * or let you melt a card from your hand out of the deck for good. Bought
 * and used cards go to your discard pile, which is reshuffled into your deck
 * when it runs out. Once anyone reaches the star goal the round is finished
 * (everyone gets the same number of turns) and the most stars wins. Pure +
 * deterministic for lockstep: all randomness is `state.rng`.
 */

export type SeatIndex = number;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const HAND_SIZE = 6;
/** cards you may buy in one turn */
export const BUY_LIMIT = 2;
export const MARKET_SLOTS = 5;
export const ORDER_SLOTS = 4;
/** reaching this many ⭐ ends the game at the end of the round (self-play tuned, rulebook §7) */
export const GOAL_STARS = 20;
/** hard stop so a stalled table still ends */
export const ROUND_CAP = 16;
/** head-start ⭐ by turn order (1st, 2nd, …) — later seats see the market and orders after the others (self-play tuned, rulebook §7) */
export const HEAD_START: Record<number, number[]> = { 2: [0, 1], 3: [0, 1, 2], 4: [0, 1, 2, 3] };
export const headStart = (playerCount: number, order: number) => HEAD_START[playerCount]?.[order] ?? 0;
export const FIRST_TURN_MS = 60_000;
export const TURN_MS = 45_000;
export const stepMs = (state: { round: number }) => (state.round === 1 ? FIRST_TURN_MS : TURN_MS);

export type Element = "fire" | "water" | "herb";
export const ELEMENT_IDS: readonly Element[] = ["fire", "water", "herb"];
export const ELEMENTS: Record<Element, { emoji: string; name: string; shape: string; color: string }> = {
  fire: { emoji: "🔥", name: "불", shape: "▲", color: "#f97316" },
  water: { emoji: "💧", name: "물", shape: "●", color: "#38bdf8" },
  herb: { emoji: "🌿", name: "풀", shape: "■", color: "#4ade80" },
};
export const WILD = { emoji: "✨", name: "에테르", shape: "★", color: "#e879f9" };

/** Bonus ⭐ when one hand holds this many icons of one element (✨ never counts). */
export const RESONANCE = [
  { at: 5, stars: 2 },
  { at: 3, stars: 1 },
] as const;
export const resonanceStars = (icons: number) => RESONANCE.find((r) => icons >= r.at)?.stars ?? 0;

export type CardKind =
  | "pouch"
  | "ember"
  | "dew"
  | "leaf"
  | "cracked"
  | "silver"
  | "gold"
  | "flame"
  | "spring"
  | "moss"
  | "trio"
  | "apprentice"
  | "furnace"
  | "salamander"
  | "undine"
  | "dryad"
  | "prism"
  | "tome"
  | "merchant"
  | "alembic"
  | "golem"
  | "stone";

export interface CardDef {
  kind: CardKind;
  name: string;
  emoji: string;
  cost: number;
  coin: number;
  fire: number;
  water: number;
  herb: number;
  wild: number;
  /** extra cards drawn when the turn starts */
  draw: number;
  /** cards from this turn's hand you may melt away for good */
  purge: number;
  /** where it comes from: the starting deck, the unlimited stock, or the market deck (`count` copies) */
  source: "start" | "stock" | "market";
  count?: number;
}

const D = (kind: CardKind, name: string, emoji: string, cost: number, fx: Partial<Pick<CardDef, "coin" | "fire" | "water" | "herb" | "wild" | "draw" | "purge">>, source: CardDef["source"], count?: number): CardDef => ({
  kind,
  name,
  emoji,
  cost,
  coin: 0,
  fire: 0,
  water: 0,
  herb: 0,
  wild: 0,
  draw: 0,
  purge: 0,
  ...fx,
  source,
  count,
});

export const CARDS: Record<CardKind, CardDef> = {
  pouch: D("pouch", "동전 주머니", "👛", 0, { coin: 1 }, "start"),
  ember: D("ember", "불씨", "🕯️", 0, { fire: 1 }, "start"),
  dew: D("dew", "이슬", "💦", 0, { water: 1 }, "start"),
  leaf: D("leaf", "약초", "🍃", 0, { herb: 1 }, "start"),
  cracked: D("cracked", "금 간 플라스크", "🫙", 0, {}, "start"),
  silver: D("silver", "은화", "🪙", 3, { coin: 2 }, "stock"),
  gold: D("gold", "금괴", "🧈", 6, { coin: 3 }, "stock"),
  flame: D("flame", "불꽃 결정", "🔶", 2, { fire: 2 }, "market", 4),
  spring: D("spring", "샘물 병", "🫗", 2, { water: 2 }, "market", 4),
  moss: D("moss", "이끼 덩굴", "🌱", 2, { herb: 2 }, "market", 4),
  trio: D("trio", "삼색 가루", "🎨", 3, { fire: 1, water: 1, herb: 1 }, "market", 3),
  apprentice: D("apprentice", "견습생", "🧑‍🎓", 3, { draw: 2 }, "market", 4),
  furnace: D("furnace", "용광로", "⚒️", 2, { coin: 1, purge: 1 }, "market", 4),
  salamander: D("salamander", "불도마뱀", "🦎", 4, { fire: 2, draw: 1 }, "market", 2),
  undine: D("undine", "물의 요정", "🧜", 4, { water: 2, draw: 1 }, "market", 2),
  dryad: D("dryad", "숲의 정령", "🧚", 4, { herb: 2, draw: 1 }, "market", 2),
  prism: D("prism", "무지개 이슬", "🌈", 4, { wild: 1, coin: 1 }, "market", 3),
  tome: D("tome", "비전서", "📕", 5, { draw: 3 }, "market", 2),
  merchant: D("merchant", "떠돌이 상인", "🧳", 4, { coin: 2, draw: 1 }, "market", 3),
  alembic: D("alembic", "증류기", "⚗️", 4, { coin: 1, purge: 2 }, "market", 2),
  golem: D("golem", "황금 골렘", "🗿", 7, { coin: 3, draw: 1 }, "market", 2),
  stone: D("stone", "현자의 돌", "💎", 8, { wild: 2, coin: 2 }, "market", 2),
};
export const CARD_KINDS = Object.keys(CARDS) as CardKind[];
export const STOCK_KINDS: readonly CardKind[] = ["silver", "gold"];
export const START_DECK: readonly CardKind[] = ["pouch", "pouch", "pouch", "pouch", "pouch", "pouch", "ember", "dew", "leaf", "cracked"];

/** What a card does, in one short line (market, hand, rulebook). */
export function cardEffect(def: CardDef): string {
  const parts: string[] = [];
  if (def.coin) parts.push(`💰${def.coin}`);
  for (const e of ELEMENT_IDS) if (def[e]) parts.push(`${ELEMENTS[e].emoji}${def[e]}`);
  if (def.wild) parts.push(`✨${def.wild}`);
  if (def.draw) parts.push(`🃏+${def.draw}장`);
  if (def.purge) parts.push(`🔥녹이기 ${def.purge}`);
  return parts.length ? parts.join(" ") : "효과 없음";
}

export interface Card {
  id: number;
  kind: CardKind;
}

export interface Order {
  id: number;
  name: string;
  fire: number;
  water: number;
  herb: number;
  stars: number;
}

/** fire, water, herb, stars — 24 potion orders (rulebook §4). */
const ORDER_TEMPLATES: [string, number, number, number, number][] = [
  ["불꽃 물약", 2, 0, 0, 2],
  ["맑은 물약", 0, 2, 0, 2],
  ["회복 물약", 0, 0, 2, 2],
  ["용암 물약", 3, 0, 0, 4],
  ["얼음 물약", 0, 3, 0, 4],
  ["숲의 물약", 0, 0, 3, 4],
  ["태양 정수", 4, 0, 0, 6],
  ["심해 정수", 0, 4, 0, 6],
  ["생명 정수", 0, 0, 4, 6],
  ["증기 물약", 1, 1, 0, 2],
  ["향신 물약", 1, 0, 1, 2],
  ["치유 물약", 0, 1, 1, 2],
  ["안개 비약", 2, 2, 0, 5],
  ["불사조 비약", 2, 0, 2, 5],
  ["인어의 눈물", 0, 2, 2, 5],
  ["무지개 물약", 1, 1, 1, 4],
  ["만능 물약", 1, 1, 1, 4],
  ["용의 숨결", 2, 2, 1, 7],
  ["요정의 가루", 1, 2, 2, 7],
  ["거인의 힘", 2, 1, 2, 7],
  ["화산 비약", 3, 1, 1, 6],
  ["폭풍 비약", 1, 3, 1, 6],
  ["대지 비약", 1, 1, 3, 6],
  ["불로장생 엘릭서", 2, 2, 2, 10],
];
export const ORDER_COUNT = ORDER_TEMPLATES.length;
export const orderSize = (o: Pick<Order, Element>) => o.fire + o.water + o.herb;

export interface Pool {
  coin: number;
  fire: number;
  water: number;
  herb: number;
  wild: number;
  buys: number;
  purge: number;
}

export interface PlayerState {
  deck: Card[];
  /** next turn's hand while waiting; this turn's cards (after draws) on your turn */
  hand: Card[];
  discard: Card[];
  /** cards bought this turn (go to the discard pile at the end of the turn) */
  bought: Card[];
  stars: number;
  brews: number;
}

export type Phase = "play" | "gameOver";
export type LogKind = "round" | "turn" | "resonance" | "buy" | "brew" | "purge" | "timeout" | "end";
export interface LogEntry {
  seq: number;
  kind: LogKind;
  seat: SeatIndex;
  round?: number;
  n?: number;
  card?: CardKind;
  order?: string;
  element?: Element;
}

export interface AlchemyState {
  playerCount: number;
  phase: Phase;
  round: number;
  /** bumps on every applied action — actions carry it so a stale tap can't land twice */
  step: number;
  /** bumps once per turn (the turn clock keys on it) */
  turnNo: number;
  firstSeat: SeatIndex;
  turn: SeatIndex;
  players: PlayerState[];
  pool: Pool;
  /** element icons in this turn's hand (after draws), for the resonance display */
  icons: Record<Element, number>;
  market: (Card | null)[];
  marketDeck: Card[];
  orders: (Order | null)[];
  orderDeck: Order[];
  /** cards melted away for good (all seats) */
  melted: number;
  nextId: number;
  rng: number;
  seq: number;
  log: LogEntry[];
  statTally: StatTally;
}

export type EngineAction =
  | { type: "buy"; seat: SeatIndex; step: number; from: "market" | "stock"; slot: number }
  | { type: "brew"; seat: SeatIndex; step: number; slot: number }
  | { type: "purge"; seat: SeatIndex; step: number; cardId: number }
  | { type: "end"; seat: SeatIndex; step: number }
  | { type: "timeout"; seat: SeatIndex; step: number };

const LOG_KEEP = 140;

export function isStateSyncStale(current: AlchemyState | null, synced: AlchemyState): boolean {
  if (!current) return false;
  return synced.seq < current.seq;
}

function log(s: AlchemyState, e: Omit<LogEntry, "seq">) {
  s.seq++;
  s.log.push({ seq: s.seq, ...e });
  if (s.log.length > LOG_KEEP) s.log.splice(0, s.log.length - LOG_KEEP);
}

/** next random number from the state's stream (mulberry32 stepping) */
function rand(s: AlchemyState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

function draw(s: AlchemyState, p: PlayerState, n: number): Card[] {
  const out: Card[] = [];
  for (let i = 0; i < n; i++) {
    if (!p.deck.length) {
      if (!p.discard.length) break;
      p.deck = shuffle(p.discard, () => rand(s));
      p.discard = [];
    }
    out.push(p.deck.pop()!);
  }
  p.hand.push(...out);
  return out;
}

const emptyPool = (): Pool => ({ coin: 0, fire: 0, water: 0, herb: 0, wild: 0, buys: BUY_LIMIT, purge: 0 });

/** Start `s.turn`'s turn: draw cards resolve (chaining), then the hand becomes the pool and resonance pays out. */
function beginTurn(s: AlchemyState) {
  const seat = s.turn;
  const p = s.players[seat];
  for (let i = 0; i < p.hand.length; i++) {
    const d = CARDS[p.hand[i].kind].draw;
    if (d) draw(s, p, d);
  }
  const pool = emptyPool();
  for (const c of p.hand) {
    const def = CARDS[c.kind];
    pool.coin += def.coin;
    pool.fire += def.fire;
    pool.water += def.water;
    pool.herb += def.herb;
    pool.wild += def.wild;
    pool.purge += def.purge;
  }
  s.pool = pool;
  s.icons = { fire: pool.fire, water: pool.water, herb: pool.herb };
  s.turnNo++;
  s.statTally = tallyMax(s.statTally, seat, "maxHand", p.hand.length);
  log(s, { kind: "turn", seat, round: s.round, n: p.hand.length });
  for (const e of ELEMENT_IDS) {
    const bonus = resonanceStars(s.icons[e]);
    if (!bonus) continue;
    p.stars += bonus;
    s.statTally = tallyAdd(s.statTally, seat, "resonance");
    s.statTally = tallyAdd(s.statTally, seat, "resonanceStars", bonus);
    log(s, { kind: "resonance", seat, element: e, n: bonus });
  }
}

export function startGame(playerCount: number, seed: number): AlchemyState {
  const rng = seededRng((seed ^ 0x3c1a9e55) | 0);
  let nextId = 1;
  const mk = (kind: CardKind): Card => ({ id: nextId++, kind });
  const marketKinds = CARD_KINDS.filter((k) => CARDS[k].source === "market").flatMap((k) => Array.from({ length: CARDS[k].count ?? 1 }, () => k));
  const marketDeck = shuffle(marketKinds, rng).map(mk);
  const orderDeck = shuffle(
    ORDER_TEMPLATES.map(([name, fire, water, herb, stars], i) => ({ id: i + 1, name, fire, water, herb, stars })),
    rng,
  );
  const players: PlayerState[] = Array.from({ length: playerCount }, () => ({
    deck: shuffle(START_DECK.map(mk), rng),
    hand: [],
    discard: [],
    bought: [],
    stars: 0,
    brews: 0,
  }));
  const s: AlchemyState = {
    playerCount,
    phase: "play",
    round: 1,
    step: 1,
    turnNo: 0,
    firstSeat: Math.floor(rng() * playerCount),
    turn: 0,
    players,
    pool: emptyPool(),
    icons: { fire: 0, water: 0, herb: 0 },
    market: marketDeck.splice(-MARKET_SLOTS).reverse(),
    marketDeck,
    orders: orderDeck.splice(-ORDER_SLOTS).reverse(),
    orderDeck,
    melted: 0,
    nextId,
    rng: (seed ^ 0x7f4a7c15) | 0,
    seq: 0,
    log: [],
    statTally: {},
  };
  for (const p of s.players) draw(s, p, HAND_SIZE);
  s.players.forEach((p, seat) => {
    p.stars = headStart(playerCount, (seat - s.firstSeat + playerCount) % playerCount);
  });
  s.turn = s.firstSeat;
  log(s, { kind: "round", seat: -1, round: 1 });
  beginTurn(s);
  return s;
}

function clone(state: AlchemyState): AlchemyState {
  return {
    ...state,
    players: state.players.map((p) => ({ ...p, deck: [...p.deck], hand: [...p.hand], discard: [...p.discard], bought: [...p.bought] })),
    pool: { ...state.pool },
    icons: { ...state.icons },
    market: [...state.market],
    marketDeck: [...state.marketDeck],
    orders: [...state.orders],
    orderDeck: [...state.orderDeck],
    log: [...state.log],
  };
}

export function pendingSeats(state: AlchemyState): SeatIndex[] {
  return state.phase === "play" ? [state.turn] : [];
}

// ───────────────────────── affordability ─────────────────────────

/** ✨ needed on top of the pool's own elements to brew `order` (Infinity-free: may exceed the pool's ✨). */
export function wildNeeded(pool: Pick<Pool, Element>, order: Pick<Order, Element>): number {
  return ELEMENT_IDS.reduce((a, e) => a + Math.max(0, order[e] - pool[e]), 0);
}
export const canBrew = (pool: Pool, order: Order | null): order is Order => !!order && wildNeeded(pool, order) <= pool.wild;

export function buyCost(state: AlchemyState, from: "market" | "stock", slot: number): { kind: CardKind; cost: number } | null {
  if (from === "stock") {
    const kind = STOCK_KINDS[slot];
    return kind ? { kind, cost: CARDS[kind].cost } : null;
  }
  const card = state.market[slot];
  return card ? { kind: card.kind, cost: CARDS[card.kind].cost } : null;
}

export function canBuy(state: AlchemyState, from: "market" | "stock", slot: number): boolean {
  const b = buyCost(state, from, slot);
  return !!b && state.pool.buys > 0 && state.pool.coin >= b.cost;
}

export function isLegal(state: AlchemyState, a: EngineAction): boolean {
  if (state.phase !== "play") return false;
  if (a.step !== state.step || a.seat !== state.turn) return false;
  switch (a.type) {
    case "end":
    case "timeout":
      return true;
    case "buy":
      return (a.from === "market" || a.from === "stock") && Number.isInteger(a.slot) && canBuy(state, a.from, a.slot);
    case "brew":
      return Number.isInteger(a.slot) && canBrew(state.pool, state.orders[a.slot] ?? null);
    case "purge":
      return state.pool.purge > 0 && state.players[a.seat].hand.some((c) => c.id === a.cardId);
    default:
      return false;
  }
}

export function applyAction(state: AlchemyState, action: EngineAction): AlchemyState {
  if (!isLegal(state, action)) return state;
  const s = clone(state);
  s.step++;
  switch (action.type) {
    case "buy":
      doBuy(s, action.from, action.slot);
      break;
    case "brew":
      doBrew(s, action.slot);
      break;
    case "purge":
      doPurge(s, action.cardId);
      break;
    case "end":
      endTurn(s, false);
      break;
    case "timeout":
      log(s, { kind: "timeout", seat: action.seat });
      autoFinish(s);
      endTurn(s, true);
      break;
  }
  return s;
}

function doBuy(s: AlchemyState, from: "market" | "stock", slot: number) {
  const seat = s.turn;
  const p = s.players[seat];
  let card: Card;
  if (from === "stock") {
    card = { id: s.nextId++, kind: STOCK_KINDS[slot] };
  } else {
    card = s.market[slot]!;
    s.market[slot] = s.marketDeck.pop() ?? null;
  }
  s.pool.coin -= CARDS[card.kind].cost;
  s.pool.buys--;
  p.bought.push(card);
  s.statTally = tallyAdd(s.statTally, seat, "bought");
  if (card.kind === "stone") s.statTally = tallyAdd(s.statTally, seat, "stones");
  log(s, { kind: "buy", seat, card: card.kind });
}

function doBrew(s: AlchemyState, slot: number) {
  const seat = s.turn;
  const p = s.players[seat];
  const order = s.orders[slot]!;
  for (const e of ELEMENT_IDS) {
    const own = Math.min(s.pool[e], order[e]);
    s.pool[e] -= own;
    s.pool.wild -= order[e] - own;
  }
  p.stars += order.stars;
  p.brews++;
  s.orders[slot] = s.orderDeck.pop() ?? null;
  s.statTally = tallyAdd(s.statTally, seat, "brews");
  s.statTally = tallyAdd(s.statTally, seat, "brewStars", order.stars);
  s.statTally = tallyMax(s.statTally, seat, "maxBrew", order.stars);
  if (order.stars >= 10) s.statTally = tallyAdd(s.statTally, seat, "elixirs");
  log(s, { kind: "brew", seat, order: order.name, n: order.stars });
}

function doPurge(s: AlchemyState, cardId: number) {
  const seat = s.turn;
  const p = s.players[seat];
  const idx = p.hand.findIndex((c) => c.id === cardId);
  const [card] = p.hand.splice(idx, 1);
  s.pool.purge--;
  s.melted++;
  s.statTally = tallyAdd(s.statTally, seat, "melted");
  log(s, { kind: "purge", seat, card: card.kind });
}

function endTurn(s: AlchemyState, timedOut: boolean) {
  const seat = s.turn;
  const p = s.players[seat];
  if (!timedOut) s.statTally = tallyAdd(s.statTally, seat, "turns");
  p.discard.push(...p.hand, ...p.bought);
  p.hand = [];
  p.bought = [];
  draw(s, p, HAND_SIZE);
  s.pool = emptyPool();
  const next = (seat + 1) % s.playerCount;
  if (next === s.firstSeat) {
    const reached = s.players.some((pl) => pl.stars >= GOAL_STARS);
    const noOrders = s.orders.every((o) => o === null);
    if (reached || noOrders || s.round >= ROUND_CAP) {
      s.phase = "gameOver";
      log(s, { kind: "end", seat: -1, round: s.round });
      finishStats(s);
      return;
    }
    s.round++;
    log(s, { kind: "round", seat: -1, round: s.round });
  }
  s.turn = next;
  beginTurn(s);
}

function finishStats(s: AlchemyState) {
  const ranks = computeRankings(s);
  s.players.forEach((p, seat) => {
    s.statTally = tallyMax(s.statTally, seat, "maxScore", p.stars);
    s.statTally = tallyMax(s.statTally, seat, "deckSize", deckOf(s, seat).length);
    if (ranks.find((r) => r.seat === seat)?.rank === 1) s.statTally = tallyAdd(s.statTally, seat, "gamesWon");
  });
}

/** Every card a seat owns right now. */
export const deckOf = (state: AlchemyState, seat: SeatIndex): Card[] => {
  const p = state.players[seat];
  return [...p.deck, ...p.hand, ...p.discard, ...p.bought];
};

export interface RankedSeat {
  seat: SeatIndex;
  rank: number;
  score: number;
  brews: number;
}

/** Most ⭐ wins; ties break on potions brewed, then share the rank. */
export function computeRankings(state: AlchemyState): RankedSeat[] {
  const rows = state.players.map((p, seat) => ({ seat, score: p.stars, brews: p.brews, rank: 0 }));
  rows.sort((a, b) => b.score - a.score || b.brews - a.brews || a.seat - b.seat);
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    r.rank = prev && prev.score === r.score && prev.brews === r.brews ? prev.rank : i + 1;
  });
  return rows;
}

// ───────────────────────── judgement (bots, 💡 hints, timeouts) ─────────────────────────

/**
 * The most ⭐ the pool can brew from the face-up orders, and the slot to
 * brew first for it (tries every subset — there are only 4 orders).
 */
export function bestBrew(pool: Pool, orders: readonly (Order | null)[]): { slot: number; stars: number } | null {
  let best: { slot: number; stars: number } | null = null;
  const n = orders.length;
  for (let mask = 1; mask < 1 << n; mask++) {
    const need = { fire: 0, water: 0, herb: 0 };
    let stars = 0;
    let first = -1;
    let ok = true;
    for (let i = 0; i < n; i++) {
      if (!(mask & (1 << i))) continue;
      const o = orders[i];
      if (!o) {
        ok = false;
        break;
      }
      need.fire += o.fire;
      need.water += o.water;
      need.herb += o.herb;
      stars += o.stars;
      if (first < 0 || o.stars > orders[first]!.stars) first = i;
    }
    if (!ok || wildNeeded(pool, need) > pool.wild) continue;
    if (!best || stars > best.stars) best = { slot: first, stars };
  }
  return best;
}

/** How much each element is worth to `seat` right now: face-up demand plus what the deck already leans to (resonance). */
export function elementWeights(state: AlchemyState, seat: SeatIndex): Record<Element, number> {
  const owned = { fire: 0, water: 0, herb: 0 };
  for (const c of deckOf(state, seat)) for (const e of ELEMENT_IDS) owned[e] += CARDS[c.kind][e];
  const demand = { fire: 0, water: 0, herb: 0 };
  for (const o of state.orders) if (o) for (const e of ELEMENT_IDS) demand[e] += o[e] * (o.stars / Math.max(1, orderSize(o)));
  const out = { fire: 0, water: 0, herb: 0 };
  for (const e of ELEMENT_IDS) out[e] = 0.85 + 0.08 * demand[e] + 0.12 * owned[e];
  return out;
}

/** Rough worth of adding one card of `kind` to `seat`'s deck (bots and 💡). */
export function cardValue(state: AlchemyState, seat: SeatIndex, kind: CardKind): number {
  const def = CARDS[kind];
  const deck = deckOf(state, seat);
  const size = deck.length;
  const ew = elementWeights(state, seat);
  const maxStars = Math.max(...state.players.map((p) => p.stars));
  const late = maxStars >= GOAL_STARS - 8 || state.round >= ROUND_CAP - 3;
  // coins matter less once the deck already buys what it wants
  const density = deck.reduce((a, c) => a + CARDS[c.kind].coin, 0) / Math.max(1, size);
  const coinW = late ? 0.4 : Math.max(0.45, 1.3 - 0.65 * density);
  const elW = late ? 1.35 : 1;
  let v = def.coin * coinW;
  for (const e of ELEMENT_IDS) v += def[e] * ew[e] * elW;
  v += def.wild * 1.55 * elW;
  // a drawn card is worth about the deck's average card
  const avg = deck.reduce((a, c) => a + CARDS[c.kind].coin * coinW + (CARDS[c.kind].fire + CARDS[c.kind].water + CARDS[c.kind].herb) * elW + CARDS[c.kind].wild * 1.5, 0) / Math.max(1, size);
  v += def.draw * avg * (size >= 14 ? 1 : 0.75);
  const junk = deck.filter((c) => c.kind === "cracked" || c.kind === "pouch").length;
  v += Math.min(def.purge, junk) * (state.round <= 6 ? 0.7 : 0.15);
  return v;
}

/** A card worth keeping out of the deck for good, if the hand has one. */
export function purgeTarget(state: AlchemyState, seat: SeatIndex): Card | null {
  const hand = state.players[seat].hand;
  const cracked = hand.find((c) => c.kind === "cracked");
  if (cracked) return cracked;
  const deck = deckOf(state, seat);
  const money = deck.reduce((a, c) => a + CARDS[c.kind].coin, 0);
  // thin the 💰1 pouches once the deck can afford things without them
  if (state.round <= 9 && money - 1 >= 7) return hand.find((c) => c.kind === "pouch") ?? null;
  return null;
}

export type Plan = { type: "buy"; from: "market" | "stock"; slot: number } | { type: "brew"; slot: number } | { type: "purge"; cardId: number } | { type: "end" };

/** The best affordable buy by value, or null if nothing is worth a slot in the deck. */
export function bestBuy(state: AlchemyState, seat: SeatIndex, pick?: (options: { from: "market" | "stock"; slot: number; v: number }[]) => { from: "market" | "stock"; slot: number } | null): { from: "market" | "stock"; slot: number } | null {
  if (state.pool.buys <= 0) return null;
  const options: { from: "market" | "stock"; slot: number; v: number }[] = [];
  state.market.forEach((c, slot) => {
    if (c && CARDS[c.kind].cost <= state.pool.coin) options.push({ from: "market", slot, v: cardValue(state, seat, c.kind) });
  });
  STOCK_KINDS.forEach((k, slot) => {
    if (CARDS[k].cost <= state.pool.coin) options.push({ from: "stock", slot, v: cardValue(state, seat, k) });
  });
  // a card has to beat the 💰1 pouch it dilutes the deck like, or it isn't worth taking
  const good = options.filter((o) => o.v >= 1.6).sort((a, b) => b.v - a.v || (a.from === b.from ? a.slot - b.slot : a.from === "market" ? -1 : 1));
  if (!good.length) return null;
  if (pick) return pick(good);
  // with two buys left, see whether two cheaper cards beat the single best one
  if (state.pool.buys >= 2 && good.length >= 2) {
    const cost = (o: { from: "market" | "stock"; slot: number }) => buyCost(state, o.from, o.slot)!.cost;
    let pair: { a: (typeof good)[number]; v: number } | null = null;
    for (let i = 0; i < good.length; i++)
      for (let j = i + 1; j < good.length; j++) {
        const a = good[i];
        const b = good[j];
        const sameStock = a.from === "stock" && b.from === "stock" && a.slot === b.slot;
        if (!sameStock && cost(a) + cost(b) <= state.pool.coin && (!pair || a.v + b.v > pair.v)) pair = { a, v: a.v + b.v };
      }
    // stock cards can be bought twice
    for (const o of good) if (o.from === "stock" && cost(o) * 2 <= state.pool.coin && (!pair || o.v * 2 > pair.v)) pair = { a: o, v: o.v * 2 };
    if (pair && pair.v > good[0].v) return pair.a;
  }
  return good[0];
}

/** The deterministic next step of a sensible turn: brew → melt junk → buy → end. */
export function planStep(state: AlchemyState, seat: SeatIndex): Plan {
  const brew = bestBrew(state.pool, state.orders);
  if (brew) return { type: "brew", slot: brew.slot };
  if (state.pool.purge > 0) {
    const t = purgeTarget(state, seat);
    if (t) return { type: "purge", cardId: t.id };
  }
  const buy = bestBuy(state, seat);
  if (buy) return { type: "buy", ...buy };
  return { type: "end" };
}

export const planToAction = (state: AlchemyState, seat: SeatIndex, plan: Plan): EngineAction => ({ ...plan, seat, step: state.step }) as EngineAction;

/** Timeout: play out the rest of the turn with the sensible plan (in place, before `endTurn`). */
function autoFinish(s: AlchemyState) {
  for (let guard = 0; guard < 20; guard++) {
    const plan = planStep(s, s.turn);
    if (plan.type === "end") return;
    if (plan.type === "buy") doBuy(s, plan.from, plan.slot);
    else if (plan.type === "brew") doBrew(s, plan.slot);
    else doPurge(s, plan.cardId);
  }
}
