import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { botThink } from "./bot";
import { AUG_INFO, CHASER_AUGS, PLACES, RUNNER_AUGS, type Aug } from "./data";
import { castVote, createHost, createMatch, step } from "./sim";

/**
 * Self-play balance check (rulebook §9). Skipped unless DING_SIM is set:
 *   DING_SIM=60 DING_OUT=ding.txt npx vitest run src/games/dingDongDash/balance.sim.test.ts
 */
const N = Number(process.env.DING_SIM ?? 0);
const lines: string[] = [];
const log = (s: string) => {
  lines.push(s);
  writeFileSync(process.env.DING_OUT ?? "ding-sim.txt", lines.join("\n"));
};

interface Row {
  n: number;
  place: number;
  runs: { aug: Aug[]; out: boolean; nerve: number; d: number }[];
  chaser: Aug[];
  chaserPts: number;
  runPts: number;
  chaseMs: number;
}

function play(levels: number[], seed: number, force?: number) {
  const rt = createHost(createMatch(seed, levels.map((level) => ({ bot: true, level }))), botThink);
  const s = rt.state;
  const rows: Row[] = [];
  let t0 = 0;
  let nerve: number[] = [];
  let dist: number[] = [];
  let last = "";
  while (s.phase !== "gameOver") {
    if (force !== undefined && s.phase === "pick") {
      s.lastPlace = -1;
      for (const p of s.players) if (p.vote < 0) castVote(s, p, force);
    }
    step(rt);
    if (s.phase === last) continue;
    if (s.phase === "chase") {
      t0 = s.t;
      nerve = s.players.map((p) => p.nerve);
      dist = s.players.map((p) => Math.hypot(p.x, p.z + 4));
    }
    if (s.phase === "result") {
      const rs = s.players.filter((p) => p.seat !== s.chaser);
      rows.push({
        n: levels.length,
        place: s.place,
        runs: rs.map((p) => ({ aug: p.aug, out: p.status === "caught", nerve: nerve[p.seat], d: dist[p.seat] })),
        chaser: s.players[s.chaser].aug,
        chaserPts: s.players[s.chaser].gain,
        runPts: rs.reduce((n, p) => n + p.gain, 0) / rs.length,
        chaseMs: s.t - t0,
      });
    }
    last = s.phase;
  }
  return { s, rows, ms: s.t };
}
const avg = (a: number[]) => a.reduce((n, x) => n + x, 0) / Math.max(1, a.length);
const caught = (rows: Row[]) => avg(rows.flatMap((r) => r.runs.map((x) => (x.out ? 100 : 0))));

describe.skipIf(!N)("ding dong dash balance", { timeout: 3_000_000 }, () => {
  it.each([[2, 5], [3, 5], [4, 5], [5, 5], [6, 5], [4, 1], [4, 9], [2, 9]])("mirror %i players Lv.%i", (n, lv) => {
    const all = Array.from({ length: N }, (_, i) => play(Array(n).fill(lv), 1000 + i * 7));
    const rows = all.flatMap((a) => a.rows);
    log(
      `${n}p Lv${lv}: caught ${caught(rows).toFixed(0)}% · chaser ${avg(rows.map((r) => r.chaserPts)).toFixed(0)} pts · runner ${avg(rows.map((r) => r.runPts)).toFixed(0)} pts · nerve ${avg(rows.flatMap((r) => r.runs.map((x) => x.nerve))).toFixed(0)} · chase ${(avg(rows.map((r) => r.chaseMs)) / 1000).toFixed(1)}s · match ${(avg(all.map((a) => a.ms)) / 60000).toFixed(1)}min · seat wins ${Array.from({ length: n }, (_, k) => all.filter((a) => a.s.ranks![k] === 1).length).join("/")}`,
    );
    expect(rows.length).toBeGreaterThan(0);
  });

  it("places", () => {
    for (const q of PLACES)
      for (const n of [2, 4]) {
        const rows = Array.from({ length: N }, (_, i) => play(Array(n).fill(5), 5000 + i * 11, q.id)).flatMap((a) => a.rows);
        log(`${q.name} ${n}p: caught ${caught(rows).toFixed(0)}% · chaser ${avg(rows.map((r) => r.chaserPts)).toFixed(0)} · runner ${avg(rows.map((r) => r.runPts)).toFixed(0)}`);
      }
  });

  it("augments", () => {
    for (const n of [2, 4]) {
      const rows = Array.from({ length: N * 5 }, (_, i) => play(Array(n).fill(6), 9000 + i * 13)).flatMap((a) => a.rows);
      log(`${n}p base caught ${caught(rows).toFixed(0)}%`);
      for (const [lo, hi] of [[0, 2.5], [2.5, 4.5], [4.5, 7], [7, 12]]) {
        const x = rows.flatMap((r) => r.runs).filter((q) => q.d >= lo && q.d < hi);
        const keep = avg(x.map((q) => (q.out ? 0 : q.nerve + 20)));
        log(`  door distance ${lo}-${hi}m: caught ${avg(x.map((q) => (q.out ? 100 : 0))).toFixed(0)}% · nerve ${avg(x.map((q) => q.nerve)).toFixed(0)} · banked ${keep.toFixed(0)} (${x.length})`);
      }
      for (const a of RUNNER_AUGS) {
        const x = rows.flatMap((r) => r.runs).filter((q) => q.aug.includes(a));
        log(`  runner ${AUG_INFO[a].name}: caught ${avg(x.map((q) => (q.out ? 100 : 0))).toFixed(0)}% (${x.length})`);
      }
      for (const a of CHASER_AUGS) {
        const x = rows.filter((q) => q.chaser.includes(a));
        log(`  chaser ${AUG_INFO[a].name}: caught ${caught(x).toFixed(0)}% (${x.length})`);
      }
    }
  });

  it("levels matter", () => {
    const wins = [0, 0];
    for (let i = 0; i < N * 2; i++) {
      const hi = i % 2;
      const { s } = play([0, 1, 0, 1].map((k) => (k === hi ? 9 : 2)), 700 + i * 3);
      s.ranks!.forEach((r, k) => r === 1 && wins[k % 2 === hi ? 0 : 1]++);
    }
    log(`Lv9 vs Lv2 wins ${wins.join(" / ")}`);
  });
});
