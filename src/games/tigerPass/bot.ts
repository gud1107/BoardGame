import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import {
  allPlays,
  canCallSmall,
  COMPASS,
  FOX,
  hasNaturalRank,
  isBomb,
  isNatural,
  nextSeat,
  partnerOf,
  pendingSeats,
  playCombo,
  pointsOf,
  prevSeat,
  rankOf,
  ROPE,
  sortHand,
  TIGER,
  tigerView,
  type Combo,
  type EngineAction,
  type GameState,
  type Seat,
} from "./engine";

/**
 * 호랑이 고개 bots — they decide from their own `tigerView` only (own hand +
 * public table: card counts, calls, played cards), never other hands.
 *
 * Core idea: `handCost` estimates how many "turns of control" the hand still
 * needs (groups of cards, low groups weigh more than high ones, bombs and the
 * 🦊 help). Every candidate play is scored by the cost it leaves behind plus
 * situational penalties (wasting a 🐯/bomb, overtaking the partner), and the
 * level decides how much Gumbel noise blurs the choice and which tactics
 * (calls, 🪢 timing, bomb timing, wishes, partner play) the bot knows.
 */

type Rng = () => number;

/** Gumbel-noise temperature per level (index = level − 1). */
export const BOT_TEMPERATURE = [1.4, 1.0, 0.7, 0.5, 0.36, 0.26, 0.18, 0.12, 0.07, 0.03];

const weight = (r: number) => (r >= 15 ? 0.15 : r >= 14 ? 0.35 : r >= 13 ? 0.55 : r >= 11 ? 0.75 : 1);

function baseCost(counts: number[]): number {
  let cost = 0;
  const pairs: number[] = [];
  const triples: number[] = [];
  for (let r = 2; r <= 14; r++) {
    const c = counts[r];
    if (c === 1) cost += weight(r);
    else if (c === 2) pairs.push(r);
    else if (c === 3) triples.push(r);
  }
  // consecutive pairs → one 계단 group per run
  const usedPairs = new Set<number>();
  for (let i = 0; i < pairs.length; ) {
    let j = i;
    while (j + 1 < pairs.length && pairs[j + 1] === pairs[j] + 1) j++;
    if (j > i) {
      cost += weight(pairs[j]);
      for (let k = i; k <= j; k++) usedPairs.add(pairs[k]);
    }
    i = j + 1;
  }
  const loosePairs = pairs.filter((r) => !usedPairs.has(r));
  // each triple swallows the lowest loose pair into a full house
  let p = 0;
  for (const t of triples) {
    cost += weight(t);
    if (p < loosePairs.length) p++;
  }
  for (let k = p; k < loosePairs.length; k++) cost += weight(loosePairs[k]);
  return cost;
}

/** Rough number of "control turns" the hand still needs (lower = closer to going out). */
export function handCost(hand: readonly number[]): number {
  if (hand.length === 0) return -3;
  const counts: number[] = Array(16).fill(0);
  for (const id of hand) if (isNatural(id)) counts[rankOf(id)]++;
  let extra = 0;
  if (hand.includes(TIGER)) extra += 0.15;
  if (hand.includes(ROPE)) extra += 0.5;
  if (hand.includes(FOX)) extra -= 0.45;
  for (let r = 2; r <= 14; r++) {
    if (counts[r] === 4) {
      counts[r] = 0;
      extra -= 0.8;
    }
  }
  const compass = hand.includes(COMPASS);
  let best = baseCost(counts) + (compass ? 0.9 : 0);
  // one straight (5+), 🧭 may be its 1
  for (let hi = 5; hi <= 14; hi++) {
    for (let len = 5; hi - len + 1 >= 1; len++) {
      const lo = hi - len + 1;
      let ok = true;
      for (let r = Math.max(2, lo); r <= hi; r++) if (counts[r] === 0) ok = false;
      if (lo === 1 && !compass) ok = false;
      if (!ok) break;
      const left = [...counts];
      for (let r = Math.max(2, lo); r <= hi; r++) left[r]--;
      const c = baseCost(left) + weight(hi) + (compass && lo !== 1 ? 0.9 : 0);
      if (c < best) best = c;
    }
  }
  return best + extra;
}

/** How safely the hand can take the lead back: 🐯, aces, bombs, 🦊. */
export function control(hand: readonly number[]): number {
  let c = 0;
  if (hand.includes(TIGER)) c += 1.2;
  if (hand.includes(FOX)) c += 0.6;
  const counts: number[] = Array(16).fill(0);
  for (const id of hand) if (isNatural(id)) counts[rankOf(id)]++;
  c += counts[14] * 0.55 + counts[13] * 0.2;
  for (let r = 2; r <= 14; r++) if (counts[r] === 4) c += 1.3;
  return c;
}

function gumbel(rng: Rng): number {
  const u = Math.min(1 - 1e-9, Math.max(1e-9, rng()));
  return -Math.log(-Math.log(u));
}

const lvIdx = (level: number) => Math.max(0, Math.min(9, Math.round(level) - 1));

function pickMin<T>(items: { item: T; score: number }[], level: number, rng: Rng): T | null {
  if (items.length === 0) return null;
  const temp = BOT_TEMPERATURE[lvIdx(level)];
  let best: T | null = null;
  let bestScore = Infinity;
  for (const { item, score } of items) {
    const s = score - temp * gumbel(rng) * 0.6;
    if (s < bestScore) {
      bestScore = s;
      best = item;
    }
  }
  return best;
}

export function botHasWork(state: GameState, seat: Seat): boolean {
  return pendingSeats(state).includes(seat);
}

export function chooseBotAction(state: GameState, seat: Seat, level: BotLevel | number = 5, rng: Rng = Math.random): EngineAction | null {
  const v = state.viewer === seat ? state : tigerView(state, seat);
  if (!pendingSeats(v).includes(seat) && !(v.phase === "play" && canCallSmall(v, seat))) return null;
  switch (v.phase) {
    case "grand":
      return { type: "GRAND", seat, call: wantsGrand(v.hands[seat], level, rng) };
    case "exchange":
      return { type: "EXCHANGE", seat, cards: chooseExchange(v, seat, level, rng) };
    case "gift":
      return { type: "GIFT", seat, stage: v.stage, to: chooseGiftTarget(v, seat) };
    case "play":
      if (v.turn !== seat) return null;
      if (canCallSmall(v, seat) && wantsSmall(v, seat, level, rng)) return { type: "CALL", seat };
      return choosePlay(v, seat, level, rng);
    default:
      return null;
  }
}

// ───────────────────────── calls ─────────────────────────

export function wantsGrand(eight: readonly number[], level: number, rng: Rng): boolean {
  if (level <= 4) return false;
  let strength = 0;
  if (eight.includes(TIGER)) strength += 3;
  if (eight.includes(FOX)) strength += 2.2;
  const counts: number[] = Array(16).fill(0);
  for (const id of eight) if (isNatural(id)) counts[rankOf(id)]++;
  strength += counts[14] * 1.4 + counts[13] * 0.5;
  for (let r = 2; r <= 14; r++) if (counts[r] === 4) strength += 3;
  const threshold = level >= 7 ? 8.6 : 9.2;
  return strength + (rng() - 0.5) * (level >= 7 ? 0.4 : 1.2) >= threshold;
}

function wantsSmall(v: GameState, seat: Seat, level: number, rng: Rng): boolean {
  if (level <= 2) return false;
  if (v.calls[partnerOf(seat)] !== "none") return false;
  const hand = v.hands[seat];
  // calibrated by self-play: the best ~5% of hands by this score finish first ~60% of the time (rulebook §11)
  const score = handCost(hand) - control(hand) * 0.5;
  const limit = level >= 7 ? 1.8 : 1.3;
  return score + (rng() - 0.5) * (level >= 7 ? 0.3 : 0.8) <= limit;
}

// ───────────────────────── exchange ─────────────────────────

function chooseExchange(v: GameState, seat: Seat, level: number, rng: Rng): number[] {
  const hand = sortHand(v.hands[seat]);
  const iCalled = v.calls[seat] !== "none";
  const weak = handCost(hand) - control(hand) > 4.5;
  // partner: my best card when I'm weak (and didn't call), else a lone mid card
  let toPartner: number;
  const byStrength = [...hand].sort((a, b) => strengthOf(b) - strengthOf(a));
  if (!iCalled && weak && level >= 3) toPartner = byStrength[0];
  else {
    const mids = hand.filter((id) => isNatural(id) && rankOf(id) >= 9 && rankOf(id) <= 13 && hand.filter((x) => isNatural(x) && rankOf(x) === rankOf(id)).length === 1);
    toPartner = mids.length ? mids[mids.length - 1] : (hand.find((id) => isNatural(id) && rankOf(id) >= 6) ?? hand[hand.length - 1]);
  }
  if (level <= 2 && rng() < 0.5) toPartner = hand[Math.floor(rng() * hand.length)];
  const rest = hand.filter((id) => id !== toPartner);
  // opponents: the two cards whose loss hurts the hand least (no specials, no points if possible)
  const pool = rest.filter((id) => isNatural(id) && rankOf(id) <= 10);
  const choices = pool.length >= 2 ? pool : rest.filter((id) => id !== TIGER && id !== FOX).concat(rest.filter((id) => id === TIGER || id === FOX));
  let bestPair: [number, number] = [choices[0], choices[1]];
  let best = Infinity;
  for (let i = 0; i < choices.length; i++) {
    for (let j = i + 1; j < choices.length; j++) {
      const left = rest.filter((id) => id !== choices[i] && id !== choices[j]);
      const score = handCost(left) + (pointsOf([choices[i], choices[j]]) > 0 ? 0.15 : 0) + (level <= 3 ? rng() * 0.6 : 0);
      if (score < best) {
        best = score;
        bestPair = [choices[i], choices[j]];
      }
    }
  }
  return [bestPair[0], toPartner, bestPair[1]];
}

function strengthOf(id: number): number {
  if (id === TIGER) return 20;
  if (id === FOX) return 18;
  if (id === ROPE) return -1;
  if (id === COMPASS) return 0.5;
  return rankOf(id);
}

function chooseGiftTarget(v: GameState, seat: Seat): Seat {
  // the opponent most likely to finish last (more cards): their tricks may flow back to the first finisher
  const a = nextSeat(seat);
  const b = prevSeat(seat);
  return v.hands[b].length > v.hands[a].length ? b : a;
}

// ───────────────────────── play ─────────────────────────

function chooseWish(hand: readonly number[], level: number, rng: Rng): number | null {
  if (level <= 2) return rng() < 0.5 ? null : 2 + Math.floor(rng() * 13);
  for (let r = 14; r >= 2; r--) if (!hasNaturalRank(hand, r)) return level >= 5 || rng() < 0.7 ? r : null;
  return null;
}

function choosePlay(v: GameState, seat: Seat, level: number, rng: Rng): EngineAction {
  const hand = v.hands[seat];
  const plays = allPlays(hand, v.top).filter((c) => playCombo(v, seat, c.cards) !== null);
  const playOf = (c: Combo): EngineAction => ({ type: "PLAY", seat, stage: v.stage, cards: c.cards, wish: c.cards.includes(COMPASS) ? chooseWish(hand.filter((id) => !c.cards.includes(id)), level, rng) : null });
  const pass: EngineAction = { type: "PASS", seat, stage: v.stage };
  if (plays.length === 0) return pass;

  // go out whenever one play empties the hand
  const finisher = plays.find((c) => c.len === hand.length && !(v.topSeat === partnerOf(seat) && isBomb(c)));
  if (finisher) return playOf(finisher);

  const before = handCost(hand);
  const partner = partnerOf(seat);
  const partnerActive = v.hands[partner].length > 0;
  const smart = level >= 5;
  const oppSeats = [nextSeat(seat), prevSeat(seat)];
  const race = v.out.length === 0;
  const partnerCalled = race && partnerActive && v.calls[partner] !== "none";
  const iCalled = race && v.calls[seat] !== "none";
  const oppMin = Math.min(...oppSeats.map((p) => (v.hands[p].length > 0 ? v.hands[p].length : 99)));
  const after = (c: Combo) => handCost(hand.filter((id) => !c.cards.includes(id)));

  if (v.top === null) {
    // leading
    const scored = plays.map((c) => {
      let score = after(c) - before;
      if (c.type === "single" && (c.cards[0] === TIGER || c.rank >= 14)) score += 0.7;
      if (c.type === "single" && c.cards[0] === FOX) score += 0.9;
      if (isBomb(c)) score += 2;
      if (c.type === "rope") {
        const partnerStrong = partnerActive && (v.calls[partner] !== "none" || v.hands[partner].length <= 4);
        score = partnerStrong && level >= 4 ? -2 : partnerActive && before > 6 && level >= 4 ? -0.6 : 1.2;
        if (!partnerActive) score = 2;
      }
      // shed long low combos first
      score -= c.len * 0.04;
      if (smart && oppMin <= 2 && c.type === "single" && c.rank < 12) score += 0.8; // don't feed an opponent about to go out
      if (smart && partnerCalled && c.type === "single" && c.rank <= 9) score -= 0.4; // low singles the caller can climb over
      return { item: c, score };
    });
    return playOf(pickMin(scored, level, rng)!);
  }

  // following
  const forced = v.wish !== null && plays.some((c) => !isBomb(c) && hasNaturalRank(c.cards, v.wish!)) && hasNaturalRank(hand, v.wish);
  const partnerOnTop = v.topSeat === partner;
  const trickPts = pointsOf(v.table.flatMap((p) => p.combo.cards));
  const topOwnerCards = v.topSeat >= 0 ? v.hands[v.topSeat].length : 14;
  const tigerOnTable = v.top.type === "single" && v.top.cards[0] === TIGER;
  const pressure = (!partnerOnTop && topOwnerCards > 0 && topOwnerCards <= 3) || trickPts >= 20 || (!partnerOnTop && oppMin <= 2);

  const scored: { item: Combo | null; score: number }[] = plays.map((c) => {
    let score = after(c) - before;
    if (c.type === "single" && c.cards[0] === TIGER) score += pressure ? 0.1 : 0.75;
    if (c.type === "single" && c.cards[0] === FOX) score += pressure ? 0.2 : 0.6;
    if (c.type === "single" && c.rank >= 14 && c.cards[0] !== TIGER) score += 0.2;
    if (isBomb(c)) score += smart ? (pressure || tigerOnTable ? 0.2 : 2.6) : 1.2;
    if (partnerOnTop) score += level >= 3 ? (isBomb(c) ? 6 : 1.4) : 0.3;
    if (smart && pressure && !partnerOnTop) score -= 0.6;
    if (smart && !partnerOnTop && race) {
      const ownerCalled = v.calls[v.topSeat] !== "none";
      if (ownerCalled) score -= isBomb(c) ? 2.2 : 1; // stop the opposing caller
      else if (partnerCalled || iCalled) score -= isBomb(c) ? 0.6 : 0.45;
    }
    if (trickPts > 0 && !partnerOnTop) score -= trickPts / 60;
    return { item: c, score };
  });
  if (!forced) scored.push({ item: null, score: 0 });
  const pick = pickMin(scored, level, rng);
  return pick ? playOf(pick) : pass;
}
