import { describe, expect, it } from "vitest";
import {
  applyAction,
  COPIES,
  computeRankings,
  crackLimitFor,
  CURSE_CRACKS,
  LEVELS,
  numberedTotal,
  sealView,
  soloValues,
  startGame,
  winnerSeats,
  type GameState,
  type Stone,
} from "./engine";
import { candidates, chooseBotAction } from "./bot";
import { sealSecure } from "./secure";
import { sealBreakersStats } from "./stats";
import { playOut } from "./selfPlay";

const st = (v: number, extra: Partial<Stone> = {}): Stone => ({ v, cursed: false, revealed: false, known: false, lo: 0, hi: 11, ...extra });

/** A 2-player normal game with hand-made rows; seat 0 to move. */
function table(rows: Stone[][], over: Partial<GameState> = {}): GameState {
  const s = startGame(rows.length, 1, { difficulty: "normal" });
  return { ...s, rows, turn: 0, claims: rows.map(() => []), idleStreak: rows.map(() => 0), crackLimit: 3, ...over };
}

describe("setup", () => {
  it("deals every stone once, sorted, with one clue per player", () => {
    for (const n of [2, 3, 4, 5]) {
      for (const d of ["easy", "normal", "hard"] as const) {
        const s = startGame(n, 77 + n, { difficulty: d });
        const lv = LEVELS[d];
        const all = s.rows.flat();
        expect(all.length).toBe(lv.maxValue * COPIES + lv.cursed);
        expect(all.filter((x) => x.cursed).length).toBe(lv.cursed);
        for (let v = 1; v <= lv.maxValue; v++) expect(all.filter((x) => x.v === v).length).toBe(COPIES);
        for (const row of s.rows) {
          expect(row.map((x) => x.v)).toEqual([...row.map((x) => x.v)].sort((a, b) => a - b));
          expect(row.filter((x) => x.known).length).toBe(1);
          expect(row.find((x) => x.known)!.cursed).toBe(false);
        }
        const sizes = s.rows.map((r) => r.length);
        expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
        expect(s.crackLimit).toBe(crackLimitFor(d, n));
        expect(numberedTotal(s)).toBe(lv.maxValue * COPIES);
      }
    }
  });

  it("is deterministic per seed", () => {
    expect(startGame(4, 123)).toEqual(startGame(4, 123));
    expect(startGame(4, 123).rows).not.toEqual(startGame(4, 124).rows);
  });
});

describe("view", () => {
  it("hides teammates' hidden numbers and curses, keeps clues, marks and own row", () => {
    const s = table([
      [st(2), st(5, { known: true }), st(8)],
      [st(3), st(6.5, { cursed: true }), st(7, { lo: 6 }), st(9, { revealed: true })],
    ]);
    const v = sealView(s, 0);
    expect(v.seed).toBe(0);
    expect(v.rng).toBe(0);
    expect(v.rows[0]).toEqual(s.rows[0]);
    expect(v.rows[1].map((x) => x.v)).toEqual([0, 0, 0, 9]);
    expect(v.rows[1][1].cursed).toBe(false);
    expect(v.rows[1][2].lo).toBe(6);
    expect(sealView(s, 1).rows[0].map((x) => x.v)).toEqual([0, 5, 0]);
    // nothing in the JSON gives a hidden number away
    expect(JSON.stringify(v.rows[1])).not.toContain('"v":3');
  });

  it("shows everything once the game is over", () => {
    const s = table([[st(1)], [st(2)]], { phase: "ended", outcome: { won: false, reason: "cracked" } });
    expect(sealView(s, 0).rows[1][0].v).toBe(2);
  });
});

describe("moves", () => {
  const base = () =>
    table([
      [st(2), st(5), st(5), st(8)],
      [st(3), st(5), st(6.5, { cursed: true }), st(8)],
    ]);

  it("a right guess reveals both stones and passes the turn", () => {
    const s = applyAction(base(), { type: "GUESS", seat: 0, stage: 0, target: 1, index: 3, value: 8 });
    expect(s.rows[1][3].revealed).toBe(true);
    expect(s.rows[0][3].revealed).toBe(true);
    expect(s.cracks).toBe(0);
    expect(s.turn).toBe(1);
    expect(s.last?.kind).toBe("pair");
    expect(s.tally[0].pairs).toBe(1);
  });

  it("reveals the leftmost own copy on a pair", () => {
    const s = applyAction(base(), { type: "GUESS", seat: 0, stage: 0, target: 1, index: 1, value: 5 });
    expect(s.rows[0].map((x) => x.revealed)).toEqual([false, true, false, false]);
  });

  it("a wrong guess cracks the seal, marks ↑/↓ and notes the claim", () => {
    let s = applyAction(base(), { type: "GUESS", seat: 0, stage: 0, target: 1, index: 0, value: 2 });
    expect(s.cracks).toBe(1);
    expect(s.rows[1][0].lo).toBe(2);
    expect(s.last?.dir).toBe("up");
    expect(s.claims[0]).toEqual([2]);
    s = applyAction(s, { type: "GUESS", seat: 1, stage: 1, target: 0, index: 3, value: 3 });
    expect(s.rows[0][3].lo).toBe(3);
    s = applyAction(s, { type: "GUESS", seat: 0, stage: 2, target: 1, index: 3, value: 5 });
    expect(s.rows[1][3].lo).toBe(5);
    expect(s.phase).toBe("ended");
    expect(s.outcome).toEqual({ won: false, reason: "cracked" });
    expect(winnerSeats(s)).toEqual([]);
    expect(computeRankings(s).every((r) => r.rank === 2)).toBe(true);
  });

  it("marks ↓ when the number is smaller", () => {
    const s = applyAction(base(), { type: "GUESS", seat: 0, stage: 0, target: 1, index: 0, value: 5 });
    expect(s.rows[1][0].hi).toBe(5);
    expect(s.last?.dir).toBe("down");
  });

  it("a curse stone cracks the seal by 2 and is revealed", () => {
    const s = applyAction(base(), { type: "GUESS", seat: 0, stage: 0, target: 1, index: 2, value: 5 });
    expect(s.cracks).toBe(CURSE_CRACKS);
    expect(s.rows[1][2].revealed).toBe(true);
    expect(s.last?.kind).toBe("curse");
  });

  it("clears a claim when that number is revealed", () => {
    let s = applyAction(base(), { type: "GUESS", seat: 0, stage: 0, target: 1, index: 0, value: 5 });
    expect(s.claims[0]).toEqual([5]);
    s = applyAction(s, { type: "GUESS", seat: 1, stage: 1, target: 0, index: 1, value: 5 });
    expect(s.claims[0]).toEqual([]);
  });

  it("rejects illegal moves", () => {
    const s = base();
    expect(applyAction(s, { type: "GUESS", seat: 1, stage: 0, target: 0, index: 0, value: 3 })).toBe(s); // not your turn
    expect(applyAction(s, { type: "GUESS", seat: 0, stage: 5, target: 1, index: 0, value: 2 })).toBe(s); // stale stage
    expect(applyAction(s, { type: "GUESS", seat: 0, stage: 0, target: 0, index: 0, value: 2 })).toBe(s); // own row
    expect(applyAction(s, { type: "GUESS", seat: 0, stage: 0, target: 1, index: 0, value: 3 })).toBe(s); // value not held
    expect(applyAction(s, { type: "GUESS", seat: 0, stage: 0, target: 1, index: 9, value: 2 })).toBe(s); // no stone
    expect(applyAction(s, { type: "SOLO", seat: 0, stage: 0, value: 5 })).toBe(s); // seat 1 still holds a 5
  });

  it("allows 단독 해제 only when every remaining copy is mine", () => {
    const s = table([
      [st(4, { revealed: true }), st(5), st(5), st(7)],
      [st(4, { revealed: true }), st(5, { revealed: true }), st(5, { revealed: true }), st(7)],
    ]);
    expect(soloValues(s, 0)).toEqual([5]);
    expect(soloValues(sealView(s, 0), 0)).toEqual([5]); // works from the player's own view too
    const t = applyAction(s, { type: "SOLO", seat: 0, stage: 0, value: 5 });
    expect(t.rows[0].filter((x) => x.v === 5).every((x) => x.revealed)).toBe(true);
    expect(t.last?.kind).toBe("solo");
  });

  it("wins when every numbered stone is open (curses may stay hidden)", () => {
    const s = table([
      [st(3), st(4.5, { cursed: true })],
      [st(3), st(9, { revealed: true })],
    ]);
    const t = applyAction(s, { type: "GUESS", seat: 0, stage: 0, target: 1, index: 0, value: 3 });
    expect(t.outcome).toEqual({ won: true, reason: "cleared" });
    expect(winnerSeats(t)).toEqual([0, 1]);
    expect(t.tally[0].flawless).toBe(1);
    expect(sealBreakersStats(t, 1).gamesWon).toBe(1);
  });

  it("skips players with no hidden numbers left", () => {
    const s = table([
      [st(3), st(6)],
      [st(1, { revealed: true }), st(6.5, { cursed: true })],
      [st(3), st(6)],
    ]);
    const t = applyAction(s, { type: "GUESS", seat: 0, stage: 0, target: 2, index: 1, value: 6 });
    expect(t.turn).toBe(2);
  });

  it("timeouts pass the turn without cracking and count idle streaks", () => {
    const s = applyAction(table([[st(1)], [st(1)]]), { type: "TIMEOUT", stage: 0 });
    expect(s.turn).toBe(1);
    expect(s.cracks).toBe(0);
    expect(s.idleStreak[0]).toBe(1);
    expect(s.stage).toBe(1);
  });
});

describe("bots", () => {
  it("only ever make legal moves and finish every game", () => {
    for (const n of [2, 3, 5]) {
      for (const lv of [1, 4, 7, 10]) {
        for (let g = 0; g < 4; g++) {
          const { state } = playOut(Array(n).fill(lv), 300 + g * 7 + n, { difficulty: g % 2 ? "hard" : "normal" });
          expect(state.phase).toBe("ended");
        }
      }
    }
  });

  it("go straight for a clue they can match", () => {
    const s = table([
      [st(2), st(7)],
      [st(1), st(7, { known: true }), st(9)],
    ]);
    const a = chooseBotAction(s, 0, 10, () => 0.5);
    expect(a).toEqual({ type: "GUESS", seat: 0, stage: 0, target: 1, index: 1, value: 7 });
  });

  it("use the sorted order between open stones", () => {
    // seat 1: [3 open] ? [5 open] → the ? is 3, 4 or 5; seat 0 holds a 4 and a 9
    const s = table([
      [st(4), st(9)],
      [st(3, { revealed: true }), st(4), st(5, { revealed: true }), st(8)],
    ]);
    const best = candidates(s, 0, 10).sort((a, b) => b.hit - a.hit)[0];
    expect(best).toMatchObject({ target: 1, index: 1, value: 4 });
  });

  it("never read a teammate's hidden number", () => {
    const s = startGame(3, 99);
    const a = chooseBotAction(s, s.turn, 10, () => 0.3);
    const b = chooseBotAction(sealView(s, s.turn), s.turn, 10, () => 0.3);
    expect(a).toEqual(b);
  });
});

describe("secure", () => {
  it("parses client actions and refuses server-only ones", () => {
    const s = startGame(2, 5);
    expect(sealSecure.clientAction(s, 0, { type: "GUESS", stage: 0, target: 1, index: 2, value: 4 })).toEqual({ type: "GUESS", seat: 0, stage: 0, target: 1, index: 2, value: 4 });
    expect(sealSecure.clientAction(s, 0, { type: "SOLO", stage: 0, value: 4 })).toEqual({ type: "SOLO", seat: 0, stage: 0, value: 4 });
    expect(sealSecure.clientAction(s, 0, { type: "TIMEOUT", stage: 0, value: 1 })).toBeNull();
    expect(sealSecure.clientAction(s, 0, { type: "GUESS", stage: 0, target: 1, index: 2, value: 4.5 })).toBeNull();
    expect(sealSecure.clientAction(s, 0, { type: "GUESS", stage: 0, target: 9, index: 2, value: 4 })).toBeNull();
  });
});
