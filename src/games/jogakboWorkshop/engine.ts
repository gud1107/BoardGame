import { seededRng, shuffle } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 조각보 공방 (Jogakbo Workshop) — original 2-4p pattern-drafting puzzle.
 * Rules: boardGameRule/조각보공방/조각보공방.md.
 *
 * Fabric scraps in the five 오방색 colours sit in baskets. On your turn take
 * every scrap of one colour from one basket (the rest slide to the shared
 * leftover tray) or every scrap of one colour from the tray (the first to do
 * that each round takes the 🧵 thread: −1 point, but starts next round).
 * Put them on one of your five sewing lines (line r holds r+1 scraps of one
 * colour); what doesn't fit drops to the floor for penalty points at round
 * end. A line that fills is sewn onto your 5×5 jogakbo right away: you pick
 * the cell in that row (each colour once per row and once per column) and
 * score 1 + its filled neighbours, plus row/column/colour bonuses. Each line
 * can be sewn only once per round. When someone finishes a jogakbo row, the
 * round is played out and two shared commission bonuses are scored.
 * Pure + deterministic for lockstep: all randomness is `state.rng`.
 */

export type SeatIndex = number;
export type Color = 0 | 1 | 2 | 3 | 4;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const SIZE = 5;
export const PER_COLOR = 20;
export const BASKET_SIZE = 4;
export const BASKETS: Record<number, number> = { 2: 5, 3: 7, 4: 9 };
export const basketCount = (playerCount: number) => BASKETS[playerCount] ?? 2 * playerCount + 1;
/** penalty for the 1st, 2nd, … scrap on the floor; scraps past the last slot cost nothing more */
export const FLOOR_PENALTY = [1, 1, 2, 2, 2, 3, 3] as const;
export const THREAD_PENALTY = 1;
export const ROW_BONUS = 3;
export const COL_BONUS = 4;
export const COLOR_BONUS = 5;
/** hard stop so a stalled table still ends */
export const ROUND_CAP = 10;
export const TURN_MS = 30_000;
export const FIRST_ROUND_MS = 40_000;
export const stepMs = (state: { round: number }) => (state.round === 1 ? FIRST_ROUND_MS : TURN_MS);

export const COLOR_IDS: readonly Color[] = [0, 1, 2, 3, 4];
export const COLORS: Record<Color, { key: string; name: string; full: string; emoji: string; shape: string; fill: string; ink: string }> = {
  0: { key: "blue", name: "청", full: "쪽빛 청", emoji: "🟦", shape: "●", fill: "#2563eb", ink: "#dbeafe" },
  1: { key: "red", name: "적", full: "다홍 적", emoji: "🟥", shape: "▲", fill: "#dc2626", ink: "#fee2e2" },
  2: { key: "yellow", name: "황", full: "치자 황", emoji: "🟨", shape: "■", fill: "#eab308", ink: "#422006" },
  3: { key: "white", name: "백", full: "무명 백", emoji: "⬜", shape: "◆", fill: "#f1f5f9", ink: "#334155" },
  4: { key: "black", name: "흑", full: "먹빛 흑", emoji: "⬛", shape: "★", fill: "#1f2937", ink: "#e5e7eb" },
};

export type CommissionId = "corners" | "cross" | "diagonal" | "border" | "heart" | "columns";
export const COMMISSIONS: Record<CommissionId, { name: string; emoji: string; desc: string; points: number }> = {
  corners: { name: "네 귀퉁이", emoji: "📐", desc: "네 모서리 칸을 모두 채우기", points: 4 },
  cross: { name: "열십자", emoji: "➕", desc: "가운데 가로줄과 세로줄을 모두 채우기", points: 6 },
  diagonal: { name: "빗금 한 줄", emoji: "↘️", desc: "대각선 한 줄(5칸)을 다 채우기", points: 5 },
  border: { name: "테두리 감침", emoji: "🔲", desc: "바깥 테두리 16칸 중 12칸 이상 채우기", points: 5 },
  heart: { name: "가운데 꽃", emoji: "🌸", desc: "가운데 3×3 아홉 칸을 모두 채우기", points: 6 },
  columns: { name: "세로 두 줄", emoji: "🎋", desc: "세로줄 2개 이상 완성하기", points: 5 },
};
export const COMMISSION_IDS = Object.keys(COMMISSIONS) as CommissionId[];
export const COMMISSIONS_PER_GAME = 2;

export type Quilt = (Color | null)[][];

export interface Line {
  color: Color | null;
  n: number;
}

export interface PlayerState {
  lines: Line[];
  quilt: Quilt;
  floor: Color[];
  /** lines already sewn this round (locked until the next round) */
  sewn: boolean[];
  score: number;
}

export type Phase = "play" | "gameOver";
export type LogKind = "round" | "turn" | "take" | "thread" | "sew" | "bonus" | "floor" | "stuck" | "commission" | "timeout" | "end";
export interface LogEntry {
  seq: number;
  kind: LogKind;
  seat: SeatIndex;
  round?: number;
  n?: number;
  color?: Color;
  line?: number;
  row?: number;
  col?: number;
  points?: number;
  /** bonus: "row" | "col" | "color"; commission: its id */
  what?: string;
  /** take: -1 tray, else basket index */
  source?: number;
}

export interface JogakboState {
  playerCount: number;
  phase: Phase;
  round: number;
  /** bumps on every applied action — actions carry it so a stale tap can't land twice */
  step: number;
  /** bumps once per turn (the turn clock keys on it) */
  turnNo: number;
  /** who started this round */
  firstSeat: SeatIndex;
  turn: SeatIndex;
  players: PlayerState[];
  baskets: Color[][];
  /** the shared leftover tray */
  center: Color[];
  /** the 🧵 thread is still on the tray this round */
  threadInCenter: boolean;
  /** who took the thread (starts next round) */
  nextFirst: SeatIndex | null;
  bag: Color[];
  box: Color[];
  commissions: CommissionId[];
  /** a line just filled: the turn seat must pick the cell to sew it to */
  sewing: { line: number; color: Color } | null;
  /** someone finished a jogakbo row: the game ends with this round */
  lastRound: boolean;
  rng: number;
  seq: number;
  log: LogEntry[];
  statTally: StatTally;
}

export type EngineAction =
  | { type: "take"; seat: SeatIndex; step: number; source: number; color: Color; line: number }
  | { type: "sew"; seat: SeatIndex; step: number; col: number }
  | { type: "timeout"; seat: SeatIndex; step: number };

const LOG_KEEP = 160;

export function isStateSyncStale(current: JogakboState | null, synced: JogakboState): boolean {
  if (!current) return false;
  return synced.seq < current.seq;
}

function log(s: JogakboState, e: Omit<LogEntry, "seq">) {
  s.seq++;
  s.log.push({ seq: s.seq, ...e });
  if (s.log.length > LOG_KEEP) s.log.splice(0, s.log.length - LOG_KEEP);
}

/** next random number from the state's stream (mulberry32 stepping) */
function rand(s: JogakboState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

export const lineCap = (line: number) => line + 1;
const emptyQuilt = (): Quilt => Array.from({ length: SIZE }, () => Array<Color | null>(SIZE).fill(null));

function fillBaskets(s: JogakboState) {
  s.baskets = Array.from({ length: basketCount(s.playerCount) }, () => {
    const b: Color[] = [];
    while (b.length < BASKET_SIZE) {
      if (!s.bag.length) {
        if (!s.box.length) break;
        s.bag = shuffle(s.box, () => rand(s));
        s.box = [];
      }
      b.push(s.bag.pop()!);
    }
    return b.sort((a, c) => a - c);
  });
}

function beginTurn(s: JogakboState) {
  s.turnNo++;
  log(s, { kind: "turn", seat: s.turn, round: s.round });
}

export function startGame(playerCount: number, seed: number): JogakboState {
  const rng = seededRng((seed ^ 0x51a7c0de) | 0);
  const bag = shuffle(
    COLOR_IDS.flatMap((c) => Array.from({ length: PER_COLOR }, () => c)),
    rng,
  );
  const commissions = shuffle([...COMMISSION_IDS], rng).slice(0, COMMISSIONS_PER_GAME);
  const firstSeat = Math.floor(rng() * playerCount);
  const s: JogakboState = {
    playerCount,
    phase: "play",
    round: 1,
    step: 1,
    turnNo: 0,
    firstSeat,
    turn: firstSeat,
    players: Array.from({ length: playerCount }, () => ({
      lines: Array.from({ length: SIZE }, () => ({ color: null, n: 0 })),
      quilt: emptyQuilt(),
      floor: [],
      sewn: Array<boolean>(SIZE).fill(false),
      score: 0,
    })),
    baskets: [],
    center: [],
    threadInCenter: true,
    nextFirst: null,
    bag,
    box: [],
    commissions,
    sewing: null,
    lastRound: false,
    rng: (seed ^ 0x2f6e2b1d) | 0,
    seq: 0,
    log: [],
    statTally: {},
  };
  fillBaskets(s);
  log(s, { kind: "round", seat: -1, round: 1 });
  beginTurn(s);
  return s;
}

function clone(state: JogakboState): JogakboState {
  return {
    ...state,
    players: state.players.map((p) => ({ ...p, lines: p.lines.map((l) => ({ ...l })), quilt: p.quilt.map((r) => [...r]), floor: [...p.floor], sewn: [...p.sewn] })),
    baskets: state.baskets.map((b) => [...b]),
    center: [...state.center],
    bag: [...state.bag],
    box: [...state.box],
    sewing: state.sewing ? { ...state.sewing } : null,
    log: [...state.log],
  };
}

export function pendingSeats(state: JogakboState): SeatIndex[] {
  return state.phase === "play" ? [state.turn] : [];
}

// ───────────────────────── placement rules ─────────────────────────

/** Columns of jogakbo row `row` where `color` may be sewn (empty, colour not yet in that row or column). */
export function legalCols(quilt: Quilt, row: number, color: Color): number[] {
  if (quilt[row].includes(color)) return [];
  const out: number[] = [];
  for (let c = 0; c < SIZE; c++) if (quilt[row][c] === null && !quilt.some((r) => r[c] === color)) out.push(c);
  return out;
}

/** May `color` go onto sewing line `line` right now? */
export function canHold(p: PlayerState, line: number, color: Color): boolean {
  if (line < 0 || line >= SIZE || p.sewn[line]) return false;
  const l = p.lines[line];
  if (l.n >= lineCap(line)) return false;
  if (l.color !== null && l.color !== color) return false;
  return legalCols(p.quilt, line, color).length > 0;
}

export const sourceOf = (state: JogakboState, source: number): Color[] | null => (source === -1 ? state.center : (state.baskets[source] ?? null));
export const takeCount = (state: JogakboState, source: number, color: Color): number => sourceOf(state, source)?.filter((c) => c === color).length ?? 0;

/** Lines (and -1 for the floor) a take of `color` may target. */
export function legalLines(state: JogakboState, seat: SeatIndex, color: Color): number[] {
  const p = state.players[seat];
  const out: number[] = [];
  for (let l = 0; l < SIZE; l++) if (canHold(p, l, color)) out.push(l);
  out.push(-1);
  return out;
}

export function isLegal(state: JogakboState, a: EngineAction): boolean {
  if (state.phase !== "play") return false;
  if (a.step !== state.step || a.seat !== state.turn) return false;
  switch (a.type) {
    case "timeout":
      return true;
    case "take": {
      if (state.sewing) return false;
      if (!Number.isInteger(a.source) || !COLOR_IDS.includes(a.color) || !Number.isInteger(a.line)) return false;
      if (takeCount(state, a.source, a.color) <= 0) return false;
      return a.line === -1 || canHold(state.players[a.seat], a.line, a.color);
    }
    case "sew": {
      if (!state.sewing || !Number.isInteger(a.col)) return false;
      return legalCols(state.players[a.seat].quilt, state.sewing.line, state.sewing.color).includes(a.col);
    }
    default:
      return false;
  }
}

export function applyAction(state: JogakboState, action: EngineAction): JogakboState {
  if (!isLegal(state, action)) return state;
  const s = clone(state);
  s.step++;
  switch (action.type) {
    case "take":
      doTake(s, action.source, action.color, action.line);
      if (!s.sewing) endTurn(s);
      break;
    case "sew":
      doSew(s, action.col);
      endTurn(s);
      break;
    case "timeout":
      log(s, { kind: "timeout", seat: action.seat });
      if (!s.sewing) {
        const t = bestTake(s, s.turn);
        doTake(s, t.source, t.color, t.line);
      }
      if (s.sewing) doSew(s, bestCol(s.players[s.turn], s.sewing.line, s.sewing.color, s.commissions));
      endTurn(s);
      break;
  }
  return s;
}

function doTake(s: JogakboState, source: number, color: Color, line: number) {
  const seat = s.turn;
  const p = s.players[seat];
  const from = source === -1 ? s.center : s.baskets[source];
  const taken = from.filter((c) => c === color);
  const rest = from.filter((c) => c !== color);
  if (source === -1) {
    s.center = rest;
    if (s.threadInCenter) {
      s.threadInCenter = false;
      s.nextFirst = seat;
      p.score = Math.max(0, p.score - THREAD_PENALTY);
      s.statTally = tallyAdd(s.statTally, seat, "threads");
      log(s, { kind: "thread", seat });
    }
  } else {
    s.baskets[source] = [];
    s.center.push(...rest);
    s.center.sort((a, c) => a - c);
  }
  let over = taken.length;
  if (line >= 0) {
    const l = p.lines[line];
    const put = Math.min(taken.length, lineCap(line) - l.n);
    l.color = color;
    l.n += put;
    over -= put;
    if (l.n >= lineCap(line)) s.sewing = { line, color };
  }
  if (over > 0) {
    p.floor.push(...Array.from({ length: over }, () => color));
    s.statTally = tallyAdd(s.statTally, seat, "dropped", over);
  }
  s.statTally = tallyAdd(s.statTally, seat, "taken", taken.length);
  s.statTally = tallyMax(s.statTally, seat, "maxTake", taken.length);
  log(s, { kind: "take", seat, color, n: taken.length, line, source });
}

/** Points sewing `color` at (row, col) would score right now (neighbours + bonuses). */
export function sewPoints(quilt: Quilt, row: number, col: number, color: Color): { points: number; neighbours: number; row: boolean; col: boolean; color: boolean } {
  let neighbours = 0;
  for (const [dr, dc] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const r = row + dr;
    const c = col + dc;
    if (r >= 0 && r < SIZE && c >= 0 && c < SIZE && quilt[r][c] !== null) neighbours++;
  }
  const rowDone = quilt[row].every((v, c) => c === col || v !== null);
  const colDone = quilt.every((r, ri) => ri === row || r[col] !== null);
  const colorDone = quilt.reduce((a, r) => a + r.filter((v) => v === color).length, 0) === SIZE - 1;
  const points = 1 + neighbours + (rowDone ? ROW_BONUS : 0) + (colDone ? COL_BONUS : 0) + (colorDone ? COLOR_BONUS : 0);
  return { points, neighbours, row: rowDone, col: colDone, color: colorDone };
}

function doSew(s: JogakboState, col: number) {
  const seat = s.turn;
  const p = s.players[seat];
  const { line, color } = s.sewing!;
  const sp = sewPoints(p.quilt, line, col, color);
  p.quilt[line][col] = color;
  p.score += sp.points;
  s.box.push(...Array.from({ length: p.lines[line].n - 1 }, () => color));
  p.lines[line] = { color: null, n: 0 };
  p.sewn[line] = true;
  s.sewing = null;
  s.statTally = tallyAdd(s.statTally, seat, "sews");
  s.statTally = tallyMax(s.statTally, seat, "maxSew", sp.points);
  log(s, { kind: "sew", seat, color, row: line, col, points: sp.points, n: sp.neighbours });
  if (sp.row) {
    s.statTally = tallyAdd(s.statTally, seat, "rowsDone");
    log(s, { kind: "bonus", seat, what: "row", points: ROW_BONUS, row: line });
    if (!s.lastRound) s.lastRound = true;
  }
  if (sp.col) {
    s.statTally = tallyAdd(s.statTally, seat, "colsDone");
    log(s, { kind: "bonus", seat, what: "col", points: COL_BONUS, col });
  }
  if (sp.color) {
    s.statTally = tallyAdd(s.statTally, seat, "colorsDone");
    log(s, { kind: "bonus", seat, what: "color", points: COLOR_BONUS, color });
  }
}

const roundOver = (s: JogakboState) => s.baskets.every((b) => b.length === 0) && s.center.length === 0;

function endTurn(s: JogakboState) {
  if (roundOver(s)) {
    endRound(s);
    return;
  }
  s.turn = (s.turn + 1) % s.playerCount;
  beginTurn(s);
}

export const floorPenalty = (count: number) => FLOOR_PENALTY.slice(0, Math.min(count, FLOOR_PENALTY.length)).reduce((a, b) => a + b, 0);

function endRound(s: JogakboState) {
  s.players.forEach((p, seat) => {
    if (p.floor.length) {
      const pen = floorPenalty(p.floor.length);
      p.score = Math.max(0, p.score - pen);
      s.statTally = tallyAdd(s.statTally, seat, "floorPenalty", pen);
      log(s, { kind: "floor", seat, n: p.floor.length, points: -pen });
      s.box.push(...p.floor);
      p.floor = [];
    } else {
      s.statTally = tallyAdd(s.statTally, seat, "cleanRounds");
    }
    // a half-filled line whose colour no longer fits anywhere in its row is unpicked
    p.lines.forEach((l, i) => {
      if (l.color !== null && l.n > 0 && legalCols(p.quilt, i, l.color).length === 0) {
        s.box.push(...Array.from({ length: l.n }, () => l.color as Color));
        log(s, { kind: "stuck", seat, line: i, color: l.color, n: l.n });
        p.lines[i] = { color: null, n: 0 };
      }
    });
    p.sewn = Array<boolean>(SIZE).fill(false);
  });
  if (s.lastRound || s.round >= ROUND_CAP) {
    s.phase = "gameOver";
    scoreCommissions(s);
    log(s, { kind: "end", seat: -1, round: s.round });
    finishStats(s);
    return;
  }
  s.round++;
  s.firstSeat = s.nextFirst ?? s.firstSeat;
  s.nextFirst = null;
  s.threadInCenter = true;
  fillBaskets(s);
  log(s, { kind: "round", seat: -1, round: s.round });
  if (roundOver(s)) {
    // the bag and the box ran dry — nothing left to draft
    s.phase = "gameOver";
    scoreCommissions(s);
    log(s, { kind: "end", seat: -1, round: s.round });
    finishStats(s);
    return;
  }
  s.turn = s.firstSeat;
  beginTurn(s);
}

// ───────────────────────── commissions & ranking ─────────────────────────

const filled = (q: Quilt, r: number, c: number) => q[r][c] !== null;
export const rowComplete = (q: Quilt, r: number) => q[r].every((v) => v !== null);
export const colComplete = (q: Quilt, c: number) => q.every((r) => r[c] !== null);
const BORDER: [number, number][] = [];
for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) if (r === 0 || c === 0 || r === SIZE - 1 || c === SIZE - 1) BORDER.push([r, c]);

/** How far a quilt is towards a commission: [done, needed]. */
export function commissionProgress(q: Quilt, id: CommissionId): [number, number] {
  const L = SIZE - 1;
  switch (id) {
    case "corners":
      return [[filled(q, 0, 0), filled(q, 0, L), filled(q, L, 0), filled(q, L, L)].filter(Boolean).length, 4];
    case "cross": {
      const m = Math.floor(SIZE / 2);
      let n = 0;
      for (let i = 0; i < SIZE; i++) {
        if (filled(q, m, i)) n++;
        if (i !== m && filled(q, i, m)) n++;
      }
      return [n, 2 * SIZE - 1];
    }
    case "diagonal": {
      let a = 0;
      let b = 0;
      for (let i = 0; i < SIZE; i++) {
        if (filled(q, i, i)) a++;
        if (filled(q, i, L - i)) b++;
      }
      return [Math.max(a, b), SIZE];
    }
    case "border":
      return [Math.min(12, BORDER.filter(([r, c]) => filled(q, r, c)).length), 12];
    case "heart": {
      let n = 0;
      for (let r = 1; r < SIZE - 1; r++) for (let c = 1; c < SIZE - 1; c++) if (filled(q, r, c)) n++;
      return [n, 9];
    }
    case "columns": {
      let n = 0;
      for (let c = 0; c < SIZE; c++) if (colComplete(q, c)) n++;
      return [Math.min(2, n), 2];
    }
  }
}
export const commissionMet = (q: Quilt, id: CommissionId) => {
  const [d, n] = commissionProgress(q, id);
  return d >= n;
};

function scoreCommissions(s: JogakboState) {
  s.players.forEach((p, seat) => {
    for (const id of s.commissions) {
      if (!commissionMet(p.quilt, id)) continue;
      p.score += COMMISSIONS[id].points;
      s.statTally = tallyAdd(s.statTally, seat, "commissions");
      log(s, { kind: "commission", seat, what: id, points: COMMISSIONS[id].points });
    }
  });
}

export const completeRows = (q: Quilt) => q.filter((_, r) => rowComplete(q, r)).length;
export const filledCells = (q: Quilt) => q.reduce((a, r) => a + r.filter((v) => v !== null).length, 0);

function finishStats(s: JogakboState) {
  const ranks = computeRankings(s);
  s.players.forEach((p, seat) => {
    s.statTally = tallyMax(s.statTally, seat, "maxScore", p.score);
    s.statTally = tallyMax(s.statTally, seat, "maxCells", filledCells(p.quilt));
    if (ranks.find((r) => r.seat === seat)?.rank === 1) s.statTally = tallyAdd(s.statTally, seat, "gamesWon");
  });
}

export interface RankedSeat {
  seat: SeatIndex;
  rank: number;
  score: number;
  rows: number;
}

/** Most points wins; ties break on finished jogakbo rows, then share the rank. */
export function computeRankings(state: JogakboState): RankedSeat[] {
  const rows = state.players.map((p, seat) => ({ seat, score: p.score, rows: completeRows(p.quilt), rank: 0 }));
  rows.sort((a, b) => b.score - a.score || b.rows - a.rows || a.seat - b.seat);
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    r.rank = prev && prev.score === r.score && prev.rows === r.rows ? prev.rank : i + 1;
  });
  return rows;
}

// ───────────────────────── judgement (bots, 💡 hints, timeouts) ─────────────────────────

/** A sewing cell's worth beyond its points: commission cells, and keeping the colour placeable later. */
function cellValue(quilt: Quilt, row: number, col: number, color: Color, commissions: readonly CommissionId[]): number {
  let v = sewPoints(quilt, row, col, color).points;
  const q = quilt.map((r) => [...r]);
  const before = commissions.map((id) => commissionProgress(q, id));
  q[row][col] = color;
  commissions.forEach((id, i) => {
    const [d, n] = commissionProgress(q, id);
    if (d > before[i][0]) v += (COMMISSIONS[id].points / n) * 0.8 * (d >= n ? 1.5 : 1);
  });
  // leave room for this column's other colours: count colours still placeable somewhere in it
  let flex = 0;
  for (let r = 0; r < SIZE; r++) if (r !== row && q[r][col] === null) flex += COLOR_IDS.filter((c) => !q[r].includes(c) && !q.some((rr) => rr[col] === c)).length;
  return v + flex * 0.02;
}

/** The best cell to sew `color` into row `row`. */
export function bestCol(p: PlayerState, row: number, color: Color, commissions: readonly CommissionId[]): number {
  const cols = legalCols(p.quilt, row, color);
  let best = cols[0];
  let bestV = -Infinity;
  for (const c of cols) {
    const v = cellValue(p.quilt, row, c, color, commissions);
    if (v > bestV) {
      bestV = v;
      best = c;
    }
  }
  return best;
}

export interface TakeOption {
  source: number;
  color: Color;
  line: number;
  v: number;
}

/** Scraps of `color` still out there this round (baskets + tray), not counting `skipSource`. */
function supplyOf(state: JogakboState, color: Color, skipSource: number): number {
  let n = state.center.filter((c) => c === color).length * (skipSource === -1 ? 0 : 1);
  state.baskets.forEach((b, i) => {
    if (i !== skipSource) n += b.filter((c) => c === color).length;
  });
  return n;
}

/** Rough worth of one take for `seat` (bots and 💡). */
export function takeValue(state: JogakboState, seat: SeatIndex, source: number, color: Color, line: number): number {
  const p = state.players[seat];
  const cnt = takeCount(state, source, color);
  let v = 0;
  if (source === -1 && state.threadInCenter) v -= THREAD_PENALTY - 0.35;
  let over = cnt;
  if (line >= 0) {
    const l = p.lines[line];
    const cap = lineCap(line);
    const put = Math.min(cnt, cap - l.n);
    over -= put;
    const best = bestCol(p, line, color, state.commissions);
    const sewV = cellValue(p.quilt, line, best, color, state.commissions);
    if (l.n + put >= cap) {
      v += sewV + 0.4;
    } else {
      // a half line: worth its share of the sew, less if the round may end before it fills
      const need = cap - l.n - put;
      const supply = supplyOf(state, color, source);
      const odds = supply >= need + 2 ? 0.75 : supply >= need ? 0.55 : 0.35;
      v += sewV * ((l.n + put) / cap) * odds - (l.n === 0 ? 0.15 * cap : 0);
    }
  }
  const base = p.floor.length;
  v -= floorPenalty(base + over) - floorPenalty(base);
  if (line === -1) v -= 0.1 * cnt;
  return v;
}

export function takeOptions(state: JogakboState, seat: SeatIndex): TakeOption[] {
  const out: TakeOption[] = [];
  const sources = [-1, ...state.baskets.map((_, i) => i)];
  for (const source of sources) {
    const src = sourceOf(state, source)!;
    for (const color of COLOR_IDS) {
      if (!src.includes(color)) continue;
      for (const line of legalLines(state, seat, color)) out.push({ source, color, line, v: takeValue(state, seat, source, color, line) });
    }
  }
  return out.sort((a, b) => b.v - a.v || a.source - b.source || a.color - b.color || a.line - b.line);
}

export function bestTake(state: JogakboState, seat: SeatIndex): TakeOption {
  return takeOptions(state, seat)[0];
}

export type Plan = { type: "take"; source: number; color: Color; line: number } | { type: "sew"; col: number };

/** The deterministic next step of a sensible turn. */
export function planStep(state: JogakboState, seat: SeatIndex): Plan {
  if (state.sewing) return { type: "sew", col: bestCol(state.players[seat], state.sewing.line, state.sewing.color, state.commissions) };
  const t = bestTake(state, seat);
  return { type: "take", source: t.source, color: t.color, line: t.line };
}

export const planToAction = (state: JogakboState, seat: SeatIndex, plan: Plan): EngineAction => ({ ...plan, seat, step: state.step }) as EngineAction;
