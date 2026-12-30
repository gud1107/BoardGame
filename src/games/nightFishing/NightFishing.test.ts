import { describe, expect, it } from "vitest";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { Angler, FLY_MS, fishPoint, setHands, type AnglerEvent } from "./angler";
import { bitesOver, floatPose, judgeStrike, planBites, type Bite } from "./bite";
import { botAct } from "./bot";
import { AIM_MAX, BAIT_IDS, castSpot, dist, LAKE_R, LORD_R, SEAT_R, seatPos, type SpeciesId, type Zone } from "./data";
import {
  applyAction,
  canFlash,
  computeRankings,
  FLASH_DELAY_MS,
  FLASH_REST_MS,
  LAST_FISH_MS,
  LORD_TRIES,
  lordOut,
  netOf,
  nightClock,
  sanitizeOptions,
  schoolUnder,
  startGame,
  totalOf,
  type EngineAction,
  type FishingState,
  type Line,
  type Seat,
} from "./engine";
import { Fight } from "./fight";
import { fishingStatDetails } from "./stats";

type Wait = Extract<Line, { phase: "wait" }>;
const cast = (s: FishingState, seat: Seat, t: number, p = { x: 0, z: 0 }): FishingState => applyAction(s, { type: "cast", seat, cast: s.casts[seat] + 1, t, ...p, bait: "worm" });
const bitesOf = (s: FishingState, seat: Seat) => (s.lines[seat] as Wait).bites;
const main = (b: readonly Bite[]) => b[b.length - 1];
/** Strike in the middle of the real take. */
function hook(s: FishingState, seat: Seat): FishingState {
  const l = s.lines[seat] as Wait;
  const b = main(l.bites);
  const ms = b.at + b.window * 0.4;
  return applyAction(s, { type: "strike", seat, cast: s.casts[seat], t: Math.round(l.at + ms), ms });
}
const finish = (s: FishingState, seat: Seat, outcome: "land" | "snap" | "slip", tired = 0.5): FishingState => {
  const l = s.lines[seat] as Extract<Line, { phase: "fight" }>;
  return applyAction(s, { type: "fight", seat, cast: s.casts[seat], t: l.at + 5000, outcome, tired });
};
const give = (s: FishingState, seat: Seat, list: [SpeciesId, number][]): FishingState => ({ ...s, caught: s.caught.map((c, i) => (i === seat ? list.map(([species, mm], t) => ({ species, mm, t })) : c)) });

describe("the float", () => {
  it("tells the truth: big movement only while a strike would hook, small dips only before it", () => {
    for (let seed = 1; seed < 400; seed++) {
      for (const zone of ["open", "lily", "deep"] as Zone[]) {
        const bites = planBites(seed, { zone, bait: BAIT_IDS[seed % 3], school: seed % 2 === 0, lord: seed % 17 === 0, dawn: false });
        for (let ms = 0; ms < bitesOver(bites) + 1500; ms += 90) {
          const p = floatPose(bites, ms);
          const call = judgeStrike(bites, ms);
          expect(call.kind === "hook").toBe(p.phase === "take");
          expect(call.kind === "early").toBe(p.phase === "lead");
          expect(Number.isFinite(p.y + p.tilt + p.dx)).toBe(true);
          if (p.phase === "lead") expect(Math.abs(p.y)).toBeLessThan(0.3);
        }
      }
    }
  });

  it("bites come in order, never overlap, and leave time to look", () => {
    for (let seed = 1; seed < 800; seed++) {
      const b = planBites(seed, { zone: "open", bait: "paste", school: true, lord: false, dawn: true });
      expect(b[0].at - b[0].lead).toBeGreaterThan(FLY_MS + 200);
      for (let i = 1; i < b.length; i++) expect(b[i].at - b[i].lead).toBeGreaterThan(b[i - 1].at + b[i - 1].window);
      expect(main(b).species).not.toBe("minnow");
    }
  });

  it("schools bite sooner and bigger, shrimp is slower and bigger", () => {
    const avg = (school: boolean, bait: "paste" | "shrimp") => {
      let at = 0;
      let mm = 0;
      let n = 0;
      for (let seed = 1; seed < 3000; seed++) {
        const b = main(planBites(seed, { zone: "open", bait, school, lord: false, dawn: false }));
        at += b.at;
        if (b.species === "catfish") {
          mm += b.mm;
          n++;
        }
      }
      return { at: at / 3000, mm: mm / n };
    };
    expect(avg(true, "paste").at).toBeLessThan(avg(false, "paste").at * 0.75);
    expect(avg(true, "paste").mm).toBeGreaterThan(avg(false, "paste").mm);
    expect(avg(false, "shrimp").at).toBeGreaterThan(avg(false, "paste").at);
    expect(avg(false, "shrimp").mm).toBeGreaterThan(avg(false, "paste").mm);
  });
});

describe("the lake", () => {
  it("every cast lands in the water, further with more power, right is right", () => {
    for (let n = 1; n <= 6; n++)
      for (let seat = 0; seat < n; seat++) {
        const home = seatPos(seat, n);
        expect(Math.hypot(home.x, home.z)).toBeCloseTo(SEAT_R);
        for (const aim of [-AIM_MAX, 0, AIM_MAX]) {
          let last = 0;
          for (let p = 0; p <= 1; p += 0.25) {
            const q = castSpot(seat, n, aim, p);
            expect(Math.hypot(q.x, q.z)).toBeLessThan(LAKE_R);
            expect(dist(q, home)).toBeGreaterThan(last);
            last = dist(q, home);
          }
        }
      }
    expect(castSpot(0, 2, 0.5, 0.5).x).toBeGreaterThan(0);
    expect(fishPoint(0, 2, { x: 0, z: 0 }, 8, 1).x).toBeGreaterThan(0);
  });

  it("is the same on every device and survives JSON", () => {
    let a = startGame(4, 99);
    let b = JSON.parse(JSON.stringify(startGame(4, 99))) as FishingState;
    for (let t = 0; t < 120_000; t += 200)
      for (let seat = 0; seat < 4; seat++) {
        const act = botAct(a, seat, 5 as BotLevel, t);
        expect(botAct(b, seat, 5 as BotLevel, t)).toEqual(act);
        if (!act) continue;
        a = applyAction(a, act);
        b = JSON.parse(JSON.stringify(applyAction(b, act))) as FishingState;
      }
    expect(b).toEqual(a);
    expect(a.seq).toBeGreaterThan(20);
  });

  it("a school runs out, and whoever was still waiting over it is back in plain water", () => {
    let s = startGame(3, 7);
    const o = s.schools[0];
    s = { ...s, schools: s.schools.map((x) => (x.id === o.id ? { ...x, stock: 1 } : x)) };
    const t = o.from + 500;
    expect(schoolUnder(s, o, t)?.id).toBe(o.id);
    s = cast(s, 0, t, o);
    s = cast(s, 1, t + 6000, o);
    expect((s.lines[1] as Wait).school).toBe(o.id);
    const first = main(bitesOf(s, 0));
    // the second line's fish must still be on its way when the first is hooked
    const l1 = s.lines[1] as Wait;
    if (main(l1.bites).at + l1.at - main(l1.bites).lead - 400 <= t + first.at + first.window * 0.4) return;
    s = hook(s, 0);
    expect(s.schools[o.id].stock).toBe(0);
    expect((s.lines[1] as Wait).school).toBeNull();
    expect(main(bitesOf(s, 1)).at + l1.at).toBeGreaterThan(t + first.at);
  });
});

describe("rules", () => {
  it("too early or into nothing costs the cast, not the match", () => {
    let s = cast(startGame(2, 3), 0, 0);
    const b = main(bitesOf(s, 0));
    const early = applyAction(s, { type: "strike", seat: 0, cast: 1, t: b.at, ms: 900 });
    expect(early.lines[0].phase).toBe("idle");
    expect(early.log[0].kind).toBe("blank");
    s = applyAction(s, { type: "strike", seat: 0, cast: 1, t: 99_000, ms: bitesOver(bitesOf(s, 0)) + 500 });
    expect(s.lines[0].phase).toBe("idle");
    expect(s.log).toHaveLength(0);
    expect(cast(s, 0, 100_000).casts[0]).toBe(2);
  });

  it("only the best three count, crucian double, boots nothing", () => {
    const s = give(startGame(2, 1), 0, [
      ["carp", 700],
      ["crucian", 400],
      ["boot", 0],
      ["eel", 500],
      ["minnow", 90],
      ["catfish", 650],
    ]);
    expect(netOf(s.caught[0]).map((c) => c.species)).toEqual(["crucian", "carp", "catfish"]);
    expect(totalOf(s, 0)).toBe(800 + 700 + 650);
  });

  it("ties: the longest single fish, then the count, then shared", () => {
    let s = give(startGame(3, 1), 0, [["carp", 600], ["eel", 400]]);
    s = give(s, 1, [["carp", 500], ["eel", 500]]);
    s = give(s, 2, [["carp", 600], ["eel", 400]]);
    expect(computeRankings(s).map((r) => [r.seat, r.rank])).toEqual([
      [0, 1],
      [2, 1],
      [1, 3],
    ]);
  });

  it("nobody lands a fish the moment it is hooked, or somebody else's cast", () => {
    let s = hook(cast(startGame(2, 3), 0, 0), 0);
    expect(s.lines[0].phase).toBe("fight");
    const l = s.lines[0] as Extract<Line, { phase: "fight" }>;
    expect(applyAction(s, { type: "fight", seat: 0, cast: 1, t: l.at + 100, outcome: "land", tired: 1 })).toBe(s);
    expect(applyAction(s, { type: "fight", seat: 0, cast: 2, t: l.at + 5000, outcome: "land", tired: 1 })).toBe(s);
    s = finish(s, 0, "land");
    expect(s.caught[0]).toHaveLength(1);
    expect(s.log[s.log.length - 1].kind).toBe("land");
  });

  it("the lord: one hook at a time, comes back tired, gone for good after three tries", () => {
    let s = startGame(3, 21);
    for (let i = 1; i <= LORD_TRIES; i++) {
      const t = s.lord.from + 200;
      expect(lordOut(s, t)).toBe(true);
      s = cast(s, 0, t, s.lord);
      s = cast(s, 1, t + 50, { x: s.lord.x + LORD_R * 0.4, z: s.lord.z });
      expect(main(bitesOf(s, 0)).species).toBe("lord");
      s = hook(s, 0);
      expect(s.lord.held).toBe(0);
      expect(lordOut(s, t + 5000)).toBe(false);
      // the other line gives up on it
      expect((s.lines[1] as Wait).lord).toBe(false);
      const wear = s.lord.wear;
      s = finish(s, 0, "snap", 0.8);
      expect(s.lord.held).toBeNull();
      if (i < LORD_TRIES) expect(s.lord.wear).toBeGreaterThan(wear);
      s = applyAction(s, { type: "strike", seat: 1, cast: s.casts[1], t: s.lord.from, ms: 1e6 });
    }
    expect(s.lord.gone).toBe(true);
    let w = startGame(2, 21);
    w = finish(hook(cast(w, 1, w.lord.from + 10, w.lord), 1), 1, "land");
    expect(w.lord.winner).toBe(1);
    expect(fishingStatDetails(w, 1).lords).toBe(1);
  });

  it("🔦 once each: delays a waiting float, then that seat is left alone for a while", () => {
    let s = cast(startGame(3, 5), 1, 0);
    const before = main(bitesOf(s, 1)).at;
    expect(canFlash(s, 0, 2, 2000)).toBe(false);
    s = applyAction(s, { type: "flash", seat: 0, target: 1, t: 2000 });
    expect(s.flashes[0]).toBe(0);
    expect(bitesOf(s, 1)[0].at).toBeGreaterThanOrEqual(2000 + FLASH_DELAY_MS);
    expect(before).toBeGreaterThan(0);
    expect(canFlash(s, 2, 1, 3000)).toBe(false);
    expect(canFlash(s, 0, 1, 3000 + FLASH_REST_MS)).toBe(false);
    expect(startGame(1, 5).flashes).toEqual([0]);
    expect(startGame(3, 5, { flash: false }).flashes).toEqual([0, 0, 0]);
  });

  it("ends at daybreak, but waits for a fish that is already on", () => {
    let s = startGame(2, 9, { minutes: 3 });
    expect(applyAction(s, { type: "end", t: s.length - 1 })).toBe(s);
    s = cast(s, 0, s.length - 30_000);
    const l = s.lines[0] as Wait;
    s = { ...s, lines: [{ phase: "fight", at: s.length - 2000, x: l.x, z: l.z, species: "carp", mm: 700, perfect: false, lord: false, wear: 0 }, s.lines[1]] };
    expect(cast(s, 1, s.length + 5).casts[1]).toBe(0);
    expect(applyAction(s, { type: "end", t: s.length + 100 }).phase).toBe("night");
    const landed = applyAction(s, { type: "fight", seat: 0, cast: 1, t: s.length + 9000, outcome: "land", tired: 1 });
    expect(totalOf(landed, 0)).toBe(700);
    expect(applyAction(landed, { type: "end", t: s.length + 9100 }).phase).toBe("ended");
    expect(applyAction(s, { type: "end", t: s.length + LAST_FISH_MS }).phase).toBe("ended");
  });

  it("ignores junk from the wire", () => {
    const s = startGame(2, 9);
    const junk = [null, {}, { type: "cast" }, { type: "cast", seat: 7, cast: 1, t: 5, x: 0, z: 0, bait: "worm" }, { type: "cast", seat: 0, cast: 1, t: 5, x: NaN, z: 0, bait: "worm" }, { type: "cast", seat: 0, cast: 1, t: 5, x: 0, z: 0, bait: "tnt" }, { type: "flash", seat: 0, target: 9, t: 5 }, { type: "strike", seat: 0, cast: 0, t: 5, ms: 1 }];
    for (const a of junk) expect(applyAction(s, a as unknown as EngineAction)).toBe(s);
    expect(sanitizeOptions({ minutes: 99 as never }).minutes).toBe(4);
    expect(nightClock(s, 0)).toBe("밤 9:00");
    expect(nightClock(s, s.length)).toBe("새벽 5:00");
    expect(nightClock(s, s.length * 0.375)).toBe("새벽 12:00");
  });
});

describe("the fight", () => {
  const carp = { species: "carp" as const, mm: 900, perfect: false, wear: 0, dist: 11 };
  it("winding without a break snaps the line on a big one, never touching it loses the hook or the line", () => {
    let snapped = 0;
    for (let seed = 0; seed < 40; seed++) {
      const f = new Fight(carp, seed);
      while (!f.outcome) f.step({ reel: true, lean: 0 });
      if (f.outcome === "snap") snapped++;
      const g = new Fight(carp, seed);
      while (!g.outcome) g.step({ reel: false, lean: 0 });
      expect(g.outcome).not.toBe("land");
    }
    expect(snapped).toBeGreaterThan(28);
  });

  it("leaning against the run eases the line, leaning with it strains it", () => {
    const peak = (dir: number) => {
      let sum = 0;
      for (let seed = 0; seed < 30; seed++) {
        const f = new Fight(carp, seed);
        for (let i = 0; i < 180 && !f.outcome; i++) f.step({ reel: true, lean: f.mood === "run" ? f.dir * dir : 0 });
        sum += Math.max(f.tension, f.outcome === "snap" ? 1.1 : 0);
      }
      return sum;
    };
    expect(peak(-1)).toBeLessThan(peak(0));
    expect(peak(0)).toBeLessThan(peak(1));
  });
});

describe("my hands", () => {
  it("hold to aim the distance, let go to cast, strike on the take, wind it in", () => {
    let s = startGame(1, 12);
    const me = new Angler();
    const seen: string[] = [];
    const emit = (e: AnglerEvent) => seen.push(e.kind);
    const act = (a: EngineAction) => {
      s = applyAction(s, a);
    };
    let t = 0;
    const run = (ms: number, each?: () => void) => {
      for (let i = 0; i < ms / 16; i++) {
        t += 16;
        each?.();
        me.step(s, 0, t, 0.016, act, emit);
      }
    };
    run(100);
    expect(me.mode).toBe("idle");
    setHands({ main: true });
    run(700);
    expect(me.mode).toBe("charge");
    expect(me.power).toBeGreaterThan(0.4);
    setHands({ main: false });
    run(50);
    expect(s.lines[0].phase).toBe("wait");
    run(1000);
    expect(seen).toEqual(["cast", "splash"]);
    const l = s.lines[0] as Wait;
    run(l.at + main(l.bites).at + 300 - t);
    setHands({ main: true });
    run(40);
    setHands({ main: false });
    expect(s.lines[0].phase).toBe("fight");
    run(60_000, () => {
      const f = me.fight;
      if (f) setHands({ main: f.mood !== "jump" && f.tension < 0.8, left: f.mood === "run" && f.dir === 1, right: f.mood === "run" && f.dir === -1 });
    });
    setHands({ main: false, left: false, right: false });
    expect(s.caught[0]).toHaveLength(1);
    expect(seen).toContain("hooked");
  });
});
