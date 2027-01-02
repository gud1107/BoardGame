import { Fragment } from "react";

/**
 * A player name for narrow chips. A bot is "🤖 [Lv.5] AI 봇 2": cut off on a
 * phone it reads "🤖 [Lv.5]…" and every bot looks the same, so phones drop the
 * part in the middle ("🤖 봇 2"). Wider screens — and human names — stay as is.
 */
const LEVEL_TAG = /((?:\[Lv\.\d+\] )?AI )(?=봇 \d)/;

export function nameParts(text: string): { text: string; level: boolean }[] {
  return text
    .split(new RegExp(LEVEL_TAG, "g"))
    .filter((part) => part !== "")
    .map((part) => ({ text: part, level: /^(\[Lv\.\d+\] )?AI $/.test(part) }));
}

/** `children` can be missing at run time: a seat whose name hasn't arrived yet renders nothing. */
export default function SeatName({ children }: { children: string | null | undefined }) {
  if (!children) return null;
  return (
    <>
      {nameParts(children).map((p, i) => (p.level ? <span key={i} className="max-sm:hidden">{p.text}</span> : <Fragment key={i}>{p.text}</Fragment>))}
    </>
  );
}
