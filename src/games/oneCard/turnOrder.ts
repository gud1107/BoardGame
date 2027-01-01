import { nextActive, type GameState, type Rec, type Seat } from "./engine";

type OrderState = Pick<GameState, "seatCount" | "out" | "broke" | "dir" | "turn">;

/** Every seat still in, in the order they move if nobody plays a J, Q or K: [now, next, …]. */
export function turnOrder(s: OrderState): Seat[] {
  const order: Seat[] = [s.turn];
  for (let seat = nextActive(s, s.turn); seat !== s.turn && order.length < s.seatCount; seat = nextActive(s, seat)) order.push(seat);
  return order;
}

/** The player a J jumped over (null for any other record). */
export function jumpedSeat(s: OrderState, r: Rec): Seat | null {
  return r.kind === "play" && r.effect === "skip" ? nextActive(s, r.seat) : null;
}

/**
 * Where each seat sits around the table, in % of the table box. Index 0 is the
 * viewer (bottom middle); the rest follow clockwise, so seat numbers going up
 * (dir = 1) always read as clockwise on screen.
 */
const SLOTS: Record<number, [number, number][]> = {
  2: [[50, 12]],
  3: [[14, 30], [86, 30]],
  4: [[14, 46], [50, 12], [86, 46]],
  5: [[14, 56], [27, 12], [73, 12], [86, 56]],
  6: [[14, 56], [16, 12], [50, 12], [84, 12], [86, 56]],
  7: [[14, 68], [14, 38], [32, 12], [68, 12], [86, 38], [86, 68]],
  8: [[14, 70], [14, 41], [16, 12], [50, 12], [84, 12], [86, 41], [86, 70]],
};
export const MY_SLOT: [number, number] = [50, 90];

export function seatSlot(seatCount: number, me: Seat, seat: Seat): { x: number; y: number } {
  const k = (((seat - me) % seatCount) + seatCount) % seatCount;
  const [x, y] = k === 0 ? MY_SLOT : (SLOTS[seatCount]?.[k - 1] ?? [50, 12]);
  return { x, y };
}

/**
 * The arrow between two seats, on the oval around the table: its spot (%) and
 * its heading in degrees for a table `w`×`h` px (0 = pointing right).
 */
export function arrowBetween(a: { x: number; y: number }, b: { x: number; y: number }, dir: 1 | -1, w: number, h: number): { x: number; y: number; deg: number } {
  const RX = 37;
  const RY = 39;
  const angle = (p: { x: number; y: number }) => Math.atan2((p.y - 50) / RY, (p.x - 50) / RX);
  const from = angle(a);
  const TAU = Math.PI * 2;
  // y grows downward, so a growing angle is clockwise on screen
  let span = (((angle(b) - from) * dir) % TAU + TAU) % TAU;
  if (span < 1e-6) span = TAU;
  const mid = from + (dir * span) / 2;
  const dx = -Math.sin(mid) * RX * w * dir;
  const dy = Math.cos(mid) * RY * h * dir;
  return { x: 50 + RX * Math.cos(mid), y: 50 + RY * Math.sin(mid), deg: (Math.atan2(dy, dx) * 180) / Math.PI };
}
