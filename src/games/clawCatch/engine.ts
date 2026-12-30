/**
 * 인형뽑기 한판 — rules engine (boardGameRule/인형뽑기한판/인형뽑기한판.md).
 *
 * One machine shared by everybody: what the last player nudged is what the
 * next one gets. A turn is two actions — `drop` (where the claw goes down;
 * also closes the guesses) and `finish` (when, if ever, 꽉 잡기 was pressed) —
 * and the reducer re-runs the same deterministic simulation on every device.
 */

import { seededRng, shuffle } from "@/lib/rng";
import { tallyAdd, type StatTally } from "@/games/shared/statTally";
import { CHUTE_X, CHUTE_Z, HALF_D, HALF_W, KIND, KINDS, NP, WISH_KINDS, type KindId } from "./data";
import { clampDrop, PileSim, posed, settlePile, type DropInput, type Plush, type SqueezeGrade } from "./sim";

export type Seat = number;
export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 6;
export const COIN_CHOICES = [3, 4, 5] as const;
export type CoinChoice = (typeof COIN_CHOICES)[number];
/** Plushes in the box after every refill. */
export const PILE_SIZE = 22;
export const WISH_BONUS = 2;
export const TICKETS_PER_STAR = 3;
/** The claw goes down by itself after this long — shorter at a full table, where the wait adds up (§6). */
export const AIM_TIMEOUT_MS = 20_000;
export const BUSY_TABLE = 5;
export const aimMs = (playerCount: number) => (playerCount >= BUSY_TABLE ? 15_000 : AIM_TIMEOUT_MS);
/** Longest a run can take on screen — the driver moves a vanished player's turn on after this. */
export const RUN_TIMEOUT_MS = 16_000;

export interface GameOptions {
  /** Coins (= attempts) each; alone you get twice as many. */
  coins: CoinChoice;
  /** 🔦 landing light under the claw. */
  light: boolean;
}
export const DEFAULT_OPTIONS: GameOptions = { coins: 4, light: true };

export type Guess = "catch" | "miss";

export interface Run {
  turn: number;
  seat: Seat;
  drop: DropInput;
}

export interface AttemptRecord {
  turn: number;
  round: number;
  seat: Seat;
  drop: DropInput;
  squeezeAt: number | null;
  grade: SqueezeGrade | null;
  /** Pile the attempt started from. */
  before: Plush[];
  caught: { id: number; kind: KindId; stars: number; wish: boolean }[];
  /** A plush was in the claw at some point / fell out right by the chute. */
  grabbed: boolean;
  nearMiss: boolean;
  /** Seats whose guess was right (a ticket each). */
  right: Seat[];
  guessed: Record<Seat, Guess>;
  /** New plushes that drop in after this attempt (positions in the air). */
  refill: Plush[];
  /** The player ran out of time: no claw run to replay, only the refill. */
  passed?: true;
}

export interface ClawState {
  seed: number;
  playerCount: number;
  options: GameOptions;
  phase: "aim" | "run" | "ended";
  turn: number;
  /** 0-based round = coins already spent by everyone. */
  round: number;
  rounds: number;
  order: Seat[];
  orderIdx: number;
  activeSeat: Seat;
  pile: Plush[];
  nextId: number;
  run: Run | null;
  guesses: Record<Seat, Guess>;
  stars: number[];
  tickets: number[];
  caught: { kind: KindId; stars: number; wish: boolean }[][];
  wishes: KindId[];
  strongLeft: number[];
  last: AttemptRecord | null;
  lastPass: { seat: Seat; turn: number } | null;
  statTally?: StatTally;
}

export type EngineAction =
  | { type: "drop"; seat: Seat; turn: number; drop: DropInput }
  | { type: "finish"; seat: Seat; turn: number; squeezeAt: number | null }
  | { type: "guess"; seat: Seat; turn: number; guess: Guess }
  | { type: "timeout"; seat: Seat; turn: number };

export function sanitizeOptions(o: Partial<GameOptions> | undefined): GameOptions {
  const coins = COIN_CHOICES.find((c) => c === o?.coins) ?? DEFAULT_OPTIONS.coins;
  return { coins, light: o?.light !== false };
}

export const isSolo = (s: Pick<ClawState, "playerCount">) => s.playerCount === 1;
/** The round the golden pig drops in before: the last one; two players get two rounds at it (four coins), alone three coins. */
export function goldRound(s: Pick<ClawState, "playerCount" | "rounds">): number {
  return isSolo(s) ? s.rounds - 3 : s.playerCount === 2 ? s.rounds - 2 : s.rounds - 1;
}
export function coinsLeft(s: ClawState, seat: Seat): number {
  if (s.phase === "ended") return 0;
  const at = s.order.indexOf(seat);
  const spent = at < s.orderIdx || (at === s.orderIdx && s.phase === "run") ? 1 : 0;
  return s.rounds - s.round - spent;
}
export function totalOf(s: Pick<ClawState, "stars" | "tickets">, seat: Seat): number {
  return s.stars[seat] + Math.floor(s.tickets[seat] / TICKETS_PER_STAR);
}
export const currentActor = (s: ClawState): Seat | null => (s.phase === "ended" ? null : s.activeSeat);

/** Two of each ordinary kind first, then random ones, so every wish has a target. */
function newKinds(count: number, rng: () => number): KindId[] {
  const base = KINDS.filter((k) => k.size !== "G").map((k) => k.id);
  const out: KindId[] = [];
  while (out.length < count) out.push(...shuffle([...base], rng));
  return out.slice(0, count);
}

function airborne(kinds: KindId[], firstId: number, rng: () => number, fromY: number, step: number): Plush[] {
  return kinds.map((kind, i) => {
    let x = 0;
    let z = 0;
    // never over (or right beside) the chute; the golden pig lands on the far side
    do {
      x = rng() * (HALF_W * 2 - 2) - (HALF_W - 1);
      z = rng() * (HALF_D * 2 - 2) - (HALF_D - 1);
    } while ((x < CHUTE_X + 1.3 && z > CHUTE_Z - 1.3) || (kind === "goldpig" && x < 0.5));
    return { id: firstId + i, kind, p: posed(kind, x, fromY + i * step, z, rng) };
  });
}

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = {}): ClawState {
  const opts = sanitizeOptions(options);
  const count = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(playerCount)));
  const rng = seededRng(seed);
  const pile = settlePile(airborne(newKinds(PILE_SIZE, rng), 1, rng, 1.4, 0.9));
  const first = Math.floor(rng() * count);
  const order = Array.from({ length: count }, (_, i) => (first + i) % count);
  const wishes = shuffle([...WISH_KINDS], rng).slice(0, count);
  const zero = () => Array.from({ length: count }, () => 0);
  return {
    seed,
    playerCount: count,
    options: opts,
    phase: "aim",
    turn: 0,
    round: 0,
    rounds: count === 1 ? opts.coins * 2 : opts.coins,
    order,
    orderIdx: 0,
    activeSeat: order[0],
    pile,
    nextId: PILE_SIZE + 1,
    run: null,
    guesses: {},
    stars: zero(),
    tickets: zero(),
    caught: Array.from({ length: count }, () => []),
    wishes,
    strongLeft: Array.from({ length: count }, () => (count === 1 ? 2 : 1)),
    last: null,
    lastPass: null,
    statTally: {},
  };
}

/** Next coin: next in line, or a new round (lowest score first, and a refill). */
function advance(s: ClawState): { state: ClawState; refill: Plush[] } {
  const turn = s.turn + 1;
  const base: ClawState = { ...s, turn, phase: "aim", run: null, guesses: {} };
  if (s.orderIdx + 1 < s.order.length) {
    return { state: { ...base, orderIdx: s.orderIdx + 1, activeSeat: s.order[s.orderIdx + 1] }, refill: [] };
  }
  const round = s.round + 1;
  if (round >= s.rounds) return { state: { ...base, phase: "ended", round: s.rounds - 1 }, refill: [] };
  // behind goes first; equal scores swap around so nobody is always last
  const order = [...s.order].sort((a, b) => totalOf(s, a) - totalOf(s, b) || s.order.indexOf(b) - s.order.indexOf(a));
  const rng = seededRng((s.seed ^ Math.imul(turn, 7919)) | 0);
  const gold = round === goldRound(s);
  const need = Math.max(0, PILE_SIZE - s.pile.length);
  const kinds = [...newKinds(isSolo(s) && need < 2 ? 0 : need, rng), ...(gold ? (["goldpig"] as KindId[]) : [])];
  const refill = airborne(kinds, s.nextId, rng, 6, 1.1);
  const pile = refill.length > 0 ? new PileSim([...s.pile, ...refill], null).finish().result() : s.pile;
  return { state: { ...base, round, order, orderIdx: 0, activeSeat: order[0], pile, nextId: s.nextId + refill.length }, refill };
}

function finishRun(s: ClawState, squeezeAt: number | null): ClawState {
  const run = s.run!;
  const seat = run.seat;
  const sim = new PileSim(s.pile, run.drop);
  sim.squeezeAt = squeezeAt;
  sim.finish();
  const caught: AttemptRecord["caught"] = [];
  let nearMiss = false;
  let grabbed = false;
  for (const e of sim.events) {
    if (e.kind === "grab") grabbed = true;
    else if (e.kind === "slip" && e.near) nearMiss = true;
    else if (e.kind === "collect") {
      const kind = s.pile.find((d) => d.id === e.id)!.kind;
      const wish = s.wishes[seat] === kind;
      caught.push({ id: e.id, kind, wish, stars: KIND[kind].stars + (wish ? WISH_BONUS : 0) });
    }
  }
  const got = caught.length > 0;
  nearMiss = nearMiss && !got;
  const gained = caught.reduce((a, c) => a + c.stars, 0);
  const right = Object.keys(s.guesses)
    .map(Number)
    .filter((g) => s.guesses[g] === (got ? "catch" : "miss"));
  let t = s.statTally;
  const add = (who: Seat, key: string, by: number) => {
    if (by) t = tallyAdd(t, who, key, by);
  };
  add(seat, "tries", 1);
  add(seat, "wins", got ? 1 : 0);
  add(seat, "plushes", caught.length);
  add(seat, "doubles", caught.length > 1 ? 1 : 0);
  add(seat, "nearMiss", nearMiss ? 1 : 0);
  add(seat, "wishes", caught.filter((c) => c.wish).length);
  add(seat, "golds", caught.filter((c) => c.kind === "goldpig").length);
  add(seat, "bigs", caught.filter((c) => KIND[c.kind].size === "L").length);
  add(seat, "perfects", sim.squeezed === "perfect" ? 1 : 0);
  for (const g of right) add(g, "guessRight", 1);
  for (const g of Object.keys(s.guesses)) add(Number(g), "guesses", 1);

  const scored: ClawState = {
    ...s,
    pile: sim.result(),
    stars: s.stars.map((v, i) => (i === seat ? v + gained : v)),
    tickets: s.tickets.map((v, i) => (right.includes(i) ? v + 1 : v)),
    caught: s.caught.map((list, i) => (i === seat ? [...list, ...caught.map(({ kind, stars, wish }) => ({ kind, stars, wish }))] : list)),
    statTally: t,
  };
  const next = advance(scored);
  const last: AttemptRecord = {
    turn: s.turn,
    round: s.round,
    seat,
    drop: run.drop,
    squeezeAt,
    grade: sim.squeezed,
    before: s.pile,
    caught,
    grabbed,
    nearMiss,
    right,
    guessed: s.guesses,
    refill: next.refill,
  };
  return { ...next.state, last };
}

export function applyAction(s: ClawState, a: EngineAction): ClawState {
  if (s.phase === "ended" || a.turn !== s.turn) return s;
  switch (a.type) {
    case "guess": {
      if (s.phase !== "aim" || a.seat === s.activeSeat || !(a.seat >= 0 && a.seat < s.playerCount)) return s;
      if (a.guess !== "catch" && a.guess !== "miss") return s;
      if (s.guesses[a.seat] === a.guess) return s;
      return { ...s, guesses: { ...s.guesses, [a.seat]: a.guess } };
    }
    case "drop": {
      if (s.phase !== "aim" || a.seat !== s.activeSeat || !a.drop) return s;
      const drop = clampDrop(a.drop);
      if (drop.strong && s.strongLeft[a.seat] <= 0) drop.strong = false;
      return {
        ...s,
        phase: "run",
        run: { turn: s.turn, seat: a.seat, drop },
        strongLeft: drop.strong ? s.strongLeft.map((v, i) => (i === a.seat ? v - 1 : v)) : s.strongLeft,
      };
    }
    case "finish": {
      if (s.phase !== "run" || !s.run || a.seat !== s.run.seat) return s;
      const at = typeof a.squeezeAt === "number" && Number.isInteger(a.squeezeAt) && a.squeezeAt > 0 && a.squeezeAt < 2000 ? a.squeezeAt : null;
      return finishRun(s, at);
    }
    case "timeout": {
      if (a.seat !== s.activeSeat) return s;
      if (s.phase === "run") return finishRun(s, null);
      // the coin is lost; whoever guessed gets nothing
      const next = advance(s);
      return { ...next.state, last: next.refill.length > 0 ? passRecord(s, next.refill) : s.last, lastPass: { seat: a.seat, turn: s.turn } };
    }
    default:
      return s;
  }
}

const NO_DROP: DropInput = { x: 0, z: 0, sx: 0, sz: 0, vx: 0, vz: 0, strong: false };
/** A passed coin still triggers the round's refill — recorded so screens can show it dropping in. */
function passRecord(s: ClawState, refill: Plush[]): AttemptRecord {
  return { turn: s.turn, round: s.round, seat: s.activeSeat, drop: NO_DROP, squeezeAt: null, grade: null, before: s.pile, caught: [], grabbed: false, nearMiss: false, right: [], guessed: {}, refill, passed: true };
}

export function computeRankings(s: ClawState): { seat: Seat; rank: number; total: number }[] {
  const rows = Array.from({ length: s.playerCount }, (_, seat) => ({ seat, total: totalOf(s, seat), n: s.caught[seat].length, t: s.tickets[seat] }));
  rows.sort((a, b) => b.total - a.total || b.n - a.n || b.t - a.t || a.seat - b.seat);
  let rank = 0;
  return rows.map((r, i) => {
    const p = rows[i - 1];
    if (!p || p.total !== r.total || p.n !== r.n || p.t !== r.t) rank = i + 1;
    return { seat: r.seat, rank, total: r.total };
  });
}

/** Middle of a plush (between body and head) — where the prongs hold best. */
export function neckOf(d: Plush): { x: number; y: number; z: number } {
  return { x: (d.p[0] + d.p[3]) / 2, y: (d.p[1] + d.p[4]) / 2, z: (d.p[2] + d.p[5]) / 2 };
}
/** Highest point of the pile right under (x, z), for the landing light. */
export function topAt(pile: readonly Plush[], x: number, z: number): number {
  let top = 0;
  for (const d of pile) {
    const s = KIND[d.kind].scale * 0.6;
    for (let k = 0; k < NP; k++) {
      const dx = d.p[k * 3] - x;
      const dz = d.p[k * 3 + 2] - z;
      const h2 = s * s - dx * dx - dz * dz;
      if (h2 > 0) top = Math.max(top, d.p[k * 3 + 1] + Math.sqrt(h2));
    }
  }
  return top;
}
