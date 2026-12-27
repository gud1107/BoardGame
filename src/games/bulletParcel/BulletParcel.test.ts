import { describe, expect, it } from "vitest";
import { botThink } from "./bot";
import { ARRIVE_MS, BOXES, CLAIM_FROM, DOG_FROM, DOORS, DROP_MS, GRAZE_PER_STAR, GUST_CD_MS, GUST_FIRST_MS, ghostFrom, ghostSeatOf, INTRO_MS, INVULN_MS, LOCKER, MAX_CARRY, MIN_SPEED_K, SCENES, sceneOf, shiftClock, STEP_MS, W } from "./data";
import { SnapBuffer, isSnap, makeSnap, stateFromSnap } from "./net";
import { expand, liveBullets, type LiveBullet, type Volley } from "./patterns";
import { applyInput, autoTarget, canGust, createHost, createMatch, dropBox, dropMs, ghostGust, hitPlayer, sendParcel, speedK, step, popBubble, type Carried, type HostRuntime, type MatchState, type PlayerState } from "./sim";
import { bulletParcelStatDetails } from "./stats";

function run(rt: HostRuntime, ms: number) {
  const n = Math.round(ms / STEP_MS);
  for (let i = 0; i < n; i++) step(rt);
}

/** 사람 n명, 시작 단계까지 */
function playing(n: number, opts = {}): { s: MatchState; rt: HostRuntime } {
  const s = createMatch(42, Array.from({ length: n }, () => ({ bot: false, level: 5 })), opts);
  const rt = createHost(s, botThink);
  run(rt, INTRO_MS + 50);
  expect(s.phase).toBe("play");
  return { s, rt };
}

const carried = (over: Partial<Carried> = {}): Carried => ({ id: 1, kind: "box", door: 0, freshUntil: 0, absent: false, ...over });

const vol = (over: Partial<Volley>): Volley => ({ id: 1, seat: 0, from: -1, kind: "ring", t0: 1000, x: 150, y: 150, a: 0, n: 12, sp: 100, w: 1, seed: 7, ...over });

describe("탄막 택배 — 결정적 탄막", () => {
  it("같은 탄막은 언제 계산해도 같은 탄이 나온다", () => {
    const a = expand(vol({ id: 11, kind: "rain", n: 9 }));
    const b = expand({ ...vol({ id: 11, kind: "rain", n: 9 }) });
    expect(a.bullets.map((x) => [x.x, x.vx, x.vy])).toEqual(b.bullets.map((x) => [x.x, x.vx, x.vy]));
  });

  it("고리는 n발 × 겹 수, 발사 전에는 탄이 없다", () => {
    const v = vol({ id: 12, n: 10, w: 3 });
    expect(expand(v).bullets).toHaveLength(30);
    const out: LiveBullet[] = [];
    expect(liveBullets([v], 0, 999, 0, out)).toHaveLength(0);
    expect(liveBullets([v], 0, 1001, 0, out).length).toBe(10);
    expect(liveBullets([v], 1, 1001, 0, out)).toHaveLength(0);
  });

  it("탄 벽에는 지나갈 틈이 있다", () => {
    const e = expand(vol({ id: 13, kind: "wall", n: 13, w: 3, a: Math.PI / 2 }));
    expect(e.bullets.length).toBe(10);
  });

  it("탄은 마당을 벗어나면 사라지고 end가 마지막 탄 기준이다", () => {
    const e = expand(vol({ id: 14, n: 8, sp: 150 }));
    const out: LiveBullet[] = [];
    expect(liveBullets([vol({ id: 14, n: 8, sp: 150 })], 0, e.end + 1, 0, out)).toHaveLength(0);
    expect(e.end).toBeLessThan(1000 + 2000);
  });

  it("뽁뽁이는 쓴 순간 나와 있던 탄만 지운다", () => {
    const v = vol({ id: 15, n: 12 });
    const out: LiveBullet[] = [];
    expect(liveBullets([v], 0, 1100, 1050, out)).toHaveLength(0);
    expect(liveBullets([v], 0, 1100, 900, out).length).toBe(12);
  });
});

describe("탄막 택배 — 진행", () => {
  it("3초 준비 뒤 시작하고 기본 탄막이 모든 마당에 같은 시각에 온다", () => {
    const { s, rt } = playing(3);
    run(rt, 2000);
    const bySeat = [0, 1, 2].map((seat) => s.volleys.filter((v) => v.seat === seat).map((v) => [v.kind, v.t0, v.seed]));
    expect(bySeat[0].length).toBeGreaterThan(0);
    expect(bySeat[1]).toEqual(bySeat[0]);
    expect(bySeat[2]).toEqual(bySeat[0]);
  });

  it("⭐ 없이는 발송할 수 없다", () => {
    const { s } = playing(2);
    expect(sendParcel(s, 0)).toBe(false);
  });

  it("발송한 택배는 1.8초 뒤 표적 마당에 보낸 사람 탄막으로 도착한다", () => {
    const { s, rt } = playing(2);
    s.players[0].stars = 3;
    expect(sendParcel(s, 0)).toBe(true);
    expect(s.players[0].stars).toBe(0);
    expect(s.parcels).toHaveLength(1);
    expect(s.parcels[0]).toMatchObject({ from: 0, to: 1, weight: 4 });
    run(rt, ARRIVE_MS + 50);
    expect(s.parcels).toHaveLength(0);
    expect(s.volleys.some((v) => v.seat === 1 && v.from === 0)).toBe(true);
    expect(s.players[1].stats.received).toBe(1);
  });

  it("맞발송은 오는 택배를 먼저 지우고(반송) 남은 ⭐만 보낸다", () => {
    const { s } = playing(2);
    s.players[0].stars = 3;
    sendParcel(s, 0);
    s.players[1].stars = 2;
    sendParcel(s, 1);
    expect(s.parcels).toHaveLength(1);
    expect(s.parcels[0]).toMatchObject({ from: 0, to: 1, weight: 2 });
    expect(s.players[1].stats.offsetStars).toBe(2);
    s.players[1].stars = 4;
    sendParcel(s, 1);
    expect(s.parcels).toHaveLength(1);
    expect(s.parcels[0]).toMatchObject({ from: 1, to: 0, weight: 3 });
  });

  it("맞으면 체력 1칸·⭐ 절반을 잃고 잠깐 무적", () => {
    const { s, rt } = playing(2);
    const p = s.players[0];
    p.stars = 5;
    hitPlayer(s, p, 1);
    expect(p.hp).toBe(2);
    expect(p.stars).toBe(2);
    hitPlayer(s, p, 1);
    expect(p.hp).toBe(2);
    run(rt, INVULN_MS + 50);
    hitPlayer(s, p, 1);
    expect(p.hp).toBe(1);
  });

  it("마지막 한 명이 남으면 끝나고, 탈락시킨 사람에게 KO가 붙는다", () => {
    const { s, rt } = playing(3);
    for (const seat of [2, 1]) {
      const p = s.players[seat];
      for (let i = 0; i < 3; i++) {
        hitPlayer(s, p, 0);
        run(rt, INVULN_MS + 20);
      }
    }
    expect(s.phase).toBe("gameOver");
    expect(s.ranks).toEqual([1, 2, 3]);
    expect(s.winner).toBe(0);
    expect(s.players[0].stats.kos).toBe(2);
  });

  it("탈락한 사람에게 가던 택배는 사라진다", () => {
    const { s, rt } = playing(3);
    s.players[0].stars = 2;
    s.players[0].target = 2;
    sendParcel(s, 0);
    const p = s.players[2];
    for (let i = 0; i < 3; i++) {
      hitPlayer(s, p, 1);
      run(rt, INVULN_MS + 20);
    }
    expect(s.parcels.filter((q) => q.to === 2)).toHaveLength(0);
  });

  it("뽁뽁이는 한 판에 한 번", () => {
    const { s } = playing(2);
    expect(popBubble(s, 0)).toBe(true);
    expect(popBubble(s, 0)).toBe(false);
  });

  it("자동 표적은 체력이 가장 많은 상대", () => {
    const { s } = playing(4);
    s.players[1].hp = 1;
    s.players[2].hp = 3;
    s.players[3].hp = 2;
    expect(autoTarget(s, 0)).toBe(2);
  });

  it("혼자 버티기는 쓰러지면 끝난다", () => {
    const { s, rt } = playing(1);
    const p = s.players[0];
    for (let i = 0; i < 3; i++) {
      hitPlayer(s, p, -1);
      run(rt, INVULN_MS + 20);
    }
    expect(s.phase).toBe("gameOver");
    expect(bulletParcelStatDetails(s, 0).soloRuns).toBe(1);
  });
});

describe("탄막 택배 — 👻 유령 돌풍", () => {
  const knock = (s: MatchState, rt: HostRuntime, seat: number) => {
    for (let i = 0; i < 3; i++) {
      hitPlayer(s, s.players[seat], 0);
      run(rt, INVULN_MS + 20);
    }
  };
  it("살아 있는 사람은 못 쓰고, 탈락하면 3초 뒤부터 10초마다 쓸 수 있다", () => {
    const { s, rt } = playing(4);
    expect(ghostGust(s, 3)).toBe(false);
    knock(s, rt, 3);
    expect(s.players[3].alive).toBe(false);
    run(rt, GUST_FIRST_MS - INVULN_MS - 100);
    expect(canGust(s.players[3], s)).toBe(false);
    run(rt, 200);
    expect(ghostGust(s, 3)).toBe(true);
    expect(ghostGust(s, 3)).toBe(false);
    run(rt, GUST_CD_MS + 20);
    expect(ghostGust(s, 3)).toBe(true);
    expect(s.players[3].stats.gusts).toBe(2);
  });
  it("살아 있는 모두의 마당에 같은 탄 비가 내린다 (탈락자 마당 제외)", () => {
    const { s, rt } = playing(4);
    knock(s, rt, 3);
    run(rt, GUST_FIRST_MS);
    const before = s.volleys.length;
    ghostGust(s, 3);
    const added = s.volleys.slice(before);
    expect(added.map((v) => v.seat).sort()).toEqual([0, 1, 2]);
    expect(new Set(added.map((v) => v.seed)).size).toBe(1);
    expect(added.every((v) => ghostSeatOf(v.from) === 3)).toBe(true);
  });
  it("돌풍 탄에 맞으면 쏜 사람의 적중 기록은 늘지만 KO는 안 붙는다", () => {
    const { s, rt } = playing(3);
    knock(s, rt, 2);
    const v = s.players[1];
    v.hp = 1;
    hitPlayer(s, v, ghostFrom(2));
    expect(v.alive).toBe(false);
    expect(s.players[2].stats.gustHits).toBe(1);
    expect(s.players[2].stats.kos).toBe(0);
    expect(s.players[0].stats.kos).toBe(1);
  });
  it("손님 입력 누적값도 첫 입력은 기준으로만 잡는다", () => {
    const { s, rt } = playing(3);
    applyInput(rt, 2, { gust: 5 });
    knock(s, rt, 2);
    run(rt, GUST_FIRST_MS);
    applyInput(rt, 2, { gust: 5 });
    expect(s.players[2].stats.gusts).toBe(0);
    applyInput(rt, 2, { gust: 6 });
    expect(s.players[2].stats.gusts).toBe(1);
  });
});

describe("탄막 택배 — 📦 배송 업무", () => {
  const at = (p: PlayerState, door: number) => {
    p.x = DOORS[door].x;
    p.y = DOORS[door].y;
  };
  /** 업무만 보려고 탄·새 상자는 끈다 */
  const quiet = (n: number) => {
    const g = playing(n);
    g.s.nextAmbientAt = g.s.nextBoxAt = Infinity;
    g.s.volleys = [];
    g.s.boxes = [];
    return g;
  };

  it("상자는 모든 구역에 같은 자리 · 같은 종류 · 같은 호수로 온다", () => {
    const { s, rt } = playing(3);
    run(rt, 6000);
    const of = (seat: number) => s.boxes.filter((b) => b.seat === seat).map((b) => [b.x, b.y, b.kind, b.door, b.absent]);
    expect(of(0).length).toBeGreaterThan(0);
    expect(of(1)).toEqual(of(0));
    expect(of(2)).toEqual(of(0));
  });

  it("맞는 호수 앞에 잠깐 서면 배송 완료, 다른 문은 소용없다", () => {
    const { s, rt } = quiet(2);
    const p = s.players[0];
    p.carry = [carried({ door: 1, kind: "water" })];
    at(p, 0);
    run(rt, 1000);
    expect(p.stats.delivered).toBe(0);
    at(p, 1);
    run(rt, DROP_MS - 60);
    expect(p.stats.delivered).toBe(0);
    run(rt, 120);
    expect(p.stats).toMatchObject({ delivered: 1, heavy: 1, kg: BOXES.water.kg });
    expect(p.stars).toBe(2);
    expect(p.carry).toHaveLength(0);
  });

  it("부재중이면 같은 짐을 무인 택배함까지 다시 날라야 한다", () => {
    const { s, rt } = quiet(2);
    const p = s.players[0];
    p.carry = [carried({ door: 2, absent: true })];
    at(p, 2);
    run(rt, DROP_MS + 60);
    expect(p.stats).toMatchObject({ delivered: 0, absents: 1 });
    expect(p.carry[0].door).toBe(LOCKER);
    at(p, LOCKER);
    run(rt, DROP_MS + 60);
    expect(p.stats.delivered).toBe(1);
  });

  it("신선식품은 늦으면 ⭐가 하나로 준다", () => {
    const { s } = quiet(2);
    const p = s.players[0];
    p.carry = [carried({ kind: "fresh", freshUntil: s.t + 1000 }), carried({ kind: "fresh", freshUntil: s.t - 1 })];
    dropBox(s, p, 0);
    expect(p.stars).toBe(2);
    dropBox(s, p, 0);
    expect(p.stars).toBe(3);
  });

  it("맞으면 파손주의는 전부, 없으면 맨 위 상자 하나가 깨진다", () => {
    const { s, rt } = quiet(2);
    const p = s.players[0];
    p.carry = [carried({ kind: "fragile" }), carried(), carried({ kind: "fragile" })];
    hitPlayer(s, p, -1);
    expect(p.carry.map((c) => c.kind)).toEqual(["box"]);
    expect(p.stats.broken).toBe(2);
    run(rt, INVULN_MS + 20);
    hitPlayer(s, p, -1);
    expect(p.carry).toHaveLength(0);
  });

  it("무거운 짐과 폭염은 걸음을 늦추고, 음료수는 둘 다 무시한다", () => {
    const { s } = quiet(2);
    const p = s.players[0];
    expect(speedK(p, s)).toBe(1);
    p.carry = [carried({ kind: "water" })];
    const loaded = speedK(p, s);
    expect(loaded).toBeLessThan(0.8);
    s.level = SCENES.findIndex((x) => x.id === "heat");
    expect(speedK(p, s)).toBeLessThan(loaded);
    p.carry = [carried({ kind: "water" }), carried({ kind: "water" }), carried({ kind: "water" })];
    expect(speedK(p, s)).toBe(MIN_SPEED_K);
    p.drinkUntil = s.t + 1000;
    expect(speedK(p, s)).toBeGreaterThan(1);
  });

  it("미배송 3건이면 내 구역에만 클레임 탄막이 오고 KO 기록에는 안 잡힌다", () => {
    const { s, rt } = quiet(2);
    s.boxes = [1, 2, 3].map((i) => ({ ...carried({ id: 9000 + i }), seat: 0, x: 60, y: 60, until: s.t + i * 50 }));
    run(rt, 120);
    expect(s.players[0].miss).toBe(2);
    run(rt, 80);
    expect(s.players[0]).toMatchObject({ miss: 0 });
    expect(s.players[0].stats).toMatchObject({ missed: 3, claims: 1 });
    expect(s.volleys.length).toBeGreaterThan(0);
    expect(s.volleys.every((v) => v.seat === 0 && v.from === CLAIM_FROM)).toBe(true);
    expect(ghostSeatOf(CLAIM_FROM)).toBe(-1);
    hitPlayer(s, s.players[0], CLAIM_FROM);
    expect(s.players[0].lastHitFrom).toBe(-1);
  });

  it("개가 있는 집에 내려놓으면 개가 달려든다", () => {
    const { s } = quiet(2);
    s.dogDoor = 3;
    const p = s.players[0];
    at(p, 3);
    p.carry = [carried({ door: 3 })];
    dropBox(s, p, 0);
    expect(s.volleys.some((v) => v.seat === 0 && v.from === DOG_FROM)).toBe(true);
  });

  it("엘리베이터 점검 중에는 호수 앞에서 오래 걸리고 택배함은 그대로", () => {
    const level = SCENES.findIndex((x) => x.id === "stairs");
    expect(dropMs({ level, rush: false }, 0)).toBeGreaterThan(DROP_MS);
    expect(dropMs({ level, rush: false }, LOCKER)).toBe(DROP_MS);
  });

  it("현장 상황은 시간표대로 바뀌고 2분부터는 야간", () => {
    expect([0, 1, 2, 3, 4, 5].map((level) => sceneOf({ level, rush: false }).id)).toEqual(["sort", "dog", "stairs", "heat", "rain", "traffic"]);
    expect(sceneOf({ level: 6, rush: true }).id).toBe("night");
    expect(shiftClock(0)).toBe("07:00");
    expect(shiftClock(120000)).toBe("19:00");
    expect(shiftClock(240000)).toBe("07:00");
  });

  it("혼자 버티기에서는 ⭐ 5개로 뽁뽁이를 다시 채운다", () => {
    const { s } = quiet(1);
    const p = s.players[0];
    p.stars = 5;
    expect(sendParcel(s, 0)).toBe(false);
    popBubble(s, 0);
    expect(sendParcel(s, 0)).toBe(true);
    expect(p).toMatchObject({ stars: 0, bubble: 1 });
  });
});

describe("탄막 택배 — 손님 입력", () => {
  it("첫 입력의 누적값은 기준으로만 잡고, 그다음 늘어난 만큼 처리한다", () => {
    const { s, rt } = playing(2);
    applyInput(rt, 1, { x: 150, y: 200, hits: 4, send: 7, bubble: 2 });
    expect(s.players[1].hp).toBe(3);
    expect(s.players[1].bubble).toBe(1);
    applyInput(rt, 1, { x: 150, y: 200, hits: 5 });
    expect(s.players[1].hp).toBe(2);
  });

  it("스침 10번이면 ⭐ 하나", () => {
    const { s, rt } = playing(2);
    applyInput(rt, 1, { grazes: 0 });
    applyInput(rt, 1, { grazes: GRAZE_PER_STAR });
    expect(s.players[1].stars).toBe(1);
  });

  it("상자 들기는 그 구역·가까운 자리만 인정하고, 최대 3개", () => {
    const { s, rt } = playing(2);
    run(rt, 1000);
    const b = s.boxes.find((x) => x.seat === 1)!;
    expect(b).toBeTruthy();
    applyInput(rt, 1, { x: b.x, y: b.y, picks: [] });
    s.players[1].x = b.x;
    s.players[1].y = b.y;
    applyInput(rt, 0, { x: b.x, y: b.y, picks: [b.id] });
    expect(s.players[0].carry).toHaveLength(0);
    s.players[1].carry = [carried(), carried(), carried()];
    applyInput(rt, 1, { x: b.x, y: b.y, picks: [b.id] });
    expect(s.players[1].carry).toHaveLength(MAX_CARRY);
    s.players[1].carry = [];
    applyInput(rt, 1, { x: b.x, y: b.y, picks: [b.id] });
    expect(s.players[1].carry[0]).toMatchObject({ id: b.id, door: b.door, kind: b.kind });
    expect(s.boxes.some((x) => x.id === b.id)).toBe(false);
  });

  it("너무 먼 위치 보고는 속도 한도까지만 움직인다", () => {
    const { s, rt } = playing(2);
    const p = s.players[1];
    applyInput(rt, 1, { x: p.x, y: p.y });
    run(rt, 50);
    const x0 = p.x;
    applyInput(rt, 1, { x: W - 8, y: p.y });
    expect(p.x - x0).toBeLessThan(40);
  });
});

describe("탄막 택배 — 스냅샷", () => {
  it("스냅샷은 왕복해도 같은 상태이고 깨진 패킷은 거른다", () => {
    const { s, rt } = playing(3);
    run(rt, 3000);
    const snap = makeSnap(s, 5);
    expect(isSnap(snap)).toBe(true);
    expect(isSnap({ ...snap, v: 1 })).toBe(false);
    const back = stateFromSnap(snap);
    expect(back.volleys).toEqual(s.volleys);
    expect(back.players.length).toBe(3);
  });

  it("버퍼는 새 이벤트만 돌려주고 다른 판 스냅샷이 오면 비운다", () => {
    const { s, rt } = playing(2);
    const buf = new SnapBuffer();
    s.players[0].stars = 1;
    sendParcel(s, 0);
    const e1 = buf.push(makeSnap(s, 1), 0);
    expect(e1.some((e) => e.k === "send")).toBe(true);
    run(rt, 100);
    expect(buf.push(makeSnap(s, 2), 100).some((e) => e.k === "send")).toBe(false);
  });
});
