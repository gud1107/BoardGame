import { describe, expect, it } from "vitest";
import { beatAt, GRADE_INFO, gradeOf, HEAVE_MULT, HEAVE_ONE_HAND, INTRO_MS, isHeaveBeat, nearestBeat, SET_BEATS, SET_END_MS, SYNC_BONUS, teamOf, WIN_LINE } from "./data";
import { applyAction, computeRanking, createGame, tick, type TugState } from "./engine";
import { createBotMemory, runBots } from "./bots";
import { tugRaceDetails } from "./stats";

const T0 = 1_000_000;

/** 소개를 지나 첫 박자 직전까지 */
function toPull(n = 2, sets: 1 | 3 = 3): TugState {
  let s = createGame({ playerCount: n, sets, now: T0 });
  s = tick(s, T0 + INTRO_MS);
  expect(s.phase).toBe("count");
  s = tick(s, s.pullAt);
  expect(s.phase).toBe("pull");
  return s;
}

const pull = (s: TugState, seat: number, beat: number, off = 0) => applyAction(s, { type: "pull", seat, beat, off }, s.pullAt + beatAt(beat) + off);

describe("줄다리기 레이스 — 박자표", () => {
  it("박자는 8박자마다 빨라지고 nearestBeat가 beatAt의 역함수", () => {
    expect(beatAt(1)).toBe(625);
    expect(beatAt(9) - beatAt(8)).toBe(560);
    expect(beatAt(40) - beatAt(39)).toBe(400);
    for (let i = 0; i < SET_BEATS; i++) {
      expect(nearestBeat(beatAt(i))).toBe(i);
      expect(nearestBeat(beatAt(i) + 100)).toBe(i);
      expect(nearestBeat(beatAt(i) - 100)).toBe(i);
    }
    expect(nearestBeat(-625)).toBe(-1);
  });

  it("판정 창: 45/100/160ms, 그 밖은 빗나감", () => {
    expect(gradeOf(0)).toBe("perfect");
    expect(gradeOf(-45)).toBe("perfect");
    expect(gradeOf(80)).toBe("great");
    expect(gradeOf(-150)).toBe("good");
    expect(gradeOf(200)).toBe("miss");
  });

  it("영차 박자는 8번째마다", () => {
    expect([0, 6, 7, 15, 16].map(isHeaveBeat)).toEqual([false, false, true, true, false]);
  });
});

describe("줄다리기 레이스 — 당기기", () => {
  it("짝수 자리는 홍팀(−), 홀수는 청팀(+)으로 당긴다", () => {
    let s = toPull(2);
    s = pull(s, 0, 0);
    expect(s.rope).toBeLessThan(0);
    s = pull(s, 1, 1);
    expect(teamOf(1)).toBe(1);
    expect(s.rope).toBeCloseTo(-3 + 3, 5);
  });

  it("한 박자에 두 번 누르면 헛손질 — 줄이 우리 쪽에서 밀리고 콤보가 끊긴다", () => {
    let s = toPull(2);
    s = pull(s, 0, 0);
    s = pull(s, 0, 1);
    expect(s.live[0].combo).toBe(2);
    const before = s.rope;
    s = pull(s, 0, 1, 50);
    expect(s.live[0].lastGrade).toBe("slip");
    expect(s.live[0].combo).toBe(0);
    expect(s.rope).toBeCloseTo(before - GRADE_INFO.slip.power, 5);
    expect(s.stats[0].slips).toBe(1);
  });

  it("콤보는 연속 박자만 이어진다 (박자를 건너뛰면 1부터)", () => {
    let s = toPull(2);
    s = pull(s, 0, 0);
    s = pull(s, 0, 1);
    s = pull(s, 0, 3);
    expect(s.live[0].combo).toBe(1);
  });

  it("빗나감은 힘 0, 콤보 끊김", () => {
    let s = toPull(2);
    s = pull(s, 0, 0);
    s = pull(s, 0, 1, 250);
    expect(s.live[0].lastGrade).toBe("miss");
    expect(s.live[0].combo).toBe(0);
    expect(s.rope).toBe(-3);
  });

  it("아직 오지 않은 먼 박자·지난 박자·잘못된 값은 무시", () => {
    const s = toPull(2);
    expect(applyAction(s, { type: "pull", seat: 0, beat: 5, off: 0 }, s.pullAt)).toBe(s);
    expect(applyAction(s, { type: "pull", seat: 9, beat: 0, off: 0 }, s.pullAt)).toBe(s);
    expect(applyAction(s, { type: "pull", seat: 0, beat: 0, off: NaN }, s.pullAt)).toBe(s);
    const s2 = pull(pull(s, 0, 0), 0, 1);
    expect(pull(s2, 0, 0)).toBe(s2);
  });

  it("팀원 수가 달라도 평균 힘으로 겨룬다 (1:2)", () => {
    let s = toPull(3);
    s = pull(s, 1, 0); // 청팀 혼자
    s = pull(s, 0, 0);
    s = pull(s, 2, 0); // 홍팀 둘 다 완벽
    expect(s.rope).toBeCloseTo(0, 5);
  });

  it("끝선에 닿으면 세트가 끝나고 3판 2선승으로 판이 끝난다", () => {
    let s = toPull(2, 3);
    let now = s.pullAt;
    for (let set = 0; set < 2; set++) {
      for (let b = 0; s.phase === "pull"; b++) {
        now = s.pullAt + beatAt(b);
        s = applyAction(s, { type: "pull", seat: 0, beat: b, off: 0 }, now);
      }
      expect(s.phase).toBe("setEnd");
      expect(s.rope).toBe(-WIN_LINE);
      expect(s.sets.at(-1)).toMatchObject({ winner: 0, pulledOver: true });
      s = tick(s, now + SET_END_MS);
      if (set === 0) {
        expect(s.phase).toBe("count");
        expect(s.rope).toBe(0);
        s = tick(s, s.pullAt);
      }
    }
    expect(s.phase).toBe("finished");
    expect(s.winner).toBe(0);
    expect(computeRanking(s)).toEqual([
      { seat: 0, rank: 1 },
      { seat: 1, rank: 2 },
    ]);
    const d = tugRaceDetails(s, 0, 1);
    expect(d.wins).toBe(1);
    expect(d.perfect).toBeGreaterThan(0);
  });

  it("시간이 다 되면 줄이 기운 쪽이 이기고, 정중앙이면 무승부 세트", () => {
    let s = toPull(2, 1);
    s = pull(s, 1, 0);
    s = tick(s, s.pullAt + beatAt(SET_BEATS));
    expect(s.phase).toBe("setEnd");
    expect(s.sets[0]).toMatchObject({ winner: 1, pulledOver: false });
    expect(s.stats[0].idle).toBe(SET_BEATS);

    let t = toPull(2, 1);
    t = tick(t, t.pullAt + beatAt(SET_BEATS));
    expect(t.sets[0].winner).toBeNull();
    t = tick(t, t.phaseAt + SET_END_MS);
    expect(t.phase).toBe("count");
  });

  it("무승부만 이어져도 판은 끝난다", () => {
    let s = toPull(2, 1);
    for (let k = 0; k < 10 && s.phase !== "finished"; k++) {
      if (s.phase === "count") s = tick(s, s.pullAt);
      s = tick(s, s.pullAt + beatAt(SET_BEATS));
      s = tick(s, s.phaseAt + SET_END_MS);
    }
    expect(s.phase).toBe("finished");
  });
});

describe("줄다리기 레이스 — 두 손 영차 · 호흡 착착", () => {
  it("영차 박자: 두 손이면 ×2, 한 손이면 ×1.25", () => {
    const one = applyAction(toPull(2), { type: "pull", seat: 0, beat: 7, off: 0 }, toPull(2).pullAt + beatAt(7));
    const s2 = toPull(2);
    const two = applyAction(s2, { type: "pull", seat: 0, beat: 7, off: 0, both: true }, s2.pullAt + beatAt(7));
    expect(one.rope).toBeCloseTo(-GRADE_INFO.perfect.power * HEAVE_ONE_HAND, 5);
    expect(two.rope).toBeCloseTo(-GRADE_INFO.perfect.power * HEAVE_MULT, 5);
    expect(two.stats[0].twoHands).toBe(1);
    expect(one.stats[0].twoHands).toBe(0);
  });

  it("보통 박자의 both는 아무 효과 없다", () => {
    const s = toPull(2);
    const a = applyAction(s, { type: "pull", seat: 0, beat: 0, off: 0, both: true }, s.pullAt);
    expect(a.rope).toBeCloseTo(-GRADE_INFO.perfect.power, 5);
  });

  it("4인: 팀 전원이 같은 박자에 좋아 이상이면 보너스 (마지막 팀원 도착 때 한 번)", () => {
    let s = toPull(4);
    s = pull(s, 0, 0);
    expect(s.sync).toBeNull();
    const before = s.rope;
    s = pull(s, 2, 0, 60);
    expect(s.sync).toMatchObject({ team: 0, beat: 0 });
    // 팀 평균 힘(좋아 2 / 2명) + 보너스
    expect(s.rope).toBeCloseTo(before - GRADE_INFO.great.power / 2 - SYNC_BONUS, 5);
    expect(s.stats[0].syncs).toBe(1);
    expect(s.stats[2].syncs).toBe(1);
    expect(s.stats[1].syncs).toBe(0);
  });

  it("한 명이라도 괜찮아 이하면 호흡 착착 없음, 3인전(2:1)은 꺼져 있다", () => {
    let s = toPull(4);
    s = pull(s, 0, 0);
    s = pull(s, 2, 0, 130); // 괜찮아
    expect(s.sync).toBeNull();
    let t = toPull(3);
    t = pull(t, 0, 0);
    t = pull(t, 2, 0);
    expect(t.sync).toBeNull();
  });
});

describe("줄다리기 레이스 — 봇", () => {
  function playBots(levels: number[], seed: number): TugState {
    let x = seed;
    const rng = () => ((x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    let s = createGame({ playerCount: levels.length, sets: 3, now: T0 });
    const mem = createBotMemory();
    const bots = new Map(levels.map((l, i) => [i, l]));
    for (let now = T0; now < T0 + 600_000 && s.phase !== "finished"; now += 20) {
      s = tick(s, now);
      for (const a of runBots(s, now, bots, mem, rng)) s = applyAction(s, a, now);
    }
    return s;
  }

  it("봇끼리 판이 끝나고, 높은 레벨 팀이 대부분 이긴다", () => {
    let strong = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const s = playBots([9, 2], seed);
      expect(s.phase).toBe("finished");
      if (s.winner === 0) strong++;
    }
    expect(strong).toBeGreaterThanOrEqual(10);
  });

  it("같은 레벨끼리는 한쪽으로 쏠리지 않는다 (4인 2:2)", () => {
    let red = 0;
    for (let seed = 1; seed <= 16; seed++) if (playBots([5, 5, 5, 5], seed).winner === 0) red++;
    expect(red).toBeGreaterThanOrEqual(4);
    expect(red).toBeLessThanOrEqual(12);
  });

  it("봇도 판정을 고루 받는다 (완벽·좋아가 대부분)", () => {
    const s = playBots([10, 10], 3);
    const st = s.stats[0];
    expect(st.perfect + st.great).toBeGreaterThan(st.good + st.miss);
  });
});

