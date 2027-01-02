import {
  ARRIVE,
  BALL_HIT,
  BALL_LOSS,
  CELL,
  COLOR_CLEAR,
  DEEP,
  DROP_IN_Y,
  EASY_MODES,
  FALL_COST,
  FINAL_K,
  GOLD,
  INTRO_FIRST_MS,
  INTRO_MS,
  MASH_MODES,
  MASH_SEGS,
  MODES,
  OUT_MS,
  PATH_OUT_MS,
  RANK_POINTS,
  RESULT_MS,
  SHOVE,
  SPEED,
  STEP_MS,
  SURVIVE_BONUS,
  sanitizeOptions,
  type GameOptions,
  type ModeId,
} from "./data";
import { cycleAt, goneAt, gridOf, isPad, layoutSegs, legAt, lightAt, planOf, segAt, stripCol, tileAt, tileX, tileZ, warnAt, wrongStep, type Open, type Seg, type World } from "./floor";
import { footTiles, knock, moveBody, newBody, pushApart, supported, type Body, type MoveInput } from "./body";

/**
 * 바닥 오락실 판정 — 방장 기기만 돌린다. 사람의 몸(떨어진 것 포함)은 각자 기기가 움직여 알려 오고(`applyInput`),
 * 방장은 갈 수 있는 거리인지만 확인한다. 💎 · 밀치기 · 공 · 점수 · 봇은 모두 여기서 정한다.
 * `MatchState`가 거의 그대로 스냅샷이 되므로 방장이 나가면 손님이 이어받을 수 있다.
 *
 * 경기 = 라운드마다 다른 모드, 마지막은 여러 모드가 10초씩 섞이는 총출동(점수 2배).
 * 라운드 안의 점수(raw)로 등수를 매기고, 등수 점수를 더해 우승을 가린다.
 */

export type Phase = "intro" | "play" | "result" | "gameOver";

export interface PlayerStats {
  gems: number;
  falls: number;
  shoves: number;
  /** 내가 민 사람이 바로 떨어진 횟수 */
  drops: number;
  ballHits: number;
  arrivals: number;
  firsts: number;
  /** 한 번도 안 떨어진 라운드 */
  clean: number;
  maxRaw: number;
}
const zeroStats = (): PlayerStats => ({ gems: 0, falls: 0, shoves: 0, drops: 0, ballHits: 0, arrivals: 0, firsts: 0, clean: 0, maxRaw: 0 });

export interface PlayerState extends Body {
  seat: number;
  bot: boolean;
  lv: number;
  away: boolean;
  /** 방장이 자리를 옮긴 횟수 — 오르면 그 사람 기기가 이 자리로 맞춘다 */
  fix: number;
  /** 0 = 멀쩡, 아니면 이 시각에 다시 들어온다 */
  outUntil: number;
  /** 밀린 횟수와 마지막으로 밀린 힘 (그 사람 기기가 자기 몸에 적용한다) */
  kn: number;
  kx: number;
  kz: number;
  hitBy: number;
  hitAt: number;
  shoveAt: number;
  /** 이 라운드 점수 · 아직 저장 안 된 💎 */
  raw: number;
  carry: number;
  falls: number;
  total: number;
  stats: PlayerStats;
}

/** 0 💎 · 1 누구의 칸 · 2 두더지 · 3 ⭐ · 4 💣 */
export type MarkKind = 0 | 1 | 2 | 3 | 4;
export interface Mark {
  id: number;
  i: number;
  k: MarkKind;
  s: number;
  until: number;
}
export interface LightBall {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  t0: number;
  /** 마지막으로 친 사람 (−1 = 아무도) */
  s: number;
}

export type GameEvent = { id: number; at: number } & (
  | { k: "round"; round: number }
  | { k: "go" }
  | { k: "seg"; m: ModeId }
  | { k: "pick"; s: number; i: number; n: number }
  | { k: "bank"; s: number; n: number }
  | { k: "fall"; s: number; by: number; x: number; z: number }
  | { k: "back"; s: number }
  | { k: "shove"; s: number; hit: number }
  | { k: "bomb"; s: number; i: number }
  | { k: "clear"; s: number }
  | { k: "arrive"; s: number; n: number }
  | { k: "caught"; s: number }
  | { k: "bat"; s: number }
  | { k: "ball"; s: number; by: number }
  | { k: "quake" }
  | { k: "end" }
  | { k: "over" }
);

export interface RoundSummary {
  round: number;
  /** 모드 (총출동이면 여러 개) */
  modes: ModeId[];
  mash: boolean;
  raw: number[];
  rank: number[];
  pts: number[];
}

export interface MatchState {
  v: 1;
  seed: number;
  rng: number;
  t: number;
  seatCount: number;
  options: GameOptions;
  round: number;
  /** 라운드마다 나올 모드 (마지막 총출동은 여러 개) */
  deck: ModeId[][];
  phase: Phase;
  phaseEnd: number;
  segs: Seg[];
  players: PlayerState[];
  marks: Mark[];
  markSeq: number;
  opens: Open[];
  balls: LightBall[];
  /** 이번 구간에서 마지막으로 처리한 장면 (같은 장면을 두 번 처리하지 않게) */
  seg: number;
  scene: number;
  nextSpawn: number;
  arrived: number[];
  events: GameEvent[];
  eventSeq: number;
  history: RoundSummary[];
  ranks: number[] | null;
}

export interface SeatSpec {
  bot: boolean;
  level: number;
}

/** 손님·나의 기기가 보내는 것 */
export interface PlayerInput {
  /** 라운드 번호 · 마지막으로 맞춘 fix */
  r: number;
  fx: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  a: number;
  g: 0 | 1;
  /** 떨어진 횟수 · 떨어진 칸 · 밀치기를 누른 횟수 (줄지 않는 수) */
  f: number;
  o: number;
  p: number;
}

export interface BotMemory {
  thinkAt: number;
  goal: number;
  reactAt: number;
  scene: number;
  greedy: number;
  blind: boolean;
  slip: boolean;
  step: number;
  wrong: Set<number>;
  dirX: number;
  dirZ: number;
  shove: boolean;
  move: MoveInput;
  moveAt: number;
  offX: number;
  offZ: number;
}
export const newMemory = (): BotMemory => ({ thinkAt: 0, goal: -1, reactAt: 0, scene: -1, greedy: 0.5, blind: false, slip: false, step: 0, wrong: new Set(), dirX: 0, dirZ: 0, shove: false, move: { mx: 0, mz: 0, jump: false }, moveAt: 0, offX: 0, offZ: 0 });

export interface HostRuntime {
  state: MatchState;
  bots: BotMemory[];
  /** 사람마다 마지막으로 처리한 누른 횟수 (−1 = 아직 없음) · 마지막으로 소식을 받은 시각 */
  seen: { f: number; p: number; at: number }[];
  think: (rt: HostRuntime, seat: number) => MoveInput & { shove: boolean };
  /** 봇 전용 난수 */
  botRng: { rng: number };
  acc: number;
  trail: Map<number, number>;
}

/* ── 난수 · 조회 ───────────────────────────────────────────────────── */

export function rnd(s: { rng: number }): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const isOut = (p: Pick<PlayerState, "outUntil">, t: number) => p.outUntil > t;
export const worldOf = (s: Pick<MatchState, "seatCount" | "segs" | "opens" | "phase">): World => ({ seatCount: s.seatCount, segs: s.segs, opens: s.opens, live: s.phase === "intro" || s.phase === "play" });
export const isFinalRound = (s: Pick<MatchState, "round" | "deck">) => s.round >= s.deck.length;

/** 라운드마다 모드 하나씩, 겹치지 않게 섞고 마지막에 총출동 */
export function dealModes(seed: number, options: GameOptions): ModeId[][] {
  const r = { rng: seed ^ 0x51ab };
  const pool = MODES.filter((m) => !options.off.includes(m));
  const shuffle = <T>(a: readonly T[]): T[] => {
    const b = [...a];
    for (let i = b.length - 1; i > 0; i--) {
      const j = Math.floor(rnd(r) * (i + 1));
      [b[i], b[j]] = [b[j], b[i]];
    }
    return b;
  };
  const rounds: ModeId[] = [];
  const easy = shuffle(pool.filter((m) => EASY_MODES.includes(m)))[0];
  while (rounds.length < options.rounds - 1) {
    const last = rounds[rounds.length - 1];
    let next = shuffle(pool);
    if (rounds.length === 0 && easy) next = [easy, ...next.filter((m) => m !== easy)];
    else if (next[0] === last) next = [...next.slice(1), next[0]];
    rounds.push(...next);
  }
  rounds.length = options.rounds - 1;
  const mix = shuffle(MASH_MODES.filter((m) => pool.includes(m)));
  const mash: ModeId[] = [];
  const src = mix.length > 0 ? mix : (["drop", "holes"] as ModeId[]);
  for (let k = 0; k < MASH_SEGS; k++) mash.push(src[k % src.length]);
  return [...rounds.map((m) => [m]), mash];
}

type EventBody = GameEvent extends infer E ? (E extends GameEvent ? Omit<E, "id" | "at"> : never) : never;
function emit(s: MatchState, e: EventBody) {
  s.events.push({ ...(e as object), id: ++s.eventSeq, at: Math.round(s.t) } as GameEvent);
}

/* ── 만들기 ─────────────────────────────────────────────────────────── */

export function createMatch(seed: number, seats: SeatSpec[], options?: Partial<GameOptions>): MatchState {
  const opts = sanitizeOptions(options);
  const s: MatchState = {
    v: 1,
    seed,
    rng: seed | 0,
    t: 0,
    seatCount: seats.length,
    options: opts,
    round: 0,
    deck: dealModes(seed, opts),
    phase: "intro",
    phaseEnd: 0,
    segs: [],
    players: seats.map((o, seat): PlayerState => ({ ...newBody(), seat, bot: o.bot, lv: o.level, away: false, fix: 0, outUntil: 0, kn: 0, kx: 0, kz: 0, hitBy: -1, hitAt: -9999, shoveAt: -9999, raw: 0, carry: 0, falls: 0, total: 0, stats: zeroStats() })),
    marks: [],
    markSeq: 0,
    opens: [],
    balls: [],
    seg: -1,
    scene: -1,
    nextSpawn: 0,
    arrived: [],
    events: [],
    eventSeq: 0,
    history: [],
    ranks: null,
  };
  startRound(s, 1);
  return s;
}

export function createHost(state: MatchState, think: HostRuntime["think"]): HostRuntime {
  return { state, bots: state.players.map(newMemory), seen: state.players.map(() => ({ f: -1, p: -1, at: state.t })), think, botRng: { rng: state.seed ^ 0x2f6e2b1 }, acc: 0, trail: new Map() };
}

function put(p: PlayerState, x: number, y: number, z: number, face: number) {
  Object.assign(p, newBody(), { x, y, z, face, gr: y <= 0, outUntil: 0, fix: p.fix + 1 });
}

/** 길 외우기 출발 띠의 자리 */
function stripSpot(s: MatchState, seat: number, dir: 1 | -1) {
  const g = gridOf(s.seatCount);
  const k = (seat + 0.5) / s.seatCount;
  return { x: -dir * (g.hw - CELL * (seat % 2 ? 0.55 : 1.45)), z: (k - 0.5) * (g.hd * 2 - 1.4), face: dir > 0 ? 0 : Math.PI };
}

export function startRound(s: MatchState, round: number) {
  s.round = round;
  s.phase = "intro";
  const start = s.t + (round === 1 ? INTRO_FIRST_MS : INTRO_MS);
  s.phaseEnd = start;
  const modes = s.deck[round - 1];
  s.segs = layoutSegs(modes.map((m) => ({ m, rs: Math.floor(rnd(s) * 1e9) })), modes.length > 1, start, s.seatCount);
  s.marks = [];
  s.opens = [];
  s.balls = [];
  s.seg = -1;
  s.scene = -1;
  s.arrived = [];
  const g = gridOf(s.seatCount);
  for (const p of s.players) {
    if (modes[0] === "path") {
      const q = stripSpot(s, p.seat, 1);
      put(p, q.x, 0, q.z, q.face);
    } else {
      // 라운드마다 자리를 한 칸씩 돌린다
      const a = ((p.seat + round) / s.seatCount) * Math.PI * 2;
      put(p, Math.cos(a) * g.hw * 0.55, 0, Math.sin(a) * g.hd * 0.55, a + Math.PI);
    }
    p.raw = 0;
    p.carry = 0;
    p.falls = 0;
    p.hitAt = -9999;
    p.shoveAt = -9999;
  }
  emit(s, { k: "round", round });
}

/* ── 사람 입력 ──────────────────────────────────────────────────────── */

const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null);

export function applyInput(rt: HostRuntime, seat: number, inp: PlayerInput) {
  const s = rt.state;
  const p = s.players[seat];
  if (!p || p.bot || p.away || !inp || typeof inp !== "object") return;
  const g = gridOf(s.seatCount);
  const x = num(inp.x, -g.hw, g.hw);
  const y = num(inp.y, -DEEP * 2, 12);
  const z = num(inp.z, -g.hd, g.hd);
  const vx = num(inp.vx, -14, 14);
  const vz = num(inp.vz, -14, 14);
  const a = num(inp.a, -50, 50);
  const f = num(inp.f, 0, 1e9);
  const shove = num(inp.p, 0, 1e9);
  if (x === null || y === null || z === null || vx === null || vz === null || a === null || f === null || shove === null) return;
  const seen = rt.seen[seat];
  const gap = Math.max(0, s.t - seen.at);
  seen.at = s.t;
  // 처음 온 소식(또는 이어받은 방장)은 지금 횟수를 기준으로 삼는다
  if (seen.f < 0) seen.f = f;
  if (seen.p < 0) seen.p = shove;
  if (inp.r !== s.round || inp.fx !== p.fix) {
    seen.f = f;
    seen.p = shove;
    return;
  }
  const far = Math.hypot(x - p.x, z - p.z);
  if (far > 2.4 + ((SPEED * 1.9 + SHOVE.v * 0.5) * gap) / 1000) {
    p.fix++;
    return;
  }
  Object.assign(p, { x, y, z, vx, vz, face: a, gr: inp.g === 1 });
  if (f > seen.f) {
    seen.f = f;
    const o = num(inp.o, -1, g.n - 1);
    if (o !== null && o >= 0 && wrongStep(worldOf(s), Math.round(o), s.t)) openTile(s, Math.round(o), s.t, legEnd(s));
    dropOut(s, p);
  }
  if (shove > seen.p) {
    seen.p = shove;
    shoveBy(rt, p);
  }
}

export function setAway(rt: HostRuntime, seat: number, away: boolean) {
  const p = rt.state.players[seat];
  if (!p || p.bot === away) return;
  // 사람이 나가면 AI가 이어 하고, 돌아오면 다시 사람이 한다
  if (away) {
    p.away = true;
    p.bot = true;
    p.lv = 5;
  } else if (p.away) {
    p.away = false;
    p.bot = false;
    p.fix++;
    rt.seen[seat] = { f: -1, p: -1, at: rt.state.t };
  }
  rt.bots[seat] = newMemory();
}

/* ── 사건 ───────────────────────────────────────────────────────────── */

/** 틀린 길을 밟으면 거의 바로 꺼진다 (코요테 시간을 빼면 0.04초 — 달려서 건너뛸 수 없게) */
export const WRONG_MS = -100;

function legEnd(s: MatchState): number {
  const seg = segAt(worldOf(s), s.t);
  if (!seg) return s.t;
  const l = legAt(planOf(seg, s.seatCount), (s.t - seg.from) / 1000);
  return l ? seg.from + l.leg.end * 1000 : seg.until;
}

function openTile(s: MatchState, i: number, a: number, b: number) {
  const had = s.opens.find((o) => o.i === i && o.b > s.t);
  if (had) {
    had.a = Math.min(had.a, a);
    had.b = Math.max(had.b, b);
  } else s.opens.push({ i, a: Math.round(a), b: Math.round(b) });
}

function dropOut(s: MatchState, p: PlayerState) {
  if (isOut(p, s.t) || s.phase !== "play") {
    if (s.phase !== "play") safeReturn(s, p);
    return;
  }
  const seg = segAt(worldOf(s), s.t);
  p.outUntil = s.t + (seg?.m === "path" ? PATH_OUT_MS : OUT_MS);
  p.falls++;
  p.stats.falls++;
  const by = s.t - p.hitAt < 1700 ? p.hitBy : -1;
  if (by >= 0 && by !== p.seat) s.players[by].stats.drops++;
  p.carry = 0;
  // 바닥 낙하는 든 💎를, 길 외우기는 시간을 잃는 것으로 충분하다
  if (seg && seg.m !== "drop" && seg.m !== "path") p.raw = Math.max(0, p.raw - FALL_COST);
  emit(s, { k: "fall", s: p.seat, by, x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 });
}

/** 앞으로 1.6초 동안 멀쩡할 칸 */
function safeTile(s: MatchState): number {
  const w = worldOf(s);
  const g = gridOf(s.seatCount);
  const ok = (i: number, strict: boolean) => {
    for (const d of strict ? [0, 400, 800, 1200, 1700] : [800, 1000]) if (goneAt(w, i, s.t + d)) return false;
    return !s.marks.some((m) => m.i === i && m.k === 4) && (!strict || s.players.every((p) => Math.hypot(p.x - tileX(g, i), p.z - tileZ(g, i)) > 1.3));
  };
  for (let k = 0; k < 90; k++) {
    const c = 1 + Math.floor(rnd(s) * (g.w - 2));
    const r = 1 + Math.floor(rnd(s) * (g.d - 2));
    if (ok(r * g.w + c, k < 60)) return r * g.w + c;
  }
  for (let i = 0; i < g.n; i++) if (ok(i, false)) return i;
  return -1;
}

function safeReturn(s: MatchState, p: PlayerState) {
  const g = gridOf(s.seatCount);
  const seg = segAt(worldOf(s), s.t);
  if (seg?.m === "path") {
    const l = legAt(planOf(seg, s.seatCount), (s.t - seg.from) / 1000);
    const q = stripSpot(s, p.seat, l?.leg.dir ?? 1);
    put(p, q.x, 1.6, q.z, q.face);
  } else {
    const i = safeTile(s);
    if (i < 0) {
      p.outUntil = s.t + 250;
      return;
    }
    put(p, tileX(g, i), DROP_IN_Y, tileZ(g, i), p.face);
  }
  emit(s, { k: "back", s: p.seat });
}

/** 밀치기: 앞쪽 부채꼴의 사람을 날리고, 공이 있으면 친다 */
export function shoveBy(rt: HostRuntime, p: PlayerState): boolean {
  const s = rt.state;
  if (isOut(p, s.t) || p.fall || p.stun > 0 || s.t < p.shoveAt + SHOVE.cd || s.phase === "result" || s.phase === "gameOver") return false;
  p.shoveAt = s.t;
  p.stats.shoves++;
  const cx = Math.cos(p.face);
  const cz = Math.sin(p.face);
  let hit = -1;
  for (const q of s.players) {
    if (q === p || isOut(q, s.t) || q.fall || Math.abs(q.y - p.y) > 1.1) continue;
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d > SHOVE.range || (d > 0.5 && Math.abs(Math.atan2(cx * dz - cz * dx, cx * dx + cz * dz)) > SHOVE.arc)) continue;
    const n = Math.max(0.01, d);
    bump(s, q, p.seat, (dx / n) * 0.6 + cx * 0.4, (dz / n) * 0.6 + cz * 0.4, SHOVE.v);
    hit = q.seat;
  }
  for (const b of s.balls) {
    const q = ballAt(s, b, s.t);
    if (Math.hypot(q.x - p.x, q.z - p.z) > SHOVE.ballRange) continue;
    const v = Math.min(10, Math.max(6.2, Math.hypot(b.vx, b.vz) * 1.12));
    Object.assign(b, { x: q.x, z: q.z, vx: cx * v, vz: cz * v, t0: s.t, s: p.seat });
    emit(s, { k: "bat", s: p.seat });
  }
  emit(s, { k: "shove", s: p.seat, hit });
  return true;
}

function bump(s: MatchState, q: PlayerState, by: number, dx: number, dz: number, v: number) {
  const l = Math.max(0.01, Math.hypot(dx, dz));
  q.kn++;
  q.kx = (dx / l) * v;
  q.kz = (dz / l) * v;
  q.hitBy = by;
  q.hitAt = s.t;
  if (q.bot) knock(q, q.kx, q.kz, SHOVE.up, SHOVE.stun);
}

/** 벽에 튕기며 가는 공의 자리 */
function fold(v: number, h: number): { p: number; flip: boolean } {
  const L = h * 2;
  let u = (v + h) % (L * 2);
  if (u < 0) u += L * 2;
  return u <= L ? { p: u - h, flip: false } : { p: L * 2 - u - h, flip: true };
}
export function ballAt(s: Pick<MatchState, "seatCount">, b: LightBall, t: number): { x: number; z: number; vx: number; vz: number } {
  const g = gridOf(s.seatCount);
  const dt = Math.max(0, t - b.t0) / 1000;
  const x = fold(b.x + b.vx * dt, g.hw - 0.4);
  const z = fold(b.z + b.vz * dt, g.hd - 0.4);
  return { x: x.p, z: z.p, vx: x.flip ? -b.vx : b.vx, vz: z.flip ? -b.vz : b.vz };
}

/* ── 모드 ───────────────────────────────────────────────────────────── */

function addMark(s: MatchState, i: number, k: MarkKind, seat: number, until: number) {
  s.marks.push({ id: ++s.markSeq, i, k, s: seat, until: Math.round(until) });
}
/** 비어 있고 잠깐은 멀쩡할 칸 */
function freeTile(s: MatchState, avoid?: (i: number) => boolean): number {
  const g = gridOf(s.seatCount);
  const w = worldOf(s);
  for (let k = 0; k < 40; k++) {
    const i = Math.floor(rnd(s) * g.n);
    if (s.marks.some((m) => m.i === i) || goneAt(w, i, s.t) || goneAt(w, i, s.t + 700) || avoid?.(i)) continue;
    if (k < 25 && s.players.some((p) => Math.hypot(p.x - tileX(g, i), p.z - tileZ(g, i)) < 1.4)) continue;
    return i;
  }
  return -1;
}
function scatterGems(s: MatchState, n: number, avoid?: (i: number) => boolean) {
  for (let k = 0; k < n; k++) {
    const i = freeTile(s, avoid);
    if (i >= 0) addMark(s, i, 0, -1, s.t + 60_000);
  }
}

function enterSeg(rt: HostRuntime, k: number) {
  const s = rt.state;
  s.seg = k;
  s.scene = -1;
  s.marks = [];
  s.opens = s.opens.filter((o) => o.b > s.t && s.t - o.a < 2000 && s.segs[k].mash);
  s.balls = [];
  s.arrived = [];
  s.nextSpawn = s.t;
  rt.trail.clear();
  for (const p of s.players) p.carry = 0;
  const seg = s.segs[k];
  if (seg.mash) emit(s, { k: "seg", m: seg.m });
  if (seg.m === "holes" || seg.m === "gap" || seg.m === "freeze") scatterGems(s, s.seatCount + 5);
  if (seg.m === "ball") {
    scatterGems(s, Math.ceil(s.seatCount / 2) + 2);
    addBall(s);
    if (s.seatCount >= 4 || seg.mash) addBall(s);
  }
}

function addBall(s: MatchState) {
  const a = rnd(s) * Math.PI * 2;
  const v = 4.6;
  s.balls.push({ id: ++s.markSeq, x: 0, z: 0, vx: Math.cos(a) * v, vz: Math.sin(a) * v, t0: s.t + 500, s: -1 });
}

const SHAPES: readonly (readonly [number, number][])[] = [
  [[0, 0], [1, 0], [0, 1], [1, 1]],
  [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]],
  [[0, 0], [1, 0], [2, 0], [3, 0]],
  [[0, 0], [0, 1], [0, 2]],
  [[0, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]],
  [[0, 0], [1, 0], [1, 1]],
];

function modeStep(rt: HostRuntime, seg: Seg) {
  const s = rt.state;
  const g = gridOf(s.seatCount);
  const plan = planOf(seg, s.seatCount);
  const u = (s.t - seg.from) / 1000;
  const w = worldOf(s);
  const scene = (v: number) => {
    if (s.scene === v) return false;
    s.scene = v;
    return true;
  };
  s.marks = s.marks.filter((m) => m.until > s.t && !goneAt(w, m.i, s.t));
  s.opens = s.opens.filter((o) => o.b > s.t - 300);

  if (seg.m === "drop") {
    const c = cycleAt(plan, u);
    if (!c) return;
    const k = plan.cycles.indexOf(c);
    const v = u - c.t0;
    if (v < c.collect) {
      if (scene(k * 4)) scatterGems(s, Math.round(s.seatCount * 1.8) + 6, (i) => c.pads.has(i));
    } else if (v < c.collect + c.warn) scene(k * 4 + 1);
    else if (v < c.collect + c.warn + c.gone) {
      if (scene(k * 4 + 2)) {
        s.marks = [];
        emit(s, { k: "quake" });
      }
    } else if (scene(k * 4 + 3)) {
      for (const p of s.players) {
        if (isOut(p, s.t) || p.fall) continue;
        const n = p.carry + SURVIVE_BONUS;
        p.raw += n;
        p.carry = 0;
        emit(s, { k: "bank", s: p.seat, n });
      }
    }
  } else if (seg.m === "holes" || seg.m === "gap" || seg.m === "freeze" || seg.m === "ball") {
    const want = seg.m === "ball" ? Math.ceil(s.seatCount / 2) + 2 : s.seatCount + 5;
    if (s.t >= s.nextSpawn && s.marks.length < want) {
      s.nextSpawn = s.t + 260;
      scatterGems(s, 1);
    }
    if (seg.m === "freeze") freezeStep(s, lightAt(plan, u));
    if (seg.m === "ball") {
      if (!seg.mash && u > 12 && s.balls.length < (s.seatCount >= 4 ? 3 : 2)) addBall(s);
      ballStep(rt);
    }
  } else if (seg.m === "color") {
    const k = Math.floor(u / 5);
    if (u < plan.dur - 1.5 && scene(k)) {
      s.marks = [];
      s.arrived = [];
      const each = s.seatCount > 5 ? 5 : 6;
      const until = Math.min(seg.until, seg.from + (k + 1) * 5000);
      for (let j = 0; j < each; j++)
        for (const p of s.players) {
          const i = freeTile(s);
          if (i >= 0) addMark(s, i, 1, p.seat, until);
        }
      for (let j = 0; j < 7 + Math.floor(s.seatCount / 2) + k; j++) {
        const i = freeTile(s);
        if (i >= 0) addMark(s, i, 4, -1, until);
      }
    }
  } else if (seg.m === "mole") {
    if (s.t >= s.nextSpawn && u < plan.dur - 1) {
      s.nextSpawn = s.t + Math.max(520, 1050 - s.seatCount * 45 - u * 7);
      const roll = rnd(s);
      const life = 2700 - Math.min(700, u * 25);
      if (roll < 0.2) {
        const i = freeTile(s);
        if (i >= 0) addMark(s, i, 3, -1, s.t + life * 0.9);
      } else {
        const c = freeTile(s);
        const fake = roll > 0.78;
        if (c >= 0)
          for (const [a, b] of SHAPES[Math.floor(rnd(s) * SHAPES.length)]) {
            const x = (c % g.w) + a;
            const z = Math.floor(c / g.w) + b;
            const i = z * g.w + x;
            if (x < 0 || z < 0 || x >= g.w || z >= g.d || s.marks.some((m) => m.i === i) || goneAt(w, i, s.t)) continue;
            addMark(s, i, fake ? 4 : 2, -1, s.t + life);
          }
      }
    }
  } else if (seg.m === "path") {
    const l = legAt(plan, u);
    if (!l) return;
    if (scene(l.k)) {
      s.opens = [];
      s.arrived = [];
      for (const p of s.players) {
        const at = tileAt(g, p.x, p.z);
        if (!isOut(p, s.t) && !p.fall && at >= 0 && stripCol(g, at, l.leg.dir > 0 ? -1 : 1)) continue;
        const q = stripSpot(s, p.seat, l.leg.dir);
        put(p, q.x, 0, q.z, q.face);
      }
      for (const m of rt.bots) m.scene = -1;
    }
    for (const p of s.players) {
      if (isOut(p, s.t) || !p.gr) continue;
      const at = tileAt(g, p.x, p.z);
      if (wrongStep(w, at, s.t)) openTile(s, at, s.t + (p.bot ? WRONG_MS : 320), seg.from + l.leg.end * 1000);
      else if (at >= 0 && !s.arrived.includes(p.seat) && stripCol(g, at, l.leg.dir > 0 ? 1 : -1)) {
        s.arrived.push(p.seat);
        const n = ARRIVE[Math.min(ARRIVE.length - 1, s.arrived.length - 1)];
        p.raw += n;
        p.stats.arrivals++;
        emit(s, { k: "arrive", s: p.seat, n });
      }
    }
  }
}

/** 빨간불에 움직인 사람의 발밑을 연다 */
function freezeStep(s: MatchState, light: { color: string; since: number }) {
  if (light.color !== "red" || light.since < 0.38) return;
  for (const p of s.players) {
    // 사람은 소식이 오가는 시간만큼 더 봐준다
    if (!p.bot && light.since < 0.52) continue;
    if (isOut(p, s.t) || p.fall || (!p.gr && light.since < 0.9) || Math.hypot(p.vx, p.vz) < 0.9) continue;
    const feet = footTiles(s.seatCount, p.x, p.z);
    if (feet.some((i) => s.opens.some((o) => o.i === i && o.b > s.t))) continue;
    for (const i of feet) openTile(s, i, s.t + 40, s.t + 1700);
    emit(s, { k: "caught", s: p.seat });
  }
}

function ballStep(rt: HostRuntime) {
  const s = rt.state;
  const g = gridOf(s.seatCount);
  for (const b of s.balls) {
    if (s.t < b.t0) continue;
    const q = ballAt(s, b, s.t);
    const at = tileAt(g, q.x, q.z);
    if (at !== rt.trail.get(b.id)) {
      const old = rt.trail.get(b.id);
      rt.trail.set(b.id, at);
      // 주인이 있는 공만 자국을 낸다 (시작하자마자 구멍투성이가 되지 않게)
      if (old !== undefined && old >= 0 && b.s >= 0) openTile(s, old, s.t + 200, s.t + 1250);
    }
    for (const p of s.players) {
      if (isOut(p, s.t) || p.fall || p.y > 0.95 || p.seat === b.s || s.t - p.hitAt < 900 || s.t - p.shoveAt < 260) continue;
      const dx = p.x - q.x;
      const dz = p.z - q.z;
      if (Math.hypot(dx, dz) > 0.74) continue;
      bump(s, p, b.s, q.vx * 0.6 + dx, q.vz * 0.6 + dz, 6);
      p.raw = Math.max(0, p.raw - BALL_LOSS);
      if (b.s >= 0) {
        s.players[b.s].raw += BALL_HIT;
        s.players[b.s].stats.ballHits++;
      }
      emit(s, { k: "ball", s: p.seat, by: b.s });
    }
  }
}

/** 발로 밟은 칸의 표시 줍기 */
function pickStep(s: MatchState, seg: Seg) {
  if (s.marks.length === 0) return;
  const g = gridOf(s.seatCount);
  const n = s.players.length;
  // 앞자리가 늘 먼저 줍지 않게 차례를 돌린다
  const from = Math.floor(s.t / STEP_MS) % n;
  for (let j = 0; j < n; j++) {
    const p = s.players[(from + j) % n];
    if (isOut(p, s.t) || p.fall || p.y > 0.12) continue;
    const at = tileAt(g, p.x, p.z);
    const k = s.marks.findIndex((m) => m.i === at);
    if (k < 0) continue;
    const m = s.marks[k];
    if (m.k === 1 && m.s !== p.seat) continue;
    s.marks.splice(k, 1);
    if (m.k === 4) {
      for (const i of footTiles(s.seatCount, p.x, p.z)) openTile(s, i, s.t + 90, s.t + 1800);
      emit(s, { k: "bomb", s: p.seat, i: m.i });
      continue;
    }
    const v = m.k === 3 ? GOLD : 1;
    if (seg.m === "drop") p.carry += v;
    else p.raw += v;
    p.stats.gems += v;
    emit(s, { k: "pick", s: p.seat, i: m.i, n: v });
    if (m.k === 1 && !s.marks.some((q) => q.k === 1 && q.s === p.seat) && s.arrived.length === 0) {
      s.arrived.push(p.seat);
      p.raw += COLOR_CLEAR;
      emit(s, { k: "clear", s: p.seat });
    }
  }
}

/* ── 한 스텝 ────────────────────────────────────────────────────────── */

export function step(rt: HostRuntime) {
  const s = rt.state;
  s.t += STEP_MS;
  if (s.phase === "gameOver") return;
  if (s.phase === "result") {
    if (s.t < s.phaseEnd) return;
    if (s.round >= s.deck.length) return finish(s);
    startRound(s, s.round + 1);
    rt.bots = s.players.map(newMemory);
    return;
  }
  if (s.phase === "intro" && s.t >= s.phaseEnd) {
    s.phase = "play";
    s.phaseEnd = s.segs[s.segs.length - 1].until;
    emit(s, { k: "go" });
  }
  const w = worldOf(s);
  const seg = segAt(w, s.t);
  if (seg) {
    const k = s.segs.indexOf(seg);
    if (k !== s.seg) enterSeg(rt, k);
    modeStep(rt, seg);
  } else if (s.marks.length + s.balls.length > 0) {
    s.marks = [];
    s.balls = [];
  }

  const w2 = worldOf(s);
  for (const p of s.players) {
    if (p.outUntil > 0 && s.t >= p.outUntil) {
      p.outUntil = 0;
      safeReturn(s, p);
      continue;
    }
    if (p.bot) {
      const live = !isOut(p, s.t) && !p.fall;
      const inp = live ? rt.think(rt, p.seat) : { mx: 0, mz: 0, jump: false, shove: false };
      if (p.y < -DEEP) continue;
      moveBody(p, inp, STEP_MS, w2, s.t);
      if (live) for (const q of s.players) if (q !== p && !isOut(q, s.t)) pushApart(p, q.x, q.y, q.z, q.bot ? 0.5 : 0.8);
      if (p.fall && live) dropOut(s, p);
      else if (live && inp.shove) shoveBy(rt, p);
    } else if (!isOut(p, s.t)) {
      const quiet = s.t - rt.seen[p.seat].at;
      if (quiet > 700) {
        // 소식이 끊긴 사람은 그 자리에 멈춘다
        p.vx = 0;
        p.vz = 0;
      }
      // 바닥이 없어졌는데도 서 있다고 하면 떨어뜨린다
      if (p.gr && !supported(w2, p.x, p.z, s.t) && !supported(w2, p.x, p.z, s.t - 420)) {
        p.fall = true;
        p.gr = false;
        p.fix++;
        dropOut(s, p);
      }
    } else if (p.fall && p.y > -DEEP) {
      p.vy -= 21 * (STEP_MS / 1000);
      p.y += p.vy * (STEP_MS / 1000);
    }
  }
  if (seg) pickStep(s, seg);
  if (s.phase === "play" && s.t >= s.phaseEnd) endRound(s);
}

/** 같은 점수는 같은 등수 */
export function rankOf(v: number[]): number[] {
  return v.map((x) => 1 + v.filter((y) => y > x).length);
}

function endRound(s: MatchState) {
  const raw = s.players.map((p) => p.raw);
  const rank = rankOf(raw);
  const k = isFinalRound(s) ? FINAL_K : 1;
  const pts = rank.map((r, seat) => (raw[seat] > 0 ? RANK_POINTS[r - 1] * k : 0));
  for (const p of s.players) {
    p.total += pts[p.seat];
    p.stats.maxRaw = Math.max(p.stats.maxRaw, p.raw);
    if (rank[p.seat] === 1 && p.raw > 0) p.stats.firsts++;
    if (p.falls === 0) p.stats.clean++;
    if (p.outUntil > 0 || p.fall) {
      p.outUntil = 0;
      const a = (p.seat / s.seatCount) * Math.PI * 2;
      put(p, Math.cos(a) * 2.5, 0, Math.sin(a) * 2.5, a + Math.PI);
    }
    p.vx = 0;
    p.vz = 0;
    p.carry = 0;
  }
  const modes = s.segs.map((x) => x.m);
  s.history.push({ round: s.round, modes, mash: modes.length > 1, raw, rank, pts });
  s.marks = [];
  s.opens = [];
  s.balls = [];
  s.phase = "result";
  s.phaseEnd = s.t + RESULT_MS;
  emit(s, { k: "end" });
}

function finish(s: MatchState) {
  // 총점 → 1등 한 라운드 수 → 라운드 점수 합
  const key = s.players.map((p) => p.total * 1e6 + p.stats.firsts * 1e4 + Math.min(9999, s.history.reduce((n, h) => n + h.raw[p.seat], 0)));
  s.ranks = rankOf(key);
  s.phase = "gameOver";
  s.phaseEnd = s.t;
  emit(s, { k: "over" });
}

export function hostStep(rt: HostRuntime, dtMs: number) {
  // 탭이 오래 멈췄다 돌아와도 한꺼번에 몰아서 돌리지 않는다
  rt.acc = Math.min(rt.acc + dtMs, 400);
  while (rt.acc >= STEP_MS) {
    rt.acc -= STEP_MS;
    step(rt);
  }
  const s = rt.state;
  if (s.events.length > 160) s.events = s.events.filter((e) => e.at >= s.t - 4000);
}
export { isPad, warnAt };
