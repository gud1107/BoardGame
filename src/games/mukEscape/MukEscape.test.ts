import { describe, expect, it } from "vitest";
import { advance, moveBody, newBody, strike, touchAcorn, type BodyEvent } from "./body";
import { botChef, botThink } from "./bot";
import { ACORN_GAIN, BOARD_HALF, CHARGE_MAX, DEAD_PCT, HEATS, MUK_W, REVENGE_CD_MS, RUN_MS, SECTIONS, STEP_MS, sanitizeOptions, type Cut, type GameOptions } from "./data";
import { FULL_POLY, area, cutPoly, extentX, grow, pctOf } from "./geom";
import { SnapBuffer, isSnap, makeSnap, stateFromSnap } from "./net";
import { LocalMuk } from "./local";
import { buildScript } from "./pattern";
import { applyInput, createHost, createMatch, mukPoints, placeCut, runTime, setAway, step, type HostRuntime, type Report } from "./sim";
import { mukEscapeStatDetails } from "./stats";

const cutAt = (x: number, a = 0, more: Partial<Cut> = {}): Cut => ({ id: 1, t: 1000, warn: 800, x, z: 0, a, half: 4.6, kind: "slice", ...more });
const start = (seats: { bot: boolean; level: number }[], o: Partial<GameOptions> = {}, seed = 7) => createHost(createMatch(seed, seats, o), botThink, botChef);
const until = (rt: HostRuntime, f: () => boolean, max = 60 * 60 * 20) => {
  let n = 0;
  while (!f() && n++ < max) step(rt);
  expect(n).toBeLessThan(max);
};
const HUMAN = { bot: false, level: 5 };
const BOT = { bot: true, level: 5 };
const report = (rt: HostRuntime, seat: number, more: Partial<Report> = {}): Report => {
  const p = rt.state.players[seat];
  return { round: rt.state.round, fix: p.fix, at: runTime(rt.state), x: p.x, v: 0, poly: [...p.poly], alive: p.alive, deadAt: 0, hits: p.hits, close: p.close, acorns: p.acorns, by: -1, ...more };
};

describe("칼질 기하", () => {
  it("한가운데를 베면 반쯤, 가장자리를 베면 조금 잃고 큰 쪽이 남는다", () => {
    const mid = cutPoly(FULL_POLY, 0, cutAt(0))!;
    expect(mid.lost).toBeGreaterThan(48);
    expect(mid.lost).toBeLessThan(56);
    const edge = cutPoly(FULL_POLY, 0, cutAt(0.5))!;
    expect(edge.lost).toBeLessThan(20);
    expect(edge.dx).toBeLessThan(0);
    expect(edge.side).toBe(1);
  });
  it("남은 조각과 떨어진 조각의 넓이 합은 원래보다 칼날만큼만 작다", () => {
    for (let i = 0; i < 60; i++) {
      const a = -1 + (i / 59) * 2;
      const r = cutPoly(FULL_POLY, 0.2, cutAt(0.3, a));
      if (!r) continue;
      const lostToBlade = area(FULL_POLY) - area(r.poly) - (r.piece.length ? area(r.piece) : 0);
      expect(lostToBlade).toBeGreaterThanOrEqual(-1e-6);
      expect(lostToBlade).toBeLessThan(0.3);
      expect(area(r.poly)).toBeGreaterThanOrEqual((r.piece.length ? area(r.piece) : 0) - 1e-9);
    }
  });
  it("살짝 스치면 안 베이고, 옆으로 비켜난 선분은 닿지 않는다", () => {
    expect(cutPoly(FULL_POLY, 0, cutAt(MUK_W / 2 + 0.02))).toBeNull();
    expect(cutPoly(FULL_POLY, 0, cutAt(0, 0, { z: -3, half: 1 }))).toBeNull();
  });
  it("아무리 잘라도 점이 불어나지 않고 도토리는 100%를 넘기지 않는다", () => {
    let p = [...FULL_POLY];
    for (let i = 0; i < 40; i++) {
      const r = cutPoly(p, 0, cutAt((i % 2 ? 1 : -1) * extentX(p)[1] * 0.8, ((i * 7) % 11) / 6 - 0.9));
      if (r?.poly.length) p = r.poly;
      expect(p.length).toBeLessThan(40);
      const g = grow(p, 6);
      expect(pctOf(g)).toBeLessThanOrEqual(100.01);
      expect(pctOf(g)).toBeGreaterThan(pctOf(p) - 1e-6);
      expect(extentX(g)[1] - extentX(g)[0]).toBeLessThan(MUK_W * 1.1);
      p = g;
    }
  });
});

describe("할머니의 칼질 순서", () => {
  it("같은 씨앗이면 같은 칼질, 시각 순서", () => {
    expect(buildScript(5, "spicy")).toEqual(buildScript(5, "spicy"));
    const c = buildScript(5, "fire", true).cuts;
    for (let i = 1; i < c.length; i++) expect(c[i].t).toBeGreaterThanOrEqual(c[i - 1].t);
  });
  it("어떤 판이든 한 번도 안 베이고 완주하는 길이 있다", () => {
    for (const heat of HEATS)
      for (let seed = 1; seed <= 40; seed++) {
        const s = buildScript(seed * 97, heat, seed % 4 === 0);
        const b = newBody();
        const out: BodyEvent[] = [];
        let from = 0;
        for (const p of s.path) {
          advance(b, from, p.t + 1, { dir: 0, target: p.x }, s.cuts, [], out);
          from = p.t + 1;
        }
        expect(out.filter((e) => e.k === "hit"), `${heat} ${seed}`).toHaveLength(0);
      }
  });
  it("한자리에 가만히 있으면 어디든 묵사발이 된다", () => {
    for (let seed = 1; seed <= 12; seed++)
      for (let k = 0; k <= 8; k++) {
        const s = buildScript(seed * 131, "spicy");
        const b = newBody();
        b.x = -2.35 + (k / 8) * 4.7;
        advance(b, 0, RUN_MS, { dir: 0, target: null }, s.cuts, [], []);
        expect(b.alive, `seed ${seed} x ${b.x}`).toBe(false);
      }
  });
  it("헛칼은 헛칼 토막과 난도질에만, 여섯 토막이 모두 나온다", () => {
    const s = buildScript(11, "spicy");
    expect(s.cuts.filter((c) => c.fake).every((c) => c.t >= 40_000)).toBe(true);
    expect(s.cuts.some((c) => c.fake)).toBe(true);
    for (let i = 0; i < SECTIONS.length; i++) expect(s.cuts.some((c) => Math.floor(c.t / 10_000) === i)).toBe(true);
  });
});

describe("묵 한 덩이", () => {
  it("도마 밖으로 나가지 않고, 잘려서 얇아지면 더 끝까지 간다", () => {
    const b = newBody();
    for (let i = 0; i < 120; i++) moveBody(b, { dir: 1, target: null }, 1 / 60);
    expect(b.x).toBeCloseTo(BOARD_HALF - MUK_W / 2, 5);
    b.x = 0;
    strike(b, cutAt(0), []);
    for (let i = 0; i < 120; i++) moveBody(b, { dir: 1, target: null }, 1 / 60);
    expect(b.x).toBeGreaterThan(BOARD_HALF - MUK_W / 2 + 0.2);
  });
  it("헛칼엔 안 베이고, 10% 아래로 떨어지면 묵사발", () => {
    const b = newBody();
    const out: BodyEvent[] = [];
    strike(b, cutAt(0, 0, { fake: true }), out);
    expect(b.pct).toBe(100);
    for (let i = 0; i < 9 && b.alive; i++) strike(b, cutAt(b.x), out);
    expect(b.alive).toBe(false);
    expect(b.pct).toBeLessThan(DEAD_PCT);
    expect(out[out.length - 1].k).toBe("ko");
  });
  it("도토리를 먹으면 자란다", () => {
    const b = newBody();
    strike(b, cutAt(0), []);
    const was = b.pct;
    touchAcorn(b, { id: 1, t: 0, x: b.x + 0.3 }, []);
    expect(b.pct).toBeCloseTo(was + ACORN_GAIN, 1);
    touchAcorn(b, { id: 2, t: 0, x: b.x + 2 }, []);
    expect(b.acorns).toBe(1);
  });
});

describe("방장의 판", () => {
  it("이상한 옵션은 기본값으로", () => {
    expect(sanitizeOptions({ mode: "x" as never, rounds: 9 as never, heat: "z" as never })).toEqual({ mode: "race", heat: "spicy", rounds: 2, revenge: true });
    expect(sanitizeOptions({ mode: "chef" }).revenge).toBe(false);
  });
  it("사람의 소식을 그대로 받되, 도토리 없이 커지거나 끝난 판의 소식은 안 받는다", () => {
    const rt = start([HUMAN, HUMAN]);
    until(rt, () => rt.state.phase === "run");
    for (let i = 0; i < 20; i++) step(rt);
    const p = rt.state.players[0];
    const small = cutPoly(FULL_POLY, 0, cutAt(0.3))!.poly;
    applyInput(rt, 0, { r: report(rt, 0, { poly: small, hits: 1, x: 1 }) });
    expect(p.pct).toBeCloseTo(pctOf(small), 3);
    expect(p.x).toBe(1);
    step(rt);
    applyInput(rt, 0, { r: report(rt, 0, { poly: [...FULL_POLY] }) });
    expect(p.pct).toBeLessThan(pctOf(small) + 1);
    applyInput(rt, 0, { r: report(rt, 0, { round: 9, x: 2 }) });
    expect(p.x).toBe(1);
    applyInput(rt, 0, { r: report(rt, 0, { x: NaN, poly: [NaN, 1, 2, "a" as never] }) });
    expect(Number.isFinite(p.x) && Number.isFinite(p.pct)).toBe(true);
  });
  it("소식이 끊긴 사람은 방장이 대신 판정하고, 예전 번호의 소식은 버린다", () => {
    const rt = start([HUMAN, BOT]);
    until(rt, () => rt.state.phase === "run");
    const old = report(rt, 0);
    until(rt, () => rt.state.players[0].fix > 0);
    expect(runTime(rt.state)).toBeLessThan(2000);
    applyInput(rt, 0, { r: { ...old, at: runTime(rt.state), x: 2 } });
    expect(rt.state.players[0].x).not.toBe(2);
    until(rt, () => !rt.state.players[0].alive);
  });
  it("주방장은 기운만큼만 칼을 놓고, 모두 한 번씩 주방장이 된다", () => {
    const rt = start([HUMAN, HUMAN, HUMAN], { mode: "chef", rounds: 1 });
    expect(rt.state.rounds).toBe(3);
    const chefs = new Set<number>();
    until(rt, () => rt.state.phase === "run");
    let n = 0;
    for (let i = 0; i < 60; i++) {
      if (placeCut(rt, rt.state.chef, { kind: "slice", x: 0, z: 0, a: 0 })) n++;
      step(rt);
    }
    expect(n).toBeGreaterThanOrEqual(CHARGE_MAX);
    expect(n).toBeLessThanOrEqual(CHARGE_MAX + 1);
    const other = (rt.state.chef + 1) % 3;
    expect(placeCut(rt, other, { kind: "slice", x: 0, z: 0, a: 0 })).toBe(false);
    until(rt, () => {
      chefs.add(rt.state.chef);
      return rt.state.phase === "gameOver";
    });
    expect(chefs.size).toBe(3);
    expect(rt.state.history).toHaveLength(3);
  });
  it("묵사발이 된 사람만 복수의 칼을, 5초에 한 번", () => {
    const rt = start([HUMAN, HUMAN]);
    until(rt, () => rt.state.phase === "run");
    expect(placeCut(rt, 0, { kind: "slice", x: 0, z: 0, a: 0 })).toBe(false);
    rt.state.players[0].alive = false;
    expect(placeCut(rt, 0, { kind: "grid", x: 0, z: 0, a: 0 })).toBe(true);
    expect(rt.state.hand).toHaveLength(1);
    expect(placeCut(rt, 0, { kind: "slice", x: 0, z: 0, a: 0 })).toBe(false);
    expect(rt.state.players[0].cutCdAt).toBeGreaterThan(REVENGE_CD_MS - 100);
  });
  it("완주한 사람은 늘 묵사발보다 점수가 높다", () => {
    expect(mukPoints({ alive: true, pct: 10.2, deadAt: 0 }, RUN_MS)).toBeGreaterThan(mukPoints({ alive: false, pct: 9, deadAt: RUN_MS }, RUN_MS));
  });
  it("자리를 비우면 AI가 잇고, 돌아오면 돌려받는다", () => {
    const rt = start([HUMAN, BOT]);
    until(rt, () => rt.state.phase === "run");
    setAway(rt, 0, true);
    expect(rt.state.players[0].bot).toBe(true);
    for (let i = 0; i < 120; i++) step(rt);
    setAway(rt, 0, false);
    expect(rt.state.players[0]).toMatchObject({ bot: false, away: false, fix: 2 });
    setAway(rt, 1, true);
    expect(rt.state.players[1].away).toBe(false);
  });
});

describe("스냅샷과 내 묵", () => {
  it("스냅샷으로 판을 이어받아도 끝까지 간다", () => {
    const rt = start([BOT, BOT, BOT], { mode: "chef", rounds: 1 });
    until(rt, () => rt.state.phase === "run");
    for (let i = 0; i < 400; i++) step(rt);
    const snap = JSON.parse(JSON.stringify(makeSnap(rt.state, 3)));
    expect(isSnap(snap)).toBe(true);
    const rt2 = createHost(stateFromSnap(snap), botThink, botChef);
    until(rt2, () => rt2.state.phase === "gameOver");
    expect(rt2.state.ranks).toHaveLength(3);
    expect(JSON.stringify(snap).length).toBeLessThan(9000);
  });
  it("내 기기가 굴린 묵과 방장이 받은 묵이 같다 · 방장이 고치면 따라간다", () => {
    const rt = start([HUMAN, BOT]);
    const buf = new SnapBuffer();
    const me = new LocalMuk();
    let seq = 0;
    let now = 1000;
    const tick = (feed: boolean) => {
      now += STEP_MS;
      step(rt);
      if (seq++ % 6 === 0) buf.push(makeSnap(rt.state, seq), now);
      const cur = buf.latest()!;
      me.sync(cur, 0);
      me.update(cur, buf.hostNow(now) - cur.runAt, { dir: Math.sin(now / 400), target: null });
      if (feed) applyInput(rt, 0, { r: me.report(cur) });
    };
    while (runTime(rt.state) < 14_000) tick(true);
    expect(rt.state.players[0].fix).toBe(0);
    expect(rt.state.players[0].pct).toBeCloseTo(me.body.pct, 0);
    expect(me.body.hits).toBeGreaterThan(0);
    const fix = me.fix;
    const until2 = runTime(rt.state) + 2600;
    while (runTime(rt.state) < until2) tick(false);
    expect(me.fix).toBeGreaterThan(fix);
  });
});

describe("전적", () => {
  it("모드마다 맞는 칸에 적힌다", () => {
    const solo = start([{ bot: true, level: 10 }], { mode: "solo", heat: "mild" });
    until(solo, () => solo.state.phase === "gameOver");
    const d = mukEscapeStatDetails(solo.state, 0);
    expect(d.soloRuns).toBe(1);
    expect(d.partyGames).toBeUndefined();
    const race = start([BOT, BOT], { rounds: 1 });
    until(race, () => race.state.phase === "gameOver");
    expect(mukEscapeStatDetails(race.state, 1).partyGames).toBe(1);
  });
});
