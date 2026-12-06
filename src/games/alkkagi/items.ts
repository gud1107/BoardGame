/**
 * 알까기 대전 아이템 (rulebook §17). Pure data — the engine applies them.
 *
 * Why they exist: with the bonus chain a first player who lands the opening
 * hit can sweep the board before the others shoot once. Items are dealt to
 * everyone *except* the first player, and every time an opponent knocks your
 * stones off you draw another — so the side being swept gets the tools to
 * hit back (catch-up), and every round plays a little differently.
 */

export type ItemKind = "iron" | "ghost" | "bomb" | "guard" | "extra" | "revive";

export const ITEM_KINDS: readonly ItemKind[] = ["iron", "ghost", "bomb", "guard", "extra", "revive"];
/** Items a hand can hold — draws past this are lost. */
export const ITEM_HAND_MAX = 3;
/** 🪨 shooter mass multiplier for that shot. */
export const IRON_MASS = 3;

export interface ItemInfo {
  icon: string;
  name: string;
  /** One line for the button / rulebook. */
  desc: string;
  /** Loads the next flick (true) or takes effect at once (false). */
  shot: boolean;
}

export const ITEM_INFO: Record<ItemKind, ItemInfo> = {
  iron: { icon: "🪨", name: "무쇠알", desc: "다음에 튕기는 알이 3배 무거워져요 — 맞은 알이 훨씬 멀리 날아가요", shot: true },
  ghost: { icon: "👻", name: "유령알", desc: "다음에 튕기는 알이 내 알을 그냥 통과해요 — 내 알 뒤에 숨은 상대도 노릴 수 있어요", shot: true },
  bomb: { icon: "💣", name: "폭탄알", desc: "다음에 튕기는 알이 처음 부딪히는 순간 펑! 주변 알을 모두 밀쳐내요 (내 알도!)", shot: true },
  guard: { icon: "🛡️", name: "울타리", desc: "내 다음 차례까지 내 알이 판 끝에서 한 번씩 튕겨 돌아와요", shot: false },
  extra: { icon: "✌️", name: "한 번 더", desc: "이번 차례가 끝나도 한 번 더 튕겨요", shot: false },
  revive: { icon: "🐣", name: "부활", desc: "떨어진 내 알 하나를 내 쪽 빈자리로 되돌려 놓아요", shot: false },
};

/** Draw pool weights (sum 100). 🐣 is never dealt at round start (nothing has fallen yet). */
const WEIGHTS: Record<ItemKind, number> = { iron: 18, ghost: 14, bomb: 16, guard: 20, extra: 16, revive: 16 };

/** Picks an item from `r` ∈ [0, 1). */
export function pickItem(r: number, allowRevive: boolean): ItemKind {
  const pool = ITEM_KINDS.filter((k) => allowRevive || k !== "revive");
  const total = pool.reduce((a, k) => a + WEIGHTS[k], 0);
  let x = r * total;
  for (const k of pool) {
    x -= WEIGHTS[k];
    if (x < 0) return k;
  }
  return pool[pool.length - 1];
}

export const isItemKind = (v: unknown): v is ItemKind => typeof v === "string" && (ITEM_KINDS as readonly string[]).includes(v);
