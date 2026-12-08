import { describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { seededRng } from "@/lib/rng";
import { HARD_CAP_MIN, type Mode, type TimeLimit } from "./data";
import { applyAction, bellReason, canFlipNow, createGame, tick, tops, type BellState } from "./engine";
import { createBotMemory, nearMiss, runBots } from "./bots";

/**
 * 셀프플레이 측정 (룰북 §10 표). `BELL_SIM_OUT=<파일>`이면 표를 파일로 남긴다 (vitest가 console.log를 삼켜서).
 * "사람" 가정: 5를 알아차리는 중앙값 0.8초 (로그정규 σ 0.35), 아깝게 4·6일 때 5% 헛손질, 뒤집기 0.7초, 핑 60ms.
 */

const T0 = 1_000_000;

function gauss(rng: () => number) {
  return Math.sqrt(-2 * Math.log(Math.max(1e-9, rng()))) * Math.cos(2 * Math.PI * rng());
}

interface Result {
  s: BellState;
  ms: number;
  rings: number;
}

function play(mode: Mode, n: number, timeLimit: TimeLimit, bots: Map<number, number>, seed: number, human?: { seat: number; median: number }): Result {
  const rng = seededRng(seed);
  const hr = seededRng(seed * 7 + 3);
  let s = createGame({ playerCount: n, mode, timeLimit, seed, now: T0, rng: seededRng(seed + 1000) });
  const mem = createBotMemory();
  let now = T0;
  let plan: { seq: number; at: number; flipAt: number } | null = null;
  const LAG = 60;
  while (s.phase !== "finished" && now < T0 + (HARD_CAP_MIN + 1) * 60_000) {
    now += 20;
    s = tick(s, now);
    for (const a of runBots(s, now, bots, mem, rng)) s = applyAction(s, a, now);
    if (human && s.phase === "play") {
      const seat = human.seat;
      if (!plan || plan.seq !== s.seq) {
        const t = tops(s);
        const react = Math.max(320, human.median * Math.exp(gauss(hr) * 0.35));
        const ring = bellReason(t) ? s.changedAt + LAG + react : nearMiss(t) && hr() < 0.05 ? s.changedAt + LAG + react * 0.9 : Infinity;
        plan = { seq: s.seq, at: ring, flipAt: s.changedAt + 700 };
      }
      if (now >= plan.at) {
        plan.at = Infinity;
        s = applyAction(s, { type: "ring", seat, seq: s.seq, rt: now - LAG - s.changedAt }, now);
      } else if (plan.at === Infinity && now >= plan.flipAt && canFlipNow(s, seat, now)) {
        plan.flipAt = Infinity;
        s = applyAction(s, { type: "flip", seat }, now);
      }
    }
  }
  return { s, ms: now - T0, rings: s.stats.reduce((a, x) => a + x.rings, 0) };
}

function botsAt(n: number, level: number, skip?: number) {
  return new Map(Array.from({ length: n }, (_, i) => [i, level] as [number, number]).filter(([i]) => i !== skip));
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const sec = (ms: number) => `${Math.round(ms / 1000)}초`;

describe("fruit-bell balance", () => {
  it("measures game length, ring rate and human vs bot levels", () => {
    const rows: string[] = [];
    const N = 24;
    for (const [mode, n] of [
      ["classic", 2],
      ["classic", 4],
      ["classic", 6],
      ["monkey", 4],
    ] as [Mode, number][]) {
      let len = 0;
      let rings = 0;
      let lastOne = 0;
      for (let seed = 1; seed <= N; seed++) {
        const r = play(mode, n, 0, botsAt(n, 5), seed);
        len += r.ms;
        rings += r.rings;
        if (r.s.endReason === "last-one") lastOne++;
      }
      rows.push(`| ${mode} ${n}인 Lv5 끝까지 | 판 길이 ${sec(len / N)} · 종 ${Math.round(rings / N)}번 · 한 명 남음 ${pct(lastOne / N)} |`);
    }
    for (const lv of [3, 5, 7, 9, 10]) {
      let win = 0;
      for (let seed = 1; seed <= N; seed++) {
        const r = play("classic", 2, 3, botsAt(2, lv, 0), seed, { seat: 0, median: 800 });
        if (r.s.ranking![0] === 0) win++;
      }
      rows.push(`| 사람 vs Lv${lv} (1:1, 3분) | ${pct(win / N)} |`);
    }
    {
      let first = 0;
      for (let seed = 1; seed <= N; seed++) {
        const r = play("classic", 4, 5, botsAt(4, 5, 0), seed, { seat: 0, median: 800 });
        if (r.s.ranking![0] === 0) first++;
      }
      rows.push(`| 4인 (사람 + Lv5×3, 5분) 사람 1등 | ${pct(first / N)} |`);
    }
    {
      let w = 0;
      for (let seed = 1; seed <= N; seed++) {
        const r = play("classic", 2, 3, new Map([[0, 6], [1, 5]]), seed);
        if (r.s.ranking![0] === 0) w++;
      }
      rows.push(`| Lv6 vs Lv5 (1:1, 3분) | ${pct(w / N)} |`);
    }
    if (process.env.BELL_SIM_OUT) writeFileSync(process.env.BELL_SIM_OUT, rows.join("\n") + "\n");
    expect(rows.length).toBeGreaterThan(5);
  });
});
