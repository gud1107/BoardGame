import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 로봇청소기 대소동 (Robo Vacuum Rumble) — original 1-6p programmed-movement game.
 * Rules: boardGameRule/로봇청소기대소동/로봇청소기대소동.md.
 *
 * Every player is a robot vacuum on the same 10×10 house floor. Each round all
 * players secretly put 5 of their 8 hand cards (직진·후진·회전·흡입·회오리 솔) into
 * 5 slots; then the slots run one register at a time for everyone at once —
 * the robot with the EMPTIEST dust bin moves first. Robots shove each other
 * (a shoved robot spills 1 dust), slide on wet floor, ride toy rails, spin on
 * rugs, tangle on socks and tumble down the stairs. Dust only scores once it
 * is emptied into your own ⚡ charging dock.
 *
 * Pure + deterministic for lockstep and the secure server: all randomness
 * comes from `state.rng`, and the registers themselves use none — so any
 * client can replay a resolved round (`beatsOf`) from `last.start` + the
 * revealed programs. `roboView` hides the rng, draw piles, others' hands and
 * this round's programs.
 */

export type Seat = number;
export type Dir = 0 | 1 | 2 | 3; // N E S W

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 6;
export const SIZE = 10;
export const CELLS = SIZE * SIZE;
export const REGISTERS = 5;
export const HAND_SIZE = 8;
export const PROGRAM_SECONDS = [45, 60, 90] as const;
export const ROUND_OPTIONS = [5, 7, 9] as const;

const DR = [-1, 0, 1, 0];
const DC = [0, 1, 0, -1];
export const DIR_ARROW = ["↑", "→", "↓", "←"] as const;
export const DIR_NAME = ["북", "동", "남", "서"] as const;

/** Numbers tuned by self-play (rulebook §9). */
export const TUNING = {
  /** dust bin capacity */
  binCap: 6,
  /** dust units on the floor at the start = base + perSeat × seats */
  dustStartBase: 26,
  dustStartPerSeat: 3,
  /** dust units that blow in after every round = base + perSeat × seats */
  dustRoundBase: 4,
  dustRoundPerSeat: 1,
  /** how strongly dust spawns favour the middle of the room (0 = anywhere) */
  centrePull: 0.35,
  /** the most dust one tile gets from spawning (spills can pile higher) */
  dustTileMax: 3,
  /** a new sock drops while fewer than this many lie around */
  sockTarget: 2,
  /** replay timing at 1× speed — the board plays beats with `replayBeatMs`, the stage timer adds slack */
  replayHoldMs: 900,
  replaySlackMs: 2500,
  replayMaxMs: 45_000,
};

// ───────────────────────── cards ─────────────────────────

export type CardKind = "M1" | "M2" | "M3" | "BK" | "TL" | "TR" | "UT" | "SK" | "SP";

export interface CardInfo {
  name: string;
  short: string;
  icon: string;
  desc: string;
}
export const CARDS: Record<CardKind, CardInfo> = {
  M1: { name: "직진 1", short: "1", icon: "⬆", desc: "바라보는 쪽으로 1칸" },
  M2: { name: "직진 2", short: "2", icon: "⏫", desc: "바라보는 쪽으로 2칸" },
  M3: { name: "직진 3", short: "3", icon: "🚀", desc: "바라보는 쪽으로 3칸" },
  BK: { name: "후진", short: "B", icon: "⬇", desc: "방향은 그대로, 뒤로 1칸" },
  TL: { name: "좌회전", short: "L", icon: "↺", desc: "제자리에서 왼쪽으로 90°" },
  TR: { name: "우회전", short: "R", icon: "↻", desc: "제자리에서 오른쪽으로 90°" },
  UT: { name: "유턴", short: "U", icon: "⟲", desc: "제자리에서 뒤로 돌기" },
  SK: { name: "강력 흡입", short: "S", icon: "🌀", desc: "제자리 + 앞뒤좌우 4칸의 먼지를 한 번에" },
  SP: { name: "회오리 솔", short: "W", icon: "💫", desc: "붙어 있는 로봇을 모두 1칸씩 밀어내기" },
};

/** Every robot's personal 20-card deck (same for everyone). Hand/draw/discard hold indices into this. */
export const DECK: CardKind[] = [
  "M1", "M1", "M1", "M1",
  "M2", "M2", "M2", "M2",
  "M3",
  "BK", "BK",
  "TL", "TL", "TL",
  "TR", "TR", "TR",
  "UT",
  "SK",
  "SP",
];

// ───────────────────────── maps ─────────────────────────

/**
 * Tile codes: `.` floor · `#` furniture · `O` stairs (fall) · `~` wet floor ·
 * `^>v<` toy rail · `R`/`L` spinning rug (right/left) · `s` floor with a sock ·
 * `0`-`5` charging docks. Every map is 180° symmetric so opposite docks are fair.
 */
export interface MapInfo {
  id: MapId;
  name: string;
  emoji: string;
  blurb: string;
  rows: readonly string[];
  /** cat start (row, col) */
  cat: readonly [number, number];
  /** furniture labels: [row, col, emoji] drawn on `#` tiles */
  props: readonly (readonly [number, number, string])[];
}

export type MapId = "living" | "kitchen" | "kids";
export const MAP_IDS: readonly MapId[] = ["living", "kitchen", "kids"];

export const MAPS: Record<MapId, MapInfo> = {
  living: {
    id: "living",
    name: "거실",
    emoji: "🛋️",
    blurb: "한가운데 물 쏟은 자리를 계단 구멍 네 개가 둘러싸요. 먼지는 가운데 많지만 미끄러지면 끝!",
    rows: [
      "..0.##.1..",
      "..........",
      ".#..s...#.",
      ".#..RL..#.",
      "...O~~O..2",
      "5..O~~O...",
      ".#..LR..#.",
      ".#...s..#.",
      "..........",
      "..4.##.3..",
    ],
    cat: [2, 6],
    props: [
      [0, 4, "📺"],
      [0, 5, "📺"],
      [2, 1, "🛋️"],
      [3, 1, "🛋️"],
      [2, 8, "🪴"],
      [3, 8, "🪴"],
      [6, 1, "🪴"],
      [7, 1, "🪴"],
      [6, 8, "🛋️"],
      [7, 8, "🛋️"],
      [9, 4, "🧺"],
      [9, 5, "🧺"],
    ],
  },
  kitchen: {
    id: "kitchen",
    name: "주방",
    emoji: "🍳",
    blurb: "싱크대 앞은 물바다, 식탁 사이로 레일이 지나가요. 미끄러지면 계단까지 직행!",
    rows: [
      "..0....1..",
      ".~~...#...",
      ".~..s.#.L.",
      "...##.....",
      ">>>..O...2",
      "5...O..<<<",
      ".....##...",
      ".L.#.s..~.",
      "...#...~~.",
      "..4....3..",
    ],
    cat: [6, 2],
    props: [
      [1, 6, "🧊"],
      [2, 6, "🧊"],
      [3, 3, "🍽️"],
      [3, 4, "🍽️"],
      [6, 5, "🍽️"],
      [6, 6, "🍽️"],
      [7, 3, "🗑️"],
      [8, 3, "🗑️"],
    ],
  },
  kids: {
    id: "kids",
    name: "아이 방",
    emoji: "🧸",
    blurb: "기찻길 레일이 방을 가로지르고 바닥엔 양말이 수두룩. 주스 쏟은 자리는 미끌!",
    rows: [
      "..0....1..",
      "........s.",
      ".#.v.##.O.",
      ".#.v...R..",
      "...>>>.~.2",
      "5.~.<<<...",
      "..R...^.#.",
      ".O.##.^.#.",
      ".s........",
      "..4....3..",
    ],
    cat: [4, 6],
    props: [
      [2, 1, "🧸"],
      [3, 1, "🧸"],
      [2, 5, "🛏️"],
      [2, 6, "🛏️"],
      [7, 3, "🛏️"],
      [7, 4, "🛏️"],
      [6, 8, "🧱"],
      [7, 8, "🧱"],
    ],
  },
};

export type TileKind = "floor" | "wall" | "hole" | "wet" | "rail" | "rug";
export interface Tile {
  k: TileKind;
  /** rail direction */
  d?: Dir;
  /** rug spin: +1 right, -1 left */
  spin?: 1 | -1;
  /** dock index 0-5 */
  dock?: number;
}

export interface ParsedMap {
  info: MapInfo;
  tiles: Tile[];
  /** dock index → cell */
  dockCells: number[];
  socks: number[];
  cat: number;
  /** all-pairs walking distance (furniture/holes blocked), -1 = unreachable */
  dist: Int16Array;
}

const parsedCache = new Map<MapId, ParsedMap>();

export function parseMap(id: MapId): ParsedMap {
  const hit = parsedCache.get(id);
  if (hit) return hit;
  const info = MAPS[id];
  const tiles: Tile[] = [];
  const dockCells: number[] = [];
  const socks: number[] = [];
  info.rows.forEach((row, r) => {
    for (let c = 0; c < SIZE; c++) {
      const ch = row[c];
      const cell = r * SIZE + c;
      if (ch === "#") tiles.push({ k: "wall" });
      else if (ch === "O") tiles.push({ k: "hole" });
      else if (ch === "~") tiles.push({ k: "wet" });
      else if (ch === "^") tiles.push({ k: "rail", d: 0 });
      else if (ch === ">") tiles.push({ k: "rail", d: 1 });
      else if (ch === "v") tiles.push({ k: "rail", d: 2 });
      else if (ch === "<") tiles.push({ k: "rail", d: 3 });
      else if (ch === "R") tiles.push({ k: "rug", spin: 1 });
      else if (ch === "L") tiles.push({ k: "rug", spin: -1 });
      else if (ch >= "0" && ch <= "5") {
        tiles.push({ k: "floor", dock: Number(ch) });
        dockCells[Number(ch)] = cell;
      } else {
        tiles.push({ k: "floor" });
        if (ch === "s") socks.push(cell);
      }
    }
  });
  const dist = new Int16Array(CELLS * CELLS).fill(-1);
  const walkable = (cell: number) => tiles[cell].k !== "wall" && tiles[cell].k !== "hole";
  for (let src = 0; src < CELLS; src++) {
    if (!walkable(src)) continue;
    const q = [src];
    dist[src * CELLS + src] = 0;
    for (let qi = 0; qi < q.length; qi++) {
      const cur = q[qi];
      for (let d = 0; d < 4; d++) {
        const nb = neighbour(cur, d as Dir);
        if (nb < 0 || !walkable(nb) || dist[src * CELLS + nb] >= 0) continue;
        dist[src * CELLS + nb] = dist[src * CELLS + cur] + 1;
        q.push(nb);
      }
    }
  }
  const parsed: ParsedMap = { info, tiles, dockCells, socks, cat: info.cat[0] * SIZE + info.cat[1], dist };
  parsedCache.set(id, parsed);
  return parsed;
}

/** Which of the 6 docks the seats use, by player count (opposite docks first). */
export const DOCK_ORDER: Record<number, number[]> = {
  1: [0],
  2: [0, 3],
  3: [0, 2, 4],
  4: [0, 1, 3, 4],
  5: [0, 1, 2, 3, 4],
  6: [0, 1, 2, 3, 4, 5],
};

export const rc = (cell: number) => [Math.floor(cell / SIZE), cell % SIZE] as const;

/** Neighbour cell in `dir`, or -1 off the floor. */
export function neighbour(cell: number, dir: Dir): number {
  const r = Math.floor(cell / SIZE) + DR[dir];
  const c = (cell % SIZE) + DC[dir];
  if (r < 0 || c < 0 || r >= SIZE || c >= SIZE) return -1;
  return r * SIZE + c;
}

/** Facing that points into the room from a dock on the edge. */
export function homeDir(cell: number): Dir {
  const [r, c] = rc(cell);
  if (r === 0) return 2;
  if (r === SIZE - 1) return 0;
  if (c === 0) return 1;
  if (c === SIZE - 1) return 3;
  return r < SIZE / 2 ? 2 : 0;
}

// ───────────────────────── state ─────────────────────────

export interface Robot {
  pos: number;
  dir: Dir;
  /** dust in the bin (0..binCap) */
  bin: number;
  /** dust emptied at my dock = score */
  banked: number;
  /** fell down the stairs this round (back at the dock next round) */
  out: boolean;
  /** registers to skip (sock tangle) */
  jam: number;
}

export interface Snap {
  robots: Robot[];
  dust: number[];
  socks: number[];
  /** cat cell, -1 = no cat */
  cat: number;
}

export interface GameOptions {
  rounds: (typeof ROUND_OPTIONS)[number];
  programSeconds: (typeof PROGRAM_SECONDS)[number];
  map: MapId | "random";
  cat: boolean;
}
export const DEFAULT_OPTIONS: GameOptions = { rounds: 7, programSeconds: 60, map: "random", cat: true };

export type Ev =
  | { t: "move"; s: Seat; from: number; to: number; via: "drive" | "push" | "slide" | "rail" }
  | { t: "turn"; s: Seat; dir: Dir; via: "card" | "rug" }
  | { t: "bump"; s: Seat; cell: number; dir: Dir; into: "wall" | "robot" | "cat" | "edge" }
  | { t: "fall"; s: Seat; cell: number; lost: number; by: Seat | -1 }
  | { t: "collect"; s: Seat; cell: number; n: number }
  | { t: "full"; s: Seat; cell: number }
  | { t: "spill"; s: Seat; cell: number; by: Seat }
  | { t: "bank"; s: Seat; n: number; total: number }
  | { t: "sock"; s: Seat; cell: number }
  | { t: "jam"; s: Seat }
  | { t: "suck"; s: Seat; cells: number[]; n: number }
  | { t: "spin"; s: Seat; pushed: Seat[] };

export interface Beat {
  /** register 0..4 */
  reg: number;
  kind: "card" | "rail" | "rug";
  seat?: Seat;
  card?: CardKind | null;
  /** board after this beat */
  snap: Snap;
  ev: Ev[];
}

/** How long one replay beat is shown at 1× (quiet turns are quick, falls and banks linger). */
export function replayBeatMs(b: Pick<Beat, "kind" | "ev">): number {
  if (b.kind !== "card") return 520;
  if (!b.ev.length) return 260;
  const moves = b.ev.filter((e) => e.t === "move").length;
  const heavy = b.ev.some((e) => e.t === "fall" || e.t === "bank" || e.t === "suck" || e.t === "spin");
  return Math.min(1100, 480 + moves * 70 + (heavy ? 260 : 0));
}

/** The whole replay at 1×: opening hold + every beat + closing hold. */
export function replayLengthMs(beats: Pick<Beat, "kind" | "ev">[]): number {
  return 2 * TUNING.replayHoldMs + beats.reduce((t, b) => t + replayBeatMs(b), 0);
}

export interface RoundEnd {
  reboot: Seat[];
  catFrom: number;
  catTo: number;
  spawned: number[];
  sockAt: number;
}

export interface RoundRecord {
  round: number;
  firstSeat: Seat;
  start: Snap;
  /** everyone's 5 cards, revealed after the round (null = no card) */
  programs: (CardKind | null)[][];
  auto: Seat[];
  beatCount: number;
  /** replay length at 1× (`replayLengthMs`) — the replay stage timer is built from it */
  replayMs: number;
  end: RoundEnd;
  /** per-seat round summary for the log */
  gained: number[];
  falls: Seat[];
}

export type Phase = "program" | "replay" | "ended";

export interface GameState {
  /** 0 in every view */
  seed: number;
  /** seat this copy was filtered for (roboView), -1 = full state */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  mapId: MapId;
  round: number;
  phase: Phase;
  /** bumps whenever the timer should restart; actions carry it */
  stage: number;
  /** 0 in every view */
  rng: number;
  /** seat → dock cell */
  docks: number[];
  board: Snap;
  /** where the cat goes at the end of this round (-1 = stays / no cat) */
  catNext: number;
  /** deck indices; only mine in a view */
  hands: number[][];
  /** draw piles (deck indices) — empty in a view, see drawCount */
  draw: number[][];
  drawCount: number[];
  discard: number[][];
  /** this round's secret program (deck indices); only mine in a view */
  programs: (number[] | null)[];
  submitted: boolean[];
  /** replay watched (ready for the next round) */
  ready: boolean[];
  idleStreak: number[];
  /** seat that wins ties in move order this round */
  firstSeat: Seat;
  last: RoundRecord | null;
  tally: StatTally;
  outcome: { winners: Seat[] } | null;
}

export type EngineAction =
  | { type: "PROGRAM"; seat: Seat; stage: number; cards: number[] }
  | { type: "READY"; seat: Seat; stage: number }
  | { type: "TIMEOUT"; stage: number };

// ───────────────────────── rng / cloning ─────────────────────────

function nextRandom(s: GameState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

function shuffled(s: GameState, arr: number[]): number[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(s) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const cloneSnap = (sn: Snap): Snap => ({
  robots: sn.robots.map((r) => ({ ...r })),
  dust: [...sn.dust],
  socks: [...sn.socks],
  cat: sn.cat,
});

function clone(s: GameState): GameState {
  return {
    ...s,
    docks: [...s.docks],
    board: cloneSnap(s.board),
    hands: s.hands.map((h) => [...h]),
    draw: s.draw.map((d) => [...d]),
    drawCount: [...s.drawCount],
    discard: s.discard.map((d) => [...d]),
    programs: s.programs.map((p) => (p ? [...p] : null)),
    submitted: [...s.submitted],
    ready: [...s.ready],
    idleStreak: [...s.idleStreak],
  };
}

// ───────────────────────── registers (no randomness) ─────────────────────────

export interface RunResult {
  end: Snap;
  beats: Beat[];
  /** per-seat counters for the stats tally */
  stats: Record<string, number>[];
}

/** Lighter bin first, then seat order starting at `firstSeat`. Out robots are left out. */
export function moveOrder(sn: Snap, firstSeat: Seat): Seat[] {
  const n = sn.robots.length;
  const seats = sn.robots.map((_, i) => i).filter((i) => !sn.robots[i].out);
  return seats.sort((a, b) => sn.robots[a].bin - sn.robots[b].bin || ((a - firstSeat + n) % n) - ((b - firstSeat + n) % n));
}

class Runner {
  readonly map: ParsedMap;
  readonly sn: Snap;
  readonly docks: number[];
  readonly stats: Record<string, number>[];
  ev: Ev[] = [];
  constructor(map: ParsedMap, sn: Snap, docks: number[]) {
    this.map = map;
    this.sn = sn;
    this.docks = docks;
    this.stats = sn.robots.map(() => ({}));
  }
  add(seat: Seat, key: string, by = 1) {
    if (seat < 0) return;
    const row = this.stats[seat];
    row[key] = (row[key] ?? 0) + by;
  }
  robotAt(cell: number): Seat {
    const rs = this.sn.robots;
    for (let i = 0; i < rs.length; i++) if (!rs[i].out && rs[i].pos === cell) return i;
    return -1;
  }
  /** What stops a move into `cell` from the side (null = free or a robot). */
  hardBlock(cell: number): "wall" | "cat" | "edge" | null {
    if (cell < 0) return "edge";
    if (this.map.tiles[cell].k === "wall") return "wall";
    if (this.sn.cat === cell) return "cat";
    return null;
  }

  /** A robot arrives on `cell`: stairs, sock, dust, own dock. Returns false if it fell. */
  enter(s: Seat, cell: number, by: Seat | -1): boolean {
    const r = this.sn.robots[s];
    const tile = this.map.tiles[cell];
    if (tile.k === "hole") {
      this.ev.push({ t: "fall", s, cell, lost: r.bin, by });
      this.add(s, "falls");
      this.add(s, "lostDust", r.bin);
      if (by >= 0 && by !== s) this.add(by, "pushedOff");
      r.bin = 0;
      r.out = true;
      r.jam = 0;
      return false;
    }
    const sock = this.sn.socks.indexOf(cell);
    if (sock >= 0) {
      this.sn.socks.splice(sock, 1);
      r.jam += 1;
      this.ev.push({ t: "sock", s, cell });
      this.add(s, "socks");
    }
    this.collect(s, cell);
    this.bankIfHome(s);
    return true;
  }
  collect(s: Seat, cell: number): number {
    const r = this.sn.robots[s];
    const here = this.sn.dust[cell];
    if (here <= 0) return 0;
    const take = Math.min(here, TUNING.binCap - r.bin);
    if (take > 0) {
      r.bin += take;
      this.sn.dust[cell] -= take;
      this.ev.push({ t: "collect", s, cell, n: take });
      this.add(s, "collected", take);
    }
    if (this.sn.dust[cell] > 0) this.ev.push({ t: "full", s, cell });
    return take;
  }
  bankIfHome(s: Seat) {
    const r = this.sn.robots[s];
    if (r.out || r.bin <= 0 || this.docks[s] !== r.pos) return;
    const n = r.bin;
    r.banked += n;
    r.bin = 0;
    this.ev.push({ t: "bank", s, n, total: r.banked });
    this.add(s, "banks");
    this.add(s, "bankedDust", n);
    const row = this.stats[s];
    row.maxBank = Math.max(row.maxBank ?? 0, n);
  }

  /** Slide on from a wet tile while the way ahead is clear (no shoving). */
  slide(s: Seat, dir: Dir) {
    const r = this.sn.robots[s];
    for (let guard = 0; guard < SIZE && !r.out && this.map.tiles[r.pos].k === "wet"; guard++) {
      const to = neighbour(r.pos, dir);
      if (this.hardBlock(to) || this.robotAt(to) >= 0) return;
      const from = r.pos;
      r.pos = to;
      this.ev.push({ t: "move", s, from, to, via: "slide" });
      this.add(s, "slides");
      if (!this.enter(s, to, -1)) return;
    }
  }

  /**
   * Shove the robot on `cell` (and any robots lined up behind it) one tile in
   * `dir`. Fails without moving anyone if the line ends at furniture, the cat
   * or the edge. Each shoved robot spills 1 dust where it stood.
   */
  pushLine(cell: number, dir: Dir, by: Seat): boolean {
    const line: Seat[] = [];
    let c = cell;
    for (;;) {
      const o = this.robotAt(c);
      if (o < 0) break;
      line.push(o);
      const next = neighbour(c, dir);
      if (this.hardBlock(next)) return false;
      c = next;
    }
    for (let i = line.length - 1; i >= 0; i--) {
      const v = line[i];
      const r = this.sn.robots[v];
      const from = r.pos;
      const to = neighbour(from, dir);
      if (r.bin > 0) {
        r.bin--;
        this.sn.dust[from]++;
        this.ev.push({ t: "spill", s: v, cell: from, by });
        this.add(by, "knocked");
        this.add(v, "spilled");
      }
      r.pos = to;
      this.ev.push({ t: "move", s: v, from, to, via: "push" });
      this.add(by, "pushes");
      if (this.enter(v, to, by)) this.slide(v, dir);
    }
    return true;
  }

  /** One step of a drive. "moved" | "blocked" | "fell". */
  drive(s: Seat, dir: Dir): "moved" | "blocked" | "fell" {
    const r = this.sn.robots[s];
    const to = neighbour(r.pos, dir);
    const hard = this.hardBlock(to);
    if (hard) {
      this.ev.push({ t: "bump", s, cell: r.pos, dir, into: hard });
      this.add(s, "bumps");
      return "blocked";
    }
    if (this.robotAt(to) >= 0 && !this.pushLine(to, dir, s)) {
      this.ev.push({ t: "bump", s, cell: r.pos, dir, into: "robot" });
      this.add(s, "bumps");
      return "blocked";
    }
    const from = r.pos;
    r.pos = to;
    this.ev.push({ t: "move", s, from, to, via: "drive" });
    this.add(s, "steps");
    return this.enter(s, to, -1) ? "moved" : "fell";
  }

  play(s: Seat, card: CardKind | null) {
    const r = this.sn.robots[s];
    if (r.out || !card) return;
    if (r.jam > 0) {
      r.jam--;
      this.ev.push({ t: "jam", s });
      this.add(s, "jams");
      return;
    }
    switch (card) {
      case "M1":
      case "M2":
      case "M3":
      case "BK": {
        const steps = card === "M2" ? 2 : card === "M3" ? 3 : 1;
        const dir = (card === "BK" ? (r.dir + 2) % 4 : r.dir) as Dir;
        let moved = false;
        for (let i = 0; i < steps; i++) {
          const res = this.drive(s, dir);
          if (res === "moved") moved = true;
          if (res !== "moved") return;
        }
        if (moved) this.slide(s, dir);
        return;
      }
      case "TL":
      case "TR":
      case "UT":
        r.dir = ((r.dir + (card === "TL" ? 3 : card === "TR" ? 1 : 2)) % 4) as Dir;
        this.ev.push({ t: "turn", s, dir: r.dir, via: "card" });
        return;
      case "SK": {
        const cells = [r.pos, ...([0, 1, 2, 3] as Dir[]).map((d) => neighbour(r.pos, d)).filter((c) => c >= 0 && this.map.tiles[c].k !== "wall")];
        let n = 0;
        const before = this.ev.length;
        for (const c of cells) {
          if (r.bin >= TUNING.binCap) break;
          const here = this.sn.dust[c];
          if (here <= 0) continue;
          const take = Math.min(here, TUNING.binCap - r.bin);
          r.bin += take;
          this.sn.dust[c] -= take;
          n += take;
        }
        this.ev.splice(before, 0, { t: "suck", s, cells, n });
        if (n > 0) this.add(s, "collected", n);
        this.add(s, "sucks");
        this.bankIfHome(s);
        return;
      }
      case "SP": {
        const pushed: Seat[] = [];
        const at = this.ev.length;
        for (const d of [0, 1, 2, 3] as Dir[]) {
          const nb = neighbour(r.pos, d);
          if (nb < 0) continue;
          const o = this.robotAt(nb);
          if (o >= 0 && this.pushLine(nb, d, s)) pushed.push(o);
        }
        this.ev.splice(at, 0, { t: "spin", s, pushed });
        this.add(s, "spins");
        return;
      }
    }
  }

  rails(order: Seat[]): boolean {
    let any = false;
    for (const s of order) {
      const r = this.sn.robots[s];
      if (r.out) continue;
      const tile = this.map.tiles[r.pos];
      if (tile.k !== "rail") continue;
      const dir = tile.d!;
      const to = neighbour(r.pos, dir);
      if (this.hardBlock(to) || this.robotAt(to) >= 0) continue;
      const from = r.pos;
      r.pos = to;
      this.ev.push({ t: "move", s, from, to, via: "rail" });
      this.add(s, "rides");
      this.enter(s, to, -1);
      any = true;
    }
    return any;
  }

  rugs(order: Seat[]): boolean {
    let any = false;
    for (const s of order) {
      const r = this.sn.robots[s];
      if (r.out) continue;
      const tile = this.map.tiles[r.pos];
      if (tile.k !== "rug") continue;
      r.dir = ((r.dir + (tile.spin === 1 ? 1 : 3)) % 4) as Dir;
      this.ev.push({ t: "turn", s, dir: r.dir, via: "rug" });
      any = true;
    }
    return any;
  }
}

/**
 * Runs the 5 registers. Pure: the same start + programs always give the same
 * result, which is how clients replay a round. `record` keeps a snapshot per
 * beat for the animation (off for bot searches).
 */
export function runRegisters(mapId: MapId, start: Snap, programs: (CardKind | null)[][], firstSeat: Seat, docks: number[], record = true): RunResult {
  const sn = cloneSnap(start);
  const run = new Runner(parseMap(mapId), sn, docks);
  const beats: Beat[] = [];
  for (let reg = 0; reg < REGISTERS; reg++) {
    for (const s of moveOrder(sn, firstSeat)) {
      run.ev = [];
      const card = programs[s]?.[reg] ?? null;
      run.play(s, card);
      if (record) beats.push({ reg, kind: "card", seat: s, card, snap: cloneSnap(sn), ev: run.ev });
    }
    const order = moveOrder(sn, firstSeat);
    run.ev = [];
    if (run.rails(order) && record) beats.push({ reg, kind: "rail", snap: cloneSnap(sn), ev: run.ev });
    run.ev = [];
    if (run.rugs(moveOrder(sn, firstSeat)) && record) beats.push({ reg, kind: "rug", snap: cloneSnap(sn), ev: run.ev });
  }
  return { end: sn, beats, stats: run.stats };
}

/** The animation beats of a resolved round (clients call this on `last`). */
export function beatsOf(s: Pick<GameState, "mapId" | "docks">, rec: RoundRecord): Beat[] {
  return runRegisters(s.mapId, rec.start, rec.programs, rec.firstSeat, s.docks, true).beats;
}

// ───────────────────────── setup ─────────────────────────

const eligibleForSpawn = (map: ParsedMap, sn: Snap, cell: number) => {
  const t = map.tiles[cell];
  if (t.k !== "floor" && t.k !== "wet" && t.k !== "rug") return false;
  if (t.dock !== undefined) return false;
  if (sn.cat === cell) return false;
  return !sn.robots.some((r) => !r.out && r.pos === cell);
};

/** Drop `units` dust one by one, favouring the middle of the room. */
function spawnDust(s: GameState, units: number): number[] {
  const map = parseMap(s.mapId);
  const out: number[] = [];
  const weights: number[] = [];
  let total = 0;
  for (let cell = 0; cell < CELLS; cell++) {
    const [r, c] = rc(cell);
    const centre = 9 - (Math.abs(r - 4.5) + Math.abs(c - 4.5));
    const w = eligibleForSpawn(map, s.board, cell) ? 1 + Math.max(0, centre) * TUNING.centrePull : 0;
    weights.push(w);
    total += w;
  }
  for (let i = 0; i < units && total > 0; i++) {
    let x = nextRandom(s) * total;
    let cell = 0;
    for (; cell < CELLS - 1; cell++) {
      if (weights[cell] <= 0) continue;
      x -= weights[cell];
      if (x <= 0) break;
    }
    if (weights[cell] <= 0) continue;
    s.board.dust[cell]++;
    out.push(cell);
    if (s.board.dust[cell] >= TUNING.dustTileMax) {
      total -= weights[cell];
      weights[cell] = 0;
    }
  }
  return out;
}

function catTargets(s: GameState): number[] {
  const map = parseMap(s.mapId);
  const sn = s.board;
  if (sn.cat < 0) return [];
  return ([0, 1, 2, 3] as Dir[])
    .map((d) => neighbour(sn.cat, d))
    .filter((c) => c >= 0 && (map.tiles[c].k === "floor" || map.tiles[c].k === "rug") && map.tiles[c].dock === undefined && !sn.robots.some((r) => !r.out && r.pos === c));
}

function pickCatNext(s: GameState) {
  const t = catTargets(s);
  s.catNext = t.length ? t[Math.floor(nextRandom(s) * t.length)] : -1;
}

function drawHand(s: GameState, seat: Seat) {
  const hand: number[] = [];
  while (hand.length < HAND_SIZE) {
    if (s.draw[seat].length === 0) {
      if (s.discard[seat].length === 0) break;
      s.draw[seat] = shuffled(s, s.discard[seat]);
      s.discard[seat] = [];
    }
    hand.push(s.draw[seat].pop()!);
  }
  s.hands[seat] = hand;
  s.drawCount[seat] = s.draw[seat].length;
}

const sanitizeOptions = (o: Partial<GameOptions> | undefined): GameOptions => ({
  rounds: ROUND_OPTIONS.includes(o?.rounds as GameOptions["rounds"]) ? (o!.rounds as GameOptions["rounds"]) : DEFAULT_OPTIONS.rounds,
  programSeconds: PROGRAM_SECONDS.includes(o?.programSeconds as GameOptions["programSeconds"]) ? (o!.programSeconds as GameOptions["programSeconds"]) : DEFAULT_OPTIONS.programSeconds,
  map: o?.map === "random" || MAP_IDS.includes(o?.map as MapId) ? (o!.map as GameOptions["map"]) : DEFAULT_OPTIONS.map,
  cat: o?.cat === false ? false : true,
});

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(playerCount) || 1));
  const opts = sanitizeOptions(options);
  const s: GameState = {
    seed,
    viewer: -1,
    seatCount: n,
    options: opts,
    mapId: "living",
    round: 0,
    phase: "program",
    stage: 0,
    rng: (seed ^ 0x5bd1e995) | 0,
    docks: [],
    board: { robots: [], dust: Array(CELLS).fill(0), socks: [], cat: -1 },
    catNext: -1,
    hands: Array.from({ length: n }, () => []),
    draw: Array.from({ length: n }, () => []),
    drawCount: Array(n).fill(0),
    discard: Array.from({ length: n }, () => []),
    programs: Array(n).fill(null),
    submitted: Array(n).fill(false),
    ready: Array(n).fill(false),
    idleStreak: Array(n).fill(0),
    firstSeat: 0,
    last: null,
    tally: {},
    outcome: null,
  };
  s.mapId = opts.map === "random" ? MAP_IDS[Math.floor(nextRandom(s) * MAP_IDS.length)] : opts.map;
  const map = parseMap(s.mapId);
  s.docks = DOCK_ORDER[n].map((d) => map.dockCells[d]);
  s.board.robots = s.docks.map((pos) => ({ pos, dir: homeDir(pos), bin: 0, banked: 0, out: false, jam: 0 }));
  s.board.socks = [...map.socks];
  s.board.cat = opts.cat ? map.cat : -1;
  s.firstSeat = Math.floor(nextRandom(s) * n);
  spawnDust(s, TUNING.dustStartBase + TUNING.dustStartPerSeat * n);
  for (let seat = 0; seat < n; seat++) s.draw[seat] = shuffled(s, DECK.map((_, i) => i));
  if (opts.cat) pickCatNext(s);
  startRound(s);
  return s;
}

function startRound(s: GameState) {
  s.round++;
  for (let seat = 0; seat < s.seatCount; seat++) {
    drawHand(s, seat);
    s.programs[seat] = null;
    s.submitted[seat] = false;
    s.ready[seat] = false;
  }
  s.phase = "program";
  s.stage++;
}

// ───────────────────────── rules ─────────────────────────

export function pendingSeats(s: GameState): Seat[] {
  if (s.phase === "program") return s.submitted.map((d, i) => (d ? -1 : i)).filter((i) => i >= 0);
  if (s.phase === "replay") return s.ready.map((d, i) => (d ? -1 : i)).filter((i) => i >= 0);
  return [];
}

export function stageDurationMs(s: GameState): number {
  if (s.phase === "program") return s.options.programSeconds * 1000;
  if (s.phase === "replay") return Math.min(TUNING.replayMaxMs, (s.last?.replayMs ?? 0) + TUNING.replaySlackMs);
  return 0;
}

export function programLegal(s: GameState, seat: Seat, cards: unknown): cards is number[] {
  if (!Array.isArray(cards) || cards.length !== Math.min(REGISTERS, s.hands[seat]?.length ?? 0)) return false;
  const seen = new Set<number>();
  for (const c of cards) {
    if (!Number.isInteger(c) || seen.has(c) || !s.hands[seat].includes(c)) return false;
    seen.add(c);
  }
  return true;
}

export function isLegal(s: GameState, a: EngineAction): boolean {
  if (s.phase === "ended" || a.stage !== s.stage) return false;
  if (a.type === "TIMEOUT") return true;
  if (!Number.isInteger(a.seat) || a.seat < 0 || a.seat >= s.seatCount) return false;
  if (a.type === "READY") return s.phase === "replay" && !s.ready[a.seat];
  return s.phase === "program" && !s.submitted[a.seat] && programLegal(s, a.seat, a.cards);
}

export function applyAction(state: GameState, a: EngineAction): GameState {
  if (!isLegal(state, a)) return state;
  const s = clone(state);
  if (a.type === "TIMEOUT") {
    if (s.phase === "replay") {
      startRound(s);
      return s;
    }
    const auto = pendingSeats(s);
    for (const seat of auto) {
      s.programs[seat] = autoProgram(s, seat);
      s.submitted[seat] = true;
      s.idleStreak[seat]++;
    }
    resolveRound(s, auto);
    return s;
  }
  if (a.type === "READY") {
    s.ready[a.seat] = true;
    if (pendingSeats(s).length === 0) startRound(s);
    return s;
  }
  s.idleStreak[a.seat] = 0;
  s.programs[a.seat] = [...a.cards];
  s.submitted[a.seat] = true;
  if (pendingSeats(s).length === 0) resolveRound(s, []);
  return s;
}

const kindsOf = (cards: number[] | null): (CardKind | null)[] => Array.from({ length: REGISTERS }, (_, i) => (cards && cards[i] !== undefined ? DECK[cards[i]] : null));

function resolveRound(s: GameState, auto: Seat[]) {
  const start = cloneSnap(s.board);
  const programs = s.programs.map(kindsOf);
  const result = runRegisters(s.mapId, start, programs, s.firstSeat, s.docks, true);
  s.board = result.end;
  result.stats.forEach((row, seat) => {
    for (const [k, v] of Object.entries(row)) {
      if (k === "maxBank") s.tally = tallyMax(s.tally, seat, "maxBank", v);
      else s.tally = tallyAdd(s.tally, seat, k, v);
    }
  });
  const gained = s.board.robots.map((r, i) => r.banked - start.robots[i].banked);
  const falls = s.board.robots.map((r, i) => (r.out ? i : -1)).filter((i) => i >= 0);

  // ── end of round: reboot, cat, dust, socks ──
  const map = parseMap(s.mapId);
  const reboot: Seat[] = [];
  for (let seat = 0; seat < s.seatCount; seat++) {
    const r = s.board.robots[seat];
    if (!r.out) continue;
    r.out = false;
    r.jam = 0;
    r.pos = freeCellNear(s, map, s.docks[seat]);
    r.dir = homeDir(s.docks[seat]);
    reboot.push(seat);
  }
  const catFrom = s.board.cat;
  let catTo = catFrom;
  if (s.board.cat >= 0 && s.catNext >= 0 && !s.board.robots.some((r) => r.pos === s.catNext)) {
    if (s.board.dust[catFrom] < TUNING.dustTileMax) s.board.dust[catFrom]++; // 고양이 털
    s.board.cat = s.catNext;
    catTo = s.catNext;
  }
  const spawned = spawnDust(s, TUNING.dustRoundBase + TUNING.dustRoundPerSeat * s.seatCount);
  let sockAt = -1;
  if (s.board.socks.length < TUNING.sockTarget) {
    const free: number[] = [];
    for (let cell = 0; cell < CELLS; cell++) if (eligibleForSpawn(map, s.board, cell) && !s.board.socks.includes(cell) && s.board.dust[cell] === 0) free.push(cell);
    if (free.length) {
      sockAt = free[Math.floor(nextRandom(s) * free.length)];
      s.board.socks.push(sockAt);
    }
  }
  if (s.board.cat >= 0) pickCatNext(s);

  s.last = {
    round: s.round,
    firstSeat: s.firstSeat,
    start,
    programs,
    auto,
    beatCount: result.beats.length,
    replayMs: replayLengthMs(result.beats),
    end: { reboot, catFrom, catTo, spawned, sockAt },
    gained,
    falls,
  };
  for (let seat = 0; seat < s.seatCount; seat++) {
    s.discard[seat].push(...s.hands[seat]);
    s.hands[seat] = [];
    s.programs[seat] = null;
    s.ready[seat] = false;
  }
  s.firstSeat = (s.firstSeat + 1) % s.seatCount;
  if (s.round >= s.options.rounds) {
    finish(s);
    return;
  }
  s.phase = "replay";
  s.stage++;
}

/** The dock, or the nearest free walkable floor if something sits on it. */
function freeCellNear(s: GameState, map: ParsedMap, dock: number): number {
  const taken = (c: number) => s.board.cat === c || s.board.robots.some((r) => !r.out && r.pos === c);
  if (!taken(dock)) return dock;
  let best = dock;
  let bestD = Infinity;
  for (let c = 0; c < CELLS; c++) {
    const t = map.tiles[c];
    if (t.k === "wall" || t.k === "hole" || t.k === "rail" || taken(c)) continue;
    const d = map.dist[dock * CELLS + c];
    if (d >= 0 && d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

function finish(s: GameState) {
  s.phase = "ended";
  s.stage++;
  const ranks = computeRankings(s);
  const winners = ranks.filter((r) => r.rank === 1).map((r) => r.seat);
  s.outcome = { winners };
  for (let seat = 0; seat < s.seatCount; seat++) {
    const r = s.board.robots[seat];
    s.tally = tallyMax(s.tally, seat, "maxScore", r.banked);
    if ((s.tally[seat]?.falls ?? 0) === 0) s.tally = tallyAdd(s.tally, seat, "cleanRuns");
    if (winners.includes(seat) && s.seatCount > 1) s.tally = tallyAdd(s.tally, seat, "gamesWon");
  }
}

export interface Ranking {
  seat: Seat;
  score: number;
  rank: number;
}

/** Banked dust; ties → more dust still in the bin → fewer falls; equal on all = shared rank. */
export function computeRankings(s: Pick<GameState, "board" | "tally">): Ranking[] {
  const rows = s.board.robots.map((r, seat) => ({ seat, score: r.banked, tb1: r.bin, tb2: -(s.tally[seat]?.falls ?? 0) }));
  const better = (o: (typeof rows)[number], r: (typeof rows)[number]) => o.score > r.score || (o.score === r.score && (o.tb1 > r.tb1 || (o.tb1 === r.tb1 && o.tb2 > r.tb2)));
  rows.sort((a, b) => b.score - a.score || b.tb1 - a.tb1 || b.tb2 - a.tb2 || a.seat - b.seat);
  return rows.map((r) => ({ seat: r.seat, score: r.score, rank: 1 + rows.filter((o) => better(o, r)).length }));
}

export function rankOf(s: Pick<GameState, "board" | "tally">, seat: Seat): number {
  return computeRankings(s).find((r) => r.seat === seat)?.rank ?? s.board.robots.length;
}

export function winnerSeats(s: GameState): Seat[] {
  return s.outcome?.winners ?? computeRankings(s).filter((r) => r.rank === 1).map((r) => r.seat);
}

// ───────────────────────── planning (timeout + bots) ─────────────────────────

/** Distinct card-kind sequences of length `len` from a hand (as deck indices). */
export function programChoices(hand: number[], len = REGISTERS): number[][] {
  const out: number[][] = [];
  const used = new Array(hand.length).fill(false);
  const cur: number[] = [];
  const recur = () => {
    if (cur.length === len) {
      out.push([...cur]);
      return;
    }
    const tried = new Set<CardKind>();
    for (let i = 0; i < hand.length; i++) {
      if (used[i] || tried.has(DECK[hand[i]])) continue;
      tried.add(DECK[hand[i]]);
      used[i] = true;
      cur.push(hand[i]);
      recur();
      cur.pop();
      used[i] = false;
    }
  };
  recur();
  return out;
}

export interface PlanWeights {
  bank: number;
  bin: number;
  /** cost per tile home, multiplied by how full the bin is */
  home: number;
  /** cost per tile to the nearest dust while the bin has room */
  hunt: number;
  fall: number;
  jam: number;
  /** others' dust lost because of me (Lv.9+) */
  deny: number;
  /** danger: next to a stairs tile with a robot able to shove me in (Lv.7+) */
  edge: number;
}

export const DEFAULT_WEIGHTS: PlanWeights = { bank: 10, bin: 4, home: 1.6, hunt: 0.9, fall: 22, jam: 2.5, deny: 0, edge: 0 };

/** How good my robot's position is after my program (others standing still). */
export function evaluatePlan(s: GameState, seat: Seat, res: RunResult, w: PlanWeights): number {
  const map = parseMap(s.mapId);
  const before = s.board.robots[seat];
  const r = res.end.robots[seat];
  const roundsLeft = s.options.rounds - s.round; // after this one
  let v = (r.banked - before.banked) * w.bank;
  const st = res.stats[seat];
  if (r.out) return v - w.fall - before.bin * w.bin;
  // bin dust is worth less the fewer rounds remain (worthless after the last round)
  const binWorth = roundsLeft <= 0 ? 0 : roundsLeft === 1 ? w.bin * 0.6 : w.bin;
  v += r.bin * binWorth;
  v -= r.jam * w.jam;
  const home = map.dist[r.pos * CELLS + s.docks[seat]];
  const fullness = r.bin / TUNING.binCap;
  if (roundsLeft > 0) {
    if (home >= 0) v -= home * w.home * (fullness * fullness * 2 + fullness * 0.5) * (roundsLeft === 1 ? 1.8 : 1);
    if (r.bin < TUNING.binCap) {
      let nearest = 99;
      for (let c = 0; c < CELLS; c++) {
        if (res.end.dust[c] <= 0) continue;
        const d = map.dist[r.pos * CELLS + c];
        if (d >= 0 && d < nearest) nearest = d;
      }
      if (nearest < 99) v -= nearest * w.hunt * (1 - fullness);
    }
  }
  if (w.deny) {
    for (let o = 0; o < res.end.robots.length; o++) {
      if (o === seat) continue;
      const lost = s.board.robots[o].bin - res.end.robots[o].bin;
      if (res.end.robots[o].out) v += (s.board.robots[o].bin + 2) * w.deny;
      else if (lost > 0) v += lost * w.deny * 0.3;
    }
  }
  if (w.edge) {
    for (const d of [0, 1, 2, 3] as Dir[]) {
      const nb = neighbour(r.pos, d);
      if (nb < 0 || map.tiles[nb].k !== "hole") continue;
      const back = neighbour(r.pos, ((d + 2) % 4) as Dir);
      if (back >= 0 && res.end.robots.some((o, i) => i !== seat && !o.out && map.dist[o.pos * CELLS + back] >= 0 && map.dist[o.pos * CELLS + back] <= 2)) v -= w.edge * (1 + r.bin * 0.4);
    }
  }
  void st;
  return v;
}

/** My program simulated with everyone else standing still. */
export function simulateMine(s: GameState, seat: Seat, cards: number[]): RunResult {
  const programs = s.board.robots.map((_, i) => (i === seat ? kindsOf(cards) : kindsOf(null)));
  return runRegisters(s.mapId, s.board, programs, s.firstSeat, s.docks, false);
}

/** Best program by `evaluatePlan`; `noise` adds random jitter, `sample` caps the candidates. */
export function planProgram(s: GameState, seat: Seat, opts: { weights?: PlanWeights; noise?: number; sample?: number; rng?: () => number } = {}): number[] {
  const hand = s.hands[seat];
  if (!hand?.length) return [];
  let choices = programChoices(hand, Math.min(REGISTERS, hand.length));
  const rng = opts.rng ?? (() => 0.5);
  if (opts.sample && choices.length > opts.sample) {
    const picked: number[][] = [];
    const pool = [...choices];
    for (let i = 0; i < opts.sample && pool.length; i++) picked.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
    choices = picked;
  }
  const w = opts.weights ?? DEFAULT_WEIGHTS;
  let best = choices[0];
  let bestV = -Infinity;
  for (const c of choices) {
    const v = evaluatePlan(s, seat, simulateMine(s, seat, c), w) + (opts.noise ? (rng() - 0.5) * opts.noise : 0);
    if (v > bestV) {
      bestV = v;
      best = c;
    }
  }
  return best;
}

/** The program a silent seat gets on timeout: a sensible deterministic plan. */
export function autoProgram(s: GameState, seat: Seat): number[] {
  return planProgram(s, seat, { sample: 400, rng: seededRng(s.stage * 97 + seat * 13 + 1) });
}

// ───────────────────────── views ─────────────────────────

/**
 * What `seat` may see: no seed/rng/draw piles (they would predict every future
 * hand and dust drop), only my own hand, and only my own program this round —
 * everyone's program is revealed in `last` when the round resolves.
 */
export function roboView(s: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < s.seatCount ? seat : -1;
  return {
    ...s,
    seed: 0,
    rng: 0,
    viewer: me,
    draw: s.draw.map(() => []),
    drawCount: s.draw.map((d) => d.length),
    hands: s.hands.map((h, i) => (i === me ? h : [])),
    programs: s.programs.map((p, i) => (i === me ? p : null)),
  };
}

/** Cards in a seat's program, for display. */
export const programKinds = (s: GameState, seat: Seat): (CardKind | null)[] => kindsOf(s.programs[seat]);
