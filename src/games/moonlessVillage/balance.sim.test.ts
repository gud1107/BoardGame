import { appendFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { playOut } from "./selfPlay";

/**
 * Balance sims (rulebook §10). Skipped unless MV_SIM=1 so the regular suite
 * stays fast: `MV_SIM=1 npx vitest run src/games/moonlessVillage/balance.sim.test.ts`.
 */
const RUN = process.env.MV_SIM === "1";
const GAMES = Number(process.env.MV_GAMES ?? 60);

describe.skipIf(!RUN)("moonless village balance", () => {
  for (const level of [3, 6, 9]) {
    it(`good win rate by player count (Lv.${level})`, () => {
      const rows: string[] = [];
      for (let n = 5; n <= 12; n++) {
        let good = 0;
        let days = 0;
        for (let g = 0; g < GAMES; g++) {
          const { state } = playOut(Array(n).fill(level), 1000 + g * 17 + n);
          if (state.winner === "good") good++;
          days += state.day;
        }
        rows.push(`${n}p good ${((good / GAMES) * 100).toFixed(0)}% days ${(days / GAMES).toFixed(1)}`);
      }
      if (process.env.MV_OUT) appendFileSync(process.env.MV_OUT, `Lv.${level}\n${rows.join("\n")}\n`);
      expect(rows.length).toBe(8);
    }, 600_000);
  }
});
