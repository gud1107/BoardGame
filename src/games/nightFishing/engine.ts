/**
 * 밤낚시 대물 대회 — rules engine (boardGameRule/밤낚시대물대회/밤낚시대물대회.md).
 *
 * Everybody fishes at once, so there are no turns: each action carries `t`,
 * the sender's match clock (ms since the start). What bites, and how big it
 * is, is rolled here from the seed when the float lands; a device only
 * reports when it struck and how the fight ended.
 */

import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";
import { bitesOver, judgeStrike, planBites, rollFish, type Bite, type PlanContext } from "./bite";
import { BAITS, BAIT_IDS, clampToLake, DEEP_R, dist, LAKE_R, LILY_R, LORD_R, NET_SIZE, pointsOf, SCHOOL_R, WOLCHEOK_MM, type BaitId, type Pt, type SpeciesId, type Zone } from "./data";
import type { Outcome } from "./fight";

export type Seat = number;
export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 6;
export const MINUTE_CHOICES = [3, 4, 6] as const;
export type Minutes = (typeof MINUTE_CHOICES)[number];
/** Last part of the night: bigger fish, and the board goes into the mist (§7). */
export const DAWN_AT = 0.75;
/** A fish already on the hook at the end may still be brought in. */
export const LAST_FISH_MS = 25_000;
export const FLASH_DELAY_MS = 5000;
export const FLASH_REST_MS = 40_000;
export const LORD_TRIES = 3;
const LORD_STAY_MS = 50_000;
const LORD_BACK_MS = 5000;
const LORD_BACK_STAY_MS = 38_000;
/** Nobody lands anything faster than this. */
export const MIN_FIGHT_MS = 900;

export interface GameOptions {
  minutes: Minutes;
  /** 🔦 one flash each at somebody else's float. */
  flash: boolean;
}
export const DEFAULT_OPTIONS: GameOptions = { minutes: 4, flash: true };

/** 고기떼: bubbles everybody can see, with only so many fish in it. */
export interface School extends Pt {
  id: number;
  from: number;
  until: number;
  stock: number;
}
export interface Lord extends Pt {
  from: number;
  until: number;
  tries: number;
  wear: number;
  /** Who has it on the hook right now. */
  held: Seat | null;
  winner: Seat | null;
  gone: boolean;
}

export type Line =
  | { phase: "idle"; since: number }
  | { phase: "wait"; at: number; x: number; z: number; bait: BaitId; zone: Zone; school: number | null; lord: boolean; bites: Bite[] }
  | { phase: "fight"; at: number; x: number; z: number; species: SpeciesId; mm: number; perfect: boolean; lord: boolean; wear: number };

export interface Catch {
  species: SpeciesId;
  mm: number;
  t: number;
}
export type LogKind = "land" | "snap" | "slip" | "early" | "blank" | "flash" | "lordBack" | "lordGone";
export interface LogEntry {
  id: number;
  kind: LogKind;
  seat: Seat;
  t: number;
  species?: SpeciesId;
  mm?: number;
  target?: Seat;
  /** The catch went into the net / pushed a smaller one out. */
  kept?: boolean;
}

export interface FishingState {
  seed: number;
  playerCount: number;
  options: GameOptions;
  phase: "night" | "ended";
  /** Actions applied so far — tells an older copy from a newer one. */
  seq: number;
  length: number;
  lilies: Pt[];
  schools: School[];
  lord: Lord;
  lines: Line[];
  /** Casts made per seat: names a line. */
  casts: number[];
  caught: Catch[][];
  flashes: number[];
  flashedAt: (number | null)[];
  log: LogEntry[];
  nextLog: number;
  statTally?: StatTally;
}

export type EngineAction =
  | { type: "cast"; seat: Seat; cast: number; t: number; x: number; z: number; bait: BaitId }
  | { type: "strike"; seat: Seat; cast: number; t: number; ms: number }
  | { type: "fight"; seat: Seat; cast: number; t: number; outcome: Outcome; tired: number }
  | { type: "flash"; seat: Seat; target: Seat; t: number }
  | { type: "end"; t: number };

export function sanitizeOptions(o: Partial<GameOptions> | undefined): GameOptions {
  return { minutes: MINUTE_CHOICES.find((m) => m === o?.minutes) ?? DEFAULT_OPTIONS.minutes, flash: o?.flash !== false };
}
export const isSolo = (s: Pick<FishingState, "playerCount">) => s.playerCount === 1;
export const isDawn = (s: Pick<FishingState, "length">, t: number) => t >= s.length * DAWN_AT;

const r2 = (v: number) => Math.round(v * 100) / 100 + 0;
function spotIn(rng: () => number, rMin: number, rMax: number): Pt {
  // rejection keeps it to + − × ÷, the same on every device
  for (;;) {
    const x = (rng() * 2 - 1) * rMax;
    const z = (rng() * 2 - 1) * rMax;
    const l = x * x + z * z;
    if (l <= rMax * rMax && l >= rMin * rMin) return { x: r2(x), z: r2(z) };
  }
}

function makeSchools(rng: () => number, players: number, length: number): School[] {
  const lanes = players >= 5 ? 3 : players >= 3 ? 2 : 1;
  const out: School[] = [];
  for (let lane = 0; lane < lanes; lane++) {
    let t = 6000 + lane * 9000 + Math.round(rng() * 6000);
    while (t < length - 15_000) {
      const stay = 30_000 + Math.round(rng() * 16_000);
      let p = spotIn(rng, 1.5, 9.5);
      for (let i = 0; i < 12 && out.some((o) => o.until > t && dist(o, p) < SCHOOL_R * 2.4); i++) p = spotIn(rng, 1.5, 9.5);
      out.push({ id: 0, ...p, from: t, until: t + stay, stock: players === 1 ? 2 : 2 + (rng() < 0.4 ? 1 : 0) });
      t += stay + 5000 + Math.round(rng() * 9000);
    }
  }
  out.sort((a, b) => a.from - b.from || a.x - b.x);
  return out.map((s, i) => ({ ...s, id: i }));
}

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = {}): FishingState {
  const opts = sanitizeOptions(options);
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(playerCount)));
  const rng = seededRng(seed);
  const length = opts.minutes * 60_000;
  const lilies: Pt[] = [];
  while (lilies.length < 3) {
    const p = spotIn(rng, 7, 10.2);
    if (lilies.every((o) => dist(o, p) > 7)) lilies.push(p);
  }
  const from = Math.round(length * (0.48 + rng() * 0.2));
  return {
    seed,
    playerCount: n,
    options: opts,
    phase: "night",
    seq: 0,
    length,
    lilies,
    schools: makeSchools(rng, n, length),
    lord: { ...spotIn(rng, 0, 7), from, until: from + LORD_STAY_MS, tries: 0, wear: 0, held: null, winner: null, gone: false },
    lines: Array.from({ length: n }, () => ({ phase: "idle" as const, since: 0 })),
    casts: Array.from({ length: n }, () => 0),
    caught: Array.from({ length: n }, () => []),
    flashes: Array.from({ length: n }, () => (opts.flash && n > 1 ? 1 : 0)),
    flashedAt: Array.from({ length: n }, () => null),
    log: [],
    nextLog: 1,
    statTally: {},
  };
}

export function zoneAt(s: Pick<FishingState, "lilies">, p: Pt): Zone {
  if (s.lilies.some((l) => dist(l, p) <= LILY_R)) return "lily";
  return p.x * p.x + p.z * p.z <= DEEP_R * DEEP_R ? "deep" : "open";
}
export const schoolsAt = (s: Pick<FishingState, "schools">, t: number) => s.schools.filter((o) => o.stock > 0 && t >= o.from && t < o.until);
export const schoolUnder = (s: Pick<FishingState, "schools">, p: Pt, t: number) => schoolsAt(s, t).find((o) => dist(o, p) <= SCHOOL_R) ?? null;
export const lordOut = (s: Pick<FishingState, "lord">, t: number) => !s.lord.gone && s.lord.held === null && t >= s.lord.from && t < s.lord.until;

/** The best three, by points; the rest went back into the water. */
export function netOf(list: readonly Catch[]): Catch[] {
  return list
    .filter((c) => c.mm > 0)
    .sort((a, b) => pointsOf(b.species, b.mm) - pointsOf(a.species, a.mm) || a.t - b.t)
    .slice(0, NET_SIZE);
}
/** Points in tenths. */
export const totalOf = (s: Pick<FishingState, "caught">, seat: Seat) => netOf(s.caught[seat]).reduce((a, c) => a + pointsOf(c.species, c.mm), 0);
export const biggestOf = (s: Pick<FishingState, "caught">, seat: Seat) => s.caught[seat].reduce((a, c) => Math.max(a, pointsOf(c.species, c.mm)), 0);

export const lineSeed = (s: Pick<FishingState, "seed">, seat: Seat, cast: number, salt = 0) => (s.seed ^ Math.imul(seat + 1, 73856093) ^ Math.imul(cast + 1, 19349663) ^ Math.imul(salt, 83492791)) | 0;

const with1 = <T,>(list: T[], i: number, v: T) => list.map((o, k) => (k === i ? v : o));
function log(s: FishingState, e: Omit<LogEntry, "id">): FishingState {
  return { ...s, log: [...s.log, { ...e, id: s.nextLog }].slice(-14), nextLog: s.nextLog + 1 };
}
const tally = (s: FishingState, seat: Seat, key: string, by = 1): FishingState => ({ ...s, statTally: tallyAdd(s.statTally, seat, key, by) });

/** Roll a waiting line again from `t` on: the fish that was coming has gone. */
function reroll(s: FishingState, seat: Seat, t: number, change: Partial<Pick<PlanContext, "school" | "lord">>, delay: number, salt: number): FishingState {
  const l = s.lines[seat];
  if (l.phase !== "wait") return s;
  const school = change.school ?? l.school !== null;
  const lord = change.lord ?? l.lord;
  const bites = planBites(lineSeed(s, seat, s.casts[seat], salt), { zone: l.zone, bait: l.bait, school, lord, dawn: isDawn(s, t), after: Math.max(0, t - l.at) + delay });
  return { ...s, lines: with1(s.lines, seat, { ...l, school: school ? l.school : null, lord, bites }) };
}
/** Is this line's fish still far enough off to change its mind? */
const undecided = (l: Line, t: number) => l.phase === "wait" && t - l.at < l.bites[l.bites.length - 1].at - l.bites[l.bites.length - 1].lead - 300;

function strike(s0: FishingState, a: Extract<EngineAction, { type: "strike" }>): FishingState {
  let s = s0;
  const l = s.lines[a.seat];
  if (l.phase !== "wait") return s;
  const call = judgeStrike(l.bites, a.ms);
  if (call.kind !== "hook") {
    // pulling in a bare hook, or before anything touched it, costs only the time
    const bare = a.ms > bitesOver(l.bites);
    s = { ...s, lines: with1<Line>(s.lines, a.seat, { phase: "idle", since: a.t }) };
    if (call.kind === "early") s = tally(s, a.seat, "early");
    return bare ? s : log(s, { kind: call.kind, seat: a.seat, t: a.t, species: call.bite?.species });
  }
  let { species, mm } = call.bite;
  let lord = species === "lord";
  let wear = 0;
  if (lord) {
    if (s.lord.gone || s.lord.held !== null) {
      // somebody was a moment quicker — a good carp takes the bait instead
      lord = false;
      species = "carp";
      mm = rollFish("carp", 0.8, 1);
    } else {
      wear = s.lord.wear;
      s = { ...s, lord: { ...s.lord, held: a.seat, tries: s.lord.tries + 1 } };
      s = tally(s, a.seat, "lordHooks");
      for (let i = 0; i < s.playerCount; i++) {
        const o = s.lines[i];
        if (i !== a.seat && o.phase === "wait" && o.lord) s = reroll(s, i, a.t, { lord: false }, 2500, 11 + s.lord.tries);
      }
    }
  } else if (l.school !== null && species !== "minnow") {
    const id = l.school;
    const left = (s.schools[id]?.stock ?? 1) - 1;
    s = { ...s, schools: s.schools.map((o) => (o.id === id ? { ...o, stock: Math.max(0, left) } : o)) };
    // the school is fished out: everybody else over it is waiting in plain water now
    if (left <= 0) for (let i = 0; i < s.playerCount; i++) if (i !== a.seat && undecided(s.lines[i], a.t) && (s.lines[i] as Extract<Line, { phase: "wait" }>).school === id) s = reroll(s, i, a.t, { school: false }, 0, 23);
  }
  s = tally(s, a.seat, "hooks");
  if (call.perfect) s = tally(s, a.seat, "perfects");
  return { ...s, lines: with1<Line>(s.lines, a.seat, { phase: "fight", at: a.t, x: l.x, z: l.z, species, mm, perfect: call.perfect, lord, wear }) };
}

function endFight(s0: FishingState, a: Extract<EngineAction, { type: "fight" }>): FishingState {
  const l = s0.lines[a.seat];
  if (l.phase !== "fight") return s0;
  if (a.outcome === "land" && a.t - l.at < MIN_FIGHT_MS) return s0;
  let s: FishingState = { ...s0, lines: with1<Line>(s0.lines, a.seat, { phase: "idle", since: a.t }) };
  if (a.outcome === "land") {
    const before = netOf(s.caught[a.seat]);
    const got: Catch = { species: l.species, mm: l.mm, t: a.t };
    s = { ...s, caught: with1(s.caught, a.seat, [...s.caught[a.seat], got]) };
    const kept = netOf(s.caught[a.seat]).some((c) => c.t === a.t && c.mm === l.mm) || before.length < NET_SIZE;
    s = tally(s, a.seat, l.species === "boot" ? "boots" : "fish");
    if (l.species === "crucian" && l.mm >= WOLCHEOK_MM) s = tally(s, a.seat, "wolcheok");
    if (l.mm > 0) s = { ...s, statTally: tallyMax(s.statTally, a.seat, "maxMm", l.mm) };
    if (l.lord) {
      s = tally({ ...s, lord: { ...s.lord, held: null, gone: true, winner: a.seat } }, a.seat, "lords");
    }
    return log(s, { kind: "land", seat: a.seat, t: a.t, species: l.species, mm: l.mm, kept: kept && l.mm > 0 });
  }
  s = tally(s, a.seat, a.outcome === "snap" ? "snaps" : "slips");
  s = log(s, { kind: a.outcome, seat: a.seat, t: a.t, species: l.species, mm: l.mm });
  if (l.lord) {
    const gone = s.lord.tries >= LORD_TRIES || a.t >= s.length;
    const at = spotIn(seededRng(lineSeed(s, a.seat, s.casts[a.seat], 31)), 0, 8);
    // it got away tired: the next one has an easier time
    const tired = Math.max(0, Math.min(1, a.tired));
    s = { ...s, lord: { ...s.lord, ...at, held: null, gone, from: a.t + LORD_BACK_MS, until: a.t + LORD_BACK_MS + LORD_BACK_STAY_MS, wear: r2(Math.min(0.6, s.lord.wear + tired * 0.45)) } };
    s = log(s, { kind: gone ? "lordGone" : "lordBack", seat: a.seat, t: a.t });
  }
  return s;
}

/** Can this float be startled right now? */
export function canFlash(s: FishingState, seat: Seat, target: Seat, t: number): boolean {
  if (s.phase !== "night" || t < 0 || t >= s.length || seat === target || !(target >= 0 && target < s.playerCount)) return false;
  if (!(s.flashes[seat] > 0)) return false;
  const hit = s.flashedAt[target];
  if (hit !== null && t - hit < FLASH_REST_MS) return false;
  const l = s.lines[target];
  return l.phase === "wait" && t - l.at < bitesOver(l.bites);
}

function reduce(s: FishingState, a: EngineAction): FishingState {
  switch (a.type) {
    case "cast": {
      if (a.t < 0 || a.t >= s.length || s.lines[a.seat].phase !== "idle" || a.cast !== s.casts[a.seat] + 1) return s;
      if (!Number.isFinite(a.x) || !Number.isFinite(a.z) || !BAIT_IDS.includes(a.bait)) return s;
      const c = clampToLake({ x: a.x, z: a.z });
      const p = { x: r2(c.x), z: r2(c.z) };
      const lord = lordOut(s, a.t) && dist(s.lord, p) <= LORD_R;
      const school = lord ? null : schoolUnder(s, p, a.t);
      const zone = zoneAt(s, p);
      const bites = planBites(lineSeed(s, a.seat, a.cast), { zone, bait: a.bait, school: !!school, lord, dawn: isDawn(s, a.t) });
      const next: FishingState = { ...s, casts: with1(s.casts, a.seat, a.cast), lines: with1<Line>(s.lines, a.seat, { phase: "wait", at: a.t, ...p, bait: a.bait, zone, school: school?.id ?? null, lord, bites }) };
      return tally(next, a.seat, "casts");
    }
    case "strike":
      return a.cast !== s.casts[a.seat] || !Number.isFinite(a.ms) || a.t >= s.length ? s : strike(s, a);
    case "fight":
      return a.cast !== s.casts[a.seat] || !["land", "snap", "slip"].includes(a.outcome) ? s : endFight(s, a);
    case "flash": {
      if (!canFlash(s, a.seat, a.target, a.t)) return s;
      let n: FishingState = { ...s, flashes: with1(s.flashes, a.seat, s.flashes[a.seat] - 1), flashedAt: with1<number | null>(s.flashedAt, a.target, a.t) };
      n = reroll(n, a.target, a.t, {}, FLASH_DELAY_MS, 47 + a.seat);
      return log(tally(n, a.seat, "flashes"), { kind: "flash", seat: a.seat, target: a.target, t: a.t });
    }
    case "end":
      if (a.t < s.length || (a.t < s.length + LAST_FISH_MS && s.lines.some((l) => l.phase === "fight"))) return s;
      return { ...s, phase: "ended" };
    default:
      return s;
  }
}

export function applyAction(s: FishingState, a: EngineAction): FishingState {
  if (s.phase === "ended" || !a || !Number.isFinite(a.t)) return s;
  if (a.type !== "end" && !(Number.isInteger(a.seat) && a.seat >= 0 && a.seat < s.playerCount)) return s;
  const next = reduce(s, a);
  return next === s ? s : { ...next, seq: s.seq + 1 };
}

export interface Ranked {
  seat: Seat;
  rank: number;
  total: number;
  biggest: number;
}
export function computeRankings(s: FishingState): Ranked[] {
  const rows = Array.from({ length: s.playerCount }, (_, seat) => ({ seat, total: totalOf(s, seat), biggest: biggestOf(s, seat), n: s.caught[seat].filter((c) => c.mm > 0).length }));
  rows.sort((a, b) => b.total - a.total || b.biggest - a.biggest || b.n - a.n || a.seat - b.seat);
  let rank = 0;
  return rows.map((r, i) => {
    const p = rows[i - 1];
    if (!p || p.total !== r.total || p.biggest !== r.biggest || p.n !== r.n) rank = i + 1;
    return { seat: r.seat, rank, total: r.total, biggest: r.biggest };
  });
}

/** 21:00 at the first cast, 05:00 at the last — the clock on screen. */
export function nightClock(s: Pick<FishingState, "length">, t: number): string {
  const min = 21 * 60 + Math.floor((Math.max(0, Math.min(1, t / s.length)) * 8 * 60) / 10) * 10;
  const h = Math.floor(min / 60) % 24;
  return `${h >= 21 ? "밤" : "새벽"} ${h > 12 ? h - 12 : h === 0 ? 12 : h}:${String(min % 60).padStart(2, "0")}`;
}
export { BAITS, LAKE_R };
