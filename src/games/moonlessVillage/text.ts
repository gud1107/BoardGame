import { ROLES, type RoleId } from "./roles";
import type { GameState, Phase, Statement, Verdict } from "./engine";

/** "3번" — statements use seat numbers; the circle shows the same number on every token. */
export const seatNo = (seat: number) => `${seat + 1}번`;
const list = (seats: number[]) => seats.map(seatNo).join("·");

export function nightLabel(n: number, when: "night" | "day" = "night"): string {
  if (when === "day") return `${n}일째 낮`;
  return n === 1 ? "첫째 밤" : `${n}번째 밤`;
}

export function roleLabel(r: RoleId | null | undefined): string {
  if (!r) return "알 수 없음";
  return `${ROLES[r].emoji} ${ROLES[r].name}`;
}

/** One statement as a Korean sentence. */
export function stmtText(st: Statement): string {
  switch (st.kind) {
    case "count":
      if (st.about !== undefined) return `${seatNo(st.about)}의 양옆(${list(st.seats) || "없음"}) 중 악한 사람 ${st.value}명`;
      return `${list(st.seats)} 중 악한 사람 ${st.value}명`;
    case "demon":
      return `${list(st.seats)} 중에 악령이 ${st.value === 1 ? "있다" : "없다"}`;
    case "minion":
      return `${list(st.seats)} 중 한 명은 앞잡이`;
    case "good":
      return `${seatNo(st.seats[0])}은(는) 선한 사람`;
    case "evil":
      return `${seatNo(st.seats[0])}은(는) ${st.value === 1 ? "악한 자" : "선한 사람"}`;
    case "same":
      return `${seatNo(st.seats[0])}와(과) ${seatNo(st.seats[1])}은(는) ${st.value === 1 ? "같은 편" : "다른 편"}`;
    case "role":
      return `${seatNo(st.seats[0])}의 역할은 ${roleLabel(st.role)}`;
    case "protect":
      return `${seatNo(st.seats[0])}을(를) 지켰다`;
    case "master":
      return `${seatNo(st.seats[0])}을(를) 주인으로 골랐다`;
  }
}

export const VERDICT_LABEL: Record<Verdict, string> = { true: "✅ 사실", misread: "🌀 감지 착오", false: "⚠️ 거짓" };

export function phaseLabel(s: Pick<GameState, "phase" | "night" | "day">): { icon: string; text: string } {
  const map: Record<Phase, { icon: string; text: string }> = {
    night: { icon: "🌙", text: nightLabel(s.night) },
    stNight: { icon: "📜", text: `${nightLabel(s.night)} · 진행자 정리 중` },
    dawn: { icon: "🌅", text: `${s.day}일째 새벽` },
    day: { icon: "☀️", text: `${s.day}일째 낮 · 토론` },
    nominate: { icon: "⚖️", text: `${s.day}일째 · 지명` },
    defense: { icon: "🗣️", text: `${s.day}일째 · 변론` },
    vote: { icon: "🗳️", text: `${s.day}일째 · 투표` },
    execution: { icon: "🪓", text: `${s.day}일째 · 처형` },
    ended: { icon: "🏁", text: "게임 끝" },
  };
  return map[s.phase];
}

/** Statement templates a role can claim (claim builder + bots' bluff list). */
export type Template = "minion" | "teacher" | "fence" | "shaman" | "well" | "face" | "mortician" | "magpie" | "protect" | "master";
export const ROLE_TEMPLATES: Partial<Record<RoleId, Template>> = {
  lamplighter: "minion",
  teacher: "teacher",
  fencewatcher: "fence",
  shaman: "shaman",
  wellkeeper: "well",
  physiognomist: "face",
  mortician: "mortician",
  magpie: "magpie",
  constable: "protect",
  servant: "master",
};
