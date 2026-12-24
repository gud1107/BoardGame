"use client";

import { COOKER_INFO, DISH_INFO, ING_INFO, ingLabel, type DishId } from "./data";

/** 메뉴 하나의 재료 + 기구 */
export function RecipeLine({ dish, compact }: { dish: DishId; compact?: boolean }) {
  const d = DISH_INFO[dish];
  return (
    <span className="inline-flex flex-wrap items-center gap-0.5">
      {d.needs.map((n, i) => (
        <span key={i} className="inline-flex items-center" title={ingLabel(n.ing, n.cut)}>
          {i > 0 && <span className="px-0.5 text-white/40">+</span>}
          {n.cut && <span className="text-[9px]">🔪</span>}
          <span>{ING_INFO[n.ing].emoji}</span>
          {!compact && <span className="ml-0.5 text-[10px] text-white/70 light:text-slate-500">{ingLabel(n.ing, n.cut)}</span>}
        </span>
      ))}
      {d.cooker && (
        <>
          <span className="px-0.5 text-white/40">→</span>
          <span title={COOKER_INFO[d.cooker].name}>{COOKER_INFO[d.cooker].emoji}</span>
          {!compact && <span className="ml-0.5 text-[10px] text-white/70 light:text-slate-500">{COOKER_INFO[d.cooker].name}</span>}
        </>
      )}
    </span>
  );
}
