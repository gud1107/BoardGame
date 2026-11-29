import { seededRng } from "@/lib/rng";
import { tallyAdd, tallyMax, type StatTally } from "@/games/shared/statTally";

/**
 * 야구 수싸움 (Diamond Duel) — pure rules (rulebook: boardGameRule/야구수싸움/야구수싸움.md).
 *
 * A real baseball game told one pitch at a time. 2–4 players split into two
 * teams (seat % 2: 0 = away, bats first; 1 = home). Every pitch the pitcher and
 * the batter decide at the same time, in secret:
 *
 *   pitcher — a pitch type (🔥 fastball / 🌀 slider / 🌈 curve / 🪶 changeup)
 *             and a spot: one of the 9 strike-zone cells or 4 ball zones
 *             (high / low / inside / outside), or a 🚷 pitchout, or 🙅 an
 *             intentional walk; once per stint, 🔄 bring in a reliever.
 *   batter  — 👀 take, 🏏 swing (at a cell, optionally sitting on a pitch
 *             type) or 🤏 bunt; with a runner ahead of an empty base, 🏃 steal.
 *
 * Both are revealed together: the pitch may miss its spot (command drift grows
 * with fatigue), the swing makes contact by how close the aim was and whether
 * the batter sat on the right pitch, and contact quality decides foul / out /
 * single … home run. Counts, outs, forced runners, double plays, sacrifice
 * flies, extra innings with a runner on second (승부치기) and walk-offs follow
 * real baseball. The pitch-by-pitch tendencies are public, so the duel is
 * reading the other player.
 */

export type Seat = number;
export type Team = 0 | 1;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;

export const INNING_OPTIONS = [3, 5, 9] as const;
export type Innings = (typeof INNING_OPTIONS)[number];
export const PITCH_SECONDS = [12, 20, 30] as const;
export type PitchSeconds = (typeof PITCH_SECONDS)[number];
export interface GameOptions {
  innings: Innings;
  pitchSeconds: PitchSeconds;
}
export const DEFAULT_OPTIONS: GameOptions = { innings: 3, pitchSeconds: 20 };
export function sanitizeOptions(o: Partial<GameOptions> | null | undefined): GameOptions {
  return {
    innings: INNING_OPTIONS.includes(o?.innings as Innings) ? (o!.innings as Innings) : DEFAULT_OPTIONS.innings,
    pitchSeconds: PITCH_SECONDS.includes(o?.pitchSeconds as PitchSeconds) ? (o!.pitchSeconds as PitchSeconds) : DEFAULT_OPTIONS.pitchSeconds,
  };
}
/** Extra innings after regulation before the game is called a draw. */
export const EXTRA_CAP = 3;

export const TEAM_INFO: Record<Team, { label: string; short: string; icon: string; color: string }> = {
  0: { label: "원정", short: "원정", icon: "🧢", color: "#56B4E9" },
  1: { label: "홈", short: "홈", icon: "🏠", color: "#E69F00" },
};

/* ── pitches ──────────────────────────────────────────────────────── */

export type PitchType = "fast" | "slider" | "curve" | "change";
export const PITCH_TYPES: PitchType[] = ["fast", "slider", "curve", "change"];
export const PITCH_INFO: Record<PitchType, { icon: string; label: string; speed: string; cls: number; drift: number; cost: number; stealAdj: number; desc: string }> = {
  fast: { icon: "🔥", label: "직구", speed: "148km", cls: 0, drift: 0.1, cost: 1.5, stealAdj: -0.1, desc: "가장 빠르고 제구가 좋아요 · 체력 소모가 커요 · 도루 저지에 유리" },
  slider: { icon: "🌀", label: "슬라이더", speed: "134km", cls: 1, drift: 0.17, cost: 1.3, stealAdj: 0, desc: "빠르게 오다 옆으로 꺾여요 · 직구를 노린 타자도 어느 정도 맞혀요" },
  curve: { icon: "🌈", label: "커브", speed: "118km", cls: 2, drift: 0.24, cost: 1.2, stealAdj: 0.08, desc: "크게 떨어지는 느린 공 · 제구가 가장 어렵고 도루를 잘 허용해요" },
  change: { icon: "🪶", label: "체인지업", speed: "126km", cls: 2, drift: 0.16, cost: 1.0, stealAdj: 0.05, desc: "직구처럼 오다 느려져요 · 직구 노린 타자의 타이밍을 뺏어요" },
};

/** 0–8 = strike-zone cells (row-major from the top, catcher's view: column 0 = 몸쪽), 9–12 = ball zones. */
export type Loc = number;
export const LOC_HIGH = 9;
export const LOC_LOW = 10;
export const LOC_IN = 11;
export const LOC_AWAY = 12;
export const ZONE_CELLS: Loc[] = [0, 1, 2, 3, 4, 5, 6, 7, 8];
export const BALL_ZONES: Loc[] = [LOC_HIGH, LOC_LOW, LOC_IN, LOC_AWAY];
export const ALL_LOCS: Loc[] = [...ZONE_CELLS, ...BALL_ZONES];
export const inZone = (l: Loc) => l >= 0 && l <= 8;
const ROW = ["높은", "가운데", "낮은"];
const COL = ["몸쪽", "한가운데", "바깥쪽"];
export function locLabel(l: Loc): string {
  if (l === LOC_HIGH) return "높은 볼";
  if (l === LOC_LOW) return "낮은 볼";
  if (l === LOC_IN) return "몸쪽 볼";
  if (l === LOC_AWAY) return "바깥쪽 볼";
  const r = Math.floor(l / 3),
    c = l % 3;
  if (r === 1 && c === 1) return "한가운데";
  return `${ROW[r]} ${COL[c]}`;
}

/** How far a swing aimed at zone cell `aim` is from where the ball actually crossed. */
export function aimDistance(aim: Loc, loc: Loc): number {
  const r = Math.floor(aim / 3),
    c = aim % 3;
  if (loc === LOC_HIGH) return r + 1;
  if (loc === LOC_LOW) return 3 - r;
  if (loc === LOC_IN) return c + 1;
  if (loc === LOC_AWAY) return 3 - c;
  return Math.abs(r - Math.floor(loc / 3)) + Math.abs(c - (loc % 3));
}

export type PitchChoice =
  | { kind: "pitch"; type: PitchType; loc: Loc }
  | { kind: "pitchout" }
  | { kind: "ibb" };

export type BatChoice =
  | { kind: "take"; steal: boolean }
  | { kind: "swing"; aim: Loc; sit: PitchType | null; steal: boolean }
  | { kind: "bunt"; steal: boolean };

/* ── outcomes ─────────────────────────────────────────────────────── */

export type PitchKind = "ball" | "called" | "swinging" | "foul" | "inplay" | "bunt" | "ibb";
export type PlayKind = "K" | "BB" | "IBB" | "1B" | "2B" | "3B" | "HR" | "GO" | "FO" | "LO" | "PO" | "DP" | "SF" | "SAC" | "BH" | "FC";
export const PLAY_INFO: Record<PlayKind, { label: string; icon: string; hit: boolean; out: boolean; ab: boolean }> = {
  K: { label: "삼진", icon: "🔥", hit: false, out: true, ab: true },
  BB: { label: "볼넷", icon: "🚶", hit: false, out: false, ab: false },
  IBB: { label: "고의4구", icon: "🙅", hit: false, out: false, ab: false },
  "1B": { label: "안타", icon: "🏏", hit: true, out: false, ab: true },
  "2B": { label: "2루타", icon: "💥", hit: true, out: false, ab: true },
  "3B": { label: "3루타", icon: "⚡", hit: true, out: false, ab: true },
  HR: { label: "홈런", icon: "🎆", hit: true, out: false, ab: true },
  GO: { label: "땅볼 아웃", icon: "⚾", hit: false, out: true, ab: true },
  FO: { label: "뜬공 아웃", icon: "☁️", hit: false, out: true, ab: true },
  LO: { label: "직선타 아웃", icon: "➖", hit: false, out: true, ab: true },
  PO: { label: "내야 뜬공", icon: "🔝", hit: false, out: true, ab: true },
  DP: { label: "병살타", icon: "✌️", hit: false, out: true, ab: true },
  SF: { label: "희생플라이", icon: "🙏", hit: false, out: true, ab: false },
  SAC: { label: "희생번트", icon: "🤏", hit: false, out: true, ab: false },
  BH: { label: "번트 안타", icon: "🐇", hit: true, out: false, ab: true },
  FC: { label: "야수 선택", icon: "🔀", hit: false, out: false, ab: true },
};

export interface StealResult {
  /** 0-based index of the base the runner went for: 1 = 2루, 2 = 3루. */
  to: 1 | 2;
  ok: boolean;
  runner: Seat;
}

export interface PitchResult {
  no: number;
  inning: number;
  half: 0 | 1;
  pitcher: Seat;
  batter: Seat;
  pc: PitchChoice;
  bc: BatChoice;
  /** Where the ball actually crossed (null for an intentional walk). */
  loc: Loc | null;
  drift: boolean;
  kind: PitchKind;
  play: PlayKind | null;
  steal: StealResult | null;
  runs: number;
  /** Count / outs / bases before this pitch. */
  before: { balls: number; strikes: number; outs: number; bases: (Seat | null)[] };
  balls: number;
  strikes: number;
  outs: number;
  bases: (Seat | null)[];
  /** 0–1 contact quality when the ball was hit. */
  quality: number | null;
  /** Did the batter sit on exactly this pitch? */
  sitHit: boolean;
  /** A swing held up on a ball (체크 스윙). */
  checked: boolean;
  text: string;
  halfOver: boolean;
  gameOver: boolean;
  autoP: boolean;
  autoB: boolean;
}

export interface PlayRecord {
  inning: number;
  half: 0 | 1;
  batter: Seat;
  pitcher: Seat;
  play: PlayKind;
  runs: number;
}

export type Phase = "pitch" | "result" | "ended";

export interface GameState {
  seed: number;
  /** Seat this copy was filtered for (duelView), -1 = the full state. */
  viewer: number;
  seatCount: number;
  options: GameOptions;
  phase: Phase;
  stage: number;
  inning: number;
  half: 0 | 1;
  outs: number;
  balls: number;
  strikes: number;
  bases: (Seat | null)[];
  score: [number, number];
  line: [number[], number[]];
  hits: [number, number];
  order: [number, number];
  stamina: [number, number];
  relievers: [number, number];
  pitchCount: [number, number];
  /** A reliever has already come in during this half-inning (once per half). */
  relievedThisHalf: boolean;
  pitcher: Seat;
  batter: Seat;
  pChoice: PitchChoice | null;
  bChoice: BatChoice | null;
  pIn: boolean;
  bIn: boolean;
  ready: boolean[];
  idleStreak: number[];
  last: PitchResult | null;
  recent: PitchResult[];
  plays: PlayRecord[];
  /** Public per-seat tendency counters (from revealed pitches only). */
  tend: Record<number, Record<string, number>>;
  pitchNo: number;
  tally?: StatTally;
  outcome: { winners: Seat[]; draw: boolean } | null;
}

export type EngineAction =
  | { type: "PITCH"; seat: Seat; stage: number; choice: PitchChoice }
  | { type: "BAT"; seat: Seat; stage: number; choice: BatChoice }
  | { type: "RELIEF"; seat: Seat; stage: number }
  | { type: "READY"; seat: Seat; stage: number }
  | { type: "TIMEOUT"; stage: number };

export const RECENT_KEEP = 18;
export const PLAYS_KEEP = 40;
export const STAMINA_FULL = 100;
export const RELIEF_STAMINA = 90;
export const HALF_REST = 4;

/* ── queries ──────────────────────────────────────────────────────── */

export const teamOf = (seat: Seat): Team => (seat % 2) as Team;
export function membersOf(seatCount: number, team: Team): Seat[] {
  return Array.from({ length: seatCount }, (_, i) => i).filter((i) => i % 2 === team);
}
export const battingTeam = (s: Pick<GameState, "half">): Team => s.half as Team;
export const fieldingTeam = (s: Pick<GameState, "half">): Team => (1 - s.half) as Team;

export function fatigueOf(stamina: number): number {
  return Math.max(0, Math.min(1, (60 - stamina) / 60));
}

/** Pitcher's count group — drives bot habits and the public tendency table. */
export type CountGroup = "ahead" | "even" | "behind";
export function countGroup(balls: number, strikes: number): CountGroup {
  if (balls === 3 || balls - strikes >= 2) return "behind";
  if (strikes === 2 || strikes - balls >= 2) return "ahead";
  return "even";
}
export const COUNT_GROUP_INFO: Record<CountGroup, { label: string }> = {
  ahead: { label: "투수 유리" },
  even: { label: "팽팽" },
  behind: { label: "타자 유리" },
};

/** The lead runner that may try to steal (second or third must be empty ahead of it). */
export function stealableFrom(bases: (Seat | null)[]): 1 | 2 | null {
  if (bases[1] !== null && bases[2] === null) return 2;
  if (bases[0] !== null && bases[1] === null) return 1;
  return null;
}

export function pendingSeats(s: GameState): Seat[] {
  if (s.phase === "pitch") {
    const out: Seat[] = [];
    if (!s.pIn) out.push(s.pitcher);
    if (!s.bIn && !out.includes(s.batter)) out.push(s.batter);
    return out;
  }
  if (s.phase === "result" && s.last) {
    return [...new Set([s.last.pitcher, s.last.batter])].filter((i) => !s.ready[i]);
  }
  return [];
}

export function stageDurationMs(s: GameState): number {
  if (s.phase === "pitch") return s.options.pitchSeconds * 1000;
  if (s.phase === "result") {
    const k = s.last?.kind;
    if (s.last?.gameOver) return 8000;
    if (s.last?.halfOver) return 6500;
    return k === "inplay" || k === "bunt" ? 6000 : 4200;
  }
  return 0;
}

/* ── validation ───────────────────────────────────────────────────── */

export function pitchError(s: GameState, seat: Seat, c: PitchChoice): string | null {
  if (s.phase !== "pitch") return "지금은 던질 때가 아니에요";
  if (seat !== s.pitcher) return "지금 투수가 아니에요";
  if (s.pIn) return "이미 정했어요";
  if (!c || typeof c !== "object") return "잘못된 선택";
  if (c.kind === "pitch") {
    if (!PITCH_TYPES.includes(c.type)) return "구종을 골라 주세요";
    if (!Number.isInteger(c.loc) || !ALL_LOCS.includes(c.loc)) return "코스를 골라 주세요";
    return null;
  }
  if (c.kind === "pitchout") return stealableFrom(s.bases) === null ? "도루할 주자가 없어요" : null;
  if (c.kind === "ibb") return null;
  return "잘못된 선택";
}

export function batError(s: GameState, seat: Seat, c: BatChoice): string | null {
  if (s.phase !== "pitch") return "지금은 칠 때가 아니에요";
  if (seat !== s.batter) return "지금 타자가 아니에요";
  if (s.bIn) return "이미 정했어요";
  if (!c || typeof c !== "object" || typeof c.steal !== "boolean") return "잘못된 선택";
  if (c.steal && stealableFrom(s.bases) === null) return "도루할 주자가 없어요";
  if (c.kind === "swing") {
    if (!Number.isInteger(c.aim) || !ZONE_CELLS.includes(c.aim)) return "노릴 코스를 골라 주세요";
    if (c.sit !== null && !PITCH_TYPES.includes(c.sit)) return "잘못된 구종";
    return null;
  }
  if (c.kind === "take" || c.kind === "bunt") return null;
  return "잘못된 선택";
}

/* ── setup ────────────────────────────────────────────────────────── */

export function startGame(playerCount: number, seed: number, options: Partial<GameOptions> = DEFAULT_OPTIONS): GameState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(playerCount)));
  const opts = sanitizeOptions(options);
  const relievers = opts.innings === 9 ? 3 : opts.innings === 5 ? 2 : 1;
  const s: GameState = {
    seed,
    viewer: -1,
    seatCount: n,
    options: opts,
    phase: "pitch",
    stage: 0,
    inning: 1,
    half: 0,
    outs: 0,
    balls: 0,
    strikes: 0,
    bases: [null, null, null],
    score: [0, 0],
    line: [[0], []],
    hits: [0, 0],
    order: [0, 0],
    stamina: [STAMINA_FULL, STAMINA_FULL],
    relievers: [relievers, relievers],
    pitchCount: [0, 0],
    relievedThisHalf: false,
    pitcher: 0,
    batter: 0,
    pChoice: null,
    bChoice: null,
    pIn: false,
    bIn: false,
    ready: Array(n).fill(false),
    idleStreak: Array(n).fill(0),
    last: null,
    recent: [],
    plays: [],
    tend: {},
    pitchNo: 0,
    tally: {},
    outcome: null,
  };
  return { ...s, pitcher: pitcherFor(s), batter: batterFor(s) };
}

function pitcherFor(s: Pick<GameState, "seatCount" | "half" | "inning">): Seat {
  const m = membersOf(s.seatCount, fieldingTeam(s));
  return m[(s.inning - 1) % m.length];
}
function batterFor(s: Pick<GameState, "seatCount" | "half" | "order">): Seat {
  const t = battingTeam(s);
  const m = membersOf(s.seatCount, t);
  return m[s.order[t] % m.length];
}

/* ── resolution helpers ───────────────────────────────────────────── */

type Rng = () => number;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const pick = <T>(rng: Rng, items: [T, number][]): T => {
  const total = items.reduce((a, [, w]) => a + w, 0);
  let u = rng() * total;
  for (const [v, w] of items) {
    u -= w;
    if (u <= 0) return v;
  }
  return items[items.length - 1][0];
};

/** Command: the pitch misses its spot by one step now and then (more when tired / breaking balls). */
function actualLoc(target: Loc, type: PitchType, fatigue: number, rng: Rng): { loc: Loc; drift: boolean } {
  const p = PITCH_INFO[type].drift + fatigue * 0.25;
  if (rng() >= p) return { loc: target, drift: false };
  if (!inZone(target)) {
    // a ball-zone pitch that misses comes back over the plate — a 실투
    if (rng() < 0.55) {
      const edge = target === LOC_HIGH ? [0, 1, 2] : target === LOC_LOW ? [6, 7, 8] : target === LOC_IN ? [0, 3, 6] : [2, 5, 8];
      return { loc: edge[Math.floor(rng() * 3)], drift: true };
    }
    return { loc: target, drift: false };
  }
  const r = Math.floor(target / 3),
    c = target % 3;
  // breaking balls miss low more often
  const dir = pick<"up" | "down" | "left" | "right">(rng, [
    ["up", type === "curve" ? 0.12 : 0.25],
    ["down", type === "curve" ? 0.45 : 0.25],
    ["left", 0.25],
    ["right", type === "slider" ? 0.35 : 0.25],
  ]);
  if (dir === "up") return { loc: r === 0 ? LOC_HIGH : target - 3, drift: true };
  if (dir === "down") return { loc: r === 2 ? LOC_LOW : target + 3, drift: true };
  if (dir === "left") return { loc: c === 0 ? LOC_IN : target - 1, drift: true };
  return { loc: c === 2 ? LOC_AWAY : target + 1, drift: true };
}

function timingFactor(sit: PitchType | null, type: PitchType): number {
  if (sit === null) return 0.88;
  if (sit === type) return 1.05;
  const diff = Math.abs(PITCH_INFO[sit].cls - PITCH_INFO[type].cls);
  return diff === 0 ? 0.92 : diff === 1 ? 0.78 : 0.6;
}

const CONTACT_BY_DIST = [0.98, 0.94, 0.86, 0.7, 0.5];
const QUALITY_BY_DIST = [1.0, 0.68, 0.42, 0.26, 0.15];

export interface SwingOdds {
  contact: number;
  quality: number;
}
/** Expected contact chance and mean quality of a swing (used by the engine and the bots). */
export function swingOdds(aim: Loc, sit: PitchType | null, loc: Loc, type: PitchType, fatigue: number): SwingOdds {
  const d = Math.min(4, aimDistance(aim, loc));
  let contact = CONTACT_BY_DIST[d] * timingFactor(sit, type);
  if (!inZone(loc)) contact *= 0.6;
  contact = clamp(contact + fatigue * 0.1, 0, 0.97);
  let quality = QUALITY_BY_DIST[d] * (sit === type ? 1.35 : sit === null ? 0.92 : 0.78);
  if (!inZone(loc)) quality -= 0.25;
  if (loc === 4 && d === 0) quality += 0.08;
  quality += fatigue * 0.15;
  return { contact, quality };
}

interface Field {
  bases: (Seat | null)[];
  outs: number;
  runs: number;
  scorers: Seat[];
}

function forceAdvance(f: Field, batter: Seat): Field {
  const b = [...f.bases];
  let runs = f.runs;
  const scorers = [...f.scorers];
  if (b[0] !== null) {
    if (b[1] !== null) {
      if (b[2] !== null) {
        runs++;
        scorers.push(b[2]);
      }
      b[2] = b[1];
    }
    b[1] = b[0];
  }
  b[0] = batter;
  return { ...f, bases: b, runs, scorers };
}

/** Every runner moves up `n` bases (n=4 clears them all), then the batter goes to `batterTo` (0-based base or 3 = home). */
function advanceAll(f: Field, n: number, batter: Seat | null, batterTo: number): Field {
  const b: (Seat | null)[] = [null, null, null];
  let runs = f.runs;
  const scorers = [...f.scorers];
  for (let i = 2; i >= 0; i--) {
    const r = f.bases[i];
    if (r === null) continue;
    const to = i + n;
    if (to >= 3) {
      runs++;
      scorers.push(r);
    } else b[to] = r;
  }
  if (batter !== null) {
    if (batterTo >= 3) {
      runs++;
      scorers.push(batter);
    } else b[batterTo] = batter;
  }
  return { ...f, bases: b, runs, scorers };
}

function hitAdvance(kind: "1B" | "2B" | "3B" | "HR", f: Field, batter: Seat, running: boolean, rng: Rng): Field {
  if (kind === "HR") return advanceAll(f, 4, batter, 3);
  if (kind === "3B") return advanceAll(f, 4, batter, 2);
  const b: (Seat | null)[] = [null, null, null];
  let runs = f.runs;
  const scorers = [...f.scorers];
  const score = (r: Seat) => {
    runs++;
    scorers.push(r);
  };
  const [r1, r2, r3] = f.bases;
  if (kind === "2B") {
    if (r3 !== null) score(r3);
    if (r2 !== null) score(r2);
    if (r1 !== null) {
      if (running || rng() < 0.4) score(r1);
      else b[2] = r1;
    }
    b[1] = batter;
    return { ...f, bases: b, runs, scorers };
  }
  // single
  if (r3 !== null) score(r3);
  if (r2 !== null) {
    if (running || f.outs === 2 || rng() < 0.6) score(r2);
    else b[2] = r2;
  }
  if (r1 !== null) {
    if (b[2] === null && (running || rng() < 0.25)) b[2] = r1;
    else b[1] = r1;
  }
  b[0] = batter;
  return { ...f, bases: b, runs, scorers };
}

interface PlayOutcome {
  play: PlayKind;
  field: Field;
}

function ballInPlay(quality: number, f: Field, batter: Seat, running: boolean, rng: Rng): PlayOutcome {
  const hitP = clamp(0.18 + 0.3 * quality, 0.1, 0.6);
  if (rng() < hitP) {
    const hr = clamp((quality - 0.55) * 0.55, 0, 0.4);
    const dbl = clamp(0.12 + 0.12 * quality, 0.1, 0.28);
    const kind = pick<"1B" | "2B" | "3B" | "HR">(rng, [
      ["HR", hr],
      ["3B", 0.025],
      ["2B", dbl],
      ["1B", Math.max(0.2, 1 - hr - dbl - 0.025)],
    ]);
    return { play: kind, field: hitAdvance(kind, f, batter, running, rng) };
  }
  const high = quality > 0.7;
  const kind = pick<"GO" | "FO" | "LO" | "PO">(rng, high ? [["GO", 0.3], ["FO", 0.45], ["LO", 0.25]] : [["GO", 0.55], ["FO", 0.2], ["PO", 0.2], ["LO", 0.05]]);
  const out = { ...f, outs: f.outs + 1 };
  if (f.outs >= 2) return { play: kind, field: out };
  if (kind === "GO") {
    if (f.bases[0] !== null && !running && rng() < 0.55) {
      // 6-4-3: lead forced runner and batter out, others move up
      const b: (Seat | null)[] = [null, null, null];
      let runs = f.runs;
      const scorers = [...f.scorers];
      const outs = f.outs + 2;
      if (outs < 3) {
        if (f.bases[2] !== null) {
          runs++;
          scorers.push(f.bases[2]);
        }
        if (f.bases[1] !== null) b[2] = f.bases[1];
      }
      return { play: "DP", field: { bases: outs >= 3 ? [null, null, null] : b, outs, runs, scorers } };
    }
    const b: (Seat | null)[] = [...f.bases];
    let runs = f.runs;
    const scorers = [...f.scorers];
    if (b[2] !== null && rng() < 0.5) {
      runs++;
      scorers.push(b[2]);
      b[2] = null;
    }
    if (b[1] !== null && b[2] === null && rng() < 0.5) {
      b[2] = b[1];
      b[1] = null;
    }
    if (b[0] !== null && b[1] === null) {
      b[1] = b[0];
      b[0] = null;
    }
    return { play: "GO", field: { bases: b, outs: out.outs, runs, scorers } };
  }
  if (kind === "FO") {
    const b: (Seat | null)[] = [...f.bases];
    let runs = f.runs;
    const scorers = [...f.scorers];
    let sf = false;
    if (b[2] !== null && rng() < 0.65) {
      runs++;
      scorers.push(b[2]);
      b[2] = null;
      sf = true;
    }
    if (b[1] !== null && b[2] === null && rng() < 0.3) {
      b[2] = b[1];
      b[1] = null;
    }
    return { play: sf ? "SF" : "FO", field: { bases: b, outs: out.outs, runs, scorers } };
  }
  return { play: kind, field: out };
}

function buntPlay(loc: Loc, type: PitchType, f: Field, batter: Seat, rng: Rng): { kind: "foul" | "swinging" | "inplay"; play?: PlayOutcome } {
  const high = loc === LOC_HIGH || (inZone(loc) && loc < 3);
  const u = rng();
  const foul = 0.22 + (type === "fast" ? 0.08 : 0);
  if (u < foul) return { kind: "foul" };
  if (u < foul + 0.08) return { kind: "swinging" };
  const runners = f.bases.some((b) => b !== null);
  const v = rng();
  const pop = 0.08 + (high ? 0.1 : 0);
  if (v < pop) return { kind: "inplay", play: { play: "PO", field: { ...f, outs: f.outs + 1 } } };
  if (!runners) {
    if (v < pop + 0.22) return { kind: "inplay", play: { play: "BH", field: forceAdvance(f, batter) } };
    return { kind: "inplay", play: { play: "GO", field: { ...f, outs: f.outs + 1 } } };
  }
  if (v < pop + 0.1) {
    // the lead runner is thrown out, the batter reaches
    const b: (Seat | null)[] = [...f.bases];
    const lead = b[2] !== null && b[1] !== null && b[0] !== null ? 2 : b[1] !== null && b[0] !== null ? 1 : b[0] !== null ? 0 : b[1] !== null ? 1 : 2;
    b[lead] = null;
    const moved = advanceAll({ ...f, bases: b }, 1, null, 0);
    const bases = [...moved.bases];
    bases[0] = batter;
    return { kind: "inplay", play: { play: "FC", field: { ...moved, bases, outs: f.outs + 1, runs: f.runs, scorers: f.scorers } } };
  }
  if (v < pop + 0.1 + 0.14) {
    const moved = advanceAll(f, 1, batter, 0);
    return { kind: "inplay", play: { play: "BH", field: moved } };
  }
  // sacrifice — on the third out nobody scores
  if (f.outs >= 2) return { kind: "inplay", play: { play: "GO", field: { ...f, outs: f.outs + 1 } } };
  const moved = advanceAll(f, 1, null, 0);
  return { kind: "inplay", play: { play: "SAC", field: { ...moved, outs: f.outs + 1 } } };
}

/** Chance a swing at a ball-zone pitch is held up (a check swing → ball): the further off, the easier to read. */
export function checkSwingChance(aim: Loc, loc: Loc, pitchout: boolean): number {
  if (inZone(loc)) return 0;
  if (pitchout) return 0.8;
  return clamp(0.4 + 0.15 * (aimDistance(aim, loc) - 1), 0.4, 0.8);
}

function stealChance(fromBase: 1 | 2, pc: PitchChoice): number {
  if (pc.kind === "pitchout") return 0.12;
  const type = pc.kind === "pitch" ? pc.type : "fast";
  return clamp(0.7 + PITCH_INFO[type].stealAdj - (fromBase === 2 ? 0.08 : 0), 0.05, 0.95);
}

function tendBump(t: GameState["tend"], seat: Seat, keys: string[]): GameState["tend"] {
  const row = { ...(t[seat] ?? {}) };
  for (const k of keys) row[k] = (row[k] ?? 0) + 1;
  return { ...t, [seat]: row };
}

const BASE_NAME = ["1루", "2루", "3루"];

function describe(r: Omit<PitchResult, "text">): string {
  if (r.kind === "ibb") return "🙅 고의4구 — 타자를 1루로 내보냅니다";
  const pc = r.pc;
  const pitch = pc.kind === "pitch" ? `${PITCH_INFO[pc.type].icon} ${PITCH_INFO[pc.type].label}` : "🚷 피치아웃";
  const where = r.loc === null ? "" : ` ${locLabel(r.loc)}`;
  const miss = r.drift ? " (실투!)" : "";
  let tail = "";
  switch (r.kind) {
    case "ball":
      tail = `${r.checked ? "체크 스윙, " : ""}${r.play === "BB" ? "볼넷!" : "볼"}`;
      break;
    case "called":
      tail = r.play === "K" ? "루킹 삼진!" : "스트라이크";
      break;
    case "swinging":
      tail = r.play === "K" ? "헛스윙 삼진!" : r.bc.kind === "bunt" ? "번트 헛스윙" : "헛스윙";
      break;
    case "foul":
      tail = r.play === "K" ? "스리번트 파울 — 삼진!" : r.bc.kind === "bunt" ? "번트 파울" : "파울";
      break;
    default:
      tail = r.play ? `${PLAY_INFO[r.play].label}!` : "";
  }
  let steal = "";
  if (r.steal) steal = ` · 🏃 ${BASE_NAME[r.steal.to]} 도루 ${r.steal.ok ? "성공!" : "실패 — 아웃"}`;
  const runs = r.runs > 0 ? ` · ${r.runs}점!` : "";
  return `${pitch}${where}${miss} — ${tail}${steal}${runs}`;
}

/* ── the pitch ────────────────────────────────────────────────────── */

function resolvePitch(s: GameState, pc: PitchChoice, bc: BatChoice, autoP: boolean, autoB: boolean): GameState {
  const rng = seededRng((s.seed ^ Math.imul(s.pitchNo + 1, 0x9e3779b1) ^ 0x2b7e1516) | 0);
  const fTeam = fieldingTeam(s);
  const bTeam = battingTeam(s);
  const fatigue = fatigueOf(s.stamina[fTeam]);
  const before = { balls: s.balls, strikes: s.strikes, outs: s.outs, bases: [...s.bases] };
  let field: Field = { bases: [...s.bases], outs: s.outs, runs: 0, scorers: [] };
  let balls = s.balls;
  let strikes = s.strikes;
  let kind: PitchKind;
  let play: PlayKind | null = null;
  let loc: Loc | null = null;
  let drift = false;
  let quality: number | null = null;
  let steal: StealResult | null = null;
  let sitHit = false;
  let checked = false;
  const stealFrom = bc.steal ? stealableFrom(s.bases) : null;
  let paOver = false;

  if (pc.kind === "ibb") {
    kind = "ibb";
    play = "IBB";
    field = forceAdvance(field, s.batter);
    paOver = true;
  } else {
    const type: PitchType = pc.kind === "pitch" ? pc.type : "fast";
    if (pc.kind === "pitchout") loc = LOC_AWAY;
    else {
      const a = actualLoc(pc.loc, pc.type, fatigue, rng);
      loc = a.loc;
      drift = a.drift;
    }
    const strikeZone = inZone(loc);
    let contactPlay: PlayOutcome | null = null;
    if (bc.kind === "take") kind = strikeZone ? "called" : "ball";
    else if (bc.kind === "bunt") {
      if (!strikeZone && rng() < 0.6) kind = "ball"; // pulled the bat back
      else {
        const b = buntPlay(loc, type, field, s.batter, rng);
        kind = b.kind === "inplay" ? "bunt" : b.kind;
        contactPlay = b.play ?? null;
      }
    } else if (!strikeZone && rng() < checkSwingChance(bc.aim, loc, pc.kind === "pitchout")) {
      kind = "ball"; // 체크 스윙 — the batter read it and held up
      checked = true;
    } else {
      const odds = swingOdds(bc.aim, bc.sit, loc, type, fatigue);
      const aimOut = pc.kind === "pitchout" ? 0.25 : 1;
      if (rng() >= odds.contact * aimOut) kind = "swinging";
      else {
        const q = clamp(odds.quality + (rng() - 0.5) * 0.3, 0, 1.3);
        quality = Math.round(q * 100) / 100;
        const foulP = clamp(0.42 - 0.22 * q, 0.12, 0.45);
        if (rng() < foulP) kind = "foul";
        else {
          kind = "inplay";
          sitHit = bc.sit === type;
          contactPlay = ballInPlay(q, field, s.batter, stealFrom !== null, rng);
        }
      }
    }

    if (kind === "ball") {
      balls++;
      if (balls >= 4) {
        play = "BB";
        field = forceAdvance(field, s.batter);
        paOver = true;
      }
    } else if (kind === "called" || kind === "swinging") {
      strikes++;
      if (strikes >= 3) {
        play = "K";
        field = { ...field, outs: field.outs + 1 };
        paOver = true;
      }
    } else if (kind === "foul") {
      if (bc.kind === "bunt" && strikes >= 2) {
        strikes = 3;
        play = "K";
        field = { ...field, outs: field.outs + 1 };
        paOver = true;
      } else if (strikes < 2) strikes++;
    } else if (contactPlay) {
      play = contactPlay.play;
      field = contactPlay.field;
      paOver = true;
    }

    // the steal settles on a pitch nobody put in play (and not on ball four — the runner is forced or stays)
    const noContact = kind === "ball" || kind === "called" || kind === "swinging";
    if (stealFrom !== null && noContact && play !== "BB" && field.outs < 3) {
      const fromIdx = stealFrom === 2 ? 1 : 0;
      const who = s.bases[fromIdx];
      if (who !== null) {
        const ok = rng() < stealChance(stealFrom, pc);
        const b = [...field.bases];
        b[fromIdx] = null;
        if (ok) b[fromIdx + 1] = who;
        field = { ...field, bases: b, outs: field.outs + (ok ? 0 : 1) };
        steal = { to: (fromIdx + 1) as 1 | 2, ok, runner: who };
      }
    }
  }

  // ── bookkeeping ──
  const pitcher = s.pitcher;
  const batter = s.batter;
  let t = s.tally;
  let tend = s.tend;
  const group = countGroup(s.balls, s.strikes);
  if (pc.kind === "pitch") tend = tendBump(tend, pitcher, ["pitches", `pt:${pc.type}`, `pt:${group}:${pc.type}`, `pl:${group}:${pc.loc}`, `pz:${inZone(pc.loc) ? 1 : 0}`, `pz:${group}:${inZone(pc.loc) ? 1 : 0}`]);
  else if (pc.kind === "pitchout") tend = tendBump(tend, pitcher, ["pitches", "pitchout"]);
  if (pc.kind !== "ibb") {
    const bk = bc.kind === "swing" ? "sw" : bc.kind === "bunt" ? "bu" : "tk";
    const keys = ["seen", `b:${bk}`, `b:${group}:${bk}`];
    if (bc.kind === "swing") keys.push(`sit:${bc.sit ?? "none"}`, `aim:${bc.aim}`);
    if (stealFrom !== null) keys.push("steal");
    tend = tendBump(tend, batter, keys);
  }
  if (pc.kind !== "ibb" && stealableFrom(s.bases) !== null) tend = tendBump(tend, batter, ["stealChance"]);
  if (pc.kind !== "ibb" && stealableFrom(s.bases) !== null) tend = tendBump(tend, pitcher, ["runnerOn"]);

  const pitchCount: [number, number] = [...s.pitchCount] as [number, number];
  const stamina: [number, number] = [...s.stamina] as [number, number];
  if (pc.kind !== "ibb") {
    pitchCount[fTeam]++;
    const type: PitchType = pc.kind === "pitch" ? pc.type : "fast";
    stamina[fTeam] = Math.max(0, stamina[fTeam] - PITCH_INFO[type].cost - (s.bases.some((b) => b !== null) ? 0.4 : 0));
    t = tallyAdd(t, pitcher, "pitches");
  }
  stamina[fTeam] = Math.max(0, stamina[fTeam] - field.runs * 2);

  const score: [number, number] = [...s.score] as [number, number];
  score[bTeam] += field.runs;
  const line: [number[], number[]] = [[...s.line[0]], [...s.line[1]]];
  const li = s.inning - 1;
  line[bTeam][li] = (line[bTeam][li] ?? 0) + field.runs;
  const hits: [number, number] = [...s.hits] as [number, number];
  if (play && PLAY_INFO[play].hit) hits[bTeam]++;

  for (const r of field.scorers) t = tallyAdd(t, r, "runs");
  if (steal) t = tallyAdd(t, steal.runner, steal.ok ? "steals" : "caught");
  if (field.runs > 0) t = tallyAdd(t, pitcher, "runsAllowed", field.runs);
  const outsMade = field.outs - s.outs;
  if (outsMade > 0) t = tallyAdd(t, pitcher, "outsPitched", Math.min(outsMade, 3 - s.outs));
  let plays = s.plays;
  if (paOver && play) {
    const info = PLAY_INFO[play];
    t = tallyAdd(t, batter, "pa");
    if (info.ab) t = tallyAdd(t, batter, "ab");
    if (info.hit) t = tallyAdd(t, batter, "hits");
    if (play === "HR") t = tallyAdd(t, batter, "hr");
    if (play === "2B") t = tallyAdd(t, batter, "doubles");
    if (play === "3B") t = tallyAdd(t, batter, "triples");
    if (play === "K") {
      t = tallyAdd(t, batter, "so");
      t = tallyAdd(t, pitcher, "kPitched");
      if (kind === "called") t = tallyAdd(t, pitcher, "kLooking");
    }
    if (play === "BB" || play === "IBB") t = tallyAdd(t, batter, "bb");
    if (play === "SAC" || play === "SF") t = tallyAdd(t, batter, "sac");
    if (play === "DP") t = tallyAdd(t, batter, "gidp");
    if (play !== "DP" && field.runs > 0) t = tallyAdd(t, batter, "rbi", field.runs);
    if (sitHit && info.hit) t = tallyAdd(t, batter, "sitHits");
    if (play === "HR" && s.bases.every((b) => b !== null)) t = tallyAdd(t, batter, "grandSlams");
    plays = [...plays, { inning: s.inning, half: s.half, batter, pitcher, play, runs: field.runs }].slice(-PLAYS_KEEP);
  }

  // ── half-inning / game end ──
  const lastInning = s.options.innings;
  let gameOver = false;
  let halfOver = field.outs >= 3;
  if (s.half === 1 && s.inning >= lastInning && score[1] > score[0]) {
    gameOver = true; // walk-off
    halfOver = true;
    if (field.runs > 0 && paOver) t = tallyAdd(t, batter, "walkoffs");
  } else if (halfOver) {
    if (s.half === 0 && s.inning >= lastInning && score[1] > score[0]) gameOver = true;
    if (s.half === 1 && s.inning >= lastInning && score[0] !== score[1]) gameOver = true;
    if (s.half === 1 && s.inning >= lastInning + EXTRA_CAP) gameOver = true;
  }

  const base: Omit<PitchResult, "text"> = {
    no: s.pitchNo + 1,
    inning: s.inning,
    half: s.half,
    pitcher,
    batter,
    pc,
    bc,
    loc,
    drift,
    kind,
    play,
    steal,
    runs: field.runs,
    before,
    balls,
    strikes,
    outs: Math.min(3, field.outs),
    bases: halfOver ? [null, null, null] : field.bases,
    quality,
    sitHit,
    checked,
    halfOver,
    gameOver,
    autoP,
    autoB,
  };
  const result: PitchResult = { ...base, text: describe(base) };

  let next: GameState = {
    ...s,
    phase: "result",
    stage: s.stage + 1,
    pChoice: pc,
    bChoice: bc,
    pIn: true,
    bIn: true,
    ready: Array(s.seatCount).fill(false),
    outs: field.outs,
    balls: paOver ? 0 : balls,
    strikes: paOver ? 0 : strikes,
    bases: field.bases,
    score,
    line,
    hits,
    stamina,
    pitchCount,
    last: result,
    recent: [...s.recent, result].slice(-RECENT_KEEP),
    plays,
    tend,
    pitchNo: s.pitchNo + 1,
    tally: t,
  };
  if (paOver) {
    const order: [number, number] = [...s.order] as [number, number];
    order[bTeam]++;
    next = { ...next, order };
  }
  if (halfOver && !gameOver) next = nextHalf(next);
  else if (!gameOver) next = { ...next, batter: batterFor(next) };
  return next;
}

function nextHalf(s: GameState): GameState {
  const fTeam = fieldingTeam(s);
  const stamina: [number, number] = [...s.stamina] as [number, number];
  stamina[fTeam] = Math.min(STAMINA_FULL, stamina[fTeam] + HALF_REST);
  let t = s.tally;
  const p = s.pitcher;
  // a clean half (no runs) from the pitcher who started it
  const runsThisHalf = s.line[battingTeam(s)][s.inning - 1] ?? 0;
  if (runsThisHalf === 0) t = tallyAdd(t, p, "zeroInnings");
  const half: 0 | 1 = s.half === 0 ? 1 : 0;
  const inning = s.half === 0 ? s.inning : s.inning + 1;
  const line: [number[], number[]] = [[...s.line[0]], [...s.line[1]]];
  const bt = half as Team;
  line[bt][inning - 1] = line[bt][inning - 1] ?? 0;
  const base: GameState = { ...s, half, inning, outs: 0, balls: 0, strikes: 0, bases: [null, null, null], stamina, line, relievedThisHalf: false, tally: t };
  const withSeats = { ...base, pitcher: pitcherFor(base), batter: batterFor(base) };
  if (inning > s.options.innings) {
    // 승부치기: extra innings start with the previous batter on second
    const m = membersOf(s.seatCount, bt);
    const prev = m[(withSeats.order[bt] - 1 + m.length * 100) % m.length];
    return { ...withSeats, bases: [null, prev, null] };
  }
  return withSeats;
}

function beginPitch(s: GameState): GameState {
  if (s.last?.gameOver) return finish(s);
  return { ...s, phase: "pitch", stage: s.stage + 1, pChoice: null, bChoice: null, pIn: false, bIn: false, ready: Array(s.seatCount).fill(false) };
}

function finish(s: GameState): GameState {
  const draw = s.score[0] === s.score[1];
  const winTeam: Team | null = draw ? null : s.score[0] > s.score[1] ? 0 : 1;
  const seats = Array.from({ length: s.seatCount }, (_, i) => i);
  const winners = winTeam === null ? seats : seats.filter((i) => teamOf(i) === winTeam);
  let t = s.tally;
  for (const seat of seats) {
    const team = teamOf(seat);
    t = tallyMax(t, seat, "maxRuns", s.score[team]);
    if (winners.includes(seat) && !draw) {
      t = tallyAdd(t, seat, "wins");
      if (s.score[1 - team] === 0) t = tallyAdd(t, seat, "shutouts");
      if (s.hits[1 - team] === 0) t = tallyAdd(t, seat, "noHitters");
    }
  }
  return { ...s, phase: "ended", stage: s.stage + 1, pChoice: null, bChoice: null, tally: t, outcome: { winners, draw } };
}

const AUTO_PITCH: PitchChoice = { kind: "pitch", type: "fast", loc: 4 };
const AUTO_BAT: BatChoice = { kind: "take", steal: false };

export function applyAction(state: GameState, a: EngineAction): GameState {
  const s = state;
  if (!a || s.phase === "ended" || a.stage !== s.stage) return s;
  switch (a.type) {
    case "PITCH": {
      if (pitchError(s, a.seat, a.choice)) return s;
      const c = a.choice;
      const choice: PitchChoice = c.kind === "pitch" ? { kind: "pitch", type: c.type, loc: c.loc } : { kind: c.kind };
      const idleStreak = s.idleStreak.map((v, i) => (i === a.seat ? 0 : v));
      const next = { ...s, pChoice: choice, pIn: true, idleStreak };
      return next.bIn ? resolvePitch(next, choice, next.bChoice!, false, false) : next;
    }
    case "BAT": {
      if (batError(s, a.seat, a.choice)) return s;
      const c = a.choice;
      const choice: BatChoice = c.kind === "swing" ? { kind: "swing", aim: c.aim, sit: c.sit, steal: c.steal } : { kind: c.kind, steal: c.steal };
      const idleStreak = s.idleStreak.map((v, i) => (i === a.seat ? 0 : v));
      const next = { ...s, bChoice: choice, bIn: true, idleStreak };
      return next.pIn ? resolvePitch(next, next.pChoice!, choice, false, false) : next;
    }
    case "RELIEF": {
      const f = fieldingTeam(s);
      if (s.phase !== "pitch" || a.seat !== s.pitcher || s.pIn || s.relievers[f] <= 0 || s.relievedThisHalf) return s;
      const relievers: [number, number] = [...s.relievers] as [number, number];
      relievers[f]--;
      const stamina: [number, number] = [...s.stamina] as [number, number];
      stamina[f] = RELIEF_STAMINA;
      return { ...s, relievers, stamina, relievedThisHalf: true, tally: tallyAdd(s.tally, a.seat, "relief") };
    }
    case "READY": {
      if (s.phase !== "result" || !s.last) return s;
      const actors = [s.last.pitcher, s.last.batter];
      if (!actors.includes(a.seat) || s.ready[a.seat]) return s;
      const ready = s.ready.map((v, i) => v || i === a.seat);
      const idleStreak = s.idleStreak.map((v, i) => (i === a.seat ? 0 : v));
      const next = { ...s, ready, idleStreak };
      return actors.every((i) => ready[i]) ? beginPitch(next) : next;
    }
    case "TIMEOUT": {
      if (s.phase === "result") return beginPitch(s);
      if (s.phase !== "pitch") return s;
      const idleStreak = s.idleStreak.map((v, i) => ((i === s.pitcher && !s.pIn) || (i === s.batter && !s.bIn) ? v + 1 : v));
      const pc = s.pIn ? s.pChoice! : AUTO_PITCH;
      const bc = s.bIn ? s.bChoice! : AUTO_BAT;
      return resolvePitch({ ...s, idleStreak }, pc, bc, !s.pIn, !s.bIn);
    }
    default:
      return s;
  }
}

/* ── hidden information ───────────────────────────────────────────── */

/**
 * What `seat` may see: the seed is gone, and during the pitch phase the other
 * team's secret choice is blanked (teammates see each other's). After the
 * reveal both choices are in `last`, which is public.
 */
export function duelView(state: GameState, seat: Seat): GameState {
  const me = seat >= 0 && seat < state.seatCount ? seat : -1;
  if (state.phase !== "pitch") return { ...state, seed: 0, viewer: me, pChoice: state.phase === "ended" ? null : state.pChoice, bChoice: state.phase === "ended" ? null : state.bChoice };
  const myTeam = me >= 0 ? teamOf(me) : null;
  return {
    ...state,
    seed: 0,
    viewer: me,
    pChoice: myTeam === fieldingTeam(state) ? state.pChoice : null,
    bChoice: myTeam === battingTeam(state) ? state.bChoice : null,
  };
}

/* ── results ──────────────────────────────────────────────────────── */

export interface Ranking {
  seat: Seat;
  rank: number;
}

export function computeRankings(s: Pick<GameState, "score" | "seatCount">): Ranking[] {
  const seats = Array.from({ length: s.seatCount }, (_, i) => i);
  if (s.score[0] === s.score[1]) return seats.map((seat) => ({ seat, rank: 1 }));
  const win: Team = s.score[0] > s.score[1] ? 0 : 1;
  return seats.map((seat) => ({ seat, rank: teamOf(seat) === win ? 1 : 2 })).sort((a, b) => a.rank - b.rank || a.seat - b.seat);
}

export function winnerSeats(s: GameState): Seat[] {
  return s.outcome?.winners ?? computeRankings(s).filter((r) => r.rank === 1).map((r) => r.seat);
}

/** Batting line for a seat: "2-4, HR, 3타점". */
export function battingLine(s: Pick<GameState, "tally">, seat: Seat): { ab: number; h: number; hr: number; rbi: number; bb: number; so: number } {
  const t = s.tally?.[seat] ?? {};
  return { ab: t.ab ?? 0, h: t.hits ?? 0, hr: t.hr ?? 0, rbi: t.rbi ?? 0, bb: t.bb ?? 0, so: t.so ?? 0 };
}

export function inningsPitched(outs: number): string {
  return `${Math.floor(outs / 3)}${outs % 3 ? ` ${outs % 3}/3` : ""}`;
}
