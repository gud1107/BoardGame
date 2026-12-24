import { clampFloor, clampWalls, layoutFor, pushOutRect, sizeFor, type Layout, type Slot } from "./arena";

export { sizeFor };
import {
  ACCEL,
  ANGRY_PENALTY,
  BASE_PER_MIN,
  BODY_R,
  CATCH_GRACE_MS,
  CATCH_R,
  CAT_R,
  CAT_SPEED,
  CHEF_BURN_EXTRA_MS,
  CHEF_COOK,
  CHOP_MS,
  COOKER_INFO,
  COUNTDOWN_MS,
  CRATE_KINDS,
  CUTTABLE,
  DASH_CD_MS,
  DASH_MS,
  DASH_SPEED,
  DIRTY_RETURN_MS,
  DISH_INFO,
  DRAG,
  EAT_MS,
  EXTINGUISH_MS,
  FIRE_AFTER_MS,
  FIRE_PENALTY,
  FIRE_SPREAD_MS,
  FIRST_GUEST_MS,
  FLOOR_REACH,
  GROUP_BONUS,
  GROUP_PATIENCE,
  HOLD_AHEAD,
  INCIDENT_EVERY_MS,
  INCIDENT_FIRST_MS,
  INCIDENT_INFO,
  INCIDENT_KINDS,
  LAND_SNAP,
  LEVEL_INFO,
  MENU_EARLY,
  MENU_LATE,
  PLATE_MULT,
  REACH,
  RESTITUTION,
  ROLES,
  SERVER_DASH_CD_MS,
  SERVER_SPEED,
  SERVER_TIP,
  SERVE_R,
  SPRAY_RANGE,
  STEP_MS,
  TABLE_CLEAR_MS,
  THROW_MIN,
  THROW_RANGE,
  THROW_SPEED,
  TIP_RATE,
  TV_RATE,
  WASH_MS,
  WET_ACCEL,
  WET_DRAG,
  peopleFactor,
  ramp,
  sanitizeOptions,
  starTargets,
  type CookerKind,
  type DishId,
  type GameOptions,
  type IncidentKind,
  type IngKind,
  type Need,
  type Role,
} from "./data";

/**
 * 포장마차 대소동 시뮬레이션 — 방장 기기만 돌린다(손님 기기는 스냅샷을 그린다). 룰북 §3~§9.
 *
 * `MatchState`는 그대로 JSON 스냅샷이 되도록 순수 데이터만 담는다(물건·칸·테이블·고양이까지).
 * 그래서 방장이 나가도 손님 하나가 마지막 스냅샷으로 `createHost`를 다시 불러 판을 이어갈 수 있다.
 * 난수는 상태 안의 `rng`(mulberry32)만 쓴다 — 같은 입력이면 같은 결과.
 *
 * 한 스텝(1/60초): 봇 생각 → 조작(잡기·놓기·던지기·돌진) → 작업(손질·설거지·소화) → 몸 이동 → 몸끼리 부딪힘 →
 * 든 물건 따라오기 → 서빙 → 날아가는 재료 → 조리(익음·탐·불·번짐) → 접시 반납 → 테이블(먹기·화남) → 손님 오기 →
 * 🐈 고양이 → 🚨 사건 → 시간 끝.
 */

export type Phase = "countdown" | "work" | "gameOver";
export type MoveKind = "none" | "dash";
export type Act = "none" | "chop" | "wash" | "spray";
export type ItemKind = IngKind | "plate" | "ext" | "trash";
export type CookState = "idle" | "cooking" | "done" | "burnt" | "fire";

export interface PlayerStats {
  serves: number;
  serveValue: number;
  tips: number;
  chops: number;
  washes: number;
  /** 마지막 재료를 넣어 조리를 시작시킨 횟수 */
  cooks: number;
  /** 접시에 담은 횟수 */
  plated: number;
  extinguished: number;
  /** 🎯 던져서 기구에 골인 */
  goals: number;
  throws: number;
  catches: number;
  /** 🐈 고양이 쫓아냄 */
  catChases: number;
  dashes: number;
  trashed: number;
  bestStreak: number;
}

const zeroStats = (): PlayerStats => ({
  serves: 0,
  serveValue: 0,
  tips: 0,
  chops: 0,
  washes: 0,
  cooks: 0,
  plated: 0,
  extinguished: 0,
  goals: 0,
  throws: 0,
  catches: 0,
  catChases: 0,
  dashes: 0,
  trashed: 0,
  bestStreak: 0,
});

/** 이 안에 다음 서빙을 하면 연속 */
export const STREAK_MS = 9000;

export interface PlayerState {
  seat: number;
  bot: boolean;
  lv: number;
  away: boolean;
  role: Role;
  x: number;
  z: number;
  vx: number;
  vz: number;
  face: number;
  move: MoveKind;
  moveUntil: number;
  dashCdAt: number;
  /** 들고 있는 물건 id (없으면 -1) */
  hold: number;
  act: Act;
  /** 작업 중인 칸 (-1 = 없음) */
  actSlot: number;
  score: number;
  streak: number;
  lastServeAt: number;
  warnAt: number;
  stats: PlayerStats;
}

export interface Item {
  id: number;
  kind: ItemKind;
  /** 썬 재료 */
  cut: boolean;
  /** 접시에 담긴 것 (접시만) */
  food: DishId | "burnt" | null;
  where: "held" | "slot" | "floor" | "air" | "cat" | "gone";
  slot: number;
  holder: number;
  x: number;
  z: number;
  air: { x0: number; z0: number; x1: number; z1: number; at: number; until: number; by: number } | null;
  lastBy: number;
}

export interface SlotState {
  /** 칸 위에 놓인 물건 (-1) — 조리대·도마·소화기 걸이 */
  item: number;
  /** 도마: 손질 진행 ms / 개수대: 설거지 진행 ms / 기구: 익은 정도 ms */
  prog: number;
  /** 기구: 들어간 재료 */
  contents: Need[];
  cs: CookState;
  /** 다 익은 뒤 지난 ms */
  over: number;
  /** 탄 뒤 지난 ms */
  fireT: number;
  /** 남은 불 (ms 분사) */
  fireHp: number;
  spreadT: number;
  /** 🍳 불맛 장인이 마지막 재료를 넣음 */
  chef: boolean;
  /** 개수대: 더러운 접시 / 접시 선반: 깨끗한 접시 */
  dirty: number;
  clean: number;
  /** 📦 재료 품절 */
  soldOut: boolean;
  lastBy: number;
}

export interface TableState {
  state: "empty" | "wait" | "eat" | "leave";
  dishes: DishId[];
  served: boolean[];
  group: boolean;
  at: number;
  patienceMs: number;
  deadline: number;
  /** 먹기 끝 / 비우기 끝 */
  until: number;
  /** 손님 생김새 씨앗 */
  guest: number;
  /** 이 테이블에서 받은 매출 */
  earned: number;
  /** 마지막 손님 기분 (그림용): 1 웃음, -1 화남 */
  mood: number;
}

export interface Incident {
  k: IncidentKind;
  at: number;
  until: number;
  /** 📦 품절 칸 */
  slot: number;
}

export interface Cat {
  x: number;
  z: number;
  tx: number;
  tz: number;
  phase: "in" | "out";
  /** 노리는 칸 */
  slot: number;
  item: number;
  face: number;
}

export type GameEvent = { id: number; at: number } & (
  | { k: "go" }
  | { k: "guest"; t: number; dishes: DishId[]; group: boolean }
  | { k: "grab"; s: number; item: number; kind: ItemKind; from: "crate" | "slot" | "floor" | "rack" | "cooker"; x: number; z: number }
  | { k: "put"; s: number; slot: number; kind: ItemKind; x: number; z: number }
  | { k: "drop"; s: number; kind: ItemKind; x: number; z: number }
  | { k: "insert"; s: number; slot: number; ing: IngKind; cut: boolean; start: boolean; x: number; z: number }
  | { k: "cookDone"; slot: number; dish: DishId; x: number; z: number }
  | { k: "burnt"; slot: number; dish: DishId; fire: boolean; x: number; z: number }
  | { k: "fire"; slot: number; x: number; z: number; spread: boolean }
  | { k: "out"; s: number; slot: number; x: number; z: number }
  | { k: "plate"; s: number; slot: number; dish: DishId | "burnt"; x: number; z: number }
  | { k: "serve"; s: number; t: number; dish: DishId; v: number; tip: number; done: boolean; streak: number; x: number; z: number }
  | { k: "angry"; t: number; x: number; z: number }
  | { k: "leave"; t: number; x: number; z: number }
  | { k: "chopped"; s: number; slot: number; ing: IngKind; x: number; z: number }
  | { k: "washed"; s: number; x: number; z: number; left: number }
  | { k: "dirty"; n: number }
  | { k: "trash"; s: number; kind: ItemKind; x: number; z: number }
  | { k: "throw"; s: number; item: number; kind: ItemKind; x: number; z: number; tx: number; tz: number }
  | { k: "catch"; s: number; item: number; from: number; x: number; z: number }
  | { k: "land"; item: number; x: number; z: number }
  | { k: "goal"; s: number; slot: number; x: number; z: number }
  | { k: "eggBreak"; x: number; z: number }
  | { k: "blocked"; s: number; why: BlockWhy }
  | { k: "dash"; s: number }
  | { k: "bump"; a: number; b: number; x: number; z: number; p: number }
  | { k: "incident"; e: IncidentKind; a: number }
  | { k: "incidentEnd"; e: IncidentKind }
  | { k: "catSteal"; kind: ItemKind; x: number; z: number }
  | { k: "catDrop"; s: number; x: number; z: number }
  | { k: "catGone"; stolen: boolean }
  | { k: "star"; n: number }
  | { k: "over" }
);

export type BlockWhy = "wrongTable" | "needPlate" | "noPlate" | "wrongIng" | "soldOut" | "busy" | "fire" | "noThrow" | "cooking" | "notEmpty" | "dirtyPlate";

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
  workStart: number;
  workEnd: number;
  items: Item[];
  itemSeq: number;
  slots: SlotState[];
  tables: TableState[];
  players: PlayerState[];
  score: number;
  targets: [number, number, number];
  stars: number;
  served: number;
  angry: number;
  fires: number;
  burnt: number;
  guests: number;
  nextGuestAt: number;
  groupPending: boolean;
  /** 접시 반납 대기 */
  returns: { at: number; n: number }[];
  incident: Incident | null;
  nextIncidentAt: number;
  lastIncident: IncidentKind | null;
  cat: Cat | null;
  events: GameEvent[];
  eventSeq: number;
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

/* ── 조회 ───────────────────────────────────────────────────────────── */

const layoutCache = new Map<number, Layout>();
export function layoutOf(s: { seatCount: number }): Layout {
  let L = layoutCache.get(s.seatCount);
  if (!L) layoutCache.set(s.seatCount, (L = layoutFor(s.seatCount)));
  return L;
}

export function itemOf(s: MatchState, id: number): Item | undefined {
  if (id < 0) return undefined;
  return s.items.find((b) => b.id === id);
}

const active = (s: MatchState, k: IncidentKind) => s.incident?.k === k && s.t < s.incident.until;
export const isRain = (s: MatchState) => active(s, "rain");
export const isGasLow = (s: MatchState) => active(s, "gas");
export const isTv = (s: MatchState) => active(s, "tv");

export function dashCd(p: PlayerState): number {
  return p.role === "server" ? SERVER_DASH_CD_MS : DASH_CD_MS;
}

export function speedMult(s: MatchState, p: PlayerState): number {
  let m = 1;
  if (p.role === "server") m += SERVER_SPEED;
  const it = itemOf(s, p.hold);
  if (it && it.kind === "plate") m *= PLATE_MULT;
  return m;
}

/** 이 물건을 던질 수 있나 (접시·소화기는 못 던짐) */
export const throwable = (it: Item | undefined) => !!it && it.kind !== "plate" && it.kind !== "ext";

/** 물건이 기구에 들어갈 수 있는 재료인가 */
export function needOf(it: Item): Need | null {
  if (it.kind === "plate" || it.kind === "ext" || it.kind === "trash" || it.kind === "cider") return null;
  return { ing: it.kind, cut: it.cut };
}

export function cookerAccepts(slot: Slot, st: SlotState, n: Need): boolean {
  if (slot.kind !== "cooker" || !slot.cooker || st.cs !== "idle") return false;
  const dish = DISH_INFO[COOKER_INFO[slot.cooker].dish];
  if (!dish.needs.some((x) => x.ing === n.ing && x.cut === n.cut)) return false;
  return !st.contents.some((x) => x.ing === n.ing && x.cut === n.cut);
}

/** 물건이 그 메뉴로 서빙 가능한가 */
export function servesDish(it: Item, d: DishId): boolean {
  if (d === "cider") return it.kind === "cider";
  return it.kind === "plate" && it.food === d;
}

/** 지금 조리 속도 배수 */
export function cookRate(s: MatchState, st: SlotState): number {
  return (isGasLow(s) ? 0.5 : 1) * (st.chef ? CHEF_COOK : 1);
}

/* ── 준비 ───────────────────────────────────────────────────────────── */

function newPlayer(seat: number, spec: SeatSpec): PlayerState {
  return {
    seat,
    bot: spec.bot,
    lv: Math.max(1, Math.min(10, Math.round(spec.level || 5))),
    away: false,
    role: "none",
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    face: -Math.PI / 2,
    move: "none",
    moveUntil: 0,
    dashCdAt: 0,
    hold: -1,
    act: "none",
    actSlot: -1,
    score: 0,
    streak: 0,
    lastServeAt: -1e9,
    warnAt: 0,
    stats: zeroStats(),
  };
}

const emptySlot = (): SlotState => ({ item: -1, prog: 0, contents: [], cs: "idle", over: 0, fireT: 0, fireHp: 0, spreadT: 0, chef: false, dirty: 0, clean: 0, soldOut: false, lastBy: -1 });
const emptyTable = (): TableState => ({ state: "empty", dishes: [], served: [], group: false, at: 0, patienceMs: 1, deadline: 0, until: 0, guest: 0, earned: 0, mood: 0 });

/** 처음 접시 수 */
export const plateCount = (seatCount: number) => (seatCount <= 2 ? 4 : seatCount <= 4 ? 5 : 7);

export function createMatch(seed: number, seats: SeatSpec[], options: Partial<GameOptions> = {}): MatchState {
  const seatCount = Math.max(1, seats.length);
  const opts = sanitizeOptions(options);
  const players = seats.map((spec, i) => newPlayer(i, spec));
  const L = layoutFor(seatCount);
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
    workStart: COUNTDOWN_MS,
    workEnd: COUNTDOWN_MS + opts.seconds * 1000,
    items: [],
    itemSeq: 0,
    slots: L.slots.map(emptySlot),
    tables: L.tables.map(emptyTable),
    players,
    score: 0,
    targets: starTargets(seatCount, opts.seconds, opts.level),
    stars: 0,
    served: 0,
    angry: 0,
    fires: 0,
    burnt: 0,
    guests: 0,
    nextGuestAt: COUNTDOWN_MS + FIRST_GUEST_MS,
    groupPending: false,
    returns: [],
    incident: null,
    nextIncidentAt: COUNTDOWN_MS + INCIDENT_FIRST_MS,
    lastIncident: null,
    cat: null,
    events: [],
    eventSeq: 0,
    ranks: null,
  };
  const rack = L.slots.find((x) => x.kind === "rack");
  if (rack) s.slots[rack.id].clean = plateCount(seatCount);
  const hook = L.slots.find((x) => x.kind === "hook");
  if (hook) {
    const ext = newItem(s, "ext", false);
    ext.where = "slot";
    ext.slot = hook.id;
    ext.x = hook.x;
    ext.z = hook.z;
    s.slots[hook.id].item = ext.id;
  }
  if (opts.roles) {
    const order = [...ROLES];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rnd(s) * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    players.forEach((p, i) => (p.role = order[i % order.length]));
  }
  // 시작 자리: 윗벽 조리대와 섬 사이 통로
  const island = L.strips.find((x) => x.kind === "island")!.r;
  const top = L.strips.find((x) => x.kind === "top")!.r;
  const z = (top.z1 + island.z0) / 2;
  players.forEach((p, i) => {
    p.x = -L.W / 2 + 2.5 + ((L.W - 5) * (i + 0.5)) / seatCount;
    p.z = z;
    p.face = -Math.PI / 2;
  });
  return s;
}

function newItem(s: MatchState, kind: ItemKind, cut: boolean): Item {
  const it: Item = { id: ++s.itemSeq, kind, cut, food: null, where: "held", slot: -1, holder: -1, x: 0, z: 0, air: null, lastBy: -1 };
  s.items.push(it);
  return it;
}

/* ── 입력 ───────────────────────────────────────────────────────────── */

export interface PlayerInput {
  mx: number;
  mz: number;
  /** 누른 횟수 카운터 — 늘어나면 한 번 누른 것 */
  grab: number;
  /** 🔪 버튼 누른 횟수 (들고 있으면 던지기) */
  use: number;
  dash: number;
  /** 🔪 버튼을 누르고 있나 (손질·설거지·소화) */
  work: boolean;
  /** 던지는 거리 (최대의 몇 배, 0.25~1) — 봇이 겨냥할 때. 사람은 1 */
  aim?: number;
}

export interface BotMemory {
  nextThinkAt: number;
  job: string;
  /** 노리는 칸·물건·테이블 */
  target: number;
  tx: number;
  tz: number;
  stuckAt: number;
  lastX: number;
  lastZ: number;
  /** 할 일 목표 칸 (기구 채우기 등) */
  goal: number;
  /** 지금 할 동작: 칸 앞에서 🤲 / 🔪 누르고 있기 / 테이블로 걸어가기 / 걷기만 */
  act: "grab" | "work" | "serve" | "walk" | "wait" | "throw" | "pause";
  /** 예약 키 (다른 봇이 같은 일을 안 하게) */
  key: string;
}

export interface HostRuntime {
  state: MatchState;
  inputs: PlayerInput[];
  seen: { grab: number; use: number; dash: number }[];
  req: { grab: number; use: number; dash: number }[];
  acc: number;
  bots: BotMemory[];
  think: ((rt: HostRuntime, seat: number) => void) | null;
  botRng: { rng: number };
}

const idleInput = (): PlayerInput => ({ mx: 0, mz: 0, grab: 0, use: 0, dash: 0, work: false, aim: 1 });
const idleBot = (): BotMemory => ({ nextThinkAt: 0, job: "idle", target: -1, tx: 0, tz: 0, stuckAt: 0, lastX: 0, lastZ: 0, goal: -1, act: "wait", key: "" });

export function createHost(state: MatchState, think: HostRuntime["think"] = null): HostRuntime {
  const n = state.seatCount;
  return {
    state,
    inputs: Array.from({ length: n }, idleInput),
    seen: Array.from({ length: n }, () => ({ grab: 0, use: 0, dash: 0 })),
    req: Array.from({ length: n }, () => ({ grab: -1, use: -1, dash: -1 })),
    acc: 0,
    bots: Array.from({ length: n }, idleBot),
    think,
    botRng: { rng: (state.seed ^ 0x5bd1e995) | 0 },
  };
}

export function applyInput(rt: HostRuntime, seat: number, inp: Partial<PlayerInput> | null | undefined) {
  if (!inp || !Number.isInteger(seat) || seat < 0 || seat >= rt.state.seatCount) return;
  if (rt.state.players[seat].bot) return;
  setInput(rt, seat, inp);
}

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
  cur.work = inp.work === true;
  const aim = Number(inp.aim);
  cur.aim = Number.isFinite(aim) ? Math.max(0.25, Math.min(1, aim)) : 1;
  for (const k of ["grab", "use", "dash"] as const) {
    const v = Number(inp[k]) || 0;
    if (v > rt.seen[seat][k]) {
      rt.seen[seat][k] = v;
      rt.req[seat][k] = rt.state.t;
    }
    cur[k] = v;
  }
}

export function press(rt: HostRuntime, seat: number, what: "grab" | "use" | "dash") {
  rt.req[seat][what] = rt.state.t;
}

/** 사람이 나가면 봇이 대신, 돌아오면 돌려준다 (들고 있던 물건은 그대로) */
export function setAway(rt: HostRuntime, seat: number, away: boolean) {
  const p = rt.state.players[seat];
  if (!p) return;
  if (away && !p.bot) {
    p.bot = true;
    p.away = true;
    rt.bots[seat] = idleBot();
  } else if (!away && p.away) {
    p.bot = false;
    p.away = false;
    rt.inputs[seat] = idleInput();
    rt.seen[seat] = { grab: 0, use: 0, dash: 0 };
  }
}

/* ── 진행 ───────────────────────────────────────────────────────────── */

export function hostStep(rt: HostRuntime, dtMs: number) {
  rt.acc += Math.min(dtMs, 250);
  while (rt.acc >= STEP_MS) {
    rt.acc -= STEP_MS;
    step(rt);
  }
}

type DistOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type EventBody = DistOmit<GameEvent, "id" | "at">;

export function emit(s: MatchState, e: EventBody) {
  s.events.push({ ...(e as object), id: ++s.eventSeq, at: s.t } as GameEvent);
}

export function step(rt: HostRuntime) {
  const s = rt.state;
  s.t += STEP_MS;
  if (s.phase === "countdown") {
    if (s.t >= s.phaseEnd) {
      s.phase = "work";
      s.phaseStart = s.t;
      emit(s, { k: "go" });
    }
  } else if (s.phase === "work") {
    if (rt.think) for (const p of s.players) if (p.bot) rt.think(rt, p.seat);
    work(rt);
  } else {
    for (const p of s.players) {
      p.vx *= 0.9;
      p.vz *= 0.9;
      p.x += (p.vx * STEP_MS) / 1000;
      p.z += (p.vz * STEP_MS) / 1000;
      p.act = "none";
    }
  }
  if (s.events.length > 0 && s.events[0].at < s.t - 3000) s.events = s.events.filter((e) => e.at >= s.t - 3000);
}

function work(rt: HostRuntime) {
  const s = rt.state;
  const L = layoutOf(s);
  const dt = STEP_MS / 1000;
  for (const p of s.players) control(rt, p, L);
  for (const p of s.players) labor(rt, p, L);
  for (const p of s.players) moveBody(rt, p, dt, L);
  collideBodies(s);
  followHeld(s);
  serving(s, L);
  airItems(s, L);
  cooking(s, L);
  returnsAndTables(s, L);
  guests(s);
  cat(s, dt, L);
  incidents(s, L);
  if (s.items.some((b) => b.where === "gone")) s.items = s.items.filter((b) => b.where !== "gone");
  updateStars(s);
  if (s.t >= s.workEnd) finishMatch(s);
}

/* ── 잡기·놓기 대상 ───────────────────────────────────────────────── */

export type Target = { type: "slot"; slot: number } | { type: "floor"; item: number } | { type: "drop" };

/** 손 닿는 칸들 (가깝고 앞에 있는 순) */
export function slotsInReach(s: MatchState, p: PlayerState, reach = REACH): number[] {
  const L = layoutOf(s);
  const fx = Math.cos(p.face);
  const fz = Math.sin(p.face);
  const out: { id: number; sc: number }[] = [];
  for (const sl of L.slots) {
    const dx = sl.x - p.x;
    const dz = sl.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d > reach) continue;
    const dot = d > 1e-6 ? (dx * fx + dz * fz) / d : 1;
    if (dot < -0.35) continue;
    out.push({ id: sl.id, sc: d - dot * 0.55 });
  }
  return out.sort((a, b) => a.sc - b.sc).map((o) => o.id);
}

/** 들고 있는 물건(또는 빈손)으로 이 칸에 할 수 있는 일이 있나. 없으면 이유 */
export function slotAction(s: MatchState, p: PlayerState, slotId: number): { ok: true } | { ok: false; why: BlockWhy } {
  const L = layoutOf(s);
  const sl = L.slots[slotId];
  const st = s.slots[slotId];
  const held = itemOf(s, p.hold);
  if (!held) {
    switch (sl.kind) {
      case "crate":
      case "ice":
        return st.soldOut ? { ok: false, why: "soldOut" } : { ok: true };
      case "rack":
        return st.clean > 0 ? { ok: true } : { ok: false, why: "noPlate" };
      case "cooker":
        if (st.cs === "burnt") return { ok: true };
        if (st.cs === "done") return { ok: false, why: "needPlate" };
        if (st.cs === "fire") return { ok: false, why: "fire" };
        if (st.cs === "cooking") return { ok: false, why: "cooking" };
        return { ok: false, why: "busy" };
      case "counter":
      case "board":
      case "hook":
        return st.item >= 0 ? { ok: true } : { ok: false, why: "busy" };
      default:
        return { ok: false, why: "busy" };
    }
  }
  switch (sl.kind) {
    case "crate":
    case "ice":
      return held.kind === sl.ing && !held.cut ? { ok: true } : { ok: false, why: "busy" };
    case "rack":
      return held.kind === "plate" && held.food === null ? { ok: true } : { ok: false, why: "busy" };
    case "trash":
      return held.kind === "ext" ? { ok: false, why: "busy" } : held.kind === "plate" && held.food === null ? { ok: false, why: "busy" } : { ok: true };
    case "cooker": {
      if (st.cs === "fire") return { ok: false, why: "fire" };
      if (held.kind === "plate") {
        if (held.food !== null) return { ok: false, why: "busy" };
        if (st.cs === "done" || st.cs === "burnt") return { ok: true };
        return { ok: false, why: st.cs === "cooking" ? "cooking" : "busy" };
      }
      const n = needOf(held);
      if (!n) return { ok: false, why: "wrongIng" };
      if (st.cs !== "idle") return { ok: false, why: st.cs === "cooking" ? "cooking" : "notEmpty" };
      return cookerAccepts(sl, st, n) ? { ok: true } : { ok: false, why: "wrongIng" };
    }
    case "hook":
      return held.kind === "ext" && st.item < 0 ? { ok: true } : { ok: false, why: "busy" };
    case "counter":
    case "board":
      return st.item < 0 ? { ok: true } : { ok: false, why: "busy" };
    default:
      return { ok: false, why: "busy" };
  }
}

/** 🤲를 누르면 무엇을 할지 */
export function interactTarget(s: MatchState, p: PlayerState): { target: Target | null; why: BlockWhy | null } {
  const held = itemOf(s, p.hold);
  const near = slotsInReach(s, p);
  let firstWhy: BlockWhy | null = null;
  for (const id of near) {
    const a = slotAction(s, p, id);
    if (a.ok) return { target: { type: "slot", slot: id }, why: null };
    if (firstWhy === null && a.why !== "busy") firstWhy = a.why;
  }
  if (!held) {
    let best: Item | null = null;
    let bd = FLOOR_REACH;
    for (const it of s.items) {
      if (it.where !== "floor") continue;
      const d = Math.hypot(it.x - p.x, it.z - p.z);
      if (d <= bd) {
        bd = d;
        best = it;
      }
    }
    if (best) return { target: { type: "floor", item: best.id }, why: null };
    return { target: null, why: firstWhy };
  }
  // 조리대 바로 앞에서 막힌 경우는 바닥에 떨구지 않고 이유를 알려 준다
  if (firstWhy) return { target: null, why: firstWhy };
  return { target: { type: "drop" }, why: null };
}

/* ── 조작 ───────────────────────────────────────────────────────────── */

function control(rt: HostRuntime, p: PlayerState, L: Layout) {
  const s = rt.state;
  const r = rt.req[p.seat];
  const fresh = (at: number) => at >= 0 && s.t - at <= 200;
  if (r.grab >= 0 && !fresh(r.grab)) r.grab = -1;
  if (r.use >= 0 && !fresh(r.use)) r.use = -1;
  if (r.dash >= 0 && !fresh(r.dash)) r.dash = -1;
  if (r.grab >= 0) {
    r.grab = -1;
    interact(s, p, L);
  }
  if (r.use >= 0) {
    r.use = -1;
    const it = itemOf(s, p.hold);
    if (it && throwable(it)) throwItem(rt, p, it, L);
    else if (it && it.kind === "plate" && !rt.inputs[p.seat].work) {
      warn(s, p, "noThrow");
    }
  }
  if (r.dash >= 0 && p.move === "none" && s.t >= p.dashCdAt) {
    r.dash = -1;
    const inp = rt.inputs[p.seat];
    const l = Math.hypot(inp.mx, inp.mz);
    const dx = l > 0.2 ? inp.mx / l : Math.cos(p.face);
    const dz = l > 0.2 ? inp.mz / l : Math.sin(p.face);
    p.vx = dx * DASH_SPEED;
    p.vz = dz * DASH_SPEED;
    p.face = Math.atan2(dz, dx);
    p.move = "dash";
    p.moveUntil = s.t + DASH_MS;
    p.dashCdAt = s.t + dashCd(p);
    p.stats.dashes += 1;
    emit(s, { k: "dash", s: p.seat });
  }
}

function warn(s: MatchState, p: PlayerState, why: BlockWhy) {
  if (s.t < p.warnAt) return;
  p.warnAt = s.t + 700;
  emit(s, { k: "blocked", s: p.seat, why });
}

function takeIntoHand(p: PlayerState, it: Item) {
  it.where = "held";
  it.holder = p.seat;
  it.slot = -1;
  it.air = null;
  it.lastBy = p.seat;
  p.hold = it.id;
}

function interact(s: MatchState, p: PlayerState, L: Layout) {
  const { target, why } = interactTarget(s, p);
  if (!target) {
    if (why) warn(s, p, why);
    return;
  }
  const held = itemOf(s, p.hold);
  if (target.type === "floor") {
    const it = itemOf(s, target.item);
    if (!it) return;
    takeIntoHand(p, it);
    emit(s, { k: "grab", s: p.seat, item: it.id, kind: it.kind, from: "floor", x: it.x, z: it.z });
    return;
  }
  if (target.type === "drop") {
    if (!held) return;
    const q = clampFloor(L, p.x + Math.cos(p.face) * HOLD_AHEAD, p.z + Math.sin(p.face) * HOLD_AHEAD, 0.25);
    held.where = "floor";
    held.holder = -1;
    held.x = q.x;
    held.z = q.z;
    p.hold = -1;
    emit(s, { k: "drop", s: p.seat, kind: held.kind, x: q.x, z: q.z });
    return;
  }
  const sl = L.slots[target.slot];
  const st = s.slots[target.slot];
  p.face = Math.atan2(sl.z - p.z, sl.x - p.x);
  if (!held) {
    switch (sl.kind) {
      case "crate":
      case "ice": {
        const it = newItem(s, sl.ing!, false);
        it.x = sl.x;
        it.z = sl.z;
        takeIntoHand(p, it);
        emit(s, { k: "grab", s: p.seat, item: it.id, kind: it.kind, from: "crate", x: sl.x, z: sl.z });
        return;
      }
      case "rack": {
        st.clean -= 1;
        const it = newItem(s, "plate", false);
        it.x = sl.x;
        it.z = sl.z;
        takeIntoHand(p, it);
        emit(s, { k: "grab", s: p.seat, item: it.id, kind: "plate", from: "rack", x: sl.x, z: sl.z });
        return;
      }
      case "cooker": {
        // 탄 음식 꺼내기
        const it = newItem(s, "trash", false);
        it.x = sl.x;
        it.z = sl.z;
        resetCooker(st);
        takeIntoHand(p, it);
        emit(s, { k: "grab", s: p.seat, item: it.id, kind: "trash", from: "cooker", x: sl.x, z: sl.z });
        return;
      }
      default: {
        const it = itemOf(s, st.item);
        st.item = -1;
        st.prog = 0;
        if (!it) return;
        takeIntoHand(p, it);
        emit(s, { k: "grab", s: p.seat, item: it.id, kind: it.kind, from: "slot", x: sl.x, z: sl.z });
        return;
      }
    }
  }
  switch (sl.kind) {
    case "crate":
    case "ice":
    case "rack":
      if (sl.kind === "rack") st.clean += 1;
      held.where = "gone";
      p.hold = -1;
      emit(s, { k: "put", s: p.seat, slot: sl.id, kind: held.kind, x: sl.x, z: sl.z });
      return;
    case "trash":
      emit(s, { k: "trash", s: p.seat, kind: held.kind === "plate" ? "plate" : held.kind, x: sl.x, z: sl.z });
      p.stats.trashed += 1;
      if (held.kind === "plate") held.food = null;
      else {
        held.where = "gone";
        p.hold = -1;
      }
      return;
    case "cooker": {
      if (held.kind === "plate") {
        const dish = st.cs === "done" ? COOKER_INFO[sl.cooker!].dish : "burnt";
        held.food = dish;
        resetCooker(st);
        if (dish !== "burnt") p.stats.plated += 1;
        emit(s, { k: "plate", s: p.seat, slot: sl.id, dish, x: sl.x, z: sl.z });
        return;
      }
      insertInto(s, sl, st, held, p.seat);
      p.hold = -1;
      return;
    }
    default:
      held.where = "slot";
      held.slot = sl.id;
      held.holder = -1;
      held.x = sl.x;
      held.z = sl.z;
      st.item = held.id;
      st.prog = 0;
      p.hold = -1;
      emit(s, { k: "put", s: p.seat, slot: sl.id, kind: held.kind, x: sl.x, z: sl.z });
      return;
  }
}

function resetCooker(st: SlotState) {
  st.cs = "idle";
  st.contents = [];
  st.prog = 0;
  st.over = 0;
  st.fireT = 0;
  st.fireHp = 0;
  st.spreadT = 0;
  st.chef = false;
}

/** 재료를 기구에 넣는다 (다 들어가면 조리 시작) */
function insertInto(s: MatchState, sl: Slot, st: SlotState, it: Item, seat: number) {
  const n = needOf(it);
  if (!n) return;
  st.contents.push(n);
  it.where = "gone";
  it.holder = -1;
  st.lastBy = seat;
  const dish = DISH_INFO[COOKER_INFO[sl.cooker!].dish];
  const start = st.contents.length >= dish.needs.length;
  if (start) {
    st.cs = "cooking";
    st.prog = 0;
    st.over = 0;
    st.chef = s.players[seat]?.role === "chef";
    if (s.players[seat]) s.players[seat].stats.cooks += 1;
  }
  emit(s, { k: "insert", s: seat, slot: sl.id, ing: n.ing, cut: n.cut, start, x: sl.x, z: sl.z });
}

/* ── 작업: 손질·설거지·소화 ─────────────────────────────────────── */

/** 지금 이 사람이 🔪를 누르고 있으면 무슨 일을 하게 되나 */
export function workTarget(s: MatchState, p: PlayerState): { act: Act; slot: number } {
  const held = itemOf(s, p.hold);
  const L = layoutOf(s);
  if (held?.kind === "ext") {
    const fx = Math.cos(p.face);
    const fz = Math.sin(p.face);
    let best = -1;
    let bd = SPRAY_RANGE;
    for (const sl of L.slots) {
      if (s.slots[sl.id].cs !== "fire") continue;
      const dx = sl.x - p.x;
      const dz = sl.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > bd) continue;
      if (d > 0.6 && (dx * fx + dz * fz) / d < 0.3) continue;
      bd = d;
      best = sl.id;
    }
    return { act: "spray", slot: best };
  }
  if (held) return { act: "none", slot: -1 };
  for (const id of slotsInReach(s, p)) {
    const sl = L.slots[id];
    const st = s.slots[id];
    if (sl.kind === "board") {
      const it = itemOf(s, st.item);
      if (it && CUTTABLE.includes(it.kind as IngKind) && !it.cut) return { act: "chop", slot: id };
    } else if (sl.kind === "sink" && st.dirty > 0) return { act: "wash", slot: id };
  }
  return { act: "none", slot: -1 };
}

function labor(rt: HostRuntime, p: PlayerState, L: Layout) {
  const s = rt.state;
  const inp = rt.inputs[p.seat];
  if (!inp.work) {
    p.act = "none";
    p.actSlot = -1;
    return;
  }
  const w = workTarget(s, p);
  p.act = w.act;
  p.actSlot = w.slot;
  if (w.act === "none" || w.slot < 0) return;
  const sl = L.slots[w.slot];
  const st = s.slots[w.slot];
  p.face = Math.atan2(sl.z - p.z, sl.x - p.x);
  if (w.act === "chop") {
    st.prog += STEP_MS * (p.role === "knife" ? 2 : 1);
    if (st.prog >= CHOP_MS) {
      const it = itemOf(s, st.item);
      st.prog = 0;
      if (it) {
        it.cut = true;
        p.stats.chops += 1;
        emit(s, { k: "chopped", s: p.seat, slot: sl.id, ing: it.kind as IngKind, x: sl.x, z: sl.z });
      }
    }
  } else if (w.act === "wash") {
    st.prog += STEP_MS * (p.role === "washer" ? 2 : 1);
    if (st.prog >= WASH_MS) {
      st.prog = 0;
      st.dirty -= 1;
      const rack = L.slots.find((x) => x.kind === "rack");
      if (rack) s.slots[rack.id].clean += 1;
      p.stats.washes += 1;
      emit(s, { k: "washed", s: p.seat, x: sl.x, z: sl.z, left: st.dirty });
    }
  } else if (w.act === "spray") {
    st.fireHp -= STEP_MS * (p.role === "washer" ? 2 : 1);
    if (st.fireHp <= 0) {
      resetCooker(st);
      p.stats.extinguished += 1;
      emit(s, { k: "out", s: p.seat, slot: sl.id, x: sl.x, z: sl.z });
    }
  }
}

/* ── 던지기 ───────────────────────────────────────────────────────── */

function throwItem(rt: HostRuntime, p: PlayerState, it: Item, L: Layout) {
  const s = rt.state;
  const inp = rt.inputs[p.seat];
  const l = Math.hypot(inp.mx, inp.mz);
  const a = l > 0.3 ? Math.atan2(inp.mz, inp.mx) : p.face;
  p.face = a;
  const range = Math.max(THROW_MIN, THROW_RANGE * (inp.aim ?? 1));
  const x0 = p.x + Math.cos(a) * HOLD_AHEAD;
  const z0 = p.z + Math.sin(a) * HOLD_AHEAD;
  const x1 = Math.max(-L.W / 2 + 0.3, Math.min(L.W / 2 - 0.3, x0 + Math.cos(a) * range));
  const z1 = Math.max(-L.H / 2 + 0.3, Math.min(L.H / 2 - 0.3, z0 + Math.sin(a) * range));
  const dist = Math.hypot(x1 - x0, z1 - z0);
  p.hold = -1;
  it.where = "air";
  it.holder = -1;
  it.x = x0;
  it.z = z0;
  it.air = { x0, z0, x1, z1, at: s.t, until: s.t + Math.max(320, (dist / THROW_SPEED) * 1000), by: p.seat };
  it.lastBy = p.seat;
  p.stats.throws += 1;
  emit(s, { k: "throw", s: p.seat, item: it.id, kind: it.kind, x: x0, z: z0, tx: x1, tz: z1 });
}

function airItems(s: MatchState, L: Layout) {
  for (const it of s.items) {
    if (it.where !== "air" || !it.air) continue;
    const a = it.air;
    const u = Math.min(1, (s.t - a.at) / Math.max(1, a.until - a.at));
    it.x = a.x0 + (a.x1 - a.x0) * u;
    it.z = a.z0 + (a.z1 - a.z0) * u;
    if (s.t - a.at >= CATCH_GRACE_MS && u < 0.97) {
      let catcher: PlayerState | null = null;
      let cd = CATCH_R;
      for (const p of s.players) {
        if (p.seat === a.by || p.hold >= 0) continue;
        const d = Math.hypot(p.x - it.x, p.z - it.z);
        if (d <= cd) {
          cd = d;
          catcher = p;
        }
      }
      if (catcher) {
        takeIntoHand(catcher, it);
        catcher.stats.catches += 1;
        emit(s, { k: "catch", s: catcher.seat, item: it.id, from: a.by, x: it.x, z: it.z });
        continue;
      }
    }
    if (s.t < a.until) continue;
    it.air = null;
    // 떨어진 자리 근처에 받아 줄 칸이 있나 (기구 우선 → 빈 조리대)
    const n = needOf(it);
    let best: Slot | null = null;
    let bd = Infinity;
    let bestCooker = false;
    for (const sl of L.slots) {
      const d = Math.hypot(sl.x - a.x1, sl.z - a.z1);
      if (d > LAND_SNAP) continue;
      const st = s.slots[sl.id];
      const cookerOk = !!n && cookerAccepts(sl, st, n);
      const counterOk = (sl.kind === "counter" || sl.kind === "board") && st.item < 0;
      if (!cookerOk && !counterOk) continue;
      if ((cookerOk && !bestCooker) || (cookerOk === bestCooker && d < bd)) {
        best = sl;
        bestCooker = cookerOk;
        bd = d;
      }
    }
    if (best) {
      const st = s.slots[best.id];
      if (bestCooker) {
        insertInto(s, best, st, it, a.by);
        const thrower = s.players[a.by];
        if (thrower) thrower.stats.goals += 1;
        emit(s, { k: "goal", s: a.by, slot: best.id, x: best.x, z: best.z });
      } else {
        it.where = "slot";
        it.slot = best.id;
        it.x = best.x;
        it.z = best.z;
        st.item = it.id;
        st.prog = 0;
        emit(s, { k: "land", item: it.id, x: best.x, z: best.z });
      }
      continue;
    }
    if (it.kind === "egg") {
      it.where = "gone";
      emit(s, { k: "eggBreak", x: a.x1, z: a.z1 });
      continue;
    }
    const q = clampFloor(L, a.x1, a.z1, 0.25);
    it.where = "floor";
    it.x = q.x;
    it.z = q.z;
    emit(s, { k: "land", item: it.id, x: q.x, z: q.z });
  }
}

/* ── 이동 ───────────────────────────────────────────────────────────── */

function moveBody(rt: HostRuntime, p: PlayerState, dt: number, L: Layout) {
  const s = rt.state;
  const inp = rt.inputs[p.seat];
  const wet = isRain(s) && p.z > L.passZ1;
  if (p.move !== "none" && s.t >= p.moveUntil) p.move = "none";
  if (p.move !== "dash") {
    // 작업 중엔 제자리 (손질·설거지·소화)
    const busy = p.act !== "none" && p.actSlot >= 0;
    const mx = busy ? 0 : inp.mx;
    const mz = busy ? 0 : inp.mz;
    const accel = (wet ? WET_ACCEL : ACCEL) * speedMult(s, p);
    const drag = wet ? WET_DRAG : DRAG;
    p.vx += (mx * accel - p.vx * drag) * dt;
    p.vz += (mz * accel - p.vz * drag) * dt;
    if (!busy && Math.hypot(inp.mx, inp.mz) > 0.15) {
      const want = Math.atan2(inp.mz, inp.mx);
      let d = want - p.face;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      p.face += d * Math.min(1, dt * 14);
    }
  }
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  solidCollide(L, p, BODY_R);
}

function solidCollide(L: Layout, o: { x: number; z: number; vx: number; vz: number }, r: number) {
  for (const sd of L.solids) {
    const n = pushOutRect(sd, o, r);
    if (n) bounce(o, n.nx, n.nz);
  }
  const w = clampWalls(L, o, r);
  if (w) bounce(o, w.nx, w.nz);
}

function bounce(o: { vx: number; vz: number }, nx: number, nz: number) {
  const vn = o.vx * nx + o.vz * nz;
  if (vn < 0) {
    o.vx -= (1 + RESTITUTION) * vn * nx;
    o.vz -= (1 + RESTITUTION) * vn * nz;
  }
}

function collideBodies(s: MatchState) {
  const ps = s.players;
  for (let i = 0; i < ps.length; i++)
    for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i];
      const b = ps[j];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      const min = BODY_R * 2;
      if (d >= min || d < 1e-6) continue;
      const nx = dx / d;
      const nz = dz / d;
      const over = min - d;
      a.x -= nx * over * 0.5;
      a.z -= nz * over * 0.5;
      b.x += nx * over * 0.5;
      b.z += nz * over * 0.5;
      const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
      if (rv < 0) {
        const imp = -(1 + RESTITUTION) * rv * 0.5;
        a.vx -= imp * nx;
        a.vz -= imp * nz;
        b.vx += imp * nx;
        b.vz += imp * nz;
        if (-rv > 3) emit(s, { k: "bump", a: a.seat, b: b.seat, x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, p: -rv });
      }
    }
}

function followHeld(s: MatchState) {
  for (const p of s.players) {
    if (p.hold < 0) continue;
    const it = itemOf(s, p.hold);
    if (!it || it.where !== "held" || it.holder !== p.seat) {
      p.hold = -1;
      continue;
    }
    it.x = p.x + Math.cos(p.face) * HOLD_AHEAD;
    it.z = p.z + Math.sin(p.face) * HOLD_AHEAD;
  }
}

/* ── 서빙 ───────────────────────────────────────────────────────────── */

/** 이 물건을 기다리는 테이블 (안 나간 메뉴 중 맞는 것) */
export function tableWants(t: TableState, it: Item): number {
  if (t.state !== "wait") return -1;
  return t.dishes.findIndex((d, i) => !t.served[i] && servesDish(it, d));
}

function serving(s: MatchState, L: Layout) {
  for (const p of s.players) {
    const it = itemOf(s, p.hold);
    if (!it || (it.kind !== "plate" && it.kind !== "cider")) continue;
    for (let k = 0; k < L.tables.length; k++) {
      const spot = L.tables[k];
      if (Math.hypot(p.x - spot.x, p.z - spot.z) > SERVE_R) continue;
      const t = s.tables[k];
      if (t.state !== "wait") continue;
      const i = tableWants(t, it);
      if (i < 0) {
        if (!(it.kind === "plate" && it.food === null)) warn(s, p, "wrongTable");
        continue;
      }
      serve(s, p, it, k, i, spot);
      break;
    }
  }
}

function serve(s: MatchState, p: PlayerState, it: Item, k: number, i: number, spot: { x: number; z: number }) {
  const t = s.tables[k];
  const dish = t.dishes[i];
  const left = Math.max(0, t.deadline - s.t) / Math.max(1, t.patienceMs);
  let tip = Math.round(DISH_INFO[dish].price * TIP_RATE * left * (p.role === "server" ? 1 + SERVER_TIP : 1));
  if (isTv(s)) tip *= 2;
  t.served[i] = true;
  const done = t.served.every(Boolean);
  let v = DISH_INFO[dish].price + tip;
  if (done && t.group) v += GROUP_BONUS;
  it.where = "gone";
  it.holder = -1;
  p.hold = -1;
  s.score += v;
  t.earned += v;
  p.score += v;
  p.stats.serves += 1;
  p.stats.serveValue += v;
  p.stats.tips += tip;
  p.streak = s.t - p.lastServeAt <= STREAK_MS ? p.streak + 1 : 1;
  p.lastServeAt = s.t;
  p.stats.bestStreak = Math.max(p.stats.bestStreak, p.streak);
  s.served += 1;
  if (done) {
    t.state = "eat";
    t.until = s.t + EAT_MS;
    t.mood = 1;
  }
  emit(s, { k: "serve", s: p.seat, t: k, dish, v, tip, done, streak: p.streak, x: spot.x, z: spot.z });
}

/* ── 조리 ───────────────────────────────────────────────────────────── */

function cooking(s: MatchState, L: Layout) {
  for (const sl of L.slots) {
    if (sl.kind !== "cooker" || !sl.cooker) continue;
    const st = s.slots[sl.id];
    const info = COOKER_INFO[sl.cooker];
    const rate = cookRate(s, st);
    const d = STEP_MS * rate;
    if (st.cs === "cooking") {
      st.prog += d;
      if (st.prog >= info.cookMs) {
        st.cs = "done";
        st.over = 0;
        emit(s, { k: "cookDone", slot: sl.id, dish: info.dish, x: sl.x, z: sl.z });
      }
    } else if (st.cs === "done") {
      st.over += STEP_MS * (isGasLow(s) ? 0.5 : 1);
      if (st.over >= info.burnMs + (st.chef ? CHEF_BURN_EXTRA_MS : 0)) {
        st.cs = "burnt";
        st.fireT = 0;
        s.burnt += 1;
        emit(s, { k: "burnt", slot: sl.id, dish: info.dish, fire: info.fire, x: sl.x, z: sl.z });
      }
    } else if (st.cs === "burnt" && info.fire) {
      st.fireT += STEP_MS * (isGasLow(s) ? 0.5 : 1);
      if (st.fireT >= FIRE_AFTER_MS) ignite(s, sl, st, false);
    } else if (st.cs === "fire") {
      st.spreadT += STEP_MS;
      if (st.spreadT >= FIRE_SPREAD_MS) {
        st.spreadT = 0;
        // 옆 기구로 번진다 (같은 줄, 가장 가까운 불 안 난 기구)
        let next: Slot | null = null;
        let nd = 1.5;
        for (const o of L.slots) {
          if (o.kind !== "cooker" || o.id === sl.id || s.slots[o.id].cs === "fire") continue;
          const dd = Math.hypot(o.x - sl.x, o.z - sl.z);
          if (dd < nd) {
            nd = dd;
            next = o;
          }
        }
        if (next) ignite(s, next, s.slots[next.id], true);
      }
    }
  }
}

function ignite(s: MatchState, sl: Slot, st: SlotState, spread: boolean) {
  st.cs = "fire";
  st.contents = [];
  st.prog = 0;
  st.over = 0;
  st.fireHp = EXTINGUISH_MS;
  st.spreadT = 0;
  s.fires += 1;
  s.score -= FIRE_PENALTY;
  emit(s, { k: "fire", slot: sl.id, x: sl.x, z: sl.z, spread });
}

/* ── 테이블 · 접시 반납 · 손님 ─────────────────────────────────────── */

function returnsAndTables(s: MatchState, L: Layout) {
  if (s.returns.length && s.returns[0].at <= s.t) {
    const sink = L.slots.find((x) => x.kind === "sink");
    let n = 0;
    while (s.returns.length && s.returns[0].at <= s.t) n += s.returns.shift()!.n;
    if (sink && n > 0) {
      s.slots[sink.id].dirty += n;
      emit(s, { k: "dirty", n });
    }
  }
  s.tables.forEach((t, k) => {
    const spot = L.tables[k];
    if (t.state === "wait" && s.t >= t.deadline) {
      // 화나서 떠남 — 이미 나간 접시는 반납
      const plates = t.dishes.filter((d, i) => t.served[i] && d !== "cider").length;
      if (plates > 0) s.returns.push({ at: s.t + DIRTY_RETURN_MS, n: plates });
      s.score -= ANGRY_PENALTY;
      s.angry += 1;
      t.state = "leave";
      t.until = s.t + TABLE_CLEAR_MS;
      t.mood = -1;
      emit(s, { k: "angry", t: k, x: spot.x, z: spot.z });
    } else if (t.state === "eat" && s.t >= t.until) {
      const plates = t.dishes.filter((d) => d !== "cider").length;
      if (plates > 0) s.returns.push({ at: s.t + DIRTY_RETURN_MS, n: plates });
      t.state = "leave";
      t.until = s.t + TABLE_CLEAR_MS;
      emit(s, { k: "leave", t: k, x: spot.x, z: spot.z });
    } else if (t.state === "leave" && s.t >= t.until) {
      t.state = "empty";
    }
  });
}

function pickWeighted<T>(s: MatchState, table: [T, number][]): T {
  const total = table.reduce((a, [, w]) => a + w, 0);
  let r = rnd(s) * total;
  for (const [k, w] of table) {
    r -= w;
    if (r <= 0) return k;
  }
  return table[0][0];
}

/** 영업 진행(0~1)에 따른 메뉴 비율 */
export function menuTable(s: MatchState): [DishId, number][] {
  const u = Math.min(1, Math.max(0, (s.t - s.workStart) / (s.workEnd - s.workStart)));
  return MENU_EARLY.map(([k, w], i) => [k, w + (MENU_LATE[i][1] - w) * u]);
}

/** 지금 분당 손님 수 */
export function guestRate(s: MatchState): number {
  const u = (s.t - s.workStart) / (s.workEnd - s.workStart);
  return BASE_PER_MIN * peopleFactor(s.seatCount) * LEVEL_INFO[s.options.level].rate * ramp(u) * (isTv(s) ? TV_RATE : 1);
}

export function patienceFor(s: MatchState, dishes: DishId[], group: boolean): number {
  const base = Math.max(...dishes.map((d) => DISH_INFO[d].patience));
  return Math.round(base * 1000 * LEVEL_INFO[s.options.level].patience * (group ? GROUP_PATIENCE : 1));
}

export function seatGuest(s: MatchState, k: number, dishes: DishId[], group: boolean) {
  const t = s.tables[k];
  const L = layoutOf(s);
  t.state = "wait";
  t.dishes = dishes;
  t.served = dishes.map(() => false);
  t.group = group;
  t.at = s.t;
  t.patienceMs = patienceFor(s, dishes, group);
  t.deadline = s.t + t.patienceMs;
  t.guest = Math.floor(rnd(s) * 1e6);
  t.earned = 0;
  t.mood = 0;
  s.guests += 1;
  emit(s, { k: "guest", t: k, dishes, group });
  void L;
}

function guests(s: MatchState) {
  if (s.t < s.nextGuestAt || s.workEnd - s.t < 6000) return;
  const empty = s.tables.map((t, k) => (t.state === "empty" ? k : -1)).filter((k) => k >= 0);
  if (empty.length === 0) return;
  const k = empty[Math.floor(rnd(s) * empty.length)];
  const group = s.groupPending;
  s.groupPending = false;
  const dishes: DishId[] = [pickWeighted(s, menuTable(s))];
  if (group) {
    let d2 = pickWeighted(s, menuTable(s));
    if (d2 === dishes[0]) d2 = pickWeighted(s, menuTable(s));
    dishes.push(d2);
  }
  seatGuest(s, k, dishes, group);
  const interval = 60_000 / Math.max(0.1, guestRate(s));
  s.nextGuestAt = s.t + interval * (0.75 + rnd(s) * 0.5);
}

/* ── 🐈 길고양이 ─────────────────────────────────────────────────── */

function catPrey(s: MatchState, L: Layout): Slot | null {
  let best: Slot | null = null;
  let bs = -Infinity;
  for (const sl of L.slots) {
    if (sl.kind !== "counter" && sl.kind !== "board") continue;
    const it = itemOf(s, s.slots[sl.id].item);
    if (!it || it.kind === "plate" || it.kind === "ext" || it.kind === "trash") continue;
    const v = (it.kind === "chicken" ? 3 : it.kind === "eomuk" ? 2 : 1) + rnd(s) * 0.5;
    if (v > bs) {
      bs = v;
      best = sl;
    }
  }
  return best;
}

function cat(s: MatchState, dt: number, L: Layout) {
  const c = s.cat;
  if (!c) return;
  const dx = c.tx - c.x;
  const dz = c.tz - c.z;
  const d = Math.hypot(dx, dz);
  const sp = CAT_SPEED * (c.phase === "out" ? 1.25 : 1) * dt;
  if (d > 1e-4) {
    c.face = Math.atan2(dz, dx);
    const k = Math.min(1, sp / d);
    c.x += dx * k;
    c.z += dz * k;
  }
  // 사람이 닿으면 떨어뜨리고 도망
  for (const p of s.players) {
    if (Math.hypot(p.x - c.x, p.z - c.z) > BODY_R + CAT_R + 0.1) continue;
    if (c.item >= 0) {
      const it = itemOf(s, c.item);
      if (it) {
        const q = clampFloor(L, c.x, c.z, 0.25);
        it.where = "floor";
        it.x = q.x;
        it.z = q.z;
        it.holder = -1;
      }
      c.item = -1;
      p.stats.catChases += 1;
      emit(s, { k: "catDrop", s: p.seat, x: c.x, z: c.z });
    }
    c.phase = "out";
    c.tx = c.x < 0 ? -L.W / 2 - 1.5 : L.W / 2 + 1.5;
    c.tz = L.H / 2 - 1;
    break;
  }
  if (c.item >= 0) {
    const it = itemOf(s, c.item);
    if (it) {
      it.x = c.x;
      it.z = c.z;
    }
  }
  if (c.phase === "in") {
    const st = c.slot >= 0 ? s.slots[c.slot] : null;
    if (!st || st.item < 0) {
      const prey = catPrey(s, L);
      if (prey) {
        c.slot = prey.id;
        c.tx = prey.x;
        c.tz = prey.z;
      } else {
        c.phase = "out";
        c.tx = L.W / 2 + 1.5;
        c.tz = L.H / 2 - 1;
      }
    } else if (d < 0.2) {
      const it = itemOf(s, st.item);
      st.item = -1;
      st.prog = 0;
      if (it) {
        it.where = "cat";
        it.slot = -1;
        c.item = it.id;
        emit(s, { k: "catSteal", kind: it.kind, x: c.x, z: c.z });
      }
      c.phase = "out";
      c.tx = c.x < 0 ? -L.W / 2 - 1.5 : L.W / 2 + 1.5;
      c.tz = L.H / 2 - 1;
    }
  } else if (Math.abs(c.x) > L.W / 2 + 1.2) {
    const stolen = c.item >= 0;
    if (stolen) {
      const it = itemOf(s, c.item);
      if (it) it.where = "gone";
    }
    s.cat = null;
    emit(s, { k: "catGone", stolen });
  }
}

/* ── 🚨 돌발 사건 ──────────────────────────────────────────────────── */

function incidents(s: MatchState, L: Layout) {
  const inc = s.incident;
  if (inc && s.t >= inc.until) {
    s.incident = null;
    if (inc.k === "soldout" && inc.slot >= 0) s.slots[inc.slot].soldOut = false;
    emit(s, { k: "incidentEnd", e: inc.k });
  }
  if (!s.options.incidents || s.incident || s.t < s.nextIncidentAt) return;
  if (s.workEnd - s.t < 10_000) return;
  const pool = INCIDENT_KINDS.filter((k) => k !== s.lastIncident && !(k === "group" && s.tables.every((t) => t.state !== "empty" && t.state !== "leave")));
  const k = pool[Math.floor(rnd(s) * pool.length)];
  s.lastIncident = k;
  s.nextIncidentAt = s.t + INCIDENT_EVERY_MS;
  s.incident = { k, at: s.t, until: s.t + INCIDENT_INFO[k].ms, slot: -1 };
  let a = -1;
  if (k === "group") {
    s.groupPending = true;
    s.nextGuestAt = Math.min(s.nextGuestAt, s.t + 600);
  } else if (k === "soldout") {
    const crates = L.slots.filter((x) => x.kind === "crate" && CRATE_KINDS.includes(x.ing!));
    const pick = crates[Math.floor(rnd(s) * crates.length)];
    s.slots[pick.id].soldOut = true;
    s.incident.slot = pick.id;
    a = pick.id;
  } else if (k === "cat") {
    const fromLeft = rnd(s) < 0.5;
    s.cat = { x: fromLeft ? -L.W / 2 - 1 : L.W / 2 + 1, z: L.H / 2 - 1, tx: 0, tz: (L.passZ0 + L.passZ1) / 2, phase: "in", slot: -1, item: -1, face: 0 };
    const prey = catPrey(s, L);
    if (prey) {
      s.cat.slot = prey.id;
      s.cat.tx = prey.x;
      s.cat.tz = prey.z;
    }
    a = fromLeft ? 0 : 1;
  } else if (k === "tv") {
    s.nextGuestAt = Math.min(s.nextGuestAt, s.t + 1500);
  }
  emit(s, { k: "incident", e: k, a });
}

/* ── 별 · 끝 ─────────────────────────────────────────────────────── */

export function starsFor(s: MatchState, score = s.score): number {
  return s.targets.filter((t) => score >= t).length;
}

function updateStars(s: MatchState) {
  const n = starsFor(s);
  if (n > s.stars) {
    s.stars = n;
    emit(s, { k: "star", n });
  }
}

export function computeRanks(s: MatchState): number[] {
  const ok = starsFor(s) >= 1;
  return s.players.map(() => (ok ? 1 : 2));
}

function finishMatch(s: MatchState) {
  s.phase = "gameOver";
  s.phaseStart = s.t;
  s.incident = null;
  s.cat = null;
  for (const p of s.players) {
    p.move = "none";
    p.act = "none";
  }
  s.stars = starsFor(s);
  s.ranks = computeRanks(s);
  emit(s, { k: "over" });
}

export function timeLeft(s: MatchState): number {
  if (s.phase === "countdown") return s.workEnd - s.workStart;
  if (s.phase === "gameOver") return 0;
  return Math.max(0, s.workEnd - s.t);
}

/** 화면 안내용: 기구 진행 0~1 (익는 중), 탐까지 남은 비율 등 */
export function cookerView(s: MatchState, slotId: number): { cs: CookState; frac: number; dish: DishId | null; contents: Need[] } {
  const L = layoutOf(s);
  const sl = L.slots[slotId];
  const st = s.slots[slotId];
  if (!sl.cooker) return { cs: "idle", frac: 0, dish: null, contents: [] };
  const info = COOKER_INFO[sl.cooker];
  let frac = 0;
  if (st.cs === "cooking") frac = st.prog / info.cookMs;
  else if (st.cs === "done") frac = st.over / (info.burnMs + (st.chef ? CHEF_BURN_EXTRA_MS : 0));
  else if (st.cs === "burnt") frac = info.fire ? st.fireT / FIRE_AFTER_MS : 1;
  else if (st.cs === "fire") frac = 1 - st.fireHp / EXTINGUISH_MS;
  return { cs: st.cs, frac: Math.max(0, Math.min(1, frac)), dish: info.dish, contents: st.contents };
}

/** 이 기구가 만드는 메뉴 */
export function cookerDish(k: CookerKind): DishId {
  return COOKER_INFO[k].dish;
}
