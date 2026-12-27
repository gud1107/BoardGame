import { describe, expect, it } from "vitest";
import { ACCEL, DOOR_GRACE_MS, DOWN_GUARD_MS, DOWN_MS, DRAG, HEAL_MS, HP_MAX, HURT_SPEED, LOCK_MS, LEAK_REVEAL_FRAC, PUNCH_CD_MS, PUSH_CD_MS, sanitizeOptions, type GameOptions } from "./data";
import { POD_R, boatInside, deckFor, podAt } from "./deck";
import { SnapBuffer, isSnap, makeSnap, stateFromSnap } from "./net";
import {
  aliveCount,
  boatFits,
  canBet,
  computeRanks,
  createHost,
  createMatch,
  lockFrac,
  pickCall,
  pressHeal,
  pressPunch,
  pressPush,
  setInput,
  step,
  type HostRuntime,
  type MatchState,
} from "./sim";
import { lifeboatRushStatDetails } from "./stats";

/** 딱 맞춰 타! 규칙 단위 테스트 (룰북 §4~§8). 사람 좌석(입력 없음)만 두고 몸을 직접 옮겨 확인한다. */

function humans(n: number, options: Partial<GameOptions> = {}): { s: MatchState; rt: HostRuntime } {
  const s = createMatch(42, Array.from({ length: n }, () => ({ bot: false, level: 5 })), { incidents: false, ...options });
  const rt = createHost(s, null);
  return { s, rt };
}

function stepMs(rt: HostRuntime, ms: number) {
  const end = rt.state.t + ms;
  while (rt.state.t < end) step(rt);
}

/** 산책 → 호출 → 질주까지 바로 넘기고, 부른 인원·열린 보트를 원하는 값으로 고정한다 */
function toRun(rt: HostRuntime, n: number, open: number[]) {
  const s = rt.state;
  let guard = 0;
  while (s.phase !== "wander" && guard++ < 10_000) step(rt);
  s.phaseEnd = s.t;
  step(rt);
  expect(s.phase).toBe("call");
  s.phaseEnd = s.t;
  step(rt);
  expect(s.phase).toBe("run");
  const c = s.call!;
  c.n = n;
  c.n0 = n;
  c.open = [...open];
  c.incident = null;
  c.leaky = -1;
  c.correctionAt = 0;
  c.waveAt = 0;
  c.hats = false;
  s.boats.forEach((b, i) => {
    b.state = open.includes(i) ? "open" : "closed";
    b.lockStart = -1;
  });
}

/** 좌석들을 보트 b 안에 나란히 세운다 */
function board(s: MatchState, b: number, seats: number[]) {
  const g = deckFor(s.seatCount).boats[b];
  const px = -g.dz;
  const pz = g.dx;
  seats.forEach((seat, k) => {
    const off = (k - (seats.length - 1) / 2) * 0.85;
    const p = s.players[seat];
    p.x = g.cx + px * off;
    p.z = g.cz + pz * off;
    p.vx = 0;
    p.vz = 0;
  });
}

/** 좌석을 갑판 가운데 근처로 */
function toDeck(s: MatchState, seat: number) {
  const p = s.players[seat];
  const a = (seat / s.seatCount) * Math.PI * 2;
  p.x = Math.cos(a) * 4.5;
  p.z = Math.sin(a) * 4.5;
  p.vx = 0;
  p.vz = 0;
}

describe("갑판", () => {
  it("인원에 맞춰 갑판 크기·보트 수가 정해진다", () => {
    expect(deckFor(3).boats.length).toBe(6);
    expect(deckFor(6).boats.length).toBe(6);
    expect(deckFor(7).boats.length).toBe(8);
    expect(deckFor(9).boats.length).toBe(8);
    expect(deckFor(10).boats.length).toBe(10);
    expect(deckFor(12).boats.length).toBe(10);
    expect(deckFor(12).radius).toBeGreaterThan(deckFor(3).radius);
  });

  it("보트 안쪽 점은 그 보트, 갑판 가운데는 -1", () => {
    for (const n of [4, 8, 12]) {
      const g = deckFor(n);
      for (const b of g.boats) expect(podAt(g, boatInside(b).x, boatInside(b).z)).toBe(b.i);
      expect(podAt(g, 0, 0)).toBe(-1);
      expect(podAt(g, 3, 0)).toBe(-1);
      // 보트끼리 겹치지 않는다
      for (const a of g.boats) for (const b of g.boats) if (a.i < b.i) expect(Math.hypot(a.cx - b.cx, a.cz - b.cz)).toBeGreaterThan(POD_R * 2);
    }
  });
});

describe("호출 숫자·열리는 보트 수", () => {
  it("열린 보트 × 인원은 언제나 남은 사람보다 적다 (꼭 누군가는 못 탄다)", () => {
    const st = { rng: 12345 };
    for (let alive = 3; alive <= 12; alive++) {
      const boats = deckFor(alive).boats.length;
      for (let i = 0; i < 300; i++) {
        const { n, open } = pickCall(st, alive, boats, i % 3);
        expect(n).toBeGreaterThanOrEqual(2);
        expect(n).toBeLessThanOrEqual(5);
        expect(open).toBeGreaterThanOrEqual(1);
        expect(open).toBeLessThanOrEqual(boats - 1);
        expect(open * n).toBeLessThan(alive);
      }
    }
  });

  it("두 명 남으면 결승: 1명, 보트 1척", () => {
    expect(pickCall({ rng: 1 }, 2, 6)).toEqual({ n: 1, open: 1 });
  });

  it("바로 앞 라운드 숫자는 피할 수 있으면 피한다", () => {
    const st = { rng: 777 };
    let same = 0;
    for (let i = 0; i < 200; i++) if (pickCall(st, 12, 10, 3).n === 3) same++;
    expect(same).toBe(0);
  });
});

describe("🔒 잠금", () => {
  it(`딱 N명이 ${LOCK_MS}ms 이어지면 잠긴다`, () => {
    const { s, rt } = humans(6);
    toRun(rt, 2, [0, 1]);
    board(s, 0, [0, 1]);
    stepMs(rt, LOCK_MS * 0.5);
    expect(s.boats[0].state).toBe("open");
    expect(lockFrac(s, 0)).toBeGreaterThan(0.3);
    stepMs(rt, LOCK_MS * 0.6);
    expect(s.boats[0].state).toBe("locked");
    expect(s.events.some((e) => e.k === "lock" && e.b === 0)).toBe(true);
    expect(s.players[0].stats.locks).toBe(1);
  });

  it("넘치면 안 잠기고, 들고나면 게이지가 처음부터", () => {
    const { s, rt } = humans(6);
    toRun(rt, 2, [0, 1]);
    board(s, 0, [0, 1, 2]);
    stepMs(rt, LOCK_MS * 1.5);
    expect(s.boats[0].state).toBe("open");
    expect(lockFrac(s, 0)).toBe(0);
    // 한 명 나가면 그때부터 다시 잰다
    toDeck(s, 2);
    board(s, 0, [0, 1]);
    stepMs(rt, LOCK_MS * 0.4);
    const before = lockFrac(s, 0);
    toDeck(s, 1);
    stepMs(rt, 50);
    expect(lockFrac(s, 0)).toBe(0);
    board(s, 0, [0, 1]);
    stepMs(rt, 50);
    expect(lockFrac(s, 0)).toBeLessThan(before);
  });

  it("잠긴 보트는 문이 닫혀 들어갈 수 없다", () => {
    const { s, rt } = humans(6);
    toRun(rt, 2, [0, 1]);
    board(s, 0, [0, 1]);
    stepMs(rt, LOCK_MS + 100);
    expect(s.boats[0].state).toBe("locked");
    // 문 앞에서 안쪽으로 달려도 못 들어간다
    const g = deckFor(6).boats[0];
    const p = s.players[2];
    p.x = g.dx * (g.doorD - 1.2);
    p.z = g.dz * (g.doorD - 1.2);
    setInput(rt, 2, { mx: g.dx, mz: g.dz });
    stepMs(rt, 1500);
    expect(p.pod).toBe(-1);
  });

  it("🎩 모자 규칙: 같은 모자끼리만 맞는다", () => {
    const { s, rt } = humans(6);
    toRun(rt, 2, [0, 1]);
    s.call!.hats = true;
    s.players.forEach((p) => (p.hat = p.seat % 2));
    board(s, 0, [0, 1]);
    stepMs(rt, 30);
    expect(boatFits(s, 0)).toBe(false);
    toDeck(s, 1);
    board(s, 0, [0, 2]);
    stepMs(rt, 30);
    expect(boatFits(s, 0)).toBe(true);
  });

  it(`🕳️ 구멍 난 보트는 게이지 ${LEAK_REVEAL_FRAC * 100}%에서 들키고, 그 안은 실패`, () => {
    const { s, rt } = humans(6);
    toRun(rt, 2, [0, 1]);
    s.call!.leaky = 0;
    s.call!.incident = "leaky";
    board(s, 0, [0, 1]);
    board(s, 1, [2, 3]); // 아무도 못 살면 무효라서, 다른 보트 하나는 살린다
    stepMs(rt, LOCK_MS * (LEAK_REVEAL_FRAC + 0.05));
    expect(s.boats[0].state).toBe("leaky");
    expect(s.players[0].stats.leaks).toBe(1);
    s.phaseEnd = s.t - DOOR_GRACE_MS; // 시계 0 + 문 닫힘까지 끝난 상태로
    step(rt);
    expect(s.phase).toBe("judge");
    expect(s.players[0].alive).toBe(false);
  });

  it("🔁 정정 방송: 잠긴 보트가 다시 열리고 숫자가 바뀐다", () => {
    const { s, rt } = humans(8);
    toRun(rt, 2, [0, 1]);
    board(s, 0, [0, 1]);
    stepMs(rt, LOCK_MS + 100);
    expect(s.boats[0].state).toBe("locked");
    s.call!.incident = "correction";
    s.call!.n1 = 3;
    s.call!.correctionAt = s.t + 20;
    stepMs(rt, 60);
    expect(s.call!.n).toBe(3);
    expect(s.boats[0].state).toBe("open");
    expect(s.events.some((e) => e.k === "unlock")).toBe(true);
  });
});

describe("⚖️ 판정", () => {
  it("서바이벌: 잠긴 보트만 살고 나머지는 탈락", () => {
    const { s, rt } = humans(6);
    toRun(rt, 2, [0, 1]);
    board(s, 0, [0, 1]);
    board(s, 1, [2, 3, 4]);
    stepMs(rt, LOCK_MS + 100);
    s.phaseEnd = s.t - DOOR_GRACE_MS; // 시계 0 + 문 닫힘까지 끝난 상태로
    step(rt);
    expect(s.phase).toBe("judge");
    expect(s.players.filter((p) => p.alive).map((p) => p.seat)).toEqual([0, 1]);
    expect(s.players[5].outRound).toBe(s.round);
    expect(s.boats[0].state).toBe("saved");
    expect(s.boats[1].state).toBe("sunk");
  });

  it("시간이 끝나는 순간 인원이 딱 맞으면 안 잠겨도 산다", () => {
    const { s, rt } = humans(6);
    toRun(rt, 2, [0, 1]);
    s.phaseEnd = s.t + 300;
    board(s, 1, [3, 4]);
    stepMs(rt, 300 + DOOR_GRACE_MS + 50);
    expect(s.phase).toBe("judge");
    expect(s.players[3].alive && s.players[4].alive).toBe(true);
    expect(s.players[3].stats.clutch).toBe(1);
    expect(aliveCount(s)).toBe(2);
  });

  it(`시계가 0이 된 뒤 ${DOOR_GRACE_MS}ms(문 닫히는 중) 안에 들어온 것도 인정 — 손님 입력 지연 흡수`, () => {
    const { s, rt } = humans(6);
    toRun(rt, 2, [0, 1]);
    board(s, 0, [0, 1]);
    stepMs(rt, LOCK_MS + 100);
    s.phaseEnd = s.t;
    stepMs(rt, DOOR_GRACE_MS - 100);
    expect(s.phase).toBe("run");
    board(s, 1, [3, 4]);
    stepMs(rt, 150);
    expect(s.phase).toBe("judge");
    expect(s.players[3].alive && s.players[4].alive).toBe(true);
  });

  it("아무도 못 타면 무효 — 아무도 탈락하지 않는다", () => {
    const { s, rt } = humans(5);
    toRun(rt, 2, [0, 1]);
    s.phaseEnd = s.t - DOOR_GRACE_MS; // 시계 0 + 문 닫힘까지 끝난 상태로
    step(rt);
    expect(s.events.some((e) => e.k === "judge" && e.void)).toBe(true);
    expect(aliveCount(s)).toBe(5);
    expect(s.voidStreak).toBe(1);
  });

  it("목숨 모드: 못 타면 목숨만 하나 잃는다", () => {
    const { s, rt } = humans(5, { mode: "lives" });
    toRun(rt, 2, [0, 1]);
    board(s, 0, [0, 1]);
    stepMs(rt, LOCK_MS + 100);
    s.phaseEnd = s.t - DOOR_GRACE_MS; // 시계 0 + 문 닫힘까지 끝난 상태로
    step(rt);
    expect(s.players[3].lives).toBe(2);
    expect(s.players[3].alive).toBe(true);
    expect(s.players[0].lives).toBe(3);
  });

  it("점수전: 아무도 탈락하지 않고, 전원 실패도 무효가 아니다", () => {
    const { s, rt } = humans(5, { mode: "score" });
    toRun(rt, 2, [0, 1]);
    s.phaseEnd = s.t - DOOR_GRACE_MS; // 시계 0 + 문 닫힘까지 끝난 상태로
    step(rt);
    expect(s.events.some((e) => e.k === "judge" && !e.void)).toBe(true);
    expect(aliveCount(s)).toBe(5);
    expect(s.players[0].stats.fails).toBe(1);
  });
});

describe("🤚 밀치기", () => {
  it("산책 중엔 못 밀고, 질주 중엔 앞사람을 밀고 재사용 대기", () => {
    const { s, rt } = humans(4);
    let guard = 0;
    while (s.phase !== "wander" && guard++ < 10_000) step(rt);
    const a = s.players[0];
    const b = s.players[1];
    const place = () => {
      a.x = 0;
      a.z = 4;
      a.vx = a.vz = 0;
      a.face = 0;
      b.x = 1.0;
      b.z = 4;
      b.vx = b.vz = 0;
      toDeck(s, 2);
      toDeck(s, 3);
    };
    place();
    pressPush(rt, 0);
    stepMs(rt, 300); // 누른 입력은 0.2초까지만 기다렸다가 버려진다
    expect(s.phase).toBe("wander");
    expect(a.stats.pushes).toBe(0);
    toRun(rt, 2, [0, 1]);
    place();
    pressPush(rt, 0);
    step(rt);
    expect(a.stats.pushHits).toBe(1);
    expect(b.move).toBe("stagger");
    expect(b.vx).toBeGreaterThan(3);
    expect(a.pushCdAt).toBeGreaterThan(s.t + PUSH_CD_MS - 100);
    place();
    pressPush(rt, 0);
    step(rt);
    expect(a.stats.pushes).toBe(1);
  });

  it("밀치기를 끈 방에선 아무 일도 없다", () => {
    const { s, rt } = humans(4, { push: false });
    toRun(rt, 2, [0, 1]);
    pressPush(rt, 0);
    step(rt);
    expect(s.players[0].stats.pushes).toBe(0);
  });
});

describe("👊 공격 · 🤕 부상 · 🩹 붕대", () => {
  /** 0번이 1번을 마주 보고, 나머지는 멀리 */
  const face = (s: MatchState) => {
    const [a, b, c, d] = s.players;
    Object.assign(a, { x: 0, z: 3, vx: 0, vz: 0, face: 0 });
    Object.assign(b, { x: 1, z: 3, vx: 0, vz: 0, face: Math.PI });
    Object.assign(c, { x: -3, z: -3, vx: 0, vz: 0 });
    Object.assign(d, { x: 3, z: -3, vx: 0, vz: 0 });
  };
  const punch = (rt: HostRuntime) => {
    face(rt.state);
    pressPunch(rt, 0);
    step(rt);
  };

  it("세 대 맞으면 넘어졌다가 부상으로 느려지고, 잠깐 무적", () => {
    const { s, rt } = humans(4);
    toRun(rt, 2, [0, 1]);
    const [a, b] = s.players;
    for (let k = 0; k < HP_MAX; k++) {
      expect(b.hurt).toBe(false);
      punch(rt);
      expect(a.stats.punchHits).toBe(k + 1);
      if (k < HP_MAX - 1) stepMs(rt, PUNCH_CD_MS + 20);
    }
    expect(b.move).toBe("down");
    expect(b.hurt).toBe(true);
    expect([a.stats.downs, b.stats.knocked]).toEqual([1, 1]);
    stepMs(rt, DOWN_MS + 40);
    expect(b.move).toBe("none");
    // 일어난 직후엔 맞지 않는다
    punch(rt);
    expect(a.stats.punchHits).toBe(HP_MAX);
    stepMs(rt, DOWN_GUARD_MS);
    // 부상: 최고 속도가 느리다
    Object.assign(b, { x: -3, z: 3, vx: 0, vz: 0 });
    setInput(rt, 1, { mx: 1, mz: 0, push: 0, bet: -1 });
    stepMs(rt, 700);
    expect(Math.hypot(b.vx, b.vz)).toBeLessThan((ACCEL / DRAG) * HURT_SPEED + 0.05);
    // 부상이면 주먹을 못 쓴다
    pressPunch(rt, 1);
    step(rt);
    expect(b.stats.punches).toBe(0);
  });

  it("붕대: 가만히 있으면 낫고, 움직이면 취소, 멀쩡하면 안 감는다", () => {
    const { s, rt } = humans(4);
    toRun(rt, 2, [0, 1]);
    face(s);
    const b = s.players[1];
    pressHeal(rt, 1);
    step(rt);
    expect(b.healAt).toBe(-1);
    b.hp = 1;
    b.hurt = true;
    pressHeal(rt, 1);
    stepMs(rt, 300);
    expect(b.healAt).toBeGreaterThan(0);
    setInput(rt, 1, { mx: 1, mz: 0, push: 0, bet: -1 });
    step(rt);
    expect(b.healAt).toBe(-1);
    setInput(rt, 1, { mx: 0, mz: 0, push: 0, bet: -1 });
    pressHeal(rt, 1);
    stepMs(rt, HEAL_MS + 40);
    expect([b.hp, b.hurt, b.stats.heals]).toEqual([HP_MAX, false, 1]);
  });

  it("1인칭 시선(aim)으로 때리고, 등 뒤는 안 맞는다", () => {
    const { s, rt } = humans(4);
    toRun(rt, 2, [0, 1]);
    face(s);
    setInput(rt, 0, { mx: 0, mz: 0, push: 0, bet: -1, punch: 1, aim: Math.PI });
    step(rt);
    expect([s.players[0].stats.punches, s.players[0].stats.punchHits]).toEqual([1, 0]);
    stepMs(rt, PUNCH_CD_MS + 20);
    face(s);
    setInput(rt, 0, { mx: 0, mz: 0, push: 0, bet: -1, punch: 2, aim: 0 });
    step(rt);
    expect(s.players[0].stats.punchHits).toBe(1);
  });

  it("다음 라운드엔 모두 낫고, 공격을 끈 방에선 아무 일도 없다", () => {
    const { s, rt } = humans(4, { mode: "score" });
    toRun(rt, 2, [0, 1]);
    Object.assign(s.players[1], { hp: 1, hurt: true });
    let guard = 0;
    while (s.round < 2 && guard++ < 60 * 60) step(rt);
    expect([s.players[1].hp, s.players[1].hurt]).toEqual([HP_MAX, false]);
    const off = humans(4, { fight: false });
    toRun(off.rt, 2, [0, 1]);
    punch(off.rt);
    expect(off.s.players[0].stats.punches).toBe(0);
  });

  it("공격이 없던 예전 스냅샷을 이어받아도 체력이 채워진다", () => {
    const { s } = humans(4);
    const snap = JSON.parse(JSON.stringify(makeSnap(s, 1)));
    for (const p of snap.players) for (const k of ["hp", "hurt", "guardUntil", "healAt", "punchCdAt"]) delete p[k];
    delete snap.options.fight;
    const back = stateFromSnap(snap);
    expect(back.players[0].hp).toBe(HP_MAX);
    expect(back.options.fight).toBe(false);
  });
});

describe("🐦 유령 갈매기", () => {
  it("탈락한 사람만, 호출~문 열린 뒤 3초 안에 예측하고 맞히면 +1", () => {
    const { s, rt } = humans(6);
    toRun(rt, 2, [0, 1]);
    s.players[5].alive = false;
    s.players[5].outRound = 1;
    expect(canBet(s, 0)).toBe(false);
    expect(canBet(s, 5)).toBe(true);
    setInput(rt, 5, { bet: 0 });
    board(s, 0, [0, 1]);
    stepMs(rt, LOCK_MS + 100);
    expect(canBet(s, 5)).toBe(s.t < s.runStart + 3000);
    s.phaseEnd = s.t - DOOR_GRACE_MS; // 시계 0 + 문 닫힘까지 끝난 상태로
    step(rt);
    expect(s.players[5].gull).toBe(1);
    expect(s.players[5].stats.betWins).toBe(1);
  });
});

describe("순위·기록·네트워크", () => {
  it("서바이벌: 늦게 탈락할수록 위, 같은 라운드면 흥 ⭐", () => {
    const { s } = humans(4);
    s.players[0].alive = true;
    for (const [seat, out, dance] of [
      [1, 3, 0],
      [2, 2, 5000],
      [3, 2, 1000],
    ] as const) {
      s.players[seat].alive = false;
      s.players[seat].outRound = out;
      s.players[seat].stats.danceMs = dance;
    }
    expect(computeRanks(s)).toEqual([1, 2, 3, 4]);
  });

  it("스냅샷 왕복 + 깨진 패킷 거르기", () => {
    const { s, rt } = humans(5);
    stepMs(rt, 5000);
    const snap = makeSnap(s, 9);
    expect(isSnap(snap)).toBe(true);
    expect(isSnap({ v: 1 })).toBe(false);
    expect(isSnap(null)).toBe(false);
    const back = stateFromSnap(JSON.parse(JSON.stringify(snap)));
    expect(back.players.length).toBe(5);
    expect(back.round).toBe(s.round);
    expect((back as { seq?: number }).seq).toBeUndefined();
  });

  it("옵션 정리 + 상세 기록 키", () => {
    expect(sanitizeOptions(null)).toEqual({ mode: "survival", callStyle: "number", incidents: true, push: true, fight: true });
    expect(sanitizeOptions({ mode: "x" as never, callStyle: "math", incidents: false, push: false })).toEqual({ mode: "survival", callStyle: "math", incidents: false, push: false, fight: true });
    const { s } = humans(3);
    const d = lifeboatRushStatDetails(s, 0);
    for (const k of ["survived", "maxSurvived", "fails", "wins", "lastIn", "kickOuts", "danceSec", "betWins", "perfect"]) expect(d).toHaveProperty(k);
  });
});

describe("SnapBuffer 보간 (렉 수정 2026-12-25)", () => {
  /** 한 사람이 x축으로 4m/s 걷는 스냅샷을 everyMs 간격으로 넣고, 그 사이 프레임마다 그린 x를 모은다 */
  function walk(everyMs: number, jitterMs = 0) {
    const { s, rt } = humans(4);
    stepMs(rt, 4000); // 카운트다운 → 산책
    const buf = new SnapBuffer();
    const xs: number[] = [];
    let seq = 0;
    let arrive = 0;
    for (let k = 0; k < 40; k++) {
      s.players[1].x = -3 + (s.t / 1000) * 4 - 16;
      s.players[1].vx = 4;
      buf.push(makeSnap(s, ++seq), arrive + (k % 3 === 1 ? jitterMs : 0));
      for (let f = 0; f < everyMs; f += 16) xs.push(buf.body(1, arrive + f)!.x);
      stepMs(rt, everyMs);
      arrive += everyMs;
    }
    return xs.slice(30);
  }
  it("방장(33ms마다)도 프레임마다 앞으로 움직인다 — 예전엔 30Hz 계단", () => {
    const xs = walk(33);
    let still = 0;
    for (let i = 1; i < xs.length; i++) if (xs[i] - xs[i - 1] < 1e-6) still++;
    expect(still).toBe(0);
  });
  it("손님(100ms마다 + 도착이 들쭉날쭉)도 뒤로 튀지 않는다", () => {
    const xs = walk(100, 45);
    for (let i = 1; i < xs.length; i++) expect(xs[i]).toBeGreaterThanOrEqual(xs[i - 1] - 0.02);
  });
});

describe("산책은 배경음 마디 끝에서 끝난다", () => {
  it("마디 길이 = 3/4박 × BGM 빠르기", async () => {
    const { BGM_BPM } = await import("./lifeboatRushSound");
    const { WANDER_BAR_MS } = await import("./data");
    expect(WANDER_BAR_MS).toBeCloseTo((60_000 / BGM_BPM) * 3, 6);
  });
  it("라운드마다 산책 길이가 마디의 정수배 (첫 판 6마디, 그 뒤 4~6마디)", async () => {
    const { WANDER_BAR_MS } = await import("./data");
    for (let seed = 1; seed <= 20; seed++) {
      const s = createMatch(seed, Array.from({ length: 5 }, () => ({ bot: true, level: 5 })), { incidents: false });
      const rt = createHost(s, null);
      let guard = 0;
      while (s.phase !== "wander" && guard++ < 1000) step(rt);
      const bars = (s.phaseEnd - s.phaseStart) / WANDER_BAR_MS;
      expect(Math.round(bars)).toBe(6);
      expect(Math.abs(bars - Math.round(bars))).toBeLessThan(1e-6);
    }
  });
});
