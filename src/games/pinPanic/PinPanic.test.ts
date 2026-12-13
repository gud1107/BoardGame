import { describe, expect, it } from "vitest";
import { botThink } from "./bot";
import { BALL_INFO, BOWL_CD_MS, PTS_BOWL, SPAWN_Z, SPLIT_Z, STEP_MS, gapMs, laneWidth, placePoints, sanitizeOptions, speedMul } from "./data";
import { SnapBuffer, isSnap, makeSnap, stateFromSnap } from "./net";
import { applyInput, ballPos, computeRanks, createHost, createMatch, fold, setAway, step, unlockedKinds, type Ball, type HostRuntime, type MatchState } from "./sim";
import { pinPanicStatDetails } from "./stats";

const humans = (n: number) => Array.from({ length: n }, () => ({ bot: false, level: 5 }));

function host(n = 2, opts: Parameters<typeof createMatch>[2] = { items: false, bowlers: true }, seed = 7): HostRuntime {
  return createHost(createMatch(seed, humans(n), opts));
}

/** 카운트다운을 건너뛰고 싸움 시작 (새 공·아이템은 멈춰 둔다) */
function toFight(rt: HostRuntime) {
  const s = rt.state;
  while (s.phase !== "fight") step(rt);
  s.nextBallAt = Infinity;
  s.nextItemAt = Infinity;
}

/** 공 하나를 직접 놓는다: z에서 출발해 +z로 굴러옴 */
function putBall(s: MatchState, o: Partial<Ball> & { x0: number; z0: number }): Ball {
  const b: Ball = { id: ++s.ballSeq, kind: "normal", vx: 0, vz: 8, ax: 0, r: BALL_INFO.normal.r, born: s.bt, bounce: false, splitAt: 99, by: -1, passed: 0, ...o };
  s.balls.push(b);
  return b;
}

function run(rt: HostRuntime, ms: number) {
  for (let t = 0; t < ms; t += STEP_MS) step(rt);
}

describe("핀의 반격 규칙 수치", () => {
  it("옵션 정리: 혼자 기록 도전은 1라운드·볼러 없음", () => {
    expect(sanitizeOptions({ mode: "solo", rounds: 5, bowlers: true })).toEqual({ mode: "solo", rounds: 1, items: true, bowlers: false });
    expect(sanitizeOptions(null)).toEqual({ mode: "party", rounds: 3, items: true, bowlers: true });
    expect(sanitizeOptions({ rounds: 2 as never }).rounds).toBe(3);
  });

  it("레인은 사람이 많을수록 넓고, 공은 시간이 갈수록 잦고 빨라진다", () => {
    expect(laneWidth(1)).toBe(7);
    expect(laneWidth(6)).toBe(9.5);
    expect(gapMs(0, 1)).toBeGreaterThan(gapMs(60, 1));
    expect(gapMs(1000, 1)).toBeGreaterThanOrEqual(300);
    expect(gapMs(30, 4)).toBeLessThan(gapMs(30, 1));
    expect(speedMul(0)).toBe(1);
    expect(speedMul(120)).toBeCloseTo(1.8);
    expect(speedMul(10_000)).toBeCloseTo(2.2);
    expect(unlockedKinds(0)).toEqual(["normal"]);
    expect(unlockedKinds(999)).toHaveLength(7);
  });

  it("생존 순위 점수", () => {
    expect([1, 2, 3].map((r) => placePoints(r, 2))).toEqual([3, 0, 0]);
    expect([1, 2, 3].map((r) => placePoints(r, 4))).toEqual([3, 2, 1]);
  });
});

describe("공 위치", () => {
  it("범퍼에 튕기듯 접힌다", () => {
    expect(fold(0.5, -1, 1)).toBeCloseTo(0.5);
    expect(fold(1.5, -1, 1)).toBeCloseTo(0.5);
    expect(fold(-1.5, -1, 1)).toBeCloseTo(-0.5);
    expect(fold(3.5, -1, 1)).toBeCloseTo(-0.5);
  });

  it("태어날 때 값만으로 위치가 정해진다 (곧게 · 휘게 · 튀게)", () => {
    const s = createMatch(1, humans(2));
    const straight = putBall(s, { x0: 1, z0: SPAWN_Z });
    const p = ballPos(straight, straight.born + 1000, s.width);
    expect(p.x).toBeCloseTo(1);
    expect(p.z).toBeCloseTo(SPAWN_Z + 8);
    expect(p.y).toBeCloseTo(straight.r);
    const hook = putBall(s, { x0: 0, z0: SPAWN_Z, ax: 2 });
    expect(ballPos(hook, hook.born + 1000, s.width).x).toBeCloseTo(1);
    const bounce = putBall(s, { x0: 0, z0: SPAWN_Z, bounce: true });
    expect(ballPos(bounce, bounce.born + 310, s.width).y).toBeGreaterThan(1.5);
  });
});

describe("맞기 · 피하기", () => {
  it("공에 맞으면 쓰러지고, 둘이면 남은 사람이 라운드 1등", () => {
    const rt = host(2);
    toFight(rt);
    const s = rt.state;
    const p = s.players[0];
    putBall(s, { x0: p.x, z0: p.z - 1.5 });
    run(rt, 400);
    expect(p.alive).toBe(false);
    expect(p.stats.hits).toBe(1);
    expect(s.events.some((e) => e.k === "hit" && e.s === 0)).toBe(true);
    expect(s.phase).toBe("roundEnd");
    expect(s.history[0].winner).toBe(1);
    expect(s.players[1].score).toBe(3);
  });

  it("몸 가장자리를 스치면 맞지 않고 아슬아슬 기록", () => {
    const rt = host(2);
    toFight(rt);
    const s = rt.state;
    const p = s.players[0];
    const b = putBall(s, { x0: p.x + BALL_INFO.normal.r + 0.32 * 0.85, z0: p.z - 1.5 });
    run(rt, 500);
    expect(p.alive).toBe(true);
    expect(p.stats.close).toBe(1);
    expect(b.passed & 1).toBe(1);
  });

  it("점프로 작은 공을 넘을 수 있다", () => {
    const rt = host(2);
    toFight(rt);
    const s = rt.state;
    const p = s.players[0];
    // 공이 0.33초 뒤 핀에 닿게 놓고, 바로 점프 (점프 정점 0.31초)
    putBall(s, { x0: p.x, z0: p.z - 8 * 0.33 });
    applyInput(rt, 0, { mx: 0, mz: 0, jump: 1, dash: 0 });
    run(rt, 700);
    expect(p.alive).toBe(true);
    expect(p.stats.hurdles).toBe(1);
  });

  it("🌕 왕 볼은 점프로 못 넘는다", () => {
    const rt = host(2);
    toFight(rt);
    const s = rt.state;
    const p = s.players[0];
    putBall(s, { kind: "big", r: BALL_INFO.big.r, x0: p.x, z0: p.z - 8 * 0.33 });
    applyInput(rt, 0, { mx: 0, mz: 0, jump: 1, dash: 0 });
    run(rt, 700);
    expect(p.alive).toBe(false);
  });

  it("높이 뜬 🏀 통통 볼 밑으로는 지나간다", () => {
    const rt = host(2);
    toFight(rt);
    const s = rt.state;
    const p = s.players[0];
    // 0.31초(정점)에 핀 위를 지나가게
    putBall(s, { kind: "bounce", r: BALL_INFO.bounce.r, bounce: true, x0: p.x, z0: p.z - 8 * 0.31, born: s.bt });
    run(rt, 330);
    expect(p.alive).toBe(true);
  });

  it("🛡️ 방패는 한 번 막고 사라진다", () => {
    const rt = host(2);
    toFight(rt);
    const s = rt.state;
    const p = s.players[0];
    p.shieldUntil = s.t + 10_000;
    putBall(s, { x0: p.x, z0: p.z - 1.5 });
    run(rt, 400);
    expect(p.alive).toBe(true);
    expect(p.stats.blocks).toBe(1);
    expect(p.shieldUntil).toBe(0);
    expect(s.balls).toHaveLength(0);
    run(rt, 800);
    putBall(s, { x0: p.x, z0: p.z - 1.5 });
    run(rt, 400);
    expect(p.alive).toBe(false);
  });

  it("💥 분열 볼은 갈라져 두 공이 된다", () => {
    const rt = host(2);
    toFight(rt);
    const s = rt.state;
    putBall(s, { kind: "split", r: BALL_INFO.split.r, splitAt: SPLIT_Z, x0: 0, z0: SPLIT_Z - 1 });
    run(rt, 300);
    expect(s.balls.filter((b) => b.kind === "split")).toHaveLength(2);
    expect(s.balls.every((b) => b.splitAt === 99)).toBe(true);
    expect(s.events.some((e) => e.k === "split")).toBe(true);
  });

  it("대시로 들이받으면 상대가 밀려나 휘청인다", () => {
    const rt = host(2);
    toFight(rt);
    const s = rt.state;
    const [a, b] = s.players;
    a.x = 0;
    a.z = 0;
    b.x = 0.9;
    b.z = 0;
    applyInput(rt, 0, { mx: 1, mz: 0, jump: 0, dash: 1 });
    run(rt, 150);
    expect(b.air).toBe("stagger");
    expect(b.pushedBy).toBe(0);
    expect(b.vx).toBeGreaterThan(2);
  });
});

describe("😈 볼러의 복수", () => {
  it("쓰러진 사람이 조준해 굴리고, 그 공에 맞으면 +1점 · 다시 굴리기는 쿨다운", () => {
    const rt = host(3);
    toFight(rt);
    const s = rt.state;
    const [a, b] = s.players;
    putBall(s, { x0: a.x, z0: a.z - 1.5 });
    run(rt, 400);
    expect(a.alive).toBe(false);
    run(rt, 4000);
    s.balls = [];
    // 조준을 b 쪽으로 (b가 움직이지 않게)
    a.aim = b.x / (s.width / 2 - BALL_INFO.normal.r - 0.1);
    applyInput(rt, 0, { mx: 0, mz: 0, jump: 1, dash: 0 });
    run(rt, 50);
    expect(s.balls).toHaveLength(1);
    expect(s.balls[0].by).toBe(0);
    applyInput(rt, 0, { mx: 0, mz: 0, jump: 2, dash: 0 });
    run(rt, 50);
    expect(s.balls).toHaveLength(1);
    expect(a.bowlCdAt - s.t).toBeGreaterThan(BOWL_CD_MS - 200);
    run(rt, 5000);
    expect(b.alive).toBe(false);
    expect(a.stats.bowlHits).toBe(1);
    expect(a.score).toBeGreaterThanOrEqual(PTS_BOWL);
  });
});

describe("혼자 기록 도전", () => {
  it("1명이면 혼자 기록 도전 — 맞으면 끝, 순위 1, 기록은 버틴 시간", () => {
    const rt = createHost(createMatch(3, humans(1), { mode: "party", rounds: 5 }));
    const s = rt.state;
    expect(s.options.mode).toBe("solo");
    expect(s.options.rounds).toBe(1);
    toFight(rt);
    run(rt, 2000);
    const p = s.players[0];
    putBall(s, { x0: p.x, z0: p.z - 1 });
    run(rt, 3000);
    expect(s.phase).toBe("gameOver");
    expect(s.ranks).toEqual([1]);
    expect(p.stats.bestSurviveMs).toBeGreaterThan(1900);
    const d = pinPanicStatDetails(s, 0);
    expect(d.soloRuns).toBe(1);
    expect(d.maxSoloSec).toBe(Math.floor(p.stats.bestSurviveMs / 1000));
    expect(d.partyGames).toBeUndefined();
  });

  it("가만히 서 있으면 노리는 공에 곧 맞는다 (구석 버티기 방지)", () => {
    const rt = createHost(createMatch(11, humans(1)));
    const s = rt.state;
    let guard = 0;
    while (s.phase !== "gameOver" && guard++ < 60 * 120) step(rt);
    expect(s.phase).toBe("gameOver");
    expect(s.players[0].stats.bestSurviveMs).toBeLessThan(60_000);
  });
});

describe("파티 진행", () => {
  it("라운드를 모두 마치면 최종 순위", () => {
    const rt = createHost(createMatch(5, [{ bot: true, level: 6 }, { bot: true, level: 2 }, { bot: true, level: 4 }], { rounds: 1 }), botThink);
    const s = rt.state;
    let guard = 0;
    while (s.phase !== "gameOver" && guard++ < 60 * 400) step(rt);
    expect(s.phase).toBe("gameOver");
    expect(s.ranks).toEqual(computeRanks(s));
    const d = pinPanicStatDetails(s, 0);
    expect(d.partyGames).toBe(1);
    expect(d.rounds).toBe(1);
    expect(d.maxSoloSec).toBeUndefined();
  });

  it("나간 사람은 AI가 대신, 돌아오면 돌려준다", () => {
    const rt = host(2);
    setAway(rt, 1, true);
    expect(rt.state.players[1].bot).toBe(true);
    expect(rt.state.players[1].away).toBe(true);
    setAway(rt, 1, false);
    expect(rt.state.players[1].bot).toBe(false);
  });
});

describe("스냅샷", () => {
  it("스냅샷 → 상태로 되돌려 이어서 돌릴 수 있다 (방장 승계)", () => {
    const rt = createHost(createMatch(9, [{ bot: true, level: 5 }, { bot: true, level: 5 }]), botThink);
    run(rt, 12_000);
    const snap = makeSnap(rt.state, 3);
    expect(isSnap(snap)).toBe(true);
    expect(isSnap({ v: 1 })).toBe(false);
    const st = stateFromSnap(snap);
    expect(st.balls.length).toBe(rt.state.balls.length);
    const rt2 = createHost(st, botThink);
    run(rt2, 2000);
    expect(rt2.state.t).toBeGreaterThan(snap.t);
  });

  it("버퍼는 이벤트를 한 번씩만 넘기고, 공 시계를 앞으로 돌린다", () => {
    const rt = createHost(createMatch(9, humans(2)));
    toFight(rt);
    const buf = new SnapBuffer();
    const a = makeSnap(rt.state, 1);
    const first = buf.push(a, 1000);
    expect(first.some((e) => e.k === "go")).toBe(true);
    run(rt, 100);
    const b = makeSnap(rt.state, 2);
    expect(buf.push(b, 1100).some((e) => e.k === "go")).toBe(false);
    expect(buf.ballNow(1150, 0)).toBeCloseTo(b.bt + 50, 0);
  });
});
