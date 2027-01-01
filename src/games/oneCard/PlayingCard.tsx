import { attackPower, cardLabel, isJoker, isRed, rankLabel, rankOf, roleOf, SUIT_SYMBOLS, suitOf, type CardRole } from "./cards";

/** Okabe-Ito seat colors, always shown with the name or its first letter, never alone. */
export const SEAT_COLORS = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#CC79A7", "#D55E00", "#0072B2", "#bbbbbb"];

/** A player marker: seat color + the first letter of the name. Not a number: next to the turn order a number reads as a place in line. */
export function SeatDot({ seat, name, className = "h-5 w-5 text-[11px]" }: { seat: number; name: string; className?: string }) {
  return (
    <b className={`inline-flex shrink-0 items-center justify-center rounded-full leading-none text-slate-950 ${className}`} style={{ background: SEAT_COLORS[seat % SEAT_COLORS.length] }} aria-hidden>
      {Array.from(name)[0] ?? ""}
    </b>
  );
}

export type CardSize = "sm" | "handSm" | "hand" | "pile";
const BOX: Record<CardSize, string> = {
  sm: "h-9 w-6 rounded",
  handSm: "h-[4.6rem] w-[3.1rem] rounded-lg sm:h-[5.4rem] sm:w-[3.7rem]",
  hand: "h-[5.4rem] w-[3.7rem] rounded-xl sm:h-[6.6rem] sm:w-[4.5rem]",
  pile: "h-24 w-16 rounded-xl sm:h-32 sm:w-[5.4rem]",
};
const CORNER: Record<CardSize, string> = { sm: "text-[10px]", handSm: "text-[15px] sm:text-lg", hand: "text-lg sm:text-[1.4rem]", pile: "text-xl sm:text-[1.6rem]" };
const CENTER: Record<CardSize, string> = { sm: "text-[13px]", handSm: "text-2xl sm:text-3xl", hand: "text-3xl sm:text-4xl", pile: "text-4xl sm:text-5xl" };

/** What the card does, in the player's words, printed along its bottom edge. */
const ROLE_TAG: Partial<Record<CardRole, { text: string; cls: string }>> = {
  skip: { text: "점프", cls: "bg-amber-500 text-slate-950" },
  reverse: { text: "방향", cls: "bg-sky-600 text-white" },
  again: { text: "한번더", cls: "bg-emerald-600 text-white" },
  change: { text: "무늬", cls: "bg-violet-600 text-white" },
  block: { text: "2 막기", cls: "bg-slate-500 text-white" },
};

export const BACK_BG = "bg-[repeating-linear-gradient(45deg,#7f1d1d_0_5px,#991b1b_5px_10px)]";

/** A playing card face (or back when `card` < 0). Rank + suit symbol always shown — never color alone. */
export default function PlayingCard({ card, size, playable, dim, onClick, title }: { card: number; size: CardSize; playable?: boolean; dim?: boolean; onClick?: () => void; title?: string }) {
  const label = title ?? cardLabel(card);
  const base = `relative flex shrink-0 select-none flex-col items-center justify-center border-2 font-black leading-none transition duration-150 ${BOX[size]}`;
  if (card < 0) return <div className={`${base} border-white/50 ${BACK_BG}`} title={label} aria-label={label} />;
  const joker = isJoker(card);
  const color = joker ? (card === 53 ? "#a21caf" : "#111827") : isRed(card) ? "#d01c1c" : "#0b1220";
  const ring = playable ? "border-amber-400 shadow-[0_0_0_2px_#fbbf24,0_0_14px_rgba(251,191,36,0.75)] hover:-translate-y-1.5 active:scale-95" : "border-white/90 shadow-[0_2px_5px_rgba(0,0,0,0.35)]";
  const power = attackPower(card);
  const tag = power > 0 ? { text: `공격 +${power}`, cls: "bg-rose-600 text-white" } : joker ? undefined : ROLE_TAG[roleOf(card)];
  const body = (
    <>
      {joker ? (
        <>
          <span className={`${CENTER[size]} ${card === 53 ? "" : "grayscale"}`}>🃏</span>
          {size !== "sm" && <span className="absolute inset-x-0 top-1 text-center text-[11px] tracking-tight sm:text-xs">{card === 53 ? "컬러" : "흑백"}</span>}
        </>
      ) : (
        <>
          <span className={`absolute left-1 top-1 flex flex-col items-center ${CORNER[size]}`}>
            <span>{rankLabel(rankOf(card))}</span>
            {size === "sm" && <span>{SUIT_SYMBOLS[suitOf(card)]}</span>}
          </span>
          {size !== "sm" && <span className={`${CENTER[size]} ${tag ? "mt-0.5" : "mt-3"}`}>{SUIT_SYMBOLS[suitOf(card)]}</span>}
        </>
      )}
      {tag && size !== "sm" && <span className={`absolute inset-x-0.5 bottom-0.5 rounded-md py-[3px] text-center text-[10px] font-black leading-none tracking-tight sm:text-[11px] ${tag.cls}`}>{tag.text}</span>}
    </>
  );
  const cls = `${base} ${ring} ${dim ? "brightness-[0.62] saturate-50" : ""} bg-gradient-to-b from-white to-slate-100`;
  if (onClick)
    return (
      <button type="button" onClick={onClick} className={`${cls} cursor-pointer`} style={{ color }} title={label} aria-label={label}>
        {body}
      </button>
    );
  return (
    <div className={cls} style={{ color }} title={label} aria-label={label}>
      {body}
    </div>
  );
}
