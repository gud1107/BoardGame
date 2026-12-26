import type { Generation, GameState, Seat } from "./engine";
import { creedOf, lawOf } from "./society";

/**
 * 철학 성향 카드 (rulebook §7) — reads a finished game's public record and says
 * how one person voted before and after they knew who they would be. No score,
 * no right answer: it's the conversation the game is for.
 */

export interface PhilosophyProfile {
  icon: string;
  title: string;
  text: string;
  /** plain facts, most telling first */
  facts: string[];
  /** votes cast (abstentions excluded) */
  votes: number;
  /** votes that fit / went against the creed */
  creedYes: number;
  creedNo: number;
  /** votes for / against own expected gain, only while a hint said something */
  selfYes: number;
  selfNo: number;
  /** % of 🤲/🗽 votes on the sharing side under a thick veil / a thin one; null = no such vote */
  shareBefore: number | null;
  shareAfter: number | null;
}

/** Which way a creed leans on a law: +1 likes it, −1 dislikes it, 0 doesn't care. */
export function creedLean(creed: number, lawId: number, comp: readonly number[]): -1 | 0 | 1 {
  const law = lawOf(lawId);
  const here = comp.map((_, i) => i).filter((i) => comp[i] > 0);
  const top = here[0];
  const low = here[here.length - 1];
  const value =
    creed === 0
      ? law.deltas[low]
      : creed === 1
        ? here.reduce((a, c) => a + law.deltas[c] * comp[c], 0)
        : creed === 2
          ? law.deltas[low] - law.deltas[top]
          : creed === 3
            ? law.lean === "free"
              ? 1
              : law.lean === "share"
                ? -1
                : 0
            : law.deltas[top];
  return Math.sign(value) as -1 | 0 | 1;
}

/** Average income change a law promised this seat, given what its hint said. 0 under the thick veil. */
export function selfLean(g: Pick<Generation, "hints" | "veil">, seat: Seat, lawId: number, comp: readonly number[]): -1 | 0 | 1 {
  if (g.veil === 0) return 0;
  const hint = g.hints[seat] ?? [];
  const weight = hint.reduce((a, c) => a + comp[c], 0) || 1;
  const avg = hint.reduce((a, c) => a + lawOf(lawId).deltas[c] * comp[c], 0) / weight;
  return Math.abs(avg) < 0.5 ? 0 : avg > 0 ? 1 : -1;
}

const pct = (yes: number, all: number): number | null => (all === 0 ? null : Math.round((yes / all) * 100));

export function profileOf(s: Pick<GameState, "history" | "comp" | "creeds">, seat: Seat): PhilosophyProfile {
  const creed = creedOf(s.creeds[seat]);
  let votes = 0;
  let abstained = 0;
  let creedYes = 0;
  let creedNo = 0;
  let selfYes = 0;
  let selfNo = 0;
  const share = { before: [0, 0], after: [0, 0] };
  for (const g of s.history) {
    g.bills.forEach((bill, i) => {
      const side = g.ballots[seat].sides[i];
      if (side === 0) {
        abstained++;
        return;
      }
      votes++;
      const c = creedLean(creed.id, bill, s.comp);
      if (c !== 0) {
        if (c === side) creedYes++;
        else creedNo++;
      }
      const me = selfLean(g, seat, bill, s.comp);
      if (me !== 0) {
        if (me === side) selfYes++;
        else selfNo++;
      }
      const lean = lawOf(bill).lean;
      if (lean !== "common") {
        const slot = g.veil <= 1 ? share.before : share.after;
        slot[1]++;
        if ((lean === "share") === (side === 1)) slot[0]++;
      }
    });
  }
  const shareBefore = pct(share.before[0], share.before[1]);
  const shareAfter = pct(share.after[0], share.after[1]);
  const creedRate = creedYes / Math.max(1, creedYes + creedNo);
  const selfRate = selfYes / Math.max(1, selfYes + selfNo);
  const shift = shareBefore === null || shareAfter === null ? 0 : shareAfter - shareBefore;

  const facts: string[] = [];
  if (selfYes + selfNo > 0) facts.push(`신분 힌트를 받은 뒤, 내게 유리한 쪽에 ${selfYes}번 · 불리한 쪽에 ${selfNo}번 투표했어요`);
  if (creedYes + creedNo > 0) facts.push(`${creed.icon} ${creed.name}의 신념에 맞게 ${creedYes}번 · 어긋나게 ${creedNo}번 투표했어요`);
  if (shareBefore !== null && shareAfter !== null) facts.push(`나눔 쪽에 선 비율: 장막이 두꺼울 때 ${shareBefore}% → 얇아진 뒤 ${shareAfter}%`);
  if (abstained > 0) facts.push(`${abstained}번은 어느 쪽도 고르지 않았어요`);

  const base = { facts, votes, creedYes, creedNo, selfYes, selfNo, shareBefore, shareAfter };
  if (votes === 0 || abstained > votes) return { ...base, icon: "🤫", title: "침묵하는 시민", text: "고르지 않는 것도 선택일까요? 남들이 정한 세상에서 살아 봤어요." };
  if (creedRate >= 0.8 && selfRate >= 0.8) return { ...base, icon: "🧲", title: "운 좋은 신념가", text: "믿음과 이익이 늘 같은 편이었어요. 둘이 갈렸다면 어느 쪽을 골랐을까요?" };
  if (creedRate >= 0.8) return { ...base, icon: "🗿", title: `흔들리지 않는 ${creed.name}`, text: "내가 누구로 태어나든 믿는 대로 투표했어요." };
  if (selfNo > selfYes) return { ...base, icon: "🕊️", title: "손해 보는 양심가", text: "내게 불리한 줄 알면서도 다른 쪽에 손을 들었어요." };
  if (Math.abs(shift) >= 40) return { ...base, icon: "🌗", title: "장막이 바꾼 사람", text: shift < 0 ? "아무것도 모를 땐 나누자고 했는데, 알고 나니 생각이 달라졌어요." : "알고 나니 오히려 나누는 쪽으로 마음이 기울었어요." };
  if (selfRate >= 0.75) return { ...base, icon: "🎭", title: "장막 앞의 현실주의자", text: "내 자리가 보이기 시작하자 이익을 따라 움직였어요. 비난할 수 있는 사람이 있을까요?" };
  return { ...base, icon: "⚖️", title: "저울질하는 사람", text: "믿음과 이익 사이를 오가며 매번 새로 고민했어요." };
}
