import { describe, expect, it } from "vitest";
import {
  applyAction,
  CAMEL_IDS,
  computeRankings,
  currentActor,
  FINAL_PAYOUTS,
  getValidMoves,
  isLegal,
  isStateSyncStale,
  LEG_TICKETS,
  legPayout,
  locate,
  moveCamelInPlace,
  raceOrder,
  SPACES,
  START_COIN_TABLE,
  startGame,
  stepsFor,
  tileMap,
  tileSpaces,
  TRACK,
  type CamelId,
  type DerbyState,
  type ActionBody,
  type EngineAction,
} from "./engine";
import { chooseBotAction, scoreMoves } from "./bot";
import { legOdds, raceOdds } from "./odds";
import { playOut } from "./selfPlay";

/** A fresh state with a hand-built track (stacks bottom → top). */
function withTrack(track: Record<number, CamelId[]>, n = 3, seed = 7): DerbyState {
  const s = startGame(n, seed);
  const spaces: CamelId[][] = Array.from({ length: SPACES }, () => []);
  for (const [sp, st] of Object.entries(track)) spaces[Number(sp)] = [...st];
  return { ...s, spaces, current: 0 };
}

const act = (s: DerbyState, a: ActionBody): DerbyState => applyAction(s, { ...a, seat: s.current, step: s.step } as EngineAction);

describe("setup", () => {
  it("puts all five camels on spaces 1-3, gives everyone 3 coins and starts on a clear day", () => {
    const s = startGame(4, 123);
    const placed = s.spaces.flatMap((st, sp) => st.map((c) => ({ c, sp })));
    expect(placed.map((p) => p.c).sort()).toEqual([...CAMEL_IDS].sort());
    for (const p of placed) {
      expect(p.sp).toBeGreaterThanOrEqual(1);
      expect(p.sp).toBeLessThanOrEqual(3);
    }
    // turn order from the first player: 3 · 4 · 4 · 5 coins
    expect(s.players.map((_, i) => s.players[(s.current + i) % 4].coins)).toEqual([...START_COIN_TABLE[4]]);
    expect(START_COIN_TABLE[2]).toEqual([3, 7]);
    for (let n = 2; n <= 8; n++) expect(START_COIN_TABLE[n]).toHaveLength(n);
    expect(s.weather).toBe("clear");
    expect(s.jar).toHaveLength(5);
    expect(s.tickets.red).toEqual([...LEG_TICKETS]);
    expect(s.current).toBeGreaterThanOrEqual(0);
    expect(s.current).toBeLessThan(4);
  });

  it("is deterministic per seed", () => {
    expect(startGame(5, 99)).toEqual(startGame(5, 99));
    expect(playOut([5, 5, 5], 42).state).toEqual(playOut([5, 5, 5], 42).state);
  });

  it("clamps the player count to 2-8", () => {
    expect(startGame(1, 1).playerCount).toBe(2);
    expect(startGame(12, 1).playerCount).toBe(8);
  });
});

describe("movement", () => {
  it("carries every camel on the mover's back and lands on top", () => {
    const spaces = withTrack({ 2: ["red", "yellow", "green"], 4: ["blue"], 1: ["purple"] }).spaces;
    const m = moveCamelInPlace(spaces, "yellow", 2, new Map(), 1);
    expect(m.group).toEqual(["yellow", "green"]);
    expect(spaces[2]).toEqual(["red"]);
    expect(spaces[4]).toEqual(["blue", "yellow", "green"]);
    expect(raceOrder(spaces)).toEqual(["green", "yellow", "blue", "red", "purple"]);
  });

  it("🌴 oasis: one more space, on top; 🏜️ mirage: one back, underneath; owners earn a coin", () => {
    let s = withTrack({ 1: ["red"], 3: ["blue"], 5: ["green"], 6: ["yellow"], 8: ["purple"] });
    s.players[1].tile = { space: 2, side: "oasis" };
    s.players[2].tile = { space: 7, side: "mirage" };
    const sp = s.spaces.map((x) => [...x]);
    moveCamelInPlace(sp, "red", 1, tileMap(s.players), 1);
    expect(sp[3]).toEqual(["blue", "red"]);
    moveCamelInPlace(sp, "green", 2, tileMap(s.players), 1);
    expect(sp[6]).toEqual(["green", "yellow"]);
    // through the reducer: the tile owner is paid
    s = { ...s, jar: ["purple"], spaces: withTrack({ 1: ["red"], 3: ["blue"], 5: ["green"], 6: ["yellow"], 8: ["purple"] }).spaces };
    s.players[1].tile = { space: 9, side: "oasis" };
    s.players[2].tile = { space: 11, side: "mirage" };
    const before = s.players.map((p) => p.coins);
    const after = act(s, { type: "roll" });
    const mv = after.lastMove!;
    expect(mv.camel).toBe("purple");
    if (mv.face === 1) {
      expect(mv.to).toBe(10);
      expect(after.players[1].coins).toBe(before[1] + 1);
    } else if (mv.face === 3) {
      expect(mv.to).toBe(10);
      expect(after.players[2].coins).toBe(before[2] + 1);
    } else expect(mv.to).toBe(10);
  });

  it("🌫️ thick mirage doubles tile effects and never goes behind space 1", () => {
    const s = withTrack({ 1: ["red"] });
    s.players[1].tile = { space: 2, side: "mirage" };
    const sp = s.spaces.map((x) => [...x]);
    const m = moveCamelInPlace(sp, "red", 1, tileMap(s.players), 2);
    expect(m.to).toBe(1);
    const sp2 = withTrack({ 1: ["red"] }).spaces;
    const m2 = moveCamelInPlace(sp2, "red", 1, new Map([[2, { owner: 0, side: "oasis" as const }]]), 2);
    expect(m2.to).toBe(4);
  });

  it("weather: 💨 3 runs 4, 🔥 the leader runs one less, 🐢 the last camel runs one more", () => {
    const sp = withTrack({ 1: ["red"], 2: ["blue"], 5: ["green", "yellow"] }).spaces;
    expect(stepsFor(sp, "red", 3, "tailwind").steps).toBe(4);
    expect(stepsFor(sp, "red", 2, "tailwind").steps).toBe(2);
    expect(stepsFor(sp, "yellow", 3, "heatwave").steps).toBe(2);
    expect(stepsFor(sp, "yellow", 1, "heatwave").steps).toBe(1);
    expect(stepsFor(sp, "green", 3, "heatwave").steps).toBe(3);
    expect(stepsFor(sp, "red", 2, "underdog").steps).toBe(3);
    expect(stepsFor(sp, "blue", 2, "underdog").steps).toBe(2);
  });
});

describe("turns and legality", () => {
  it("only the current seat may act, with the current step", () => {
    const s = startGame(3, 5);
    const other = (s.current + 1) % 3;
    expect(isLegal(s, { type: "roll", seat: other, step: s.step })).toBe(false);
    expect(isLegal(s, { type: "roll", seat: s.current, step: s.step - 1 })).toBe(false);
    expect(isLegal(s, { type: "roll", seat: s.current, step: s.step })).toBe(true);
    const next = act(s, { type: "roll" });
    expect(next.current).toBe((s.current + 1) % 3);
    expect(next.players[s.current].coins).toBe(s.players[s.current].coins + 1);
    expect(applyAction(next, { type: "roll", seat: s.current, step: s.step })).toBe(next);
  });

  it("tiles: not on space 1, not under a camel, not next to another player's tile", () => {
    const s = withTrack({ 1: ["red"], 3: ["blue", "green", "yellow", "purple"] });
    s.players[1].tile = { space: 8, side: "oasis" };
    const ok = tileSpaces(s, 0);
    expect(ok).not.toContain(1);
    expect(ok).not.toContain(3);
    expect(ok).not.toContain(7);
    expect(ok).not.toContain(8);
    expect(ok).not.toContain(9);
    expect(ok).toContain(2);
    expect(ok).toContain(16);
    // moving my own tile: my old spot does not block me
    s.players[0].tile = { space: 12, side: "mirage" };
    expect(tileSpaces(s, 0)).toContain(13);
    expect(isLegal(s, { type: "tile", seat: 0, step: s.step, space: 12, side: "mirage" })).toBe(false);
    expect(isLegal(s, { type: "tile", seat: 0, step: s.step, space: 12, side: "oasis" })).toBe(true);
  });

  it("leg tickets go 5 → 3 → 2 → 2, then the camel is sold out", () => {
    let s = startGame(4, 3);
    for (let i = 0; i < 4; i++) s = act(s, { type: "legBet", camel: "red" });
    expect(s.players.map((p) => p.legBets[0]?.value).sort()).toEqual([...LEG_TICKETS].sort());
    expect(s.tickets.red).toEqual([]);
    expect(isLegal(s, { type: "legBet", seat: s.current, step: s.step, camel: "red" })).toBe(false);
  });

  it("each final-bet colour can be used once in the whole game", () => {
    let s = startGame(2, 3);
    const me = s.current;
    s = act(s, { type: "finalBet", camel: "blue", pile: "win" });
    s = act(s, { type: "roll" });
    expect(s.current).toBe(me);
    expect(isLegal(s, { type: "finalBet", seat: me, step: s.step, camel: "blue", pile: "lose" })).toBe(false);
    expect(isLegal(s, { type: "finalBet", seat: me, step: s.step, camel: "red", pile: "lose" })).toBe(true);
    // the log never says which colour
    expect(s.log.find((e) => e.kind === "finalBet")?.camel).toBeUndefined();
  });

  it("a timeout rolls for the silent seat", () => {
    const s = startGame(3, 11);
    const t = applyAction(s, { type: "timeout", seat: s.current, step: s.step });
    expect(t.rolled).toHaveLength(1);
    expect(t.log.some((e) => e.kind === "timeout")).toBe(true);
  });
});

describe("scoring", () => {
  it("leg payout: ticket value for 1st (+2 on 🎉), +1 for 2nd, −1 otherwise", () => {
    const order: CamelId[] = ["red", "blue", "green", "yellow", "purple"];
    expect(legPayout(order, { camel: "red", value: 5 }, "clear")).toBe(5);
    expect(legPayout(order, { camel: "red", value: 3 }, "festival")).toBe(5);
    expect(legPayout(order, { camel: "blue", value: 5 }, "clear")).toBe(1);
    expect(legPayout(order, { camel: "green", value: 5 }, "clear")).toBe(-1);
  });

  it("the last die of a leg pays tickets, clears tiles and tickets, and turns the next weather card", () => {
    let s = withTrack({ 10: ["red"], 1: ["blue", "green", "yellow", "purple"] }, 3);
    s = { ...s, jar: ["purple"] };
    s.players[0].coins = 0;
    s.players[0].legBets = [{ camel: "red", value: 5 }];
    s.players[1].legBets = [{ camel: "green", value: 5 }];
    s.players[2].tile = { space: 14, side: "oasis" };
    const deckTop = s.weatherDeck[0];
    const before1 = s.players[1].coins;
    const after = act(s, { type: "roll" });
    // purple carries nothing and can't reach 10, so red is 1st and purple 2nd
    expect(after.lastLeg?.order[0]).toBe("red");
    expect(after.players[0].coins).toBe(1 + 5); // roll coin + ticket
    expect(after.players[1].coins).toBe(before1 - 1);
    expect(after.leg).toBe(2);
    expect(after.weather).toBe(deckTop);
    expect(after.jar).toHaveLength(5);
    expect(after.tickets.red).toEqual([...LEG_TICKETS]);
    expect(after.players.every((p) => p.legBets.length === 0 && p.tile === null)).toBe(true);
  });

  it("coins never go below zero", () => {
    let s = withTrack({ 10: ["red"], 1: ["blue", "green", "yellow", "purple"] }, 2);
    s = { ...s, jar: ["purple"], current: 0 };
    s.players[1].coins = 0;
    s.players[1].legBets = [{ camel: "green", value: 5 }, { camel: "yellow", value: 3 }];
    const after = act(s, { type: "roll" });
    expect(after.players[1].coins).toBe(0);
  });

  it("crossing the line ends the race at once and pays final bets in pile order", () => {
    let s = withTrack({ [TRACK]: ["red"], 1: ["blue", "green", "yellow", "purple"] }, 3);
    s = { ...s, jar: ["red", "blue"] };
    s.players.forEach((p) => (p.coins = 10));
    s.winPile = [
      { seat: 1, camel: "blue" },
      { seat: 2, camel: "red" },
      { seat: 0, camel: "red" },
    ];
    s.losePile = [{ seat: 1, camel: "purple" }];
    // force the red die: only red in the jar
    s = { ...s, jar: ["red"] };
    const end = act(s, { type: "roll" });
    expect(end.phase).toBe("gameOver");
    expect(end.final?.order[0]).toBe("red");
    expect(locate(end.spaces, "red").space).toBeGreaterThan(TRACK);
    const delta = (seat: number, pile: "win" | "lose") => end.final!.lines.filter((l) => l.seat === seat && l.pile === pile).map((l) => l.delta);
    expect(delta(1, "win")).toEqual([-1]);
    expect(delta(2, "win")).toEqual([FINAL_PAYOUTS[0]]);
    expect(delta(0, "win")).toEqual([FINAL_PAYOUTS[1]]);
    // the last camel is the bottom of the space-1 stack
    expect(end.final?.order[4]).toBe("blue");
    expect(delta(1, "lose")).toEqual([-1]);
    expect(getValidMoves(end, 0)).toEqual([]);
    expect(currentActor(end)).toBeNull();
  });

  it("ranks by coins, ties share a rank", () => {
    const s = startGame(3, 1);
    s.players[0].coins = 10;
    s.players[1].coins = 12;
    s.players[2].coins = 10;
    expect(computeRankings(s).map((r) => [r.seat, r.rank])).toEqual([
      [1, 1],
      [0, 2],
      [2, 2],
    ]);
  });
});

describe("odds", () => {
  it("leg odds are proper distributions", () => {
    const s = startGame(4, 77);
    const o = legOdds(s);
    const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
    expect(sum(o.first)).toBeCloseTo(1, 9);
    expect(sum(o.second)).toBeCloseTo(1, 9);
    expect(sum(o.last)).toBeCloseTo(1, 9);
    const r = raceOdds(s, 200);
    expect(sum(r.win)).toBeCloseTo(1, 9);
    expect(sum(r.lose)).toBeCloseTo(1, 9);
  });

  it("a camel far ahead with no dice left behind it is a sure leg winner", () => {
    const s = { ...withTrack({ 12: ["red"], 1: ["blue", "green", "yellow", "purple"] }), jar: ["blue" as CamelId] };
    const o = legOdds(s);
    expect(o.first[0]).toBeCloseTo(1, 9);
  });
});

describe("bots", () => {
  it("only the current seat has moves, and every listed move is legal", () => {
    const s = startGame(4, 21);
    for (let seat = 0; seat < 4; seat++) {
      const moves = getValidMoves(s, seat);
      if (seat !== s.current) expect(moves).toEqual([]);
      else {
        expect(moves.length).toBeGreaterThan(10);
        for (const m of moves) expect(isLegal(s, m)).toBe(true);
      }
    }
  });

  it("always returns a legal move for the current seat (all levels)", () => {
    const s = startGame(5, 8);
    for (let lv = 1; lv <= 10; lv++) {
      const m = chooseBotAction(s, s.current, lv);
      expect(m).not.toBeNull();
      expect(isLegal(s, m!)).toBe(true);
      expect(chooseBotAction(s, (s.current + 1) % 5, lv)).toBeNull();
    }
  });

  it("all-bot games finish for every table size", () => {
    for (let n = 2; n <= 8; n++) {
      const { state, steps } = playOut(Array.from({ length: n }, (_, i) => 1 + ((i * 3) % 10)), 300 + n);
      expect(state.phase).toBe("gameOver");
      expect(steps).toBeLessThan(400);
      expect(state.final).not.toBeNull();
    }
  });

  it("Lv.1 and Lv.10 choose differently from the same spot", () => {
    // a camel alone far ahead: Lv.10 backs it (its 5-ticket or a 🏆 card), Lv.1's forced "mistake" takes the first listed move
    const s = { ...withTrack({ 12: ["red"], 1: ["blue", "green", "yellow", "purple"] }), jar: ["blue" as CamelId] };
    const zero = () => 0;
    const best = chooseBotAction(s, 0, 10, zero)!;
    expect(best.type === "legBet" || (best.type === "finalBet" && best.pile === "win")).toBe(true);
    expect((best as { camel: CamelId }).camel).toBe("red");
    const novice = chooseBotAction(s, 0, 1, zero)!;
    expect(novice).not.toEqual(best);
    const scores = scoreMoves(s, 0, 10);
    expect(scores.length).toBeGreaterThan(0);
  });

  it("Lv.10 beats Lv.1 most of the time", () => {
    let wins = 0;
    for (let g = 0; g < 8; g++) {
      const { state } = playOut([10, 1, 10, 1], 900 + g);
      if (computeRankings(state)[0].seat % 2 === 0) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(6);
  });
});

describe("sync", () => {
  it("rejects a snapshot older than what this client already applied", () => {
    const a = startGame(3, 2);
    const b = act(a, { type: "roll" });
    expect(isStateSyncStale(b, a)).toBe(true);
    expect(isStateSyncStale(a, b)).toBe(false);
    expect(isStateSyncStale(null, a)).toBe(false);
  });
});
