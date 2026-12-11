import { cardValue, pendingSeats, type EngineAction, type LunchState, type SeatIndex } from "./engine";

/**
 * 도시락 가게 bots. Every level scores every card in hand with the same
 * heuristic (`cardValue`); levels differ in how much they plan for the cards
 * still to come, whether they keep a card just to deny the next seat, and how
 * much noise blurs their judgement. Lv.1 picks almost at random.
 */

type Rng = () => number;

export function chooseBotAction(state: LunchState, seat: SeatIndex, level: number, rng: Rng = Math.random): EngineAction | null {
  if (!pendingSeats(state).includes(seat)) return null;
  const hand = state.hands[seat];
  if (!hand.length) return null;
  const lv = Math.max(1, Math.min(10, Math.round(level)));
  if (lv <= 2 && rng() < (lv === 1 ? 0.6 : 0.3)) {
    return { type: "pick", seat, step: state.step, cardId: hand[Math.floor(rng() * hand.length)].id };
  }
  const opts = { lookahead: lv >= 7 ? 1 : lv >= 4 ? 0.6 : 0.2, deny: lv >= 9 ? 0.35 : lv >= 7 ? 0.15 : 0 };
  const noise = (10 - lv) * 0.7;
  let best = hand[0];
  let bestU = -Infinity;
  for (const card of hand) {
    const u = cardValue(state, seat, card, opts) + (noise ? (rng() - 0.5) * noise : 0);
    if (u > bestU) {
      bestU = u;
      best = card;
    }
  }
  return { type: "pick", seat, step: state.step, cardId: best.id };
}
