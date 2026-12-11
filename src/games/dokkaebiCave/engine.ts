import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 도깨비 동굴 (Dokkaebi Cave) — original 2-8p simultaneous push-your-luck game.
 * Rules: boardGameRule/도깨비동굴/도깨비동굴.md.
 *
 * Each night everyone walks into the cave together. After every card, the
 * players still inside secretly choose ⛏️ deeper or 🏃 back. Leavers bank their
 * pouch and split the gems left on the path (a lone leaver also takes the
 * relics). Then the next card: 💎 gems split among those inside (remainder stays
 * on the path), 🔨 뚝딱 doubles the path gems, a relic lands on the path, and a
 * hazard seen twice in one night collapses the cave — everyone inside loses
 * their pouch (a 🧧 talisman, once per game, keeps half).
 *
 * Pure + deterministic for lockstep and the secure server: all randomness comes
 * from `state.rng`. `caveView` hides the deck order, the rng and others'
 * pending choices.
 */

export type Seat = number;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const REVIEW_MS = 12_000;
export const CHOOSE_SECONDS = [10, 15, 20] as const;

export interface GameOptions {
  nights: 3 | 5;
  chooseSeconds: (typeof CHOOSE_SECONDS)[number];
}
export const DEFAULT_OPTIONS: GameOptions = { nights: 5, chooseSeconds: 15 };

export type HazardId = "serpent" | "wisp" | "rockfall" | "bats" | "web";
export const HAZARD_IDS: readonly HazardId[] = ["serpent", "wisp", "rockfall", "bats", "web"];
/** Emoji + text + shape so no hazard is told apart by color alone. */
export const HAZARDS: Record<HazardId, { emoji: string; name: string; shape: string; color: string }> = {
  serpent: { emoji: "🐍", name: "이무기", shape: "●", color: "#4ade80" },
  wisp: { emoji: "🔥", name: "도깨비불", shape: "▲", color: "#60a5fa" },
  rockfall: { emoji: "🪨", name: "낙석", shape: "■", color: "#a8a29e" },
  bats: { emoji: "🦇", name: "박쥐 떼", shape: "◆", color: "#c084fc" },
  web: { emoji: "🕸️", name: "거미줄", shape: "★", color: "#f8fafc" },
};
export const HAZARD_COPIES = 3;

/** One relic is added to the cave each night; later relics are worth more. */
export const RELICS: { emoji: string; name: string; value: number }[] = [
  { emoji: "🏮", name: "도깨비 등롱", value: 5 },
  { emoji: "🥁", name: "도깨비 북", value: 6 },
  { emoji: "🎩", name: "도깨비 감투", value: 8 },
  { emoji: "🪞", name: "도깨비 거울", value: 10 },
  { emoji: "🪄", name: "도깨비 방망이", value: 12 },
];

/** Numbers tuned by self-play (rulebook §6). */
export const TUNING = {
  gems: [1, 2, 3, 4, 5, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15],
  /** 🔨 뚝딱 cards per night: path gems ×2 (at least +minBonk) */
  bonks: 2,
  minBonk: 2,
};

export type Card = { kind: "gem"; v: number } | { kind: "hazard"; h: HazardId } | { kind: "bonk" } | { kind: "relic"; r: number };

export type Status = "inside" | "camp" | "busted" | "saved";

export interface StepRecord {
  /** seats that walked back this step */
  leavers: Seat[];
  /** path gems each leaver picked up */
  leaveShare: number;
  relicTaker: Seat | null;
  relicsTaken: number[];
  /** the card turned over after the leavers left (null = nobody left inside / deck empty) */
  card: Card | null;
  /** gems each player inside got from a 💎 card */
  cardShare: number;
  /** path gems after this step */
  pathGems: number;
  bust: HazardId | null;
  busted: Seat[];
  /** 🧧 saved seats (kept half) */
  saved: Seat[];
  /** deck ran out with players still inside — they all walk out */
  exhausted: boolean;
}

export interface NightSeat {
  banked: number;
  status: Status;
  relics: number[];
  /** cards survived this night while inside */
  depth: number;
}
export interface NightRecord {
  night: number;
  seats: NightSeat[];
  bust: HazardId | null;
  /** relics left on the path when the night ended (lost) */
  lostRelics: number[];
  cards: number;
}

export type Phase = "choose" | "review" | "ended";

export interface GameState {
  /** 0 in every view */
  seed: number;
  /** seat this copy was filtered for (caveView), -1 = full state */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  night: number;
  phase: Phase;
  /** bumps whenever the timer should restart; actions carry it */
  stage: number;
  /** 0 in every view */
  rng: number;
  /** remaining cards; order is secret (sorted in views) */
  deck: Card[];
  /** hazard copies removed from the game after a collapse */
  removed: HazardId[];
  /** relic indices not yet turned over (go back into the deck each night) */
  relicPool: number[];
  /** cards turned over this night, in order */
  path: Card[];
  pathGems: number;
  pathRelics: number[];
  status: Status[];
  pouch: number[];
  chest: number[];
  relics: number[][];
  talisman: boolean[];
  /** secret choice this step (only mine in a view); true = deeper */
  choices: (boolean | null)[];
  submitted: boolean[];
  ready: boolean[];
  idleStreak: number[];
  /** per-seat cards survived this night */
  depth: number[];
  /** banked this night (pouch + path share), for the night summary */
  nightBank: number[];
  last: StepRecord | null;
  history: NightRecord[];
  tally: StatTally;
  outcome: { winners: Seat[] } | null;
}

export type EngineAction =
  | { type: "CHOOSE"; seat: Seat; stage: number; deeper: boolean }
  | { type: "READY"; seat: Seat; stage: number }
  | { type: "TIMEOUT"; stage: number };

// ───────────────────────── helpers ─────────────────────────

export const relicValue = (r: number) => RELICS[r]?.value ?? 0;
export const scoreOf = (s: Pick<GameState, "chest" | "relics">, seat: Seat) => (s.chest[seat] ?? 0) + (s.relics[seat] ?? []).reduce((a, r) => a + relicValue(r), 0);
export const insideSeats = (s: GameState): Seat[] => s.status.map((st, i) => (st === "inside" ? i : -1)).filter((i) => i >= 0);
export const seenHazards = (s: Pick<GameState, "path">): Set<HazardId> => new Set(s.path.filter((c): c is Extract<Card, { kind: "hazard" }> => c.kind === "hazard").map((c) => c.h));

/** Cards in the deck that would collapse the cave if turned over now. */
export function deadlyCount(s: Pick<GameState, "deck" | "path">): number {
  const seen = seenHazards(s);
  return s.deck.filter((c) => c.kind === "hazard" && seen.has(c.h)).length;
}

/** Chance the next card collapses the cave (public: the deck's make-up is open information). */
export function collapseChance(s: Pick<GameState, "deck" | "path">): number {
  return s.deck.length === 0 ? 0 : deadlyCount(s) / s.deck.length;
}

export function cardKey(c: Card): string {
  switch (c.kind) {
    case "gem":
      return `g${String(c.v).padStart(2, "0")}`;
    case "hazard":
      return `h${c.h}`;
    case "bonk":
      return "b";
    case "relic":
      return `r${c.r}`;
  }
}

function nextRandom(s: GameState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

function clone(s: GameState): GameState {
  return {
    ...s,
    deck: [...s.deck],
    removed: [...s.removed],
    relicPool: [...s.relicPool],
    path: [...s.path],
    pathRelics: [...s.pathRelics],
    status: [...s.status],
    pouch: [...s.pouch],
    chest: [...s.chest],
    relics: s.relics.map((r) => [...r]),
    talisman: [...s.talisman],
    choices: [...s.choices],
    submitted: [...s.submitted],
    ready: [...s.ready],
    idleStreak: [...s.idleStreak],
    depth: [...s.depth],
    nightBank: [...s.nightBank],
    history: [...s.history],
  };
}

// ───────────────────────── setup ─────────────────────────

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, playerCount));
  const opts: GameOptions = {
    nights: options.nights === 3 ? 3 : 5,
    chooseSeconds: CHOOSE_SECONDS.includes(options.chooseSeconds as GameOptions["chooseSeconds"]) ? (options.chooseSeconds as GameOptions["chooseSeconds"]) : DEFAULT_OPTIONS.chooseSeconds,
  };
  const s: GameState = {
    seed,
    viewer: -1,
    seatCount: n,
    options: opts,
    night: 0,
    phase: "choose",
    stage: 0,
    rng: (seed ^ 0x2c1b3c6d) | 0,
    deck: [],
    removed: [],
    relicPool: [],
    path: [],
    pathGems: 0,
    pathRelics: [],
    status: Array(n).fill("inside"),
    pouch: Array(n).fill(0),
    chest: Array(n).fill(0),
    relics: Array.from({ length: n }, () => []),
    talisman: Array(n).fill(true),
    choices: Array(n).fill(null),
    submitted: Array(n).fill(false),
    ready: Array(n).fill(false),
    idleStreak: Array(n).fill(0),
    depth: Array(n).fill(0),
    nightBank: Array(n).fill(0),
    last: null,
    history: [],
    tally: {},
    outcome: null,
  };
  startNight(s);
  return s;
}

/** Relic index added on night `night` (1-based): a 3-night game uses the 3 most valuable. */
export function relicForNight(opts: GameOptions, night: number): number {
  return opts.nights === 3 ? night + 1 : night - 1;
}

function startNight(s: GameState) {
  s.night++;
  s.relicPool.push(relicForNight(s.options, s.night));
  const hazards: Card[] = [];
  for (const h of HAZARD_IDS) {
    const copies = HAZARD_COPIES - s.removed.filter((x) => x === h).length;
    for (let i = 0; i < copies; i++) hazards.push({ kind: "hazard", h });
  }
  const cards: Card[] = [
    ...TUNING.gems.map((v): Card => ({ kind: "gem", v })),
    ...hazards,
    ...Array.from({ length: TUNING.bonks }, (): Card => ({ kind: "bonk" })),
    ...s.relicPool.map((r): Card => ({ kind: "relic", r })),
  ];
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(s) * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  s.deck = cards;
  s.path = [];
  s.pathGems = 0;
  s.pathRelics = [];
  for (let i = 0; i < s.seatCount; i++) {
    s.status[i] = "inside";
    s.pouch[i] = 0;
    s.choices[i] = null;
    s.submitted[i] = false;
    s.ready[i] = false;
    s.depth[i] = 0;
    s.nightBank[i] = 0;
  }
  s.phase = "choose";
  s.stage++;
  // the first card turns over as everyone walks in (a lone hazard can't collapse anything)
  const rec = emptyRecord(s);
  turnCard(s, rec);
  s.last = rec;
}

function emptyRecord(s: GameState): StepRecord {
  return { leavers: [], leaveShare: 0, relicTaker: null, relicsTaken: [], card: null, cardShare: 0, pathGems: s.pathGems, bust: null, busted: [], saved: [], exhausted: false };
}

// ───────────────────────── rules ─────────────────────────

/** Seats the current stage still waits for. */
export function pendingSeats(s: GameState): Seat[] {
  if (s.phase === "choose") return insideSeats(s).filter((i) => !s.submitted[i]);
  if (s.phase === "review") return s.ready.map((r, i) => (r ? -1 : i)).filter((i) => i >= 0);
  return [];
}

export function stageDurationMs(s: GameState): number {
  if (s.phase === "choose") return s.options.chooseSeconds * 1000;
  if (s.phase === "review") return REVIEW_MS;
  return 0;
}

export function isLegal(s: GameState, a: EngineAction): boolean {
  if (s.phase === "ended" || a.stage !== s.stage) return false;
  if (a.type === "TIMEOUT") return true;
  if (!Number.isInteger(a.seat) || a.seat < 0 || a.seat >= s.seatCount) return false;
  if (a.type === "CHOOSE") return s.phase === "choose" && s.status[a.seat] === "inside" && !s.submitted[a.seat] && typeof a.deeper === "boolean";
  return s.phase === "review" && !s.ready[a.seat];
}

export function applyAction(state: GameState, a: EngineAction): GameState {
  if (!isLegal(state, a)) return state;
  const s = clone(state);
  if (a.type === "TIMEOUT") {
    if (s.phase === "choose") {
      // a silent seat walks back — an AFK player never drags a pouch into a collapse
      for (const seat of pendingSeats(s)) {
        s.choices[seat] = false;
        s.submitted[seat] = true;
        s.idleStreak[seat]++;
      }
      resolveStep(s);
    } else if (s.phase === "review") {
      endReview(s);
    }
    return s;
  }
  s.idleStreak[a.seat] = 0;
  if (a.type === "CHOOSE") {
    s.choices[a.seat] = a.deeper;
    s.submitted[a.seat] = true;
    if (pendingSeats(s).length === 0) resolveStep(s);
  } else {
    s.ready[a.seat] = true;
    if (pendingSeats(s).length === 0) endReview(s);
  }
  return s;
}

function bank(s: GameState, seat: Seat, amount: number) {
  s.chest[seat] += amount;
  s.nightBank[seat] += amount;
}

function resolveStep(s: GameState) {
  const rec = emptyRecord(s);
  const inside = insideSeats(s);
  const leavers = inside.filter((i) => s.choices[i] === false);
  if (leavers.length > 0) {
    const share = Math.floor(s.pathGems / leavers.length);
    s.pathGems -= share * leavers.length;
    rec.leavers = leavers;
    rec.leaveShare = share;
    for (const seat of leavers) {
      bank(s, seat, s.pouch[seat] + share);
      s.tally = tallyMax(s.tally, seat, "maxPouchBanked", s.pouch[seat] + share);
      s.pouch[seat] = 0;
      s.status[seat] = "camp";
    }
    if (leavers.length === 1) {
      const seat = leavers[0];
      s.tally = tallyAdd(s.tally, seat, "soloExits");
      if (s.pathRelics.length > 0) {
        rec.relicTaker = seat;
        rec.relicsTaken = [...s.pathRelics];
        s.relics[seat].push(...s.pathRelics);
        s.tally = tallyAdd(s.tally, seat, "relics", s.pathRelics.length);
        s.pathRelics = [];
      }
    }
  }
  for (let i = 0; i < s.seatCount; i++) {
    s.choices[i] = null;
    s.submitted[i] = false;
  }
  if (insideSeats(s).length > 0) turnCard(s, rec);
  rec.pathGems = s.pathGems;
  s.last = rec;
  if (insideSeats(s).length === 0) endNight(s);
  else s.stage++;
}

/** Turns over the next card for the players inside (mutates `rec`). */
function turnCard(s: GameState, rec: StepRecord) {
  const inside = insideSeats(s);
  const card = s.deck.shift();
  if (!card) {
    // the cave ran out of cards: everyone still inside walks out with their pouch
    rec.exhausted = true;
    for (const seat of inside) {
      bank(s, seat, s.pouch[seat]);
      s.pouch[seat] = 0;
      s.status[seat] = "camp";
    }
    return;
  }
  rec.card = card;
  if (card.kind === "hazard" && s.path.some((c) => c.kind === "hazard" && c.h === card.h)) {
    s.path.push(card);
    rec.bust = card.h;
    s.removed.push(card.h);
    for (const seat of inside) {
      if (s.talisman[seat] && s.pouch[seat] > 0) {
        const kept = Math.floor(s.pouch[seat] / 2);
        s.talisman[seat] = false;
        bank(s, seat, kept);
        s.status[seat] = "saved";
        rec.saved.push(seat);
        s.tally = tallyAdd(s.tally, seat, "saves");
      } else {
        s.status[seat] = "busted";
        rec.busted.push(seat);
        s.tally = tallyAdd(s.tally, seat, "busts");
      }
      s.pouch[seat] = 0;
    }
    return;
  }
  s.path.push(card);
  for (const seat of inside) {
    s.depth[seat]++;
    s.tally = tallyMax(s.tally, seat, "maxDepth", s.depth[seat]);
  }
  if (card.kind === "gem") {
    const share = Math.floor(card.v / inside.length);
    rec.cardShare = share;
    for (const seat of inside) s.pouch[seat] += share;
    s.pathGems += card.v - share * inside.length;
  } else if (card.kind === "bonk") {
    s.pathGems = Math.max(s.pathGems * 2, s.pathGems + TUNING.minBonk);
  } else if (card.kind === "relic") {
    s.pathRelics.push(card.r);
    s.relicPool = s.relicPool.filter((r) => r !== card.r);
  }
}

function endNight(s: GameState) {
  for (let seat = 0; seat < s.seatCount; seat++) {
    s.tally = tallyAdd(s.tally, seat, "banked", s.nightBank[seat]);
    s.tally = tallyMax(s.tally, seat, "maxNight", s.nightBank[seat]);
  }
  // relics still on the path are swallowed by the dark
  s.relicPool = s.relicPool.filter((r) => !s.pathRelics.includes(r));
  const rec = s.last;
  s.history.push({
    night: s.night,
    seats: s.status.map((status, seat) => ({ banked: s.nightBank[seat], status, relics: nightRelics(s, seat), depth: s.depth[seat] })),
    bust: rec?.bust ?? null,
    lostRelics: [...s.pathRelics],
    cards: s.path.length,
  });
  s.pathRelics = [];
  for (let i = 0; i < s.seatCount; i++) s.ready[i] = false;
  if (s.night >= s.options.nights) {
    finish(s);
    return;
  }
  s.phase = "review";
  s.stage++;
}

/** Relics `seat` picked up during the current night (they are appended in order). */
function nightRelics(s: GameState, seat: Seat): number[] {
  const before = s.history.reduce((a, h) => a + h.seats[seat].relics.length, 0);
  return s.relics[seat].slice(before);
}

function endReview(s: GameState) {
  startNight(s);
}

function finish(s: GameState) {
  s.phase = "ended";
  s.stage++;
  const ranks = computeRankings(s);
  const winners = ranks.filter((r) => r.rank === 1).map((r) => r.seat);
  s.outcome = { winners };
  for (let seat = 0; seat < s.seatCount; seat++) {
    s.tally = tallyMax(s.tally, seat, "maxScore", scoreOf(s, seat));
    if (winners.includes(seat)) s.tally = tallyAdd(s.tally, seat, "gamesWon");
  }
}

export interface Ranking {
  seat: Seat;
  score: number;
  rank: number;
}

/** Score (chest + relics), then relic count; equal on both = shared rank. */
export function computeRankings(s: Pick<GameState, "chest" | "relics">): Ranking[] {
  const rows = s.chest.map((_, seat) => ({ seat, score: scoreOf(s, seat), tb: s.relics[seat]?.length ?? 0 }));
  rows.sort((a, b) => b.score - a.score || b.tb - a.tb || a.seat - b.seat);
  return rows.map((r) => ({ seat: r.seat, score: r.score, rank: 1 + rows.filter((o) => o.score > r.score || (o.score === r.score && o.tb > r.tb)).length }));
}

export function rankOf(s: Pick<GameState, "chest" | "relics">, seat: Seat): number {
  return computeRankings(s).find((r) => r.seat === seat)?.rank ?? s.chest.length;
}

export function winnerSeats(s: GameState): Seat[] {
  return s.outcome?.winners ?? computeRankings(s).filter((r) => r.rank === 1).map((r) => r.seat);
}

/** A pick-up worth celebrating: someone walked back with path gems and/or relics. */
export interface Spotlight {
  seats: Seat[];
  share: number;
  relics: number[];
  solo: boolean;
}

export function spotlightOf(rec: StepRecord | null): Spotlight | null {
  if (!rec || rec.leavers.length === 0 || (rec.leaveShare <= 0 && rec.relicsTaken.length === 0)) return null;
  return { seats: rec.leavers, share: rec.leaveShare, relics: rec.relicsTaken, solo: rec.leavers.length === 1 };
}

// ───────────────────────── views ─────────────────────────

/**
 * What `seat` may see: no seed/rng (they would replay every shuffle), the deck's
 * make-up but not its order, and only my own pending choice.
 */
export function caveView(s: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < s.seatCount ? seat : -1;
  const deck = [...s.deck].sort((a, b) => (cardKey(a) < cardKey(b) ? -1 : cardKey(a) > cardKey(b) ? 1 : 0));
  return {
    ...s,
    seed: 0,
    rng: 0,
    viewer: me,
    deck,
    choices: s.choices.map((c, i) => (i === me ? c : null)),
  };
}
