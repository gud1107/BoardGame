import { describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { seededRng } from "@/lib/rng";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { botSkill } from "./bot";
import { playStage } from "./shooter";
import { KINDS } from "./stages";

/**
 * Bot curve (rulebook §10). Every level really plays the seeded stages; the
 * table goes to SIM_OUT=<file> when set (the rulebook table came from it).
 */
describe("bot balance", () => {
  it("higher levels score more, Lv.10 is strong but not an aimbot", () => {
    const N = 24;
    const lines: string[] = ["level  " + KINDS.join("  ") + "  avg"];
    const avg: number[] = [];
    for (const level of [1, 3, 5, 7, 10] as BotLevel[]) {
      const per = KINDS.map((kind) => {
        let sum = 0;
        for (let i = 0; i < N; i++) sum += playStage({ kind, seed: 500 + i, lv: (i % 4) / 3 }, { skill: botSkill(level), rng: seededRng(level * 1000 + i) }).pts;
        return sum / N;
      });
      const a = per.reduce((x, y) => x + y, 0) / per.length;
      avg.push(a);
      lines.push(`Lv${level}`.padEnd(7) + per.map((p) => p.toFixed(0).padStart(6)).join("  ") + "  " + a.toFixed(1));
    }
    if (process.env.SIM_OUT) writeFileSync(process.env.SIM_OUT, lines.join("\n"));
    for (let i = 1; i < avg.length; i++) expect(avg[i]).toBeGreaterThan(avg[i - 1]);
    expect(avg[0]).toBeLessThan(55);
    expect(avg[avg.length - 1]).toBeGreaterThan(75);
    expect(avg[avg.length - 1]).toBeLessThan(93);
  }, 60_000);
});
