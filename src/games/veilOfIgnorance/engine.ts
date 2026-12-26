import { seededRng } from "@/lib/rng";
import { CLASSES, COMPOSITION, CREEDS, ERAS, LAWS, LAW_SLOTS, creedOf, lawOf, societyOf, type Society } from "./society";

/**
 * 무지의 장막 (Veil of Ignorance) — original 3-8p voting game built on Rawls's
 * thought experiment. Rules: boardGameRule/무지의장막/무지의장막.md.
 *
 * Everyone first picks a secret creed. Then, generation after generation, the
 * village votes on two law cards *before* anyone knows which class they will be
 * born as. The vote closes, the veil lifts, everyone lives as their class and
 * earns its income. The veil thins every generation: from "no idea" to "you
 * will be exactly this" — so the same people vote again knowing more.
 *
 * Score = incomes + creed points + unspent voice tokens.
 *
 * Pure + deterministic for lockstep and the secure server: randomness comes
 * only from `state.rng`. `veilView` hides the rng, decks, everyone's birth,
 * other people's hints, creeds and running votes.
 *
 * `stage` changes only when the phase does, so two people voting at the same
 * moment never reject each other and the clock isn't restarted by a vote;
 * `seq` counts every accepted action.
 */

export type Seat = number;

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 8;
export const BILLS_PER_GEN = 2;
export const START_VOICES = 2;
export const CREED_MS = 45_000;
export const LIFE_MS = 15_000;
export const GENERATIONS = [4, 5, 6] as const;
export const VOTE_SECONDS = [45, 60, 90] as const;
/** How many times a birth is shuffled; the draw that evens out past luck best is kept ("운명의 저울"). */
export const FATE_DRAWS = 2;

/** 0 = nothing known … 3 = born class known exactly. */
export type VeilLevel = 0 | 1 | 2 | 3;
export const VEIL: Record<VeilLevel, { icon: string; name: string; text: string }> = {
  0: { icon: "🌫️", name: "짙은 장막", text: "내가 누구로 태어날지 전혀 몰라요" },
  1: { icon: "🌁", name: "옅은 장막", text: "셋 중 하나로 태어나요" },
  2: { icon: "🌤️", name: "찢어진 장막", text: "둘 중 하나로 태어나요" },
  3: { icon: "☀️", name: "걷힌 장막", text: "내가 누구로 태어날지 알아요" },
};
export const VEIL_SCHEDULE: Record<number, readonly VeilLevel[]> = {
  4: [0, 1, 2, 3],
  5: [0, 1, 2, 2, 3],
  6: [0, 0, 1, 2, 2, 3],
};

export interface GameOptions {
  generations: (typeof GENERATIONS)[number];
  voteSeconds: (typeof VOTE_SECONDS)[number];
}
export const DEFAULT_OPTIONS: GameOptions = { generations: 5, voteSeconds: 60 };

export type Phase = "creed" | "vote" | "life" | "ended";

/** 1 = for, -1 = against, 0 = abstained */
export type Side = 1 | -1 | 0;

export interface Ballot {
  sides: [Side, Side];
  /** bill index the 📣 voice token doubles, or -1 */
  loud: -1 | 0 | 1;
}

export interface Generation {
  gen: number;
  veil: VeilLevel;
  era: number;
  bills: [number, number];
  ballots: Ballot[];
  tallies: [{ yes: number; no: number }, { yes: number; no: number }];
  passed: [boolean, boolean];
  /** laws in force after the vote, oldest first */
  laws: number[];
  /** laws pushed out of the full book this generation */
  dropped: number[];
  /** what each seat knew when voting (class ids) */
  hints: number[][];
  /** class each seat lived as */
  born: number[];
  incomes: number[];
  society: Society;
  /** seats that lived the lowest class and got +1 voice */
  heard: Seat[];
}

export interface GameState {
  /** 0 in every view */
  seed: number;
  /** seat this copy was filtered for (veilView), -1 = full state */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  /** people per class */
  comp: number[];
  phase: Phase;
  /** changes only with the phase; actions carry it */
  stage: number;
  /** every accepted action */
  seq: number;
  /** 0 in every view */
  rng: number;
  /** secret creed per seat; -1 = not chosen, or hidden in this view (`creedSet` tells which) */
  creeds: number[];
  creedSet: boolean[];
  /** 0-based */
  gen: number;
  veil: VeilLevel;
  era: number;
  bills: [number, number];
  /** laws in force, oldest first */
  laws: number[];
  /** [] in every view */
  lawDeck: number[];
  /** [] in every view */
  eraDeck: number[];
  /** this generation's births; [] in every view */
  born: number[];
  /** classes each seat might be born as; other seats' rows are [] in a view */
  hints: number[][];
  /** this generation's ballots; in a view other seats' sides are hidden */
  ballots: (Ballot | null)[];
  voices: number[];
  /** public: incomes so far */
  wealth: number[];
  /** newest first */
  history: Generation[];
  idleStreak: number[];
}

export type EngineAction =
  | { type: "CREED"; seat: Seat; stage: number; creed: number }
  | { type: "VOTE"; seat: Seat; stage: number; sides: [Side, Side]; loud: -1 | 0 | 1 }
  | { type: "TIMEOUT"; stage: number };

// ───────────────────────── helpers ─────────────────────────

function clone(s: GameState): GameState {
  return {
    ...s,
    creeds: [...s.creeds],
    creedSet: [...s.creedSet],
    laws: [...s.laws],
    lawDeck: [...s.lawDeck],
    eraDeck: [...s.eraDeck],
    born: [...s.born],
    hints: s.hints.map((h) => [...h]),
    ballots: [...s.ballots],
    voices: [...s.voices],
    wealth: [...s.wealth],
    history: [...s.history],
    idleStreak: [...s.idleStreak],
  };
}

function nextRandom(s: GameState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

function shuffled<T>(s: GameState, list: readonly T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(s) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pick<T>(list: readonly T[], v: unknown, fallback: T): T {
  return list.includes(v as T) ? (v as T) : fallback;
}

export const presentClasses = (comp: readonly number[]): number[] => comp.map((_, i) => i).filter((i) => comp[i] > 0);

/** Law cards that split this village: someone present gains and someone present loses. */
export function lawsFor(comp: readonly number[]): number[] {
  const here = presentClasses(comp);
  return LAWS.filter((l) => here.some((c) => l.deltas[c] > 0) && here.some((c) => l.deltas[c] < 0)).map((l) => l.id);
}

/** How many classes a hint names. A three-class village skips the "one of three" step. */
export function hintSize(veil: VeilLevel, classCount: number): number {
  if (veil === 0) return classCount;
  if (veil === 3) return 1;
  return Math.min(classCount - 1, veil === 1 ? 3 : 2);
}

// ───────────────────────── setup ─────────────────────────

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(playerCount) || MIN_PLAYERS));
  const s: GameState = {
    seed,
    viewer: -1,
    seatCount: n,
    options: {
      generations: pick(GENERATIONS, options.generations, DEFAULT_OPTIONS.generations),
      voteSeconds: pick(VOTE_SECONDS, options.voteSeconds, DEFAULT_OPTIONS.voteSeconds),
    },
    comp: [...COMPOSITION[n]],
    phase: "creed",
    stage: 0,
    seq: 0,
    rng: seed | 0,
    creeds: Array(n).fill(-1),
    creedSet: Array(n).fill(false),
    gen: 0,
    veil: 0,
    era: 0,
    bills: [0, 0],
    laws: [],
    lawDeck: [],
    eraDeck: [],
    born: [],
    hints: Array.from({ length: n }, () => []),
    ballots: Array(n).fill(null),
    voices: Array(n).fill(START_VOICES),
    wealth: Array(n).fill(0),
    history: [],
    idleStreak: Array(n).fill(0),
  };
  s.lawDeck = shuffled(s, lawsFor(s.comp));
  s.eraDeck = shuffled(
    s,
    ERAS.map((e) => e.id).filter((id) => id !== 0),
  );
  return s;
}

/** Two law cards of different leans, so a generation always offers a real contrast. */
function drawBills(s: GameState): [number, number] {
  const a = s.lawDeck.shift()!;
  const at = s.lawDeck.findIndex((id) => lawOf(id).lean !== lawOf(a).lean);
  const [b] = s.lawDeck.splice(Math.max(0, at), 1);
  return [a, b];
}

/** Everyone's next birth: of a few shuffles, keep the one that evens out past luck best. */
function drawBirths(s: GameState): number[] {
  const people = presentClasses(s.comp).flatMap((c) => Array<number>(s.comp[c]).fill(c));
  let best: number[] = [];
  let bestCost = Infinity;
  for (let k = 0; k < FATE_DRAWS; k++) {
    const draw = shuffled(s, people);
    const cost = draw.reduce((sum, c, seat) => sum + CLASSES[c].base * s.wealth[seat], 0);
    if (cost < bestCost) {
      best = draw;
      bestCost = cost;
    }
  }
  return best;
}

function beginGeneration(s: GameState, gen: number) {
  s.gen = gen;
  s.phase = "vote";
  s.veil = VEIL_SCHEDULE[s.options.generations][gen];
  s.era = gen === 0 ? 0 : s.eraDeck.shift()!;
  s.bills = drawBills(s);
  s.born = drawBirths(s);
  const here = presentClasses(s.comp);
  const size = hintSize(s.veil, here.length);
  s.hints = s.born.map((c) => {
    const decoys = shuffled(
      s,
      here.filter((x) => x !== c),
    ).slice(0, size - 1);
    return [c, ...decoys].sort((a, b) => a - b);
  });
  s.ballots = Array(s.seatCount).fill(null);
}

// ───────────────────────── flow ─────────────────────────

export function pendingSeats(s: GameState): Seat[] {
  const all = Array.from({ length: s.seatCount }, (_, i) => i);
  if (s.phase === "creed") return all.filter((i) => !s.creedSet[i]);
  if (s.phase === "vote") return all.filter((i) => !s.ballots[i]);
  return [];
}

export function stageDurationMs(s: GameState): number {
  if (s.phase === "creed") return CREED_MS;
  if (s.phase === "vote") return s.options.voteSeconds * 1000;
  if (s.phase === "life") return LIFE_MS;
  return 0;
}

const isSide = (v: unknown): v is Side => v === 1 || v === -1 || v === 0;

export function isLegal(s: GameState, a: EngineAction): boolean {
  if (s.phase === "ended" || a.stage !== s.stage) return false;
  if (a.type === "TIMEOUT") return true;
  if (!Number.isInteger(a.seat) || a.seat < 0 || a.seat >= s.seatCount) return false;
  if (a.type === "CREED") return s.phase === "creed" && !s.creedSet[a.seat] && Number.isInteger(a.creed) && a.creed >= 0 && a.creed < CREEDS.length;
  if (a.type === "VOTE") {
    if (s.phase !== "vote" || s.ballots[a.seat]) return false;
    if (!Array.isArray(a.sides) || a.sides.length !== BILLS_PER_GEN || !a.sides.every(isSide)) return false;
    if (a.loud === -1) return true;
    // a voice needs something to amplify
    return (a.loud === 0 || a.loud === 1) && a.sides[a.loud] !== 0 && s.voices[a.seat] > 0;
  }
  return false;
}

export function applyAction(state: GameState, a: EngineAction): GameState {
  if (!isLegal(state, a)) return state;
  const s = clone(state);
  s.seq++;
  if (a.type === "TIMEOUT") {
    if (s.phase === "creed") {
      for (const seat of pendingSeats(s)) {
        s.idleStreak[seat]++;
        s.creeds[seat] = Math.floor(nextRandom(s) * CREEDS.length);
        s.creedSet[seat] = true;
      }
      s.stage++;
      beginGeneration(s, 0);
    } else if (s.phase === "vote") {
      for (const seat of pendingSeats(s)) {
        s.idleStreak[seat]++;
        s.ballots[seat] = { sides: [0, 0], loud: -1 };
      }
      s.stage++;
      liftVeil(s);
    } else {
      s.stage++;
      if (s.gen + 1 >= s.options.generations) s.phase = "ended";
      else beginGeneration(s, s.gen + 1);
    }
    return s;
  }
  s.idleStreak[a.seat] = 0;
  if (a.type === "CREED") {
    s.creeds[a.seat] = a.creed;
    s.creedSet[a.seat] = true;
    if (pendingSeats(s).length === 0) {
      s.stage++;
      beginGeneration(s, 0);
    }
    return s;
  }
  s.ballots[a.seat] = { sides: [a.sides[0], a.sides[1]], loud: a.loud };
  if (a.loud !== -1) s.voices[a.seat]--;
  if (pendingSeats(s).length === 0) {
    s.stage++;
    liftVeil(s);
  }
  return s;
}

/** Weighted count of one bill. A tie is a rejection: change needs a majority (rulebook §4-2). */
export function countBill(ballots: readonly (Ballot | null)[], bill: 0 | 1): { yes: number; no: number; passed: boolean } {
  let yes = 0;
  let no = 0;
  for (const b of ballots) {
    if (!b) continue;
    const w = b.loud === bill ? 2 : 1;
    if (b.sides[bill] === 1) yes += w;
    if (b.sides[bill] === -1) no += w;
  }
  return { yes, no, passed: yes > no };
}

/** The law book after these bills pass, plus whatever fell off the front. */
export function enact(laws: readonly number[], passed: readonly number[]): { laws: number[]; dropped: number[] } {
  const all = [...laws, ...passed];
  const cut = Math.max(0, all.length - LAW_SLOTS);
  return { laws: all.slice(cut), dropped: all.slice(0, cut) };
}

/** Count the votes, change the laws, reveal the births, pay the incomes. */
function liftVeil(s: GameState) {
  const counts = [countBill(s.ballots, 0), countBill(s.ballots, 1)] as const;
  const { laws, dropped } = enact(
    s.laws,
    s.bills.filter((_, i) => counts[i].passed),
  );
  s.laws = laws;
  const society = societyOf(s.comp, laws, s.era);
  const incomes = s.born.map((c) => society.income[c]);
  const lowestClass = Math.max(...presentClasses(s.comp));
  const heard = s.born.map((c, seat) => (c === lowestClass ? seat : -1)).filter((x) => x >= 0);
  // a voice for the last generation could never be spent, only cashed in
  const last = s.gen + 1 >= s.options.generations;
  if (!last) for (const seat of heard) s.voices[seat]++;
  incomes.forEach((v, seat) => (s.wealth[seat] += v));
  const rec: Generation = {
    gen: s.gen,
    veil: s.veil,
    era: s.era,
    bills: [...s.bills],
    ballots: s.ballots.map((b) => b ?? { sides: [0, 0], loud: -1 }),
    tallies: [
      { yes: counts[0].yes, no: counts[0].no },
      { yes: counts[1].yes, no: counts[1].no },
    ],
    passed: [counts[0].passed, counts[1].passed],
    laws: [...laws],
    dropped,
    hints: s.hints.map((h) => [...h]),
    born: [...s.born],
    incomes,
    society,
    heard: last ? [] : heard,
  };
  s.history = [rec, ...s.history];
  s.phase = "life";
}

// ───────────────────────── results ─────────────────────────

/** Creed points a seat has earned — derived from the public record, so only the creed itself is secret. */
export function creedPoints(s: Pick<GameState, "history">, creed: number): number {
  if (creed < 0) return 0;
  const c = creedOf(creed);
  return s.history.filter((g) => c.met(g.society)).length * c.points;
}

export interface ScoreRow {
  seat: Seat;
  rank: number;
  wealth: number;
  creed: number;
  voices: number;
  total: number;
  /** sum of the base incomes this seat was born into (tiebreak: lower = harder lives) */
  luck: number;
}

/** Highest total first; ties → more creed points → harder births → shared rank (rulebook §6). */
export function computeRankings(s: GameState): ScoreRow[] {
  const rows = Array.from({ length: s.seatCount }, (_, seat) => {
    const creed = creedPoints(s, s.creeds[seat]);
    const luck = s.history.reduce((a, g) => a + CLASSES[g.born[seat]].base, 0);
    return { seat, rank: 0, wealth: s.wealth[seat], creed, voices: s.voices[seat], total: s.wealth[seat] + creed + s.voices[seat], luck };
  });
  const cmp = (a: ScoreRow, b: ScoreRow) => b.total - a.total || b.creed - a.creed || a.luck - b.luck;
  rows.sort((a, b) => cmp(a, b) || a.seat - b.seat);
  rows.forEach((r, i) => {
    r.rank = i > 0 && cmp(rows[i - 1], r) === 0 ? rows[i - 1].rank : i + 1;
  });
  return rows;
}

export function winnerSeats(s: GameState): Seat[] {
  if (s.phase !== "ended") return [];
  return computeRankings(s)
    .filter((r) => r.rank === 1)
    .map((r) => r.seat);
}

// ───────────────────────── views ─────────────────────────

/**
 * What `seat` may see: their own creed, hint and running ballot. Births never
 * leave the server before the veil lifts (not even the viewer's own — the hint
 * is all they get), creeds stay secret until the game ends.
 */
export function veilView(s: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < s.seatCount ? seat : -1;
  const ended = s.phase === "ended";
  const voting = s.phase === "vote";
  return {
    ...s,
    seed: 0,
    rng: 0,
    viewer: me,
    lawDeck: [],
    eraDeck: [],
    born: [],
    creeds: s.creeds.map((c, i) => (ended || i === me ? c : -1)),
    hints: s.hints.map((h, i) => (i === me ? h : [])),
    ballots: s.ballots.map((b, i) => (!b || !voting || i === me ? b : { sides: [0, 0], loud: -1 })),
    // a spent voice would give away who shouted before the count
    voices: s.voices.map((v, i) => (voting && i !== me && s.ballots[i] && s.ballots[i]!.loud !== -1 ? v + 1 : v)),
  };
}
