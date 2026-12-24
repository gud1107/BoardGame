import { describe, expect, it } from "vitest";
import { botThink } from "./bot";
import { ARRIVE_MS, GRAZE_PER_STAR, GUST_CD_MS, GUST_FIRST_MS, ghostFrom, ghostSeatOf, INTRO_MS, INVULN_MS, MAX_STARS, STEP_MS, W } from "./data";
import { SnapBuffer, isSnap, makeSnap, stateFromSnap } from "./net";
import { expand, liveBullets, type LiveBullet, type Volley } from "./patterns";
import { applyInput, autoTarget, canGust, createHost, createMatch, ghostGust, hitPlayer, sendParcel, step, popBubble, type HostRuntime, type MatchState } from "./sim";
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

  it("⭐ 줍기는 그 마당·가까운 자리만 인정하고, 최대 5개", () => {
    const { s, rt } = playing(2);
    run(rt, 1000);
    const st = s.stars.find((x) => x.seat === 1)!;
    expect(st).toBeTruthy();
    applyInput(rt, 1, { x: st.x, y: st.y, picks: [] });
    applyInput(rt, 0, { x: st.x, y: st.y, picks: [st.id] });
    expect(s.players[0].stars).toBe(0);
    applyInput(rt, 1, { x: st.x, y: st.y, picks: [st.id] });
    expect(s.players[1].stars).toBe(1);
    s.players[1].stars = MAX_STARS;
    const other = s.stars.find((x) => x.seat === 1);
    if (other) {
      applyInput(rt, 1, { x: other.x, y: other.y, picks: [other.id] });
      expect(s.players[1].stars).toBe(MAX_STARS);
    }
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
    expect(isSnap({ v: 1 })).toBe(false);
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
