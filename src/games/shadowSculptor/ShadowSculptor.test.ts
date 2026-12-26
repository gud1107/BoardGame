import { describe, expect, it } from "vitest";
import { seededRng } from "@/lib/rng";
import { botGauge, botShakeTarget, chooseBotAction } from "./bot";
import { applyAction, computeRankings, fitOf, isLegal, makeSpec, NEAR_FIT, pendingSeats, quickMs, shadowView, stageDurationMs, startGame, TIERS, type EngineAction, type GameState } from "./engine";
import { buildPuzzle, HINT_OFF_DEG, isTall, matchOf, qAngle, qAxis, qMul, qNorm, randomAxis, refine, shadowMask, targetMask, type Quat } from "./geometry";
import { shadowSecure } from "./secure";
import { playOut } from "./selfPlay";
import { area2, normalized, SILHOUETTES } from "./shapes";
import { shadowSoundCuesFor, SHADOW_SCULPTOR_SUITE } from "./shadowSound";
import { approach, dueShakes, newSim, noteShake, shakeAt } from "./sim";
import { shadowSculptorStats } from "./stats";

const answerOf = (s: GameState) => buildPuzzle(s.spec!).answer;
const submit = (s: GameState, seat: number, ms: number, quats: Quat[] = answerOf(s)) => applyAction(s, { type: "SUBMIT", seat, stage: s.stage, quats, ms });
const turned = (qs: readonly Quat[], deg: number, rnd: () => number) => qs.map((q) => qNorm(qMul(qAxis(randomAxis(rnd), deg), q)));
const specs = (tier: number, n: number, seed = 1) => {
  const rnd = seededRng(seed);
  return Array.from({ length: n }, () => makeSpec(tier, [], rnd));
};

describe("silhouettes", () => {
  it("are convex pieces wound counter-clockwise inside [-1, 1]²", () => {
    expect(new Set(SILHOUETTES.map((s) => s.id)).size).toBe(SILHOUETTES.length);
    for (const s of SILHOUETTES) {
      for (const { poly } of normalized(s)) {
        expect(area2(poly)).toBeGreaterThan(0);
        for (const [x, y] of poly) expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThanOrEqual(1.001);
        for (let i = 0; i < poly.length; i++) {
          const [a, b, c] = [poly[i], poly[(i + 1) % poly.length], poly[(i + 2) % poly.length]];
          expect((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), s.id).toBeGreaterThan(-0.004);
        }
      }
    }
  });

  it("every level has choices, also for double sculptures", () => {
    for (const lv of [1, 2, 3]) expect(SILHOUETTES.filter((s) => s.level === lv).length).toBeGreaterThanOrEqual(8);
    expect(SILHOUETTES.filter((s) => isTall(s.id)).length).toBeGreaterThanOrEqual(12);
  });
});

describe("sculptures", () => {
  it("throw the wanted shadow at the answer and forgive about the same slip everywhere", () => {
    const rnd = seededRng(3);
    TIERS.forEach((_, t) => {
      for (const spec of specs(t, 14, 20 + t)) {
        const b = buildPuzzle(spec);
        const name = `${t} ${spec.shapes}`;
        expect(matchOf(b, b.answer), name).toBeGreaterThan(b.lock + 0.03);
        expect(matchOf(b, turned(b.answer, 3, rnd)), name).toBeGreaterThanOrEqual(b.lock);
        expect(matchOf(b, b.start), name).toBeLessThan(b.lock);
        expect(matchOf(b, b.hint), name).toBeLessThan(b.lock);
        expect(qAngle(b.hint[0], b.answer[0])).toBeCloseTo(HINT_OFF_DEG, 0);
      }
    });
  });

  it("a random turn is practically never mistaken for the answer", () => {
    const rnd = seededRng(8);
    let wrong = 0;
    TIERS.forEach((_, t) => {
      for (const spec of specs(t, 10, 50 + t)) {
        const b = buildPuzzle(spec);
        for (let k = 0; k < 40; k++) if (matchOf(b, turned(b.answer, 30 + rnd() * 120, rnd)) >= b.lock) wrong++;
      }
    });
    expect(wrong).toBeLessThanOrEqual(4); // of 2000
  });

  it("symmetric shapes also count from behind, one-sided ones do not", () => {
    const behind = (shape: string) => {
      const b = buildPuzzle({ ...makeSpec(0, [], seededRng(1)), shapes: [shape] });
      return { b, m: matchOf(b, b.answer.map((q) => qNorm(qMul(qAxis([0, 1, 0], 180), q)))) };
    };
    const tree = behind("tree");
    expect(tree.m).toBeGreaterThanOrEqual(tree.b.lock);
    const duck = behind("duck");
    expect(duck.m).toBeLessThan(duck.b.lock);
  });

  it("a double sculpture needs both screens", () => {
    const b = buildPuzzle(specs(2, 1, 9)[0]);
    expect(b.shapes.length).toBe(2);
    const covered = (s: number) => {
      const m = shadowMask(b, b.answer, s);
      const t = targetMask(b.shapes[s]);
      return m.reduce((n, v, i) => n + (v & t[i]), 0) / t.reduce((n, v) => n + v, 0);
    };
    expect(covered(0)).toBeGreaterThan(0.9);
    expect(covered(1)).toBeGreaterThan(0.9);
  });

  it("refine snaps a locked pose onto the answer; building is deterministic", () => {
    const b = buildPuzzle(specs(3, 1, 4)[0]);
    const r = refine(b, turned(b.answer, 6, seededRng(2)));
    expect(matchOf(b, r)).toBeGreaterThan(0.93);
    const spec = specs(4, 1, 6)[0];
    const first = JSON.stringify(buildPuzzle(spec));
    for (const s of specs(0, 30, 99)) buildPuzzle(s); // push it out of the cache
    expect(JSON.stringify(buildPuzzle({ ...spec }))).toBe(first);
  });
});

describe("rounds", () => {
  it("scores by speed, ⚡, hint and near misses", () => {
    let s = startGame(5, 11, { rounds: 3 });
    s = applyAction(s, { type: "HINT", seat: 1, stage: s.stage });
    expect(isLegal(s, { type: "HINT", seat: 1, stage: s.stage })).toBe(false);
    const b = buildPuzzle(s.spec!);
    s = submit(s, 0, 8000); // 1st + quick
    s = submit(s, 1, 20_000); // 2nd, hinted
    s = submit(s, 2, 20_000); // shares 2nd
    const rnd = seededRng(5);
    let near: Quat[] = [];
    for (let i = 0; i < 400 && !near.length; i++) {
      const q = turned(b.answer, 13, rnd);
      const m = matchOf(b, q);
      if (m < b.lock && fitOf(b, m) >= NEAR_FIT + 0.02) near = q;
    }
    s = submit(s, 3, 30_000, near);
    s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    expect(s.phase).toBe("reveal");
    const rows = s.history[0].rows;
    expect(rows.map((r) => r.points)).toEqual([6, 3, 4, 1, 0]);
    expect(rows.map((r) => r.place)).toEqual([1, 2, 2, 0, 0]);
    expect(rows.map((r) => r.stars)).toEqual([3, 1, 2, 0, 0]);
    expect(rows[4].auto).toBe(true);
    expect(s.idleStreak).toEqual([0, 0, 0, 0, 1]);
    expect(rows[3].ms).toBe(stageDurationMs(startGame(1, 1)));
  });

  it("judges the pose itself, not the client's word", () => {
    const s = startGame(1, 5);
    const wrong = submit(s, 0, 3000, buildPuzzle(s.spec!).start);
    expect(wrong.history[0].rows[0].solved).toBe(false);
    expect(submit(s, 0, -50).history[0].rows[0].ms).toBe(1200);
    expect(submit(s, 0, 9e9).history[0].rows[0].ms).toBe(90_000);
    for (const quats of [[], [[0, 0, 0, 0]], [[0, 0, 0, 5]], [[NaN, 0, 0, 1]], [[0, 0, 0, 1], [0, 0, 0, 1]]] as Quat[][]) expect(submit(s, 0, 3000, quats)).toBe(s);
    expect(applyAction(s, { type: "SUBMIT", seat: 0, stage: 99, quats: answerOf(s), ms: 1 })).toBe(s);
  });

  it("runs all rounds with fresh shapes, then ranks", () => {
    const { state } = playOut([8, 5, 2], 42);
    expect(state.phase).toBe("ended");
    expect(state.history.map((h) => h.tier)).toEqual([0, 1, 2, 3, 4]);
    const used = state.history.flatMap((h) => h.shapes);
    expect(new Set(used).size).toBe(used.length);
    expect(playOut([3], 9, { rounds: 3 }).state.history.map((h) => h.tier)).toEqual([0, 2, 3]);
    expect(computeRankings({ points: [5, 5, 5], stars: [2, 3, 3], totalMs: [1, 9, 9] }).map((r) => [r.seat, r.rank])).toEqual([[1, 1], [2, 1], [0, 3]]);
  });
});

describe("what a player may see", () => {
  it("hides the recipe, the answer, future rounds and other poses until the round is over", () => {
    let s = startGame(3, 21);
    const { answer, hint } = buildPuzzle(s.spec!);
    s = submit(s, 1, 9000);
    const v = shadowView(s, 0);
    expect([v.seed, v.rng, v.spec, v.answer, v.hintPose]).toEqual([0, 0, null, null, null]);
    expect(v.subs[1]).toMatchObject({ solved: true, quats: [] });
    expect(shadowView(s, 1).subs[1]!.quats.length).toBe(1);
    const text = JSON.stringify(v);
    expect(text).not.toContain(JSON.stringify(answer[0]));
    expect(v.built!.start).toEqual(buildPuzzle(s.spec!).start);
    expect(Object.keys(v.built!)).not.toContain("hint");
    const h = applyAction(s, { type: "HINT", seat: 0, stage: s.stage });
    expect(shadowView(h, 0).hintPose).toEqual(hint);
    expect(shadowView(h, 2).hintPose).toBeNull();
    const over = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    expect(shadowView(over, 0).answer).toEqual(answer);
  });

  it("secure def parses client moves and refuses junk / TIMEOUT", () => {
    const s = startGame(2, 9);
    const q: Quat = [0, 0, 0, 1];
    expect(shadowSecure.clientAction(s, 1, { type: "SUBMIT", seat: 0, stage: 1, quats: [q], ms: 5 })).toEqual({ type: "SUBMIT", seat: 1, stage: 1, quats: [q], ms: 5 });
    expect(shadowSecure.clientAction(s, 1, { type: "HINT", stage: 1 })).toEqual({ type: "HINT", seat: 1, stage: 1 });
    for (const bad of [null, { type: "TIMEOUT", stage: 1 }, { type: "SUBMIT", stage: 1, quats: [q, q], ms: 5 }, { type: "SUBMIT", stage: 1, quats: [["a", 0, 0, 1]], ms: 5 }, { type: "SUBMIT", stage: 1, quats: [q], ms: "x" }]) expect(shadowSecure.clientAction(s, 1, bad)).toBeNull();
    expect(shadowSecure.pendingBot(s, new Set([1]))).toBe(1);
    // the state that gets stored stays small — the sculpture is rebuilt from its recipe
    expect(JSON.stringify(s).length).toBeLessThan(2000);
    expect(JSON.stringify(shadowView(s, 0)).length).toBeLessThan(16_000);
  });
});

describe("bot", () => {
  it("always hands in something legal, once, and gets better with level", () => {
    const solved: Record<number, number> = {};
    for (const lv of [1, 5, 10] as const) {
      solved[lv] = 0;
      for (let g = 0; g < 12; g++) {
        const { state } = playOut([lv], 70 + g);
        solved[lv] += state.history.filter((h) => h.rows[0].solved).length;
      }
    }
    expect(solved[10]).toBeGreaterThanOrEqual(58); // of 60
    expect(solved[5]).toBeGreaterThan(solved[1]);
    const s = startGame(2, 1);
    const done = applyAction(s, chooseBotAction(s, 1, 5, seededRng(1)) as EngineAction);
    expect(pendingSeats(done)).toEqual([0]);
    expect(chooseBotAction(done, 1, 5)).toBeNull();
  });

  it("gauge wanders but never looks finished early; lamp swings go for the leader", () => {
    for (let seat = 0; seat < 8; seat++) for (let i = 0; i <= 20; i++) expect(botGauge(seat, 3, i / 20, 1)).toBeLessThan(1);
    const s = { ...startGame(4, 2), points: [3, 9, 1, 5] };
    const picks = Array.from({ length: 12 }, (_, k) => botShakeTarget({ ...s, stage: k }, 0, [1, 2, 3]));
    expect(picks.filter((p) => p !== null).every((p) => p === 1)).toBe(true);
    expect(picks).toContain(1);
    expect(picks).toContain(null);
  });
});

describe("screen helpers, stats, sound", () => {
  it("keeps a lamp swing that arrives before the news that its sender solved it", () => {
    const s = startGame(3, 5, { rounds: 3, seconds: 90, guide: true, shake: true });
    const swing = { stage: s.stage, from: 0, to: 1 };
    const kept = noteShake([], swing, s); // seat 1 has not heard that seat 0 is done
    expect(kept).toEqual([swing]);
    expect(dueShakes(kept, s, 1)).toEqual([]); // no solve, no swing
    const solved = applyAction(s, { type: "SUBMIT", seat: 0, stage: s.stage, quats: buildPuzzle(s.spec!).answer, ms: 5000 });
    expect(dueShakes(kept, solved, 1)).toEqual([swing]);
    expect(dueShakes(kept, solved, 2)).toEqual([]);
    expect(noteShake(kept, { ...swing, to: 2 }, solved)).toBe(kept); // one a round
    for (const bad of [null, { ...swing, to: 0 }, { ...swing, to: 9 }, { ...swing, from: "0" }, { ...swing, stage: s.stage - 1 }]) expect(noteShake([], bad, s)).toEqual([]);
    expect(noteShake([], swing, { ...s, options: { ...s.options, shake: false } })).toEqual([]);
  });

  it("eases the short way round and swings only inside the window", () => {
    const a: Quat = [0, 0, 0, 1];
    const b = qAxis([0, 1, 0], 40);
    const neg = b.map((v) => -v) as Quat;
    expect(qAngle(approach(a, neg, 0.5), a)).toBeCloseTo(20, 0);
    const sim = { ...newSim([a]), shakeFrom: 100, shakeTo: 1100 };
    expect(shakeAt(sim, 50)).toBe(0);
    expect(shakeAt(sim, 400)).toBeGreaterThan(0.5);
    expect(shakeAt(sim, 1200)).toBe(0);
  });

  it("reports stats and has a recipe for every cue", () => {
    const { state } = playOut([10, 1], 777);
    const st = shadowSculptorStats(shadowView(state, 0), 0);
    expect(st.solved).toBe(5);
    expect(st.masters).toBe(1);
    expect(st.maxStars).toBe(state.stars[0]);
    expect(st.wins_2p).toBe(state.outcome!.winners.includes(0) ? 1 : 0);
    const s = startGame(2, 31, { rounds: 3 });
    const cues = shadowSoundCuesFor(0);
    const after = submit(s, 1, quickMs(0));
    expect(cues(s, after)).toEqual(["other"]);
    expect(cues(after, submit(after, 0, 5000))).toEqual(["reveal"]);
    for (const c of ["ui", "pick", "lampOn", "lampOff", "solved", "other", "shaken", "shakeSent", "hint", "start", "reveal", "tick", "victory"]) expect(SHADOW_SCULPTOR_SUITE.sfx[c]).toBeDefined();
  });
});
