import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";
import { autoClue, CARD_COUNT, clueProblem, normalizeClue } from "./cards";

/**
 * 꿈결 화첩 (Dream Sketchbook) — original 3-8p picture-card storytelling game.
 * Rules: boardGameRule/꿈결화첩/꿈결화첩.md (source of truth).
 *
 * Each round the 🌙 teller secretly picks a card from their hand and tells a
 * one-line story. Everyone else secretly adds a card from their own hand that
 * fits it (2 cards in a 3-player game). The cards are shuffled onto the table
 * and the others vote for the teller's card (never their own). If all or none
 * of the voters find it, the teller scores 0 and everyone else 2; otherwise
 * the teller and every finder score 3. Each non-teller also scores 1 per vote
 * their own card drew. Everyone tells `laps` times; highest total wins.
 *
 * Pure + deterministic for lockstep and the secure server: all randomness
 * comes from `state.rng`. `step` counts phases (it is the timer key and what
 * actions carry), so one player's move doesn't restart everyone's clock.
 * `dsView` hides the deck, other hands, the teller's card, who added what and
 * who voted where until the reveal.
 */

export type Seat = number;

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 8;
export const HAND_SIZE = 6;
export const LAPS = [1, 2, 3] as const;
export const STORY_SECONDS = [60, 90, 120] as const;
export const PICK_SECONDS = [30, 45, 60] as const;
export const VOTE_SECONDS = [30, 45, 60] as const;
export const IDLE_STREAK_FOR_VOTE = 2;

/** Rulebook §5. */
export const TELLER_POINTS = 3;
export const FINDER_POINTS = 3;
export const ALL_OR_NONE_POINTS = 2;
export const DECOY_VOTE_POINTS = 1;

/** Reveal pacing: base + per table card (owners flip one by one, then the votes land). */
export const REVEAL_BASE_MS = 4200;
export const REVEAL_PER_CARD_MS = 650;

export interface GameOptions {
  laps: (typeof LAPS)[number];
  storySeconds: (typeof STORY_SECONDS)[number];
  pickSeconds: (typeof PICK_SECONDS)[number];
  voteSeconds: (typeof VOTE_SECONDS)[number];
}
export const DEFAULT_OPTIONS: GameOptions = { laps: 2, storySeconds: 90, pickSeconds: 45, voteSeconds: 45 };

export type Phase = "story" | "pick" | "vote" | "reveal" | "ended";

export type Outcome = "split" | "all" | "none" | "novote";

export interface TableCard {
  card: number;
  /** seat that put it on the table; GHOST_OWNER = the 3-player dream-pile card */
  owner: Seat;
}

export interface RoundResult {
  round: number;
  teller: Seat;
  clue: string;
  autoClue: boolean;
  tellerCard: number;
  /** in table order (the numbers 1..n everyone saw) */
  table: TableCard[];
  /** per seat: the card voted for, or null (teller / didn't vote) */
  votes: (number | null)[];
  outcome: Outcome;
  /** per seat: points this round */
  gained: number[];
  /** per seat: votes their own card(s) drew */
  decoyVotes: number[];
}

export interface GameState {
  /** 0 in every view */
  seed: number;
  /** seat this copy was filtered for (dsView), -1 = full state */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  phase: Phase;
  /** bumps on every phase change; actions carry it; the timer key */
  step: number;
  /** bumps on every accepted action (sound / UI change detection) */
  version: number;
  /** 0 in every view */
  rng: number;
  /** 0-based */
  round: number;
  totalRounds: number;
  firstTeller: Seat;
  teller: Seat;
  /** [] in every view */
  deck: number[];
  /** [] in every view */
  discard: number[];
  /** per seat; other seats' hands are [] in a view */
  hands: number[][];
  clue: string | null;
  autoClue: boolean;
  /** the teller's chosen card; null for other viewers until the reveal */
  tellerCard: number | null;
  /** 3-player only: the ownerless deck card shuffled onto the table; null in a view until the reveal */
  ghost: number | null;
  /** per seat: cards added this round; null = not yet. Others' look like [] in a view until the reveal */
  submissions: (number[] | null)[];
  /** shuffled cards on the table (vote / reveal), [] before */
  table: number[];
  /** per seat: card voted for; null = not yet. Others' are -1 in a view until the reveal */
  votes: (number | null)[];
  swapsLeft: number[];
  scores: number[];
  last: RoundResult | null;
  /** newest first */
  history: RoundResult[];
  idleStreak: number[];
  tally: StatTally;
}

export type EngineAction =
  | { type: "TELL"; seat: Seat; step: number; card: number; clue: string }
  | { type: "SWAP"; seat: Seat; step: number; card: number }
  | { type: "PICK"; seat: Seat; step: number; cards: number[] }
  | { type: "VOTE"; seat: Seat; step: number; card: number }
  | { type: "TIMEOUT"; step: number };

// ───────────────────────── helpers ─────────────────────────

export const tellerOf = (s: Pick<GameState, "firstTeller" | "seatCount">, round: number): Seat => (s.firstTeller + round) % s.seatCount;
export const othersOf = (s: Pick<GameState, "seatCount" | "teller">): Seat[] => Array.from({ length: s.seatCount }, (_, i) => i).filter((i) => i !== s.teller);
/** Cards each non-teller adds: 2 in a 3-player game, else 1 (rulebook §4-2). */
export const picksPerPlayer = (seatCount: number): number => (seatCount === 3 ? 2 : 1);
/** Owner id of the dream-pile card (no seat owns it). */
export const GHOST_OWNER = -1;
/** Ownerless deck cards added to the table: 1 in a 3-player game (only two voters, rulebook §4-3), else 0. */
export const ghostCardsFor = (seatCount: number): number => (seatCount === 3 ? 1 : 0);
export const tableSize = (seatCount: number): number => 1 + (seatCount - 1) * picksPerPlayer(seatCount) + ghostCardsFor(seatCount);

function clone(s: GameState): GameState {
  return {
    ...s,
    deck: [...s.deck],
    discard: [...s.discard],
    hands: s.hands.map((h) => [...h]),
    submissions: s.submissions.map((x) => (x ? [...x] : null)),
    table: [...s.table],
    votes: [...s.votes],
    swapsLeft: [...s.swapsLeft],
    scores: [...s.scores],
    history: [...s.history],
    idleStreak: [...s.idleStreak],
  };
}

function nextRandom(s: GameState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

function shuffled(s: GameState, ids: number[]): number[] {
  const a = [...ids];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(s) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pick<T>(list: readonly T[], v: unknown, fallback: T): T {
  return list.includes(v as T) ? (v as T) : fallback;
}

function draw(s: GameState): number | null {
  if (s.deck.length === 0) {
    if (s.discard.length === 0) return null;
    s.deck = shuffled(s, s.discard);
    s.discard = [];
  }
  return s.deck.shift() ?? null;
}

function refill(s: GameState) {
  for (let seat = 0; seat < s.seatCount; seat++) {
    while (s.hands[seat].length < HAND_SIZE) {
      const c = draw(s);
      if (c === null) break;
      s.hands[seat].push(c);
    }
  }
}

// ───────────────────────── setup ─────────────────────────

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(playerCount) || MIN_PLAYERS));
  const opts: GameOptions = {
    laps: pick(LAPS, options.laps, DEFAULT_OPTIONS.laps),
    storySeconds: pick(STORY_SECONDS, options.storySeconds, DEFAULT_OPTIONS.storySeconds),
    pickSeconds: pick(PICK_SECONDS, options.pickSeconds, DEFAULT_OPTIONS.pickSeconds),
    voteSeconds: pick(VOTE_SECONDS, options.voteSeconds, DEFAULT_OPTIONS.voteSeconds),
  };
  const s: GameState = {
    seed,
    viewer: -1,
    seatCount: n,
    options: opts,
    phase: "story",
    step: 0,
    version: 0,
    rng: seed | 0,
    round: 0,
    totalRounds: n * opts.laps,
    firstTeller: 0,
    teller: 0,
    deck: [],
    discard: [],
    hands: Array.from({ length: n }, () => []),
    clue: null,
    autoClue: false,
    tellerCard: null,
    ghost: null,
    submissions: Array(n).fill(null),
    table: [],
    votes: Array(n).fill(null),
    swapsLeft: Array(n).fill(opts.laps),
    scores: Array(n).fill(0),
    last: null,
    history: [],
    idleStreak: Array(n).fill(0),
    tally: {},
  };
  s.deck = shuffled(s, Array.from({ length: CARD_COUNT }, (_, i) => i));
  refill(s);
  s.firstTeller = Math.floor(nextRandom(s) * n);
  beginRound(s, 0);
  return s;
}

function beginRound(s: GameState, round: number) {
  s.round = round;
  s.teller = tellerOf(s, round);
  s.phase = "story";
  s.clue = null;
  s.autoClue = false;
  s.tellerCard = null;
  s.ghost = null;
  s.submissions = Array(s.seatCount).fill(null);
  s.table = [];
  s.votes = Array(s.seatCount).fill(null);
}

// ───────────────────────── flow ─────────────────────────

/** Seats the current phase still waits for. */
export function pendingSeats(s: GameState): Seat[] {
  if (s.phase === "story") return [s.teller];
  if (s.phase === "pick") return othersOf(s).filter((seat) => s.submissions[seat] === null);
  if (s.phase === "vote") return othersOf(s).filter((seat) => s.votes[seat] === null);
  return [];
}

export function revealDurationMs(seatCount: number): number {
  return REVEAL_BASE_MS + REVEAL_PER_CARD_MS * tableSize(seatCount);
}

export function stageDurationMs(s: GameState): number {
  if (s.phase === "story") return s.options.storySeconds * 1000;
  if (s.phase === "pick") return s.options.pickSeconds * 1000;
  if (s.phase === "vote") return s.options.voteSeconds * 1000;
  if (s.phase === "reveal") return revealDurationMs(s.seatCount);
  return 0;
}

/** The card a seat added this round (all of them, in a 3-player game). Full state only. */
export function ownCards(s: GameState, seat: Seat): number[] {
  if (seat === s.teller) return s.tellerCard === null ? [] : [s.tellerCard];
  return s.submissions[seat] ?? [];
}

export function isLegal(s: GameState, a: EngineAction): boolean {
  if (s.phase === "ended" || a.step !== s.step) return false;
  if (a.type === "TIMEOUT") return true;
  const seat = a.seat;
  if (!Number.isInteger(seat) || seat < 0 || seat >= s.seatCount) return false;
  const hand = s.hands[seat] ?? [];
  if (a.type === "TELL") {
    return s.phase === "story" && seat === s.teller && hand.includes(a.card) && typeof a.clue === "string" && clueProblem(a.clue) === null;
  }
  if (a.type === "SWAP") {
    if (s.swapsLeft[seat] <= 0 || !hand.includes(a.card)) return false;
    if (s.phase === "story") return seat === s.teller;
    if (s.phase === "pick") return seat !== s.teller && s.submissions[seat] === null;
    return false;
  }
  if (a.type === "PICK") {
    if (s.phase !== "pick" || seat === s.teller || s.submissions[seat] !== null) return false;
    if (!Array.isArray(a.cards) || a.cards.length !== picksPerPlayer(s.seatCount)) return false;
    if (new Set(a.cards).size !== a.cards.length) return false;
    return a.cards.every((c) => hand.includes(c));
  }
  if (a.type === "VOTE") {
    if (s.phase !== "vote" || seat === s.teller || s.votes[seat] !== null) return false;
    if (!s.table.includes(a.card)) return false;
    return !(s.submissions[seat] ?? []).includes(a.card);
  }
  return false;
}

export function applyAction(state: GameState, a: EngineAction): GameState {
  if (!isLegal(state, a)) return state;
  const s = clone(state);
  s.version++;
  if (a.type === "TIMEOUT") {
    onTimeout(s);
    return s;
  }
  s.idleStreak[a.seat] = 0;
  if (a.type === "SWAP") {
    const hand = s.hands[a.seat];
    hand.splice(hand.indexOf(a.card), 1);
    s.discard.push(a.card);
    s.swapsLeft[a.seat]--;
    s.tally = tallyAdd(s.tally, a.seat, "swaps");
    const c = draw(s);
    if (c !== null) hand.push(c);
    return s;
  }
  if (a.type === "TELL") {
    tell(s, a.card, normalizeClue(a.clue), false);
    return s;
  }
  if (a.type === "PICK") {
    const hand = s.hands[a.seat];
    for (const c of a.cards) hand.splice(hand.indexOf(c), 1);
    s.submissions[a.seat] = [...a.cards];
    if (pendingSeats(s).length === 0) openTable(s);
    return s;
  }
  // VOTE
  s.votes[a.seat] = a.card;
  if (pendingSeats(s).length === 0) reveal(s);
  return s;
}

function onTimeout(s: GameState) {
  if (s.phase === "story") {
    s.idleStreak[s.teller]++;
    const hand = s.hands[s.teller];
    const card = hand[Math.floor(nextRandom(s) * hand.length)];
    tell(s, card, autoClue(card), true);
    return;
  }
  if (s.phase === "pick") {
    const k = picksPerPlayer(s.seatCount);
    for (const seat of pendingSeats(s)) {
      s.idleStreak[seat]++;
      const hand = s.hands[seat];
      const chosen: number[] = [];
      for (let i = 0; i < k && hand.length > 0; i++) chosen.push(hand.splice(Math.floor(nextRandom(s) * hand.length), 1)[0]);
      s.submissions[seat] = chosen;
    }
    openTable(s);
    return;
  }
  if (s.phase === "vote") {
    for (const seat of pendingSeats(s)) s.idleStreak[seat]++;
    reveal(s);
    return;
  }
  if (s.phase === "reveal") {
    s.discard.push(...s.table);
    s.table = [];
    refill(s);
    s.step++;
    if (s.round + 1 >= s.totalRounds) s.phase = "ended";
    else beginRound(s, s.round + 1);
  }
}

function tell(s: GameState, card: number, clue: string, auto: boolean) {
  const hand = s.hands[s.teller];
  hand.splice(hand.indexOf(card), 1);
  s.tellerCard = card;
  s.clue = clue;
  s.autoClue = auto;
  s.phase = "pick";
  s.step++;
  if (auto) s.tally = tallyAdd(s.tally, s.teller, "autoStories");
}

function openTable(s: GameState) {
  const cards = [s.tellerCard!, ...othersOf(s).flatMap((seat) => s.submissions[seat] ?? [])];
  s.ghost = ghostCardsFor(s.seatCount) > 0 ? draw(s) : null;
  if (s.ghost !== null) cards.push(s.ghost);
  s.table = shuffled(s, cards);
  s.phase = "vote";
  s.step++;
}

/** Points for one round (rulebook §5). Pure, for tests and the reveal panel. */
export function scoreRound(
  seatCount: number,
  teller: Seat,
  tellerCard: number,
  owners: ReadonlyMap<number, Seat>,
  votes: ReadonlyArray<number | null>,
  auto: boolean,
): { outcome: Outcome; gained: number[]; decoyVotes: number[] } {
  const gained = Array(seatCount).fill(0);
  const decoyVotes = Array(seatCount).fill(0);
  const voters = votes.map((v, seat) => (seat !== teller && v !== null ? seat : -1)).filter((x) => x >= 0);
  if (voters.length === 0) return { outcome: "novote", gained, decoyVotes };
  const finders = voters.filter((seat) => votes[seat] === tellerCard);
  let outcome: Outcome;
  if (finders.length === voters.length || finders.length === 0) {
    outcome = finders.length === 0 ? "none" : "all";
    for (let seat = 0; seat < seatCount; seat++) if (seat !== teller) gained[seat] += ALL_OR_NONE_POINTS;
  } else {
    outcome = "split";
    if (!auto) gained[teller] += TELLER_POINTS;
    for (const seat of finders) gained[seat] += FINDER_POINTS;
  }
  for (const seat of voters) {
    const v = votes[seat]!;
    if (v === tellerCard) continue;
    const owner = owners.get(v);
    if (owner === undefined || owner < 0 || owner === seat || owner === teller) continue;
    decoyVotes[owner]++;
    gained[owner] += DECOY_VOTE_POINTS;
  }
  return { outcome, gained, decoyVotes };
}

function reveal(s: GameState) {
  const owners = new Map<number, Seat>();
  owners.set(s.tellerCard!, s.teller);
  if (s.ghost !== null) owners.set(s.ghost, GHOST_OWNER);
  for (const seat of othersOf(s)) for (const c of s.submissions[seat] ?? []) owners.set(c, seat);
  const { outcome, gained, decoyVotes } = scoreRound(s.seatCount, s.teller, s.tellerCard!, owners, s.votes, s.autoClue);
  for (let seat = 0; seat < s.seatCount; seat++) s.scores[seat] += gained[seat];

  // tallies (stats, achievements, tiebreaks)
  s.tally = tallyAdd(s.tally, s.teller, "tellRounds");
  s.tally = tallyAdd(s.tally, s.teller, "tellerPoints", gained[s.teller]);
  if (outcome === "split" && !s.autoClue) s.tally = tallyAdd(s.tally, s.teller, "tellerHits");
  if (outcome === "all") s.tally = tallyAdd(s.tally, s.teller, "tooEasy");
  if (outcome === "none") s.tally = tallyAdd(s.tally, s.teller, "tooHard");
  for (const seat of othersOf(s)) {
    const v = s.votes[seat];
    if (v !== null) {
      s.tally = tallyAdd(s.tally, seat, "voted");
      if (v === s.tellerCard) s.tally = tallyAdd(s.tally, seat, "finds");
    }
    s.tally = tallyAdd(s.tally, seat, "decoyVotes", decoyVotes[seat]);
    s.tally = tallyMax(s.tally, seat, "bestDecoy", decoyVotes[seat]);
  }
  for (let seat = 0; seat < s.seatCount; seat++) s.tally = tallyMax(s.tally, seat, "bestRound", gained[seat]);

  const table: TableCard[] = s.table.map((card) => ({ card, owner: owners.get(card) ?? s.teller }));
  const rec: RoundResult = {
    round: s.round,
    teller: s.teller,
    clue: s.clue ?? "",
    autoClue: s.autoClue,
    tellerCard: s.tellerCard!,
    table,
    votes: [...s.votes],
    outcome,
    gained,
    decoyVotes,
  };
  s.last = rec;
  s.history = [rec, ...s.history];
  s.phase = "reveal";
  s.step++;
}

// ───────────────────────── results ─────────────────────────

export interface Ranking {
  seat: Seat;
  rank: number;
  score: number;
}

/** Highest score first; ties → more finds → more decoy votes → more teller points → shared rank (rulebook §6). */
export function computeRankings(s: Pick<GameState, "seatCount" | "scores" | "tally">): Ranking[] {
  const key = (seat: Seat) => [s.scores[seat] ?? 0, s.tally[seat]?.finds ?? 0, s.tally[seat]?.decoyVotes ?? 0, s.tally[seat]?.tellerPoints ?? 0];
  const seats = Array.from({ length: s.seatCount }, (_, i) => i);
  const cmp = (a: Seat, b: Seat) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return kb[i] - ka[i];
    return 0;
  };
  const sorted = [...seats].sort((a, b) => cmp(a, b) || a - b);
  const out: Ranking[] = [];
  sorted.forEach((seat, i) => {
    const prev = out[i - 1];
    const rank = prev && cmp(prev.seat, seat) === 0 ? prev.rank : i + 1;
    out.push({ seat, rank, score: s.scores[seat] ?? 0 });
  });
  return out;
}

export function winnerSeats(s: GameState): Seat[] {
  if (s.phase !== "ended") return [];
  return computeRankings(s)
    .filter((r) => r.rank === 1)
    .map((r) => r.seat);
}

// ───────────────────────── views ─────────────────────────

/**
 * What `seat` may see: their own hand, the story, the table (shuffled ids),
 * their own card(s) and vote. The teller also sees their chosen card. Who
 * added which card and who voted where open only at the reveal (in `last`).
 * The deck, discard pile and rng never leave the server.
 */
export function dsView(s: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < s.seatCount ? seat : -1;
  const open = s.phase === "reveal" || s.phase === "ended";
  return {
    ...s,
    seed: 0,
    rng: 0,
    viewer: me,
    deck: [],
    discard: [],
    hands: s.hands.map((h, i) => (i === me ? [...h] : [])),
    tellerCard: open || me === s.teller ? s.tellerCard : null,
    ghost: open ? s.ghost : null,
    submissions: s.submissions.map((x, i) => (x === null ? null : open || i === me ? [...x] : [])),
    votes: s.votes.map((v, i) => (v === null ? null : open || i === me ? v : -1)),
  };
}
