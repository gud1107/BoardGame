import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 한양 성곽 잇기 (Hanyang Walls) — original 2-5p tile-laying game.
 * Rules: boardGameRule/한양성곽잇기/한양성곽잇기.md.
 *
 * Square tiles show stone-walled 마을 (districts), 길 (roads) and 빈터
 * (open ground) on their four edges. Everyone holds two tiles face up and
 * on their turn lays one so every touching edge matches. There are no
 * meeples: every tile you lay counts as 1 공사 기여 (contribution) in each
 * district/road it is part of, and you may plant one of your 3 깃발
 * (banners) on a feature of the tile you just laid for +2 more. When a
 * feature is closed (no open edge left) the top contributor(s) take its full
 * value and the next level takes half; banners in it come back. When the
 * bag and every hand are empty, unfinished features pay a smaller value to
 * their leader only. Pure + deterministic for lockstep: all randomness is
 * `state.rng`.
 */

export type SeatIndex = number;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 5;
export const HAND_SIZE = 2;
export const BANNERS = 3;
export const BANNER_WEIGHT = 2;
/** tiles in the bag by player count (the start tile is extra) — self-play tuned, rulebook §7 */
export const BAG_SIZE: Record<number, number> = { 2: 50, 3: 60, 4: 64, 5: 65 };
export const bagSizeFor = (playerCount: number) => BAG_SIZE[playerCount] ?? 67;
export const FIRST_TURN_MS = 60_000;
export const TURN_MS = 40_000;
export const stepMs = (state: { turnNo: number; playerCount: number }) => (state.turnNo <= state.playerCount ? FIRST_TURN_MS : TURN_MS);

/** score values (rulebook §5) */
export const VALUE = {
  wallTile: 2,
  market: 2,
  roadTile: 1,
  /** unfinished at the end, leader only */
  wallTileOpen: 1,
  marketOpen: 1,
} as const;

/** edge types: W 성곽 마을, R 길, F 빈터 — clockwise N, E, S, W */
export type Edge = "W" | "R" | "F";
export type SegKind = "wall" | "road";
export const DIRS: readonly [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

export type TileKind =
  | "C4m"
  | "C3"
  | "C3m"
  | "C3r"
  | "C3rm"
  | "C2a"
  | "C2am"
  | "C2ar"
  | "C2arm"
  | "C2o"
  | "C2om"
  | "C2s"
  | "C2c"
  | "C1"
  | "C1rs"
  | "C1rl"
  | "C1rr"
  | "C1j"
  | "Rs"
  | "Rc"
  | "Rj"
  | "Rx"
  | "R1";

export interface Seg {
  kind: SegKind;
  edges: number[];
}
export interface TileDef {
  kind: TileKind;
  edges: [Edge, Edge, Edge, Edge];
  segs: Seg[];
  market?: boolean;
  count: number;
}

const T = (kind: TileKind, edges: string, segs: [SegKind, number[]][], count: number, market = false): TileDef => ({
  kind,
  edges: edges.split("") as [Edge, Edge, Edge, Edge],
  segs: segs.map(([k, e]) => ({ kind: k, edges: e })),
  market,
  count,
});
const w = (...e: number[]): [SegKind, number[]] => ["wall", e];
const r = (...e: number[]): [SegKind, number[]] => ["road", e];

/** 67 bag tiles + the start tile (rulebook §2). A district with 🏮 has its market on its biggest wall segment. */
export const TILES: Record<TileKind, TileDef> = {
  C4m: T("C4m", "WWWW", [w(0, 1, 2, 3)], 1, true),
  C3: T("C3", "WWFW", [w(0, 1, 3)], 3),
  C3m: T("C3m", "WWFW", [w(0, 1, 3)], 1, true),
  C3r: T("C3r", "WWRW", [w(0, 1, 3), r(2)], 2),
  C3rm: T("C3rm", "WWRW", [w(0, 1, 3), r(2)], 1, true),
  C2a: T("C2a", "WWFF", [w(0, 1)], 3),
  C2am: T("C2am", "WWFF", [w(0, 1)], 2, true),
  C2ar: T("C2ar", "WWRR", [w(0, 1), r(2, 3)], 3),
  C2arm: T("C2arm", "WWRR", [w(0, 1), r(2, 3)], 2, true),
  C2o: T("C2o", "WFWF", [w(0, 2)], 2),
  C2om: T("C2om", "WFWF", [w(0, 2)], 1, true),
  C2s: T("C2s", "WFWF", [w(0), w(2)], 3),
  C2c: T("C2c", "WWFF", [w(0), w(1)], 2),
  C1: T("C1", "WFFF", [w(0)], 5),
  C1rs: T("C1rs", "WRFR", [w(0), r(1, 3)], 3),
  C1rl: T("C1rl", "WFRR", [w(0), r(2, 3)], 3),
  C1rr: T("C1rr", "WRRF", [w(0), r(1, 2)], 3),
  C1j: T("C1j", "WRRR", [w(0), r(1), r(2), r(3)], 3),
  Rs: T("Rs", "RFRF", [r(0, 2)], 8),
  Rc: T("Rc", "FFRR", [r(2, 3)], 9),
  Rj: T("Rj", "FRRR", [r(1), r(2), r(3)], 4),
  Rx: T("Rx", "RRRR", [r(0), r(1), r(2), r(3)], 1),
  R1: T("R1", "FFRF", [r(2)], 2),
};
export const TILE_KINDS = Object.keys(TILES) as TileKind[];
export const START_TILE: TileKind = "C1rs";
export const TOTAL_TILES = TILE_KINDS.reduce((a, k) => a + TILES[k].count, 0);

export interface PlacedTile {
  kind: TileKind;
  rot: number;
  x: number;
  y: number;
  /** who laid it (-1 = the start tile) */
  seat: SeatIndex;
  /** banner planted on segment `seg` of this tile */
  banner?: { seat: SeatIndex; seg: number };
}

/** edge type on side `d` of a placed tile */
export const edgeAt = (kind: TileKind, rot: number, d: number): Edge => TILES[kind].edges[(d - rot + 4) % 4];
/** the segment's edges after rotation */
export const segEdges = (kind: TileKind, rot: number, seg: number): number[] => TILES[kind].segs[seg].edges.map((e) => (e + rot) % 4);
export const segIndexAt = (kind: TileKind, rot: number, d: number): number => TILES[kind].segs.findIndex((s) => s.edges.some((e) => (e + rot) % 4 === d));
/** which segment carries the 🏮 market (the biggest wall) */
export function marketSeg(kind: TileKind): number {
  const def = TILES[kind];
  if (!def.market) return -1;
  let best = -1;
  def.segs.forEach((s, i) => {
    if (s.kind === "wall" && (best < 0 || s.edges.length > def.segs[best].edges.length)) best = i;
  });
  return best;
}

export const cellKey = (x: number, y: number) => `${x},${y}`;
export function cellMap(board: readonly PlacedTile[]): Map<string, number> {
  const m = new Map<string, number>();
  board.forEach((t, i) => m.set(cellKey(t.x, t.y), i));
  return m;
}

// ───────────────────────── features ─────────────────────────

export interface Feature {
  id: number;
  kind: SegKind;
  /** distinct tile indexes */
  tiles: number[];
  markets: number;
  openEdges: number;
  /** contribution per seat (tiles laid + banners × 2) */
  contrib: number[];
  banners: { tile: number; seat: SeatIndex }[];
  complete: boolean;
}
export interface FeatureMap {
  features: Feature[];
  /** feature id for tile i, segment j */
  of: number[][];
}

/** Union-find over every (tile, segment), then per-feature totals. */
export function computeFeatures(board: readonly PlacedTile[], playerCount: number, cells: Map<string, number> = cellMap(board)): FeatureMap {
  const parent: number[] = [];
  const node = (t: number, s: number) => t * 4 + s;
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  board.forEach((t, i) => TILES[t.kind].segs.forEach((_, j) => (parent[node(i, j)] = node(i, j))));
  const open = new Map<number, number>();
  board.forEach((t, i) => {
    TILES[t.kind].segs.forEach((_, j) => {
      for (const d of segEdges(t.kind, t.rot, j)) {
        const nb = cells.get(cellKey(t.x + DIRS[d][0], t.y + DIRS[d][1]));
        if (nb === undefined) {
          open.set(node(i, j), (open.get(node(i, j)) ?? 0) + 1);
          continue;
        }
        const o = board[nb];
        const k = segIndexAt(o.kind, o.rot, (d + 2) % 4);
        if (k < 0) continue;
        const a = find(node(i, j));
        const b = find(node(nb, k));
        if (a !== b) parent[a] = b;
      }
    });
  });
  const byRoot = new Map<number, Feature>();
  const of: number[][] = board.map(() => []);
  const features: Feature[] = [];
  board.forEach((t, i) => {
    const def = TILES[t.kind];
    const ms = marketSeg(t.kind);
    def.segs.forEach((seg, j) => {
      const root = find(node(i, j));
      let f = byRoot.get(root);
      if (!f) {
        f = { id: features.length, kind: seg.kind, tiles: [], markets: 0, openEdges: 0, contrib: Array(playerCount).fill(0), banners: [], complete: false };
        byRoot.set(root, f);
        features.push(f);
      }
      of[i][j] = f.id;
      if (!f.tiles.includes(i)) {
        f.tiles.push(i);
        if (t.seat >= 0) f.contrib[t.seat] += 1;
      }
      if (ms === j) f.markets++;
      f.openEdges += open.get(node(i, j)) ?? 0;
      if (t.banner && t.banner.seg === j) {
        f.banners.push({ tile: i, seat: t.banner.seat });
        f.contrib[t.banner.seat] += BANNER_WEIGHT;
      }
    });
  });
  for (const f of features) f.complete = f.openEdges === 0;
  return { features, of };
}

/** What a feature pays when closed. */
export const completeValue = (f: Pick<Feature, "kind" | "tiles" | "markets">) => (f.kind === "wall" ? f.tiles.length * VALUE.wallTile + f.markets * VALUE.market : f.tiles.length * VALUE.roadTile);
/** What an unfinished feature pays its leader at the end. */
export const openValue = (f: Pick<Feature, "kind" | "tiles" | "markets">) => (f.kind === "wall" ? f.tiles.length * VALUE.wallTileOpen + f.markets * VALUE.marketOpen : Math.floor(f.tiles.length / 2));

/** Points per seat for a feature: top contributors get `value`; on a closed feature the next level gets half. */
export function payouts(contrib: readonly number[], value: number, complete: boolean): number[] {
  const out = contrib.map(() => 0);
  const levels = [...new Set(contrib.filter((c) => c > 0))].sort((a, b) => b - a);
  if (!levels.length || value <= 0) return out;
  contrib.forEach((c, seat) => {
    if (c === levels[0]) out[seat] = value;
    else if (complete && levels.length > 1 && c === levels[1]) out[seat] = Math.floor(value / 2);
  });
  return out;
}

/** Banners a seat still holds (banners on unfinished features are out on the board). */
export function bannersLeft(board: readonly PlacedTile[], fm: FeatureMap, seat: SeatIndex): number {
  let out = 0;
  board.forEach((t, i) => {
    if (t.banner && t.banner.seat === seat && !fm.features[fm.of[i][t.banner.seg]].complete) out++;
  });
  return BANNERS - out;
}

// ───────────────────────── state ─────────────────────────

export type Phase = "play" | "gameOver";
export type LogKind = "turn" | "place" | "score" | "discard" | "pass" | "timeout" | "end" | "final";
export interface LogEntry {
  seq: number;
  kind: LogKind;
  seat: SeatIndex;
  n?: number;
  tile?: TileKind;
  feature?: SegKind;
  size?: number;
  banner?: boolean;
}

/** One feature scored by the last action (for the board's FX). */
export interface ScoredFeature {
  kind: SegKind;
  tiles: number[];
  value: number;
  pay: number[];
}

export interface HanyangState {
  playerCount: number;
  phase: Phase;
  /** bumps on every applied action — actions carry it so a stale tap can't land twice */
  step: number;
  /** bumps once per turn (the turn clock keys on it) */
  turnNo: number;
  firstSeat: SeatIndex;
  turn: SeatIndex;
  board: PlacedTile[];
  hands: TileKind[][];
  /** remaining tiles by kind (drawn at random from these counts) */
  bag: Record<TileKind, number>;
  bagLeft: number;
  scores: number[];
  lastPlaced: number;
  lastScored: ScoredFeature[];
  rng: number;
  seq: number;
  log: LogEntry[];
  statTally: StatTally;
}

export type EngineAction =
  | { type: "place"; seat: SeatIndex; step: number; hand: number; x: number; y: number; rot: number; banner: number | null }
  | { type: "timeout"; seat: SeatIndex; step: number };

const LOG_KEEP = 160;

export function isStateSyncStale(current: HanyangState | null, synced: HanyangState): boolean {
  if (!current) return false;
  return synced.seq < current.seq;
}

function log(s: HanyangState, e: Omit<LogEntry, "seq">) {
  s.seq++;
  s.log.push({ seq: s.seq, ...e });
  if (s.log.length > LOG_KEEP) s.log.splice(0, s.log.length - LOG_KEEP);
}

/** next random number from the state's stream (mulberry32 stepping) */
function rand(s: HanyangState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

function drawTile(s: HanyangState): TileKind | null {
  if (s.bagLeft <= 0) return null;
  let pick = Math.floor(rand(s) * s.bagLeft);
  for (const k of TILE_KINDS) {
    if (pick < s.bag[k]) {
      s.bag[k]--;
      s.bagLeft--;
      return k;
    }
    pick -= s.bag[k];
  }
  return null;
}

// ───────────────────────── placement ─────────────────────────

/** Can `kind` at rotation `rot` sit on empty cell (x, y)? (touches the map and every touching edge matches) */
export function fits(board: readonly PlacedTile[], cells: Map<string, number>, kind: TileKind, x: number, y: number, rot: number): boolean {
  if (cells.has(cellKey(x, y))) return false;
  let touches = false;
  for (let d = 0; d < 4; d++) {
    const nb = cells.get(cellKey(x + DIRS[d][0], y + DIRS[d][1]));
    if (nb === undefined) continue;
    touches = true;
    const o = board[nb];
    if (edgeAt(o.kind, o.rot, (d + 2) % 4) !== edgeAt(kind, rot, d)) return false;
  }
  return touches;
}

/** Empty cells next to the map. */
export function frontier(board: readonly PlacedTile[], cells: Map<string, number> = cellMap(board)): [number, number][] {
  const out: [number, number][] = [];
  const seen = new Set<string>();
  for (const t of board) {
    for (const [dx, dy] of DIRS) {
      const k = cellKey(t.x + dx, t.y + dy);
      if (cells.has(k) || seen.has(k)) continue;
      seen.add(k);
      out.push([t.x + dx, t.y + dy]);
    }
  }
  return out;
}

/** Distinct rotations (a symmetric tile only lists the ones that look different). */
export function distinctRots(kind: TileKind): number[] {
  const seen = new Set<string>();
  const out: number[] = [];
  for (let rot = 0; rot < 4; rot++) {
    const sig = [0, 1, 2, 3].map((d) => edgeAt(kind, rot, d)).join("") + "|" + TILES[kind].segs.map((_, j) => segEdges(kind, rot, j).sort().join("")).sort().join("/");
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(rot);
  }
  return out;
}

export interface Spot {
  x: number;
  y: number;
  rot: number;
}
export function legalSpots(board: readonly PlacedTile[], kind: TileKind, cells: Map<string, number> = cellMap(board)): Spot[] {
  const out: Spot[] = [];
  const rots = distinctRots(kind);
  for (const [x, y] of frontier(board, cells)) for (const rot of rots) if (fits(board, cells, kind, x, y, rot)) out.push({ x, y, rot });
  return out;
}
export const canPlaceAnywhere = (board: readonly PlacedTile[], kind: TileKind, cells: Map<string, number> = cellMap(board)) => {
  const rots = distinctRots(kind);
  return frontier(board, cells).some(([x, y]) => rots.some((rot) => fits(board, cells, kind, x, y, rot)));
};

/** Can `seat` plant a banner on segment `seg` of the tile just added at index `tileIdx`? */
export function bannerOk(board: readonly PlacedTile[], fm: FeatureMap, tileIdx: number, seg: number, seat: SeatIndex): boolean {
  const t = board[tileIdx];
  if (!t || seg < 0 || seg >= TILES[t.kind].segs.length) return false;
  const f = fm.features[fm.of[tileIdx][seg]];
  if (f.complete) return false;
  if (f.banners.some((b) => b.seat === seat && b.tile !== tileIdx)) return false;
  // the banner on this very tile doesn't exist yet — count the others
  const out = board.reduce((a, bt, i) => a + (i !== tileIdx && bt.banner && bt.banner.seat === seat && !fm.features[fm.of[i][bt.banner.seg]].complete ? 1 : 0), 0);
  return out < BANNERS;
}

// ───────────────────────── game flow ─────────────────────────

export function startGame(playerCount: number, seed: number): HanyangState {
  const rng = seededRng((seed ^ 0x51a3c0de) | 0);
  const bag = Object.fromEntries(TILE_KINDS.map((k) => [k, TILES[k].count])) as Record<TileKind, number>;
  let bagLeft = TOTAL_TILES;
  // smaller tables play a smaller bag — remove tiles at random
  const target = Math.min(TOTAL_TILES, bagSizeFor(playerCount));
  while (bagLeft > target) {
    let pick = Math.floor(rng() * bagLeft);
    for (const k of TILE_KINDS) {
      if (pick < bag[k]) {
        bag[k]--;
        bagLeft--;
        break;
      }
      pick -= bag[k];
    }
  }
  const s: HanyangState = {
    playerCount,
    phase: "play",
    step: 1,
    turnNo: 0,
    firstSeat: Math.floor(rng() * playerCount),
    turn: 0,
    board: [{ kind: START_TILE, rot: 0, x: 0, y: 0, seat: -1 }],
    hands: Array.from({ length: playerCount }, () => []),
    bag,
    bagLeft,
    scores: Array(playerCount).fill(0),
    lastPlaced: 0,
    lastScored: [],
    rng: (seed ^ 0x2f6b9d13) | 0,
    seq: 0,
    log: [],
    statTally: {},
  };
  for (let i = 0; i < HAND_SIZE; i++) {
    for (let k = 0; k < playerCount; k++) {
      const seat = (s.firstSeat + k) % playerCount;
      const t = drawTile(s);
      if (t) s.hands[seat].push(t);
    }
  }
  s.turn = s.firstSeat;
  beginTurn(s, 0);
  return s;
}

function clone(state: HanyangState): HanyangState {
  return {
    ...state,
    board: state.board.map((t) => (t.banner ? { ...t, banner: { ...t.banner } } : t)),
    hands: state.hands.map((h) => [...h]),
    bag: { ...state.bag },
    scores: [...state.scores],
    lastScored: [],
    log: [...state.log],
  };
}

export function pendingSeats(state: HanyangState): SeatIndex[] {
  return state.phase === "play" ? [state.turn] : [];
}

/**
 * Start `s.turn`'s turn: hand tiles that fit nowhere are swapped for fresh
 * ones; a seat that still has nothing to lay passes. When nobody can lay a
 * tile the game ends. `passes` counts seats skipped in a row.
 */
function beginTurn(s: HanyangState, passes: number) {
  for (let guard = 0; guard <= s.playerCount; guard++) {
    const seat = s.turn;
    const hand = s.hands[seat];
    const cells = cellMap(s.board);
    for (let i = 0; i < hand.length; i++) {
      if (canPlaceAnywhere(s.board, hand[i], cells)) continue;
      log(s, { kind: "discard", seat, tile: hand[i] });
      const fresh = drawTile(s);
      if (fresh) {
        hand[i] = fresh;
        i--;
      } else {
        hand.splice(i, 1);
        i--;
      }
    }
    if (hand.length > 0) {
      s.turnNo++;
      log(s, { kind: "turn", seat });
      return;
    }
    passes++;
    if (s.bagLeft <= 0 && s.hands.every((h) => h.length === 0)) break;
    if (passes >= s.playerCount && s.bagLeft <= 0) break;
    log(s, { kind: "pass", seat });
    s.turn = (seat + 1) % s.playerCount;
  }
  finishGame(s);
}

export function isLegal(state: HanyangState, a: EngineAction): boolean {
  if (state.phase !== "play") return false;
  if (a.step !== state.step || a.seat !== state.turn) return false;
  if (a.type === "timeout") return true;
  if (a.type !== "place") return false;
  const kind = state.hands[a.seat]?.[a.hand];
  if (!kind || !Number.isInteger(a.x) || !Number.isInteger(a.y) || !Number.isInteger(a.rot) || a.rot < 0 || a.rot > 3) return false;
  const cells = cellMap(state.board);
  if (!fits(state.board, cells, kind, a.x, a.y, a.rot)) return false;
  if (a.banner === null) return true;
  if (!Number.isInteger(a.banner)) return false;
  const board = [...state.board, { kind, rot: a.rot, x: a.x, y: a.y, seat: a.seat }];
  return bannerOk(board, computeFeatures(board, state.playerCount), board.length - 1, a.banner, a.seat);
}

export function applyAction(state: HanyangState, action: EngineAction): HanyangState {
  if (!isLegal(state, action)) return state;
  const s = clone(state);
  s.step++;
  if (action.type === "timeout") {
    log(s, { kind: "timeout", seat: action.seat });
    const m = bestMove(s, action.seat);
    if (m) doPlace(s, m, true);
    else {
      // can't happen (a turn only starts with a tile that fits) — pass rather than stall
      s.turn = (action.seat + 1) % s.playerCount;
      beginTurn(s, 0);
    }
  } else {
    doPlace(s, action, false);
  }
  return s;
}

type PlaceArgs = Pick<Extract<EngineAction, { type: "place" }>, "hand" | "x" | "y" | "rot" | "banner">;

function doPlace(s: HanyangState, a: PlaceArgs, timedOut: boolean) {
  const seat = s.turn;
  const kind = s.hands[seat][a.hand];
  s.hands[seat].splice(a.hand, 1);
  const tile: PlacedTile = { kind, rot: a.rot, x: a.x, y: a.y, seat };
  if (a.banner !== null) tile.banner = { seat, seg: a.banner };
  s.board.push(tile);
  const idx = s.board.length - 1;
  s.lastPlaced = idx;
  s.statTally = tallyAdd(s.statTally, seat, "tiles");
  if (!timedOut) s.statTally = tallyAdd(s.statTally, seat, "turns");
  if (a.banner !== null) s.statTally = tallyAdd(s.statTally, seat, "banners");
  log(s, { kind: "place", seat, tile: kind, banner: a.banner !== null });

  // score every feature this tile just closed
  const fm = computeFeatures(s.board, s.playerCount);
  const done = new Set<number>();
  TILES[kind].segs.forEach((_, j) => {
    const f = fm.features[fm.of[idx][j]];
    if (!f.complete || done.has(f.id)) return;
    done.add(f.id);
    const value = completeValue(f);
    const pay = payouts(f.contrib, value, true);
    s.lastScored.push({ kind: f.kind, tiles: [...f.tiles], value, pay });
    pay.forEach((p, ps) => {
      if (p <= 0) return;
      s.scores[ps] += p;
      const top = p === value;
      log(s, { kind: "score", seat: ps, n: p, feature: f.kind, size: f.tiles.length });
      if (top) {
        s.statTally = tallyAdd(s.statTally, ps, f.kind === "wall" ? "walls" : "roads");
        if (f.kind === "wall") s.statTally = tallyMax(s.statTally, ps, "maxWall", f.tiles.length);
        else s.statTally = tallyMax(s.statTally, ps, "maxRoad", f.tiles.length);
        // closed with the leader not the one who laid the most tiles there → banners won it
        if (f.contrib.filter((c) => c === f.contrib[ps]).length === 1 && f.banners.some((b) => b.seat === ps)) s.statTally = tallyAdd(s.statTally, ps, "bannerWins");
      }
      s.statTally = tallyMax(s.statTally, ps, "maxPayout", p);
      s.statTally = tallyAdd(s.statTally, ps, "closedPoints", p);
    });
    // someone else's district that you closed and took over
    if (pay[seat] === value && f.tiles.some((ti) => s.board[ti].seat >= 0 && s.board[ti].seat !== seat) && f.contrib.some((c, cs) => cs !== seat && c > 0)) {
      s.statTally = tallyAdd(s.statTally, seat, "contested");
    }
  });

  const fresh = drawTile(s);
  if (fresh) s.hands[seat].push(fresh);
  s.turn = (seat + 1) % s.playerCount;
  beginTurn(s, 0);
}

function finishGame(s: HanyangState) {
  if (s.phase === "gameOver") return;
  s.phase = "gameOver";
  log(s, { kind: "end", seat: -1 });
  const fm = computeFeatures(s.board, s.playerCount);
  for (const f of fm.features) {
    if (f.complete) continue;
    const value = openValue(f);
    const pay = payouts(f.contrib, value, false);
    pay.forEach((p, ps) => {
      if (p <= 0) return;
      s.scores[ps] += p;
      s.statTally = tallyAdd(s.statTally, ps, "openPoints", p);
      log(s, { kind: "final", seat: ps, n: p, feature: f.kind, size: f.tiles.length });
    });
  }
  const ranks = computeRankings(s);
  s.scores.forEach((sc, seat) => {
    s.statTally = tallyMax(s.statTally, seat, "maxScore", sc);
    if (ranks.find((r) => r.seat === seat)?.rank === 1) s.statTally = tallyAdd(s.statTally, seat, "gamesWon");
  });
}

export interface RankedSeat {
  seat: SeatIndex;
  rank: number;
  score: number;
  closed: number;
}

/** Most points wins; ties break on features won as leader, then share the rank. */
export function computeRankings(state: HanyangState): RankedSeat[] {
  const closed = (seat: number) => (state.statTally[seat]?.walls ?? 0) + (state.statTally[seat]?.roads ?? 0);
  const rows = state.scores.map((score, seat) => ({ seat, score, closed: closed(seat), rank: 0 }));
  rows.sort((a, b) => b.score - a.score || b.closed - a.closed || a.seat - b.seat);
  rows.forEach((row, i) => {
    const prev = rows[i - 1];
    row.rank = prev && prev.score === row.score && prev.closed === row.closed ? prev.rank : i + 1;
  });
  return rows;
}

// ───────────────────────── judgement (bots, 💡 hints, timeouts) ─────────────────────────

export interface Move {
  hand: number;
  x: number;
  y: number;
  rot: number;
  banner: number | null;
}

/** Chance an unfinished feature still gets closed, from its open edges and the tiles left. */
export function closeChance(f: Feature, tilesLeft: number): number {
  const o = f.openEdges;
  const base = o <= 1 ? 0.8 : o === 2 ? 0.6 : o === 3 ? 0.42 : o === 4 ? 0.3 : 0.18;
  const room = Math.min(1, tilesLeft / Math.max(1, o * 5));
  return base * room;
}

/** Points each seat can expect from the board right now (banked score + expected payouts of open features + banners in hand). */
export function projection(board: readonly PlacedTile[], scores: readonly number[], playerCount: number, tilesLeft: number, fm: FeatureMap = computeFeatures(board, playerCount)): number[] {
  const out = [...scores];
  for (const f of fm.features) {
    if (f.complete) continue;
    const p = closeChance(f, tilesLeft);
    const closed = payouts(f.contrib, completeValue(f), true);
    const open = payouts(f.contrib, openValue(f), false);
    for (let seat = 0; seat < playerCount; seat++) out[seat] += p * closed[seat] + (1 - p) * open[seat];
  }
  const bannerWorth = Math.min(2.5, tilesLeft / 10);
  for (let seat = 0; seat < playerCount; seat++) out[seat] += bannersLeft(board, fm, seat) * bannerWorth;
  return out;
}

/** How good a projection is for `seat`: its own points against the field. */
export function edgeFor(proj: readonly number[], seat: SeatIndex): number {
  const others = proj.filter((_, i) => i !== seat);
  if (!others.length) return proj[seat];
  const max = Math.max(...others);
  const avg = others.reduce((a, b) => a + b, 0) / others.length;
  return proj[seat] - 0.55 * max - 0.45 * avg;
}

export interface ScoredMove extends Move {
  v: number;
}

/** Every legal move for `seat` with its value (after-move projection edge). */
export function scoreMoves(state: HanyangState, seat: SeatIndex): ScoredMove[] {
  const out: ScoredMove[] = [];
  const cells = cellMap(state.board);
  const hand = state.hands[seat];
  const tilesLeft = state.bagLeft + state.hands.reduce((a, h) => a + h.length, 0) - 1;
  const seenKinds = new Set<TileKind>();
  hand.forEach((kind, hi) => {
    if (seenKinds.has(kind)) return;
    seenKinds.add(kind);
    for (const sp of legalSpots(state.board, kind, cells)) {
      const board = [...state.board, { kind, rot: sp.rot, x: sp.x, y: sp.y, seat }];
      const idx = board.length - 1;
      const fm = computeFeatures(board, state.playerCount);
      const options: (number | null)[] = [null];
      TILES[kind].segs.forEach((_, j) => {
        if (bannerOk(board, fm, idx, j, seat)) options.push(j);
      });
      for (const banner of options) {
        let b = board;
        let f = fm;
        if (banner !== null) {
          b = [...state.board, { kind, rot: sp.rot, x: sp.x, y: sp.y, seat, banner: { seat, seg: banner } }];
          f = computeFeatures(b, state.playerCount);
        }
        // features closed by this move pay now
        const scores = [...state.scores];
        const done = new Set<number>();
        TILES[kind].segs.forEach((_, j) => {
          const feat = f.features[f.of[idx][j]];
          if (!feat.complete || done.has(feat.id)) return;
          done.add(feat.id);
          payouts(feat.contrib, completeValue(feat), true).forEach((p, ps) => (scores[ps] += p));
        });
        const proj = projection(b, scores, state.playerCount, tilesLeft, f);
        out.push({ hand: hi, x: sp.x, y: sp.y, rot: sp.rot, banner, v: edgeFor(proj, seat) });
      }
    }
  });
  return out;
}

/** The best move by value (deterministic: ties keep the first found). */
export function bestMove(state: HanyangState, seat: SeatIndex): Move | null {
  let best: ScoredMove | null = null;
  for (const m of scoreMoves(state, seat)) if (!best || m.v > best.v + 1e-9) best = m;
  if (!best) return null;
  return { hand: best.hand, x: best.x, y: best.y, rot: best.rot, banner: best.banner };
}

export const moveToAction = (state: HanyangState, seat: SeatIndex, m: Move): EngineAction => ({ type: "place", seat, step: state.step, ...m });
