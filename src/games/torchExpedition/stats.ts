import { tallyOf } from "@/games/shared/statTally";
import type { GameState, Seat } from "./engine";

/**
 * 한 판의 개인 기록 (src/lib/stats — achievements/details/presentation이 이 키를 읽는다).
 * 끝난 상태에서만 부른다. `max*` 키는 최댓값으로, 나머지는 합으로 쌓인다.
 */
export function torchExpeditionStats(view: GameState, seat: Seat): Record<string, number> {
  const t = tallyOf(view.tally, seat);
  const won = view.outcome?.won ? 1 : 0;
  const cls = view.heroes[seat]?.cls;
  return {
    gamesWon: won,
    maxFloor: view.outcome?.floor ?? view.floorIdx + 1,
    maxScore: t.damage ?? 0,
    damage: t.damage ?? 0,
    maxHit: t.maxHit ?? 0,
    kills: t.kills ?? 0,
    blockGained: t.blockGained ?? 0,
    healed: t.healed ?? 0,
    cardsPlayed: t.cardsPlayed ?? 0,
    elites: t.elites ?? 0,
    guardians: t.guardians ?? 0,
    bossKills: t.bossKills ?? 0,
    downs: t.downs ?? 0,
    revives: t.revives ?? 0,
    upgrades: t.upgrades ?? 0,
    torchGiven: t.torchGiven ?? 0,
    maxDeck: t.maxDeck ?? 0,
    [`wins_${view.seatCount}p`]: won,
    ...(cls ? { [`wins_${cls}`]: won } : {}),
  };
}
