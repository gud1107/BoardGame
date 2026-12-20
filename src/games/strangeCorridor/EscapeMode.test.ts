import { describe, expect, it } from "vitest";
import { seededRng } from "@/lib/rng";
import { buildLayout, sanitizeOptions, startGame, type CorridorState, type EscapeMove, type FloorId } from "./engine";
import { anomalyAt, applyMatch, buildFloors, EXIT_SIGN, matchPhaseMs, matchRankings, movesFor, runnerAnomaly, runnerProps, startMatch } from "./escape";
import { chooseBotMove } from "./bot";
import { strangeCorridorStatDetails } from "./stats";

const OPTS = { rounds: 8 as const, difficulty: "normal" as const, scare: true, mode: "escape" as const, minutes: 8 as const };
const move = (s: CorridorState, seat: number, m: EscapeMove) => applyMatch(s, { type: "move", seat, step: s.step, at: s.escape!.runners[seat].steps, move: m });
/** The right call for a runner now: back on an anomaly, otherwise walk on (preferring `walk`). */
const rightMove = (s: CorridorState, seat: number, walk: EscapeMove = "forward"): EscapeMove => {
  const r = s.escape!.runners[seat];
  if (!r.study && runnerAnomaly(s, seat)) return "back";
  return movesFor(r).includes(walk) ? walk : "forward";
};

describe("탈출 모드 setup", () => {
  it("old options (no mode) stay classic; the new default is escape", () => {
    expect(sanitizeOptions({ rounds: 8, difficulty: "normal", scare: true }).mode).toBe("classic");
    expect(startMatch(2, 5, { rounds: 8, difficulty: "normal", scare: true }).escape).toBeUndefined();
    const s = startMatch(3, 5, OPTS);
    expect(s.phase).toBe("run");
    expect(s.escape!.runners).toHaveLength(3);
    expect(s.escape!.runners.every((r) => r.floor === "1F" && r.sign === 0 && r.study)).toBe(true);
    expect(matchPhaseMs(s)).toBe(8 * 60_000);
  });

  it("classic corridors are unchanged by the escape-mode hooks", () => {
    // pinned: the classic random sequence must not move (old games / tests rely on it)
    const a = startGame(2, 42, { rounds: 8, difficulty: "hard", scare: true });
    expect(a.layout).toEqual(buildLayout(42));
    expect(a.script.map((x) => x?.target ?? null)).toEqual(startGame(2, 42, { rounds: 8, difficulty: "hard", scare: true }).script.map((x) => x?.target ?? null));
  });

  it("three floors in three different buildings, bigger halls, unique ids", () => {
    for (let seed = 1; seed < 40; seed++) {
      const f = buildFloors(seed);
      expect(new Set([f["1F"].theme, f["2F"].theme, f.B1.theme]).size).toBe(3);
      for (const id of ["1F", "2F", "B1"] as FloorId[]) {
        const l = f[id].layout;
        expect(new Set(l.map((p) => p.id)).size).toBe(l.length);
        expect(l.filter((p) => p.kind === "door")).toHaveLength(8);
        expect(l.every((p) => p.z >= 0 && p.z <= 24)).toBe(true);
      }
      expect(f.B1.layout.find((p) => p.kind === "door")!.label).toMatch(/^B1/);
    }
  });

  it("same floor + same steps = same corridor; basement has no pure colour changes", () => {
    const s = startMatch(2, 77, OPTS);
    let anomalies = 0;
    for (let n = 0; n < 200; n++) {
      for (const f of ["1F", "2F", "B1"] as FloorId[]) {
        const a = anomalyAt(s, f, n);
        expect(a).toEqual(anomalyAt(s, f, n));
        if (a) anomalies++;
        if (f === "B1" && a?.kind === "color") expect(a.target.startsWith("lamp")).toBe(true);
      }
    }
    expect(anomalies / 600).toBeGreaterThan(0.45);
    expect(anomalies / 600).toBeLessThan(0.7);
  });
});

describe("탈출 모드 moves", () => {
  it("a 기준 복도 is normal, judges nothing and can't be turned back from", () => {
    let s = startMatch(1, 9, OPTS);
    expect(runnerAnomaly(s, 0)).toBeNull();
    expect(movesFor(s.escape!.runners[0])).toEqual(["forward", "up", "down"]);
    expect(move(s, 0, "back")).toBe(s);
    s = move(s, 0, "forward");
    const r = s.escape!.runners[0];
    expect(r.sign).toBe(0);
    expect(r.study).toBe(false);
    expect(r.last!.study).toBe(true);
  });

  it("right calls raise the sign; a 1F miss resets to 0 and the next corridor is a 기준 복도", () => {
    let s = move(startMatch(1, 11, OPTS), 0, "forward");
    for (let i = 0; i < 3; i++) s = move(s, 0, rightMove(s, 0));
    expect(s.escape!.runners[0].sign).toBe(3);
    const wrong: EscapeMove = runnerAnomaly(s, 0) ? "forward" : "back";
    s = move(s, 0, wrong);
    const r = s.escape!.runners[0];
    expect(r.sign).toBe(0);
    expect(r.best).toBe(3);
    expect(r.study).toBe(true);
    expect(r.last!.right).toBe(false);
  });

  it("stale or repeated moves do nothing", () => {
    const s0 = move(startMatch(2, 13, OPTS), 0, "forward");
    const stale = applyMatch(s0, { type: "move", seat: 0, step: s0.step, at: 0, move: "forward" });
    expect(stale).toBe(s0);
    expect(applyMatch(s0, { type: "move", seat: 5, step: s0.step, at: 0, move: "forward" })).toBe(s0);
  });

  it("first time on a floor is a 기준 복도; 2F misses cost 2; B1 gives +2 and a miss throws you up", () => {
    let s = startMatch(1, 21, OPTS);
    s = move(s, 0, "up"); // 1F study → 2F (first visit: study)
    let r = s.escape!.runners[0];
    expect(r.floor).toBe("2F");
    expect(r.study).toBe(true);
    s = move(s, 0, "forward");
    for (let i = 0; i < 3; i++) s = move(s, 0, rightMove(s, 0));
    expect(s.escape!.runners[0].sign).toBe(3);
    s = move(s, 0, runnerAnomaly(s, 0) ? "forward" : "back");
    r = s.escape!.runners[0];
    expect(r.sign).toBe(1);
    expect(r.study).toBe(false); // 2F is known; no reset
    // the basement, from a fresh start
    s = move(startMatch(1, 21, OPTS), 0, "down");
    r = s.escape!.runners[0];
    expect(r.floor).toBe("B1");
    expect(r.study).toBe(true);
    s = move(s, 0, "forward");
    const before = s.escape!.runners[0].sign;
    if (runnerAnomaly(s, 0)) s = move(s, 0, "back");
    else s = move(s, 0, "forward");
    expect(s.escape!.runners[0].sign).toBe(before + 2);
    s = move(s, 0, runnerAnomaly(s, 0) ? "forward" : "back");
    r = s.escape!.runners[0];
    expect(r.sign).toBe(0);
    expect(r.floor).toBe("1F");
    expect(r.last!.thrown).toBe(true);
  });

  it("reaching 출구 8 escapes in order; the run ends when all are out", () => {
    let s = startMatch(2, 31, OPTS);
    for (const seat of [1, 0]) {
      let guard = 0;
      while (s.escape!.runners[seat].escaped === null && guard++ < 40) s = move(s, seat, rightMove(s, seat));
    }
    expect(s.escape!.runners[1].escaped).toBe(1);
    expect(s.escape!.runners[0].escaped).toBe(2);
    expect(s.phase).toBe("ended");
    const ranks = matchRankings(s);
    expect(ranks[0].seat).toBe(1);
    expect(ranks[1].rank).toBe(2);
    const st = strangeCorridorStatDetails(s, 1);
    expect(st.escapes).toBe(1);
    expect(st.maxStreak).toBe(EXIT_SIGN);
    expect(st.correct).toBe(EXIT_SIGN);
  });

  it("time up ends the run; rank by best sign when nobody escaped", () => {
    let s = startMatch(2, 41, OPTS);
    s = move(s, 0, "forward");
    s = move(s, 0, rightMove(s, 0));
    s = applyMatch(s, { type: "advance", step: s.step });
    expect(s.phase).toBe("ended");
    expect(matchRankings(s)[0].seat).toBe(0);
  });

  it("the shown corridor carries the anomaly", () => {
    let s = move(startMatch(1, 3, OPTS), 0, "forward");
    let guard = 0;
    while (!runnerAnomaly(s, 0) && guard++ < 30) s = move(s, 0, "forward");
    const a = runnerAnomaly(s, 0)!;
    const shown = runnerProps(s, 0);
    if (a.kind === "extra") expect(shown.some((p) => p.id === a.target)).toBe(true);
    else expect(shown.find((p) => p.id === a.target)).toBeDefined();
  });
});

describe("탈출 모드 balance (self-play)", () => {
  /** Corridors a human-like runner (accuracy by floor) needs to escape with a fixed floor policy. */
  function corridorsToEscape(seed: number, policy: "1F" | "2F" | "B1", acc: Record<FloorId, number>): number {
    const rng = seededRng(seed * 7 + 1);
    let s = startMatch(1, seed, OPTS);
    let n = 0;
    while (s.phase === "run" && n < 400) {
      const r = s.escape!.runners[0];
      const target: EscapeMove = r.floor === policy ? "forward" : (policy === "2F" ? r.floor !== "2F" : r.floor === "B1") ? "up" : "down";
      const right = rightMove(s, 0, target);
      const ok = r.study || rng() < acc[r.floor];
      const m = ok ? right : right === "back" ? target : "back";
      s = move(s, 0, movesFor(r).includes(m) ? m : "forward");
      n++;
    }
    return n;
  }

  it("no floor is a dominant route for a typical player", () => {
    // human-ish accuracy: 2F subtle, B1 dark + subtle
    const acc = { "2F": 0.84, "1F": 0.88, B1: 0.78 };
    const mean = (p: "1F" | "2F" | "B1") => {
      let t = 0;
      for (let seed = 1; seed <= 300; seed++) t += corridorsToEscape(seed, p, acc);
      return t / 300;
    };
    const m1 = mean("1F");
    const m2 = mean("2F");
    const mb = mean("B1");
    console.log(`mean corridors to escape — 1F ${m1.toFixed(1)} · 2F ${m2.toFixed(1)} · B1 ${mb.toFixed(1)}`);
    const best = Math.min(m1, m2, mb);
    const worst = Math.max(m1, m2, mb);
    expect(worst / best).toBeLessThan(1.45);
  });

  it("bots of every level eventually escape a long game, smart ones faster", () => {
    const avg = (level: number) => {
      let total = 0;
      for (let seed = 1; seed <= 60; seed++) {
        const rng = seededRng(seed);
        let s = startMatch(1, seed, OPTS);
        let n = 0;
        while (s.phase === "run" && n < 500) {
          const a = chooseBotMove(s, 0, level as never, rng);
          if (!a) break;
          s = applyMatch(s, a);
          n++;
        }
        total += n;
      }
      return total / 60;
    };
    const lo = avg(1);
    const mid = avg(5);
    const hi = avg(10);
    console.log(`bot corridors to escape — lv1 ${lo.toFixed(1)} · lv5 ${mid.toFixed(1)} · lv10 ${hi.toFixed(1)}`);
    expect(hi).toBeLessThan(mid);
    expect(mid).toBeLessThan(lo);
    expect(hi).toBeLessThan(16);
    expect(lo).toBeLessThan(120);
  });
});
