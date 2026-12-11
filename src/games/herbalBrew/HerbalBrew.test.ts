import { describe, expect, it } from "vitest";
import {
  applyAction,
  atRisk,
  brewingSeats,
  brewView,
  computeRankings,
  expectedGain,
  overChance,
  pendingSeats,
  potencySteps,
  rawPotency,
  recipeMet,
  shopLegal,
  startGame,
  STARTER_BAG,
  TOX_LIMIT,
  toxOf,
  TUNING,
  type GameState,
  type Herb,
} from "./engine";
import { chooseBotAction } from "./bot";
import { brewSecure } from "./secure";
import { herbalBrewStats } from "./stats";
import { playOut } from "./selfPlay";
import { brewSoundCuesFor } from "./herbalBrewSound";

const P = (v: number): Herb => ({ k: "poison", v });
const choose = (s: GameState, seat: number, draw: boolean) => applyAction(s, { type: "CHOOSE", seat, stage: s.stage, draw });
/** Puts a seat into a hand-made brewing position (test helper). */
function rig(s: GameState, seat: number, pot: Herb[], remaining: Herb[]): GameState {
  const next = { ...s, pots: s.pots.map((p, i) => (i === seat ? pot : p)), remaining: s.remaining.map((r, i) => (i === seat ? remaining : r)), status: [...s.status] };
  next.status[seat] = "brewing";
  return next;
}

describe("herb maths", () => {
  it("potency: 영지 copies the previous herb +2 (min 3), 인삼 grows with each earlier 인삼", () => {
    expect(potencySteps([{ k: "ginger" }, { k: "reishi" }])).toEqual([2, 4]);
    expect(potencySteps([{ k: "reishi" }])).toEqual([3]);
    expect(potencySteps([P(2), { k: "reishi" }])).toEqual([0, 3]);
    expect(potencySteps([{ k: "ginseng" }, { k: "jujube" }, { k: "ginseng" }, { k: "ginseng" }])).toEqual([4, 1, 6, 8]);
    expect(rawPotency([{ k: "aconite" }, { k: "honey" }], 2)).toBe(TUNING.potency.aconite + 1 + 2);
  });

  it("toxicity: 독초 value, 부자 +2, 감초 −1; risk only when a remaining herb could push it over", () => {
    expect(toxOf([P(3), { k: "aconite" }, { k: "licorice" }])).toBe(4);
    expect(atRisk([P(3)], [P(3), P(1)])).toBe(false); // 4 + 3 = 7, not over
    expect(atRisk([P(3)], [P(3), P(2)])).toBe(true);
    expect(overChance([P(3), { k: "ginger" }], [P(3), P(2)])).toBe(0.5);
    expect(expectedGain([P(3), { k: "ginger" }], [P(3), P(2)])).toBe(2);
  });

  it("recipes", () => {
    expect(recipeMet("jujube", [{ k: "jujube" }, { k: "jujube" }, { k: "jujube" }], 3)).toBe(true);
    expect(recipeMet("edge", [P(3), P(3)], 0)).toBe(true);
    expect(recipeMet("edge", [P(3), P(2)], 0)).toBe(false);
    expect(recipeMet("variety", [{ k: "jujube" }, { k: "ginger" }, { k: "licorice" }, { k: "honey" }, { k: "reishi" }], 9)).toBe(true);
    expect(recipeMet("bigpot", Array(9).fill(P(1)), 0)).toBe(true);
    expect(recipeMet("strong", [], 16)).toBe(true);
  });
});

describe("setup", () => {
  it("starter pouch, automatic safe draws, then everyone at risk is asked", () => {
    const s = startGame(4, 1);
    expect(s.day).toBe(1);
    expect(s.bags.every((b) => b.length === STARTER_BAG.length)).toBe(true);
    expect(s.phase).toBe("brew");
    for (let seat = 0; seat < 4; seat++) {
      // auto-drawing stops exactly where the next herb could boil the pot over
      expect(s.pots[seat].length + s.remaining[seat].length).toBe(STARTER_BAG.length);
      if (s.status[seat] === "brewing") expect(atRisk(s.remaining[seat], s.pots[seat])).toBe(true);
      expect(toxOf(s.pots[seat])).toBeLessThanOrEqual(TOX_LIMIT);
    }
    expect(pendingSeats(s)).toEqual(brewingSeats(s));
    expect(s.recipes.length).toBe(6);
    expect(["jujube", "edge", "bigpot"]).toContain(s.recipes[0]);
    expect(new Set(s.recipes).size).toBe(6);
  });

  it("same seed → same game; options are clamped", () => {
    expect(startGame(3, 9).remaining).toEqual(startGame(3, 9).remaining);
    const s = startGame(12, 1, { days: 5 as 6, chooseSeconds: 99 as 15 });
    expect(s.seatCount).toBe(8);
    expect(s.options).toEqual({ days: 6, chooseSeconds: 15 });
    expect(startGame(3, 1, { days: 4 }).recipes.length).toBe(4);
  });
});

describe("brewing", () => {
  it("🥄 draws one herb, 🔥 stops; a pot that goes over 7 boils over", () => {
    let s = startGame(2, 2);
    s = rig(s, 0, [P(3), P(3)], [P(2), { k: "ginger" }]);
    s = rig(s, 1, [P(3), P(2)], [{ k: "ginger" }, P(3)]);
    s = { ...s, submitted: [false, false] };
    s = choose(s, 0, true);
    s = choose(s, 1, false);
    expect(s.pots[0].length).toBe(3);
    expect(s.status[0]).toBe("over"); // 3+3+2 = 8
    expect(s.last?.over).toEqual([0]);
    expect(s.last?.stopped).toEqual([1]);
    // nobody brewing → day settled, shop open
    expect(s.phase).toBe("shop");
    const day = s.history[0];
    expect(day.seats[0].over).toBe(true);
    expect(day.seats[0].potency).toBe(0);
  });

  it("boiling over halves ⭐ but pays 🪙 from the full pot; best brew and recipe go to clean pots only", () => {
    let s = startGame(2, 5);
    const big: Herb[] = [{ k: "aconite" }, { k: "aconite" }, { k: "ginger" }, { k: "ginger" }]; // potency 20, tox 4
    s = rig(s, 0, [...big, P(3)], [P(1)]); // tox 7, safe? 1 more → 8: at risk
    s = rig(s, 1, [{ k: "ginger" }], [P(3)]);
    s = { ...s, submitted: [false, false], fame: [0, 0], coins: [0, 0], broth: [0, 0], recipes: ["edge", ...s.recipes.slice(1)] };
    s = choose(s, 0, true); // draws ☠️1 → tox 8 → over
    s = choose(s, 1, false);
    const [a, b] = s.history[0].seats;
    expect(a.over).toBe(true);
    expect(a.potency).toBe(10);
    expect(a.fame).toBe(5);
    expect(a.coins).toBe(10);
    expect(a.recipe).toBe(false);
    expect(b.best).toBe(true);
    expect(b.fame).toBe(1 + TUNING.bestBonus);
  });

  it("a safe pot keeps drawing on its own; an empty pouch turns the fire off", () => {
    let s = startGame(2, 3);
    s = rig(s, 0, [P(3)], [{ k: "ginger" }, { k: "honey" }, P(3)]);
    s = rig(s, 1, [P(3), P(3)], [P(3)]);
    s = { ...s, submitted: [false, false] };
    s = choose(s, 1, true); // seat 1 boils over, seat 0 still pending
    s = choose(s, 0, true);
    expect(s.status[1]).toBe("over");
    // seat 0 drew its ginger; with 독기 3 the ☠️3 can no longer boil it over, so it auto-draws the rest
    expect(s.remaining[0].length).toBe(0);
    expect(s.status[0]).toBe("done");
  });

  it("timeouts turn the fire off and count as idle; stale actions are ignored", () => {
    const s = startGame(3, 4);
    const pend = pendingSeats(s);
    const t = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    for (const seat of pend) {
      expect(t.idleStreak[seat]).toBe(1);
      expect(t.status[seat]).toBe("done");
    }
    expect(applyAction(t, { type: "TIMEOUT", stage: s.stage })).toBe(t);
  });
});

describe("shop", () => {
  it("≤2 different market herbs within budget; bought herbs join the pouch next day", () => {
    let s = startGame(2, 6);
    s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    while (s.phase === "brew") s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    expect(s.phase).toBe("shop");
    s = { ...s, coins: [11, 1] };
    expect(shopLegal(s, 0, ["ginseng", "ginger"])).toBe(true);
    expect(shopLegal(s, 0, ["ginseng", "ginseng"])).toBe(false);
    expect(shopLegal(s, 0, ["ginseng", "reishi"])).toBe(false);
    expect(shopLegal(s, 0, ["poison"])).toBe(false);
    expect(shopLegal(s, 0, ["a", "b", "c"])).toBe(false);
    expect(shopLegal(s, 1, ["ginger"])).toBe(false);
    s = applyAction(s, { type: "SHOP", seat: 0, stage: s.stage, items: ["ginseng", "ginger"] });
    expect(brewView(s, 1).buys[0]).toEqual([]); // others only see "has bought"
    s = applyAction(s, { type: "SHOP", seat: 1, stage: s.stage, items: [] });
    expect(s.day).toBe(2);
    expect(s.coins[0]).toBe(11 - 7 - 2);
    expect(s.bags[0].length).toBe(STARTER_BAG.length + 2);
    expect(s.boughtLog[0]).toEqual([["ginseng", "ginger"], []]);
  });

  it("밑국물: a seat far behind starts the day with extra potency", () => {
    let s = startGame(2, 7);
    while (s.phase === "brew") s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    s = { ...s, fame: [20, 0] };
    s = applyAction(s, { type: "TIMEOUT", stage: s.stage });
    expect(s.broth).toEqual([0, Math.min(TUNING.brothMax, Math.floor(20 / TUNING.brothPer))]);
  });
});

describe("views, bots, secure, stats", () => {
  it("brewView hides the rng, pouch order and others' choices", () => {
    let s = startGame(3, 8);
    const seat = pendingSeats(s)[0];
    if (seat !== undefined) s = choose(s, seat, true);
    const v = brewView(s, 1);
    expect(v.seed).toBe(0);
    expect(v.rng).toBe(0);
    expect(v.viewer).toBe(1);
    for (let i = 0; i < 3; i++) {
      expect([...v.remaining[i]].map((h) => h.k + (h.v ?? "")).sort()).toEqual([...s.remaining[i]].map((h) => h.k + (h.v ?? "")).sort());
      if (i !== 1) expect(v.choices[i]).toBeNull();
    }
  });

  it("bots decide from a view and only ever make legal moves", () => {
    const s = startGame(4, 9);
    const seat = pendingSeats(s)[0];
    const a = chooseBotAction(brewView(s, seat), seat, 7, () => 0.5);
    expect(a).not.toBeNull();
    expect(applyAction(s, a!)).not.toBe(s);
  });

  it("secure parser keeps only well-formed client actions", () => {
    const s = startGame(2, 10);
    expect(brewSecure.clientAction(s, 0, { type: "CHOOSE", stage: 3, draw: true })).toEqual({ type: "CHOOSE", seat: 0, stage: 3, draw: true });
    expect(brewSecure.clientAction(s, 0, { type: "CHOOSE", stage: 3, draw: "yes" })).toBeNull();
    expect(brewSecure.clientAction(s, 0, { type: "SHOP", stage: 3, items: ["ginger"] })).toEqual({ type: "SHOP", seat: 0, stage: 3, items: ["ginger"] });
    expect(brewSecure.clientAction(s, 0, { type: "SHOP", stage: 3, items: ["a", "b", "c"] })).toBeNull();
    expect(brewSecure.clientAction(s, 0, { type: "TIMEOUT", stage: 3 })).toBeNull();
    expect(brewSecure.clientAction(s, 9, { type: "CHOOSE", stage: 3, draw: true })).toBeNull();
  });

  it.each([2, 3, 5, 8])("%ip all-bot games finish with ranks, coin bonus and stats", (n) => {
    const { state } = playOut(Array.from({ length: n }, (_, i) => 1 + ((i * 3) % 10)), 100 + n);
    expect(state.phase).toBe("ended");
    expect(state.history.length).toBe(6);
    expect(state.boughtLog.length).toBe(5);
    const ranks = computeRankings(state);
    expect(ranks.length).toBe(n);
    expect(state.outcome?.winners.length).toBeGreaterThan(0);
    for (let seat = 0; seat < n; seat++) {
      const fromDays = state.history.reduce((a, h) => a + h.seats[seat].fame, 0);
      expect(state.fame[seat]).toBe(fromDays + Math.floor(state.coins[seat] / TUNING.coinsPerFame));
      const st = herbalBrewStats(state, seat);
      expect(st.maxScore).toBe(state.fame[seat]);
      expect(st[`wins_${n}p`]).toBe(state.outcome!.winners.includes(seat) ? 1 : 0);
    }
  });

  it("4-day games end after 4 days and 3 markets", () => {
    const { state } = playOut([8, 8, 8], 55, { days: 4 });
    expect(state.history.length).toBe(4);
    expect(state.boughtLog.length).toBe(3);
  });

  it("sound: my boil-over plays the boil-over cue, the last day plays the fanfare", () => {
    let s = startGame(2, 2);
    s = rig(s, 0, [P(3), P(3)], [P(2)]);
    s = rig(s, 1, [P(3), P(2)], [P(3)]);
    s = { ...s, submitted: [false, false] };
    const before = s;
    s = choose(s, 0, true);
    s = choose(s, 1, false);
    expect(brewSoundCuesFor(0)(before, s)).toContain("over");
    const { state } = playOut([5, 5], 3);
    expect(brewSoundCuesFor(0)({ ...state, phase: "brew", stage: state.stage - 1 }, state)).toContain("victory");
  });
});
