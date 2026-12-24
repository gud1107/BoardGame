import { describe, expect, it } from "vitest";
import { botThink } from "./bot";
import { starTargets, type Level } from "./data";
import { createHost, createMatch, step, type MatchState } from "./sim";

/**
 * 셀프플레이 밸런스 (룰북 §13). 봇만으로 영업 한 판을 끝까지 돌려 매출·별·화난 손님을 본다.
 * `PP_SIM_REPORT=1`이면 인원 × 레벨 표를 출력한다.
 */

export function runBots(n: number, lv: number, seed: number, opts: { seconds?: 120 | 180 | 240; level?: Level; incidents?: boolean; roles?: boolean } = {}): MatchState {
  const seats = Array.from({ length: n }, () => ({ bot: true, level: lv }));
  const rt = createHost(createMatch(seed, seats, { seconds: opts.seconds ?? 180, level: opts.level ?? "normal", incidents: opts.incidents ?? true, roles: opts.roles ?? true }), botThink);
  let guard = 0;
  while (rt.state.phase !== "gameOver" && guard++ < 60 * 400) step(rt);
  return rt.state;
}

describe("pocha-panic self-play balance", () => {
  it("a Lv.5 crew finishes a shift and earns at least one star", { timeout: 120_000 }, () => {
    const st = runBots(3, 5, 7);
    expect(st.phase).toBe("gameOver");
    expect(st.served).toBeGreaterThan(5);
    expect(st.stars).toBeGreaterThanOrEqual(1);
  });

  it("higher levels earn more than Lv.1", { timeout: 120_000 }, () => {
    let lo = 0;
    let hi = 0;
    for (const seed of [1, 2, 3]) {
      lo += runBots(3, 1, seed).score;
      hi += runBots(3, 9, seed).score;
    }
    expect(hi).toBeGreaterThan(lo);
  });

  it.runIf(process.env.PP_SIM_REPORT === "1")("report table", { timeout: 600_000 }, () => {
    const rows: string[] = [];
    for (const n of [1, 2, 3, 4, 5, 6]) {
      for (const lv of [1, 3, 5, 7, 10]) {
        let score = 0;
        let served = 0;
        let angry = 0;
        let fires = 0;
        let guests = 0;
        let stars = 0;
        const R = 4;
        for (let r = 0; r < R; r++) {
          const st = runBots(n, lv, 100 + r * 17 + n);
          score += st.score;
          served += st.served;
          angry += st.angry;
          fires += st.fires;
          guests += st.guests;
          stars += st.stars;
        }
        const t = starTargets(n, 180, "normal");
        rows.push(`${n}p Lv${lv}: score ${(score / R).toFixed(0)} (★ ${t.join("/")}) served ${(served / R).toFixed(1)} guests ${(guests / R).toFixed(1)} angry ${(angry / R).toFixed(1)} fires ${(fires / R).toFixed(1)} stars ${(stars / R).toFixed(2)} perMin ${(score / R / 3).toFixed(0)}`);
      }
    }
    process.stdout.write("\n" + rows.join("\n") + "\n");
  });
});
