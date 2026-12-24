import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";
import {
  CARD_TYPES,
  COMMISSION_IDS,
  COMMISSION_PRIZE,
  COMMISSIONS,
  DECK,
  WISH_IDS,
  WISHES,
  ZONES,
  cardType,
  type CardType,
  type CommissionId,
  type Count,
  type Fam,
  type Gain,
  type Power,
  type WishId,
  type Zone,
} from "./cards";

/**
 * 반딧불 정원 (Firefly Garden) — original 2-5p engine builder where every card
 * has three uses. Rules: boardGameRule/반딧불정원/반딧불정원.md.
 *
 * Each round every gardener takes one turn, in order (the first seat rotates):
 *  🌱 심기  plant a hand card in its zone row, paying its cost by discarding
 *          other hand cards as 🌰 seeds (their seed value) and/or seed tokens
 *  🔦 산책  take 3 cards from the 3-card path and/or the deck, then my 🔦 powers
 *  🍂 거름  tuck 1~3 hand cards face-down under my planted cards (1 🌟 each at
 *          the end + each host's 🍂 power once), then draw 2
 * After everyone has gone, 🌙 night: every planted card's 🌙 power fires for
 * everyone, the leftmost path card withers. After the last night: printed 🌟 +
 * 🌟 tokens + compost + 🏁 powers + the secret 💫 wish + 2 public commissions.
 *
 * Pure + deterministic for lockstep and the secure server: all randomness comes
 * from `state.rng`. `gardenView` hides the rng, the deck order, other hands,
 * other wishes (until the end) and what was drawn blind or paid face-down.
 */

export type Seat = number;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const TURN_SECONDS = [30, 45, 60] as const;
export const WISH_SECONDS = 30;
export const PATH_SIZE = 3;
export const HAND_LIMIT = 10;
export const SEED_CAP = 8;
export const STROLL_TAKE = 3;
export const COMPOST_MAX = 3;
/** Cards drawn after a compost action. */
export const COMPOST_DRAW = 2;
export const START_HAND = 6;
/** Every gardener draws this many at each night (before 🌙 powers). */
export const NIGHT_DRAW = 0;
/** Seed tokens by position in the first round's order (later seats get more). */
export const START_SEEDS = [2, 2, 2, 2, 2];

export interface GameOptions {
  rounds: 7 | 10;
  turnSeconds: (typeof TURN_SECONDS)[number];
}
export const DEFAULT_OPTIONS: GameOptions = { rounds: 10, turnSeconds: 45 };

export interface Planted {
  /** card id (index into DECK) */
  c: number;
  /** compost cards under it (ids; -1 in views — they are face-down) */
  tucked: number[];
  /** watch-power triggers used this round */
  used: number;
}

export type Garden = Record<Zone, Planted[]>;

export type GainSet = { vp: number; seed: number; card: number };

/** Something that happened, for the log, animations and sounds. */
export type Ev =
  | { id: number; k: "plant"; seat: Seat; card: number; paid: number[]; seeds: number }
  | { id: number; k: "stroll"; seat: Seat; took: number[]; fromPath: number }
  | { id: number; k: "compost"; seat: Seat; hosts: number[] }
  | { id: number; k: "gain"; seat: Seat; src: number; why: "plant" | "night" | "stroll" | "tuck" | "watch"; g: GainSet }
  | { id: number; k: "night"; round: number; g: GainSet[] }
  | { id: number; k: "wither"; card: number }
  | { id: number; k: "timeout"; seat: Seat }
  | { id: number; k: "full"; seat: Seat };

export type Phase = "wish" | "turn" | "ended";

export interface ScoreRow {
  printed: number;
  tokens: number;
  compost: number;
  endPowers: number;
  wish: number;
  commissions: number;
  total: number;
}

export interface GameState {
  /** 0 in every view */
  seed: number;
  /** seat this copy was filtered for, -1 = full state */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  phase: Phase;
  /** 1-based; nights happen after each round */
  round: number;
  /** seat whose turn it is (turn phase) */
  current: Seat;
  /** seat that went first this round */
  roundStart: Seat;
  /** turns already taken this round */
  turnsThisRound: number;
  /** bumps whenever the timer should restart; actions carry it */
  stage: number;
  /** 0 in every view */
  rng: number;
  /** face-down draw pile (empty in views — see deckCount) */
  deck: number[];
  deckCount: number;
  /** face-down discard (empty in views — see discardCount) */
  discard: number[];
  discardCount: number;
  path: (number | null)[];
  /** hands (others' are empty in views — see handCounts) */
  hands: number[][];
  handCounts: number[];
  gardens: Garden[];
  seeds: number[];
  /** 🌟 tokens earned during the game */
  tokens: number[];
  /** two wishes dealt at the start (others' empty in views) */
  wishOffer: WishId[][];
  /** kept wish (others' null in views until the end) */
  wish: (WishId | null)[];
  commissions: CommissionId[];
  idleStreak: number[];
  events: Ev[];
  evSeq: number;
  tally: StatTally;
  outcome: { winners: Seat[]; scores: ScoreRow[] } | null;
}

export type TuckPick = { card: number; host: number };

export type EngineAction =
  | { type: "WISH"; seat: Seat; stage: number; wish: WishId }
  | { type: "PLANT"; seat: Seat; stage: number; card: number; pay: number[]; seeds: number; tuck?: TuckPick | null }
  | { type: "STROLL"; seat: Seat; stage: number; picks: ("deck" | number)[] }
  | { type: "COMPOST"; seat: Seat; stage: number; tucks: TuckPick[] }
  | { type: "TIMEOUT"; stage: number };

// ───────────────────────── helpers ─────────────────────────

export const emptyGarden = (): Garden => ({ meadow: [], pond: [], grove: [] });
export const allPlanted = (g: Garden): Planted[] => [...g.meadow, ...g.pond, ...g.grove];
export const gardenSize = (g: Garden): number => g.meadow.length + g.pond.length + g.grove.length;
export const tuckedCount = (g: Garden): number => allPlanted(g).reduce((a, p) => a + p.tucked.length, 0);
export const zoneCount = (g: Garden, z: Zone): number => g[z].length;
export const famCount = (g: Garden, f: Fam): number => allPlanted(g).filter((p) => cardType(p.c).fam === f).length;
export const findPlanted = (g: Garden, id: number): Planted | undefined => allPlanted(g).find((p) => p.c === id);

/** Visible score so far: printed 🌟 + 🌟 tokens + compost (no 🏁 powers, wish or commissions). */
export const runningScore = (s: Pick<GameState, "gardens" | "tokens">, seat: Seat): number =>
  allPlanted(s.gardens[seat]).reduce((a, p) => a + cardType(p.c).vp, 0) + s.tokens[seat] + tuckedCount(s.gardens[seat]);

function countFor(per: Count, g: Garden, host: Planted | null): number {
  switch (per.k) {
    case "zone":
      return zoneCount(g, per.z);
    case "fam":
      return famCount(g, per.f);
    case "tuckHere":
      return host ? host.tucked.length : 0;
    case "zones":
      return ZONES.filter((z) => g[z].length > 0).length;
    case "pairsZone":
      return Math.floor(zoneCount(g, per.z) / 2);
    case "pairsFam":
      return Math.floor(famCount(g, per.f) / 2);
    case "neighborsFam": {
      if (!host) return 0;
      const row = g[cardType(host.c).zone];
      const i = row.findIndex((p) => p.c === host.c);
      return [row[i - 1], row[i + 1]].filter((p) => p && cardType(p.c).fam === per.f).length;
    }
  }
}

/** What a power gives right now (does not apply it). */
export function powerGain(s: Pick<GameState, "gardens" | "tokens" | "seatCount">, seat: Seat, power: Power, host: Planted | null): GainSet {
  const g: GainSet = { vp: 0, seed: 0, card: 0 };
  const gd = s.gardens[seat];
  if (power.cond === "hasTuck" && !(host && host.tucked.length > 0)) return g;
  if (power.cond === "allZones" && ZONES.some((z) => gd[z].length === 0)) return g;
  let bonus = 0;
  if (power.cond === "catchUp") {
    const me = runningScore(s, seat);
    let lead = true;
    let last = true;
    for (let o = 0; o < s.seatCount; o++) {
      if (o === seat) continue;
      if (runningScore(s, o) >= me) lead = false;
      if (runningScore(s, o) <= me) last = false;
    }
    if (lead) return g;
    if (last) bonus = 1;
  }
  if (power.gain && power.n) {
    let amt = (power.base ?? 0) + (power.per ? power.n * countFor(power.per, gd, host) : power.n) + bonus;
    if (power.cap !== undefined) amt = Math.min(power.cap, amt);
    g[power.gain] += amt;
  }
  if (power.gain2 && power.n2) g[power.gain2] += power.n2;
  return g;
}

/** 🏁 end-power 🌟 for one planted card. */
export const endPowerVp = (s: Pick<GameState, "gardens" | "tokens" | "seatCount">, seat: Seat, p: Planted): number => {
  const ct = cardType(p.c);
  return ct.power.t === "end" ? powerGain(s, seat, ct.power, p).vp : 0;
};

export function wishProgress(id: WishId, g: Garden): number {
  const all = allPlanted(g);
  switch (id) {
    case "meadow":
    case "pond":
    case "grove":
      return zoneCount(g, id);
    case "bugs":
      return famCount(g, "bug");
    case "critters":
      return famCount(g, "critter");
    case "plants":
      return famCount(g, "plant");
    case "compost":
      return tuckedCount(g);
    case "big":
      return all.filter((p) => cardType(p.c).cost >= 4).length;
    case "thrifty":
      return all.filter((p) => cardType(p.c).cost <= 1).length;
    case "even":
      return Math.min(...ZONES.map((z) => zoneCount(g, z)));
  }
}

export function wishVp(id: WishId | null, g: Garden): number {
  if (!id) return 0;
  const n = wishProgress(id, g);
  const [[lo, loVp], [hi, hiVp]] = WISHES[id].tiers;
  return n >= hi ? hiVp : n >= lo ? loVp : 0;
}

export function commissionValue(id: CommissionId, s: Pick<GameState, "gardens" | "tokens">, seat: Seat): number {
  const g = s.gardens[seat];
  switch (id) {
    case "meadow":
    case "pond":
    case "grove":
      return zoneCount(g, id);
    case "bugs":
      return famCount(g, "bug");
    case "critters":
      return famCount(g, "critter");
    case "plants":
      return famCount(g, "plant") + famCount(g, "fungus");
    case "compost":
      return tuckedCount(g);
    case "row":
      return Math.max(...ZONES.map((z) => zoneCount(g, z)));
    case "fireflies":
      return s.tokens[seat];
  }
}

/** 🌟 each seat earns from one commission: 1st/2nd place, ties split the places they cover (floored). Needs ≥1. */
export function commissionAwards(id: CommissionId, s: Pick<GameState, "gardens" | "tokens" | "seatCount">): number[] {
  const n = s.seatCount;
  const vals = Array.from({ length: n }, (_, seat) => commissionValue(id, s, seat));
  const prizes = n === 2 ? [COMMISSION_PRIZE.duoFirst, COMMISSION_PRIZE.duoSecond] : [COMMISSION_PRIZE.first, COMMISSION_PRIZE.second];
  const out = Array(n).fill(0);
  const distinct = [...new Set(vals.filter((v) => v > 0))].sort((a, b) => b - a);
  let place = 0;
  for (const v of distinct) {
    if (place >= prizes.length) break;
    const tied = vals.map((x, i) => (x === v ? i : -1)).filter((i) => i >= 0);
    const pot = prizes.slice(place, place + tied.length).reduce((a, b) => a + b, 0);
    for (const i of tied) out[i] = Math.floor(pot / tied.length);
    place += tied.length;
  }
  return out;
}

export function scoreRow(s: GameState, seat: Seat): ScoreRow {
  const g = s.gardens[seat];
  const all = allPlanted(g);
  const printed = all.reduce((a, p) => a + cardType(p.c).vp, 0);
  const compost = tuckedCount(g);
  const endPowers = all.reduce((a, p) => a + endPowerVp(s, seat, p), 0);
  const wish = wishVp(s.wish[seat], g);
  const commissions = s.commissions.reduce((a, id) => a + commissionAwards(id, s)[seat], 0);
  const tokens = s.tokens[seat];
  return { printed, tokens, compost, endPowers, wish, commissions, total: printed + tokens + compost + endPowers + wish + commissions };
}

// ───────────────────────── rng ─────────────────────────

function nextRandom(s: GameState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

function shuffleIn<T>(s: GameState, arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(s) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const clonePlanted = (p: Planted): Planted => ({ c: p.c, tucked: [...p.tucked], used: p.used });
const cloneGarden = (g: Garden): Garden => ({ meadow: g.meadow.map(clonePlanted), pond: g.pond.map(clonePlanted), grove: g.grove.map(clonePlanted) });

function clone(s: GameState): GameState {
  return {
    ...s,
    deck: [...s.deck],
    discard: [...s.discard],
    path: [...s.path],
    hands: s.hands.map((h) => [...h]),
    handCounts: [...s.handCounts],
    gardens: s.gardens.map(cloneGarden),
    seeds: [...s.seeds],
    tokens: [...s.tokens],
    wishOffer: s.wishOffer.map((w) => [...w]),
    wish: [...s.wish],
    commissions: [...s.commissions],
    idleStreak: [...s.idleStreak],
    events: [...s.events],
  };
}

function syncCounts(s: GameState) {
  s.handCounts = s.hands.map((h) => h.length);
  s.deckCount = s.deck.length;
  s.discardCount = s.discard.length;
}

const MAX_EVENTS = 60;
type EvIn = Ev extends infer E ? (E extends Ev ? Omit<E, "id"> : never) : never;
function pushEv(s: GameState, ev: EvIn) {
  s.evSeq++;
  s.events.push({ ...ev, id: s.evSeq } as Ev);
  if (s.events.length > MAX_EVENTS) s.events = s.events.slice(-MAX_EVENTS);
}

/** Top card of the deck, reshuffling the discard when it runs out (null = no cards anywhere). */
function drawTop(s: GameState): number | null {
  if (s.deck.length === 0 && s.discard.length > 0) {
    s.deck = shuffleIn(s, s.discard);
    s.discard = [];
  }
  return s.deck.shift() ?? null;
}

/** Draw `n` into a hand, stopping at the hand limit. Returns how many arrived. */
function drawInto(s: GameState, seat: Seat, n: number): number {
  let got = 0;
  for (let i = 0; i < n; i++) {
    if (s.hands[seat].length >= HAND_LIMIT) {
      pushEv(s, { k: "full", seat });
      break;
    }
    const c = drawTop(s);
    if (c === null) break;
    s.hands[seat].push(c);
    got++;
  }
  return got;
}

function refillPath(s: GameState) {
  for (let i = 0; i < PATH_SIZE; i++) if (s.path[i] === null) s.path[i] = drawTop(s);
}

/** Apply a gain: 🌟 tokens, seeds (capped), cards (hand limit). Returns what actually arrived. */
function give(s: GameState, seat: Seat, g: GainSet): GainSet {
  const seedRoom = Math.max(0, SEED_CAP - s.seeds[seat]);
  const seed = Math.min(seedRoom, g.seed);
  s.seeds[seat] += seed;
  s.tokens[seat] += g.vp;
  const card = g.card > 0 ? drawInto(s, seat, g.card) : 0;
  if (g.vp > 0) s.tally = tallyAdd(s.tally, seat, "tokens", g.vp);
  return { vp: g.vp, seed, card };
}

const isEmpty = (g: GainSet) => g.vp === 0 && g.seed === 0 && g.card === 0;

// ───────────────────────── setup ─────────────────────────

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, playerCount));
  const opts: GameOptions = {
    rounds: options.rounds === 7 ? 7 : 10,
    turnSeconds: TURN_SECONDS.includes(options.turnSeconds as GameOptions["turnSeconds"]) ? (options.turnSeconds as GameOptions["turnSeconds"]) : DEFAULT_OPTIONS.turnSeconds,
  };
  const s: GameState = {
    seed,
    viewer: -1,
    seatCount: n,
    options: opts,
    phase: "wish",
    round: 1,
    current: 0,
    roundStart: 0,
    turnsThisRound: 0,
    stage: 0,
    rng: (seed ^ 0x2f6e1b9d) | 0,
    deck: [],
    deckCount: 0,
    discard: [],
    discardCount: 0,
    path: Array(PATH_SIZE).fill(null),
    hands: Array.from({ length: n }, () => []),
    handCounts: Array(n).fill(0),
    gardens: Array.from({ length: n }, emptyGarden),
    seeds: Array(n).fill(0),
    tokens: Array(n).fill(0),
    wishOffer: Array.from({ length: n }, () => []),
    wish: Array(n).fill(null),
    commissions: [],
    idleStreak: Array(n).fill(0),
    events: [],
    evSeq: 0,
    tally: {},
    outcome: null,
  };
  s.deck = shuffleIn(s, DECK.map((_, i) => i));
  s.roundStart = Math.floor(nextRandom(s) * n);
  s.current = s.roundStart;
  for (let pos = 0; pos < n; pos++) {
    const seat = (s.roundStart + pos) % n;
    s.seeds[seat] = START_SEEDS[pos] ?? 3;
  }
  for (let seat = 0; seat < n; seat++) drawInto(s, seat, START_HAND);
  const wishes = shuffleIn(s, WISH_IDS);
  for (let seat = 0; seat < n; seat++) s.wishOffer[seat] = [wishes[(seat * 2) % wishes.length], wishes[(seat * 2 + 1) % wishes.length]];
  s.commissions = shuffleIn(s, COMMISSION_IDS).slice(0, 2);
  refillPath(s);
  syncCounts(s);
  return s;
}

// ───────────────────────── rules ─────────────────────────

/** Seats the current stage still waits for. */
export function pendingSeats(s: GameState): Seat[] {
  if (s.phase === "wish") return s.wish.map((w, i) => (w ? -1 : i)).filter((i) => i >= 0);
  if (s.phase === "turn") return [s.current];
  return [];
}

export function stageDurationMs(s: GameState): number {
  if (s.phase === "wish") return WISH_SECONDS * 1000;
  if (s.phase === "turn") return s.options.turnSeconds * 1000;
  return 0;
}

/** Seed value a set of hand cards pays. */
export const seedValue = (cards: number[]): number => cards.reduce((a, c) => a + cardType(c).seed, 0);

/**
 * Is this payment legal for planting `card` (cost) with these hand cards + seed tokens?
 * Every paid card must be needed (no card could be left out), tokens only fill the gap.
 */
export function payLegal(s: GameState, seat: Seat, card: number, pay: number[], seeds: number): boolean {
  const hand = s.hands[seat];
  if (!Number.isInteger(seeds) || seeds < 0 || seeds > s.seeds[seat]) return false;
  if (new Set(pay).size !== pay.length) return false;
  if (pay.some((c) => c === card || !hand.includes(c))) return false;
  const cost = cardType(card).cost;
  const cardSeeds = seedValue(pay);
  if (cardSeeds + seeds < cost) return false;
  if (seeds > Math.max(0, cost - cardSeeds)) return false;
  for (const c of pay) if (cardSeeds - cardType(c).seed + seeds >= cost) return false;
  return true;
}

/** Can `seat` afford `card` at all (any payment from the rest of the hand + tokens)? */
export function canAfford(s: GameState, seat: Seat, card: number): boolean {
  const rest = s.hands[seat].filter((c) => c !== card);
  return seedValue(rest) + s.seeds[seat] >= cardType(card).cost;
}

/**
 * The cheapest payment: seed tokens first (up to `preferTokens`), then hand cards
 * ordered by `keep` (lowest keep-value paid first), trimmed so every card is needed.
 */
export function suggestPay(s: GameState, seat: Seat, card: number, keep: (c: number) => number = () => 0, preferTokens = Infinity): { pay: number[]; seeds: number } | null {
  const cost = cardType(card).cost;
  if (!canAfford(s, seat, card)) return null;
  const tokens = Math.min(s.seeds[seat], cost, preferTokens);
  let need = cost - tokens;
  const rest = s.hands[seat].filter((c) => c !== card).sort((a, b) => keep(a) - keep(b) || cardType(a).seed - cardType(b).seed);
  const pay: number[] = [];
  for (const c of rest) {
    if (need <= 0) break;
    pay.push(c);
    need -= cardType(c).seed;
  }
  if (need > 0) {
    // not enough cards with the token preference → use more tokens
    const more = Math.min(s.seeds[seat] - tokens, need);
    need -= more;
    if (need > 0) return null;
    return trimPay(s, seat, card, pay, tokens + more);
  }
  return trimPay(s, seat, card, pay, tokens);
}

function trimPay(s: GameState, seat: Seat, card: number, pay: number[], seeds: number): { pay: number[]; seeds: number } | null {
  const cost = cardType(card).cost;
  const p = [...pay];
  // drop cards that aren't needed (most valuable first)
  for (let i = p.length - 1; i >= 0; i--) if (seedValue(p) - cardType(p[i]).seed + seeds >= cost) p.splice(i, 1);
  let tk = Math.min(seeds, Math.max(0, cost - seedValue(p)));
  if (seedValue(p) + tk < cost) tk = Math.min(s.seeds[seat], cost - seedValue(p));
  return payLegal(s, seat, card, p, tk) ? { pay: p, seeds: tk } : null;
}

function tuckLegal(s: GameState, seat: Seat, tucks: TuckPick[], plantedExtra: number | null = null): boolean {
  const hand = s.hands[seat];
  const cards = tucks.map((t) => t.card);
  if (new Set(cards).size !== cards.length) return false;
  for (const t of tucks) {
    if (!hand.includes(t.card) || t.card === plantedExtra) return false;
    if (t.host !== plantedExtra && !findPlanted(s.gardens[seat], t.host)) return false;
  }
  return true;
}

export function isLegal(s: GameState, a: EngineAction): boolean {
  if (s.phase === "ended" || a.stage !== s.stage) return false;
  if (a.type === "TIMEOUT") return true;
  if (!Number.isInteger(a.seat) || a.seat < 0 || a.seat >= s.seatCount) return false;
  if (a.type === "WISH") return s.phase === "wish" && !s.wish[a.seat] && s.wishOffer[a.seat].includes(a.wish);
  if (s.phase !== "turn" || a.seat !== s.current) return false;
  const hand = s.hands[a.seat];
  switch (a.type) {
    case "PLANT": {
      if (!hand.includes(a.card) || !Array.isArray(a.pay)) return false;
      if (!payLegal(s, a.seat, a.card, a.pay, a.seeds)) return false;
      if (a.tuck) {
        if (cardType(a.card).power.special !== "tuckFree") return false;
        if (a.pay.includes(a.tuck.card)) return false;
        if (!tuckLegal(s, a.seat, [a.tuck], a.card)) return false;
      }
      return true;
    }
    case "STROLL": {
      if (!Array.isArray(a.picks)) return false;
      const available = s.path.filter((c) => c !== null).length + s.deck.length + s.discard.length;
      const want = Math.min(STROLL_TAKE, available);
      if (a.picks.length !== want) return false;
      const idx = a.picks.filter((p) => p !== "deck");
      if (new Set(idx).size !== idx.length) return false;
      for (const p of idx) if (!Number.isInteger(p) || (p as number) < 0 || (p as number) >= PATH_SIZE || s.path[p as number] === null) return false;
      const decks = a.picks.length - idx.length;
      return decks <= s.deck.length + s.discard.length;
    }
    case "COMPOST":
      return Array.isArray(a.tucks) && a.tucks.length >= 1 && a.tucks.length <= COMPOST_MAX && gardenSize(s.gardens[a.seat]) > 0 && tuckLegal(s, a.seat, a.tucks);
  }
  return false;
}

/** The action a silent seat takes when its time runs out. */
export function timeoutAction(s: GameState): EngineAction | null {
  if (s.phase === "ended") return null;
  return { type: "TIMEOUT", stage: s.stage };
}

export function applyAction(state: GameState, a: EngineAction): GameState {
  if (!isLegal(state, a)) return state;
  const s = clone(state);
  if (a.type === "TIMEOUT") {
    if (s.phase === "wish") {
      for (const seat of pendingSeats(s)) {
        s.wish[seat] = s.wishOffer[seat][0];
        s.idleStreak[seat]++;
      }
      beginTurns(s);
    } else {
      const seat = s.current;
      s.idleStreak[seat]++;
      pushEv(s, { k: "timeout", seat });
      // a silent gardener strolls blind (3 from the deck) — never spends anything
      const avail = s.deck.length + s.discard.length;
      const picks: ("deck" | number)[] = [];
      for (let i = 0; i < Math.min(STROLL_TAKE, avail); i++) picks.push("deck");
      if (picks.length < STROLL_TAKE) for (let i = 0; i < PATH_SIZE && picks.length < STROLL_TAKE; i++) if (s.path[i] !== null) picks.push(i);
      doStroll(s, seat, picks);
      endTurn(s);
    }
    syncCounts(s);
    return s;
  }
  s.idleStreak[a.seat] = 0;
  if (a.type === "WISH") {
    s.wish[a.seat] = a.wish;
    if (pendingSeats(s).length === 0) beginTurns(s);
    syncCounts(s);
    return s;
  }
  if (a.type === "PLANT") doPlant(s, a.seat, a.card, a.pay, a.seeds, a.tuck ?? null);
  else if (a.type === "STROLL") doStroll(s, a.seat, a.picks);
  else doCompost(s, a.seat, a.tucks);
  endTurn(s);
  syncCounts(s);
  return s;
}

function beginTurns(s: GameState) {
  s.phase = "turn";
  s.current = s.roundStart;
  s.turnsThisRound = 0;
  s.stage++;
}

function fireWatch(s: GameState, actor: Seat, kind: "plant" | "stroll", fam: Fam | null) {
  for (let o = 0; o < s.seatCount; o++) {
    if (o === actor) continue;
    for (const p of allPlanted(s.gardens[o])) {
      const pw = cardType(p.c).power;
      if (pw.t !== "watch" || pw.watch !== kind) continue;
      if (pw.watchFam && pw.watchFam !== fam) continue;
      if (pw.perRound !== undefined && p.used >= pw.perRound) continue;
      p.used++;
      const got = give(s, o, powerGain(s, o, pw, p));
      if (!isEmpty(got)) pushEv(s, { k: "gain", seat: o, src: p.c, why: "watch", g: got });
      s.tally = tallyAdd(s.tally, o, "watchHits");
    }
  }
}

function tuckOne(s: GameState, seat: Seat, card: number, host: number, fire = true) {
  const hand = s.hands[seat];
  const i = hand.indexOf(card);
  if (i < 0) return;
  hand.splice(i, 1);
  const h = findPlanted(s.gardens[seat], host);
  if (!h) return;
  h.tucked.push(card);
  s.tally = tallyAdd(s.tally, seat, "composted");
  const pw = cardType(h.c).power;
  if (pw.t === "tuck" && fire) {
    const got = give(s, seat, powerGain(s, seat, pw, h));
    if (!isEmpty(got)) pushEv(s, { k: "gain", seat, src: h.c, why: "tuck", g: got });
  }
}

function doPlant(s: GameState, seat: Seat, card: number, pay: number[], seeds: number, tuck: TuckPick | null) {
  const hand = s.hands[seat];
  s.hands[seat] = hand.filter((c) => c !== card && !pay.includes(c));
  s.discard.push(...pay);
  s.seeds[seat] -= seeds;
  const ct = cardType(card);
  const planted: Planted = { c: card, tucked: [], used: 0 };
  s.gardens[seat][ct.zone].push(planted);
  pushEv(s, { k: "plant", seat, card, paid: [...pay], seeds });
  s.tally = tallyAdd(s.tally, seat, "planted");
  s.tally = tallyMax(s.tally, seat, "maxCost", ct.cost);
  if (ct.power.t === "plant") {
    if (ct.power.special === "tuckFree") {
      if (tuck && s.hands[seat].includes(tuck.card)) tuckOne(s, seat, tuck.card, tuck.host);
    } else {
      const got = give(s, seat, powerGain(s, seat, ct.power, planted));
      if (!isEmpty(got)) pushEv(s, { k: "gain", seat, src: card, why: "plant", g: got });
    }
  }
  fireWatch(s, seat, "plant", ct.fam);
}

function doStroll(s: GameState, seat: Seat, picks: ("deck" | number)[]) {
  const took: number[] = [];
  // path picks first (indices refer to the path as it was), then blind draws
  for (const p of picks) {
    if (p === "deck") continue;
    const c = s.path[p];
    if (c === null) continue;
    if (s.hands[seat].length >= HAND_LIMIT) {
      pushEv(s, { k: "full", seat });
      break;
    }
    s.hands[seat].push(c);
    s.path[p] = null;
    took.push(c);
  }
  const fromPath = took.length;
  for (const p of picks) {
    if (p !== "deck") continue;
    if (s.hands[seat].length >= HAND_LIMIT) {
      pushEv(s, { k: "full", seat });
      break;
    }
    const c = drawTop(s);
    if (c === null) break;
    s.hands[seat].push(c);
    took.push(c);
  }
  refillPath(s);
  pushEv(s, { k: "stroll", seat, took, fromPath });
  s.tally = tallyAdd(s.tally, seat, "strolls");
  for (const p of allPlanted(s.gardens[seat])) {
    const pw = cardType(p.c).power;
    if (pw.t !== "stroll") continue;
    const got = give(s, seat, powerGain(s, seat, pw, p));
    if (!isEmpty(got)) pushEv(s, { k: "gain", seat, src: p.c, why: "stroll", g: got });
  }
  fireWatch(s, seat, "stroll", null);
}

function doCompost(s: GameState, seat: Seat, tucks: TuckPick[]) {
  const fired = new Set<number>();
  for (const t of tucks) {
    tuckOne(s, seat, t.card, t.host, !fired.has(t.host));
    fired.add(t.host);
  }
  pushEv(s, { k: "compost", seat, hosts: tucks.map((t) => t.host) });
  drawInto(s, seat, COMPOST_DRAW);
}

function endTurn(s: GameState) {
  s.turnsThisRound++;
  if (s.turnsThisRound >= s.seatCount) {
    night(s);
    return;
  }
  s.current = (s.current + 1) % s.seatCount;
  s.stage++;
}

function night(s: GameState) {
  const totals: GainSet[] = [];
  for (let seat = 0; seat < s.seatCount; seat++) {
    const sum: GainSet = { vp: 0, seed: 0, card: drawInto(s, seat, NIGHT_DRAW) };
    for (const z of ZONES) {
      for (const p of s.gardens[seat][z]) {
        const pw = cardType(p.c).power;
        if (pw.t !== "night") continue;
        const got = give(s, seat, powerGain(s, seat, pw, p));
        if (isEmpty(got)) continue;
        pushEv(s, { k: "gain", seat, src: p.c, why: "night", g: got });
        sum.vp += got.vp;
        sum.seed += got.seed;
        sum.card += got.card;
      }
      for (const p of s.gardens[seat][z]) p.used = 0;
    }
    totals.push(sum);
    s.tally = tallyMax(s.tally, seat, "maxNight", sum.vp);
  }
  pushEv(s, { k: "night", round: s.round, g: totals });
  if (s.round >= s.options.rounds) {
    finish(s);
    return;
  }
  // the leftmost path card withers
  const w = s.path[0];
  if (w !== null) {
    s.discard.push(w);
    pushEv(s, { k: "wither", card: w });
  }
  s.path = [...s.path.slice(1), null];
  refillPath(s);
  s.round++;
  s.roundStart = (s.roundStart + 1) % s.seatCount;
  s.current = s.roundStart;
  s.turnsThisRound = 0;
  s.stage++;
}

function finish(s: GameState) {
  s.phase = "ended";
  s.stage++;
  const scores = Array.from({ length: s.seatCount }, (_, seat) => scoreRow(s, seat));
  const ranks = computeRankings(s, scores);
  const winners = ranks.filter((r) => r.rank === 1).map((r) => r.seat);
  s.outcome = { winners, scores };
  for (let seat = 0; seat < s.seatCount; seat++) {
    const sc = scores[seat];
    s.tally = tallyMax(s.tally, seat, "maxScore", sc.total);
    s.tally = tallyMax(s.tally, seat, "maxGarden", gardenSize(s.gardens[seat]));
    s.tally = tallyMax(s.tally, seat, "maxCompost", tuckedCount(s.gardens[seat]));
    if (sc.wish > 0) s.tally = tallyAdd(s.tally, seat, "wishes");
    if (sc.wish >= 9) s.tally = tallyAdd(s.tally, seat, "bigWishes");
    if (sc.commissions > 0) s.tally = tallyAdd(s.tally, seat, "commissions");
    if (winners.includes(seat)) s.tally = tallyAdd(s.tally, seat, "gamesWon");
  }
}

export interface Ranking {
  seat: Seat;
  score: number;
  rank: number;
}

/** Total 🌟, then more planted cards, then more seeds + hand cards; equal on all = shared rank. */
export function computeRankings(s: GameState, scores?: ScoreRow[]): Ranking[] {
  const sc = scores ?? s.outcome?.scores ?? Array.from({ length: s.seatCount }, (_, seat) => scoreRow(s, seat));
  const rows = sc.map((r, seat) => ({ seat, score: r.total, tb1: gardenSize(s.gardens[seat]), tb2: s.seeds[seat] + s.handCounts[seat] }));
  const better = (o: (typeof rows)[number], r: (typeof rows)[number]) => o.score > r.score || (o.score === r.score && (o.tb1 > r.tb1 || (o.tb1 === r.tb1 && o.tb2 > r.tb2)));
  const sorted = [...rows].sort((a, b) => b.score - a.score || b.tb1 - a.tb1 || b.tb2 - a.tb2 || a.seat - b.seat);
  return sorted.map((r) => ({ seat: r.seat, score: r.score, rank: 1 + rows.filter((o) => better(o, r)).length }));
}

export function rankOf(s: GameState, seat: Seat): number {
  return computeRankings(s).find((r) => r.seat === seat)?.rank ?? s.seatCount;
}

export function winnerSeats(s: GameState): Seat[] {
  return s.outcome?.winners ?? computeRankings(s).filter((r) => r.rank === 1).map((r) => r.seat);
}

// ───────────────────────── views ─────────────────────────

/**
 * What `seat` may see: no seed/rng/deck order, only my own hand and wish (all
 * wishes once the game is over), compost face-down (-1), what others drew
 * blind or paid face-down hidden (-1).
 */
export function gardenView(s: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < s.seatCount ? seat : -1;
  const ended = s.phase === "ended";
  return {
    ...s,
    seed: 0,
    rng: 0,
    viewer: me,
    deck: [],
    discard: [],
    hands: s.hands.map((h, i) => (i === me ? [...h] : [])),
    wishOffer: s.wishOffer.map((w, i) => (i === me ? [...w] : [])),
    wish: s.wish.map((w, i) => (i === me || ended ? w : null)),
    gardens: s.gardens.map((g) => ({
      meadow: g.meadow.map((p) => ({ ...p, tucked: p.tucked.map(() => -1) })),
      pond: g.pond.map((p) => ({ ...p, tucked: p.tucked.map(() => -1) })),
      grove: g.grove.map((p) => ({ ...p, tucked: p.tucked.map(() => -1) })),
    })),
    events: s.events.map((e) => {
      if (e.k === "plant" && e.seat !== me) return { ...e, paid: e.paid.map(() => -1) };
      if (e.k === "stroll" && e.seat !== me) {
        // path cards were face-up; blind draws stay hidden
        return { ...e, took: e.took.map((c, i) => (i < e.fromPath ? c : -1)) };
      }
      return e;
    }),
  };
}

export { CARD_TYPES, COMMISSIONS, WISHES, cardType };
export type { CardType, CommissionId, Gain, WishId, Zone };
