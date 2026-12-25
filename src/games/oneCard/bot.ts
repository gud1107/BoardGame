import { randomMoveChance, type BotLevel } from "@/games/shared/bot/botDifficulty";
import { attackPower, fullDeck, isJoker, rankOf, suitOf } from "./cards";
import { activeSeats, canPlay, effectOf, legalCards, nextAfter, topCard, type EngineAction, type GameState, type PlayEffect, type Seat } from "./engine";

/**
 * 원카드 bots. A bot reads only what a player at the table could: its own
 * hand, every player's card count, the discard pile and the public log (who
 * drew when which suit was asked for). Hidden hands and the deck order are
 * never read, so the same bot runs on the server (full state) and in a view.
 *
 * Each legal play gets a score: shed cards, keep attack cards / jokers / 7s
 * for defence while the hand is big, spend them when the next player is about
 * to go out, chain K into another card, steer to the suit the bot holds most,
 * and (Lv.3+) deny the next player — the chance they can follow, from card
 * counting over the unseen cards and (Lv.6+) suits they were seen lacking.
 * Level-scaled Gumbel noise and a random-move chance keep low levels human.
 *
 * 원카드 window: the bot down to one card calls with CALL_CHANCE[level]; other
 * bots try to catch with CATCH_CHANCE[level]. Decisions are hashed from the
 * turn so a bot doesn't change its mind between polls.
 */

type Rng = () => number;

/** chance the bot remembers to shout 원카드 (index = level − 1) */
export const CALL_CHANCE = [0.55, 0.62, 0.7, 0.77, 0.83, 0.88, 0.92, 0.95, 0.98, 1];
/** chance the bot notices someone else forgot and presses 잡았다 */
export const CATCH_CHANCE = [0.12, 0.2, 0.28, 0.36, 0.44, 0.52, 0.6, 0.68, 0.76, 0.84];
/** Gumbel-noise temperature on play scores */
export const BOT_TEMPERATURE = [1.3, 1.0, 0.75, 0.55, 0.4, 0.28, 0.18, 0.11, 0.06, 0.03];
/** weight on "the next player can follow this" (card counting) */
export const DENIAL_WEIGHT = [0, 0, 0.25, 0.45, 0.65, 0.85, 1.0, 1.15, 2.2, 2.6];
/** Lv.6+ remember which suit a player was seen lacking */
const VOID_LEVEL = 6;
/** Lv.4+ hold specials back while the hand is big */
const SAVE_LEVEL = 4;

const lvIdx = (level: number) => Math.min(10, Math.max(1, Math.round(level))) - 1;

/** Deterministic [0,1) hash so a bot keeps the same 원카드 decision while the window is open. */
export function h01(a: number, b: number, c: number): number {
  let x = (Math.imul(a + 1, 73856093) ^ Math.imul(b + 7, 19349663) ^ Math.imul(c + 13, 83492791)) | 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

function gumbel(rng: Rng): number {
  const u = Math.min(1 - 1e-9, Math.max(1e-9, rng()));
  return -Math.log(-Math.log(u));
}

// ───────────────────────── 원카드 window ─────────────────────────

/** Would this bot act in the open window (call for itself, or catch someone)? */
export function wantsToReact(s: GameState, seat: Seat, level: number): boolean {
  const c = s.call;
  if (!c || c.passed.includes(seat)) return false;
  const i = lvIdx(level);
  if (seat === c.seat) return h01(s.turns, seat, 11) < CALL_CHANCE[i];
  return h01(s.turns, seat, 29) < CATCH_CHANCE[i];
}

/**
 * The bot seat that should move next, or null. In the 원카드 window the caller
 * goes first (it knows), then the others in a per-turn shuffled order; each
 * either reacts or lets it pass (DECLINE), one at a time.
 */
export function pendingBotSeat(s: GameState, bots: ReadonlySet<number>): Seat | null {
  if (s.phase === "play") return bots.has(s.turn) ? s.turn : null;
  if (s.phase !== "call" || !s.call) return null;
  const c = s.call;
  const others = activeSeats(s)
    .filter((x) => x !== c.seat)
    .sort((a, b) => h01(s.turns, a, 5) - h01(s.turns, b, 5));
  for (const seat of [c.seat, ...others]) if (bots.has(seat) && !c.passed.includes(seat)) return seat;
  return null;
}

export function botHasWork(s: GameState, seat: Seat): boolean {
  if (s.phase === "play") return s.turn === seat;
  return s.phase === "call" && !!s.call && !s.call.passed.includes(seat) && activeSeats(s).includes(seat);
}

// ───────────────────────── reading the table ─────────────────────────

export interface TableRead {
  /** cards the bot can't see anywhere (other hands + deck) */
  unseen: number[];
  /** void[seat] = { suit, strength } — suit the seat was seen lacking, fading as they draw */
  voids: ({ suit: number; strength: number } | null)[];
}

export function readTable(s: GameState, seat: Seat, level: number): TableRead {
  const seen = new Set<number>([...s.hands[seat], ...s.discard]);
  const unseen = fullDeck(s.options.jokers).filter((c) => !seen.has(c));
  const voids: TableRead["voids"] = Array(s.seatCount).fill(null);
  if (level >= VOID_LEVEL) {
    // chronological pass over the public log
    for (let i = s.log.length - 1; i >= 0; i--) {
      const r = s.log[i];
      if (r.seat === seat) continue;
      if (r.kind === "draw") {
        const v = voids[r.seat];
        if ((r.reason === "noplay" || r.reason === "timeout") && r.suit !== null && r.suit !== undefined) voids[r.seat] = { suit: r.suit, strength: 0.9 };
        else if (v) v.strength *= Math.pow(0.72, r.count ?? 1);
      } else if (r.kind === "play" && r.card !== undefined) {
        const v = voids[r.seat];
        if (v && suitOf(r.card) === v.suit) voids[r.seat] = null;
      }
    }
  }
  return { unseen, voids };
}

/** Chance `who` (holding `h` cards) can follow the table `t`. */
export function followChance(t: Pick<GameState, "discard" | "suit" | "pending" | "attackPower">, h: number, unseen: number[], voidSuit: { suit: number; strength: number } | null): number {
  if (h <= 0 || unseen.length === 0) return 0;
  let match = 0;
  for (const c of unseen) {
    if (!canPlay(t, c)) continue;
    // a suit they were seen lacking only counts by how much the memory has faded
    if (voidSuit && suitOf(c) === voidSuit.suit && !isJoker(c) && rankOf(c) !== rankOf(topCard(t))) match += 1 - voidSuit.strength;
    else match += 1;
  }
  const f = Math.min(1, match / unseen.length);
  return 1 - Math.pow(1 - f, h);
}

// ───────────────────────── scoring ─────────────────────────

export interface Candidate {
  action: EngineAction;
  score: number;
}

const SUITS = [0, 1, 2, 3];

/** Every option the bot weighs on its turn, scored (higher = better). */
export function candidates(s: GameState, seat: Seat, level: number): Candidate[] {
  const i = lvIdx(level);
  const hand = s.hands[seat];
  const read = readTable(s, seat, level);
  const legal = legalCards(s, seat);
  const out: Candidate[] = [];
  const handOf = (x: Seat) => s.hands[x]?.length ?? 0;
  const denial = DENIAL_WEIGHT[i];
  const saving = level >= SAVE_LEVEL;

  for (const card of legal) {
    const effect = effectOf(s, card);
    const after = hand.filter((c, k) => k !== hand.indexOf(card));
    const k = after.length;
    const suits = rankOf(card) === 7 && effect === "change" ? SUITS : [isJoker(card) ? -1 : suitOf(card)];
    for (const suitChoice of suits) {
      const action: EngineAction = { type: "PLAY", seat, stage: s.stage, card, ...(effect === "change" ? { suit: suitChoice } : {}) };
      if (k === 0) {
        out.push({ action, score: 100 });
        continue;
      }
      const p = attackPower(card);
      const pendingAfter = effect === "attack" ? p : effect === "counter" ? s.pending + p : 0;
      const table = {
        discard: [...s.discard, card],
        suit: isJoker(card) ? null : effect === "change" ? suitChoice : suitOf(card),
        pending: pendingAfter,
        attackPower: pendingAfter > 0 ? p : 0,
      };
      const { next } = nextAfter(s, seat, effect);
      const hNext = next === seat ? 0 : handOf(next);
      const danger = hNext <= 1 ? 2.2 : hNext <= 2 ? 1.4 : hNext <= 3 ? 0.6 : 0;
      let score = 1;

      if (effect === "counter" || effect === "block") {
        // dodging the stack is worth more the bigger it is
        score = 2 + s.pending * 0.25 + (effect === "block" ? 0.4 : 0) + danger * 0.3 - (isJoker(card) ? 0.3 : 0) - (p - s.attackPower) * 0.08;
      } else if (effect === "attack") {
        const keep = saving && k >= 4 ? 0.5 + p * 0.09 + (isJoker(card) ? 0.35 : 0) : 0.1;
        score += danger * (p / 3) - keep;
      } else if (effect === "change") {
        score += saving && k >= 3 ? -0.45 : 0.15;
        const hold = after.filter((c) => suitOf(c) === suitChoice).length;
        score += hold * 0.3;
        if (read.voids[next]?.suit === suitChoice) score += 0.6 * read.voids[next]!.strength;
      } else if (effect === "skip") {
        score += hNext <= 2 ? 0.9 : 0.05;
      } else if (effect === "reverse") {
        const { next: prevSeat } = nextAfter({ ...s, dir: s.dir === 1 ? -1 : 1 }, seat, "normal");
        score += handOf(prevSeat) > hNext ? 0.4 : hNext <= 2 ? 0.6 : -0.05;
      } else if (effect === "again") {
        const follow = after.some((c) => canPlay(table, c));
        score += follow ? 0.75 : -0.35;
      }

      // keep the suit I can follow myself
      if (effect !== "change" && table.suit !== null) score += 0.12 * after.filter((c) => suitOf(c) === table.suit || rankOf(c) === rankOf(card)).length;
      // a joker or 7 is the best last card — spend the other one first
      if (k === 1 && (isJoker(after[0]) || rankOf(after[0]) === 7)) score += 0.7;
      if (k === 1 && canPlay(table, after[0]) && next === seat) score += 1.5;
      // card counting: how likely the next player follows (worse near their finish)
      if (denial > 0 && next !== seat && hNext <= 2) {
        const fc = followChance(table, hNext, read.unseen, level >= VOID_LEVEL ? read.voids[next] : null);
        score -= denial * fc * (hNext <= 2 ? 1.6 : 1);
      }
      out.push({ action, score });
    }
  }

  // drawing: taking the stack or one card
  const drawScore = s.pending > 0 ? -0.35 * s.pending : legal.length > 0 ? -2.5 : 0;
  out.push({ action: { type: "DRAW", seat, stage: s.stage }, score: drawScore });
  return out;
}

export function chooseBotAction(state: GameState, seat: Seat, level: BotLevel | number, rng: Rng = Math.random): EngineAction | null {
  if (state.phase === "call") {
    if (!botHasWork(state, seat)) return null;
    const c = state.call!;
    if (!wantsToReact(state, seat, level)) return { type: "DECLINE", seat, stage: state.stage };
    return { type: seat === c.seat ? "CALL" : "CATCH", seat, stage: state.stage };
  }
  if (state.phase !== "play" || state.turn !== seat) return null;
  const list = candidates(state, seat, level);
  const plays = list.filter((c) => c.action.type === "PLAY");
  // the random slip only picks among cards (nobody draws when they could win)
  if (plays.length > 0 && !plays.some((c) => c.score >= 100) && rng() < randomMoveChance(Math.round(level) as BotLevel)) {
    return plays[Math.floor(rng() * plays.length)].action;
  }
  const t = BOT_TEMPERATURE[lvIdx(level)];
  let best = list[0];
  let bestScore = -Infinity;
  for (const c of list) {
    const sc = c.score + t * gumbel(rng);
    if (sc > bestScore) {
      bestScore = sc;
      best = c;
    }
  }
  return best.action;
}

/** For tests: the effect the bot's chosen card would have. */
export function effectOfAction(s: GameState, a: EngineAction | null): PlayEffect | "draw" | null {
  if (!a) return null;
  if (a.type === "DRAW") return "draw";
  if (a.type === "PLAY") return effectOf(s, a.card);
  return null;
}
