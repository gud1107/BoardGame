import { describe, expect, it } from "vitest";
import { STAGES } from "./data";
import { newSim, type Sim } from "./sim";
import {
  DEFAULT_OPTIONS, DUEL_RESULT_MS, GUESS_MS, HEAL, LOAD_MIN_MS, LOAD_MS, PICK_MS, RESULT_MS, STAND_IN,
  awards, bet, canPick, finish, isSeries, lapsOf, loaded, newSeries, nextUp, pick, ranksOf, setAway, sideOf, tick, type Series,
} from "./series";

const seeded = (n: number) => {
  let x = n;
  return () => {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    return x / 0x7fffffff;
  };
};

/** 그 쪽이 이긴 마지막 상태 */
function ended(s: Series, side: 0 | 1, o: { hp?: number; dmg?: [number, number]; perfect?: boolean } = {}): Sim {
  const e = newSim(s.match!.rules);
  e.f[side].hp = o.hp ?? 300;
  e.f[1 - side].hp = 0;
  e.f[side].sD = o.dmg?.[0] ?? 900;
  e.f[1 - side].sD = o.dmg?.[1] ?? 500;
  e.f[side].gauge = 640;
  e.f[side].sP = o.perfect ? 1 : 0;
  return e;
}

/** 고르기를 끝내고 첫 시합이 시작된 상태 */
function start(n: number, rnd: () => number, bots = 0) {
  let s = newSeries(Array.from({ length: n }, (_, i) => ({ bot: i >= n - bots ? 5 : 0, ch: i % 6 })), DEFAULT_OPTIONS, rnd);
  for (let i = 0; i < n; i++) s = pick(s, i, i % 6, true);
  s = tick(s, 0, rnd);
  s = tick(s, 700, rnd);
  return fight(s, rnd);
}
function fight(s: Series, rnd: () => number) {
  expect(s.phase).toBe("load");
  s = loaded(loaded(s, s.match!.no, 0), s.match!.no, 1);
  s = tick(s, LOAD_MIN_MS, rnd);
  expect(s.phase).toBe("fight");
  return s;
}

describe("한판 붙자! 방의 진행", () => {
  it("모두 고르면 곧 시작하고, 안 고른 사람이 있으면 시간이 다 될 때까지 기다린다", () => {
    const rnd = seeded(1);
    let s = newSeries([{ bot: 0 }, { bot: 0 }], DEFAULT_OPTIONS, rnd);
    s = pick(s, 0, 3, true);
    s = tick(s, 5000, rnd);
    expect(s.phase).toBe("pick");
    s = tick(s, PICK_MS, rnd);
    expect(s.phase).toBe("load");
    expect(s.match!.rules.chars[0]).toBe(3);
    expect(s.match!.seats).toEqual([0, 1]);
  });

  it("둘이면 여러 라운드의 1:1, 셋부터는 한 라운드씩 연승전", () => {
    expect(start(2, seeded(2)).match!.rules.need).toBe(2);
    expect(start(3, seeded(2)).match!.rules.need).toBe(1);
    expect(lapsOf(DEFAULT_OPTIONS, 4)).toBe(2);
    expect(lapsOf(DEFAULT_OPTIONS, 6)).toBe(1);
  });

  it("두 기기가 다 불러올 때까지 기다리되 끝없이 기다리지는 않는다", () => {
    const rnd = seeded(3);
    let s = newSeries([{ bot: 0 }, { bot: 0 }], DEFAULT_OPTIONS, rnd);
    s = tick(s, PICK_MS, rnd);
    s = loaded(s, s.match!.no, 0);
    s = tick(s, 5000, rnd);
    expect(s.phase).toBe("load");
    expect(loaded(s, 99, 1)).toBe(s); // 다른 시합의 소식
    s = tick(s, LOAD_MS, rnd);
    expect(s.phase).toBe("fight");
  });

  it("1:1은 한 시합으로 끝나고 이긴 사람이 1등", () => {
    const rnd = seeded(4);
    let s = start(2, rnd);
    s = finish(s, 1, ended(s, 1));
    expect(s.phase).toBe("result");
    s = tick(s, DUEL_RESULT_MS, rnd);
    expect(s.phase).toBe("over");
    expect(s.ranks).toEqual([2, 1]);
  });

  it("연승전: 이긴 사람이 왼쪽에 남아 체력을 조금 채우고, 진 사람은 맨 뒤로", () => {
    const rnd = seeded(5);
    let s = start(4, rnd);
    const [a, b] = s.match!.seats;
    const next = s.queue[0];
    expect(nextUp(s)).toBe(next);
    s = finish(s, 1, ended(s, 1, { hp: 200 }));
    expect(s.queue.at(-1)).toBe(a);
    const no = s.match!.no;
    s = tick(s, RESULT_MS, rnd);
    expect(s.match!.no).toBe(no + 1);
    expect(s.match!.seats).toEqual([b, next]);
    const mine = s.match!.rules;
    expect(mine.hp[0]).toBeGreaterThan(HEAL);
    expect(mine.hp[0]).toBeLessThan(1000);
    expect(mine.hp[1]).toBe(1000);
    expect(mine.gauge).toEqual([640, 0]);
  });

  it("모두 정한 횟수만큼 오르면 끝난다 — 한 사람이 계속 이겨도", () => {
    for (const n of [3, 4, 5, 6]) {
      const rnd = seeded(n);
      let s = start(n, rnd);
      const champ = s.match!.seats[0];
      let fights = 0;
      while (s.phase !== "over") {
        s = finish(s, 0, ended(s, 0));
        fights++;
        s = tick(s, RESULT_MS, rnd);
        if (s.phase === "load") s = fight(s, rnd);
        expect(fights).toBeLessThan(40);
      }
      const laps = lapsOf(DEFAULT_OPTIONS, n);
      expect(fights).toBe(laps * (n - 1));
      expect(s.ranks![champ]).toBe(1);
      s.seats.forEach((r, i) => expect(r.in).toBe(i === champ ? 1 : laps));
      expect(s.seats[champ].best).toBe(fights);
    }
  });

  it("도전자가 늘 이겨도 모두 정한 횟수보다 많이 오르지 않는다", () => {
    const rnd = seeded(9);
    let s = start(4, rnd);
    while (s.phase !== "over") {
      s = finish(s, 1, ended(s, 1));
      s = tick(s, RESULT_MS, rnd);
      if (s.phase === "load") s = fight(s, rnd);
    }
    expect(s.seats.map((r) => r.in)).toEqual([2, 2, 2, 2]);
  });

  it("링 밖에서는 다음 선수를 바꿀 수 있고, 싸우는 사람은 못 바꾼다", () => {
    let s = start(3, seeded(11));
    const [a, b] = s.match!.seats, out = s.queue[0];
    expect([canPick(s, a), canPick(s, b), canPick(s, out)]).toEqual([false, false, true]);
    s = pick(s, out, 5, true);
    expect(s.seats[out].ch).toBe(5);
    expect(pick(s, a, 5, true)).toBe(s);
    s = finish(s, 0, ended(s, 0));
    expect([canPick(s, a), canPick(s, b)]).toEqual([false, true]);
  });

  it("자리를 비우면 AI가 대신 싸우고, 돌아오면 돌려받는다", () => {
    let s = start(3, seeded(12));
    const b = s.match!.seats[1];
    s = setAway(s, b, true);
    expect(s.match!.rules.ai).toEqual([0, STAND_IN]);
    expect(s.match!.gen).toBe(1);
    s = setAway(s, b, false);
    expect(s.match!.rules.ai).toEqual([0, 0]);
    expect(s.match!.gen).toBe(2);
    const out = s.queue[0];
    expect(setAway(s, out, true).match!.gen).toBe(2);
  });

  it("승부 예측은 처음 응원한 쪽, 시합 초반까지만", () => {
    let s = start(3, seeded(13));
    const out = s.queue[0];
    s = bet(s, out, 1);
    s = bet(s, out, 0);
    expect(s.match!.bets[out]).toBe(1);
    expect(bet(s, s.match!.seats[0], 1)).toBe(s);
    expect(finish(s, 1, ended(s, 1)).seats[out].guess).toBe(1);
    expect(finish(s, 0, ended(s, 0)).seats[out].guess).toBe(0);
    let late = start(3, seeded(13));
    late = tick(late, GUESS_MS, seeded(1));
    expect(bet(late, out, 1)).toBe(late);
  });

  it("같은 승수면 준 피해, 그것도 같으면 같은 등수", () => {
    const s = start(3, seeded(14));
    const seats = s.seats.map((r, i) => ({ ...r, w: 1, dmg: [500, 900, 500][i] }));
    expect(ranksOf({ ...s, seats })).toEqual([2, 1, 2]);
  });

  it("무대는 연달아 같은 곳이 나오지 않는다", () => {
    const rnd = seeded(15);
    let s = start(6, rnd);
    let prev = -1;
    while (s.phase !== "over") {
      expect(s.match!.stage).not.toBe(prev);
      expect(STAGES[s.match!.stage]).toBeDefined();
      prev = s.match!.stage;
      s = tick(finish(s, 0, ended(s, 0)), RESULT_MS, rnd);
      if (s.phase === "load") s = fight(s, rnd);
    }
  });

  it("보낸 상태를 그대로 알아보고, 망가진 것은 거른다", () => {
    const s = start(4, seeded(16), 2);
    const wire = JSON.parse(JSON.stringify(s)) as Series;
    expect(isSeries(wire)).toBe(true);
    expect(sideOf(wire, wire.match!.seats[1])).toBe(1);
    for (const bad of [null, {}, { ...wire, v: 2 }, { ...wire, seats: [] }, { ...wire, match: { ...wire.match, seats: [0, 9] } }, { ...wire, match: { ...wire.match, rules: { ...wire.match!.rules, chars: [0, 77] } } }, { ...wire, phase: "x" }])
      expect(isSeries(bad)).toBe(false);
    expect(awards(finish(s, 0, ended(s, 0, { perfect: true }))).map((a) => a.title)).toContain("한 대도 안 맞기");
  });
});
