/**
 * 한판 붙자! 시합 계산 (룰북 §3~§8) — 초당 60번, 정수만.
 *
 * 온라인에서는 두 기기가 서로의 입력만 주고받고 이 함수를 똑같이 돌린다(rollback.ts). 그래서
 * - 상태는 숫자뿐인 평평한 객체라 싸게 복사하고(cloneSim) 그대로 보내고(packSim) 비교한다(hashSim)
 * - Math.random · 시각 · 소수 계산을 쓰지 않는다. 무작위가 필요하면 상태 안의 rng를 쓴다
 * - 규칙(Rules)은 시합 내내 그대로라 상태에 넣지 않는다
 */

import {
  BODY,
  BURST_COST,
  CROUCH_H,
  EDGE,
  FPS,
  GAUGE_MAX,
  GRAVITY,
  SHOTS,
  SLOTS,
  STAND_H,
  START_X,
  fighterAt,
  scaleAt,
  slotIndex,
  type Hit,
  type Impact,
  type Move,
  type ShotKind,
  type Slot,
} from "./data";

/** 계산이 달라지면 올린다 — 다른 버전끼리는 붙이지 않는다 */
export const SIM_VERSION = 1;

/* ── 입력 ───────────────────────────────────────────────────────────── */

export const IN = { left: 1, right: 2, up: 4, down: 8, L: 16, H: 32, S: 64, G: 128, U: 256, D: 512, B: 1024 } as const;

/* ── 상태 ───────────────────────────────────────────────────────────── */

export const PH = { intro: 0, ready: 1, fight: 2, ko: 3, win: 4, over: 5 } as const;

/** 선수의 상태 */
export const ST = {
  idle: 0,
  crouch: 1,
  squat: 2,
  air: 3,
  land: 4,
  dash: 5,
  back: 6,
  move: 7,
  guard: 8,
  hit: 9,
  fly: 10,
  down: 11,
  rise: 12,
  hold: 13,
  thrown: 14,
  tech: 15,
  burst: 16,
  roll: 17,
  win: 18,
  lose: 19,
  parry: 20,
} as const;

export interface Body {
  ch: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** 남은 밀림 거리 */
  sl: number;
  face: number;
  hp: number;
  gauge: number;
  st: number;
  t: number;
  /** 하고 있는 기술 (SLOTS 번호, 없으면 −1) */
  mv: number;
  /** 앉음 · 막는 중 · 걷는 방향(−1 0 1, 앞이 +) */
  cro: number;
  gd: number;
  wk: number;
  stun: number;
  /** 맞는 모습 0 고개 1 배 2 다리 */
  hk: number;
  seen: number;
  touch: number;
  tt: number;
  combo: number;
  cdmg: number;
  jug: number;
  seq: number;
  prev: number;
  bL: number;
  bH: number;
  bS: number;
  bG: number;
  bU: number;
  bD: number;
  /** 공격 단추와 함께 누른 방향 (IN의 왼쪽·오른쪽·아래) */
  bV: number;
  tL: number;
  tR: number;
  /** 두 번 두드린 방향 (−1 왼쪽, 1 오른쪽, 0 없음) */
  dd: number;
  /** 막기를 누른 지 · 뗀 지 · 정확히 막기 자격 */
  gf: number;
  gr: number;
  gk: number;
  air: number;
  arm: number;
  /** 잡기 금지 남은 프레임 · 벽에 이미 부딪혔나 */
  ng: number;
  wall: number;
  /** 잡아서 던지는 방향 */
  td: number;
  // 기록
  sD: number;
  sX: number;
  sC: number;
  sT: number;
  sK: number;
  sJ: number;
  sS: number;
  sN: number;
  sB: number;
  sP: number;
  // 봇의 생각 (bot.ts)
  aP: number;
  aT: number;
  aR: number;
  aI: number;
  aS: number;
}

export interface ShotBody {
  k: number;
  own: number;
  x: number;
  vx: number;
  t: number;
  hits: number;
  gap: number;
}

export interface Sim {
  frame: number;
  phase: number;
  pt: number;
  round: number;
  w0: number;
  w1: number;
  clock: number;
  stop: number;
  frz: number;
  by: number;
  /** 느린 화면: 세 프레임에 한 번만 움직인다 (그리는 쪽은 sub/3만큼 이어 그린다) */
  sub: number;
  rng: number;
  sudden: number;
  /** 지난 라운드 승자 (−1 무승부, −2 아직) · 끝난 까닭 0 KO 1 시간 */
  last: number;
  why: number;
  f: [Body, Body];
  shots: ShotBody[];
}

export interface Rules {
  chars: [number, number];
  /** 이겨야 하는 라운드 수 */
  need: number;
  sec: number;
  /** 시작 체력 (선수 체력의 ‰) · 시작 기력 */
  hp: [number, number];
  gauge: [number, number];
  /** 봇 단계 (0 = 사람) */
  ai: [number, number];
  seed: number;
  /** 연습장: 시간이 안 가고 쓰러지지 않는다 */
  train?: boolean;
}

export const SHOT_KINDS: readonly ShotKind[] = ["wind", "charm", "bolt", "seal", "tiger", "moon"];
export const IMPACTS: readonly Impact[] = ["fist", "kick", "blade", "magic", "body"];

export type EvKind =
  | "round" | "fight" | "over" | "roundEnd" | "ko" | "time"
  | "swing" | "hit" | "guard" | "just" | "armor" | "parry" | "ground" | "wall" | "trip"
  | "shot" | "clash" | "seal" | "bolt"
  | "jump" | "land" | "dash" | "roll" | "burst" | "super" | "deny"
  | "grab" | "slam" | "tech";

/** 연출용 사건. s = 한 사람, a·b = 종류별 값 (hit: a 피해 b 1 카운터 2 틈 노리기 + 10×종류) */
export interface Ev {
  k: EvKind;
  f: number;
  s: number;
  x: number;
  y: number;
  a: number;
  b: number;
}

export const INTRO_T = 110;
export const READY_T = 84;
export const FIGHT_AT = 58;
export const KO_T = 132;
export const WIN_T = 140;
const BUF = 9;
const JUGGLE_MAX = 5;
const MAX_GAP = 5400;
const SUPER_FREEZE = 44;

export const maxHp = (r: Rules, k: number) => fighterAt(r.chars[k]).hp;

function newBody(ch: number, x: number, face: number, hp: number, gauge: number): Body {
  return {
    ch, x, y: 0, vx: 0, vy: 0, sl: 0, face, hp, gauge,
    st: ST.idle, t: 0, mv: -1, cro: 0, gd: 0, wk: 0, stun: 0, hk: 0,
    seen: 0, touch: 0, tt: 0, combo: 0, cdmg: 0, jug: 0, seq: 0,
    prev: 0, bL: 99, bH: 99, bS: 99, bG: 99, bU: 99, bD: 99, bV: 0, tL: 99, tR: 99, dd: 0,
    gf: 0, gr: 99, gk: 0, air: 0, arm: 0, ng: 0, wall: 0, td: 0,
    sD: 0, sX: 0, sC: 0, sT: 0, sK: 0, sJ: 0, sS: 0, sN: 0, sB: 0, sP: 0,
    aP: 0, aT: 0, aR: 0, aI: 0, aS: 0,
  };
}

export function newSim(r: Rules): Sim {
  const hp = (k: 0 | 1) => Math.max(1, Math.floor((maxHp(r, k) * r.hp[k]) / 1000));
  return {
    frame: 0,
    phase: PH.intro,
    pt: 0,
    round: 1,
    w0: 0,
    w1: 0,
    clock: r.sec * FPS,
    stop: 0,
    frz: 0,
    by: -1,
    sub: 0,
    rng: (r.seed | 0) || 1,
    sudden: 0,
    last: -2,
    why: 0,
    f: [newBody(r.chars[0], -START_X, 1, hp(0), r.gauge[0]), newBody(r.chars[1], START_X, -1, hp(1), r.gauge[1])],
    shots: [],
  };
}

/* ── 복사 · 보내기 · 비교 ───────────────────────────────────────────── */

const BODY_KEYS = Object.keys(newBody(0, 0, 1, 1, 0)) as (keyof Body)[];
const SHOT_KEYS = ["k", "own", "x", "vx", "t", "hits", "gap"] as const satisfies readonly (keyof ShotBody)[];
const SIM_KEYS = ["frame", "phase", "pt", "round", "w0", "w1", "clock", "stop", "frz", "by", "sub", "rng", "sudden", "last", "why"] as const satisfies readonly (keyof Sim)[];

export function cloneSim(s: Sim): Sim {
  return { ...s, f: [{ ...s.f[0] }, { ...s.f[1] }], shots: s.shots.map((p) => ({ ...p })) };
}

export function packSim(s: Sim): number[] {
  const out: number[] = SIM_KEYS.map((k) => s[k]);
  for (const b of s.f) for (const k of BODY_KEYS) out.push(b[k]);
  for (const p of s.shots) for (const k of SHOT_KEYS) out.push(p[k]);
  return out;
}

/** 다른 기기가 보낸 상태. 길이나 값이 이상하면 null */
export function unpackSim(a: unknown): Sim | null {
  const head = SIM_KEYS.length, body = BODY_KEYS.length;
  if (!Array.isArray(a) || a.length < head + body * 2 || (a.length - head - body * 2) % SHOT_KEYS.length || a.length > head + body * 2 + SHOT_KEYS.length * 12) return null;
  if (!a.every((v) => Number.isInteger(v))) return null;
  let i = 0;
  const s = { f: [], shots: [] } as unknown as Sim;
  for (const k of SIM_KEYS) (s as unknown as Record<string, number>)[k] = a[i++];
  for (let n = 0; n < 2; n++) {
    const b = {} as Record<string, number>;
    for (const k of BODY_KEYS) b[k] = a[i++];
    (s.f as unknown as Body[]).push(b as unknown as Body);
  }
  while (i < a.length) {
    const p = {} as Record<string, number>;
    for (const k of SHOT_KEYS) p[k] = a[i++];
    if (p.k < 0 || p.k >= SHOT_KINDS.length) return null;
    s.shots.push(p as unknown as ShotBody);
  }
  if (s.f.some((b) => b.mv < -1 || b.mv >= SLOTS.length)) return null;
  return s;
}

export function hashSim(s: Sim): number {
  let h = 0x811c9dc5;
  for (const v of packSim(s)) {
    h = Math.imul(h ^ (v & 0xffff), 0x01000193);
    h = Math.imul(h ^ (v >> 16), 0x01000193);
  }
  return h | 0;
}

/** 상태 안의 무작위 (0 ~ n−1) */
export function roll(s: Sim, n: number): number {
  let x = s.rng | 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  s.rng = x | 0 || 1;
  return ((x >>> 1) % n) | 0;
}

/* ── 읽기 ───────────────────────────────────────────────────────────── */

export const moveOf = (b: Body): Move | null => (b.mv >= 0 ? fighterAt(b.ch).moves[SLOTS[b.mv]] : null);
const sign = (n: number) => (n > 0 ? 1 : n < 0 ? -1 : 0);
/** 입력의 가로 방향 (둘 다 누르면 0) */
const dirOf = (i: number) => (i & IN.right ? 1 : 0) - (i & IN.left ? 1 : 0);
/** 지금 바로 움직일 수 있나 */
export const free = (b: Body) => b.st === ST.idle || b.st === ST.crouch;
const grounded = (b: Body) => b.y <= 0 && b.vy <= 0;

/** 막는 중이거나 누워 있는 동안의 무적 (1 타격 2 잡기 4 장풍 8 공중 공격 16 상단) */
export function invOf(b: Body): number {
  switch (b.st) {
    case ST.down:
    case ST.rise:
    case ST.burst:
    case ST.roll:
    case ST.hold:
    case ST.thrown:
    case ST.tech:
    case ST.win:
    case ST.lose:
    case ST.parry:
      return 15;
    case ST.back:
      return b.t < 8 ? 7 : 0;
    case ST.fly:
      return b.jug >= JUGGLE_MAX ? 15 : 2;
    case ST.move: {
      const m = moveOf(b);
      let v = 0;
      for (const [a, z, bits] of m?.inv ?? []) if (b.t >= a && b.t < z) v |= bits;
      return v;
    }
    default:
      return 0;
  }
}

/** 맞는 몸 상자 [x0, x1, y0, y1] */
export function hurtOf(b: Body): [number, number, number, number] {
  if (b.st === ST.fly) return [b.x - 420, b.x + 420, b.y - 60, b.y + 900];
  const m = b.st === ST.move ? moveOf(b) : null;
  const w = BODY + 35;
  if (b.y > 0) return [b.x - w, b.x + w, b.y + 100, b.y + 1500];
  let top = STAND_H;
  if (b.st === ST.crouch || (b.cro && (b.st === ST.guard || b.st === ST.hit)) || m?.low) top = CROUCH_H;
  if (invOf(b) & 16) top = Math.min(top, 780);
  return [b.x - w, b.x + w, 0, top];
}

const overlap = (a: readonly number[], b: readonly number[]) => a[0] < b[1] && a[1] > b[0] && a[2] < b[3] && a[3] > b[2];

/** 기술의 때리는 상자를 무대 좌표로 */
export function hitBox(b: Body, h: Hit): [number, number, number, number] {
  const [x0, x1, y0, y1] = h.box;
  return b.face > 0 ? [b.x + x0, b.x + x1, b.y + y0, b.y + y1] : [b.x - x1, b.x - x0, b.y + y0, b.y + y1];
}

/** 뻗은 팔다리도 맞는다: 때리는 동안과 거두는 동안 */
function limbBox(b: Body): [number, number, number, number] | null {
  if (b.st !== ST.move) return null;
  const m = moveOf(b);
  if (!m || m.kind === "super") return null;
  for (const h of m.hits) {
    if (b.t < h.at - 1 || b.t >= h.at + h.len + 7) continue;
    const [, x1, y0, y1] = h.box;
    const reach = Math.floor((Math.min(x1, 1000) * 7) / 10);
    return b.face > 0 ? [b.x, b.x + reach, b.y + y0 + 60, b.y + y1 - 60] : [b.x - reach, b.x, b.y + y0 + 60, b.y + y1 - 60];
  }
  return null;
}

/* ── 한 프레임 ──────────────────────────────────────────────────────── */

type Emit = (k: EvKind, s: number, x: number, y: number, a?: number, b?: number) => void;

/**
 * 이번 프레임이 시작될 때의 상대. 두 선수를 차례로 계산하지만 둘 다 이것만 보고 움직이므로,
 * 왼쪽·오른쪽 자리를 바꿔도 시합이 거울처럼 똑같다.
 */
interface Foe {
  x: number;
  mv: number;
  /** 그 상대의 공격이 곧 닿나 */
  near: boolean;
}
/** 상대를 보는 쪽. 꼭 겹쳐 있으면 보던 쪽 그대로 */
const toward = (b: Body, x: number) => sign(x - b.x) || b.face;
const foeOf = (s: Sim, k: number): Foe => ({ x: s.f[1 - k].x, mv: s.f[1 - k].mv, near: threatened(s, k) });

function set(b: Body, st: number) {
  b.st = st;
  b.t = 0;
  if (st !== ST.move) b.mv = -1;
  b.gd = 0;
  b.wk = 0;
}

function settle(b: Body) {
  set(b, ST.idle);
  b.seq = 0;
  b.vx = 0;
  b.cro = 0;
}

/** 버튼을 누른 지 몇 프레임인지 센다. 멈춘 동안(held)에는 새로 누른 것만 받는다 */
function feed(b: Body, inp: number, held: boolean) {
  const edge = inp & ~b.prev;
  const tick = held ? 0 : 1;
  const up = (v: number, bit: number) => (edge & bit ? 0 : Math.min(99, v + tick));
  b.bL = up(b.bL, IN.L);
  b.bH = up(b.bH, IN.H);
  b.bS = up(b.bS, IN.S);
  b.bG = up(b.bG, IN.G);
  b.bU = up(b.bU, IN.U);
  // 기술의 방향은 단추를 누른 순간의 것이다: 때리는 순간의 멈춤 동안 톡 눌러도 앞·아래가 사라지지 않는다.
  // 방향이 단추보다 조금 늦어도 받아 준다
  const way = inp & (IN.left | IN.right | IN.down);
  if (edge & (IN.L | IN.H | IN.S)) b.bV = way;
  else if (!b.bV && Math.min(b.bL, b.bH, b.bS) <= 3) b.bV = way;
  const dir = dirOf(inp);
  if (edge & IN.left && dir < 0) {
    if (b.tL < 14) {
      b.bD = 0;
      b.dd = -1;
    }
    b.tL = 0;
  } else b.tL = Math.min(99, b.tL + 1);
  if (edge & IN.right && dir > 0) {
    if (b.tR < 14) {
      b.bD = 0;
      b.dd = 1;
    }
    b.tR = 0;
  } else b.tR = Math.min(99, b.tR + 1);
  if (edge & IN.D) {
    b.bD = 0;
    b.dd = dir || b.face;
  } else if (b.bD > 0 || held) b.bD = Math.min(99, b.bD + tick);
  else b.bD = 1;
  b.prev = inp;
}

function startMove(s: Sim, k: number, foe: Foe, slot: Slot, emit: Emit) {
  const b = s.f[k];
  const m = fighterAt(b.ch).moves[slot];
  if (!m.air) b.face = toward(b, foe.x);
  b.st = ST.move;
  b.t = 0;
  b.mv = slotIndex(slot);
  b.seen = 0;
  b.touch = 0;
  b.tt = 0;
  b.arm = 0;
  b.gd = 0;
  b.wk = 0;
  b.cro = m.low ? 1 : 0;
  if (!m.air) b.vx = 0;
  if (m.kind === "light") b.bL = 99;
  else if (m.kind === "heavy") b.bH = 99;
  else if (m.kind === "special") b.bS = 99;
  else if (m.kind === "throw") b.bG = 99;
  else {
    b.bU = 99;
    b.gauge = 0;
    b.sS++;
    s.frz = SUPER_FREEZE;
    s.by = k;
    emit("super", k, b.x, b.y);
    return;
  }
  emit("swing", k, b.x, b.y, b.mv);
}

/** 눌러 둔 버튼으로 시작할 기술. level = 지금 하던 기술의 급 (0 없음 · 1 약 · 2 강 · 3 필살) */
function pick(b: Body, level: number): Slot | null {
  const fwd = dirOf(b.bV) === b.face;
  const down = (b.bV & IN.down) !== 0;
  if (b.bU < BUF && b.gauge >= GAUGE_MAX) return "SUP";
  if (level === 0 && b.bG < BUF) return "THR";
  if (level < 3 && b.bS < BUF) return down ? "DS" : fwd ? "FS" : "S";
  if (level < 2 && b.bH < BUF) return down ? "CH" : fwd ? "FH" : "H";
  if (level < 2 && b.bL < BUF) {
    if (level === 0) return down ? "CL" : "L1";
    const now = SLOTS[b.mv];
    if (now === "L1") return "L2";
    if (now === "L2") return "L3";
    if (now === "CL") return b.seq < 1 && down ? "CL" : "L2";
  }
  return null;
}

/** 서 있거나 앉은 선수가 이번 프레임에 할 일 */
function act(s: Sim, k: number, foe: Foe, inp: number, emit: Emit) {
  const b = s.f[k];
  const who = fighterAt(b.ch);
  b.face = toward(b, foe.x);
  const dir = dirOf(inp);
  const slot = pick(b, 0);
  if (slot) {
    b.seq = 0;
    startMove(s, k, foe, slot, emit);
    return;
  }
  if (b.bU === 0 && b.gauge < GAUGE_MAX) emit("deny", k, b.x, b.y);
  if (b.bD < BUF && b.dd) {
    const fwd = b.dd === b.face;
    b.bD = 99;
    set(b, fwd ? ST.dash : ST.back);
    b.cro = 0;
    emit("dash", k, b.x, b.y, fwd ? 1 : 0);
    return;
  }
  if (inp & IN.up) {
    set(b, ST.squat);
    b.cro = 0;
    b.td = dir;
    return;
  }
  const down = (inp & IN.down) !== 0;
  const st = down ? ST.crouch : ST.idle;
  if (b.st !== st) {
    b.st = st;
    b.t = 0;
  }
  b.cro = down ? 1 : 0;
  // 막기: 뒤로(상대 반대쪽) 또는 막기 버튼. 상대가 때리는 중이면 물러서지 않고 막는 자세를 잡는다
  const back = dir === -b.face;
  b.gd = inp & IN.B || (back && foe.near) ? 1 : 0;
  b.wk = 0;
  b.vx = 0;
  if (!down && dir && !b.gd) {
    b.wk = dir === b.face ? 1 : -1;
    b.x += dir * who.walk[b.wk > 0 ? 0 : 1];
  }
}

/** 상대의 기술이나 날아오는 것이 곧 닿을 거리인가 */
function threatened(s: Sim, k: number): boolean {
  const b = s.f[k], o = s.f[1 - k];
  const m = o.st === ST.move ? moveOf(o) : null;
  if (m) {
    const last = m.hits.length ? m.hits[m.hits.length - 1] : null;
    if (last && o.t < last.at + last.len && Math.abs(o.x - b.x) < Math.min(2600, last.box[1] + 900)) return true;
  }
  return s.shots.some((p) => p.own !== k && Math.abs(p.x - b.x) < 1500 && (p.vx === 0 || sign(b.x - p.x) === sign(p.vx)));
}

/** 하던 기술에서 다음 기술로 잇기 (닿은 뒤 잠깐 동안만) */
function cancel(s: Sim, k: number, foe: Foe, m: Move, emit: Emit): boolean {
  const b = s.f[k];
  if (m.air) {
    if (m.id === "JL" && b.touch && b.bH < BUF && b.t - b.tt < 14) {
      startMove(s, k, foe, "JH", emit);
      return true;
    }
    return false;
  }
  if (m.kind === "super" || m.kind === "throw") return false;
  const thrown = m.shot && b.t > m.shot.at + 2 && b.t < m.shot.at + 18;
  if (!(b.touch && b.t - b.tt < 14) && !thrown) return false;
  if (!grounded(b)) return false;
  const level = m.kind === "special" ? 3 : m.kind === "heavy" || m.id === "L3" ? 2 : 1;
  const slot = pick(b, level);
  if (!slot) return false;
  const seq = b.seq;
  startMove(s, k, foe, slot, emit);
  b.seq = seq + 1;
  return true;
}

function think(s: Sim, k: number, foe: Foe, inp: number, emit: Emit) {
  const b = s.f[k];
  const who = fighterAt(b.ch);
  b.t++;
  if (b.ng > 0) b.ng--;
  // 막기 버튼/뒤로를 누른 지
  const away = b.x === foe.x ? -b.face : sign(b.x - foe.x);
  if (inp & IN.B || dirOf(inp) === away) {
    if (b.gf === 0) b.gk = b.gr >= 10 ? 1 : 0;
    b.gf = Math.min(99, b.gf + 1);
    b.gr = 0;
  } else {
    b.gf = 0;
    b.gr = Math.min(99, b.gr + 1);
  }
  // 탈출: 맞는 중에 초필살 버튼 (기력 절반)
  if ((b.st === ST.hit || b.st === ST.fly) && b.bU < BUF && b.gauge >= BURST_COST && b.hp > 0 && foe.mv !== slotIndex("SUP")) {
    b.gauge -= BURST_COST;
    b.bU = 99;
    b.combo = 0;
    b.sB++;
    set(b, ST.burst);
    b.stun = 0;
    b.vx = 0;
    b.vy = 0;
    b.sl = 0;
    b.cro = 0;
    emit("burst", k, b.x, b.y + 900);
    return;
  }
  switch (b.st) {
    case ST.idle:
    case ST.crouch:
      act(s, k, foe, inp, emit);
      return;
    case ST.squat:
      if (b.t >= 4) {
        set(b, ST.air);
        b.air = 0;
        const d = dirOf(inp) || b.td;
        b.vx = d * (d === b.face ? who.jumpX : Math.floor((who.jumpX * 9) / 10));
        b.vy = who.jump;
        b.y = 1;
        emit("jump", k, b.x, 0);
      }
      return;
    case ST.air: {
      const s1: Slot | null = b.air ? null : b.bH < BUF ? "JH" : b.bL < BUF ? "JL" : null;
      if (s1) {
        b.air = 1;
        startMove(s, k, foe, s1, emit);
      }
      return;
    }
    case ST.land:
      if (b.t >= b.stun) {
        settle(b);
        act(s, k, foe, inp, emit);
      }
      return;
    case ST.dash: {
      if (b.t >= 5) {
        const slot = pick(b, 0);
        if (slot) {
          b.seq = 0;
          startMove(s, k, foe, slot, emit);
          return;
        }
        if (inp & IN.up) {
          set(b, ST.squat);
          b.td = b.face;
          return;
        }
      }
      if (b.t >= 19) {
        settle(b);
        act(s, k, foe, inp, emit);
        return;
      }
      b.x += b.face * (b.t < 13 ? who.dash : Math.floor(who.dash / 2));
      return;
    }
    case ST.back: {
      if (b.t >= 24) {
        settle(b);
        act(s, k, foe, inp, emit);
        return;
      }
      const v = Math.floor((who.dash * 85) / 100);
      if (b.t < 16) b.x -= b.face * (b.t < 11 ? v : Math.floor(v / 2));
      return;
    }
    case ST.move: {
      const m = moveOf(b);
      if (!m) {
        settle(b);
        return;
      }
      if (cancel(s, k, foe, m, emit)) return;
      if (b.t >= m.total) {
        if (b.y > 0) set(b, ST.air);
        else {
          settle(b);
          act(s, k, foe, inp, emit);
        }
        return;
      }
      if (m.hop && b.t === m.hop[0]) {
        b.vy = m.hop[1];
        b.y = Math.max(1, b.y);
      }
      if (m.go) for (const [a, z, v] of m.go) if (b.t >= a && b.t < z) b.x += b.face * v;
      if (m.shot && b.t === m.shot.at) shoot(s, k, foe, m, emit);
      return;
    }
    case ST.guard:
    case ST.hit:
      if (--b.stun <= 0) {
        const cro = b.cro;
        settle(b);
        b.ng = 6;
        b.cro = cro;
        act(s, k, foe, inp, emit);
      }
      return;
    case ST.down:
      if (b.hp > 0 && b.t >= (inp & IN.up ? 12 : 26)) set(b, ST.rise);
      return;
    case ST.rise:
      if (b.t >= 22) {
        settle(b);
        b.ng = 5;
        b.combo = 0;
        act(s, k, foe, inp, emit);
      }
      return;
    case ST.hold:
      if (b.t >= b.stun) settle(b);
      return;
    case ST.tech:
      if (b.t >= 18) settle(b);
      return;
    case ST.burst: {
      if (b.y > 0 && b.t > 6) b.vy = Math.min(b.vy, 0);
      if (b.t >= 26 && b.y <= 0) settle(b);
      return;
    }
    case ST.roll:
      if (b.t < 20) b.x -= b.face * 48;
      if (b.t >= 28) settle(b);
      return;
    case ST.parry: {
      // 되치기: 뒤로 돌아가 한 방
      if (b.t >= 30) settle(b);
      return;
    }
    default:
      return;
  }
}

/** 탈출의 바람: 가까운 상대를 밀어낸다. 둘이 함께 탈출하면 서로 밀리지 않는다 */
function blast(s: Sim, k: number) {
  const b = s.f[k], o = s.f[1 - k];
  if (b.st !== ST.burst || b.t !== 3) return;
  if (Math.abs(o.x - b.x) >= 1900 || o.st === ST.down || o.st === ST.rise || o.st === ST.burst || o.hp <= 0) return;
  set(o, ST.hit);
  o.stun = 26;
  o.hk = 0;
  o.sl = toward(b, o.x) * 1500;
  o.y = 0;
  o.vy = 0;
  o.vx = 0;
  o.touch = 0;
}

function shoot(s: Sim, k: number, foe: Foe, m: Move, emit: Emit) {
  const b = s.f[k];
  const sh = m.shot!;
  const info = SHOTS[sh.kind];
  let x = b.x + b.face * sh.x;
  if (sh.kind === "bolt") {
    const d = Math.max(700, Math.min(3000, (foe.x - b.x) * b.face));
    x = b.x + b.face * d;
  }
  if (sh.kind === "seal") {
    x = b.x + b.face * Math.max(420, Math.min(1500, Math.abs(foe.x - b.x) - 260));
    s.shots = s.shots.filter((p) => p.own !== k || SHOT_KINDS[p.k] !== "seal");
  }
  x = Math.max(-EDGE, Math.min(EDGE, x));
  if (s.shots.length < 8) s.shots.push({ k: SHOT_KINDS.indexOf(sh.kind), own: k, x, vx: b.face * info.speed, t: 0, hits: info.hits, gap: 0 });
  emit(sh.kind === "seal" ? "seal" : "shot", k, x, sh.y || 200, SHOT_KINDS.indexOf(sh.kind));
}

/** 하늘에 있는 동안의 움직임 · 밀림 */
function move(s: Sim, k: number, emit: Emit) {
  const b = s.f[k];
  if (b.sl) {
    const d = Math.trunc(b.sl / 6) + sign(b.sl);
    b.x += d;
    b.sl -= d;
  }
  if (b.st === ST.thrown || b.st === ST.hold) return;
  if (b.y <= 0 && b.vy <= 0) {
    b.y = 0;
    return;
  }
  b.y += b.vy;
  b.vy -= GRAVITY;
  if (b.st === ST.air || b.st === ST.fly || (b.st === ST.move && moveOf(b)?.air)) b.x += b.vx;
  if (b.st === ST.fly && !b.wall && Math.abs(b.x) >= EDGE && Math.abs(b.vx) > 30 && sign(b.vx) === sign(b.x)) {
    b.wall = 1;
    b.vx = -Math.trunc(b.vx / 4);
    b.vy = Math.max(b.vy, 38);
    emit("wall", k, b.x, b.y + 700);
  }
  if (b.y > 0 || b.vy > 0) return;
  b.y = 0;
  b.vy = 0;
  if (b.st === ST.fly) {
    b.vx = 0;
    if (b.hp > 0 && b.bD < 14) {
      b.bD = 99;
      b.combo = 0;
      set(b, ST.roll);
      emit("roll", k, b.x, 0);
    } else {
      set(b, ST.down);
      emit("ground", k, b.x, 0, b.hp > 0 ? 0 : 1);
    }
  } else if (b.st === ST.air || (b.st === ST.move && moveOf(b)?.air)) {
    const late = b.st === ST.move;
    set(b, ST.land);
    b.stun = late ? 5 : 3;
    b.vx = 0;
    emit("land", k, b.x, 0);
  } else b.vx = 0;
}

/** 두 몸이 겹치지 않게 · 무대 밖으로 못 나가게 */
function collide(s: Sim, px: [number, number]) {
  const [a, b] = s.f;
  const ghost = (f: Body) => f.st === ST.thrown || f.st === ST.hold || f.st === ST.down || f.st === ST.fly || f.st === ST.roll || (f.st === ST.move && (() => {
    const p = moveOf(f)?.pass;
    return !!p && f.t >= p[0] && f.t < p[1];
  })());
  const clamp = (f: Body) => (f.x = Math.max(-EDGE, Math.min(EDGE, f.x)));
  clamp(a);
  clamp(b);
  if (!ghost(a) && !ghost(b) && Math.abs(a.y - b.y) < 900) {
    const gap = BODY * 2 - Math.abs(a.x - b.x);
    if (gap > 0) {
      const d = a.x === b.x ? (px[0] <= px[1] ? -1 : 1) : sign(a.x - b.x);
      const h = (gap + 1) >> 1;
      a.x += d * h;
      b.x -= d * h;
      // 벽에 붙은 쪽은 못 밀린다
      for (const [f, o] of [[a, b], [b, a]] as const) {
        const over = Math.abs(f.x) - EDGE;
        if (over > 0) {
          const w = sign(f.x);
          f.x -= w * over;
          o.x -= w * over;
        }
      }
      clamp(a);
      clamp(b);
    }
  }
  // 화면에 둘 다 들어오게: 너무 멀어지면 멀어지는 쪽이 멈춘다
  const far = Math.abs(a.x - b.x) - MAX_GAP;
  if (far > 0) {
    const d = sign(a.x - b.x);
    const ma = (a.x - px[0]) * d, mb = (px[1] - b.x) * d;
    if (ma > 0 && ma === mb) {
      const h = Math.min(ma, (far + 1) >> 1);
      a.x -= d * h;
      b.x += d * h;
    } else if (ma > 0 && ma > mb) a.x -= d * Math.min(far, ma);
    else if (mb > 0) b.x += d * Math.min(far, mb);
    clamp(a);
    clamp(b);
  }
}

/* ── 맞음 ───────────────────────────────────────────────────────────── */

/** 이 공격을 막고 있나: 0 못 막음 · 1 막음 · 2 정확히 막음 */
function guards(b: Body, inp: number, level: Level2, fromX: number): number {
  if (level === "grab" || level === "sky") return 0;
  if (!(free(b) || b.st === ST.guard)) return 0;
  const away = b.x === fromX ? -b.face : sign(b.x - fromX);
  const held = (inp & IN.B) !== 0 || dirOf(inp) === away;
  if (!held && b.st !== ST.guard) return 0;
  const down = (inp & IN.down) !== 0;
  if (level === "low" && !down) return 0;
  if (level === "over" && down) return 0;
  return held && b.gk && b.gf <= 7 ? 2 : 1;
}
type Level2 = Hit["level"];

type Strike = Pick<Hit, "dmg" | "level" | "push" | "launch" | "trip" | "stop" | "fx"> & { hs: number; bs: number; high: number; sup: boolean; chip: number };

const addGauge = (b: Body, n: number) => {
  b.gauge = Math.min(GAUGE_MAX, b.gauge + Math.max(0, Math.floor(n)));
};

/** 상대 d를 한 번 때린다. dir = 밀리는 방향, src = 맞은 자리 */
function land(s: Sim, r: Rules, ak: number, h: Strike, dir: number, x: number, y: number, inp: number, fromX: number, emit: Emit, contact: boolean): "hit" | "guard" | "armor" {
  const a = s.f[ak], d = s.f[1 - ak];
  const g = guards(d, inp, h.level, fromX);
  const fxId = IMPACTS.indexOf(h.fx);
  if (g) {
    d.cro = (inp & IN.down) !== 0 ? 1 : 0;
    d.face = toward(d, fromX);
    s.stop = Math.max(s.stop, h.stop);
    if (g === 2) {
      // 정확히 막기: 닳지 않고 거의 굳지 않는다
      set(d, ST.guard);
      d.stun = Math.max(2, Math.floor(h.bs / 3));
      d.sl = dir * Math.floor(h.push / 3);
      d.sJ++;
      addGauge(d, 60);
      emit("just", 1 - ak, x, y);
    } else {
      set(d, ST.guard);
      d.stun = h.bs;
      d.sl = dir * Math.floor((h.push * 9) / 10);
      if (h.chip) d.hp = Math.max(1, d.hp - Math.floor((h.dmg * h.chip) / 100));
      addGauge(d, h.dmg / 5);
      addGauge(a, h.sup ? 0 : h.dmg / 4);
      emit("guard", 1 - ak, x, y, h.dmg, fxId);
    }
    d.gd = 1;
    if (contact) corner(a, d, dir, h.push);
    return "guard";
  }
  const dm = d.st === ST.move ? moveOf(d) : null;
  if (dm?.armor && d.t >= dm.armor[0] && d.t < dm.armor[1] && !d.arm && !h.sup) {
    d.arm = 1;
    d.hp = Math.max(1, d.hp - Math.floor(h.dmg / 2));
    s.stop = Math.max(s.stop, Math.min(8, h.stop));
    emit("armor", 1 - ak, x, y, Math.floor(h.dmg / 2), fxId);
    return "armor";
  }
  const lastHit = dm?.hits.length ? dm.hits[dm.hits.length - 1] : null;
  const activeEnd = lastHit ? lastHit.at + lastHit.len : (dm?.grab ? dm.grab.at + dm.grab.len : (dm?.shot?.at ?? 0));
  const counter = dm ? d.t < activeEnd : d.st === ST.squat || d.st === ST.dash;
  const punish = !counter && !!dm;
  const inCombo = d.st === ST.hit || d.st === ST.fly;
  if (!inCombo) {
    d.combo = 0;
    d.cdmg = 0;
    d.jug = 0;
    d.wall = 0;
  }
  d.combo++;
  const mhp = maxHp(r, 1 - ak);
  let dmg = Math.floor((h.dmg * scaleAt(d.combo, h.sup)) / 100);
  if (counter) dmg = Math.floor((dmg * 12) / 10);
  if (d.hp * 100 < mhp * 15) dmg = Math.floor((dmg * 8) / 10);
  else if (d.hp * 100 < mhp * 30) dmg = Math.floor((dmg * 9) / 10);
  dmg = Math.max(1, dmg);
  d.hp = Math.max(0, d.hp - dmg);
  d.cdmg += dmg;
  a.sD += dmg;
  a.sX++;
  if (d.combo > a.sC) a.sC = d.combo;
  if (counter) a.sN++;
  if (!h.sup) addGauge(a, (h.dmg * 7) / 10);
  addGauge(d, (dmg * 45) / 100);
  s.stop = Math.max(s.stop, h.stop + (counter ? 3 : 0));
  const wasAir = d.y > 0 || d.st === ST.fly;
  const cro = d.cro;
  d.gd = 0;
  d.vx = 0;
  d.sl = 0;
  d.face = -dir;
  if (d.hp <= 0) {
    set(d, ST.fly);
    d.vx = dir * 40;
    d.vy = Math.max(66, h.launch?.[1] ?? 0);
    d.y = Math.max(1, d.y);
    d.wall = 0;
  } else if (h.trip && !wasAir) {
    set(d, ST.fly);
    d.hk = 2;
    d.vx = dir * 12;
    d.vy = 34;
    d.y = 1;
    emit("trip", 1 - ak, d.x, 0);
  } else if (h.launch || wasAir) {
    const jug = d.jug;
    set(d, ST.fly);
    d.jug = Math.min(9, jug + (h.sup ? 0 : 1));
    const up = h.launch ? h.launch[1] : h.sup ? 44 : 58;
    d.vx = dir * (h.launch ? h.launch[0] : h.sup ? 26 : 18);
    d.vy = Math.max(20, up - jug * 9);
    d.y = Math.max(1, d.y);
    d.hk = 0;
  } else {
    set(d, ST.hit);
    d.cro = cro;
    d.stun = h.hs + (counter ? 6 : 0);
    d.hk = h.high ? 0 : 1;
    d.sl = dir * h.push;
  }
  if (contact) corner(a, d, dir, h.push);
  emit("hit", ak, x, y, dmg, (counter ? 1 : punish ? 2 : 0) + 10 * fxId);
  return "hit";
}

/** 벽에 붙은 상대는 더 못 밀리니 때린 쪽이 밀린다 */
function corner(a: Body, d: Body, dir: number, push: number) {
  if (a.y > 0 || a.st === ST.hit || a.st === ST.fly) return;
  if (Math.abs(d.x) >= EDGE - 60 && sign(d.x) === dir) a.sl = -dir * push;
}

function strikes(s: Sim, r: Rules, inp: [number, number], emit: Emit) {
  // 같은 프레임에 서로 때리면 둘 다 맞는다: 먼저 판정만 모은다
  const found: { k: number; i: number; h: Hit; m: Move; t: number; x: number; y: number }[] = [];
  for (let k = 0; k < 2; k++) {
    const b = s.f[k], o = s.f[1 - k];
    if (b.st !== ST.move || o.hp <= 0) continue;
    const m = moveOf(b);
    if (!m) continue;
    const inv = invOf(o);
    for (let i = 0; i < m.hits.length; i++) {
      const h = m.hits[i];
      if (b.seen & (1 << i) || b.t < h.at || b.t >= h.at + h.len) continue;
      const box = hitBox(b, h);
      const body = hurtOf(o);
      const limb = limbBox(o);
      const onBody = overlap(box, body);
      if (!onBody && !(limb && overlap(box, limb))) continue;
      if (inv & 1 || (inv & 8 && m.air)) continue;
      const x = Math.max(box[0], Math.min(box[1], o.x - sign(o.x - b.x) * 120));
      const y = Math.max(box[2] + 40, Math.min(box[3] - 40, onBody ? Math.min(body[3] - 160, (box[2] + box[3]) >> 1) : (box[2] + box[3]) >> 1));
      found.push({ k, i, h, m, t: b.t, x, y });
      break;
    }
  }
  for (const { k, i, h, m, t, x, y } of found) {
    const b = s.f[k], o = s.f[1 - k];
    b.seen |= 1 << i;
    // 되치기 자세를 때렸다
    const om = o.st === ST.move ? moveOf(o) : null;
    if (om?.parry && o.t >= om.parry.from && o.t < om.parry.to && m.kind !== "super") {
      riposte(s, r, 1 - k, om.parry.dmg, emit);
      return;
    }
    const left = m.total - h.at;
    const st: Strike = {
      dmg: h.dmg,
      level: h.level,
      push: h.push,
      launch: h.launch,
      trip: h.trip,
      stop: h.stop,
      fx: h.fx,
      hs: h.flat ? h.adv[0] : Math.max(6, left + h.adv[0]),
      bs: h.flat ? h.adv[1] : Math.max(4, left + h.adv[1]),
      high: h.box[2] >= 800 ? 1 : 0,
      sup: m.kind === "super",
      chip: m.kind === "special" || m.kind === "super" ? 12 : 0,
    };
    const dir = o.x === b.x ? b.face : sign(o.x - b.x);
    const res = land(s, r, k, st, dir, x, y, inp[1 - k], b.x, emit, true);
    b.touch = res === "hit" ? 2 : Math.max(1, b.touch);
    b.tt = t;
  }
}

/** 되치기 성공: 상대 뒤로 돌아가 한 방 먹인다 */
function riposte(s: Sim, r: Rules, k: number, dmg: number, emit: Emit) {
  const b = s.f[k], o = s.f[1 - k];
  const dir = sign(o.x - b.x) || b.face;
  emit("parry", k, b.x, b.y + 900);
  b.x = Math.max(-EDGE, Math.min(EDGE, o.x + dir * 620));
  set(b, ST.parry);
  b.face = -dir;
  b.sl = 0;
  s.frz = 18;
  s.by = k;
  set(o, ST.hit);
  o.stun = 20;
  o.y = 0;
  o.vy = 0;
  land(s, r, k, { dmg, level: "mid", push: 0, launch: [34, 84], stop: 14, fx: "kick", hs: 20, bs: 1, high: 1, sup: false, chip: 0 }, -dir, o.x, 1100, 0, b.x, emit, false);
}

const GRABBABLE = new Set<number>([ST.idle, ST.crouch, ST.move, ST.dash, ST.back, ST.land, ST.squat]);

function grabs(s: Sim, emit: Emit) {
  const can = (k: number) => {
    const b = s.f[k], o = s.f[1 - k];
    const g = b.st === ST.move ? moveOf(b)?.grab : undefined;
    if (!g || b.t < g.at || b.t >= g.at + g.len || o.hp <= 0) return null;
    const dx = (o.x - b.x) * b.face;
    if (dx < -120 || dx > g.range) return null;
    const inv = invOf(o);
    if (g.sky) {
      if (o.y < 250 || o.y > 1900 || inv & 1 || !(o.st === ST.air || o.st === ST.fly || o.st === ST.move)) return null;
      return g;
    }
    if (o.y > 0 || inv & 2 || o.ng > 0 || !GRABBABLE.has(o.st)) return null;
    return g;
  };
  let g0 = can(0), g1 = can(1);
  if (g0 && g1) {
    // 같은 순간에 서로 잡으면 떨어진다. 한쪽만 풀 수 없는 잡기면 그쪽이 이긴다
    if (g0.tech === g1.tech) {
      untie(s, emit);
      return;
    }
    if (g0.tech) g0 = null;
    else g1 = null;
  }
  for (const [k, g] of [[0, g0], [1, g1]] as const) {
    if (!g) continue;
    const b = s.f[k], o = s.f[1 - k];
    if (b.st !== ST.move) continue;
    const m = moveOf(b)!;
    const back = m.kind === "throw" && dirOf(b.prev) === -b.face;
    const slot = b.mv;
    const end = g.path[g.path.length - 1][0];
    b.st = ST.hold;
    b.t = 0;
    b.mv = slot;
    b.stun = end + 16;
    b.td = back ? -1 : 1;
    b.touch = 2;
    b.sl = 0;
    set(o, ST.thrown);
    o.vx = o.vy = o.sl = 0;
    o.cro = 0;
    o.face = -b.face;
    s.stop = 5;
    emit("grab", k, (b.x + o.x) >> 1, 1000, slot);
    return;
  }
}

function untie(s: Sim, emit: Emit) {
  const [a, b] = s.f;
  const d = a.x <= b.x ? -1 : 1;
  for (const [f, dir] of [[a, d], [b, -d]] as const) {
    set(f, ST.tech);
    f.y = 0;
    f.vy = 0;
    f.vx = 0;
    f.sl = dir * 620;
    f.face = -dir;
    f.bG = 99;
    f.sK++;
  }
  s.stop = 6;
  emit("tech", 0, (a.x + b.x) >> 1, 1100);
}

/** 잡힌 상대를 던지는 길로 옮기고, 끝에서 놓는다 */
function carry(s: Sim, r: Rules, k: number, emit: Emit) {
  const b = s.f[k], o = s.f[1 - k];
  if (b.st !== ST.hold || o.st !== ST.thrown) return;
  const m = fighterAt(b.ch).moves[SLOTS[b.mv]];
  const g = m.grab!;
  if (g.tech && b.t <= 10 && o.bG < 13) {
    untie(s, emit);
    return;
  }
  const p = g.path;
  const end = p[p.length - 1][0];
  let i = 0;
  while (i < p.length - 2 && b.t >= p[i + 1][0]) i++;
  const [f0, x0, y0] = p[i], [f1, x1, y1] = p[i + 1];
  const u = Math.max(0, Math.min(f1 - f0, b.t - f0)), n = Math.max(1, f1 - f0);
  // 뒤로 넘기기: 앞 520에서 머리 위를 지나 등 뒤 760까지
  const dx = b.td < 0 ? 520 - Math.trunc((1280 * Math.min(b.t, end)) / end) : x0 + Math.trunc(((x1 - x0) * u) / n);
  const wall = EDGE - 60;
  let x = b.x + b.face * dx;
  if (Math.abs(x) > wall) {
    // 벽 앞에서 메치면 던지는 쪽이 비켜선다
    const over = x - sign(x) * wall;
    b.x -= over;
    x -= over;
  }
  o.x = x;
  o.y = Math.max(0, y0 + Math.trunc(((y1 - y0) * u) / n));
  if (b.t < end) return;
  const dir = b.td < 0 ? -b.face : b.face;
  o.y = Math.max(1, o.y);
  set(o, ST.fly);
  o.combo = 1;
  o.jug = JUGGLE_MAX;
  o.cdmg = 0;
  o.wall = 0;
  o.face = -dir;
  o.vx = dir * g.release[0];
  o.vy = g.release[1];
  let dmg = g.dmg;
  const mhp = maxHp(r, 1 - k);
  if (o.hp * 100 < mhp * 15) dmg = Math.floor((dmg * 8) / 10);
  else if (o.hp * 100 < mhp * 30) dmg = Math.floor((dmg * 9) / 10);
  o.hp = Math.max(0, o.hp - dmg);
  o.cdmg = dmg;
  b.sD += dmg;
  b.sX++;
  b.sT++;
  if (m.kind !== "super") addGauge(b, (dmg * 6) / 10);
  addGauge(o, (dmg * 4) / 10);
  s.stop = g.stop;
  emit("slam", k, o.x, o.y + 200, dmg, b.mv);
}

function shots(s: Sim, r: Rules, inp: [number, number], emit: Emit) {
  for (const p of s.shots) {
    p.t++;
    p.x += p.vx;
    if (p.gap > 0) p.gap--;
    const info = SHOTS[SHOT_KINDS[p.k]];
    if (SHOT_KINDS[p.k] === "bolt" && p.t === info.arm) emit("bolt", p.own, p.x, 0);
  }
  // 장풍끼리 부딪히기
  for (let i = 0; i < s.shots.length; i++)
    for (let j = i + 1; j < s.shots.length; j++) {
      const a = s.shots[i], b = s.shots[j];
      const ia = SHOTS[SHOT_KINDS[a.k]], ib = SHOTS[SHOT_KINDS[b.k]];
      if (a.own === b.own || !ia.clash || !ib.clash || a.hits <= 0 || b.hits <= 0) continue;
      if (Math.abs(a.x - b.x) > ia.half + ib.half || ia.y0 > ib.y1 || ib.y0 > ia.y1) continue;
      emit("clash", a.own, (a.x + b.x) >> 1, 1000);
      if (ia.clash >= ib.clash) b.hits = 0;
      if (ib.clash >= ia.clash) a.hits = 0;
    }
  for (const p of s.shots) {
    const kind = SHOT_KINDS[p.k];
    const info = SHOTS[kind];
    const o = s.f[1 - p.own];
    if (p.hits <= 0 || p.gap > 0 || p.t < info.arm || o.hp <= 0) continue;
    if (kind === "bolt" && p.t > info.arm + 6) continue;
    const inv = invOf(o);
    if (inv & 4 || inv & 1) continue;
    if (kind === "seal" && (o.y > 0 || o.st === ST.fly)) continue;
    const box = [p.x - info.half, p.x + info.half, info.y0, info.y1];
    if (!overlap(box, hurtOf(o))) continue;
    p.hits--;
    p.gap = info.gap;
    const h = info.hit;
    const dir = p.vx ? sign(p.vx) : sign(o.x - s.f[p.own].x) || 1;
    const st: Strike = { dmg: h.dmg, level: h.level, push: h.push, launch: h.launch, trip: h.trip, stop: h.stop, fx: h.fx, hs: h.adv[0], bs: h.adv[1], high: 1, sup: kind === "tiger", chip: 12 };
    const y = Math.max(200, Math.min(1500, (Math.max(info.y0, o.y) + Math.min(info.y1, o.y + 1300)) >> 1));
    const res = land(s, r, p.own, st, dir, o.x - dir * 100, y, inp[1 - p.own], p.vx ? o.x - sign(p.vx) * 10 : s.f[p.own].x, emit, false);
    if (kind === "tiger" && p.hits === 0 && res === "hit" && o.hp > 0) {
      set(o, ST.fly);
      o.vx = dir * 40;
      o.vy = 84;
      o.y = Math.max(1, o.y);
    }
  }
  s.shots = s.shots.filter((p) => {
    const info = SHOTS[SHOT_KINDS[p.k]];
    return p.hits > 0 && p.t < info.life && Math.abs(p.x) < EDGE + 1200;
  });
}

/* ── 라운드 ─────────────────────────────────────────────────────────── */

function startRound(s: Sim, r: Rules) {
  const hp = (k: 0 | 1) => (s.sudden ? Math.floor(maxHp(r, k) * 0.3) : Math.floor((maxHp(r, k) * (r.need === 1 ? r.hp[k] : 1000)) / 1000));
  for (const k of [0, 1] as const) {
    const old = s.f[k];
    const b = newBody(r.chars[k], k ? START_X : -START_X, k ? -1 : 1, Math.max(1, hp(k)), old.gauge);
    for (const key of ["sD", "sX", "sC", "sT", "sK", "sJ", "sS", "sN", "sB", "sP", "prev", "aP", "aT", "aR", "aI", "aS"] as const) b[key] = old[key];
    s.f[k] = b;
  }
  s.shots = [];
  s.clock = (s.sudden ? 20 : r.sec) * FPS;
  s.stop = 0;
  s.frz = 0;
  s.sub = 0;
}

function endRound(s: Sim, r: Rules, emit: Emit) {
  const [a, b] = s.f;
  const pa = Math.floor((a.hp * 10000) / maxHp(r, 0)), pb = Math.floor((b.hp * 10000) / maxHp(r, 1));
  let win = pa === pb ? -1 : pa > pb ? 0 : 1;
  // 마지막 한 판에서도 비기면 더 많이 때린 쪽, 그것도 같으면 도전자(오른쪽)
  if (win < 0 && s.sudden) win = a.sD === b.sD ? 1 : a.sD > b.sD ? 0 : 1;
  s.last = win;
  if (win !== 1) s.w0++;
  if (win !== 0) s.w1++;
  if (win >= 0) {
    const w = s.f[win];
    if (w.hp >= Math.floor((maxHp(r, win) * (r.need === 1 ? r.hp[win] : 1000)) / 1000) && !s.sudden) w.sP++;
  }
  emit("roundEnd", win, 0, 0, s.why);
  s.phase = PH.win;
  s.pt = 0;
  for (const k of [0, 1] as const) {
    const f = s.f[k];
    if (f.hp <= 0) continue;
    if (win === k || win < 0) {
      if (f.y <= 0) {
        settle(f);
        f.st = win === k ? ST.win : ST.idle;
      }
    } else if (f.st !== ST.down && f.y <= 0) {
      settle(f);
      f.st = ST.lose;
    }
  }
}

/** 한 프레임. 상태 `s`를 그 자리에서 바꾼다. */
export function step(s: Sim, r: Rules, i0: number, i1: number, ev?: Ev[]) {
  const emit: Emit = (k, seat, x, y, a = 0, b = 0) => {
    ev?.push({ k, f: s.frame, s: seat, x: x | 0, y: y | 0, a: a | 0, b: b | 0 });
  };
  s.frame++;
  const fighting = s.phase === PH.fight;
  const inp: [number, number] = [fighting ? i0 | 0 : 0, fighting ? i1 | 0 : 0];
  const [A, B] = s.f;
  s.pt++;

  if (s.phase === PH.intro) {
    A.t++;
    B.t++;
    if (s.pt >= INTRO_T) {
      s.phase = PH.ready;
      s.pt = 0;
      settle(A);
      settle(B);
      emit("round", -1, 0, 0, s.round, s.sudden);
    }
    return;
  }
  if (s.phase === PH.ready) {
    A.t++;
    B.t++;
    // 시작 직전에 누른 단추는 살린다
    feed(A, i0 | 0, false);
    feed(B, i1 | 0, false);
    if (s.pt === FIGHT_AT) emit("fight", -1, 0, 0, s.round);
    if (s.pt >= READY_T) {
      s.phase = PH.fight;
      s.pt = 0;
    }
    return;
  }
  if (s.phase === PH.over) return;

  if (fighting) {
    const held = s.stop > 0 || s.frz > 0;
    feed(A, inp[0], held);
    feed(B, inp[1], held);
    if (s.frz > 0) {
      s.frz--;
      return;
    }
    if (s.stop > 0) {
      s.stop--;
      return;
    }
  } else {
    if (s.stop > 0) {
      s.stop--;
      return;
    }
    // 끝나는 순간은 느리게
    if (s.phase === PH.ko && s.why === 0 && s.pt < 78) {
      s.sub = (s.sub + 1) % 3;
      if (s.sub !== 0) return;
    } else s.sub = 0;
    if (s.phase === PH.win && s.pt >= WIN_T) {
      const over = s.w0 >= r.need || s.w1 >= r.need;
      if (over && s.w0 !== s.w1) {
        s.phase = PH.over;
        s.pt = 0;
        emit("over", s.w0 > s.w1 ? 0 : 1, 0, 0);
        return;
      }
      if (over) s.sudden = 1;
      s.round++;
      startRound(s, r);
      s.phase = PH.ready;
      s.pt = 0;
      emit("round", -1, 0, 0, s.round, s.sudden);
      return;
    }
  }

  const px: [number, number] = [A.x, B.x];
  const foes = [foeOf(s, 0), foeOf(s, 1)] as const;
  think(s, 0, foes[0], inp[0], emit);
  think(s, 1, foes[1], inp[1], emit);
  blast(s, 0);
  blast(s, 1);
  if (s.frz > 0 && fighting) {
    // 초필살 연출이 시작됐다: 이 프레임은 여기서 멈춘다
    collide(s, px);
    return;
  }
  carry(s, r, 0, emit);
  carry(s, r, 1, emit);
  move(s, 0, emit);
  move(s, 1, emit);
  collide(s, px);

  if (fighting) {
    strikes(s, r, inp, emit);
    grabs(s, emit);
    shots(s, r, inp, emit);
    if (A.st !== ST.hit && A.st !== ST.fly && A.st !== ST.thrown && A.combo) A.combo = 0;
    if (B.st !== ST.hit && B.st !== ST.fly && B.st !== ST.thrown && B.combo) B.combo = 0;
    if (!r.train) s.clock--;
    if (A.hp <= 0 || B.hp <= 0) {
      s.phase = PH.ko;
      s.pt = 0;
      s.why = 0;
      s.sub = 0;
      s.stop = Math.max(s.stop, 18);
      const w = A.hp > 0 ? 0 : B.hp > 0 ? 1 : -1;
      const loser = A.hp <= 0 ? A : B;
      emit("ko", w, loser.x, loser.y + 800);
    } else if (s.clock <= 0) {
      s.phase = PH.ko;
      s.pt = 60;
      s.why = 1;
      s.clock = 0;
      s.shots = [];
      for (const b of s.f) if (b.st === ST.idle || b.st === ST.crouch || b.st === ST.dash || b.st === ST.back) settle(b);
      emit("time", -1, 0, 0);
    }
  } else {
    for (const p of s.shots) {
      p.t++;
      p.x += p.vx;
    }
    s.shots = s.shots.filter((p) => p.t < SHOTS[SHOT_KINDS[p.k]].life && Math.abs(p.x) < EDGE + 1200);
    if (s.phase === PH.ko && s.pt >= KO_T) {
      const settled = s.f.every((b) => b.y <= 0 && b.st !== ST.thrown && b.st !== ST.hold);
      if (settled || s.pt > KO_T + 90) endRound(s, r, emit);
    } else if (s.phase === PH.win) {
      // 공중에서 이긴 선수는 내려와서 기뻐한다
      for (const k of [0, 1] as const) {
        const f = s.f[k];
        if (f.hp > 0 && f.st === ST.idle && s.last === k) {
          set(f, ST.win);
        } else if (f.hp > 0 && f.st === ST.idle && s.last === 1 - k) set(f, ST.lose);
      }
    }
  }
}

/** 시합이 끝났으면 이긴 자리, 아니면 −1 */
export const winnerOf = (s: Sim): number => (s.phase === PH.over ? (s.w0 > s.w1 ? 0 : 1) : -1);
