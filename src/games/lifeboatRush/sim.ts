import { boatPoint, collideWalls, deckFor, inDance, podAt, type DeckGeo } from "./deck";
import {
  ACCEL,
  BODY_R,
  CALL_MAX,
  CALL_MIN,
  CALL_READ_MS,
  CORRECTION_AT_MS,
  COUNTDOWN_MS,
  DRAG,
  FIRST_WANDER_BARS,
  HORN_GAP_MS,
  INCIDENT_CHANCE,
  INCIDENT_FROM_ROUND,
  JUDGE_MS,
  LEAK_REVEAL_FRAC,
  LIVES,
  LIVES_MAX_ROUNDS,
  LOCK_MS,
  MAX_VOID_STREAK,
  PUSH_CD_MS,
  PUSH_CONE,
  PUSH_RANGE,
  PUSH_RECOIL,
  PUSH_SPEED,
  PUSH_STAGGER_MS,
  RESTITUTION,
  SCORE_ROUNDS,
  STAGGER_DRAG,
  STEP_MS,
  SURVIVE_MAX,
  SURVIVE_MIN,
  VOID_JUDGE_MS,
  WANDER_BARS,
  WANDER_BAR_MS,
  WAVE_ACCEL,
  WAVE_MS,
  WAVE_WARN_MS,
  sanitizeOptions,
  type GameOptions,
  type IncidentKind,
  DOOR_GRACE_MS,
  DOWN_GUARD_MS,
  DOWN_MS,
  HEAL_MS,
  HP_MAX,
  HURT_SPEED,
  PUNCH_CD_MS,
  PUNCH_CONE,
  PUNCH_RANGE,
  PUNCH_SPEED,
  PUNCH_STAGGER_MS,
} from "./data";

/**
 * 딱 맞춰 타! 시뮬레이션 — 방장 기기만 돌린다(손님은 스냅샷을 그린다).
 *
 * `MatchState`는 그대로 JSON 스냅샷이 되도록 순수 데이터만 담는다. 방장이 나가면 손님 하나가
 * 마지막 스냅샷으로 `createHost`를 다시 불러 판을 이어간다(방장 승계).
 * 난수는 상태 안의 `rng`(mulberry32)만 쓴다 — 같은 입력이면 같은 결과(테스트 재현용).
 *
 * 한 라운드 (룰북 §3):
 *   🎵 wander(산책, 문 닫힘, 댄스 원 흥 점수) → 📢 call(숫자 발표, 움직여도 됨, 밀치기 가능)
 *   → 🏃 run(열린 보트 문이 열림, 딱 N명이면 1.2초 뒤 잠김) → ⚖️ judge(정원이 맞는 보트 안만 생존)
 * 한 스텝(1/60초) 순서: 봇 생각 → 밀치기·공격·붕대 → 몸 이동(벽·문) → 몸끼리 부딪힘 → 보트 인원·잠금 → 단계 진행.
 */

export type Phase = "countdown" | "wander" | "call" | "run" | "judge" | "gameOver";
export type MoveKind = "none" | "stagger" | "down";

export interface PlayerStats {
  /** 참가한 라운드 */
  rounds: number;
  /** 살아남은 라운드 */
  survived: number;
  /** 정원을 못 맞춘 라운드 (무효 제외) */
  fails: number;
  /** 결승(둘만 남음)에 오름 */
  finals: number;
  /** 내가 탄 보트가 잠김 */
  locks: number;
  /** 내가 마지막으로 타서 잠김 ("막차") */
  lastIn: number;
  /** 판정 1.5초 전 안에 타서 살아남음 */
  clutch: number;
  pushes: number;
  /** 밀치기로 맞힌 사람 */
  pushHits: number;
  /** 밀어서 보트 밖으로 내보낸 사람 */
  kickOuts: number;
  /** 밀쳐진 횟수 */
  shoved: number;
  /** 👊 공격 / 맞힘 / 눕힘 / 내가 넘어짐 / 🩹 붕대 */
  punches: number;
  punchHits: number;
  downs: number;
  knocked: number;
  heals: number;
  /** 흥 ⭐ (산책 중 댄스 원에 있던 ms) */
  danceMs: number;
  /** 🕳️ 구멍 난 보트에 타 있다가 들킴 */
  leaks: number;
  /** 🐦 유령 갈매기 예측 / 적중 */
  bets: number;
  betWins: number;
}

const zeroStats = (): PlayerStats => ({
  rounds: 0,
  survived: 0,
  fails: 0,
  finals: 0,
  locks: 0,
  lastIn: 0,
  clutch: 0,
  pushes: 0,
  pushHits: 0,
  kickOuts: 0,
  shoved: 0,
  punches: 0,
  punchHits: 0,
  downs: 0,
  knocked: 0,
  heals: 0,
  danceMs: 0,
  leaks: 0,
  bets: 0,
  betWins: 0,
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
  vx: number;
  vz: number;
  face: number;
  move: MoveKind;
  moveUntil: number;
  pushCdAt: number;
  punchCdAt: number;
  /** 체력 0~HP_MAX (라운드마다 가득) */
  hp: number;
  /** 🤕 부상 — 느리고 주먹을 못 쓴다 */
  hurt: boolean;
  /** 이 시각까지 맞지 않는다 (넘어졌다 일어난 직후) */
  guardUntil: number;
  /** 🩹 붕대를 감기 시작한 시각 (-1 = 아님) */
  healAt: number;
  /** 아직 게임에 남아 있나 (서바이벌·목숨: 탈락하면 false → 🐦 유령 갈매기) */
  alive: boolean;
  lives: number;
  /** 탈락한 라운드 (0 = 탈락 안 함) */
  outRound: number;
  /** 지금 들어가 있는 보트 (-1 = 갑판) */
  pod: number;
  podSince: number;
  /** 🎩 모자 규칙 모자 (-1 = 없음) */
  hat: number;
  /** 이번 라운드 결과 (판정 뒤 화면용): 1 생존 · 0 실패 · -1 아직/무효 */
  lastResult: number;
  /** 밀치기 기록 (보트에서 밀려 나감 판정) */
  shovedBy: number;
  shovedAt: number;
  shovedPod: number;
  /** 🐦 유령 갈매기 예측 (보트 번호, -1 없음) · 예측한 라운드 · 갈매기 점수 */
  bet: number;
  betRound: number;
  gull: number;
  stats: PlayerStats;
}

export type BoatPhase = "closed" | "open" | "locked" | "leaky" | "saved" | "sunk";

export interface BoatState {
  state: BoatPhase;
  /** 안에 있는 사람 수 */
  occ: number;
  /** 딱 N명이 된 시각 (-1 = 아님) — 잠금 게이지 */
  lockStart: number;
  lockedAt: number;
}

export interface Call {
  /** 지금 숫자 (정정 방송 뒤엔 바뀐 숫자) */
  n: number;
  /** 처음 부른 숫자 */
  n0: number;
  /** 열린 보트 번호 */
  open: number[];
  /** ➗ 계산식 (예: "7 − 4") */
  expr: string;
  incident: IncidentKind | null;
  /** 🕳️ 구멍 난 보트 (-1 = 없음) — 거품으로 모두에게 보인다 (숨김 정보 아님) */
  leaky: number;
  /** 🔁 정정 방송: 바뀔 숫자와 시각 (0 = 없음) */
  n1: number;
  correctionAt: number;
  corrected: boolean;
  /** 🌊 큰 파도: 시작 시각 (0 = 없음)·방향 */
  waveAt: number;
  waveDir: number;
  waveWarned: boolean;
  waveDone: boolean;
  /** 🎩 모자 규칙 */
  hats: boolean;
  /** 📯 뱃고동: 다음에 울릴 번호·시각 */
  hornNext: number;
  hornAt: number;
}

export type GameEvent = { id: number; at: number } & (
  | { k: "go" }
  | { k: "wander"; round: number; final: boolean }
  | { k: "call"; n: number; open: number[]; incident: IncidentKind | null }
  | { k: "horn"; i: number; of: number }
  | { k: "doors"; open: number[] }
  | { k: "enter"; s: number; b: number }
  | { k: "leave"; s: number; b: number }
  | { k: "lock"; b: number; seats: number[]; last: number }
  | { k: "unlock"; b: number }
  | { k: "leak"; b: number }
  | { k: "correction"; from: number; n: number }
  | { k: "waveWarn"; dir: number }
  | { k: "wave"; dir: number }
  | { k: "push"; s: number; hit: number }
  | { k: "shove"; a: number; b: number; x: number; z: number }
  | { k: "punch"; s: number; hit: number }
  | { k: "hit"; a: number; b: number; x: number; z: number; hp: number }
  | { k: "down"; a: number; b: number }
  | { k: "heal"; s: number }
  | { k: "kick"; a: number; b: number; boat: number }
  | { k: "bump"; a: number; b: number; x: number; z: number; p: number }
  | { k: "judge"; saved: number[]; failed: number[]; out: number[]; void: boolean; boats: number[] }
  | { k: "bet"; s: number; b: number }
  | { k: "betWin"; s: number; b: number }
  | { k: "over" }
);

export interface MatchState {
  v: 1;
  seed: number;
  rng: number;
  t: number;
  seatCount: number;
  options: GameOptions;
  phase: Phase;
  phaseStart: number;
  phaseEnd: number;
  round: number;
  /** 문이 열린 시각 (질주 시작) */
  runStart: number;
  call: Call | null;
  boats: BoatState[];
  players: PlayerState[];
  /** 전원 실패로 무효가 이어진 횟수 */
  voidStreak: number;
  /** 지난 라운드에 부른 숫자 (같은 숫자 연속을 피한다) */
  lastN: number;
  /** 이번 라운드 처음 잠긴 보트가 생겼나 (연출용) */
  firstLockDone: boolean;
  events: GameEvent[];
  eventSeq: number;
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

function shuffle<T>(s: { rng: number }, arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd(s) * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/* ── 조회 ───────────────────────────────────────────────────────────── */

export function geoOf(s: MatchState): DeckGeo {
  return deckFor(s.seatCount);
}

/** 이번 라운드에 몸으로 뛰는 사람인가 (탈락한 🐦 유령은 아님) */
export function inGame(s: MatchState, p: PlayerState): boolean {
  return s.options.mode === "score" || p.alive;
}

export function participants(s: MatchState): PlayerState[] {
  return s.players.filter((p) => inGame(s, p));
}

export function aliveCount(s: MatchState): number {
  return s.players.filter((p) => inGame(s, p)).length;
}

/** 이 보트 문이 닫혀 있나 (벽 판정) */
export function doorClosed(s: MatchState, b: number): boolean {
  const st = s.boats[b]?.state;
  return st !== "open" && st !== "leaky";
}

/** 보트 안 사람들 */
export function boatSeats(s: MatchState, b: number): number[] {
  return s.players.filter((p) => inGame(s, p) && p.pod === b).map((p) => p.seat);
}

/** 이 보트가 지금 "정원이 맞는" 상태인가 (숫자 + 🎩 같은 모자) */
export function boatFits(s: MatchState, b: number): boolean {
  const c = s.call;
  const bs = s.boats[b];
  if (!c || !bs || !c.open.includes(b)) return false;
  if (bs.state !== "open" && bs.state !== "locked") return false;
  const seats = boatSeats(s, b);
  if (seats.length !== c.n) return false;
  if (c.hats) {
    const h = s.players[seats[0]]?.hat;
    if (seats.some((q) => s.players[q].hat !== h)) return false;
  }
  return true;
}

/** 잠금 게이지 0~1 */
export function lockFrac(s: MatchState, b: number): number {
  const bs = s.boats[b];
  if (!bs) return 0;
  if (bs.state === "locked" || bs.state === "saved") return 1;
  if (bs.lockStart < 0) return 0;
  return Math.max(0, Math.min(1, (s.t - bs.lockStart) / LOCK_MS));
}

/** 질주 남은 시간 */
export function runLeft(s: MatchState): number {
  return s.phase === "run" ? Math.max(0, s.phaseEnd - s.t) : 0;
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
    vx: 0,
    vz: 0,
    face: 0,
    move: "none",
    moveUntil: 0,
    pushCdAt: 0,
    punchCdAt: 0,
    hp: HP_MAX,
    hurt: false,
    guardUntil: 0,
    healAt: -1,
    alive: true,
    lives: LIVES,
    outRound: 0,
    pod: -1,
    podSince: 0,
    hat: -1,
    lastResult: -1,
    shovedBy: -1,
    shovedAt: -1e9,
    shovedPod: -1,
    bet: -1,
    betRound: 0,
    gull: 0,
    stats: zeroStats(),
  };
}

export function createMatch(seed: number, seats: SeatSpec[], options: Partial<GameOptions> = {}): MatchState {
  const seatCount = seats.length;
  const opts = sanitizeOptions(options);
  const geo = deckFor(seatCount);
  const s: MatchState = {
    v: 1,
    seed,
    rng: seed | 0,
    t: 0,
    seatCount,
    options: opts,
    phase: "countdown",
    phaseStart: 0,
    phaseEnd: COUNTDOWN_MS,
    round: 0,
    runStart: 0,
    call: null,
    boats: geo.boats.map(() => ({ state: "closed", occ: 0, lockStart: -1, lockedAt: 0 })),
    players: seats.map((spec, i) => newPlayer(i, spec)),
    voidStreak: 0,
    lastN: 0,
    firstLockDone: false,
    events: [],
    eventSeq: 0,
    ranks: null,
  };
  spreadOnDeck(s);
  return s;
}

/** 남은 사람을 댄스 원 둘레에 고르게 (순서·회전 무작위 — 어느 자리도 보트까지 거리가 같다) */
function spreadOnDeck(s: MatchState) {
  const geo = geoOf(s);
  const ps = shuffle(s, participants(s));
  const rot = rnd(s) * Math.PI * 2;
  const r = Math.min(geo.radius * 0.42, 3.4);
  ps.forEach((p, k) => {
    const a = rot + (k / Math.max(1, ps.length)) * Math.PI * 2;
    Object.assign(p, { x: Math.cos(a) * r, z: Math.sin(a) * r, vx: 0, vz: 0, move: "none", moveUntil: 0, pod: -1, podSince: s.t, hat: -1, hp: HP_MAX, hurt: false, guardUntil: 0, healAt: -1 } satisfies Partial<PlayerState>);
    // 몸이 겹치지 않게 (사람이 많으면 바깥 고리로 한 칸)
    if (ps.length > 9 && k % 2 === 1) {
      p.x *= 1.35;
      p.z *= 1.35;
    }
    p.face = a + Math.PI / 2;
  });
}

/* ── 입력 ───────────────────────────────────────────────────────────── */

export interface PlayerInput {
  /** 이동 방향 (화면 기준 x→오른쪽, z→아래), 길이 ≤ 1 */
  mx: number;
  mz: number;
  /** 🤚 누른 횟수 카운터 — 늘어나면 한 번 누른 것 */
  push: number;
  /** 🐦 유령 갈매기 예측 (보트 번호, -1 없음) */
  bet: number;
  /** 👊 · 🩹 누른 횟수 카운터 (밀치기와 같은 방식) */
  punch?: number;
  heal?: number;
  /** 1인칭: 바라보는 방향 (시뮬 방향각). null = 움직이는 쪽을 본다 */
  aim?: number | null;
}

export interface BotMemory {
  nextThinkAt: number;
  /** 노리는 보트 (-1 = 없음) */
  target: number;
  /** 호출을 알아챈 시각 (반응 지연) */
  reactAt: number;
  wander: { x: number; z: number; until: number } | null;
  /** 이번 라운드에 예측했나 (유령) */
  betRound: number;
}

export interface HostRuntime {
  state: MatchState;
  inputs: PlayerInput[];
  seenPush: number[];
  pushReq: number[];
  seenPunch: number[];
  punchReq: number[];
  seenHeal: number[];
  healReq: number[];
  acc: number;
  bots: BotMemory[];
  /** 봇 생각 함수 (bot.ts가 꽂는다 — 순환 import 방지) */
  think: ((rt: HostRuntime, seat: number) => void) | null;
  /** 봇 손떨림용 난수 (경기 rng와 따로) */
  botRng: { rng: number };
}

const idleInput = (): PlayerInput => ({ mx: 0, mz: 0, push: 0, bet: -1, punch: 0, heal: 0, aim: null });

export function createHost(state: MatchState, think: HostRuntime["think"] = null): HostRuntime {
  const n = state.seatCount;
  return {
    state,
    inputs: Array.from({ length: n }, idleInput),
    seenPush: Array(n).fill(0),
    pushReq: Array(n).fill(-1),
    seenPunch: Array(n).fill(0),
    punchReq: Array(n).fill(-1),
    seenHeal: Array(n).fill(0),
    healReq: Array(n).fill(-1),
    acc: 0,
    bots: Array.from({ length: n }, () => ({ nextThinkAt: 0, target: -1, reactAt: 0, wander: null, betRound: 0 })),
    think,
    botRng: { rng: (state.seed ^ 0x5bd1e995) | 0 },
  };
}

/** 사람 입력 (방장 기기 자신 또는 손님이 보낸 `in`) */
export function applyInput(rt: HostRuntime, seat: number, inp: Partial<PlayerInput> | null | undefined) {
  if (!inp || !Number.isInteger(seat) || seat < 0 || seat >= rt.state.seatCount) return;
  const p = rt.state.players[seat];
  if (p.bot) return;
  setInput(rt, seat, inp);
}

/** 봇·사람 공용: 입력 저장 + 새로 누른 밀치기 기억 + 유령 예측 */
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
  const k = Number(inp.push) || 0;
  if (k > rt.seenPush[seat]) {
    rt.seenPush[seat] = k;
    rt.pushReq[seat] = rt.state.t;
  }
  cur.push = k;
  const kp = Number(inp.punch) || 0;
  if (kp > rt.seenPunch[seat]) {
    rt.seenPunch[seat] = kp;
    rt.punchReq[seat] = rt.state.t;
  }
  const kh = Number(inp.heal) || 0;
  if (kh > rt.seenHeal[seat]) {
    rt.seenHeal[seat] = kh;
    rt.healReq[seat] = rt.state.t;
  }
  cur.aim = typeof inp.aim === "number" && Number.isFinite(inp.aim) ? inp.aim : null;
  const b = Number(inp.bet);
  if (Number.isInteger(b) && b !== cur.bet) {
    cur.bet = b;
    placeBet(rt.state, seat, b);
  }
}

/** 봇용: 밀치기 한 번 누르기 */
export function pressPush(rt: HostRuntime, seat: number) {
  rt.pushReq[seat] = rt.state.t;
}

/** 봇용: 👊 · 🩹 한 번 누르기 */
export function pressPunch(rt: HostRuntime, seat: number) {
  rt.punchReq[seat] = rt.state.t;
}
export function pressHeal(rt: HostRuntime, seat: number) {
  rt.healReq[seat] = rt.state.t;
}

/** 🐦 유령 갈매기 예측: 호출~문 열린 뒤 3초 안, 열린 보트에만 */
export function canBet(s: MatchState, seat: number): boolean {
  const p = s.players[seat];
  if (!p || inGame(s, p) || !s.call) return false;
  if (s.phase === "call") return true;
  return s.phase === "run" && s.t < s.runStart + 3000;
}

export function placeBet(s: MatchState, seat: number, b: number) {
  const p = s.players[seat];
  if (!p || !canBet(s, seat) || !s.call?.open.includes(b)) return;
  if (p.betRound !== s.round) p.stats.bets += 1;
  p.bet = b;
  p.betRound = s.round;
  emit(s, { k: "bet", s: seat, b });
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
    rt.seenPush[seat] = 0;
    rt.seenPunch[seat] = 0;
    rt.seenHeal[seat] = 0;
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
  switch (s.phase) {
    case "countdown":
      if (s.t >= s.phaseEnd) {
        emit(s, { k: "go" });
        startWander(s);
      }
      break;
    case "wander":
    case "call":
    case "run":
      if (rt.think) for (const p of s.players) if (p.bot) rt.think(rt, p.seat);
      for (const p of participants(s)) {
        control(rt, p);
        controlFight(rt, p);
        moveBody(rt, p, dt);
      }
      collideBodies(s);
      trackPods(s);
      if (s.phase === "wander") {
        for (const p of participants(s)) if (inDance(p.x, p.z)) p.stats.danceMs += STEP_MS;
        if (s.t >= s.phaseEnd) startCall(s);
      } else if (s.phase === "call") {
        horns(s);
        if (s.t >= s.phaseEnd) openDoors(s);
      } else {
        runIncidents(s);
        updateBoats(s);
        // 시계가 0이 된 뒤 DOOR_GRACE_MS 동안 문이 닫히는 중 — 손님 입력이 네트워크를 건너오는 시간
        if (s.t >= s.phaseEnd + DOOR_GRACE_MS || allSettled(s)) judge(s);
      }
      break;
    case "judge":
    case "gameOver":
      for (const p of participants(s)) {
        p.vx *= 0.88;
        p.vz *= 0.88;
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        collideWalls(geoOf(s), p, s.boats.map((_, i) => doorClosed(s, i)), p.x, p.z);
      }
      if (s.phase === "judge" && s.t >= s.phaseEnd) afterJudge(s);
      break;
  }
  // 오래된 이벤트 정리 (스냅샷엔 최근 것만)
  if (s.events.length > 0 && s.events[0].at < s.t - 3500) s.events = s.events.filter((e) => e.at >= s.t - 3500);
}

/* ── 라운드 ─────────────────────────────────────────────────────────── */

function startWander(s: MatchState) {
  s.round += 1;
  s.phase = "wander";
  s.phaseStart = s.t;
  const bars: readonly number[] = s.round === 1 ? FIRST_WANDER_BARS : WANDER_BARS;
  s.phaseEnd = s.t + bars[Math.min(bars.length - 1, Math.floor(rnd(s) * bars.length))] * WANDER_BAR_MS;
  s.call = null;
  s.firstLockDone = false;
  for (const b of s.boats) Object.assign(b, { state: "closed", occ: 0, lockStart: -1, lockedAt: 0 } satisfies BoatState);
  for (const p of s.players) {
    p.lastResult = -1;
    p.bet = -1;
  }
  spreadOnDeck(s);
  const final = s.options.mode !== "score" && aliveCount(s) === 2;
  if (final) for (const p of participants(s)) p.stats.finals += 1;
  for (const p of participants(s)) p.stats.rounds += 1;
  emit(s, { k: "wander", round: s.round, final });
}

/** 라운드마다 노리는 탈락 비율 */
export const ELIM_AIM = 0.2;

export interface CallPick {
  n: number;
  open: number;
}

/**
 * 부를 숫자와 열 보트 수 (룰북 §5):
 *   N ∈ {2..5} (남은 사람 − 1 이하), 열린 보트 = ⌊남은 사람 × 생존목표 / N⌋ (1 ≤ · ≤ 보트−1),
 *   열린 보트 × N < 남은 사람 (매 라운드 최소 한 명은 못 탄다), 탈락 비율 10~50%.
 *   둘이 남으면 "1명!" + 보트 1척 결승.
 */
export function pickCall(s: { rng: number }, alive: number, boats: number, lastN = 0): CallPick {
  if (alive <= 2) return { n: 1, open: 1 };
  const target = SURVIVE_MIN + rnd(s) * (SURVIVE_MAX - SURVIVE_MIN);
  const cands: CallPick[] = [];
  const loose: CallPick[] = [];
  for (let n = CALL_MIN; n <= Math.min(CALL_MAX, alive - 1); n++) {
    const open = Math.max(1, Math.min(boats - 1, Math.floor((alive * target) / n)));
    const surv = open * n;
    if (surv >= alive || surv < 1) continue;
    loose.push({ n, open });
    const elim = 1 - surv / alive;
    if (elim >= 0.1 && elim <= 0.5) cands.push({ n, open });
  }
  let pool = cands.length ? cands : loose;
  if (pool.length === 0) return { n: 2, open: Math.max(1, Math.floor((alive - 1) / 2)) };
  if (pool.length > 1 && lastN) pool = pool.filter((c) => c.n !== lastN).length ? pool.filter((c) => c.n !== lastN) : pool;
  // 탈락 비율이 목표(약 20%)에 가까울수록 자주 고른다 — 한 번에 절반이 떨어지는 라운드는 드물게
  const w = pool.map((c) => Math.exp(-(((1 - (c.open * c.n) / alive - ELIM_AIM) / 0.13) ** 2)) + 0.02);
  let r = rnd(s) * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) {
    r -= w[i];
    if (r <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

function mathExpr(s: MatchState, n: number): string {
  if (n >= 3 && rnd(s) < 0.45) {
    const a = 1 + Math.floor(rnd(s) * (n - 1));
    return `${a} + ${n - a}`;
  }
  const k = 1 + Math.floor(rnd(s) * 4);
  return `${n + k} − ${k}`;
}

function startCall(s: MatchState) {
  const geo = geoOf(s);
  const ps = participants(s);
  const A = ps.length;
  const B = geo.boats.length;
  const pick = pickCall(s, A, B, s.lastN);
  const { n } = pick;
  let { open } = pick;
  // 돌발 사건
  let incident: IncidentKind | null = null;
  let n1 = 0;
  let hats = false;
  if (s.options.incidents && s.round >= INCIDENT_FROM_ROUND && A >= 4 && rnd(s) < INCIDENT_CHANCE) {
    const kinds: IncidentKind[] = ["wave"];
    const alt = [n - 1, n + 1].filter((m) => m >= CALL_MIN && m <= CALL_MAX && m < A && open * m < A);
    if (alt.length) kinds.push("correction");
    if (open + 1 <= B - 1) kinds.push("leaky");
    if (A >= 6) kinds.push("hats");
    incident = kinds[Math.floor(rnd(s) * kinds.length)];
    if (incident === "correction") n1 = alt[Math.floor(rnd(s) * alt.length)];
    if (incident === "hats") {
      hats = true;
      const order = shuffle(s, ps.map((p) => p.seat));
      order.forEach((seat, k) => (s.players[seat].hat = k % 2));
      // 같은 모자끼리 N명을 몇 팀 만들 수 있나 — 열린 보트를 그 이하로
      const g = [0, 1].map((h) => ps.filter((p) => p.hat === h).length);
      const teams = Math.floor(g[0] / n) + Math.floor(g[1] / n);
      if (teams < 1) {
        hats = false;
        incident = "wave";
        for (const p of ps) p.hat = -1;
      } else open = Math.min(open, teams);
    }
  }
  const leakyExtra = incident === "leaky" ? 1 : 0;
  const order = shuffle(s, geo.boats.map((b) => b.i));
  const openList = order.slice(0, open + leakyExtra).sort((a, b) => a - b);
  const leaky = leakyExtra ? openList[Math.floor(rnd(s) * openList.length)] : -1;
  s.lastN = n;
  const style = s.options.callStyle;
  const read = style === "horn" ? n * HORN_GAP_MS + CALL_READ_MS : style === "math" ? CALL_READ_MS + 700 : CALL_READ_MS;
  s.call = {
    n,
    n0: n,
    open: openList,
    expr: mathExpr(s, n),
    incident,
    leaky,
    n1,
    correctionAt: 0,
    corrected: false,
    waveAt: 0,
    waveDir: rnd(s) * Math.PI * 2,
    waveWarned: false,
    waveDone: false,
    hats,
    hornNext: 0,
    hornAt: s.t,
  };
  s.phase = "call";
  s.phaseStart = s.t;
  s.phaseEnd = s.t + read;
  emit(s, { k: "call", n, open: openList, incident });
}

/** 📯 뱃고동: 숫자·계산식은 한 번 길게, 뱃고동 세기는 N번 */
function horns(s: MatchState) {
  const c = s.call;
  if (!c) return;
  const of = s.options.callStyle === "horn" ? c.n0 : 1;
  if (c.hornNext >= of || s.t < c.hornAt) return;
  emit(s, { k: "horn", i: c.hornNext, of });
  c.hornNext += 1;
  c.hornAt = s.t + HORN_GAP_MS;
}

function openDoors(s: MatchState) {
  const c = s.call;
  if (!c) return;
  const geo = geoOf(s);
  for (const b of c.open) s.boats[b].state = "open";
  s.phase = "run";
  s.phaseStart = s.t;
  s.runStart = s.t;
  s.phaseEnd = s.t + geo.runMs;
  if (c.incident === "correction") c.correctionAt = s.t + CORRECTION_AT_MS;
  if (c.incident === "wave") c.waveAt = s.t + 1800 + rnd(s) * 2800;
  emit(s, { k: "doors", open: c.open });
}

function runIncidents(s: MatchState) {
  const c = s.call;
  if (!c) return;
  if (c.correctionAt > 0 && !c.corrected && s.t >= c.correctionAt) {
    c.corrected = true;
    const from = c.n;
    c.n = c.n1;
    for (const b of c.open) {
      const bs = s.boats[b];
      if (bs.state === "locked") {
        bs.state = "open";
        emit(s, { k: "unlock", b });
      }
      bs.lockStart = -1;
    }
    emit(s, { k: "correction", from, n: c.n });
  }
  if (c.waveAt > 0 && !c.waveWarned && s.t >= c.waveAt - WAVE_WARN_MS) {
    c.waveWarned = true;
    emit(s, { k: "waveWarn", dir: c.waveDir });
  }
  if (c.waveAt > 0 && !c.waveDone && s.t >= c.waveAt) {
    c.waveDone = true;
    emit(s, { k: "wave", dir: c.waveDir });
  }
}

/** 🌊 지금 파도가 미는 중인가 */
export function waveActive(s: MatchState): boolean {
  const c = s.call;
  return !!c && c.waveAt > 0 && s.phase === "run" && s.t >= c.waveAt && s.t < c.waveAt + WAVE_MS;
}

/** 보트 들고남 기록 + 🤚 밀려 나감 판정 */
function trackPods(s: MatchState) {
  const geo = geoOf(s);
  for (const p of participants(s)) {
    const pod = podAt(geo, p.x, p.z);
    if (pod === p.pod) continue;
    const prev = p.pod;
    p.pod = pod;
    p.podSince = s.t;
    if (prev >= 0) {
      emit(s, { k: "leave", s: p.seat, b: prev });
      if (p.shovedPod === prev && s.t - p.shovedAt < 900 && p.shovedBy >= 0) {
        s.players[p.shovedBy].stats.kickOuts += 1;
        emit(s, { k: "kick", a: p.shovedBy, b: p.seat, boat: prev });
        p.shovedPod = -1;
      }
    }
    if (pod >= 0) emit(s, { k: "enter", s: p.seat, b: pod });
  }
}

/** 보트 인원 세기 + 🔒 잠금 게이지 + 🕳️ 구멍 들킴 */
function updateBoats(s: MatchState) {
  const c = s.call;
  if (!c) return;
  for (let b = 0; b < s.boats.length; b++) s.boats[b].occ = 0;
  for (const p of participants(s)) if (p.pod >= 0) s.boats[p.pod].occ += 1;
  for (const b of c.open) {
    const bs = s.boats[b];
    if (bs.state !== "open") continue;
    // 정정 방송 직전 0.3초는 잠그지 않는다 (바뀌기 직전에 잠겼다 풀리는 깜빡임 방지)
    const fits = boatFits(s, b) && !(c.correctionAt > 0 && !c.corrected && c.correctionAt - s.t < 300);
    if (!fits) {
      bs.lockStart = -1;
      continue;
    }
    if (bs.lockStart < 0) bs.lockStart = s.t;
    const frac = (s.t - bs.lockStart) / LOCK_MS;
    if (b === c.leaky && frac >= LEAK_REVEAL_FRAC) {
      bs.state = "leaky";
      bs.lockStart = -1;
      for (const q of boatSeats(s, b)) s.players[q].stats.leaks += 1;
      emit(s, { k: "leak", b });
      continue;
    }
    if (frac >= 1 && b !== c.leaky) {
      bs.state = "locked";
      bs.lockedAt = s.t;
      const seats = boatSeats(s, b);
      let last = seats[0];
      for (const q of seats) {
        s.players[q].stats.locks += 1;
        if (s.players[q].podSince > s.players[last].podSince) last = q;
      }
      if (seats.length > 1) s.players[last].stats.lastIn += 1;
      s.firstLockDone = true;
      emit(s, { k: "lock", b, seats, last });
    }
  }
}

/** 열린 보트가 모두 잠겼거나 구멍이 들켰으면 일찍 판정 (정정 방송이 남았으면 기다린다) */
function allSettled(s: MatchState): boolean {
  const c = s.call;
  if (!c) return false;
  if (c.correctionAt > 0 && !c.corrected) return false;
  if (c.waveAt > 0 && !c.waveDone) return false;
  return c.open.every((b) => s.boats[b].state === "locked" || s.boats[b].state === "leaky");
}

/** 이 사람이 지금 판정하면 사는가 */
export function isSafe(s: MatchState, p: PlayerState): boolean {
  if (!inGame(s, p) || p.pod < 0 || !s.call) return false;
  const b = p.pod;
  if (b === s.call.leaky) return false;
  const st = s.boats[b].state;
  if (st === "locked") return true;
  return st === "open" && boatFits(s, b);
}

function judge(s: MatchState) {
  const c = s.call;
  const ps = participants(s);
  const saved = ps.filter((p) => isSafe(s, p)).map((p) => p.seat);
  const failed = ps.filter((p) => !saved.includes(p.seat)).map((p) => p.seat);
  const out: number[] = [];
  const isVoid = s.options.mode !== "score" && saved.length === 0;
  const savedBoats = c ? c.open.filter((b) => saved.some((q) => s.players[q].pod === b)) : [];
  if (isVoid) {
    s.voidStreak += 1;
    for (const p of ps) p.lastResult = -1;
  } else {
    s.voidStreak = 0;
    for (const seat of saved) {
      const p = s.players[seat];
      p.lastResult = 1;
      p.stats.survived += 1;
      if (s.t - p.podSince <= 1500) p.stats.clutch += 1;
    }
    for (const seat of failed) {
      const p = s.players[seat];
      p.lastResult = 0;
      p.stats.fails += 1;
      if (s.options.mode === "survival") {
        p.alive = false;
        p.outRound = s.round;
        out.push(seat);
      } else if (s.options.mode === "lives") {
        p.lives = Math.max(0, p.lives - 1);
        if (p.lives === 0) {
          p.alive = false;
          p.outRound = s.round;
          out.push(seat);
        }
      }
    }
  }
  // 🐦 유령 갈매기 예측 맞히기
  for (const p of s.players) {
    if (p.betRound !== s.round || p.bet < 0) continue;
    if (savedBoats.includes(p.bet)) {
      p.gull += 1;
      p.stats.betWins += 1;
      emit(s, { k: "betWin", s: p.seat, b: p.bet });
    }
  }
  // 보트 연출 상태
  if (c) {
    for (const b of c.open) s.boats[b].state = savedBoats.includes(b) ? "saved" : "sunk";
  }
  s.phase = "judge";
  s.phaseStart = s.t;
  s.phaseEnd = s.t + (isVoid ? VOID_JUDGE_MS : JUDGE_MS);
  emit(s, { k: "judge", saved, failed, out, void: isVoid, boats: savedBoats });
}

function afterJudge(s: MatchState) {
  const mode = s.options.mode;
  const alive = aliveCount(s);
  const over =
    (mode === "survival" && (alive <= 1 || s.voidStreak >= MAX_VOID_STREAK)) ||
    (mode === "lives" && (alive <= 1 || s.round >= LIVES_MAX_ROUNDS || s.voidStreak >= MAX_VOID_STREAK)) ||
    (mode === "score" && s.round >= SCORE_ROUNDS);
  if (over) finishMatch(s);
  else startWander(s);
}

/* ── 몸 ─────────────────────────────────────────────────────────────── */

function turnTo(a: number, b: number, k: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, k);
}

function stagger(s: MatchState, p: PlayerState, ms: number) {
  // 넘어진 사람은 밀려도 누운 채 미끄러진다
  if (p.move !== "down") p.move = "stagger";
  p.healAt = -1;
  p.moveUntil = Math.max(p.moveUntil, s.t + ms);
}

/** 🤚 밀치기 쓸 수 있는 단계인가 */
export function pushPhase(s: MatchState): boolean {
  return s.options.push && (s.phase === "call" || s.phase === "run");
}

/** 👊 공격할 수 있는 단계인가 (밀치기와 같은 때) */
export function fightPhase(s: MatchState): boolean {
  return s.options.fight && (s.phase === "call" || s.phase === "run");
}

/** 앞쪽 부채꼴 안에서 가장 가까운, 건드릴 수 있는 사람 (잠긴 보트 안은 제외) */
function frontTarget(s: MatchState, p: PlayerState, face: number, range: number, cone: number, ok: (o: PlayerState) => boolean = () => true): { o: PlayerState; d: number } | null {
  let best: { o: PlayerState; d: number } | null = null;
  for (const o of participants(s)) {
    if (o === p || !ok(o)) continue;
    if (o.pod >= 0 && s.boats[o.pod].state === "locked") continue;
    const dx = o.x - p.x;
    const dz = o.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d > range || d < 1e-4) continue;
    let da = (Math.atan2(dz, dx) - face) % (Math.PI * 2);
    if (da > Math.PI) da -= Math.PI * 2;
    if (da < -Math.PI) da += Math.PI * 2;
    if (Math.abs(da) > cone) continue;
    if (!best || d < best.d) best = { o, d };
  }
  return best;
}

/** 때리거나 미는 방향: 1인칭 시선 → 움직이는 쪽 → 몸 방향 */
function aimOf(rt: HostRuntime, p: PlayerState): number {
  const inp = rt.inputs[p.seat];
  if (typeof inp.aim === "number") return inp.aim;
  return Math.hypot(inp.mx, inp.mz) > 0.2 ? Math.atan2(inp.mz, inp.mx) : p.face;
}

/**
 * 👊 공격과 🩹 붕대 (룰북 §6-2).
 * 세 대 맞으면 넘어졌다가 🤕 부상으로 일어난다. 부상이면 느리고 주먹을 못 쓰지만 밀치기는 된다.
 * 붕대는 가만히 HEAL_MS 동안 — 움직이거나 맞거나 밀리면 취소된다.
 */
function controlFight(rt: HostRuntime, p: PlayerState) {
  const s = rt.state;
  const inp = rt.inputs[p.seat];
  // 🩹
  const h = rt.healReq[p.seat];
  if (h >= 0) {
    rt.healReq[p.seat] = -1;
    if (fightPhase(s) && p.move === "none" && p.hp < HP_MAX && p.healAt < 0) p.healAt = s.t;
  }
  if (p.healAt >= 0) {
    // 막 누른 순간 손을 떼는 시간 0.15초는 봐준다
    if (p.move !== "none" || (Math.hypot(inp.mx, inp.mz) > 0.2 && s.t - p.healAt > 150)) p.healAt = -1;
    else if (s.t - p.healAt >= HEAL_MS) {
      p.healAt = -1;
      p.hp = HP_MAX;
      p.hurt = false;
      p.stats.heals += 1;
      emit(s, { k: "heal", s: p.seat });
    }
  }
  // 👊
  const q = rt.punchReq[p.seat];
  if (q < 0) return;
  if (s.t - q > 200) {
    rt.punchReq[p.seat] = -1;
    return;
  }
  if (!fightPhase(s) || p.move !== "none" || p.hurt || s.t < p.punchCdAt) return;
  rt.punchReq[p.seat] = -1;
  if (p.pod >= 0 && s.boats[p.pod].state === "locked") return;
  p.healAt = -1;
  p.punchCdAt = s.t + PUNCH_CD_MS;
  p.stats.punches += 1;
  const face = aimOf(rt, p);
  p.face = face;
  const hit = frontTarget(s, p, face, PUNCH_RANGE, PUNCH_CONE, (o) => o.move !== "down" && s.t >= o.guardUntil);
  if (!hit) {
    emit(s, { k: "punch", s: p.seat, hit: -1 });
    return;
  }
  const { o, d } = hit;
  const nx = (o.x - p.x) / d;
  const nz = (o.z - p.z) / d;
  o.vx = nx * PUNCH_SPEED;
  o.vz = nz * PUNCH_SPEED;
  o.hp = Math.max(0, o.hp - 1);
  o.shovedBy = p.seat;
  o.shovedAt = s.t;
  o.shovedPod = o.pod;
  p.stats.punchHits += 1;
  emit(s, { k: "punch", s: p.seat, hit: o.seat });
  emit(s, { k: "hit", a: p.seat, b: o.seat, x: (p.x + o.x) / 2, z: (p.z + o.z) / 2, hp: o.hp });
  if (o.hp > 0) {
    stagger(s, o, PUNCH_STAGGER_MS);
    return;
  }
  // 넘어짐 → 🤕 부상. 체력 2로 일어나 한 대에 또 눕지는 않는다
  o.move = "down";
  o.moveUntil = s.t + DOWN_MS;
  o.guardUntil = s.t + DOWN_MS + DOWN_GUARD_MS;
  o.healAt = -1;
  o.hurt = true;
  o.hp = 2;
  o.stats.knocked += 1;
  p.stats.downs += 1;
  emit(s, { k: "down", a: p.seat, b: o.seat });
}

/** 입력 → 🤚 밀치기 (누른 뒤 0.2초 안에 쓸 수 있으면 쓴다) */
function control(rt: HostRuntime, p: PlayerState) {
  const s = rt.state;
  const q = rt.pushReq[p.seat];
  if (q < 0) return;
  if (s.t - q > 200) {
    rt.pushReq[p.seat] = -1;
    return;
  }
  if (!pushPhase(s) || p.move !== "none" || s.t < p.pushCdAt) return;
  rt.pushReq[p.seat] = -1;
  // 잠긴 보트 안에서는 못 민다
  if (p.pod >= 0 && s.boats[p.pod].state === "locked") return;
  p.healAt = -1;
  p.pushCdAt = s.t + PUSH_CD_MS;
  p.stats.pushes += 1;
  const face = aimOf(rt, p);
  p.face = face;
  const hit = frontTarget(s, p, face, PUSH_RANGE, PUSH_CONE);
  if (!hit) {
    emit(s, { k: "push", s: p.seat, hit: -1 });
    return;
  }
  const { o: best, d: bestD } = hit;
  const nx = (best.x - p.x) / bestD;
  const nz = (best.z - p.z) / bestD;
  best.vx = nx * PUSH_SPEED;
  best.vz = nz * PUSH_SPEED;
  stagger(s, best, PUSH_STAGGER_MS);
  best.shovedBy = p.seat;
  best.shovedAt = s.t;
  best.shovedPod = best.pod;
  best.stats.shoved += 1;
  p.vx -= nx * PUSH_RECOIL;
  p.vz -= nz * PUSH_RECOIL;
  p.stats.pushHits += 1;
  emit(s, { k: "push", s: p.seat, hit: best.seat });
  emit(s, { k: "shove", a: p.seat, b: best.seat, x: (p.x + best.x) / 2, z: (p.z + best.z) / 2 });
}

function moveBody(rt: HostRuntime, p: PlayerState, dt: number) {
  const s = rt.state;
  const geo = geoOf(s);
  const fromX = p.x;
  const fromZ = p.z;
  const inp = rt.inputs[p.seat];
  if (p.move !== "none") {
    p.vx -= p.vx * STAGGER_DRAG * dt;
    p.vz -= p.vz * STAGGER_DRAG * dt;
    if (s.t >= p.moveUntil) p.move = "none";
  } else {
    const acc = ACCEL * (p.hurt ? HURT_SPEED : 1);
    p.vx += (inp.mx * acc - p.vx * DRAG) * dt;
    p.vz += (inp.mz * acc - p.vz * DRAG) * dt;
    if (typeof inp.aim === "number") p.face = turnTo(p.face, inp.aim, dt * 24);
    else if (Math.hypot(inp.mx, inp.mz) > 0.2) p.face = turnTo(p.face, Math.atan2(inp.mz, inp.mx), dt * 14);
  }
  // 🌊 큰 파도: 갑판 위 사람만 한쪽으로 미끄러진다
  if (p.pod < 0 && waveActive(s) && s.call) {
    p.vx += Math.cos(s.call.waveDir) * WAVE_ACCEL * dt;
    p.vz += Math.sin(s.call.waveDir) * WAVE_ACCEL * dt;
  }
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  collideWalls(geo, p, closedList(s), fromX, fromZ);
}

const closedCache = new WeakMap<MatchState, { t: number; list: boolean[] }>();
function closedList(s: MatchState): boolean[] {
  const hit = closedCache.get(s);
  if (hit && hit.t === s.t) return hit.list;
  const list = s.boats.map((_, i) => doorClosed(s, i));
  closedCache.set(s, { t: s.t, list });
  return list;
}

/** 몸끼리 부딪힘 — 같은 무게의 부드러운 탄성 충돌 */
function collideBodies(s: MatchState) {
  const ps = participants(s);
  const geo = geoOf(s);
  for (let i = 0; i < ps.length; i++) {
    const a = ps[i];
    for (let j = i + 1; j < ps.length; j++) {
      const b = ps[j];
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
      const vn = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
      if (vn <= 0) continue;
      const J = ((1 + RESTITUTION) * vn) / 2;
      a.vx -= nx * J;
      a.vz -= nz * J;
      b.vx += nx * J;
      b.vz += nz * J;
      if (vn > 3.2) emit(s, { k: "bump", a: a.seat, b: b.seat, x: a.x + nx * BODY_R, z: a.z + nz * BODY_R, p: Math.round(vn * 10) / 10 });
    }
  }
  // 밀려서 벽에 박힌 몸 다시 꺼내기
  const closed = closedList(s);
  for (const p of ps) collideWalls(geo, p, closed, p.x, p.z);
}

/* ── 끝 ─────────────────────────────────────────────────────────────── */

/** 순위 키 (클수록 앞) */
export function rankKey(s: MatchState, p: PlayerState): number[] {
  const dance = Math.round(p.stats.danceMs / 100);
  if (s.options.mode === "score") return [p.stats.survived, dance];
  const stillIn = p.alive ? 1 : 0;
  const outAt = p.alive ? 999 : p.outRound;
  if (s.options.mode === "lives") return [stillIn, p.lives, outAt, p.stats.survived, dance];
  return [stillIn, outAt, dance];
}

export function computeRanks(s: MatchState): number[] {
  const cmp = (a: PlayerState, b: PlayerState) => {
    const ka = rankKey(s, a);
    const kb = rankKey(s, b);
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
  s.ranks = computeRanks(s);
  emit(s, { k: "over" });
}

/** 보트 문 앞 갑판 쪽 지점 (봇·화면 공용) */
export function doorFront(s: MatchState, b: number): { x: number; z: number } {
  return boatPoint(geoOf(s).boats[b], -0.55);
}
