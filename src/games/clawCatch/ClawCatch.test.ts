import { describe, expect, it } from "vitest";
import { seededRng } from "@/lib/rng";
import { chooseBotAction, chooseGuess } from "./bot";
import { CHUTE_X, CHUTE_Z, HALF_D, HALF_W, KIND, NP } from "./data";
import { applyAction, coinsLeft, computeRankings, currentActor, neckOf, PILE_SIZE, sanitizeOptions, startGame, totalOf, WISH_BONUS, type ClawState, type EngineAction } from "./engine";
import { clampDrop, PileSim, type DropInput } from "./sim";
import { clawStatDetails } from "./stats";

const over = (s: ClawState, id: number, strong = false): DropInput => {
  const n = neckOf(s.pile.find((d) => d.id === id)!);
  return clampDrop({ x: n.x * 1000, z: n.z * 1000, sx: 0, sz: 0, vx: 0, vz: 0, strong });
};
const drop = (s: ClawState, d: DropInput): ClawState => applyAction(s, { type: "drop", seat: s.activeSeat, turn: s.turn, drop: d });
const finish = (s: ClawState, squeezeAt: number | null = null): ClawState => applyAction(s, { type: "finish", seat: s.activeSeat, turn: s.turn, squeezeAt });
/** A clean 꽉 잡기: near the middle of the swing. */
function cleanSqueeze(s: ClawState): number | null {
  const sim = new PileSim(s.pile, s.run!.drop);
  while (!sim.done && sim.tick < 1500) {
    sim.step();
    if (sim.canSqueeze && sim.grip < 0.6 && Math.abs(sim.swing) < 0.2) return sim.tick + 1;
  }
  return null;
}
/** First plush (from any seed) a strong, well-aimed drop brings home. */
function winningDrop(players = 2): { s: ClawState; next: ClawState } {
  for (let seed = 1; seed < 20; seed++) {
    const s = startGame(players, seed);
    for (const d of s.pile) {
      const run = drop(s, over(s, d.id, true));
      const next = finish(run, cleanSqueeze(run));
      if (next.last!.caught.length === 1) return { s, next };
    }
  }
  throw new Error("nothing catchable");
}

describe("the pile", () => {
  it("fills the box: everything inside, nothing over the chute, finite numbers", () => {
    for (let seed = 1; seed <= 6; seed++) {
      const s = startGame(3, seed);
      expect(s.pile).toHaveLength(PILE_SIZE);
      for (const d of s.pile)
        for (let k = 0; k < NP; k++) {
          const [x, y, z] = [d.p[k * 3], d.p[k * 3 + 1], d.p[k * 3 + 2]];
          expect(Number.isFinite(x + y + z)).toBe(true);
          expect(Math.abs(x)).toBeLessThan(HALF_W);
          expect(Math.abs(z)).toBeLessThan(HALF_D);
          expect(y).toBeGreaterThan(0);
          if (k < 2) expect(x < CHUTE_X && z > CHUTE_Z).toBe(false);
        }
    }
  });

  it("is identical on every device: same seed and same presses give the same bits, live or ahead of time", () => {
    const s = startGame(2, 42);
    expect(startGame(2, 42)).toEqual(s);
    const run = drop(s, over(s, s.pile[4].id));
    const at = cleanSqueeze(run);
    const live = new PileSim(run.pile, run.run!.drop);
    while (!live.done) {
      if (at !== null && live.tick + 1 === at) live.squeezeAt = at; // pressed while it was playing
      live.step();
    }
    const ahead = new PileSim(run.pile, run.run!.drop);
    ahead.squeezeAt = at;
    expect(ahead.finish().result()).toEqual(live.result());
    expect(JSON.parse(JSON.stringify(finish(run, at)))).toEqual(finish(run, at));
  });

  it("never leaves a plush hanging in the air or through a wall after many attempts", () => {
    const rng = seededRng(5);
    let s = startGame(1, 77, { coins: 5 });
    while (s.phase !== "ended") {
      s = applyAction(s, chooseBotAction(s, 0, 4, rng)!);
      for (const d of s.pile) {
        const low = Math.min(d.p[1], d.p[4], d.p[7], d.p[10]);
        const touching = s.pile.some((o) => o.id !== d.id && Math.abs(o.p[0] - d.p[0]) < 3 && Math.abs(o.p[2] - d.p[2]) < 3 && o.p[1] < d.p[1] + 0.4);
        expect(low < 1.1 || touching).toBe(true);
        expect(Math.abs(d.p[0])).toBeLessThan(HALF_W);
        expect(Math.abs(d.p[2])).toBeLessThan(HALF_D);
      }
    }
  });

  it("a strong coin holds on longer than a plain one", () => {
    const s = startGame(2, 9);
    let plain = 0;
    let strong = 0;
    for (const d of s.pile) {
      const lasted = (str: boolean) => new PileSim(s.pile, over(s, d.id, str)).finish().events.find((e) => e.kind === "slip" || e.kind === "release")?.tick ?? 0;
      plain += lasted(false);
      strong += lasted(true);
    }
    expect(strong).toBeGreaterThan(plain * 1.05);
  });

  it("squeezing in the middle of the swing helps, at the edge it hurts", () => {
    const s = startGame(2, 9);
    const run = drop(s, over(s, s.pile[2].id));
    const grades = new Set<string>();
    for (let at = 60; at < 260; at += 3) {
      const sim = new PileSim(run.pile, run.run!.drop);
      while (sim.tick < at && !sim.done) sim.step();
      if (!sim.canSqueeze) continue;
      const before = sim.grip;
      sim.squeezeAt = sim.tick + 1;
      sim.step();
      if (!sim.squeezed) continue;
      grades.add(sim.squeezed);
      if (sim.squeezed === "miss") expect(sim.grip).toBeLessThan(before);
      else expect(sim.grip).toBeGreaterThan(before);
    }
    expect(grades.has("perfect")).toBe(true);
    expect(grades.has("miss")).toBe(true);
  });
});

describe("rules", () => {
  it("a caught plush pays its stars (+2 for the wish) and leaves the box", () => {
    const { s, next } = winningDrop();
    const c = next.last!.caught[0];
    expect(c.stars).toBe(KIND[c.kind].stars + (s.wishes[s.activeSeat] === c.kind ? WISH_BONUS : 0));
    expect(next.stars[s.activeSeat]).toBe(c.stars);
    expect(next.pile.some((d) => d.id === c.id)).toBe(false);
    expect(next.strongLeft[s.activeSeat]).toBe(0);
    expect(next.activeSeat).not.toBe(s.activeSeat);
  });

  it("right guesses earn a ticket, three tickets are a star, and guessing closes with the drop", () => {
    const s = startGame(3, 3);
    const [a, b, c] = s.order;
    let g = applyAction(s, { type: "guess", seat: b, turn: 0, guess: "miss" });
    g = applyAction(g, { type: "guess", seat: c, turn: 0, guess: "catch" });
    expect(applyAction(g, { type: "guess", seat: a, turn: 0, guess: "miss" })).toBe(g); // not on your own coin
    const run = drop(g, clampDrop({ x: 4100, z: -3100, sx: 0, sz: 0, vx: 0, vz: 0, strong: false }));
    expect(applyAction(run, { type: "guess", seat: b, turn: 0, guess: "catch" })).toBe(run);
    const next = finish(run);
    const got = next.last!.caught.length > 0;
    expect(next.tickets[b]).toBe(got ? 0 : 1);
    expect(next.tickets[c]).toBe(got ? 1 : 0);
    expect(totalOf({ stars: [4], tickets: [7] }, 0)).toBe(6);
  });

  it("ignores stale, repeated and out-of-turn actions, and an unowned strong coin", () => {
    const s = startGame(2, 8);
    const other = 1 - s.activeSeat;
    expect(applyAction(s, { type: "drop", seat: other, turn: 0, drop: over(s, 3) })).toBe(s);
    expect(applyAction(s, { type: "drop", seat: s.activeSeat, turn: 5, drop: over(s, 3) })).toBe(s);
    expect(finish(s)).toBe(s);
    const run = drop({ ...s, strongLeft: [0, 0] }, over(s, 3, true));
    expect(run.run!.drop.strong).toBe(false);
    expect(applyAction(run, { type: "drop", seat: s.activeSeat, turn: 0, drop: over(s, 3) })).toBe(run);
    const next = finish(run);
    expect(finish({ ...next, activeSeat: s.activeSeat })).toMatchObject({ turn: 1, phase: "aim" });
    // garbage from a broken client can't leave the box
    const wild = clampDrop({ x: 1e9, z: NaN, sx: 1e9, sz: -1e9, vx: Infinity, vz: 0, strong: "yes" as unknown as boolean });
    expect(wild).toMatchObject({ z: 0, vx: 0, strong: false });
    expect(Math.abs(wild.x)).toBeLessThan(HALF_W * 1000);
  });

  it("each round starts with whoever is behind, refills the box, and the golden pig comes before the last coin", () => {
    const rng = seededRng(4);
    let s = startGame(4, 21, { coins: 3 });
    let round = 0;
    while (s.phase !== "ended") {
      s = applyAction(s, chooseBotAction(s, s.activeSeat, 6, rng)!);
      if (s.phase === "ended" || s.round === round) continue;
      round = s.round;
      const totals = s.order.map((q) => totalOf(s, q));
      expect([...totals].sort((a, b) => a - b)).toEqual(totals);
      expect(s.pile.length).toBeGreaterThanOrEqual(PILE_SIZE - 1);
      expect(s.pile.some((d) => d.kind === "goldpig")).toBe(round === 2);
      expect(new Set(s.pile.map((d) => d.id)).size).toBe(s.pile.length);
    }
    expect(round).toBe(2);
    expect(s.turn).toBe(12);
    expect(currentActor(s)).toBeNull();
  });

  it("a vanished player's coin is passed, and a half-played run still counts", () => {
    const s = startGame(2, 6);
    const passed = applyAction(s, { type: "timeout", seat: s.activeSeat, turn: 0 });
    expect(passed.turn).toBe(1);
    expect(passed.lastPass).toEqual({ seat: s.activeSeat, turn: 0 });
    expect(passed.pile).toBe(s.pile);
    const run = drop(s, over(s, 5));
    expect(applyAction(run, { type: "timeout", seat: s.activeSeat, turn: 0 }).last).toEqual(finish(run).last);
    // passing the last coin of a round still refills the box and says so
    const two = applyAction(finish(drop(s, over(s, 5))), { type: "timeout", seat: s.order[1], turn: 1 });
    expect(two.round).toBe(1);
    if (two.last!.turn === 1) expect(two.last!.passed).toBe(true);
  });

  it("alone: twice the coins, two strong ones, and the coin counter runs down", () => {
    let s = startGame(1, 12, { coins: 3 });
    expect(s.rounds).toBe(6);
    expect(s.strongLeft).toEqual([2]);
    expect(coinsLeft(s, 0)).toBe(6);
    s = drop(s, over(s, 2));
    expect(coinsLeft(s, 0)).toBe(5);
    s = finish(s);
    expect(coinsLeft(s, 0)).toBe(5);
    expect(sanitizeOptions({ coins: 99 as never }).coins).toBe(4);
  });
});

describe("bots", () => {
  it.each([1, 2, 5, 6])("%i bots play a whole match and the ranking adds up", (n) => {
    const rng = seededRng(n);
    let s = startGame(n, 100 + n, { coins: 3 });
    for (let guard = 0; s.phase !== "ended" && guard < 100; guard++) {
      if (s.phase === "aim") for (let g = 0; g < n; g++) if (g !== s.activeSeat) s = applyAction(s, { type: "guess", seat: g, turn: s.turn, guess: chooseGuess(s, 5, rng) });
      const a: EngineAction | null = chooseBotAction(s, s.activeSeat, 1 + (guard % 9), rng);
      const next = applyAction(s, a!);
      expect(next).not.toBe(s);
      s = next;
    }
    expect(s.phase).toBe("ended");
    const r = computeRankings(s);
    expect(r).toHaveLength(n);
    expect(r[0].rank).toBe(1);
    const d = clawStatDetails(s, r[0].seat);
    expect(d.tries).toBe(n === 1 ? 6 : 3);
    expect(d.plushes).toBe(s.caught[r[0].seat].length);
  });
});
