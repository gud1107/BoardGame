import { seededRng, shuffle } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 낙타 경주 도박장 (Camel Derby Casino) — original 2-8p race-betting game.
 * Rules: boardGameRule/낙타경주도박장/낙타경주도박장.md.
 *
 * Five camels race round a 16-space desert track. Nobody owns a camel: the
 * players are gamblers in the stands. On your turn you do one thing — draw a
 * die from the jar (that camel runs, carrying everything stacked on its back;
 * you earn a coin), take a leg ticket on a camel, lay your oasis/mirage tile
 * on the track, or slip a face-down final bet onto the 🏆 winner or 💀 loser
 * pile. A leg ends when the jar is empty (tickets pay), the race ends the
 * moment a camel crosses the finish line (final bets pay). Richest wins.
 *
 * Original twist: a 🌤️ weather card each leg bends one rule (tail wind, heat
 * wave, underdog surge, festival, high roller, thick mirage).
 *
 * Pure + deterministic for lockstep: all randomness comes from `state.rng`.
 */

export type SeatIndex = number;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
/** Spaces 1..TRACK are the track; a camel past TRACK has crossed the finish line. */
export const TRACK = 16;
/** Room for camels piling up past the line (16 + 3 + wind/oasis bonuses). */
export const SPACES = TRACK + 8;
export const START_COINS = 3;
/**
 * Starting coins in turn order (first player first). Acting early is worth a
 * few coins (first pick of the 5-tickets), so later seats start richer —
 * tuned by self-play until every seat wins about equally often (rulebook §10).
 */
export const START_COIN_TABLE: Record<number, readonly number[]> = {
  2: [3, 7],
  3: [3, 4, 4],
  4: [3, 4, 4, 5],
  5: [3, 4, 4, 5, 5],
  6: [3, 3, 4, 4, 4, 5],
  7: [3, 3, 4, 4, 4, 5, 5],
  8: [3, 3, 3, 4, 4, 4, 5, 5],
};
export const startCoinsFor = (order: number, players: number) => START_COIN_TABLE[players]?.[order] ?? START_COINS;
export const ROLL_REWARD = 1;
/** Leg tickets per camel, top first. */
export const LEG_TICKETS: readonly number[] = [5, 3, 2, 2];
export const LEG_SECOND = 1;
export const LEG_MISS = -1;
/** Correct final bets in pile order; everyone after the last listed gets the last value. */
export const FINAL_PAYOUTS: readonly number[] = [8, 5, 3, 2, 1];
export const FINAL_MISS = -1;
/** Coins a tile's owner gets per camel in the stack that lands on it. */
export const TILE_COIN = 1;
export const DIE_FACES: readonly number[] = [1, 2, 3];
/** First lap round the table gets extra reading time. */
export const FIRST_TURN_MS = 60_000;
export const TURN_MS = 35_000;
export const turnMs = (state: Pick<DerbyState, "turn" | "playerCount">) => (state.turn < state.playerCount ? FIRST_TURN_MS : TURN_MS);

export const CAMEL_IDS = ["red", "yellow", "green", "blue", "purple"] as const;
export type CamelId = (typeof CAMEL_IDS)[number];

export const CAMELS: Record<CamelId, { name: string; dot: string; color: string; dark: string; ink: string }> = {
  red: { name: "불꽃", dot: "🔴", color: "#ef4444", dark: "#991b1b", ink: "#ffffff" },
  yellow: { name: "해바라기", dot: "🟡", color: "#facc15", dark: "#a16207", ink: "#422006" },
  green: { name: "선인장", dot: "🟢", color: "#22c55e", dark: "#166534", ink: "#ffffff" },
  blue: { name: "물결", dot: "🔵", color: "#3b82f6", dark: "#1e3a8a", ink: "#ffffff" },
  purple: { name: "별밤", dot: "🟣", color: "#a855f7", dark: "#581c87", ink: "#ffffff" },
};
export const camelLabel = (c: CamelId) => `${CAMELS[c].dot} ${CAMELS[c].name}`;

export type WeatherId = "clear" | "tailwind" | "heatwave" | "underdog" | "festival" | "highroller" | "thickMirage";
export const WEATHERS: Record<WeatherId, { emoji: string; name: string; rule: string; short: string }> = {
  clear: { emoji: "☀️", name: "쾌청", short: "특별한 일 없음", rule: "특별한 일이 없는 맑은 날이에요. 첫 구간은 항상 쾌청이에요." },
  tailwind: { emoji: "💨", name: "순풍", short: "주사위 3 → 4칸", rule: "주사위 눈 3이 나오면 3칸 대신 4칸을 달려요." },
  heatwave: { emoji: "🔥", name: "폭염", short: "선두 낙타 −1칸", rule: "굴린 순간 1등인 낙타(가장 앞 칸의 맨 위)는 1칸 덜 달려요(최소 1칸)." },
  underdog: { emoji: "🐢", name: "꼴찌의 반란", short: "꼴찌 낙타 +1칸", rule: "굴린 순간 꼴찌인 낙타(가장 뒤 칸의 맨 아래)는 1칸 더 달려요 — 위에 탄 낙타도 다 같이!" },
  festival: { emoji: "🎉", name: "축제의 밤", short: "1등 맞힌 표 +2", rule: "이번 구간 1등 낙타를 맞힌 구간 베팅표는 2코인을 더 받아요." },
  highroller: { emoji: "🪙", name: "큰손 등장", short: "주사위 뽑기 +2", rule: "주사위를 뽑으면 1코인 대신 2코인을 받아요." },
  thickMirage: { emoji: "🌫️", name: "짙은 신기루", short: "사막 타일 2칸", rule: "사막 타일 효과가 2배 — 🌴 오아시스는 2칸 앞으로, 🏜️ 신기루는 2칸 뒤로 보내요." },
};
export const WEATHER_IDS = Object.keys(WEATHERS) as WeatherId[];
/** Shuffled after the first (always clear) leg. */
export const WEATHER_DECK: readonly WeatherId[] = ["tailwind", "heatwave", "underdog", "festival", "highroller", "thickMirage"];

export type TileSide = "oasis" | "mirage";
export const TILE_SIDES: Record<TileSide, { emoji: string; name: string; short: string }> = {
  oasis: { emoji: "🌴", name: "오아시스", short: "+1칸 · 위에 올라탐" },
  mirage: { emoji: "🏜️", name: "신기루", short: "−1칸 · 아래로 깔림" },
};

export type Pile = "win" | "lose";
export const PILES: Record<Pile, { emoji: string; name: string }> = {
  win: { emoji: "🏆", name: "최종 우승" },
  lose: { emoji: "💀", name: "최종 꼴찌" },
};

// ───────────────────────── state ─────────────────────────

export interface LegBet {
  camel: CamelId;
  value: number;
}
export interface DesertTile {
  space: number;
  side: TileSide;
}
export interface FinalBet {
  seat: SeatIndex;
  camel: CamelId;
}

export interface PlayerState {
  coins: number;
  legBets: LegBet[];
  tile: DesertTile | null;
  /** final-bet colours already spent (one card per colour for the whole game) */
  finalUsed: CamelId[];
}

export interface MoveInfo {
  /** -1 = the opening placement */
  seat: SeatIndex;
  camel: CamelId;
  face: number;
  steps: number;
  from: number;
  to: number;
  /** the moving group, bottom → top */
  group: CamelId[];
  tile: { owner: SeatIndex; side: TileSide; space: number } | null;
  /** weather that changed this move (tail wind / heat / underdog) */
  weather: WeatherId | null;
  /** bumps every move — animation key */
  id: number;
}

export interface PayLine {
  seat: SeatIndex;
  camel: CamelId;
  /** ticket value (leg) or pile position (final) */
  value: number;
  delta: number;
  pile?: Pile;
}
export interface LegReport {
  leg: number;
  weather: WeatherId;
  order: CamelId[];
  lines: PayLine[];
}
export interface FinalReport {
  order: CamelId[];
  lines: PayLine[];
}

export type LogKind = "leg" | "roll" | "legBet" | "tile" | "tileHit" | "finalBet" | "legScore" | "finish" | "timeout" | "end";
export interface LogEntry {
  seq: number;
  kind: LogKind;
  seat: SeatIndex;
  camel?: CamelId;
  n?: number;
  m?: number;
  side?: TileSide;
  pile?: Pile;
  weather?: WeatherId;
}

export type Phase = "play" | "gameOver";

export interface DerbyState {
  playerCount: number;
  phase: Phase;
  leg: number;
  /** total turns taken (timer + "first lap" detection) */
  turn: number;
  current: SeatIndex;
  /** bumps on every applied action — actions carry it so a stale tap can't land on the next turn */
  step: number;
  /** spaces[s] = camels on space s, bottom → top (index 0 unused) */
  spaces: CamelId[][];
  /** dice still in the jar this leg */
  jar: CamelId[];
  /** dice drawn this leg, in order */
  rolled: { camel: CamelId; face: number }[];
  tickets: Record<CamelId, number[]>;
  players: PlayerState[];
  winPile: FinalBet[];
  losePile: FinalBet[];
  weather: WeatherId;
  weatherDeck: WeatherId[];
  lastMove: MoveInfo | null;
  lastLeg: LegReport | null;
  final: FinalReport | null;
  rng: number;
  seq: number;
  log: LogEntry[];
  statTally: StatTally;
}

export type EngineAction =
  | { type: "roll"; seat: SeatIndex; step: number }
  | { type: "legBet"; seat: SeatIndex; step: number; camel: CamelId }
  | { type: "tile"; seat: SeatIndex; step: number; space: number; side: TileSide }
  | { type: "finalBet"; seat: SeatIndex; step: number; camel: CamelId; pile: Pile }
  | { type: "timeout"; seat: SeatIndex; step: number };

/** An action without its seat/step stamp (what a UI button means). */
export type ActionBody = EngineAction extends infer A ? (A extends EngineAction ? Omit<A, "seat" | "step"> : never) : never;

const LOG_KEEP = 120;

export function isStateSyncStale(current: DerbyState | null, synced: DerbyState): boolean {
  if (!current) return false;
  return synced.seq < current.seq;
}

function log(s: DerbyState, e: Omit<LogEntry, "seq">) {
  s.seq++;
  s.log.push({ seq: s.seq, ...e });
  if (s.log.length > LOG_KEEP) s.log.splice(0, s.log.length - LOG_KEEP);
}

function nextRandom(s: DerbyState): number {
  const v = seededRng(s.rng)();
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  return v;
}

const freshTickets = (): Record<CamelId, number[]> => Object.fromEntries(CAMEL_IDS.map((c) => [c, [...LEG_TICKETS]])) as Record<CamelId, number[]>;

// ───────────────────────── track geometry (pure, shared with the odds/bots) ─────────────────────────

/** Where a camel is: space and height in its stack (0 = bottom). */
export function locate(spaces: readonly (readonly CamelId[])[], camel: CamelId): { space: number; level: number } {
  for (let sp = 0; sp < spaces.length; sp++) {
    const i = spaces[sp].indexOf(camel);
    if (i >= 0) return { space: sp, level: i };
  }
  return { space: 0, level: 0 };
}

/** Race order, first → last: furthest space first, top of a stack before the camels under it. */
export function raceOrder(spaces: readonly (readonly CamelId[])[]): CamelId[] {
  const out: CamelId[] = [];
  for (let sp = spaces.length - 1; sp >= 0; sp--) for (let i = spaces[sp].length - 1; i >= 0; i--) out.push(spaces[sp][i]);
  return out;
}

export const isFinished = (spaces: readonly (readonly CamelId[])[]) => spaces.slice(TRACK + 1).some((st) => st.length > 0);

/** Steps a die face gives `camel` under `weather` (who leads/trails is read before the move). */
export function stepsFor(spaces: readonly (readonly CamelId[])[], camel: CamelId, face: number, weather: WeatherId): { steps: number; changed: boolean } {
  if (weather === "tailwind" && face === 3) return { steps: 4, changed: true };
  if (weather === "heatwave" || weather === "underdog") {
    const order = raceOrder(spaces);
    if (weather === "heatwave" && order[0] === camel) return { steps: Math.max(1, face - 1), changed: face > 1 };
    if (weather === "underdog" && order[order.length - 1] === camel) return { steps: face + 1, changed: true };
  }
  return { steps: face, changed: false };
}

export type TileMap = Map<number, { owner: SeatIndex; side: TileSide }>;
export function tileMap(players: readonly PlayerState[]): TileMap {
  const m: TileMap = new Map();
  players.forEach((p, owner) => {
    if (p.tile) m.set(p.tile.space, { owner, side: p.tile.side });
  });
  return m;
}
export const tileStrength = (weather: WeatherId) => (weather === "thickMirage" ? 2 : 1);

/**
 * Moves `camel` (and everything on its back) `steps` spaces, in place. Landing on a
 * desert tile: 🌴 one more space (on top), 🏜️ one back (slides under). Tiles never chain.
 */
export function moveCamelInPlace(spaces: CamelId[][], camel: CamelId, steps: number, tiles: TileMap, strength: number): Omit<MoveInfo, "seat" | "camel" | "face" | "steps" | "weather" | "id"> {
  const { space: from, level } = locate(spaces, camel);
  const group = spaces[from].slice(level);
  spaces[from] = spaces[from].slice(0, level);
  let to = Math.min(SPACES - 1, from + steps);
  const tile = to <= TRACK ? tiles.get(to) : undefined;
  if (tile) {
    const landed = to;
    if (tile.side === "oasis") {
      to = Math.min(SPACES - 1, to + strength);
      spaces[to] = [...spaces[to], ...group];
    } else {
      to = Math.max(1, to - strength);
      spaces[to] = [...group, ...spaces[to]];
    }
    return { from, to, group, tile: { owner: tile.owner, side: tile.side, space: landed } };
  }
  spaces[to] = [...spaces[to], ...group];
  return { from, to, group, tile: null };
}

/** Where a tile may go: 2..16, no camel there, no other tile on or next to it (the seat's own old tile doesn't block). */
export function tileSpaces(state: DerbyState, seat: SeatIndex): number[] {
  const others = state.players.flatMap((p, i) => (i !== seat && p.tile ? [p.tile.space] : []));
  const out: number[] = [];
  for (let sp = 2; sp <= TRACK; sp++) {
    if (state.spaces[sp].length) continue;
    if (others.some((o) => Math.abs(o - sp) <= 1)) continue;
    out.push(sp);
  }
  return out;
}

// ───────────────────────── setup ─────────────────────────

export function startGame(playerCount: number, seed: number): DerbyState {
  const rng = seededRng(seed);
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, playerCount));
  const spaces: CamelId[][] = Array.from({ length: SPACES }, () => []);
  // opening: every die once, in a random order — later camels land on top
  for (const camel of shuffle([...CAMEL_IDS], rng)) {
    const face = DIE_FACES[Math.floor(rng() * DIE_FACES.length)];
    spaces[face] = [...spaces[face], camel];
  }
  const first = Math.floor(rng() * n);
  const s: DerbyState = {
    playerCount: n,
    phase: "play",
    leg: 1,
    turn: 0,
    current: first,
    step: 1,
    spaces,
    jar: [...CAMEL_IDS],
    rolled: [],
    tickets: freshTickets(),
    players: Array.from({ length: n }, (_, seat) => ({ coins: startCoinsFor((seat - first + n) % n, n), legBets: [], tile: null, finalUsed: [] })),
    winPile: [],
    losePile: [],
    weather: "clear",
    weatherDeck: shuffle([...WEATHER_DECK], rng),
    lastMove: null,
    lastLeg: null,
    final: null,
    rng: (seed ^ 0x5bd1e995) | 0,
    seq: 0,
    log: [],
    statTally: {},
  };
  log(s, { kind: "leg", seat: -1, n: 1, weather: "clear" });
  return s;
}

function clone(state: DerbyState): DerbyState {
  return {
    ...state,
    spaces: state.spaces.map((st) => [...st]),
    jar: [...state.jar],
    rolled: state.rolled.map((r) => ({ ...r })),
    tickets: Object.fromEntries(CAMEL_IDS.map((c) => [c, [...state.tickets[c]]])) as Record<CamelId, number[]>,
    players: state.players.map((p) => ({ coins: p.coins, legBets: p.legBets.map((b) => ({ ...b })), tile: p.tile ? { ...p.tile } : null, finalUsed: [...p.finalUsed] })),
    winPile: state.winPile.map((b) => ({ ...b })),
    losePile: state.losePile.map((b) => ({ ...b })),
    weatherDeck: [...state.weatherDeck],
    log: [...state.log],
  };
}

// ───────────────────────── legality ─────────────────────────

/** Whose decision it is right now (null once the race is over). */
export function currentActor(state: DerbyState): SeatIndex | null {
  return state.phase === "play" ? state.current : null;
}

export function isLegal(state: DerbyState, a: EngineAction): boolean {
  if (state.phase !== "play" || a.step !== state.step || a.seat !== state.current) return false;
  const p = state.players[a.seat];
  if (!p) return false;
  switch (a.type) {
    case "roll":
    case "timeout":
      return state.jar.length > 0;
    case "legBet":
      return CAMEL_IDS.includes(a.camel) && state.tickets[a.camel].length > 0;
    case "tile":
      if (a.side !== "oasis" && a.side !== "mirage") return false;
      if (!Number.isInteger(a.space) || !tileSpaces(state, a.seat).includes(a.space)) return false;
      // re-laying the same tile, same face, same space would be a free pass
      return !(p.tile && p.tile.space === a.space && p.tile.side === a.side);
    case "finalBet":
      return CAMEL_IDS.includes(a.camel) && (a.pile === "win" || a.pile === "lose") && !p.finalUsed.includes(a.camel);
  }
  return false;
}

/** Every legal action for `seat` right now (empty when it isn't their turn). */
export function getValidMoves(state: DerbyState, seat: SeatIndex): EngineAction[] {
  if (currentActor(state) !== seat) return [];
  const step = state.step;
  const out: EngineAction[] = [];
  if (state.jar.length) out.push({ type: "roll", seat, step });
  for (const camel of CAMEL_IDS) if (state.tickets[camel].length) out.push({ type: "legBet", seat, step, camel });
  const p = state.players[seat];
  for (const space of tileSpaces(state, seat))
    for (const side of ["oasis", "mirage"] as const) {
      const a: EngineAction = { type: "tile", seat, step, space, side };
      if (isLegal(state, a)) out.push(a);
    }
  for (const camel of CAMEL_IDS) {
    if (p.finalUsed.includes(camel)) continue;
    out.push({ type: "finalBet", seat, step, camel, pile: "win" });
    out.push({ type: "finalBet", seat, step, camel, pile: "lose" });
  }
  return out;
}

// ───────────────────────── reducer ─────────────────────────

function addCoins(s: DerbyState, seat: SeatIndex, delta: number): number {
  const p = s.players[seat];
  const before = p.coins;
  p.coins = Math.max(0, p.coins + delta);
  s.statTally = tallyMax(s.statTally, seat, "maxCoins", p.coins);
  return p.coins - before;
}

export const rollReward = (weather: WeatherId) => (weather === "highroller" ? 2 : ROLL_REWARD);

export function applyAction(state: DerbyState, action: EngineAction): DerbyState {
  if (!isLegal(state, action)) return state;
  const s = clone(state);
  const seat = action.seat;
  const p = s.players[seat];
  switch (action.type) {
    case "timeout":
      log(s, { kind: "timeout", seat });
      doRoll(s, seat);
      break;
    case "roll":
      doRoll(s, seat);
      break;
    case "legBet": {
      const value = s.tickets[action.camel].shift()!;
      p.legBets.push({ camel: action.camel, value });
      s.statTally = tallyAdd(s.statTally, seat, "legBets");
      log(s, { kind: "legBet", seat, camel: action.camel, n: value });
      break;
    }
    case "tile":
      p.tile = { space: action.space, side: action.side };
      s.statTally = tallyAdd(s.statTally, seat, "tiles");
      log(s, { kind: "tile", seat, n: action.space, side: action.side });
      break;
    case "finalBet": {
      p.finalUsed.push(action.camel);
      const pile = action.pile === "win" ? s.winPile : s.losePile;
      pile.push({ seat, camel: action.camel });
      s.statTally = tallyAdd(s.statTally, seat, "finalBets");
      // the colour stays secret — the log only says which pile
      log(s, { kind: "finalBet", seat, pile: action.pile });
      break;
    }
  }
  s.turn++;
  s.step++;
  if (s.phase === "play") s.current = (s.current + 1) % s.playerCount;
  return s;
}

function doRoll(s: DerbyState, seat: SeatIndex) {
  const idx = Math.floor(nextRandom(s) * s.jar.length);
  const camel = s.jar[idx];
  s.jar = s.jar.filter((_, i) => i !== idx);
  const face = DIE_FACES[Math.floor(nextRandom(s) * DIE_FACES.length)];
  const { steps, changed } = stepsFor(s.spaces, camel, face, s.weather);
  const moved = moveCamelInPlace(s.spaces, camel, steps, tileMap(s.players), tileStrength(s.weather));
  s.rolled.push({ camel, face });
  s.lastMove = { seat, camel, face, steps, weather: changed ? s.weather : null, id: s.seq + 1, ...moved };
  const gained = addCoins(s, seat, rollReward(s.weather));
  s.statTally = tallyAdd(s.statTally, seat, "rolls");
  log(s, { kind: "roll", seat, camel, n: face, m: gained });
  if (moved.tile) {
    const got = addCoins(s, moved.tile.owner, TILE_COIN * moved.group.length);
    s.statTally = tallyAdd(s.statTally, moved.tile.owner, "tileCoins", got);
    log(s, { kind: "tileHit", seat: moved.tile.owner, camel, side: moved.tile.side, n: moved.tile.space, m: got });
  }
  if (isFinished(s.spaces)) {
    log(s, { kind: "finish", seat: -1, camel: raceOrder(s.spaces)[0] });
    scoreLeg(s);
    scoreFinal(s);
    s.phase = "gameOver";
    finishStats(s);
    log(s, { kind: "end", seat: -1 });
    return;
  }
  if (s.jar.length === 0) {
    scoreLeg(s);
    nextLeg(s);
  }
}

/** Ticket payout for `camel` finishing the leg in `order`. */
export function legPayout(order: readonly CamelId[], bet: LegBet, weather: WeatherId): number {
  if (order[0] === bet.camel) return bet.value + (weather === "festival" ? 2 : 0);
  if (order[1] === bet.camel) return LEG_SECOND;
  return LEG_MISS;
}

function scoreLeg(s: DerbyState) {
  const order = raceOrder(s.spaces);
  const lines: PayLine[] = [];
  s.players.forEach((p, seat) => {
    for (const bet of p.legBets) {
      const delta = addCoins(s, seat, legPayout(order, bet, s.weather));
      lines.push({ seat, camel: bet.camel, value: bet.value, delta });
      if (order[0] === bet.camel) s.statTally = tallyAdd(s.statTally, seat, "legHits");
    }
    const legGain = lines.filter((l) => l.seat === seat).reduce((a, l) => a + l.delta, 0);
    s.statTally = tallyMax(s.statTally, seat, "maxLegGain", legGain);
  });
  s.lastLeg = { leg: s.leg, weather: s.weather, order, lines };
  log(s, { kind: "legScore", seat: -1, camel: order[0], n: s.leg });
}

function nextLeg(s: DerbyState) {
  s.leg++;
  s.jar = [...CAMEL_IDS];
  s.rolled = [];
  s.tickets = freshTickets();
  for (const p of s.players) {
    p.legBets = [];
    p.tile = null;
  }
  if (!s.weatherDeck.length) {
    const deck = [...WEATHER_DECK];
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(nextRandom(s) * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    s.weatherDeck = deck;
  }
  s.weather = s.weatherDeck.shift()!;
  log(s, { kind: "leg", seat: -1, n: s.leg, weather: s.weather });
}

function scorePile(s: DerbyState, pile: readonly FinalBet[], target: CamelId, kind: Pile): PayLine[] {
  const lines: PayLine[] = [];
  let hits = 0;
  pile.forEach((b, i) => {
    let pay = FINAL_MISS;
    if (b.camel === target) {
      pay = FINAL_PAYOUTS[Math.min(hits, FINAL_PAYOUTS.length - 1)];
      hits++;
      s.statTally = tallyAdd(s.statTally, b.seat, "finalHits");
      if (pay === FINAL_PAYOUTS[0]) s.statTally = tallyAdd(s.statTally, b.seat, "finalFirst");
    }
    const delta = addCoins(s, b.seat, pay);
    lines.push({ seat: b.seat, camel: b.camel, value: i + 1, delta, pile: kind });
  });
  return lines;
}

function scoreFinal(s: DerbyState) {
  const order = raceOrder(s.spaces);
  const lines = [...scorePile(s, s.winPile, order[0], "win"), ...scorePile(s, s.losePile, order[order.length - 1], "lose")];
  s.final = { order, lines };
}

// ───────────────────────── results ─────────────────────────

export interface RankedSeat {
  seat: SeatIndex;
  rank: number;
  coins: number;
}

/** Richest first; equal coins share a rank. */
export function computeRankings(state: DerbyState): RankedSeat[] {
  const rows = state.players.map((p, seat) => ({ seat, coins: p.coins }));
  rows.sort((a, b) => b.coins - a.coins || a.seat - b.seat);
  return rows.map((r) => ({ ...r, rank: 1 + rows.filter((o) => o.coins > r.coins).length }));
}

function finishStats(s: DerbyState) {
  const ranks = computeRankings(s);
  s.players.forEach((p, seat) => {
    s.statTally = tallyMax(s.statTally, seat, "maxCoins", p.coins);
    if (ranks.find((r) => r.seat === seat)?.rank === 1) s.statTally = tallyAdd(s.statTally, seat, "gamesWon");
  });
}
