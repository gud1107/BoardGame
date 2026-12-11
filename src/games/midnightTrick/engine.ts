import { seededRng, shuffle } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 야식 트릭 (Midnight Trick) — original 3-6p trick-taking game with secret bids.
 * Rules: boardGameRule/야식트릭/야식트릭.md.
 *
 * Six rounds with growing hands (2 → 7 cards). Each round a 🌙 topping card
 * is flipped: it names the trump suit, or bends the round (no trump, lowest
 * card wins, doubled bonus). Everyone bids at once, in secret, how many
 * tricks they will take; bids are revealed together. Then tricks are played
 * clockwise: follow the led suit if you can, highest trump wins, otherwise
 * the highest card of the led suit. Each trick taken is 1 point and hitting
 * your bid exactly adds the topping's bonus. Pure + deterministic for
 * lockstep: all randomness is `state.rng`.
 */

export type SeatIndex = number;

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 6;
/** cards dealt to each player per round */
export const ROUND_HANDS = [2, 3, 4, 5, 6, 7] as const;
export const ROUNDS = ROUND_HANDS.length;
export const RANKS = 12;
export const FIRST_BID_MS = 45_000;
export const BID_MS = 30_000;
export const PLAY_MS = 20_000;
export const stepMs = (state: { phase: Phase; round: number }) => (state.phase === "bid" ? (state.round === 1 ? FIRST_BID_MS : BID_MS) : PLAY_MS);

export type Suit = "chicken" | "pizza" | "ramen" | "dumpling";
export const SUIT_IDS: readonly Suit[] = ["chicken", "pizza", "ramen", "dumpling"];
export const SUITS: Record<Suit, { emoji: string; name: string; shape: string; color: string }> = {
  chicken: { emoji: "🍗", name: "치킨", shape: "♥", color: "#ef4444" },
  pizza: { emoji: "🍕", name: "피자", shape: "◆", color: "#f59e0b" },
  ramen: { emoji: "🍜", name: "라면", shape: "♣", color: "#22c55e" },
  dumpling: { emoji: "🥟", name: "만두", shape: "♠", color: "#60a5fa" },
};

export type ToppingId = Suit | "diet" | "dawn" | "double";
export interface Topping {
  id: ToppingId;
  emoji: string;
  name: string;
  /** the trump suit this round, if any */
  trump: Suit | null;
  /** the lowest card wins instead of the highest */
  lowWins: boolean;
  /** multiplier on the exact-bid bonus */
  bonusMul: number;
  rule: string;
}
/** Numbers tuned by self-play (rulebook §7). */
export const TUNING = { exactBase: 8, exactPerBid: 2, trickPoint: 1 };
/** bonus for hitting a bid exactly (before the topping's multiplier) */
export const exactBonus = (bid: number) => TUNING.exactBase + TUNING.exactPerBid * bid;
export const TOPPINGS: Record<ToppingId, Topping> = {
  chicken: { id: "chicken", emoji: "🍗", name: "치킨 데이", trump: "chicken", lowWins: false, bonusMul: 1, rule: "🍗 치킨이 으뜸패 — 어떤 무늬보다 강해요." },
  pizza: { id: "pizza", emoji: "🍕", name: "피자 데이", trump: "pizza", lowWins: false, bonusMul: 1, rule: "🍕 피자가 으뜸패 — 어떤 무늬보다 강해요." },
  ramen: { id: "ramen", emoji: "🍜", name: "라면 데이", trump: "ramen", lowWins: false, bonusMul: 1, rule: "🍜 라면이 으뜸패 — 어떤 무늬보다 강해요." },
  dumpling: { id: "dumpling", emoji: "🥟", name: "만두 데이", trump: "dumpling", lowWins: false, bonusMul: 1, rule: "🥟 만두가 으뜸패 — 어떤 무늬보다 강해요." },
  diet: { id: "diet", emoji: "🥗", name: "다이어트 선언", trump: null, lowWins: false, bonusMul: 1, rule: "으뜸패 없음 — 먼저 낸 무늬에서 가장 높은 숫자가 이겨요." },
  dawn: { id: "dawn", emoji: "🌙", name: "새벽 반전", trump: null, lowWins: true, bonusMul: 1, rule: "으뜸패 없음 · 거꾸로! 먼저 낸 무늬에서 가장 낮은 숫자가 이겨요." },
  double: { id: "double", emoji: "🍱", name: "곱빼기", trump: null, lowWins: false, bonusMul: 2, rule: `으뜸패 없음 · 대신 예측을 정확히 맞히면 보너스가 두 배!` },
};
export const TOPPING_IDS = Object.keys(TOPPINGS) as ToppingId[];

export interface Card {
  id: number;
  suit: Suit;
  rank: number;
}

export interface Play {
  seat: SeatIndex;
  card: Card;
}

export type Phase = "bid" | "play" | "gameOver";
export type LogKind = "round" | "bids" | "trick" | "timeout" | "score" | "end";
export interface LogEntry {
  seq: number;
  kind: LogKind;
  seat: SeatIndex;
  round?: number;
  n?: number;
  card?: Card;
}

export interface RoundResult {
  topping: ToppingId;
  bids: number[];
  taken: number[];
  scores: number[];
}

export interface TrickState {
  playerCount: number;
  phase: Phase;
  round: number;
  /** bumps on every resolved step (all bids in, each card) — actions carry it so a stale tap can't land on the next step */
  step: number;
  /** this round's topping */
  topping: ToppingId;
  /** the order toppings come out in this game */
  toppingOrder: ToppingId[];
  hands: Card[][];
  /** secret bids (null until given); revealed to everyone once the last bid is in */
  bids: (number | null)[];
  taken: number[];
  /** seat that leads round 1 (random, so no seat number is always first) */
  firstStarter: SeatIndex;
  /** seat that leads the round's first trick */
  starter: SeatIndex;
  /** whose turn it is in the play phase */
  turn: SeatIndex;
  trick: Play[];
  /** 1-based trick number within the round */
  trickNo: number;
  lastTrick: { plays: Play[]; winner: SeatIndex } | null;
  history: RoundResult[];
  totals: number[];
  rng: number;
  seq: number;
  log: LogEntry[];
  statTally: StatTally;
}

export type EngineAction =
  | { type: "bid"; seat: SeatIndex; step: number; bid: number }
  | { type: "play"; seat: SeatIndex; step: number; cardId: number }
  | { type: "timeout"; seat: SeatIndex; step: number };

const LOG_KEEP = 120;

export function isStateSyncStale(current: TrickState | null, synced: TrickState): boolean {
  if (!current) return false;
  return synced.seq < current.seq;
}

function log(s: TrickState, e: Omit<LogEntry, "seq">) {
  s.seq++;
  s.log.push({ seq: s.seq, ...e });
  if (s.log.length > LOG_KEEP) s.log.splice(0, s.log.length - LOG_KEEP);
}

export const handSize = (round: number) => ROUND_HANDS[round - 1] ?? ROUND_HANDS[ROUND_HANDS.length - 1];
export const toppingOf = (state: { topping: ToppingId }) => TOPPINGS[state.topping];

/** cards sorted for display: by suit, then rank */
export const sortHand = (hand: readonly Card[]) => [...hand].sort((a, b) => SUIT_IDS.indexOf(a.suit) - SUIT_IDS.indexOf(b.suit) || a.rank - b.rank);

function buildDeck(): Omit<Card, "id">[] {
  const out: Omit<Card, "id">[] = [];
  for (const suit of SUIT_IDS) for (let rank = 1; rank <= RANKS; rank++) out.push({ suit, rank });
  return out;
}

function deal(s: TrickState) {
  const rng = seededRng(s.rng);
  s.rng = (s.rng + 0x6d2b79f5 * (s.round + 1)) | 0;
  const deck = shuffle(buildDeck(), rng);
  const n = handSize(s.round);
  let id = s.round * 1000;
  s.hands = Array.from({ length: s.playerCount }, (_, seat) => deck.slice(seat * n, seat * n + n).map((c) => ({ ...c, id: id++ })));
  s.topping = s.toppingOrder[s.round - 1];
  s.bids = s.hands.map(() => null);
  s.taken = s.hands.map(() => 0);
  s.starter = (s.firstStarter + s.round - 1) % s.playerCount;
  s.turn = s.starter;
  s.trick = [];
  s.trickNo = 1;
  s.lastTrick = null;
  s.phase = "bid";
}

export function startGame(playerCount: number, seed: number): TrickState {
  const rng = seededRng((seed ^ 0x2f6b1a3d) | 0);
  const s: TrickState = {
    playerCount,
    phase: "bid",
    round: 1,
    step: 1,
    topping: "diet",
    toppingOrder: shuffle([...TOPPING_IDS], rng).slice(0, ROUNDS),
    firstStarter: Math.floor(rng() * playerCount),
    hands: [],
    bids: [],
    taken: [],
    starter: 0,
    turn: 0,
    trick: [],
    trickNo: 1,
    lastTrick: null,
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

function clone(state: TrickState): TrickState {
  return {
    ...state,
    hands: state.hands.map((h) => [...h]),
    bids: [...state.bids],
    taken: [...state.taken],
    trick: [...state.trick],
    history: [...state.history],
    totals: [...state.totals],
    log: [...state.log],
  };
}

export function pendingSeats(state: TrickState): SeatIndex[] {
  if (state.phase === "bid") {
    const out: SeatIndex[] = [];
    state.bids.forEach((b, seat) => {
      if (b === null) out.push(seat);
    });
    return out;
  }
  if (state.phase === "play") return [state.turn];
  return [];
}

// ───────────────────────── trick rules ─────────────────────────

export const leadSuit = (trick: readonly Play[]): Suit | null => trick[0]?.card.suit ?? null;

/** Does `a` beat `b` (the card currently winning a trick led in `lead`)? */
export function beats(a: Card, b: Card, lead: Suit, topping: Topping): boolean {
  const t = topping.trump;
  if (t) {
    if (a.suit === t && b.suit !== t) return true;
    if (b.suit === t && a.suit !== t) return false;
  }
  if (a.suit !== b.suit) return a.suit === lead && b.suit !== lead;
  return topping.lowWins ? a.rank < b.rank : a.rank > b.rank;
}

/** Index into `plays` of the play winning the trick so far. */
export function winningIndex(plays: readonly Play[], topping: Topping): number {
  if (!plays.length) return -1;
  const lead = plays[0].card.suit;
  let best = 0;
  for (let i = 1; i < plays.length; i++) if (beats(plays[i].card, plays[best].card, lead, topping)) best = i;
  return best;
}

/** Cards `seat` may play now: must follow the led suit when able. */
export function legalCards(state: TrickState, seat: SeatIndex): Card[] {
  const hand = state.hands[seat] ?? [];
  const lead = leadSuit(state.trick);
  if (!lead) return hand;
  const follow = hand.filter((c) => c.suit === lead);
  return follow.length ? follow : hand;
}

export function isLegal(state: TrickState, a: EngineAction): boolean {
  if (a.step !== state.step) return false;
  if (!Number.isInteger(a.seat) || a.seat < 0 || a.seat >= state.playerCount) return false;
  if (state.phase === "bid") {
    if (state.bids[a.seat] !== null) return false;
    if (a.type === "timeout") return true;
    return a.type === "bid" && Number.isInteger(a.bid) && a.bid >= 0 && a.bid <= handSize(state.round);
  }
  if (state.phase === "play") {
    if (a.seat !== state.turn) return false;
    if (a.type === "timeout") return true;
    return a.type === "play" && legalCards(state, a.seat).some((c) => c.id === a.cardId);
  }
  return false;
}

export function applyAction(state: TrickState, action: EngineAction): TrickState {
  if (!isLegal(state, action)) return state;
  const s = clone(state);
  if (state.phase === "bid") {
    if (action.type === "timeout") log(s, { kind: "timeout", seat: action.seat });
    s.bids[action.seat] = action.type === "bid" ? action.bid : autoBid(s, action.seat);
    s.seq++;
    if (pendingSeats(s).length === 0) {
      s.phase = "play";
      s.step++;
      log(s, { kind: "bids", seat: -1, round: s.round, n: s.bids.reduce<number>((a, b) => a + (b ?? 0), 0) });
    }
    return s;
  }
  if (action.type === "timeout") log(s, { kind: "timeout", seat: action.seat });
  const cardId = action.type === "play" ? action.cardId : autoPlay(s, action.seat);
  playCard(s, action.seat, cardId);
  return s;
}

function playCard(s: TrickState, seat: SeatIndex, cardId: number) {
  const hand = s.hands[seat];
  const idx = hand.findIndex((c) => c.id === cardId);
  const [card] = hand.splice(idx, 1);
  s.trick = [...s.trick, { seat, card }];
  s.step++;
  s.seq++;
  if (s.trick.length < s.playerCount) {
    s.turn = (seat + 1) % s.playerCount;
    return;
  }
  const top = toppingOf(s);
  const w = s.trick[winningIndex(s.trick, top)];
  s.taken[w.seat]++;
  s.statTally = tallyAdd(s.statTally, w.seat, "tricks");
  if (top.trump && w.card.suit === top.trump && leadSuit(s.trick) !== top.trump) s.statTally = tallyAdd(s.statTally, w.seat, "trumpCuts");
  s.lastTrick = { plays: s.trick, winner: w.seat };
  log(s, { kind: "trick", seat: w.seat, round: s.round, n: s.trickNo, card: w.card });
  s.trick = [];
  s.turn = w.seat;
  s.trickNo++;
  if (s.hands.every((h) => h.length === 0)) scoreRound(s);
}

/** Points for one seat's round: a point per trick, plus the exact-bid bonus (doubled on 🍱 곱빼기). */
export function roundScore(bid: number, taken: number, topping: Topping): number {
  return taken * TUNING.trickPoint + (bid === taken ? exactBonus(bid) * topping.bonusMul : 0);
}

function scoreRound(s: TrickState) {
  const top = toppingOf(s);
  const bids = s.bids.map((b) => b ?? 0);
  const scores = bids.map((b, seat) => roundScore(b, s.taken[seat], top));
  scores.forEach((sc, seat) => {
    s.totals[seat] += sc;
    s.statTally = tallyAdd(s.statTally, seat, "rounds");
    if (bids[seat] === s.taken[seat]) {
      s.statTally = tallyAdd(s.statTally, seat, "exact");
      s.statTally = tallyMax(s.statTally, seat, "maxExactBid", bids[seat]);
      if (bids[seat] === 0) s.statTally = tallyAdd(s.statTally, seat, "zeroExact");
      if (top.id === "double") s.statTally = tallyAdd(s.statTally, seat, "doubleExact");
    }
    log(s, { kind: "score", seat, round: s.round, n: sc });
  });
  s.history = [...s.history, { topping: s.topping, bids, taken: [...s.taken], scores }];
  if (s.round >= ROUNDS) {
    s.phase = "gameOver";
    s.step++;
    log(s, { kind: "end", seat: -1 });
    finishStats(s);
    return;
  }
  s.round++;
  deal(s);
  s.step++;
  log(s, { kind: "round", seat: -1, round: s.round });
}

function finishStats(s: TrickState) {
  const ranks = computeRankings(s);
  s.totals.forEach((t, seat) => {
    s.statTally = tallyMax(s.statTally, seat, "maxScore", t);
    const exact = exactCount(s, seat);
    if (exact === ROUNDS) s.statTally = tallyAdd(s.statTally, seat, "perfectGames");
    if (ranks.find((r) => r.seat === seat)?.rank === 1) s.statTally = tallyAdd(s.statTally, seat, "gamesWon");
  });
}

export interface RankedSeat {
  seat: SeatIndex;
  rank: number;
  score: number;
  exact: number;
}

export const exactCount = (state: TrickState, seat: SeatIndex) => state.history.reduce((a, h) => a + (h.bids[seat] === h.taken[seat] ? 1 : 0), 0);

/** Highest total wins; ties break on exact bids, then share the rank. */
export function computeRankings(state: TrickState): RankedSeat[] {
  const rows = state.totals.map((score, seat) => ({ seat, score, exact: exactCount(state, seat), rank: 0 }));
  rows.sort((a, b) => b.score - a.score || b.exact - a.exact || a.seat - b.seat);
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    r.rank = prev && prev.score === r.score && prev.exact === r.exact ? prev.rank : i + 1;
  });
  return rows;
}

// ───────────────────────── card judgement (bots, hints, timeouts) ─────────────────────────

/** 1..12 strength within a suit, low ranks strong in a 🌙 dawn round. */
export const power = (card: Card, topping: Topping) => (topping.lowWins ? RANKS + 1 - card.rank : card.rank);

/** how much more often a strong card holds up at each table size (self-play calibrated: bids ≈ tricks) */
const CROWD: Record<number, number> = { 3: 1.32, 4: 1.05, 5: 0.86, 6: 0.74 };

/**
 * Rough chance a card takes a trick on its own. More players means more
 * danger of being beaten or trumped; a small trump gains value when the hand
 * is void in another suit.
 */
export function winChance(card: Card, hand: readonly Card[], topping: Topping, players: number): number {
  const p = power(card, topping);
  const crowd = CROWD[Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, players))];
  if (topping.trump && card.suit === topping.trump) {
    const base = p >= 11 ? 0.97 : p >= 9 ? 0.82 : p >= 6 ? 0.6 : 0.4;
    const shortSuits = SUIT_IDS.filter((s) => s !== topping.trump && !hand.some((c) => c.suit === s)).length;
    return Math.min(0.98, base * crowd + (p < 9 ? 0.06 * shortSuits : 0));
  }
  const length = hand.filter((c) => c.suit === card.suit).length;
  // long suits get trumped / run out of winners; high cards with company are safer
  const base = p >= 12 ? 0.88 : p === 11 ? 0.62 : p === 10 ? 0.36 : p === 9 ? 0.16 : 0.04;
  const trumpRisk = topping.trump ? Math.max(0.55, 1 - 0.07 * (players - 1) - 0.05 * Math.max(0, length - 2)) : 1;
  return base * crowd * trumpRisk;
}

/** Expected tricks from a hand (before any card is played). */
export function estimateTricks(hand: readonly Card[], topping: Topping, players: number): number {
  return hand.reduce((a, c) => a + winChance(c, hand, topping, players), 0);
}

/** Deterministic suggested bid (timeouts and 💡 hints). */
export function autoBid(state: TrickState, seat: SeatIndex): number {
  const est = estimateTricks(state.hands[seat], toppingOf(state), state.playerCount);
  return Math.max(0, Math.min(handSize(state.round), Math.round(est)));
}

/**
 * Deterministic card to play (timeouts, 💡 hints, strong bots): chase tricks
 * while short of the bid, duck them once it's made.
 */
export function autoPlay(state: TrickState, seat: SeatIndex): number {
  return choosePlay(state, seat).id;
}

export function choosePlay(state: TrickState, seat: SeatIndex): Card {
  const top = toppingOf(state);
  const legal = legalCards(state, seat);
  const bid = state.bids[seat] ?? 0;
  const need = bid - state.taken[seat];
  const left = state.hands[seat].length;
  const wantWin = need > 0;
  // weakest → strongest by how likely the card is to win the trick
  const strength = (c: Card) => (top.trump && c.suit === top.trump ? 100 : 0) + power(c, top);
  const asc = [...legal].sort((a, b) => strength(a) - strength(b) || a.id - b.id);
  if (!state.trick.length) {
    if (wantWin) {
      // lead a sure-looking winner; when every remaining trick is needed, lead the strongest
      const offTrump = asc.filter((c) => c.suit !== top.trump);
      const bigOff = [...offTrump].reverse().find((c) => power(c, top) >= 11);
      if (need >= left) return asc[asc.length - 1];
      return bigOff ?? asc[asc.length - 1];
    }
    // lead the safest low card, off trump first
    const offTrump = asc.filter((c) => c.suit !== top.trump);
    return offTrump[0] ?? asc[0];
  }
  const lead = state.trick[0].card.suit;
  const winning = state.trick[winningIndex(state.trick, top)].card;
  const winners = asc.filter((c) => beats(c, winning, lead, top));
  const losers = asc.filter((c) => !beats(c, winning, lead, top));
  const last = state.trick.length === state.playerCount - 1;
  if (wantWin) {
    if (winners.length) return last ? winners[0] : (winners.find((c) => strength(c) - strength(winning) >= 2 || power(c, top) >= 11) ?? winners[winners.length - 1]);
    return losers[0];
  }
  // bid already made (or zero): shed the most dangerous card that still loses
  if (losers.length) return losers[losers.length - 1];
  return last ? winners[winners.length - 1] : winners[0];
}
