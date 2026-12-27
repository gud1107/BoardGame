import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { FIGHTERS, GAUGE_MAX, STAGES } from "./data";
import { noise } from "./hands.testutil";
import { climbNext, climbRules, foeGauge, foeHp, foeLevel, healAfter, startClimb, type Climb } from "./ladder";
import { autoplay } from "./play";
import { maxHp, newSim } from "./sim";
import { addFight, climbDetails, duelDetails, emptyTally, seriesDetails } from "./stats";
import { newSeries, DEFAULT_OPTIONS } from "./series";

/** 봇의 실력으로 오르는 연승: HANPAN_CLIMB=200 HANPAN_OUT=climb.txt 로 자세히 본다 */
const N = Number(process.env.HANPAN_CLIMB ?? 3);
const OUT = process.env.HANPAN_OUT;

const won = (c: Climb, hp: number, perfect = false) => {
  const r = climbRules(c, noise(5));
  const s = newSim(r);
  s.f[0].hp = hp;
  s.f[0].gauge = 300;
  s.f[0].sP = perfect ? 1 : 0;
  return { r, s };
};

describe("한판 붙자! 연승 도전", () => {
  it("상대가 한 단계씩 세지고 Lv.10에서 멈춘 뒤에는 기력을 채운 채로 나온다", () => {
    expect([0, 1, 8, 9, 10, 30].map(foeLevel)).toEqual([1, 2, 9, 10, 10, 10]);
    expect([0, 8, 9, 10, 12, 13, 30].map(foeGauge)).toEqual([0, 0, 0, 250, 750, 1000, GAUGE_MAX]);
    // 처음 세 상대는 몸풀기
    expect([0, 1, 2, 3, 9].map(foeHp)).toEqual([650, 800, 900, 1000, 1000]);
  });

  it("이기면 회복하고, 회복량은 연승할수록 줄고, 완승이면 더 회복한다", () => {
    expect(healAfter(1, false)).toBe(400);
    expect(healAfter(11, false)).toBe(200);
    expect(healAfter(50, false)).toBe(200);
    expect(healAfter(1, true)).toBe(500);
    const c = startClimb(0, noise(1));
    const { r, s } = won(c, Math.round(maxHp({ ...climbRules(c, noise(5)) }, 0) * 0.3));
    const n = climbNext(c, true, r, s, noise(9));
    expect(n.wins).toBe(1);
    expect(n.hp).toBe(700);
    expect(n.healed).toBe(400);
    expect(n.gauge).toBe(300);
    // 가득을 넘지 않고, 화면에 적는 회복량도 실제로 찬 만큼이다
    const full = won(c, maxHp(r, 0), true);
    const m = climbNext(c, true, full.r, full.s, noise(9));
    expect(m.hp).toBe(1000);
    expect(m.healed).toBe(0);
  });

  it("방금 만난 두 상대와 방금 쓴 무대는 이어서 나오지 않는다", () => {
    const rnd = noise(77);
    let c = startClimb(3, rnd);
    expect(c.foe).not.toBe(3);
    const foes = [c.foe], stages = [c.stage];
    for (let i = 0; i < 40; i++) {
      const { r, s } = won(c, 500);
      c = climbNext(c, true, r, s, rnd);
      foes.push(c.foe);
      stages.push(c.stage);
    }
    for (let i = 1; i < foes.length; i++) {
      expect(foes[i]).not.toBe(foes[i - 1]);
      if (i > 1) expect(foes[i]).not.toBe(foes[i - 2]);
      expect(stages[i]).not.toBe(stages[i - 1]);
    }
    expect(new Set(foes).size).toBe(FIGHTERS.length);
    expect(new Set(stages).size).toBe(STAGES.length);
  });

  it("지면 끝나고 이긴 수는 그대로다", () => {
    const c = { ...startClimb(1, noise(3)), wins: 4 };
    const { r, s } = won(c, 0);
    const n = climbNext(c, false, r, s, noise(1));
    expect(n.over).toBe(true);
    expect(n.wins).toBe(4);
  });

  it(
    "잘하는 손일수록 더 오래 버틴다",
    () => {
      const rows: string[] = [];
      const mean: number[] = [];
      for (const lv of [1, 4, 7, 10]) {
        const runs: number[] = [];
        for (let n = 0; n < N * FIGHTERS.length; n++) {
          const rnd = noise(1000 * lv + n * 97 + 1);
          let c = startClimb(n % FIGHTERS.length, rnd);
          while (!c.over && c.wins < 60) {
            const r = climbRules(c, rnd);
            const g = autoplay({ ...r, ai: [lv, r.ai[1]] });
            c = climbNext(c, g.winner === 0, r, g.sim, rnd);
          }
          runs.push(c.wins);
        }
        runs.sort((a, b) => a - b);
        const avg = runs.reduce((a, b) => a + b, 0) / runs.length;
        mean.push(avg);
        rows.push(`Lv.${lv}: 평균 ${avg.toFixed(1)} · 가운데 ${runs[runs.length >> 1]} · 상위 10% ${runs[Math.floor(runs.length * 0.9)]} · 최고 ${runs.at(-1)}`);
      }
      if (OUT) fs.writeFileSync(OUT, rows.join("\n"));
      expect(mean[3]).toBeGreaterThan(mean[0] + 1);
      expect(mean[2]).toBeGreaterThan(mean[0]);
      // 가장 센 손도 끝없이 이기지는 못한다
      expect(mean[3]).toBeLessThan(25);
    },
    180_000,
  );
});

describe("한판 붙자! 기록", () => {
  const end = () => {
    const s = newSim({ chars: [2, 4], need: 1, sec: 60, hp: [1000, 1000], gauge: [0, 0], ai: [0, 0], seed: 3 });
    Object.assign(s.f[0], { sD: 700, sX: 12, sC: 5, sT: 1, sK: 2, sJ: 3, sS: 1, sN: 2, sB: 1, sP: 1 });
    Object.assign(s.f[1], { sD: 200, sX: 4, sC: 2 });
    return s;
  };

  it("내 쪽 기록만 더하고, 최대 연속은 가장 큰 값으로 남긴다", () => {
    let t = addFight(emptyTally(), end(), 0, true);
    t = addFight(t, end(), 1, false);
    expect(t).toMatchObject({ fights: 2, fightWins: 1, dmg: 900, hits: 16, maxCombo: 5, throws: 1, techs: 2, justs: 3, supers: 1, counters: 2, bursts: 1, perfects: 1, won: { beongae: 1 } });
    expect(climbDetails(t, 7)).toMatchObject({ climbs: 1, climbWins: 7, maxClimb: 7, win_beongae: 1, dmg: 900 });
    expect(duelDetails(t, false)).toMatchObject({ duels: 1, duelWins: 0 });
  });

  it("중간에 새로고침한 기기도 진행표에 남은 시합 수·피해로 기록한다", () => {
    const s = newSeries([{ bot: 0 }, { bot: 5 }, { bot: 5 }], DEFAULT_OPTIONS, noise(1));
    const me = { ...s.seats[0], w: 3, l: 1, dmg: 4200, combo: 4, best: 3, guess: 2, perfect: 1 };
    const d = seriesDetails(addFight(emptyTally(), end(), 0, true), me, 3, 1);
    expect(d).toMatchObject({ fights: 4, fightWins: 3, dmg: 4200, maxCombo: 5, kings: 1, kingWins: 1, maxStreak: 3, guess: 2, throws: 1 });
    expect(d.duels).toBeUndefined();
    expect(seriesDetails(emptyTally(), me, 2, 2)).toMatchObject({ duels: 1, duelWins: 0 });
  });

  it("값은 모두 0 이상의 수다 (서버 규칙)", () => {
    for (const v of Object.values(climbDetails(addFight(emptyTally(), end(), 0, true), 3))) expect(v >= 0 && Number.isFinite(v)).toBe(true);
  });
});
