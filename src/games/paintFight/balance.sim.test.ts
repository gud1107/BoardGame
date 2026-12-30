import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { botThink } from "./bot";
import { WEAPONS, type Weapon } from "./data";
import { createHost, createMatch, step } from "./sim";

/**
 * Self-play balance check (rulebook §10). Skipped unless PAINT_SIM is set:
 *   PAINT_SIM=60 PAINT_OUT=paint.txt npx vitest run src/games/paintFight/balance.sim.test.ts
 */
const N = Number(process.env.PAINT_SIM ?? 0);
const lines: string[] = [];
const log = (s: string) => {
  lines.push(s);
  writeFileSync(process.env.PAINT_OUT ?? "paint-sim.txt", lines.join("\n"));
};

function playRound(levels: number[], seed: number, weapons?: Weapon[], specials = true) {
  const rt = createHost(createMatch(seed, levels.map((level, i) => ({ bot: true, level, weapon: weapons?.[i] })), { rounds: 1, specials }), botThink);
  const s = rt.state;
  let flips = 0;
  let lead = -1;
  let at20 = -1;
  while (s.phase !== "gameOver" && s.phase !== "roundEnd") {
    step(rt);
    if (s.phase !== "fight") continue;
    const now = s.cover[0] > s.cover[1] ? 0 : 1;
    if (lead >= 0 && now !== lead) flips++;
    lead = now;
    if (at20 < 0 && s.phaseEnd - s.t < 20_000) at20 = now;
  }
  return { s, h: s.history[0], flips, comeback: at20 !== s.history[0].winner };
}

describe.skipIf(!N)("paint fight balance", { timeout: 3_000_000 }, () => {
  it.each([[2, 5], [4, 5], [6, 5], [8, 5], [4, 1], [4, 9]])("mirror %i players Lv.%i", (n, lv) => {
    const wins = [0, 0, 0];
    let pct = 0;
    let gap = 0;
    let kos = 0;
    let flips = 0;
    let back = 0;
    let rains = 0;
    for (let i = 0; i < N; i++) {
      const r = playRound(Array(n).fill(lv), 1000 + i * 7);
      wins[r.h.winner < 0 ? 2 : r.h.winner]++;
      pct += r.h.pct[0] + r.h.pct[1];
      gap += Math.abs(r.h.pct[0] - r.h.pct[1]);
      flips += r.flips;
      back += r.comeback ? 1 : 0;
      for (const p of r.s.players) {
        kos += p.stats.kos;
        rains += p.stats.rains;
      }
    }
    log(`${n}p Lv${lv}: wins ${wins.join("/")} · painted ${(pct / N).toFixed(0)}% · gap ${(gap / N).toFixed(1)}%p · lead changes ${(flips / N).toFixed(1)} · turned in last 20s ${((back / N) * 100).toFixed(0)}% · per player KO ${(kos / N / n).toFixed(1)} rain ${(rains / N / n).toFixed(1)}`);
    expect(wins[0] + wins[1] + wins[2]).toBe(N);
  });

  it("uneven teams", () => {
    for (const n of [3, 5, 7]) {
      let big = 0;
      for (let i = 0; i < N; i++) if (playRound(Array(n).fill(5), 3000 + i * 11).h.winner === 0) big++;
      log(`${Math.ceil(n / 2)}v${Math.floor(n / 2)} Lv5: bigger team wins ${((big / N) * 100).toFixed(0)}%`);
    }
  });

  it("weapons: every pairing 1:1 and mono teams 2:2", () => {
    for (const n of [2, 4]) {
      const score: Record<Weapon, number> = { gun: 0, roller: 0, bucket: 0 };
      const cells: Record<Weapon, number> = { gun: 0, roller: 0, bucket: 0 };
      const kos: Record<Weapon, number> = { gun: 0, roller: 0, bucket: 0 };
      for (let i = 0; i < N; i++)
        for (const [a, b] of [["gun", "roller"], ["roller", "bucket"], ["bucket", "gun"]] as [Weapon, Weapon][]) {
          const flip = i % 2 === 1;
          const pair = flip ? [b, a] : [a, b];
          const r = playRound(Array(n).fill(6), 5000 + i * 13, Array.from({ length: n }, (_, k) => pair[k % 2]));
          if (r.h.winner >= 0) score[pair[r.h.winner]]++;
          for (const p of r.s.players) {
            cells[p.weapon] += p.stats.cells;
            kos[p.weapon] += p.stats.kos;
          }
        }
      log(`${n}p weapons (of ${N * 2} each): ${WEAPONS.map((w) => `${w} ${((score[w] / N / 2) * 100).toFixed(0)}% cells ${(cells[w] / N / n).toFixed(0)} KO ${(kos[w] / N / n).toFixed(1)}`).join(" · ")}`);
    }
  });

  it("levels", () => {
    for (const [hi, lo] of [[3, 1], [5, 3], [7, 5], [10, 7]]) {
      let w = 0;
      for (let i = 0; i < N; i++) {
        const strong = i % 2;
        if (playRound([0, 1, 2, 3].map((k) => (k % 2 === strong ? hi : lo)), 7000 + i * 17).h.winner === strong) w++;
      }
      log(`2v2 Lv${hi} vs Lv${lo}: ${((w / N) * 100).toFixed(0)}%`);
    }
  });
});
