import { claimedCharacterFor, type Character, type CoupState, type LastEvent, type SeatIndex } from "./engine";

/**
 * The public events of one turn, in order: the declaration, then any block,
 * challenge, lost card and the result. Kept on the client by diffing
 * consecutive snapshots (the engine only keeps the latest `lastEvent`), so the
 * table can show the whole "선언 → 의심/방어 → 결과" chain at once instead of
 * one bubble at a time.
 */
export interface TurnChain {
  /** Bumped every time a new declaration starts a chain (React key / replay). */
  id: number;
  steps: LastEvent[];
}

/** A chain rebuilt from the state alone (first mount, reconnect): what's still pending. */
export function seedChain(state: CoupState): TurnChain | null {
  const p = state.pendingAction;
  if (!p) return null;
  const steps: LastEvent[] = [{ type: "declare", seat: p.actorSeat, action: p.action, targetSeat: p.targetSeat }];
  if (state.pendingBlock) steps.push({ type: "block", blockerSeat: state.pendingBlock.blockerSeat, actorSeat: p.actorSeat, character: state.pendingBlock.claimedCharacter });
  const e = state.lastEvent;
  if (e && (e.type === "challengeAction" || e.type === "challengeBlock" || e.type === "influenceLost" || e.type === "cardReplaced")) steps.push(e);
  return { id: 1, steps };
}

/** The chain after `next.lastEvent` (if it is new) — a declaration starts a fresh one. */
export function advanceChain(chain: TurnChain | null, prev: CoupState, next: CoupState): TurnChain | null {
  const e = next.lastEvent;
  if (!e || e === prev.lastEvent) return chain;
  if (e.type === "declare") return { id: (chain?.id ?? 0) + 1, steps: [e] };
  if (!chain) return seedChain(next);
  return { id: chain.id, steps: [...chain.steps, ...lostBetween(prev, next, e), e] };
}

/**
 * Cards turned face up in this transition that `lastEvent` doesn't already
 * report. One reveal can run on to the action's result in a single step
 * (lose a card → card replaced → 세금 resolves), and only the result is left
 * in `lastEvent`, so the loss is read off the revealed piles instead.
 */
function lostBetween(prev: CoupState, next: CoupState, e: LastEvent): LastEvent[] {
  const out: LastEvent[] = [];
  for (const p of next.players) {
    const before = prev.players.find((x) => x.seat === p.seat)?.revealed.length ?? 0;
    for (const c of p.revealed.slice(before)) {
      if (e.type === "influenceLost" && e.seat === p.seat && e.character === c.character) continue;
      const reason = prev.pendingLoseInfluence?.seat === p.seat ? prev.pendingLoseInfluence.reason : "assassinateEffect";
      out.push({ type: "influenceLost", seat: p.seat, character: c.character, reason });
    }
  }
  return out;
}

/** Seat colours shared by the 3D table and the DOM chain panel (so a name reads the same in both). */
export const SEAT_COLORS = ["#f59e0b", "#60a5fa", "#4ade80", "#f472b6", "#a78bfa", "#22d3ee"];

export type ClaimStatus = "claim" | "true" | "bluff";

/** A character someone says they hold this turn, and what a challenge showed. */
export interface ClaimView {
  seat: SeatIndex;
  character: Character;
  role: "action" | "block";
  status: ClaimStatus;
}

/** The character claims in a chain (the actor's, then a blocker's), with challenge results. */
export function claimsOf(chain: TurnChain | null): ClaimView[] {
  if (!chain) return [];
  const out: ClaimView[] = [];
  for (const e of chain.steps) {
    if (e.type === "declare") {
      const c = claimedCharacterFor(e.action);
      if (c) out.push({ seat: e.seat, character: c, role: "action", status: "claim" });
    } else if (e.type === "block") {
      out.push({ seat: e.blockerSeat, character: e.character, role: "block", status: "claim" });
    } else if (e.type === "challengeAction") {
      const c = out.find((x) => x.role === "action");
      if (c) c.status = e.actorHadCard ? "true" : "bluff";
    } else if (e.type === "challengeBlock") {
      const c = out.find((x) => x.role === "block");
      if (c) c.status = e.blockerHadCard ? "true" : "bluff";
    }
  }
  return out;
}

/** The chain is over once the turn has passed to the next player's free choice. */
export function chainSettled(chain: TurnChain | null, state: CoupState): boolean {
  if (!chain) return true;
  if (state.pendingAction || state.pendingLoseInfluence || state.pendingExchange) return false;
  return state.phase === "action" || state.phase === "gameOver";
}
