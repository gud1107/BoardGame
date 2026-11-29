import { clampBotLevel, type BotLevel } from "@/games/shared/bot/botDifficulty";
import { stageOf, type Move, type Seat, type ShotState } from "./engine";
import { playStage } from "./shooter";

/**
 * 트릭샷 쇼 bots (rulebook §7). A bot really plays the round's seeded stage
 * with the scripted shooter (shooter.ts): reaction delay, aim wobble, touch
 * lag on moving targets, timing error and the odd panic shot at a civilian
 * or a bomb all shrink as the level goes up. Lv.10 ≈ a sharp human, not an
 * aimbot (skill 0.64 of the oracle's 1).
 */

export function botSkill(level: BotLevel): number {
  return 0.02 + ((clampBotLevel(level) - 1) / 9) * 0.62;
}

export function chooseBotMove(s: ShotState, _seat: Seat, level: BotLevel, rng: () => number = Math.random): Move {
  return playStage(stageOf(s), { skill: botSkill(level), rng });
}

/** How long a bot "plays" before its result locks in (ms) — a stage takes 6–14 s. */
export function botThinkMs(level: BotLevel, makeMs: number, rng: () => number = Math.random): number {
  const skill = (clampBotLevel(level) - 1) / 9;
  return Math.min(makeMs - 3000, 6500 + rng() * 6500 - skill * 1500);
}
