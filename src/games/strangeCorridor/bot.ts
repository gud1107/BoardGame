import { clampBotLevel, type BotLevel } from "@/games/shared/bot/botDifficulty";
import { correctPick, currentAnomaly, LOOK_MS, shownProps, type CorridorState, type EngineAction, type EscapeMove, type Seat } from "./engine";
import { EXIT_SIGN, movesFor, runnerAnomaly, type EscapeAction } from "./escape";

/**
 * 이상한 복도 AI (rulebook §8). A bot "notices" the anomaly with a chance
 * that rises with its level (and drops for subtle kinds), and answers after a
 * human-like delay that shrinks with the level. When it doesn't notice, it
 * either says 이상 없음 (it walked past) or, on a normal round, sometimes
 * imagines something (a false alarm on a random prop).
 */

export function botParams(level: BotLevel) {
  const l = clampBotLevel(level);
  return {
    /** chance to see an obvious anomaly */
    eye: 0.38 + l * 0.058,
    /** chance to keep calm on a normal round */
    calm: 0.62 + l * 0.035,
    /** answer delay range (ms) */
    delay: [Math.max(2500, 12500 - l * 950), Math.max(5000, 17000 - l * 1000)] as [number, number],
  };
}

export function botDelayMs(level: BotLevel, rng: () => number = Math.random): number {
  const [lo, hi] = botParams(level).delay;
  return Math.min(LOOK_MS - 500, lo + rng() * (hi - lo));
}

export function chooseBotAnswer(s: CorridorState, seat: Seat, level: BotLevel, ms: number, rng: () => number = Math.random): EngineAction {
  const p = botParams(level);
  const anomaly = currentAnomaly(s);
  const base = { type: "answer" as const, seat, step: s.step, ms };
  const props = shownProps(s.layout, anomaly).filter((x) => !x.hidden);
  const randomProp = () => props[Math.floor(rng() * props.length)].id;
  if (!anomaly) return { ...base, pick: rng() < p.calm ? "none" : randomProp() };
  const subtle = anomaly.kind === "shift" || anomaly.kind === "tilt" ? 0.75 : 1;
  if (rng() < p.eye * subtle) return { ...base, pick: correctPick(anomaly) };
  // didn't spot it: mostly walk on, sometimes blame the wrong thing
  return { ...base, pick: rng() < 0.7 ? "none" : randomProp() };
}

/* ── 🏃 탈출 모드 ─────────────────────────────────────────────────── */

/** How long a bot spends walking one corridor before it decides (ms). A study corridor is a quicker look. */
export function botWalkMs(level: BotLevel, study: boolean, rng: () => number = Math.random): number {
  const l = clampBotLevel(level);
  const lo = Math.max(5200, 11000 - l * 450);
  const hi = Math.max(8500, 17000 - l * 650);
  return (lo + rng() * (hi - lo)) * (study ? 0.6 : 1);
}

/**
 * A bot's move: it notices an anomaly with its level's eye (worse for subtle kinds and in
 * the dark basement) and turns back; otherwise it walks on. Where it walks on to is a
 * race decision: smart bots go down to the basement when behind the leader and up to
 * the safe 2nd floor when leading; weak bots mostly just go straight.
 */
export function chooseBotMove(s: CorridorState, seat: Seat, level: BotLevel, rng: () => number = Math.random): EscapeAction | null {
  const r = s.escape?.runners[seat];
  if (!r || r.escaped !== null || s.phase !== "run") return null;
  const l = clampBotLevel(level);
  // its own table: eight right calls in a row needs steadier eyes than one classic round
  const p = { eye: 0.62 + l * 0.034, calm: 0.78 + l * 0.02 };
  const base = { type: "move" as const, seat, step: s.step, at: r.steps };
  if (!r.study) {
    const a = runnerAnomaly(s, seat);
    const subtle = a && (a.kind === "shift" || a.kind === "tilt") ? 0.75 : 1;
    const dark = r.floor === "B1" ? 0.88 : 1;
    const sawIt = a ? rng() < Math.min(0.97, p.eye * subtle * dark) : rng() > p.calm;
    if (sawIt) return { ...base, move: "back" };
  }
  const moves = movesFor(r).filter((m) => m !== "back");
  const lead = Math.max(...(s.escape?.runners.map((x) => (x.escaped !== null ? EXIT_SIGN : x.sign)) ?? [0]));
  let want: EscapeMove = "forward";
  if (rng() < 0.15 + l * 0.06) {
    // a deliberate floor choice
    if (lead - r.sign >= 3) want = r.floor === "2F" ? "down" : r.floor === "1F" ? "down" : "forward";
    else if (r.sign >= 5) want = r.floor === "B1" ? "up" : r.floor === "1F" ? "up" : "forward";
  } else if (rng() < 0.2) want = moves[Math.floor(rng() * moves.length)];
  return { ...base, move: moves.includes(want) ? want : "forward" };
}
