import { describe, expect, it } from "vitest";
import { seededRng } from "@/lib/rng";
import {
  applyAction,
  canUseItems,
  computeRankings,
  currentActor,
  DEFAULT_OPTIONS,
  maxChain,
  ROUND_SHOT_LIMIT,
  setupStones,
  startGame,
  stoneCountFor,
  type AlkkagiState,
  type ItemKind,
  type Stone,
} from "./engine";
import { chooseBotItem } from "./bot";
import { ITEM_HAND_MAX, pickItem } from "./items";
import { chooseBotAction } from "./bot";
import { EDGE, firstContact, simulate, speedForPower, powerForSpeed, STONE_R } from "./physics";
import { alkkagiStatDetails } from "./stats";
import { fatalHits } from "./replay";
import { wordTier } from "./three/fxWords";

function withStones(stones: Omit<Stone, "id">[], patch: Partial<AlkkagiState> = {}, items = false): AlkkagiState {
  const s = startGame(2, 1, { items });
  return { ...s, stones: stones.map((st, id) => ({ ...st, id })), activeSeat: 0, ...patch };
}

function playOut(s: AlkkagiState, levelOf: (seat: number) => number, seed: number): AlkkagiState {
  const rng = seededRng(seed);
  for (let i = 0; i < 2000 && s.phase !== "ended"; i++) {
    if (s.phase === "roundOver") {
      s = applyAction(s, { type: "next" });
      continue;
    }
    const actor = currentActor(s)!;
    const a = chooseBotAction(s, actor, levelOf(actor), rng);
    s = a ? applyAction(s, a) : applyAction(s, { type: "timeout", seat: actor, turn: s.turn });
  }
  return s;
}

describe("physics", () => {
  it("is deterministic", () => {
    const st = setupStones(4, { stones: "many", rounds: 1, king: true }).map((s) => ({ id: s.id, x: s.x, y: s.y, r: s.king ? 0.62 : 0.46, m: s.king ? 2.2 : 1 }));
    const a = simulate(st, 0, 3.3, 14.1, true);
    const b = simulate(st, 0, 3.3, 14.1, true);
    expect(a.rest).toEqual(b.rest);
    expect(a.falls).toEqual(b.falls);
    expect(a.frames!.length).toBe(b.frames!.length);
  });

  it("head-on hit: the target takes the speed, the shooter nearly stops", () => {
    const res = simulate(
      [
        { id: 0, x: 0, y: -4, r: STONE_R, m: 1 },
        { id: 1, x: 0, y: 0, r: STONE_R, m: 1 },
      ],
      0,
      0,
      9,
    );
    const shooter = res.rest.find((r) => r.id === 0)!;
    const target = res.rest.find((r) => r.id === 1);
    expect(shooter.y).toBeLessThan(0);
    expect(shooter.y).toBeGreaterThan(-1.5);
    expect(target ? target.y : 99).toBeGreaterThan(2);
  });

  it("a hard shot drives the target off the board", () => {
    const res = simulate(
      [
        { id: 0, x: 0, y: 5, r: STONE_R, m: 1 },
        { id: 1, x: 0, y: 7.5, r: STONE_R, m: 1 },
      ],
      0,
      0,
      15,
    );
    expect(res.falls.map((f) => f.id)).toContain(1);
    expect(Math.abs(res.falls.find((f) => f.id === 1)!.y)).toBeGreaterThan(EDGE);
  });

  it("power curve round-trips and stays in range", () => {
    expect(speedForPower(0)).toBeCloseTo(1.2);
    expect(speedForPower(1)).toBeCloseTo(22);
    expect(powerForSpeed(speedForPower(0.4))).toBeCloseTo(0.4, 5);
  });

  it("aim guide finds the first stone in the way", () => {
    const st = [
      { id: 0, x: 0, y: 0, r: STONE_R, m: 1 },
      { id: 1, x: 0, y: 5, r: STONE_R, m: 1 },
      { id: 2, x: 0.3, y: 3, r: STONE_R, m: 1 },
      { id: 3, x: 3, y: 3, r: STONE_R, m: 1 },
    ];
    expect(firstContact(st, 0, 0, 1)?.id).toBe(2);
    expect(firstContact(st, 0, 0, -1)).toBeNull();
  });
});

describe("impact words (§13)", () => {
  it("only the hit that knocks a stone off is fatal", () => {
    const res = simulate(
      [
        { id: 0, x: 0, y: 2, r: STONE_R, m: 1 },
        { id: 1, x: 0, y: 5, r: STONE_R, m: 1 },
        { id: 2, x: 5, y: 0, r: STONE_R, m: 1 },
      ],
      0,
      0,
      15,
      true,
    );
    expect(res.falls.map((f) => f.id)).toEqual([1]);
    const fatal = [...fatalHits(res)];
    expect(fatal).toHaveLength(1);
    const c = res.collisions![fatal[0]];
    expect([c.a, c.b]).toContain(1);
  });

  it("쾅 only for knock-offs; hard misses top out at 딱", () => {
    expect(wordTier(1, false)).toBe(1);
    expect(wordTier(0.1, true)).toBe(2);
    expect(wordTier(0.4, false)).toBe(0);
    expect(wordTier(0.2, false)).toBeNull();
  });
});

describe("setup", () => {
  it.each([2, 3, 4])("%ip: no overlaps, all on the board", (n) => {
    for (const opt of ["few", "normal", "many"] as const) {
      const st = setupStones(n, { stones: opt, rounds: 1, king: true });
      expect(st).toHaveLength(n * stoneCountFor(n, opt));
      for (const a of st) {
        expect(Math.max(Math.abs(a.x), Math.abs(a.y))).toBeLessThan(EDGE - 1);
        for (const b of st) if (a.id < b.id) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(1.3);
      }
      for (let seat = 0; seat < n; seat++) expect(st.filter((s) => s.owner === seat && s.king)).toHaveLength(1);
    }
  });

  it("is deterministic per seed", () => {
    expect(startGame(3, 99)).toEqual(startGame(3, 99));
  });
});

describe("turns", () => {
  const lineup = (): Omit<Stone, "id">[] => [
    { owner: 0, x: 0, y: 5, king: false },
    { owner: 0, x: -5, y: -5, king: false },
    { owner: 1, x: 0, y: 7.5, king: false },
    { owner: 1, x: 5, y: -5, king: false },
  ];

  it("knocking a stone off keeps the turn (bonus)", () => {
    const s = applyAction(withStones(lineup()), { type: "flick", seat: 0, stone: 0, vx: 0, vy: 15000 });
    expect(s.lastShot!.knocked).toBe(1);
    expect(s.lastShot!.bonus).toBe(true);
    expect(s.activeSeat).toBe(0);
    expect(s.chain).toBe(1);
  });

  it("chain stops after the bonus-shot option runs out", () => {
    const base = withStones(lineup());
    const s = applyAction({ ...base, chain: maxChain(base.options) - 1 }, { type: "flick", seat: 0, stone: 0, vx: 0, vy: 15000 });
    expect(s.lastShot!.bonus).toBe(false);
    expect(s.activeSeat).toBe(1);
    expect(s.chain).toBe(0);
  });

  it("bonus-shot option: 0 turns the chain off, N allows N extra shots", () => {
    const base = withStones(lineup());
    const off = applyAction({ ...base, options: { ...base.options, bonusShots: 0 } }, { type: "flick", seat: 0, stone: 0, vx: 0, vy: 15000 });
    expect(off.lastShot!.knocked).toBe(1);
    expect(off.lastShot!.bonus).toBe(false);
    expect(off.activeSeat).toBe(1);
    const five = { ...base, options: { ...base.options, bonusShots: 5 } };
    expect(maxChain(five.options)).toBe(6);
    const s = applyAction({ ...five, chain: 4 }, { type: "flick", seat: 0, stone: 0, vx: 0, vy: 15000 });
    expect(s.lastShot!.bonus).toBe(true);
    expect(s.chain).toBe(5);
    expect(maxChain(startGame(2, 1).options)).toBe(3);
  });

  it("a miss passes the turn; wrong seat / foreign stone is ignored", () => {
    const base = withStones(lineup());
    expect(applyAction(base, { type: "flick", seat: 1, stone: 2, vx: 0, vy: -3000 })).toBe(base);
    expect(applyAction(base, { type: "flick", seat: 0, stone: 2, vx: 0, vy: -3000 })).toBe(base);
    const s = applyAction(base, { type: "flick", seat: 0, stone: 1, vx: -2000, vy: 0 });
    expect(s.activeSeat).toBe(1);
    expect(s.lastShot!.knocked).toBe(0);
  });

  it("timeout passes only the current turn", () => {
    const base = withStones(lineup());
    expect(applyAction(base, { type: "timeout", seat: 0, turn: base.turn + 3 })).toBe(base);
    const s = applyAction(base, { type: "timeout", seat: 0, turn: base.turn });
    expect(s.activeSeat).toBe(1);
    expect(s.lastPass).toEqual({ turn: base.turn, seat: 0 });
  });

  it("knocking the last enemy stone ends the round", () => {
    const s = applyAction(
      withStones([
        { owner: 0, x: 0, y: 5, king: false },
        { owner: 1, x: 0, y: 7.5, king: false },
      ]),
      { type: "flick", seat: 0, stone: 0, vx: 0, vy: 15000 },
    );
    expect(s.phase).toBe("roundOver");
    expect(s.history[0].places[0]).toBe(0);
    expect(s.scores).toEqual([1, 0]);
    const end = applyAction(s, { type: "next" });
    expect(end.phase).toBe("ended");
    expect(computeRankings(end)[0]).toEqual({ seat: 0, rank: 1 });
  });

  it("everyone out at once: the stone that stayed on longest wins", () => {
    // a heavy (king-sized) stone of seat 0 slams through seat 1 and follows it off the edge
    const s = applyAction(
      withStones([
        { owner: 0, x: 0, y: 6.5, king: true },
        { owner: 1, x: 0, y: 8.2, king: false },
      ]),
      { type: "flick", seat: 0, stone: 0, vx: 0, vy: 22000 },
    );
    expect(s.phase).toBe("roundOver");
    expect(s.stones).toHaveLength(0);
    expect(s.lastShot!.fallen).toEqual([1, 0]);
    expect(s.lastShot!.eliminated).toEqual([1, 0]);
    expect(s.history[0].places).toEqual([0, 1]);
  });

  it("king mode: losing the king surrenders the rest", () => {
    const s = applyAction(
      withStones(
        [
          { owner: 0, x: 0, y: 5, king: false },
          { owner: 1, x: 0, y: 7.5, king: true },
          { owner: 1, x: 5, y: -5, king: false },
          { owner: 0, x: -5, y: -5, king: false },
        ],
        { options: { ...DEFAULT_OPTIONS, king: true } },
      ),
      { type: "flick", seat: 0, stone: 0, vx: 0, vy: 16000 },
    );
    if (s.lastShot!.kingsDown.includes(1)) {
      expect(s.stones.some((x) => x.owner === 1)).toBe(false);
      expect(s.phase).toBe("roundOver");
      expect(alkkagiStatDetails(s, 0).kingKills).toBe(1);
    } else {
      // heavy king may survive a single hit — then nothing is surrendered
      expect(s.stones.filter((x) => x.owner === 1)).toHaveLength(2);
    }
  });

  it("shot limit ends the round by stones left", () => {
    const base = withStones(
      [
        { owner: 0, x: 0, y: 0, king: false },
        { owner: 0, x: 2, y: 0, king: false },
        { owner: 1, x: -5, y: -5, king: false },
      ],
      { roundShots: ROUND_SHOT_LIMIT - 1 },
    );
    const s = applyAction(base, { type: "flick", seat: 0, stone: 0, vx: 0, vy: 1500 });
    expect(s.phase).toBe("roundOver");
    expect(s.history[0].limitHit).toBe(true);
    expect(s.history[0].places[0]).toBe(0);
  });
});

describe("bots", { timeout: 60_000 }, () => {
  it.each([2, 3, 4])("%ip bot games finish with consistent rankings", (n) => {
    const s = playOut(startGame(n, 7 + n, { stones: "normal", rounds: 3, king: n === 3 }), (seat) => [2, 5, 8, 10][seat], 100 + n);
    expect(s.phase).toBe("ended");
    expect(s.history).toHaveLength(3);
    const r = computeRankings(s);
    expect(r).toHaveLength(n);
    expect(r[0].rank).toBe(1);
    const d = alkkagiStatDetails(s, 0);
    expect(d.shots).toBeGreaterThan(0);
  });

  it("a Lv.10 bot finds the obvious knock-off", () => {
    const st = withStones([
      { owner: 0, x: 0, y: 5, king: false },
      { owner: 0, x: -6, y: -6, king: false },
      { owner: 1, x: 0, y: 7.5, king: false },
      { owner: 1, x: 6, y: -6, king: false },
    ]);
    let hits = 0;
    const rng = seededRng(3);
    for (let i = 0; i < 10; i++) {
      const a = chooseBotAction(st, 0, 10, rng)!;
      if (applyAction(st, a).lastShot!.knocked > 0) hits++;
    }
    expect(hits).toBeGreaterThanOrEqual(8);
  });
});

describe("items (§17)", () => {
  /** 2p board with items on, seat 0 to move, holding `hand`. */
  const itemBoard = (stones: Omit<Stone, "id">[], hand: ItemKind[], patch: Partial<AlkkagiState> = {}) =>
    withStones(stones, { hands: [hand, []], itemUsed: false, armed: null, extraShot: false, ...patch }, true);

  it("off: no hands, no fences", () => {
    const s = startGame(2, 5, { items: false });
    expect(s.hands.every((h) => h.length === 0)).toBe(true);
    expect(s.stones.some((st) => st.guard)).toBe(false);
  });

  it("round start: one item each, everyone but the first player starts fenced", () => {
    for (const n of [2, 3, 4]) {
      const s = startGame(n, 40 + n);
      expect(s.hands.map((h) => h.length)).toEqual(Array(n).fill(1));
      expect(s.hands.flat()).not.toContain("revive");
      for (const st of s.stones) expect(!!st.guard).toBe(st.owner !== s.activeSeat);
    }
    expect(startGame(4, 77)).toEqual(startGame(4, 77));
  });

  it("pickItem covers every kind and never deals 🐣 when not allowed", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(pickItem(i / 200, true));
    expect(seen.size).toBe(6);
    for (let i = 0; i < 200; i++) expect(pickItem(i / 200, false)).not.toBe("revive");
  });

  it("🛡️ a fenced stone bounces back off the edge once", () => {
    const st = [
      { id: 0, x: 0, y: 5, r: STONE_R, m: 1, team: 0 },
      { id: 1, x: 0, y: 7.5, r: STONE_R, m: 1, team: 1, guard: true },
    ];
    const res = simulate(st, 0, 0, 15);
    expect(res.falls.map((f) => f.id)).not.toContain(1);
    expect(res.saved).toEqual([1]);
    const plain = simulate(st.map((s) => ({ ...s, guard: false })), 0, 0, 15);
    expect(plain.falls.map((f) => f.id)).toContain(1);
  });

  it("👻 the ghost slides through its own stones but hits the enemy", () => {
    const st = [
      { id: 0, x: 0, y: 0, r: STONE_R, m: 1, team: 0, ghost: true },
      { id: 1, x: 0, y: 2, r: STONE_R, m: 1, team: 0 },
      { id: 2, x: 0, y: 4, r: STONE_R, m: 1, team: 1 },
    ];
    const res = simulate(st, 0, 0, 12);
    const own = res.rest.find((r) => r.id === 1)!;
    expect(own.y).toBeCloseTo(2, 6);
    const foe = res.rest.find((r) => r.id === 2);
    expect(foe ? foe.y : 99).toBeGreaterThan(5);
  });

  it("💣 the bomb shoves bystanders on its first hit", () => {
    const st = [
      { id: 0, x: 0, y: 0, r: STONE_R, m: 1, team: 0, bomb: true },
      { id: 1, x: 0, y: 3, r: STONE_R, m: 1, team: 1 },
      { id: 2, x: 1.5, y: 3.4, r: STONE_R, m: 1, team: 1 },
    ];
    const res = simulate(st, 0, 0, 8);
    expect(res.burst).not.toBeNull();
    const side = res.rest.find((r) => r.id === 2);
    const quiet = simulate(st.map((s) => ({ ...s, bomb: false })), 0, 0, 8).rest.find((r) => r.id === 2)!;
    expect(side ? Math.hypot(side.x - 1.5, side.y - 3.4) : 99).toBeGreaterThan(Math.hypot(quiet.x - 1.5, quiet.y - 3.4) + 0.5);
  });

  it("one item per turn; a shot item loads the next flick and is recorded", () => {
    const s0 = itemBoard(
      [
        { owner: 0, x: 0, y: 5, king: false },
        { owner: 1, x: 0, y: 7.5, king: false },
        { owner: 1, x: -6, y: -6, king: false },
      ],
      ["iron", "guard"],
    );
    expect(canUseItems(s0, 0)).toBe(true);
    expect(applyAction(s0, { type: "item", seat: 1, item: "iron" })).toBe(s0);
    expect(applyAction(s0, { type: "item", seat: 0, item: "bomb" })).toBe(s0);
    const s1 = applyAction(s0, { type: "item", seat: 0, item: "iron" });
    expect(s1.armed).toBe("iron");
    expect(s1.hands[0]).toEqual(["guard"]);
    expect(s1.turn).toBe(s0.turn);
    expect(applyAction(s1, { type: "item", seat: 0, item: "guard" })).toBe(s1);
    const s2 = applyAction(s1, { type: "flick", seat: 0, stone: 0, vx: 0, vy: 12000 });
    expect(s2.lastShot!.armed).toBe("iron");
    expect(s2.armed).toBeNull();
  });

  it("knocked-off players draw an item (up to the hand limit)", () => {
    const s0 = itemBoard(
      [
        { owner: 0, x: 0, y: 5, king: false },
        { owner: 1, x: 0, y: 7.5, king: false },
        { owner: 1, x: -6, y: -6, king: false },
      ],
      [],
    );
    const s1 = applyAction(s0, { type: "flick", seat: 0, stone: 0, vx: 0, vy: 15000 });
    expect(s1.lastShot!.knocked).toBe(1);
    expect(s1.hands[1]).toHaveLength(1);
    expect(s1.lastShot!.gained).toEqual([1]);
    const full = applyAction({ ...s0, hands: [[], Array(ITEM_HAND_MAX).fill("guard")] }, { type: "flick", seat: 0, stone: 0, vx: 0, vy: 15000 });
    expect(full.hands[1]).toHaveLength(ITEM_HAND_MAX);
  });

  it("🛡️ fences hold through the opponent's turn and drop when mine begins", () => {
    const s0 = itemBoard(
      [
        { owner: 0, x: 0, y: 7.5, king: false },
        { owner: 1, x: 0, y: 5, king: false },
        { owner: 1, x: -6, y: -6, king: false },
      ],
      ["guard"],
    );
    const s1 = applyAction(s0, { type: "item", seat: 0, item: "guard" });
    expect(s1.stones.filter((s) => s.owner === 0).every((s) => s.guard)).toBe(true);
    // a soft shot that hits nothing passes the turn to seat 1
    const s2 = applyAction(s1, { type: "flick", seat: 0, stone: 0, vx: 1500, vy: 0 });
    expect(s2.activeSeat).toBe(1);
    expect(s2.stones.find((s) => s.id === 0)!.guard).toBe(true);
    // seat 1 drives the fenced stone into the edge: it survives
    const s3 = applyAction(s2, { type: "flick", seat: 1, stone: 1, vx: s2.stones[0].x * 1000 - 0, vy: 15000 });
    expect(s3.stones.some((s) => s.id === 0)).toBe(true);
    expect(s3.lastShot!.saved).toContain(0);
    // back to seat 0: no fence left
    const s4 = s3.activeSeat === 0 ? s3 : applyAction(s3, { type: "timeout", seat: s3.activeSeat, turn: s3.turn });
    expect(s4.activeSeat).toBe(0);
    expect(s4.stones.filter((s) => s.owner === 0).some((s) => s.guard)).toBe(false);
  });

  it("✌️ keeps the turn for one more shot", () => {
    const s0 = itemBoard(
      [
        { owner: 0, x: 0, y: -5, king: false },
        { owner: 1, x: 6, y: 6, king: false },
      ],
      ["extra"],
    );
    const s1 = applyAction(applyAction(s0, { type: "item", seat: 0, item: "extra" }), { type: "flick", seat: 0, stone: 0, vx: 1500, vy: 0 });
    expect(s1.activeSeat).toBe(0);
    expect(s1.extraShot).toBe(false);
    const s2 = applyAction(s1, { type: "flick", seat: 0, stone: 0, vx: -1500, vy: 0 });
    expect(s2.activeSeat).toBe(1);
  });

  it("🐣 brings a fallen stone back on my side, only when one has fallen", () => {
    const full = startGame(2, 9);
    const seat = full.activeSeat;
    const fresh = { ...full, hands: full.hands.map((h, s) => (s === seat ? ["revive" as ItemKind] : h)) };
    expect(applyAction(fresh, { type: "item", seat, item: "revive" })).toBe(fresh);
    const mine = fresh.stones.filter((s) => s.owner === seat);
    const lost = { ...fresh, stones: fresh.stones.filter((s) => s.id !== mine[0].id) };
    const back = applyAction(lost, { type: "item", seat, item: "revive" });
    expect(back.stones).toHaveLength(fresh.stones.length);
    expect(back.stones.some((s) => s.id === mine[0].id)).toBe(true);
    expect(back.lastItem).toMatchObject({ seat, item: "revive", stoneId: mine[0].id });
    for (const a of back.stones) for (const b of back.stones) if (a.id < b.id) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(STONE_R * 2);
  });

  it("bots use 🐣 and ✌️ right away and play out item games", () => {
    const s0 = itemBoard(
      [
        { owner: 0, x: 0, y: -5, king: false },
        { owner: 1, x: 6, y: 6, king: false },
      ],
      ["extra"],
    );
    expect(chooseBotItem(s0, 0, 10, seededRng(1))).toBe("extra");
    const s = playOut(startGame(3, 21, { stones: "normal", rounds: 3, items: true }), () => 6, 5);
    expect(s.phase).toBe("ended");
    expect((alkkagiStatDetails(s, 0).items ?? 0) + (alkkagiStatDetails(s, 1).items ?? 0) + (alkkagiStatDetails(s, 2).items ?? 0)).toBeGreaterThan(0);
  });
});
