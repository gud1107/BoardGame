import { seededRng } from "@/lib/rng";
import { CAMEL_IDS, DIE_FACES, SPACES, TRACK, tileMap, tileStrength, type CamelId, type DerbyState, type WeatherId } from "./engine";

/**
 * The 📊 odds board — exact leg odds (every remaining die order × face) and
 * Monte Carlo race odds. Everything here reads only public information (the
 * track, the jar, the tiles, the weather), so the UI can show it to everyone
 * and the bots may use it freely (ARCHITECTURE.md §7.1 fairness).
 *
 * Works on a compact copy of the track: `st[i]` = space of camel i,
 * `st[5 + i]` = its height in that stack (Int16Array, one buffer per depth).
 */

const N = CAMEL_IDS.length;
const IDX = Object.fromEntries(CAMEL_IDS.map((c, i) => [c, i])) as Record<CamelId, number>;

type Compact = Int16Array;
type Tiles = (null | "oasis" | "mirage")[];

function compact(state: Pick<DerbyState, "spaces">): Compact {
  const st = new Int16Array(N * 2);
  state.spaces.forEach((stack, sp) =>
    stack.forEach((c, lv) => {
      st[IDX[c]] = sp;
      st[N + IDX[c]] = lv;
    }),
  );
  return st;
}

function tilesOf(state: DerbyState): Tiles {
  const t: Tiles = new Array(SPACES).fill(null);
  for (const [sp, v] of tileMap(state.players)) t[sp] = v.side;
  return t;
}

/** Sort key: further space first, then higher in the stack. */
const key = (st: Compact, j: number) => st[j] * 16 + st[N + j];

/** [1st, 2nd, last] without sorting (hot path of the exact enumeration). */
function podium(st: Compact): [number, number, number] {
  let a = -1;
  let b = -1;
  let z = -1;
  for (let j = 0; j < N; j++) {
    const k = key(st, j);
    if (a < 0 || k > key(st, a)) {
      b = a;
      a = j;
    } else if (b < 0 || k > key(st, b)) b = j;
    if (z < 0 || k < key(st, z)) z = j;
  }
  return [a, b, z];
}

function steps(st: Compact, ci: number, face: number, weather: WeatherId): number {
  if (weather === "tailwind" && face === 3) return 4;
  if (weather === "heatwave" || weather === "underdog") {
    const [first, , last] = podium(st);
    if (weather === "heatwave" && first === ci) return Math.max(1, face - 1);
    if (weather === "underdog" && last === ci) return face + 1;
  }
  return face;
}

/** Moves camel `ci` (with its riders) in place; returns the space it first landed on (before any tile). */
function move(st: Compact, ci: number, n: number, tiles: Tiles, strength: number): number {
  const from = st[ci];
  const lv = st[N + ci];
  let mask = 0;
  let size = 0;
  for (let j = 0; j < N; j++)
    if (st[j] === from && st[N + j] >= lv) {
      mask |= 1 << j;
      size++;
    }
  const landed = Math.min(SPACES - 1, from + n);
  let to = landed;
  const tile = landed <= TRACK ? tiles[landed] : null;
  if (tile === "oasis") to = Math.min(SPACES - 1, landed + strength);
  else if (tile === "mirage") to = Math.max(1, landed - strength);
  if (tile === "mirage") {
    for (let j = 0; j < N; j++) if (!(mask & (1 << j)) && st[j] === to) st[N + j] += size;
    for (let j = 0; j < N; j++)
      if (mask & (1 << j)) {
        st[N + j] -= lv;
        st[j] = to;
      }
  } else {
    let base = 0;
    for (let j = 0; j < N; j++) if (!(mask & (1 << j)) && st[j] === to) base++;
    for (let j = 0; j < N; j++)
      if (mask & (1 << j)) {
        st[N + j] = base + st[N + j] - lv;
        st[j] = to;
      }
  }
  return landed;
}

/** How many camels move when `ci`'s die is drawn (it and everything on its back). */
function groupSize(st: Compact, ci: number): number {
  let n = 0;
  for (let j = 0; j < N; j++) if (st[j] === st[ci] && st[N + j] >= st[N + ci]) n++;
  return n;
}

function finished(st: Compact): boolean {
  for (let j = 0; j < N; j++) if (st[j] > TRACK) return true;
  return false;
}

export interface LegOdds {
  /** chance each camel (CAMEL_IDS order) is 1st / 2nd / last when this leg ends */
  first: number[];
  second: number[];
  last: number[];
  /** expected number of camels that land on each space (before tiles) this leg — a tile there earns this many coins */
  landings: number[];
  /** chance the race ends during this leg */
  finish: number;
}

/** Exact odds for the rest of this leg (≤ 5! × 3⁵ outcomes). */
export function legOdds(state: DerbyState): LegOdds {
  const first = new Array<number>(N).fill(0);
  const second = new Array<number>(N).fill(0);
  const last = new Array<number>(N).fill(0);
  const landings = new Array<number>(SPACES).fill(0);
  let finish = 0;
  const tiles = tilesOf(state);
  const strength = tileStrength(state.weather);
  const weather = state.weather;
  const start = compact(state);
  const jar = state.jar.map((c) => IDX[c]);
  const leaf = (st: Compact, w: number) => {
    const [a, b, z] = podium(st);
    first[a] += w;
    second[b] += w;
    last[z] += w;
  };
  if (!jar.length) {
    leaf(start, 1);
    return { first, second, last, landings, finish: 0 };
  }
  const faces = DIE_FACES.length;
  const bufs = Array.from({ length: jar.length + 1 }, () => new Int16Array(N * 2));
  const rec = (st: Compact, left: number, count: number, w: number, depth: number) => {
    const pw = w / (count * faces);
    const nx = bufs[depth];
    for (let ci = 0; ci < N; ci++) {
      if (!(left & (1 << ci))) continue;
      for (const face of DIE_FACES) {
        nx.set(st);
        const size = groupSize(nx, ci);
        const landed = move(nx, ci, steps(nx, ci, face, weather), tiles, strength);
        landings[landed] += pw * size;
        if (finished(nx)) {
          finish += pw;
          leaf(nx, pw);
          continue;
        }
        if (count === 1) {
          leaf(nx, pw);
          continue;
        }
        rec(nx, left & ~(1 << ci), count - 1, pw, depth + 1);
      }
    }
  };
  rec(start, jar.reduce((m, ci) => m | (1 << ci), 0), jar.length, 1, 0);
  return { first, second, last, landings, finish };
}

export interface RaceOdds {
  /** chance each camel wins / comes last in the whole race */
  win: number[];
  lose: number[];
  /** expected legs still to start after this one */
  legsLeft: number;
}

/**
 * Monte Carlo odds for the whole race. This leg keeps its tiles and weather;
 * later legs are simulated plain (no tiles, ☀️). Seeded from the state so the
 * board shows the same numbers on every client and between re-renders.
 */
export function raceOdds(state: DerbyState, samples = 600): RaceOdds {
  const rng = seededRng((state.seq * 2654435761) ^ (state.rng | 0));
  const win = new Array<number>(N).fill(0);
  const lose = new Array<number>(N).fill(0);
  let legs = 0;
  const base = compact(state);
  const tiles0 = tilesOf(state);
  const none: Tiles = new Array(SPACES).fill(null);
  for (let s = 0; s < samples; s++) {
    const st = base.slice();
    let jar = state.jar.map((c) => IDX[c]);
    let tiles = tiles0;
    let weather: WeatherId = state.weather;
    let guard = 0;
    while (!finished(st) && guard++ < 200) {
      if (!jar.length) {
        jar = [0, 1, 2, 3, 4];
        tiles = none;
        weather = "clear";
        legs++;
      }
      const k = Math.floor(rng() * jar.length);
      const ci = jar[k];
      jar = jar.filter((_, i) => i !== k);
      const face = DIE_FACES[Math.floor(rng() * DIE_FACES.length)];
      move(st, ci, steps(st, ci, face, weather), tiles, tileStrength(weather));
    }
    const [a, , z] = podium(st);
    win[a] += 1 / samples;
    lose[z] += 1 / samples;
  }
  return { win, lose, legsLeft: legs / samples };
}

export const camelIndex = (c: CamelId) => IDX[c];
