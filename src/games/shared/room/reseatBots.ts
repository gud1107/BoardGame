/**
 * True once every seat up to `target` is held by exactly one human or bot.
 *
 * Counting heads isn't enough: two guests opening the invite at the same
 * instant don't see each other's presence yet and grab the same seat, so the
 * head count says "full" while a seat is still empty. Starting then hands
 * the match a phantom seat — the second guest shows up as "연결이 끊겼어요"
 * with an AI-takeover vote the moment the game begins (reproduced on prod in
 * coup). Waiting lets the seat-conflict self-heal move the later one first.
 */
export function distinctSeatsFilled(humanSeats: readonly number[], botSeats: readonly number[], target: number): boolean {
  const all = [...humanSeats, ...botSeats];
  const distinct = new Set(all).size;
  return distinct === all.length && distinct >= target;
}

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
