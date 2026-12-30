import { describe, expect, it } from "vitest";
import { botThink } from "./bot";
import { moveBody, newBody } from "./body";
import {
  AUG_INFO,
  BELL_FIRST,
  BELL_PTS,
  CATCH_PTS,
  CHASER_AUGS,
  DEFAULT_OPTIONS,
  ESCAPE_PTS,
  FAKES,
  HIDE_INFO,
  LAST_LAP_K,
  PLACES,
  REVEAL_MIN_MS,
  RUNNER_AUGS,
  STEP_MS,
  chaserAugCount,
  lapsFor,
  sanitizeOptions,
} from "./data";
import { LocalPlayer } from "./local";
import { DOOR, arenaOf, blocked, cellOf, distField, FAR, openCell } from "./map";
import { SnapBuffer, isSnap, makeSnap, stateFromSnap } from "./net";
import { applyInput, castVote, createHost, createMatch, dealAugs, fakeDoor, hostStep, openDoor, setAway, step, type HostRuntime, type MatchState, type Phase, type PlayerInput } from "./sim";
import { dingDongStatDetails } from "./stats";

const humans = (n: number) => Array.from({ length: n }, () => ({ bot: false, level: 5 }));
const bots = (n: number, level = 5) => Array.from({ length: n }, () => ({ bot: true, level }));
const host = (s: MatchState) => createHost(s, botThink);
const until = (rt: HostRuntime, f: (s: MatchState) => boolean, max = 200_000) => {
  for (let i = 0; i < max / STEP_MS; i++) {
    if (f(rt.state)) return;
    step(rt);
  }
  throw new Error(`stuck in ${rt.state.phase}`);
};
const toPhase = (rt: HostRuntime, p: Phase) => until(rt, (s) => s.phase === p);
const run = (rt: HostRuntime, ms: number) => {
  for (let i = 0; i < ms / STEP_MS; i++) step(rt);
};
const input = (rt: HostRuntime, seat: number, over: Partial<PlayerInput> = {}): PlayerInput => {
  const p = rt.state.players[seat];
  return { r: rt.state.round, fx: p.fix, x: p.x, z: p.z, vx: 0, vz: 0, a: 0, s: 0, l: 0, b: 0, q: 0, v: -1, ...over };
};
/** 사람 둘짜리 경기를 원하는 집의 벨 장면까지 */
const ringAt = (place: number, n = 2, seed = 7) => {
  const rt = host(createMatch(seed, humans(n)));
  const s = rt.state;
  for (const p of s.players) castVote(s, p, place);
  toPhase(rt, "ring");
  return { rt, s, c: s.players[s.chaser], rs: s.players.filter((p) => p.seat !== s.chaser) };
};
const chaseAt = (place: number, n = 2, seed = 7) => {
  const g = ringAt(place, n, seed);
  g.rs[0].x = DOOR.x;
  g.rs[0].z = DOOR.z + 1;
  toPhase(g.rt, "reveal");
  for (const p of g.s.players) p.aug = [];
  toPhase(g.rt, "chase");
  return g;
};

describe("rounds", () => {
  it("everyone is the homeowner equally often", () => {
    for (const [n, long] of [[2, false], [2, true], [3, false], [6, false], [4, true]] as const) {
      const rt = host(createMatch(n * 31, bots(n), { long }));
      until(rt, (s) => s.phase === "gameOver", 3_000_000);
      const s = rt.state;
      expect(s.history).toHaveLength(n * lapsFor(n, long));
      for (const p of s.players) expect(s.history.filter((h) => h.chaser === p.seat)).toHaveLength(lapsFor(n, long));
      expect(s.players.map((p) => p.score)).toEqual(s.players.map((p) => s.history.reduce((t, h) => t + h.gains[p.seat], 0)));
      expect(Math.min(...s.ranks!)).toBe(1);
    }
  });
  it("cleans bad options", () => {
    expect(sanitizeOptions(null)).toEqual(DEFAULT_OPTIONS);
    expect(sanitizeOptions({ long: true, reveal: 5 as never })).toEqual({ long: true, reveal: 6 });
  });
});

describe("choosing the place", () => {
  it("goes to the voted place and that owner comes out", () => {
    for (const q of PLACES) {
      const { s } = ringAt(q.id, 4);
      expect(s.place).toBe(q.id);
      expect(s.history).toHaveLength(0);
    }
  });
  it("ignores the homeowner's vote and the place visited last", () => {
    const rt = host(createMatch(3, humans(3)));
    const s = rt.state;
    castVote(s, s.players[s.chaser], 3);
    expect(s.players[s.chaser].vote).toBe(-1);
    s.lastPlace = 2;
    const r = s.players.find((p) => p.seat !== s.chaser)!;
    castVote(s, r, 2);
    expect(r.vote).toBe(-1);
    toPhase(rt, "picked");
    expect(s.place).not.toBe(2);
  });
  it("shortens the wait once everyone has voted", () => {
    const rt = host(createMatch(3, humans(3)));
    for (const p of rt.state.players) castVote(rt.state, p, 1);
    expect(rt.state.phaseEnd - rt.state.t).toBeLessThan(1000);
  });
});

describe("bell and door", () => {
  it("rings only near the door and pays more for the first ring", () => {
    const { rt, s, rs } = ringAt(0, 3);
    applyInput(rt, rs[0].seat, input(rt, rs[0].seat));
    applyInput(rt, rs[0].seat, input(rt, rs[0].seat, { b: 1 }));
    expect(s.rangAt).toBe(0);
    Object.assign(rs[0], { x: DOOR.x, z: DOOR.z + 1.2 });
    applyInput(rt, rs[0].seat, input(rt, rs[0].seat, { b: 2 }));
    expect(s.rangAt).toBeGreaterThan(0);
    expect(rs[0].nerve).toBe(BELL_FIRST);
    Object.assign(rs[1], { x: DOOR.x + 0.5, z: DOOR.z + 1.2 });
    applyInput(rt, rs[1].seat, input(rt, rs[1].seat));
    applyInput(rt, rs[1].seat, input(rt, rs[1].seat, { b: 1 }));
    expect(rs[1].nerve).toBe(BELL_PTS);
  });
  it("rings by itself and opens by itself when nobody acts", () => {
    const { rt, s } = ringAt(1);
    until(rt, () => s.rangAt > 0, 7000);
    until(rt, () => s.phase === "shout", 12_000);
  });
  it("a fake looks the same as the real thing in the snapshot", () => {
    const tell = (real: boolean) => {
      const { rt, s } = ringAt(2);
      until(rt, () => s.rangAt > 0, 7000);
      run(rt, 1600);
      if (real) openDoor(rt);
      else fakeDoor(rt);
      const snap = JSON.parse(JSON.stringify(makeSnap(s, 1)));
      return { rt, s, snap };
    };
    const a = tell(true);
    const b = tell(false);
    expect(a.snap.tellUntil).toBe(b.snap.tellUntil);
    expect(a.snap).toEqual(b.snap);
    run(a.rt, 1000);
    run(b.rt, 1000);
    expect(a.s.phase).toBe("shout");
    expect(b.s.phase).toBe("ring");
    expect(b.s.fakes).toBe(FAKES - 1);
  });
});

describe("random augments", () => {
  it("deals to both sides by itself, never repeating while it can", () => {
    for (let n = 2; n <= 6; n++) {
      const s = createMatch(n * 17, humans(n));
      dealAugs(s);
      const rs = s.players.filter((p) => p.seat !== s.chaser);
      expect(rs.every((p) => p.aug.length === 1 && (RUNNER_AUGS as readonly string[]).includes(p.aug[0]))).toBe(true);
      expect(new Set(rs.map((p) => p.aug[0])).size).toBe(n - 1);
      const c = s.players[s.chaser].aug;
      expect(c).toHaveLength(chaserAugCount(n - 1));
      expect(new Set(c).size).toBe(c.length);
      expect(c.every((a) => (CHASER_AUGS as readonly string[]).includes(a))).toBe(true);
    }
  });
  it("never deals a second dog at the house that already has one", () => {
    for (let i = 0; i < 80; i++) {
      const s = createMatch(i, humans(6));
      s.place = 2;
      dealAugs(s);
      expect(s.players[s.chaser].aug).not.toContain("dog");
    }
  });
  it("freezes everyone while the cards are shown, and starts once all have checked", () => {
    const { rt, s } = ringAt(0, 3);
    toPhase(rt, "reveal");
    expect(s.players.every((p) => p.aug.length > 0)).toBe(true);
    const at = s.players.map((p) => [p.x, p.z]);
    for (const p of s.players) applyInput(rt, p.seat, input(rt, p.seat, { x: p.x + 3 }));
    run(rt, 2000);
    expect(s.phase).toBe("reveal");
    expect(s.players.map((p) => [p.x, p.z])).toEqual(at);
    for (const p of s.players) applyInput(rt, p.seat, input(rt, p.seat, { b: 1 }));
    step(rt);
    expect(s.phase).toBe("chase");
  });
  it("shows the cards for the full time when someone never checks, and at least a moment when all do", () => {
    const a = ringAt(0);
    toPhase(a.rt, "reveal");
    const t0 = a.s.t;
    toPhase(a.rt, "chase");
    expect(a.s.t - t0).toBeGreaterThanOrEqual(DEFAULT_OPTIONS.reveal * 1000 - STEP_MS * 2);
    const b = ringAt(0);
    toPhase(b.rt, "reveal");
    for (const p of b.s.players) p.ready = true;
    const t1 = b.s.t;
    toPhase(b.rt, "chase");
    expect(b.s.t - t1).toBeGreaterThanOrEqual(REVEAL_MIN_MS - STEP_MS * 2);
    expect(b.s.t - t1).toBeLessThan(REVEAL_MIN_MS + 100);
  });
  it("every augment has a card", () => {
    for (const a of [...RUNNER_AUGS, ...CHASER_AUGS]) expect(AUG_INFO[a].desc.length).toBeGreaterThan(5);
  });
});

describe("chase", () => {
  it("catching takes the points away and gives half to the homeowner", () => {
    const { rt, s, c, rs } = chaseAt(0);
    const r = rs[0];
    const nerve = r.nerve;
    expect(nerve).toBeGreaterThan(BELL_FIRST);
    run(rt, 1500);
    Object.assign(r, { x: 0, z: 2 });
    Object.assign(c, { x: 0.8, z: 2 });
    step(rt);
    expect(r.status).toBe("caught");
    expect(r.gain).toBe(0);
    expect(c.gain).toBe(Math.round(CATCH_PTS + nerve / 2));
    expect(s.phase === "result" || s.players.some((p) => p.status === "caught")).toBe(true);
  });
  it("cannot catch while putting shoes on or through a wall", () => {
    const { rt, c, rs } = chaseAt(0);
    Object.assign(rs[0], { x: c.x, z: c.z + 0.8 });
    step(rt);
    expect(rs[0].status).toBe("run");
    const a = arenaOf(0);
    const w = a.boxes.find((b) => (b.kind === "wall" || b.kind === "house") && Math.min(b.w, b.d) < 0.4);
    if (w) {
      const [dx, dz] = w.w < w.d ? [w.w + 0.1, 0] : [0, w.d + 0.1];
      expect(blocked(a, w.x - dx, w.z - dz, w.x + dx, w.z + dz)).toBe(true);
    }
  });
  it("hiding banks the nerve points times the place", () => {
    const { rt, s, c, rs } = chaseAt(3);
    const r = rs[0];
    const nerve = r.nerve;
    run(rt, 500);
    const h = s.hides.findIndex((q) => q.openAt === Math.min(...s.hides.map((x) => x.openAt)));
    const spot = arenaOf(3).hides[h];
    Object.assign(c, { x: spot.x > 0 ? -18 : 18, z: 10 });
    Object.assign(r, { x: spot.x, z: spot.z });
    step(rt);
    expect(r.status).toBe("run");
    until(rt, () => {
      Object.assign(c, { x: spot.x > 0 ? -18 : 18, z: 10 });
      return r.status !== "run";
    }, 20_000);
    expect(r.status).toBe("safe");
    expect(r.gain).toBe(Math.round((nerve + ESCAPE_PTS) * PLACES[3].mult));
  });
  it("the last lap is worth more", () => {
    const rt = host(createMatch(5, bots(2)));
    until(rt, (s) => s.round === 3);
    expect(LAST_LAP_K).toBeGreaterThan(1);
  });
  it("rejects teleporting", () => {
    const { rt, rs } = chaseAt(0);
    const r = rs[0];
    applyInput(rt, r.seat, input(rt, r.seat));
    const { x, z, fix } = r;
    applyInput(rt, r.seat, input(rt, r.seat, { x: x + 9, z: z + 6 }));
    expect([r.x, r.z]).toEqual([x, z]);
    expect(r.fix).toBe(fix + 1);
  });
});

describe("neighbourhoods", () => {
  it.each(PLACES.map((p) => p.id))("place %i: every hideout and bin can be reached from the door", (id) => {
    const a = arenaOf(id);
    const field = distField(a.walk, DOOR.x, DOOR.z + 1.5);
    expect(a.hides).toHaveLength(HIDE_INFO.length);
    for (const q of [...a.hides, ...a.bins]) expect(field[openCell(a.walk, q.x, q.z)]).toBeLessThan(FAR);
    expect(field[cellOf(DOOR.x, DOOR.z + 1.5)]).toBe(0);
  });
});

describe("network", () => {
  it("a guest can take over from a snapshot and finish the match", () => {
    const rt = host(createMatch(9, bots(4)));
    toPhase(rt, "chase");
    const snap = JSON.parse(JSON.stringify(makeSnap(rt.state, 5)));
    expect(isSnap(snap)).toBe(true);
    expect(JSON.stringify(snap).length).toBeLessThan(9000);
    const next = host(stateFromSnap(snap));
    until(next, (s) => s.phase === "gameOver", 3_000_000);
    expect(next.state.ranks).not.toBeNull();
  });
  it("an absent player is run by the AI and gets the seat back", () => {
    const rt = host(createMatch(9, humans(2)));
    setAway(rt, 0, true);
    expect(rt.state.players[0]).toMatchObject({ bot: true, away: true });
    setAway(rt, 0, false);
    expect(rt.state.players[0]).toMatchObject({ bot: false, away: false });
  });
  it("the player's own body stops while the cards are shown", () => {
    const { rt, s, rs } = ringAt(0);
    toPhase(rt, "reveal");
    const me = rs[0].seat;
    const buf = new SnapBuffer();
    const lp = new LocalPlayer();
    let now = 1000;
    const go = (ms: number) => {
      for (const end = now + ms; now < end; now += 16) {
        hostStep(rt, 16);
        buf.push(makeSnap(s, Math.round(now)), now);
        lp.tick(buf, me, now, { mx: 1, mz: 0, sprint: false });
        applyInput(rt, me, lp.report(buf.latest()!));
      }
    };
    go(1000);
    const x = lp.body.x;
    go(1000);
    expect(s.phase).toBe("reveal");
    expect(lp.body.x).toBeCloseTo(x);
    go(5500);
    expect(s.phase).toBe("chase");
    expect(Math.abs(lp.body.x - x)).toBeGreaterThan(1);
    expect(rs[0].x).toBeCloseTo(lp.body.x, 0);
  });
  it("records stats that add up", () => {
    const rt = host(createMatch(12, bots(4)));
    until(rt, (s) => s.phase === "gameOver", 3_000_000);
    const d = rt.state.players.map((p) => dingDongStatDetails(makeSnap(rt.state, 1), p.seat));
    for (const x of d) expect(x.escapes + x.survives + x.outs).toBe(x.runs);
    expect(d.reduce((n, x) => n + x.catches, 0)).toBe(d.reduce((n, x) => n + x.outs, 0));
  });
});

describe("body", () => {
  it("a tired runner cannot sprint until rested", () => {
    const b = newBody();
    const c = { a: arenaOf(0), chaser: false, speed: 5.2, lungs: false, scooter: false, tackle: false, hop: false, yard: false };
    Object.assign(b, { x: 0, z: 4 });
    for (let i = 0; i < 300; i++) moveBody(b, { mx: i % 40 < 20 ? 1 : -1, mz: 0, sprint: true, lunge: false }, STEP_MS, c);
    expect(b.tired).toBe(true);
    expect(b.sprint).toBe(false);
  });
});
