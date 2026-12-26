import { clampBotLevel, type BotLevel } from "@/games/shared/bot/botDifficulty";
import { buildPuzzle, matchOf, qAxis, qMul, qNorm, qRound, randomAxis } from "./geometry";
import { pendingSeats, stageDurationMs, TIERS, type EngineAction, type GameState, type Seat } from "./engine";

/**
 * 그림자 조각가 bot — a model of a person turning the sculpture, not a solver.
 *
 * Any program could find the angle in a blink, so the interesting part is only
 * how long it takes: the round's ⚡ target times a level factor, with a
 * lopsided spread (most rounds near it, now and then badly stuck). When that
 * runs past the time limit the bot hands in an unfinished pose, closer to the
 * answer the higher its level. Lv.5 is tuned to an ordinary person who finds
 * most shadows inside 90 s; Lv.10 to someone very good.
 */

/** solve time ÷ the round's ⚡ target */
const PACE = [3.4, 2.9, 2.5, 2.15, 1.85, 1.55, 1.3, 1.08, 0.9, 0.74];
const SPREAD = [0.5, 0.48, 0.46, 0.44, 0.42, 0.38, 0.34, 0.3, 0.26, 0.22];

export function botHasWork(s: GameState, seat: Seat): boolean {
  return pendingSeats(s).includes(seat);
}

export function chooseBotAction(s: GameState, seat: Seat, level: BotLevel = 5, rng: () => number = Math.random): EngineAction | null {
  if (!botHasWork(s, seat) || !s.spec) return null;
  const lv = clampBotLevel(level) - 1;
  const b = buildPuzzle(s.spec);
  const limit = stageDurationMs(s);
  // bell curve from two uniforms, on a log scale
  const bell = Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
  const ms = Math.max(3500, TIERS[s.tier].quick * 1000 * PACE[lv] * Math.exp(bell * SPREAD[lv]));
  if (ms < limit - 500) return { type: "SUBMIT", seat, stage: s.stage, quats: b.answer, ms: Math.round(ms) };
  const off = 50 - lv * 3.5 + rng() * 25;
  let quats = b.answer.map((q) => qRound(qNorm(qMul(qAxis(randomAxis(rng), off), q))));
  if (matchOf(b, quats) >= b.lock) quats = b.start; // looked right from the wrong side — stay unfinished
  return { type: "SUBMIT", seat, stage: s.stage, quats, ms: limit };
}

const wave = (n: number) => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * What a bot's gauge shows on the way: closing in, but wandering off after a
 * wrong lead once or twice — for the race panel only.
 */
export function botGauge(seat: Seat, stage: number, frac: number, end: number): number {
  const k = wave(seat * 7 + stage * 13);
  const t = Math.max(0, Math.min(1, frac));
  const lead = 0.25 + k * 0.3;
  const bump = Math.exp(-(((t - lead) / 0.09) ** 2)) * (0.35 + 0.3 * wave(seat + stage * 3));
  const base = 0.15 + 0.12 * wave(seat * 3 + Math.floor(t * 14) + stage) + 0.6 * t ** 3;
  return Math.min(Math.max(0.05, end * 0.96), base + bump);
}

/** Does this bot swing a lamp after solving, and whose? (cosmetic, same answer on every device) */
export function botShakeTarget(s: GameState, seat: Seat, unsolved: readonly Seat[]): Seat | null {
  if (wave(seat * 31 + s.stage * 17) < 0.5) return null;
  const rivals = unsolved.filter((x) => x !== seat);
  if (!rivals.length) return null;
  return [...rivals].sort((a, b) => s.points[b] - s.points[a] || a - b)[0];
}
