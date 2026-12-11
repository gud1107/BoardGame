import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import {
  brewView,
  computeRankings,
  expectedGain,
  herbTox,
  MARKET,
  MAX_BUYS,
  overChance,
  pendingSeats,
  rawPotency,
  RECIPES,
  recipeMet,
  shopCost,
  shopLegal,
  TOX_LIMIT,
  toxOf,
  TUNING,
  type EngineAction,
  type GameState,
  type HerbKind,
  type RecipeId,
  type Seat,
  type ShopItem,
} from "./engine";

/**
 * 탕약 달이기 bots — they decide from their own `brewView` only (pouch make-up,
 * never its order).
 *
 * 🥄/🔥 (Lv.3+): one-draw look-ahead in potency units. Drawing earns the
 * average potency of the herbs that won't boil me over; boiling over costs half
 * the pot plus whatever bonus is at stake (a prescription already met, the
 * day's best brew). Lv.6+ also chase prescriptions they can still meet and swing
 * harder when trailing on the last day. Lv.1–2 stop at a gut-feel 독기.
 *
 * 🛒: every market item gets a rough "potency per future day" value (인삼
 * grows with each 인삼 owned, 감초/해독 is worth more in a poison-heavy pouch,
 * 부자 is discounted by how close the pouch already runs to the limit), times the
 * days it will still be drawn, minus what the coins would be worth at the end.
 * The best affordable set of ≤2 different items is bought.
 */

type Rng = () => number;

/** Extra courage (potency units) per level Lv.3..10, tuned by self-play (rulebook §7). */
export const BOT_NERVE = [0.3, 0.6, 0.9, 1.2, 1.5, 1.8, 2.0, 2.2];
/** Shop knobs (Lv.6+), from self-play sweeps. */
export const BOT_TUNE = { ginger: 2, honey: 2.9, angelica: 3.5, aconite: 2.9, reishi: 4.7, ginseng: 6.3, ginsengSyn: 1.5, nudge: 1 };

export function decideDraw(state: GameState, seat: Seat, level: number, rng: Rng = Math.random, bias = 0): boolean {
  const v = state.viewer === seat ? state : brewView(state, seat);
  const rem = v.remaining[seat];
  const pot = v.pots[seat];
  if (rem.length === 0) return false;
  const tox = toxOf(pot);

  // Lv.1–2: gut feel — stop somewhere around 독기 4~7, sometimes greedy
  if (level <= 2) {
    const stopAt = 3 + Math.floor(rng() * (level === 1 ? 6 : 4)) + (level === 2 ? 1 : 0);
    return tox < stopAt && rng() > 0.05;
  }

  const p = overChance(rem, pot);
  const gain = expectedGain(rem, pot);
  const P = rawPotency(pot, v.broth[seat]);
  const recipe = v.recipes[v.day - 1] as RecipeId;
  const bonusUnits = (fame: number) => fame * TUNING.famePer;

  // what boiling over throws away: half the pot (+ the herb's own gain) and any bonus already in hand
  let stake = (P + gain) / 2;
  if (recipeMet(recipe, pot, P)) stake += bonusUnits(RECIPES[recipe].bonus);
  if (level >= 6) {
    const others = v.pots.map((op, i) => (i === seat || v.status[i] === "over" ? -1 : rawPotency(op, v.broth[i])));
    const best = Math.max(...others);
    if (P > best) stake += bonusUnits(TUNING.bestBonus) * 0.6;
  }

  // the upside: the next herb, a bit of option value for drawing again, a prescription it might complete
  let up = gain * (1 + (level >= 6 ? 0.25 : 0.1) * (1 - p));
  if (level >= 6 && !recipeMet(recipe, pot, P)) {
    const completes = rem.filter((h) => herbTox(h) <= TOX_LIMIT - tox && recipeMet(recipe, [...pot, h], P + gain)).length / rem.length;
    up += completes * bonusUnits(RECIPES[recipe].bonus);
  }

  let margin = (1 - p) * up - p * stake;

  // last day: trailing → swing, leading → bank
  if (level >= 6 && v.day === v.options.days) {
    const ranks = computeRankings(v);
    const mine = v.fame[seat];
    const best = Math.max(...ranks.filter((r) => r.seat !== seat).map((r) => r.score));
    const gap = mine - best;
    if (gap < 0) margin += Math.min(3, -gap * 0.25);
    else margin -= Math.min(2, gap * 0.1);
  }

  const noise = (10 - level) * 0.5 + 0.6;
  margin += (rng() - 0.5) * noise + BOT_NERVE[Math.min(10, Math.max(3, level)) - 3] + bias;
  return margin > 0;
}

/**
 * Rough worth of one copy of `item` per day it is in the pouch. Lv.6+ use values
 * measured by self-play (a free herb on day 1 → ⭐ gained by the end, rulebook §7);
 * Lv.3–5 go by the label (face potency), which overrates 🌶️ 부자 and ☠️ 해독.
 */
function itemValue(v: GameState, seat: Seat, item: ShopItem, level: number): number {
  const bag = v.bags[seat];
  const bagTox = bag.reduce((a, h) => a + Math.max(0, herbTox(h)), 0) - bag.filter((h) => h.k === "licorice").length;
  const owned = (k: HerbKind) => bag.filter((h) => h.k === k).length;
  const naive = item === "honey" ? 2 : item === "aconite" ? TUNING.potency.aconite - 2 : item === "reishi" ? 3 : (TUNING.potency[item] ?? 0);
  if (level <= 3) return naive;
  const smart = calibrated(item, bagTox, owned("ginseng"));
  // Lv.4–5 lean on the label, Lv.6+ on the measured worth
  return level >= 6 ? smart : naive + (smart - naive) * (level - 3) / 3;
}

function calibrated(item: ShopItem, bagTox: number, ginsengs: number): number {
  const heavy = bagTox > TOX_LIMIT + 2 ? 1 : 0;
  switch (item) {
    case "ginseng":
      return BOT_TUNE.ginseng + BOT_TUNE.ginsengSyn * ginsengs;
    case "aconite":
      return BOT_TUNE.aconite - heavy * 0.5;
    case "honey":
      return BOT_TUNE.honey;
    case "reishi":
      return BOT_TUNE.reishi;
    case "angelica":
      return BOT_TUNE.angelica;
    default:
      return BOT_TUNE.ginger;
  }
}

/** Recipes coming up after this shop (Lv.6+ buy toward them). */
function recipeNudge(v: GameState, item: ShopItem): number {
  const upcoming = v.recipes.slice(v.day, v.day + 2);
  let n = 0;
  for (const r of upcoming) {
    if (r === "ginseng" && item === "ginseng") n += 1.5;
    if (r === "aconite" && item === "aconite") n += 1.2;
    if (r === "honey" && item === "honey") n += 1;
    if (r === "rare" && (item === "angelica" || item === "reishi")) n += 1;
    if (r === "edge" && item === "aconite") n += 0.5;
  }
  return n;
}

export function decideShop(state: GameState, seat: Seat, level: number, rng: Rng = Math.random): ShopItem[] {
  const v = state.viewer === seat ? state : brewView(state, seat);
  const coins = v.coins[seat];
  const items: ShopItem[] = [...MARKET];
  const affordable = items.filter((it) => shopLegal(v, seat, [it]));
  if (affordable.length === 0) return [];

  if (level <= 2) {
    const pick: ShopItem[] = [];
    let left = coins;
    for (const it of [...affordable].sort(() => rng() - 0.5)) {
      if (pick.length >= MAX_BUYS) break;
      if (shopCost(it) <= left && rng() < 0.75) {
        pick.push(it);
        left -= shopCost(it);
      }
    }
    return shopLegal(v, seat, pick) ? pick : [];
  }

  const daysLeft = v.options.days - v.day;
  // potency → ⭐ (directly) + 🪙 (more herbs later, or ⭐ at the end)
  const potencyWorth = 1 / TUNING.famePer + (daysLeft > 1 ? 0.3 : 1 / TUNING.coinsPerFame);
  const score = (it: ShopItem) => {
    const base = itemValue(v, seat, it, level) * daysLeft * potencyWorth;
    const nudge = level >= 6 ? recipeNudge(v, it) * BOT_TUNE.nudge : 0;
    const keep = shopCost(it) / TUNING.coinsPerFame;
    return base + nudge - keep + (rng() - 0.5) * (10 - level) * 0.25;
  };
  const scored = new Map(affordable.map((it) => [it, score(it)] as const));
  let best: ShopItem[] = [];
  let bestVal = 0;
  for (let i = 0; i < affordable.length; i++) {
    const a = affordable[i];
    const va = scored.get(a)!;
    if (va > bestVal) {
      best = [a];
      bestVal = va;
    }
    for (let j = i + 1; j < affordable.length; j++) {
      const b = affordable[j];
      const pair = [a, b];
      if (!shopLegal(v, seat, pair)) continue;
      const vb = scored.get(b)!;
      if (va > 0 && vb > 0 && va + vb > bestVal) {
        best = pair;
        bestVal = va + vb;
      }
    }
  }
  return best;
}

export function botHasWork(state: GameState, seat: Seat): boolean {
  return pendingSeats(state).includes(seat);
}

export function chooseBotAction(state: GameState, seat: Seat, level: BotLevel | number, rng: Rng = Math.random): EngineAction | null {
  if (!pendingSeats(state).includes(seat)) return null;
  const stage = state.stage;
  if (state.phase === "brew") return { type: "CHOOSE", seat, stage, draw: decideDraw(state, seat, level, rng) };
  if (state.phase === "shop") return { type: "SHOP", seat, stage, items: decideShop(state, seat, level, rng) };
  return null;
}

