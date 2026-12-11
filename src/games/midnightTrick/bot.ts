import { choosePlay, estimateTricks, handSize, legalCards, pendingSeats, toppingOf, type EngineAction, type SeatIndex, type TrickState } from "./engine";

/**
 * 야식 트릭 bots. Bids come from the shared hand estimate (`estimateTricks`),
 * blurred by noise that shrinks with level; play uses the shared chase/duck
 * policy (`choosePlay`). Low levels sometimes play a random legal card and
 * forget whether they still need tricks.
 */

type Rng = () => number;

export function chooseBotAction(state: TrickState, seat: SeatIndex, level: number, rng: Rng = Math.random): EngineAction | null {
  if (!pendingSeats(state).includes(seat)) return null;
  const lv = Math.max(1, Math.min(10, Math.round(level)));
  if (state.phase === "bid") {
    const est = estimateTricks(state.hands[seat], toppingOf(state), state.playerCount);
    const noise = (10 - lv) * 0.22;
    const raw = est + (rng() - 0.5) * 2 * noise;
    const bid = Math.max(0, Math.min(handSize(state.round), Math.round(raw)));
    return { type: "bid", seat, step: state.step, bid };
  }
  const legal = legalCards(state, seat);
  if (!legal.length) return null;
  const sloppy = lv <= 2 ? (lv === 1 ? 0.55 : 0.3) : lv <= 5 ? 0.12 * (6 - lv) / 3 : 0;
  if (rng() < sloppy) return { type: "play", seat, step: state.step, cardId: legal[Math.floor(rng() * legal.length)].id };
  return { type: "play", seat, step: state.step, cardId: choosePlay(state, seat).id };
}
