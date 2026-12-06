/**
 * Pure "알까기 대전(Alkkagi Battle)" rules engine — no React, no I/O.
 * Implements boardGameRule/알까기대전/알까기대전.md (section numbers below
 * refer to it). Each player flicks one of their stones per shot; stones
 * whose center leaves the board fall (§5). Last player with stones wins the
 * round (§7).
 *
 * Lockstep like every other online game here: every client replays the same
 * seeded state + `EngineAction`s. A `flick` carries the launch velocity as
 * integers (milli-units/s) and the outcome comes from the deterministic
 * physics in physics.ts, so no client ever reports a result.
 */

import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";
import { EDGE, KING_GRIP, KING_MASS, KING_R, simulate, STONE_MASS, STONE_R, V_MAX, type SimFall, type SimStone } from "./physics";
import { IRON_MASS, ITEM_HAND_MAX, ITEM_INFO, pickItem, type ItemKind } from "./items";

export type { ItemKind } from "./items";

export type Seat = number;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
/** §4 */
export const AIM_TIMEOUT_MS = 30_000;
/** §6 — host option: extra shots after knocking a stone off (0 = off). */
export const BONUS_SHOT_CHOICES = [0, 1, 2, 3, 5] as const;
export const DEFAULT_BONUS_SHOTS = 2;
/** §7 */
export const ROUND_SHOT_LIMIT = 60;

export type StoneCount = "few" | "normal" | "many";

export interface GameOptions {
  stones: StoneCount;
  rounds: 1 | 3;
  king: boolean;
  /** §6 — bonus shots per turn on top of the first (0 disables the chain). */
  bonusShots: number;
  /** §17 — item cards (dealt to everyone but the first player, drawn when knocked). */
  items: boolean;
}

export const DEFAULT_OPTIONS: GameOptions = { stones: "normal", rounds: 1, king: false, bonusShots: DEFAULT_BONUS_SHOTS, items: true };

/** §6 — shots per turn including the first. */
export function maxChain(options: Pick<GameOptions, "bonusShots">): number {
  const n = Math.floor(Number(options.bonusShots));
  return 1 + (Number.isFinite(n) ? Math.max(0, Math.min(10, n)) : DEFAULT_BONUS_SHOTS);
}

export interface Stone {
  id: number;
  owner: Seat;
  x: number;
  y: number;
  king: boolean;
  /** §17 🛡️ — bounces back off the edge once (until the owner's next turn). */
  guard?: boolean;
}

/** One resolved shot — the board replays it from `before` (keyed by `turn`). */
export interface ShotRecord {
  turn: number;
  seat: Seat;
  stoneId: number;
  vx: number;
  vy: number;
  /** Stones on the board right before the shot (positions the replay starts from). */
  before: Stone[];
  /** Ids that fell, in fall order. */
  fallen: number[];
  /** Opponent stones this shot knocked off. */
  knocked: number;
  /** Own stones lost (shooter included). */
  lost: number;
  shooterFell: boolean;
  /** Seats eliminated by this shot (in elimination order: earliest out first). */
  eliminated: Seat[];
  /** Kings that fell (king mode). */
  kingsDown: Seat[];
  bonus: boolean;
  steps: number;
  /** §17 — the item that loaded this shot (🪨/👻/💣). */
  armed?: ItemKind | null;
  /** 🛡️ stones that bounced off the edge this shot. */
  saved?: number[];
  /** Seats that drew an item because this shot knocked their stones off. */
  gained?: Seat[];
}

/** §17 — the last item someone used (HUD toast; `seq` only grows). */
export interface ItemUse {
  seq: number;
  seat: Seat;
  item: ItemKind;
  /** 🐣 the stone that came back. */
  stoneId?: number;
}

export interface RoundRecord {
  /** Seats in finishing order, 1st first (`places[i]` may share a rank, see `ranks`). */
  places: Seat[];
  ranks: number[];
  shots: number;
  limitHit: boolean;
}

export type Phase = "aim" | "roundOver" | "ended";

export interface AlkkagiState {
  seed: number;
  playerCount: number;
  options: GameOptions;
  round: number;
  stones: Stone[];
  activeSeat: Seat;
  phase: Phase;
  /** Monotonic action counter — animation key and stale-timeout guard. */
  turn: number;
  /** Shots taken in the current turn (1..maxChain once someone has flicked). */
  chain: number;
  roundShots: number;
  /** Elimination order this round (earliest out first). */
  outOrder: Seat[];
  /** Opponent stones knocked this round per seat (§7 limit tiebreak). */
  roundKnocks: number[];
  lastShot: ShotRecord | null;
  /** The last turn passed without a flick (timeout) — for the HUD. */
  lastPass: { turn: number; seat: Seat } | null;
  scores: number[];
  roundWins: number[];
  knocks: number[];
  history: RoundRecord[];
  statTally?: StatTally;
  /** §17 — item hands per seat (reset every round). */
  hands: ItemKind[][];
  /** A shot item waiting for the next flick of this turn. */
  armed: ItemKind | null;
  /** The active seat already used its one item this turn. */
  itemUsed: boolean;
  /** ✌️ — one more shot once this turn would pass. */
  extraShot: boolean;
  /** Items drawn so far this game (keeps each draw's random number distinct). */
  itemDraws: number;
  lastItem: ItemUse | null;
}

export type EngineAction =
  | { type: "flick"; seat: Seat; stone: number; vx: number; vy: number }
  | { type: "timeout"; seat: Seat; turn: number }
  | { type: "item"; seat: Seat; item: ItemKind }
  | { type: "next"; seat?: Seat };

// ---------------------------------------------------------------------------
// Setup (§3)
// ---------------------------------------------------------------------------

export function stoneCountFor(playerCount: number, opt: StoneCount): number {
  const table = playerCount <= 2 ? { few: 5, normal: 7, many: 9 } : { few: 4, normal: 5, many: 6 };
  return table[opt];
}

/** Board sides by player count: 0 = south (−y), 1 = west (−x), 2 = north (+y), 3 = east (+x). */
export function sidesFor(playerCount: number): number[] {
  if (playerCount <= 2) return [0, 2];
  if (playerCount === 3) return [0, 1, 3];
  return [0, 1, 2, 3];
}

export function sideOf(state: { playerCount: number }, seat: Seat): number {
  return sidesFor(state.playerCount)[seat] ?? 0;
}

/** Maps a side-local point (u along the side, depth from center) to board coords. */
function placeOnSide(side: number, u: number, depth: number): { x: number; y: number } {
  switch (side) {
    case 0:
      return { x: u, y: -depth };
    case 1:
      return { x: -depth, y: -u };
    case 2:
      return { x: -u, y: depth };
    default:
      return { x: depth, y: u };
  }
}

export function setupStones(playerCount: number, options: Partial<GameOptions> & Pick<GameOptions, "stones" | "king">): Stone[] {
  const count = stoneCountFor(playerCount, options.stones);
  const depth = playerCount <= 2 ? 6 : 7;
  const span = playerCount <= 2 ? 8 : 4.5;
  const gap = count > 1 ? Math.min(2, (2 * span) / (count - 1)) : 0;
  const sides = sidesFor(playerCount);
  const stones: Stone[] = [];
  let id = 0;
  for (let seat = 0; seat < playerCount; seat++) {
    const mid = (count - 1) / 2;
    for (let k = 0; k < count; k++) {
      const u = Math.round((k - mid) * gap * 1000) / 1000;
      const p = placeOnSide(sides[seat], u, depth);
      stones.push({ id: id++, owner: seat, x: p.x, y: p.y, king: options.king && k === Math.floor(mid) });
    }
  }
  return stones;
}

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): AlkkagiState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(playerCount)));
  const opts: GameOptions = { ...DEFAULT_OPTIONS, ...options };
  const first = Math.floor(seededRng(seed ^ 0x51ed)() * n);
  const deal = dealHands(seed, 0, n, opts.items);
  return {
    seed,
    playerCount: n,
    options: opts,
    round: 0,
    stones: openingFences(setupStones(n, opts), first, opts.items),
    activeSeat: first,
    phase: "aim",
    turn: 0,
    chain: 0,
    roundShots: 0,
    outOrder: [],
    roundKnocks: Array(n).fill(0),
    lastShot: null,
    lastPass: null,
    scores: Array(n).fill(0),
    roundWins: Array(n).fill(0),
    knocks: Array(n).fill(0),
    history: [],
    hands: deal.hands,
    armed: null,
    itemUsed: false,
    extraShot: false,
    itemDraws: deal.draws,
    lastItem: null,
  };
}

// ---------------------------------------------------------------------------
// Items (§17)
// ---------------------------------------------------------------------------

function itemRoll(seed: number, draw: number): number {
  return seededRng((seed ^ 0x1a7e5) + Math.imul(draw + 1, 0x9e3779b1))();
}

/** §17 — everyone who shoots after the first player starts behind a 🛡️ fence (gone when their turn comes). */
function openingFences(stones: Stone[], first: Seat, on: boolean): Stone[] {
  if (!on) return stones;
  return stones.map((s) => (s.owner === first ? s : { ...s, guard: true }));
}

/** Round-start hands: one item each (the first player's edge is answered by the opening fences instead). */
function dealHands(seed: number, draws: number, n: number, on: boolean): { hands: ItemKind[][]; draws: number } {
  const hands: ItemKind[][] = Array.from({ length: n }, () => []);
  if (!on) return { hands, draws };
  for (let s = 0; s < n; s++) {
    hands[s].push(pickItem(itemRoll(seed, draws), false));
    draws++;
  }
  return { hands, draws };
}

export function handOf(state: Pick<AlkkagiState, "hands">, seat: Seat): ItemKind[] {
  return state.hands?.[seat] ?? [];
}

/** Whether `seat` may use an item right now (§17: its own turn, one per turn, nothing loaded). */
export function canUseItems(state: AlkkagiState, seat: Seat): boolean {
  return state.phase === "aim" && state.activeSeat === seat && !!state.options.items && !state.itemUsed && !state.armed && handOf(state, seat).length > 0;
}

/** Where a 🐣 stone of `seat` would come back, or null (no fallen stone / no room). */
export function reviveSpot(state: AlkkagiState, seat: Seat): { id: number; x: number; y: number } | null {
  if (!isAlive(state, seat)) return null;
  const roster = setupStones(state.playerCount, state.options);
  const onBoard = new Set(state.stones.map((s) => s.id));
  const gone = roster.filter((s) => s.owner === seat && !s.king && !onBoard.has(s.id));
  if (gone.length === 0) return null;
  // home-row slots, middle first, then one row closer to the centre
  const home = roster.filter((s) => s.owner === seat);
  const mid = home.reduce((a, s) => ({ x: a.x + s.x / home.length, y: a.y + s.y / home.length }), { x: 0, y: 0 });
  const byMiddle = [...home].sort((a, b) => Math.hypot(a.x - mid.x, a.y - mid.y) - Math.hypot(b.x - mid.x, b.y - mid.y) || a.id - b.id);
  const inward = byMiddle.map((s) => {
    const len = Math.hypot(mid.x, mid.y) || 1;
    return { x: s.x - (mid.x / len) * 1.6, y: s.y - (mid.y / len) * 1.6 };
  });
  for (const p of [...byMiddle, ...inward]) {
    const clear = state.stones.every((o) => Math.hypot(o.x - p.x, o.y - p.y) >= radiusOf(o) + STONE_R + 0.12);
    if (clear) return { id: gone[0].id, x: p.x, y: p.y };
  }
  return null;
}

/** Whether `item` would do anything for `seat` now. */
export function itemUsable(state: AlkkagiState, seat: Seat, item: ItemKind): boolean {
  if (!canUseItems(state, seat) || !handOf(state, seat).includes(item)) return false;
  if (item === "revive") return reviveSpot(state, seat) !== null;
  if (item === "extra") return !state.extraShot;
  return true;
}

function doItem(state: AlkkagiState, seat: Seat, item: ItemKind): AlkkagiState {
  if (!ITEM_INFO[item] || !itemUsable(state, seat, item)) return state;
  const hand = [...handOf(state, seat)];
  hand.splice(hand.indexOf(item), 1);
  const hands = state.hands.map((h, s) => (s === seat ? hand : h));
  const lastItem: ItemUse = { seq: (state.lastItem?.seq ?? 0) + 1, seat, item };
  const next: AlkkagiState = { ...state, hands, itemUsed: true, lastItem, statTally: tallyAdd(state.statTally, seat, "items") };
  switch (item) {
    case "iron":
    case "ghost":
    case "bomb":
      return { ...next, armed: item };
    case "guard":
      return { ...next, stones: state.stones.map((s) => (s.owner === seat ? { ...s, guard: true } : s)) };
    case "extra":
      return { ...next, extraShot: true };
    case "revive": {
      const spot = reviveSpot(state, seat)!;
      return { ...next, stones: [...state.stones, { id: spot.id, owner: seat, x: spot.x, y: spot.y, king: false }], lastItem: { ...lastItem, stoneId: spot.id } };
    }
  }
}

/** Hands the turn to `to`: clears the per-turn item state and `to`'s fences (§17). */
function passTurn(state: AlkkagiState, to: Seat): AlkkagiState {
  const hasGuard = state.stones.some((s) => s.owner === to && s.guard);
  return {
    ...state,
    chain: 0,
    activeSeat: to,
    armed: null,
    itemUsed: false,
    extraShot: false,
    stones: hasGuard ? state.stones.map((s) => (s.owner === to && s.guard ? { ...s, guard: false } : s)) : state.stones,
  };
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export const radiusOf = (s: Pick<Stone, "king">) => (s.king ? KING_R : STONE_R);
export const massOf = (s: Pick<Stone, "king">) => (s.king ? KING_MASS : STONE_MASS);

/** Physics bodies for `stones`; `shooter` + `armed` load the shot item (§17). */
export function toSim(stones: readonly Stone[], shooter?: number, armed?: ItemKind | null): SimStone[] {
  return stones.map((s) => {
    const b: SimStone = { id: s.id, x: s.x, y: s.y, r: radiusOf(s), m: massOf(s), mu: s.king ? KING_GRIP : 1, team: s.owner };
    if (s.guard) b.guard = true;
    if (armed && s.id === shooter) {
      if (armed === "iron") b.m *= IRON_MASS;
      else if (armed === "ghost") b.ghost = true;
      else if (armed === "bomb") b.bomb = true;
    }
    return b;
  });
}

export function aliveCount(state: Pick<AlkkagiState, "stones">, seat: Seat): number {
  let n = 0;
  for (const s of state.stones) if (s.owner === seat) n++;
  return n;
}

export function isAlive(state: Pick<AlkkagiState, "stones">, seat: Seat): boolean {
  return state.stones.some((s) => s.owner === seat);
}

export function aliveSeats(state: Pick<AlkkagiState, "stones" | "playerCount">): Seat[] {
  const out: Seat[] = [];
  for (let s = 0; s < state.playerCount; s++) if (isAlive(state, s)) out.push(s);
  return out;
}

/** Distance from a point to the nearest board edge (negative = off the board). */
export function edgeDistance(x: number, y: number): number {
  return EDGE - Math.max(Math.abs(x), Math.abs(y));
}

function nextSeat(state: AlkkagiState, from: Seat, stones: readonly Stone[]): Seat {
  for (let k = 1; k <= state.playerCount; k++) {
    const s = (from + k) % state.playerCount;
    if (stones.some((st) => st.owner === s)) return s;
  }
  return from;
}

/** Quantized launch velocity the action carries (milli-units/s, magnitude ≤ V_MAX). */
export function quantizeShot(vx: number, vy: number): { vx: number; vy: number } {
  const s = Math.sqrt(vx * vx + vy * vy);
  const k = s > V_MAX ? V_MAX / s : 1;
  return { vx: Math.round(vx * k * 1000), vy: Math.round(vy * k * 1000) };
}

/** Velocity a `flick` action stands for (clamped). */
export function shotVelocity(vxMilli: number, vyMilli: number): { vx: number; vy: number } {
  const vx = vxMilli / 1000;
  const vy = vyMilli / 1000;
  const s = Math.sqrt(vx * vx + vy * vy);
  if (s > V_MAX) return { vx: (vx * V_MAX) / s, vy: (vy * V_MAX) / s };
  return { vx, vy };
}

export interface ShotOutcome {
  stones: Stone[];
  falls: SimFall[];
  steps: number;
}

/** Runs the physics and applies falls (§5) + king-mode surrender (§9); `armed` = §17 shot item. */
export function resolveShot(
  stones: readonly Stone[],
  stoneId: number,
  vxMilli: number,
  vyMilli: number,
  kingMode: boolean,
  armed: ItemKind | null = null,
): ShotOutcome & { surrendered: number[]; saved: number[] } {
  const v = shotVelocity(vxMilli, vyMilli);
  const res = simulate(toSim(stones, stoneId, armed), stoneId, v.vx, v.vy);
  const pos = new Map(res.rest.map((r) => [r.id, r]));
  const saved = new Set(res.saved);
  let next = stones
    .filter((s) => pos.has(s.id))
    .map((s) => {
      const out: Stone = { ...s, x: pos.get(s.id)!.x, y: pos.get(s.id)!.y };
      if (saved.has(s.id)) out.guard = false;
      return out;
    });
  const surrendered: number[] = [];
  if (kingMode) {
    const fallenKings = new Set(res.falls.map((f) => stones.find((s) => s.id === f.id)!).filter((s) => s.king).map((s) => s.owner));
    if (fallenKings.size > 0) {
      for (const s of next) if (fallenKings.has(s.owner)) surrendered.push(s.id);
      next = next.filter((s) => !fallenKings.has(s.owner));
    }
  }
  return { stones: next, falls: res.falls, steps: res.steps, surrendered, saved: res.saved };
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function doFlick(state: AlkkagiState, seat: Seat, stoneId: number, vxM: number, vyM: number): AlkkagiState {
  if (state.phase !== "aim" || seat !== state.activeSeat) return state;
  const shooter = state.stones.find((s) => s.id === stoneId);
  if (!shooter || shooter.owner !== seat) return state;
  if (!Number.isFinite(vxM) || !Number.isFinite(vyM) || (vxM === 0 && vyM === 0)) return state;
  const vx = Math.round(vxM);
  const vy = Math.round(vyM);

  const before = state.stones;
  const armed = state.armed ?? null;
  const out = resolveShot(before, stoneId, vx, vy, state.options.king, armed);
  const byId = new Map(before.map((s) => [s.id, s]));
  const fallen = out.falls.map((f) => f.id);
  let knocked = 0;
  let lost = 0;
  const kingsDown: Seat[] = [];
  for (const id of fallen) {
    const st = byId.get(id)!;
    if (st.owner === seat) lost++;
    else knocked++;
    if (st.king) kingsDown.push(st.owner);
  }
  const shooterFell = fallen.includes(stoneId);

  // §7 — who went out, ordered by when their last stone left the board
  const lastFall = new Map<Seat, number>();
  for (const f of out.falls) lastFall.set(byId.get(f.id)!.owner, f.step);
  const wasAlive = aliveSeats(state);
  const nowAlive = new Set(aliveSeats({ stones: out.stones, playerCount: state.playerCount }));
  const eliminated = wasAlive
    .filter((s) => !nowAlive.has(s))
    .sort((a, b) => {
      // a king-mode surrender counts as leaving when the king fell
      const fa = lastFall.get(a) ?? -1;
      const fb = lastFall.get(b) ?? -1;
      if (fa !== fb) return fa - fb;
      if (a === seat) return -1;
      if (b === seat) return 1;
      return a - b;
    });

  // stats (§15)
  let tally = state.statTally;
  if (knocked > 0) tally = tallyAdd(tally, seat, "knocked", knocked);
  if (knocked >= 2) tally = tallyAdd(tally, seat, "multiKnocks");
  tally = tallyMax(tally, seat, "bestShot", knocked);
  if (shooterFell) tally = tallyAdd(tally, seat, "selfFalls");
  for (const k of kingsDown) if (k !== seat) tally = tallyAdd(tally, seat, "kingKills");
  for (const id of fallen) {
    const owner = byId.get(id)!.owner;
    tally = tallyAdd(tally, owner, "lost");
  }
  tally = tallyAdd(tally, seat, "shots");

  const knocks = [...state.knocks];
  knocks[seat] += knocked;
  const roundKnocks = [...state.roundKnocks];
  roundKnocks[seat] += knocked;
  const outOrder = [...state.outOrder, ...eliminated];
  const roundShots = state.roundShots + 1;
  const alive = aliveSeats({ stones: out.stones, playerCount: state.playerCount });
  const bonus = knocked > 0 && !shooterFell && nowAlive.has(seat) && alive.length > 1 && state.chain + 1 < maxChain(state.options);

  // §17 catch-up: every surviving player this shot knocked stones off draws an item
  let hands = state.hands ?? [];
  let itemDraws = state.itemDraws ?? 0;
  const gained: Seat[] = [];
  if (state.options.items) {
    const victims = new Set<Seat>();
    for (const id of fallen) {
      const owner = byId.get(id)!.owner;
      if (owner !== seat && nowAlive.has(owner)) victims.add(owner);
    }
    for (const v of [...victims].sort((a, b) => a - b)) {
      const roll = itemRoll(state.seed, itemDraws);
      itemDraws++;
      if ((hands[v]?.length ?? 0) >= ITEM_HAND_MAX) continue;
      if (hands === state.hands) hands = hands.map((h) => [...h]);
      hands[v] = [...(hands[v] ?? []), pickItem(roll, true)];
      gained.push(v);
    }
  }

  const shot: ShotRecord = {
    turn: state.turn,
    seat,
    stoneId,
    vx,
    vy,
    before,
    fallen: [...fallen, ...out.surrendered],
    knocked,
    lost,
    shooterFell,
    eliminated,
    kingsDown,
    bonus,
    steps: out.steps,
    armed,
    saved: out.saved,
    gained,
  };

  const base: AlkkagiState = {
    ...state,
    stones: out.stones,
    turn: state.turn + 1,
    roundShots,
    outOrder,
    roundKnocks,
    knocks,
    lastShot: shot,
    statTally: tally,
    hands,
    itemDraws,
    armed: null,
  };

  if (alive.length <= 1) return endRound(base, alive, false);
  if (roundShots >= ROUND_SHOT_LIMIT) return endRound(base, alive, true);
  if (bonus) return { ...base, chain: state.chain + 1 };
  // ✌️ one more shot (only while the shooter still has stones)
  if (state.extraShot && nowAlive.has(seat)) return { ...base, chain: 0, extraShot: false };
  return passTurn(base, nextSeat(state, seat, out.stones));
}

/** Value of a stone for the §7 limit tiebreak. */
function stoneWorth(s: Stone): number {
  return s.king ? 2 : 1;
}

function endRound(state: AlkkagiState, alive: Seat[], limitHit: boolean): AlkkagiState {
  const n = state.playerCount;
  // survivors first (ranked by §7 limit rules when several remain), then the out-order reversed
  const worth = (seat: Seat) => state.stones.filter((s) => s.owner === seat).reduce((a, s) => a + stoneWorth(s), 0);
  const survivors = [...alive].sort((a, b) => worth(b) - worth(a) || state.roundKnocks[b] - state.roundKnocks[a] || a - b);
  const places = [...survivors, ...[...state.outOrder].reverse()];
  const ranks: number[] = [];
  places.forEach((seat, i) => {
    if (i > 0 && i < survivors.length) {
      const prev = places[i - 1];
      if (worth(prev) === worth(seat) && state.roundKnocks[prev] === state.roundKnocks[seat]) {
        ranks.push(ranks[i - 1]);
        return;
      }
    }
    ranks.push(i + 1);
  });
  const scores = [...state.scores];
  const roundWins = [...state.roundWins];
  let tally = state.statTally;
  places.forEach((seat, i) => {
    scores[seat] += n - ranks[i];
    if (ranks[i] === 1) {
      roundWins[seat] += 1;
      tally = tallyAdd(tally, seat, "roundWins");
    }
  });
  // flawless = won the round without losing a stone this round
  const startCount = stoneCountFor(n, state.options.stones);
  for (let i = 0; i < places.length; i++) {
    if (ranks[i] !== 1) continue;
    const seat = places[i];
    if (aliveCount(state, seat) === startCount) tally = tallyAdd(tally, seat, "flawless");
  }
  return {
    ...state,
    phase: "roundOver",
    chain: 0,
    scores,
    roundWins,
    statTally: tally,
    history: [...state.history, { places, ranks, shots: state.roundShots, limitHit }],
  };
}

function nextRound(state: AlkkagiState): AlkkagiState {
  if (state.phase !== "roundOver") return state;
  if (state.round + 1 >= state.options.rounds) return { ...state, phase: "ended", turn: state.turn + 1 };
  const rec = state.history[state.history.length - 1];
  const lastPlace = rec ? rec.places[rec.places.length - 1] : 0;
  const deal = dealHands(state.seed, state.itemDraws ?? 0, state.playerCount, !!state.options.items);
  return {
    ...state,
    hands: deal.hands,
    itemDraws: deal.draws,
    armed: null,
    itemUsed: false,
    extraShot: false,
    lastItem: null,
    round: state.round + 1,
    stones: openingFences(setupStones(state.playerCount, state.options), lastPlace, !!state.options.items),
    activeSeat: lastPlace,
    phase: "aim",
    turn: state.turn + 1,
    chain: 0,
    roundShots: 0,
    outOrder: [],
    roundKnocks: Array(state.playerCount).fill(0),
    lastShot: null,
    lastPass: null,
  };
}

function doTimeout(state: AlkkagiState, seat: Seat, turn: number): AlkkagiState {
  if (state.phase !== "aim" || turn !== state.turn || seat !== state.activeSeat) return state;
  return passTurn({ ...state, turn: state.turn + 1, lastPass: { turn: state.turn, seat } }, nextSeat(state, seat, state.stones));
}

export function applyAction(state: AlkkagiState, action: EngineAction): AlkkagiState {
  switch (action.type) {
    case "flick":
      return doFlick(state, action.seat, action.stone, action.vx, action.vy);
    case "timeout":
      return doTimeout(state, action.seat, action.turn);
    case "item":
      return doItem(state, action.seat, action.item);
    case "next":
      return nextRound(state);
    default:
      return state;
  }
}

/** Whose decision bots/timeouts drive right now. */
export function currentActor(state: AlkkagiState): Seat | null {
  return state.phase === "aim" ? state.activeSeat : null;
}

// ---------------------------------------------------------------------------
// Rankings (§8)
// ---------------------------------------------------------------------------

export interface RankedSeat {
  seat: Seat;
  rank: number;
}

export function computeRankings(state: AlkkagiState): RankedSeat[] {
  const seats = Array.from({ length: state.playerCount }, (_, s) => s);
  const key = (s: Seat) => [state.scores[s], state.roundWins[s], state.knocks[s]];
  const cmp = (a: Seat, b: Seat) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return kb[i] - ka[i];
    return 0;
  };
  const sorted = [...seats].sort((a, b) => cmp(a, b) || a - b);
  const out: RankedSeat[] = [];
  sorted.forEach((s, i) => {
    const prev = out[i - 1];
    out.push({ seat: s, rank: prev && cmp(sorted[i - 1], s) === 0 ? prev.rank : i + 1 });
  });
  return out;
}
