import { describe, expect, it } from "vitest";
import { seededRng } from "@/lib/rng";
import { applyAction, computeRankings, isLegal, moveHash, shareText, startGame, titles, type Move, type ShotState } from "./engine";
import { playStage } from "./shooter";
import { FruitStage, makeStage, RescueStage, SaloonStage, scoreOf, SIM_DT, WINDOWS } from "./sim";
import { KINDS, stagePlan, type Kind } from "./stages";

const mv = (pts: number, extra: Partial<Move> = {}): Move => ({ pts, hits: 3, shots: 4, heads: 1, saves: 0, oops: 0, clear: pts >= 70 ? 1 : 0, ...extra });

function playRound(s: ShotState, moves: Move[]): ShotState {
  s = applyAction(s, { type: "advance", step: s.step }); // ready → make
  moves.forEach((m, seat) => {
    s = applyAction(s, { type: "commit", seat, step: s.step, hash: moveHash(m, `salt${seat}`) });
  });
  moves.forEach((m, seat) => {
    s = applyAction(s, { type: "reveal", seat, step: s.step, move: m, salt: `salt${seat}` });
  });
  return s;
}

describe("stage plan", () => {
  it("6 stages = every kind once; 12 = twice with no kind back to back", () => {
    for (let seed = 1; seed < 40; seed++) {
      const six = stagePlan(seed, 6, false);
      expect(new Set(six.map((s) => s.kind)).size).toBe(6);
      const twelve = stagePlan(seed, 12, true);
      for (const k of KINDS) expect(twelve.filter((s) => s.kind === k).length).toBe(2);
      for (let i = 1; i < 12; i++) expect(twelve[i].kind).not.toBe(twelve[i - 1].kind);
      for (const s of twelve) expect(s.lv).toBeGreaterThanOrEqual(0.38);
      expect(six[0].lv).toBe(0);
      expect(six[5].lv).toBeCloseTo(0.6);
    }
  });
  it("is deterministic", () => {
    expect(stagePlan(42, 12, false)).toEqual(stagePlan(42, 12, false));
  });
});

describe("engine", () => {
  it("commit–reveal round scores and advances", () => {
    let s = startGame(3, 7, { mode: "normal", rounds: 6 });
    s = playRound(s, [mv(90), mv(55), mv(100, { heads: 3 })]);
    expect(s.phase).toBe("resolved");
    expect(s.scores).toEqual([90, 55, 100]);
    expect(s.last!.ranks).toEqual([2, 3, 1]);
    s = applyAction(s, { type: "advance", step: s.step });
    expect(s.round).toBe(2);
    expect(s.phase).toBe("ready");
  });

  it("a wrong salt counts as no answer; a timeout locks the rest out", () => {
    let s = startGame(2, 1);
    s = applyAction(s, { type: "advance", step: s.step });
    s = applyAction(s, { type: "commit", seat: 0, step: s.step, hash: moveHash(mv(80), "a") });
    s = applyAction(s, { type: "advance", step: s.step }); // time up: seat 1 never committed
    expect(s.phase).toBe("reveal");
    s = applyAction(s, { type: "reveal", seat: 0, step: s.step, move: mv(99), salt: "a" });
    expect(s.phase).toBe("resolved");
    expect(s.moves).toEqual([null, null]);
    expect(s.statTally?.[0]?.skips).toBe(1);
  });

  it("rejects impossible results", () => {
    expect(isLegal(mv(101))).toBe(false);
    expect(isLegal(mv(50, { hits: 5, shots: 4 }))).toBe(false);
    expect(isLegal(mv(50, { pts: 50.5 }))).toBe(false);
    expect(isLegal(mv(50, { clear: 2 }))).toBe(false);
    expect(isLegal(mv(0, { hits: 0, shots: 0, heads: 0 }))).toBe(true);
  });

  it("ends with rankings, titles, stats and a share line", () => {
    let s = startGame(2, 3, { rounds: 6 });
    for (let r = 0; r < 6; r++) {
      s = playRound(s, [mv(80, { hits: 8, shots: 10, heads: 2, saves: 1 }), mv(60, { hits: 2, shots: 10, heads: 0 })]);
      s = applyAction(s, { type: "advance", step: s.step });
    }
    expect(s.phase).toBe("ended");
    expect(computeRankings(s)[0]).toMatchObject({ seat: 0, rank: 1, score: 480 });
    expect(titles(s)).toEqual({ sharp: 0, heads: 0, saves: 0 });
    expect(s.statTally?.[0]?.wins).toBe(1);
    expect(s.statTally?.[0]?.maxScore).toBe(480);
    expect(s.statTally?.[0]?.clears).toBe(6);
    expect(shareText(s, 0)).toContain("480/600");
  });
});

describe("score formula", () => {
  it("caps at 100, floors at 0, and spraying at nothing earns no accuracy", () => {
    expect(scoreOf(1, 10, 10, 1, 20, 0).pts).toBe(100);
    expect(scoreOf(0, 0, 10, 0, 0, 30).pts).toBe(0);
    expect(scoreOf(0, 0, 0, 0, 0, 0).acc).toBe(0);
    expect(scoreOf(0.1, 1, 1, 0, 0, 0).acc).toBeLessThan(15);
  });
});

function idle(kind: Kind, lv: number) {
  const st = makeStage({ kind, seed: 5, lv });
  while (!st.done) st.step(SIM_DT);
  return st.result();
}

function sprayer(kind: Kind, lv: number, seed: number) {
  const st = makeStage({ kind, seed, lv });
  const rng = seededRng(seed * 3 + 1);
  let next = 0;
  while (!st.done) {
    st.step(SIM_DT);
    if (st.t >= next) {
      next = st.t + 0.3;
      st.fire(rng() * 360, rng() * 520);
    }
  }
  return st.result();
}

describe("stages", () => {
  it("every stage kind is clearable by the oracle shooter at every difficulty", () => {
    for (const kind of KINDS) {
      for (const lv of [0, 0.5, 1]) {
        let clears = 0;
        for (let seed = 1; seed <= 12; seed++) clears += playStage({ kind, seed, lv }, { skill: 1, rng: seededRng(seed) }).clear;
        expect(clears, `${kind} lv${lv}`).toBeGreaterThanOrEqual(9);
      }
    }
  });

  it("doing nothing scores 0, spraying at random scores little", () => {
    for (const kind of KINDS) {
      expect(idle(kind, 0.5).pts, kind).toBe(0);
      let sum = 0;
      for (let seed = 1; seed <= 10; seed++) sum += sprayer(kind, 0.5, seed).pts;
      expect(sum / 10, kind).toBeLessThan(45);
    }
  });

  it("the same stage and the same shooter give the same result", () => {
    for (const kind of KINDS) {
      const a = playStage({ kind, seed: 9, lv: 0.4 }, { skill: 0.5, rng: seededRng(3) });
      const b = playStage({ kind, seed: 9, lv: 0.4 }, { skill: 0.5, rng: seededRng(3) });
      expect(a).toEqual(b);
    }
  });

  it("shooting a hanging friend is friendly fire, the rope cuts them loose", () => {
    const st = new RescueStage({ kind: "rescue", seed: 4, lv: 0 });
    st.step(SIM_DT);
    const p = st.parts(0);
    st.fire(p.body.x, p.body.y);
    expect(st.oops).toBe(1);
    expect(st.friends[0].state).toBe("hang");
    st.cooldown = 0;
    const q = st.parts(0);
    st.fire((st.friends[0].ax + q.ropeEnd.x) / 2, (70 + q.ropeEnd.y) / 2);
    expect(st.friends[0].state).toBe("fall");
    expect(st.hits).toBe(1);
  });

  it("a civilian in the window is friendly fire; an escaping bandit shoots back", () => {
    const st = new SaloonStage({ kind: "saloon", seed: 11, lv: 0.5 });
    const civ = st.pops.find((p) => p.type === "civilian")!;
    while (civ.state !== "up" || st.rise(civ) < 1) st.step(SIM_DT);
    const w = WINDOWS[civ.w];
    st.cooldown = 0;
    st.fire(w.x, w.y + 10);
    expect(st.oops).toBe(1);
    while (!st.done) st.step(SIM_DT);
    expect(st.penalty()).toBe(10 + st.hurt * 4);
    expect(st.hurt).toBe(st.bandits);
  });

  it("a bomb is friendly fire", () => {
    let st: FruitStage | null = null;
    for (let seed = 1; seed < 50 && !st; seed++) {
      const s = new FruitStage({ kind: "fruit", seed, lv: 1 });
      if (s.fruits.some((f) => f.type === "bomb")) st = s;
    }
    const bomb = st!.fruits.find((f) => f.type === "bomb")!;
    while (bomb.state !== "fly" || st!.t - bomb.t0 < 0.5) st!.step(SIM_DT);
    st!.cooldown = 0;
    st!.fire(bomb.x, bomb.y);
    expect(st!.oops).toBe(1);
    expect(bomb.state).toBe("hit");
  });
});
