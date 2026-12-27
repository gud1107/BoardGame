import {
  ABSENT_P,
  ARRIVE_MS,
  BOXES,
  BOX_EVERY_MS,
  BOX_LIFE_MS,
  BUBBLE_INVULN_MS,
  CLAIM_AT,
  CLAIM_FROM,
  DEFAULT_OPTIONS,
  DOG_FROM,
  DOORS,
  DOOR_R,
  DRINK_EVERY,
  DRINK_K,
  DRINK_MS,
  DROP_MS,
  EDGE,
  FRESH_MS,
  FOCUS_SPEED,
  GRAZE_PER_STAR,
  GUST_CD_MS,
  ghostFrom,
  ghostSeatOf,
  GUST_FIRST_MS,
  H,
  HARD_CAP_MS,
  HIT_R,
  INTRO_MS,
  INVULN_MS,
  LASER_WARN_MS,
  LEVEL_MS,
  LOCKER,
  MAX_CARRY,
  MAX_FIELD_BOXES,
  MAX_POWER,
  MAX_STARS,
  MIN_SPEED_K,
  PACE,
  PICK_R,
  RUSH_AT_MS,
  SOLO_BUBBLE_COST,
  SPEED,
  STAIRS_MS,
  STEP_MS,
  TELEGRAPH_MS,
  W,
  GRAZE_R,
  powerOf,
  sanitizeOptions,
  sceneOf,
  type BoxKind,
  type GameOptions,
} from "./data";
import { expand, laserDist, liveBullets, liveLasers, type LiveBullet, type Volley, type VolleyKind } from "./patterns";

/**
 * 탄막 택배 시뮬레이션 (룰북 §3~§8). 방장 기기만 돌린다(60Hz 고정 스텝).
 *
 * 나눠 맡기:
 * - **내 위치·피격·스침·상자 들기는 그 사람 기기가 정한다** (탄 위치가 결정적이라 손님 화면과 방장
 *   계산이 같다). 방장은 속도 한도만 확인하고, 맞은 횟수·든 상자 id를 받아 체력·짐을 바꾼다.
 * - 방장이 정하는 것: 기본 탄막 일정, 상자 생성, **문 앞 배송 완료**(보고된 위치로), 현장 상황,
 *   발송·상쇄·도착, 탈락·순위, 봇 전부.
 */

export type Phase = "intro" | "play" | "gameOver";

export interface PlayerStats {
  /** 발송한 택배 수 (상쇄만 하고 남은 게 없으면 안 셈) */
  sent: number;
  /** 상대에게 실제로 보낸 ⭐ 합 */
  starsSent: number;
  /** 맞발송으로 지운 ⭐ 합 */
  offsetStars: number;
  offsets: number;
  /** 내 택배로 탈락시킨 사람 */
  kos: number;
  hits: number;
  grazes: number;
  /** 든 상자 */
  picks: number;
  /** 배송 완료 */
  delivered: number;
  /** 그중 생수 묶음 */
  heavy: number;
  /** 배송한 무게 합 (kg) */
  kg: number;
  /** 부재중이라 택배함으로 다시 간 횟수 */
  absents: number;
  /** 맞아서 깨진 상자 */
  broken: number;
  /** 미배송 (아무도 안 들어서 사라진 상자) */
  missed: number;
  /** 📞 클레임 탄막을 받은 횟수 */
  claims: number;
  /** 받은 🥤 음료수 */
  drinks: number;
  /** 걸은 거리 (마당 단위) */
  walked: number;
  /** ⭐5 컨테이너 발송 */
  containers: number;
  bubbles: number;
  /** 탈락 뒤 👻 유령 돌풍 */
  gusts: number;
  /** 내 👻 유령 돌풍이 맞힌 횟수 */
  gustHits: number;
  /** 받은 택배 (도착한 것) */
  received: number;
  survivedMs: number;
}

export interface PlayerState {
  seat: number;
  bot: boolean;
  level: number;
  /** 사람이 나가서 봇이 대신 */
  away: boolean;
  x: number;
  y: number;
  focus: boolean;
  hp: number;
  maxHp: number;
  stars: number;
  /** 스침 게이지 (GRAZE_PER_STAR가 되면 ⭐ +1) */
  graze: number;
  bubble: number;
  /** 뽁뽁이를 쓴 시각 (0 = 안 씀) */
  bubbleAt: number;
  /** 탈락한 뒤 다음 👻 유령 돌풍을 쓸 수 있는 시각 */
  gustReadyAt: number;
  invulnUntil: number;
  alive: boolean;
  outAt: number;
  /** 표적 자리 (−1 = 자동: 체력 많은 상대) */
  target: number;
  lastHitFrom: number;
  /** 들고 있는 상자 (아래 → 위, 맞으면 맨 위가 떨어진다) */
  carry: Carried[];
  /** 문 앞에 서 있은 시간 */
  dwell: number;
  /** 🥤 음료수 효과가 끝나는 시각 */
  drinkUntil: number;
  /** 쌓인 미배송 (CLAIM_AT이 되면 📞 클레임) */
  miss: number;
  stats: PlayerStats;
}

export interface Carried {
  id: number;
  kind: BoxKind;
  /** 가야 할 문 (DOORS 번호) */
  door: number;
  /** 🧊 이 시각까지 배송해야 신선 */
  freshUntil: number;
  /** 문 앞에 가 보면 부재중 (가기 전엔 화면에 안 알린다) */
  absent: boolean;
}

/** 바닥에 놓인 상자 */
export interface Box extends Carried {
  seat: number;
  x: number;
  y: number;
  until: number;
}

export interface Parcel {
  id: number;
  from: number;
  to: number;
  weight: number;
  sentAt: number;
  arriveAt: number;
}

export type EventBody =
  | { k: "go" }
  | { k: "send"; s: number; to: number; weight: number }
  | { k: "offset"; s: number; n: number; from: number }
  | { k: "arrive"; s: number; from: number; weight: number }
  | { k: "hit"; s: number; from: number }
  | { k: "out"; s: number; by: number; rank: number }
  | { k: "pick"; s: number; kind: BoxKind; door: number }
  | { k: "deliver"; s: number; door: number; kind: BoxKind; n: number }
  | { k: "absent"; s: number; door: number }
  | { k: "broken"; s: number; n: number }
  | { k: "miss"; s: number; n: number }
  | { k: "claim"; s: number }
  | { k: "dog"; s: number }
  | { k: "drink"; s: number }
  | { k: "refill"; s: number }
  | { k: "grazeStar"; s: number }
  | { k: "bubble"; s: number }
  | { k: "gust"; s: number }
  | { k: "level"; n: number }
  | { k: "rush" }
  | { k: "over"; winner: number };

export type GameEvent = { id: number; at: number } & EventBody;

export interface MatchState {
  /** 2 = 배송 업무가 들어간 판 (예전 화면과는 같은 방에서 못 한다) */
  v: 2;
  seed: number;
  rng: number;
  t: number;
  phase: Phase;
  phaseEnd: number;
  playStart: number;
  seatCount: number;
  options: GameOptions;
  players: PlayerState[];
  volleys: Volley[];
  boxes: Box[];
  /** 🐕 개가 있는 문 (−1 = 없음) */
  dogDoor: number;
  parcels: Parcel[];
  events: GameEvent[];
  nextId: number;
  nextEventId: number;
  level: number;
  rush: boolean;
  nextAmbientAt: number;
  nextBoxAt: number;
  ranks: number[] | null;
  winner: number;
}

export interface SeatSpec {
  bot: boolean;
  level: number;
}

export function rnd(s: { rng: number }): number {
  s.rng = (Math.imul(s.rng, 1103515245) + 12345) | 0;
  return ((s.rng >>> 8) & 0xffffff) / 0x1000000;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function emptyStats(): PlayerStats {
  return { sent: 0, starsSent: 0, offsetStars: 0, offsets: 0, kos: 0, hits: 0, grazes: 0, picks: 0, delivered: 0, heavy: 0, kg: 0, absents: 0, broken: 0, missed: 0, claims: 0, drinks: 0, walked: 0, containers: 0, bubbles: 0, gusts: 0, gustHits: 0, received: 0, survivedMs: 0 };
}

export function createMatch(seed: number, seats: SeatSpec[], options: Partial<GameOptions> = {}): MatchState {
  const opts = sanitizeOptions({ ...DEFAULT_OPTIONS, ...options });
  const players: PlayerState[] = seats.map((sp, seat) => ({
    seat,
    bot: sp.bot,
    level: sp.level,
    away: false,
    x: W / 2,
    y: H * 0.72,
    focus: false,
    hp: opts.hp,
    maxHp: opts.hp,
    stars: 0,
    graze: 0,
    bubble: 1,
    bubbleAt: 0,
    gustReadyAt: 0,
    invulnUntil: 0,
    alive: true,
    outAt: 0,
    target: -1,
    lastHitFrom: -1,
    carry: [],
    dwell: 0,
    drinkUntil: 0,
    miss: 0,
    stats: emptyStats(),
  }));
  return {
    v: 2,
    seed,
    rng: seed | 0 || 1,
    t: 0,
    phase: "intro",
    phaseEnd: INTRO_MS,
    playStart: INTRO_MS,
    seatCount: seats.length,
    options: opts,
    players,
    volleys: [],
    boxes: [],
    dogDoor: -1,
    parcels: [],
    events: [],
    nextId: 1,
    nextEventId: 1,
    level: 0,
    rush: false,
    nextAmbientAt: INTRO_MS + 1400,
    nextBoxAt: INTRO_MS + 300,
    ranks: null,
    winner: -1,
  };
}

function emit(s: MatchState, e: EventBody) {
  s.events.push({ id: s.nextEventId++, at: Math.round(s.t), ...e } as GameEvent);
}

export const playMs = (s: Pick<MatchState, "t" | "playStart">) => Math.max(0, s.t - s.playStart);
export const aliveCount = (s: MatchState) => s.players.filter((p) => p.alive).length;
export const invulnerable = (p: PlayerState, t: number) => t < p.invulnUntil;

/** 자동 표적: 살아 있는 상대 중 체력 많은 → ⭐ 많이 든 → 내 다음 자리 */
export function autoTarget(s: MatchState, seat: number): number {
  let best = -1;
  let bestKey = -Infinity;
  for (let i = 1; i < s.seatCount; i++) {
    const q = s.players[(seat + i) % s.seatCount];
    if (!q.alive) continue;
    const key = q.hp * 100 + q.stars * 10 - i * 0.01;
    if (key > bestKey) {
      bestKey = key;
      best = q.seat;
    }
  }
  return best;
}

export function targetOf(s: MatchState, seat: number): number {
  const p = s.players[seat];
  const tg = p?.target ?? -1;
  if (tg >= 0 && tg !== seat && s.players[tg]?.alive) return tg;
  return autoTarget(s, seat);
}

/* ── 📦 배송 업무 (룰북 §5) ─────────────────────────────────────────── */

/** 걸음 배율: 든 짐의 무게 × 폭염. 🥤 음료수를 마시면 둘 다 무시 (화면 쪽 예측도 같은 함수) */
export function speedK(p: Pick<PlayerState, "carry" | "drinkUntil">, s: Pick<MatchState, "level" | "rush" | "t">, t = s.t): number {
  if (t < p.drinkUntil) return DRINK_K;
  let k = 1;
  for (const b of p.carry) k -= BOXES[b.kind].slow;
  if (sceneOf(s).id === "heat") k *= 0.86;
  return Math.max(MIN_SPEED_K, k);
}

/** 문 앞에서 내려놓는 데 걸리는 시간 */
export const dropMs = (s: Pick<MatchState, "level" | "rush">, door: number) => (door !== LOCKER && sceneOf(s).id === "stairs" ? STAIRS_MS : DROP_MS);

/** 지금 선 자리에서 내려놓을 수 있는 짐 (carry 번호, 없으면 −1) */
export function dropIndex(carry: Carried[], x: number, y: number): number {
  for (let i = 0; i < carry.length; i++) {
    const d = DOORS[carry[i].door];
    if (Math.hypot(d.x - x, d.y - y) <= DOOR_R) return i;
  }
  return -1;
}

function pickKind(s: MatchState): BoxKind {
  const r = rnd(s);
  // 야간·특수기에는 무거운 짐이 많다
  const water = s.rush ? 0.26 : 0.16;
  if (r < water) return "water";
  if (r < water + 0.14) return "fresh";
  if (r < water + 0.27) return "fragile";
  return r < water + 0.27 + (0.73 - water) / 2 ? "small" : "box";
}

/** 상자 한 개를 모든 구역의 같은 자리에 (같은 순간 같은 일감) */
function spawnBoxes(s: MatchState) {
  const scene = sceneOf(s).id;
  const x = Math.round(68 + rnd(s) * (W - 136));
  const y = Math.round(scene === "sort" ? 44 + rnd(s) * 60 : 56 + rnd(s) * 150);
  const kind = pickKind(s);
  const door = Math.floor(rnd(s) * LOCKER);
  const absent = rnd(s) < ABSENT_P;
  const life = BOX_LIFE_MS * (scene === "rain" ? 0.65 : 1);
  const cap = MAX_FIELD_BOXES + (s.rush ? 1 : 0);
  for (const p of s.players) {
    if (!p.alive || s.boxes.filter((b) => b.seat === p.seat).length >= cap) continue;
    s.boxes.push({ id: s.nextId++, seat: p.seat, x, y, until: Math.round(s.t + life), kind, door, absent, freshUntil: kind === "fresh" ? Math.round(s.t + FRESH_MS) : 0 });
  }
}

/** 시간이 다 된 상자 = 미배송. CLAIM_AT개 쌓이면 📞 클레임 탄막이 내 구역에 온다 */
function expireBoxes(s: MatchState) {
  const gone = s.boxes.filter((b) => b.until <= s.t);
  if (!gone.length) return;
  s.boxes = s.boxes.filter((b) => b.until > s.t);
  for (const b of gone) {
    const p = s.players[b.seat];
    if (!p.alive) continue;
    p.miss++;
    p.stats.missed++;
    if (p.miss < CLAIM_AT) {
      emit(s, { k: "miss", s: p.seat, n: p.miss });
      continue;
    }
    p.miss = 0;
    p.stats.claims++;
    emit(s, { k: "claim", s: p.seat });
    const sp = PACE[s.options.pace].speed;
    const o = edgePoint(rnd(s));
    addVolley(s, p.seat, CLAIM_FROM, "fan", s.t + TELEGRAPH_MS, o.x, o.y, aimAt(o, p), 6, 118 * sp, 3, Math.floor(rnd(s) * 1e9) + 1);
    addVolley(s, p.seat, CLAIM_FROM, "ring", s.t + TELEGRAPH_MS + 500, W / 2, 60, rnd(s) * 6.28, 13, 96 * sp, 2, Math.floor(rnd(s) * 1e9) + 1);
  }
}

/** 문 앞에 충분히 서 있었으면 내려놓는다 (사람·봇 똑같이 방장이 판정) */
function workDoor(s: MatchState, p: PlayerState, dtMs: number) {
  const i = dropIndex(p.carry, p.x, p.y);
  if (i < 0) {
    p.dwell = 0;
    return;
  }
  p.dwell += dtMs;
  if (p.dwell < dropMs(s, p.carry[i].door)) return;
  p.dwell = 0;
  dropBox(s, p, i);
}

export function dropBox(s: MatchState, p: PlayerState, i: number) {
  const b = p.carry[i];
  if (!b) return;
  const door = b.door;
  if (b.absent) {
    // 부재중 → 같은 짐을 다시 들고 무인 택배함으로
    b.absent = false;
    b.door = LOCKER;
    p.stats.absents++;
    emit(s, { k: "absent", s: p.seat, door });
  } else {
    p.carry.splice(i, 1);
    const info = BOXES[b.kind];
    const n = b.kind === "fresh" && s.t > b.freshUntil ? 1 : info.stars;
    p.stars = Math.min(MAX_STARS, p.stars + n);
    p.stats.delivered++;
    p.stats.kg += info.kg;
    if (b.kind === "water") p.stats.heavy++;
    emit(s, { k: "deliver", s: p.seat, door, kind: b.kind, n });
    if (p.stats.delivered % DRINK_EVERY === 0) {
      p.drinkUntil = Math.round(s.t + DRINK_MS);
      p.stats.drinks++;
      emit(s, { k: "drink", s: p.seat });
    }
  }
  if (door === s.dogDoor) {
    const d = DOORS[door];
    const o = { x: door % 2 ? W + 6 : -6, y: d.y };
    addVolley(s, p.seat, DOG_FROM, "fan", s.t + TELEGRAPH_MS, o.x, o.y, aimAt(o, p), 5, 112 * PACE[s.options.pace].speed, 1, Math.floor(rnd(s) * 1e9) + 1);
    emit(s, { k: "dog", s: p.seat });
  }
}

/* ── 사람 입력 ───────────────────────────────────────────────────────── */

export interface PlayerInput {
  x: number;
  y: number;
  focus: boolean;
  /** 맞은 횟수 (누적) */
  hits: number;
  /** 마지막으로 맞은 탄을 보낸 사람 */
  hf: number;
  /** 스침 (누적) */
  grazes: number;
  /** 최근 든 상자 id들 */
  picks: number[];
  /** 발송 버튼 누른 횟수 (누적) */
  send: number;
  /** 뽁뽁이 누른 횟수 (누적) */
  bubble: number;
  /** 👻 유령 돌풍 누른 횟수 (누적, 탈락 뒤) */
  gust: number;
  target: number;
}

export function idleInput(): PlayerInput {
  return { x: -1, y: -1, focus: false, hits: 0, hf: -1, grazes: 0, picks: [], send: 0, bubble: 0, gust: 0, target: -1 };
}

export interface BotMemory {
  nextThinkAt: number;
  mx: number;
  my: number;
  focus: boolean;
  sendAt: number;
  /** 이번에 모으려는 ⭐ 수 */
  holdTo: number;
  grazed: Set<number>;
  hidden: Set<number>;
}

export interface HostRuntime {
  state: MatchState;
  seen: { hits: number; grazes: number; send: number; bubble: number; gust: number }[];
  posAt: number[];
  acc: number;
  bots: BotMemory[];
  think: ((rt: HostRuntime, seat: number) => void) | null;
  botRng: { rng: number };
  scratch: LiveBullet[];
}

/** −1 = 아직 그 사람 입력을 못 받음 → 첫 입력의 누적값을 기준으로 잡는다 (재시작·방장 승계 때 옛 누적값이 한꺼번에 처리되지 않게) */
const freshSeen = () => ({ hits: -1, grazes: -1, send: -1, bubble: -1, gust: -1 });
export const freshBot = (): BotMemory => ({ nextThinkAt: 0, mx: 0, my: 0, focus: false, sendAt: 0, holdTo: 0, grazed: new Set(), hidden: new Set() });

export function createHost(state: MatchState, think: HostRuntime["think"] = null): HostRuntime {
  const n = state.seatCount;
  return {
    state,
    seen: Array.from({ length: n }, freshSeen),
    posAt: Array(n).fill(0),
    acc: 0,
    bots: Array.from({ length: n }, freshBot),
    think,
    botRng: { rng: (state.seed ^ 0x5bd1e995) | 0 },
    scratch: [],
  };
}

export function applyInput(rt: HostRuntime, seat: number, inp: Partial<PlayerInput> | null | undefined) {
  if (!inp || !Number.isInteger(seat) || seat < 0 || seat >= rt.state.seatCount) return;
  const s = rt.state;
  const p = s.players[seat];
  if (p.bot) return;
  const seen = rt.seen[seat];
  if (seen.hits < 0) {
    // 다시 들어온 사람의 첫 입력: 누적값을 기준으로 잡기만 한다
    seen.hits = Number(inp.hits) || 0;
    seen.grazes = Number(inp.grazes) || 0;
    seen.send = Number(inp.send) || 0;
    seen.bubble = Number(inp.bubble) || 0;
    seen.gust = Number(inp.gust) || 0;
  }
  const x = Number(inp.x);
  const y = Number(inp.y);
  if (p.alive && Number.isFinite(x) && Number.isFinite(y) && x >= 0 && s.phase !== "gameOver") {
    const dt = clamp((s.t - rt.posAt[seat]) / 1000, 0.02, 0.5);
    const lim = SPEED * 1.6 * dt + 20;
    const tx = clamp(x, EDGE, W - EDGE);
    const ty = clamp(y, EDGE, H - EDGE);
    const d = Math.hypot(tx - p.x, ty - p.y);
    if (s.phase === "play") p.stats.walked += Math.min(d, lim);
    if (d <= lim) {
      p.x = tx;
      p.y = ty;
    } else {
      p.x += ((tx - p.x) / d) * lim;
      p.y += ((ty - p.y) / d) * lim;
    }
    rt.posAt[seat] = s.t;
  }
  p.focus = !!inp.focus;
  const tg = Number(inp.target);
  if (Number.isInteger(tg) && tg >= -1 && tg < s.seatCount && tg !== seat) p.target = tg;
  const gu = Number(inp.gust) || 0;
  if (gu > seen.gust) {
    seen.gust = gu;
    ghostGust(s, seat);
  }
  if (s.phase !== "play" || !p.alive) {
    // 탈락했거나 시작 전 — 누적값만 따라간다 (돌아와서 한꺼번에 처리되지 않게)
    seen.hits = Math.max(seen.hits, Number(inp.hits) || 0);
    seen.grazes = Math.max(seen.grazes, Number(inp.grazes) || 0);
    seen.send = Math.max(seen.send, Number(inp.send) || 0);
    seen.bubble = Math.max(seen.bubble, Number(inp.bubble) || 0);
    return;
  }
  const hits = Number(inp.hits) || 0;
  if (hits > seen.hits) {
    seen.hits = hits;
    // 방장 시계로 무적이 300ms 넘게 남았으면 같은 피격의 중복 보고로 본다
    if (s.t >= p.invulnUntil - 300) hitPlayer(s, p, Number.isInteger(inp.hf) ? Number(inp.hf) : -1);
  }
  const gz = Number(inp.grazes) || 0;
  if (gz > seen.grazes) {
    addGraze(s, p, Math.min(12, gz - seen.grazes));
    seen.grazes = gz;
  }
  if (Array.isArray(inp.picks)) for (const id of inp.picks.slice(0, 6)) pickBox(s, p, Number(id), 70);
  const sn = Number(inp.send) || 0;
  if (sn > seen.send) {
    seen.send = sn;
    sendParcel(s, seat);
  }
  const bb = Number(inp.bubble) || 0;
  if (bb > seen.bubble) {
    seen.bubble = bb;
    popBubble(s, seat);
  }
}

/** 사람이 나가면 봇이 대신, 돌아오면 돌려준다 */
export function setAway(rt: HostRuntime, seat: number, away: boolean) {
  const p = rt.state.players[seat];
  if (!p) return;
  if (away && !p.bot) {
    p.bot = true;
    p.away = true;
    p.level = Math.max(p.level, 6);
    rt.bots[seat] = freshBot();
  } else if (!away && p.away) {
    p.bot = false;
    p.away = false;
    // 돌아온 기기의 누적값은 0일 수도, 예전보다 클 수도 있다 → 첫 입력을 기준으로만 삼는다
    rt.seen[seat] = freshSeen();
    rt.posAt[seat] = rt.state.t;
  }
}

/* ── 행동 ────────────────────────────────────────────────────────────── */

export function hitPlayer(s: MatchState, p: PlayerState, from: number) {
  if (!p.alive || s.phase !== "play" || invulnerable(p, s.t - 1)) return;
  p.hp -= 1;
  p.stats.hits++;
  p.stars = Math.floor(p.stars / 2);
  p.invulnUntil = s.t + INVULN_MS;
  // 🏺 파손주의는 전부, 없으면 맨 위 상자 하나가 떨어져 깨진다
  if (p.carry.length) {
    const before = p.carry.length;
    const kept = p.carry.filter((b) => b.kind !== "fragile");
    p.carry = kept.length < before ? kept : p.carry.slice(0, -1);
    p.dwell = 0;
    p.stats.broken += before - p.carry.length;
    emit(s, { k: "broken", s: p.seat, n: before - p.carry.length });
  }
  if (from >= 0 && from < s.seatCount && from !== p.seat) p.lastHitFrom = from;
  const g = ghostSeatOf(from);
  if (g >= 0 && g < s.seatCount && g !== p.seat && !s.players[g].alive) s.players[g].stats.gustHits++;
  emit(s, { k: "hit", s: p.seat, from });
  if (p.hp <= 0) knockOut(s, p);
}

function knockOut(s: MatchState, p: PlayerState) {
  p.hp = 0;
  p.alive = false;
  p.outAt = s.t;
  p.gustReadyAt = s.t + GUST_FIRST_MS;
  p.stats.survivedMs = Math.round(playMs(s));
  const by = p.lastHitFrom;
  if (by >= 0 && s.players[by]) s.players[by].stats.kos++;
  const rank = aliveCount(s) + 1;
  p.stars = 0;
  p.carry = [];
  p.dwell = 0;
  s.boxes = s.boxes.filter((b) => b.seat !== p.seat);
  if (!s.ranks) s.ranks = s.players.map(() => 0);
  s.ranks[p.seat] = rank;
  // 이 사람에게 가던 택배는 사라진다
  s.parcels = s.parcels.filter((q) => q.to !== p.seat);
  emit(s, { k: "out", s: p.seat, by, rank });
}

export function addGraze(s: MatchState, p: PlayerState, n: number) {
  if (n <= 0) return;
  p.stats.grazes += n;
  p.graze += n;
  while (p.graze >= GRAZE_PER_STAR) {
    p.graze -= GRAZE_PER_STAR;
    if (p.stars < MAX_STARS) {
      p.stars++;
      emit(s, { k: "grazeStar", s: p.seat });
    }
  }
  if (p.stars >= MAX_STARS) p.graze = Math.min(p.graze, GRAZE_PER_STAR - 1);
}

export function pickBox(s: MatchState, p: PlayerState, id: number, slack = 0): boolean {
  if (!p.alive || p.carry.length >= MAX_CARRY) return false;
  const i = s.boxes.findIndex((b) => b.id === id && b.seat === p.seat);
  if (i < 0) return false;
  const b = s.boxes[i];
  if (Math.hypot(b.x - p.x, b.y - p.y) > PICK_R + slack) return false;
  s.boxes.splice(i, 1);
  p.carry.push({ id: b.id, kind: b.kind, door: b.door, absent: b.absent, freshUntil: b.freshUntil });
  p.stats.picks++;
  emit(s, { k: "pick", s: p.seat, kind: b.kind, door: b.door });
  return true;
}

/** 발송 가능한가 (화면 쪽 예측에도 쓴다) */
export const canSend = (p: PlayerState, phase: Phase, solo = false) => phase === "play" && p.alive && (solo ? p.stars >= SOLO_BUBBLE_COST && p.bubble < 1 : p.stars >= 1);

/**
 * ⭐ 전부 발송 (룰북 §5). 나에게 오는 중인 택배가 있으면 먼저 그만큼 지우고(상쇄·반송),
 * 남은 ⭐만 표적에게 간다.
 */
export function sendParcel(s: MatchState, seat: number): boolean {
  const p = s.players[seat];
  const solo = s.seatCount === 1;
  if (!p || !canSend(p, s.phase, solo)) return false;
  if (solo) {
    // 혼자 버티기: 보낼 상대가 없으니 ⭐로 뽁뽁이를 다시 채운다
    p.stars -= SOLO_BUBBLE_COST;
    p.bubble = 1;
    emit(s, { k: "refill", s: seat });
    return true;
  }
  const used = p.stars;
  let w = powerOf(used);
  p.stars = 0;
  const incoming = s.parcels.filter((q) => q.to === seat).sort((a, b) => a.arriveAt - b.arriveAt);
  let cancelled = 0;
  let lastFrom = -1;
  for (const q of incoming) {
    if (w <= 0) break;
    const c = Math.min(w, q.weight);
    q.weight -= c;
    w -= c;
    cancelled += c;
    lastFrom = q.from;
  }
  if (cancelled > 0) {
    s.parcels = s.parcels.filter((q) => q.weight > 0);
    p.stats.offsets++;
    p.stats.offsetStars += cancelled;
    emit(s, { k: "offset", s: seat, n: cancelled, from: lastFrom });
  }
  if (w <= 0) return true;
  const to = targetOf(s, seat);
  if (to < 0) return true;
  s.parcels.push({ id: s.nextId++, from: seat, to, weight: w, sentAt: s.t, arriveAt: s.t + ARRIVE_MS });
  p.stats.sent++;
  p.stats.starsSent += w;
  if (used >= MAX_STARS) p.stats.containers++;
  emit(s, { k: "send", s: seat, to, weight: w });
  return true;
}

export const canBubble = (p: PlayerState, phase: Phase) => phase === "play" && p.alive && p.bubble > 0;

/** 🫧 뽁뽁이: 내 마당에 지금 나와 있는 탄을 전부 지우고 잠깐 무적 (한 판 1번) */
export function popBubble(s: MatchState, seat: number): boolean {
  const p = s.players[seat];
  if (!p || !canBubble(p, s.phase)) return false;
  p.bubble--;
  p.bubbleAt = s.t;
  p.invulnUntil = Math.max(p.invulnUntil, s.t + BUBBLE_INVULN_MS);
  p.stats.bubbles++;
  emit(s, { k: "bubble", s: seat });
  return true;
}

/** 탈락한 사람이 지금 👻 유령 돌풍을 쓸 수 있나 (화면 예측에도 쓴다) */
export const canGust = (p: PlayerState, s: Pick<MatchState, "phase" | "t">) => s.phase === "play" && !p.alive && s.t >= p.gustReadyAt;

/**
 * 👻 유령 돌풍 (룰북 §7): 탈락한 사람이 10초마다, 살아 있는 **모두의** 마당에 같은 탄 비를 내린다.
 * 특정인을 돕거나 노릴 수 없어서 킹메이킹이 없고, 막판을 앞당겨 기다림이 줄어든다.
 */
export function ghostGust(s: MatchState, seat: number): boolean {
  const p = s.players[seat];
  if (!p || !canGust(p, s)) return false;
  p.gustReadyAt = s.t + GUST_CD_MS;
  p.stats.gusts++;
  const seed = Math.floor(rnd(s) * 1e9) + 1;
  const sp = 96 * PACE[s.options.pace].speed;
  for (const q of s.players) if (q.alive) addVolley(s, q.seat, ghostFrom(seat), "rain", s.t + TELEGRAPH_MS, 0, 0, 0, 6, sp, 1, seed);
  emit(s, { k: "gust", s: seat });
  return true;
}

/* ── 탄막 만들기 ─────────────────────────────────────────────────────── */

function addVolley(s: MatchState, seat: number, from: number, kind: VolleyKind, t0: number, x: number, y: number, a: number, n: number, sp: number, w: number, seed: number) {
  s.volleys.push({ id: s.nextId++, seat, from, kind, t0: Math.round(t0), x: Math.round(x), y: Math.round(y), a: Math.round(a * 1000) / 1000, n, sp: Math.round(sp), w, seed });
}

/** 가장자리 한 점 (u: 0~1 둘레 위치) */
function edgePoint(u: number): { x: number; y: number } {
  const q = ((u % 1) + 1) % 1;
  const side = Math.floor(q * 4);
  const f = q * 4 - side;
  if (side === 0) return { x: 20 + f * (W - 40), y: -6 };
  if (side === 1) return { x: W + 6, y: 20 + f * (H - 40) };
  if (side === 2) return { x: W - 20 - f * (W - 40), y: H + 6 };
  return { x: -6, y: H - 20 - f * (H - 40) };
}

const aimAt = (o: { x: number; y: number }, p: { x: number; y: number }) => Math.atan2(p.y - o.y, p.x - o.x);

/** 기본 탄막 한 번 (모든 마당에 같은 모양·같은 시각·같은 발사 지점, 조준만 각자) */
function ambientPulse(s: MatchState) {
  const L = s.level;
  const pace = PACE[s.options.pace];
  const spk = pace.speed * (s.rush ? 1.15 : 1);
  const kinds: VolleyKind[] = ["rain", "fan"];
  if (L >= 1) kinds.push("ring");
  if (L >= 2) kinds.push("wall");
  if (L >= 3) kinds.push("laser");
  if (L >= 4) kinds.push("spiral");
  // 현장 상황: 소나기엔 비, 퇴근길엔 차량 행렬이 잦다
  const scene = sceneOf(s).id;
  if (scene === "rain") kinds.push("rain", "rain", "rain");
  if (scene === "traffic") kinds.push("wall", "wall", "wall");
  const kind = kinds[Math.floor(rnd(s) * kinds.length)];
  const seed = Math.floor(rnd(s) * 1e9) + 1;
  const u = rnd(s);
  const inner = { x: 40 + rnd(s) * (W - 80), y: 30 + rnd(s) * 70 };
  const wallDir = [0, Math.PI / 2, Math.PI, -Math.PI / 2][Math.floor(rnd(s) * 4)];
  const t0 = s.t + (kind === "laser" ? LASER_WARN_MS : TELEGRAPH_MS);
  for (const p of s.players) {
    if (!p.alive) continue;
    switch (kind) {
      case "rain":
        addVolley(s, p.seat, -1, "rain", t0, 0, 0, 0, 5 + L, (90 + 6 * L) * spk, 1, seed);
        break;
      case "fan": {
        const o = edgePoint(u);
        addVolley(s, p.seat, -1, "fan", t0, o.x, o.y, aimAt(o, p), 3 + Math.min(4, Math.floor(L / 2)), (100 + 5 * L) * spk, 2 + (L >= 3 ? 1 : 0), seed);
        break;
      }
      case "ring":
        addVolley(s, p.seat, -1, "ring", t0, inner.x, inner.y, u * 6.28, 9 + L, (82 + 4 * L) * spk, L >= 4 ? 2 : 1, seed);
        break;
      case "wall":
        addVolley(s, p.seat, -1, "wall", t0, 0, 0, wallDir, 13, (78 + 4 * L) * spk, Math.max(2, 4 - Math.floor(L / 3)), seed);
        break;
      case "laser": {
        const o = edgePoint(u);
        addVolley(s, p.seat, -1, "laser", t0, o.x, o.y, aimAt(o, p), 6, 0, 1, seed);
        break;
      }
      case "spiral":
        addVolley(s, p.seat, -1, "spiral", t0, inner.x, inner.y, u * 6.28, 16 + 2 * L, (78 + 3 * L) * spk, 2, seed);
        break;
    }
  }
}

export const ambientPeriod = (s: Pick<MatchState, "level" | "rush" | "options">) => Math.max(850, 2700 - 190 * s.level) * PACE[s.options.pace].period * (s.rush ? 0.62 : 1);

/** 도착한 택배 → 받는 사람 마당에 탄막 (무게별 모양, 룰북 §5 표) */
export function deliver(s: MatchState, q: Parcel) {
  const p = s.players[q.to];
  if (!p || !p.alive) return;
  p.stats.received++;
  emit(s, { k: "arrive", s: q.to, from: q.from, weight: q.weight });
  const seed = () => Math.floor(rnd(s) * 1e9) + 1;
  const t0 = s.t + TELEGRAPH_MS;
  const o = edgePoint(rnd(s));
  const o2 = edgePoint(rnd(s));
  const inner = { x: 50 + rnd(s) * (W - 100), y: 40 + rnd(s) * 60 };
  const wallDir = [0, Math.PI / 2, Math.PI, -Math.PI / 2][Math.floor(rnd(s) * 4)];
  const w = Math.min(MAX_POWER, q.weight);
  const f = q.from;
  const ring = (at: number, n: number, sp: number, waves: number) => addVolley(s, p.seat, f, "ring", at, inner.x, inner.y, rnd(s) * 6.28, n, sp, waves, seed());
  const fan = (at: number, n: number, sp: number, waves: number) => addVolley(s, p.seat, f, "fan", at, o.x, o.y, aimAt(o, p), n, sp, waves, seed());
  const wall = (at: number) => addVolley(s, p.seat, f, "wall", at, 0, 0, wallDir, 13, 108, 3, seed());
  if (w === 1) fan(t0, 6, 135, 2);
  else if (w === 2) fan(t0, 7, 140, 3);
  else if (w === 3) {
    ring(t0, 14, 115, 2);
    wall(t0 + 700);
  } else if (w === 4) {
    ring(t0, 16, 118, 3);
    wall(t0 + 900);
  } else if (w === 5) {
    ring(t0, 16, 120, 3);
    fan(t0 + 600, 7, 138, 2);
    wall(t0 + 1100);
  } else {
    addVolley(s, p.seat, f, "spiral", t0, inner.x, inner.y, rnd(s) * 6.28, w >= 7 ? 64 : 54, 104, 2, seed());
    addVolley(s, p.seat, f, "laser", s.t + 1300, o.x, o.y, aimAt(o, p), 7, 0, 1, seed());
    addVolley(s, p.seat, f, "laser", s.t + 2100, o2.x, o2.y, aimAt(o2, p), 7, 0, 1, seed());
    if (w >= 7) ring(t0 + 1700, 16, 112, 2);
  }
}

/* ── 진행 ────────────────────────────────────────────────────────────── */

export function hostStep(rt: HostRuntime, dtMs: number) {
  rt.acc += Math.min(dtMs, 250);
  while (rt.acc >= STEP_MS) {
    rt.acc -= STEP_MS;
    step(rt);
  }
}

export function step(rt: HostRuntime) {
  const s = rt.state;
  if (s.phase === "gameOver") return;
  s.t += STEP_MS;
  if (s.events.length > 0 && s.events[0].at < s.t - 3000) s.events = s.events.filter((e) => e.at >= s.t - 3000);

  if (rt.think) for (const p of s.players) if (p.bot && p.alive) rt.think(rt, p.seat);
  moveBots(rt, STEP_MS / 1000);

  if (s.phase === "intro") {
    if (s.t >= s.phaseEnd) {
      s.phase = "play";
      s.playStart = s.t;
      emit(s, { k: "go" });
    }
    return;
  }

  const pm = playMs(s);
  const lv = Math.min(8, Math.floor(pm / LEVEL_MS));
  if (lv > s.level) {
    s.level = lv;
    s.dogDoor = sceneOf(s).id === "dog" ? Math.floor(rnd(s) * LOCKER) : -1;
    emit(s, { k: "level", n: lv });
  }
  if (!s.rush && pm >= RUSH_AT_MS) {
    s.rush = true;
    emit(s, { k: "rush" });
  }

  if (s.t >= s.nextAmbientAt) {
    ambientPulse(s);
    s.nextAmbientAt = s.t + ambientPeriod(s);
  }

  if (s.t >= s.nextBoxAt) {
    s.nextBoxAt = s.t + BOX_EVERY_MS * (s.rush ? 0.7 : 1);
    spawnBoxes(s);
  }
  if (s.boxes.length) expireBoxes(s);
  for (const p of s.players) if (p.alive && p.carry.length) workDoor(s, p, STEP_MS);

  // 도착
  if (s.parcels.length) {
    const due = s.parcels.filter((q) => q.arriveAt <= s.t);
    if (due.length) {
      s.parcels = s.parcels.filter((q) => q.arriveAt > s.t);
      for (const q of due) deliver(s, q);
    }
  }

  // 봇 판정 (사람은 자기 기기가 보고)
  for (const p of s.players) if (p.bot && p.alive) botCollide(rt, p);

  // 다 쓴 탄막 치우기
  if (s.volleys.length) s.volleys = s.volleys.filter((v) => expand(v).end > s.t - 200 && s.players[v.seat]?.alive);

  checkEnd(s);
}

function checkEnd(s: MatchState) {
  const alive = s.players.filter((p) => p.alive);
  const solo = s.seatCount === 1;
  const done = solo ? alive.length === 0 : alive.length <= 1;
  const capped = playMs(s) >= HARD_CAP_MS;
  if (!done && !capped) return;
  if (!s.ranks) s.ranks = s.players.map(() => 0);
  if (alive.length) {
    // 남은 사람: 체력 → 보낸 ⭐ 순 (같으면 같은 순위)
    const sorted = [...alive].sort((a, b) => b.hp - a.hp || b.stats.starsSent - a.stats.starsSent);
    sorted.forEach((p, i) => {
      const prev = sorted[i - 1];
      s.ranks![p.seat] = prev && prev.hp === p.hp && prev.stats.starsSent === p.stats.starsSent ? s.ranks![prev.seat] : i + 1;
      p.stats.survivedMs = Math.round(playMs(s));
    });
  }
  s.winner = s.ranks.indexOf(1);
  s.phase = "gameOver";
  s.parcels = [];
  emit(s, { k: "over", winner: s.winner });
}

/* ── 봇 움직임·판정 ──────────────────────────────────────────────────── */

export function movePoint(p: { x: number; y: number }, mx: number, my: number, focus: boolean, dt: number, k = 1) {
  const l = Math.hypot(mx, my);
  if (l < 0.01) return;
  const v = (focus ? FOCUS_SPEED : SPEED * k) * dt;
  p.x = clamp(p.x + (mx / Math.max(1, l)) * v, EDGE, W - EDGE);
  p.y = clamp(p.y + (my / Math.max(1, l)) * v, EDGE, H - EDGE);
}

function moveBots(rt: HostRuntime, dt: number) {
  for (const p of rt.state.players) {
    if (!p.bot || !p.alive) continue;
    const m = rt.bots[p.seat];
    p.focus = m.focus;
    const x0 = p.x;
    const y0 = p.y;
    movePoint(p, m.mx, m.my, m.focus, dt, speedK(p, rt.state));
    if (rt.state.phase === "play") p.stats.walked += Math.hypot(p.x - x0, p.y - y0);
  }
}

function botCollide(rt: HostRuntime, p: PlayerState) {
  const s = rt.state;
  if (s.phase !== "play") return;
  const m = rt.bots[p.seat];
  const bs = liveBullets(s.volleys, p.seat, s.t, p.bubbleAt, rt.scratch);
  const inv = invulnerable(p, s.t);
  let grazes = 0;
  for (const b of bs) {
    if (m.hidden.has(b.key)) continue;
    const d2 = (b.x - p.x) ** 2 + (b.y - p.y) ** 2;
    if (!inv && d2 < (b.r * 0.8 + HIT_R) ** 2) {
      m.hidden.add(b.key);
      hitPlayer(s, p, b.from);
      if (!p.alive) return;
      break;
    }
    if (d2 < GRAZE_R * GRAZE_R && !m.grazed.has(b.key)) {
      m.grazed.add(b.key);
      grazes++;
    }
  }
  if (!invulnerable(p, s.t)) {
    for (const l of liveLasers(s.volleys, p.seat, s.t, p.bubbleAt)) {
      if (laserDist(l, p.x, p.y) < l.hw + HIT_R - 1) {
        hitPlayer(s, p, l.from);
        break;
      }
    }
  }
  if (grazes && p.alive) addGraze(s, p, grazes);
  if (m.grazed.size > 3000) m.grazed.clear();
  if (m.hidden.size > 3000) m.hidden.clear();
  for (const b of s.boxes) if (b.seat === p.seat && Math.hypot(b.x - p.x, b.y - p.y) < PICK_R) {
    pickBox(s, p, b.id);
    break;
  }
}
