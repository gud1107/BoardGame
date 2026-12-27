import { describe, expect, it } from "vitest";
import { FIGHTERS, GAUGE_MAX, SLOTS, fighterAt } from "./data";
import { Coach, DUMMIES, LESSONS, dummyInput, howTo, recenter, refill } from "./lessons";
import { advance } from "./play";
import { IN, PH, ST, newSim, type Ev, type Rules, type Sim } from "./sim";

const rules = (a: number, b: number): Rules => ({ chars: [a, b], need: 1, sec: 60, hp: [1000, 1000], gauge: [0, 0], ai: [0, 0], seed: 9, train: true });
/** 두 프레임 누르고 떼는 단추 */
const tap = (f: number, at: number, bit: number) => (f >= at && f < at + 2 ? bit : 0);

/** 설명대로 누르는 손: 단계마다 되풀이한다 */
const HANDS: ((f: number, s: Sim) => number)[] = [
  (f) => (f % 120 < 60 ? IN.right : IN.left),
  (f) => tap(f % 60, 2, IN.right) | tap(f % 60, 8, IN.right),
  (f, s) => near(s, 650) | (close(s, 700) ? tap(f % 90, 2, IN.L) | tap(f % 90, 14, IN.L) | tap(f % 90, 28, IN.L) : 0),
  (f, s) => near(s, 700) | (close(s, 750) ? tap(f % 110, 2, IN.S) : 0),
  chain,
  () => IN.B,
  () => IN.B | IN.down,
  (f, s) => near(s, 480) | (close(s, 520) ? tap(f % 90, 2, IN.G) : 0),
  (f, s) => near(s, 800) | (close(s, 850) ? tap(f % 200, 2, IN.U) : 0),
];
/** 닿는 것을 보고 다음 단추: 약 → 약 → 약 → 그 선수의 마무리 */
function chain(f: number, s: Sim, late = 3): number {
  const b = s.f[0];
  if (b.st !== ST.move) return near(s, 650) || (f % 40 < 2 ? IN.L : 0);
  const slot = SLOTS[b.mv];
  if (!b.touch || s.stop) return 0;
  const t = b.t - b.tt;
  // 약은 두드리듯, 마무리는 보고 나서
  return slot === "L3" && t === late ? INPUT[fighterAt(b.ch).finish] : (slot === "L1" || slot === "L2") && t === 2 ? IN.L : 0;
}
const INPUT = { S: IN.S, FS: IN.right | IN.S, DS: IN.down | IN.S };
const gap = (s: Sim) => Math.abs(s.f[0].x - s.f[1].x);
const close = (s: Sim, d: number) => gap(s) <= d;
const near = (s: Sim, d: number) => (gap(s) > d ? IN.right : 0);

function start(a: number, b: number) {
  const s = newSim(rules(a, b));
  recenter(s);
  return s;
}

describe("한판 붙자! 조작 배우기", () => {
  for (const [ch, f] of FIGHTERS.entries())
    it(`${f.name}: 설명대로 누르면 아홉 단계를 모두 마친다`, () => {
      const r = rules(ch, (ch + 1) % FIGHTERS.length);
      const s = start(r.chars[0], r.chars[1]);
      const coach = new Coach();
      const took: number[] = [];
      let from = 0;
      for (let n = 0; n < 60 * 240 && coach.lesson; n++) {
        const at = coach.at;
        const evs: Ev[] = [];
        advance(s, r, HANDS[at](n - from, s), dummyInput(coach.lesson.foe, s), evs);
        refill(s, [!!coach.lesson.full, false]);
        if (coach.see(evs, s) === "done") {
          took[at] = n - from;
          from = n + 1;
          recenter(s);
        }
      }
      expect(coach.at, `멈춘 단계: ${LESSONS[coach.at]?.title}`).toBe(LESSONS.length);
      // 한 단계가 20초를 넘지 않는다
      expect(Math.max(...took)).toBeLessThan(60 * 20);
    });

  it("아무것도 안 하면 넘어가지 않고, 건너뛸 수 있다", () => {
    const s = start(0, 1);
    const coach = new Coach();
    for (let n = 0; n < 600; n++) {
      const evs: Ev[] = [];
      advance(s, rules(0, 1), 0, dummyInput(coach.lesson!.foe, s), evs);
      coach.see(evs, s);
    }
    expect(coach.at).toBe(0);
    for (let i = 0; i < 20; i++) coach.skip();
    expect(coach.lesson).toBeNull();
    expect(coach.see([], s)).toBe("none");
  });
});

describe("한판 붙자! 가장 쉬운 이어 치기", () => {
  // 화면 도움말이 「약 → 약 → 약 → 필살」이라고 가르친다. 누구에게 써도 정말 이어져야 한다
  for (const [ch, f] of FIGHTERS.entries())
    it(`${f.name}: 약 세 번 뒤에 ${f.moves[f.finish].ko}이(가) 여섯 선수 모두에게 이어진다`, () => {
      // 닿고 나서 늦게 눌러도 (7프레임 ≈ 0.12초)
      for (const late of [1, 3, 5, 7])
        for (const foe of FIGHTERS.keys()) {
          const r = rules(ch, foe);
          const s = start(ch, foe);
          let best = 0;
          let ended = false;
          for (let n = 0; n < 400 && !ended; n++) {
            advance(s, r, chain(n, s, late), 0);
            best = Math.max(best, s.f[1].combo);
            ended = best > 0 && s.f[1].st === ST.idle;
          }
          expect(best, `${f.name} → ${FIGHTERS[foe].name}, ${late}프레임 뒤`).toBeGreaterThanOrEqual(4);
        }
    });

  it("누르는 법이 선수마다 맞게 나온다", () => {
    expect(howTo(4, 0, false)).toBe("J J J 다음 바로 L");
    expect(howTo(4, 1, false)).toBe("J J J 다음 바로 → + L");
    expect(howTo(4, 1, true)).toBe("약 약 약 다음 바로 앞 + 필살");
    expect(howTo(0, 1, false)).toBe(LESSONS[0].keys);
  });
});

describe("한판 붙자! 단추와 방향", () => {
  const first = (seq: number[]) => {
    const r = rules(0, 1);
    const s = start(0, 1);
    s.f[0].x = -300;
    s.f[1].x = 300;
    const out: string[] = [];
    for (let n = 0; n < 90; n++) {
      const evs: Ev[] = [];
      // 약을 맞힌 순간(멈춤)부터 seq를 한 프레임씩 누른다
      const b = s.f[0];
      const at = b.touch && SLOTS[b.mv] === "L1" ? n - hitAt.n : -1;
      if (at < 0) hitAt.n = n + 1;
      advance(s, r, n === 0 ? IN.L : at >= 0 ? (seq[at] ?? 0) : 0, 0, evs);
      for (const e of evs) if (e.k === "swing" && e.s === 0) out.push(SLOTS[e.a]);
    }
    return out;
  };
  const hitAt = { n: 0 };

  it("때리는 순간의 멈춤 동안 톡 눌러도 앞·아래가 사라지지 않는다", () => {
    expect(first([IN.right | IN.S])).toEqual(["L1", "FS"]);
    expect(first([IN.down | IN.S])).toEqual(["L1", "DS"]);
    expect(first([IN.S])).toEqual(["L1", "S"]);
  });
  it("방향이 단추보다 조금 늦어도 받아 주고, 먼저 누른 방향이 이긴다", () => {
    expect(first([IN.S, IN.right])).toEqual(["L1", "FS"]);
    expect(first([IN.down | IN.S, IN.right])).toEqual(["L1", "DS"]);
  });
});

describe("한판 붙자! 연습 상대", () => {
  it("맞아도 반 아래로 내려가지 않고 다시 찬다. 시합은 끝나지 않는다", () => {
    const r = rules(1, 3);
    const s = start(1, 3);
    let low = 1;
    for (let n = 0; n < 60 * 60; n++) {
      advance(s, r, near(s, 600) | tap(n % 40, 0, n % 80 < 40 ? IN.H : IN.S), dummyInput("stand", s));
      refill(s, [true, false]);
      low = Math.min(low, s.f[1].hp / FIGHTERS[3].hp);
    }
    expect(s.phase).toBe(PH.fight);
    expect(low).toBeGreaterThanOrEqual(0.5);
    expect(low).toBeLessThan(1);
    expect(s.f[0].gauge).toBe(GAUGE_MAX);
  });

  it("막는 상대는 때려도 안 맞고, 앉은 상대는 앞 + 강에 맞는다", () => {
    const hits = (mode: (typeof DUMMIES)[number]["value"], bits: number) => {
      const r = rules(0, 1);
      const s = start(0, 1);
      const evs: Ev[] = [];
      for (let n = 0; n < 900; n++) {
        advance(s, r, near(s, 600) | tap(n % 80, 0, bits), dummyInput(mode, s), evs);
        refill(s, [false, false]);
      }
      return evs.filter((e) => e.k === "hit" && e.s === 0).length;
    };
    expect(hits("guard", IN.L)).toBe(0);
    expect(hits("guard", IN.down | IN.H)).toBe(0);
    expect(hits("crouch", IN.down | IN.H)).toBe(0);
    expect(hits("crouch", IN.right | IN.H)).toBeGreaterThan(3);
    expect(hits("stand", IN.L)).toBeGreaterThan(5);
  });

  it("점프 상대는 뛰고, 치는 상대는 실제로 때린다", () => {
    for (const { value } of DUMMIES) {
      const r = rules(2, 4);
      const s = start(2, 4);
      const evs: Ev[] = [];
      let air = 0;
      for (let n = 0; n < 900; n++) {
        advance(s, r, 0, dummyInput(value, s), evs);
        refill(s, [false, false]);
        if (s.f[1].st === ST.air) air++;
      }
      const dealt = evs.filter((e) => e.k === "hit" && e.s === 1).length;
      if (value === "poke" || value === "sweep") expect(dealt, value).toBeGreaterThan(2);
      else expect(dealt, value).toBe(0);
      if (value === "jump") expect(air).toBeGreaterThan(100);
    }
  });
});
