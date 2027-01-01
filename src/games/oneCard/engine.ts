import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";
import { attackPower, fullDeck, HIDDEN, isJoker, rankOf, sortHand, suitOf } from "./cards";

/**
 * 원카드 (One Card) — 2-8p shedding card game, Korean house rules.
 * Rules (source of truth): boardGameRule/원카드/원카드.md.
 *
 * Play a card that matches the top card's suit or rank. Attack cards (2 → 2,
 * A → 3, ♠A → 5, 흑백 조커 → 5, 컬러 조커 → 7) make the next player draw unless
 * they counter with an attack at least as strong (the attack stacks) or block
 * a 2 with the 3 of its suit. J skips the next player, Q reverses the order
 * (with two players it acts like J), K gives the player one more turn, 7
 * changes the suit, a joker leaves "anything goes" on top. No playable card
 * (or not wanting to play) → draw one and the turn ends.
 *
 * Down to one card → shout 원카드! Anyone else who presses 잡았다! first makes
 * that player draw one. Reaching the bankruptcy limit knocks a player out.
 * First to empty their hand wins (or, in "끝까지" mode, play on for every place).
 *
 * Pure + deterministic for lockstep and the secure server: all randomness
 * comes from `state.rng`. `oneView` hides the rng, other hands and the deck.
 */

export type Seat = number;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const TURN_SECONDS = [10, 15, 25] as const;
/** 0 = no bankruptcy */
export const BANKRUPT_LIMITS = [20, 15, 0] as const;
export const MODES = ["first", "full"] as const;
/** how long the 원카드 / 잡았다 window stays open */
export const CALL_MS = 3000;
/** cards a player draws when someone catches them before they call */
export const CATCH_PENALTY = 1;

/** starting hand size by player count */
export function handSizeFor(n: number): number {
  return n <= 4 ? 7 : n <= 6 ? 6 : 5;
}

export interface GameOptions {
  turnSeconds: (typeof TURN_SECONDS)[number];
  /** hand size that bankrupts a player (0 = off) */
  bankrupt: (typeof BANKRUPT_LIMITS)[number];
  /** "first": the game ends when someone goes out · "full": play on until every place is decided */
  mode: (typeof MODES)[number];
  /** play with the two jokers */
  jokers: boolean;
}
export const DEFAULT_OPTIONS: GameOptions = { turnSeconds: 15, bankrupt: 20, mode: "first", jokers: true };

export type PlayEffect = "normal" | "attack" | "counter" | "block" | "skip" | "reverse" | "again" | "change";
export type DrawReason = "attack" | "noplay" | "voluntary" | "timeout" | "caught";

/** One public event, newest first in `log`. Sounds and bots read these. */
export interface Rec {
  id: number;
  /** turn counter when it happened */
  turn: number;
  kind: "play" | "draw" | "call" | "catch" | "safe" | "broke" | "out" | "reshuffle" | "stall";
  seat: Seat;
  /** play: the card */
  card?: number;
  /** play: suit on top afterwards (null = anything goes) · draw: suit that was asked for */
  suit?: number | null;
  /** draw: rank that was asked for (0 = joker on top) */
  rank?: number;
  effect?: PlayEffect;
  /** play: attack pending afterwards · draw: cards drawn · broke: cards returned · reshuffle: cards shuffled */
  count?: number;
  /** draw: cards that should have been drawn */
  wanted?: number;
  reason?: DrawReason;
  /** catch: who was caught */
  target?: Seat;
  /** out: place (1 = first) */
  place?: number;
  /** play: the player called 원카드 while playing (armed) */
  armed?: boolean;
}

export type Phase = "play" | "call" | "ended";

export interface GameState {
  /** 0 in every view */
  seed: number;
  /** seat this copy was filtered for (oneView), -1 = full state */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  phase: Phase;
  /** timer key: bumps whenever a new timed step starts; actions carry it */
  stage: number;
  /** bumps on every applied action */
  seq: number;
  /** 0 in every view */
  rng: number;
  /** sorted hands; in a view the cards the viewer may not see are -1 */
  hands: number[][];
  /** draw pile, last = next card; all -1 in a view */
  deck: number[];
  /** played cards, last = top (public) */
  discard: number[];
  /** suit to follow (null = anything, after a joker) */
  suit: number | null;
  /** cards the player to move must draw unless they counter (0 = no attack) */
  pending: number;
  /** strength of the last attack card — a counter must be at least this */
  attackPower: number;
  turn: Seat;
  /** who moved first (missing in matches that started before 2027-01-02) */
  first?: Seat;
  dir: 1 | -1;
  /** actions taken so far (1-based) */
  turns: number;
  /** open 원카드 window: who is down to one card, and which bots already let it pass */
  call: { seat: Seat; passed: Seat[] } | null;
  /** seats that emptied their hand, in order ("full" mode) */
  out: Seat[];
  /** seats knocked out by the bankruptcy limit, in order */
  broke: Seat[];
  log: Rec[];
  nextId: number;
  idleStreak: number[];
  /** consecutive turns where nobody could play or draw */
  stall: number;
  tally: StatTally;
  winner: Seat | null;
  outcome: { reason: "empty" | "lastStanding" | "stall" } | null;
}

export type EngineAction =
  | { type: "PLAY"; seat: Seat; stage: number; card: number; suit?: number; call?: boolean }
  | { type: "DRAW"; seat: Seat; stage: number }
  | { type: "CALL"; seat: Seat; stage: number }
  | { type: "CATCH"; seat: Seat; stage: number }
  /** bot-only: this bot lets the 원카드 window pass (keeps the timer running) */
  | { type: "DECLINE"; seat: Seat; stage: number }
  | { type: "TIMEOUT"; stage: number };

const LOG_CAP = 80;

// ───────────────────────── helpers ─────────────────────────

export const topCard = (s: Pick<GameState, "discard">) => s.discard[s.discard.length - 1];

export function isActive(s: Pick<GameState, "out" | "broke">, seat: Seat): boolean {
  return !s.out.includes(seat) && !s.broke.includes(seat);
}

export function activeSeats(s: Pick<GameState, "seatCount" | "out" | "broke">): Seat[] {
  return Array.from({ length: s.seatCount }, (_, i) => i).filter((i) => isActive(s, i));
}

/** Next seat still in the game, going `dir` from `from` (from itself is skipped unless it is the only one). */
export function nextActive(s: Pick<GameState, "seatCount" | "out" | "broke" | "dir">, from: Seat, dir: 1 | -1 = s.dir): Seat {
  const n = s.seatCount;
  for (let i = 1; i <= n; i++) {
    const seat = (((from + dir * i) % n) + n) % n;
    if (isActive(s, seat)) return seat;
  }
  return from;
}

/** Can `card` go on the table right now (ignores whose turn it is)? */
export function canPlay(s: Pick<GameState, "discard" | "suit" | "pending" | "attackPower">, card: number): boolean {
  const top = topCard(s);
  if (s.pending > 0) {
    const p = attackPower(card);
    if (p > 0) {
      if (p < s.attackPower) return false;
      if (isJoker(card) || isJoker(top)) return true;
      return rankOf(card) === rankOf(top) || suitOf(card) === s.suit;
    }
    // the 3 of the same suit blocks a 2
    return !isJoker(top) && rankOf(top) === 2 && rankOf(card) === 3 && suitOf(card) === suitOf(top);
  }
  if (isJoker(card) || s.suit === null) return true;
  return suitOf(card) === s.suit || rankOf(card) === rankOf(top);
}

/** Distinct cards `seat` may play now (empty when it isn't their move). */
export function legalCards(s: GameState, seat: Seat): number[] {
  if (s.phase !== "play" || s.turn !== seat) return [];
  return [...new Set(s.hands[seat])].filter((c) => c >= 0 && canPlay(s, c));
}

/** The effect `card` would have if played now. */
export function effectOf(s: Pick<GameState, "pending">, card: number): PlayEffect {
  const p = attackPower(card);
  if (s.pending > 0) return p > 0 ? "counter" : "block";
  if (p > 0) return "attack";
  const r = rankOf(card);
  if (r === 11) return "skip";
  if (r === 12) return "reverse";
  if (r === 13) return "again";
  if (r === 7) return "change";
  return "normal";
}

/** Who moves after `seat` plays a card with `effect` (also returns the new direction). */
export function nextAfter(s: Pick<GameState, "seatCount" | "out" | "broke" | "dir">, seat: Seat, effect: PlayEffect): { next: Seat; dir: 1 | -1 } {
  let dir = s.dir;
  if (effect === "again") return { next: isActive(s, seat) ? seat : nextActive(s, seat, dir), dir };
  if (effect === "skip") return { next: nextActive(s, nextActive(s, seat, dir), dir), dir };
  if (effect === "reverse") {
    const alive = activeSeats(s).length;
    // with two players a reverse hands the turn straight back, like a skip
    if (alive <= 2 && isActive(s, seat)) return { next: seat, dir };
    dir = dir === 1 ? -1 : 1;
    return { next: nextActive({ ...s, dir }, seat, dir), dir };
  }
  return { next: nextActive(s, seat, dir), dir };
}

function clone(s: GameState): GameState {
  return {
    ...s,
    hands: s.hands.map((h) => [...h]),
    deck: [...s.deck],
    discard: [...s.discard],
    call: s.call ? { seat: s.call.seat, passed: [...s.call.passed] } : null,
    out: [...s.out],
    broke: [...s.broke],
    log: [...s.log],
    idleStreak: [...s.idleStreak],
  };
}

function nextRandom(s: GameState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

function shuffleInPlace(s: GameState, arr: number[]) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(s) * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

function pushLog(s: GameState, rec: Omit<Rec, "id" | "turn">) {
  s.log = [{ ...rec, id: s.nextId, turn: s.turns }, ...s.log].slice(0, LOG_CAP);
  s.nextId++;
}

function sanitizeOptions(options: Partial<GameOptions> | undefined): GameOptions {
  const o = options ?? {};
  return {
    turnSeconds: TURN_SECONDS.includes(o.turnSeconds as (typeof TURN_SECONDS)[number]) ? (o.turnSeconds as GameOptions["turnSeconds"]) : DEFAULT_OPTIONS.turnSeconds,
    bankrupt: BANKRUPT_LIMITS.includes(o.bankrupt as (typeof BANKRUPT_LIMITS)[number]) ? (o.bankrupt as GameOptions["bankrupt"]) : DEFAULT_OPTIONS.bankrupt,
    mode: MODES.includes(o.mode as (typeof MODES)[number]) ? (o.mode as GameOptions["mode"]) : DEFAULT_OPTIONS.mode,
    jokers: typeof o.jokers === "boolean" ? o.jokers : DEFAULT_OPTIONS.jokers,
  };
}

/** A plain number card that can open the game (no attack, no effect). */
const isOpener = (c: number) => !isJoker(c) && [3, 4, 5, 6, 8, 9, 10].includes(rankOf(c));

// ───────────────────────── setup ─────────────────────────

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(playerCount) || MIN_PLAYERS));
  const opts = sanitizeOptions(options);
  const s: GameState = {
    seed,
    viewer: -1,
    seatCount: n,
    options: opts,
    phase: "play",
    stage: 0,
    seq: 0,
    rng: seed | 0,
    hands: [],
    deck: fullDeck(opts.jokers),
    discard: [],
    suit: null,
    pending: 0,
    attackPower: 0,
    turn: 0,
    dir: 1,
    turns: 1,
    call: null,
    out: [],
    broke: [],
    log: [],
    nextId: 0,
    idleStreak: Array(n).fill(0),
    stall: 0,
    tally: {},
    winner: null,
    outcome: null,
  };
  shuffleInPlace(s, s.deck);
  const size = handSizeFor(n);
  s.hands = Array.from({ length: n }, () => sortHand(s.deck.splice(s.deck.length - size, size)));
  // flip until a plain number card opens the pile; specials go to the bottom of the deck
  for (let guard = 0; guard < 60; guard++) {
    const c = s.deck.pop()!;
    if (isOpener(c)) {
      s.discard = [c];
      break;
    }
    s.deck.unshift(c);
  }
  s.suit = suitOf(topCard(s));
  s.turn = Math.floor(nextRandom(s) * n);
  s.first = s.turn;
  return s;
}

// ───────────────────────── flow ─────────────────────────

/** Seats that may act right now (call window: the caller and every other player still in). */
export function pendingSeats(s: GameState): Seat[] {
  if (s.phase === "play") return [s.turn];
  if (s.phase === "call" && s.call) return activeSeats(s);
  return [];
}

export function stageDurationMs(s: GameState): number {
  if (s.phase === "play") return s.options.turnSeconds * 1000;
  if (s.phase === "call") return CALL_MS;
  return 0;
}

export function isLegal(s: GameState, a: EngineAction): boolean {
  if (s.phase === "ended" || a.stage !== s.stage) return false;
  if (a.type === "TIMEOUT") return true;
  const seat = a.seat;
  if (!Number.isInteger(seat) || seat < 0 || seat >= s.seatCount) return false;
  if (s.phase === "call") {
    const c = s.call;
    if (!c) return false;
    if (a.type === "CALL") return seat === c.seat;
    if (a.type === "CATCH") return seat !== c.seat && isActive(s, seat);
    if (a.type === "DECLINE") return isActive(s, seat) && !c.passed.includes(seat);
    return false;
  }
  if (seat !== s.turn) return false;
  if (a.type === "DRAW") return true;
  if (a.type !== "PLAY") return false;
  if (!Number.isInteger(a.card) || !s.hands[seat].includes(a.card)) return false;
  return canPlay(s, a.card);
}

export function applyAction(state: GameState, a: EngineAction): GameState {
  if (!isLegal(state, a)) return state;
  const s = clone(state);
  s.seq++;
  if (a.type === "TIMEOUT") {
    if (s.phase === "call") {
      pushLog(s, { kind: "safe", seat: s.call!.seat });
      closeCall(s);
      return s;
    }
    s.idleStreak[s.turn]++;
    draw(s, s.turn, "timeout");
    return s;
  }
  if (a.type === "DECLINE") {
    s.call!.passed.push(a.seat); // no stage bump: the window's timer keeps running
    return s;
  }
  if (a.type === "CALL") {
    s.tally = tallyAdd(s.tally, a.seat, "calls");
    pushLog(s, { kind: "call", seat: a.seat });
    closeCall(s);
    return s;
  }
  if (a.type === "CATCH") {
    const target = s.call!.seat;
    s.tally = tallyAdd(s.tally, a.seat, "catches");
    s.tally = tallyAdd(s.tally, target, "caught");
    pushLog(s, { kind: "catch", seat: a.seat, target });
    const got = drawCards(s, target, CATCH_PENALTY);
    pushLog(s, { kind: "draw", seat: target, count: got, wanted: CATCH_PENALTY, reason: "caught", suit: s.suit, rank: rankOf(topCard(s)) });
    closeCall(s);
    return s;
  }
  s.idleStreak[a.seat] = 0;
  if (a.type === "DRAW") {
    draw(s, a.seat, null);
    return s;
  }
  play(s, a.seat, a.card, a.suit, !!a.call);
  return s;
}

function closeCall(s: GameState) {
  s.call = null;
  s.phase = "play";
  s.stage++;
}

function play(s: GameState, seat: Seat, card: number, chosenSuit: number | undefined, armed: boolean) {
  const effect = effectOf(s, card);
  const hand = s.hands[seat];
  hand.splice(hand.indexOf(card), 1);
  s.discard.push(card);
  s.stall = 0;
  s.tally = tallyAdd(s.tally, seat, "plays");
  const p = attackPower(card);
  if (effect === "attack" || effect === "counter") {
    s.pending = effect === "counter" ? s.pending + p : p;
    s.attackPower = p;
    s.tally = tallyAdd(s.tally, seat, "attacks");
    if (effect === "counter") s.tally = tallyAdd(s.tally, seat, "counters");
    s.tally = tallyMax(s.tally, seat, "maxStack", s.pending);
  } else if (effect === "block") {
    s.pending = 0;
    s.attackPower = 0;
    s.tally = tallyAdd(s.tally, seat, "blocks");
  } else if (effect === "skip") s.tally = tallyAdd(s.tally, seat, "skips");
  else if (effect === "reverse") s.tally = tallyAdd(s.tally, seat, "reverses");
  else if (effect === "again") s.tally = tallyAdd(s.tally, seat, "agains");
  else if (effect === "change") s.tally = tallyAdd(s.tally, seat, "sevens");
  if (isJoker(card)) s.tally = tallyAdd(s.tally, seat, "jokers");

  if (isJoker(card)) s.suit = null;
  else if (effect === "change") s.suit = Number.isInteger(chosenSuit) && chosenSuit! >= 0 && chosenSuit! <= 3 ? chosenSuit! : suitOf(card);
  else s.suit = suitOf(card);

  const willCall = hand.length === 1;
  pushLog(s, { kind: "play", seat, card, suit: s.suit, effect, count: s.pending, armed: willCall && armed ? true : undefined });

  const { next, dir } = nextAfter(s, seat, effect);
  s.dir = dir;

  if (hand.length === 0) {
    if (isJoker(card)) s.tally = tallyAdd(s.tally, seat, "jokerFinish");
    if (s.options.mode === "first") return finish(s, seat, "empty");
    s.out.push(seat);
    pushLog(s, { kind: "out", seat, place: s.out.length });
    if (activeSeats(s).length <= 1) return finish(s, s.out[0], "empty");
    s.turn = isActive(s, next) ? next : nextActive(s, seat);
    s.turns++;
    s.stage++;
    return;
  }

  s.turn = next;
  s.turns++;
  s.stage++;
  if (willCall) {
    if (armed) {
      s.tally = tallyAdd(s.tally, seat, "calls");
      pushLog(s, { kind: "call", seat });
    } else {
      s.phase = "call";
      s.call = { seat, passed: [] };
    }
  }
}

/** Take the attack, or draw one card (no play / chose to draw / timeout). The turn passes. */
function draw(s: GameState, seat: Seat, forced: "timeout" | null) {
  let reason: DrawReason;
  let wanted: number;
  const askedSuit = s.suit;
  const askedRank = rankOf(topCard(s));
  if (s.pending > 0) {
    reason = "attack";
    wanted = s.pending;
    s.tally = tallyAdd(s.tally, seat, "penaltyTaken", wanted);
    s.tally = tallyMax(s.tally, seat, "maxPenalty", wanted);
    s.pending = 0;
    s.attackPower = 0;
  } else {
    wanted = 1;
    reason = forced ?? (s.hands[seat].some((c) => canPlay(s, c)) ? "voluntary" : "noplay");
  }
  const got = drawCards(s, seat, wanted);
  pushLog(s, { kind: "draw", seat, count: got, wanted, reason, suit: askedSuit, rank: askedRank });
  if (got === 0 && reason !== "attack") s.stall++;
  else s.stall = 0;
  if (checkBroke(s, seat)) return;
  s.turn = nextActive(s, seat);
  s.turns++;
  s.stage++;
  if (s.stall >= activeSeats(s).length) {
    pushLog(s, { kind: "stall", seat });
    finish(s, s.out[0] ?? fewestCards(s), "stall");
  }
}

/** Draws up to `n` cards, reshuffling the discard pile (all but the top) when the deck runs out. */
function drawCards(s: GameState, seat: Seat, n: number): number {
  let got = 0;
  for (let i = 0; i < n; i++) {
    if (s.deck.length === 0) {
      if (s.discard.length <= 1) break;
      const top = s.discard.pop()!;
      const rest = s.discard;
      shuffleInPlace(s, rest);
      s.deck = rest;
      s.discard = [top];
      pushLog(s, { kind: "reshuffle", seat, count: rest.length });
    }
    s.hands[seat].push(s.deck.pop()!);
    got++;
  }
  if (got > 0) {
    s.hands[seat] = sortHand(s.hands[seat]);
    s.tally = tallyAdd(s.tally, seat, "drawn", got);
  }
  return got;
}

/** Bankruptcy: at the limit the player is out and their cards are shuffled back into the deck. */
function checkBroke(s: GameState, seat: Seat): boolean {
  const limit = s.options.bankrupt;
  if (limit <= 0 || s.hands[seat].length < limit) return false;
  const cards = s.hands[seat];
  s.hands[seat] = [];
  s.deck = [...s.deck, ...cards];
  shuffleInPlace(s, s.deck);
  s.broke.push(seat);
  s.tally = tallyAdd(s.tally, seat, "bankrupt");
  pushLog(s, { kind: "broke", seat, count: cards.length });
  const alive = activeSeats(s);
  if (alive.length <= 1) {
    finish(s, s.out[0] ?? alive[0] ?? seat, s.out.length > 0 ? "empty" : "lastStanding");
    return true;
  }
  if (s.call?.seat === seat) s.call = null;
  s.turn = nextActive(s, seat);
  s.turns++;
  s.stage++;
  s.phase = "play";
  return true;
}

function fewestCards(s: GameState): Seat {
  const alive = activeSeats(s);
  return alive.reduce((best, seat) => (s.hands[seat].length < s.hands[best].length ? seat : best), alive[0] ?? 0);
}

function finish(s: GameState, winner: Seat, reason: "empty" | "lastStanding" | "stall") {
  s.phase = "ended";
  s.call = null;
  s.winner = winner;
  s.outcome = { reason };
  s.stage++;
  s.tally = tallyAdd(s.tally, winner, "wins");
  if ((s.tally[winner]?.drawn ?? 0) === 0) s.tally = tallyAdd(s.tally, winner, "cleanWins");
}

// ───────────────────────── results ─────────────────────────

export interface Ranking {
  seat: Seat;
  rank: number;
  /** cards left in hand */
  score: number;
}

function placeKey(s: Pick<GameState, "out" | "broke" | "hands" | "winner">, seat: Seat): number {
  if (seat === s.winner) return -1;
  const o = s.out.indexOf(seat);
  if (o >= 0) return o;
  const b = s.broke.indexOf(seat);
  if (b >= 0) return 1000 + (s.broke.length - b); // knocked out earlier = lower place
  return 100 + s.hands[seat].length;
}

/** Winner first, then players who went out (in order), then by cards left; bankrupt players last. */
export function computeRankings(s: Pick<GameState, "seatCount" | "out" | "broke" | "hands" | "winner">): Ranking[] {
  return Array.from({ length: s.seatCount }, (_, seat) => ({
    seat,
    rank: 1 + Array.from({ length: s.seatCount }, (_, o) => o).filter((o) => placeKey(s, o) < placeKey(s, seat)).length,
    score: s.hands[seat]?.length ?? 0,
  }));
}

export function winnerSeats(s: GameState): Seat[] {
  return s.winner === null ? [] : [s.winner];
}

// ───────────────────────── views ─────────────────────────

/** What `seat` may see: own hand, everyone's card count, the discard pile. Ended games show every hand. */
export function oneView(s: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < s.seatCount ? seat : -1;
  const base: GameState = { ...s, seed: 0, rng: 0, viewer: me, deck: s.deck.map(() => HIDDEN) };
  if (s.phase === "ended") return base;
  return { ...base, hands: s.hands.map((h, r) => (r === me ? h : h.map(() => HIDDEN))) };
}
