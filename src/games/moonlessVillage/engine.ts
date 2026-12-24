import { tallyAdd, type StatTally } from "@/games/shared/statTally";
import { ALL_ROLES, COMPOSITION, DEMONS, MINIONS, ROLES, TROUBLED, VILLAGERS, isRole, teamOf, type RoleId, type Team } from "./roles";

/**
 * 그믐 마을 (Moonless Village) — original storyteller-led hidden-role
 * deduction game for 5-12 players (+ an optional human storyteller seat).
 * Rules: boardGameRule/그믐마을/그믐마을.md (source of truth).
 *
 * Good (마을 사람 + 곤란한 사람) wins when the demon dies; evil (앞잡이 +
 * 악령) wins when only two players are left alive. Nights are simultaneous:
 * everyone with a night ability chooses at once, then the night resolves in
 * a fixed order (poison → master → protection → spy → kills → information).
 * The storyteller (automatic, or the host) decides the information impaired
 * players get. Days: free talk + testimony → nominations → defence → votes
 * (dead players keep one ghost vote) → execution.
 *
 * Pure + deterministic for lockstep and the secure server: all randomness
 * comes from `state.rng`. `villageView` hides everything a seat may not know.
 */

export type Seat = number;
export type { RoleId, Team } from "./roles";

export const MIN_PLAYERS = 5;
export const MAX_PLAYERS = 12;
/** players + the storyteller seat */
export const MAX_SEATS = MAX_PLAYERS + 1;
export const MAX_CHAT_LEN = 100;
export const MAX_WHISPERS_PER_DAY = 6;
const FEED_CAP = 400;
const CLAIM_CAP = 240;
/** auto storyteller: chance an impaired player's information is false */
export const FALSE_INFO_CHANCE = 0.85;
/** auto storyteller: chance a drifter/fox registers as the other team */
export const MISREAD_CHANCE = 0.5;
export const MAX_EXTEND_MS = 180_000;

export type Pace = "short" | "normal" | "long";
export const PACES: readonly Pace[] = ["short", "normal", "long"];
export const PACE_LABEL: Record<Pace, string> = { short: "짧게", normal: "보통", long: "길게" };
/** first day's free talk; later days get 80% */
export const DAY_SECONDS: Record<Pace, number> = { short: 90, normal: 150, long: 240 };

export interface GameOptions {
  /** "host": seat `stSeat` is the storyteller and plays no role */
  storyteller: "auto" | "host";
  stSeat: number;
  pace: Pace;
  demon: "random" | "eoduksini" | "geuseundae";
  /** executed players: role stays secret, or their team is announced (beginner mode) */
  reveal: "hidden" | "team";
}
export const DEFAULT_OPTIONS: GameOptions = { storyteller: "auto", stSeat: -1, pace: "normal", demon: "random", reveal: "hidden" };

export type Phase = "night" | "stNight" | "dawn" | "day" | "nominate" | "defense" | "vote" | "execution" | "ended";

/** A piece of information, as a checkable claim about seats. */
export type StmtKind =
  /** `value` = how many of `seats` are evil */
  | "count"
  /** `value` 1/0 = the demon is / is not among `seats` */
  | "demon"
  /** one of the two `seats` is a minion */
  | "minion"
  /** `seats[0]` is good */
  | "good"
  /** `value` 1/0 = `seats[0]` is / is not evil */
  | "evil"
  /** `value` 1/0 = the two `seats` are / are not on the same team */
  | "same"
  /** `seats[0]` is `role` */
  | "role"
  /** 포졸: protected `seats[0]` (no check) */
  | "protect"
  /** 머슴: master `seats[0]` (no check) */
  | "master";

export interface Statement {
  kind: StmtKind;
  /** night (or day, for 까치/고수) it is about */
  night: number;
  seats: Seat[];
  value: number;
  role?: RoleId;
  /** display only: 담장지기's chosen player (seats = their neighbours) */
  about?: Seat;
}

export type Verdict = "true" | "misread" | "false";

export interface Note {
  seat: Seat;
  /** role the information came from (the believed role for a sleepwalker) */
  src: RoleId;
  when: "night" | "day";
  stmt: Statement;
  /** null in a player's view — only the storyteller and the end screen know */
  verdict: Verdict | null;
}

/** A storyteller decision: candidate answers for one note, `pick` chosen. */
export interface Draft {
  seat: Seat;
  src: RoleId;
  options: { stmt: Statement; verdict: Verdict }[];
  pick: number;
  /** the auto storyteller would give false information (impaired) */
  impaired: boolean;
}

export interface Player {
  /** true role; null for the storyteller seat and, in views, for unknown seats */
  role: RoleId | null;
  /** what the player sees as their own role (sleepwalker: a villager role) */
  believed: RoleId | null;
  alive: boolean;
  /** dead and still holds the ghost vote */
  ghost: boolean;
  usedHunt: boolean;
  usedDrum: boolean;
  /** 머슴's current master (hidden) */
  master: Seat;
  /** 염장이's already checked dead seats (hidden) */
  mortSeen: Seat[];
}

export interface Claim {
  id: number;
  seat: Seat;
  day: number;
  role: RoleId | null;
  stmts: Statement[];
}

export type FeedKind = "chat" | "system" | "claim" | "whisper" | "st" | "defense" | "accuse" | "death";
export interface FeedItem {
  id: number;
  day: number;
  kind: FeedKind;
  seat: Seat;
  to: Seat;
  text: string;
  claimId?: number;
}

export interface Death {
  seat: Seat;
  day: number;
  cause: "night" | "execute" | "hunter" | "backfire";
  /** reveal "team" option: announced team */
  team?: Team;
}

export interface Nomination {
  day: number;
  by: Seat;
  target: Seat;
  yes: Seat[];
  /** yes votes that did not count (머슴 without the master) — public: only the count */
  count: number;
  need: number;
  result: "block" | "tie" | "fail";
}

export interface AbilityEvent {
  day: number;
  seat: Seat;
  kind: "hunt" | "drum";
  targets: Seat[];
  /** hunt: kill / backfire / none · drum: count / none */
  outcome: "kill" | "backfire" | "none" | "count";
  value: number;
}

export interface GameState {
  seed: number;
  /** seat this copy was filtered for (villageView), -1 = full state */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  /** -1 = automatic storyteller */
  stSeat: Seat;
  phase: Phase;
  /** bumps on every phase change; actions that need a phase carry it */
  step: number;
  /** bumps on every accepted action (sound/animation diffs) */
  rev: number;
  rng: number;
  night: number;
  day: number;
  demonType: RoleId;
  players: Player[];
  /** roles evil may bluff (not in play); [] in a good view */
  bluffs: RoleId[];
  /** seat poisoned tonight + tomorrow, -1 (hidden) */
  poisoned: Seat;
  /** night choices, per seat (hidden except own) */
  choices: (Seat[] | null)[];
  /** seats that must choose tonight (hidden except own) */
  needs: number[];
  /** demon kills tonight (hidden from good) */
  killCount: number;
  /** extra kills earned today (겁쟁이/선동꾼) — hidden */
  bonusKills: number;
  noExecution: boolean;
  pendingDeaths: Seat[];
  drafts: Draft[];
  notes: Note[];
  /** 까치 owed a day pick (hidden except to that seat) */
  magpieOwed: Seat;
  magpieImpaired: boolean;
  deaths: Death[];
  nominations: Nomination[];
  current: { by: Seat; target: Seat; votes: Record<number, boolean>; defended: boolean } | null;
  block: Seat;
  topVotes: number;
  nomsUsed: number[];
  nominatedToday: Seat[];
  ready: boolean[];
  passed: boolean[];
  whispers: number[];
  executedToday: Seat;
  /** last execution, for the execution phase banner */
  lastExecution: { seat: Seat; day: number; count: number } | null;
  abilities: AbilityEvent[];
  claims: Claim[];
  feed: FeedItem[];
  feedSeq: number;
  extendMs: number;
  /** demon replaced by the fox (hidden until the end) */
  succession: { seat: Seat; day: number } | null;
  idleStreak: number[];
  tally: StatTally;
  winner: Team | null;
  endReason: "demonDead" | "twoLeft" | "chief" | null;
}

export type EngineAction =
  | { type: "NIGHT"; seat: Seat; step: number; targets: Seat[] }
  | { type: "READY"; seat: Seat; step: number }
  | { type: "CLAIM"; seat: Seat; role: RoleId | null; stmts: Statement[]; text?: string; ready?: boolean }
  | { type: "CHAT"; seat: Seat; text: string }
  | { type: "WHISPER"; seat: Seat; to: Seat; text: string }
  | { type: "NOMINATE"; seat: Seat; step: number; target: Seat; text?: string }
  | { type: "PASS"; seat: Seat; step: number }
  | { type: "DEFEND"; seat: Seat; step: number; text?: string }
  | { type: "VOTE"; seat: Seat; step: number; yes: boolean }
  | { type: "HUNT"; seat: Seat; target: Seat }
  | { type: "DRUM"; seat: Seat; targets: Seat[] }
  | { type: "MAGPIE"; seat: Seat; target: Seat }
  | { type: "ST_SAY"; seat: Seat; text: string }
  | { type: "ST_PICK"; seat: Seat; step: number; draft: number; pick: number }
  | { type: "ST_BLUFFS"; seat: Seat; step: number; roles: RoleId[] }
  | { type: "ST_CONFIRM"; seat: Seat; step: number }
  | { type: "ST_NEXT"; seat: Seat; step: number }
  | { type: "ST_EXTEND"; seat: Seat; step: number }
  | { type: "TIMEOUT"; step: number };

// ───────────────────────── rng ─────────────────────────

function nextRandom(s: GameState): number {
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), 1 | t);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const v = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}
const pick = <T>(s: GameState, arr: readonly T[]): T => arr[Math.floor(nextRandom(s) * arr.length)];
function shuffled<T>(s: GameState, arr: readonly T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(s) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function clone(s: GameState): GameState {
  return {
    ...s,
    options: { ...s.options },
    players: s.players.map((p) => ({ ...p, mortSeen: [...p.mortSeen] })),
    bluffs: [...s.bluffs],
    choices: s.choices.map((c) => (c ? [...c] : null)),
    needs: [...s.needs],
    pendingDeaths: [...s.pendingDeaths],
    drafts: s.drafts.map((d) => ({ ...d, options: [...d.options] })),
    notes: [...s.notes],
    deaths: [...s.deaths],
    nominations: [...s.nominations],
    current: s.current ? { ...s.current, votes: { ...s.current.votes } } : null,
    nomsUsed: [...s.nomsUsed],
    nominatedToday: [...s.nominatedToday],
    ready: [...s.ready],
    passed: [...s.passed],
    whispers: [...s.whispers],
    abilities: [...s.abilities],
    claims: [...s.claims],
    feed: [...s.feed],
    idleStreak: [...s.idleStreak],
  };
}

// ───────────────────────── seat helpers ─────────────────────────

/** Player seats (storyteller excluded) in table order. */
export function playerSeats(s: Pick<GameState, "seatCount" | "stSeat">): Seat[] {
  const out: Seat[] = [];
  for (let i = 0; i < s.seatCount; i++) if (i !== s.stSeat) out.push(i);
  return out;
}
export const isPlayer = (s: Pick<GameState, "seatCount" | "stSeat">, seat: number) => Number.isInteger(seat) && seat >= 0 && seat < s.seatCount && seat !== s.stSeat;
export const aliveSeats = (s: GameState): Seat[] => playerSeats(s).filter((i) => s.players[i].alive);
export const aliveCount = (s: GameState) => aliveSeats(s).length;
export const voteNeed = (s: GameState) => Math.ceil(aliveCount(s) / 2);

/** Alive neighbours of `seat` (left = previous in table order, right = next), skipping dead players. */
export function aliveNeighbours(s: Pick<GameState, "seatCount" | "stSeat" | "players">, seat: Seat, alive?: (i: Seat) => boolean): Seat[] {
  const order = playerSeats(s);
  const isAlive = alive ?? ((i: Seat) => s.players[i].alive);
  const at = order.indexOf(seat);
  if (at < 0) return [];
  const out: Seat[] = [];
  for (let k = 1; k < order.length; k++) {
    const p = order[(at - k + order.length) % order.length];
    if (p !== seat && isAlive(p)) {
      out.push(p);
      break;
    }
  }
  for (let k = 1; k < order.length; k++) {
    const p = order[(at + k) % order.length];
    if (p !== seat && isAlive(p)) {
      if (!out.includes(p)) out.push(p);
      break;
    }
  }
  return out;
}

/** 훈장: the next floor((n-1)/2) players clockwise from `seat`. */
export function teacherHalf(s: Pick<GameState, "seatCount" | "stSeat">, seat: Seat): Seat[] {
  const order = playerSeats(s);
  const at = order.indexOf(seat);
  const len = Math.floor((order.length - 1) / 2);
  return Array.from({ length: len }, (_, k) => order[(at + 1 + k) % order.length]);
}

const trueRole = (s: GameState, seat: Seat): RoleId | null => s.players[seat]?.role ?? null;
/** Role whose night/day ability the seat uses (a sleepwalker acts as the role it believes). */
export const actingRole = (s: GameState, seat: Seat): RoleId | null => {
  const p = s.players[seat];
  if (!p?.role) return null;
  return p.role === "sleepwalker" ? p.believed : p.role;
};
export const isEvil = (s: GameState, seat: Seat) => {
  const r = trueRole(s, seat);
  return r ? teamOf(r) === "evil" : false;
};
export const impaired = (s: GameState, seat: Seat) => s.poisoned === seat || trueRole(s, seat) === "sleepwalker";
/** Seats holding a demon role (after the fox takes over there are two: the dead one and the new one). */
function demonSeats(s: GameState): Seat[] {
  return playerSeats(s).filter((i) => {
    const r = trueRole(s, i);
    return r !== null && ROLES[r].kind === "demon";
  });
}
/** The current demon: the living one if any, else the (dead) original. */
export function demonSeat(s: GameState): Seat {
  const all = demonSeats(s);
  return all.find((i) => s.players[i].alive) ?? all[0] ?? -1;
}
const findRole = (s: GameState, role: RoleId): Seat => playerSeats(s).find((i) => s.players[i].role === role) ?? -1;
export const nomLimit = (s: GameState, seat: Seat): number => {
  const p = s.players[seat];
  return p && (["chief", "agitator"] as (RoleId | null)[]).some((r) => r === p.role || r === p.believed) ? 2 : 1;
};

// ───────────────────────── setup ─────────────────────────

export function startGame(seatCountIn: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const opts: GameOptions = {
    storyteller: options.storyteller === "host" ? "host" : "auto",
    stSeat: -1,
    pace: PACES.includes(options.pace as Pace) ? (options.pace as Pace) : DEFAULT_OPTIONS.pace,
    demon: options.demon === "eoduksini" || options.demon === "geuseundae" ? options.demon : "random",
    reveal: options.reveal === "team" ? "team" : "hidden",
  };
  const wanted = Math.floor(seatCountIn) || MIN_PLAYERS;
  let seatCount = Math.max(MIN_PLAYERS, Math.min(MAX_SEATS, wanted));
  let stSeat = -1;
  if (opts.storyteller === "host" && Number.isInteger(options.stSeat) && (options.stSeat as number) >= 0 && (options.stSeat as number) < seatCount && seatCount - 1 >= MIN_PLAYERS) {
    stSeat = options.stSeat as number;
  } else {
    opts.storyteller = "auto";
    seatCount = Math.min(seatCount, MAX_PLAYERS);
  }
  opts.stSeat = stSeat;

  const s: GameState = {
    seed,
    viewer: -1,
    seatCount,
    options: opts,
    stSeat,
    phase: "night",
    step: 0,
    rev: 0,
    rng: seed | 0,
    night: 1,
    day: 0,
    demonType: "eoduksini",
    players: Array.from({ length: seatCount }, () => ({ role: null, believed: null, alive: true, ghost: false, usedHunt: false, usedDrum: false, master: -1, mortSeen: [] })),
    bluffs: [],
    poisoned: -1,
    choices: Array(seatCount).fill(null),
    needs: Array(seatCount).fill(0),
    killCount: 0,
    bonusKills: 0,
    noExecution: false,
    pendingDeaths: [],
    drafts: [],
    notes: [],
    magpieOwed: -1,
    magpieImpaired: false,
    deaths: [],
    nominations: [],
    current: null,
    block: -1,
    topVotes: 0,
    nomsUsed: Array(seatCount).fill(0),
    nominatedToday: [],
    ready: Array(seatCount).fill(false),
    passed: Array(seatCount).fill(false),
    whispers: Array(seatCount).fill(0),
    executedToday: -1,
    lastExecution: null,
    abilities: [],
    claims: [],
    feed: [],
    feedSeq: 0,
    extendMs: 0,
    succession: null,
    idleStreak: Array(seatCount).fill(0),
    tally: {},
    winner: null,
    endReason: null,
  };

  const seats = playerSeats(s);
  const comp = COMPOSITION[seats.length];
  s.demonType = opts.demon === "random" ? pick(s, DEMONS) : opts.demon;
  const roles: RoleId[] = [
    ...shuffled(s, VILLAGERS).slice(0, comp.villager),
    ...shuffled(s, TROUBLED).slice(0, comp.troubled),
    ...shuffled(s, MINIONS).slice(0, comp.minion),
    s.demonType,
  ];
  const dealt = shuffled(s, roles);
  seats.forEach((seat, i) => {
    s.players[seat].role = dealt[i];
    s.players[seat].believed = dealt[i];
  });
  const inPlay = new Set(dealt);
  const sw = findRole(s, "sleepwalker");
  if (sw >= 0) s.players[sw].believed = pick(s, VILLAGERS.filter((r) => !inPlay.has(r)));
  const swBelief = sw >= 0 ? s.players[sw].believed : null;
  s.bluffs = shuffled(s, [...VILLAGERS, ...TROUBLED].filter((r) => r !== "sleepwalker" && !inPlay.has(r) && r !== swBelief)).slice(0, 3);
  addFeed(s, "system", -1, -1, "🌑 그믐밤이 내려앉았습니다. 첫날 밤 — 모두 눈을 감으세요.");
  beginNight(s);
  return s;
}

// ───────────────────────── durations ─────────────────────────

export function stageDurationMs(s: GameState): number {
  const base = (() => {
    switch (s.phase) {
      case "night":
        return s.night === 1 ? 50_000 : 40_000;
      case "stNight":
        return 90_000;
      case "dawn":
        return 8_000;
      case "day":
        return Math.round(DAY_SECONDS[s.options.pace] * (s.day <= 1 ? 1 : 0.8)) * 1000;
      case "nominate":
        return s.nominations.some((n) => n.day === s.day) ? 35_000 : 45_000;
      case "defense":
        return 15_000;
      case "vote":
        return s.options.pace === "short" ? 12_000 : 15_000;
      case "execution":
        return 7_000;
      default:
        return 0;
    }
  })();
  return base === 0 ? 0 : base + s.extendMs;
}

// ───────────────────────── who acts ─────────────────────────

/** Targets `seat` must choose tonight (0 = none). */
export function nightNeed(s: GameState, seat: Seat): number {
  if (!isPlayer(s, seat) || !s.players[seat].alive) return 0;
  const role = actingRole(s, seat);
  if (!role) return 0;
  const def = ROLES[role].night;
  if (!def || !(s.night === 1 ? def.first : def.other)) return 0;
  if (ROLES[role].kind === "demon") {
    if (s.players[seat].role !== role) return 0;
    const victims = playerSeats(s).filter((i) => i !== seat && s.players[i].alive).length;
    return Math.min(s.killCount, victims);
  }
  if (def.dead) return morticianChoices(s, seat).length > 0 ? 1 : 0;
  // targets must exist
  const pool = playerSeats(s).filter((i) => s.players[i].alive && (def.allowSelf || i !== seat));
  return pool.length >= def.targets ? def.targets : 0;
}

export function morticianChoices(s: GameState, seat: Seat): Seat[] {
  const seen = s.players[seat]?.mortSeen ?? [];
  return playerSeats(s).filter((i) => i !== seat && !s.players[i].alive && !seen.includes(i));
}

/** Seats the game is waiting on right now (bots act for these). */
export function pendingSeats(s: GameState): Seat[] {
  switch (s.phase) {
    case "night":
      return playerSeats(s).filter((i) => s.needs[i] > 0 && !s.choices[i]);
    case "stNight":
      return s.stSeat >= 0 ? [s.stSeat] : [];
    case "day": {
      const out = playerSeats(s).filter((i) => !s.ready[i]);
      if (s.magpieOwed >= 0 && !out.includes(s.magpieOwed)) out.unshift(s.magpieOwed);
      return out;
    }
    case "nominate":
      return aliveSeats(s).filter((i) => !s.passed[i] && canNominateSomeone(s, i));
    case "defense":
      return s.current && !s.current.defended ? [s.current.target] : [];
    case "vote":
      return s.current ? playerSeats(s).filter((i) => canVote(s, i) && !(i in s.current!.votes)) : [];
    default:
      return [];
  }
}

export function canVote(s: GameState, seat: Seat): boolean {
  if (!isPlayer(s, seat)) return false;
  const p = s.players[seat];
  return p.alive || p.ghost;
}

export function nominableTargets(s: GameState): Seat[] {
  return aliveSeats(s).filter((i) => !s.nominatedToday.includes(i));
}
export function canNominateSomeone(s: GameState, seat: Seat): boolean {
  return s.players[seat]?.alive && s.nomsUsed[seat] < nomLimit(s, seat) && nominableTargets(s).length > 0;
}

// ───────────────────────── feed ─────────────────────────

function addFeed(s: GameState, kind: FeedKind, seat: Seat, to: Seat, text: string, claimId?: number) {
  s.feedSeq++;
  const item: FeedItem = { id: s.feedSeq, day: s.day, kind, seat, to, text };
  if (claimId !== undefined) item.claimId = claimId;
  s.feed.push(item);
  if (s.feed.length > FEED_CAP) s.feed = s.feed.slice(-FEED_CAP);
}

const NUM = (seat: Seat) => `${seat + 1}번`;

export function cleanText(raw: unknown, max = MAX_CHAT_LEN): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

// ───────────────────────── night ─────────────────────────

function beginNight(s: GameState) {
  s.phase = "night";
  s.step++;
  s.extendMs = 0;
  s.current = null;
  s.choices = Array(s.seatCount).fill(null);
  if (s.night >= 2) {
    const base = 1 + (s.demonType === "geuseundae" && s.noExecution ? 1 : 0) + s.bonusKills;
    s.killCount = Math.min(3, base);
  } else s.killCount = 0;
  s.bonusKills = 0;
  s.needs = Array.from({ length: s.seatCount }, (_, i) => nightNeed(s, i));
  if (s.night > 1) addFeed(s, "system", -1, -1, `🌙 ${s.night}번째 밤 — 마을이 잠듭니다.`);
  if (pendingSeats(s).length === 0) resolveNight(s);
}

function validNightTargets(s: GameState, seat: Seat, targets: Seat[]): boolean {
  const need = s.needs[seat];
  if (need <= 0 || targets.length !== need) return false;
  if (new Set(targets).size !== targets.length) return false;
  const role = actingRole(s, seat)!;
  const def = ROLES[role].night!;
  if (def.dead) return targets.every((t) => morticianChoices(s, seat).includes(t));
  return targets.every((t) => isPlayer(s, t) && s.players[t].alive && (def.allowSelf || t !== seat));
}

function randomNightTargets(s: GameState, seat: Seat): Seat[] {
  const need = s.needs[seat];
  const role = actingRole(s, seat)!;
  const def = ROLES[role].night!;
  let pool: Seat[];
  if (def.dead) pool = morticianChoices(s, seat);
  else if (ROLES[role].kind === "demon") {
    const good = aliveSeats(s).filter((i) => i !== seat && !isEvil(s, i));
    pool = good.length >= need ? good : aliveSeats(s).filter((i) => i !== seat);
  } else pool = aliveSeats(s).filter((i) => def.allowSelf || i !== seat);
  return shuffled(s, pool).slice(0, need);
}

/** Every night choice is in (or the night timed out): resolve in rulebook order (§5). */
function resolveNight(s: GameState) {
  for (const seat of playerSeats(s)) {
    if (s.needs[seat] > 0 && !s.choices[seat]) s.choices[seat] = randomNightTargets(s, seat);
  }
  const n = s.night;
  const choice = (seat: Seat) => s.choices[seat] ?? [];
  s.drafts = [];
  s.pendingDeaths = [];

  // 1. 독초꾼 — the new poison replaces the old one
  const pz = findRole(s, "poisoner");
  s.poisoned = pz >= 0 && s.players[pz].alive && choice(pz).length ? choice(pz)[0] : -1;
  // 2. 머슴 picks a master (a sleepwalker "servant" doesn't exist: troubled roles are never believed)
  const sv = findRole(s, "servant");
  if (sv >= 0 && s.players[sv].alive && choice(sv).length) s.players[sv].master = choice(sv)[0];
  // 3. 포졸
  let protectedSeat = -1;
  const cs = findRole(s, "constable");
  if (cs >= 0 && s.players[cs].alive && !impaired(s, cs) && choice(cs).length) protectedSeat = choice(cs)[0];
  // 4. 밀정 (always true)
  const spy = findRole(s, "spy");
  if (spy >= 0 && s.players[spy].alive && choice(spy).length) {
    const t = choice(spy)[0];
    s.drafts.push({ seat: spy, src: "spy", options: [{ stmt: { kind: "role", night: n, seats: [t], value: 1, role: s.players[t].role! }, verdict: "true" }], pick: 0, impaired: false });
  }
  // 5. 악령's kills
  const dm = demonSeat(s);
  if (dm >= 0 && n >= 2 && s.players[dm].alive) {
    for (const t of choice(dm)) {
      if (!s.players[t]?.alive || s.pendingDeaths.includes(t)) continue;
      if (t === protectedSeat) continue;
      if (s.players[t].role === "totem" && !impaired(s, t)) continue;
      s.pendingDeaths.push(t);
    }
  }
  // 6. information, as of dawn
  const aliveAfter = (i: Seat) => s.players[i].alive && !s.pendingDeaths.includes(i);
  for (const seat of playerSeats(s)) {
    if (!s.players[seat].alive) continue;
    const role = actingRole(s, seat);
    if (!role) continue;
    const t = choice(seat);
    let options: { stmt: Statement; verdict: Verdict }[] | null = null;
    if (role === "lamplighter" && n === 1) options = lampOptions(s, seat);
    else if (role === "teacher" && n === 1) options = countOptions(s, teacherHalf(s, seat), n);
    else if (role === "fencewatcher" && t.length === 1) {
      const nb = aliveNeighbours(s, t[0], aliveAfter);
      options = countOptions(s, nb, n).map((o) => ({ ...o, stmt: { ...o.stmt, about: t[0] } }));
    } else if (role === "shaman" && t.length === 3) options = demonOptions(s, t, n);
    else if (role === "wellkeeper") options = wellOptions(s, seat, n);
    else if (role === "physiognomist" && t.length === 2) options = sameOptions(s, t, n);
    else if (role === "mortician" && t.length === 1) {
      options = roleOptions(s, t[0], n);
      s.players[seat].mortSeen.push(t[0]);
    }
    if (role === "constable" && t.length === 1) {
      // what they did — shown in the notebook as a reminder (always "true": it is their own choice)
      s.notes.push({ seat, src: role, when: "night", stmt: { kind: "protect", night: n, seats: [t[0]], value: 1 }, verdict: "true" });
    }
    if (s.players[seat].role === "servant" && t.length === 1) {
      s.notes.push({ seat, src: "servant", when: "night", stmt: { kind: "master", night: n, seats: [t[0]], value: 1 }, verdict: "true" });
    }
    if (options && options.length > 0) s.drafts.push(autoDraft(s, seat, role, options));
  }
  if (s.stSeat >= 0) {
    s.phase = "stNight";
    s.step++;
    s.extendMs = 0;
    return;
  }
  finalizeNight(s);
}

function autoDraft(s: GameState, seat: Seat, src: RoleId, options: { stmt: Statement; verdict: Verdict }[]): Draft {
  const hurt = impaired(s, seat);
  const truths = options.map((o, i) => (o.verdict === "true" ? i : -1)).filter((i) => i >= 0);
  const misreads = options.map((o, i) => (o.verdict === "misread" ? i : -1)).filter((i) => i >= 0);
  const falses = options.map((o, i) => (o.verdict === "false" ? i : -1)).filter((i) => i >= 0);
  let chosen: number;
  if (hurt && falses.length > 0 && nextRandom(s) < FALSE_INFO_CHANCE) chosen = pick(s, falses);
  else if (misreads.length > 0 && nextRandom(s) < MISREAD_CHANCE) chosen = pick(s, misreads);
  else chosen = truths.length ? pick(s, truths) : 0;
  return { seat, src, options, pick: chosen, impaired: hurt };
}

function finalizeNight(s: GameState) {
  for (const d of s.drafts) {
    const o = d.options[d.pick] ?? d.options[0];
    s.notes.push({ seat: d.seat, src: d.src, when: "night", stmt: o.stmt, verdict: o.verdict });
  }
  s.drafts = [];
  const before = aliveCount(s);
  const died = [...s.pendingDeaths];
  s.pendingDeaths = [];
  s.day = s.night;
  for (const t of died) {
    if (s.players[t].role === "magpie") {
      s.magpieOwed = t;
      s.magpieImpaired = impaired(s, t);
    }
    kill(s, t, "night");
  }
  const dm = demonSeat(s);
  if (dm >= 0) died.forEach(() => (s.tally = tallyAdd(s.tally, dm, "kills")));
  if (died.length === 0) addFeed(s, "system", -1, -1, s.night === 1 ? "☀️ 첫날 아침이 밝았습니다." : "☀️ 아침이 밝았습니다. 지난밤엔 아무도 죽지 않았습니다.");
  else addFeed(s, "death", -1, -1, `☀️ 아침이 밝았습니다. 지난밤 ${died.map(NUM).join(", ")}이(가) 숨진 채 발견되었습니다.`);
  if (checkWin(s, before)) return;
  s.phase = "dawn";
  s.step++;
  s.extendMs = 0;
}

function kill(s: GameState, seat: Seat, cause: Death["cause"]) {
  const p = s.players[seat];
  if (!p.alive) return;
  p.alive = false;
  p.ghost = true;
  const death: Death = { seat, day: s.day, cause };
  if (cause === "execute" && s.options.reveal === "team" && p.role) death.team = teamOf(p.role);
  s.deaths.push(death);
  if (p.role === "poisoner") s.poisoned = -1;
}

/** After one batch of deaths (`before` = alive count before it). True when the game ended. */
function checkWin(s: GameState, before: number): boolean {
  const demons = demonSeats(s);
  if (demons.length > 0 && demons.every((i) => !s.players[i].alive)) {
    const fox = findRole(s, "fox");
    if (fox >= 0 && s.players[fox].alive && before >= 5) {
      s.players[fox].role = s.demonType;
      s.players[fox].believed = s.demonType;
      s.succession = { seat: fox, day: s.day };
    } else {
      finish(s, "good", "demonDead");
      return true;
    }
  }
  if (aliveCount(s) <= 2) {
    finish(s, "evil", "twoLeft");
    return true;
  }
  return false;
}

function finish(s: GameState, winner: Team, reason: NonNullable<GameState["endReason"]>) {
  s.phase = "ended";
  s.step++;
  s.extendMs = 0;
  s.winner = winner;
  s.endReason = reason;
  s.current = null;
  for (const seat of playerSeats(s)) {
    const r = s.players[seat].role;
    if (!r) continue;
    const team = teamOf(r);
    s.tally = tallyAdd(s.tally, seat, team === "good" ? "playedGood" : "playedEvil");
    if (team === winner) {
      s.tally = tallyAdd(s.tally, seat, "won");
      s.tally = tallyAdd(s.tally, seat, team === "good" ? "wonGood" : "wonEvil");
      if (ROLES[r].kind === "demon") s.tally = tallyAdd(s.tally, seat, "wonDemon");
    }
    if (s.players[seat].alive) s.tally = tallyAdd(s.tally, seat, "survived");
  }
  const text =
    reason === "demonDead"
      ? "🌅 악령이 쓰러졌습니다! 그믐밤이 걷히고 마을(선)이 승리했습니다."
      : reason === "chief"
        ? "👑 촌장의 결단으로 마을이 버텨 냈습니다! 마을(선)의 승리."
        : "🌑 살아남은 사람이 둘뿐… 어둠이 마을을 삼켰습니다. 악의 승리.";
  addFeed(s, "system", -1, -1, text);
}

// ── information candidates (rulebook §6) ──

/** Count values reachable by drifter (may read evil) / fox (may read good) misreads. */
function countVerdicts(s: GameState, seats: Seat[]): { truth: number; reachable: Set<number> } {
  let truth = 0;
  let drifters = 0;
  let foxes = 0;
  for (const i of seats) {
    if (isEvil(s, i)) truth++;
    const r = s.players[i].role;
    if (r === "drifter") drifters++;
    if (r === "fox") foxes++;
  }
  const reachable = new Set<number>();
  for (let d = 0; d <= drifters; d++) for (let f = 0; f <= foxes; f++) reachable.add(truth + d - f);
  return { truth, reachable };
}

function countOptions(s: GameState, seats: Seat[], night: number): { stmt: Statement; verdict: Verdict }[] {
  const { truth, reachable } = countVerdicts(s, seats);
  const max = seats.length;
  return Array.from({ length: max + 1 }, (_, v) => ({
    stmt: { kind: "count" as const, night, seats: [...seats], value: v },
    verdict: (v === truth ? "true" : reachable.has(v) ? "misread" : "false") as Verdict,
  }));
}

function demonOptions(s: GameState, seats: Seat[], night: number): { stmt: Statement; verdict: Verdict }[] {
  const dm = demonSeat(s);
  const truth = seats.includes(dm) ? 1 : 0;
  const misread = truth === 0 && seats.some((i) => s.players[i].role === "drifter");
  return [1, 0].map((v) => ({
    stmt: { kind: "demon" as const, night, seats: [...seats], value: v },
    verdict: (v === truth ? "true" : misread ? "misread" : "false") as Verdict,
  }));
}

function sameOptions(s: GameState, seats: Seat[], night: number): { stmt: Statement; verdict: Verdict }[] {
  const [a, b] = seats;
  const truth = isEvil(s, a) === isEvil(s, b) ? 1 : 0;
  const flippable = seats.some((i) => s.players[i].role === "drifter" || s.players[i].role === "fox");
  return [1, 0].map((v) => ({
    stmt: { kind: "same" as const, night, seats: [...seats], value: v },
    verdict: (v === truth ? "true" : flippable ? "misread" : "false") as Verdict,
  }));
}

function evilOptions(s: GameState, target: Seat, night: number): { stmt: Statement; verdict: Verdict }[] {
  const truth = isEvil(s, target) ? 1 : 0;
  const r = s.players[target].role;
  const flippable = r === "drifter" || r === "fox";
  return [1, 0].map((v) => ({
    stmt: { kind: "evil" as const, night, seats: [target], value: v },
    verdict: (v === truth ? "true" : flippable ? "misread" : "false") as Verdict,
  }));
}

function lampOptions(s: GameState, seat: Seat): { stmt: Statement; verdict: Verdict }[] {
  const others = playerSeats(s).filter((i) => i !== seat);
  const minions = others.filter((i) => {
    const r = s.players[i].role;
    return r !== null && ROLES[r].kind === "minion";
  });
  const goods = others.filter((i) => !isEvil(s, i));
  const out: { stmt: Statement; verdict: Verdict }[] = [];
  const pair = (a: Seat, b: Seat) => (nextRandom(s) < 0.5 ? [a, b] : [b, a]);
  const mk = (seats: Seat[], verdict: Verdict) => out.push({ stmt: { kind: "minion", night: 1, seats, value: 1 }, verdict });
  for (const m of shuffled(s, minions).slice(0, 2)) {
    const other = pick(s, others.filter((i) => i !== m));
    mk(pair(m, other), "true");
  }
  const drifter = others.find((i) => s.players[i].role === "drifter");
  if (drifter !== undefined) {
    const other = pick(s, goods.filter((i) => i !== drifter));
    if (other !== undefined) mk(pair(drifter, other), "misread");
  }
  for (let k = 0; k < 2 && goods.length >= 2; k++) {
    const g = shuffled(s, goods);
    mk(pair(g[0], g[1]), g.some((i) => s.players[i].role === "drifter") ? "misread" : "false");
  }
  return out;
}

function wellOptions(s: GameState, seat: Seat, night: number): { stmt: Statement; verdict: Verdict }[] {
  const others = playerSeats(s).filter((i) => i !== seat);
  const goods = shuffled(s, others.filter((i) => !isEvil(s, i)));
  const evils = shuffled(s, others.filter((i) => isEvil(s, i)));
  const out: { stmt: Statement; verdict: Verdict }[] = [];
  // prefer living players the keeper hasn't been told about yet
  const told = new Set(s.notes.filter((n) => n.seat === seat && n.stmt.kind === "good").map((n) => n.stmt.seats[0]));
  const fresh = [...goods.filter((i) => s.players[i].alive && !told.has(i)), ...goods.filter((i) => !s.players[i].alive || told.has(i))];
  for (const g of fresh.slice(0, 3)) out.push({ stmt: { kind: "good", night, seats: [g], value: 1 }, verdict: "true" });
  for (const e of evils.slice(0, 2)) {
    const verdict: Verdict = s.players[e].role === "fox" ? "misread" : "false";
    out.push({ stmt: { kind: "good", night, seats: [e], value: 1 }, verdict });
  }
  return out;
}

function roleOptions(s: GameState, target: Seat, night: number): { stmt: Statement; verdict: Verdict }[] {
  const real = s.players[target].role!;
  const out: { stmt: Statement; verdict: Verdict }[] = [{ stmt: { kind: "role", night, seats: [target], value: 1, role: real }, verdict: "true" }];
  const fakes = shuffled(s, ALL_ROLES.filter((r) => r !== real && r !== "sleepwalker" && ROLES[r].kind !== "demon"));
  for (const r of fakes.slice(0, 3)) out.push({ stmt: { kind: "role", night, seats: [target], value: 1, role: r }, verdict: "false" });
  return out;
}

function registersEvil(s: GameState, seat: Seat): boolean {
  const r = s.players[seat].role;
  if (r === "drifter") return nextRandom(s) < MISREAD_CHANCE;
  if (r === "fox") return nextRandom(s) >= MISREAD_CHANCE;
  return isEvil(s, seat);
}

// ───────────────────────── day ─────────────────────────

function beginDay(s: GameState) {
  s.phase = "day";
  s.step++;
  s.extendMs = 0;
  s.ready = Array(s.seatCount).fill(false);
  s.passed = Array(s.seatCount).fill(false);
  s.nomsUsed = Array(s.seatCount).fill(0);
  s.nominatedToday = [];
  s.whispers = Array(s.seatCount).fill(0);
  s.block = -1;
  s.topVotes = 0;
  s.current = null;
  s.executedToday = -1;
  addFeed(s, "system", -1, -1, `☀️ ${s.day}일째 낮 — 자유롭게 이야기하고 증언을 남기세요. 모두 '토론 마치기'를 누르면 지명 시간입니다.`);
}

function beginNominate(s: GameState, first: boolean) {
  s.phase = "nominate";
  s.step++;
  s.extendMs = 0;
  s.current = null;
  s.passed = Array(s.seatCount).fill(false);
  if (first) addFeed(s, "system", -1, -1, `⚖️ 지명 시간 — 처형할 사람을 지명하세요. 처형대에 오르려면 찬성 ${voteNeed(s)}표 이상이 필요합니다.`);
  if (aliveSeats(s).every((i) => !canNominateSomeone(s, i))) endDay(s);
}

function tallyVote(s: GameState) {
  const cur = s.current!;
  const yes = playerSeats(s).filter((i) => cur.votes[i] === true);
  let count = 0;
  const sv = findRole(s, "servant");
  for (const v of yes) {
    const p = s.players[v];
    if (!p.alive) p.ghost = false;
    if (v === sv && !impaired(s, v) && !(p.master >= 0 && cur.votes[p.master] === true)) continue; // 머슴: the master didn't raise a hand
    count++;
  }
  const need = voteNeed(s);
  let result: Nomination["result"] = "fail";
  if (count >= need) {
    if (count > s.topVotes) {
      s.block = cur.target;
      s.topVotes = count;
      result = "block";
    } else if (count === s.topVotes) {
      s.block = -1;
      result = "tie";
    }
  }
  s.nominations.push({ day: s.day, by: cur.by, target: cur.target, yes, count, need, result });
  const targetEvil = isEvil(s, cur.target);
  for (const v of yes) if (!isEvil(s, v)) s.tally = tallyAdd(s.tally, v, targetEvil ? "goodVotes" : "badVotes");
  const msg =
    result === "block"
      ? `🪓 ${NUM(cur.target)} 찬성 ${count}표 — 처형대에 올랐습니다.`
      : result === "tie"
        ? `⚖️ ${NUM(cur.target)} 찬성 ${count}표 — 동점이라 처형대가 비었습니다.`
        : `🙅 ${NUM(cur.target)} 찬성 ${count}표 (필요 ${need}표${s.topVotes > count && s.block >= 0 ? ` · 처형대 ${s.topVotes}표` : ""}) — 부결.`;
  addFeed(s, "system", -1, -1, msg);
  beginNominate(s, false);
}

function endDay(s: GameState) {
  s.current = null;
  if (s.block >= 0) {
    const seat = s.block;
    const before = aliveCount(s);
    const p = s.players[seat];
    const lastNom = [...s.nominations].reverse().find((n) => n.day === s.day && n.target === seat && n.result === "block");
    s.executedToday = seat;
    s.noExecution = false;
    s.lastExecution = { seat, day: s.day, count: s.topVotes };
    if (p.role === "coward" && !impaired(s, seat)) s.bonusKills++;
    if (lastNom && s.players[lastNom.by].role === "agitator" && s.players[lastNom.by].alive) s.bonusKills++;
    kill(s, seat, "execute");
    const team = s.deaths[s.deaths.length - 1]?.team;
    addFeed(s, "death", -1, -1, `🪓 ${NUM(seat)}이(가) 처형되었습니다.${team ? ` 정체: ${team === "good" ? "선한 사람" : "악한 자"}` : ""}`);
    if (isEvil(s, seat)) for (const g of playerSeats(s)) if (!isEvil(s, g)) s.tally = tallyAdd(s.tally, g, "evilExecuted");
    if (checkWin(s, before)) return;
  } else {
    s.noExecution = true;
    s.lastExecution = null;
    const chief = findRole(s, "chief");
    if (aliveCount(s) === 3 && chief >= 0 && s.players[chief].alive && !impaired(s, chief)) {
      finish(s, "good", "chief");
      return;
    }
    addFeed(s, "system", -1, -1, "🌫 오늘은 아무도 처형되지 않았습니다.");
  }
  s.phase = "execution";
  s.step++;
  s.extendMs = 0;
}

// ───────────────────────── actions ─────────────────────────

const DAYTIME: Phase[] = ["day", "nominate", "defense", "vote"];
const TALK: Phase[] = ["dawn", "day", "nominate", "defense", "vote", "execution", "ended"];

function cleanStmt(s: GameState, raw: Statement): Statement | null {
  if (!raw || typeof raw !== "object") return null;
  const kinds: StmtKind[] = ["count", "demon", "minion", "good", "evil", "same", "role", "protect", "master"];
  if (!kinds.includes(raw.kind)) return null;
  if (!Array.isArray(raw.seats) || raw.seats.length === 0 || raw.seats.length > 6) return null;
  if (!raw.seats.every((x) => isPlayer(s, x))) return null;
  if (new Set(raw.seats).size !== raw.seats.length) return null;
  const night = Number.isInteger(raw.night) ? Math.max(1, Math.min(30, raw.night)) : Math.max(1, s.night);
  const value = Number.isInteger(raw.value) ? Math.max(0, Math.min(6, raw.value)) : 0;
  const need: Partial<Record<StmtKind, number>> = { minion: 2, good: 1, evil: 1, same: 2, role: 1, protect: 1, master: 1, demon: 3 };
  if (need[raw.kind] !== undefined && raw.seats.length !== need[raw.kind]) return null;
  if (raw.kind === "count" && value > raw.seats.length) return null;
  if (raw.kind === "role" && !isRole(raw.role)) return null;
  const out: Statement = { kind: raw.kind, night, seats: [...raw.seats], value };
  if (raw.kind === "role") out.role = raw.role;
  if (raw.about !== undefined && isPlayer(s, raw.about)) out.about = raw.about;
  return out;
}

export function isLegal(s: GameState, a: EngineAction): boolean {
  if (a.type === "TIMEOUT") return a.step === s.step && s.phase !== "ended" && stageDurationMs(s) > 0;
  const seat = a.seat;
  const isSt = s.stSeat >= 0 && seat === s.stSeat;
  if (a.type.startsWith("ST_")) {
    if (!isSt) return false;
    switch (a.type) {
      case "ST_SAY":
        return cleanText(a.text).length > 0;
      case "ST_PICK":
        return s.phase === "stNight" && a.step === s.step && !!s.drafts[a.draft] && a.pick >= 0 && a.pick < s.drafts[a.draft].options.length;
      case "ST_BLUFFS":
        return s.phase === "stNight" && a.step === s.step && s.night === 1 && validBluffs(s, a.roles);
      case "ST_CONFIRM":
        return s.phase === "stNight" && a.step === s.step;
      case "ST_NEXT":
        return a.step === s.step && s.phase !== "ended" && s.phase !== "night" && s.phase !== "stNight";
      case "ST_EXTEND":
        return a.step === s.step && stageDurationMs(s) > 0 && s.extendMs < MAX_EXTEND_MS;
    }
    return false;
  }
  if (!isPlayer(s, seat)) return false;
  const me = s.players[seat];
  switch (a.type) {
    case "NIGHT":
      return s.phase === "night" && a.step === s.step && !s.choices[seat] && Array.isArray(a.targets) && validNightTargets(s, seat, a.targets);
    case "READY":
      return s.phase === "day" && a.step === s.step && !s.ready[seat];
    case "CLAIM":
      return DAYTIME.includes(s.phase) && s.claims.length < CLAIM_CAP && Array.isArray(a.stmts) && a.stmts.length <= 8 && (a.role === null || isRole(a.role));
    case "CHAT":
      return TALK.includes(s.phase) && cleanText(a.text).length > 0;
    case "WHISPER":
      return DAYTIME.includes(s.phase) && isPlayer(s, a.to) && a.to !== seat && s.whispers[seat] < MAX_WHISPERS_PER_DAY && cleanText(a.text).length > 0;
    case "NOMINATE":
      return s.phase === "nominate" && a.step === s.step && me.alive && s.nomsUsed[seat] < nomLimit(s, seat) && nominableTargets(s).includes(a.target);
    case "PASS":
      return s.phase === "nominate" && a.step === s.step && me.alive && !s.passed[seat];
    case "DEFEND":
      return s.phase === "defense" && a.step === s.step && !!s.current && s.current.target === seat && !s.current.defended;
    case "VOTE":
      return s.phase === "vote" && a.step === s.step && !!s.current && canVote(s, seat) && !(seat in s.current.votes) && (a.yes === true || a.yes === false);
    case "HUNT":
      return (s.phase === "day" || s.phase === "nominate") && me.alive && !me.usedHunt && isPlayer(s, a.target) && a.target !== seat && s.players[a.target].alive;
    case "DRUM":
      return (
        (s.phase === "day" || s.phase === "nominate") &&
        me.alive &&
        !me.usedDrum &&
        Array.isArray(a.targets) &&
        a.targets.length === 3 &&
        new Set(a.targets).size === 3 &&
        a.targets.every((t) => isPlayer(s, t))
      );
    case "MAGPIE":
      return (s.phase === "day" || s.phase === "nominate") && s.magpieOwed === seat && isPlayer(s, a.target) && a.target !== seat;
  }
  return false;
}

function validBluffs(s: GameState, roles: RoleId[]): boolean {
  if (!Array.isArray(roles) || roles.length !== 3 || new Set(roles).size !== 3) return false;
  return roles.every((r) => bluffPool(s).includes(r));
}

/** Good roles not in play that evil may bluff (storyteller's choice list). */
export function bluffPool(s: GameState): RoleId[] {
  const inPlay = new Set(playerSeats(s).map((i) => s.players[i].role));
  const sw = findRole(s, "sleepwalker");
  const belief = sw >= 0 ? s.players[sw].believed : null;
  return [...VILLAGERS, ...TROUBLED].filter((r) => r !== "sleepwalker" && !inPlay.has(r) && r !== belief);
}

export function applyAction(state: GameState, a: EngineAction): GameState {
  if (!isLegal(state, a)) return state;
  const s = clone(state);
  s.rev++;
  if (a.type !== "TIMEOUT" && a.type !== "ST_SAY" && isPlayer(s, a.seat)) s.idleStreak[a.seat] = 0;
  switch (a.type) {
    case "TIMEOUT":
      onTimeout(s);
      return s;
    case "ST_SAY":
      addFeed(s, "st", a.seat, -1, cleanText(a.text, 160));
      return s;
    case "ST_PICK":
      s.drafts[a.draft] = { ...s.drafts[a.draft], pick: a.pick };
      return s;
    case "ST_BLUFFS":
      s.bluffs = [...a.roles];
      return s;
    case "ST_CONFIRM":
      finalizeNight(s);
      return s;
    case "ST_NEXT":
      addFeed(s, "st", a.seat, -1, "⏭ 진행자가 다음 단계로 넘겼습니다.");
      onTimeout(s);
      return s;
    case "ST_EXTEND":
      s.extendMs += 30_000;
      addFeed(s, "st", a.seat, -1, "⏳ 진행자가 시간을 30초 늘렸습니다.");
      return s;
    case "NIGHT":
      s.choices[a.seat] = [...a.targets];
      if (pendingSeats(s).length === 0) resolveNight(s);
      return s;
    case "READY":
      s.ready[a.seat] = true;
      afterReady(s);
      return s;
    case "CLAIM": {
      const stmts = a.stmts.map((x) => cleanStmt(s, x)).filter((x): x is Statement => x !== null);
      const text = cleanText(a.text ?? "");
      if (a.role !== null || stmts.length > 0) {
        const id = s.claims.length + 1;
        s.claims.push({ id, seat: a.seat, day: s.day, role: a.role, stmts });
        addFeed(s, "claim", a.seat, -1, text, id);
        s.tally = tallyAdd(s.tally, a.seat, "claims");
      } else if (text) addFeed(s, "chat", a.seat, -1, text);
      if (a.ready && s.phase === "day" && !s.ready[a.seat]) {
        s.ready[a.seat] = true;
        afterReady(s);
      }
      return s;
    }
    case "CHAT":
      addFeed(s, "chat", a.seat, -1, cleanText(a.text));
      return s;
    case "WHISPER":
      s.whispers[a.seat]++;
      addFeed(s, "whisper", a.seat, a.to, cleanText(a.text));
      return s;
    case "NOMINATE": {
      s.nomsUsed[a.seat]++;
      s.nominatedToday.push(a.target);
      s.current = { by: a.seat, target: a.target, votes: {}, defended: false };
      s.tally = tallyAdd(s.tally, a.seat, "nominations");
      addFeed(s, "accuse", a.seat, a.target, cleanText(a.text ?? ""));
      s.phase = "defense";
      s.step++;
      s.extendMs = 0;
      return s;
    }
    case "PASS":
      s.passed[a.seat] = true;
      if (aliveSeats(s).every((i) => s.passed[i] || !canNominateSomeone(s, i))) endDay(s);
      return s;
    case "DEFEND": {
      const text = cleanText(a.text ?? "");
      if (text) addFeed(s, "defense", a.seat, -1, text);
      s.current!.defended = true;
      toVote(s);
      return s;
    }
    case "VOTE":
      s.current!.votes[a.seat] = a.yes;
      if (pendingSeats(s).length === 0) tallyVote(s);
      return s;
    case "HUNT":
      doHunt(s, a.seat, a.target);
      return s;
    case "DRUM":
      doDrum(s, a.seat, a.targets);
      return s;
    case "MAGPIE": {
      const opts = evilOptions(s, a.target, s.day);
      const draft = autoDraftWith(s, a.seat, opts, s.magpieImpaired);
      const o = opts[draft];
      s.notes.push({ seat: a.seat, src: "magpie", when: "day", stmt: o.stmt, verdict: o.verdict });
      s.magpieOwed = -1;
      return s;
    }
  }
  return s;
}

function autoDraftWith(s: GameState, _seat: Seat, options: { stmt: Statement; verdict: Verdict }[], hurt: boolean): number {
  const falses = options.map((o, i) => (o.verdict === "false" ? i : -1)).filter((i) => i >= 0);
  const misreads = options.map((o, i) => (o.verdict === "misread" ? i : -1)).filter((i) => i >= 0);
  const truths = options.map((o, i) => (o.verdict === "true" ? i : -1)).filter((i) => i >= 0);
  if (hurt && falses.length && nextRandom(s) < FALSE_INFO_CHANCE) return pick(s, falses);
  if (misreads.length && nextRandom(s) < MISREAD_CHANCE) return pick(s, misreads);
  return truths.length ? truths[0] : 0;
}

function afterReady(s: GameState) {
  if (s.phase === "day" && aliveSeats(s).every((i) => s.ready[i])) beginNominate(s, true);
}

function toVote(s: GameState) {
  s.phase = "vote";
  s.step++;
  s.extendMs = 0;
  if (pendingSeats(s).length === 0) tallyVote(s);
}

function doHunt(s: GameState, seat: Seat, target: Seat) {
  const me = s.players[seat];
  me.usedHunt = true;
  const real = me.role === "hunter" && !impaired(s, seat);
  let outcome: AbilityEvent["outcome"] = "none";
  const before = aliveCount(s);
  if (real) {
    if (registersEvil(s, target)) {
      outcome = "kill";
      kill(s, target, "hunter");
      s.tally = tallyAdd(s.tally, seat, "hunterHits");
    } else {
      outcome = "backfire";
      kill(s, seat, "backfire");
    }
  }
  s.abilities.push({ day: s.day, seat, kind: "hunt", targets: [target], outcome, value: 0 });
  addFeed(
    s,
    "system",
    seat,
    target,
    outcome === "kill"
      ? `🏹 ${NUM(seat)}의 화살이 ${NUM(target)}을(를) 꿰뚫었습니다! ${NUM(target)}이(가) 쓰러졌습니다.`
      : outcome === "backfire"
        ? `🏹 ${NUM(seat)}이(가) ${NUM(target)}을(를) 쐈지만… 화살이 되돌아와 ${NUM(seat)}이(가) 쓰러졌습니다.`
        : `🏹 ${NUM(seat)}이(가) ${NUM(target)}을(를) 겨눠 쐈지만, 아무 일도 일어나지 않았습니다.`,
  );
  if (outcome !== "none" && checkWin(s, before)) return;
  // a death mid-day can empty the block or finish the day's checks
  if (s.block >= 0 && !s.players[s.block].alive) {
    s.block = -1;
    s.topVotes = 0;
  }
  if (s.phase === "day") afterReady(s);
  else if (s.phase === "nominate" && aliveSeats(s).every((i) => s.passed[i] || !canNominateSomeone(s, i))) endDay(s);
}

function doDrum(s: GameState, seat: Seat, targets: Seat[]) {
  const me = s.players[seat];
  me.usedDrum = true;
  const acting = actingRole(s, seat);
  let outcome: AbilityEvent["outcome"] = "none";
  let value = 0;
  if (acting === "drummer") {
    outcome = "count";
    const opts = countOptions(s, targets, s.day);
    value = opts[autoDraftWith(s, seat, opts, impaired(s, seat))].stmt.value;
    if (me.role === "drummer" && !impaired(s, seat)) {
      // a sober drummer reads drifter/fox per registration
      let n = 0;
      for (const t of targets) if (registersEvil(s, t)) n++;
      value = n;
    }
  }
  s.abilities.push({ day: s.day, seat, kind: "drum", targets: [...targets], outcome, value });
  addFeed(
    s,
    "system",
    seat,
    -1,
    outcome === "count"
      ? `🥁 ${NUM(seat)}의 북소리! 진행자: "${targets.map(NUM).join(", ")} 중 악한 자는 ${value}명입니다."`
      : `🥁 ${NUM(seat)}이(가) ${targets.map(NUM).join(", ")}을(를) 두고 북을 쳤지만, 북이 울리지 않았습니다.`,
  );
}

function onTimeout(s: GameState) {
  switch (s.phase) {
    case "night":
      for (const seat of pendingSeats(s)) s.idleStreak[seat]++;
      resolveNight(s);
      return;
    case "stNight":
      finalizeNight(s);
      return;
    case "dawn":
      beginDay(s);
      return;
    case "day":
      beginNominate(s, true);
      return;
    case "nominate":
      endDay(s);
      return;
    case "defense":
      s.current!.defended = true;
      toVote(s);
      return;
    case "vote":
      for (const seat of pendingSeats(s)) {
        if (s.players[seat].alive) s.idleStreak[seat]++;
        s.current!.votes[seat] = false;
      }
      tallyVote(s);
      return;
    case "execution":
      s.night = s.day + 1;
      beginNight(s);
      return;
  }
}

// ───────────────────────── results ─────────────────────────

export interface Ranking {
  seat: Seat;
  rank: number;
  score: number;
}

export function teamOfSeat(s: GameState, seat: Seat): Team | null {
  const r = s.players[seat]?.role;
  return r ? teamOf(r) : null;
}

/** Winning team rank 1, the other rank 2. The storyteller seat isn't ranked. */
export function computeRankings(s: GameState): Ranking[] {
  return playerSeats(s).map((seat) => ({ seat, rank: teamOfSeat(s, seat) === s.winner ? 1 : 2, score: s.players[seat].alive ? 1 : 0 }));
}

export function winnerSeats(s: GameState): Seat[] {
  return s.winner ? playerSeats(s).filter((seat) => teamOfSeat(s, seat) === s.winner) : [];
}

// ───────────────────────── views ─────────────────────────

/**
 * What `seat` may see. The storyteller seat and a finished game see
 * everything. A player sees: their believed role, their own notes (no
 * verdicts), their own night choice; evil also sees the evil team and the
 * bluffs. Others' roles, poison, kills, drafts, whispers between others and
 * votes still being cast are hidden.
 */
export function villageView(s: GameState, seat: Seat): GameState {
  const me = Number.isInteger(seat) && seat >= 0 && seat < s.seatCount ? seat : -1;
  if (s.phase === "ended" || (me >= 0 && me === s.stSeat)) return { ...s, seed: 0, rng: 0, viewer: me };
  const myRole = me >= 0 ? s.players[me]?.role : null;
  const evil = !!myRole && teamOf(myRole) === "evil";
  const players = s.players.map((p, i): Player => {
    if (i === me) return { ...p, role: p.believed, master: p.master, mortSeen: [...p.mortSeen] };
    const visible = evil && !!p.role && teamOf(p.role) === "evil";
    return { ...p, role: visible ? p.role : null, believed: visible ? p.believed : null, master: -1, mortSeen: [] };
  });
  const cur = s.current ? { ...s.current, votes: s.phase === "vote" ? (me in s.current.votes ? { [me]: s.current.votes[me] } : {}) : { ...s.current.votes } } : null;
  return {
    ...s,
    seed: 0,
    rng: 0,
    viewer: me,
    players,
    bluffs: evil ? s.bluffs : [],
    demonType: evil ? s.demonType : "eoduksini",
    poisoned: -1,
    choices: s.choices.map((c, i) => (i === me ? c : null)),
    needs: s.needs.map((n, i) => (i === me ? n : 0)),
    killCount: evil ? s.killCount : 0,
    bonusKills: 0,
    pendingDeaths: [],
    drafts: [],
    notes: s.notes.filter((n) => n.seat === me).map((n) => ({ ...n, verdict: null })),
    magpieOwed: s.magpieOwed === me ? me : -1,
    magpieImpaired: false,
    current: cur,
    feed: s.feed.map((f) => (f.kind === "whisper" && f.seat !== me && f.to !== me ? { ...f, text: "" } : f)),
    succession: null,
    tally: {},
  };
}
