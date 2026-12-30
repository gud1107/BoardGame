import {
  AUG,
  BANANA,
  BELL_AUTO_MS,
  BELL_CD_MS,
  BELL_FIRST,
  BELL_PTS,
  BELL_R,
  BIN_R,
  BUMP_R,
  CATCH_PTS,
  CHASE,
  CHASER_AUGS,
  CHASE_MS,
  CLOAK,
  DOG,
  DOOR_MAX_MS,
  DOOR_MIN_MS,
  DUEL_K,
  ESCAPE_PTS,
  FAKES,
  FAKE_CD_MS,
  HIDE_OPEN_MS,
  HIDE_R,
  LAST_LAP_K,
  LOOT_K,
  LUCKY,
  LUNGE,
  NERVE,
  PICKED_MS,
  PICK_MS,
  PLACES,
  REACH,
  RESULT_MS,
  REVEAL_MIN_MS,
  RUN,
  RUNNER_AUGS,
  SHOUT_MS,
  SLICK,
  SLIPPER,
  SNEAK,
  SPRINT_K,
  STEP_MS,
  SURVIVE_PTS,
  SWEEP_PTS,
  YELL,
  chaserAugCount,
  hideCap,
  lapsFor,
  sanitizeOptions,
  type Aug,
  type GameOptions,
} from "./data";
import { DOOR, DOORSTEP, arenaOf, blocked, distField, openCell, pathTo, pushOut, clearWalk, cellX, cellZ, type Arena } from "./map";
import { clampYard, moveBody, newBody, type Body, type MoveCtx, type MoveInput } from "./body";

/**
 * 벨튀 대작전 판정 — 방장 기기만 돌린다. 사람의 몸은 각자 기기가 움직여 알려 오고(`applyInput`),
 * 방장은 갈 수 있는 거리인지만 확인한다. 벨·문·증강·함정·잡기·점수·봇은 모두 여기서 정한다.
 *
 * `MatchState`는 그대로 스냅샷이 되므로 방장이 나가면 손님이 이어받을 수 있다.
 * 집주인의 헛기침(겁주기)과 진짜 문 열기는 문이 열릴 때까지 구별되지 않는다: 스냅샷에는 "덜컹거리는 중"만 담는다.
 *
 * 한 판: 장소 고르기 → 도착 → 벨 → 문 벌컥 → 멈춤 + 증강 공개 → 추격 → 결과.
 */

export type Phase = "pick" | "picked" | "ring" | "shout" | "reveal" | "chase" | "result" | "gameOver";
export type Status = "run" | "safe" | "caught";

export interface PlayerStats {
  bells: number;
  escapes: number;
  survives: number;
  outs: number;
  catches: number;
  sweeps: number;
  bins: number;
  /** 바나나·쓰레기통으로 집주인을 넘어뜨리거나 늦춘 횟수 */
  trips: number;
  maxNerve: number;
  maxRound: number;
  /** 태권도장에서 도망친 횟수 */
  tiger: number;
}
const zeroStats = (): PlayerStats => ({ bells: 0, escapes: 0, survives: 0, outs: 0, catches: 0, sweeps: 0, bins: 0, trips: 0, maxNerve: 0, maxRound: 0, tiger: 0 });

export interface PlayerState extends Body {
  seat: number;
  bot: boolean;
  lv: number;
  away: boolean;
  score: number;
  /** 이번 판 배짱 점수 (아직 내 것이 아님) */
  nerve: number;
  /** 이번 판에 번 점수 */
  gain: number;
  status: Status;
  /** 들어간 아지트 (없으면 −1) */
  hide: number;
  aug: Aug[];
  vote: number;
  ready: boolean;
  nextBell: number;
  slowUntil: number;
  slowK: number;
  stunUntil: number;
  /** 잡히지 않는 동안 (구사일생) */
  safeUntil: number;
  cloakUntil: number;
  cloakNext: number;
  lucky: boolean;
  panic: boolean;
  nextBanana: number;
  nextSlipper: number;
  nextYell: number;
  /** 방장이 자리를 옮긴 횟수 — 오르면 그 사람 기기가 이 자리로 맞춘다 */
  fix: number;
  stats: PlayerStats;
}

export interface Trap {
  id: number;
  kind: "slick" | "banana";
  x: number;
  z: number;
  by: number;
  until: number;
  /** 이 시각 전에는 다시 안 걸린다 (물웅덩이) */
  again: number;
}
export interface Shot {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  t0: number;
  until: number;
}
export interface Dog {
  x: number;
  z: number;
  vx: number;
  vz: number;
  target: number;
  restUntil: number;
}
export interface Hide {
  openAt: number;
  count: number;
}

export type GameEvent = { id: number; at: number } & (
  | { k: "round"; round: number }
  | { k: "place"; place: number; tie: boolean }
  | { k: "bell"; s: number; first: boolean }
  | { k: "tell" }
  | { k: "fake" }
  | { k: "burst" }
  | { k: "reveal" }
  | { k: "go" }
  | { k: "bin"; s: number; x: number; z: number }
  | { k: "slip"; by: number; how: "slick" | "banana"; x: number; z: number }
  | { k: "slipper"; x: number; z: number }
  | { k: "slipperHit"; s: number }
  | { k: "bite"; s: number }
  | { k: "yell"; hit: number[] }
  | { k: "cloak"; s: number }
  | { k: "lucky"; s: number }
  | { k: "open"; h: number }
  | { k: "caught"; s: number; by: number; x: number; z: number; pts: number }
  | { k: "safe"; s: number; h: number; pts: number }
  | { k: "survive"; s: number; pts: number }
  | { k: "sweep"; pts: number }
  | { k: "result" }
  | { k: "over" }
);

export interface RoundSummary {
  round: number;
  place: number;
  chaser: number;
  gains: number[];
  caught: number[];
}

export interface MatchState {
  v: 1;
  seed: number;
  rng: number;
  t: number;
  seatCount: number;
  options: GameOptions;
  round: number;
  rounds: number;
  /** 집주인 차례 (한 바퀴) */
  order: number[];
  chaser: number;
  place: number;
  lastPlace: number;
  phase: Phase;
  phaseStart: number;
  phaseEnd: number;
  /** 첫 벨이 울린 시각 (0 = 아직) */
  rangAt: number;
  /** 문이 덜컹거리는 동안 (진짜인지 겁주기인지는 끝나야 안다) */
  tellUntil: number;
  fakes: number;
  nextFake: number;
  players: PlayerState[];
  hides: Hide[];
  /** 걷어찬 쓰레기통 (0 = 멀쩡) */
  bins: number[];
  traps: Trap[];
  shots: Shot[];
  dogs: Dog[];
  things: number;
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
  r: number;
  fx: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  a: number;
  /** 전력질주 · 덮치는 중 · 일어나는 중 */
  s: 0 | 1;
  l: 0 | 1 | 2;
  /** 행동 단추 · 둘째 단추를 누른 횟수 (줄지 않는 수) */
  b: number;
  q: number;
  /** 고른 장소 (−1 = 아직) */
  v: number;
}

export interface BotAct extends MoveInput {
  act: boolean;
  second: boolean;
}

export interface BotMemory {
  thinkAt: number;
  goal: number;
  path: number[];
  target: number;
  pressAt: number;
  leaveAt: number;
  spot: number;
  reactAt: number;
  fakeAt: number;
  voteAt: number;
  seenX: number;
  seenZ: number;
  sprint: boolean;
  stuck: number;
  wander: number;
}
export const newMemory = (): BotMemory => ({ thinkAt: 0, goal: -1, path: [], target: -1, pressAt: 0, leaveAt: 0, spot: 0, reactAt: 0, fakeAt: 0, voteAt: 0, seenX: 0, seenZ: 0, sprint: false, stuck: 0, wander: 0 });

export interface HostRuntime {
  state: MatchState;
  bots: BotMemory[];
  dogs: { at: number; path: number[] }[];
  seen: { b: number; q: number; at: number }[];
  /** 지금 덜컹거리는 문이 진짜로 열리나 (방장만 안다) */
  tellReal: boolean;
  think: (rt: HostRuntime, seat: number, dt: number) => BotAct;
  botRng: { rng: number };
  /** 집주인에게서 모든 칸까지의 거리 (봇들이 함께 쓴다) */
  field: { at: number; d: Int16Array } | null;
  acc: number;
}

/* ── 난수 · 조회 ───────────────────────────────────────────────────── */

export function rnd(s: { rng: number }): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function shuffled<T>(s: { rng: number }, list: readonly T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd(s) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

type View = Pick<MatchState, "phase" | "phaseStart" | "place" | "chaser" | "rangAt" | "players" | "round" | "rounds" | "seatCount" | "hides" | "traps">;

export const placeOf = (s: Pick<MatchState, "place">) => PLACES[s.place] ?? PLACES[0];
export const has = (p: Pick<PlayerState, "aug">, a: Aug) => p.aug.includes(a);
export const isLastLap = (s: Pick<MatchState, "round" | "rounds" | "seatCount">) => s.rounds > s.seatCount && s.round > s.rounds - s.seatCount;
export const roundMult = (s: Pick<MatchState, "place" | "round" | "rounds" | "seatCount">) => placeOf(s).mult * (isLastLap(s) ? LAST_LAP_K : 1);
export const runners = (s: Pick<MatchState, "players" | "chaser">) => s.players.filter((p) => p.seat !== s.chaser);
export const isCloaked = (p: PlayerState, t: number) => t < p.cloakUntil;
export const nervePer = (d: number) => NERVE.find((n) => d <= n.r)?.per ?? 0;

/** 이 사람에게 아지트가 열리는 시각 */
export const openFor = (s: View, p: PlayerState, h: number) => s.hides[h].openAt - (has(p, "key") ? AUG.keyMs : 0);
export const canHide = (s: View, p: PlayerState, h: number, t: number) => t >= openFor(s, p, h) && s.hides[h].count < hideCap(s.seatCount - 1);

/** 집주인 손이 닿는 거리 */
export function reachOf(s: View, c: PlayerState, r: PlayerState): number {
  return (c.lunge > 0 ? LUNGE.reach : REACH) * placeOf(s).reach * (has(c, "arms") ? AUG.arms : 1) * (has(r, "tiny") ? AUG.tiny : 1);
}

/** 지금 얼마나 빨리 움직일 수 있나 — 내 기기와 방장이 같은 식을 쓴다 */
export function moveCtx(s: View, p: PlayerState, t: number): MoveCtx {
  const chaser = p.seat === s.chaser;
  let speed = 0;
  if (s.phase === "ring" && !chaser) speed = s.rangAt > 0 ? RUN : SNEAK;
  else if (s.phase === "chase") {
    if (chaser) speed = t < s.phaseStart + placeOf(s).shoes ? 0 : CHASE * placeOf(s).speed * (s.seatCount === 2 ? DUEL_K : 1) * (has(p, "legs") ? AUG.legs : 1);
    else if (p.status === "run") speed = RUN * (has(p, "shoes") ? AUG.shoes : 1) * (p.panic ? AUG.panicK : 1);
  }
  if (t < p.stunUntil) speed = 0;
  else if (t < p.slowUntil) speed *= p.slowK;
  return { a: arenaOf(s.place), chaser, speed, lungs: has(p, "lungs"), scooter: has(p, "scooter"), tackle: has(p, "tackle"), hop: has(p, "fence"), yard: s.phase === "ring" };
}

type EventBody = GameEvent extends infer E ? (E extends GameEvent ? Omit<E, "id" | "at"> : never) : never;
function emit(s: MatchState, e: EventBody) {
  s.events.push({ ...(e as object), id: ++s.eventSeq, at: Math.round(s.t) } as GameEvent);
}

/* ── 만들기 ─────────────────────────────────────────────────────────── */

export function createMatch(seed: number, seats: SeatSpec[], options: Partial<GameOptions> = {}): MatchState {
  const seatCount = Math.max(2, seats.length);
  const opt = sanitizeOptions(options);
  const s: MatchState = {
    v: 1,
    seed,
    rng: seed | 0,
    t: 0,
    seatCount,
    options: opt,
    round: 0,
    rounds: seatCount * lapsFor(seatCount, opt.long),
    order: [],
    chaser: 0,
    place: 0,
    lastPlace: -1,
    phase: "pick",
    phaseStart: 0,
    phaseEnd: 0,
    rangAt: 0,
    tellUntil: 0,
    fakes: FAKES,
    nextFake: 0,
    players: Array.from({ length: seatCount }, (_, i): PlayerState => {
      const spec = seats[i] ?? { bot: true, level: 5 };
      return {
        ...newBody(),
        seat: i,
        bot: spec.bot,
        lv: Math.max(1, Math.min(10, Math.round(spec.level) || 5)),
        away: false,
        score: 0,
        nerve: 0,
        gain: 0,
        status: "run",
        hide: -1,
        aug: [],
        vote: -1,
        ready: false,
        nextBell: 0,
        slowUntil: 0,
        slowK: 1,
        stunUntil: 0,
        safeUntil: 0,
        cloakUntil: 0,
        cloakNext: 0,
        lucky: false,
        panic: false,
        nextBanana: 0,
        nextSlipper: 0,
        nextYell: 0,
        fix: 0,
        stats: zeroStats(),
      };
    }),
    hides: HIDE_OPEN_MS.map(() => ({ openAt: 0, count: 0 })),
    bins: [],
    traps: [],
    shots: [],
    dogs: [],
    things: 0,
    events: [],
    eventSeq: 0,
    history: [],
    ranks: null,
  };
  s.order = shuffled(s, s.players.map((p) => p.seat));
  startRound(s, 1);
  return s;
}

function enter(s: MatchState, phase: Phase, ms: number) {
  s.phase = phase;
  s.phaseStart = s.t;
  s.phaseEnd = s.t + ms;
}

function place(p: PlayerState, x: number, z: number, face: number) {
  p.x = x;
  p.z = z;
  p.vx = 0;
  p.vz = 0;
  p.face = face;
  p.sprint = false;
  p.lunge = 0;
  p.rec = 0;
  p.fix++;
}

function startRound(s: MatchState, round: number) {
  s.round = round;
  s.chaser = s.order[(round - 1) % s.seatCount];
  s.rangAt = 0;
  s.tellUntil = 0;
  s.fakes = FAKES;
  s.nextFake = 0;
  s.traps = [];
  s.shots = [];
  s.dogs = [];
  for (const h of s.hides) {
    h.openAt = 0;
    h.count = 0;
  }
  for (const p of s.players) {
    Object.assign(p, newBody());
    p.fix++;
    p.nerve = 0;
    p.gain = 0;
    p.status = "run";
    p.hide = -1;
    p.aug = [];
    p.vote = -1;
    p.ready = false;
    p.nextBell = 0;
    p.slowUntil = p.stunUntil = p.safeUntil = p.cloakUntil = p.cloakNext = 0;
    p.lucky = false;
    p.panic = false;
  }
  setScene(s);
  enter(s, "pick", PICK_MS);
  emit(s, { k: "round", round });
}

/** 고른 동네에 사람들을 세운다 */
function setScene(s: MatchState) {
  const a = arenaOf(s.place);
  s.bins = a.bins.map(() => 0);
  // 출발 자리는 판마다 섞는다 (자리 번호가 유리하거나 불리하지 않게)
  const rs = shuffled(s, runners(s));
  rs.forEach((p, i) => {
    const k = rs.length === 1 ? 0 : (i / (rs.length - 1)) * 2 - 1;
    const ang = Math.PI / 2 + k * 0.85;
    const q = { x: DOOR.x + Math.cos(ang) * 7, z: DOOR.z + Math.sin(ang) * 7 };
    clampYard(q);
    pushOut(a, q);
    place(p, q.x, q.z, -Math.PI / 2);
  });
  place(s.players[s.chaser], DOORSTEP.x, DOORSTEP.z, Math.PI / 2);
}

export function createHost(state: MatchState, think: HostRuntime["think"]): HostRuntime {
  return {
    state,
    bots: state.players.map(newMemory),
    dogs: [],
    seen: state.players.map(() => ({ b: -1, q: -1, at: state.t })),
    tellReal: false,
    think,
    botRng: { rng: (state.seed ^ 0x5bd1e995) | 0 },
    field: null,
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
  const act = seen.b >= 0 && num(i.b) > seen.b;
  const second = seen.q >= 0 && num(i.q) > seen.q;
  seen.b = num(i.b);
  seen.q = num(i.q);
  const gap = s.t - seen.at;
  seen.at = s.t;
  if (i.r !== s.round) return;
  if (s.phase === "pick") return castVote(s, p, num(i.v, -1));
  if (s.phase === "reveal") {
    if (act || second) p.ready = true;
    return;
  }
  const chaser = seat === s.chaser;
  if (s.phase === "ring" && chaser) {
    if (act) openDoor(rt);
    else if (second) fakeDoor(rt);
    return;
  }
  if ((s.phase !== "ring" && s.phase !== "chase") || p.status !== "run") return;
  // 예전 자리에서 보낸 소식은 버린다
  if (num(i.fx, -1) < p.fix) return;
  const nx = num(i.x, p.x);
  const nz = num(i.z, p.z);
  const top = chaser ? LUNGE.speed * 1.1 : RUN * SPRINT_K * 1.35;
  const max = (top * Math.min(1200, Math.max(gap, 34))) / 1000 + 0.9;
  if (Math.hypot(nx - p.x, nz - p.z) > max) {
    p.fix++;
    return;
  }
  p.x = nx;
  p.z = nz;
  if (s.phase === "ring") clampYard(p);
  pushOut(arenaOf(s.place), p, has(p, "fence"));
  p.vx = Math.max(-12, Math.min(12, num(i.vx)));
  p.vz = Math.max(-12, Math.min(12, num(i.vz)));
  p.face = num(i.a, p.face);
  p.sprint = i.s === 1;
  p.lunge = chaser && i.l === 1 ? 1 : 0;
  p.rec = chaser && i.l === 2 ? 1 : 0;
  if (act && !chaser) {
    if (s.phase === "ring") pressBell(s, p);
    else kickBin(s, p);
  }
}

/** 자리를 AI가 대신 / 사람에게 돌려주기 */
export function setAway(rt: HostRuntime, seat: number, away: boolean) {
  const p = rt.state.players[seat];
  if (!p || p.away === away || (p.bot && !p.away)) return;
  p.away = away;
  p.bot = away;
  p.lv = 5;
  p.sprint = false;
  p.lunge = 0;
  p.rec = 0;
  p.fix++;
  rt.bots[seat] = newMemory();
  rt.seen[seat] = { b: -1, q: -1, at: rt.state.t };
}

/* ── 장소 · 벨 · 문 ─────────────────────────────────────────────────── */

export const canPick = (s: Pick<MatchState, "lastPlace">, id: number) => Number.isInteger(id) && id >= 0 && id < PLACES.length && id !== s.lastPlace;

export function castVote(s: MatchState, p: PlayerState, id: number) {
  if (s.phase !== "pick" || p.seat === s.chaser || !canPick(s, id)) return;
  p.vote = id;
  if (runners(s).every((r) => r.vote >= 0)) s.phaseEnd = Math.min(s.phaseEnd, s.t + 900);
}

function closeVote(s: MatchState) {
  const n = PLACES.map((q) => runners(s).filter((p) => p.vote === q.id).length);
  const top = Math.max(...n);
  const best = PLACES.filter((q) => canPick(s, q.id) && n[q.id] === top);
  s.place = best[Math.floor(rnd(s) * best.length)].id;
  s.lastPlace = s.place;
  setScene(s);
  enter(s, "picked", PICKED_MS);
  emit(s, { k: "place", place: s.place, tie: best.length > 1 });
}

export const atBell = (p: { x: number; z: number }) => Math.hypot(p.x - DOOR.x, p.z - DOOR.z) <= BELL_R;

export function pressBell(s: MatchState, p: PlayerState) {
  if (s.phase !== "ring" || p.seat === s.chaser || !atBell(p) || s.t < p.nextBell) return;
  ring(s, p);
}

function ring(s: MatchState, p: PlayerState) {
  const first = s.rangAt === 0;
  if (first) s.rangAt = s.t;
  p.nextBell = s.t + BELL_CD_MS;
  p.nerve += first ? BELL_FIRST : BELL_PTS;
  p.stats.bells++;
  emit(s, { k: "bell", s: p.seat, first });
}

export const doorReady = (s: Pick<MatchState, "phase" | "rangAt" | "tellUntil">, t: number) => s.phase === "ring" && s.rangAt > 0 && t >= s.rangAt + DOOR_MIN_MS && s.tellUntil === 0;

export function openDoor(rt: HostRuntime) {
  if (doorReady(rt.state, rt.state.t)) rattle(rt, true);
}
export function fakeDoor(rt: HostRuntime) {
  const s = rt.state;
  if (!doorReady(s, s.t) || s.fakes <= 0 || s.t < s.nextFake) return;
  rattle(rt, false);
}
function rattle(rt: HostRuntime, real: boolean) {
  rt.tellReal = real;
  rt.state.tellUntil = rt.state.t + placeOf(rt.state).tell;
  emit(rt.state, { k: "tell" });
}

function ringStep(rt: HostRuntime) {
  const s = rt.state;
  if (s.rangAt === 0) {
    if (s.t < s.phaseStart + BELL_AUTO_MS) return;
    // 아무도 못 누르면 가장 가까이 간 사람이 누른 걸로 친다
    const near = runners(s).sort((a, b) => Math.hypot(a.x - DOOR.x, a.z - DOOR.z) - Math.hypot(b.x - DOOR.x, b.z - DOOR.z))[0];
    ring(s, near);
    return;
  }
  const u = (s.t - s.rangAt) / 1000;
  for (const p of runners(s)) p.nerve += (nervePer(Math.hypot(p.x - DOOR.x, p.z - DOOR.z)) * (1 + u / 8) * STEP_MS) / 1000;
  if (s.tellUntil > 0) {
    if (s.t < s.tellUntil) return;
    s.tellUntil = 0;
    if (rt.tellReal) return burst(s);
    // 횟수는 헛기침이 끝난 뒤에 줄인다 — 덜컹거리는 동안 줄면 통신만 보고 가짜인 걸 알 수 있다
    s.fakes--;
    s.nextFake = s.t + FAKE_CD_MS;
    emit(s, { k: "fake" });
  } else if (s.t >= s.rangAt + DOOR_MAX_MS) rattle(rt, true);
}

/** 문이 벌컥! */
function burst(s: MatchState) {
  const c = s.players[s.chaser];
  place(c, DOORSTEP.x, DOORSTEP.z, Math.PI / 2);
  for (const p of s.players) {
    p.vx = p.vz = 0;
    p.stats.maxNerve = Math.max(p.stats.maxNerve, Math.round(p.nerve));
  }
  // 문 앞에 붙어 있던 사람은 화들짝 물러선다 (뛰쳐나온 집주인이 가려지지 않게)
  for (const p of runners(s)) {
    const dx = p.x - DOORSTEP.x;
    const dz = Math.max(0.3, p.z - DOORSTEP.z);
    const d = Math.hypot(dx, dz);
    if (d >= BUMP_R) continue;
    // 문 여는 장면을 비스듬히 찍는 카메라 앞은 비켜서 물러선다
    let to = Math.atan2(dx, dz);
    if (Math.abs(to - 0.5) < 0.65) to = to < 0.5 ? -0.15 : 1.15;
    const q = { x: DOORSTEP.x + Math.sin(to) * BUMP_R, z: DOORSTEP.z + Math.cos(to) * BUMP_R };
    pushOut(arenaOf(s.place), q);
    place(p, q.x, q.z, p.face);
  }
  enter(s, "shout", SHOUT_MS);
  emit(s, { k: "burst" });
}

/** 증강 나눠 주기: 도망치는 사람은 하나씩(되도록 서로 다르게), 쫓는 사람은 상대 수에 맞춰 */
export function dealAugs(s: MatchState) {
  const deck = shuffled(s, RUNNER_AUGS);
  runners(s).forEach((p, i) => (p.aug = [deck[i % deck.length]]));
  // 이미 멍멍이가 있는 집이면 멍멍이 증강은 빼고 뽑는다
  const pool = shuffled(s, CHASER_AUGS.filter((x) => x !== "dog" || !placeOf(s).dog));
  s.players[s.chaser].aug = pool.slice(0, chaserAugCount(s.seatCount - 1));
}

function startChase(s: MatchState) {
  enter(s, "chase", CHASE_MS);
  const c = s.players[s.chaser];
  const lock = has(c, "lock") ? AUG.lockMs : 0;
  const when = shuffled(s, HIDE_OPEN_MS);
  s.hides.forEach((h, i) => {
    h.openAt = s.t + when[i] + lock;
    h.count = 0;
  });
  const from = s.t + placeOf(s).shoes;
  c.nextSlipper = from + SLIPPER.first;
  c.nextYell = from + YELL.first;
  for (const p of runners(s)) {
    p.lucky = has(p, "lucky");
    p.nextBanana = s.t + BANANA.first;
  }
  const n = (placeOf(s).dog ? 1 : 0) + (has(c, "dog") ? 1 : 0);
  s.dogs = Array.from({ length: n }, (_, i) => ({ x: DOORSTEP.x + (i ? -1.2 : 1.2), z: DOORSTEP.z + 0.2, vx: 0, vz: 0, target: -1, restUntil: s.t + DOG.first }));
  emit(s, { k: "go" });
}

/* ── 추격 ───────────────────────────────────────────────────────────── */

export function binNear(s: Pick<MatchState, "bins" | "place">, p: { x: number; z: number }): number {
  const a = arenaOf(s.place);
  let best = -1;
  let bd = BIN_R as number;
  a.bins.forEach((b, i) => {
    if (s.bins[i] > 0) return;
    const d = Math.hypot(b.x - p.x, b.z - p.z);
    if (d <= bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}

export function kickBin(s: MatchState, p: PlayerState) {
  if (s.phase !== "chase" || p.seat === s.chaser || p.status !== "run" || s.t < p.stunUntil) return;
  const i = binNear(s, p);
  if (i < 0) return;
  const b = arenaOf(s.place).bins[i];
  s.bins[i] = s.t;
  p.stats.bins++;
  s.traps.push({ id: ++s.things, kind: "slick", x: b.x, z: b.z, by: p.seat, until: s.t + SLICK.ms, again: 0 });
  emit(s, { k: "bin", s: p.seat, x: b.x, z: b.z });
}

const slow = (p: PlayerState, t: number, k: number, ms: number) => {
  p.slowK = t < p.slowUntil ? Math.min(p.slowK, k) : k;
  p.slowUntil = Math.max(p.slowUntil, t + ms);
};

function bank(s: MatchState, p: PlayerState, bonus: number): number {
  const pts = Math.round((p.nerve * (has(p, "brave") ? AUG.brave : 1) + bonus) * roundMult(s));
  p.gain += pts;
  p.score += pts;
  return pts;
}

/** 문 옆에서 손 들고 벌서는 자리 */
export const shameSpot = (n: number) => ({ x: DOOR.x + 2.3 + n * 0.85, z: DOOR.z + 0.62 });

function grab(s: MatchState, c: PlayerState, r: PlayerState) {
  if (r.lucky) {
    r.lucky = false;
    r.safeUntil = s.t + LUCKY.safe;
    c.stunUntil = s.t + LUCKY.stun;
    r.stam = 100;
    emit(s, { k: "lucky", s: r.seat });
    return;
  }
  const pts = Math.round((CATCH_PTS + r.nerve * LOOT_K) * roundMult(s));
  c.gain += pts;
  c.score += pts;
  c.stats.catches++;
  r.stats.outs++;
  emit(s, { k: "caught", s: r.seat, by: c.seat, x: r.x, z: r.z, pts });
  const q = shameSpot(runners(s).filter((p) => p.status === "caught").length);
  r.status = "caught";
  place(r, q.x, q.z, Math.PI / 2);
  // 잡은 자리에서 한숨 돌린다
  slow(c, s.t, 0.45, 500);
}

function dogStep(rt: HostRuntime, d: Dog, i: number) {
  const s = rt.state;
  const a = arenaOf(s.place);
  if (s.t < d.restUntil) {
    d.vx = d.vz = 0;
    return;
  }
  const mem = (rt.dogs[i] ??= { at: 0, path: [] });
  if (s.t >= mem.at) {
    mem.at = s.t + 280;
    const f = distField(a.walk, d.x, d.z);
    let best = -1;
    let bd = Infinity;
    for (const p of runners(s)) {
      if (p.status !== "run" || isCloaked(p, s.t)) continue;
      const g = f[openCell(a.walk, p.x, p.z)] * (p.seat === d.target ? 0.8 : 1);
      if (g < bd) {
        bd = g;
        best = p.seat;
      }
    }
    d.target = best;
    mem.path = best < 0 ? [] : pathTo(f, openCell(a.walk, s.players[best].x, s.players[best].z));
  }
  const p = s.players[d.target];
  if (!p || p.status !== "run") {
    d.vx = d.vz = 0;
    return;
  }
  const to = follow(a.walk, d, mem.path, p);
  const l = Math.hypot(to.x - d.x, to.z - d.z) || 1;
  d.vx = ((to.x - d.x) / l) * DOG.speed;
  d.vz = ((to.z - d.z) / l) * DOG.speed;
  d.x += (d.vx * STEP_MS) / 1000;
  d.z += (d.vz * STEP_MS) / 1000;
  pushOut(a, d, false, 0.35);
  if (Math.hypot(p.x - d.x, p.z - d.z) < DOG.r && s.t >= p.safeUntil) {
    slow(p, s.t, DOG.k, DOG.slow);
    d.restUntil = s.t + DOG.rest;
    emit(s, { k: "bite", s: p.seat });
  }
}

/** 길을 따라가되 곧게 보이는 가장 먼 칸으로 향한다 */
export function follow(walk: Uint8Array, from: { x: number; z: number }, path: number[], end: { x: number; z: number }): { x: number; z: number } {
  if (clearWalk(walk, from.x, from.z, end.x, end.z)) return end;
  let near = 0;
  let nd = Infinity;
  for (let i = 0; i < path.length; i++) {
    const d = Math.hypot(cellX(path[i]) - from.x, cellZ(path[i]) - from.z);
    if (d < nd) {
      nd = d;
      near = i;
    }
  }
  for (let i = Math.min(path.length - 1, near + 14); i > near; i--) if (clearWalk(walk, from.x, from.z, cellX(path[i]), cellZ(path[i]))) return { x: cellX(path[i]), z: cellZ(path[i]) };
  const n = path[Math.min(path.length - 1, near + 1)];
  return n === undefined ? end : { x: cellX(n), z: cellZ(n) };
}

function chaserPowers(s: MatchState, a: Arena, c: PlayerState) {
  const alive = runners(s).filter((p) => p.status === "run");
  if (has(c, "slipper") && s.t >= c.nextSlipper && s.t >= c.stunUntil) {
    const v = alive
      .filter((p) => !isCloaked(p, s.t) && Math.hypot(p.x - c.x, p.z - c.z) < SLIPPER.range && !blocked(a, c.x, c.z, p.x, p.z))
      .sort((p, q) => Math.hypot(p.x - c.x, p.z - c.z) - Math.hypot(q.x - c.x, q.z - c.z))[0];
    if (v) {
      c.nextSlipper = s.t + SLIPPER.every;
      const eta = Math.hypot(v.x - c.x, v.z - c.z) / SLIPPER.speed;
      const dx = v.x + v.vx * eta * 0.8 - c.x;
      const dz = v.z + v.vz * eta * 0.8 - c.z;
      const l = Math.hypot(dx, dz) || 1;
      s.shots.push({ id: ++s.things, x: c.x, z: c.z, vx: (dx / l) * SLIPPER.speed, vz: (dz / l) * SLIPPER.speed, t0: s.t, until: s.t + ((SLIPPER.range + 2) / SLIPPER.speed) * 1000 });
      emit(s, { k: "slipper", x: c.x, z: c.z });
    }
  }
  if (has(c, "yell") && s.t >= c.nextYell) {
    const hit = alive.filter((p) => Math.hypot(p.x - c.x, p.z - c.z) < YELL.r && s.t >= p.safeUntil);
    if (hit.length) {
      c.nextYell = s.t + YELL.every;
      for (const p of hit) slow(p, s.t, YELL.k, YELL.slow);
      emit(s, { k: "yell", hit: hit.map((p) => p.seat) });
    }
  }
}

function runnerPowers(s: MatchState, c: PlayerState, p: PlayerState) {
  const d = Math.hypot(p.x - c.x, p.z - c.z);
  p.panic = has(p, "panic") && d < AUG.panicR;
  if (has(p, "cloak") && s.t >= p.cloakNext && d < CLOAK.r) {
    p.cloakUntil = s.t + CLOAK.ms;
    p.cloakNext = s.t + CLOAK.cd;
    emit(s, { k: "cloak", s: p.seat });
  }
  if (has(p, "banana") && s.t >= p.nextBanana && Math.hypot(p.vx, p.vz) > 2) {
    p.nextBanana = s.t + BANANA.every;
    s.traps.push({ id: ++s.things, kind: "banana", x: p.x, z: p.z, by: p.seat, until: s.t + BANANA.ms, again: 0 });
  }
}

function chaseStep(rt: HostRuntime) {
  const s = rt.state;
  const a = arenaOf(s.place);
  const c = s.players[s.chaser];
  s.hides.forEach((h, i) => {
    if (s.t >= h.openAt && s.t - STEP_MS < h.openAt) emit(s, { k: "open", h: i });
  });
  chaserPowers(s, a, c);
  s.dogs.forEach((d, i) => dogStep(rt, d, i));

  s.shots = s.shots.filter((o) => {
    o.x += (o.vx * STEP_MS) / 1000;
    o.z += (o.vz * STEP_MS) / 1000;
    if (s.t >= o.until || a.boxes.some((b) => b.h > 1.2 && Math.abs(o.x - b.x) < b.w && Math.abs(o.z - b.z) < b.d)) return false;
    const v = runners(s).find((p) => p.status === "run" && s.t >= p.safeUntil && Math.hypot(p.x - o.x, p.z - o.z) < SLIPPER.r);
    if (!v) return true;
    slow(v, s.t, SLIPPER.k, SLIPPER.slow);
    emit(s, { k: "slipperHit", s: v.seat });
    return false;
  });

  // 덮쳐 날아가는 동안에는 밟지 않는다
  s.traps = s.traps.filter((t) => {
    if (s.t >= t.until) return false;
    if (c.lunge > 0 || s.t < t.again || s.t < c.stunUntil) return true;
    const d = Math.hypot(c.x - t.x, c.z - t.z);
    if (d > (t.kind === "slick" ? SLICK.r : BANANA.r)) return true;
    s.players[t.by].stats.trips++;
    emit(s, { k: "slip", by: t.by, how: t.kind, x: t.x, z: t.z });
    if (t.kind === "banana") {
      c.stunUntil = s.t + BANANA.stun;
      return false;
    }
    slow(c, s.t, SLICK.k, SLICK.slow);
    t.again = s.t + SLICK.again;
    return true;
  });

  const awake = s.t >= s.phaseStart + placeOf(s).shoes && s.t >= c.stunUntil;
  for (const p of runners(s)) {
    if (p.status !== "run") continue;
    runnerPowers(s, c, p);
    // 아지트가 먼저 (문턱을 넘었으면 안전)
    const h = a.hides.findIndex((q, i) => Math.hypot(q.x - p.x, q.z - p.z) < HIDE_R && canHide(s, p, i, s.t));
    if (h >= 0) {
      s.hides[h].count++;
      p.status = "safe";
      p.hide = h;
      p.stats.escapes++;
      if (s.place === 3) p.stats.tiger++;
      const pts = bank(s, p, ESCAPE_PTS);
      const q = a.hides[h];
      place(p, q.x + (s.hides[h].count - 1.5) * 0.7, q.z, Math.PI / 2);
      emit(s, { k: "safe", s: p.seat, h, pts });
      continue;
    }
    if (!awake || s.t < p.safeUntil) continue;
    if (Math.hypot(p.x - c.x, p.z - c.z) < reachOf(s, c, p) && !blocked(a, c.x, c.z, p.x, p.z)) {
      grab(s, c, p);
      if (s.t < c.stunUntil) break;
    }
  }
  if (s.t >= s.phaseEnd || runners(s).every((p) => p.status !== "run")) endRound(s);
}

function endRound(s: MatchState) {
  const c = s.players[s.chaser];
  const rs = runners(s);
  for (const p of rs)
    if (p.status === "run") {
      p.stats.survives++;
      if (s.place === 3) p.stats.tiger++;
      emit(s, { k: "survive", s: p.seat, pts: bank(s, p, SURVIVE_PTS) });
    }
  if (rs.length > 1 && rs.every((p) => p.status === "caught")) {
    const pts = Math.round(SWEEP_PTS * roundMult(s));
    c.gain += pts;
    c.score += pts;
    c.stats.sweeps++;
    emit(s, { k: "sweep", pts });
  }
  for (const p of s.players) {
    p.vx = p.vz = 0;
    p.sprint = false;
    p.lunge = p.rec = 0;
    p.stats.maxRound = Math.max(p.stats.maxRound, p.gain);
  }
  s.dogs.forEach((d) => (d.vx = d.vz = 0));
  s.shots = [];
  s.history.push({ round: s.round, place: s.place, chaser: s.chaser, gains: s.players.map((p) => p.gain), caught: rs.filter((p) => p.status === "caught").map((p) => p.seat) });
  enter(s, "result", RESULT_MS);
  emit(s, { k: "result" });
}

function finish(s: MatchState) {
  s.ranks = s.players.map((p) => 1 + s.players.filter((q) => q.score > p.score).length);
  enter(s, "gameOver", 0);
  emit(s, { k: "over" });
}

/* ── 한 스텝 ────────────────────────────────────────────────────────── */

export function step(rt: HostRuntime) {
  const s = rt.state;
  s.t += STEP_MS;
  if (s.phase === "gameOver") return;
  if (s.phase === "result") {
    if (s.t < s.phaseEnd) return;
    if (s.round >= s.rounds) return finish(s);
    startRound(s, s.round + 1);
    rt.bots = s.players.map(newMemory);
    rt.dogs = [];
    rt.field = null;
    return;
  }
  if (s.phase === "picked") {
    if (s.t >= s.phaseEnd) enter(s, "ring", 0);
    return;
  }
  if (s.phase === "shout") {
    if (s.t < s.phaseEnd) return;
    dealAugs(s);
    enter(s, "reveal", s.options.reveal * 1000);
    emit(s, { k: "reveal" });
    return;
  }
  if (s.phase === "reveal") {
    const waiting = s.players.some((p) => !p.bot && !p.ready);
    if (s.t >= s.phaseEnd || (!waiting && s.players.some((p) => !p.bot) && s.t >= s.phaseStart + REVEAL_MIN_MS)) startChase(s);
    return;
  }
  // 앞자리가 늘 먼저 움직이지 않게 차례를 돌린다
  const n = s.players.length;
  const from = Math.floor(s.t / STEP_MS) % n;
  for (let k = 0; k < n; k++) {
    const p = s.players[(from + k) % n];
    if (!p.bot) {
      // 소식이 끊긴 사람은 그 자리에 멈춘다
      if (s.t - rt.seen[p.seat].at > 700) {
        p.vx = p.vz = 0;
        p.sprint = false;
        p.lunge = 0;
      }
      continue;
    }
    const act = rt.think(rt, p.seat, STEP_MS);
    if (s.phase === "pick") continue;
    if (s.phase === "ring" && p.seat === s.chaser) {
      if (act.act) openDoor(rt);
      else if (act.second) fakeDoor(rt);
      continue;
    }
    if (p.status !== "run") continue;
    moveBody(p, act, STEP_MS, moveCtx(s, p, s.t));
    if (act.act && p.seat !== s.chaser) {
      if (s.phase === "ring") pressBell(s, p);
      else kickBin(s, p);
    }
  }
  if (s.phase === "pick") {
    if (s.t >= s.phaseEnd) closeVote(s);
  } else if (s.phase === "ring") ringStep(rt);
  else if (s.phase === "chase") chaseStep(rt);
}

export function hostStep(rt: HostRuntime, dtMs: number) {
  // 탭이 오래 멈췄다 돌아와도 한꺼번에 몰아서 돌리지 않는다
  rt.acc = Math.min(rt.acc + dtMs, 400);
  while (rt.acc >= STEP_MS) {
    rt.acc -= STEP_MS;
    step(rt);
  }
  const s = rt.state;
  if (s.events.length > 60) s.events = s.events.filter((e) => e.at >= s.t - 4000);
}
