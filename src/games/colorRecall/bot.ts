import { seededRng } from "@/lib/rng";
import { clampBotLevel, type BotLevel } from "@/games/shared/bot/botDifficulty";
import { clampHsb, hsbToLab, type Hsb } from "./color";
import { MAX_DROPS, mixToHsb, nearestRecipe, PAINT_COUNT } from "./paint";
import { targetOf, type ColorState, type Move, type Seat } from "./engine";

/**
 * 그 색 그대로 bots (rulebook §7). A bot "sees" the target like a person
 * does — with an error that shrinks as the level goes up — then nudges its
 * sliders to what it saw. It never looks at anyone's guess (they're hashes).
 *
 * - Error is Gaussian per channel; hue error shrinks for greyish targets,
 *   where hue hardly shows (a person can't tell either).
 * - 🧠 memory adds 35 % error, 🏷️ name adds 60 % plus a per-bot "what I think
 *   라벤더 looks like" offset, 👀 match removes 35 %.
 * - Each bot has a stable personal bias (seeded by game + seat): some always
 *   go a bit brighter, some a bit more saturated — so a table of bots
 *   doesn't produce five identical answers.
 */

/** Per-level spread at Lv.1 → Lv.10 (degrees / slider points). */
const SPREAD = { h: [34, 11], s: [22, 8], b: [18, 6.5] } as const;

function gauss(rng: () => number): number {
  const u = Math.max(1e-9, rng());
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function botBias(s: ColorState, seat: Seat): Hsb {
  const rng = seededRng((s.seed ^ Math.imul(seat + 11, 0x2545f491)) | 0);
  return { h: (rng() - 0.5) * 10, s: (rng() - 0.5) * 12, b: (rng() - 0.5) * 10 };
}

export function botSpread(level: BotLevel, mode: ColorState["options"]["mode"]): Hsb {
  const t = (clampBotLevel(level) - 1) / 9;
  const mult = mode === "memory" ? 1.35 : mode === "name" ? 1.6 : 0.65;
  return { h: lerp(SPREAD.h[0], SPREAD.h[1], t) * mult, s: lerp(SPREAD.s[0], SPREAD.s[1], t) * mult, b: lerp(SPREAD.b[0], SPREAD.b[1], t) * mult };
}

export function chooseBotMove(s: ColorState, seat: Seat, level: BotLevel, rng: () => number = Math.random): Move {
  const seen = perceive(s, seat, level, rng);
  if (s.options.tool !== "paint") return seen;
  // 🎨 paint: mix the recipe that looks most like what I saw, then (lower
  // levels) slip a drop — a person doesn't know every recipe by heart.
  const mix = nearestRecipe(hsbToLab(seen));
  const skill = (clampBotLevel(level) - 1) / 9;
  const slips = rng() < 0.85 - 0.75 * skill ? (rng() < 0.4 * (1 - skill) ? 2 : 1) : 0;
  for (let i = 0; i < slips; i++) {
    const p = Math.floor(rng() * PAINT_COUNT);
    const total = mix.reduce((a, b) => a + b, 0);
    if (mix[p] > 0 && (rng() < 0.5 || mix[p] >= MAX_DROPS) && total > 1) mix[p] -= 1;
    else if (mix[p] < MAX_DROPS) mix[p] += 1;
  }
  return { ...mixToHsb(mix)!, mix };
}

/** The colour a bot thinks it saw (sliders: also what it builds). */
function perceive(s: ColorState, seat: Seat, level: BotLevel, rng: () => number): Move {
  const t = targetOf(s).color;
  const sp = botSpread(level, s.options.mode);
  const bias = botBias(s, seat);
  const skill = (clampBotLevel(level) - 1) / 9;
  // personal taste matters more for low levels and for 🏷️ names
  const biasMult = (s.options.mode === "name" ? 2.2 : 1) * (1.2 - skill * 0.8);
  const chroma = (t.s / 100) * Math.min(1, t.b / 60);
  const hueSpread = sp.h * (0.35 + 0.65 * chroma);
  return clampHsb({
    h: t.h + gauss(rng) * hueSpread + bias.h * biasMult,
    s: t.s + gauss(rng) * sp.s + bias.s * biasMult,
    b: t.b + gauss(rng) * sp.b + bias.b * biasMult,
  });
}

/** How long a bot fiddles before locking in (ms): lower levels hurry or dawdle more. */
export function botThinkMs(level: BotLevel, makeMs: number, rng: () => number = Math.random): number {
  const skill = (clampBotLevel(level) - 1) / 9;
  const base = makeMs * (0.25 + 0.35 * rng() + 0.15 * skill);
  return Math.min(makeMs - 1500, Math.max(2500, base));
}
