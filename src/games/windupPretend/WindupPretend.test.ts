import { describe, expect, it } from "vitest";
import { botThink, oddness } from "./bot";
import { BELL_COOL_MS, BELL_GAUGE, BELL_RANGE, BURST_MS, DIZZY_MS, GAG_INFO, GAUGE_MIN, GIGGLE_MS, JARS_LIT, KEY_MAX, KEY_REGEN_MS, PRANK_COOL_MS, ROUTINES, SCATTER_MS, TWITCH_AT, candyNeed, catchPoints, sanitizeOptions } from "./data";
import { EXITS, EXIT_NODE, JARS, JAR_NODE, LINKS, NODES, clearWalk, isFree, nextNode } from "./map";
import { SnapBuffer, isSnap, makeSnap, stateFromSnap } from "./net";
import { createLocal, nextPose } from "./localBody";
import { buildPlan, dollAt, planFor } from "./plan";
import { TICK_MS, applyAct, applyReport, createHost, createMatch, hostStep, isTwitching, liveOnes, setAway, type HostRuntime } from "./sim";
import { windupPretendStatDetails } from "./stats";

/** 사람만 있는 판 (0번이 시계공) */
function humans(n = 4, rounds: 1 | 2 | 0 = 1): HostRuntime {
  return createHost(createMatch(77, Array.from({ length: n }, () => ({ bot: false, level: 5 })), { rounds }, 0), botThink);
}
const run = (rt: HostRuntime, ms: number) => {
  for (let i = 0; i < Math.ceil(ms / TICK_MS); i++) hostStep(rt, TICK_MS);
};

describe("map", () => {
  it("jars, exits and every walking node are reachable from each other", () => {
    const seen = new Set([JAR_NODE[0]]);
    const queue = [JAR_NODE[0]];
    while (queue.length)
      for (const n of LINKS[queue.pop() as number]) {
        if (seen.has(n)) continue;
        seen.add(n);
        queue.push(n);
      }
    for (const n of [...JAR_NODE, ...EXIT_NODE]) expect(seen.has(n)).toBe(true);
    expect(seen.size).toBeGreaterThan(NODES.length * 0.9);
    for (const j of JARS) expect(isFree(j.x, j.z)).toBe(true);
  });
  it("nextNode walks to the goal", () => {
    let n = JAR_NODE[0];
    for (let i = 0; i < 40 && n !== EXIT_NODE[1]; i++) n = nextNode(n, EXIT_NODE[1]);
    expect(n).toBe(EXIT_NODE[1]);
    expect(clearWalk(NODES[EXIT_NODE[1]], EXITS[1], 0.3)).toBe(true);
  });
});

describe("crowd plan", () => {
  it("is identical on every device and never teleports or enters furniture", () => {
    const a = buildPlan(1234, 24);
    const b = buildPlan(1234, 24);
    for (let i = 0; i < 24; i++) {
      let last = dollAt(a, i, 0);
      for (let t = 0; t < 180_000; t += 250) {
        const p = dollAt(a, i, t);
        expect(p).toEqual(dollAt(b, i, t));
        expect(Math.hypot(p.x - last.x, p.z - last.z)).toBeLessThan(0.5);
        expect(isFree(p.x, p.z, 0.05)).toBe(true);
        last = p;
      }
    }
  });
  it("every doll keeps its own beat: the crowd never does one thing together", () => {
    const plan = buildPlan(9, 54);
    const seen = new Set<string>();
    for (let t = 3000; t < 180_000; t += 1000) {
      const acts = plan.dolls.map((_, i) => dollAt(plan, i, t).act);
      const walking = acts.filter((a) => a === "march").length;
      expect(walking).toBeGreaterThan(54 * 0.35);
      for (const r of ROUTINES) {
        const n = acts.filter((a) => a === r).length;
        expect(n).toBeLessThan(54 * 0.4);
        if (n) seen.add(r);
      }
    }
    expect(seen.size).toBe(ROUTINES.length);
  });
  it("wind-up dolls never play gags on their own; a pranked one does, giggles, then walks on without a jump", () => {
    const plan = buildPlan(5, 36);
    const own = new Set<string>(["march", "idle", ...ROUTINES]);
    plan.dolls.forEach((_, i) => {
      for (let t = 0; t < 120_000; t += 500) expect(own.has(dollAt(plan, i, t).act)).toBe(true);
    });
    const extras = [{ i: 4, at: 20_000, ms: 2400, g: "whirl" as const }];
    expect(dollAt(plan, 4, 21_000, extras).act).toBe("whirl");
    expect(dollAt(plan, 4, 22_400 + GIGGLE_MS / 2, extras).twitch).toBe(true);
    const before = dollAt(plan, 4, 20_000, extras);
    const after = dollAt(plan, 4, 22_400, extras);
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(0.1);
    expect(dollAt(plan, 4, 60_000, extras)).toMatchObject({ x: dollAt(plan, 4, 57_600).x, twitch: false });
  });
});

describe("rounds", () => {
  it("the clockmaker waits out the scatter time", () => {
    const rt = humans();
    const k = rt.state.players[0];
    const x = k.x;
    applyReport(rt, 0, { x: x + 0.4, z: k.z, yaw: 0, m: 1 });
    expect(k.x).toBe(x);
    applyAct(rt, 0, { k: "wind", t: "n0" });
    expect(rt.state.keeper.keys).toBe(KEY_MAX);
  });
  it("winding a real wind-up doll costs a key and dizzies; keys come back", () => {
    const rt = humans();
    run(rt, SCATTER_MS + 200);
    const s = rt.state;
    const at = dollAt(planFor(s.rs, s.options.crowd), 3, s.t);
    Object.assign(s.players[0], { x: at.x, z: at.z });
    applyAct(rt, 0, { k: "wind", t: "n3" });
    expect(s.keeper.keys).toBe(KEY_MAX - 1);
    expect(s.keeper.dizzyUntil).toBe(s.t + DIZZY_MS);
    expect(dollAt(planFor(s.rs, s.options.crowd), 3, s.t + 100, s.extras).act).toBe("wound");
    run(rt, KEY_REGEN_MS + 100);
    expect(s.keeper.keys).toBe(KEY_MAX);
  });
  it("catching a live doll scores, out of reach does nothing", () => {
    const rt = humans();
    run(rt, SCATTER_MS + 200);
    const s = rt.state;
    Object.assign(s.players[1], { x: 17, z: 12 });
    applyAct(rt, 0, { k: "wind", t: "p1" });
    expect(s.players[1].st).toBe("play");
    s.t += 1000;
    Object.assign(s.players[1], { x: s.players[0].x + 1, z: s.players[0].z });
    applyAct(rt, 0, { k: "wind", t: "p1" });
    expect(s.players[1].st).toBe("caught");
    expect(s.players[0].roundPts).toBe(catchPoints(3));
  });
  it("only the clockmaker rings the bell or winds", () => {
    const rt = humans();
    run(rt, SCATTER_MS + 7000);
    applyAct(rt, 1, { k: "bell" });
    const ready = rt.state.keeper.bellReady;
    expect(ready).toBeLessThanOrEqual(rt.state.t);
    applyAct(rt, 0, { k: "bell" });
    expect(rt.state.keeper.bellReady).toBe(rt.state.t + BELL_COOL_MS);
  });
  it("the tickle bell fills only the live dolls in earshot, once per cooldown", () => {
    const rt = humans();
    run(rt, SCATTER_MS + 7000);
    const s = rt.state;
    const k = s.players[0];
    Object.assign(s.players[1], { x: k.x + 3, z: k.z, gauge: 45 });
    Object.assign(s.players[2], { x: k.x + BELL_RANGE + 2, z: k.z, gauge: 45 });
    applyAct(rt, 0, { k: "bell" });
    applyAct(rt, 0, { k: "bell" });
    expect(s.players[1].gauge).toBe(45 + BELL_GAUGE);
    expect(s.players[2].gauge).toBe(45);
  });
  it("holding it in shows: a full-ish gauge twitches, a low one never does", () => {
    const p = { ...humans().state.players[1], gauge: TWITCH_AT - 1 };
    const beats = (g: number) => Array.from({ length: 100 }, (_, i) => isTwitching({ ...p, gauge: g }, i * 100)).filter(Boolean).length;
    expect(beats(TWITCH_AT - 1)).toBe(0);
    expect(beats(TWITCH_AT)).toBeGreaterThan(10);
    expect(beats(90)).toBeGreaterThan(beats(TWITCH_AT));
  });
  it("after a gag the doll giggles for a moment and gets a different gag", () => {
    const rt = humans();
    const p = rt.state.players[1];
    p.gauge = 60;
    const g = p.gag;
    applyAct(rt, 1, { k: "gag" });
    run(rt, GAG_INFO[g].ms + 100);
    expect(p.gag).not.toBe(g);
    expect(isTwitching(p, rt.state.t)).toBe(true);
    run(rt, GIGGLE_MS + 100);
    expect(isTwitching(p, rt.state.t)).toBe(false);
  });
  it("the doll-move button cycles through all four moves", () => {
    const b = createLocal();
    const got = Array.from({ length: 5 }, () => (nextPose(b), b.pose));
    expect(got).toEqual([3, 4, 5, 6, 3]);
  });
  it("a gag beside a lit jar earns a candy and moves the jar", () => {
    const rt = humans();
    const s = rt.state;
    const j = s.jars[0];
    const p = s.players[1];
    Object.assign(p, { x: JARS[j].x, z: JARS[j].z, gauge: GAUGE_MIN - 5 });
    applyAct(rt, 1, { k: "gag" });
    expect(p.gagAt).toBe(-1);
    p.gauge = 60;
    applyAct(rt, 1, { k: "gag" });
    run(rt, 3000);
    expect(s.candies).toBe(1);
    expect(p.gauge).toBeLessThan(27);
    expect(s.jars).not.toContain(j);
    expect(s.jars).toHaveLength(JARS_LIT);
  });
  it("a full gauge bursts: rooted, no candy", () => {
    const rt = humans();
    const s = rt.state;
    const p = s.players[1];
    Object.assign(p, { x: JARS[s.jars[0]].x, z: JARS[s.jars[0]].z, gauge: 99.99 });
    run(rt, 200);
    expect(p.burst).toBe(true);
    const x = p.x;
    applyReport(rt, 1, { x: x + 0.3, z: p.z, yaw: 0, m: 1 });
    expect(p.x).toBe(x);
    run(rt, BURST_MS + 100);
    expect(s.candies).toBe(0);
    expect(p.gauge).toBeLessThan(5);
  });
  it("enough candy opens the doors and touching one escapes", () => {
    const rt = humans();
    const s = rt.state;
    s.candies = candyNeed(3) - 1;
    const p = s.players[1];
    Object.assign(p, { x: JARS[s.jars[0]].x, z: JARS[s.jars[0]].z, gauge: 50 });
    applyAct(rt, 1, { k: "gag" });
    run(rt, 3000);
    expect(s.doors).toBe(true);
    Object.assign(p, { x: EXITS[0].x, z: EXITS[0].z });
    run(rt, 50);
    expect(p.st).toBe("out");
    expect(p.roundPts).toBe(4);
  });
  it("backstage players can break a wind-up doll, on a cooldown; players on stage cannot", () => {
    const rt = humans();
    const s = rt.state;
    run(rt, 500);
    applyAct(rt, 1, { k: "prank" });
    expect(s.extras).toHaveLength(0);
    s.players[1].st = "caught";
    applyAct(rt, 1, { k: "prank" });
    applyAct(rt, 1, { k: "prank" });
    expect(s.extras).toHaveLength(1);
    run(rt, PRANK_COOL_MS);
    applyAct(rt, 1, { k: "prank" });
    expect(s.extras).toHaveLength(2);
  });
  it("teleport reports are clamped", () => {
    const rt = humans();
    const p = rt.state.players[1];
    const from = { x: p.x, z: p.z };
    applyReport(rt, 1, { x: -p.x, z: -p.z, yaw: 0, m: 2 });
    expect(Math.hypot(p.x - from.x, p.z - from.z)).toBeLessThan(2.5);
    applyReport(rt, 1, { x: NaN, z: 0, yaw: 0, m: 0 });
    expect(Number.isFinite(p.x)).toBe(true);
  });
  it("rotates the clockmaker, then ranks by total score with ties shared", () => {
    const rt = humans(3, 0);
    const keepers = new Set<number>();
    for (let i = 0; i < 30_000 && rt.state.phase !== "gameOver"; i++) {
      keepers.add(rt.state.keeper.seat);
      hostStep(rt, TICK_MS);
    }
    expect(keepers.size).toBe(3);
    expect(rt.state.phase).toBe("gameOver");
    expect(Math.min(...(rt.state.ranks ?? []))).toBe(1);
    expect(windupPretendStatDetails(rt.state, 0)).toMatchObject({ keeperRounds: 1, dollRounds: 2 });
  });
  it("a player who leaves is played by AI and gets the seat back", () => {
    const rt = humans();
    setAway(rt, 2, true);
    expect(rt.state.players[2].bot).toBe(true);
    run(rt, 3000);
    setAway(rt, 2, false);
    expect(rt.state.players[2].bot).toBe(false);
  });
});

describe("bots", () => {
  it("judge what they see, the same for dolls and people", () => {
    expect(oddness("sit", false)).toBeLessThan(0);
    expect(oddness("idle", false)).toBe(oddness("march", false));
    expect(oddness("march", true)).toBeGreaterThan(0);
    expect(oddness("nut", false)).toBeGreaterThan(oddness("march", true));
  });
});

describe("network", () => {
  it("a snapshot survives JSON, resumes a match, and stays small", () => {
    const rt = createHost(createMatch(3, Array.from({ length: 6 }, () => ({ bot: true, level: 6 }))), botThink);
    run(rt, 60_000);
    const wire = JSON.stringify(makeSnap(rt.state, 5));
    expect(wire.length).toBeLessThan(9000);
    const snap = JSON.parse(wire);
    expect(isSnap(snap)).toBe(true);
    const next = createHost(stateFromSnap(snap), botThink);
    run(next, 2000);
    expect(next.state.t).toBeGreaterThan(rt.state.t);
    expect(liveOnes(next.state).length).toBeLessThanOrEqual(5);
  });
  it("the buffer drops old snapshots, reports events once, and its clock never runs backwards", () => {
    const rt = humans();
    const buf = new SnapBuffer();
    run(rt, 500);
    const first = makeSnap(rt.state, 1);
    expect(buf.push(first, 0).length).toBeGreaterThan(0);
    expect(buf.push(first, 10)).toEqual([]);
    let last = -1;
    for (let i = 2; i < 40; i++) {
      run(rt, 99);
      buf.push(makeSnap(rt.state, i), i * 100 + (i % 3) * 40);
      const t = buf.time(i * 100 + 130);
      expect(t).toBeGreaterThanOrEqual(last);
      last = t;
    }
  });
});

it("options are sanitized", () => {
  expect(sanitizeOptions({ minutes: 99 as never, crowd: 72 })).toMatchObject({ minutes: 3, crowd: 72 });
  // 옛 방 설정(24·48개)은 기본값으로
  expect(sanitizeOptions({ crowd: 24 as never })).toMatchObject({ crowd: 54 });
});
