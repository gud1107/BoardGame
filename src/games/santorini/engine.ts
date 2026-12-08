import { seededRng, shuffle } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 산토리니 (Santorini) — 2-4p abstract building game on a 5×5 island.
 * Rules + tuning: boardGameRule/산토리니/산토리니.md.
 *
 * Every turn the seat on turn MOVES one of its two workers one step (up at
 * most one level, down any number, never onto a dome or another worker) and
 * then BUILDS with that worker on a neighbouring free space: level 1 → 2 → 3
 * → dome. Moving UP onto level 3 wins. A side that cannot complete a turn
 * (move and then build) is out — with two sides left that is a loss, with
 * three the game goes on without it.
 *
 * Options: ten god powers (off / random / draft), 2:2 teams for 4 players,
 * three timer speeds. A turn is a short chain of micro actions (move →
 * [Artemis second move] → build → [Demeter/Hephaestus second build]) so the
 * board can show every step and a mid-turn ↩ undo can put the turn back.
 *
 * Pure + deterministic for lockstep: every random draw comes from `state.rng`.
 * Interpretation notes (where the original rule text leaves room):
 * - A move that would leave no legal build is not offered (the original
 *   says such a player loses; nobody would pick it while another move
 *   exists, and with no other move the side is out either way).
 * - Forced moves (Apollo's swap, Minotaur's push) never win for the forced
 *   worker; Hermes' level walk never changes level so never wins.
 */

export type SeatIndex = number;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const SIZE = 5;
export const CELLS = SIZE * SIZE;
export const WORKERS_PER_SIDE = 2;
/** Original component counts — a level runs out when its pieces do. */
export const SUPPLY_START = { l1: 22, l2: 18, l3: 14, dome: 18 } as const;
/** safety valve: every turn builds and the pieces run out, so a game always ends well before this */
export const MAX_TURNS = 300;

export const rowOf = (c: number) => Math.floor(c / SIZE);
export const colOf = (c: number) => c % SIZE;
export const cellAt = (r: number, c: number) => (r < 0 || c < 0 || r >= SIZE || c >= SIZE ? -1 : r * SIZE + c);
/** "A1".."E5" — columns A-E left→right, rows 1-5 bottom→top from seat 0's side. */
export function cellName(c: number): string {
  return `${"ABCDE"[colOf(c)]}${SIZE - rowOf(c)}`;
}

/** The 8 neighbours of every cell. */
export const ADJ: readonly (readonly number[])[] = Array.from({ length: CELLS }, (_, c) => {
  const out: number[] = [];
  for (let dr = -1; dr <= 1; dr++)
    for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const n = cellAt(rowOf(c) + dr, colOf(c) + dc);
      if (n >= 0) out.push(n);
    }
  return out;
});
export const isAdjacent = (a: number, b: number) => a !== b && ADJ[a].includes(b);
/** 0 at the rim, 1 one ring in, 2 the middle — centre cells see more of the island. */
export const CENTRALITY: readonly number[] = Array.from({ length: CELLS }, (_, c) => Math.min(rowOf(c), colOf(c), SIZE - 1 - rowOf(c), SIZE - 1 - colOf(c)));

// ───────────────────────── gods ─────────────────────────

export type GodId = "apollo" | "artemis" | "athena" | "atlas" | "demeter" | "hephaestus" | "hermes" | "minotaur" | "pan" | "prometheus";

export const GOD_INFO: Record<GodId, { name: string; emoji: string; title: string; when: string; power: string; color: string }> = {
  apollo: { name: "아폴론", emoji: "☀️", title: "태양의 신", when: "내 이동", power: "옆 칸의 상대 일꾼과 자리를 맞바꾸며 이동할 수 있어요(높이 규칙은 그대로).", color: "#f59e0b" },
  artemis: { name: "아르테미스", emoji: "🏹", title: "사냥의 여신", when: "내 이동", power: "같은 일꾼으로 한 번 더 이동할 수 있어요. 단, 처음 있던 칸으로는 못 돌아가요.", color: "#10b981" },
  athena: { name: "아테나", emoji: "🦉", title: "지혜의 여신", when: "상대 차례", power: "이번 차례에 내 일꾼이 위로 올라갔다면, 다음 내 차례까지 상대 일꾼은 위로 못 올라가요.", color: "#64748b" },
  atlas: { name: "아틀라스", emoji: "🌍", title: "하늘을 떠받친 거인", when: "내 건설", power: "어느 높이에든 바로 돔을 올릴 수 있어요(땅바닥 포함).", color: "#0ea5e9" },
  demeter: { name: "데메테르", emoji: "🌾", title: "수확의 여신", when: "내 건설", power: "한 번 더 지을 수 있어요. 단, 방금 지은 칸이 아닌 다른 칸에.", color: "#84cc16" },
  hephaestus: { name: "헤파이스토스", emoji: "🔨", title: "대장장이 신", when: "내 건설", power: "방금 지은 칸 위에 블록을 한 층 더 얹을 수 있어요(돔은 안 돼요).", color: "#ef4444" },
  hermes: { name: "헤르메스", emoji: "🪽", title: "전령의 신", when: "내 이동", power: "높이를 바꾸지 않는다면 두 일꾼 모두 같은 높이로 몇 칸이든(0칸도) 이동하고, 둘 중 하나가 지어요.", color: "#a855f7" },
  minotaur: { name: "미노타우로스", emoji: "🐂", title: "황소 머리 괴물", when: "내 이동", power: "옆 칸의 상대 일꾼을 같은 방향으로 한 칸 밀어내며 그 칸에 들어갈 수 있어요(밀릴 칸이 비어 있고 돔이 없어야 해요).", color: "#b45309" },
  pan: { name: "판", emoji: "🐐", title: "목동의 신", when: "승리 조건", power: "두 층 이상 아래로 뛰어내려도 승리해요.", color: "#16a34a" },
  prometheus: { name: "프로메테우스", emoji: "🔥", title: "불을 훔친 거인", when: "내 차례", power: "이번 차례에 위로 올라가지 않는다면, 이동하기 전에도 한 번 지을 수 있어요.", color: "#f97316" },
};
export const GOD_IDS = Object.keys(GOD_INFO) as GodId[];

// ───────────────────────── options & state ─────────────────────────

export type GodMode = "off" | "random" | "draft";
export type TimerMode = "blitz" | "normal" | "relaxed";

export interface SantoriniOptions {
  /** off = classic · random = each side gets a different god · draft = sides pick from an offer */
  gods: GodMode;
  timer: TimerMode;
}
export const DEFAULT_OPTIONS: SantoriniOptions = { gods: "off", timer: "normal" };

export function normalizeOptions(o?: Partial<SantoriniOptions> | null): SantoriniOptions {
  const gods: GodMode = o?.gods === "random" || o?.gods === "draft" ? o.gods : "off";
  const timer: TimerMode = o?.timer === "blitz" || o?.timer === "relaxed" ? o.timer : "normal";
  return { gods, timer };
}

/** 4 players always play 2 vs 2 (seats 0+2 vs 1+3); 2-3 players each have their own side. */
export const isTeamGame = (playerCount: number) => playerCount === 4;
export const sideCountFor = (playerCount: number) => (isTeamGame(playerCount) ? 2 : playerCount);

export interface Worker {
  id: number;
  side: number;
  /** null = not placed yet / removed with its side */
  cell: number | null;
}

export type Stage = "move" | "move2" | "build" | "build2";

export interface TurnState {
  stage: Stage;
  /** the worker that moved (or Prometheus' pre-builder, who must also be the mover) */
  worker: number | null;
  /** where the first move started (Artemis may not return there) */
  from: number | null;
  movedUp: boolean;
  /** Prometheus built before moving — this turn's move may not go up */
  prebuilt: boolean;
  /** first build of the turn (Demeter: not here again · Hephaestus: only here) */
  firstBuild: number | null;
  /** who built first (the second build must be by the same worker) */
  builder: number | null;
  /** moved with Hermes' level walk — either worker may build */
  hermes: boolean;
}

interface Snapshot {
  heights: number[];
  domes: boolean[];
  cells: (number | null)[];
  supply: Supply;
  ts: TurnState;
  statTally: StatTally;
}

export interface Supply {
  l1: number;
  l2: number;
  l3: number;
  dome: number;
}

export type LogKind = "turn" | "pick" | "place" | "move" | "hermes" | "build" | "skip" | "undo" | "timeout" | "win" | "out" | "end";
export interface LogEntry {
  seq: number;
  kind: LogKind;
  seat: SeatIndex;
  side?: number;
  worker?: number;
  from?: number;
  to?: number;
  /** hermes: [from, to] per worker */
  walks?: [number, number][];
  cell?: number;
  /** build: level the cell reached (4 = dome) */
  level?: number;
  dome?: boolean;
  up?: boolean;
  /** Apollo swap: the rival worker that moved into `from` */
  swapped?: number;
  /** Minotaur push: [worker, cell it was pushed to] */
  pushed?: [number, number];
  god?: GodId;
  reason?: WinReason;
  /** a dome that sealed a level-3 a rival worker on level 2 was next to */
  blocked?: boolean;
}

export type WinReason = "climb" | "pan" | "lastStanding" | "turnLimit";
export type Phase = "draft" | "place" | "play" | "gameOver";

export interface SantoriniState {
  playerCount: number;
  options: SantoriniOptions;
  phase: Phase;
  /** seat on turn */
  turn: SeatIndex;
  /** seat that places and plays first (seeded) */
  first: SeatIndex;
  /** bumps on every applied action — actions carry it so a stale tap can't land twice */
  step: number;
  /** completed play turns */
  turnCount: number;
  heights: number[];
  domes: boolean[];
  supply: Supply;
  workers: Worker[];
  /** god per side (null = classic) */
  gods: (GodId | null)[];
  draft: { offer: GodId[]; order: number[]; idx: number } | null;
  eliminated: boolean[];
  /** sides in the order they went out */
  outOrder: number[];
  ts: TurnState;
  /** Athena's side whose "no climbing" curse is on everyone else, until its next turn */
  athena: number | null;
  /** board at the start of this turn, for ↩ undo */
  undo: Snapshot | null;
  winnerSide: number | null;
  winReason: WinReason | null;
  /** last move/build for highlights */
  last: { move: { worker: number; from: number; to: number } | null; builds: number[] };
  rng: number;
  seq: number;
  log: LogEntry[];
  statTally: StatTally;
}

export type EngineAction =
  | { type: "pick"; seat: SeatIndex; step: number; god: GodId }
  | { type: "place"; seat: SeatIndex; step: number; cell: number }
  | { type: "move"; seat: SeatIndex; step: number; worker: number; to: number }
  | { type: "hermes"; seat: SeatIndex; step: number; to: [number, number] }
  | { type: "build"; seat: SeatIndex; step: number; worker: number; cell: number; dome: boolean }
  | { type: "skip"; seat: SeatIndex; step: number }
  | { type: "undo"; seat: SeatIndex; step: number }
  | { type: "timeout"; seat: SeatIndex; step: number };

const LOG_KEEP = 80;

export const sideOf = (s: Pick<SantoriniState, "playerCount">, seat: SeatIndex) => (isTeamGame(s.playerCount) ? seat % 2 : seat);
export const sideCount = (s: Pick<SantoriniState, "playerCount">) => sideCountFor(s.playerCount);
export function seatsOfSide(s: Pick<SantoriniState, "playerCount">, side: number): SeatIndex[] {
  return Array.from({ length: s.playerCount }, (_, i) => i).filter((seat) => sideOf(s, seat) === side);
}
export const godOf = (s: Pick<SantoriniState, "gods">, side: number): GodId | null => s.gods[side] ?? null;
export const workersOf = (s: Pick<SantoriniState, "workers">, side: number) => s.workers.filter((w) => w.side === side);

// ───────────────────────── timers ─────────────────────────

export const TIMER_INFO: Record<TimerMode, { label: string; place: number; move: number; build: number }> = {
  blitz: { label: "⚡ 빠르게", place: 20_000, move: 25_000, build: 20_000 },
  normal: { label: "⏱️ 보통", place: 30_000, move: 45_000, build: 30_000 },
  relaxed: { label: "🍵 여유", place: 60_000, move: 90_000, build: 60_000 },
};
export const DRAFT_MS = 40_000;
export const FIRST_ROUND_BONUS_MS = 15_000;

/** Time this client gives the current step (the seat on turn times itself out; the host covers a silent seat). */
export function stepMs(state: SantoriniState): number {
  const t = TIMER_INFO[state.options.timer];
  if (state.phase === "draft") return DRAFT_MS;
  if (state.phase === "place") return t.place;
  const base = state.ts.stage === "move" || state.ts.stage === "move2" ? t.move : t.build;
  return base + (state.turnCount < state.playerCount ? FIRST_ROUND_BONUS_MS : 0);
}

export function isStateSyncStale(current: SantoriniState | null, synced: SantoriniState): boolean {
  if (!current) return false;
  return synced.seq < current.seq;
}

// ───────────────────────── internals ─────────────────────────

/** While searching (bots, completion checks) the engine skips logs and stats — they only matter for the real game. */
let QUIET = 0;

function log(s: SantoriniState, e: Omit<LogEntry, "seq">) {
  s.seq++;
  if (QUIET) return;
  s.log.push({ seq: s.seq, ...e });
  if (s.log.length > LOG_KEEP) s.log.splice(0, s.log.length - LOG_KEEP);
}

function tally(s: SantoriniState, seat: SeatIndex, key: string, by = 1) {
  if (QUIET) return;
  s.statTally = tallyAdd(s.statTally, seat, key, by);
}
function tallyHigh(s: SantoriniState, seat: SeatIndex, key: string, value: number) {
  if (QUIET) return;
  s.statTally = tallyMax(s.statTally, seat, key, value);
}

function nextRandom(s: SantoriniState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

const freshTurn = (): TurnState => ({ stage: "move", worker: null, from: null, movedUp: false, prebuilt: false, firstBuild: null, builder: null, hermes: false });

function clone(state: SantoriniState): SantoriniState {
  return {
    ...state,
    options: { ...state.options },
    heights: [...state.heights],
    domes: [...state.domes],
    supply: { ...state.supply },
    workers: state.workers.map((w) => ({ ...w })),
    gods: [...state.gods],
    draft: state.draft ? { offer: [...state.draft.offer], order: [...state.draft.order], idx: state.draft.idx } : null,
    eliminated: [...state.eliminated],
    outOrder: [...state.outOrder],
    ts: { ...state.ts },
    last: { move: state.last.move ? { ...state.last.move } : null, builds: [...state.last.builds] },
    log: QUIET ? state.log : [...state.log],
  };
}

export function workerAt(s: Pick<SantoriniState, "workers">, cell: number): Worker | null {
  for (const w of s.workers) if (w.cell === cell) return w;
  return null;
}

// ───────────────────────── setup ─────────────────────────

export function startGame(playerCount: number, seed: number, opts?: Partial<SantoriniOptions> | null): SantoriniState {
  const pc = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.round(playerCount)));
  const options = normalizeOptions(opts);
  const sides = sideCountFor(pc);
  const workers: Worker[] = [];
  for (let side = 0; side < sides; side++) for (let k = 0; k < WORKERS_PER_SIDE; k++) workers.push({ id: workers.length, side, cell: null });
  const s: SantoriniState = {
    playerCount: pc,
    options,
    phase: "place",
    turn: 0,
    first: 0,
    step: 1,
    turnCount: 0,
    heights: Array(CELLS).fill(0),
    domes: Array(CELLS).fill(false),
    supply: { ...SUPPLY_START },
    workers,
    gods: Array(sides).fill(null),
    draft: null,
    eliminated: Array(sides).fill(false),
    outOrder: [],
    ts: freshTurn(),
    athena: null,
    undo: null,
    winnerSide: null,
    winReason: null,
    last: { move: null, builds: [] },
    rng: (seed ^ 0x5a7031) | 0,
    seq: 0,
    log: [],
    statTally: {},
  };
  s.first = Math.floor(nextRandom(s) * pc);
  s.turn = s.first;
  if (options.gods === "random") {
    const pool = shuffle([...GOD_IDS], seededRng(seed));
    for (let side = 0; side < sides; side++) s.gods[side] = pool[side];
  } else if (options.gods === "draft") {
    const offer = shuffle([...GOD_IDS], seededRng(seed)).slice(0, sides + 1);
    // the side that plays last picks first; the first player gets what is left
    const playOrder = Array.from({ length: sides }, (_, i) => sideOf(s, (s.first + i) % pc));
    s.draft = { offer, order: [...playOrder].reverse(), idx: 0 };
    s.phase = "draft";
    s.turn = seatsOfSide(s, s.draft.order[0])[0];
  }
  log(s, { kind: "turn", seat: s.turn });
  return s;
}

// ───────────────────────── rule helpers ─────────────────────────

/** Athena's curse: this side may not move up right now. */
export function climbBlocked(s: SantoriniState, side: number): boolean {
  return s.athena !== null && s.athena !== side && !s.eliminated[s.athena];
}

function buildLevelOk(s: SantoriniState, h: number, dome: boolean): boolean {
  if (dome) return s.supply.dome > 0;
  if (h === 0) return s.supply.l1 > 0;
  if (h === 1) return s.supply.l2 > 0;
  if (h === 2) return s.supply.l3 > 0;
  return false;
}

export interface MoveOption {
  worker: number;
  to: number;
  /** Apollo: the rival worker that will take our old cell */
  swap?: number;
  /** Minotaur: [rival worker, cell it is pushed to] */
  push?: [number, number];
}

/** Every single step the given worker may take right now (stage move/move2). */
export function moveOptions(s: SantoriniState, workerId: number): MoveOption[] {
  const w = s.workers[workerId];
  if (!w || w.cell === null) return [];
  const side = w.side;
  const god = godOf(s, side);
  const ts = s.ts;
  if (ts.stage === "move2" && ts.worker !== workerId) return [];
  if (ts.prebuilt && ts.worker !== workerId) return [];
  const from = w.cell;
  const h0 = s.heights[from];
  const noUp = climbBlocked(s, side) || ts.prebuilt;
  const out: MoveOption[] = [];
  for (const n of ADJ[from]) {
    if (s.domes[n]) continue;
    const hn = s.heights[n];
    if (hn > h0 + 1 || (noUp && hn > h0)) continue;
    if (ts.stage === "move2" && n === ts.from) continue;
    const occ = workerAt(s, n);
    if (!occ) {
      out.push({ worker: workerId, to: n });
      continue;
    }
    if (occ.side === side || ts.stage === "move2") continue;
    if (god === "apollo") out.push({ worker: workerId, to: n, swap: occ.id });
    else if (god === "minotaur") {
      const p = cellAt(rowOf(n) + (rowOf(n) - rowOf(from)), colOf(n) + (colOf(n) - colOf(from)));
      if (p >= 0 && !s.domes[p] && !workerAt(s, p)) out.push({ worker: workerId, to: n, push: [occ.id, p] });
    }
  }
  return out;
}

/** Hermes: every cell this worker can walk to without changing level (including staying put). */
export function hermesReach(s: SantoriniState, workerId: number): number[] {
  const w = s.workers[workerId];
  if (!w || w.cell === null) return [];
  const h = s.heights[w.cell];
  const seen = new Set([w.cell]);
  const queue = [w.cell];
  while (queue.length) {
    const c = queue.shift()!;
    for (const n of ADJ[c]) {
      if (seen.has(n) || s.domes[n] || s.heights[n] !== h || workerAt(s, n)) continue;
      seen.add(n);
      queue.push(n);
    }
  }
  return [...seen].sort((a, b) => a - b);
}

export interface BuildOption {
  worker: number;
  cell: number;
  dome: boolean;
}

/** Builds open to the seat on turn right now (stage build/build2, or Prometheus before moving). */
export function buildOptions(s: SantoriniState): BuildOption[] {
  const side = sideOf(s, s.turn);
  const god = godOf(s, side);
  const ts = s.ts;
  let builders: number[];
  if (ts.stage === "move") {
    if (god !== "prometheus" || ts.prebuilt) return [];
    builders = workersOf(s, side).filter((w) => w.cell !== null).map((w) => w.id);
  } else if (ts.stage === "build") builders = ts.hermes ? workersOf(s, side).filter((w) => w.cell !== null).map((w) => w.id) : ts.worker !== null ? [ts.worker] : [];
  else if (ts.stage === "build2") builders = ts.builder !== null ? [ts.builder] : [];
  else return [];
  const out: BuildOption[] = [];
  for (const b of builders) {
    const from = s.workers[b].cell;
    if (from === null) continue;
    for (const n of ADJ[from]) {
      if (s.domes[n] || workerAt(s, n)) continue;
      if (ts.stage === "build2" && god === "demeter" && n === ts.firstBuild) continue;
      if (ts.stage === "build2" && god === "hephaestus" && n !== ts.firstBuild) continue;
      const h = s.heights[n];
      if (h < 3) {
        if (buildLevelOk(s, h, false) && !(ts.stage === "build2" && god === "hephaestus" && h >= 3)) out.push({ worker: b, cell: n, dome: false });
        if (god === "atlas" && ts.stage === "build" && buildLevelOk(s, h, true)) out.push({ worker: b, cell: n, dome: true });
      } else if (ts.stage !== "build2" || god !== "hephaestus") {
        if (buildLevelOk(s, h, true)) out.push({ worker: b, cell: n, dome: true });
      }
    }
  }
  return out;
}

const canSkip = (s: SantoriniState) => s.phase === "play" && (s.ts.stage === "move2" || s.ts.stage === "build2");

/** Micro actions the seat on turn could send now, before checking that the turn can still be finished. */
function rawActions(s: SantoriniState, hermesCombos = true): EngineAction[] {
  const seat = s.turn;
  const step = s.step;
  if (s.phase === "gameOver") return [];
  if (s.phase === "draft") return s.draft ? s.draft.offer.map((god) => ({ type: "pick", seat, step, god })) : [];
  if (s.phase === "place") {
    const out: EngineAction[] = [];
    for (let c = 0; c < CELLS; c++) if (!workerAt(s, c)) out.push({ type: "place", seat, step, cell: c });
    return out;
  }
  const side = sideOf(s, seat);
  const out: EngineAction[] = [];
  const ts = s.ts;
  if (ts.stage === "move" || ts.stage === "move2") {
    for (const w of workersOf(s, side)) for (const m of moveOptions(s, w.id)) out.push({ type: "move", seat, step, worker: m.worker, to: m.to });
    if (ts.stage === "move") for (const b of buildOptions(s)) out.push({ type: "build", seat, step, worker: b.worker, cell: b.cell, dome: b.dome });
    if (ts.stage === "move" && godOf(s, side) === "hermes" && !ts.prebuilt) {
      const ws = workersOf(s, side);
      if (ws.length === 2 && ws.every((w) => w.cell !== null)) {
        const [a, b] = ws;
        const ra = hermesReach(s, a.id);
        const rb = hermesReach(s, b.id);
        if (hermesCombos) {
          for (const x of ra) for (const y of rb) if (x !== y) out.push({ type: "hermes", seat, step, to: [x, y] });
        } else {
          // search shortcut: one worker walks, the other stays (and "nobody walks")
          out.push({ type: "hermes", seat, step, to: [a.cell!, b.cell!] });
          for (const x of ra) if (x !== a.cell && x !== b.cell) out.push({ type: "hermes", seat, step, to: [x, b.cell!] });
          for (const y of rb) if (y !== b.cell && y !== a.cell) out.push({ type: "hermes", seat, step, to: [a.cell!, y] });
        }
      }
    }
  } else {
    for (const b of buildOptions(s)) out.push({ type: "build", seat, step, worker: b.worker, cell: b.cell, dome: b.dome });
  }
  if (canSkip(s)) out.push({ type: "skip", seat, step });
  return out;
}

/**
 * Can the turn still be finished from this mid-turn position? Never executes
 * a turn-ending build (that would start the next seat's turn and recurse into
 * the future) — it only checks that some build would be open.
 */
function finishable(t: SantoriniState, depth = 0): boolean {
  if (t.phase === "gameOver") return true;
  if (t.phase !== "play" || depth > 4) return false;
  const st = t.ts.stage;
  if (st === "build2") return true; // may always stop after the first build
  if (st === "build") return buildOptions(t).length > 0;
  if (st === "move2") {
    const skipped = clone(t);
    skipped.ts = { ...t.ts, stage: "build" };
    if (buildOptions(skipped).length > 0) return true;
  }
  for (const a of rawActions(t, false)) {
    if (a.type === "skip") continue;
    const u = exec(clone(t), a);
    if (finishable(u, depth + 1)) return true;
  }
  return false;
}

/** Applies `a` and reports whether the turn can still be completed (or the game is decided). */
function leadsToCompletion(s: SantoriniState, a: EngineAction): boolean {
  QUIET++;
  try {
    const t = exec(clone(s), a);
    return turnSettled(s, t) || finishable(t);
  } finally {
    QUIET--;
  }
}

const turnSettled = (before: SantoriniState, after: SantoriniState) => after.phase === "gameOver" || after.turnCount !== before.turnCount || after.phase !== before.phase;

/**
 * Every action `seat` may submit right now. Play-phase actions are only offered
 * when the turn can still be finished after them (a move that leaves nothing to
 * build is never offered). Undo/timeout are not listed (they're not "moves").
 */
export function getValidMoves(state: SantoriniState, seat: SeatIndex): EngineAction[] {
  if (state.phase === "gameOver" || seat !== state.turn) return [];
  const raw = rawActions(state);
  if (state.phase !== "play") return raw;
  return raw.filter((a) => leadsToCompletion(state, a));
}

/** The seat on turn has at least one way to finish this turn. */
export function canAct(state: SantoriniState): boolean {
  if (state.phase !== "play") return state.phase !== "gameOver";
  QUIET++;
  try {
    return finishable(state);
  } finally {
    QUIET--;
  }
}

export const canUndo = (s: SantoriniState) => s.phase === "play" && !!s.undo && (s.ts.stage !== "move" || s.ts.prebuilt);

function sameAction(a: EngineAction, b: EngineAction): boolean {
  if (a.type !== b.type) return false;
  switch (a.type) {
    case "pick":
      return a.god === (b as typeof a).god;
    case "place":
      return a.cell === (b as typeof a).cell;
    case "move":
      return a.worker === (b as typeof a).worker && a.to === (b as typeof a).to;
    case "hermes":
      return a.to[0] === (b as typeof a).to[0] && a.to[1] === (b as typeof a).to[1];
    case "build":
      return a.worker === (b as typeof a).worker && a.cell === (b as typeof a).cell && a.dome === (b as typeof a).dome;
    default:
      return true;
  }
}

export function isLegal(state: SantoriniState, a: EngineAction): boolean {
  if (state.phase === "gameOver" || a.step !== state.step || a.seat !== state.turn) return false;
  if (a.type === "timeout") return true;
  if (a.type === "undo") return canUndo(state);
  if (a.type === "hermes") {
    if (state.phase !== "play" || state.ts.stage !== "move" || godOf(state, sideOf(state, a.seat)) !== "hermes") return false;
    const ws = workersOf(state, sideOf(state, a.seat));
    if (ws.length !== 2 || !Array.isArray(a.to) || a.to[0] === a.to[1]) return false;
    if (!hermesReach(state, ws[0].id).includes(a.to[0]) || !hermesReach(state, ws[1].id).includes(a.to[1])) return false;
    return leadsToCompletion(state, a);
  }
  const raw = rawActions(state, false);
  if (!raw.some((b) => sameAction(a, b))) return false;
  return state.phase !== "play" || leadsToCompletion(state, a);
}

// ───────────────────────── apply ─────────────────────────

export function applyAction(state: SantoriniState, action: EngineAction): SantoriniState {
  if (!isLegal(state, action)) return state;
  const s = clone(state);
  if (action.type === "timeout") {
    s.step++;
    log(s, { kind: "timeout", seat: action.seat, side: sideOf(s, action.seat) });
    tally(s, action.seat, "timeouts");
    autoFinish(s);
    return s;
  }
  return exec(s, action);
}

/** Search-side apply: no legality check, no logs or stats. */
export function applyQuiet(state: SantoriniState, action: EngineAction): SantoriniState {
  QUIET++;
  try {
    return exec(clone(state), action);
  } finally {
    QUIET--;
  }
}

/** Mutates `s` (already a clone). */
function exec(s: SantoriniState, a: EngineAction): SantoriniState {
  s.step++;
  switch (a.type) {
    case "pick":
      doPick(s, a.god);
      break;
    case "place":
      doPlace(s, a.cell);
      break;
    case "move":
      doMove(s, a.worker, a.to);
      break;
    case "hermes":
      doHermes(s, a.to);
      break;
    case "build":
      doBuild(s, a.worker, a.cell, a.dome);
      break;
    case "skip":
      log(s, { kind: "skip", seat: s.turn, side: sideOf(s, s.turn) });
      if (s.ts.stage === "move2") s.ts.stage = "build";
      else endTurn(s);
      break;
    case "undo":
      doUndo(s);
      break;
    case "timeout":
      autoFinish(s);
      break;
  }
  return s;
}

function doPick(s: SantoriniState, god: GodId) {
  const d = s.draft!;
  const side = d.order[d.idx];
  s.gods[side] = god;
  d.offer = d.offer.filter((g) => g !== god);
  log(s, { kind: "pick", seat: s.turn, side, god });
  d.idx++;
  if (d.idx >= d.order.length) {
    s.draft = null;
    s.phase = "place";
    s.turn = s.first;
  } else s.turn = seatsOfSide(s, d.order[d.idx])[0];
  log(s, { kind: "turn", seat: s.turn });
}

function doPlace(s: SantoriniState, cell: number) {
  const side = sideOf(s, s.turn);
  const w = s.workers.find((x) => x.side === side && x.cell === null)!;
  w.cell = cell;
  log(s, { kind: "place", seat: s.turn, side, worker: w.id, cell });
  if (s.workers.some((x) => x.side === side && x.cell === null)) return;
  // next seat (in turn order) whose side still has workers to place
  for (let i = 1; i <= s.playerCount; i++) {
    const seat = (s.turn + i) % s.playerCount;
    if (s.workers.some((x) => x.side === sideOf(s, seat) && x.cell === null)) {
      s.turn = seat;
      log(s, { kind: "turn", seat });
      return;
    }
  }
  s.phase = "play";
  s.turn = s.first;
  beginTurn(s);
}

function snapshot(s: SantoriniState): Snapshot {
  return { heights: [...s.heights], domes: [...s.domes], cells: s.workers.map((w) => w.cell), supply: { ...s.supply }, ts: { ...s.ts }, statTally: s.statTally };
}

function beginTurn(s: SantoriniState) {
  const side = sideOf(s, s.turn);
  if (s.athena === side) s.athena = null;
  s.ts = freshTurn();
  s.undo = QUIET ? null : snapshot(s);
  log(s, { kind: "turn", seat: s.turn, side });
  if (!canAct(s)) eliminate(s, side);
}

function doUndo(s: SantoriniState) {
  const u = s.undo!;
  s.heights = [...u.heights];
  s.domes = [...u.domes];
  s.workers.forEach((w, i) => (w.cell = u.cells[i]));
  s.supply = { ...u.supply };
  s.ts = { ...u.ts };
  s.statTally = u.statTally;
  s.last = { move: null, builds: [] };
  log(s, { kind: "undo", seat: s.turn, side: sideOf(s, s.turn) });
}

function doMove(s: SantoriniState, workerId: number, to: number) {
  const seat = s.turn;
  const side = sideOf(s, seat);
  const god = godOf(s, side);
  const opt = moveOptions(s, workerId).find((m) => m.to === to)!;
  const w = s.workers[workerId];
  const from = w.cell!;
  const h0 = s.heights[from];
  const h1 = s.heights[to];
  if (opt.swap !== undefined) s.workers[opt.swap].cell = from;
  if (opt.push) s.workers[opt.push[0]].cell = opt.push[1];
  w.cell = to;
  const first = s.ts.stage === "move";
  if (first) s.ts.from = from;
  s.ts.worker = workerId;
  if (h1 > h0) s.ts.movedUp = true;
  s.last = { move: { worker: workerId, from: first ? from : (s.last.move?.from ?? from), to }, builds: s.ts.prebuilt ? s.last.builds : [] };
  log(s, { kind: "move", seat, side, worker: workerId, from, to, up: h1 > h0, swapped: opt.swap, pushed: opt.push, god: opt.swap !== undefined || opt.push ? god! : undefined });
  tally(s, seat, "moves");
  if (h1 > h0) tally(s, seat, "climbs");
  tallyHigh(s, seat, "maxHeight", h1);
  if (opt.swap !== undefined) tally(s, seat, "swaps");
  if (opt.push) tally(s, seat, "pushes");
  if (!first) tally(s, seat, "doubleMoves");
  if (h1 === 3 && h0 < 3) return win(s, side, "climb");
  if (god === "pan" && h0 - h1 >= 2) return win(s, side, "pan");
  s.ts.stage = first && god === "artemis" ? "move2" : "build";
}

function doHermes(s: SantoriniState, to: [number, number]) {
  const seat = s.turn;
  const side = sideOf(s, seat);
  const ws = workersOf(s, side);
  const walks: [number, number][] = ws.map((w, i) => [w.cell!, to[i]]);
  ws.forEach((w, i) => (w.cell = to[i]));
  s.ts.hermes = true;
  s.ts.stage = "build";
  const moved = walks.find(([a, b]) => a !== b);
  s.last = { move: moved ? { worker: ws[walks.indexOf(moved)].id, from: moved[0], to: moved[1] } : null, builds: [] };
  log(s, { kind: "hermes", seat, side, walks, god: "hermes" });
  tally(s, seat, "hermesMoves");
}

function doBuild(s: SantoriniState, workerId: number, cell: number, dome: boolean) {
  const seat = s.turn;
  const side = sideOf(s, seat);
  const god = godOf(s, side);
  const ts = s.ts;
  const h = s.heights[cell];
  if (dome) {
    s.domes[cell] = true;
    s.supply.dome--;
  } else {
    s.heights[cell] = h + 1;
    if (h === 0) s.supply.l1--;
    else if (h === 1) s.supply.l2--;
    else s.supply.l3--;
  }
  // a dome on a level 3 that a rival worker standing on level 2 could have climbed
  const blocked = dome && h === 3 && ADJ[cell].some((n) => {
    const w = workerAt(s, n);
    return !!w && w.side !== side && s.heights[n] === 2;
  });
  log(s, { kind: "build", seat, side, worker: workerId, cell, level: dome ? 4 : h + 1, dome, blocked, god: dome && h < 3 ? "atlas" : undefined });
  tally(s, seat, "builds");
  if (dome) tally(s, seat, "domes");
  if (dome && h === 3) tally(s, seat, "towers");
  if (dome && h < 3) tally(s, seat, "atlasDomes");
  if (blocked) tally(s, seat, "blocks");
  s.last = ts.stage === "move" ? { move: null, builds: [cell] } : { move: s.last.move, builds: [...s.last.builds, cell] };

  if (ts.stage === "move") {
    // Prometheus builds first; the same worker must now move without climbing
    ts.prebuilt = true;
    ts.worker = workerId;
    tally(s, seat, "prebuilds");
    return;
  }
  if (ts.stage === "build") {
    ts.firstBuild = cell;
    ts.builder = workerId;
    if (god === "demeter" || god === "hephaestus") {
      ts.stage = "build2";
      if (buildOptions(s).length) return;
    }
    endTurn(s);
    return;
  }
  // build2
  tally(s, seat, "doubleBuilds");
  endTurn(s);
}

function win(s: SantoriniState, side: number, reason: WinReason) {
  s.winnerSide = side;
  s.winReason = reason;
  log(s, { kind: "win", seat: s.turn, side, reason, god: reason === "pan" ? "pan" : undefined });
  if (reason === "pan") tally(s, s.turn, "panWins");
  endGame(s);
}

function endTurn(s: SantoriniState) {
  const side = sideOf(s, s.turn);
  if (godOf(s, side) === "athena" && s.ts.movedUp) s.athena = side;
  s.turnCount++;
  tally(s, s.turn, "turns");
  if (s.turnCount >= MAX_TURNS) {
    s.winReason = "turnLimit";
    endGame(s);
    return;
  }
  advance(s);
}

/** Passes the turn to the next seat whose side is still in. */
function advance(s: SantoriniState) {
  for (let i = 1; i <= s.playerCount; i++) {
    const seat = (s.turn + i) % s.playerCount;
    if (s.eliminated[sideOf(s, seat)]) continue;
    s.turn = seat;
    s.ts = freshTurn();
    beginTurn(s);
    return;
  }
  endGame(s);
}

function eliminate(s: SantoriniState, side: number) {
  s.eliminated[side] = true;
  s.outOrder.push(side);
  for (const w of s.workers) if (w.side === side) w.cell = null;
  if (s.athena === side) s.athena = null;
  log(s, { kind: "out", seat: s.turn, side });
  const alive = s.eliminated.map((e, i) => (e ? -1 : i)).filter((i) => i >= 0);
  if (alive.length <= 1) {
    if (alive.length === 1) {
      s.winnerSide = alive[0];
      s.winReason = "lastStanding";
      log(s, { kind: "win", seat: seatsOfSide(s, alive[0])[0], side: alive[0], reason: "lastStanding" });
    }
    endGame(s);
    return;
  }
  advance(s);
}

function endGame(s: SantoriniState) {
  s.phase = "gameOver";
  s.undo = null;
  log(s, { kind: "end", seat: -1, side: s.winnerSide ?? undefined, reason: s.winReason ?? undefined });
  if (QUIET) return;
  for (const r of computeRankings(s)) {
    if (r.rank === 1) {
      tally(s, r.seat, "gamesWon");
      if (s.gods[r.side]) tally(s, r.seat, "godWins");
    }
  }
}

// ───────────────────────── timeout autoplay ─────────────────────────

/** Finishes the current step for a seat that ran out of time with the engine's quick one-turn evaluation (deterministic). */
function autoFinish(s: SantoriniState) {
  if (s.phase === "draft") {
    const d = s.draft!;
    const best = [...d.offer].sort((a, b) => GOD_IDS.indexOf(a) - GOD_IDS.indexOf(b))[0];
    doPick(s, best);
    return;
  }
  if (s.phase === "place") {
    doPlace(s, bestPlacement(s));
    return;
  }
  if (s.phase !== "play") return;
  const plan = bestTurnGreedy(s);
  if (!plan) return;
  for (const a of plan) {
    exec(s, { ...a, step: s.step } as EngineAction);
    if (s.phase !== "play") break;
  }
}

/** Free cell closest to the middle, away from rivals already placed. */
export function bestPlacement(s: SantoriniState): number {
  const side = sideOf(s, s.turn);
  let best = -1;
  let bestScore = -Infinity;
  for (let c = 0; c < CELLS; c++) {
    if (workerAt(s, c)) continue;
    let score = CENTRALITY[c] * 10;
    for (const n of ADJ[c]) {
      const w = workerAt(s, n);
      if (w && w.side === side) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

// ───────────────────────── whole-turn enumeration & evaluation (bots, hints, timeouts) ─────────────────────────

export interface TurnPlan {
  actions: EngineAction[];
  end: SantoriniState;
}

/** Board fingerprint for de-duplicating turns that end in the same position. */
export function boardKey(s: SantoriniState): string {
  let k = `${s.phase}|${s.turn}|${s.athena}|${s.winnerSide}|`;
  for (let c = 0; c < CELLS; c++) k += s.domes[c] ? "D" : s.heights[c];
  k += "|";
  for (const w of s.workers) k += `${w.cell ?? "x"},`;
  return k;
}

/**
 * Every distinct way the seat on turn can finish the current turn from here
 * (from a mid-turn stage too). Hermes is searched with one walker at a time.
 */
export function enumerateTurns(state: SantoriniState, limit = 3000): TurnPlan[] {
  if (state.phase !== "play") return [];
  const out: TurnPlan[] = [];
  const seen = new Set<string>();
  QUIET++;
  try {
    const walk = (s: SantoriniState, acts: EngineAction[]) => {
      if (out.length >= limit) return;
      for (const a of rawActions(s, false)) {
        const t = exec(clone(s), a);
        const next = [...acts, a];
        if (turnSettled(state, t)) {
          const key = boardKey(t);
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({ actions: next, end: t });
        } else walk(t, next);
      }
    };
    walk(state, []);
  } finally {
    QUIET--;
  }
  return out;
}

export interface EvalWeights {
  height: readonly number[];
  mobility: number;
  climb: number;
  threat: number;
  centre: number;
}
export const FULL_WEIGHTS: EvalWeights = { height: [0, 30, 90, 200], mobility: 3, climb: 8, threat: 140, centre: 6 };
export const WIN_SCORE = 1_000_000;

function sideScore(s: SantoriniState, side: number, w: EvalWeights): number {
  if (s.eliminated[side]) return -WIN_SCORE / 10;
  let score = 0;
  const noUp = climbBlocked(s, side);
  for (const wk of s.workers) {
    if (wk.side !== side || wk.cell === null) continue;
    const c = wk.cell;
    const h = s.heights[c];
    score += w.height[h] + CENTRALITY[c] * w.centre;
    let threats = 0;
    for (const n of ADJ[c]) {
      if (s.domes[n] || workerAt(s, n)) continue;
      const hn = s.heights[n];
      if (hn <= h + 1) score += w.mobility;
      if (hn === h + 1 && !noUp) score += w.climb * (hn);
      if (h === 2 && hn === 3) threats++;
    }
    if (threats) score += w.threat * Math.min(threats, 2);
  }
  return score;
}

/** Static evaluation from `side`'s point of view (the rivals' best score is subtracted). */
export function evaluate(s: SantoriniState, side: number, w: EvalWeights = FULL_WEIGHTS): number {
  if (s.phase === "gameOver") {
    if (s.winnerSide === side) return WIN_SCORE;
    if (s.winnerSide !== null) return -WIN_SCORE;
    return 0;
  }
  if (s.eliminated[side]) return -WIN_SCORE;
  const mine = sideScore(s, side, w);
  let rivals = 0;
  let n = 0;
  for (let o = 0; o < s.eliminated.length; o++) {
    if (o === side || s.eliminated[o]) continue;
    rivals += sideScore(s, o, w);
    n++;
  }
  // a rival about to move with a winning step open is close to a loss
  const next = sideOf(s, s.turn);
  if (next !== side && hasWinningMove(s)) return -WIN_SCORE / 2;
  if (next === side && hasWinningMove(s)) return WIN_SCORE / 2;
  return mine - (n ? rivals / Math.sqrt(n) : 0);
}

/** The seat on turn can win with its next move. */
export function hasWinningMove(s: SantoriniState): boolean {
  if (s.phase !== "play") return false;
  const side = sideOf(s, s.turn);
  const god = godOf(s, side);
  const noUp = climbBlocked(s, side);
  for (const w of s.workers) {
    if (w.side !== side || w.cell === null) continue;
    const h = s.heights[w.cell];
    for (const n of ADJ[w.cell]) {
      if (s.domes[n]) continue;
      const hn = s.heights[n];
      const occ = workerAt(s, n);
      if (occ && (occ.side === side || (god !== "apollo" && god !== "minotaur"))) continue;
      if (occ && god === "minotaur") {
        const p = cellAt(rowOf(n) + (rowOf(n) - rowOf(w.cell)), colOf(n) + (colOf(n) - colOf(w.cell)));
        if (p < 0 || s.domes[p] || workerAt(s, p)) continue;
      }
      if (hn === 3 && h === 2 && !noUp) return true;
      if (god === "pan" && h - hn >= 2) return true;
    }
  }
  return false;
}

/** Best whole turn by a one-turn look (timeouts and Lv.1-3 base). Deterministic. */
export function bestTurnGreedy(s: SantoriniState): EngineAction[] | null {
  const plans = enumerateTurns(s, 1500);
  if (!plans.length) return null;
  const side = sideOf(s, s.turn);
  let best = plans[0];
  let bestScore = -Infinity;
  for (const p of plans) {
    const v = evaluate(p.end, side);
    if (v > bestScore) {
      bestScore = v;
      best = p;
    }
  }
  return best.actions;
}

// ───────────────────────── results ─────────────────────────

export interface RankedSeat {
  seat: SeatIndex;
  side: number;
  rank: number;
  /** highest level a worker of this side stands on */
  height: number;
}

/** Winner 1st; sides still in (not winning) share the next rank; then sides out, the latest out first. Teammates share a rank. */
export function computeRankings(state: SantoriniState): RankedSeat[] {
  const sides = Array.from({ length: sideCount(state) }, (_, i) => i);
  const height = (side: number) => Math.max(0, ...state.workers.filter((w) => w.side === side && w.cell !== null).map((w) => state.heights[w.cell!]));
  const tier = (side: number) => {
    if (state.winnerSide === side) return 0;
    if (!state.eliminated[side]) return state.winnerSide === null ? 0 : 1;
    return 2 + (state.outOrder.length - 1 - state.outOrder.indexOf(side));
  };
  const order = [...sides].sort((a, b) => tier(a) - tier(b) || a - b);
  const rankOf = new Map<number, number>();
  order.forEach((side, i) => {
    const prev = order[i - 1];
    rankOf.set(side, prev !== undefined && tier(prev) === tier(side) ? rankOf.get(prev)! : i + 1);
  });
  return Array.from({ length: state.playerCount }, (_, seat) => {
    const side = sideOf(state, seat);
    return { seat, side, rank: rankOf.get(side)!, height: height(side) };
  }).sort((a, b) => a.rank - b.rank || a.seat - b.seat);
}

/** Which seats the clock is waiting on (one at a time). */
export function pendingSeats(state: SantoriniState): SeatIndex[] {
  return state.phase === "gameOver" ? [] : [state.turn];
}

/** Count of blocks/domes still in the box, for the supply panel. */
export function blocksOnBoard(s: SantoriniState): number {
  return SUPPLY_START.l1 - s.supply.l1 + (SUPPLY_START.l2 - s.supply.l2) + (SUPPLY_START.l3 - s.supply.l3) + (SUPPLY_START.dome - s.supply.dome);
}
