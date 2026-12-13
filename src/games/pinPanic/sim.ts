import {
  ACCEL,
  AIM_CHANCE,
  AIR_ACCEL,
  BALL_INFO,
  BALL_KINDS,
  BLOCK_GRACE_MS,
  BODY_R,
  BOUNCE_AMP,
  BOUNCE_PERIOD,
  BOWL_CD_MS,
  BOWL_MIN_EL_MS,
  CLOSE_GAP,
  COUNTDOWN_FIRST_MS,
  COUNTDOWN_MS,
  DASH_CD_MS,
  DASH_MS,
  DASH_SPEED,
  DRAG,
  FIGHT_MAX_MS,
  GRAVITY,
  HIT_SHRINK,
  ITEM_EVERY_MS,
  ITEM_FIRST_MS,
  ITEM_LIFE_MS,
  ITEM_MAX,
  ITEM_PICK_R,
  JUMP_CD_MS,
  JUMP_H,
  JUMP_MS,
  KNOCK_SPEED,
  MAX_BALLS,
  MAX_SPEED,
  PIN_H,
  PIT_Z,
  PTS_BOWL,
  PTS_DRAW,
  PTS_STAR,
  RESTITUTION,
  ROUND_END_MS,
  SHIELD_MS,
  SLOW_MS,
  SLOW_SCALE,
  SPAWN_Z,
  SPLIT_VX,
  SPLIT_Z,
  STAGGER_MS,
  STEP_MS,
  ZONE_MAX_Z,
  ZONE_MIN_Z,
  gapMs,
  laneWidth,
  placePoints,
  sanitizeOptions,
  speedMul,
  type BallKind,
  type GameOptions,
  type ItemKind,
} from "./data";

/**
 * 핀의 반격 시뮬레이션 — 방장 기기(혼자 기록 도전·연습은 내 기기)만 돌린다. 손님은 스냅샷을 그린다.
 *
 * `MatchState`는 그대로 JSON 스냅샷이 되도록 순수 데이터만 담는다. 그래서 방장이 나가도 손님 하나가
 * 마지막 스냅샷으로 `createHost`를 다시 불러 판을 이어갈 수 있다(방장 승계).
 * 난수는 상태 안의 `rng`(mulberry32)만 쓴다 — 같은 입력이면 같은 결과(테스트 재현용).
 *
 * 공은 태어날 때 정한 값(시작 위치·속도·휘는 힘·튀기)만으로 위치가 정해진다(`ballPos`). 그래서
 * 화면은 스냅샷 사이에도 공을 매끄럽게 그리고, 봇과 바닥의 "지나갈 길" 표시도 같은 식으로 미래를 본다.
 * 공 시계 `bt`는 ⏳ 슬로모션 동안 절반 속도로 간다.
 *
 * 한 스텝(1/60초) 순서: 봇 생각 → 조작(점프·대시·볼러 굴리기) → 몸 이동 → 몸끼리 부딪힘 →
 * 공 시계 → 공 나누기·치우기 → 공에 맞았나·아슬아슬 → 아이템 → 새 공 → 라운드 끝 판정.
 */

export type Phase = "countdown" | "fight" | "roundEnd" | "gameOver";
/** 공중 상태: 점프 / 대시에 밀려 휘청 */
export type AirKind = "none" | "jump" | "stagger";

export interface PlayerStats {
  /** 공에 맞아 쓰러진 횟수 */
  hits: number;
  roundWins: number;
  /** 라운드 3등 안 */
  podiums: number;
  jumps: number;
  dashes: number;
  /** 아슬아슬하게 스친 공 */
  close: number;
  /** 점프로 넘은 공 (공이 발밑으로 지나감) */
  hurdles: number;
  items: number;
  stars: number;
  /** 🛡️ 방패로 막은 공 */
  blocks: number;
  /** 😈 볼러로 굴린 공 / 그 공에 쓰러진 사람 */
  rolls: number;
  bowlHits: number;
  /** 내가 대시로 민 사람이 1.5초 안에 공에 맞음 */
  pushKos: number;
  /** 버틴 시간 합 / 한 라운드 최장 */
  surviveMs: number;
  bestSurviveMs: number;
}

const zeroStats = (): PlayerStats => ({
  hits: 0,
  roundWins: 0,
  podiums: 0,
  jumps: 0,
  dashes: 0,
  close: 0,
  hurdles: 0,
  items: 0,
  stars: 0,
  blocks: 0,
  rolls: 0,
  bowlHits: 0,
  pushKos: 0,
  surviveMs: 0,
  bestSurviveMs: 0,
});

export interface PlayerState {
  seat: number;
  bot: boolean;
  /** 봇 레벨 1~10 (사람은 대신 플레이할 때 쓸 값) */
  lv: number;
  /** 사람이 나가서 봇이 대신 하는 중 */
  away: boolean;
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
  vy: number;
  face: number;
  /** 이번 라운드에 아직 서 있나 */
  alive: boolean;
  /** 공에 맞아 날아가는 중 (alive=false) */
  falling: boolean;
  outAt: number;
  /** 이번 라운드 몇 번째로 쓰러졌나 (0 = 아직) */
  place: number;
  air: AirKind;
  airAt: number;
  airMs: number;
  airH: number;
  jumpCdAt: number;
  dashUntil: number;
  dashCdAt: number;
  dashX: number;
  dashZ: number;
  shieldUntil: number;
  graceUntil: number;
  /** 마지막으로 나를 대시로 민 사람·시각 */
  pushedBy: number;
  pushedAt: number;
  score: number;
  roundPts: number;
  /** 😈 볼러 조준 (-1 왼쪽 ~ 1 오른쪽) · 다시 굴릴 수 있는 시각 */
  aim: number;
  bowlCdAt: number;
  stats: PlayerStats;
}

export interface Ball {
  id: number;
  kind: BallKind;
  x0: number;
  z0: number;
  vx: number;
  vz: number;
  /** 옆으로 휘는 가속 (훅 볼) */
  ax: number;
  r: number;
  /** 태어난 공 시계 ms */
  born: number;
  /** 통통 튀나 */
  bounce: boolean;
  /** 이 z를 넘으면 둘로 갈라진다 (99 = 안 갈라짐) */
  splitAt: number;
  /** 굴린 볼러 자리 (-1 = 레인) */
  by: number;
  /** 지나간 핀 (자리 비트) — 아슬아슬·넘기 기록 한 번씩 */
  passed: number;
}

export interface Item {
  id: number;
  kind: ItemKind;
  x: number;
  z: number;
  until: number;
}

export type GameEvent = { id: number; at: number } & (
  | { k: "jump"; s: number }
  | { k: "dash"; s: number }
  | { k: "land"; s: number }
  | { k: "bump"; a: number; b: number; x: number; z: number; p: number }
  | { k: "hit"; s: number; ball: number; kind: BallKind; by: number; push: number; x: number; z: number }
  | { k: "block"; s: number; x: number; z: number }
  | { k: "close"; s: number; kind: BallKind }
  | { k: "hurdle"; s: number }
  | { k: "split"; x: number; z: number }
  | { k: "wall"; gap: number }
  | { k: "unlock"; kind: BallKind }
  | { k: "roll"; s: number; x: number }
  | { k: "spawn"; kind: ItemKind; x: number; z: number }
  | { k: "pick"; s: number; kind: ItemKind; x: number; z: number }
  | { k: "expire"; kind: ItemKind; x: number; z: number }
  | { k: "round"; round: number }
  | { k: "go" }
  | { k: "end"; winner: number; draw: boolean }
  | { k: "over" }
);

export interface RoundSummary {
  round: number;
  winner: number;
  draw: boolean;
  pts: number[];
  /** 쓰러진 순서 (먼저 쓰러진 사람 먼저) */
  order: number[];
  ms: number;
}

export interface MatchState {
  v: 1;
  seed: number;
  rng: number;
  t: number;
  /** 공 시계 (슬로모션 동안 느리게) */
  bt: number;
  slowUntil: number;
  seatCount: number;
  width: number;
  options: GameOptions;
  round: number;
  phase: Phase;
  phaseStart: number;
  phaseEnd: number;
  fightStart: number;
  balls: Ball[];
  ballSeq: number;
  nextBallAt: number;
  /** 지금까지 등장한 공 종류 수 (새 종류 알림용) */
  unlocked: number;
  items: Item[];
  nextItemAt: number;
  itemSeq: number;
  players: PlayerState[];
  events: GameEvent[];
  eventSeq: number;
  history: RoundSummary[];
  /** 끝났을 때 최종 순위 (자리별 등수, 1부터) */
  ranks: number[] | null;
}

export interface SeatSpec {
  bot: boolean;
  level: number;
}

/* ── 난수 ───────────────────────────────────────────────────────────── */

export function rnd(s: { rng: number }): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/* ── 공 위치 ───────────────────────────────────────────────────────── */

/** lo~hi 사이를 벽에 튕기듯 접는다 (공이 레인 옆 범퍼에 맞고 돌아옴) */
export function fold(x: number, lo: number, hi: number): number {
  const span = hi - lo;
  if (span <= 0) return (lo + hi) / 2;
  let t = (x - lo) % (2 * span);
  if (t < 0) t += 2 * span;
  return t <= span ? lo + t : hi - (t - span);
}

export interface BallPos {
  x: number;
  y: number;
  z: number;
}

/** 공 시계 bt일 때 공의 중심 위치 */
export function ballPos(b: Ball, bt: number, width: number, out: BallPos = { x: 0, y: 0, z: 0 }): BallPos {
  const u = Math.max(0, bt - b.born) / 1000;
  const half = width / 2 - b.r;
  out.x = fold(b.x0 + b.vx * u + 0.5 * b.ax * u * u, -half, half);
  out.z = b.z0 + b.vz * u;
  out.y = b.r + (b.bounce ? BOUNCE_AMP * Math.abs(Math.sin((Math.PI * u) / BOUNCE_PERIOD)) : 0);
  return out;
}

/** 공이 핀 몸과 겹치나 (판정은 너그럽게: 몸 반지름 × HIT_SHRINK) */
export function ballTouches(b: Ball, bp: BallPos, px: number, pz: number, py: number, shrink = HIT_SHRINK): boolean {
  if (py > bp.y + b.r * 0.75 || py + PIN_H < bp.y - b.r) return false;
  return Math.hypot(px - bp.x, pz - bp.z) < b.r + BODY_R * shrink;
}

export function airborne(p: PlayerState): boolean {
  return p.air !== "none";
}

export function shielded(p: PlayerState, t: number): boolean {
  return t < p.shieldUntil;
}

export function elapsedSec(s: MatchState): number {
  return s.phase === "fight" || s.phase === "roundEnd" ? Math.max(0, s.t - s.fightStart) / 1000 : 0;
}

/* ── 이벤트 ─────────────────────────────────────────────────────────── */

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
    dashUntil: 0,
    dashCdAt: 0,
    dashX: 0,
    dashZ: 0,
    shieldUntil: 0,
    graceUntil: 0,
    pushedBy: -1,
    pushedAt: 0,
    score: 0,
    roundPts: 0,
    aim: 0,
    bowlCdAt: 0,
    stats: zeroStats(),
  };
}

export function createMatch(seed: number, seats: SeatSpec[], options: Partial<GameOptions> = {}): MatchState {
  const opts = sanitizeOptions({ ...options, mode: seats.length === 1 ? "solo" : options.mode === "solo" ? "party" : options.mode });
  const seatCount = seats.length;
  const s: MatchState = {
    v: 1,
    seed,
    rng: seed | 0,
    t: 0,
    bt: 0,
    slowUntil: 0,
    seatCount,
    width: laneWidth(seatCount),
    options: opts,
    round: 0,
    phase: "countdown",
    phaseStart: 0,
    phaseEnd: 0,
    fightStart: 0,
    balls: [],
    ballSeq: 0,
    nextBallAt: 0,
    unlocked: 0,
    items: [],
    nextItemAt: 0,
    itemSeq: 0,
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
  s.balls = [];
  s.nextBallAt = s.fightStart + 900;
  s.unlocked = 1;
  s.slowUntil = 0;
  s.items = [];
  s.nextItemAt = s.fightStart + ITEM_FIRST_MS;
  // 자리 배치: 핀 데크 앞쪽에 가로로 고르게, 라운드마다 순서를 섞는다
  const n = s.seatCount;
  const order = s.players.map((p) => p.seat);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd(s) * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const usable = s.width - 1.6;
  order.forEach((seat, k) => {
    const p = s.players[seat];
    const x = n === 1 ? 0 : -usable / 2 + (usable * (k + 0.5)) / n;
    Object.assign(p, {
      x,
      z: 1.6,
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
      dashUntil: 0,
      dashCdAt: 0,
      shieldUntil: 0,
      graceUntil: 0,
      pushedBy: -1,
      pushedAt: 0,
      roundPts: 0,
      aim: 0,
      bowlCdAt: 0,
    } satisfies Partial<PlayerState>);
  });
  emit(s, { k: "round", round });
}

/* ── 입력 ───────────────────────────────────────────────────────────── */

export interface PlayerInput {
  /** 이동 방향 (화면 기준 x→오른쪽, z→아래=카메라 쪽), 길이 ≤ 1 */
  mx: number;
  mz: number;
  /** 누른 횟수 카운터 — 늘어나면 한 번 누른 것 */
  jump: number;
  dash: number;
}

export interface BotMemory {
  nextThinkAt: number;
  /** 가려는 곳 */
  gx: number;
  gz: number;
}

export interface HostRuntime {
  state: MatchState;
  inputs: PlayerInput[];
  seenJump: number[];
  seenDash: number[];
  jumpReq: number[];
  dashReq: number[];
  acc: number;
  bots: BotMemory[];
  /** 봇 생각 함수 (bot.ts가 꽂는다 — 순환 import 방지) */
  think: ((rt: HostRuntime, seat: number) => void) | null;
  /** 봇 손떨림용 난수 (경기 rng와 따로) */
  botRng: { rng: number };
}

const idleInput = (): PlayerInput => ({ mx: 0, mz: 0, jump: 0, dash: 0 });

export function createHost(state: MatchState, think: HostRuntime["think"] = null): HostRuntime {
  const n = state.seatCount;
  return {
    state,
    inputs: Array.from({ length: n }, idleInput),
    seenJump: Array(n).fill(0),
    seenDash: Array(n).fill(0),
    jumpReq: Array(n).fill(-1),
    dashReq: Array(n).fill(-1),
    acc: 0,
    bots: Array.from({ length: n }, () => ({ nextThinkAt: 0, gx: 0, gz: 1.6 })),
    think,
    botRng: { rng: (state.seed ^ 0x2c1b3c6d) | 0 },
  };
}

/** 사람 입력 (방장 기기 자신 또는 손님이 보낸 `in`) */
export function applyInput(rt: HostRuntime, seat: number, inp: Partial<PlayerInput> | null | undefined) {
  if (!inp || !Number.isInteger(seat) || seat < 0 || seat >= rt.state.seatCount) return;
  if (rt.state.players[seat].bot) return;
  setInput(rt, seat, inp);
}

/** 봇·사람 공용: 입력 저장 + 새로 누른 점프/대시 기억 */
export function setInput(rt: HostRuntime, seat: number, inp: Partial<PlayerInput>) {
  const cur = rt.inputs[seat];
  let mx = Number(inp.mx) || 0;
  let mz = Number(inp.mz) || 0;
  const len = Math.hypot(mx, mz);
  if (len > 1) {
    mx /= len;
    mz /= len;
  }
  cur.mx = mx;
  cur.mz = mz;
  const j = Number(inp.jump) || 0;
  const d = Number(inp.dash) || 0;
  if (j > rt.seenJump[seat]) {
    rt.seenJump[seat] = j;
    rt.jumpReq[seat] = rt.state.t;
  }
  if (d > rt.seenDash[seat]) {
    rt.seenDash[seat] = d;
    rt.dashReq[seat] = rt.state.t;
  }
  cur.jump = j;
  cur.dash = d;
}

/** 봇용: 점프·대시 한 번 누르기 */
export function press(rt: HostRuntime, seat: number, what: "jump" | "dash") {
  if (what === "jump") rt.jumpReq[seat] = rt.state.t;
  else rt.dashReq[seat] = rt.state.t;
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
    rt.inputs[seat] = idleInput();
    rt.seenJump[seat] = 0;
    rt.seenDash[seat] = 0;
  }
}

/* ── 진행 ───────────────────────────────────────────────────────────── */

/** 방장 루프: 실제 경과 ms를 받아 1/60초 고정 스텝으로 나눠 돈다 */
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
  if (s.phase === "countdown") {
    if (s.t >= s.phaseEnd) {
      s.phase = "fight";
      s.phaseStart = s.t;
      emit(s, { k: "go" });
    }
  } else if (s.phase === "fight") {
    if (rt.think) for (const p of s.players) if (p.bot) rt.think(rt, p.seat);
    fight(rt, dt);
  } else if (s.phase === "roundEnd") {
    // 끝난 뒤: 굴러가던 공은 마저 피트로, 쓰러지던 핀은 마저 쓰러지고, 남은 핀은 멈춘다 (더는 안 맞음)
    advanceBalls(s);
    for (const p of s.players) {
      if (p.falling) fly(p, dt);
      else if (p.alive) {
        p.vx *= 0.85;
        p.vz *= 0.85;
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        if (airborne(p)) {
          p.air = "none";
          p.y = 0;
        }
      }
    }
    if (s.t >= s.phaseEnd) {
      if (s.options.mode === "solo" || s.round >= s.options.rounds) finishMatch(s);
      else startRound(s, s.round + 1);
    }
  }
  if (s.events.length > 0 && s.events[0].at < s.t - 3000) s.events = s.events.filter((e) => e.at >= s.t - 3000);
}

function fight(rt: HostRuntime, dt: number) {
  const s = rt.state;
  for (const p of s.players) {
    if (p.alive) {
      control(rt, p);
      moveBody(rt, p, dt);
    } else {
      if (p.falling) fly(p, dt);
      bowler(rt, p, dt);
    }
  }
  collideBodies(s);
  advanceBalls(s);
  hits(s);
  if (s.options.items) items(s);
  spawnBalls(s);
  checkRoundEnd(s);
}

/** 입력 → 점프·대시 (누른 뒤 0.2초 안에 쓸 수 있으면 쓴다) */
function control(rt: HostRuntime, p: PlayerState) {
  const s = rt.state;
  const inp = rt.inputs[p.seat];
  const jq = rt.jumpReq[p.seat];
  if (jq >= 0) {
    if (s.t - jq > 200) rt.jumpReq[p.seat] = -1;
    else if (!airborne(p) && s.t >= p.jumpCdAt && s.t >= p.dashUntil) {
      rt.jumpReq[p.seat] = -1;
      p.air = "jump";
      p.airAt = s.t;
      p.airMs = JUMP_MS;
      p.airH = JUMP_H;
      p.stats.jumps += 1;
      emit(s, { k: "jump", s: p.seat });
    }
  }
  const dq = rt.dashReq[p.seat];
  if (dq >= 0) {
    if (s.t - dq > 200) rt.dashReq[p.seat] = -1;
    else if (s.t >= p.dashCdAt && p.air !== "stagger") {
      rt.dashReq[p.seat] = -1;
      // 누르는 쪽으로, 안 누르면 지금 움직이던 쪽(멈춰 있으면 오른쪽)으로
      let dx = inp.mx;
      let dz = inp.mz;
      if (Math.hypot(dx, dz) < 0.2) {
        dx = p.vx;
        dz = p.vz;
      }
      const l = Math.hypot(dx, dz);
      if (l < 0.05) {
        dx = Math.cos(p.face);
        dz = Math.sin(p.face);
      } else {
        dx /= l;
        dz /= l;
      }
      p.dashX = dx;
      p.dashZ = dz;
      p.dashUntil = s.t + DASH_MS;
      p.dashCdAt = s.t + DASH_CD_MS;
      p.stats.dashes += 1;
      emit(s, { k: "dash", s: p.seat });
    }
  }
}

function moveBody(rt: HostRuntime, p: PlayerState, dt: number) {
  const s = rt.state;
  const inp = rt.inputs[p.seat];
  if (s.t < p.dashUntil) {
    p.vx = p.dashX * DASH_SPEED;
    p.vz = p.dashZ * DASH_SPEED;
    p.face = Math.atan2(p.dashZ, p.dashX);
  } else if (p.air === "stagger") {
    p.vx *= 1 - Math.min(1, dt * 3);
    p.vz *= 1 - Math.min(1, dt * 3);
  } else if (p.air === "jump") {
    p.vx += inp.mx * AIR_ACCEL * dt;
    p.vz += inp.mz * AIR_ACCEL * dt;
    const sp = Math.hypot(p.vx, p.vz);
    if (sp > MAX_SPEED) {
      p.vx *= MAX_SPEED / sp;
      p.vz *= MAX_SPEED / sp;
    }
  } else {
    p.vx += (inp.mx * ACCEL - p.vx * DRAG) * dt;
    p.vz += (inp.mz * ACCEL - p.vz * DRAG) * dt;
    if (Math.hypot(inp.mx, inp.mz) > 0.2) p.face = turnTo(p.face, Math.atan2(inp.mz, inp.mx), dt * 14);
  }
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  // 핀 데크 밖으로는 못 나간다 (옆은 범퍼, 앞뒤는 파울 라인·피트 턱)
  const half = s.width / 2 - BODY_R;
  if (p.x < -half) {
    p.x = -half;
    p.vx = Math.max(0, p.vx);
  } else if (p.x > half) {
    p.x = half;
    p.vx = Math.min(0, p.vx);
  }
  if (p.z < ZONE_MIN_Z) {
    p.z = ZONE_MIN_Z;
    p.vz = Math.max(0, p.vz);
  } else if (p.z > ZONE_MAX_Z) {
    p.z = ZONE_MAX_Z;
    p.vz = Math.min(0, p.vz);
  }
  if (airborne(p)) {
    const u = (s.t - p.airAt) / p.airMs;
    if (u >= 1) {
      const was = p.air;
      p.air = "none";
      p.y = 0;
      if (was === "jump") {
        p.jumpCdAt = s.t + JUMP_CD_MS;
        emit(s, { k: "land", s: p.seat });
      }
    } else p.y = p.airH * 4 * u * (1 - u);
  }
}

function turnTo(a: number, b: number, k: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, k);
}

/** 맞은 핀: 공 방향으로 튕겨 날아가 데굴데굴 (화면 연출용 물리) */
function fly(p: PlayerState, dt: number) {
  p.vy -= GRAVITY * dt;
  p.y += p.vy * dt;
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  if (p.y <= 0) {
    p.y = 0;
    if (Math.abs(p.vy) > 2.5) p.vy = -p.vy * 0.35;
    else p.vy = 0;
    p.vx *= 0.82;
    p.vz *= 0.82;
    if (Math.hypot(p.vx, p.vz) < 0.15 && p.vy === 0) p.falling = false;
  }
}

/** 😈 볼러: 쓰러진 사람은 좌우로 조준을 옮기고 점프·대시 키로 공을 굴린다 */
function bowler(rt: HostRuntime, p: PlayerState, dt: number) {
  const s = rt.state;
  if (!s.options.bowlers || s.options.mode === "solo") return;
  const inp = rt.inputs[p.seat];
  p.aim = Math.max(-1, Math.min(1, p.aim + inp.mx * 1.5 * dt));
  const want = rt.jumpReq[p.seat] >= 0 || rt.dashReq[p.seat] >= 0;
  if (!want) return;
  rt.jumpReq[p.seat] = -1;
  rt.dashReq[p.seat] = -1;
  if (s.t < p.bowlCdAt || s.t - s.fightStart < BOWL_MIN_EL_MS || s.balls.length >= MAX_BALLS) return;
  const spec = BALL_INFO.normal;
  const x = p.aim * (s.width / 2 - spec.r - 0.1);
  addBall(s, { kind: "normal", x0: x, vx: 0, ax: 0, r: spec.r, speed: spec.speed * speedMul(elapsedSec(s)), by: p.seat });
  p.bowlCdAt = s.t + BOWL_CD_MS;
  p.stats.rolls += 1;
  emit(s, { k: "roll", s: p.seat, x });
}

/** 몸끼리 부딪힘 — 대시로 들이받으면 상대가 크게 밀리고 잠깐 휘청 (파티) */
function collideBodies(s: MatchState) {
  const ps = s.players;
  for (let i = 0; i < ps.length; i++) {
    const a = ps[i];
    if (!a.alive) continue;
    for (let j = i + 1; j < ps.length; j++) {
      const b = ps[j];
      if (!b.alive) continue;
      if (Math.abs(a.y - b.y) > 0.8) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      const rr = BODY_R * 2;
      if (d >= rr) continue;
      const nx = d > 1e-6 ? dx / d : 1;
      const nz = d > 1e-6 ? dz / d : 0;
      const over = (rr - d) / 2;
      a.x -= nx * over;
      a.z -= nz * over;
      b.x += nx * over;
      b.z += nz * over;
      const aDash = s.t < a.dashUntil;
      const bDash = s.t < b.dashUntil;
      if (aDash !== bDash) {
        const pusher = aDash ? a : b;
        const target = aDash ? b : a;
        const sx = aDash ? nx : -nx;
        const sz = aDash ? nz : -nz;
        target.vx = sx * KNOCK_SPEED;
        target.vz = sz * KNOCK_SPEED;
        target.air = "stagger";
        target.airAt = s.t;
        target.airMs = STAGGER_MS;
        target.airH = 0.25;
        target.pushedBy = pusher.seat;
        target.pushedAt = s.t;
        pusher.dashUntil = s.t;
        pusher.vx *= 0.2;
        pusher.vz *= 0.2;
        emit(s, { k: "bump", a: pusher.seat, b: target.seat, x: a.x + nx * BODY_R, z: a.z + nz * BODY_R, p: KNOCK_SPEED });
        continue;
      }
      const vn = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
      if (vn <= 0) continue;
      const J = ((1 + RESTITUTION) * vn) / 2;
      a.vx -= nx * J;
      a.vz -= nz * J;
      b.vx += nx * J;
      b.vz += nz * J;
    }
  }
}

/* ── 공 ─────────────────────────────────────────────────────────────── */

const tmp: BallPos = { x: 0, y: 0, z: 0 };

/** 공 시계 진행 + 분열 + 피트로 떨어진 공 치우기 */
function advanceBalls(s: MatchState) {
  s.bt += STEP_MS * (s.t < s.slowUntil ? SLOW_SCALE : 1);
  const born: Ball[] = [];
  s.balls = s.balls.filter((b) => {
    ballPos(b, s.bt, s.width, tmp);
    if (b.splitAt < 99 && tmp.z >= b.splitAt) {
      const r = b.r * 0.72;
      for (const sgn of [-1, 1]) born.push(makeBall(s, { kind: "split", x0: tmp.x, z0: tmp.z, vx: sgn * SPLIT_VX, vz: b.vz, ax: 0, r, by: b.by }));
      emit(s, { k: "split", x: tmp.x, z: tmp.z });
      return false;
    }
    return tmp.z - b.r < PIT_Z;
  });
  if (born.length) s.balls.push(...born);
}

function makeBall(s: MatchState, o: { kind: BallKind; x0: number; z0: number; vx: number; vz: number; ax: number; r: number; by: number; bounce?: boolean; splitAt?: number }): Ball {
  return { id: ++s.ballSeq, kind: o.kind, x0: o.x0, z0: o.z0, vx: o.vx, vz: o.vz, ax: o.ax, r: o.r, born: s.bt, bounce: !!o.bounce, splitAt: o.splitAt ?? 99, by: o.by, passed: 0 };
}

function addBall(s: MatchState, o: { kind: BallKind; x0: number; vx: number; ax: number; r: number; speed: number; by?: number; bounce?: boolean; splitAt?: number }) {
  s.balls.push(makeBall(s, { kind: o.kind, x0: o.x0, z0: SPAWN_Z, vx: o.vx, vz: o.speed, ax: o.ax, r: o.r, by: o.by ?? -1, bounce: o.bounce, splitAt: o.splitAt }));
}

/** 공에 맞았나 · 아슬아슬하게 스쳤나 · 점프로 넘었나 */
function hits(s: MatchState) {
  const dbt = STEP_MS * (s.t < s.slowUntil ? SLOW_SCALE : 1);
  for (const p of s.players) {
    if (!p.alive) continue;
    const bit = 1 << p.seat;
    for (let i = 0; i < s.balls.length; i++) {
      const b = s.balls[i];
      ballPos(b, s.bt, s.width, tmp);
      if (Math.abs(tmp.z - p.z) > b.r + 1) continue;
      if (s.t >= p.graceUntil && ballTouches(b, tmp, p.x, p.z, p.y)) {
        if (shielded(p, s.t)) {
          p.shieldUntil = 0;
          p.graceUntil = s.t + BLOCK_GRACE_MS;
          p.stats.blocks += 1;
          s.balls.splice(i, 1);
          i--;
          emit(s, { k: "block", s: p.seat, x: tmp.x, z: tmp.z });
          continue;
        }
        knockOut(s, p, b, tmp);
        break;
      }
      // 공 중심이 내 몸 z를 막 지나쳤으면: 넘었나/스쳤나 (한 번만)
      const prevZ = tmp.z - (b.vz * dbt) / 1000;
      if (!(b.passed & bit) && prevZ < p.z && tmp.z >= p.z) {
        b.passed |= bit;
        const gap = Math.abs(tmp.x - p.x) - b.r - BODY_R;
        if (gap < BODY_R && p.y > 0.05) {
          p.stats.hurdles += 1;
          emit(s, { k: "hurdle", s: p.seat });
        } else if (gap < CLOSE_GAP) {
          p.stats.close += 1;
          emit(s, { k: "close", s: p.seat, kind: b.kind });
        }
      }
    }
  }
}

function knockOut(s: MatchState, p: PlayerState, b: Ball, at: BallPos) {
  p.alive = false;
  p.falling = true;
  p.air = "none";
  p.dashUntil = 0;
  p.outAt = s.t;
  p.place = s.players.filter((q) => q.place > 0).length + 1;
  // 공이 가는 쪽으로 튕겨 나간다 (옆으로 맞으면 옆으로)
  const sp = Math.hypot(b.vx, b.vz) || 1;
  const side = Math.sign(p.x - at.x) || 1;
  p.vx = (b.vx / sp) * 3 + side * 2.2;
  p.vz = (b.vz / sp) * Math.min(9, b.vz * 0.7);
  p.vy = 5.5;
  p.stats.hits += 1;
  const survived = s.t - s.fightStart;
  p.stats.surviveMs += survived;
  p.stats.bestSurviveMs = Math.max(p.stats.bestSurviveMs, survived);
  if (b.by >= 0 && b.by !== p.seat) {
    const k = s.players[b.by];
    k.score += PTS_BOWL;
    k.roundPts += PTS_BOWL;
    k.stats.bowlHits += 1;
  }
  const push = p.pushedBy >= 0 && s.t - p.pushedAt <= 1500 ? p.pushedBy : -1;
  if (push >= 0) s.players[push].stats.pushKos += 1;
  emit(s, { k: "hit", s: p.seat, ball: b.id, kind: b.kind, by: b.by, push, x: at.x, z: at.z });
}

/** 지금 나올 수 있는 공 종류 (싸움 시작 후 초 기준) */
export function unlockedKinds(elSec: number): BallKind[] {
  return BALL_KINDS.filter((k) => BALL_INFO[k].unlock <= elSec);
}

function pickKind(s: MatchState, elSec: number): BallKind {
  const pool = unlockedKinds(elSec);
  const total = pool.reduce((a, k) => a + BALL_INFO[k].weight, 0);
  let r = rnd(s) * total;
  for (const k of pool) {
    r -= BALL_INFO[k].weight;
    if (r <= 0) return k;
  }
  return pool[pool.length - 1];
}

/** 공이 핀 데크 가운데(z = 0)에 닿을 x를 정한다: 살아 있는 핀 하나를 노리거나 아무 데나 */
function pickTarget(s: MatchState, aimChance: number): number {
  const half = s.width / 2 - 0.45;
  const alive = s.players.filter((p) => p.alive);
  if (alive.length > 0 && rnd(s) < aimChance) {
    const p = alive[Math.floor(rnd(s) * alive.length)];
    return Math.max(-half, Math.min(half, p.x + p.vx * 0.35 + (rnd(s) - 0.5) * 0.5));
  }
  return (rnd(s) * 2 - 1) * half;
}

function spawnBalls(s: MatchState) {
  if (s.t < s.nextBallAt) return;
  const el = elapsedSec(s);
  const alive = s.players.filter((p) => p.alive).length;
  if (s.balls.length >= MAX_BALLS) {
    s.nextBallAt = s.t + 200;
    return;
  }
  const kinds = unlockedKinds(el);
  if (kinds.length > s.unlocked) {
    s.unlocked = kinds.length;
    emit(s, { k: "unlock", kind: kinds[kinds.length - 1] });
  }
  const kind = pickKind(s, el);
  const spec = BALL_INFO[kind];
  const mul = speedMul(el);
  const speed = spec.speed * mul * (0.9 + rnd(s) * 0.2);
  const aimChance = s.options.mode === "solo" ? AIM_CHANCE + 0.1 : AIM_CHANCE;
  const target = pickTarget(s, aimChance);
  // 핀 데크 가운데(z = 0)에 닿는 시간 (초)
  const T = -SPAWN_Z / speed;
  let gapMul = 1;
  if (kind === "hook") {
    // 반대편에서 출발해 휘어 들어와 목표에 닿는다
    const dir = target >= 0 ? 1 : -1;
    const ax = dir * (1.3 + rnd(s) * 1.1) * Math.sqrt(mul);
    const x0 = target - dir * (s.width * (0.25 + rnd(s) * 0.15));
    const vx = (target - x0 - 0.5 * ax * T * T) / T;
    addBall(s, { kind, x0, vx, ax, r: spec.r, speed });
  } else if (kind === "wall") {
    // 한 줄 볼 벽 — 빈틈(약 1.7m) 하나
    const half = s.width / 2;
    const n = Math.max(5, Math.floor(s.width / (spec.r * 2 + 0.22)));
    const step = s.width / n;
    for (let i = 0; i < n; i++) {
      const x = -half + step * (i + 0.5);
      if (Math.abs(x - target) < 0.85) continue;
      addBall(s, { kind, x0: x, vx: 0, ax: 0, r: spec.r, speed });
    }
    emit(s, { k: "wall", gap: target });
    gapMul = 2.4;
  } else {
    const drift = kind === "big" ? 0 : (rnd(s) - 0.5) * 0.8;
    addBall(s, { kind, x0: target - drift * T, vx: drift, ax: 0, r: spec.r, speed, bounce: kind === "bounce", splitAt: kind === "split" ? SPLIT_Z : 99 });
    if (kind === "big") gapMul = 1.5;
  }
  s.nextBallAt = s.t + gapMs(el, alive) * gapMul * (0.75 + rnd(s) * 0.5);
}

/* ── 아이템 ─────────────────────────────────────────────────────────── */

function items(s: MatchState) {
  for (const it of s.items) if (it.until <= s.t) emit(s, { k: "expire", kind: it.kind, x: it.x, z: it.z });
  s.items = s.items.filter((it) => it.until > s.t);
  for (const p of s.players) {
    if (!p.alive || s.items.length === 0) continue;
    const got = s.items.find((it) => Math.hypot(it.x - p.x, it.z - p.z) < ITEM_PICK_R + BODY_R && p.y < 0.9);
    if (!got) continue;
    s.items = s.items.filter((it) => it !== got);
    p.stats.items += 1;
    if (got.kind === "shield") p.shieldUntil = s.t + SHIELD_MS;
    else if (got.kind === "slow") s.slowUntil = s.t + SLOW_MS;
    else {
      p.stats.stars += 1;
      p.score += PTS_STAR;
      p.roundPts += PTS_STAR;
    }
    emit(s, { k: "pick", s: p.seat, kind: got.kind, x: got.x, z: got.z });
  }
  if (s.t >= s.nextItemAt) {
    s.nextItemAt = s.t + ITEM_EVERY_MS;
    if (s.items.length < ITEM_MAX) spawnItem(s);
  }
}

function spawnItem(s: MatchState) {
  const kinds: ItemKind[] = s.options.mode === "solo" ? ["shield", "slow"] : ["shield", "slow", "star", "star"];
  const kind = kinds[Math.floor(rnd(s) * kinds.length)];
  const half = s.width / 2 - 0.6;
  for (let tries = 0; tries < 12; tries++) {
    const x = (rnd(s) * 2 - 1) * half;
    const z = ZONE_MIN_Z + 0.6 + rnd(s) * (ZONE_MAX_Z - ZONE_MIN_Z - 1.2);
    if (s.players.some((p) => p.alive && Math.hypot(p.x - x, p.z - z) < 1.3)) continue;
    s.items.push({ id: ++s.itemSeq, kind, x, z, until: s.t + ITEM_LIFE_MS });
    emit(s, { k: "spawn", kind, x, z });
    return;
  }
}

/* ── 라운드 끝 ─────────────────────────────────────────────────────── */

function checkRoundEnd(s: MatchState) {
  const el = s.t - s.fightStart;
  const alive = s.players.filter((p) => p.alive);
  if (s.options.mode === "solo") {
    if (alive.length > 0) return;
    const p = s.players[0];
    s.history.push({ round: s.round, winner: -1, draw: false, pts: [0], order: [0], ms: Math.round(p.stats.bestSurviveMs) });
    s.phase = "roundEnd";
    s.phaseStart = s.t;
    s.phaseEnd = s.t + 2200;
    s.items = [];
    emit(s, { k: "end", winner: -1, draw: false });
    return;
  }
  if (alive.length >= 2 && el < FIGHT_MAX_MS) return;
  const pts = s.players.map(() => 0);
  let winner = -1;
  let draw = false;
  const n = s.seatCount;
  if (alive.length === 1) {
    winner = alive[0].seat;
    alive[0].stats.roundWins += 1;
    pts[winner] += placePoints(1, n);
  } else if (alive.length >= 2) {
    draw = true;
    for (const p of alive) pts[p.seat] += PTS_DRAW;
  }
  // 생존 순위: 남은 사람 1등, 그다음 늦게 쓰러진 순 (같은 순간이면 같은 등수)
  const fallen = s.players.filter((p) => !p.alive).sort((a, b) => b.outAt - a.outAt);
  let rank = alive.length === 1 ? 2 : alive.length >= 2 ? alive.length + 1 : 1;
  let k = 0;
  while (k < fallen.length) {
    const at = fallen[k].outAt;
    const group = fallen.filter((p) => Math.abs(p.outAt - at) < STEP_MS * 0.5);
    for (const p of group) {
      if (alive.length === 0 && rank === 1) {
        draw = true;
        pts[p.seat] += PTS_DRAW;
      } else pts[p.seat] += placePoints(rank, n);
      if (rank <= 3) p.stats.podiums += 1;
    }
    rank += group.length;
    k += group.length;
  }
  for (const p of alive) {
    p.stats.podiums += 1;
    p.stats.surviveMs += el;
    p.stats.bestSurviveMs = Math.max(p.stats.bestSurviveMs, el);
  }
  for (const p of s.players) {
    p.score += pts[p.seat];
    p.roundPts += pts[p.seat];
  }
  s.history.push({
    round: s.round,
    winner,
    draw,
    pts: s.players.map((p) => p.roundPts),
    order: s.players.filter((p) => p.place > 0).sort((a, b) => a.place - b.place).map((p) => p.seat),
    ms: Math.round(el),
  });
  s.phase = "roundEnd";
  s.phaseStart = s.t;
  s.phaseEnd = s.t + ROUND_END_MS;
  s.items = [];
  emit(s, { k: "end", winner, draw });
}

/** 최종 순위: 점수 → 라운드 1등 → 버틴 시간. 그래도 같으면 같은 등수. */
export function rankKey(p: PlayerState): number[] {
  return [p.score, p.stats.roundWins, Math.round(p.stats.surviveMs / 100)];
}

export function computeRanks(s: MatchState): number[] {
  const cmp = (a: PlayerState, b: PlayerState) => {
    const ka = rankKey(a);
    const kb = rankKey(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return kb[i] - ka[i];
    return 0;
  };
  const sorted = [...s.players].sort(cmp);
  const ranks = s.players.map(() => 0);
  sorted.forEach((p, i) => {
    ranks[p.seat] = i > 0 && cmp(sorted[i - 1], p) === 0 ? ranks[sorted[i - 1].seat] : i + 1;
  });
  return ranks;
}

function finishMatch(s: MatchState) {
  s.phase = "gameOver";
  s.phaseStart = s.t;
  s.phaseEnd = s.t;
  s.ranks = s.options.mode === "solo" ? [1] : computeRanks(s);
  emit(s, { k: "over" });
}

/** 혼자 기록 도전 기록 (ms) */
export function soloTimeMs(s: MatchState): number {
  const p = s.players[0];
  if (!p) return 0;
  return p.alive && s.phase === "fight" ? s.t - s.fightStart : p.stats.bestSurviveMs;
}
