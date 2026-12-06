import { seededRng, shuffle } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 주사위 도시계획 (Dice City Planner) — original 1-8p roll-and-write.
 * Rules: boardGameRule/주사위도시계획/주사위도시계획.md.
 *
 * Every round three building dice are rolled for the whole table. Everyone at
 * once picks two of them and draws those buildings on their own 5×5 map,
 * next to what they already built (the map grows out of 🏛️ city hall in the
 * centre). Each building type scores by its own neighbourhood rule; three
 * public goals reward whoever gets there first. 12 rounds fill the map
 * exactly. Pure + deterministic for lockstep: all randomness is `state.rng`.
 */

export type SeatIndex = number;

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 8;
export const SIZE = 5;
export const CELLS = SIZE * SIZE;
export const HALL_CELL = 12;
export const ROUNDS = 12;
export const DICE = 3;
export const PICKS = 2;
export const GOALS_PER_GAME = 3;
/** first two rounds get extra time so a first-timer can read the screen */
export const FIRST_ROUND_MS = 75_000;
export const ROUND_MS = 45_000;
export const roundMs = (round: number) => (round <= 2 ? FIRST_ROUND_MS : ROUND_MS);

export type Building = "house" | "park" | "shop" | "factory" | "plaza";
export const BUILDING_IDS: readonly Building[] = ["house", "park", "shop", "factory", "plaza"];
export type CellKind = Building | "hall";
export type Face = Building | "wild";
export const FACES: readonly Face[] = ["house", "park", "shop", "factory", "plaza", "wild"];

export const BUILDINGS: Record<CellKind, { emoji: string; name: string; color: string; short: string; rule: string }> = {
  house: { emoji: "🏠", name: "주택", color: "#f472b6", short: "1점 · 공원 옆 +2 · 공장 옆 −2", rule: "기본 1점. 옆(상하좌우)에 🌳 공원이 하나라도 있으면 +2점, 🏭 공장이 하나라도 있으면 −2점." },
  park: { emoji: "🌳", name: "공원", color: "#4ade80", short: "이어진 공원이 클수록 크게", rule: "옆으로 이어진 공원 덩어리 하나가 크기에 따라 점수를 받아요: 1칸 1 · 2칸 3 · 3칸 6 · 4칸 10 · 5칸 15 · 6칸 이상 20." },
  shop: { emoji: "🏪", name: "상가", color: "#38bdf8", short: "옆 주택 1채당 +1 · 번화가 +2", rule: "옆 🏠 주택 1채당 +1점. 옆에 🏛️ 시청이나 ⛲ 광장이 있으면 +2점(번화가)." },
  factory: { emoji: "🏭", name: "공장", color: "#a8a29e", short: "가장자리 2점 · 공장끼리 +1", rule: "지도 가장자리(바깥 테두리) 칸이면 2점, 안쪽이면 1점. 옆에 다른 🏭 공장이 있으면 +1점(공단). 대신 옆 🏠 주택의 점수를 −2 깎아요." },
  plaza: { emoji: "⛲", name: "광장", color: "#facc15", short: "옆 건물 종류 수만큼", rule: "옆에 맞닿은 건물의 서로 다른 종류 수만큼 점수(🏛️ 시청도 한 종류). 최대 4점." },
  hall: { emoji: "🏛️", name: "시청", color: "#e2e8f0", short: "시작 건물 · 점수 없음", rule: "처음부터 지도 한가운데 있는 시청. 점수는 없지만 ⛲ 광장과 🏪 상가가 좋아해요. 모든 건물은 이미 지은 건물 옆에 지어야 해요." },
};
export const WILD = { emoji: "⭐", name: "자유" };

/** Park group value by size (index = size, 6+ uses the last). */
export const PARK_SCORES = [0, 1, 3, 6, 10, 15, 20];
export const parkGroupScore = (n: number) => PARK_SCORES[Math.min(n, PARK_SCORES.length - 1)];

/** Numbers tuned by self-play (rulebook §8). */
export const TUNING = {
  permits: 2,
  /** each unused 🔧 permit at the end */
  permitBonus: 1,
  houseBase: 1,
  housePark: 2,
  houseFactory: -2,
  factoryEdge: 2,
  factoryInner: 1,
  shopDowntown: 2,
  factoryCluster: 1,
  goalFirst: 6,
  goalLater: 2,
  shopBase: 0,
};

export type Grid = (CellKind | null)[];

// ───────────────────────── geometry ─────────────────────────

export const rowOf = (i: number) => Math.floor(i / SIZE);
export const colOf = (i: number) => i % SIZE;
export const isEdge = (i: number) => rowOf(i) === 0 || rowOf(i) === SIZE - 1 || colOf(i) === 0 || colOf(i) === SIZE - 1;
const NEIGHBORS: number[][] = Array.from({ length: CELLS }, (_, i) => {
  const r = rowOf(i);
  const c = colOf(i);
  const out: number[] = [];
  if (r > 0) out.push(i - SIZE);
  if (r < SIZE - 1) out.push(i + SIZE);
  if (c > 0) out.push(i - 1);
  if (c < SIZE - 1) out.push(i + 1);
  return out;
});
export const neighborsOf = (i: number) => NEIGHBORS[i];

export function emptyGrid(): Grid {
  const g: Grid = Array.from({ length: CELLS }, () => null);
  g[HALL_CELL] = "hall";
  return g;
}

/** Empty cells next to something already built — where the next building may go. */
export function buildableCells(grid: Grid): number[] {
  const out: number[] = [];
  for (let i = 0; i < CELLS; i++) if (grid[i] === null && NEIGHBORS[i].some((n) => grid[n] !== null)) out.push(i);
  return out;
}

// ───────────────────────── scoring ─────────────────────────

/** Connected park groups (cell lists). */
export function parkGroups(grid: Grid): number[][] {
  const seen = new Array<boolean>(CELLS).fill(false);
  const groups: number[][] = [];
  for (let i = 0; i < CELLS; i++) {
    if (grid[i] !== "park" || seen[i]) continue;
    const group: number[] = [];
    const stack = [i];
    seen[i] = true;
    while (stack.length) {
      const c = stack.pop()!;
      group.push(c);
      for (const n of NEIGHBORS[c]) if (!seen[n] && grid[n] === "park") {
        seen[n] = true;
        stack.push(n);
      }
    }
    groups.push(group);
  }
  return groups;
}

export interface CityScore {
  /** points credited to each cell (a park group's value is split over its cells for display; `byType.park` is exact) */
  cells: number[];
  byType: Record<Building, number>;
  total: number;
  biggestPark: number;
}

function cellPoints(grid: Grid, i: number): number {
  const k = grid[i];
  const nb = NEIGHBORS[i];
  switch (k) {
    case "house": {
      let v = TUNING.houseBase;
      if (nb.some((n) => grid[n] === "park")) v += TUNING.housePark;
      if (nb.some((n) => grid[n] === "factory")) v += TUNING.houseFactory;
      return v;
    }
    case "shop": {
      let v = TUNING.shopBase + nb.filter((n) => grid[n] === "house").length;
      if (nb.some((n) => grid[n] === "hall" || grid[n] === "plaza")) v += TUNING.shopDowntown;
      return v;
    }
    case "factory":
      return (isEdge(i) ? TUNING.factoryEdge : TUNING.factoryInner) + (nb.some((n) => grid[n] === "factory") ? TUNING.factoryCluster : 0);
    case "plaza": {
      const kinds = new Set<CellKind>();
      for (const n of nb) if (grid[n]) kinds.add(grid[n]!);
      return kinds.size;
    }
    default:
      return 0;
  }
}

export function scoreCity(grid: Grid): CityScore {
  const cells = new Array<number>(CELLS).fill(0);
  const byType: Record<Building, number> = { house: 0, park: 0, shop: 0, factory: 0, plaza: 0 };
  for (let i = 0; i < CELLS; i++) {
    const k = grid[i];
    if (!k || k === "hall" || k === "park") continue;
    const v = cellPoints(grid, i);
    cells[i] = v;
    byType[k] += v;
  }
  let biggestPark = 0;
  for (const g of parkGroups(grid)) {
    const v = parkGroupScore(g.length);
    byType.park += v;
    biggestPark = Math.max(biggestPark, g.length);
    // spread the group value over its cells (rounded so the shares add up)
    g.forEach((c, j) => (cells[c] = Math.floor((v * (j + 1)) / g.length) - Math.floor((v * j) / g.length)));
  }
  const total = BUILDING_IDS.reduce((a, t) => a + byType[t], 0);
  return { cells, byType, total, biggestPark };
}

/** A beginner-facing sentence explaining a cell's points. */
export function explainCell(grid: Grid, i: number): string {
  const k = grid[i];
  if (!k) return "빈 땅이에요.";
  const nb = NEIGHBORS[i];
  switch (k) {
    case "hall":
      return "🏛️ 시청 — 점수는 없지만, 옆 ⛲ 광장은 종류 하나를 더 세고 옆 🏪 상가는 +2점(번화가)을 받아요.";
    case "house": {
      const park = nb.some((n) => grid[n] === "park");
      const fac = nb.some((n) => grid[n] === "factory");
      const v = cellPoints(grid, i);
      return `🏠 주택 ${v}점 = 기본 1${park ? " + 🌳 공원 옆 2" : ""}${fac ? " − 🏭 공장 옆 2" : ""}${!park && !fac ? " (옆에 🌳 공원을 지으면 +2)" : ""}`;
    }
    case "shop": {
      const houses = nb.filter((n) => grid[n] === "house").length;
      const down = nb.some((n) => grid[n] === "hall" || grid[n] === "plaza");
      return `🏪 상가 ${cellPoints(grid, i)}점 = 옆 주택 ${houses}채 × 1${down ? " + 번화가 2" : " (옆에 🏛️/⛲가 있으면 +2)"}`;
    }
    case "factory": {
      const cluster = nb.some((n) => grid[n] === "factory");
      return `🏭 공장 ${cellPoints(grid, i)}점 = ${isEdge(i) ? "가장자리 2" : "안쪽 1 (가장자리면 2)"}${cluster ? " + 공단 1" : ""} — 옆 주택은 −2점`;
    }
    case "plaza": {
      const kinds = new Set<CellKind>();
      for (const n of nb) if (grid[n]) kinds.add(grid[n]!);
      return `⛲ 광장 ${kinds.size}점 = 옆 건물 종류 ${kinds.size}가지${kinds.size ? ` (${[...kinds].map((x) => BUILDINGS[x].emoji).join("")})` : ""}`;
    }
    case "park": {
      const g = parkGroups(grid).find((x) => x.includes(i))!;
      const next = parkGroupScore(g.length + 1) - parkGroupScore(g.length);
      return `🌳 이어진 공원 ${g.length}칸 = ${parkGroupScore(g.length)}점${g.length < 6 ? ` (한 칸 더 이으면 +${next})` : ""}`;
    }
  }
}

// ───────────────────────── public goals ─────────────────────────

export type GoalId = "forest" | "industry" | "village" | "downtown" | "street" | "market" | "variety";
export interface GoalDef {
  id: GoalId;
  emoji: string;
  name: string;
  desc: string;
  /** progress toward the goal, 0..need */
  progress: (grid: Grid) => number;
  need: number;
}

const countWhere = (grid: Grid, f: (i: number) => boolean) => {
  let n = 0;
  for (let i = 0; i < CELLS; i++) if (f(i)) n++;
  return n;
};

export const GOALS: Record<GoalId, GoalDef> = {
  forest: { id: "forest", emoji: "🌲", name: "숲세권", desc: "공원 4칸을 하나로 잇기", need: 4, progress: (g) => Math.max(0, ...parkGroups(g).map((x) => x.length)) },
  industry: { id: "industry", emoji: "🏗️", name: "산업단지", desc: "가장자리에 공장 4개", need: 4, progress: (g) => countWhere(g, (i) => g[i] === "factory" && isEdge(i)) },
  village: { id: "village", emoji: "🏘️", name: "공원 마을", desc: "공원과 맞닿은 주택 6채", need: 6, progress: (g) => countWhere(g, (i) => g[i] === "house" && NEIGHBORS[i].some((n) => g[n] === "park")) },
  downtown: {
    id: "downtown",
    emoji: "🎡",
    name: "번화가",
    desc: "4종류와 맞닿은 광장(사방이 모두 다른 건물)",
    need: 4,
    progress: (g) => {
      let best = 0;
      for (let i = 0; i < CELLS; i++) if (g[i] === "plaza") best = Math.max(best, new Set(NEIGHBORS[i].map((n) => g[n]).filter(Boolean)).size);
      return Math.min(4, best);
    },
  },
  street: {
    id: "street",
    emoji: "📏",
    name: "꽉 찬 거리",
    desc: "가로 또는 세로 한 줄 5칸을 모두 채우기",
    need: SIZE,
    progress: (g) => {
      let best = 0;
      for (let k = 0; k < SIZE; k++) {
        let row = 0,
          col = 0;
        for (let j = 0; j < SIZE; j++) {
          if (g[k * SIZE + j]) row++;
          if (g[j * SIZE + k]) col++;
        }
        best = Math.max(best, row, col);
      }
      return best;
    },
  },
  market: { id: "market", emoji: "🛍️", name: "상점가", desc: "주택 2채 이상과 맞닿은 상가 3개", need: 3, progress: (g) => countWhere(g, (i) => g[i] === "shop" && NEIGHBORS[i].filter((n) => g[n] === "house").length >= 2) },
  variety: { id: "variety", emoji: "🌈", name: "골고루 도시", desc: "5종류 건물을 각각 3개 이상", need: 5, progress: (g) => BUILDING_IDS.filter((t) => countWhere(g, (i) => g[i] === t) >= 3).length },
};
export const GOAL_IDS = Object.keys(GOALS) as GoalId[];
export const goalMet = (grid: Grid, id: GoalId) => GOALS[id].progress(grid) >= GOALS[id].need;

// ───────────────────────── state ─────────────────────────

export interface Pick {
  /** index into `state.dice` */
  die: number;
  cell: number;
  /** the building drawn (die face, or any type for ⭐ / a 🔧 permit) */
  as: Building;
}

export interface GoalClaim {
  seat: SeatIndex;
  round: number;
  points: number;
}

export interface PlayerState {
  grid: Grid;
  permits: number;
  goalPoints: number;
  /** this round's submitted build (applied when everyone is in) */
  submitted: Pick[] | null;
  /** cells built last round (for the "new" highlight) */
  lastCells: number[];
  permitsUsed: number;
}

export type LogKind = "round" | "build" | "permit" | "goal" | "timeout" | "end";
export interface LogEntry {
  seq: number;
  kind: LogKind;
  seat: SeatIndex;
  round?: number;
  goal?: GoalId;
  n?: number;
  types?: Building[];
}

export type Phase = "build" | "gameOver";

export interface CityState {
  playerCount: number;
  phase: Phase;
  round: number;
  /** bumps whenever a new round starts — actions carry it so a stale tap can't land on the next round */
  step: number;
  dice: Face[];
  goals: GoalId[];
  claims: Partial<Record<GoalId, GoalClaim[]>>;
  players: PlayerState[];
  rng: number;
  seq: number;
  log: LogEntry[];
  statTally: StatTally;
}

export type EngineAction =
  | { type: "build"; seat: SeatIndex; step: number; picks: Pick[] }
  | { type: "timeout"; seat: SeatIndex; step: number };

const LOG_KEEP = 80;

export function isStateSyncStale(current: CityState | null, synced: CityState): boolean {
  if (!current) return false;
  return synced.seq < current.seq;
}

function log(s: CityState, e: Omit<LogEntry, "seq">) {
  s.seq++;
  s.log.push({ seq: s.seq, ...e });
  if (s.log.length > LOG_KEEP) s.log.splice(0, s.log.length - LOG_KEEP);
}

function nextRandom(s: CityState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

function rollDice(s: CityState) {
  s.dice = Array.from({ length: DICE }, () => FACES[Math.floor(nextRandom(s) * FACES.length)]);
}

export function startGame(playerCount: number, seed: number): CityState {
  const rng = seededRng(seed);
  const goals = shuffle([...GOAL_IDS], rng).slice(0, GOALS_PER_GAME);
  const s: CityState = {
    playerCount,
    phase: "build",
    round: 1,
    step: 1,
    dice: [],
    goals,
    claims: {},
    players: Array.from({ length: playerCount }, () => ({ grid: emptyGrid(), permits: TUNING.permits, goalPoints: 0, submitted: null, lastCells: [], permitsUsed: 0 })),
    rng: (seed ^ 0x2c1b3c6d) | 0,
    seq: 0,
    log: [],
    statTally: {},
  };
  rollDice(s);
  log(s, { kind: "round", seat: -1, round: 1 });
  return s;
}

function clone(state: CityState): CityState {
  return {
    ...state,
    dice: [...state.dice],
    claims: Object.fromEntries(Object.entries(state.claims).map(([k, v]) => [k, [...(v ?? [])]])) as CityState["claims"],
    players: state.players.map((p) => ({ ...p, grid: [...p.grid], submitted: p.submitted ? p.submitted.map((x) => ({ ...x })) : null, lastCells: [...p.lastCells] })),
    log: [...state.log],
  };
}

export function pendingSeats(state: CityState): SeatIndex[] {
  if (state.phase !== "build") return [];
  const out: SeatIndex[] = [];
  state.players.forEach((p, seat) => {
    if (!p.submitted) out.push(seat);
  });
  return out;
}

/** How many 🔧 permits a pick list spends (a pick whose building differs from a non-⭐ face). */
export function permitsNeeded(dice: readonly Face[], picks: readonly Pick[]): number {
  return picks.filter((p) => dice[p.die] !== "wild" && dice[p.die] !== p.as).length;
}

/** Why a build is illegal (null = legal). Picks are applied in order. */
export function buildError(state: CityState, seat: SeatIndex, picks: readonly Pick[]): string | null {
  const p = state.players[seat];
  if (!p) return "자리 없음";
  if (picks.length !== PICKS) return `주사위 ${PICKS}개를 골라야 해요`;
  if (picks[0].die === picks[1].die) return "같은 주사위를 두 번 쓸 수 없어요";
  const grid = [...p.grid];
  for (const pk of picks) {
    if (!Number.isInteger(pk.die) || pk.die < 0 || pk.die >= state.dice.length) return "없는 주사위";
    if (!BUILDING_IDS.includes(pk.as)) return "없는 건물";
    if (!Number.isInteger(pk.cell) || pk.cell < 0 || pk.cell >= CELLS || grid[pk.cell] !== null) return "이미 지은 칸이에요";
    if (!NEIGHBORS[pk.cell].some((n) => grid[n] !== null)) return "이미 지은 건물 옆에만 지을 수 있어요";
    grid[pk.cell] = pk.as;
  }
  const need = permitsNeeded(state.dice, picks);
  if (need > 1) return "🔧 특례는 한 라운드에 한 번만 쓸 수 있어요";
  if (need > p.permits) return "🔧 특례가 남지 않았어요";
  return null;
}

export function isLegal(state: CityState, a: EngineAction): boolean {
  if (state.phase !== "build" || a.step !== state.step) return false;
  const p = state.players[a.seat];
  if (!p || p.submitted) return false;
  if (a.type === "timeout") return true;
  return Array.isArray(a.picks) && buildError(state, a.seat, a.picks) === null;
}

export function applyAction(state: CityState, action: EngineAction): CityState {
  if (!isLegal(state, action)) return state;
  const s = clone(state);
  const p = s.players[action.seat];
  if (action.type === "timeout") {
    log(s, { kind: "timeout", seat: action.seat });
    p.submitted = autoBuild(s, action.seat);
  } else {
    p.submitted = action.picks.map((x) => ({ die: x.die, cell: x.cell, as: x.as }));
  }
  s.seq++;
  if (pendingSeats(s).length === 0) resolveRound(s);
  return s;
}

function resolveRound(s: CityState) {
  s.players.forEach((p, seat) => {
    const picks = p.submitted ?? [];
    const used = permitsNeeded(s.dice, picks);
    for (const pk of picks) p.grid[pk.cell] = pk.as;
    p.lastCells = picks.map((x) => x.cell);
    if (used) {
      p.permits -= used;
      p.permitsUsed += used;
      s.statTally = tallyAdd(s.statTally, seat, "permitsUsed", used);
      log(s, { kind: "permit", seat });
    }
    s.statTally = tallyAdd(s.statTally, seat, "buildings", picks.length);
    log(s, { kind: "build", seat, round: s.round, types: picks.map((x) => x.as) });
    p.submitted = null;
  });
  // public goals: everyone who reaches one in the same round shares "first"
  for (const g of s.goals) {
    const prev = s.claims[g] ?? [];
    const newly = s.players.map((p, seat) => ({ p, seat })).filter(({ p, seat }) => !prev.some((c) => c.seat === seat) && goalMet(p.grid, g));
    if (!newly.length) continue;
    const pts = prev.length === 0 ? TUNING.goalFirst : TUNING.goalLater;
    const list = [...prev];
    for (const { p, seat } of newly) {
      list.push({ seat, round: s.round, points: pts });
      p.goalPoints += pts;
      s.statTally = tallyAdd(s.statTally, seat, "goals");
      if (pts === TUNING.goalFirst) s.statTally = tallyAdd(s.statTally, seat, "goalsFirst");
      log(s, { kind: "goal", seat, goal: g, n: pts });
    }
    s.claims[g] = list;
  }
  if (s.round >= ROUNDS) {
    s.phase = "gameOver";
    s.step++;
    log(s, { kind: "end", seat: -1 });
    finishStats(s);
    return;
  }
  s.round++;
  s.step++;
  rollDice(s);
  log(s, { kind: "round", seat: -1, round: s.round });
}

export interface FinalScore {
  city: CityScore;
  goals: number;
  permits: number;
  total: number;
}

export function finalScore(state: CityState, seat: SeatIndex): FinalScore {
  const p = state.players[seat];
  const city = scoreCity(p.grid);
  const permits = p.permits * TUNING.permitBonus;
  return { city, goals: p.goalPoints, permits, total: city.total + p.goalPoints + permits };
}

function finishStats(s: CityState) {
  const ranks = computeRankings(s);
  s.players.forEach((p, seat) => {
    const f = finalScore(s, seat);
    s.statTally = tallyMax(s.statTally, seat, "maxScore", f.total);
    s.statTally = tallyMax(s.statTally, seat, "maxPark", f.city.biggestPark);
    let plaza = 0;
    for (let i = 0; i < CELLS; i++) if (p.grid[i] === "plaza") plaza = Math.max(plaza, f.city.cells[i]);
    s.statTally = tallyMax(s.statTally, seat, "maxPlaza", plaza);
    s.statTally = tallyMax(s.statTally, seat, "maxCity", f.city.total);
    if (ranks.find((r) => r.seat === seat)?.rank === 1 && s.playerCount > 1) s.statTally = tallyAdd(s.statTally, seat, "gamesWon");
  });
}

export interface RankedSeat {
  seat: SeatIndex;
  rank: number;
  score: number;
  goals: number;
}

/** Highest total wins; ties break on goal points, then share the rank. */
export function computeRankings(state: CityState): RankedSeat[] {
  const rows = state.players.map((_, seat) => {
    const f = finalScore(state, seat);
    return { seat, score: f.total, goals: f.goals, rank: 0 };
  });
  rows.sort((a, b) => b.score - a.score || b.goals - a.goals || a.seat - b.seat);
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    r.rank = prev && prev.score === r.score && prev.goals === r.goals ? prev.rank : i + 1;
  });
  return rows;
}

// ───────────────────────── move search (bots, hints, timeouts) ─────────────────────────

/** Rough "room to grow" value of a map: buildings that can still gain from an empty neighbour. */
const POTENTIAL: Record<CellKind, number> = { house: 0.45, park: 0.7, shop: 0.5, factory: 0, plaza: 0.45, hall: 0.15 };
export function potential(grid: Grid): number {
  let v = 0;
  for (let i = 0; i < CELLS; i++) {
    const k = grid[i];
    if (!k) continue;
    let empty = 0;
    for (const n of NEIGHBORS[i]) if (grid[n] === null) empty++;
    v += POTENTIAL[k] * Math.min(2, empty);
    // a factory stuck inside the map is a wasted factory
    if (k === "factory" && !isEdge(i)) v -= 0.3;
  }
  return v;
}

export interface Candidate {
  picks: Pick[];
  /** city points after the build */
  city: number;
  /** goal points this build would newly reach (if still unclaimed by me) */
  goal: number;
  permit: number;
  value: number;
}

/** Building options for one die: its face, ⭐ = anything, and with a permit anything else. */
function typeOptions(face: Face, allowPermit: boolean): { as: Building; permit: boolean }[] {
  if (face === "wild") return BUILDING_IDS.map((as) => ({ as, permit: false }));
  const out = [{ as: face, permit: false }];
  if (allowPermit) for (const as of BUILDING_IDS) if (as !== face) out.push({ as, permit: true });
  return out;
}

/**
 * Every distinct legal build, valued as city points + goal points + `lookahead` × potential
 * − permit cost. `permitCost` < 0 disables permits. Deterministic (no rng).
 */
export function searchBuilds(state: CityState, seat: SeatIndex, opts: { lookahead: number; permitCost: number; goalWeight?: number }): Candidate[] {
  const p = state.players[seat];
  const base = p.grid;
  const allowPermit = opts.permitCost >= 0 && p.permits > 0;
  const goalWeight = opts.goalWeight ?? 1;
  const myGoals = state.goals.filter((g) => !(state.claims[g] ?? []).some((c) => c.seat === seat));
  const goalValue = (g: GoalId) => ((state.claims[g] ?? []).length === 0 ? TUNING.goalFirst : TUNING.goalLater);
  const out: Candidate[] = [];
  const seen = new Set<string>();
  const grid = [...base];
  for (let a = 0; a < state.dice.length; a++) {
    for (let b = 0; b < state.dice.length; b++) {
      if (a === b) continue;
      for (const ta of typeOptions(state.dice[a], allowPermit)) {
        for (const tb of typeOptions(state.dice[b], allowPermit && !ta.permit)) {
          const permit = (ta.permit ? 1 : 0) + (tb.permit ? 1 : 0);
          for (const c1 of buildableCells(grid)) {
            grid[c1] = ta.as;
            for (const c2 of buildableCells(grid)) {
              // the same two buildings on the same two cells is one outcome
              const key = c1 < c2 ? `${c1}${ta.as}|${c2}${tb.as}` : `${c2}${tb.as}|${c1}${ta.as}`;
              if (seen.has(key + permit)) continue;
              seen.add(key + permit);
              grid[c2] = tb.as;
              const city = scoreCity(grid).total;
              let goal = 0;
              for (const g of myGoals) if (goalMet(grid, g)) goal += goalValue(g);
              const value = city + goal * goalWeight + opts.lookahead * potential(grid) - permit * Math.max(0, opts.permitCost);
              out.push({ picks: [{ die: a, cell: c1, as: ta.as }, { die: b, cell: c2, as: tb.as }], city, goal, permit, value });
              grid[c2] = null;
            }
            grid[c1] = null;
          }
        }
      }
    }
  }
  return out;
}

/** Lookahead weight: the more empty land left, the more "room to grow" matters. */
export const lookaheadFor = (state: CityState) => Math.max(0, (ROUNDS - state.round) / (ROUNDS - 1));

/** Best plain build (no permits) — what a silent seat gets on timeout and what the 💡 hint shows. */
export function autoBuild(state: CityState, seat: SeatIndex, allowPermit = false): Pick[] {
  const cands = searchBuilds(state, seat, { lookahead: lookaheadFor(state), permitCost: allowPermit ? permitCostFor(state, seat) : -1 });
  let best = cands[0];
  for (const c of cands) if (c.value > best.value + 1e-9) best = c;
  return best.picks;
}

/** What spending a permit should be worth: its end bonus, plus more while there's a lot of game left to use it in. */
export function permitCostFor(state: CityState, seat: SeatIndex): number {
  const left = state.players[seat].permits;
  return TUNING.permitBonus + (left === 1 ? 1.5 : 0.8) * lookaheadFor(state) + 0.5;
}
