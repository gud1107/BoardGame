import { describe, expect, it } from "vitest";
import { applyAction, type Card, type CoupState, type EngineAction, type PlayerState } from "./engine";
import { advanceChain, chainSettled, claimsOf, seedChain, type TurnChain } from "./chain";

function card(id: number, character: Card["character"]): Card {
  return { id, character };
}

function makeState(): CoupState {
  const players: PlayerState[] = [
    { seat: 0, coins: 2, influence: [card(0, "duke"), card(1, "assassin")], revealed: [] },
    { seat: 1, coins: 2, influence: [card(2, "contessa"), card(3, "captain")], revealed: [] },
    { seat: 2, coins: 2, influence: [card(4, "ambassador"), card(5, "duke")], revealed: [] },
  ];
  return {
    playerCount: 3,
    players,
    deck: [card(100, "duke"), card(101, "assassin"), card(102, "captain")],
    activeSeat: 0,
    phase: "action",
    turnNumber: 1,
    pendingAction: null,
    pendingBlock: null,
    awaitingSeats: [],
    pendingLoseInfluence: null,
    pendingExchange: null,
    lastEvent: null,
    eliminationOrder: [],
    winnerSeat: null,
  };
}

/** Plays the actions, feeding every snapshot pair through `advanceChain` like the board does. */
function play(state: CoupState, actions: EngineAction[]): { state: CoupState; chain: TurnChain | null } {
  let chain = seedChain(state);
  for (const a of actions) {
    const next = applyAction(state, { seed: 1, ...a } as EngineAction);
    chain = advanceChain(chain, state, next);
    state = next;
  }
  return { state, chain };
}

describe("turn chain (선언 → 의심/방어 → 결과)", () => {
  it("a true claim survives a challenge: declare → challenge(진짜) → challenger loses → card replaced → tax", () => {
    const { state, chain } = play(makeState(), [
      { type: "declareAction", seat: 0, action: "tax" },
      { type: "challenge", seat: 1 },
      { type: "revealInfluence", seat: 1, cardId: 2 },
    ]);
    const types = chain!.steps.map((e) => e.type);
    expect(types[0]).toBe("declare");
    expect(types[1]).toBe("challengeAction");
    expect(types).toContain("influenceLost");
    expect(types.at(-1)).toBe("actionResolved");
    expect(claimsOf(chain)).toEqual([{ seat: 0, character: "duke", role: "action", status: "true" }]);
    expect(chainSettled(chain, state)).toBe(true);
  });

  it("a caught bluff is stamped 블러프 and the chain stays open until the card is lost", () => {
    const { state, chain } = play(makeState(), [
      { type: "declareAction", seat: 0, action: "exchange" },
      { type: "challenge", seat: 2 },
    ]);
    expect(claimsOf(chain)).toEqual([{ seat: 0, character: "ambassador", role: "action", status: "bluff" }]);
    expect(chainSettled(chain, state)).toBe(false);
  });

  it("a block claim gets its own card, and a challenge on it stamps only the block", () => {
    const { chain } = play(makeState(), [
      { type: "declareAction", seat: 0, action: "steal", targetSeat: 1 },
      { type: "pass", seat: 1 },
      { type: "pass", seat: 2 },
      { type: "declareBlock", seat: 1, character: "captain" },
      { type: "challenge", seat: 0 },
    ]);
    expect(claimsOf(chain)).toEqual([
      { seat: 0, character: "captain", role: "action", status: "claim" },
      { seat: 1, character: "captain", role: "block", status: "true" },
    ]);
  });

  it("a new declaration starts a fresh chain with a new id", () => {
    const first = play(makeState(), [{ type: "declareAction", seat: 0, action: "income" }]);
    expect(chainSettled(first.chain, first.state)).toBe(true);
    const second = play(first.state, [{ type: "declareAction", seat: 1, action: "foreignAid" }]);
    expect(second.chain!.steps).toHaveLength(1);
    expect(advanceChain(first.chain, first.state, applyAction(first.state, { type: "declareAction", seat: 1, action: "foreignAid" }))!.id).toBe(first.chain!.id + 1);
  });

  it("seeds a pending block from the state alone (reconnect mid-turn)", () => {
    const { state } = play(makeState(), [
      { type: "declareAction", seat: 0, action: "steal", targetSeat: 1 },
      { type: "pass", seat: 1 },
      { type: "pass", seat: 2 },
      { type: "declareBlock", seat: 1, character: "ambassador" },
    ]);
    expect(claimsOf(seedChain(state)).map((c) => `${c.role}:${c.character}:${c.status}`)).toEqual(["action:captain:claim", "block:ambassador:claim"]);
  });
});
