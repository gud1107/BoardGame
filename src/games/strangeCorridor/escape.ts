import { seededRng, shuffle } from "@/lib/rng";
import { tallyAdd, tallyMax } from "@/games/shared/statTally";
import {
  applyAction,
  computeRankings,
  corridorTheme,
  CORRIDOR_H,
  ESCAPE_HALL,
  makeAnomaly,
  MAX_PLAYERS,
  MIN_PLAYERS,
  PAINTINGS,
  phaseMs,
  POSTERS,
  sanitizeOptions,
  shownProps,
  startGame,
  THEME_INFO,
  THEMES,
  type Anomaly,
  type AnomalyTune,
  type CorridorState,
  type CorridorTheme,
  type EngineAction,
  type EscapeData,
  type EscapeMove,
  type FloorId,
  type GameOptions,
  type Prop,
  type PropKind,
  type Runner,
  type Seat,
  type ShownProp,
  type Side,
  type Zone,
} from "./engine";

/**
 * 이상한 복도 — 🏃 탈출 모드 (8번 출구식). Each player walks their own way through a
 * three-floor building. Every corridor either is exactly as it should be or hides one
 * anomaly. Anomaly → turn back. Nothing strange → walk on (straight ahead, or up / down
 * the stairs at the end of the hall). A right call raises the exit sign; a wrong one
 * knocks it down. Whoever reaches 출구 8 first is out.
 *
 * Floors trade risk for speed:
 *   2F  safe   — subtle changes, +1 per right call, a miss only costs 2
 *   1F  normal — +1, a miss resets to 0
 *   B1  risky  — dark, scary, +2 per right call, a miss resets to 0 and throws you up to 1F
 *
 * A 기준 복도 (study corridor) is guaranteed normal and judges nothing: the first one,
 * the one after a reset, and the first corridor on each floor. Its back door is locked.
 *
 * Lockstep: the corridor a runner sees is a pure function of (seed, floor, steps), so
 * two runners at the same point see the same corridor, and every client agrees.
 * The game step stays the same during the run — `move.at` (the runner's steps) keeps
 * a repeated or stale move from counting twice.
 */

export const EXIT_SIGN = 8;
export const FLOOR_INFO: Record<FloorId, { name: string; short: string; icon: string; gain: number; tag: string; risk: string; tone: string }> = {
  "2F": { name: "2층", short: "2F", icon: "🛡️", gain: 1, tag: "안전", risk: "틀려도 −2만", tone: "sky" },
  "1F": { name: "1층", short: "1F", icon: "🚪", gain: 1, tag: "기본", risk: "틀리면 0으로", tone: "emerald" },
  B1: { name: "지하 1층", short: "B1", icon: "🔦", gain: 2, tag: "위험", risk: "틀리면 0 + 1층으로", tone: "rose" },
};
/** Share of judged corridors that hide an anomaly, per floor. */
const RATE: Record<FloorId, number> = { "2F": 0.5, "1F": 0.55, B1: 0.62 };

export type EscapeAction = { type: "move"; seat: Seat; step: number; at: number; move: EscapeMove };
export type MatchAction = EngineAction | EscapeAction;

/* ── the building ───────────────────────────────────────────────────── */

const FLOOR_SALT: Record<FloorId, number> = { "2F": 0x2f2f2f, "1F": 0x1f1f1f, B1: 0xb1b1b1 };

/** One floor's normal corridor: 8 doors, 12 wall / floor props, 6 lamps, the exit sign over the stair doors. */
export function buildEscapeLayout(seed: number, floor: FloorId, theme: CorridorTheme): Prop[] {
  const rng = seededRng((seed ^ FLOOR_SALT[floor] ^ 0x51ab7) | 0);
  const doorColor = THEME_INFO[theme].door;
  const prefix = floor === "B1" ? "B1" : floor === "2F" ? "2" : "1";
  const props: Prop[] = [];
  [3, 8, 13, 18].forEach((z, i) => {
    props.push({ id: `door-L${i}`, kind: "door", side: "L", z, y: 1.05, w: 1, h: 2.1, color: doorColor, icon: "", label: `${prefix}0${i * 2 + 1}` });
    props.push({ id: `door-R${i}`, kind: "door", side: "R", z: z + 2, y: 1.05, w: 1, h: 2.1, color: doorColor, icon: "", label: `${prefix}0${i * 2 + 2}` });
  });
  const slots: { side: Side; z: number }[] = [];
  for (const z of [1.2, 5.4, 10.4, 15.4, 20.6, 22.6]) slots.push({ side: "L", z });
  for (const z of [1.4, 3.2, 7.4, 12.4, 17.4, 22.4]) slots.push({ side: "R", z });
  const kinds: PropKind[] = shuffle(["painting", "painting", "painting", "clock", "extinguisher", "extinguisher", "plant", "plant", "poster", "poster", "vending", "bench"], rng);
  const paintings = shuffle(PAINTINGS, rng);
  const posters = shuffle(POSTERS, rng);
  shuffle(slots, rng).forEach((slot, i) => {
    const kind = kinds[i % kinds.length];
    const id = `${kind}-${i}`;
    const base = { id, kind, side: slot.side, z: slot.z };
    if (kind === "painting") props.push({ ...base, y: 1.65, w: 0.8, h: 0.6, color: "#a16207", icon: paintings[i % paintings.length] });
    else if (kind === "clock") props.push({ ...base, y: 2.25, w: 0.42, h: 0.42, color: "#e7e5e4", icon: "🕒" });
    else if (kind === "extinguisher") props.push({ ...base, y: 0.38, w: 0.26, h: 0.62, color: "#dc2626", icon: "🧯" });
    else if (kind === "plant") props.push({ ...base, y: 0.45, w: 0.5, h: 0.9, color: "#15803d", icon: "🪴" });
    else if (kind === "poster") {
      const [icon, label] = posters[i % posters.length];
      props.push({ ...base, y: 1.55, w: 0.6, h: 0.82, color: "#f5f5f4", icon, label });
    } else if (kind === "vending") props.push({ ...base, y: 0.95, w: 0.9, h: 1.9, color: "#1d4ed8", icon: "🥤" });
    else props.push({ ...base, y: 0.25, w: 1.4, h: 0.5, color: "#78350f", icon: "" });
  });
  for (let i = 0; i < 6; i++) props.push({ id: `lamp-${i}`, kind: "lamp", side: "C", z: 2 + i * 4, y: CORRIDOR_H - 0.02, w: 1.2, h: 0.25, color: "#f0fdf4", icon: "" });
  props.push({ id: "cctv", kind: "cctv", side: "C", z: 0.6 + rng() * 2, y: CORRIDOR_H - 0.25, w: 0.3, h: 0.2, color: "#d4d4d8", icon: "📹" });
  props.push({ id: "exit", kind: "exitSign", side: "E", z: ESCAPE_HALL.len, y: 2.45, w: 0.9, h: 0.32, color: "#16a34a", icon: "🏃", label: "비상구" });
  return props;
}

/** The three floors, each in a different building finish. */
export function buildFloors(seed: number): Record<FloorId, Zone> {
  const first = corridorTheme(seed);
  const [a, b] = shuffle(
    THEMES.filter((t) => t !== first),
    seededRng((seed ^ 0x2b07e5) | 0),
  );
  const themes: Record<FloorId, CorridorTheme> = { "1F": first, "2F": a, B1: b };
  const out = {} as Record<FloorId, Zone>;
  for (const f of ["2F", "1F", "B1"] as FloorId[]) out[f] = { theme: themes[f], layout: buildEscapeLayout(seed, f, themes[f]) };
  return out;
}

const TUNE: Record<FloorId, (o: GameOptions) => AnomalyTune> = {
  "2F": () => ({ hallLen: ESCAPE_HALL.len, extraRate: 0.1, subtle: true, preferSubtle: 0.55 }),
  "1F": (o) => ({ hallLen: ESCAPE_HALL.len, extraRate: 0.2, subtle: o.difficulty === "hard" }),
  // dark AND subtle: the +2 shortcut has to be genuinely harder to read (self-play: otherwise it dominates)
  B1: (o) => ({ hallLen: ESCAPE_HALL.len, extraRate: o.scare ? 0.35 : 0.22, subtle: true, preferSubtle: 0.35, noColor: true }),
};

/** The anomaly in the corridor a runner on `floor` meets after `steps` corridors (null = normal). */
export function anomalyAt(s: CorridorState, floor: FloorId, steps: number): Anomaly | null {
  const e = s.escape;
  if (!e) return null;
  const rng = seededRng((s.seed ^ FLOOR_SALT[floor] ^ Math.imul(steps + 1, 0x9e3779b1)) | 0);
  if (rng() >= RATE[floor]) return null;
  return makeAnomaly(e.floors[floor].layout, rng, s.options, null, TUNE[floor](s.options));
}

/** What a runner is looking at right now. */
export function runnerAnomaly(s: CorridorState, seat: Seat): Anomaly | null {
  const r = s.escape?.runners[seat];
  if (!r || r.study || r.escaped !== null) return null;
  return anomalyAt(s, r.floor, r.steps);
}

export function runnerProps(s: CorridorState, seat: Seat): ShownProp[] {
  const r = s.escape?.runners[seat];
  if (!r || !s.escape) return [];
  return shownProps(s.escape.floors[r.floor].layout, runnerAnomaly(s, seat), ESCAPE_HALL.len);
}

/** The moves open to a runner now (stairs only where there is a floor; no turning back in a 기준 복도). */
export function movesFor(r: Runner): EscapeMove[] {
  if (r.escaped !== null) return [];
  const out: EscapeMove[] = [];
  if (!r.study) out.push("back");
  out.push("forward");
  if (r.floor !== "2F") out.push("up");
  if (r.floor !== "B1") out.push("down");
  return out;
}

export function floorAfter(floor: FloorId, move: EscapeMove): FloorId {
  if (move === "up") return floor === "B1" ? "1F" : "2F";
  if (move === "down") return floor === "2F" ? "1F" : "B1";
  return floor;
}

/* ── state ─────────────────────────────────────────────────────────── */

function freshRunner(): Runner {
  return { floor: "1F", sign: 0, best: 0, steps: 0, study: true, seen: ["1F"], escaped: null, last: null, misses: 0 };
}

export function startEscape(playerCount: number, seed: number, options: Partial<GameOptions>): CorridorState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(playerCount)));
  const opts = { ...sanitizeOptions(options), mode: "escape" as const };
  const floors = buildFloors(seed);
  const escape: EscapeData = { floors, runners: Array.from({ length: n }, freshRunner), out: 0 };
  return {
    seed,
    playerCount: n,
    options: opts,
    layout: floors["1F"].layout,
    script: [null],
    round: 0,
    phase: "run",
    step: 0,
    ready: Array(n).fill(false),
    answers: Array(n).fill(null),
    scores: Array(n).fill(0),
    streaks: Array(n).fill(0),
    results: [],
    statTally: {},
    escape,
  };
}

/** Score shown on the board: 100 per sign of your best run, plus a finish bonus by order. */
function scoreOf(r: Runner): number {
  return r.best * 100 + (r.escaped !== null ? 300 + Math.max(0, 4 - r.escaped) * 100 : 0);
}

function endRun(s: CorridorState): CorridorState {
  let t = s.statTally;
  s.escape?.runners.forEach((r, seat) => {
    if (r.escaped !== null) t = tallyAdd(t, seat, "escapes");
    if (r.escaped !== null && r.misses === 0) t = tallyAdd(t, seat, "perfectGames");
  });
  return { ...s, phase: "ended", step: s.step + 1, statTally: t };
}

export function applyEscape(s: CorridorState, a: MatchAction): CorridorState {
  const e = s.escape;
  if (!e || s.phase !== "run" || a.step !== s.step) return s;
  if (a.type === "advance") return endRun(s); // time's up
  if (a.type !== "move") return s;
  const r = e.runners[a.seat];
  if (!r || r.escaped !== null || a.at !== r.steps || !movesFor(r).includes(a.move)) return s;
  const anomaly = r.study ? null : anomalyAt(s, r.floor, r.steps);
  const walkOn = a.move !== "back";
  const right = r.study || (anomaly ? !walkOn : walkOn);
  let sign = r.sign;
  let to = floorAfter(r.floor, a.move);
  let thrown = false;
  let reset = false;
  if (!r.study) {
    if (right) sign += FLOOR_INFO[r.floor].gain;
    else if (r.floor === "2F") sign = Math.max(0, sign - 2);
    else {
      sign = 0;
      reset = true;
      if (r.floor === "B1") {
        to = "1F";
        thrown = true;
      }
    }
  }
  sign = Math.min(EXIT_SIGN, sign);
  const firstVisit = !r.seen.includes(to);
  const escaped = sign >= EXIT_SIGN ? e.out + 1 : null;
  const next: Runner = {
    floor: to,
    sign,
    best: Math.max(r.best, sign),
    steps: r.steps + 1,
    study: reset || firstVisit,
    seen: firstVisit ? [...r.seen, to] : r.seen,
    escaped,
    misses: r.misses + (right ? 0 : 1),
    last: { n: r.steps, move: a.move, from: r.floor, to, anomaly, study: r.study, right, signBefore: r.sign, signAfter: sign, thrown },
  };
  let t = s.statTally;
  if (!r.study) {
    t = tallyAdd(t, a.seat, "rounds");
    if (right) {
      t = tallyAdd(t, a.seat, "correct");
      t = tallyAdd(t, a.seat, anomaly ? "found" : "cleared");
    } else t = tallyAdd(t, a.seat, anomaly ? "missed" : "falseAlarms");
    t = tallyMax(t, a.seat, "maxStreak", next.best);
    if (r.floor === "B1" && right) t = tallyAdd(t, a.seat, "basement");
  }
  const runners = e.runners.map((x, i) => (i === a.seat ? next : x));
  const scores = runners.map(scoreOf);
  const out: CorridorState = { ...s, escape: { ...e, runners, out: escaped !== null ? e.out + 1 : e.out }, scores, streaks: runners.map((x) => x.sign), statTally: t };
  return runners.every((x) => x.escaped !== null) ? endRun(out) : out;
}

export function escapeRankings(s: CorridorState): { seat: Seat; rank: number; score: number }[] {
  const runners = s.escape?.runners ?? [];
  const key = (r: Runner) => [r.escaped !== null ? 100 - r.escaped : 0, r.best, r.sign, -r.misses];
  const cmp = (a: Runner, b: Runner) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return kb[i] - ka[i];
    return 0;
  };
  const rows = runners.map((r, seat) => ({ seat, r }));
  rows.sort((a, b) => cmp(a.r, b.r) || a.seat - b.seat);
  return rows.map(({ seat, r }) => ({ seat, score: s.scores[seat] ?? 0, rank: 1 + rows.filter((o) => cmp(o.r, r) < 0).length }));
}

/* ── one entry point for both modes (the room container uses these) ─── */

export function startMatch(playerCount: number, seed: number, options: Partial<GameOptions>): CorridorState {
  return sanitizeOptions(options).mode === "escape" ? startEscape(playerCount, seed, options) : startGame(playerCount, seed, options);
}

export function applyMatch(s: CorridorState, a: MatchAction): CorridorState {
  if (s.escape) return applyEscape(s, a);
  return a.type === "move" ? s : applyAction(s, a);
}

export function matchRankings(s: CorridorState) {
  return s.escape ? escapeRankings(s) : computeRankings(s);
}

/** How long the current phase lasts before the driving client sends `advance` (탈출 모드: the whole run). */
export function matchPhaseMs(s: CorridorState): number {
  if (s.escape) return s.phase === "run" ? (s.options.minutes ?? 8) * 60_000 : 0;
  return phaseMs(s);
}
