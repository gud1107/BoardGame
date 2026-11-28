/**
 * Where the host's bots sit once humans have claimed seats.
 *
 * A guest picks its seat before it has heard the host's bot roster, so it
 * often lands on a seat a bot is holding. The host used to just drop that
 * bot — which left a 3/4 room (host + 2 bots) at 3/4 after a human joined,
 * never auto-starting, with the guest's screen counting a phantom 4/4.
 *
 * Now, while the room is still waiting, a bot whose seat a human took moves
 * to the lowest free seat (below `seatCount`), so a human arriving always
 * adds a head. Only when no seat is free — or mid-match, where a human taking
 * a bot's seat means reclaiming it — is the bot dropped.
 *
 * `from[i]` is the index in the original roster of the bot now at
 * `seats[i]`, so callers can carry levels/colorways along.
 */
export function reseatBots<S extends number>(
  botSeats: readonly S[],
  humanSeats: readonly number[],
  seatCount: number,
  canMove: boolean,
): { changed: boolean; seats: S[]; from: number[] } {
  const humans = new Set<number>(humanSeats);
  const held = new Set<number>(botSeats.filter((s) => !humans.has(s)));
  const seats: S[] = [];
  const from: number[] = [];
  botSeats.forEach((s, i) => {
    if (!humans.has(s)) {
      seats.push(s);
      from.push(i);
      return;
    }
    if (!canMove) return;
    let free = 0;
    while (free < seatCount && (humans.has(free) || held.has(free))) free++;
    if (free >= seatCount) return;
    held.add(free);
    seats.push(free as S);
    from.push(i);
  });
  const changed = seats.length !== botSeats.length || seats.some((s, i) => s !== botSeats[from[i]] || from[i] !== i);
  return { changed, seats, from };
}
