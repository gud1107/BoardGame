import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import {
  cipherView,
  clueOptions,
  goodFor,
  guessersOf,
  isMaster,
  MAX_NUMBER,
  pendingSeats,
  teamOf,
  type ClueOption,
  type EngineAction,
  type GameState,
  type Seat,
} from "./engine";
import { relatedness } from "./words";

/**
 * 암호 단어 작전 bots — they decide from their own seat's view only, so a bot
 * guesser never sees the key (only bot cluegivers do, like a human one).
 *
 * Cluegiver: `clueOptions` scores every legal clue by how many of its own
 * cards a guesser would open before anything else (`safe`). Lv.7+ take the
 * best safe clue; Lv.4–6 pick among the top few; Lv.1–3 sometimes overclaim
 * (say every related own card, not only the safe ones) and ignore the bomb.
 *
 * Guesser: ranks the unrevealed words by `relatedness` to the clue and opens
 * the strongest; Lv.6+ spend the bonus guess on an earlier own clue that still
 * has a strong match; lower levels make random mistakes.
 *
 * Teams with human guessers: bots never lead the vote. They only second what
 * a human teammate voted for, so the people decide and the bot's vote just
 * completes the majority (`botHasWork` decides this with the bot roster).
 */

type Rng = () => number;

const MISTAKE = [0, 0.35, 0.25, 0.18, 0.12, 0.08, 0.05, 0.03, 0.02, 0.01, 0];

/** The target the human guessers of `seat`'s team lean to (most votes; null if none voted). */
function humanLead(s: GameState, seat: Seat, bots: ReadonlySet<number>): number | null {
  const counts = new Map<number, number>();
  for (const g of guessersOf(s, teamOf(seat))) {
    if (bots.has(g) || g === seat) continue;
    const v = s.votes[g];
    if (v !== null) counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  let best: number | null = null;
  let bestN = 0;
  for (const [t, n] of counts) if (n > bestN) [best, bestN] = [t, n];
  return best;
}

const hasHumanGuesser = (s: GameState, seat: Seat, bots: ReadonlySet<number>) => guessersOf(s, teamOf(seat)).some((g) => !bots.has(g));

/** Does this bot seat need to act now? `bots` = every seat a bot plays. */
export function botHasWork(s: GameState, seat: Seat, bots: ReadonlySet<number>): boolean {
  if (!pendingSeats(s).includes(seat)) return false;
  if (s.phase === "clue") return true;
  if (hasHumanGuesser(s, seat, bots)) {
    const lead = humanLead(s, seat, bots);
    return lead !== null && s.votes[seat] !== lead;
  }
  // all-bot team: the first bot decides, the rest second it
  return s.votes[seat] === null;
}

export function chooseBotAction(state: GameState, seat: Seat, level: BotLevel | number, rng: Rng = Math.random, bots?: ReadonlySet<number>): EngineAction | null {
  const v = state.viewer === seat ? state : cipherView(state, seat);
  if (!pendingSeats(v).includes(seat)) return null;
  const lv = Math.max(1, Math.min(10, Math.round(level)));
  if (v.phase === "clue") {
    const c = chooseClue(v, lv, rng);
    return { type: "CLUE", seat, stage: v.stage, word: c.word, number: c.number };
  }
  // second a teammate (humans first when the roster is known)
  const lead = bots ? humanLead(v, seat, bots) : null;
  if (lead !== null) return { type: "VOTE", seat, stage: v.stage, target: lead };
  const others = guessersOf(v, teamOf(seat)).filter((g) => g !== seat && v.votes[g] !== null);
  if (others.length) {
    const counts = new Map<number, number>();
    for (const g of others) counts.set(v.votes[g]!, (counts.get(v.votes[g]!) ?? 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    return { type: "VOTE", seat, stage: v.stage, target: top };
  }
  return { type: "VOTE", seat, stage: v.stage, target: chooseGuess(v, lv, rng) };
}

function chooseClue(v: GameState, lv: number, rng: Rng): { word: string; number: number } {
  const team = v.team;
  const opts = clueOptions(v, team);
  if (!opts.length) return { word: "암호", number: 1 };
  const value = (o: ClueOption) => o.safe * 100 - (lv >= 4 && o.bombRisk ? 70 : 0) - (lv >= 6 ? o.risky * 4 : 0) + (o.theme ? 3 : 0) + (o.safe === 0 ? o.related : 0) + rng() * (lv >= 7 ? 1 : lv >= 4 ? 40 : 90);
  const ranked = [...opts].sort((a, b) => value(b) - value(a));
  const pick = lv >= 7 ? ranked[0] : ranked[Math.floor(rng() * Math.min(lv >= 4 ? 3 : 6, ranked.length))];
  let number = Math.max(1, pick.safe);
  if (lv <= 3 && rng() < 0.4) number = Math.max(number, pick.related);
  return { word: pick.word, number: Math.min(MAX_NUMBER, number) };
}

function openCards(v: GameState): number[] {
  return v.cards.map((c, i) => (c.revealed ? -1 : i)).filter((i) => i >= 0);
}

function strongest(v: GameState, clue: string, rng: Rng): { idx: number; score: number } | null {
  let best: { idx: number; score: number; tie: number } | null = null;
  for (const i of openCards(v)) {
    const score = relatedness(clue, v.cards[i].word);
    if (score <= 0) continue;
    const tie = rng();
    if (!best || score > best.score || (score === best.score && tie > best.tie)) best = { idx: i, score, tie };
  }
  return best;
}

/** Card index to open, or -1 to stop. */
export function chooseGuess(v: GameState, lv: number, rng: Rng = Math.random): number {
  const clue = v.clue;
  if (!clue) return -1;
  const used = clue.reveals.length;
  const open = openCards(v);
  if (!open.length) return -1;
  if (used < clue.number) {
    if (rng() < MISTAKE[lv]) return open[Math.floor(rng() * open.length)];
    const s = strongest(v, clue.word, rng);
    return s ? s.idx : -1;
  }
  // the bonus guess: an earlier clue of ours that still has a strong match
  if (lv < 6) return -1;
  for (const old of [...v.clues].reverse()) {
    if (old === clue || old.team !== v.team || old.turn === clue.turn) continue;
    const found = old.reveals.filter((i) => goodFor(v.cards[i].kind, v.team)).length;
    if (found >= old.number) continue;
    const s = strongest(v, old.word, rng);
    if (s && s.score >= 6 && relatedness(clue.word, v.cards[s.idx].word) === 0) return s.idx;
  }
  return -1;
}

/** 💡 for a human cluegiver: the three clues a careful bot would weigh. */
export function suggestClues(v: GameState, count = 3): { word: string; number: number; targets: number[] }[] {
  if (v.phase !== "clue" || v.viewer < 0 || !isMaster(v, v.viewer)) return [];
  return clueOptions(v, v.team)
    .filter((o) => o.safe > 0 && !o.bombRisk)
    .sort((a, b) => b.safe - a.safe || a.risky - b.risky || Number(b.theme) - Number(a.theme))
    .slice(0, count)
    .map((o) => ({ word: o.word, number: Math.min(MAX_NUMBER, o.safe), targets: o.targets.slice(0, o.safe) }));
}
