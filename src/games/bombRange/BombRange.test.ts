import { describe, expect, it } from "vitest";
import { botThink } from "./bot";
import { BOSS_BOOM_LIVES, CRITICAL_MS, DIFF, FLOOR, FREEZE_MS, H, MAG, STEP_MS, TARGETS, TWIN_WINDOW_MS, W, WRONG_WIRE_MS } from "./data";
import { SnapBuffer, isSnap, makeSnap, stateFromSnap } from "./net";
import { applyInput, createHost, createMatch, fuseAt, pickAt, setAway, shoot, step, targetPos, type HostRuntime, type MatchState, type Path, type Target } from "./sim";
import { bombRangeStatDetails } from "./stats";

function run(rt: HostRuntime, ms: number) {
  const n = Math.round(ms / STEP_MS);
  for (let i = 0; i < n; i++) step(rt);
}

/** 사람 n명, 놀이 단계까지 (자동 생성은 지운다) */
function playing(n = 1, opts = {}): { s: MatchState; rt: HostRuntime } {
  const s = createMatch(42, Array.from({ length: n }, () => ({ bot: false, level: 5 })), opts);
  const rt = createHost(s, botThink);
  run(rt, 2700);
  expect(s.phase).toBe("play");
  s.schedule = [];
  s.targets = [];
  return { s, rt };
}

const still = (x: number, y: number): Path => ({ x0: x, y0: y, vx: 0, vy: 0, g: 0, ax: 0, ay: 0, wf: 0, ph: 0, floorAfter: -1, keepIn: false });

function put(s: MatchState, kind: Target["kind"], x: number, y: number, fuse = 5000, extra: Partial<Target> = {}): Target {
  const tg: Target = { id: s.nextId++, kind, born: s.t, path: still(x, y), hp: TARGETS[kind].hp, fuse, fuseMax: fuse, crit: 0, pair: -1, primedAt: 0, primedBy: -1, wire: -1, slot: -1, hitBy: [], ...extra };
  s.targets.push(tg);
  return tg;
}

const fire = (rt: HostRuntime, seat: number, tg: Target, at = rt.state.t) => {
  const p = targetPos(rt.state, tg, at);
  shoot(rt, seat, p.x, p.y, at, tg.id);
};

describe("시한폭탄 사격장 규칙", () => {
  it("소개 뒤 첫 웨이브가 시작되고 첫 표적은 평범한 폭탄", () => {
    const s = createMatch(1, [{ bot: false, level: 5 }]);
    const rt = createHost(s);
    expect(s.phase).toBe("intro");
    run(rt, 2700);
    expect(s.phase).toBe("play");
    expect(s.schedule[0].kind).toBe("bomb");
    expect(s.lives).toBe(DIFF.normal.lives);
  });

  it("폭탄 경로는 터질 때까지 화면 밖으로 안 나가고 바닥 아래로 안 내려간다", () => {
    for (let seed = 1; seed < 40; seed++) {
      const s = createMatch(seed, [{ bot: false, level: 5 }, { bot: false, level: 5 }], { stages: 3 });
      const rt = createHost(s);
      run(rt, 2700);
      run(rt, 6000);
      for (const tg of s.targets) {
        if (tg.kind === "civ" || tg.kind === "clock" || tg.kind === "med" || tg.kind === "blast") continue;
        const r = TARGETS[tg.kind].r;
        for (let dt = 800; dt < tg.fuseMax + 2000; dt += 100) {
          const p = targetPos(s, tg, tg.born + dt);
          expect(p.x).toBeGreaterThanOrEqual(r);
          expect(p.x).toBeLessThanOrEqual(W - r);
          if (dt > 1500) expect(p.y).toBeLessThanOrEqual(FLOOR - r + 0.01);
          if (dt > 1500) expect(p.y).toBeGreaterThan(-r);
        }
      }
    }
  });

  it("시간이 0이 되면 잠깐 깜빡인 뒤 터져 목숨 −1, 그 틈에 맞히면 해체", () => {
    const { s, rt } = playing();
    const a = put(s, "bomb", 200, 200, 500);
    const b = put(s, "bomb", 400, 200, 500);
    run(rt, 520);
    expect(a.crit).toBeGreaterThan(0);
    expect(s.targets).toContain(a);
    fire(rt, 0, a);
    expect(s.targets).not.toContain(a);
    expect(s.players[0].stats.clutch).toBe(1);
    run(rt, CRITICAL_MS + 50);
    expect(s.targets).not.toContain(b);
    expect(s.lives).toBe(DIFF.normal.lives - 1);
  });

  it("풍선 친구를 쏘면 목숨 −1 · −300점 · 연속 명중 끊김", () => {
    const { s, rt } = playing();
    const bomb = put(s, "bomb", 100, 100);
    fire(rt, 0, bomb);
    expect(s.players[0].combo).toBe(1);
    const civ = put(s, "civ", 300, 200, 0);
    fire(rt, 0, civ);
    expect(s.lives).toBe(DIFF.normal.lives - 1);
    expect(s.players[0].combo).toBe(0);
    expect(s.players[0].stats.civHits).toBe(1);
    expect(s.players[0].score).toBe(100 - 300);
  });

  it("목숨이 0이 되면 작전 실패 · 모두 2등", () => {
    const { s, rt } = playing(2);
    for (let i = 0; i < DIFF.normal.lives; i++) fire(rt, 0, put(s, "civ", 300, 200, 0));
    expect(s.phase).toBe("gameOver");
    expect(s.result).toBe("fail");
    expect(s.ranks).toEqual([2, 2]);
  });

  it("장갑 폭탄은 세 발", () => {
    const { s, rt } = playing();
    const a = put(s, "armor", 300, 200);
    fire(rt, 0, a);
    fire(rt, 0, a);
    expect(a.hp).toBe(1);
    expect(s.targets).toContain(a);
    fire(rt, 0, a);
    expect(s.targets).not.toContain(a);
  });

  it("분열 폭탄은 맞히면 꼬마 폭탄 2개", () => {
    const { s, rt } = playing();
    fire(rt, 0, put(s, "cluster", 300, 200));
    const minis = s.targets.filter((q) => q.kind === "mini");
    expect(minis).toHaveLength(2);
    for (const m of minis) expect(m.fuse).toBeGreaterThan(3000);
  });

  it("쌍둥이: 짝을 0.9초 안에 맞히면 해체, 늦으면 다시 잠긴다", () => {
    const { s, rt } = playing(2);
    const a = put(s, "twin", 150, 200);
    const b = put(s, "twin", 450, 200, 5000, { pair: a.id });
    a.pair = b.id;
    fire(rt, 0, a);
    expect(a.primedAt).toBeGreaterThan(0);
    run(rt, TWIN_WINDOW_MS + 100);
    expect(a.primedAt).toBe(0);
    expect(s.targets).toContain(a);
    fire(rt, 0, a);
    run(rt, 300);
    fire(rt, 1, b);
    expect(s.targets.filter((q) => q.kind === "twin")).toHaveLength(0);
    expect(s.players[0].stats.twins).toBe(1);
    expect(s.players[1].stats.twins).toBe(1);
  });

  it("쌍둥이 하나가 터지면 짝도 함께 사라지고 목숨은 1개만", () => {
    const { s, rt } = playing();
    const a = put(s, "twin", 150, 200, 300);
    const b = put(s, "twin", 450, 200, 300, { pair: a.id });
    a.pair = b.id;
    run(rt, 300 + CRITICAL_MS + 50);
    expect(s.targets).toHaveLength(0);
    expect(s.lives).toBe(DIFF.normal.lives - 1);
  });

  it("⏱️ 시계는 폭탄 시간을 멈춘다 (손님 계산도 같다)", () => {
    const { s, rt } = playing();
    const bomb = put(s, "bomb", 100, 100, 4000);
    fire(rt, 0, put(s, "clock", 300, 200, 0));
    run(rt, 1000);
    expect(bomb.fuse).toBeCloseTo(4000, -1);
    expect(fuseAt(s, bomb, s.t + 500)).toBeCloseTo(4000, -1);
    run(rt, FREEZE_MS);
    expect(bomb.fuse).toBeLessThan(4000);
    expect(fuseAt(s, bomb, s.t + 500)).toBeCloseTo(bomb.fuse - 500, -1);
  });

  it("💥 폭발탄은 둘레 폭탄을 해체하지만 풍선 친구는 안전", () => {
    const { s, rt } = playing();
    fire(rt, 0, put(s, "blast", 500, 100, 0));
    expect(s.players[0].blast).toBe(4);
    const a = put(s, "bomb", 300, 200);
    put(s, "bomb", 340, 210);
    const civ = put(s, "civ", 300, 250, 0);
    fire(rt, 0, a);
    expect(s.targets.filter((q) => q.kind === "bomb")).toHaveLength(0);
    expect(s.targets).toContain(civ);
    expect(s.lives).toBe(DIFF.normal.lives);
  });

  it("되감기: 손님 화면의 과거 시각으로 맞힌 건 맞힌 것 · 남이 먼저 해체한 건 '늦음'", () => {
    const { s, rt } = playing(2);
    const mover = put(s, "bomb", 100, 200, 8000);
    mover.path.vx = 300;
    run(rt, 200);
    const past = s.t - 200;
    const was = targetPos(s, mover, past);
    shoot(rt, 1, was.x, was.y, past, mover.id);
    expect(s.targets).not.toContain(mover);
    const b = put(s, "bomb", 300, 300);
    fire(rt, 1, b);
    expect(s.players[1].combo).toBe(2);
    shoot(rt, 0, 50, 50, s.t, -1);
    expect(s.players[0].combo).toBe(0);
    s.players[0].combo = 3;
    shoot(rt, 0, 300, 300, s.t, b.id);
    expect(s.players[0].combo).toBe(3);
  });

  it("엉뚱한 자리를 맞혔다고 우기면 받지 않는다", () => {
    const { s, rt } = playing();
    const a = put(s, "bomb", 100, 100);
    shoot(rt, 0, 500, 400, s.t, a.id);
    expect(s.targets).toContain(a);
  });

  it("같은 발사 번호는 한 번만 · 연사 한도", () => {
    const { s, rt } = playing();
    const a = put(s, "armor", 300, 200);
    const shot = { n: 1, x: 300, y: 200, at: s.t, tid: a.id, touch: false };
    applyInput(rt, 0, { ax: 300, ay: 200, shots: [shot] });
    applyInput(rt, 0, { ax: 300, ay: 200, shots: [shot] });
    expect(a.hp).toBe(2);
    applyInput(rt, 0, { ax: 300, ay: 200, shots: [{ ...shot, n: 2, at: s.t + 10 }] });
    expect(a.hp).toBe(2);
    run(rt, 200);
    applyInput(rt, 0, { ax: 300, ay: 200, shots: [{ ...shot, n: 3, at: s.t }] });
    expect(a.hp).toBe(1);
  });

  it("보스: 순서대로 끊으면 해체, 틀리면 −4초, 시간이 다 되면 목숨 −2 후 다시 감김", () => {
    const { s, rt } = playing();
    s.wave = 2;
    s.seg = "break";
    s.segEnd = s.t;
    run(rt, 100);
    expect(s.seg).toBe("warn");
    run(rt, 2400);
    expect(s.seg).toBe("boss");
    const boss = s.boss!;
    expect(boss.order).toHaveLength(3);
    run(rt, 1000);
    s.schedule = [];
    s.targets = s.targets.filter((q) => q.kind === "wire");
    const wire = (look: number) => s.targets.find((q) => q.kind === "wire" && q.wire === look)!;
    const before = boss.fuse;
    rt.state.players[0].combo = 0;
    fire(rt, 0, wire(boss.order[1]));
    expect(boss.fuse).toBeCloseTo(before - WRONG_WIRE_MS, -2);
    expect(boss.cut).toBe(0);
    // 시간 다 쓰기
    boss.fuse = 10;
    run(rt, CRITICAL_MS + 100);
    expect(s.lives).toBe(DIFF.normal.lives - BOSS_BOOM_LIVES);
    expect(boss.fuse).toBe(boss.fuseMax);
    expect(s.targets.filter((q) => q.kind === "wire")).toHaveLength(3);
    run(rt, 1700);
    s.schedule = [];
    s.targets = s.targets.filter((q) => q.kind === "wire");
    for (const look of [...boss.order]) fire(rt, 0, wire(look));
    expect(s.phase).toBe("stageClear");
    expect(s.history).toHaveLength(1);
    expect(s.players[0].stats.lastCuts).toBe(1);
  });

  it("1 스테이지 판은 보스를 해체하면 작전 성공", () => {
    const { s, rt } = playing(1, { stages: 1 });
    s.wave = 2;
    s.seg = "break";
    s.segEnd = s.t;
    run(rt, 2600);
    run(rt, 1000);
    s.targets = s.targets.filter((q) => q.kind === "wire");
    s.schedule = [{ at: s.t + 99999, kind: "bomb" }];
    for (const look of [...s.boss!.order]) fire(rt, 0, s.targets.find((q) => q.wire === look)!);
    run(rt, 4000);
    expect(s.result).toBe("clear");
    expect(s.ranks).toEqual([1]);
    const d = bombRangeStatDetails(s, 0);
    expect(d.clears).toBe(1);
    expect(d.perfectClears).toBe(1);
    expect(d.wires).toBe(3);
  });

  it("다시 감는 동안 전선은 못 맞힌다", () => {
    const { s, rt } = playing();
    s.wave = 2;
    s.seg = "break";
    s.segEnd = s.t;
    run(rt, 2600);
    const w = s.targets.find((q) => q.kind === "wire")!;
    const p = targetPos(s, w, s.t);
    expect(pickAt(s, p.x, p.y, s.t)).toBeNull();
  });

  it("나간 사람은 AI가 대신 쏘고, 돌아오면 돌려받는다", () => {
    const { s, rt } = playing(2);
    setAway(rt, 1, true);
    expect(s.players[1].bot).toBe(true);
    put(s, "bomb", 320, 200, 9000);
    run(rt, 3000);
    expect(s.players[1].stats.shots).toBeGreaterThan(0);
    setAway(rt, 1, false);
    expect(s.players[1].bot).toBe(false);
  });

  it("스냅샷 왕복 (방장 승계) · 버퍼 이벤트는 한 번만", () => {
    const { s, rt } = playing(2);
    put(s, "bomb", 100, 100);
    run(rt, 500);
    const snap = makeSnap(s, 7);
    expect(isSnap(snap)).toBe(true);
    expect(isSnap({ v: 1 })).toBe(false);
    const back = stateFromSnap(JSON.parse(JSON.stringify(snap)));
    expect(back.targets).toHaveLength(s.targets.length);
    const rt2 = createHost(back, botThink);
    run(rt2, 300);
    expect(back.t).toBeGreaterThan(s.t);
    const buf = new SnapBuffer();
    fire(rt, 0, s.targets[0]);
    const fresh = buf.push(makeSnap(s, 8), 0);
    expect(fresh.some((e) => e.k === "defuse")).toBe(true);
    expect(buf.push(makeSnap(s, 8), 10)).toHaveLength(0);
    expect(buf.simNow(50)).toBeCloseTo(s.t + 50, 0);
  });

  it("봇만으로 돌려도 판이 끝나고 기록이 맞는다", () => {
    const s = createMatch(5, [{ bot: true, level: 7 }, { bot: true, level: 7 }], { stages: 1 });
    const rt = createHost(s, botThink);
    let guard = 0;
    while (s.phase !== "gameOver" && guard++ < 60 * 60 * 6) step(rt);
    expect(s.phase).toBe("gameOver");
    for (const p of s.players) {
      expect(p.stats.hits).toBeLessThanOrEqual(p.stats.shots);
      expect(p.stats.shots).toBeGreaterThan(10);
    }
    expect(MAG).toBe(6);
    expect(H).toBe(480);
  });
});
