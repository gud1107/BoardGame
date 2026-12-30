import { describe, expect, it } from "vitest";
import { arenaOf, baseOf, blocked, cellIndex, countCells, freshCells, layoutFor, packCells, pushOut, splat, underfoot, unpackCells } from "./arena";
import { moveBody, newBody } from "./body";
import { botThink } from "./bot";
import { BASE_R, BODY_R, BOMB, HIDE_MS, RESPAWN_MS, SMALL_TEAM_RESPAWN_K, SPECIAL_FULL, SPEED_ENEMY, SPEED_SLIDE, sanitizeOptions, smallTeamRadiusK, teamOf, type Weapon } from "./data";
import { LocalPlayer } from "./local";
import { SnapBuffer, isSnap, makeSnap, stateFromSnap } from "./net";
import { applyInput, createHost, createMatch, isHidden, isOut, setAway, step, type HostRuntime, type PlayerInput } from "./sim";
import { paintFightStatDetails } from "./stats";
import { newCtl, screenToField, type SceneShared } from "./stage";

const human = (weapon: Weapon = "gun") => ({ bot: false, level: 5, weapon });
const make = (n = 2, weapon: Weapon = "gun", seed = 3, opts = {}) => createHost(createMatch(seed, Array.from({ length: n }, () => human(weapon)), { rounds: 1, ...opts }), botThink);
const run = (rt: HostRuntime, ms: number, each?: () => void) => {
  for (let t = 0; t < ms; t += 1000 / 60) {
    each?.();
    step(rt);
  }
};
const start = (rt: HostRuntime) => {
  for (let i = 0; i < 1000 && rt.state.phase !== "fight"; i++) step(rt);
  return rt;
};
const input = (rt: HostRuntime, seat: number, o: Partial<PlayerInput> = {}): PlayerInput => {
  const p = rt.state.players[seat];
  return { r: rt.state.round, fx: p.fix, x: p.x, z: p.z, vx: 0, vz: 0, a: p.face, d: 6, f: 0, s: 0, b: 0, q: 0, ...o };
};
/** 벽이 없는 자리에 세운다 */
const put = (rt: HostRuntime, seat: number, x: number, z: number) => {
  const p = rt.state.players[seat];
  p.x = x;
  p.z = z;
  p.safeUntil = 0;
};
/** 두 사람이 서로 보이는 가까운 자리 */
const face2 = (rt: HostRuntime, gap = 3) => {
  const a = rt.arena;
  for (let z = -a.hl + 2; z < a.hl - 2; z += 0.5)
    for (let x = -a.hw + 2; x < a.hw - 2 - gap; x += 0.5) {
      const bases = [0, 1].map((t) => baseOf(a, t));
      if ([x, x + gap].some((q) => bases.some((b) => Math.hypot(q - b.x, z - b.z) < BASE_R + 1.5))) continue;
      const test = { x, z };
      pushOut(a, test, 1.2);
      const t2 = { x: x + gap, z };
      pushOut(a, t2, 1.2);
      if (test.x !== x || test.z !== z || t2.x !== x + gap || t2.z !== z || blocked(a, x, z, x + gap, z, 0.1)) continue;
      put(rt, 0, x, z);
      put(rt, 1, x + gap, z);
      return;
    }
  throw new Error("no open spot");
};

describe("마당", () => {
  it("세 마당 모두 양 팀에게 똑같다 (점대칭)", () => {
    for (const n of [2, 8])
      for (const id of [0, 1, 2]) {
        const a = arenaOf(id, n);
        const N = a.mask.length;
        for (let k = 0; k < N; k++) {
          const m = a.mask[N - 1 - k];
          expect(a.mask[k]).toBe(m >= 2 ? 5 - m : m);
        }
      }
  });

  it("칠한 칸 수가 바닥을 센 값과 같고, 벽과 출발 자리는 안 칠해진다", () => {
    const a = arenaOf(0, 4);
    const c = freshCells(a);
    let n = [0, 0];
    for (let i = 0; i < 400; i++) {
      const t = i % 2;
      const g = splat(a, c, Math.sin(i) * a.hw, Math.cos(i * 1.7) * a.hl, 1.2, t);
      n[t] += g.fresh + g.stolen;
      n[1 - t] -= g.stolen;
    }
    expect(countCells(a, c)).toEqual(n);
    n = [0, 0];
    for (let k = 0; k < c.length; k++) if (a.mask[k] === 1) expect(c[k]).toBe(0);
    for (const t of [0, 1]) {
      const b = baseOf(a, t);
      expect(underfoot(a, c, b.x, b.z, t)).toBe(1);
    }
  });

  it("눌러 보낸 바닥이 그대로 풀리고 1.5KB보다 작다", () => {
    const a = arenaOf(1, 8);
    const c = freshCells(a);
    for (let i = 0; i < 90; i++) splat(a, c, Math.sin(i * 3) * 11, Math.cos(i) * 16, 1.4, i % 2);
    const g = packCells(c);
    expect(unpackCells(g, c.length)).toEqual(c);
    expect(g.length).toBeLessThan(1500);
  });

  it("판마다 다른 마당이 나온다", () => {
    for (let seed = 0; seed < 40; seed++) expect(new Set([1, 2, 3].map((r) => layoutFor(seed, r))).size).toBe(3);
  });
});

describe("움직임", () => {
  const go = (fill: 0 | 1 | 2, slide: boolean, fire = false) => {
    const a = arenaOf(0, 4);
    const c = new Uint8Array(a.cols * a.rows).fill(fill);
    const b = { ...newBody(), x: -a.hw + 1, z: a.hl - 4 };
    for (let i = 0; i < 30; i++) moveBody(b, { mx: 0, mz: -1, aim: 0, dist: 5, fire, slide } as never, 16.7, a, c, 0, "gun");
    return { v: Math.hypot(b.vx, b.vz), slide: b.slide };
  };
  it("우리 색에서는 미끄러지고, 상대 색에서는 느리고, 쏘면 못 미끄러진다", () => {
    expect(go(1, true).v).toBeCloseTo(SPEED_SLIDE, 1);
    expect(go(2, true)).toEqual({ v: expect.closeTo(SPEED_ENEMY, 1), slide: false });
    expect(go(1, true, true).slide).toBe(false);
  });

  it("화면 위로 밀면 두 팀 모두 상대 진영 쪽으로 간다", () => {
    for (const mySeat of [0, 1])
      for (const turned of [false, true]) {
        const sh = { mySeat, turned } as SceneShared;
        const v = turned ? screenToField(sh, 1, 0) : screenToField(sh, 0, 1);
        expect(Math.sign(v.z)).toBe(teamOf(mySeat) === 0 ? -1 : 1);
      }
  });
});

describe("싸움", () => {
  it("물총은 칠하고, 물감을 쓰고, 상대를 흠뻑 적신다", () => {
    const rt = start(make());
    face2(rt);
    const s = rt.state;
    const ink = s.players[0].ink;
    run(rt, 1500, () => applyInput(rt, 0, input(rt, 0, { a: 0, f: 1, d: 3.4 })));
    expect(s.players[0].ink).toBeLessThan(ink);
    expect(s.players[0].stats.kos).toBe(1);
    expect(s.players[1].stats.outs).toBe(1);
    expect(isOut(s.players[1], s.t)).toBe(true);
    expect(s.cover).toEqual(countCells(rt.arena, s.cells));
    run(rt, RESPAWN_MS + 100);
    expect(isOut(s.players[1], s.t)).toBe(false);
    const b = baseOf(rt.arena, 1);
    expect(Math.hypot(s.players[1].x - b.x, s.players[1].z - b.z)).toBeLessThan(BASE_R);
  });

  it("같은 편은 안 맞고, 돌아온 직후엔 안 젖는다", () => {
    const rt = start(make(4));
    face2(rt);
    const s = rt.state;
    put(rt, 2, s.players[1].x, s.players[1].z);
    s.players[1].safeUntil = s.t + 5000;
    run(rt, 1200, () => applyInput(rt, 0, input(rt, 0, { a: 0, f: 1, d: 3.4 })));
    expect(s.players[2].hp).toBe(100);
    expect(s.players[1].hp).toBe(100);
  });

  it("롤러로 달리면 칠하고 앞사람이 깔린다", () => {
    const rt = start(make(2, "roller"));
    face2(rt, 2);
    const s = rt.state;
    const x0 = s.players[0].x;
    let t = 0;
    run(rt, 400, () => {
      t += 1 / 60;
      applyInput(rt, 0, input(rt, 0, { x: x0 + t * 5, a: 0, vx: 5, f: 1 }));
    });
    expect(s.players[0].stats.cells).toBeGreaterThan(5);
    expect(s.players[0].stats.kos).toBe(1);
  });

  it("풍선은 한 번 누르면 한 번만 나가고, 물감이 모자라면 안 나간다", () => {
    const rt = start(make());
    face2(rt, 5);
    const s = rt.state;
    applyInput(rt, 0, input(rt, 0, { b: 0 }));
    for (let i = 0; i < 5; i++) applyInput(rt, 0, input(rt, 0, { a: 0, d: 5, b: 1 }));
    expect(s.players[0].stats.bombs).toBe(1);
    expect(s.players[0].ink).toBeCloseTo(100 - BOMB.cost, 0);
    run(rt, 1500);
    expect(s.players[0].stats.bombKos).toBe(1);
    s.players[0].ink = 20;
    applyInput(rt, 0, input(rt, 0, { b: 2 }));
    expect(s.players[0].stats.bombs).toBe(1);
  });

  it("먹구름은 다 모였을 때만, 옵션이 켜졌을 때만", () => {
    for (const specials of [true, false]) {
      const rt = start(make(2, "gun", 3, { specials }));
      const s = rt.state;
      applyInput(rt, 0, input(rt, 0));
      applyInput(rt, 0, input(rt, 0, { q: 1 }));
      expect(s.rains.length).toBe(0);
      s.players[0].special = SPECIAL_FULL;
      const before = s.cover[0];
      applyInput(rt, 0, input(rt, 0, { a: -Math.PI / 2, d: 6, q: 2 }));
      expect(s.rains.length).toBe(specials ? 1 : 0);
      run(rt, 7000);
      if (specials) expect(s.cover[0]).toBeGreaterThan(before + 60);
      expect(s.rains.length).toBe(0);
    }
  });

  it("적은 쪽 팀은 넓게 칠하고 빨리 돌아온다", () => {
    expect(smallTeamRadiusK(2, 1)).toBe(1);
    expect(smallTeamRadiusK(1, 2)).toBeGreaterThan(1.5);
    const rt = start(make(3));
    face2(rt);
    const s = rt.state;
    s.players[1].hp = 1;
    run(rt, 700, () => applyInput(rt, 0, input(rt, 0, { a: 0, f: 1, d: 3.4 })));
    expect(s.players[1].stats.outs).toBe(1);
    expect(s.players[1].outUntil - s.t).toBeLessThan(RESPAWN_MS * SMALL_TEAM_RESPAWN_K + 1);
  });
});

describe("입력 검사", () => {
  it("순간이동은 되돌리고, 되돌린 뒤 예전 자리 소식은 버린다", () => {
    const rt = start(make());
    const p = rt.state.players[0];
    const old = input(rt, 0);
    applyInput(rt, 0, old);
    const x = p.x;
    applyInput(rt, 0, { ...old, x: x + 8 });
    expect(p.x).toBe(x);
    expect(p.fix).toBe(old.fx + 1);
    applyInput(rt, 0, { ...old, x: x + 0.3 });
    expect(p.x).toBe(x);
  });

  it("이상한 값과 봇 자리 입력은 무시한다", () => {
    const rt = start(make());
    const p = rt.state.players[0];
    for (const bad of [null, undefined, 3, {}, { ...input(rt, 0), x: NaN }, { ...input(rt, 0), a: "x" }, { ...input(rt, 0), z: Infinity }]) applyInput(rt, 0, bad as never);
    applyInput(rt, 99, input(rt, 0));
    expect([p.x, p.z, p.face, p.vx].every(Number.isFinite)).toBe(true);
    const bots = start(createHost(createMatch(1, [{ bot: true, level: 5 }, human()]), botThink));
    const at = { ...bots.state.players[0] };
    applyInput(bots, 0, { ...input(bots, 0), x: at.x + 0.2 });
    expect(bots.state.players[0].x).toBe(at.x);
  });
});

describe("경기 흐름", () => {
  it("봇끼리 3판을 끝까지 하고 등수와 전적이 맞는다", () => {
    const rt = createHost(createMatch(11, Array.from({ length: 5 }, () => ({ bot: true, level: 5 })), { rounds: 3, secs: 60 }), botThink);
    const s = rt.state;
    let hid = false;
    for (let i = 0; i < 60 * 400 && s.phase !== "gameOver"; i++) {
      step(rt);
      hid ||= isHidden(s);
      if (i % 30 === 0) {
        expect(s.cover).toEqual(countCells(rt.arena, s.cells));
        for (const p of s.players) {
          expect(Math.abs(p.x)).toBeLessThanOrEqual(rt.arena.hw);
          expect(p.ink).toBeGreaterThanOrEqual(-0.001);
        }
      }
    }
    expect(s.phase).toBe("gameOver");
    expect(hid).toBe(true);
    expect(HIDE_MS).toBeLessThan(60_000);
    expect(s.wins[0] + s.wins[1]).toBe(s.history.filter((h) => h.winner >= 0).length);
    expect(Math.max(...s.wins)).toBeLessThanOrEqual(2);
    for (const p of s.players) expect(s.ranks![p.seat]).toBe(s.winnerTeam! < 0 || p.team === s.winnerTeam ? 1 : 2);
    const d = paintFightStatDetails(makeSnap(s, 1), 0);
    expect(d.rounds).toBe(s.history.length);
    expect(d.area).toBeGreaterThan(20);
    for (const v of Object.values(d)) expect(Number.isFinite(v)).toBe(true);
  }, 30_000);

  it("아무도 안 칠하면 무승부, 둘 다 1등", () => {
    const rt = make(2, "gun", 3, { secs: 60 });
    run(rt, 90_000);
    expect(rt.state.phase).toBe("gameOver");
    expect(rt.state.winnerTeam).toBe(-1);
    expect(rt.state.ranks).toEqual([1, 1]);
  });

  it("자리를 비우면 AI가 대신하고, 돌아오면 돌려준다", () => {
    const rt = start(make(4));
    setAway(rt, 0, true);
    run(rt, 6000);
    const s = rt.state;
    expect(s.players[0].stats.cells).toBeGreaterThan(10);
    const fix = s.players[0].fix;
    setAway(rt, 0, false);
    expect(s.players[0].away).toBe(false);
    expect(s.players[0].fix).toBeGreaterThanOrEqual(fix);
    applyInput(rt, 0, input(rt, 0, { a: 1 }));
    expect(s.players[0].face).toBe(1);
  });

  it("옵션 값을 거른다", () => {
    expect(sanitizeOptions({ rounds: 9 as never, secs: 5 as never, specials: undefined })).toEqual({ rounds: 3, secs: 90, specials: true });
    expect(sanitizeOptions(null)).toEqual({ rounds: 3, secs: 90, specials: true });
  });
});

describe("온라인", () => {
  it("스냅샷으로 판을 이어받아도 바닥·점수·흐름이 이어진다", () => {
    const rt = createHost(createMatch(21, Array.from({ length: 8 }, () => ({ bot: true, level: 5 })), { rounds: 1, secs: 60 }), botThink);
    run(rt, 30_000);
    const snap = JSON.parse(JSON.stringify(makeSnap(rt.state, 5)));
    expect(isSnap(snap)).toBe(true);
    const next = createHost(stateFromSnap(snap), botThink);
    expect(next.state.cells).toEqual(rt.state.cells);
    expect(next.state.cover).toEqual(rt.state.cover);
    run(next, 60_000);
    expect(next.state.phase).toBe("gameOver");
    expect(next.state.cover).toEqual(countCells(next.arena, next.state.cells));
  }, 30_000);

  it("8명이 싸우는 중에도 스냅샷은 16KB보다 작다", () => {
    const rt = createHost(createMatch(5, Array.from({ length: 8 }, () => ({ bot: true, level: 9 })), { rounds: 1, secs: 60 }), botThink);
    let max = 0;
    for (let i = 0; i < 60 * 60; i++) {
      step(rt);
      if (i % 6 === 0) max = Math.max(max, JSON.stringify(makeSnap(rt.state, i)).length);
    }
    expect(max).toBeLessThan(16_000);
  }, 30_000);

  it("깨진 스냅샷은 버린다", () => {
    for (const v of [null, 1, {}, { v: 1 }, { ...makeSnap(make().state, 1), g: 3 }]) expect(isSnap(v)).toBe(false);
  });

  it("손님 화면은 내 물감을 먼저 칠하고, 방장 바닥이 오면 그걸 따른다", () => {
    const rt = start(make());
    face2(rt);
    rt.state.players[1].x = -rt.arena.hw + 1;
    const buf = new SnapBuffer();
    let now = 10_000;
    buf.push(makeSnap(rt.state, 1), now);
    const me = new LocalPlayer();
    const ctl = { ...newCtl(), aim: 0, dist: 3, fire: true };
    const at = cellIndex(rt.arena, rt.state.players[0].x + 3, rt.state.players[0].z);
    expect(buf.cells(now)[at]).toBe(0);
    let painted = false;
    for (let i = 0; i < 40; i++) {
      now += 16;
      me.tick(buf, 0, now, ctl, true);
      painted ||= buf.cells(now)[at] === 1;
    }
    expect(painted).toBe(true);
    ctl.fire = false;
    me.balls = [];
    now += 1000;
    expect(buf.cells(now)[at]).toBe(0);
  });

  it("옛 방장의 스냅샷은 안 받는다", () => {
    const rt = start(make());
    const buf = new SnapBuffer();
    buf.push({ ...makeSnap(rt.state, 9), term: [1, 1] }, 0);
    step(rt);
    buf.push({ ...makeSnap(rt.state, 10), term: [0, 0] }, 20);
    expect(buf.latest()!.seq).toBe(9);
  });
});

it("몸은 벽에 끼지 않는다", () => {
  for (const id of [0, 1, 2]) {
    const a = arenaOf(id, 8);
    for (const b of a.boxes) {
      const p = { x: b.x + 0.01, z: b.z };
      for (let i = 0; i < 4; i++) pushOut(a, p);
      expect(Math.abs(p.x - b.x) >= b.w + BODY_R - 0.02 || Math.abs(p.z - b.z) >= b.d + BODY_R - 0.02).toBe(true);
    }
  }
});
