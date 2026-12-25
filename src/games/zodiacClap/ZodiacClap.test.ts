import { describe, expect, it } from "vitest";
import {
  applyAction,
  clapView,
  computeRankings,
  COPIES,
  DEAL,
  hiddenLeft,
  legalSources,
  LUCKY_POINTS,
  pointsOf,
  startGame,
  winnerSeats,
  type EngineAction,
  type GameState,
  type Source,
} from "./engine";
import { chooseBotAction, knowledgeOf, remembers } from "./bot";
import { clapSecure } from "./secure";
import { zodiacClapStats } from "./stats";
import { playOut } from "./selfPlay";
import { clapSoundCues } from "./zodiacClapSound";
import { seededRng } from "@/lib/rng";

/** A hand-made table: seat 0 to move, lucky 12, target 3. */
function table(hands: number[][], yard: (number | null)[], over: Partial<GameState> = {}): GameState {
  const s = startGame(Math.max(3, hands.length), 1);
  return {
    ...s,
    hands: hands.map((h) => [...h].sort((a, b) => a - b)),
    yard,
    turn: 0,
    lucky: 12,
    trios: hands.map(() => []),
    idleStreak: hands.map(() => 0),
    ...over,
  };
}

const reveal = (s: GameState, src: Source, seat = s.turn): GameState => {
  const next = applyAction(s, { type: "REVEAL", seat, stage: s.stage, src });
  if (next === s) throw new Error(`rejected ${JSON.stringify(src)}`);
  return next;
};
const tick = (s: GameState) => applyAction(s, { type: "TIMEOUT", stage: s.stage });

describe("setup", () => {
  it("deals 36 cards — three of each animal — by the deal table, hands sorted", () => {
    for (const n of [3, 4, 5, 6]) {
      const s = startGame(n, 40 + n);
      const all = [...s.hands.flat(), ...(s.yard as number[])];
      expect(all.length).toBe(36);
      for (let v = 1; v <= 12; v++) expect(all.filter((x) => x === v).length).toBe(COPIES);
      for (const h of s.hands) {
        expect(h.length).toBe(DEAL[n].hand);
        expect(h).toEqual([...h].sort((a, b) => a - b));
      }
      expect(s.yard.length).toBe(DEAL[n].yard);
      expect(s.lucky).toBeGreaterThanOrEqual(1);
      expect(s.lucky).toBeLessThanOrEqual(12);
      expect(s.turn).toBeLessThan(n);
      expect(s.phase).toBe("pick");
    }
  });

  it("is deterministic per seed and clamps bad options", () => {
    expect(startGame(4, 123)).toEqual(startGame(4, 123));
    expect(startGame(4, 123).hands).not.toEqual(startGame(4, 124).hands);
    const s = startGame(9, 1, { turnSeconds: 99 as never, target: 7 as never, memo: "x" as never });
    expect(s.seatCount).toBe(6);
    expect(s.options).toEqual({ turnSeconds: 20, target: 3, memo: false });
    expect(startGame(1, 1).seatCount).toBe(3);
  });
});

describe("which card a source flips", () => {
  it("peels the smallest, then the next smallest; the largest from the other end", () => {
    let s = table([[1, 1, 5, 9], [2, 3, 4], [6, 7, 8]], [10, 11]);
    s = reveal(s, { kind: "low", seat: 0 });
    expect(s.reveals.map((r) => r.value)).toEqual([1]);
    s = reveal(s, { kind: "low", seat: 0 });
    expect(s.reveals.map((r) => [r.value, r.pos])).toEqual([
      [1, 0],
      [1, 1],
    ]);
    expect(hiddenLeft(s, 0)).toBe(2);
    // high end of someone else
    const t = reveal(table([[1, 2], [3, 4, 4], [5]], [6]), { kind: "high", seat: 1 });
    expect(t.reveals[0]).toMatchObject({ value: 4, pos: 2 });
    const t2 = reveal(t, { kind: "high", seat: 1 });
    expect(t2.reveals[1]).toMatchObject({ value: 4, pos: 1 });
  });

  it("low and high meet on the last card; an all-shown hand can't be picked", () => {
    let s = table([[1], [3, 3, 3], [5]], [6]);
    s = reveal(s, { kind: "low", seat: 1 });
    s = reveal(s, { kind: "high", seat: 1 });
    expect(hiddenLeft(s, 1)).toBe(1);
    expect(legalSources(s).some((x) => x.kind === "low" && x.seat === 1)).toBe(true);
    // the middle 3 is both the smallest and the largest — it completes the trio
    s = reveal(s, { kind: "high", seat: 1 });
    expect(s.show?.kind).toBe("trio");
    expect(hiddenLeft(s, 1)).toBe(0);
  });

  it("rejects a shown yard card, an empty hand, the wrong seat and a stale stage", () => {
    let s = table([[1, 2], [], [3, 4]], [5, 6, null]);
    expect(applyAction(s, { type: "REVEAL", seat: 0, stage: 0, src: { kind: "low", seat: 1 } })).toBe(s);
    expect(applyAction(s, { type: "REVEAL", seat: 0, stage: 0, src: { kind: "yard", index: 2 } })).toBe(s);
    expect(applyAction(s, { type: "REVEAL", seat: 1, stage: 0, src: { kind: "yard", index: 0 } })).toBe(s);
    expect(applyAction(s, { type: "REVEAL", seat: 0, stage: 5, src: { kind: "yard", index: 0 } })).toBe(s);
    expect(applyAction(s, { type: "REVEAL", seat: 0, stage: 0, src: { kind: "yard", index: 9 } })).toBe(s);
    s = reveal(s, { kind: "yard", index: 0 });
    expect(applyAction(s, { type: "REVEAL", seat: 0, stage: s.stage, src: { kind: "yard", index: 0 } })).toBe(s);
  });
});

describe("turn flow", () => {
  it("a mismatch shows the cards, then puts everything back and passes the turn", () => {
    let s = table([[2, 2, 7], [2, 9], [4, 5]], [8, 3]);
    const handsBefore = s.hands.map((h) => [...h]);
    s = reveal(s, { kind: "low", seat: 0 });
    s = reveal(s, { kind: "yard", index: 0 });
    expect(s.phase).toBe("show");
    expect(s.show).toEqual({ kind: "fail", timeout: false });
    expect(applyAction(s, { type: "REVEAL", seat: 0, stage: s.stage, src: { kind: "yard", index: 1 } })).toBe(s);
    s = tick(s);
    expect(s.phase).toBe("pick");
    expect(s.reveals).toEqual([]);
    expect(s.hands).toEqual(handsBefore);
    expect(s.yard).toEqual([8, 3]);
    expect(s.turn).toBe(1);
    expect(s.turns).toBe(2);
    expect(s.last).toMatchObject({ actor: 0, result: "fail", count: 2, values: [2, 8] });
    expect(s.tally[0].fails).toBe(1);
    expect(s.history.length).toBe(2);
  });

  it("three of a kind is a trio: the animal leaves the table and scores a point", () => {
    let s = table([[2, 2, 7], [2, 9], [4, 5]], [8, 3]);
    s = reveal(s, { kind: "low", seat: 0 });
    s = reveal(s, { kind: "low", seat: 0 });
    expect(s.phase).toBe("pick");
    s = reveal(s, { kind: "low", seat: 1 });
    expect(s.show?.kind).toBe("trio");
    s = tick(s);
    expect(s.trios[0]).toEqual([2]);
    expect(s.hands).toEqual([[7], [9], [4, 5]]);
    expect(pointsOf(s, 0)).toBe(1);
    expect(s.last).toMatchObject({ result: "trio", value: 2, lucky: false });
    expect(s.turn).toBe(1);
    expect(s.phase).toBe("pick");
  });

  it("the 올해의 띠 trio is worth two points, and reaching the target wins at once", () => {
    let s = table([[12, 12], [12, 4], [5, 6]], [7], { trios: [[3], [], []] });
    s = reveal(s, { kind: "high", seat: 0 });
    s = reveal(s, { kind: "high", seat: 0 });
    s = reveal(s, { kind: "high", seat: 1 });
    s = tick(s);
    expect(pointsOf(s, 0)).toBe(1 + LUCKY_POINTS);
    expect(s.phase).toBe("ended");
    expect(s.winner).toBe(0);
    expect(s.outcome?.reason).toBe("lucky");
    expect(winnerSeats(s)).toEqual([0]);
    expect(s.tally[0].luckyTrios).toBe(1);
    expect(s.tally[0].wins).toBe(1);
    expect(s.tally[0].luckyWins).toBe(1);
  });

  it("an ordinary trio that reaches the target wins with reason 'target'", () => {
    let s = table([[1, 1, 1], [5], [6]], [7], { trios: [[3, 4], [], []] });
    for (let i = 0; i < 3; i++) s = reveal(s, { kind: "low", seat: 0 });
    s = tick(s);
    expect(s.winner).toBe(0);
    expect(s.outcome?.reason).toBe("target");
    expect(s.tally[0].selfTrios).toBe(1);
  });

  it("a timeout with no card passes; a timeout mid-turn counts as a miss", () => {
    let s = table([[1, 1], [2], [3]], [4]);
    s = tick(s);
    expect(s.turn).toBe(1);
    expect(s.last?.result).toBe("pass");
    expect(s.idleStreak[0]).toBe(1);
    s = reveal(s, { kind: "low", seat: 1 });
    s = tick(s);
    expect(s.phase).toBe("show");
    expect(s.show).toEqual({ kind: "fail", timeout: true });
    s = tick(s);
    expect(s.last?.result).toBe("timeout");
    expect(s.idleStreak[1]).toBe(1);
    expect(s.turn).toBe(2);
    // flipping resets the idle streak
    s = reveal(s, { kind: "yard", index: 0 });
    expect(s.idleStreak[2]).toBe(0);
  });

  it("a player with no hand still takes turns", () => {
    let s = table([[], [1, 1], [1, 2]], [3], { turn: 0 });
    s = reveal(s, { kind: "low", seat: 1 });
    s = reveal(s, { kind: "low", seat: 1 });
    s = reveal(s, { kind: "low", seat: 2 });
    s = tick(s);
    expect(s.trios[0]).toEqual([1]);
  });
});

describe("views and hidden information", () => {
  it("hides other hands and face-down yard cards, keeps this turn's shown cards", () => {
    let s = table([[1, 2, 3], [4, 5, 6], [7, 8, 9]], [10, 11, null]);
    s = reveal(s, { kind: "high", seat: 1 });
    const v = clapView(s, 0);
    expect(v.seed).toBe(0);
    expect(v.rng).toBe(0);
    expect(v.hands[0]).toEqual([1, 2, 3]);
    expect(v.hands[1]).toEqual([0, 0, 6]);
    expect(v.hands[2]).toEqual([0, 0, 0]);
    expect(v.yard).toEqual([0, 0, null]);
    expect(JSON.stringify(v.hands[2])).not.toContain("7");
  });

  it("memory mode drops past reveals from the view; memo mode keeps them", () => {
    let s = table([[1, 2], [3, 4], [5, 6]], [7, 8]);
    s = reveal(s, { kind: "yard", index: 0 });
    s = reveal(s, { kind: "yard", index: 1 });
    s = tick(s);
    const v = clapView(s, 1);
    expect(v.history).toEqual([]);
    expect(v.last?.values).toEqual([]);
    expect(v.log[0].values).toEqual([]);
    expect(v.last?.count).toBe(2);
    expect(JSON.stringify(v)).not.toContain('"value":7');
    const memo = clapView({ ...s, options: { ...s.options, memo: true } }, 1);
    expect(memo.history.map((e) => e.value)).toEqual([7, 8]);
    expect(memo.last?.values).toEqual([7, 8]);
  });

  it("shows every hand once the game is over", () => {
    const s = table([[1], [2], [3]], [], { phase: "ended", winner: 0, outcome: { reason: "target" } });
    expect(clapView(s, 0).hands[2]).toEqual([3]);
  });
});

describe("results and stats", () => {
  it("ranks the winner first and the rest by points, ties shared", () => {
    const s = table([[], [], [], []], [], { winner: 2, trios: [[1], [12], [3, 4, 5], [6]] });
    const r = computeRankings(s);
    expect(r.find((x) => x.seat === 2)!.rank).toBe(1);
    expect(r.find((x) => x.seat === 1)!.rank).toBe(2); // lucky 12 = 2 points
    expect(r.find((x) => x.seat === 0)!.rank).toBe(3);
    expect(r.find((x) => x.seat === 3)!.rank).toBe(3);
    expect(r.find((x) => x.seat === 1)!.score).toBe(2);
  });

  it("stats read the tally of a finished view", () => {
    const { state } = playOut([8, 8, 8, 8], 77);
    const w = state.winner!;
    const st = zodiacClapStats(clapView(state, w), w);
    expect(st.gamesWon).toBe(1);
    expect(st.trios).toBeGreaterThan(0);
    expect(st[`wins_4p`]).toBe(1);
    const other = (w + 1) % 4;
    expect(zodiacClapStats(clapView(state, other), other).gamesWon).toBe(0);
  });
});

describe("secure", () => {
  it("accepts only well-formed REVEALs from clients", () => {
    const s = startGame(4, 5);
    expect(clapSecure.clientAction(s, 1, { type: "REVEAL", stage: 0, src: { kind: "low", seat: 2 } })).toEqual({ type: "REVEAL", seat: 1, stage: 0, src: { kind: "low", seat: 2 } });
    expect(clapSecure.clientAction(s, 1, { type: "REVEAL", stage: 0, src: { kind: "yard", index: 3 } })).toEqual({ type: "REVEAL", seat: 1, stage: 0, src: { kind: "yard", index: 3 } });
    expect(clapSecure.clientAction(s, 1, { type: "TIMEOUT", stage: 0 })).toBeNull();
    expect(clapSecure.clientAction(s, 1, { type: "REVEAL", stage: 0, src: { kind: "low", seat: 9 } })).toBeNull();
    expect(clapSecure.clientAction(s, 1, { type: "REVEAL", stage: 0, src: { kind: "peek", seat: 0 } })).toBeNull();
    expect(clapSecure.clientAction(s, 1, { type: "REVEAL", stage: "0", src: { kind: "yard", index: 0 } })).toBeNull();
  });

  it("times every phase: pick by the option, show briefly, ended never", () => {
    let s = table([[1, 1], [2], [3]], [4]);
    expect(clapSecure.stageDurationMs(s)).toBe(20_000);
    s = reveal(s, { kind: "low", seat: 0 });
    s = reveal(s, { kind: "low", seat: 1 });
    expect(clapSecure.stageDurationMs(s)).toBeGreaterThan(0);
    expect(clapSecure.stageDurationMs(s)).toBeLessThan(3000);
    expect(clapSecure.timeoutAction(s)).toEqual({ type: "TIMEOUT", stage: s.stage });
    expect(clapSecure.pendingBot(s, new Set([0, 1, 2]))).toBeNull();
  });
});

describe("bots", () => {
  it("never read hidden cards: two tables that differ only in hidden values get the same move", () => {
    const a = table([[1, 1, 9], [2, 3, 4], [5, 6, 7]], [8, 10, 11]);
    const b = table([[1, 1, 9], [4, 5, 6], [2, 3, 7]], [11, 8, 10]);
    for (let lv = 1; lv <= 10; lv++) {
      const ma = chooseBotAction(a, 0, lv, seededRng(lv));
      const mb = chooseBotAction(b, 0, lv, seededRng(lv));
      expect(ma).toEqual(mb);
    }
  });

  it("a top bot takes a sure trio it can see", () => {
    // seat 0 holds two 1s at its low end; yard 1 was shown as a 1 earlier
    let s = table([[1, 1, 9], [2, 3, 4], [5, 6, 7]], [8, 1, 10], { turns: 2 });
    s = { ...s, history: [{ id: 0, turn: 1, actor: 1, src: { kind: "yard", index: 1 }, value: 1, k: 0 }] };
    const picks: string[] = [];
    let t = s;
    for (let i = 0; i < 3; i++) {
      const m = chooseBotAction(t, 0, 10, seededRng(3 + i)) as Extract<EngineAction, { type: "REVEAL" }>;
      picks.push(JSON.stringify(m.src));
      t = applyAction(t, m);
    }
    expect(t.show?.kind).toBe("trio");
    expect(picks).toContain(JSON.stringify({ kind: "yard", index: 1 }));
  });

  it("memory: Lv.10 keeps everything, weak bots forget old reveals, the current turn is always seen", () => {
    const e = (id: number, turn: number) => ({ id, turn, actor: 1, src: { kind: "yard" as const, index: 0 }, value: 3, k: 0 });
    for (let id = 0; id < 30; id++) expect(remembers(e(id, 1), 0, 10, 40)).toBe(true);
    const kept = Array.from({ length: 200 }, (_, id) => remembers(e(id, 1), 0, 1, 12)).filter(Boolean).length;
    expect(kept).toBeLessThan(20);
    expect(remembers(e(5, 7), 0, 1, 7)).toBe(true);
  });

  it("knowledge never counts the bot's own cards as unknown", () => {
    const s = table([[1, 1, 9], [2, 3, 4], [5, 6, 7]], [8, 10, 11]);
    const k = knowledgeOf(s, 0, 10);
    expect(k.unaccounted[1]).toBe(1);
    expect(k.unaccounted[9]).toBe(2);
    expect(k.unknown).toBe(9);
  });

  it("self-play always finishes, at every table size and level mix", () => {
    for (const n of [3, 4, 5, 6]) {
      for (const lv of [1, 5, 10]) {
        const { state, steps } = playOut(Array(n).fill(lv), 300 + n * 10 + lv);
        expect(state.phase).toBe("ended");
        expect(state.winner).not.toBeNull();
        expect(steps).toBeLessThan(4000);
        expect(pointsOf(state, state.winner!)).toBeGreaterThanOrEqual(state.options.target);
      }
    }
  });
});

describe("sound cues", () => {
  it("flip, match, trio, miss and the cards going back each have a cue", () => {
    let s = table([[2, 2, 7], [2, 9], [4, 5]], [8, 3]);
    const a = reveal(s, { kind: "low", seat: 0 });
    expect(clapSoundCues(s, a)).toEqual([{ name: "flip", arg: 2 }]);
    const b = reveal(a, { kind: "low", seat: 0 });
    expect(clapSoundCues(a, b)).toEqual([{ name: "match", arg: 2 }]);
    const c = reveal(b, { kind: "low", seat: 1 });
    expect(clapSoundCues(b, c)).toEqual([{ name: "trio", arg: 2 }]);
    expect(clapSoundCues(c, tick(c))).toEqual(["collect"]);
    s = table([[2, 2, 7], [2, 9], [4, 5]], [8, 3]);
    const f1 = reveal(reveal(s, { kind: "low", seat: 0 }), { kind: "yard", index: 1 });
    expect(clapSoundCues(reveal(s, { kind: "low", seat: 0 }), f1)).toEqual([{ name: "fail", arg: 3 }]);
    expect(clapSoundCues(f1, tick(f1))).toEqual([{ name: "flipBack", arg: 2 }]);
  });
});
