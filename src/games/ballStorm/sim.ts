import {
  ACCEL,
  AIM_CHANCE,
  AIM_MS,
  AIR_ACCEL,
  ARENA_KINDS,
  BALL_INFO,
  BALL_KINDS,
  BALL_SPEED_MAX,
  BAT_HALF_ANGLE,
  BLINK_GRACE_MS,
  BLINK_POP_R,
  BODY_R,
  BOMB_MS,
  BOMB_R,
  CANNON_CD_MS,
  CANNON_MIN_EL_MS,
  CANNON_TURN,
  CLOSE_CD_MS,
  CLOSE_GAP,
  COIN_EVERY_MS,
  COIN_LIFE_MS,
  COIN_MAX,
  COIN_PICK_R,
  COUNTDOWN_FIRST_MS,
  COUNTDOWN_MS,
  CRATE_COST,
  DRAG,
  FIGHT_MAX_MS,
  FROST_MS,
  GRAVITY,
  HIT_SHRINK,
  JUMP_CD_MS,
  JUMP_H,
  JUMP_MS,
  KNOCK_SPEED,
  OWN_BOUNCES,
  PAY_BASE,
  PAY_KO,
  PAY_LAST,
  PAY_SURVIVE_MAX,
  PAY_SURVIVE_MS,
  PTS_DRAW,
  PTS_KO,
  RETURN_MIN,
  RETURN_MUL,
  ROLL_MS,
  ROLL_SPEED,
  ROUND_END_MS,
  ROUND_HEAD_START,
  SEEK_MS,
  SEEK_TURN,
  SHOP_MS,
  SHOP_READY_MS,
  SOLO_REWARD_COINS,
  SPLIT_AFTER,
  STAGGER_MS,
  STEP_MS,
  STORM_MS,
  SWING_MS,
  TOOL_INFO,
  TOOL_KINDS,
  TOOL_MAX,
  UP_COST,
  UP_MAX,
  gapMs,
  makeArena,
  maxBalls,
  placePoints,
  rollCdMs,
  sanitizeOptions,
  speedMul,
  speedOf,
  type Arena,
  type BallKind,
  type GameOptions,
  type ToolKind,
  type UpKind,
} from "./data";
import { keepInside, moveBall, wallPoint, type Ball } from "./physics";

/**
 * 공벼락 시뮬레이션 — 방장 기기(혼자 기록 도전·연습은 내 기기)만 돌린다. 손님은 스냅샷을 그린다.
 *
 * `MatchState`는 그대로 JSON 스냅샷이 되도록 순수 데이터만 담는다. 그래서 방장이 나가도 손님 하나가
 * 마지막 스냅샷으로 `createHost`를 다시 불러 판을 이어갈 수 있다(방장 승계).
 * 난수는 상태 안의 `rng`(mulberry32)만 쓴다 — 같은 입력이면 같은 결과(테스트 재현용).
 *
 * 한 스텝(1/60초): 봇 생각 → 조작(점프·구르기·도구·관중 대포) → 몸 이동 → 몸끼리 부딪힘 →
 * 공 이동(튕김·분열·추적·폭탄) → 맞았나·아슬아슬 → 코인 → 대포(조준→발사) → 라운드 끝 판정.
 */

export type { Ball } from "./physics";
export type Phase = "countdown" | "fight" | "roundEnd" | "shop" | "gameOver";
export type AirKind = "none" | "jump" | "stagger";
export type ShopItem = UpKind | "crate" | "ready" | `use:${ToolKind}`;

export interface PlayerStats {
  hits: number;
  roundWins: number;
  podiums: number;
  jumps: number;
  rolls: number;
  /** 아슬아슬하게 스친 공 */
  close: number;
  /** 점프로 넘은 공 */
  hurdles: number;
  /** 도구 쓴 횟수 / 그걸로 튕겨 낸 공 / 그 공에 맞은 사람 */
  tools: number;
  returns: number;
  kos: number;
  coins: number;
  crates: number;
  /** 🎪 관중 대포로 쏜 공 / 그 공에 맞은 사람 */
  shots: number;
  shotHits: number;
  surviveMs: number;
  bestSurviveMs: number;
}

const zeroStats = (): PlayerStats => ({ hits: 0, roundWins: 0, podiums: 0, jumps: 0, rolls: 0, close: 0, hurdles: 0, tools: 0, returns: 0, kos: 0, coins: 0, crates: 0, shots: 0, shotHits: 0, surviveMs: 0, bestSurviveMs: 0 });

export interface PlayerState {
  seat: number;
  bot: boolean;
  lv: number;
  /** 사람이 나가서 봇이 대신 하는 중 */
  away: boolean;
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
  vy: number;
  /** 바라보는 각 (x=cos, z=sin) */
  face: number;
  alive: boolean;
  /** 맞아서 날아가는 중 */
  falling: boolean;
  outAt: number;
  place: number;
  air: AirKind;
  airAt: number;
  airMs: number;
  airH: number;
  jumpCdAt: number;
  rollUntil: number;
  rollCdAt: number;
  rollX: number;
  rollZ: number;
  /** 이때까지 공이 몸을 통과 (구르기·순간이동) */
  ghostUntil: number;
  tool: ToolKind;
  /** 도구별 단계 (0 = 없음) */
  owned: Record<ToolKind, number>;
  toolCdAt: number;
  swingAt: number;
  shieldUntil: number;
  up: Record<UpKind, number>;
  coins: number;
  /** 이번 라운드 수입 (결과판 표시) */
  pay: number;
  ready: boolean;
  /** 방금 상자에서 나온 도구 (상점 표시) */
  lastCrate: ToolKind | null;
  closeCdAt: number;
  /** 마지막으로 나를 밀친 사람·시각 */
  pushedBy: number;
  pushedAt: number;
  score: number;
  roundPts: number;
  /** 🎪 관중 대포가 벽을 따라 도는 각 · 다시 쏠 수 있는 시각 */
  aim: number;
  shotCdAt: number;
  stats: PlayerStats;
}

/** 조준선을 보여 주는 중인 대포 */
export interface Aim {
  id: number;
  kind: BallKind;
  x: number;
  z: number;
  vx: number;
  vz: number;
  fireAt: number;
}

export interface Coin {
  id: number;
  x: number;
  z: number;
  until: number;
}

export type GameEvent = { id: number; at: number } & (
  | { k: "jump"; s: number }
  | { k: "land"; s: number }
  | { k: "roll"; s: number }
  | { k: "bump"; a: number; b: number; x: number; z: number }
  | { k: "aim"; n: number }
  | { k: "fire"; kind: BallKind; x: number; z: number }
  | { k: "pop"; x: number; z: number; kind: BallKind }
  | { k: "split"; x: number; z: number }
  | { k: "boom"; x: number; z: number }
  | { k: "hit"; s: number; kind: BallKind; by: number; via: Ball["via"]; push: number; x: number; z: number }
  | { k: "close"; s: number }
  | { k: "hurdle"; s: number }
  | { k: "tool"; s: number; tool: ToolKind; x: number; z: number; r: number; n: number }
  | { k: "return"; s: number; x: number; z: number }
  | { k: "coin"; s: number; x: number; z: number }
  | { k: "gain"; s: number; what: UpKind | ToolKind; lv: number }
  | { k: "shot"; s: number; x: number; z: number }
  | { k: "unlock"; kind: BallKind }
  | { k: "storm" }
  | { k: "round"; round: number }
  | { k: "go" }
  | { k: "end"; winner: number; draw: boolean }
  | { k: "shop" }
  | { k: "over" }
);

export interface RoundSummary {
  round: number;
  winner: number;
  draw: boolean;
  pts: number[];
  ms: number;
}

export interface MatchState {
  v: 1;
  seed: number;
  rng: number;
  t: number;
  seatCount: number;
  options: GameOptions;
  arena: Arena;
  round: number;
  phase: Phase;
  phaseStart: number;
  phaseEnd: number;
  fightStart: number;
  balls: Ball[];
  aims: Aim[];
  /** 공·조준·코인 번호표 (스냅샷 번호 Snap.seq와 다른 것) */
  nextId: number;
  nextAimAt: number;
  unlocked: number;
  storm: boolean;
  coins: Coin[];
  nextCoinAt: number;
  players: PlayerState[];
  events: GameEvent[];
  eventSeq: number;
  history: RoundSummary[];
  ranks: number[] | null;
}

export interface SeatSpec {
  bot: boolean;
  level: number;
}

export function rnd(s: { rng: number }): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** 공이 몸에 닿나. 몸이 공 윗부분보다 높이 떠 있으면(점프) 안 닿는다 */
export function ballTouches(b: { x: number; z: number; r: number }, px: number, pz: number, py: number, shrink = HIT_SHRINK): boolean {
  if (py > b.r * 1.75) return false;
  const dx = px - b.x;
  const dz = pz - b.z;
  const rr = b.r + BODY_R * shrink;
  return dx * dx + dz * dz < rr * rr;
}

export function elapsedMs(s: MatchState): number {
  return s.phase === "fight" || s.phase === "roundEnd" ? Math.max(0, s.t - s.fightStart) : 0;
}

type EventBody = GameEvent extends infer E ? (E extends GameEvent ? Omit<E, "id" | "at"> : never) : never;
function emit(s: MatchState, e: EventBody) {
  s.events.push({ ...(e as object), id: ++s.eventSeq, at: s.t } as GameEvent);
}

/* ── 만들기 ─────────────────────────────────────────────────────────── */

function newPlayer(seat: number, spec: SeatSpec): PlayerState {
  return {
    seat,
    bot: spec.bot,
    lv: Math.max(1, Math.min(10, Math.round(spec.level) || 5)),
    away: false,
    x: 0,
    z: 0,
    y: 0,
    vx: 0,
    vz: 0,
    vy: 0,
    face: -Math.PI / 2,
    alive: true,
    falling: false,
    outAt: 0,
    place: 0,
    air: "none",
    airAt: 0,
    airMs: 0,
    airH: 0,
    jumpCdAt: 0,
    rollUntil: 0,
    rollCdAt: 0,
    rollX: 0,
    rollZ: 0,
    ghostUntil: 0,
    tool: "bat",
    owned: { bat: 1, shield: 0, frost: 0, blink: 0, wave: 0 },
    toolCdAt: 0,
    swingAt: -9999,
    shieldUntil: 0,
    up: { speed: 0, roll: 0 },
    coins: 0,
    pay: 0,
    ready: false,
    lastCrate: null,
    closeCdAt: 0,
    pushedBy: -1,
    pushedAt: 0,
    score: 0,
    roundPts: 0,
    aim: 0,
    shotCdAt: 0,
    stats: zeroStats(),
  };
}

export function createMatch(seed: number, seats: SeatSpec[], options: Partial<GameOptions> = {}): MatchState {
  const n = seats.length;
  const opts = sanitizeOptions({ ...options, mode: n === 1 ? "solo" : "party" });
  const s: MatchState = {
    v: 1,
    seed,
    rng: seed | 0,
    t: 0,
    seatCount: n,
    options: opts,
    arena: makeArena("court", n),
    round: 0,
    phase: "countdown",
    phaseStart: 0,
    phaseEnd: 0,
    fightStart: 0,
    balls: [],
    aims: [],
    nextId: 0,
    nextAimAt: 0,
    unlocked: 1,
    storm: false,
    coins: [],
    nextCoinAt: 0,
    players: seats.map((spec, i) => newPlayer(i, spec)),
    events: [],
    eventSeq: 0,
    history: [],
    ranks: null,
  };
  startRound(s, 1);
  return s;
}

function startRound(s: MatchState, round: number) {
  s.round = round;
  s.phase = "countdown";
  s.phaseStart = s.t;
  s.phaseEnd = s.t + (round === 1 ? COUNTDOWN_FIRST_MS : COUNTDOWN_MS);
  s.fightStart = s.phaseEnd;
  // 섞기: 첫 라운드는 네모 코트로 배우고, 그 뒤 기둥 → 원형 → 네모 …
  const kind = s.options.arena === "mix" ? ARENA_KINDS[(round - 1) % ARENA_KINDS.length] : s.options.arena;
  s.arena = makeArena(kind, s.seatCount);
  s.balls = [];
  s.aims = [];
  s.nextAimAt = s.fightStart + 300;
  s.unlocked = unlockedKinds(headStart(s)).length;
  s.storm = false;
  s.coins = [];
  s.nextCoinAt = s.fightStart + 2500;
  const n = s.seatCount;
  const order = s.players.map((p) => p.seat);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd(s) * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  order.forEach((seat, k) => {
    const p = s.players[seat];
    const a = (k / n) * Math.PI * 2 + Math.PI / 2;
    const R = n === 1 ? 0 : s.arena.half * 0.3;
    Object.assign(p, {
      x: Math.cos(a) * R,
      z: Math.sin(a) * R,
      y: 0,
      vx: 0,
      vz: 0,
      vy: 0,
      face: n === 1 ? Math.PI / 2 : a,
      alive: true,
      falling: false,
      outAt: 0,
      place: 0,
      air: "none",
      jumpCdAt: 0,
      rollUntil: 0,
      rollCdAt: 0,
      ghostUntil: 0,
      toolCdAt: 0,
      swingAt: -9999,
      shieldUntil: 0,
      pay: 0,
      ready: false,
      lastCrate: null,
      closeCdAt: 0,
      pushedBy: -1,
      pushedAt: 0,
      roundPts: 0,
      aim: a,
      shotCdAt: 0,
    } satisfies Partial<PlayerState>);
  });
  emit(s, { k: "round", round });
}

/* ── 입력 ───────────────────────────────────────────────────────────── */

export interface PlayerInput {
  /** 이동 방향 (x→오른쪽, z→카메라 쪽), 길이 ≤ 1 */
  mx: number;
  mz: number;
  /** 누른 횟수 카운터 — 늘어나면 한 번 누른 것. 첫 입력은 기준값으로만 쓴다(재접속·방장 승계·다시하기에 안전) */
  jump: number;
  roll: number;
  tool: number;
  /** 상점 주문: 번호가 늘면 새 주문 */
  buy: number;
  item: ShopItem | null;
}

type Press = "jump" | "roll" | "tool";
const PRESSES: Press[] = ["jump", "roll", "tool"];

export interface BotMemory {
  nextThinkAt: number;
  gx: number;
  gz: number;
  shopAt: number;
}

export interface HostRuntime {
  state: MatchState;
  move: { mx: number; mz: number }[];
  seen: Record<Press | "buy", number>[];
  /** 마지막으로 누른 시각 (-1 = 없음) */
  req: Record<Press, number>[];
  acc: number;
  bots: BotMemory[];
  think: ((rt: HostRuntime, seat: number) => void) | null;
  botRng: { rng: number };
}

export function createHost(state: MatchState, think: HostRuntime["think"] = null): HostRuntime {
  const each = <T>(f: () => T) => Array.from({ length: state.seatCount }, f);
  return {
    state,
    move: each(() => ({ mx: 0, mz: 0 })),
    seen: each(() => ({ jump: -1, roll: -1, tool: -1, buy: -1 })),
    req: each(() => ({ jump: -1, roll: -1, tool: -1 })),
    acc: 0,
    bots: each(() => ({ nextThinkAt: 0, gx: 0, gz: 0, shopAt: 0 })),
    think,
    botRng: { rng: (state.seed ^ 0x2c1b3c6d) | 0 },
  };
}

const SHOP_ITEMS = new Set<string>(["speed", "roll", "crate", "ready", ...TOOL_KINDS.map((k) => `use:${k}`)]);

/** 사람 입력 (방장 기기 자신 또는 손님이 보낸 `in`) */
export function applyInput(rt: HostRuntime, seat: number, inp: Partial<PlayerInput> | null | undefined) {
  if (!inp || !Number.isInteger(seat) || seat < 0 || seat >= rt.state.seatCount) return;
  if (rt.state.players[seat].bot) return;
  setMove(rt, seat, Number(inp.mx) || 0, Number(inp.mz) || 0);
  const seen = rt.seen[seat];
  for (const k of PRESSES) {
    const v = Number(inp[k]);
    if (!Number.isFinite(v)) continue;
    if (seen[k] >= 0 && v > seen[k]) press(rt, seat, k);
    if (v > seen[k]) seen[k] = v;
  }
  const n = Number(inp.buy);
  if (Number.isFinite(n) && n > seen.buy) {
    if (seen.buy >= 0 && typeof inp.item === "string" && SHOP_ITEMS.has(inp.item)) shopBuy(rt.state, seat, inp.item);
    seen.buy = n;
  }
}

export function setMove(rt: HostRuntime, seat: number, mx: number, mz: number) {
  const l = Math.hypot(mx, mz);
  const k = l > 1 ? 1 / l : 1;
  rt.move[seat].mx = mx * k;
  rt.move[seat].mz = mz * k;
}

export function press(rt: HostRuntime, seat: number, what: Press) {
  rt.req[seat][what] = rt.state.t;
}

/** 사람이 나가면 봇이 대신, 돌아오면 돌려준다 */
export function setAway(rt: HostRuntime, seat: number, away: boolean) {
  const p = rt.state.players[seat];
  if (!p) return;
  if (away && !p.bot) {
    p.bot = true;
    p.away = true;
  } else if (!away && p.away) {
    p.bot = false;
    p.away = false;
    setMove(rt, seat, 0, 0);
    rt.seen[seat] = { jump: -1, roll: -1, tool: -1, buy: -1 };
  }
}

/* ── 상점 ───────────────────────────────────────────────────────────── */

export function upCost(p: PlayerState, k: UpKind): number | null {
  return p.up[k] >= UP_MAX ? null : UP_COST[p.up[k]];
}
/** 상자에서 나올 수 있는 도구 (다 키운 도구는 빠진다) */
export function cratePool(p: PlayerState): ToolKind[] {
  return TOOL_KINDS.filter((k) => p.owned[k] < TOOL_MAX);
}

function openCrate(s: MatchState, p: PlayerState) {
  const pool = cratePool(p);
  const k = pool[Math.floor(rnd(s) * pool.length)];
  const isNew = p.owned[k] === 0;
  p.owned[k] += 1;
  p.lastCrate = k;
  p.stats.crates += 1;
  // 새 도구는 바로 들려 준다. 이미 있던 도구면 단계만 오른다
  if (isNew) p.tool = k;
  emit(s, { k: "gain", s: p.seat, what: k, lv: p.owned[k] });
}

function raise(s: MatchState, p: PlayerState, k: UpKind) {
  p.up[k] += 1;
  emit(s, { k: "gain", s: p.seat, what: k, lv: p.up[k] });
}

/** 상점 주문. 살 수 없으면 아무 일도 없다 → 산 게 있으면 true */
export function shopBuy(s: MatchState, seat: number, item: ShopItem): boolean {
  const p = s.players[seat];
  if (s.phase !== "shop" || !p) return false;
  if (item === "ready") {
    p.ready = !p.ready;
    return true;
  }
  if (item === "speed" || item === "roll") {
    const cost = upCost(p, item);
    if (cost === null || p.coins < cost) return false;
    p.coins -= cost;
    raise(s, p, item);
    return true;
  }
  if (item === "crate") {
    if (p.coins < CRATE_COST || cratePool(p).length === 0) return false;
    p.coins -= CRATE_COST;
    openCrate(s, p);
    return true;
  }
  const k = item.slice(4) as ToolKind;
  if (!p.owned[k]) return false;
  p.tool = k;
  return true;
}

/** 혼자 기록 도전: 코인이 모이면 상자 → 빠른 발 → 상자 → 구르기 순으로 저절로 */
function soloReward(s: MatchState, p: PlayerState) {
  p.coins -= SOLO_REWARD_COINS;
  const n = p.stats.crates + p.up.speed + p.up.roll;
  const k: UpKind = n % 4 === 1 ? "speed" : "roll";
  if (n % 2 === 1 && p.up[k] < UP_MAX) raise(s, p, k);
  else if (cratePool(p).length > 0) openCrate(s, p);
  else for (const u of ["speed", "roll"] as const) if (p.up[u] < UP_MAX) return raise(s, p, u);
}

/* ── 진행 ───────────────────────────────────────────────────────────── */

export function hostStep(rt: HostRuntime, dtMs: number) {
  rt.acc += Math.min(dtMs, 250);
  while (rt.acc >= STEP_MS) {
    rt.acc -= STEP_MS;
    step(rt);
  }
}

export function step(rt: HostRuntime) {
  const s = rt.state;
  s.t += STEP_MS;
  const dt = STEP_MS / 1000;
  switch (s.phase) {
    case "countdown":
      if (s.t >= s.phaseEnd) {
        s.phase = "fight";
        s.phaseStart = s.t;
        emit(s, { k: "go" });
      }
      break;
    case "fight":
      if (rt.think) for (const p of s.players) if (p.bot) rt.think(rt, p.seat);
      fight(rt, dt);
      break;
    case "roundEnd":
      // 공은 계속 튕기지만 더는 안 맞는다. 맞은 사람은 마저 날아가고 남은 사람은 멈춘다
      for (const b of s.balls) moveBall(b, dt, s.t, s.arena);
      for (const p of s.players) {
        if (p.falling) fly(p, dt, s.arena);
        else if (p.alive) {
          p.vx *= 0.85;
          p.vz *= 0.85;
          p.x += p.vx * dt;
          p.z += p.vz * dt;
          p.air = "none";
          p.y = 0;
          keepInside(p, BODY_R, s.arena);
        }
      }
      if (s.t >= s.phaseEnd) {
        if (s.options.mode === "solo" || s.round >= s.options.rounds) finishMatch(s);
        else if (s.options.shop) openShop(rt);
        else startRound(s, s.round + 1);
      }
      break;
    case "shop":
      if (rt.think) for (const p of s.players) if (p.bot) rt.think(rt, p.seat);
      if (s.players.every((p) => p.ready)) s.phaseEnd = Math.min(s.phaseEnd, s.t + SHOP_READY_MS);
      if (s.t >= s.phaseEnd) startRound(s, s.round + 1);
      break;
    default:
      break;
  }
  if (s.events.length > 0 && s.events[0].at < s.t - 2000) s.events = s.events.filter((e) => e.at >= s.t - 2000);
}

function openShop(rt: HostRuntime) {
  const s = rt.state;
  s.phase = "shop";
  s.phaseStart = s.t;
  s.phaseEnd = s.t + SHOP_MS;
  s.balls = [];
  s.aims = [];
  for (const p of s.players) {
    p.ready = false;
    p.lastCrate = null;
    p.falling = false;
    p.y = 0;
    rt.bots[p.seat].shopAt = s.t + 900 + rnd(rt.botRng) * 1500;
  }
  emit(s, { k: "shop" });
}

/**
 * 손님 화면의 예측 한 칸 (net.ts): 나만 움직이고 공을 굴린다. 내 도구에 튕기는 공까지 방장과 같은 코드다.
 * 탈락 · 코인 · 새 조준은 방장만 정한다.
 */
export function predictStep(rt: HostRuntime, seat: number) {
  const s = rt.state;
  const dt = STEP_MS / 1000;
  const p = s.players[seat];
  s.t += STEP_MS;
  if (p.alive) {
    control(rt, p);
    moveBody(rt, p, dt);
  }
  advanceBalls(s, dt, false);
  if (p.alive && s.t < p.shieldUntil)
    for (const b of s.balls) if (!harmless(b, seat) && ballTouches(b, p.x, p.z, p.y)) returnBall(s, b, seat, b.x - p.x || 1, b.z - p.z);
  for (const a of s.aims) if (a.fireAt <= s.t) addBall(s, a.kind, a.x, a.z, a.vx, a.vz);
  s.aims = s.aims.filter((a) => a.fireAt > s.t);
}

function fight(rt: HostRuntime, dt: number) {
  const s = rt.state;
  for (const p of s.players) {
    if (p.alive) {
      control(rt, p);
      moveBody(rt, p, dt);
    } else {
      if (p.falling) fly(p, dt, s.arena);
      cannon(rt, p, dt);
    }
  }
  collideBodies(s);
  advanceBalls(s, dt);
  hits(s);
  coins(s);
  aimAndFire(s);
  checkRoundEnd(s);
}

/** 누른 지 0.2초 안이고 쓸 수 있으면 쓴다 (조금 일찍 눌러도 먹히게) */
function take(rt: HostRuntime, seat: number, what: Press, can: boolean): boolean {
  const q = rt.req[seat];
  if (q[what] < 0) return false;
  if (rt.state.t - q[what] > 200) {
    q[what] = -1;
    return false;
  }
  if (!can) return false;
  q[what] = -1;
  return true;
}

/** 누르는 쪽 → 안 누르면 보는 쪽 */
function heading(rt: HostRuntime, p: PlayerState): { x: number; z: number } {
  const m = rt.move[p.seat];
  const l = Math.hypot(m.mx, m.mz);
  return l > 0.2 ? { x: m.mx / l, z: m.mz / l } : { x: Math.cos(p.face), z: Math.sin(p.face) };
}

function control(rt: HostRuntime, p: PlayerState) {
  const s = rt.state;
  const rolling = s.t < p.rollUntil;
  if (take(rt, p.seat, "jump", p.air === "none" && s.t >= p.jumpCdAt && !rolling)) {
    p.air = "jump";
    p.airAt = s.t;
    p.airMs = JUMP_MS;
    p.airH = JUMP_H;
    p.stats.jumps += 1;
    emit(s, { k: "jump", s: p.seat });
  }
  if (take(rt, p.seat, "roll", p.air === "none" && s.t >= p.rollCdAt)) {
    const d = heading(rt, p);
    p.rollX = d.x;
    p.rollZ = d.z;
    p.rollUntil = s.t + ROLL_MS;
    p.ghostUntil = Math.max(p.ghostUntil, p.rollUntil);
    p.rollCdAt = s.t + rollCdMs(p.up.roll);
    p.stats.rolls += 1;
    emit(s, { k: "roll", s: p.seat });
  }
  if (take(rt, p.seat, "tool", s.t >= p.toolCdAt && p.air !== "stagger")) fireTool(rt, p);
}

/** 공을 (dx,dz) 쪽으로 되받아친다 — 이제 seat의 공 */
function returnBall(s: MatchState, b: Ball, seat: number, dx: number, dz: number) {
  const l = Math.hypot(dx, dz) || 1;
  const sp = Math.min(BALL_SPEED_MAX, Math.max(RETURN_MIN, Math.hypot(b.vx, b.vz) * RETURN_MUL));
  b.vx = (dx / l) * sp;
  b.vz = (dz / l) * sp;
  b.by = seat;
  b.via = "tool";
  b.ownTill = b.hops + OWN_BOUNCES;
  b.frostUntil = 0;
  b.near = 0;
  b.over = 0;
  s.players[seat].stats.returns += 1;
  emit(s, { k: "return", s: seat, x: b.x, z: b.z });
}

/** 방망이로 친 공이 향할 상대: 앞쪽 절반에서 가장 가까운 사람 */
export function batTarget(s: MatchState, p: PlayerState, fx: number, fz: number): PlayerState | null {
  let best: PlayerState | null = null;
  let bd = Infinity;
  for (const q of s.players) {
    if (q === p || !q.alive) continue;
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < bd && dx * fx + dz * fz > -0.1 * d) {
      bd = d;
      best = q;
    }
  }
  return best;
}

function fireTool(rt: HostRuntime, p: PlayerState) {
  const s = rt.state;
  const info = TOOL_INFO[p.tool];
  const lv = Math.max(1, p.owned[p.tool]) - 1;
  const power = info.power[lv];
  p.toolCdAt = s.t + info.cd[lv];
  p.stats.tools += 1;
  const at = { x: p.x, z: p.z };
  let n = 0;
  const h = heading(rt, p);
  switch (p.tool) {
    case "bat": {
      p.swingAt = s.t;
      p.face = Math.atan2(h.z, h.x);
      const q = batTarget(s, p, h.x, h.z);
      for (const b of s.balls) {
        const dx = b.x - p.x;
        const dz = b.z - p.z;
        const d = Math.hypot(dx, dz);
        if (d > power + b.r) continue;
        if (d > b.r + BODY_R && Math.abs(angDiff(p.face, Math.atan2(dz, dx))) > BAT_HALF_ANGLE) continue;
        if (q) returnBall(s, b, p.seat, q.x + q.vx * 0.25 - b.x, q.z + q.vz * 0.25 - b.z);
        else returnBall(s, b, p.seat, h.x, h.z);
        n++;
      }
      break;
    }
    case "shield":
      p.shieldUntil = s.t + power;
      break;
    case "frost":
      for (const b of s.balls) {
        if (Math.hypot(b.x - p.x, b.z - p.z) > power + b.r) continue;
        b.frostUntil = s.t + FROST_MS;
        // 나를 향하던 공은 바깥으로 돌려놓는다 — 녹으면 남을 향해 날아간다
        const d = Math.hypot(b.x - p.x, b.z - p.z) || 1;
        const ox = (b.x - p.x) / d;
        const oz = (b.z - p.z) / d;
        if (b.vx * ox + b.vz * oz < 0) {
          const sp = Math.hypot(b.vx, b.vz);
          b.vx = ox * sp;
          b.vz = oz * sp;
        }
        b.by = p.seat;
        b.via = "tool";
        b.ownTill = b.hops + OWN_BOUNCES;
        n++;
      }
      break;
    case "blink": {
      for (const b of s.balls) {
        if (Math.hypot(b.x - p.x, b.z - p.z) > BLINK_POP_R + b.r) continue;
        returnBall(s, b, p.seat, b.x - p.x || h.x, b.z - p.z || h.z);
        n++;
      }
      p.x += h.x * power;
      p.z += h.z * power;
      keepInside(p, BODY_R, s.arena);
      p.ghostUntil = Math.max(p.ghostUntil, s.t + BLINK_GRACE_MS);
      break;
    }
    case "wave":
      for (const b of s.balls) {
        const dx = b.x - p.x;
        const dz = b.z - p.z;
        if (Math.hypot(dx, dz) > power + b.r) continue;
        returnBall(s, b, p.seat, dx || h.x, dz || h.z);
        n++;
      }
      for (const q of s.players) {
        if (q === p || !q.alive || s.t < q.ghostUntil) continue;
        const dx = q.x - p.x;
        const dz = q.z - p.z;
        const d = Math.hypot(dx, dz);
        if (d <= power) shove(s, p, q, d > 1e-3 ? dx / d : h.x, d > 1e-3 ? dz / d : h.z);
      }
      break;
  }
  emit(s, { k: "tool", s: p.seat, tool: p.tool, x: at.x, z: at.z, r: p.tool === "shield" ? 0.9 : p.tool === "blink" ? BLINK_POP_R : power, n });
}

function shove(s: MatchState, a: PlayerState, b: PlayerState, nx: number, nz: number) {
  b.vx = nx * KNOCK_SPEED;
  b.vz = nz * KNOCK_SPEED;
  b.air = "stagger";
  b.airAt = s.t;
  b.airMs = STAGGER_MS;
  b.airH = 0.25;
  b.pushedBy = a.seat;
  b.pushedAt = s.t;
  emit(s, { k: "bump", a: a.seat, b: b.seat, x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });
}

export function angDiff(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function moveBody(rt: HostRuntime, p: PlayerState, dt: number) {
  const s = rt.state;
  const m = rt.move[p.seat];
  const top = speedOf(p.up.speed);
  if (s.t < p.rollUntil) {
    p.vx = p.rollX * ROLL_SPEED;
    p.vz = p.rollZ * ROLL_SPEED;
    p.face = Math.atan2(p.rollZ, p.rollX);
  } else if (p.air === "stagger") {
    p.vx *= 1 - Math.min(1, dt * 3);
    p.vz *= 1 - Math.min(1, dt * 3);
  } else if (p.air === "jump") {
    p.vx += m.mx * AIR_ACCEL * dt;
    p.vz += m.mz * AIR_ACCEL * dt;
    const sp = Math.hypot(p.vx, p.vz);
    if (sp > top) {
      p.vx *= top / sp;
      p.vz *= top / sp;
    }
  } else {
    const acc = ACCEL * (top / speedOf(0));
    p.vx += (m.mx * acc - p.vx * DRAG) * dt;
    p.vz += (m.mz * acc - p.vz * DRAG) * dt;
    if (Math.hypot(m.mx, m.mz) > 0.2) p.face += angDiff(p.face, Math.atan2(m.mz, m.mx)) * Math.min(1, dt * 16);
  }
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  keepInside(p, BODY_R, s.arena);
  if (p.air !== "none") {
    const u = (s.t - p.airAt) / p.airMs;
    if (u >= 1) {
      if (p.air === "jump") {
        p.jumpCdAt = s.t + JUMP_CD_MS;
        emit(s, { k: "land", s: p.seat });
      }
      p.air = "none";
      p.y = 0;
    } else p.y = p.airH * 4 * u * (1 - u);
  }
}

/** 맞은 사람: 튕겨 날아가 데굴데굴 (화면 연출용) */
function fly(p: PlayerState, dt: number, A: Arena) {
  p.vy -= GRAVITY * dt;
  p.y += p.vy * dt;
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  keepInside(p, BODY_R, A);
  if (p.y <= 0) {
    p.y = 0;
    p.vy = Math.abs(p.vy) > 2.5 ? -p.vy * 0.35 : 0;
    p.vx *= 0.82;
    p.vz *= 0.82;
    if (Math.hypot(p.vx, p.vz) < 0.15 && p.vy === 0) p.falling = false;
  }
}

/** 🎪 관중 대포: 좌우로 벽을 따라 돌고, 아무 행동 키로 한가운데 쪽을 향해 쏜다 */
function cannon(rt: HostRuntime, p: PlayerState, dt: number) {
  const s = rt.state;
  if (!s.options.cannon || p.falling) return;
  p.aim += rt.move[p.seat].mx * CANNON_TURN * dt;
  const want = PRESSES.some((k) => rt.req[p.seat][k] >= 0);
  if (!want) return;
  for (const k of PRESSES) rt.req[p.seat][k] = -1;
  if (s.t < p.shotCdAt || elapsedMs(s) < CANNON_MIN_EL_MS || s.balls.length >= maxBalls(s.seatCount) + 4) return;
  const spec = BALL_INFO.basic;
  const w = wallPoint(p.aim, s.arena, spec.r + 0.05);
  const l = Math.hypot(w.x, w.z);
  const sp = spec.speed * 1.15;
  const b = addBall(s, "basic", w.x, w.z, (-w.x / l) * sp, (-w.z / l) * sp);
  b.by = p.seat;
  b.via = "cannon";
  b.ownTill = 2;
  p.shotCdAt = s.t + CANNON_CD_MS;
  p.stats.shots += 1;
  emit(s, { k: "shot", s: p.seat, x: w.x, z: w.z });
}

/** 몸끼리 부딪힘 — 구르며 들이받으면 상대가 밀려나 휘청 */
function collideBodies(s: MatchState) {
  const ps = s.players;
  const rr = BODY_R * 2;
  for (let i = 0; i < ps.length; i++) {
    const a = ps[i];
    if (!a.alive) continue;
    for (let j = i + 1; j < ps.length; j++) {
      const b = ps[j];
      if (!b.alive || Math.abs(a.y - b.y) > 0.8) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d >= rr) continue;
      const nx = d > 1e-6 ? dx / d : 1;
      const nz = d > 1e-6 ? dz / d : 0;
      const over = (rr - d) / 2;
      a.x -= nx * over;
      a.z -= nz * over;
      b.x += nx * over;
      b.z += nz * over;
      const aRoll = s.t < a.rollUntil;
      const bRoll = s.t < b.rollUntil;
      if (aRoll === bRoll) continue;
      const pusher = aRoll ? a : b;
      const target = aRoll ? b : a;
      if (target.air === "stagger") continue;
      const sg = aRoll ? 1 : -1;
      shove(s, pusher, target, nx * sg, nz * sg);
      pusher.rollUntil = s.t;
      pusher.vx *= 0.2;
      pusher.vz *= 0.2;
    }
  }
}

/* ── 공 ─────────────────────────────────────────────────────────────── */

function addBall(s: MatchState, kind: BallKind, x: number, z: number, vx: number, vz: number, r = BALL_INFO[kind].r): Ball {
  const b: Ball = { id: ++s.nextId, kind, x, z, vx, vz, r, hops: 0, born: s.t, frostUntil: 0, by: -1, via: "none", ownTill: 0, near: 0, over: 0 };
  s.balls.push(b);
  return b;
}

/** 관중 대포 공은 오래 남지 않는다 (탈락자가 많을수록 공이 끝없이 쌓이지 않게) */
function lifeOf(b: Ball): number {
  return b.via === "cannon" ? 4 : BALL_INFO[b.kind].life;
}

function advanceBalls(s: MatchState, dt: number, harm = true) {
  const born: { from: Ball; a: number }[] = [];
  s.balls = s.balls.filter((b) => {
    if (b.kind === "seek") {
      let best: PlayerState | null = null;
      let bd = Infinity;
      for (const p of s.players) {
        const d = p.alive && p.seat !== ownerOf(b) ? Math.hypot(p.x - b.x, p.z - b.z) : Infinity;
        if (d < bd) {
          bd = d;
          best = p;
        }
      }
      if (best) {
        const a = Math.atan2(b.vz, b.vx);
        const k = Math.max(-SEEK_TURN * dt, Math.min(SEEK_TURN * dt, angDiff(a, Math.atan2(best.z - b.z, best.x - b.x))));
        const sp = Math.hypot(b.vx, b.vz);
        b.vx = Math.cos(a + k) * sp;
        b.vz = Math.sin(a + k) * sp;
      }
    }
    const hit = moveBall(b, dt, s.t, s.arena);
    if (hit) {
      b.near = 0;
      b.over = 0;
    }
    if (b.kind === "bomb" && s.t - b.born >= BOMB_MS) {
      emit(s, { k: "boom", x: b.x, z: b.z });
      for (const p of s.players) {
        if (!p.alive || s.t < p.ghostUntil || s.t < p.shieldUntil) continue;
        if (harm && Math.hypot(p.x - b.x, p.z - b.z) < BOMB_R + BODY_R * 0.3) knockOut(s, p, b);
      }
      return false;
    }
    if (hit && b.kind === "split" && b.r === BALL_INFO.split.r && b.hops >= SPLIT_AFTER) {
      emit(s, { k: "split", x: b.x, z: b.z });
      for (const a of [-0.55, 0, 0.55]) born.push({ from: b, a });
      return false;
    }
    if (b.hops >= lifeOf(b) || (b.kind === "seek" && s.t - b.born >= SEEK_MS)) {
      emit(s, { k: "pop", x: b.x, z: b.z, kind: b.kind });
      return false;
    }
    return true;
  });
  for (const { from, a } of born) {
    const ang = Math.atan2(from.vz, from.vx) + a;
    const sp = Math.hypot(from.vx, from.vz) * 1.1;
    const c = addBall(s, "split", from.x, from.z, Math.cos(ang) * sp, Math.sin(ang) * sp, BALL_INFO.split.r * 0.62);
    c.by = from.by;
    c.via = from.via;
    c.ownTill = from.ownTill - from.hops;
  }
}

/** 이 공의 지금 주인 (-1 = 없음) */
export function ownerOf(b: Ball): number {
  return b.by >= 0 && b.hops <= b.ownTill ? b.by : -1;
}

/** 내가 방금 치거나 얼린 공은 한 번 튕기기 전엔 나를 못 맞힌다 */
export function harmless(b: Ball, seat: number): boolean {
  return b.via === "tool" && b.by === seat && b.hops <= b.ownTill - OWN_BOUNCES;
}

function hits(s: MatchState) {
  for (const p of s.players) {
    if (!p.alive) continue;
    const bit = 1 << p.seat;
    for (const b of s.balls) {
      const d = Math.hypot(p.x - b.x, p.z - b.z);
      if (d > b.r + 2) {
        b.near &= ~bit;
        b.over &= ~bit;
        continue;
      }
      if (harmless(b, p.seat)) continue;
      const touching = ballTouches(b, p.x, p.z, p.y);
      if (touching && s.t >= p.ghostUntil) {
        if (s.t < p.shieldUntil) {
          returnBall(s, b, p.seat, b.x - p.x || 1, b.z - p.z);
          continue;
        }
        knockOut(s, p, b);
        break;
      }
      const flat = d < b.r + BODY_R * HIT_SHRINK;
      if (flat) b.over |= bit;
      if (d - b.r - BODY_R < CLOSE_GAP) b.near |= bit;
      else if (b.near & bit) {
        // 가까이 왔다가 막 멀어졌다 → 넘었거나 아슬아슬
        const over = b.over & bit;
        b.near &= ~bit;
        b.over &= ~bit;
        if (s.t < p.closeCdAt) continue;
        p.closeCdAt = s.t + CLOSE_CD_MS;
        if (over && p.stats.jumps > 0 && p.air === "jump") {
          p.stats.hurdles += 1;
          emit(s, { k: "hurdle", s: p.seat });
        } else {
          p.stats.close += 1;
          emit(s, { k: "close", s: p.seat });
        }
      }
    }
  }
}

function knockOut(s: MatchState, p: PlayerState, b: Ball) {
  p.alive = false;
  p.falling = true;
  p.air = "none";
  p.rollUntil = 0;
  p.shieldUntil = 0;
  p.outAt = s.t;
  p.place = s.players.filter((q) => q.place > 0).length + 1;
  const sp = Math.hypot(b.vx, b.vz) || 1;
  const dx = p.x - b.x;
  const dz = p.z - b.z;
  const d = Math.hypot(dx, dz) || 1;
  p.vx = (b.vx / sp) * 3.5 + (dx / d) * 2.5;
  p.vz = (b.vz / sp) * 3.5 + (dz / d) * 2.5;
  p.vy = 6;
  p.stats.hits += 1;
  const el = s.t - s.fightStart;
  p.stats.surviveMs += el;
  p.stats.bestSurviveMs = Math.max(p.stats.bestSurviveMs, el);
  const own = ownerOf(b);
  const by = own >= 0 && own !== p.seat ? own : -1;
  if (by >= 0) {
    const k = s.players[by];
    k.coins += PAY_KO;
    k.pay += PAY_KO;
    if (b.via === "tool") {
      k.score += PTS_KO;
      k.roundPts += PTS_KO;
      k.stats.kos += 1;
    } else k.stats.shotHits += 1;
  }
  const push = p.pushedBy >= 0 && s.t - p.pushedAt <= 1500 ? p.pushedBy : -1;
  // 바닥을 구르던 사람 자리에 관중 대포가 생긴다: 쓰러진 쪽 벽
  p.aim = Math.atan2(p.z, p.x);
  p.shotCdAt = s.t + 1500;
  emit(s, { k: "hit", s: p.seat, kind: b.kind, by, via: by >= 0 ? b.via : "none", push, x: b.x, z: b.z });
}

/** 뒤 라운드일수록 처음부터 여러 공이 나온다 (초) */
function headStart(s: MatchState): number {
  return s.options.mode === "solo" ? 0 : (s.round - 1) * ROUND_HEAD_START;
}

export function unlockedKinds(sec: number): BallKind[] {
  return BALL_KINDS.filter((k) => BALL_INFO[k].unlock <= sec);
}

function pickKind(s: MatchState, sec: number): BallKind {
  const pool = unlockedKinds(sec);
  let r = rnd(s) * pool.reduce((a, k) => a + BALL_INFO[k].weight, 0);
  for (const k of pool) {
    r -= BALL_INFO[k].weight;
    if (r <= 0) return k;
  }
  return pool[0];
}

function aimBall(s: MatchState, kind: BallKind, wallA: number, tx: number, tz: number, el: number, delay = 0) {
  const spec = BALL_INFO[kind];
  const w = wallPoint(wallA, s.arena, spec.r + 0.02);
  const l = Math.hypot(tx - w.x, tz - w.z) || 1;
  const sp = Math.min(BALL_SPEED_MAX, spec.speed * speedMul(el) * (0.92 + rnd(s) * 0.16));
  s.aims.push({ id: ++s.nextId, kind, x: w.x, z: w.z, vx: ((tx - w.x) / l) * sp, vz: ((tz - w.z) / l) * sp, fireAt: s.t + AIM_MS + delay });
}

/** 대포: 조준선을 먼저 보여 주고(AIM_MS) 쏜다 */
function aimAndFire(s: MatchState) {
  const fired = s.aims.filter((a) => a.fireAt <= s.t);
  if (fired.length) {
    s.aims = s.aims.filter((a) => a.fireAt > s.t);
    for (const a of fired) {
      addBall(s, a.kind, a.x, a.z, a.vx, a.vz);
      emit(s, { k: "fire", kind: a.kind, x: a.x, z: a.z });
    }
  }
  const ms = elapsedMs(s);
  if (!s.storm && ms >= STORM_MS) {
    s.storm = true;
    emit(s, { k: "storm" });
  }
  if (s.t < s.nextAimAt) return;
  const el = ms / 1000;
  if (s.balls.length + s.aims.length >= maxBalls(s.seatCount)) {
    s.nextAimAt = s.t + 300;
    return;
  }
  const sec = el + headStart(s);
  const kinds = unlockedKinds(sec);
  if (kinds.length > s.unlocked) emit(s, { k: "unlock", kind: kinds[kinds.length - 1] });
  s.unlocked = Math.max(s.unlocked, kinds.length);
  // 노리는 곳: 살아 있는 사람 하나, 아니면 한가운데 근처
  const alive = s.players.filter((p) => p.alive);
  const lim = s.arena.half * 0.6;
  let tx = (rnd(s) * 2 - 1) * lim;
  let tz = (rnd(s) * 2 - 1) * lim;
  if (alive.length && rnd(s) < (s.seatCount === 1 ? AIM_CHANCE + 0.15 : AIM_CHANCE)) {
    const p = alive[Math.floor(rnd(s) * alive.length)];
    tx = p.x + (rnd(s) - 0.5) * 0.8;
    tz = p.z + (rnd(s) - 0.5) * 0.8;
  }
  // 사람 코앞에서 쏘지 않게 벽 자리를 몇 번 골라 본다
  let a = rnd(s) * Math.PI * 2;
  for (let i = 0; i < 6; i++) {
    const w = wallPoint(a, s.arena);
    if (!alive.some((p) => Math.hypot(p.x - w.x, p.z - w.z) < 3)) break;
    a = rnd(s) * Math.PI * 2;
  }
  const roll = rnd(s);
  let n = 1;
  if (sec > 20 && roll < 0.2) {
    // 협공: 맞은편에서 함께
    aimBall(s, "basic", a, tx, tz, el);
    aimBall(s, "basic", a + Math.PI, tx, tz, el, 180);
    n = 2;
  } else if (sec > 32 && roll < 0.34) {
    // 부채꼴 세 발
    const w = wallPoint(a, s.arena);
    const base = Math.atan2(tz - w.z, tx - w.x);
    for (const k of [-0.32, 0, 0.32]) aimBall(s, "basic", a, w.x + Math.cos(base + k) * 5, w.z + Math.sin(base + k) * 5, el, (k + 0.32) * 300);
    n = 3;
  } else aimBall(s, pickKind(s, sec), a, tx, tz, el);
  emit(s, { k: "aim", n });
  s.nextAimAt = s.t + gapMs(el, s.seatCount) * (0.75 + rnd(s) * 0.5) * (1 + (n - 1) * 0.35);
}

/* ── 코인 ───────────────────────────────────────────────────────────── */

function coins(s: MatchState) {
  if (s.options.mode === "party" && !s.options.shop) return;
  s.coins = s.coins.filter((c) => c.until > s.t);
  for (const p of s.players) {
    if (!p.alive || p.y > 1) continue;
    const got = s.coins.find((c) => Math.hypot(c.x - p.x, c.z - p.z) < COIN_PICK_R + BODY_R);
    if (!got) continue;
    s.coins = s.coins.filter((c) => c !== got);
    p.coins += 1;
    p.pay += 1;
    p.stats.coins += 1;
    emit(s, { k: "coin", s: p.seat, x: got.x, z: got.z });
    if (s.options.mode === "solo" && p.coins >= SOLO_REWARD_COINS) soloReward(s, p);
  }
  if (s.t < s.nextCoinAt) return;
  s.nextCoinAt = s.t + COIN_EVERY_MS;
  if (s.coins.length >= COIN_MAX) return;
  for (let i = 0; i < 12; i++) {
    const lim = s.arena.half - 1;
    const x = (rnd(s) * 2 - 1) * lim;
    const z = (rnd(s) * 2 - 1) * lim;
    if (s.arena.kind === "ring" && Math.hypot(x, z) > lim) continue;
    if (s.arena.pillars.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 0.6)) continue;
    if (s.players.some((p) => p.alive && Math.hypot(p.x - x, p.z - z) < 2)) continue;
    s.coins.push({ id: ++s.nextId, x, z, until: s.t + COIN_LIFE_MS });
    return;
  }
}

/* ── 라운드 끝 ─────────────────────────────────────────────────────── */

function checkRoundEnd(s: MatchState) {
  const el = s.t - s.fightStart;
  const alive = s.players.filter((p) => p.alive);
  const solo = s.options.mode === "solo";
  if (solo ? alive.length > 0 : alive.length >= 2 && el < FIGHT_MAX_MS) return;
  s.phase = "roundEnd";
  s.phaseStart = s.t;
  s.phaseEnd = s.t + (solo ? 2200 : ROUND_END_MS);
  s.coins = [];
  s.aims = [];
  if (solo) {
    s.history.push({ round: 1, winner: -1, draw: false, pts: [0], ms: Math.round(s.players[0].stats.bestSurviveMs) });
    emit(s, { k: "end", winner: -1, draw: false });
    return;
  }
  const n = s.seatCount;
  // 생존 순위: 남은 사람 1등, 그다음 늦게 쓰러진 순 (같은 순간이면 같은 등수)
  const groups: PlayerState[][] = alive.length ? [alive] : [];
  const fallen = s.players.filter((p) => !p.alive).sort((a, b) => b.outAt - a.outAt);
  for (const p of fallen) {
    const g = groups[groups.length - 1];
    if (g && !g[0].alive && Math.abs(g[0].outAt - p.outAt) < STEP_MS * 0.5) g.push(p);
    else groups.push([p]);
  }
  const draw = groups[0].length > 1;
  const winner = draw ? -1 : groups[0][0].seat;
  let rank = 1;
  for (const g of groups) {
    for (const p of g) {
      const pts = rank === 1 && draw ? PTS_DRAW : placePoints(rank, n);
      p.score += pts;
      p.roundPts += pts;
      if (rank <= 3) p.stats.podiums += 1;
    }
    rank += g.length;
  }
  if (winner >= 0) s.players[winner].stats.roundWins += 1;
  for (const p of alive) {
    p.stats.surviveMs += el;
    p.stats.bestSurviveMs = Math.max(p.stats.bestSurviveMs, el);
  }
  if (s.options.shop) {
    const low = Math.min(...s.players.map((p) => p.score));
    const allSame = s.players.every((p) => p.score === low);
    for (const p of s.players) {
      const lived = p.alive ? el : p.outAt - s.fightStart;
      const pay = PAY_BASE + Math.min(PAY_SURVIVE_MAX, Math.floor(lived / PAY_SURVIVE_MS)) + (p.score === low && !allSame ? PAY_LAST : 0);
      p.coins += pay;
      p.pay += pay;
    }
  }
  s.history.push({ round: s.round, winner, draw, pts: s.players.map((p) => p.roundPts), ms: Math.round(el) });
  emit(s, { k: "end", winner, draw });
}

/** 최종 순위: 점수 → 라운드 1등 → 버틴 시간. 그래도 같으면 같은 등수 */
export function computeRanks(s: MatchState): number[] {
  const key = (p: PlayerState) => [p.score, p.stats.roundWins, Math.round(p.stats.surviveMs / 100)];
  const cmp = (a: PlayerState, b: PlayerState) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return kb[i] - ka[i];
    return 0;
  };
  return s.players.map((p) => 1 + s.players.filter((q) => cmp(q, p) < 0).length);
}

function finishMatch(s: MatchState) {
  s.phase = "gameOver";
  s.phaseStart = s.t;
  s.phaseEnd = s.t;
  s.balls = [];
  s.ranks = computeRanks(s);
  emit(s, { k: "over" });
}

export function soloTimeMs(s: MatchState): number {
  const p = s.players[0];
  return p.alive && s.phase === "fight" ? s.t - s.fightStart : p.stats.bestSurviveMs;
}

export function swinging(p: PlayerState, t: number): boolean {
  return t - p.swingAt < SWING_MS;
}
