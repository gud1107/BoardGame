import { describe, expect, it } from "vitest";
import { advance, newBody, press, shoved, type Body, type BodyEvent, type Env } from "./body";
import { botRoll, botThink } from "./bot";
import { courseFor, LANE_CLEAR } from "./course";
import { BALL_CD_MS, BALL_WARN_MS, CRASH_MS, RACE_LEN, SHOVE_CD_MS, SILENT_MS, STEP_MS, sanitizeOptions, type GameOptions } from "./data";
import { LocalSled } from "./local";
import { makeSnap, SnapBuffer, stateFromSnap, type Snap } from "./net";
import { applyInput, courseOf, createHost, createMatch, hostStep, roundRanks, runTime, setAway, step, type HostRuntime } from "./sim";
import { mirrorBox } from "./stage";
import { slopeSledStatDetails } from "./stats";

const match = (bots: boolean[], options: Partial<GameOptions> = {}, seed = 5) => createHost(createMatch(seed, bots.map((bot) => ({ bot, level: 6, ride: "wood" as const })), options), botThink, botRoll);
const until = (rt: HostRuntime, ok: () => boolean, max = 60 * 400) => {
  for (let i = 0; i < max && !ok(); i++) step(rt);
  expect(ok()).toBe(true);
};
const wire = (s: Snap): Snap => JSON.parse(JSON.stringify(s));
const env = (over: Partial<Env> = {}): Env => ({ course: courseFor(11, null), finish: null, ride: "wood", others: [], lead: 0, ava: () => -999, balls: [], ...over });
const ride = (b: Body, e: Env, ms: number, steer = 0, from = 0) => {
  const out: BodyEvent[] = [];
  advance(b, from, from + ms, { steer, tuck: false }, e, out);
  return out;
};

describe("비탈길 코스", () => {
  it("같은 씨앗이면 어느 기기에서나 같은 코스", () => {
    const a = courseFor(321, RACE_LEN).between(0, RACE_LEN);
    const spots = [0, 333, 900].map((s) => courseFor(321, RACE_LEN).spot(s));
    // 다른 코스를 잔뜩 만든 뒤에 다시 만들어도 같다
    for (let i = 0; i < 12; i++) courseFor(9000 + i, null).between(0, 2000);
    expect(JSON.stringify(courseFor(321, RACE_LEN).between(0, RACE_LEN))).toBe(JSON.stringify(a));
    expect([0, 333, 900].map((s) => courseFor(321, RACE_LEN).spot(s))).toEqual(spots);
  });

  it("어느 줄에나 지나갈 틈이 있다", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const course = courseFor(seed, null);
      const things = course.between(0, 4000).flatMap((c) => c.things).filter((o) => o.k !== "snowman");
      for (let s = 60; s < 3900; s += 4) {
        const half = course.half(s);
        const row = things.filter((o) => Math.abs(o.s - s) < 2);
        let free = false;
        for (let x = -half; x <= half && !free; x += 0.25) free = row.every((o) => Math.abs(o.x - x) > o.r + 0.6);
        expect(free, `씨앗 ${seed} · ${s}m`).toBe(true);
      }
    }
    expect(LANE_CLEAR).toBeGreaterThan(1.5);
  });

  it("틈 앞에는 늘 점프대가 있다", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const chunks = courseFor(seed, RACE_LEN).between(0, RACE_LEN);
      const ramps = chunks.flatMap((c) => c.ramps);
      const gaps = chunks.flatMap((c) => c.gaps);
      expect(gaps.length).toBeGreaterThan(1);
      for (const g of gaps) expect(ramps.some((r) => r.s + r.len <= g.s + 0.5 && g.s - (r.s + r.len) < 3)).toBe(true);
    }
  });
});

describe("썰매 몰기", () => {
  it("꺾은 쪽으로 가고, 잘게 나눠 굴려도 거의 같은 자리", () => {
    const e = env();
    const a = newBody();
    const b = newBody();
    ride(a, e, 1500, 0.5);
    for (let i = 0; i < 90; i++) ride(b, e, STEP_MS, 0.5, i * STEP_MS);
    expect(a.x).toBeGreaterThan(1);
    expect(b.x).toBeCloseTo(a.x, 1);
    expect(b.s).toBeCloseTo(a.s, 1);
  });

  it("나무에 부딪히면 넘어졌다가 다시 달리고, 잠깐은 또 안 넘어진다", () => {
    const course = courseFor(11, null);
    const tree = course.between(60, 900).flatMap((c) => c.things).find((o) => o.k === "tree" && Math.abs(o.x) < course.half(o.s))!;
    const b = { ...newBody(), s: tree.s - 6, x: tree.x, v: 22 };
    const out = ride(b, env(), 700);
    expect(out.some((q) => q.k === "crash")).toBe(true);
    expect(b.crashes).toBe(1);
    expect(b.downUntil).toBeGreaterThan(CRASH_MS - 1);
    expect(b.v).toBeLessThan(8);
    ride(b, env(), 2000, 0, 700);
    expect(b.crashes).toBe(1);
    expect(b.v).toBeGreaterThan(8);
  });

  it("점프대를 놓치면 틈에 빠지고, 건너편에서 다시 나온다", () => {
    const course = courseFor(11, null);
    const c = course.between(0, 2000).find((q) => q.gaps.length)!;
    const g = c.gaps[0];
    const half = course.half(g.s);
    const x = [half - 1, 1 - half, 0].find((v) => c.ramps.every((r) => Math.abs(r.x - v) > r.half + 0.6))!;
    const b = { ...newBody(), s: g.s - 1, x, v: 22, safeUntil: 1e6 };
    const out = ride(b, env(), 4000);
    expect(out.filter((q) => q.k === "fall")).toHaveLength(1);
    expect(out.some((q) => q.k === "out")).toBe(true);
    expect(b.s).toBeGreaterThan(g.s + g.len);
  });

  it("눈사태에 따라잡히면 묻힌다", () => {
    const b = { ...newBody(), s: 50, v: 10 };
    const out = ride(b, env({ ava: () => 60 }), 100);
    expect(out.at(-1)?.k).toBe("buried");
    expect(b.alive).toBe(false);
  });
});

describe("👊 밀치기 · 🌀 회전", () => {
  const near = (x: number, y = 0) => [{ seat: 1, s: 100, x, y, v: 20, on: true }];
  const at = (over: Partial<Body> = {}): Body => ({ ...newBody(), s: 100, x: 0, v: 20, ...over });

  it("옆에 누가 있으면 그쪽으로 밀고, 공중에 혼자면 돈다", () => {
    expect(press(at(), 1000, near(2))).toMatchObject({ k: "shove", to: 1, dir: 1 });
    expect(press(at({ air: true, y: 3 }), 1000, near(9))).toEqual({ k: "spin" });
    expect(press(at({ air: true, y: 3 }), 1000, near(-2, 3))).toMatchObject({ k: "shove", dir: -1, air: true });
    expect(press(at(), 1000, near(9))?.k).toBe("miss");
  });

  it("쉬는 시간에는 또 못 밀고, 넘어진 동안은 아무것도 못 한다", () => {
    const b = at();
    press(b, 1000, near(2));
    expect(press(b, 1000 + SHOVE_CD_MS - 50, near(2))).toBeNull();
    expect(press(b, 1000 + SHOVE_CD_MS + 1, near(2))?.k).toBe("shove");
    expect(press(at({ downUntil: 2000 }), 1000, near(2))).toBeNull();
  });

  it("비료 포대가 가장 멀리, 빨간 대야가 가장 조금 밀린다 · 웅크리면 덜 밀린다", () => {
    const push = (r: "wood" | "sack" | "basin", over: Partial<Body> = {}) => {
      const b = at(over);
      expect(shoved(b, 5000, 1, 1, r)).toBe(true);
      return b.vx;
    };
    expect(push("sack")).toBeGreaterThan(push("wood"));
    expect(push("wood")).toBeGreaterThan(push("basin"));
    expect(push("wood", { tuck: true })).toBeLessThan(push("wood"));
  });

  it("방장은 멀리 있는 사람을 밀었다는 말을 믿지 않는다", () => {
    const rt = match([false, false], { mode: "race", rounds: 1 });
    until(rt, () => rt.state.phase === "run" && runTime(rt.state) > 2000);
    const [a, b] = rt.state.players;
    b.s = a.s + 60;
    applyInput(rt, 0, { p: { n: 1, to: 1, dir: 1, air: false } });
    expect(a.stats.shoves).toBe(0);
    b.s = a.s;
    b.x = a.x + 1.5;
    b.downUntil = b.fallUntil = 0;
    a.downUntil = a.fallUntil = 0;
    applyInput(rt, 0, { p: { n: 2, to: 1, dir: 1, air: false } });
    applyInput(rt, 0, { p: { n: 2, to: 1, dir: 1, air: false } });
    expect(a.stats.shoves).toBe(1);
    expect(rt.state.events.filter((e) => e.k === "shove" && e.by === 0)).toHaveLength(1);
  });
});

describe("방장 시계", () => {
  it("이상한 옵션은 기본값으로", () => {
    expect(sanitizeOptions({ mode: "x" as never, rounds: 9 as never })).toEqual(sanitizeOptions({}));
  });

  it("너무 멀리 갔다는 소식은 깎고, 지난 판 소식은 버린다", () => {
    const rt = match([false, true], { mode: "race", rounds: 1 });
    until(rt, () => runTime(rt.state) > 900);
    const p = rt.state.players[0];
    const from = p.s;
    const b = { ...newBody(), s: 1300, v: 900, crashes: 50, snacks: 500 };
    applyInput(rt, 0, { r: { round: 1, fix: p.fix, at: 1000, b } });
    expect(p.s).toBeLessThan(from + 60);
    expect(p.v).toBeLessThanOrEqual(45);
    expect(p.snacks).toBeLessThanOrEqual(8);
    const s = p.s;
    applyInput(rt, 0, { r: { round: 0, fix: p.fix, at: 1200, b: { ...b, s: s + 20 } } });
    expect(p.s).toBe(s);
    // 산장 근처에도 못 갔는데 도착했다는 소식
    applyInput(rt, 0, { r: { round: 1, fix: p.fix, at: 1200, b: { ...b, s: s + 5, doneAt: 1100 } } });
    expect(p.doneAt).toBe(0);
  });

  it("숫자가 아닌 소식에도 판이 망가지지 않는다", () => {
    const rt = match([false, true], { mode: "race", rounds: 1 });
    until(rt, () => runTime(rt.state) > 900);
    const bad = { ...newBody(), s: NaN, x: Infinity, v: "9" as unknown as number, y: null as unknown as number };
    applyInput(rt, 0, { r: { round: 1, fix: 0, at: 1000, b: bad } });
    applyInput(rt, 0, { p: { n: NaN, to: 1, dir: 1 }, o: { n: 1, x: NaN }, h: { n: 1, by: 99 } } as never);
    const p = rt.state.players[0];
    for (const k of ["s", "x", "y", "v"] as const) expect(Number.isFinite(p[k])).toBe(true);
    until(rt, () => rt.state.phase === "gameOver");
  });

  it("소식이 끊긴 썰매는 방장이 대신 몰아 판이 멈추지 않는다", () => {
    const rt = match([false, true], { mode: "race", rounds: 1 });
    until(rt, () => runTime(rt.state) > SILENT_MS + 200);
    expect(rt.state.players[0].fix).toBeGreaterThan(0);
    expect(rt.state.players[0].s).toBeGreaterThan(5);
    until(rt, () => rt.state.phase === "gameOver");
  });

  it("묻힌 사람만 눈덩이를, 쉬는 시간마다 한 번", () => {
    const rt = match([false, true, true], { mode: "last", rounds: 1 });
    until(rt, () => runTime(rt.state) > 1000);
    const p = rt.state.players[0];
    applyInput(rt, 0, { o: { n: 1, x: 0 } });
    expect(rt.state.balls).toHaveLength(0);
    p.alive = false;
    p.deadAt = runTime(rt.state);
    applyInput(rt, 0, { o: { n: 2, x: 99 } });
    expect(rt.state.balls).toHaveLength(1);
    expect(Math.abs(rt.state.balls[0].x)).toBeLessThan(12);
    expect(rt.state.balls[0].t).toBeGreaterThanOrEqual(Math.round(runTime(rt.state) + BALL_WARN_MS) - 1);
    applyInput(rt, 0, { o: { n: 3, x: 0 } });
    expect(rt.state.balls).toHaveLength(1);
    expect(p.ballCd).toBeCloseTo(runTime(rt.state) + BALL_CD_MS, 0);
  });

  it("순위: 경주는 빨리 도착한 순 → 멀리 간 순, 마지막 썰매는 오래 버틴 순", () => {
    const rt = match([true, true, true], { mode: "race" });
    const [a, b, c] = rt.state.players;
    Object.assign(a, { s: 900, alive: false, deadAt: 60000 });
    Object.assign(b, { s: 1400, doneAt: 58000 });
    Object.assign(c, { s: 1400, doneAt: 55000 });
    expect(roundRanks(rt.state)).toEqual([3, 2, 1]);
    rt.state.options.mode = "last";
    Object.assign(a, { doneAt: 0, alive: false, deadAt: 60000 });
    Object.assign(b, { doneAt: 0, alive: false, deadAt: 30000 });
    Object.assign(c, { doneAt: 0, alive: true });
    expect(roundRanks(rt.state)).toEqual([2, 3, 1]);
  });
});

describe("온라인", () => {
  it("자리를 비우면 AI가 잇고, 돌아오면 돌려받는다", () => {
    const rt = match([false, true], { mode: "race", rounds: 1 });
    until(rt, () => runTime(rt.state) > 500);
    const p = rt.state.players[0];
    const fix = p.fix;
    setAway(rt, 0, true);
    expect(p).toMatchObject({ bot: true, away: true });
    until(rt, () => runTime(rt.state) > 3000);
    expect(p.s).toBeGreaterThan(30);
    setAway(rt, 0, false);
    expect(p).toMatchObject({ bot: false, away: false });
    expect(p.fix).toBe(fix + 2);
  });

  it("스냅샷으로 판을 이어받아도 끝까지 간다", () => {
    const rt = match([true, true, true], { mode: "race", rounds: 2 });
    until(rt, () => runTime(rt.state) > 20_000);
    const next = createHost(stateFromSnap(wire(makeSnap(rt.state, 9))), botThink, botRoll);
    expect(courseOf(next.state)).toBe(courseOf(rt.state));
    until(next, () => next.state.phase === "gameOver");
    expect(next.state.history).toHaveLength(2);
  });

  it("8명 스냅샷은 8KB를 넘지 않고, 눈사태와 썰매가 뒤로 가지 않는다", () => {
    const rt = match(Array(8).fill(true), { mode: "race", rounds: 1 });
    const buf = new SnapBuffer();
    let seq = 0;
    let now = 0;
    let size = 0;
    let ava = -99;
    let s = -99;
    while (runTime(rt.state) < 15_000) {
      hostStep(rt, 100);
      now += 100;
      const snap = wire(makeSnap(rt.state, ++seq));
      size = Math.max(size, JSON.stringify(snap).length);
      // 0~120ms 들쭉날쭉한 배달
      buf.push(snap, now + (seq % 4) * 40);
      if (runTime(rt.state) < 200) continue;
      const a = buf.avalanche(now + 130);
      const q = buf.pose(3, now + 130)!;
      expect(a).toBeGreaterThan(ava - 0.5);
      expect(q.s).toBeGreaterThan(s - 0.5);
      ava = a;
      s = q.s;
    }
    expect(size).toBeLessThan(8192);
  });

  it("내 기기가 굴린 썰매와 방장이 받은 썰매가 같다", () => {
    const rt = match([false, true], { mode: "race", rounds: 1 });
    const buf = new SnapBuffer();
    const me = new LocalSled();
    let seq = 0;
    let now = 0;
    while (runTime(rt.state) < 6000) {
      hostStep(rt, 50);
      now += 50;
      const snap = wire(makeSnap(rt.state, ++seq));
      buf.push(snap, now);
      me.sync(snap, 0);
      me.update(snap, 0, buf, now, { steer: Math.sin(now / 700) * 0.6, tuck: false });
      applyInput(rt, 0, { r: me.report(snap) });
    }
    const p = rt.state.players[0];
    expect(p.fix).toBe(0);
    expect(p.s).toBeCloseTo(me.body.s, 1);
    expect(p.x).toBeCloseTo(me.body.x, 1);
    expect(p.s).toBeGreaterThan(80);
  });
});

describe("기록 · 화면", () => {
  it("모드마다 맞는 칸에 적힌다", () => {
    const solo = match([true], { mode: "endless" });
    until(solo, () => solo.state.phase === "gameOver", 60 * 900);
    const a = slopeSledStatDetails(solo.state, 0);
    expect(a.maxEndless).toBe(a.meters);
    expect(a.maxEndless).toBeGreaterThan(100);
    expect(a.partyGames).toBeUndefined();
    const race = match([true, true], { mode: "race", rounds: 2 });
    until(race, () => race.state.phase === "gameOver");
    const b = slopeSledStatDetails(race.state, 0);
    expect(b.partyGames).toBe(1);
    expect(b.meters).toBe(race.state.history.reduce((n, h) => n + h.dist[0], 0));
    expect(b.maxEndless).toBeUndefined();
    expect(slopeSledStatDetails(race.state, 7)).toEqual({});
  });

  it("뒤 화면은 가로로 든 폰에서 높이의 1/4쯤만 쓴다", () => {
    expect(mirrorBox(820, 300).height).toBeLessThanOrEqual(75);
    expect(mirrorBox(1126, 670).width).toBe(250);
    expect(mirrorBox(366, 607).width).toBe(130);
  });
});
