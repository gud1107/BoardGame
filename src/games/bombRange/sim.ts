import {
  BLAST_R,
  BLAST_SHOTS,
  BOSS_BOOM_LIVES,
  BOSS_WARN_MS,
  CLUTCH_MS,
  CRITICAL_MS,
  DIFF,
  EXPLOSIVE,
  FIRE_GAP_MS,
  FLOOR,
  FREEZE_MS,
  H,
  HIT_TOLERANCE,
  INTRO_MS,
  MAG,
  MINI_FUSE_MS,
  RELOAD_MS,
  REWIND_MS,
  SCORE,
  STAGES,
  STAGE_CLEAR_MS,
  STEP_MS,
  TARGETS,
  TOUCH_SLOP,
  TWIN_WINDOW_MS,
  W,
  WAVE_BREAK_MS,
  WRONG_WIRE_MS,
  comboMult,
  crowdScale,
  sanitizeOptions,
  type GameOptions,
  type TargetKind,
  type WaveMix,
} from "./data";

/**
 * 시한폭탄 사격장 시뮬레이션 (룰북 §3~§8). 방장 기기만 돌린다 — 60Hz 고정 스텝.
 *
 * 핵심 설계 (룰북 §10):
 * - **모든 표적의 움직임은 시각 t의 식**이다(`targetPos`). 출발점·속도·중력·흔들림만 스냅샷에 실으면
 *   손님은 지금 시각으로 정확히 같은 자리를 그린다 — 보간 지연이 없다.
 * - 사람의 사격은 그 사람 화면이 정한다: "내 화면에서 이 표적을 이 시각에 맞혔다"(`tid`, `at`)를 보내면
 *   방장은 그 시각으로 되감아(`REWIND_MS` 안) 위치를 확인하고 받아 준다. 그래서 핑이 있어도 맞힌 건 맞힌 것.
 *   이미 다른 사람이 해체한 표적이면 빗나감이 아니라 "늦음"(연속 명중 유지).
 * - 탄창·재장전은 각자 기기가 정한다(협동 게임이라 믿는다). 봇 탄창은 방장이 센다.
 * - 시간이 0이 된 폭탄은 `CRITICAL_MS` 동안 깜빡이다가 터진다 — 그 틈에 맞혀도 해체(막판 해체).
 */

/* ── 타입 ───────────────────────────────────────────────────────────── */

export type Phase = "intro" | "play" | "stageClear" | "gameOver";
export type Segment = "waves" | "break" | "warn" | "boss";

export interface Path {
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  /** 중력 px/s² */
  g: number;
  /** 좌우·위아래 흔들림 폭과 빠르기 */
  ax: number;
  ay: number;
  wf: number;
  ph: number;
  /** 이 시각(출발 뒤 ms)부터 바닥 아래로 안 내려간다 (-1 = 바닥 없음) */
  floorAfter: number;
  /** 화면 밖으로 안 나간다 (폭탄) */
  keepIn: boolean;
}

export interface Target {
  id: number;
  kind: TargetKind;
  born: number;
  path: Path;
  hp: number;
  /** 남은 시간 ms (터지는 종류만, 아니면 0) */
  fuse: number;
  fuseMax: number;
  /** 시간이 0이 된 시각 (0 = 아직) */
  crit: number;
  /** 쌍둥이 짝 id (-1 = 없음) */
  pair: number;
  primedAt: number;
  primedBy: number;
  /** 전선: 생김새 번호(WIRE_LOOKS)와 지금 자리 번호 */
  wire: number;
  slot: number;
  /** 맞힌 사람들 (쌍둥이·장갑 점수 나누기) */
  hitBy: number[];
}

export interface Boss {
  name: string;
  /** 끊어야 하는 순서 (WIRE_LOOKS 번호) */
  order: number[];
  cut: number;
  fuse: number;
  fuseMax: number;
  spin: number;
  shuffleMs: number;
  nextShuffle: number;
  /** 지금까지 터진 횟수 */
  booms: number;
  /** 다시 감는 중 (이때까지 전선이 안 보임) */
  rewindUntil: number;
}

export interface PlayerStats {
  shots: number;
  hits: number;
  defuses: number;
  clutch: number;
  civHits: number;
  twins: number;
  wires: number;
  wrongWires: number;
  lastCuts: number;
  armorHits: number;
  items: number;
  maxCombo: number;
  blastKills: number;
}

export interface PlayerState {
  seat: number;
  bot: boolean;
  away: boolean;
  level: number;
  score: number;
  combo: number;
  /** 조준점 (다른 사람 화면에 보이는 십자선) */
  ax: number;
  ay: number;
  /** 남은 폭발탄 */
  blast: number;
  stats: PlayerStats;
}

export type EventBody =
  | { k: "shot"; s: number; x: number; y: number; hit: boolean }
  | { k: "defuse"; s: number; x: number; y: number; kind: TargetKind; pts: number; clutch: boolean }
  | { k: "armorHit"; s: number; x: number; y: number; left: number }
  | { k: "split"; x: number; y: number }
  | { k: "boom"; x: number; y: number; kind: TargetKind; lives: number }
  | { k: "civ"; s: number; x: number; y: number; lives: number }
  | { k: "twinPrime"; s: number; x: number; y: number }
  | { k: "twinDone"; a: number; b: number; x: number; y: number }
  | { k: "twinReset"; x: number; y: number }
  | { k: "item"; s: number; kind: "clock" | "med" | "blast"; x: number; y: number }
  | { k: "blastFx"; s: number; x: number; y: number; n: number }
  | { k: "wire"; s: number; ok: boolean; look: number; x: number; y: number; left: number }
  | { k: "bossIn"; name: string }
  | { k: "bossBoom"; lives: number }
  | { k: "bossDefused"; s: number }
  | { k: "shuffle" }
  | { k: "wave"; n: number; of: number }
  | { k: "stage"; stage: number }
  | { k: "clear"; stage: number }
  | { k: "over"; result: "clear" | "fail" };

export type GameEvent = { id: number; at: number } & EventBody;

export interface StageSummary {
  stage: number;
  ms: number;
  lives: number;
}

export interface MatchState {
  v: 1;
  seed: number;
  rng: number;
  t: number;
  phase: Phase;
  phaseEnd: number;
  seg: Segment;
  segEnd: number;
  stage: number;
  /** 지금 웨이브 (0부터) */
  wave: number;
  stageStart: number;
  seatCount: number;
  players: PlayerState[];
  targets: Target[];
  nextId: number;
  /** 남은 스폰 (시각 오름차순) */
  schedule: { at: number; kind: keyof WaveMix }[];
  lives: number;
  maxLives: number;
  freezeUntil: number;
  boss: Boss | null;
  events: GameEvent[];
  eventSeq: number;
  history: StageSummary[];
  result: "clear" | "fail" | null;
  ranks: number[] | null;
  options: GameOptions;
}

export interface SeatSpec {
  bot: boolean;
  level: number;
}

/* ── 난수·보조 ──────────────────────────────────────────────────────── */

export function rnd(s: { rng: number }): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const range = (s: { rng: number }, a: number, b: number) => a + rnd(s) * (b - a);

function emit(s: MatchState, e: EventBody) {
  s.events.push({ ...(e as object), id: ++s.eventSeq, at: s.t } as GameEvent);
}

export const frozen = (s: { freezeUntil: number }, t: number) => t < s.freezeUntil;

/* ── 위치 (방장·손님이 똑같이 계산) ───────────────────────────────── */

export const BOSS_Y = 196;
export const BOSS_R = 66;
export const WIRE_RING = 112;

export function bossCenter(s: Pick<MatchState, "stage">, t: number): { x: number; y: number } {
  const k = t / 1000;
  const sway = s.stage === 0 ? 70 : s.stage === 1 ? 46 : 30;
  return { x: W / 2 + sway * Math.sin(k * 0.55), y: BOSS_Y + 10 * Math.sin(k * 1.3) };
}

/** 전선 자리 → 위치 (보스 둘레 원) */
export function wirePos(s: Pick<MatchState, "stage" | "boss">, slot: number, n: number, t: number): { x: number; y: number } {
  const c = bossCenter(s, t);
  const spin = s.boss?.spin ?? 0;
  const a = -Math.PI / 2 + (slot / n) * Math.PI * 2 + spin * (t / 1000);
  return { x: c.x + Math.cos(a) * WIRE_RING, y: c.y + Math.sin(a) * WIRE_RING * 0.78 };
}

export function targetPos(s: Pick<MatchState, "stage" | "boss">, tg: Target, t: number): { x: number; y: number } {
  if (tg.kind === "wire") return wirePos(s, tg.slot, s.boss?.order.length ?? 3, t);
  const p = tg.path;
  const tau = Math.max(0, t - tg.born) / 1000;
  let x = p.x0 + p.vx * tau + p.ax * Math.sin(p.wf * tau + p.ph);
  let y = p.y0 + p.vy * tau + 0.5 * p.g * tau * tau + p.ay * Math.sin(p.wf * 1.3 * tau + p.ph + 1.1);
  const r = TARGETS[tg.kind].r;
  if (p.floorAfter >= 0 && tau * 1000 >= p.floorAfter) y = Math.min(y, FLOOR - r);
  if (p.keepIn) {
    // 벽에 부딪히면 튕기듯 (접어서) — 화면 밖으로 안 나간다
    const lo = r + 4;
    const hi = W - r - 4;
    const span = hi - lo;
    let u = (x - lo) % (2 * span);
    if (u < 0) u += 2 * span;
    x = lo + (u > span ? 2 * span - u : u);
    y = Math.max(y, -r * 0.2);
  }
  return { x, y };
}

/** 남은 시간 (손님은 스냅샷 뒤 흐른 시간을 빼서 그린다) */
export function fuseAt(s: Pick<MatchState, "t" | "freezeUntil">, tg: Target, t: number): number {
  if (!EXPLOSIVE[tg.kind]) return 0;
  const run = Math.max(0, t - Math.max(s.t, Math.min(t, s.freezeUntil)));
  return tg.fuse - (frozen(s, t) ? 0 : run);
}

/** 이 점에 있는 표적 (가장 가운데 가까운 것) */
export function pickAt(s: Pick<MatchState, "stage" | "boss" | "targets">, x: number, y: number, t: number, slop = 0, skip?: (tg: Target) => boolean): Target | null {
  let best: Target | null = null;
  let bestD = Infinity;
  for (const tg of s.targets) {
    if (skip?.(tg)) continue;
    if (tg.kind === "wire" && s.boss && t < s.boss.rewindUntil) continue;
    const p = targetPos(s, tg, t);
    const r = TARGETS[tg.kind].r + slop;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d > r) continue;
    const score = d / r;
    if (score < bestD) {
      bestD = score;
      best = tg;
    }
  }
  return best;
}

/* ── 만들기 ─────────────────────────────────────────────────────────── */

const newStats = (): PlayerStats => ({ shots: 0, hits: 0, defuses: 0, clutch: 0, civHits: 0, twins: 0, wires: 0, wrongWires: 0, lastCuts: 0, armorHits: 0, items: 0, maxCombo: 0, blastKills: 0 });

export function createMatch(seed: number, seats: SeatSpec[], options: Partial<GameOptions> = {}): MatchState {
  const opts = sanitizeOptions(options);
  const lives = DIFF[opts.difficulty].lives;
  const s: MatchState = {
    v: 1,
    seed,
    rng: seed | 0,
    t: 0,
    phase: "intro",
    phaseEnd: INTRO_MS,
    seg: "waves",
    segEnd: 0,
    stage: 0,
    wave: 0,
    stageStart: 0,
    seatCount: seats.length,
    players: seats.map((sp, seat) => ({ seat, bot: sp.bot, away: false, level: sp.level, score: 0, combo: 0, ax: W / 2 + (seat - (seats.length - 1) / 2) * 90, ay: H / 2, blast: 0, stats: newStats() })),
    targets: [],
    nextId: 1,
    schedule: [],
    lives,
    maxLives: lives,
    freezeUntil: 0,
    boss: null,
    events: [],
    eventSeq: 0,
    history: [],
    result: null,
    ranks: null,
    options: opts,
  };
  emit(s, { k: "stage", stage: 0 });
  return s;
}

/* ── 입력 ───────────────────────────────────────────────────────────── */

export interface ShotInput {
  /** 이 사람의 발사 번호 (중복 거르기) */
  n: number;
  x: number;
  y: number;
  /** 쏜 사람 화면의 시뮬 시각 */
  at: number;
  /** 내 화면에서 맞힌 표적 id (-1 = 빗나감) */
  tid: number;
  touch: boolean;
}

export interface PlayerInput {
  ax: number;
  ay: number;
  /** 최근 발사 몇 개 (같은 번호는 한 번만 처리) */
  shots: ShotInput[];
}

export interface BotMemory {
  nextThinkAt: number;
  /** 노리는 표적 */
  aim: number;
  /** 조준 오차 (표적 바꿀 때마다 새로) */
  ex: number;
  ey: number;
  lockAt: number;
  nextShotAt: number;
  ammo: number;
  reloadUntil: number;
}

export interface HostRuntime {
  state: MatchState;
  /** 사람마다 마지막으로 처리한 발사 번호 */
  seenShot: number[];
  lastShotAt: number[];
  acc: number;
  bots: BotMemory[];
  think: ((rt: HostRuntime, seat: number) => void) | null;
  botRng: { rng: number };
}

const newBot = (): BotMemory => ({ nextThinkAt: 0, aim: -1, ex: 0, ey: 0, lockAt: 0, nextShotAt: 0, ammo: MAG, reloadUntil: 0 });

export function createHost(state: MatchState, think: HostRuntime["think"] = null): HostRuntime {
  const n = state.seatCount;
  return {
    state,
    seenShot: Array(n).fill(0),
    lastShotAt: Array(n).fill(-1e9),
    acc: 0,
    bots: Array.from({ length: n }, newBot),
    think,
    botRng: { rng: (state.seed ^ 0x5bd1e995) | 0 },
  };
}

/** 사람 입력 (방장 기기 자신 또는 손님이 보낸 `in`) */
export function applyInput(rt: HostRuntime, seat: number, inp: Partial<PlayerInput> | null | undefined) {
  if (!inp || !Number.isInteger(seat) || seat < 0 || seat >= rt.state.seatCount) return;
  const s = rt.state;
  const p = s.players[seat];
  if (p.bot) return;
  const ax = Number(inp.ax);
  const ay = Number(inp.ay);
  if (Number.isFinite(ax) && Number.isFinite(ay)) {
    p.ax = clamp(ax, 0, W);
    p.ay = clamp(ay, 0, H);
  }
  if (!Array.isArray(inp.shots)) return;
  const list = inp.shots.filter((q) => q && Number.isInteger(q.n) && q.n > rt.seenShot[seat]).sort((a, b) => a.n - b.n);
  for (const q of list.slice(-MAG)) {
    rt.seenShot[seat] = q.n;
    const x = Number(q.x);
    const y = Number(q.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const at = Number.isFinite(Number(q.at)) ? Number(q.at) : s.t;
    // 연사 한도 (자동 클릭 막기 — 사람 손 기준으로 넉넉히)
    if (at - rt.lastShotAt[seat] < FIRE_GAP_MS * 0.7) continue;
    rt.lastShotAt[seat] = at;
    shoot(rt, seat, x, y, at, Number.isInteger(q.tid) ? q.tid : -1, !!q.touch);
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
    rt.bots[seat] = newBot();
  } else if (!away && p.away) {
    p.bot = false;
    p.away = false;
    rt.seenShot[seat] = 0;
    rt.lastShotAt[seat] = -1e9;
  }
}

/* ── 사격 ───────────────────────────────────────────────────────────── */

/**
 * 한 발. 사람은 자기 화면 판정(`tid`)을 보내고 방장은 그 시각 위치로 확인한다.
 * 봇(`tid` = -2)은 방장이 지금 위치로 직접 판정한다.
 */
export function shoot(rt: HostRuntime, seat: number, x: number, y: number, at: number, tid: number, touch = false) {
  const s = rt.state;
  const p = s.players[seat];
  if (!p || s.phase !== "play") return;
  const tAt = clamp(at, s.t - REWIND_MS, s.t);
  p.stats.shots++;
  let target: Target | null = null;
  let late = false;
  if (tid === -2) target = pickAt(s, x, y, s.t, 0);
  else if (tid >= 0) {
    const tg = s.targets.find((q) => q.id === tid);
    if (!tg) late = true;
    else {
      const pos = targetPos(s, tg, tAt);
      const tol = TARGETS[tg.kind].r + HIT_TOLERANCE + (touch ? TOUCH_SLOP : 0);
      if (Math.hypot(pos.x - x, pos.y - y) <= tol && !(tg.kind === "wire" && s.boss && s.t < s.boss.rewindUntil)) target = tg;
    }
  }
  emit(s, { k: "shot", s: seat, x: Math.round(x), y: Math.round(y), hit: !!target });

  let splashed = 0;
  if (p.blast > 0) {
    p.blast--;
    for (const tg of [...s.targets]) {
      if (tg === target || !EXPLOSIVE[tg.kind] || !s.targets.includes(tg)) continue;
      const pos = targetPos(s, tg, tAt);
      if (Math.hypot(pos.x - x, pos.y - y) > BLAST_R + TARGETS[tg.kind].r * 0.5) continue;
      if (tg.kind === "twin") {
        const mate = s.targets.find((q) => q.id === tg.pair);
        if (mate) removeTarget(s, mate);
      }
      defuse(s, tg, seat, tAt, true);
      splashed++;
    }
    p.stats.blastKills += splashed;
    emit(s, { k: "blastFx", s: seat, x: Math.round(x), y: Math.round(y), n: splashed });
  }

  if (target && s.targets.includes(target)) hitTarget(s, target, seat, tAt);
  else if (!late && splashed === 0) p.combo = 0;
}

function bump(p: PlayerState) {
  p.combo++;
  p.stats.hits++;
  if (p.combo > p.stats.maxCombo) p.stats.maxCombo = p.combo;
}

function award(p: PlayerState, base: number): number {
  const pts = Math.round(base * comboMult(p.combo));
  p.score += pts;
  return pts;
}

function removeTarget(s: MatchState, tg: Target) {
  const i = s.targets.indexOf(tg);
  if (i >= 0) s.targets.splice(i, 1);
}

function defuse(s: MatchState, tg: Target, seat: number, t: number, quiet = false) {
  const p = s.players[seat];
  const pos = targetPos(s, tg, t);
  removeTarget(s, tg);
  const left = fuseAt(s, tg, s.t);
  const clutch = EXPLOSIVE[tg.kind] && left < CLUTCH_MS;
  let pts = award(p, TARGETS[tg.kind].score);
  if (clutch) {
    pts += award(p, SCORE.clutch);
    p.stats.clutch++;
  }
  p.stats.defuses++;
  bump(p);
  emit(s, { k: "defuse", s: seat, x: Math.round(pos.x), y: Math.round(pos.y), kind: tg.kind, pts, clutch: clutch && !quiet });
  if (tg.kind === "cluster") split(s, pos.x, pos.y);
}

function split(s: MatchState, x: number, y: number) {
  const fuse = Math.round(MINI_FUSE_MS * DIFF[s.options.difficulty].fuse);
  for (const i of [-1, 1]) {
    const r = TARGETS.mini.r;
    spawnTarget(s, "mini", {
      x0: clamp(x, r + 6, W - r - 6),
      y0: Math.min(y, FLOOR - r - 4),
      vx: i * range(s, 55, 95),
      vy: -range(s, 120, 180),
      g: 300,
      ax: 0,
      ay: 0,
      wf: 0,
      ph: 0,
      floorAfter: 0,
      keepIn: true,
    }, fuse);
  }
  emit(s, { k: "split", x: Math.round(x), y: Math.round(y) });
}

function hitTarget(s: MatchState, tg: Target, seat: number, t: number) {
  const p = s.players[seat];
  const pos = targetPos(s, tg, t);
  const x = Math.round(pos.x);
  const y = Math.round(pos.y);
  if (!tg.hitBy.includes(seat)) tg.hitBy.push(seat);
  switch (tg.kind) {
    case "civ": {
      removeTarget(s, tg);
      p.score += TARGETS.civ.score;
      p.combo = 0;
      p.stats.civHits++;
      s.lives--;
      emit(s, { k: "civ", s: seat, x, y, lives: s.lives });
      if (s.lives <= 0) finish(s, "fail");
      return;
    }
    case "clock":
    case "med":
    case "blast": {
      removeTarget(s, tg);
      award(p, TARGETS[tg.kind].score);
      bump(p);
      p.stats.items++;
      if (tg.kind === "clock") s.freezeUntil = s.t + FREEZE_MS;
      else if (tg.kind === "med") s.lives = Math.min(s.maxLives, s.lives + 1);
      else p.blast = BLAST_SHOTS;
      emit(s, { k: "item", s: seat, kind: tg.kind, x, y });
      return;
    }
    case "wire": {
      const boss = s.boss;
      if (!boss) return;
      if (tg.wire === boss.order[boss.cut]) {
        removeTarget(s, tg);
        boss.cut++;
        award(p, TARGETS.wire.score);
        bump(p);
        p.stats.wires++;
        emit(s, { k: "wire", s: seat, ok: true, look: tg.wire, x, y, left: boss.order.length - boss.cut });
        if (boss.cut >= boss.order.length) {
          p.stats.lastCuts++;
          p.score += SCORE.bossLastCut;
          bossDefused(s, seat);
        }
      } else {
        boss.fuse -= WRONG_WIRE_MS;
        p.score += SCORE.wireWrong;
        p.combo = 0;
        p.stats.wrongWires++;
        emit(s, { k: "wire", s: seat, ok: false, look: tg.wire, x, y, left: boss.order.length - boss.cut });
      }
      return;
    }
    case "armor": {
      tg.hp--;
      if (tg.hp > 0) {
        award(p, SCORE.armorHit);
        bump(p);
        p.stats.armorHits++;
        emit(s, { k: "armorHit", s: seat, x, y, left: tg.hp });
        return;
      }
      defuse(s, tg, seat, t);
      return;
    }
    case "twin": {
      const mate = s.targets.find((q) => q.id === tg.pair);
      if (mate && mate.primedAt > 0 && s.t - mate.primedAt <= TWIN_WINDOW_MS) {
        const other = mate.primedBy;
        defuse(s, tg, seat, t);
        defuse(s, mate, other >= 0 && s.players[other] ? other : seat, t);
        const who = new Set([seat, other].filter((q) => q >= 0 && s.players[q]));
        for (const q of who) {
          s.players[q].score += SCORE.twinBonus;
          s.players[q].stats.twins++;
        }
        emit(s, { k: "twinDone", a: other, b: seat, x, y });
        return;
      }
      if (!mate) {
        defuse(s, tg, seat, t);
        return;
      }
      tg.primedAt = s.t;
      tg.primedBy = seat;
      award(p, 20);
      bump(p);
      emit(s, { k: "twinPrime", s: seat, x, y });
      return;
    }
    default:
      defuse(s, tg, seat, t);
  }
}

/* ── 생성 ───────────────────────────────────────────────────────────── */

function spawnTarget(s: MatchState, kind: TargetKind, path: Path, fuse: number, extra: Partial<Target> = {}): Target {
  const tg: Target = { id: s.nextId++, kind, born: s.t, path, hp: TARGETS[kind].hp, fuse, fuseMax: fuse, crit: 0, pair: -1, primedAt: 0, primedBy: -1, wire: -1, slot: -1, hitBy: [], ...extra };
  s.targets.push(tg);
  return tg;
}

/** 폭탄 경로: 카운터 아래에서 던져 올리거나(포물선) 위에서 낙하산으로 */
function bombPath(s: MatchState, kind: TargetKind, fuse: number, side: -1 | 0 | 1 = 0): Path {
  const r = TARGETS[kind].r;
  const xLo = side === 1 ? W / 2 + 30 : 70;
  const xHi = side === -1 ? W / 2 - 30 : W - 70;
  if (rnd(s) < 0.62) {
    const T = fuse / 1000 + range(s, 0.9, 1.8);
    const y0 = H + r;
    const apex = range(s, 70, 250);
    const h = y0 - apex;
    const g = (8 * h) / (T * T);
    const x0 = range(s, xLo, xHi);
    const x1 = range(s, xLo, xHi);
    return { x0, y0, vx: (x1 - x0) / T, vy: (-g * T) / 2, g, ax: 0, ay: 0, wf: 0, ph: 0, floorAfter: (T / 2) * 1000, keepIn: true };
  }
  return {
    x0: range(s, xLo, xHi),
    y0: -r,
    vx: range(s, -18, 18),
    vy: range(s, 42, 72),
    g: 0,
    ax: range(s, 18, 46),
    ay: 0,
    wf: range(s, 1.1, 2),
    ph: range(s, 0, 6.28),
    floorAfter: 0,
    keepIn: true,
  };
}

/** 풍선·보너스 경로: 옆에서 가로지르거나 아래에서 떠오른다 (화면 밖으로 나가면 사라짐) */
function floatPath(s: MatchState, kind: TargetKind): Path {
  const r = TARGETS[kind].r;
  const fast = kind === "civ" ? 1 : 1.25;
  if (rnd(s) < 0.55) {
    const left = rnd(s) < 0.5;
    return { x0: left ? -r : W + r, y0: range(s, 70, 300), vx: (left ? 1 : -1) * range(s, 60, 125) * fast, vy: 0, g: 0, ax: 0, ay: range(s, 10, 26), wf: range(s, 1.4, 2.4), ph: range(s, 0, 6.28), floorAfter: -1, keepIn: false };
  }
  return { x0: range(s, 60, W - 60), y0: H + r, vx: range(s, -20, 20), vy: -range(s, 48, 78) * fast, g: 0, ax: range(s, 12, 30), ay: 0, wf: range(s, 1, 1.8), ph: range(s, 0, 6.28), floorAfter: -1, keepIn: false };
}

function baseFuse(s: MatchState): number {
  return STAGES[s.stage].fuse * DIFF[s.options.difficulty].fuse;
}

export const explosiveCount = (s: MatchState) => s.targets.reduce((n, tg) => n + (EXPLOSIVE[tg.kind] ? 1 : 0), 0);

function spawnKind(s: MatchState, kind: keyof WaveMix) {
  const fuse = Math.round(baseFuse(s) * TARGETS[kind].fuseK);
  if (kind === "twin") {
    const flip = rnd(s) < 0.5;
    const a = spawnTarget(s, "twin", bombPath(s, "twin", fuse, flip ? -1 : 1), fuse);
    const b = spawnTarget(s, "twin", bombPath(s, "twin", fuse, flip ? 1 : -1), fuse);
    a.pair = b.id;
    b.pair = a.id;
    return;
  }
  if (EXPLOSIVE[kind]) spawnTarget(s, kind, bombPath(s, kind, fuse), fuse);
  else spawnTarget(s, kind, floatPath(s, kind), 0);
}

function pickKind(s: MatchState, mix: WaveMix): keyof WaveMix {
  const n = s.seatCount;
  const entries = Object.entries(mix) as [keyof WaveMix, number][];
  const w = entries.map(([k, v]) => (k === "twin" ? v * (n > 1 ? 1.25 : 0.6) : v));
  let roll = rnd(s) * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < entries.length; i++) {
    roll -= w[i];
    if (roll <= 0) return entries[i][0];
  }
  return entries[0][0];
}

/** 한 번에 화면에 있는 폭탄 상한 */
export const maxAlive = (n: number) => 3 + 3 * n;

function startWave(s: MatchState, n: number) {
  const st = STAGES[s.stage];
  const wv = st.waves[n];
  s.wave = n;
  s.seg = "waves";
  const k = crowdScale(s.seatCount) * DIFF[s.options.difficulty].density;
  const gap = wv.gap / k;
  s.schedule = [];
  let at = s.t + 500;
  const end = s.t + wv.ms;
  while (at < end) {
    s.schedule.push({ at, kind: pickKind(s, wv.mix) });
    at += gap * range(s, 0.6, 1.4);
  }
  // 첫 웨이브 첫 표적은 늘 평범한 폭탄 (무엇을 쏘는지 바로 알게)
  if (s.stage === 0 && n === 0 && s.schedule[0]) s.schedule[0].kind = "bomb";
  emit(s, { k: "wave", n: n + 1, of: st.waves.length });
}

function shuffleOrder(s: MatchState, n: number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd(s) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function windBoss(s: MatchState) {
  const boss = s.boss;
  if (!boss) return;
  const n = boss.order.length;
  for (const tg of s.targets.filter((q) => q.kind === "wire")) removeTarget(s, tg);
  boss.order = shuffleOrder(s, n);
  boss.cut = 0;
  const slots = shuffleOrder(s, n);
  for (let i = 0; i < n; i++) spawnTarget(s, "wire", { x0: 0, y0: 0, vx: 0, vy: 0, g: 0, ax: 0, ay: 0, wf: 0, ph: 0, floorAfter: -1, keepIn: false }, 0, { wire: i, slot: slots[i] });
}

function startBoss(s: MatchState) {
  const b = STAGES[s.stage].boss;
  const fuse = Math.round(b.fuse * DIFF[s.options.difficulty].fuse * (1.12 - 0.04 * s.seatCount));
  s.boss = { name: b.name, order: Array.from({ length: b.wires }, (_, i) => i), cut: 0, fuse, fuseMax: fuse, spin: b.spin, shuffleMs: b.shuffleMs, nextShuffle: b.shuffleMs ? s.t + b.shuffleMs : 0, booms: 0, rewindUntil: s.t + 900 };
  windBoss(s);
  s.seg = "boss";
  s.schedule = [{ at: s.t + 2500, kind: pickKind(s, b.mix) }];
}

function bossDefused(s: MatchState, seat: number) {
  for (const p of s.players) p.score += SCORE.bossTeam;
  emit(s, { k: "bossDefused", s: seat });
  s.boss = null;
  s.seg = "waves";
  s.targets = [];
  s.schedule = [];
  s.freezeUntil = 0;
  for (const p of s.players) {
    p.score += SCORE.stageClear + SCORE.perLife * s.lives;
    p.blast = 0;
  }
  s.history.push({ stage: s.stage, ms: Math.round(s.t - s.stageStart), lives: s.lives });
  emit(s, { k: "clear", stage: s.stage });
  s.phase = "stageClear";
  s.phaseEnd = s.t + STAGE_CLEAR_MS;
}

function finish(s: MatchState, result: "clear" | "fail") {
  if (s.phase === "gameOver") return;
  s.phase = "gameOver";
  s.result = result;
  s.schedule = [];
  s.ranks = s.players.map(() => (result === "clear" ? 1 : 2));
  emit(s, { k: "over", result });
}

function explode(s: MatchState, tg: Target) {
  const pos = targetPos(s, tg, s.t);
  removeTarget(s, tg);
  if (tg.kind === "twin") {
    const mate = s.targets.find((q) => q.id === tg.pair);
    if (mate) {
      const mp = targetPos(s, mate, s.t);
      removeTarget(s, mate);
      emit(s, { k: "boom", x: Math.round(mp.x), y: Math.round(mp.y), kind: "twin", lives: s.lives - 1 });
    }
  }
  s.lives--;
  for (const p of s.players) p.combo = 0;
  emit(s, { k: "boom", x: Math.round(pos.x), y: Math.round(pos.y), kind: tg.kind, lives: s.lives });
  if (s.lives <= 0) finish(s, "fail");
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
  if (s.events.length > 0 && s.events[0].at < s.t - 3000) s.events = s.events.filter((e) => e.at >= s.t - 3000);
  if (s.phase === "gameOver") return;
  if (s.phase === "intro") {
    if (s.t >= s.phaseEnd) {
      s.phase = "play";
      s.stageStart = s.t;
      startWave(s, 0);
    }
    return;
  }
  if (s.phase === "stageClear") {
    if (s.t < s.phaseEnd) return;
    if (s.stage + 1 >= s.options.stages) {
      finish(s, "clear");
      return;
    }
    s.stage++;
    s.wave = 0;
    s.phase = "intro";
    s.phaseEnd = s.t + INTRO_MS;
    emit(s, { k: "stage", stage: s.stage });
    return;
  }

  // ── 놀이 ──
  if (rt.think) for (const p of s.players) if (p.bot) rt.think(rt, p.seat);
  if (s.phase !== "play") return;

  // 생성
  const cap = maxAlive(s.seatCount);
  while (s.schedule.length && s.schedule[0].at <= s.t) {
    const kind = s.schedule[0].kind;
    if (EXPLOSIVE[kind] && explosiveCount(s) >= cap) {
      s.schedule[0].at = s.t + 300;
      s.schedule.sort((a, b) => a.at - b.at);
      break;
    }
    s.schedule.shift();
    spawnKind(s, kind);
  }

  // 시간
  const fz = frozen(s, s.t);
  for (const tg of [...s.targets]) {
    if (!s.targets.includes(tg)) continue;
    if (EXPLOSIVE[tg.kind]) {
      if (!fz) tg.fuse -= STEP_MS;
      if (tg.fuse <= 0 && tg.crit === 0) tg.crit = s.t;
      if (tg.crit > 0 && s.t - tg.crit >= CRITICAL_MS) {
        explode(s, tg);
        if (s.phase !== "play") return;
        continue;
      }
      if (tg.kind === "twin" && tg.primedAt > 0 && s.t - tg.primedAt > TWIN_WINDOW_MS) {
        tg.primedAt = 0;
        tg.primedBy = -1;
        const pos = targetPos(s, tg, s.t);
        emit(s, { k: "twinReset", x: Math.round(pos.x), y: Math.round(pos.y) });
      }
    } else if (tg.kind !== "wire" && s.t - tg.born > 600) {
      const pos = targetPos(s, tg, s.t);
      const r = TARGETS[tg.kind].r;
      if (pos.x < -r - 30 || pos.x > W + r + 30 || pos.y < -r - 30 || pos.y > H + r + 40) removeTarget(s, tg);
    }
  }

  // 보스
  const boss = s.boss;
  if (s.seg === "boss" && boss) {
    if (!fz && s.t >= boss.rewindUntil) boss.fuse -= STEP_MS;
    if (boss.shuffleMs && s.t >= boss.nextShuffle) {
      boss.nextShuffle = s.t + boss.shuffleMs;
      const wires = s.targets.filter((q) => q.kind === "wire");
      const slots = shuffleOrder(s, boss.order.length);
      wires.forEach((w, i) => (w.slot = slots[i]));
      emit(s, { k: "shuffle" });
    }
    if (boss.fuse <= -CRITICAL_MS) {
      boss.booms++;
      s.lives -= BOSS_BOOM_LIVES;
      for (const p of s.players) p.combo = 0;
      emit(s, { k: "bossBoom", lives: s.lives });
      if (s.lives <= 0) {
        finish(s, "fail");
        return;
      }
      boss.fuse = boss.fuseMax;
      boss.rewindUntil = s.t + 1600;
      windBoss(s);
    }
    if (s.schedule.length === 0) {
      const b = STAGES[s.stage].boss;
      const gap = b.gap / (crowdScale(s.seatCount) * DIFF[s.options.difficulty].density);
      s.schedule.push({ at: s.t + gap * range(s, 0.7, 1.3), kind: pickKind(s, b.mix) });
    }
    return;
  }

  // 웨이브 진행
  if (s.seg === "waves") {
    if (s.schedule.length === 0 && explosiveCount(s) === 0) {
      s.seg = "break";
      s.segEnd = s.t + WAVE_BREAK_MS;
    }
  } else if (s.seg === "break") {
    if (s.t >= s.segEnd) {
      const st = STAGES[s.stage];
      if (s.wave + 1 < st.waves.length) startWave(s, s.wave + 1);
      else {
        s.seg = "warn";
        s.segEnd = s.t + BOSS_WARN_MS;
        emit(s, { k: "bossIn", name: st.boss.name });
      }
    }
  } else if (s.seg === "warn") {
    if (s.t >= s.segEnd) startBoss(s);
  }
}

/* ── 봇이 쓰는 보조 ─────────────────────────────────────────────────── */

export function botReload(m: BotMemory, t: number) {
  if (m.reloadUntil > t) return;
  m.reloadUntil = t + RELOAD_MS;
  m.ammo = MAG;
}

export function wireTarget(s: MatchState): Target | null {
  const b = s.boss;
  if (!b || s.t < b.rewindUntil) return null;
  return s.targets.find((q) => q.kind === "wire" && q.wire === b.order[b.cut]) ?? null;
}
