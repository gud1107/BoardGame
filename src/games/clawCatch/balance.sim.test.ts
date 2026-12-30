import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { seededRng } from "@/lib/rng";
import { applyAction, computeRankings, startGame, totalOf, type ClawState, type CoinChoice } from "./engine";
import { chooseBotAction, chooseGuess } from "./bot";
import { tallyOf } from "@/games/shared/statTally";

/**
 * Self-play balance check (rulebook §9). Skipped unless CLAW_SIM is set:
 *   CLAW_SIM=30 npx vitest run src/games/clawCatch/balance.sim.test.ts
 * Results go to CLAW_OUT (default claw-sim.txt) — vitest hides console output here.
 */
const N = Number(process.env.CLAW_SIM ?? 0);
const lines: string[] = [];
const log = (s: string) => {
  lines.push(s);
  writeFileSync(process.env.CLAW_OUT ?? "claw-sim.txt", lines.join("\n"));
};

function play(levels: number[], seed: number, coins: CoinChoice): { s: ClawState; first: number } {
  const rng = seededRng(seed * 31 + 7);
  let s = startGame(levels.length, seed, { coins });
  const first = s.activeSeat;
  for (let guard = 0; guard < 400 && s.phase !== "ended"; guard++) {
    if (s.phase === "aim") for (let g = 0; g < levels.length; g++) if (g !== s.activeSeat) s = applyAction(s, { type: "guess", seat: g, turn: s.turn, guess: chooseGuess(s, levels[g], rng) });
    s = applyAction(s, chooseBotAction(s, s.activeSeat, levels[s.activeSeat], rng)!);
  }
  return { s, first };
}
const pct = (a: number, b: number) => `${b ? ((a / b) * 100).toFixed(0) : 0}%`;

describe.skipIf(!N)("claw balance", { timeout: 3_000_000 }, () => {
  it.each([[1], [3], [5], [7], [10]])("Lv.%i mirror 3p — catch rate and scores", (lv) => {
    let tries = 0, wins = 0, near = 0, dbl = 0, perf = 0, stars = 0, tix = 0, top = 0;
    for (let i = 0; i < N; i++) {
      const { s } = play([lv, lv, lv], 100 + i, 4);
      for (let q = 0; q < 3; q++) {
        const t = tallyOf(s.statTally, q);
        tries += t.tries ?? 0;
        wins += t.wins ?? 0;
        near += t.nearMiss ?? 0;
        dbl += t.doubles ?? 0;
        perf += t.perfects ?? 0;
        stars += s.stars[q];
        tix += s.tickets[q];
      }
      top += computeRankings(s)[0].total;
    }
    log(`Lv${lv}: catch ${pct(wins, tries)}, near miss ${pct(near, tries)}, double ${pct(dbl, tries)}, perfect squeeze ${pct(perf, tries)}, stars/player ${(stars / N / 3).toFixed(1)}, tickets/player ${(tix / N / 3).toFixed(1)}, winner ${(top / N).toFixed(1)}`);
    expect(tries).toBe(N * 12);
  });

  it("Lv.10 vs weaker, 2p", () => {
    for (const weak of [1, 5, 8]) {
      let wins = 0;
      for (let i = 0; i < N; i++) {
        const strong = i % 2;
        const r = computeRankings(play(strong === 0 ? [10, weak] : [weak, 10], 3000 + i, 5).s);
        if (r[0].seat === strong && r[1].rank !== 1) wins++;
      }
      log(`Lv10 vs Lv${weak}: ${pct(wins, N)}`);
    }
  });

  it("first seat and last-round comeback, Lv.5", () => {
    for (const n of [2, 4, 6]) {
      let first = 0, came = 0, gold = 0;
      for (let i = 0; i < N; i++) {
        const { s, first: f } = play(Array.from({ length: n }, () => 5), 6000 + i, 3);
        const r = computeRankings(s);
        if (r[0].seat === f) first++;
        const w = r[0].seat;
        // the winner was not (alone) in front before their last coin
        const lastStars = s.caught[w].at(-1)?.stars ?? 0;
        if (totalOf(s, w) - lastStars <= (r[1]?.total ?? 0)) came++;
        if (s.caught.flat().some((c) => c.kind === "goldpig")) gold++;
      }
      log(`${n}p Lv5: first player wins ${pct(first, N)} (even ${pct(1, n)}), decided by the last catch ${pct(came, N)}, golden pig caught ${pct(gold, N)}`);
    }
  });

  it("solo totals (coins 4 → 8 tries)", () => {
    for (const lv of [1, 5, 10]) {
      const t = Array.from({ length: N }, (_, i) => totalOf(play([lv], 9000 + i, 4).s, 0)).sort((a, b) => a - b);
      log(`solo Lv${lv}: median ${t[N >> 1]}, best ${t[N - 1]}`);
    }
  });
});
