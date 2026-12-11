import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import {
  bandView,
  canDiscard,
  chopIndex,
  clueTouches,
  isCritical,
  isDead,
  isPlayable,
  legalClues,
  maxMistakes,
  oddsOf,
  seenBy,
  slotPossibilities,
  type Clue,
  type EngineAction,
  type GameState,
  type Odds,
  type Seat,
  type Slot,
} from "./engine";

/**
 * 눈 가린 악단 bots — they decide from their own `bandView` only: their own
 * cards are face down, so everything they know about them comes from the cue
 * marks plus the cards they can count elsewhere (stage, discards, other hands).
 *
 * Priority (Lv.3+): play a card that is certainly playable → save a
 * teammate's last-copy card that is about to be put away (Lv.4+) → give the
 * cue that makes the most teammate cards certainly playable → take a
 * calculated gamble on a cued card (Lv.5+; braver in the last round) → put
 * away a card known to be useless, else the oldest uncued one. Low levels
 * misjudge and pick cues at random. No secret conventions: every inference a
 * bot makes is one the screen shows a human too ("연주 확정" badges), so bots
 * and people can share a table.
 */

type Rng = () => number;

const SURE = 0.999;

/** Gamble threshold on a cued card by level (index level-1); 1 = never gamble. */
const GAMBLE = [0.3, 0.4, 0.75, 0.7, 0.66, 0.62, 0.6, 0.58, 0.56, 0.55];
/** Chance a low-level bot simply overlooks a sure play / makes a random move. */
const SLIP = [0.3, 0.18, 0.08, 0.04, 0.02, 0, 0, 0, 0, 0];

function lv(level: number): number {
  return Math.min(10, Math.max(1, Math.round(level)));
}

function myOdds(v: GameState, seat: Seat): Odds[] {
  const seen = seenBy(v, seat);
  return v.hands[seat].map((slot) => oddsOf(v, slotPossibilities(slot, seen)));
}

/** Slot marks after `clue` lands on a hand (doesn't touch the state). */
function marksAfter(hand: Slot[], clue: Clue): Slot[] {
  return hand.map((slot) => {
    const hit = clueTouches(clue, slot.card);
    if (clue.kind === "part") return { ...slot, cued: slot.cued || hit, parts: hit ? [clue.part] : slot.parts.filter((p) => p !== clue.part) };
    return { ...slot, cued: slot.cued || hit, nums: hit ? [clue.num] : slot.nums.filter((n) => n !== clue.num) };
  });
}

/** Cards already promised to be played: certainly-playable or cued playable cards in any hand the giver can see. */
function promised(v: GameState, giver: Seat): Set<string> {
  const out = new Set<string>();
  v.hands.forEach((hand, seat) => {
    if (seat === giver) return;
    const seen = seenBy(v, seat);
    for (const slot of hand) {
      const c = slot.card;
      if (!c.part || !c.num) continue;
      if (slot.cued && oddsOf(v, slotPossibilities(slot, seen)).play > 0.5) out.add(`${c.part}${c.num}`);
    }
  });
  return out;
}

export interface CueChoice {
  target: Seat;
  clue: Clue;
  value: number;
  /** a teammate card becomes certainly playable */
  makesSure: boolean;
  saves: boolean;
}

/** Every legal cue the giver could make, scored from the receiver's point of view. */
export function scoreCues(v: GameState, giver: Seat, gambleAt: number): CueChoice[] {
  const out: CueChoice[] = [];
  const already = promised(v, giver);
  for (let d = 1; d < v.seatCount; d++) {
    const target = (giver + d) % v.seatCount;
    const hand = v.hands[target];
    const seen = seenBy(v, target);
    const before = hand.map((slot) => oddsOf(v, slotPossibilities(slot, seen)));
    const chop = chopIndex(hand);
    for (const clue of legalClues(v, target)) {
      const after = marksAfter(hand, clue);
      let value = 0;
      let makesSure = false;
      let saves = false;
      const dupes = new Set<string>();
      after.forEach((slot, i) => {
        const c = slot.card;
        if (!c.part || !c.num) return;
        const hit = clueTouches(clue, c);
        const o = oddsOf(v, slotPossibilities(slot, seen));
        const key = `${c.part}${c.num}`;
        const playable = isPlayable(v, c);
        if (playable && o.play >= SURE && before[i].play < SURE) {
          if (already.has(key) || dupes.has(key)) value += 1;
          else {
            value += 10;
            makesSure = true;
          }
          dupes.add(key);
        } else if (playable && hit && !hand[i].cued) value += already.has(key) ? 0.5 : 3;
        if (!playable && o.play >= gambleAt && before[i].play < gambleAt) value -= 9; // would talk them into a 삑사리
        if (hit && !hand[i].cued && isCritical(v, c)) {
          value += i === chop ? 6 : 3;
          saves = true;
        }
        if (hit && !hand[i].cued && isDead(v, c)) value -= 1.5;
        if (o.dead >= SURE && before[i].dead < SURE) value += 1.2; // free discard
        if (hit && !hand[i].cued && !playable && !isCritical(v, c) && !isDead(v, c)) value += 0.3; // some info
      });
      // sooner seats act on it sooner
      value += (v.seatCount - d) * 0.15;
      out.push({ target, clue, value, makesSure, saves });
    }
  }
  return out.sort((a, b) => b.value - a.value);
}

/** The next player's chop is a last copy and they have nothing better to do than put it away. */
function urgentSave(v: GameState, giver: Seat): CueChoice | null {
  const target = (giver + 1) % v.seatCount;
  const hand = v.hands[target];
  const chop = chopIndex(hand);
  if (chop < 0) return null;
  const c = hand[chop].card;
  if (!isCritical(v, c) || isPlayable(v, c)) return null;
  const seen = seenBy(v, target);
  const hasSure = hand.some((slot) => oddsOf(v, slotPossibilities(slot, seen)).play >= SURE);
  if (hasSure) return null;
  // prefer the number (a 5 cue says "keep me" on its own), else the part
  const byNum: Clue = { kind: "num", num: c.num! };
  const byPart: Clue = { kind: "part", part: c.part! };
  return { target, clue: c.num === 5 ? byNum : hand.filter((x) => x.card.num === c.num).length <= hand.filter((x) => x.card.part === c.part).length ? byNum : byPart, value: 6, makesSure: false, saves: true };
}

export function botHasWork(state: GameState, seat: Seat): boolean {
  return state.phase === "play" && state.current === seat;
}

export function chooseBotAction(state: GameState, seat: Seat, level: BotLevel | number, rng: Rng = Math.random): EngineAction | null {
  if (!botHasWork(state, seat)) return null;
  const L = lv(level);
  const v = state.viewer === seat ? state : bandView(state, seat);
  const stage = v.stage;
  const hand = v.hands[seat];
  const odds = myOdds(v, seat);
  const slip = rng() < SLIP[L - 1];
  const gambleAt = GAMBLE[L - 1];
  const lastRound = v.finalTurns !== null;
  const mistakesLeft = maxMistakes(v) - v.mistakes;
  const play = (index: number): EngineAction => ({ type: "PLAY", seat, stage, index });
  const discardAt = (index: number): EngineAction => ({ type: "DISCARD", seat, stage, index });
  const cue = (c: CueChoice): EngineAction => ({ type: "CUE", seat, stage, target: c.target, clue: c.clue });

  // 1. a card that is certainly playable
  const sure = odds.map((o, i) => (o.play >= SURE ? i : -1)).filter((i) => i >= 0);
  if (sure.length > 0 && !slip) return play(sure[0]);

  const cues = v.cues > 0 ? scoreCues(v, seat, GAMBLE[Math.max(4, L - 1)]) : [];

  // 2. save the next player's last copy
  if (L >= 4 && v.cues > 0 && canDiscard(v)) {
    const save = urgentSave(v, seat);
    if (save) return cue(save);
  }

  // 3. the cue that makes a teammate card certainly playable
  if (cues.length > 0) {
    if (L <= 2) {
      const good = cues.filter((c) => c.value > 2);
      if (good.length > 0 && rng() < 0.6) return cue(good[Math.floor(rng() * good.length)]);
    } else {
      // Lv.3-4 often settle for whatever cue comes to mind first
      const sloppy = L === 3 ? 0.45 : L === 4 ? 0.25 : 0;
      const fine = cues.filter((c) => c.value > 1);
      const best = sloppy > 0 && fine.length > 1 && rng() < sloppy ? fine[Math.floor(rng() * fine.length)] : cues[0];
      const bar = v.cues >= 6 ? 2.5 : v.cues >= 3 ? 4 : 8;
      if (best.makesSure || best.value >= bar) return cue(best);
    }
  }

  // 4. a calculated gamble on a cued card (braver in the last round, never on the last allowed 삑사리 unless it's the final turn)
  let bestI = -1;
  for (let i = 0; i < hand.length; i++) if (hand[i].cued && (bestI < 0 || odds[i].play > odds[bestI].play)) bestI = i;
  if (bestI >= 0) {
    const p = odds[bestI].play;
    const finalTurn = v.finalTurns === 1;
    const at = lastRound ? Math.min(gambleAt, 0.34) : gambleAt;
    if (L >= 5 || L <= 2) {
      if (p >= at && (mistakesLeft >= 2 || finalTurn || (L <= 2 && rng() < 0.4))) return play(bestI);
    }
  }
  // last round with nothing safe to do: a blind shot beats an idle turn when 삑사리 can't end the show
  if (lastRound && L >= 6 && mistakesLeft >= 2) {
    let bi = 0;
    for (let i = 1; i < hand.length; i++) if (odds[i].play > odds[bi].play) bi = i;
    if (odds[bi].play >= 0.2) return play(bi);
  }

  // 5. put a card away
  if (canDiscard(v)) {
    if (L <= 2 && rng() < 0.5) return discardAt(Math.floor(rng() * hand.length));
    if (L <= 4 && rng() < (L === 3 ? 0.3 : 0.15)) {
      const loose = hand.map((x, i) => (x.cued ? -1 : i)).filter((i) => i >= 0);
      if (loose.length > 0) return discardAt(loose[Math.floor(rng() * loose.length)]);
    }
    const dead = odds.findIndex((o) => o.dead >= SURE);
    if (dead >= 0) return discardAt(dead);
    const chop = chopIndex(hand);
    if (chop >= 0) return discardAt(chop);
    // every card is cued: drop the one least likely to matter
    let bi = 0;
    const worth = (o: Odds) => o.play * 2 + o.critical * 3 - o.dead * 2;
    for (let i = 1; i < hand.length; i++) if (worth(odds[i]) < worth(odds[bi])) bi = i;
    return discardAt(bi);
  }

  // 6. cues are full (putting away is not allowed): any cue beats a wild guess
  if (cues.length > 0) return cue(cues[0]);
  let bi = 0;
  for (let i = 1; i < hand.length; i++) if (odds[i].play > odds[bi].play) bi = i;
  return play(bi);
}
