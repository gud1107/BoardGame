import {
  BOMB,
  BODY_R,
  BUCKET,
  CELL_M2,
  COUNTDOWN_FIRST_MS,
  COUNTDOWN_MS,
  FINAL_K,
  FINAL_MS,
  GRAVITY,
  GUN,
  HIDE_MS,
  HP,
  INK,
  KO_SPLASH_R,
  MUZZLE_D,
  MUZZLE_Y,
  RAIN,
  RANGE_MIN,
  REFILL_ENEMY,
  REFILL_SLIDE,
  REFILL_STAND,
  REFILL_WAIT_MS,
  REGEN_AFTER_MS,
  REGEN_PER_S,
  RESPAWN_MS,
  RESPAWN_SAFE_MS,
  ROLLER,
  ROUND_END_MS,
  SMALL_TEAM_REFILL_K,
  SMALL_TEAM_RESPAWN_K,
  SPECIAL_FULL,
  SPECIAL_KEEP,
  SPECIAL_NEED,
  SPEED_SLIDE,
  STEP_MS,
  WEAPONS,
  flightTime,
  isWeapon,
  sanitizeOptions,
  sideSign,
  smallTeamRadiusK,
  teamOf,
  type BallKind,
  type GameOptions,
  type Weapon,
} from "./data";
import { arenaOf, baseOf, freshCells, layoutFor, pushOut, splat, underfoot, type Arena } from "./arena";
import { moveBody, newBody, type Body, type MoveInput } from "./body";

/**
 * 물감 총싸움 판정 — 방장 기기만 돌린다. 사람의 몸은 각자 기기가 움직여 알려 오고(`applyInput`),
 * 방장은 갈 수 있는 거리인지만 확인한다. 물감 · 명중 · 물감통 · 점수 · 봇은 모두 여기서 정한다.
 *
 * `MatchState`는 (칸 배열만 글자로 바꿔) 그대로 스냅샷이 되므로 방장이 나가면 손님이 이어받을 수 있다.
 * 날아가는 물감은 쏜 순간의 값과 닿을 시각(t1)만 담는다. 벽은 안 움직이니 닿는 곳을 미리 알 수 있다.
 *
 * 한 스텝(1/60초): 봇 → 몸 → 쏘기 → 물감 비행·명중 → 먹구름 → 물감통·체력 → 돌아오기 → 끝 판정.
 */

export type Phase = "countdown" | "fight" | "roundEnd" | "gameOver";

export interface PlayerStats {
  /** 칠한 칸 (흰 바닥 + 상대 색) */
  cells: number;
  /** 그중 상대 색을 덮은 칸 */
  stolen: number;
  kos: number;
  outs: number;
  bombs: number;
  bombKos: number;
  rains: number;
  rainKos: number;
  rollKos: number;
  /** 미끄러진 거리 (m) */
  slid: number;
  roundWins: number;
}
const zeroStats = (): PlayerStats => ({ cells: 0, stolen: 0, kos: 0, outs: 0, bombs: 0, bombKos: 0, rains: 0, rainKos: 0, rollKos: 0, slid: 0, roundWins: 0 });

export interface PlayerState extends Body {
  seat: number;
  team: number;
  bot: boolean;
  lv: number;
  away: boolean;
  weapon: Weapon;
  hp: number;
  hurtAt: number;
  ink: number;
  /** 0 = 멀쩡, 아니면 이 시각에 돌아온다 */
  outUntil: number;
  safeUntil: number;
  /** 필살기 0~100 */
  special: number;
  fire: boolean;
  /** 겨눈 거리 */
  dist: number;
  nextFireAt: number;
  lastFireAt: number;
  nextBombAt: number;
  /** 방장이 자리를 옮긴 횟수 — 오르면 그 사람 기기가 이 자리로 맞춘다 */
  fix: number;
  shots: number;
  stats: PlayerStats;
}

export interface Ball {
  id: number;
  seat: number;
  kind: BallKind;
  x: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  t0: number;
  /** 바닥이나 벽에 닿는 시각 */
  t1: number;
  /** 0 바닥 · 1 벽 · 2 벽 위 */
  end: 0 | 1 | 2;
  r: number;
  dmg: number;
  /** 한 번에 쏟은 물감 묶음 (바가지) */
  vol: number;
}

export interface Rain {
  id: number;
  seat: number;
  team: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  t0: number;
  until: number;
  next: number;
}

export type Cause = "shot" | "roll" | "bomb" | "rain";
export type GameEvent = { id: number; at: number } & (
  | { k: "hit"; s: number; by: number; x: number; z: number; dmg: number }
  | { k: "out"; s: number; by: number; x: number; z: number; how: Cause }
  | { k: "back"; s: number }
  | { k: "boom"; s: number; x: number; z: number }
  | { k: "flick"; s: number }
  | { k: "rain"; s: number; x: number; z: number }
  | { k: "round"; round: number }
  | { k: "go" }
  | { k: "final" }
  | { k: "hide" }
  | { k: "end"; winner: number }
  | { k: "over" }
);

export interface RoundSummary {
  round: number;
  arena: number;
  winner: number;
  /** 팀별 칠한 비율 (0~100, 소수 한 자리) */
  pct: [number, number];
  cells: [number, number];
  /** 이 판에서 가장 많이 칠한 사람 */
  mvp: number;
}

export interface MatchState {
  v: 1;
  seed: number;
  rng: number;
  t: number;
  seatCount: number;
  teamSize: [number, number];
  options: GameOptions;
  round: number;
  arena: number;
  phase: Phase;
  phaseEnd: number;
  fightStart: number;
  players: PlayerState[];
  cells: Uint8Array;
  cover: [number, number];
  balls: Ball[];
  ballSeq: number;
  volSeq: number;
  rains: Rain[];
  events: GameEvent[];
  eventSeq: number;
  wins: [number, number];
  history: RoundSummary[];
  /** 지난 판까지 사람마다 칠한 칸 (이번 판에서 칠한 양을 가르는 데 쓴다) */
  mark: number[];
  ranks: number[] | null;
  winnerTeam: number | null;
}

export interface SeatSpec {
  bot: boolean;
  level: number;
  weapon?: Weapon;
}

/** 손님·나의 기기가 보내는 것 */
export interface PlayerInput {
  /** 판 번호 · 마지막으로 맞춘 fix */
  r: number;
  fx: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  a: number;
  d: number;
  f: 0 | 1;
  s: 0 | 1;
  /** 💣 · 🌧️ 누른 횟수 (줄지 않는 수) */
  b: number;
  q: number;
}

export interface BotMemory {
  thinkAt: number;
  goal: number;
  field: Int16Array | null;
  aim: number;
  dist: number;
  fire: boolean;
  slide: boolean;
  bomb: boolean;
  special: boolean;
  pauseUntil: number;
  refill: boolean;
  foe: number;
  foeAt: number;
  strafe: number;
  strafeUntil: number;
  stuck: number;
}
export const newMemory = (): BotMemory => ({ thinkAt: 0, goal: -1, field: null, aim: 0, dist: 6, fire: false, slide: false, bomb: false, special: false, pauseUntil: 0, refill: false, foe: -1, foeAt: 0, strafe: 1, strafeUntil: 0, stuck: 0 });

export interface HostRuntime {
  state: MatchState;
  arena: Arena;
  bots: BotMemory[];
  /** 사람마다 마지막으로 처리한 누른 횟수 (−1 = 아직 없음) · 마지막으로 소식을 받은 시각 */
  seen: { b: number; q: number; at: number }[];
  vols: Map<string, number>;
  think: (rt: HostRuntime, seat: number, dt: number) => MoveInput;
  /** 봇 전용 난수 */
  botRng: { rng: number };
  acc: number;
}

/* ── 난수 · 조회 ───────────────────────────────────────────────────── */

export function rnd(s: { rng: number }): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
/** 몇 번째 발인지로 정해지는 −1..1 (쏜 사람 화면과 방장이 같은 흩어짐을 쓴다) */
export function shotNoise(seat: number, n: number, salt = 0): number {
  const h = Math.imul((seat + 1) * 73856093 + n * 19349663 + salt * 83492791, 2654435761);
  return ((h >>> 12) / 0xfffff) * 2 - 1;
}

export const isOut = (p: PlayerState, t: number) => p.outUntil > t;
export const timeLeft = (s: MatchState) => (s.phase === "fight" ? Math.max(0, s.phaseEnd - s.t) : 0);
export const isFinal = (s: Pick<MatchState, "phase" | "phaseEnd">, t: number) => s.phase === "fight" && s.phaseEnd - t <= FINAL_MS;
export const isHidden = (s: MatchState) => s.phase === "fight" && s.phaseEnd - s.t <= HIDE_MS;
export const pctOf = (a: Arena, n: number) => Math.round((n / a.total) * 1000) / 10;

export function ballPos(b: Ball, t: number): { x: number; y: number; z: number } {
  const dt = Math.max(0, (Math.min(t, b.t1) - b.t0) / 1000);
  return { x: b.x + b.vx * dt, y: MUZZLE_Y + b.vy * dt - 0.5 * GRAVITY * dt * dt, z: b.z + b.vz * dt };
}

type EventBody = GameEvent extends infer E ? (E extends GameEvent ? Omit<E, "id" | "at"> : never) : never;
function emit(s: MatchState, e: EventBody) {
  s.events.push({ ...(e as object), id: ++s.eventSeq, at: Math.round(s.t) } as GameEvent);
}

/* ── 쏘기 (쏜 사람 화면의 미리 그리기도 같은 함수를 쓴다) ───────────── */

/** 물감 한 방울을 던진다. 벽이나 바닥에 닿을 때까지를 미리 계산한다 */
export function launch(a: Arena, kind: BallKind, x: number, z: number, aim: number, range: number, t: number): Omit<Ball, "id" | "seat" | "r" | "dmg" | "vol"> {
  const T = flightTime(kind, range);
  const c = Math.cos(aim);
  const s = Math.sin(aim);
  const vh = Math.max(0.5, range - MUZZLE_D) / T;
  const vy = (0.5 * GRAVITY * T * T - MUZZLE_Y) / T;
  // 총구가 벽 속이면 몸에서 바로 시작
  const x0 = x + c * MUZZLE_D;
  const z0 = z + s * MUZZLE_D;
  const vx = c * vh;
  const vz = s * vh;
  let end: 0 | 1 | 2 = 0;
  let u = 0;
  const h = 1 / 90;
  let py = MUZZLE_Y;
  for (u = 0; u < 3; u += h) {
    const bx = x0 + vx * u;
    const bz = z0 + vz * u;
    const y = MUZZLE_Y + vy * u - 0.5 * GRAVITY * u * u;
    if (y <= 0) break;
    if (Math.abs(bx) > a.hw || Math.abs(bz) > a.hl) {
      end = 1;
      break;
    }
    const box = a.boxes.find((b) => Math.abs(bx - b.x) < b.w && Math.abs(bz - b.z) < b.d && y < b.h);
    if (box) {
      end = py >= box.h && u > 0 ? 2 : 1;
      break;
    }
    py = y;
  }
  return { kind, x: x0, z: z0, vx, vy, vz, t0: t, t1: t + u * 1000, end };
}

export const clampRange = (w: Weapon, d: number) => Math.max(RANGE_MIN, Math.min(w === "gun" ? GUN.range : BUCKET.range, d));

/** 한 번 방아쇠에 나가는 방울들. `n`은 그 사람의 몇 번째 발인지 */
export function volley(a: Arena, w: Weapon, seat: number, n: number, x: number, z: number, aim: number, dist: number, t: number, rk: number): Omit<Ball, "id" | "seat" | "vol">[] {
  if (w === "gun") {
    const range = clampRange(w, dist) * (1 + shotNoise(seat, n, 1) * 0.05);
    return [{ ...launch(a, 0, x, z, aim + shotNoise(seat, n) * GUN.spread, range, t), r: GUN.r * rk, dmg: GUN.dmg }];
  }
  if (w === "bucket") {
    const far = clampRange(w, dist);
    return Array.from({ length: BUCKET.blobs }, (_, i) => {
      const k = i / (BUCKET.blobs - 1);
      const side = (((i * 3) % BUCKET.blobs) / (BUCKET.blobs - 1)) * 2 - 1;
      return { ...launch(a, 1, x, z, aim + side * BUCKET.spread + shotNoise(seat, n, i) * 0.04, Math.max(1.6, far * (0.42 + 0.58 * k)), t), r: BUCKET.r * rk, dmg: BUCKET.dmg };
    });
  }
  return Array.from({ length: ROLLER.flick }, (_, i) => {
    const side = (i / (ROLLER.flick - 1)) * 2 - 1;
    return { ...launch(a, 0, x, z, aim + side * 0.34, ROLLER.flickRange * (0.75 + 0.25 * (1 - Math.abs(side))), t), r: ROLLER.flickR * rk, dmg: ROLLER.flickDmg };
  });
}

/** 롤러가 닿는 세 자리 */
export function rollerSpots(x: number, z: number, face: number): [number, number][] {
  const c = Math.cos(face);
  const s = Math.sin(face);
  return [-0.68, 0, 0.68].map((o) => [x + c * ROLLER.reach - s * o, z + s * ROLLER.reach + c * o]);
}

/* ── 만들기 ─────────────────────────────────────────────────────────── */

export function createMatch(seed: number, seats: SeatSpec[], options: Partial<GameOptions> = {}): MatchState {
  const seatCount = Math.max(2, seats.length);
  const teamSize: [number, number] = [Math.ceil(seatCount / 2), Math.floor(seatCount / 2)];
  const s: MatchState = {
    v: 1,
    seed,
    rng: seed | 0,
    t: 0,
    seatCount,
    teamSize,
    options: sanitizeOptions(options),
    round: 0,
    arena: 0,
    phase: "countdown",
    phaseEnd: 0,
    fightStart: 0,
    players: Array.from({ length: seatCount }, (_, i): PlayerState => {
      const spec = seats[i] ?? { bot: true, level: 5 };
      return {
        ...newBody(),
        seat: i,
        team: teamOf(i),
        bot: spec.bot,
        lv: Math.max(1, Math.min(10, Math.round(spec.level) || 5)),
        away: false,
        // 봇 도구: 두 팀이 같은 짝을 갖게 앞자리부터 돌려 쓴다
        weapon: isWeapon(spec.weapon) ? spec.weapon : WEAPONS[((Math.abs(seed) % 3) + (i >> 1)) % 3],
        hp: HP,
        hurtAt: 0,
        ink: INK,
        outUntil: 0,
        safeUntil: 0,
        special: 0,
        fire: false,
        dist: 6,
        nextFireAt: 0,
        lastFireAt: 0,
        nextBombAt: 0,
        fix: 0,
        shots: 0,
        stats: zeroStats(),
      };
    }),
    cells: new Uint8Array(0),
    cover: [0, 0],
    balls: [],
    ballSeq: 0,
    volSeq: 0,
    rains: [],
    events: [],
    eventSeq: 0,
    wins: [0, 0],
    history: [],
    mark: [],
    ranks: null,
    winnerTeam: null,
  };
  startRound(s, 1);
  return s;
}

export function spawnPoint(s: MatchState, seat: number): { x: number; z: number } {
  const a = arenaOf(s.arena, s.seatCount);
  const team = teamOf(seat);
  const b = baseOf(a, team);
  const n = s.teamSize[team];
  const k = (seat >> 1) - (n - 1) / 2;
  return { x: b.x + k * 1.05 * sideSign(team), z: b.z };
}

function placeAtBase(s: MatchState, p: PlayerState) {
  const q = spawnPoint(s, p.seat);
  p.x = q.x;
  p.z = q.z;
  p.vx = 0;
  p.vz = 0;
  p.face = -sideSign(p.team) * (Math.PI / 2);
  p.slide = false;
  p.coast = 0;
  p.fire = false;
  p.hp = HP;
  p.ink = INK;
  p.outUntil = 0;
  p.fix++;
}

function startRound(s: MatchState, round: number) {
  s.round = round;
  s.arena = layoutFor(s.seed, round);
  const a = arenaOf(s.arena, s.seatCount);
  s.cells = freshCells(a);
  s.cover = [0, 0];
  s.balls = [];
  s.rains = [];
  s.phase = "countdown";
  s.phaseEnd = s.t + (round === 1 ? COUNTDOWN_FIRST_MS : COUNTDOWN_MS);
  for (const p of s.players) {
    placeAtBase(s, p);
    p.special = 0;
    p.safeUntil = 0;
    p.nextFireAt = 0;
    p.nextBombAt = 0;
  }
  emit(s, { k: "round", round });
}

export function createHost(state: MatchState, think: HostRuntime["think"]): HostRuntime {
  return {
    state,
    arena: arenaOf(state.arena, state.seatCount),
    bots: state.players.map(newMemory),
    seen: state.players.map(() => ({ b: -1, q: -1, at: state.t })),
    vols: new Map(),
    think,
    botRng: { rng: (state.seed ^ 0x5bd1e995) | 0 },
    acc: 0,
  };
}

/* ── 사람 입력 ─────────────────────────────────────────────────────── */

const num = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);

export function applyInput(rt: HostRuntime, seat: number, i: PlayerInput | null | undefined) {
  const s = rt.state;
  const p = s.players[seat];
  if (!p || !i || typeof i !== "object" || p.bot) return;
  const seen = rt.seen[seat];
  const press = { b: seen.b >= 0 && num(i.b) > seen.b, q: seen.q >= 0 && num(i.q) > seen.q };
  seen.b = num(i.b);
  seen.q = num(i.q);
  p.dist = Math.max(0, Math.min(14, num(i.d, 6)));
  const gap = s.t - seen.at;
  seen.at = s.t;
  if (s.phase !== "fight") {
    if (s.phase === "countdown") p.face = num(i.a, p.face);
    return;
  }
  // 예전 자리에서 보낸 소식은 버린다 (흠뻑 젖어 돌아온 직후)
  if (isOut(p, s.t) || i.r !== s.round || num(i.fx, -1) < p.fix) return;
  const nx = num(i.x, p.x);
  const nz = num(i.z, p.z);
  const max = (SPEED_SLIDE * 1.2 * Math.min(1200, Math.max(gap, 34))) / 1000 + 0.9;
  const d = Math.hypot(nx - p.x, nz - p.z);
  if (d > max) {
    p.fix++;
    return;
  }
  const was = { x: p.x, z: p.z };
  p.x = nx;
  p.z = nz;
  pushOut(rt.arena, p);
  p.slide = i.s === 1 && i.f !== 1;
  if (p.slide) p.stats.slid += Math.hypot(p.x - was.x, p.z - was.z);
  p.vx = Math.max(-12, Math.min(12, num(i.vx)));
  p.vz = Math.max(-12, Math.min(12, num(i.vz)));
  p.face = num(i.a, p.face);
  setFire(p, i.f === 1);
  if (press.b) throwBomb(rt, p);
  if (press.q) callRain(rt, p);
}

function setFire(p: PlayerState, fire: boolean) {
  p.fire = fire;
}

/** 자리를 AI가 대신 / 사람에게 돌려주기 */
export function setAway(rt: HostRuntime, seat: number, away: boolean) {
  const p = rt.state.players[seat];
  if (!p || p.away === away || (p.bot && !p.away)) return;
  p.away = away;
  p.bot = away;
  p.lv = 5;
  p.fire = false;
  p.slide = false;
  p.fix++;
  rt.bots[seat] = newMemory();
  rt.seen[seat] = { b: -1, q: -1, at: rt.state.t };
}

/* ── 물감 ───────────────────────────────────────────────────────────── */

const radiusK = (s: MatchState, team: number) => smallTeamRadiusK(s.teamSize[team], s.teamSize[1 - team]);
const isSmall = (s: MatchState, team: number) => s.teamSize[team] < s.teamSize[1 - team];

function paint(rt: HostRuntime, p: PlayerState, x: number, z: number, r: number) {
  const s = rt.state;
  const g = splat(rt.arena, s.cells, x, z, r, p.team);
  if (g.fresh + g.stolen === 0) return;
  s.cover[p.team] += g.fresh + g.stolen;
  s.cover[1 - p.team] -= g.stolen;
  p.stats.cells += g.fresh + g.stolen;
  p.stats.stolen += g.stolen;
  if (s.options.specials) p.special = Math.min(SPECIAL_FULL, p.special + ((g.fresh + g.stolen) / SPECIAL_NEED) * SPECIAL_FULL * (isFinal(s, s.t) ? FINAL_K : 1));
}

function damage(rt: HostRuntime, v: PlayerState, by: PlayerState, dmg: number, how: Cause) {
  const s = rt.state;
  if (isOut(v, s.t) || s.t < v.safeUntil) return;
  v.hp -= dmg;
  v.hurtAt = s.t;
  if (how !== "rain" || v.hp <= 0) emit(s, { k: "hit", s: v.seat, by: by.seat, x: v.x, z: v.z, dmg: Math.round(dmg) });
  if (v.hp > 0) return;
  v.hp = 0;
  v.outUntil = s.t + RESPAWN_MS * (isSmall(s, v.team) ? SMALL_TEAM_RESPAWN_K : 1);
  v.fire = false;
  v.slide = false;
  v.vx = 0;
  v.vz = 0;
  v.special *= SPECIAL_KEEP;
  v.stats.outs++;
  by.stats.kos++;
  if (how === "bomb") by.stats.bombKos++;
  if (how === "rain") by.stats.rainKos++;
  if (how === "roll") by.stats.rollKos++;
  emit(s, { k: "out", s: v.seat, by: by.seat, x: v.x, z: v.z, how });
  paint(rt, by, v.x, v.z, KO_SPLASH_R);
}

function fireStep(rt: HostRuntime, p: PlayerState, dt: number) {
  const s = rt.state;
  if (!p.fire || isOut(p, s.t)) return;
  if (p.weapon === "roller") {
    if (s.t - p.lastFireAt > 200 && s.t >= p.nextFireAt && p.ink >= ROLLER.flickCost) {
      p.nextFireAt = s.t + ROLLER.flickCd;
      p.ink -= ROLLER.flickCost;
      emit(s, { k: "flick", s: p.seat });
      shoot(rt, p);
    }
    p.lastFireAt = s.t;
    const sp = Math.hypot(p.vx, p.vz);
    if (sp < 0.5) return;
    const need = (ROLLER.cost * sp * dt) / 1000;
    const wet = p.ink >= need;
    if (wet) {
      p.ink -= need;
      const k = radiusK(s, p.team);
      for (const [x, z] of rollerSpots(p.x, p.z, p.face)) if (Math.abs(x) < rt.arena.hw && Math.abs(z) < rt.arena.hl) paint(rt, p, x, z, ROLLER.r * k);
    }
    if (sp < ROLLER.minSpeed) return;
    const c = Math.cos(p.face);
    const sn = Math.sin(p.face);
    for (const v of s.players) {
      if (v.team === p.team || isOut(v, s.t)) continue;
      const dx = v.x - p.x;
      const dz = v.z - p.z;
      const u = dx * c + dz * sn;
      const w = -dx * sn + dz * c;
      if (u > 0 && u < ROLLER.reach + BODY_R + 0.1 && Math.abs(w) < ROLLER.half + BODY_R * 0.5) damage(rt, v, p, wet ? ROLLER.dmg : ROLLER.dmg * 0.4, "roll");
    }
    return;
  }
  const W = p.weapon === "gun" ? GUN : BUCKET;
  if (s.t < p.nextFireAt || p.ink < W.cost) return;
  // 스텝 길이보다 촘촘한 간격도 평균은 맞게
  p.nextFireAt = Math.max(s.t - STEP_MS, p.nextFireAt) + W.every;
  p.ink -= W.cost;
  p.lastFireAt = s.t;
  shoot(rt, p);
}

function shoot(rt: HostRuntime, p: PlayerState) {
  const s = rt.state;
  const vol = ++s.volSeq;
  for (const b of volley(rt.arena, p.weapon, p.seat, p.shots, p.x, p.z, p.face, p.dist, s.t, radiusK(s, p.team))) s.balls.push({ ...b, id: ++s.ballSeq, seat: p.seat, vol });
  p.shots++;
}

export function throwBomb(rt: HostRuntime, p: PlayerState) {
  const s = rt.state;
  if (s.phase !== "fight" || isOut(p, s.t) || p.ink < BOMB.cost || s.t < p.nextBombAt) return;
  p.ink -= BOMB.cost;
  p.nextBombAt = s.t + BOMB.cd;
  p.lastFireAt = s.t;
  p.stats.bombs++;
  const range = Math.max(RANGE_MIN, Math.min(BOMB.range, p.dist));
  s.balls.push({ ...launch(rt.arena, 2, p.x, p.z, p.face, range, s.t), id: ++s.ballSeq, seat: p.seat, r: BOMB.r * radiusK(s, p.team), dmg: 0, vol: ++s.volSeq });
}

export function callRain(rt: HostRuntime, p: PlayerState) {
  const s = rt.state;
  if (!s.options.specials || s.phase !== "fight" || isOut(p, s.t) || p.special < SPECIAL_FULL) return;
  p.special = 0;
  p.stats.rains++;
  const c = Math.cos(p.face);
  const sn = Math.sin(p.face);
  const d = Math.max(2, Math.min(RAIN.range, p.dist));
  const x = Math.max(-rt.arena.hw, Math.min(rt.arena.hw, p.x + c * d));
  const z = Math.max(-rt.arena.hl, Math.min(rt.arena.hl, p.z + sn * d));
  s.rains.push({ id: ++s.ballSeq, seat: p.seat, team: p.team, x, z, vx: c * RAIN.drift, vz: sn * RAIN.drift, t0: s.t + 500, until: s.t + 500 + RAIN.ms, next: s.t + 500 });
  emit(s, { k: "rain", s: p.seat, x, z });
}

function boom(rt: HostRuntime, b: Ball, x: number, z: number) {
  const s = rt.state;
  const by = s.players[b.seat];
  emit(s, { k: "boom", s: b.seat, x, z });
  paint(rt, by, x, z, b.r);
  for (const v of s.players) {
    if (v.team === by.team || isOut(v, s.t)) continue;
    const d = Math.hypot(v.x - x, v.z - z);
    if (d < BOMB.dmgR) damage(rt, v, by, d < BOMB.coreR ? BOMB.core : BOMB.edge, "bomb");
  }
}

function ballStep(rt: HostRuntime) {
  const s = rt.state;
  const keep: Ball[] = [];
  for (const b of s.balls) {
    const by = s.players[b.seat];
    const pos = ballPos(b, s.t);
    let gone = false;
    if (b.kind !== 2)
      for (const v of s.players) {
        if (v.team === by.team || isOut(v, s.t)) continue;
        const d = Math.hypot(v.x - pos.x, v.z - pos.z);
        if (d > (v.slide ? 0.44 : 0.54) || pos.y > (v.slide ? 0.75 : 1.8)) continue;
        gone = true;
        // 바가지 한 번에 맞는 방울 수는 제한
        const key = `${b.vol}:${v.seat}`;
        const n = rt.vols.get(key) ?? 0;
        rt.vols.set(key, n + 1);
        if (b.kind === 0 || n < BUCKET.cap) damage(rt, v, by, b.dmg, "shot");
        paint(rt, by, pos.x, pos.z, b.r * 0.6);
        break;
      }
    if (gone) continue;
    if (s.t < b.t1) {
      keep.push(b);
      continue;
    }
    if (b.kind === 2) boom(rt, b, pos.x, pos.z);
    else if (b.end === 0) {
      paint(rt, by, pos.x, pos.z, b.r);
      // 날아가며 흘린 방울
      if (b.kind === 0 && b.id % 2 === 0) {
        const m = ballPos(b, b.t0 + (b.t1 - b.t0) * (0.35 + 0.3 * ((b.id % 7) / 6)));
        paint(rt, by, m.x, m.z, b.r * 0.62);
      }
    } else if (b.end === 1) {
      // 벽을 타고 흘러내린다
      const back = 0.35 / Math.max(0.1, Math.hypot(b.vx, b.vz));
      paint(rt, by, pos.x - b.vx * back, pos.z - b.vz * back, b.r * 0.7);
    }
  }
  s.balls = keep;
  if (rt.vols.size > 400) rt.vols.clear();
}

export const rainPos = (r: Rain, t: number) => {
  const dt = Math.max(0, Math.min(t, r.until) - r.t0) / 1000;
  return { x: r.x + r.vx * dt, z: r.z + r.vz * dt };
};

function rainStep(rt: HostRuntime, dt: number) {
  const s = rt.state;
  for (const r of s.rains) {
    if (s.t < r.t0) continue;
    const by = s.players[r.seat];
    const c = rainPos(r, s.t);
    while (r.next <= s.t && r.next < r.until) {
      r.next += RAIN.every;
      const a = rnd(s) * Math.PI * 2;
      const d = Math.sqrt(rnd(s)) * RAIN.r;
      paint(rt, by, c.x + Math.cos(a) * d, c.z + Math.sin(a) * d, RAIN.dropR);
    }
    for (const v of s.players) if (v.team !== r.team && Math.hypot(v.x - c.x, v.z - c.z) < RAIN.r) damage(rt, v, by, (RAIN.dps * dt) / 1000, "rain");
  }
  s.rains = s.rains.filter((r) => s.t < r.until);
}

/* ── 한 스텝 ────────────────────────────────────────────────────────── */

export function step(rt: HostRuntime) {
  const s = rt.state;
  s.t += STEP_MS;
  if (s.phase === "gameOver") return;
  if (s.phase === "countdown") {
    if (s.t >= s.phaseEnd) {
      s.phase = "fight";
      s.fightStart = s.t;
      s.phaseEnd = s.t + s.options.secs * 1000;
      emit(s, { k: "go" });
    }
    return;
  }
  if (s.phase === "roundEnd") {
    if (s.t < s.phaseEnd) return;
    const need = Math.floor(s.options.rounds / 2) + 1;
    if (s.round >= s.options.rounds || Math.max(...s.wins) >= need) return finish(s);
    startRound(s, s.round + 1);
    rt.arena = arenaOf(s.arena, s.seatCount);
    rt.bots = s.players.map(newMemory);
    return;
  }
  const before = s.phaseEnd - (s.t - STEP_MS);
  const left = s.phaseEnd - s.t;
  if (before > FINAL_MS && left <= FINAL_MS) emit(s, { k: "final" });
  if (before > HIDE_MS && left <= HIDE_MS) emit(s, { k: "hide" });

  // 앞자리가 늘 먼저 움직이지 않게 차례를 돌린다
  const n = s.players.length;
  const from = Math.floor(s.t / STEP_MS) % n;
  for (let k = 0; k < n; k++) {
    const p = s.players[(from + k) % n];
    if (p.bot && !isOut(p, s.t)) {
      const inp = rt.think(rt, p.seat, STEP_MS);
      setFire(p, inp.fire);
      const x = p.x;
      const z = p.z;
      moveBody(p, inp, STEP_MS, rt.arena, s.cells, p.team, p.weapon);
      if (p.slide) p.stats.slid += Math.hypot(p.x - x, p.z - z);
    } else if (!p.bot && s.t - rt.seen[p.seat].at > 700) {
      // 소식이 끊긴 사람은 그 자리에 멈춘다
      p.fire = false;
      p.vx = 0;
      p.vz = 0;
    }
    fireStep(rt, p, STEP_MS);
  }
  ballStep(rt);
  rainStep(rt, STEP_MS);

  const fk = isFinal(s, s.t) ? FINAL_K : 1;
  for (const p of s.players) {
    if (p.outUntil > 0) {
      if (s.t >= p.outUntil) {
        placeAtBase(s, p);
        p.safeUntil = s.t + RESPAWN_SAFE_MS;
        emit(s, { k: "back", s: p.seat });
      }
      continue;
    }
    if (s.t - p.lastFireAt > REFILL_WAIT_MS && !p.fire) {
      const u = underfoot(rt.arena, s.cells, p.x, p.z, p.team);
      const rate = u === 1 ? (p.slide ? REFILL_SLIDE : REFILL_STAND) : u === 2 ? REFILL_ENEMY : REFILL_STAND * 0.8;
      p.ink = Math.min(INK, p.ink + (rate * fk * (isSmall(s, p.team) ? SMALL_TEAM_REFILL_K : 1) * STEP_MS) / 1000);
    }
    if (s.t - p.hurtAt > REGEN_AFTER_MS) p.hp = Math.min(HP, p.hp + (REGEN_PER_S * STEP_MS) / 1000);
  }
  if (s.t >= s.phaseEnd) endRound(rt);
}

function endRound(rt: HostRuntime) {
  const s = rt.state;
  // 날아가던 물감은 마저 칠해 준다
  for (const b of s.balls) {
    if (b.end !== 0 && b.kind !== 2) continue;
    const pos = ballPos(b, b.t1);
    paint(rt, s.players[b.seat], pos.x, pos.z, b.r);
  }
  s.balls = [];
  s.rains = [];
  const [a, b] = s.cover;
  const winner = a === b ? -1 : a > b ? 0 : 1;
  if (winner === 0 || winner === 1) s.wins[winner]++;
  const mine = s.players.map((p) => p.stats.cells - (s.mark[p.seat] ?? 0));
  let mvp = 0;
  for (const p of s.players) {
    if (mine[p.seat] > mine[mvp]) mvp = p.seat;
    if (p.team === winner) p.stats.roundWins++;
    p.fire = false;
    p.slide = false;
    p.vx = 0;
    p.vz = 0;
    p.outUntil = 0;
  }
  s.history.push({ round: s.round, arena: s.arena, winner, pct: [pctOf(rt.arena, a), pctOf(rt.arena, b)], cells: [a, b], mvp });
  s.mark = s.players.map((p) => p.stats.cells);
  s.phase = "roundEnd";
  s.phaseEnd = s.t + ROUND_END_MS;
  emit(s, { k: "end", winner });
}

function finish(s: MatchState) {
  const sum = [0, 1].map((t) => s.history.reduce((n, h) => n + h.cells[t], 0));
  const w = s.wins[0] !== s.wins[1] ? (s.wins[0] > s.wins[1] ? 0 : 1) : sum[0] === sum[1] ? -1 : sum[0] > sum[1] ? 0 : 1;
  s.winnerTeam = w;
  s.ranks = s.players.map((p) => (w < 0 || p.team === w ? 1 : 2));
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

/** 칠한 넓이 (㎡) */
export const areaOf = (cells: number) => Math.round(cells * CELL_M2);
