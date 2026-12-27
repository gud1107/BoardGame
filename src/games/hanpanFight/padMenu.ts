"use client";

import { useEffect, useRef } from "react";

/**
 * 한판 붙자! 메뉴에서의 게임패드 (룰북 §8): ← → 고르기, A·Start 확인. 시합 중의 조작은 controls.ts가 맡는다.
 * 패드를 쥔 사람이 판과 판 사이에 마우스를 찾지 않게 한다.
 */
export interface PadMenu {
  move?: (d: -1 | 1) => void;
  ok?: () => void;
}

export function usePadMenu(menu: PadMenu, on = true) {
  const ref = useRef(menu);
  useEffect(() => {
    ref.current = menu;
  });
  useEffect(() => {
    if (!on || !navigator.getGamepads) return;
    // 처음 읽을 때 이미 눌려 있던 단추(시합 끝의 난타)는 세지 않는다
    let was = -1;
    const id = window.setInterval(() => {
      let m = 0;
      for (const p of navigator.getGamepads()) {
        if (!p?.connected) continue;
        const x = p.axes[0] ?? 0;
        if (p.buttons[14]?.pressed || x < -0.6) m |= 1;
        if (p.buttons[15]?.pressed || x > 0.6) m |= 2;
        if (p.buttons[0]?.pressed || p.buttons[9]?.pressed) m |= 4;
      }
      const hit = m & ~was;
      was = m;
      if (hit & 1) ref.current.move?.(-1);
      if (hit & 2) ref.current.move?.(1);
      if (hit & 4) ref.current.ok?.();
    }, 70);
    return () => window.clearInterval(id);
  }, [on]);
}
