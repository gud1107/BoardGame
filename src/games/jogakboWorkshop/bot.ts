import { bestCol, legalCols, pendingSeats, planStep, planToAction, takeOptions, type EngineAction, type JogakboState, type SeatIndex } from "./engine";

/**
 * 조각보 공방 bots. Strong levels follow the shared turn plan (`planStep`:
 * the best-valued take, then the best cell to sew). Lower levels often
 * pick among the top few takes or a random one, and sew into a random
 * legal cell instead of the best.
 */

type Rng = () => number;

export function chooseBotAction(state: JogakboState, seat: SeatIndex, level: number, rng: Rng = Math.random): EngineAction | null {
  if (!pendingSeats(state).includes(seat)) return null;
  const lv = Math.max(1, Math.min(10, Math.round(level)));
  if (lv >= 8) return planToAction(state, seat, planStep(state, seat));
  const sloppy = (8 - lv) / 9; // Lv1 0.78 … Lv7 0.11
  if (state.sewing) {
    const cols = legalCols(state.players[seat].quilt, state.sewing.line, state.sewing.color);
    const col = rng() < sloppy * 0.7 ? cols[Math.floor(rng() * cols.length)] : bestCol(state.players[seat], state.sewing.line, state.sewing.color, state.commissions);
    return { type: "sew", seat, step: state.step, col };
  }
  const opts = takeOptions(state, seat);
  let pick = opts[0];
  const r = rng();
  if (r < sloppy * 0.45) pick = opts[Math.floor(rng() * opts.length)];
  else if (r < sloppy) pick = opts[Math.floor(rng() * Math.min(4, opts.length))];
  return { type: "take", seat, step: state.step, source: pick.source, color: pick.color, line: pick.line };
}
