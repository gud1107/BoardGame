import { describe, expect, it } from "vitest";
import { botThink } from "./bot";
import { BALL_INFO, BOMB_MS, CANNON_CD_MS, CRATE_COST, OWN_BOUNCES, PTS_KO, ROLL_MS, STEP_MS, TOOL_KINDS, gapMs, makeArena, placePoints, sanitizeOptions, speedMul, type ToolKind } from "./data";
import { HOST_GRACE_MS, HOST_SILENT_MS, SnapBuffer, hostGoneAt, isSnap, makeSnap, newerHost, stateFromSnap } from "./net";
import { keepInside, moveBall, wallPoint, type Ball } from "./physics";
import { applyInput, computeRanks, createHost, createMatch, ownerOf, setAway, shopBuy, step, unlockedKinds, type HostRuntime, type MatchState, type PlayerInput } from "./sim";
import { pathToMe } from "./stage";
import { ballStormStatDetails } from "./stats";

const humans = (n: number) => Array.from({ length: n }, () => ({ bot: false, level: 5 }));
const idle: PlayerInput = { mx: 0, mz: 0, jump: 10, roll: 10, tool: 10, buy: 10, item: null };

function host(n = 2, opts: Parameters<typeof createMatch>[2] = { arena: "court" }): HostRuntime {
  const rt = createHost(createMatch(7, humans(n), opts));
  for (let i = 0; i < n; i++) applyInput(rt, i, idle);
  return rt;
}

/** 카운트다운을 건너뛰고 싸움 시작 (대포·코인은 멈춰 둔다) */
function toFight(rt: HostRuntime): MatchState {
  const s = rt.state;
  while (s.phase !== "fight") step(rt);
  s.nextAimAt = Infinity;
  s.nextCoinAt = Infinity;
  return s;
}

function putBall(s: MatchState, o: Partial<Ball> & { x: number; z: number }): Ball {
  const b: Ball = { id: ++s.nextId, kind: "basic", vx: 0, vz: 0, r: BALL_INFO.basic.r, hops: 0, born: s.t, frostUntil: 0, by: -1, via: "none", ownTill: 0, near: 0, over: 0, ...o };
  s.balls.push(b);
  return b;
}

function run(rt: HostRuntime, ms: number) {
  for (let t = 0; t < ms; t += STEP_MS) step(rt);
}

function place(s: MatchState, spots: [number, number][]) {
  spots.forEach(([x, z], i) => Object.assign(s.players[i], { x, z, vx: 0, vz: 0 }));
}

describe("규칙 수치", () => {
  it("옵션 정리", () => {
    expect(sanitizeOptions(null)).toEqual({ mode: "party", rounds: 5, arena: "mix", shop: true, cannon: true });
    expect(sanitizeOptions({ mode: "solo", shop: true, cannon: true })).toMatchObject({ mode: "solo", shop: false, cannon: false });
    expect(sanitizeOptions({ rounds: 4 as never, arena: "moon" as never })).toMatchObject({ rounds: 5, arena: "mix" });
  });
  it("시간이 갈수록 잦고 빨라진다", () => {
    expect(gapMs(0, 4)).toBeGreaterThan(gapMs(50, 4));
    expect(gapMs(74, 4)).toBeGreaterThan(gapMs(76, 4) * 1.5);
    expect(speedMul(75)).toBeCloseTo(1.45);
    expect(unlockedKinds(0)).toEqual(["basic"]);
    expect(unlockedKinds(99)).toHaveLength(6);
    expect([1, 2, 3].map((r) => placePoints(r, 2))).toEqual([3, 0, 0]);
    expect([1, 2, 3].map((r) => placePoints(r, 4))).toEqual([3, 2, 1]);
  });
});

describe("공 움직임", () => {
  it.each(["court", "pillars", "ring"] as const)("%s: 공은 튕기며 빨라지고 경기장·기둥을 벗어나지 않는다", (kind) => {
    const A = makeArena(kind, 4);
    const s = createMatch(1, humans(2));
    const b = putBall(s, { x: 0.3, z: 0.1, vx: 5, vz: 3.1 });
    for (let i = 0; i < 60 * 20; i++) {
      moveBall(b, 1 / 60, 0, A);
      expect(kind === "ring" ? Math.hypot(b.x, b.z) : Math.max(Math.abs(b.x), Math.abs(b.z))).toBeLessThanOrEqual(A.half - b.r + 1e-6);
      for (const p of A.pillars) expect(Math.hypot(b.x - p.x, b.z - p.z)).toBeGreaterThanOrEqual(p.r + b.r - 1e-6);
    }
    expect(b.hops).toBeGreaterThan(5);
    expect(Math.hypot(b.vx, b.vz)).toBeGreaterThan(6.5);
    expect(Math.hypot(b.vx, b.vz)).toBeLessThanOrEqual(15.01);
  });
  it("몸은 벽 안·기둥 밖으로 밀려난다", () => {
    const A = makeArena("pillars", 4);
    const p = { x: 99, z: 0, vx: 5, vz: 0 };
    expect(keepInside(p, 0.3, A)).toBe(true);
    expect(p.x).toBeCloseTo(A.half - 0.3);
    const w = wallPoint(0.7, makeArena("ring", 4));
    expect(Math.hypot(w.x, w.z)).toBeCloseTo(makeArena("ring", 4).half);
  });
});

describe("맞기·피하기", () => {
  it("한 대 맞으면 아웃, 둘이면 남은 사람이 라운드 1등", () => {
    const rt = host();
    const s = toFight(rt);
    place(s, [[0, 0], [5, 5]]);
    putBall(s, { x: -2, z: 0, vx: 8 });
    run(rt, 400);
    expect(s.players[0].alive).toBe(false);
    expect(s.phase).toBe("roundEnd");
    expect(s.players[1].score).toBe(3);
    expect(s.history[0].winner).toBe(1);
  });

  it("점프로 작은 공은 넘고 바위 공은 못 넘는다", () => {
    for (const [kind, alive] of [["basic", true], ["big", false]] as const) {
      const rt = host();
      const s = toFight(rt);
      place(s, [[0, 0], [5, 5]]);
      const r = BALL_INFO[kind].r;
      putBall(s, { kind, r, x: -(8 * 0.31), z: 0, vx: 8 });
      applyInput(rt, 0, { ...idle, jump: 11 });
      run(rt, 600);
      expect(s.players[0].alive).toBe(alive);
      if (alive) expect(s.players[0].stats.hurdles).toBe(1);
    }
  });

  it("구르는 동안은 공이 통과하고, 끝나면 다시 맞는다", () => {
    const rt = host();
    const s = toFight(rt);
    place(s, [[-1, 0], [5, 5]]);
    putBall(s, { x: 0.6, z: 0, vx: -6 });
    applyInput(rt, 0, { ...idle, mx: 1, roll: 11 });
    run(rt, ROLL_MS - 40);
    expect(s.players[0].alive).toBe(true);
    applyInput(rt, 0, { ...idle, roll: 11 });
    run(rt, 200);
    place(s, [[0, 0], [5, 5]]);
    putBall(s, { x: -1, z: 0, vx: 6 });
    run(rt, 200);
    expect(s.players[0].alive).toBe(false);
  });

  it("폭탄은 시간이 되면 원 안의 사람을 맞힌다", () => {
    const rt = host(3);
    const s = toFight(rt);
    place(s, [[1.5, 0], [5, 5], [-5, -5]]);
    putBall(s, { kind: "bomb", x: 0, z: 0, born: s.t - BOMB_MS + 50 });
    run(rt, 100);
    expect(s.players.map((p) => p.alive)).toEqual([false, true, true]);
    expect(s.balls).toHaveLength(0);
  });

  it("분열 공은 두 번 튕기면 셋이 된다", () => {
    const rt = host();
    const s = toFight(rt);
    place(s, [[-6, -6], [-6, 6]]);
    putBall(s, { kind: "split", r: BALL_INFO.split.r, x: 5, z: 0, vx: 8, hops: 1 });
    run(rt, 600);
    expect(s.balls).toHaveLength(3);
    expect(s.balls[0].r).toBeLessThan(BALL_INFO.split.r);
  });
});

describe("도구", () => {
  const give = (s: MatchState, seat: number, tool: ToolKind) => Object.assign(s.players[seat], { tool, owned: { ...s.players[seat].owned, [tool]: 1 } });

  it("방망이로 되받아친 공이 상대를 맞히면 +1점", () => {
    const rt = host(3);
    const s = toFight(rt);
    place(s, [[0, 0], [4, 0], [-6, -6]]);
    s.players[0].face = 0;
    putBall(s, { x: 1.5, z: 0, vx: -6 });
    applyInput(rt, 0, { ...idle, tool: 11 });
    run(rt, 60);
    expect(s.balls[0].vx).toBeGreaterThan(8);
    expect(ownerOf(s.balls[0])).toBe(0);
    run(rt, 500);
    expect(s.players[1].alive).toBe(false);
    expect(s.players[0].stats.kos).toBe(1);
    expect(s.players[0].score).toBe(PTS_KO);
    // 쿨다운 중에는 다시 못 쓴다
    applyInput(rt, 0, { ...idle, tool: 12 });
    run(rt, 60);
    expect(s.players[0].stats.tools).toBe(1);
  });

  it("되받아친 공은 세 번 넘게 튕기면 주인이 없어진다", () => {
    const s = createMatch(1, humans(2));
    const b = putBall(s, { x: 0, z: 0, by: 0, via: "tool", ownTill: OWN_BOUNCES });
    expect(ownerOf(b)).toBe(0);
    b.hops = OWN_BOUNCES + 1;
    expect(ownerOf(b)).toBe(-1);
  });

  it("거울 방패는 닿은 공을 튕겨 내고, 얼음 종은 느리게 만든다", () => {
    const rt = host();
    const s = toFight(rt);
    place(s, [[0, 0], [6, 6]]);
    give(s, 0, "shield");
    putBall(s, { x: -1.5, z: 0, vx: 6 });
    applyInput(rt, 0, { ...idle, tool: 11 });
    run(rt, 500);
    expect(s.players[0].alive).toBe(true);
    expect(s.balls[0].vx).toBeLessThan(0);
    s.balls = [];
    give(s, 0, "frost");
    s.players[0].toolCdAt = 0;
    const b = putBall(s, { x: -3, z: 0, vx: 6 });
    applyInput(rt, 0, { ...idle, tool: 12 });
    run(rt, 200);
    expect(b.x).toBeLessThan(-2.4);
  });

  it("순간이동은 앞으로 건너뛰고 떠난 자리의 공을 튕긴다, 충격파는 사람을 밀친다", () => {
    const rt = host();
    const s = toFight(rt);
    place(s, [[-2, 0], [6, 6]]);
    give(s, 0, "blink");
    putBall(s, { x: -3.2, z: 0, vx: 6 });
    applyInput(rt, 0, { ...idle, mx: 1, tool: 11 });
    run(rt, 40);
    expect(s.players[0].x).toBeGreaterThan(1);
    expect(s.balls[0].vx).toBeLessThan(0);
    s.balls = [];
    applyInput(rt, 0, idle);
    give(s, 0, "wave");
    place(s, [[0, 0], [1.5, 0]]);
    s.players[0].toolCdAt = 0;
    applyInput(rt, 0, { ...idle, tool: 12 });
    run(rt, 40);
    expect(s.players[1].air).toBe("stagger");
    expect(s.players[1].vx).toBeGreaterThan(2);
  });
});

describe("입력 기준값", () => {
  it("첫 입력의 큰 번호는 누른 것으로 치지 않는다 (재접속·방장 승계)", () => {
    const rt = createHost(createMatch(3, humans(2), { arena: "court" }));
    const s = toFight(rt);
    applyInput(rt, 0, { ...idle, jump: 999, roll: 999, tool: 999 });
    run(rt, 40);
    expect(s.players[0].stats.jumps + s.players[0].stats.rolls + s.players[0].stats.tools).toBe(0);
    applyInput(rt, 0, { ...idle, jump: 1000, roll: 999, tool: 999 });
    run(rt, 40);
    expect(s.players[0].stats.jumps).toBe(1);
  });
  it("이상한 값은 무시한다", () => {
    const rt = host();
    applyInput(rt, 9, idle);
    applyInput(rt, 0, null);
    applyInput(rt, 0, { mx: NaN, mz: 50, buy: 11, item: "use:gun" as never });
    expect(Math.hypot(rt.move[0].mx, rt.move[0].mz)).toBeLessThanOrEqual(1);
  });
});

describe("상점", () => {
  function shop(): { rt: HostRuntime; s: MatchState } {
    const rt = host();
    const s = toFight(rt);
    place(s, [[0, 0], [5, 5]]);
    putBall(s, { x: -1, z: 0, vx: 8 });
    while (s.phase !== "shop") step(rt);
    return { rt, s };
  }
  it("라운드 뒤 열리고 꼴찌가 보조금을 받는다", () => {
    const { s } = shop();
    expect(s.players[0].coins).toBe(5);
    expect(s.players[1].coins).toBe(3);
  });
  it("업그레이드·상자를 사고, 돈이 모자라면 못 산다", () => {
    const { s } = shop();
    expect(shopBuy(s, 1, "speed")).toBe(false);
    s.players[0].coins = 4 + CRATE_COST;
    expect(shopBuy(s, 0, "speed")).toBe(true);
    expect(s.players[0].up.speed).toBe(1);
    expect(shopBuy(s, 0, "crate")).toBe(true);
    expect(s.players[0].coins).toBe(0);
    expect(TOOL_KINDS.reduce((a, k) => a + s.players[0].owned[k], 0)).toBe(2);
    expect(shopBuy(s, 1, "use:wave")).toBe(false);
    expect(shopBuy(s, 0, "use:bat")).toBe(true);
    expect(s.players[0].tool).toBe("bat");
  });
  it("모두 준비하면 바로 다음 라운드, 주문은 입력으로도 들어온다", () => {
    const { rt, s } = shop();
    applyInput(rt, 0, { ...idle, buy: 11, item: "ready" });
    applyInput(rt, 0, { ...idle, buy: 11, item: "ready" });
    expect(s.players[0].ready).toBe(true);
    applyInput(rt, 1, { ...idle, buy: 11, item: "ready" });
    run(rt, 800);
    expect(s.round).toBe(2);
    expect(s.phase).toBe("countdown");
    expect(s.players.every((p) => p.alive)).toBe(true);
  });
  it("도구를 다 키우면 상자를 못 산다", () => {
    const { s } = shop();
    Object.assign(s.players[0], { coins: 99, owned: { bat: 3, shield: 3, frost: 3, blink: 3, wave: 3 } });
    expect(shopBuy(s, 0, "crate")).toBe(false);
  });
});

describe("관중 대포", () => {
  it("탈락한 사람이 쏘고, 맞히면 점수 대신 코인", () => {
    const rt = host(3, { arena: "court" });
    const s = toFight(rt);
    place(s, [[0, 0], [6, 6], [-6, -6]]);
    putBall(s, { x: -1, z: 0, vx: 8 });
    run(rt, 150);
    s.balls = [];
    run(rt, 4200);
    place(s, [[0, 0], [4, 0], [-6, -6]]);
    const p = s.players[0];
    expect(p.alive).toBe(false);
    p.falling = false;
    p.aim = 0;
    const before = p.coins;
    applyInput(rt, 0, { ...idle, tool: 11 });
    run(rt, 1200);
    expect(p.stats.shots).toBe(1);
    expect(s.players[1].alive).toBe(false);
    expect(p.stats.shotHits).toBe(1);
    expect(p.stats.kos).toBe(0);
    expect(p.coins).toBeGreaterThan(before);
    expect(p.shotCdAt - s.t).toBeGreaterThan(CANNON_CD_MS - 1400);
  });
});

describe("혼자 기록 도전", () => {
  it("1명이면 혼자 모드 — 맞으면 끝, 기록이 남는다", () => {
    const rt = host(1, { mode: "party" });
    const s = toFight(rt);
    expect(s.options.mode).toBe("solo");
    run(rt, 2000);
    putBall(s, { x: s.players[0].x - 1, z: s.players[0].z, vx: 8 });
    run(rt, 3000);
    expect(s.phase).toBe("gameOver");
    expect(s.ranks).toEqual([1]);
    const d = ballStormStatDetails(s, 0);
    expect(d.maxSoloSec).toBe(2);
    expect(d.partyGames).toBeUndefined();
  });
  it("코인이 모이면 저절로 상자·업그레이드", () => {
    const rt = host(1);
    const s = toFight(rt);
    for (let i = 0; i < 8; i++) {
      s.coins.push({ id: 900 + i, x: s.players[0].x, z: s.players[0].z, until: s.t + 5000 });
      step(rt);
    }
    expect(s.players[0].stats.crates).toBe(1);
    expect(s.players[0].up.speed).toBe(1);
    expect(s.players[0].coins).toBe(0);
  });
  it("가만히 서 있으면 곧 맞는다", () => {
    const rt = host(1);
    const s = rt.state;
    for (let i = 0; i < 60 * 90 && s.phase !== "gameOver"; i++) step(rt);
    expect(s.phase).toBe("gameOver");
    expect(s.players[0].stats.bestSurviveMs).toBeLessThan(60_000);
  });
});

describe("진행·온라인", () => {
  it("봇끼리 끝까지 — 순위와 기록", () => {
    const rt = createHost(createMatch(5, [6, 2, 4].map((level) => ({ bot: true, level })), { rounds: 3 }), botThink);
    const s = rt.state;
    for (let i = 0; i < 60 * 900 && s.phase !== "gameOver"; i++) step(rt);
    expect(s.phase).toBe("gameOver");
    expect(s.ranks).toEqual(computeRanks(s));
    expect(ballStormStatDetails(s, 0).rounds).toBe(3);
    expect(new Set(s.history.map((h) => h.round)).size).toBe(3);
  });

  it("나간 사람은 AI가 대신, 돌아오면 돌려준다", () => {
    const rt = host();
    setAway(rt, 1, true);
    expect(rt.state.players[1]).toMatchObject({ bot: true, away: true });
    setAway(rt, 1, false);
    expect(rt.state.players[1].bot).toBe(false);
  });

  it("스냅샷으로 판을 이어받을 수 있다 (방장 승계)", () => {
    const rt = createHost(createMatch(9, [{ bot: true, level: 5 }, { bot: true, level: 5 }]), botThink);
    run(rt, 9000);
    const snap = JSON.parse(JSON.stringify(makeSnap(rt.state, 3)));
    expect(isSnap(snap)).toBe(true);
    expect(isSnap({ v: 1 })).toBe(false);
    const rt2 = createHost(stateFromSnap(snap), botThink);
    run(rt2, 2000);
    expect(rt2.state.t).toBeGreaterThan(snap.t);
    // 스냅샷 번호가 공 번호표를 덮지 않는다 — 이어받은 뒤에도 번호가 겹치지 않음
    expect(rt2.state.nextId).toBeGreaterThanOrEqual(rt.state.nextId);
    const ids = [...rt2.state.balls, ...rt2.state.aims, ...rt2.state.coins].map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("8인 스냅샷이 너무 크지 않다", () => {
    const rt = createHost(createMatch(11, Array.from({ length: 8 }, () => ({ bot: true, level: 8 }))), botThink);
    let max = 0;
    for (let i = 0; i < 60 * 60; i++) {
      step(rt);
      if (i % 30 === 0) max = Math.max(max, JSON.stringify(makeSnap(rt.state, i)).length);
    }
    expect(max).toBeLessThan(20_000);
  });

  it("버퍼는 이벤트를 한 번씩만 넘기고, 공은 벽에 튕기는 것까지 방장과 같게 예측한다", () => {
    const rt = host();
    const s = toFight(rt);
    place(s, [[-5, -5], [-5, 5]]);
    const b = putBall(s, { x: s.arena.half - 0.6, z: 0, vx: 8 });
    const buf = new SnapBuffer();
    expect(buf.push(makeSnap(s, 1), 1000).some((e) => e.k === "go")).toBe(true);
    run(rt, 200);
    const guess = buf.balls(1200)[0];
    expect(guess.vx).toBeLessThan(0);
    expect(guess.x).toBeCloseTo(b.x, 0);
    expect(buf.push(makeSnap(s, 2), 1200).some((e) => e.k === "go")).toBe(false);
  });

  it("나에게 오는 공만 길을 그린다", () => {
    const s = createMatch(1, humans(2));
    const A = makeArena("court", 2);
    const at = putBall(s, { x: -4, z: 0, vx: 7 });
    expect(pathToMe(at, 0, A, { x: 0, z: 0 }, 0)).not.toBeNull();
    const away = putBall(s, { x: -4, z: 0, vz: 7 });
    expect(pathToMe(away, 0, A, { x: 4, z: -4 }, 0)).toBeNull();
  });
});

describe("방장 승계", () => {
  it("퇴장 알림보다 늦게 온 스냅샷이 퇴장 기록을 지우지 않는다", () => {
    expect(hostGoneAt(1000, 1200, 5000)).toBe(1200);
    expect(hostGoneAt(1000, 400, 5000)).toBe(1000);
  });
  it("명단에 남아 있어도 오래 조용하면 나간 것으로 본다 — 잠깐 끊긴 건 아니다", () => {
    expect(hostGoneAt(null, 1000, 1000 + HOST_SILENT_MS - 1)).toBeNull();
    const now = 1000 + HOST_SILENT_MS;
    expect(now - hostGoneAt(null, 1000, now)!).toBe(HOST_GRACE_MS);
  });
  it("나중에 이어받은 사람이 방장이고, 동시에 이어받으면 앞자리다", () => {
    expect(newerHost([1, 2], undefined)).toBe(true);
    expect(newerHost(undefined, [1, 2])).toBe(false);
    expect(newerHost([1, 1], [1, 2])).toBe(true);
    expect(newerHost([1, 2], [1, 1])).toBe(false);
    expect(newerHost([1, 1], [1, 1])).toBe(false);
  });
  it("돌아온 옛 방장의 스냅샷은 번호가 더 커도 버리고, 새 방장 것은 번호가 작아도 받는다", () => {
    const m = createMatch(3, [{ bot: false, level: 5 }, { bot: false, level: 5 }], sanitizeOptions({}));
    const buf = new SnapBuffer();
    buf.push({ ...makeSnap(m, 50), term: [0, 0] }, 0);
    buf.push({ ...makeSnap(m, 40), term: [1, 1] }, 100);
    expect(buf.latest()?.seq).toBe(40);
    buf.push({ ...makeSnap({ ...m, t: m.t + 500 }, 90), term: [0, 0] }, 200);
    expect(buf.latest()?.seq).toBe(40);
    expect(stateFromSnap(buf.latest()!)).not.toHaveProperty("term");
  });
});
