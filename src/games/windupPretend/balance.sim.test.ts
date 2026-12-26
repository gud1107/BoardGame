import { describe, expect, it } from "vitest";
import { botThink } from "./bot";
import type { GameOptions } from "./data";
import { TICK_MS, createHost, createMatch, hostStep } from "./sim";

/**
 * 봇끼리 끝까지. `WINDUP_SIM=1 WINDUP_OUT=파일 npx vitest run src/games/windupPretend/balance.sim.test.ts`로
 * 인원×레벨 표를 파일에 찍는다 (측정값은 룰북 "밸런스"에 적는다).
 */
export function playOut(seed: number, seats: number, liveLv: number, keeperLv: number, options?: Partial<GameOptions>) {
  const k = seed % seats;
  const rt = createHost(createMatch(seed, Array.from({ length: seats }, (_, i) => ({ bot: true, level: i === k ? keeperLv : liveLv })), { rounds: 1, ...options }, k), botThink);
  for (let i = 0; i < 40_000 && rt.state.phase !== "gameOver"; i++) hostStep(rt, TICK_MS);
  return rt.state;
}

const FULL = process.env.WINDUP_SIM === "1";

describe("windup pretend self-play", () => {
  it("every match ends and both sides get results", () => {
    let caught = 0;
    let out = 0;
    for (let i = 0; i < 6; i++) {
      const s = playOut(500 + i * 11, 3 + (i % 3), 6, 6);
      expect(s.phase).toBe("gameOver");
      caught += s.players.filter((p) => p.st === "caught").length;
      out += s.players.filter((p) => p.st === "out").length;
    }
    expect(caught).toBeGreaterThan(0);
    expect(out).toBeGreaterThan(0);
  }, 120_000);

  it.runIf(FULL)("prints the balance table", async () => {
    const rows: string[] = [];
    for (const seats of [2, 4, 6])
      for (const [ll, kl] of [[3, 3], [6, 6], [10, 10], [3, 10], [10, 3]]) {
        const N = 16;
        const a = { caught: 0, out: 0, last: 0, open: 0, candy: 0, wrong: 0, burst: 0, t: 0, kp: 0, lp: 0 };
        for (let i = 0; i < N; i++) {
          const s = playOut(9000 + i * 13 + seats, seats, ll, kl);
          for (const p of s.players) {
            if (p.seat === s.keeper.seat) {
              a.wrong += p.stats.wrong;
              a.kp += p.score;
              continue;
            }
            a[p.st === "caught" ? "caught" : p.st === "out" ? "out" : "last"]++;
            a.lp += p.score / (seats - 1);
            a.burst += p.stats.bursts;
          }
          a.open += s.doors ? 1 : 0;
          a.candy += s.candies / s.need;
          a.t += s.t / 1000;
        }
        const live = N * (seats - 1);
        const pc = (v: number, n: number) => `${Math.round((v / n) * 100)}%`.padStart(4);
        rows.push(`${seats}p live${ll} keeper${kl}  caught ${pc(a.caught, live)} out ${pc(a.out, live)} last ${pc(a.last, live)}  open ${pc(a.open, N)} candy ${(a.candy / N).toFixed(2)}  wrong ${(a.wrong / N).toFixed(1)} burst ${(a.burst / live).toFixed(2)}  ${Math.round(a.t / N)}s  pts keeper ${(a.kp / N).toFixed(1)} live ${(a.lp / N).toFixed(1)}`);
      }
    if (process.env.WINDUP_OUT) (await import("node:fs")).writeFileSync(process.env.WINDUP_OUT, rows.join("\n"));
  }, 900_000);
});
