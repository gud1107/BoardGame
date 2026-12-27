/**
 * 한판 붙자! 규칙(룰북 §3~§8) · 두 자리의 공평함 · 조작 · 그리는 몸이 판정에서 벗어나지 않는지.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PoseMixer, wantOf } from "./anim";
import { InputHub, KEYMAPS, padMask, stickMask } from "./controls";
import { BURST_COST, EDGE, FIGHTERS, GAUGE_MAX, SHOTS, SLOTS, fighterAt, slotIndex, type Slot } from "./data";
import { hand, noise } from "./hands.testutil";
import { CLIP_NAMES, parseFight } from "./motion";
import { climbSelf, emptyTally } from "./stats";
import { advance } from "./play";
import { IN, PH, ST, cloneSim, hashSim, newSim, packSim, step, unpackSim, winnerOf, type Body, type Ev, type Rules, type Sim } from "./sim";

const HANGYEOL = 0, MARU = 1, ARA = 3, DEONGSIL = 4, SEORIN = 5;

/** 바로 싸울 수 있게 세워 둔 두 선수 */
function bout(a: number, b: number, gap = 600, over: Partial<Rules> = {}) {
  const r: Rules = { chars: [a, b], need: 1, sec: 60, hp: [1000, 1000], gauge: [0, 0], ai: [0, 0], seed: 9, ...over };
  const s = newSim(r);
  s.phase = PH.fight;
  s.pt = 0;
  s.f[0].x = -gap / 2;
  s.f[1].x = gap - gap / 2;
  return { r, s };
}

type Press = number | ((n: number, s: Sim) => number);
const at = (p: Press, n: number, s: Sim) => (typeof p === "number" ? p : p(n, s));

function play({ r, s }: { r: Rules; s: Sim }, frames: number, left: Press, right: Press = 0): Ev[] {
  const evs: Ev[] = [];
  for (let n = 0; n < frames; n++) step(s, r, at(left, n, s), at(right, n, s), evs);
  return evs;
}

/** 두 프레임 눌렀다 떼기 */
const tap = (bits: number, from = 0) => (n: number) => (n >= from && n < from + 2 ? bits : 0);
/** 왼쪽 선수가 누를 단추 (앞 = 오른쪽) */
const PRESS: Partial<Record<Slot, number>> = {
  L1: IN.L, H: IN.H, FH: IN.right | IN.H, CL: IN.down | IN.L, CH: IN.down | IN.H,
  S: IN.S, FS: IN.right | IN.S, DS: IN.down | IN.S, SUP: IN.U, THR: IN.G,
};
const kinds = (evs: Ev[], s: number, ...ks: Ev["k"][]) => evs.filter((e) => e.s === s && ks.includes(e.k));

describe("한판 붙자! 기술 자료", () => {
  it("모든 선수가 기술을 다 갖췄고, 때리는 순간이 기술 안에 있다", () => {
    for (const f of FIGHTERS)
      for (const slot of SLOTS) {
        const m = f.moves[slot];
        const name = `${f.name} ${slot}`;
        expect(m.id, name).toBe(slot);
        expect(CLIP_NAMES, name).toContain(m.clip);
        for (const h of m.hits) expect(h.at + h.len, name).toBeLessThanOrEqual(m.total);
        if (m.shot) expect(m.shot.at, name).toBeLessThan(m.total);
        if (m.grab) expect(m.grab.at + m.grab.len, name).toBeLessThanOrEqual(m.total);
        expect(m.hits.length || m.shot || m.grab || m.parry, name).toBeTruthy();
      }
  });

  it("누구나 앉아야 막는 기술과 서야 막는 기술을 하나씩 갖는다", () => {
    for (const f of FIGHTERS) {
      for (const slot of ["CL", "CH"] as const) expect(f.moves[slot].hits.every((h) => h.level === "low"), f.name).toBe(true);
      for (const slot of ["FH", "JL", "JH"] as const) expect(f.moves[slot].hits.every((h) => h.level === "over"), f.name).toBe(true);
    }
  });
});

describe("한판 붙자! 막기", () => {
  const outcome = (ch: number, slot: Slot, guard: number, foe = MARU) => {
    const b = bout(ch, foe, 560);
    // 막는 쪽은 한참 전부터 막고 있었다
    play(b, 20, 0, guard);
    const evs = play(b, 50, tap(PRESS[slot]!), guard);
    return { hit: kinds(evs, 0, "hit").length, guard: kinds(evs, 1, "guard").length, just: kinds(evs, 1, "just").length, s: b.s };
  };

  for (const [ch, f] of FIGHTERS.entries())
    it(`${f.name}: 아래 공격은 앉아서, 내려찍기는 서서만 막힌다`, () => {
      expect(outcome(ch, "CH", IN.B).hit).toBeGreaterThan(0);
      expect(outcome(ch, "CH", IN.B | IN.down)).toMatchObject({ hit: 0, guard: 1 });
      expect(outcome(ch, "FH", IN.B | IN.down).hit).toBeGreaterThan(0);
      expect(outcome(ch, "FH", IN.B)).toMatchObject({ hit: 0, guard: 1 });
      expect(outcome(ch, "L1", IN.B)).toMatchObject({ hit: 0, guard: 1 });
      expect(outcome(ch, "L1", IN.B | IN.down)).toMatchObject({ hit: 0, guard: 1 });
    });

  it("뒤로를 눌러도 막는다. 상대가 칠 때만 멈춰 서고, 아니면 뒤로 걷는다", () => {
    const b = bout(HANGYEOL, MARU, 560);
    const x = b.s.f[1].x;
    play(b, 20, 0, IN.right);
    expect(b.s.f[1].x).toBeGreaterThan(x);
    b.s.f[1].x = x;
    const evs = play(b, 40, tap(IN.L), IN.right);
    expect(kinds(evs, 0, "hit")).toHaveLength(0);
    expect(kinds(evs, 1, "guard", "just").length).toBeGreaterThan(0);
  });

  it("필살은 막아도 조금 닳지만, 그걸로 쓰러지지는 않는다", () => {
    const { s } = outcome(HANGYEOL, "DS", IN.B);
    expect(fighterAt(MARU).hp - s.f[1].hp).toBe(Math.floor((fighterAt(HANGYEOL).moves.DS.hits[0].dmg * 12) / 100));
    const plain = outcome(HANGYEOL, "H", IN.B);
    expect(plain.s.f[1].hp).toBe(fighterAt(MARU).hp);

    const b = bout(HANGYEOL, MARU, 560);
    b.s.f[1].hp = 3;
    play(b, 20, 0, IN.B);
    const evs = play(b, 60, tap(IN.down | IN.S), IN.B);
    expect(kinds(evs, 1, "guard")).toHaveLength(1);
    expect(b.s.f[1].hp).toBe(1);
    expect(b.s.phase).toBe(PH.fight);
  });

  it("닿기 직전에 막으면 정확히 막기: 닳지 않고 기력이 찬다. 눌러 두고만 있으면 아니다", () => {
    const m = fighterAt(HANGYEOL).moves.DS;
    const go = (early: number) => {
      const b = bout(HANGYEOL, MARU, 560);
      play(b, 30, 0, 0);
      // 기술은 누른 다음 프레임에 시작해 at 프레임에 닿는다
      const evs = play(b, 60, tap(IN.down | IN.S), (n) => (n > m.hits[0].at - early ? IN.B : 0));
      return { evs, s: b.s };
    };
    const good = go(3);
    expect(kinds(good.evs, 1, "just")).toHaveLength(1);
    expect(good.s.f[1].hp).toBe(fighterAt(MARU).hp);
    expect(good.s.f[1].gauge).toBe(60);
    expect(good.s.f[1].sJ).toBe(1);
    const b = bout(HANGYEOL, MARU, 560);
    play(b, 30, 0, IN.B);
    const held = play(b, 60, tap(IN.down | IN.S), IN.B);
    expect(kinds(held, 1, "just")).toHaveLength(0);
    expect(kinds(held, 1, "guard")).toHaveLength(1);
  });

  it("정확히 막기를 노려 막기 단추를 빠르게 두드려도 소용없다", () => {
    let just = 0;
    for (let phase = 0; phase < 6; phase++) {
      const b = bout(HANGYEOL, MARU, 560);
      const mash = (n: number) => ((n + phase) % 6 < 3 ? IN.B : 0);
      play(b, 30, 0, mash);
      just += kinds(play(b, 40, tap(IN.H), mash), 1, "just").length;
    }
    expect(just).toBe(0);
  });
});

describe("한판 붙자! 맞기", () => {
  it("상대가 기술을 쓰는 중에 때리면 카운터: 1.2배로 아프고 더 오래 굳는다", () => {
    const plain = bout(HANGYEOL, MARU, 560);
    const e1 = play(plain, 12, tap(IN.L));
    const counter = bout(HANGYEOL, MARU, 560);
    // 상대가 느린 내려찍기를 먼저 시작했다
    const e2 = play(counter, 12, tap(IN.L), tap(IN.left | IN.H));
    const [a] = kinds(e1, 0, "hit"), [b] = kinds(e2, 0, "hit");
    expect(a.a).toBe(30);
    expect(b.a).toBe(36);
    expect(a.b % 10).toBe(0);
    expect(b.b % 10).toBe(1);
    expect(counter.s.f[0].sN).toBe(1);
  });

  it("체력이 30% 아래면 덜 아프고, 15% 아래면 더 덜 아프다", () => {
    const dealt = (hp: number) => {
      const b = bout(HANGYEOL, MARU, 560);
      b.s.f[1].hp = Math.floor((fighterAt(MARU).hp * hp) / 100);
      return kinds(play(b, 40, tap(IN.H)), 0, "hit")[0].a;
    };
    expect([dealt(100), dealt(29), dealt(14)]).toEqual([85, 76, 68]);
  });

  it("같은 순간에 서로 때리면 둘 다 맞는다. 둘 다 쓰러지면 무승부다", () => {
    const b = bout(HANGYEOL, HANGYEOL, 560);
    b.s.f[0].hp = b.s.f[1].hp = 10;
    const evs = play(b, 30, tap(IN.L), tap(IN.L));
    expect(kinds(evs, 0, "hit")).toHaveLength(1);
    expect(kinds(evs, 1, "hit")).toHaveLength(1);
    expect(evs.filter((e) => e.k === "ko")).toMatchObject([{ s: -1 }]);
  });

  it("떠 있는 상대는 다섯 번까지만 이어 맞는다", () => {
    // 때릴 때마다 다시 높이 띄워도 여섯 번째부터는 지나간다
    const b = bout(HANGYEOL, MARU, 560);
    const evs: Ev[] = [];
    for (let i = 0; i < 9; i++) {
      Object.assign(b.s.f[0], { st: ST.idle, t: 0, mv: -1, y: 0, vy: 0, x: -280, seq: 0 });
      if (i) Object.assign(b.s.f[1], { x: 280, y: 700, vy: 40, vx: 0, sl: 0 });
      b.s.f[1].hp = fighterAt(MARU).hp;
      evs.push(...play(b, 24, tap(IN.down | IN.S)));
      if (b.s.f[1].st !== ST.fly) break;
    }
    expect(b.s.f[1].jug).toBe(5);
    expect(kinds(evs, 0, "hit").length).toBeLessThanOrEqual(6);
  });

  it("마루의 앞 + 필살은 한 번은 맞고도 밀고 들어온다", () => {
    // 상대가 주먹을 내는 때를 바꿔 가며: 버티는 동안 맞았으면 반드시 밀어붙인다
    let took = 0;
    for (let wait = 0; wait < 16; wait++) {
      const b = bout(MARU, HANGYEOL, 1100);
      const evs = play(b, 60, tap(IN.right | IN.S), tap(IN.L, wait));
      const armor = kinds(evs, 0, "armor").length;
      expect(armor).toBeLessThanOrEqual(1);
      if (!armor) continue;
      took++;
      expect(b.s.f[0].hp).toBe(fighterAt(MARU).hp - 15);
      expect(kinds(evs, 0, "hit").length, `${wait}프레임 뒤`).toBeGreaterThan(0);
    }
    expect(took).toBeGreaterThan(3);
  });

  it("덩실의 아래 + 필살은 맞는 순간 되친다. 잡기에는 진다", () => {
    const b = bout(HANGYEOL, DEONGSIL, 560);
    const evs = play(b, 60, tap(IN.H, 4), tap(IN.down | IN.S));
    expect(kinds(evs, 1, "parry")).toHaveLength(1);
    expect(kinds(evs, 1, "hit")).toHaveLength(1);
    expect(b.s.f[0].hp).toBeLessThan(fighterAt(HANGYEOL).hp);
    expect(b.s.f[1].hp).toBe(fighterAt(DEONGSIL).hp);
    const g = bout(HANGYEOL, DEONGSIL, 480);
    expect(kinds(play(g, 60, tap(IN.G, 3), tap(IN.down | IN.S)), 0, "grab")).toHaveLength(1);
  });

  it("장풍끼리는 부딪혀 사라진다", () => {
    const b = bout(HANGYEOL, ARA, 3400);
    const evs = play(b, 90, tap(IN.S), tap(IN.S));
    expect(evs.filter((e) => e.k === "clash")).toHaveLength(1);
    expect(kinds(evs, 0, "hit").length + kinds(evs, 1, "hit").length).toBe(0);
    expect(b.s.shots).toHaveLength(0);
    expect(SHOTS.wind.clash).toBe(SHOTS.charm.clash);
  });
});

describe("한판 붙자! 잡기", () => {
  it("막는 상대를 잡아 던진다. 뒤를 누르고 있으면 등 뒤로 넘긴다", () => {
    const front = bout(HANGYEOL, MARU, 480);
    const evs = play(front, 70, tap(IN.G), IN.B);
    expect(kinds(evs, 0, "grab")).toHaveLength(1);
    expect(kinds(evs, 0, "slam")).toMatchObject([{ a: 115 }]);
    expect(front.s.f[1].x).toBeGreaterThan(front.s.f[0].x);
    const back = bout(HANGYEOL, MARU, 480);
    play(back, 70, (n) => (n < 12 ? IN.left : 0) | tap(IN.G)(n), IN.B);
    expect(back.s.f[1].x).toBeLessThan(back.s.f[0].x);
  });

  it("잡히자마자 잡기를 누르면 풀린다. 늦으면 던져지고, 마루의 뽑아 메치기는 못 푼다", () => {
    const after = (slot: Slot, ch: number, wait: number) => {
      const b = bout(ch, HANGYEOL, 480);
      let grabbed = -1;
      return play(b, 80, tap(PRESS[slot]!), (n, s) => {
        if (grabbed < 0 && s.f[1].st === ST.thrown) grabbed = n;
        return grabbed >= 0 && n >= grabbed + wait && n < grabbed + wait + 2 ? IN.G : 0;
      });
    };
    expect(kinds(after("THR", HANGYEOL, 2), 0, "tech")).toHaveLength(1);
    const late = after("THR", HANGYEOL, 24);
    expect(kinds(late, 0, "tech")).toHaveLength(0);
    expect(kinds(late, 0, "slam")).toHaveLength(1);
    const maru = after("S", MARU, 2);
    expect(kinds(maru, 0, "tech")).toHaveLength(0);
    expect(kinds(maru, 0, "slam")).toHaveLength(1);
  });

  it("같은 순간에 서로 잡으면 떨어지고, 풀 수 없는 잡기는 보통 잡기를 이긴다 — 어느 자리든", () => {
    const same = bout(HANGYEOL, SEORIN, 480);
    expect(kinds(play(same, 30, tap(IN.G), tap(IN.G)), 0, "tech")).toHaveLength(1);
    // 마루의 필살 잡기는 7프레임, 보통 잡기는 5프레임에 나온다
    for (const left of [true, false]) {
      const b = left ? bout(MARU, HANGYEOL, 480) : bout(HANGYEOL, MARU, 480);
      const maru = tap(IN.S), other = tap(IN.G, 2);
      const evs = left ? play(b, 60, maru, other) : play(b, 60, other, maru);
      expect(kinds(evs, left ? 0 : 1, "grab"), left ? "왼쪽" : "오른쪽").toHaveLength(1);
      expect(kinds(evs, left ? 1 : 0, "grab")).toHaveLength(0);
    }
    const mirror = bout(MARU, MARU, 480);
    const evs = play(mirror, 60, tap(IN.S), tap(IN.S));
    expect(evs.filter((e) => e.k === "tech")).toHaveLength(1);
    expect(mirror.s.f[0].hp).toBe(mirror.s.f[1].hp);
  });
});

describe("한판 붙자! 기력", () => {
  it("맞는 중에 초필살 단추를 누르면 기력 절반으로 빠져나온다", () => {
    const b = bout(HANGYEOL, MARU, 560, { gauge: [0, BURST_COST] });
    const evs = play(b, 60, tap(IN.L), (n, s) => (s.f[1].st === ST.hit ? IN.U : 0));
    expect(kinds(evs, 1, "burst")).toHaveLength(1);
    expect(b.s.f[1].gauge).toBeLessThan(BURST_COST);
    expect(b.s.f[0].x).toBeLessThan(-900);
    const poor = bout(HANGYEOL, MARU, 560, { gauge: [0, BURST_COST - 60] });
    expect(kinds(play(poor, 60, tap(IN.L), (n, s) => (s.f[1].st === ST.hit ? IN.U : 0)), 1, "burst")).toHaveLength(0);
  });

  it("초필살은 기력을 다 쓰고, 초필살에 맞는 중에는 빠져나오지 못한다", () => {
    const b = bout(HANGYEOL, MARU, 700, { gauge: [GAUGE_MAX, GAUGE_MAX] });
    const evs = play(b, 190, tap(IN.U), (n, s) => (s.f[1].st === ST.hit || s.f[1].st === ST.fly ? (n % 4 < 2 ? IN.U : 0) : 0));
    expect(kinds(evs, 0, "super")).toHaveLength(1);
    expect(kinds(evs, 0, "hit").length).toBeGreaterThan(3);
    // 맞는 동안에는 탈출이 없고, 다 맞고 나서야 쓸 수 있다
    const first = kinds(evs, 1, "burst")[0];
    const last = kinds(evs, 0, "hit").at(-1)!;
    if (first) expect(first.f).toBeGreaterThan(last.f);
    expect(b.s.f[0].sS).toBe(1);
  });

  it("같은 순간에 함께 탈출하면 서로 밀리지 않는다", () => {
    const b = bout(HANGYEOL, HANGYEOL, 560, { gauge: [600, 600] });
    const out = (k: 0 | 1) => (n: number, s: Sim) => tap(IN.L)(n) | (s.f[k].st === ST.hit ? IN.U : 0);
    const evs = play(b, 70, out(0), out(1));
    expect(kinds(evs, 0, "burst")).toHaveLength(1);
    expect(kinds(evs, 1, "burst")).toHaveLength(1);
    expect(b.s.f[0].x).toBe(-b.s.f[1].x);
    expect([b.s.f[0].st, b.s.f[1].st]).toEqual([ST.idle, ST.idle]);
  });
});

describe("한판 붙자! 라운드", () => {
  const run = (b: { r: Rules; s: Sim }, max: number) => {
    const evs: Ev[] = [];
    for (let n = 0; n < max && winnerOf(b.s) < 0; n++) step(b.s, b.r, 0, 0, evs);
    return evs;
  };

  it("두 라운드를 먼저 이기면 끝난다. 기력은 다음 라운드로 이어진다", () => {
    const b = bout(HANGYEOL, MARU, 560, { need: 2, gauge: [300, 700] });
    b.s.f[1].hp = 5;
    play(b, 20, tap(IN.L));
    expect(b.s.phase).toBe(PH.ko);
    let guard = 0;
    while (b.s.round === 1 && guard++ < 1000) step(b.s, b.r, 0, 0);
    expect([b.s.w0, b.s.w1]).toEqual([1, 0]);
    expect(b.s.f.map((f) => f.hp)).toEqual([fighterAt(HANGYEOL).hp, fighterAt(MARU).hp]);
    expect(b.s.f[1].gauge).toBeGreaterThanOrEqual(700);
    // 완벽: 하나도 안 닳고 이겼다
    expect(b.s.f[0].sP).toBe(1);
    while (b.s.phase !== PH.fight) step(b.s, b.r, 0, 0);
    b.s.f[0].x = -280;
    b.s.f[1].x = 280;
    b.s.f[1].hp = 5;
    play(b, 20, tap(IN.L));
    run(b, 1000);
    expect(winnerOf(b.s)).toBe(0);
  });

  it("시간이 다 되면 남은 체력 비율이 높은 쪽이 이긴다", () => {
    const b = bout(MARU, ARA, 2000, { sec: 2 });
    // 마루의 체력이 숫자로는 많아도 비율이 낮다
    b.s.f[0].hp = Math.floor(fighterAt(MARU).hp * 0.9);
    const evs = run(b, 2000);
    expect(evs.some((e) => e.k === "time")).toBe(true);
    expect(winnerOf(b.s)).toBe(1);
  });

  it("비기면 둘 다 한 라운드씩 갖고, 마지막 한 판은 체력 30% · 20초", () => {
    const b = bout(HANGYEOL, HANGYEOL, 2000, { sec: 1, need: 1 });
    let n = 0;
    while (!b.s.sudden && n++ < 2000) step(b.s, b.r, 0, 0);
    expect([b.s.w0, b.s.w1]).toEqual([1, 1]);
    expect(b.s.f.map((f) => f.hp)).toEqual([0, 1].map(() => Math.floor(fighterAt(HANGYEOL).hp * 0.3)));
    expect(b.s.clock).toBe(20 * 60);
    while (b.s.phase !== PH.fight) step(b.s, b.r, 0, 0);
    b.s.f[0].x = -280;
    b.s.f[1].x = 280;
    play(b, 30, 0, tap(IN.L));
    run(b, 3000);
    expect(winnerOf(b.s)).toBe(1);
  });

  it("연습장에서는 시간이 가지 않는다", () => {
    const b = bout(HANGYEOL, MARU, 2000, { sec: 1, train: true });
    play(b, 600, 0);
    expect(b.s.phase).toBe(PH.fight);
    expect(b.s.clock).toBe(60);
  });
});

/* ── 공평함 ─────────────────────────────────────────────────────────── */

const flip = (i: number) => (i & ~(IN.left | IN.right)) | (i & IN.left ? IN.right : 0) | (i & IN.right ? IN.left : 0);
/** 거울에 비친 몸 */
function mirrored(b: Body): Body {
  const m = { ...b, x: -b.x, vx: -b.vx, sl: -b.sl, face: -b.face, dd: -b.dd, bV: flip(b.bV), prev: flip(b.prev), tL: b.tR, tR: b.tL };
  if (b.st === ST.squat) m.td = -b.td;
  return m;
}
/** 견줄 때 보는 것 (td는 웅크림·메치기에서만 뜻이 있다) */
const look = (b: Body) => Object.entries(b).map(([k, v]) => (k === "td" && b.st !== ST.squat && b.st !== ST.hold ? 0 : v || 0));

describe("한판 붙자! 두 자리의 공평함", () => {
  it("왼쪽과 오른쪽을 바꿔 똑같이 누르면 시합도 거울처럼 똑같다", () => {
    for (let a = 0; a < FIGHTERS.length; a++)
      for (const [c, seed] of [[(a + 1) % 6, 3], [(a + 3) % 6, 5], [a, 7]]) {
        const r: Rules = { chars: [a, c], need: 2, sec: 40, hp: [1000, 1000], gauge: [0, 0], ai: [0, 0], seed };
        const q: Rules = { ...r, chars: [c, a] };
        const P = newSim(r), Q = newSim(q);
        const h0 = hand(8, seed * 77 + a), h1 = hand(8, seed * 131 + c + 9);
        for (let n = 0; n < 60 * 200 && winnerOf(P) < 0 && !P.sudden; n++) {
          const i0 = h0(P, 0), i1 = h1(P, 1);
          step(P, r, i0, i1);
          step(Q, q, flip(i1), flip(i0));
          const same = `${look(P.f[0])}|${look(P.f[1])}` === `${look(mirrored(Q.f[1]))}|${look(mirrored(Q.f[0]))}`;
          if (!same) expect.fail(`${FIGHTERS[a].name} vs ${FIGHTERS[c].name}: ${n}번째 프레임에서 어긋남`);
        }
        if (!P.sudden) expect(winnerOf(Q)).toBe(1 - winnerOf(P));
      }
  });
});

/* ── 보내고 받기 ────────────────────────────────────────────────────── */

describe("한판 붙자! 상태 보내기", () => {
  it("복사하고 보내고 받아도 똑같이 이어진다", () => {
    const r: Rules = { chars: [ARA, SEORIN], need: 2, sec: 60, hp: [1000, 1000], gauge: [500, 500], ai: [6, 7], seed: 4 };
    const s = newSim(r);
    for (let n = 0; n < 900; n++) advance(s, r, 0, 0);
    const copy = cloneSim(s);
    const sent = unpackSim(JSON.parse(JSON.stringify(packSim(s))))!;
    for (let n = 0; n < 900; n++) for (const x of [s, copy, sent]) advance(x, r, 0, 0);
    expect(hashSim(copy)).toBe(hashSim(s));
    expect(hashSim(sent)).toBe(hashSim(s));
    expect(s.frame).toBe(1800);
  });

  it("이상한 것은 받지 않는다", () => {
    const good = packSim(newSim({ chars: [0, 1], need: 2, sec: 60, hp: [1000, 1000], gauge: [0, 0], ai: [0, 0], seed: 4 }));
    expect(unpackSim(good)).not.toBeNull();
    for (const bad of [null, "x", {}, [], good.slice(1), [...good, 1], good.map((v, i) => (i === 20 ? 0.5 : v)), good.map((v, i) => (i === 3 ? Infinity : v)), [...good, 99, 0, 0, 0, 0, 0, 0]])
      expect(unpackSim(bad)).toBeNull();
  });
});

/* ── 아무렇게나 눌러도 ──────────────────────────────────────────────── */

describe("한판 붙자! 마구 누르기", () => {
  it("무슨 단추를 어떻게 눌러도 숫자가 정수이고 무대 안에 있으며 시합이 끝난다", () => {
    for (let seed = 1; seed <= 18; seed++) {
      const rnd = noise(seed * 7919);
      const r: Rules = { chars: [seed % 6, (seed * 5 + 2) % 6], need: 2, sec: 30, hp: [1000, 1000], gauge: [1000, 1000], ai: [0, 0], seed };
      const s = newSim(r);
      const now = [0, 0];
      let n = 0;
      for (; n < 60 * 60 * 5 && winnerOf(s) < 0; n++) {
        for (const k of [0, 1]) if (rnd() < 0.22) now[k] = Math.floor(rnd() * 2048);
        step(s, r, now[0], now[1]);
        for (const b of s.f) {
          if (Math.abs(b.x) > EDGE || b.y < 0 || b.y > 6000 || b.hp < 0 || b.gauge < 0 || b.gauge > GAUGE_MAX) expect.fail(`시드 ${seed}, ${n}번째: ${JSON.stringify(b)}`);
        }
      }
      expect(winnerOf(s), `시드 ${seed}`).toBeGreaterThanOrEqual(0);
      expect(packSim(s).every(Number.isInteger)).toBe(true);
    }
  });
});

/* ── 기록 ───────────────────────────────────────────────────────────── */

describe("한판 붙자! 연승 도전 기록", () => {
  it("상대가 AI이므로 봇과 겨룬 판으로 남는다. 한 명도 못 이겼으면 패배다", () => {
    expect(climbSelf(emptyTally(), 0)).toMatchObject({ rank: 2, playerCount: 2, withBots: true, botLevel: 1, details: { climbs: 1, maxClimb: 0 } });
    expect(climbSelf(emptyTally(), 4)).toMatchObject({ rank: 1, playerCount: 2, withBots: true, botLevel: 4, details: { climbWins: 4, maxClimb: 4 } });
    expect(climbSelf(emptyTally(), 14).botLevel).toBe(10);
  });
});

/* ── 조작 ───────────────────────────────────────────────────────────── */

describe("한판 붙자! 조작", () => {
  let win: EventTarget;
  const had = { window: globalThis.window, navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator") };
  let pads: unknown[] = [];
  beforeEach(() => {
    win = new EventTarget();
    pads = [];
    Object.defineProperty(globalThis, "window", { value: win, configurable: true, writable: true });
    Object.defineProperty(globalThis, "navigator", { value: { getGamepads: () => pads }, configurable: true, writable: true });
  });
  afterEach(() => {
    Object.defineProperty(globalThis, "window", { value: had.window, configurable: true, writable: true });
    if (had.navigator) Object.defineProperty(globalThis, "navigator", had.navigator);
  });
  const key = (type: "keydown" | "keyup", code: string, more: object = {}) => {
    const e = Object.assign(new Event(type, { cancelable: true }), { code, repeat: false, ctrlKey: false, metaKey: false, altKey: false }, more);
    win.dispatchEvent(e);
    return e;
  };

  it("한 프레임 사이에 눌렀다 뗀 단추도 한 번은 읽힌다", () => {
    const hub = new InputHub();
    const off = hub.listen();
    key("keydown", "KeyJ");
    key("keyup", "KeyJ");
    expect(hub.read()).toEqual([IN.L, 0]);
    expect(hub.read()).toEqual([0, 0]);
    key("keydown", "KeyD");
    expect(hub.read()[0]).toBe(IN.right);
    expect(hub.read()[0]).toBe(IN.right);
    key("keyup", "KeyD");
    expect(hub.read()[0]).toBe(0);
    off();
    key("keydown", "KeyJ");
    expect(hub.read()[0]).toBe(0);
  });

  it("창을 벗어나면 누르던 단추를 놓는다. 단축키는 가로채지 않는다", () => {
    const hub = new InputHub();
    hub.listen();
    key("keydown", "KeyA");
    win.dispatchEvent(new Event("blur"));
    expect(hub.read()[0]).toBe(0);
    expect(key("keydown", "KeyL", { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(hub.read()[0]).toBe(0);
    expect(key("keydown", "ArrowDown").defaultPrevented).toBe(true);
    expect(key("keydown", "F5").defaultPrevented).toBe(false);
  });

  it("한 키보드를 둘이 쓸 때 서로의 단추가 겹치지 않는다", () => {
    const own = Object.keys(KEYMAPS.p1);
    expect(own.filter((c) => c in KEYMAPS.p2)).toEqual([]);
    for (const map of Object.values(KEYMAPS)) expect(new Set(Object.values(map)).size).toBe(11);
    const hub = new InputHub(true);
    hub.listen();
    key("keydown", "KeyF");
    key("keydown", "KeyJ");
    key("keydown", "ArrowLeft");
    expect(hub.read()).toEqual([IN.L, IN.left | IN.L]);
  });

  it("게임패드: 하나면 2P가, 둘이면 하나씩 쓴다", () => {
    const pad = (b: number) => ({ connected: true, axes: [0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === b })) });
    const two = new InputHub(true);
    pads = [pad(2), null];
    expect(two.read()).toEqual([0, IN.L]);
    pads = [pad(3), pad(0)];
    expect(two.read()).toEqual([IN.H, IN.S]);
    const solo = new InputHub();
    expect(solo.read()).toEqual([IN.H | IN.S, 0]);
    expect(solo.used.pad).toBe(true);
    expect(padMask(null)).toBe(0);
  });

  it("조이스틱: 살짝 건드린 것은 무시하고, 점프는 뚜렷이 위로 밀어야 한다", () => {
    expect(stickMask(0.1, -0.2)).toBe(0);
    expect(stickMask(1, 0)).toBe(IN.right);
    expect(stickMask(-1, 0.1)).toBe(IN.left);
    expect(stickMask(0, 1)).toBe(IN.down);
    expect(stickMask(0.7, 0.7)).toBe(IN.right | IN.down);
    expect(stickMask(0, -1)).toBe(IN.up);
    expect(stickMask(0, -0.4)).toBe(0);
    // 앞으로 밀다 손가락이 조금 올라가도 뛰지 않는다
    expect(stickMask(0.9, -0.5)).toBe(IN.right);
  });

  it("터치: 톡 누른 것도 한 번은 읽히고, 떼면 놓는다", () => {
    const hub = new InputHub();
    hub.press(IN.H);
    hub.release(IN.H);
    expect(hub.read()[0]).toBe(IN.H);
    expect(hub.read()[0]).toBe(0);
    hub.setStick(-1, 0);
    hub.press(IN.B);
    expect(hub.read()[0]).toBe(IN.left | IN.B);
    expect(hub.read()[0]).toBe(IN.left | IN.B);
    hub.clear();
    expect(hub.read()[0]).toBe(0);
  });
});

/* ── 그리는 몸 ──────────────────────────────────────────────────────── */

describe("한판 붙자! 그리는 몸", () => {
  const motion = parseFight(JSON.parse(readFileSync(path.join(process.cwd(), "public/models/motion/fight.json"), "utf8")));
  const LEG = 840;

  it("보이는 몸이 판정에서 35cm 넘게 벗어나지 않고, 자세가 깨지지 않는다", () => {
    let worst = 0;
    let where = "";
    for (let a = 0; a < FIGHTERS.length; a++) {
      const r: Rules = { chars: [a, (a + 2) % 6], need: 2, sec: 60, hp: [1000, 1000], gauge: [600, 600], ai: [9, 9], seed: 21 + a };
      const s = newSim(r);
      const mix = [new PoseMixer(motion, LEG), new PoseMixer(motion, LEG)];
      for (let n = 0; n < 60 * 240 && winnerOf(s) < 0; n++) {
        advance(s, r, 0, 0);
        const moving = s.stop === 0 && s.frz === 0;
        for (const k of [0, 1] as const) {
          const w = wantOf(motion, s, k, s.f[k].t, n / 60);
          const p = mix[k].update(w, s.f[k].face < 0, moving ? 1 / 60 : 0, 1 / 60);
          const off = Math.hypot(p.x, p.z) * LEG;
          if (off > worst) {
            worst = off;
            where = `${FIGHTERS[s.f[k].ch].name} ${w.key}`;
          }
          if (!Number.isFinite(off + p.y + mix[k].pitch) || !p.q.every(Number.isFinite)) expect.fail(`${n}: ${w.key}`);
        }
      }
    }
    expect(worst, where).toBeLessThan(350);
  });

  it("기술마다 때리는 순간의 표본이 동작 안에 있다", () => {
    for (const f of FIGHTERS)
      for (const slot of SLOTS) {
        const m = f.moves[slot];
        for (const [, clip, sample] of m.anim ?? []) {
          expect(motion.clips[clip], `${f.name} ${slot} ${clip}`).toBeTruthy();
          expect(sample, `${f.name} ${slot} ${clip}`).toBeLessThanOrEqual(motion.clips[clip].n + 0.001);
        }
        expect(slotIndex(slot)).toBeGreaterThanOrEqual(0);
      }
  });
});
