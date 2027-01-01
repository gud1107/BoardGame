import { nextFighter } from "./bot";
import { cardCost, type FxEvent, type GameState } from "./engine";

/**
 * 스스로 싸우는 전투의 박자. 화면(Board)이 연출을 펼치는 시각과 진행 담당이 다음 행동을 내는
 * 시각을 같은 표에서 계산해서, 적의 공격이 다 보이기 전에 영웅이 먼저 움직이지 않게 한다.
 */

/** fx마다 보여 줄 시각(ms). 적 차례는 한 박자씩 천천히, 카드 효과는 빠르게. */
export function fxTimes(list: FxEvent[]): number[] {
  const enemyAt = list.findIndex((f) => f.t === "enemyTurn");
  let t = 0;
  return list.map((f, i) => (t += f.t === "act" ? 330 : enemyAt >= 0 && i >= enemyAt ? 150 : f.t === "play" ? 0 : 70));
}

/** 전투에서 다음 영웅이 움직이기까지 기다릴 시간(ms). */
export function fighterDelayMs(s: GameState): number {
  const times = fxTimes(s.fx);
  const shown = times[times.length - 1] ?? 0;
  if (s.fx.some((f) => f.t === "combat")) return shown + 1700; // 문 열리는 장면 + 적 소개
  if (s.fx.some((f) => f.t === "enemyTurn")) return shown + 700;
  const seat = nextFighter(s);
  const h = seat === null ? null : s.combat!.heroes[seat];
  // 낼 카드가 없으면 턴을 마칠 뿐이라 볼 것이 없다 — 바로 넘긴다
  if (h && !h.hand.some((c) => cardCost(c) >= 0 && cardCost(c) <= h.energy)) return 150;
  return 600;
}
