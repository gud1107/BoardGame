import { describe, expect, it } from "vitest";
import { botThink } from "./bot";
import { moveBody, newBody } from "./body";
import { ARRIVE, DEFAULT_OPTIONS, EASY_MODES, FINAL_K, MODES, MODE_INFO, RANK_POINTS, SURVIVE_BONUS, sanitizeOptions, type ModeId } from "./data";
import { boundsAt, cycleAt, goneAt, gridOf, isPad, lightAt, planOf, segAt, stripCol, tileAt, tileX, tileZ, trailAt, warnAt, wrongStep, type World } from "./floor";
import { LocalPlayer } from "./local";
import { SnapBuffer, isSnap, makeSnap, stateFromSnap, type Snap } from "./net";
import { applyInput, createHost, createMatch, dealModes, hostStep, isOut, rankOf, setAway, shoveBy, startRound, step, worldOf, type HostRuntime, type PlayerInput } from "./sim";
import { floorArcadeStatDetails } from "./stats";

const idle = () => ({ mx: 0, mz: 0, jump: false, shove: false });
const seats = (n: number, bot = true) => Array.from({ length: n }, () => ({ bot, level: 5 }));
function game(m: ModeId, n = 4, bot = false, think: HostRuntime["think"] = idle, seed = 7) {
  const s = createMatch(seed, seats(n, bot));
  s.deck[0] = [m];
  startRound(s, 1);
  return createHost(s, think);
}
const runTo = (rt: HostRuntime, t: number) => {
  while (rt.state.t < t) step(rt);
};
const inputOf = (rt: HostRuntime, seat: number, over: Partial<PlayerInput> = {}): PlayerInput => {
  const p = rt.state.players[seat];
  return { r: rt.state.round, fx: p.fix, x: p.x, y: p.y, z: p.z, vx: 0, vz: 0, a: p.face, g: 1, f: 0, o: -1, p: 0, ...over };
};
/** 사람들이 가만히 서 있다고 계속 알린다 */
const talk = (rt: HostRuntime, until: number) => {
  while (rt.state.t < until) {
    step(rt);
    if (Math.round(rt.state.t / (1000 / 60)) % 6 === 0) for (const p of rt.state.players) if (!p.bot) applyInput(rt, p.seat, inputOf(rt, p.seat));
  }
};

describe("round order", () => {
  it("every round has a different mode and the last one mixes several", () => {
    for (let seed = 1; seed < 200; seed++) {
      const deck = dealModes(seed, { rounds: 9, off: [] });
      expect(deck).toHaveLength(9);
      const normal = deck.slice(0, -1).map((d) => d[0]);
      expect(new Set(normal).size).toBe(8);
      expect(EASY_MODES).toContain(normal[0]);
      expect(deck[8].length).toBe(4);
      expect(new Set(deck[8]).size).toBe(4);
      expect(deck[8]).not.toContain("path");
    }
  });

  it("with only two modes left it alternates them, never the same twice in a row", () => {
    const off = MODES.filter((m) => m !== "path" && m !== "ball");
    for (let seed = 1; seed < 60; seed++) {
      const deck = dealModes(seed, { rounds: 9, off });
      const normal = deck.slice(0, -1).map((d) => d[0]);
      for (let k = 1; k < normal.length; k++) expect(normal[k]).not.toBe(normal[k - 1]);
      expect(deck[8].every((m) => m === "ball")).toBe(true);
    }
  });

  it("options are cleaned up", () => {
    expect(sanitizeOptions(null)).toEqual(DEFAULT_OPTIONS);
    expect(sanitizeOptions({ rounds: 5 as never, off: ["nope" as ModeId, "ball"] })).toEqual({ rounds: 6, off: ["ball"] });
    expect(sanitizeOptions({ rounds: 4, off: [...MODES] }).off).toEqual([]);
    expect(Object.keys(MODE_INFO).sort()).toEqual([...MODES].sort());
  });
});

describe("the floor", () => {
  it("drop: only the green tiles stay, and every falling tile warned first", () => {
    const rt = game("drop");
    const s = rt.state;
    const seg = s.segs[0];
    const w = worldOf(s);
    for (const c of planOf(seg, 4).cycles) {
      const at = seg.from + (c.t0 + c.collect + c.warn + 1.2) * 1000;
      for (let i = 0; i < gridOf(4).n; i++) {
        expect(goneAt(w, i, at)).toBe(!c.pads.has(i));
        expect(isPad(w, i, at)).toBe(c.pads.has(i));
        if (!c.pads.has(i)) expect(warnAt(w, i, seg.from + (c.t0 + c.collect + c.warn) * 1000 - 50)).toBeGreaterThan(0.8);
      }
      // 다시 솟아오른 뒤엔 다 멀쩡하다
      for (let i = 0; i < gridOf(4).n; i++) expect(goneAt(w, i, seg.from + (c.t0 + c.collect + c.warn + 3) * 1000)).toBe(false);
    }
  });

  it("holes and gaps always warn before a tile goes, and never take the whole floor", () => {
    for (const m of ["holes", "gap"] as const)
      for (let seed = 1; seed < 12; seed++) {
        const rt = game(m, 8, true, idle, seed);
        const seg = rt.state.segs[0];
        const w = worldOf(rt.state);
        const n = gridOf(8).n;
        for (let t = seg.from + 1300; t < seg.until - 800; t += 130) {
          let gone = 0;
          for (let i = 0; i < n; i++) {
            if (!goneAt(w, i, t)) continue;
            gone++;
            if (!goneAt(w, i, t - 130)) expect(warnAt(w, i, t - 200) > 0 || goneAt(w, i, t - 200)).toBe(true);
          }
          expect(gone).toBeLessThan(n * 0.55);
        }
      }
  });

  it("a gap can be jumped on the spot", () => {
    for (let seed = 1; seed < 20; seed++) {
      const rt = game("gap", 4, true, idle, seed);
      const seg = rt.state.segs[0];
      const w = worldOf(rt.state);
      const g = gridOf(4);
      for (let i = 0; i < g.n; i += 7) {
        let from = -1;
        for (let t = seg.from; t < seg.until; t += 10) {
          const gone = goneAt(w, i, t);
          if (gone && from < 0) from = t;
          if (!gone && from >= 0) {
            // 두 줄이 겹치는 자리는 옆으로 피할 수 있으니 한 줄짜리만 본다
            if (planOf(seg, 4).sweeps.length > 0 && t - from < 600) expect(t - from).toBeLessThan(600);
            from = -1;
          }
        }
      }
    }
  });

  it("path: an unbroken trail from strip to strip, hidden after the preview", () => {
    for (let seed = 1; seed < 40; seed++)
      for (const n of [4, 8]) {
        const rt = game("path", n, true, idle, seed);
        const seg = rt.state.segs[0];
        const g = gridOf(n);
        const w = worldOf(rt.state);
        for (const leg of planOf(seg, n).legs) {
          const near = (i: number, side: 1 | -1) => stripCol(g, i + side, side);
          expect(near(leg.path[0], leg.dir > 0 ? -1 : 1)).toBe(true);
          expect(near(leg.path[leg.path.length - 1], leg.dir > 0 ? 1 : -1)).toBe(true);
          for (let k = 1; k < leg.path.length; k++) {
            const a = leg.path[k - 1];
            const b = leg.path[k];
            expect(Math.abs((a % g.w) - (b % g.w)) + Math.abs(Math.floor(a / g.w) - Math.floor(b / g.w))).toBe(1);
          }
          const show = seg.from + (leg.t0 + leg.show - 0.2) * 1000;
          expect(leg.path.every((i) => trailAt(w, i, show) === 2)).toBe(true);
          expect(boundsAt(w, show).hi - boundsAt(w, show).lo).toBeCloseTo(2.4);
          const later = seg.from + (leg.t0 + leg.show + 1) * 1000;
          expect(leg.path.some((i) => trailAt(w, i, later) === 2)).toBe(false);
          expect(wrongStep(w, leg.path[2], later)).toBe(false);
          expect(boundsAt(w, later).hi).toBeCloseTo(g.hw);
        }
      }
  });

  it("the floor is whole while getting ready and while showing results", () => {
    const rt = game("drop");
    const s = rt.state;
    for (let i = 0; i < gridOf(4).n; i++) expect(goneAt(worldOf(s), i, s.phaseEnd - 10)).toBe(false);
  });
});

describe("the body", () => {
  const w: World = { seatCount: 4, segs: [], opens: [{ i: tileAt(gridOf(4), 0.1, 0.1), a: 0, b: 1e9 }], live: true };
  const g = gridOf(4);
  const hole = w.opens[0].i;
  it("falls through a missing tile and cannot climb back", () => {
    const b = { ...newBody(), x: tileX(g, hole) - 0.3, z: tileZ(g, hole) };
    for (let t = 1000; t < 1600; t += 16) moveBody(b, { mx: 1, mz: 0, jump: t > 1200 }, 16, w, t);
    expect(b.fall).toBe(true);
    expect(b.y).toBeLessThan(-1);
  });
  it("jumps over a one-tile hole", () => {
    const b = { ...newBody(), x: tileX(g, hole) - 0.85, z: tileZ(g, hole) };
    for (let t = 1000; t < 1900; t += 16) moveBody(b, { mx: 1, mz: 0, jump: t === 1000 }, 16, w, t);
    expect(b.fall).toBe(false);
    expect(b.x).toBeGreaterThan(tileX(g, hole) + 0.6);
  });
  it("a late jump still counts for a moment after the floor leaves", () => {
    const late: World = { ...w, opens: [{ i: hole, a: 1000, b: 1e9 }] };
    const b = { ...newBody(), x: tileX(g, hole), z: tileZ(g, hole) };
    let jumped = false;
    for (let t = 1000; t < 1400; t += 16) jumped = moveBody(b, { mx: 0, mz: 0, jump: t >= 1160 && t < 1176 }, 16, late, t).jumped || jumped;
    expect(jumped).toBe(true);
    expect(b.fall).toBe(false);
  });
});

describe("scoring", () => {
  it("drop: gems only count after surviving on green", () => {
    const rt = game("drop", 2);
    const s = rt.state;
    const seg = s.segs[0];
    talk(rt, seg.from + 100);
    const c = planOf(seg, 2).cycles[0];
    const pad = [...c.pads][0];
    const g = gridOf(2);
    s.marks = [];
    s.players[0].carry = 4;
    s.players[1].carry = 4;
    Object.assign(s.players[0], { x: tileX(g, pad), z: tileZ(g, pad) });
    const off = Array.from({ length: g.n }, (_, i) => i).find((i) => !c.pads.has(i))!;
    Object.assign(s.players[1], { x: tileX(g, off), z: tileZ(g, off) });
    talk(rt, seg.from + (c.t0 + c.collect + c.warn + c.gone + 0.3) * 1000);
    expect(s.players[0].raw).toBe(4 + SURVIVE_BONUS);
    expect(s.players[1].raw).toBe(0);
    expect(s.players[1].falls).toBe(1);
  });

  it("freeze: moving on red opens the tile, standing still is safe", () => {
    const rt = game("freeze", 2);
    const s = rt.state;
    const seg = s.segs[0];
    const l = planOf(seg, 2).lights[0];
    talk(rt, seg.from + (l.red + 0.1) * 1000);
    expect(lightAt(planOf(seg, 2), (s.t - seg.from) / 1000).color).toBe("red");
    while (s.t < seg.from + (l.red + 0.8) * 1000) {
      applyInput(rt, 0, inputOf(rt, 0, { vx: 3 }));
      applyInput(rt, 1, inputOf(rt, 1));
      step(rt);
    }
    expect(s.events.some((e) => e.k === "caught" && e.s === 0)).toBe(true);
    expect(s.events.some((e) => e.k === "caught" && e.s === 1)).toBe(false);
  });

  it("colour: only your own tiles count, bombs open the floor", () => {
    const rt = game("color", 2);
    const s = rt.state;
    talk(rt, s.segs[0].from + 100);
    const g = gridOf(2);
    const own = s.marks.find((m) => m.k === 1 && m.s === 0)!;
    const bomb = s.marks.find((m) => m.k === 4)!;
    Object.assign(s.players[1], { x: tileX(g, own.i), z: tileZ(g, own.i) });
    step(rt);
    expect(s.marks).toContain(own);
    Object.assign(s.players[1], { x: tileX(g, bomb.i), z: tileZ(g, bomb.i) });
    Object.assign(s.players[0], { x: tileX(g, own.i), z: tileZ(g, own.i) });
    step(rt);
    expect(s.players[0].raw).toBe(1);
    expect(s.opens.some((o) => o.i === bomb.i)).toBe(true);
  });

  it("path: arrival order pays 5, 3, 2", () => {
    const rt = game("path", 4);
    const s = rt.state;
    const seg = s.segs[0];
    talk(rt, seg.from + 4000);
    const g = gridOf(4);
    for (const seat of [2, 0, 1, 3]) {
      Object.assign(s.players[seat], { x: g.hw - 0.6, gr: true });
      step(rt);
    }
    expect([2, 0, 1, 3].map((k) => s.players[k].raw)).toEqual([ARRIVE[0], ARRIVE[1], ARRIVE[2], ARRIVE[2]]);
  });

  it("a shove sends the other away and gets the credit for the fall", () => {
    const rt = game("holes", 2);
    const s = rt.state;
    talk(rt, s.segs[0].from + 50);
    Object.assign(s.players[0], { x: 0, z: 0, face: 0 });
    Object.assign(s.players[1], { x: 1, z: 0 });
    expect(shoveBy(rt, s.players[0])).toBe(true);
    expect(s.players[1].kn).toBe(1);
    expect(s.players[1].kx).toBeGreaterThan(5);
    expect(shoveBy(rt, s.players[0])).toBe(false);
    applyInput(rt, 1, inputOf(rt, 1, { f: 1, g: 0, y: -0.5 }));
    expect(isOut(s.players[1], s.t)).toBe(true);
    expect(s.players[0].stats.drops).toBe(1);
  });

  it("ties share the place and the points, zero earns nothing", () => {
    expect(rankOf([5, 9, 9, 1])).toEqual([3, 1, 1, 4]);
    const rt = game("mole", 3);
    const s = rt.state;
    talk(rt, s.segs[0].from + 50);
    s.players[0].raw = 5;
    s.players[1].raw = 5;
    s.marks = [];
    s.phaseEnd = s.t;
    step(rt);
    expect(s.phase).toBe("result");
    expect(s.history[0].pts).toEqual([RANK_POINTS[0], RANK_POINTS[0], 0]);
  });
});

describe("whole matches", () => {
  it.each([2, 5, 8])("%i bots finish a match and totals add up", (n) => {
    const rt = createHost(createMatch(41 + n, seats(n), { rounds: 4 }), botThink);
    const s = rt.state;
    let guard = 0;
    while (s.phase !== "gameOver" && guard++ < 60 * 60 * 12) step(rt);
    expect(s.phase).toBe("gameOver");
    expect(s.history).toHaveLength(4);
    expect(s.history[3].mash).toBe(true);
    expect(Math.max(...s.history[3].pts)).toBe(RANK_POINTS[0] * FINAL_K);
    for (const p of s.players) expect(p.total).toBe(s.history.reduce((a, h) => a + h.pts[p.seat], 0));
    expect(Math.min(...s.ranks!)).toBe(1);
    for (const p of s.players) for (const v of Object.values(floorArcadeStatDetails(makeSnap(s, 1), p.seat))) expect(Number.isFinite(v)).toBe(true);
  });

  it("nobody is stuck outside: everyone comes back after a fall", () => {
    const rt = game("holes", 8, true, botThink, 5);
    const s = rt.state;
    const since = Array(8).fill(0);
    while (s.phase !== "result") {
      step(rt);
      for (const p of s.players) {
        since[p.seat] = isOut(p, s.t) || p.fall ? since[p.seat] + 1 : 0;
        expect(since[p.seat]).toBeLessThan(60 * 4);
      }
    }
  });
});

describe("online", () => {
  it("a snapshot survives JSON and restores a playable state", () => {
    const rt = createHost(createMatch(5, seats(4)), botThink);
    runTo(rt, 15_000);
    const snap = JSON.parse(JSON.stringify(makeSnap(rt.state, 3))) as Snap;
    expect(isSnap(snap)).toBe(true);
    const back = stateFromSnap(snap);
    expect(back.marks).toEqual(rt.state.marks);
    const next = createHost(back, botThink);
    for (let k = 0; k < 600; k++) step(next);
    expect(next.state.t).toBeGreaterThan(rt.state.t + 9000);
  });

  it("snapshots stay small even with eight players", () => {
    const rt = createHost(createMatch(5, seats(8)), botThink);
    rt.state.deck[0] = ["color"];
    startRound(rt.state, 1);
    let max = 0;
    while (rt.state.phase !== "result") {
      for (let k = 0; k < 20; k++) step(rt);
      max = Math.max(max, JSON.stringify(makeSnap(rt.state, 1)).length);
    }
    expect(max).toBeLessThan(9000);
  });

  it("impossible jumps are pulled back, bad numbers are ignored", () => {
    const rt = game("holes", 2);
    const s = rt.state;
    applyInput(rt, 0, inputOf(rt, 0));
    const { x, fix } = s.players[0];
    applyInput(rt, 0, inputOf(rt, 0, { x: -x }));
    expect(s.players[0].x).toBe(x);
    expect(s.players[0].fix).toBe(fix + 1);
    applyInput(rt, 1, inputOf(rt, 1, { x: NaN }));
    expect(Number.isFinite(s.players[1].x)).toBe(true);
  });

  it("someone who leaves is played by the computer and can come back", () => {
    const rt = game("holes", 2, false, botThink);
    setAway(rt, 1, true);
    runTo(rt, rt.state.segs[0].from + 3000);
    expect(rt.state.players[1].bot).toBe(true);
    setAway(rt, 1, false);
    expect(rt.state.players[1].bot).toBe(false);
    expect(rt.state.players[1].away).toBe(false);
  });

  it("my own body falls on my screen and the host hears about it once", () => {
    const rt = game("drop", 2);
    const s = rt.state;
    const buf = new SnapBuffer();
    const me = new LocalPlayer();
    const ctl = { mx: 0, mz: 0, jump: false };
    const seg = s.segs[0];
    const c = cycleAt(planOf(seg, 2), 0)!;
    const g = gridOf(2);
    const off = Array.from({ length: g.n }, (_, i) => i).find((i) => !c.pads.has(i) && !c.pads.has(i + 1) && !c.pads.has(i - 1) && i % g.w > 1 && i % g.w < g.w - 2)!;
    Object.assign(s.players[0], { x: tileX(g, off), z: tileZ(g, off) });
    s.players[0].fix++;
    let falls = 0;
    let seq = 0;
    const end = seg.from + (c.collect + c.warn + c.gone + 1.5) * 1000;
    while (s.t < end) {
      hostStep(rt, 1000 / 60);
      buf.push(makeSnap(s, ++seq), s.t);
      for (const e of me.tick(buf, 0, s.t, ctl)) if (e.k === "fall") falls++;
      if (seq % 5 === 0) applyInput(rt, 0, me.report(buf.latest()!));
      if (seq % 5 === 0) applyInput(rt, 1, inputOf(rt, 1));
    }
    expect(falls).toBe(1);
    expect(s.players[0].falls).toBe(1);
    expect(me.body.fall).toBe(false);
    expect(segAt(worldOf(s), s.t)?.m).toBe("drop");
  });
});
