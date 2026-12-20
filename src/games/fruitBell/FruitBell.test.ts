import { describe, expect, it } from "vitest";
import { seededRng } from "@/lib/rng";
import {
  CARDS,
  CLAIM_WINDOW_MS,
  COUNT_COPIES,
  deckFor,
  FLIP_GAP_MS,
  FRUIT_CARD_COUNT,
  HARD_CAP_MIN,
  INTRO_MS,
  LATENCY_ALLOW_MS,
  MIN_RING_MS,
  MONKEY,
  PIP_LAYOUT,
  RESHUFFLE_MS,
  REVEAL_MS,
  STALE_GRACE_MS,
  STALL_RING_MS,
  TURN_MS,
  WRONG_LOCK_MS,
  type Mode,
  type TimeLimit,
} from "./data";
import {
  aliveSeats,
  applyAction,
  bellReason,
  canFlipNow,
  computeRanking,
  createGame,
  fruitTotals,
  held,
  nextFlipper,
  tick,
  tops,
  type BellState,
} from "./engine";
import { botMedianReact, botMistakeRate, createBotMemory, nearMiss, runBots } from "./bots";
import { fruitBellDetails } from "./stats";
import { FRUIT_SHAPES, MONKEY_SHAPES } from "./art";

const T0 = 1_000_000;

/** 카드 번호 찾기: 과일 f, 개수 n 인 k번째 카드. */
function card(fruit: number, n: number, k = 0): number {
  let seen = 0;
  for (let i = 0; i < CARDS.length; i++) if (CARDS[i].fruit === fruit && CARDS[i].n === n && seen++ === k) return i;
  throw new Error(`no card ${fruit}/${n}/${k}`);
}
const MONKEY_CARD = CARDS.findIndex((c) => c.fruit === MONKEY);

function start(n = 3, mode: Mode = "classic", seed = 1, timeLimit: TimeLimit = 5) {
  const s = createGame({ playerCount: n, mode, timeLimit, seed, now: T0, rng: seededRng(seed) });
  return tick(s, T0 + INTRO_MS);
}

/** 원하는 펼친 더미·엎은 더미로 바꾼 상태 (seq·시각 정리 포함). */
function arranged(s: BellState, piles: number[][], decks?: number[][], at = T0 + INTRO_MS): BellState {
  return { ...s, piles, decks: decks ?? s.decks, seq: s.seq + 1, changedAt: at, prevChangedAt: at, prevTops: s.piles.map(() => null), turnAt: at };
}

function all(n: number, mode: Mode, level: number, seed: number, timeLimit: TimeLimit = 0) {
  const rng = seededRng(seed * 31 + 7);
  let s = createGame({ playerCount: n, mode, timeLimit, seed, now: T0, rng: seededRng(seed) });
  const bots = new Map(Array.from({ length: n }, (_, i) => [i, level]));
  const mem = createBotMemory();
  let now = T0;
  let total = deckFor(mode).length;
  while (s.phase !== "finished" && now < T0 + (HARD_CAP_MIN + 1) * 60_000) {
    now += 20;
    s = tick(s, now);
    for (const a of runBots(s, now, bots, mem, rng)) s = applyAction(s, a, now);
    const count = s.decks.flat().length + s.piles.flat().length + s.pot.length;
    if (count !== total) throw new Error(`card count ${count} != ${total}`);
    total = count;
  }
  return { s, ms: now - T0 };
}

describe("deck", () => {
  it("56 fruit cards: 14 per fruit (1×4, 2×4, 3×3, 4×2, 5×1), plus 4 monkeys", () => {
    expect(FRUIT_CARD_COUNT).toBe(56);
    expect(CARDS).toHaveLength(60);
    for (const f of [0, 1, 2, 3]) {
      const mine = CARDS.filter((c) => c.fruit === f);
      expect(mine).toHaveLength(14);
      for (let n = 1; n <= 5; n++) expect(mine.filter((c) => c.n === n)).toHaveLength(COUNT_COPIES[n]);
    }
    expect(CARDS.filter((c) => c.fruit === MONKEY)).toHaveLength(4);
    expect(deckFor("classic")).toHaveLength(56);
    expect(deckFor("monkey")).toHaveLength(60);
  });

  it("pip layouts fit inside the card and art exists for every fruit", () => {
    for (let n = 1; n <= 5; n++) {
      expect(PIP_LAYOUT[n]).toHaveLength(n);
      for (const [x, y] of PIP_LAYOUT[n]) expect(x > 0 && x < 1 && y > 0 && y < 1).toBe(true);
    }
    expect(FRUIT_SHAPES).toHaveLength(4);
    for (const sh of [...FRUIT_SHAPES, MONKEY_SHAPES]) expect(sh.length).toBeGreaterThan(2);
  });
});

describe("setup", () => {
  it.each([2, 3, 4, 5, 6])("%i players: deals evenly face down, remainder under the bell, no card twice", (n) => {
    for (const mode of ["classic", "monkey"] as Mode[]) {
      const s = createGame({ playerCount: n, mode, timeLimit: 5, seed: n, now: T0, rng: seededRng(n) });
      const total = deckFor(mode).length;
      const each = Math.floor(total / n);
      expect(s.decks.every((d) => d.length === each)).toBe(true);
      expect(s.pot).toHaveLength(total - each * n);
      const everything = [...s.decks.flat(), ...s.pot];
      expect(new Set(everything).size).toBe(total);
      expect(s.piles.every((p) => p.length === 0)).toBe(true);
      expect(s.turn >= 0 && s.turn < n).toBe(true);
    }
  });

  it("is deterministic per seed and clamps player count", () => {
    const a = createGame({ playerCount: 4, mode: "classic", timeLimit: 3, seed: 9, now: T0, rng: seededRng(9) });
    const b = createGame({ playerCount: 4, mode: "classic", timeLimit: 3, seed: 9, now: T0, rng: seededRng(9) });
    expect(a).toEqual(b);
    expect(createGame({ playerCount: 1, mode: "classic", timeLimit: 3, seed: 1, now: T0, rng: seededRng(1) }).playerCount).toBe(2);
    expect(createGame({ playerCount: 9, mode: "classic", timeLimit: 3, seed: 1, now: T0, rng: seededRng(1) }).playerCount).toBe(6);
  });

  it("intro → play after 3·2·1; time limit and 끝까지 cap", () => {
    const s = createGame({ playerCount: 2, mode: "classic", timeLimit: 3, seed: 1, now: T0, rng: seededRng(1) });
    expect(tick(s, T0 + INTRO_MS - 1).phase).toBe("intro");
    const p = tick(s, T0 + INTRO_MS);
    expect(p.phase).toBe("play");
    expect(p.endAt).toBe(T0 + INTRO_MS + 3 * 60_000);
    const inf = createGame({ playerCount: 2, mode: "classic", timeLimit: 0, seed: 1, now: T0, rng: seededRng(1) });
    expect(inf.endAt).toBe(T0 + INTRO_MS + HARD_CAP_MIN * 60_000);
  });
});

describe("bell condition", () => {
  it("exactly five of one fruit across the face-up tops", () => {
    expect(bellReason([card(0, 2), card(0, 3), null])).toMatchObject({ kind: "five", fruit: 0, parts: [{ seat: 0, n: 2 }, { seat: 1, n: 3 }] });
    expect(bellReason([card(1, 5)])).toMatchObject({ kind: "five", fruit: 1 });
    expect(bellReason([card(0, 2), card(0, 4)])).toBeNull(); // 6
    expect(bellReason([card(0, 2), card(1, 3)])).toBeNull(); // different fruits
    expect(bellReason([card(2, 1), card(2, 1, 1), card(2, 3), card(3, 4)])).toMatchObject({ kind: "five", fruit: 2 });
    expect(bellReason([null, null])).toBeNull();
  });

  it("any monkey on top rings, whatever the fruit", () => {
    expect(bellReason([MONKEY_CARD, card(0, 1)])).toMatchObject({ kind: "monkey", seats: [0] });
    expect(fruitTotals([MONKEY_CARD, card(0, 1), card(0, 4)])).toEqual([5, 0, 0, 0]);
  });

  it("near miss = some fruit at 4 or 6 (bots can slip)", () => {
    expect(nearMiss([card(0, 4)])).toBe(true);
    expect(nearMiss([card(0, 2), card(0, 4)])).toBe(true);
    expect(nearMiss([card(0, 3)])).toBe(false);
    expect(nearMiss([MONKEY_CARD, card(0, 4)])).toBe(false);
  });
});

describe("flipping", () => {
  it("only the seat in turn flips, after the gap; turn moves clockwise", () => {
    let s = start(3);
    const t = s.turn;
    const now = T0 + INTRO_MS + FLIP_GAP_MS;
    expect(applyAction(s, { type: "flip", seat: (t + 1) % 3 }, now)).toBe(s);
    expect(applyAction(s, { type: "flip", seat: t }, T0 + INTRO_MS + FLIP_GAP_MS - 1)).toBe(s);
    const top = s.decks[t][s.decks[t].length - 1];
    s = applyAction(s, { type: "flip", seat: t }, now);
    expect(s.piles[t]).toEqual([top]);
    expect(s.seq).toBe(1);
    expect(s.turn).toBe((t + 1) % 3);
    expect(s.stats[t].flips).toBe(1);
    expect(s.lastFlip).toMatchObject({ seat: t, card: top, auto: false });
    // the next one has to wait the gap again
    expect(applyAction(s, { type: "flip", seat: s.turn }, now + 10)).toBe(s);
  });

  it("auto-flips after TURN_MS (not counted as the player's flip or activity)", () => {
    let s = start(2);
    const t = s.turn;
    s = tick(s, T0 + INTRO_MS + TURN_MS - 1);
    expect(s.seq).toBe(0);
    s = tick(s, T0 + INTRO_MS + TURN_MS);
    expect(s.piles[t]).toHaveLength(1);
    expect(s.lastFlip?.auto).toBe(true);
    expect(s.stats[t].flips).toBe(0);
  });

  it("skips seats with an empty face-down deck", () => {
    const s0 = start(3);
    const decks = [[...s0.decks[0]], [], [...s0.decks[2]]];
    const s = { ...arranged(s0, [[], [card(0, 1)], []], decks), turn: 0 };
    expect(nextFlipper(s, 0)).toBe(2);
    const after = applyAction(s, { type: "flip", seat: 0 }, T0 + INTRO_MS + FLIP_GAP_MS);
    expect(after.turn).toBe(2);
    // a turn that lands on an empty deck moves on by itself
    const stuck = tick({ ...s, turn: 1 }, T0 + INTRO_MS + 10);
    expect(stuck.turn).toBe(2);
  });
});

describe("ringing", () => {
  const AT = T0 + INTRO_MS;

  it("a correct ring opens a window, then the earliest press collects every face-up pile (+ pot)", () => {
    const s0 = start(3);
    let s = arranged(s0, [[card(3, 1), card(0, 2)], [card(0, 3)], [card(1, 1)]]);
    const pot = s.pot.length;
    s = applyAction(s, { type: "ring", seat: 2, seq: s.seq, rt: 700 }, AT + 800);
    expect(s.windowEnd).toBe(AT + 800 + CLAIM_WINDOW_MS);
    // seat 0 pressed earlier on its own screen but arrived later — still within the window
    s = applyAction(s, { type: "ring", seat: 0, seq: s.seq, rt: 500 }, AT + 900);
    expect(s.pending).toHaveLength(2);
    // flips are frozen while the window is open
    expect(canFlipNow(s, s.turn, AT + 950)).toBe(false);
    const before2 = held(s, 0);
    s = tick(s, AT + 800 + CLAIM_WINDOW_MS);
    expect(s.phase).toBe("reveal");
    expect(s.last).toMatchObject({ winner: 0, rivals: [2], gained: 4 + pot, reason: { kind: "five", fruit: 0 } });
    expect(s.last?.rivalGaps).toEqual([200]); // pressed 500ms vs 700ms after the table changed
    expect(s.piles.every((p) => p.length === 0)).toBe(true);
    expect(held(s, 0)).toBe(before2 + 2 + pot); // own face-up 2 were already held; + 2 others + pot
    expect(s.pot).toHaveLength(0);
    expect(s.stats[0]).toMatchObject({ rings: 1, cardsWon: 4 + pot, bigWin: 4 + pot });
    expect(s.stats[2].close).toBe(1);
    // reveal → play, winner flips next
    s = tick(s, s.phaseAt + REVEAL_MS);
    expect(s.phase).toBe("play");
    expect(s.turn).toBe(0);
  });

  it("collected cards go to the bottom of the winner's face-down deck", () => {
    const s0 = start(2);
    const deck0 = [...s0.decks[0]];
    let s = arranged(s0, [[card(1, 5)], []]);
    s = applyAction(s, { type: "ring", seat: 0, seq: s.seq, rt: 600 }, AT + 700);
    s = tick(s, AT + 700 + CLAIM_WINDOW_MS);
    expect(s.decks[0].slice(-deck0.length)).toEqual(deck0);
  });

  it("a wrong ring gives one card to each other live player and locks the bell", () => {
    const s0 = start(4);
    let s = arranged(s0, [[card(0, 2)], [card(0, 2, 1)], [], []]);
    const d = s.decks.map((x) => x.length);
    const giveTop = s.decks[1][s.decks[1].length - 1];
    s = applyAction(s, { type: "ring", seat: 1, seq: s.seq, rt: 600 }, AT + 600);
    expect(s.pending).toHaveLength(0);
    expect(s.decks.map((x) => x.length)).toEqual([d[0] + 1, d[1] - 3, d[2] + 1, d[3] + 1]);
    expect(s.decks[2][0]).toBe(giveTop); // goes to the bottom, first recipient is the next seat
    expect(s.lastWrong).toMatchObject({ seat: 1, to: [2, 3, 0] });
    expect(s.stats[1]).toMatchObject({ wrongs: 1, given: 3 });
    // locked
    const again = arranged(s, [[card(1, 5)], [], [], []]);
    expect(applyAction(again, { type: "ring", seat: 1, seq: again.seq, rt: 400 }, AT + 600 + WRONG_LOCK_MS - 1)).toBe(again);
    expect(applyAction(again, { type: "ring", seat: 1, seq: again.seq, rt: 400 }, AT + 600 + WRONG_LOCK_MS).pending).toHaveLength(1);
  });

  it("a wrong ring with too few cards gives what it has; nothing left at all = out", () => {
    const s0 = start(3);
    let s = arranged(s0, [[], [card(0, 1)], [card(0, 1, 1)]], [[card(2, 2)], [...s0.decks[1]], [...s0.decks[2]]]);
    s = applyAction(s, { type: "ring", seat: 0, seq: s.seq, rt: 600 }, AT + 600);
    expect(s.lastWrong?.to).toEqual([1]);
    expect(s.outOrder).toEqual([0]);
    expect(aliveSeats(s)).toEqual([1, 2]);
  });

  it("monkey rings in monkey mode", () => {
    const s0 = start(2, "monkey");
    let s = arranged(s0, [[MONKEY_CARD], [card(0, 2)]]);
    s = applyAction(s, { type: "ring", seat: 1, seq: s.seq, rt: 500 }, AT + 500);
    s = tick(s, AT + 500 + CLAIM_WINDOW_MS);
    expect(s.last?.reason).toMatchObject({ kind: "monkey", seats: [0] });
    expect(s.stats[1].monkeys).toBe(1);
  });

  it("a ring for the table just before a flip still counts within the grace", () => {
    const s0 = start(2);
    // seat 1 shows the apple five; seat 1 flips again and covers it with a banana
    const before = { ...arranged(s0, [[card(1, 2)], [card(0, 5)]], [[...s0.decks[0]], [card(1, 1, 1)]]), turn: 1 };
    const covered = applyAction(before, { type: "flip", seat: 1 }, AT + FLIP_GAP_MS);
    expect(bellReason(tops(covered))).toBeNull();
    const late = applyAction(covered, { type: "ring", seat: 0, seq: before.seq, rt: 300 }, AT + FLIP_GAP_MS + STALE_GRACE_MS);
    expect(late.pending).toHaveLength(1);
    expect(late.pending[0].stale).toBe(true);
    const done = tick(late, AT + FLIP_GAP_MS + STALE_GRACE_MS + CLAIM_WINDOW_MS);
    expect(done.last).toMatchObject({ winner: 0, reason: { kind: "five", fruit: 0 }, gained: 3 });
    // past the grace it is dropped without a penalty
    expect(applyAction(covered, { type: "ring", seat: 0, seq: before.seq, rt: 300 }, AT + FLIP_GAP_MS + STALE_GRACE_MS + 1)).toBe(covered);
  });

  it("reaction time: clamped to MIN_RING_MS and to arrival − LATENCY_ALLOW_MS", () => {
    const s0 = start(2);
    const s = arranged(s0, [[card(0, 5)], []]);
    const fast = applyAction(s, { type: "ring", seat: 0, seq: s.seq, rt: 10 }, AT + 300);
    expect(fast.pending[0].rt).toBe(MIN_RING_MS);
    const liar = applyAction(s, { type: "ring", seat: 0, seq: s.seq, rt: 300 }, AT + 2000);
    expect(liar.pending[0].pressAt).toBe(AT + 2000 - LATENCY_ALLOW_MS);
    expect(liar.pending[0].rt).toBe(2000 - LATENCY_ALLOW_MS);
    const noRt = applyAction(s, { type: "ring", seat: 0, seq: s.seq }, AT + 900);
    expect(noRt.pending[0].rt).toBe(900);
  });

  it("ignores stale seq, double rings, rings outside play and out players", () => {
    const s0 = start(2);
    const s = arranged(s0, [[card(0, 5)], []]);
    expect(applyAction(s, { type: "ring", seat: 0, seq: s.seq - 2, rt: 400 }, AT + 400)).toBe(s);
    const once = applyAction(s, { type: "ring", seat: 0, seq: s.seq, rt: 400 }, AT + 400);
    expect(applyAction(once, { type: "ring", seat: 0, seq: s.seq, rt: 300 }, AT + 420)).toBe(once);
    expect(applyAction({ ...s, phase: "reveal" }, { type: "ring", seat: 0, seq: s.seq, rt: 400 }, AT + 400).pending).toHaveLength(0);
    expect(applyAction({ ...s, outOrder: [1] }, { type: "ring", seat: 1, seq: s.seq, rt: 400 }, AT + 400).pending).toHaveLength(0);
    expect(applyAction(s, { type: "ring", seat: 7, seq: s.seq, rt: 400 }, AT + 400)).toBe(s);
  });
});

describe("stall, elimination, ending", () => {
  const AT = T0 + INTRO_MS;

  it("nobody can flip and no bell → everyone reshuffles their own face-up pile", () => {
    const s0 = start(2);
    let s = arranged(s0, [[card(0, 1), card(1, 1)], [card(2, 1)]], [[], []]);
    s = tick(s, AT + 1);
    expect(s.phase).toBe("reshuffle");
    expect(s.decks.map((d) => d.length)).toEqual([2, 1]);
    expect(s.piles.every((p) => p.length === 0)).toBe(true);
    s = tick(s, s.phaseAt + RESHUFFLE_MS);
    expect(s.phase).toBe("play");
  });

  it("nobody can flip but a bell shows → waits STALL_RING_MS for a ring first", () => {
    const s0 = start(2);
    const s = arranged(s0, [[card(0, 5)], [card(2, 1)]], [[], []]);
    expect(tick(s, AT + STALL_RING_MS - 1).phase).toBe("play");
    expect(tick(s, AT + STALL_RING_MS).phase).toBe("reshuffle");
  });

  it("last one standing wins; out order ranks the rest", () => {
    const s0 = start(3);
    // seat 1 is already out; seat 2 has only one face-up card left; seat 0 rings a five and sweeps it
    let s = arranged(s0, [[card(0, 5)], [], [card(1, 1)]], [[...s0.decks[0]], [], []]);
    s = { ...s, outOrder: [1] };
    s = applyAction(s, { type: "ring", seat: 0, seq: s.seq, rt: 600 }, AT + 600);
    s = tick(s, AT + 600 + CLAIM_WINDOW_MS);
    expect(s.phase).toBe("finished");
    expect(s.endReason).toBe("last-one");
    expect(s.outOrder).toEqual([1, 2]);
    expect(s.ranking).toEqual([0, 2, 1]);
  });

  it("time up: ranks by cards held, waits for an open window first", () => {
    const s0 = start(3, "classic", 3, 3);
    let s = arranged(s0, [[card(0, 5)], [], []]);
    s = applyAction(s, { type: "ring", seat: 1, seq: s.seq, rt: 400 }, s.endAt - 100);
    s = tick(s, s.endAt);
    expect(s.phase).toBe("play"); // window still open
    s = tick(s, s.windowEnd!);
    expect(s.phase).toBe("reveal");
    s = tick(s, s.endAt + 1000);
    expect(s.phase).toBe("finished");
    expect(s.endReason).toBe("time");
    expect(s.ranking).toEqual(computeRanking(s));
    expect(s.ranking![0]).toBe(1);
  });

  it("ranking ties: fewer wrong rings, then more rings, then seat", () => {
    const s0 = start(2);
    const s = { ...s0, decks: [[1, 2], [3, 4]], piles: [[], []] };
    s.stats = s0.stats.map((x, i) => ({ ...x, wrongs: i === 0 ? 2 : 0 }));
    expect(computeRanking(s)).toEqual([1, 0]);
  });
});

describe("bots", () => {
  it("level curve: faster and fewer slips as the level rises", () => {
    expect(botMedianReact(1)).toBe(1400);
    expect(botMedianReact(10)).toBe(560);
    for (let l = 2; l <= 10; l++) {
      expect(botMedianReact(l)).toBeLessThan(botMedianReact(l - 1));
      expect(botMistakeRate(l)).toBeLessThan(botMistakeRate(l - 1));
    }
  });

  it("a bot rings a showing five and does not flip over it", () => {
    const s0 = start(2);
    const s = { ...arranged(s0, [[card(0, 5)], []]), turn: 1 };
    const mem = createBotMemory();
    const bots = new Map([[1, 10]]);
    let acts = runBots(s, T0 + INTRO_MS + 100, bots, mem, () => 0.5);
    expect(acts).toEqual([]);
    acts = runBots(s, T0 + INTRO_MS + 5000, bots, mem, () => 0.5);
    expect(acts).toEqual([{ type: "ring", seat: 1, seq: s.seq, rt: 5000 }]);
  });

  it("a bot flips on its turn when there is nothing to ring", () => {
    const s0 = start(2);
    const s = { ...arranged(s0, [[card(0, 1)], []]), turn: 1 };
    const acts = runBots(s, T0 + INTRO_MS + 1200, new Map([[1, 5]]), createBotMemory(), () => 0.5);
    expect(acts).toEqual([{ type: "flip", seat: 1 }]);
  });

  it.each([
    [2, "classic"],
    [4, "classic"],
    [6, "classic"],
    [3, "monkey"],
    [5, "monkey"],
  ] as [number, Mode][])("%i bots (%s) play to the end, cards conserved", (n, mode) => {
    for (const seed of [1, 2]) {
      const { s } = all(n, mode, 5, seed);
      expect(s.phase).toBe("finished");
      expect(s.ranking).toHaveLength(n);
      expect(new Set(s.ranking).size).toBe(n);
      const details = fruitBellDetails(s, s.ranking![0], 1);
      expect(details.wins).toBe(1);
    }
  });

  it("time-limited bot game ends by time", () => {
    const { s, ms } = all(4, "classic", 3, 5, 3);
    expect(s.phase).toBe("finished");
    expect(ms).toBeLessThanOrEqual(INTRO_MS + 3 * 60_000 + 3000);
  });

  it("a faster bot beats a slower one most of the time", () => {
    let wins = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const rng = seededRng(seed * 13);
      let s = createGame({ playerCount: 2, mode: "classic", timeLimit: 3, seed, now: T0, rng: seededRng(seed) });
      const bots = new Map([
        [0, 10],
        [1, 1],
      ]);
      const mem = createBotMemory();
      let now = T0;
      while (s.phase !== "finished") {
        now += 20;
        s = tick(s, now);
        for (const a of runBots(s, now, bots, mem, rng)) s = applyAction(s, a, now);
      }
      if (s.ranking![0] === 0) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(10);
  });
});
