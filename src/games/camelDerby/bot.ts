import { clampBotLevel, pickByLevel, type ScoredCandidate } from "@/games/shared/bot/botDifficulty";
import {
  applyAction,
  camelLabel,
  FINAL_MISS,
  FINAL_PAYOUTS,
  getValidMoves,
  LEG_MISS,
  LEG_SECOND,
  rollReward,
  type CamelId,
  type DerbyState,
  type EngineAction,
  type SeatIndex,
} from "./engine";
import { camelIndex, legOdds, raceOdds, type LegOdds, type RaceOdds } from "./odds";

/**
 * 낙타 경주 도박장 bots. Every candidate is scored by its expected coins from
 * public information only (track, jar, tiles, weather, pile *sizes* — never
 * the colours in the face-down final piles, ARCHITECTURE.md §7.1):
 *
 * - 🎲 roll: the coin it pays now.
 * - 🎫 leg ticket: value × P(1st) + 1 × P(2nd) − 1 × P(other), exact leg odds.
 * - 🌴/🏜️ tile: expected landings × 1 coin; Lv.8+ also re-runs the leg odds
 *   with the tile down to see what it does to its own tickets.
 * - 🏁 final bet: Monte Carlo race odds × the payout its pile position would
 *   likely get, minus the card's option value. Lv.1–3 hardly ever use them.
 *
 * Levels share the project-wide `pickByLevel` curve (mistake rate + tie
 * margin); Lv.8+ also gets the deeper tile/final models.
 */

type Rng = () => number;

export function legBetEv(odds: LegOdds, camel: CamelId, value: number, festival: boolean): number {
  const i = camelIndex(camel);
  const p1 = odds.first[i];
  const p2 = odds.second[i];
  return p1 * (value + (festival ? 2 : 0)) + p2 * LEG_SECOND + (1 - p1 - p2) * LEG_MISS;
}

/** What my current leg tickets are worth under `odds`. */
function myTicketsEv(state: DerbyState, seat: SeatIndex, odds: LegOdds): number {
  return state.players[seat].legBets.reduce((a, b) => a + legBetEv(odds, b.camel, b.value, state.weather === "festival"), 0);
}

export function finalBetEv(race: RaceOdds, pileSize: number, camel: CamelId, pile: "win" | "lose", expert: boolean): number {
  const p = pile === "win" ? race.win[camelIndex(camel)] : race.lose[camelIndex(camel)];
  // unknown colours ahead of me: assume about half of them were right
  const ahead = expert ? Math.round(pileSize * 0.45) : pileSize;
  const pay = FINAL_PAYOUTS[Math.min(ahead, FINAL_PAYOUTS.length - 1)];
  // a card used now can't be used later when the picture is clearer
  const option = expert ? 0.35 + Math.min(1.2, race.legsLeft * 0.4) : 0.6;
  return p * pay + (1 - p) * FINAL_MISS - option;
}

export function scoreMoves(state: DerbyState, seat: SeatIndex, level: number): ScoredCandidate<EngineAction>[] {
  const moves = getValidMoves(state, seat);
  if (!moves.length) return [];
  const lv = clampBotLevel(level);
  const expert = lv >= 8;
  const odds = legOdds(state);
  const race = lv >= 4 ? raceOdds(state, expert ? 700 : 300) : null;
  const festival = state.weather === "festival";
  const me = state.players[seat];
  const ticketBase = expert ? myTicketsEv(state, seat, odds) : 0;
  const oldTileEv = me.tile ? odds.landings[me.tile.space] : 0;

  const scored: ScoredCandidate<EngineAction>[] = moves.map((move) => {
    switch (move.type) {
      case "roll":
      case "timeout":
        return { move, score: rollReward(state.weather) - (expert ? 0.05 : 0) };
      case "legBet":
        return { move, score: legBetEv(odds, move.camel, state.tickets[move.camel][0], festival) };
      case "tile":
        return { move, score: odds.landings[move.space] - oldTileEv - 0.05 };
      case "finalBet": {
        if (!race) return { move, score: -1.5 };
        const size = move.pile === "win" ? state.winPile.length : state.losePile.length;
        return { move, score: finalBetEv(race, size, move.camel, move.pile, expert) };
      }
    }
  });

  if (expert) {
    // the best few tiles: does the tile also push my own tickets the right way?
    const tiles = scored.filter((c) => c.move.type === "tile").sort((a, b) => b.score - a.score).slice(0, 3);
    for (const c of tiles) {
      const after = applyAction(state, c.move);
      if (after === state) continue;
      // `after` already passed the turn on, but the track/jar/tiles are what count for the odds
      c.score += myTicketsEv(state, seat, legOdds(after)) - ticketBase;
    }
  }
  return scored;
}

export function chooseBotAction(state: DerbyState, seat: SeatIndex, level: number, rng: Rng = Math.random): EngineAction | null {
  const scored = scoreMoves(state, seat, level);
  if (!scored.length) return null;
  const lv = clampBotLevel(level);
  // novices don't think about tiles or long bets much — keep their random picks to the obvious actions
  const pool = lv <= 3 ? scored.filter((c) => c.move.type === "roll" || c.move.type === "legBet" || (c.move.type === "finalBet" && rng() < 0.08)) : scored;
  return pickByLevel(pool.length ? pool : scored, lv, rng);
}

/** The 💡 hint: the Lv.10 choice plus a one-line reason. */
export function hintFor(state: DerbyState, seat: SeatIndex): { move: EngineAction; why: string } | null {
  const scored = scoreMoves(state, seat, 10);
  if (!scored.length) return null;
  const best = scored.reduce((a, b) => (b.score > a.score ? b : a));
  const ev = best.score;
  const sign = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}`;
  const m = best.move;
  let why = "";
  if (m.type === "roll") why = `지금은 확실한 ${rollReward(state.weather)}코인이 가장 좋아요 (다른 베팅의 기대값이 낮아요)`;
  else if (m.type === "legBet") why = `${camelLabel(m.camel)}의 ${state.tickets[m.camel][0]}코인 표 — 기대값 ${sign(ev)}코인`;
  else if (m.type === "tile") why = `낙타가 이 칸에 도착할 기대 횟수가 높아요 (기대 ${sign(ev)}코인)`;
  else if (m.type === "finalBet") why = `${m.pile === "win" ? "우승" : "꼴찌"} 가능성이 높아요 (기대 ${sign(ev)}코인)`;
  return { move: m, why };
}
