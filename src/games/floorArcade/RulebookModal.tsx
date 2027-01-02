"use client";

import { useState, type ReactNode } from "react";
import Overlay from "@/components/Overlay";
import { ARRIVE, BALL_HIT, BALL_LOSS, COLOR_CLEAR, FALL_COST, FINAL_K, GOLD, MASH, MODES, MODE_INFO, OUT_MS, RANK_POINTS, SHOVE, SURVIVE_BONUS, type ModeId } from "./data";

const LIST = "list-disc space-y-1.5 pl-4 break-keep text-white/70 light:text-slate-600";
const TABS = [
  { id: "basic", label: "🕹️ 기본" },
  { id: "modes", label: "🎲 모드 8종" },
  { id: "score", label: "🏆 점수" },
] as const;

const MORE: Record<ModeId, string> = {
  drop: `초록 칸에서 버티면 든 💎 + ${SURVIVE_BONUS}점을 저장해요. 떨어지면 든 💎를 다 잃어요. 뒤로 갈수록 초록 칸이 줄고 늦게 켜져요.`,
  holes: "구멍이 점점 빨라지고 늘어나요. 칸이 덜컹거리며 붉어지면 곧 사라져요.",
  gap: "한 줄짜리 틈이 바닥을 훑고 지나가요. 나중엔 두 줄이 십자로 와요.",
  color: `5초마다 칸이 새로 깔려요. 내 칸을 가장 먼저 다 밟으면 +${COLOR_CLEAR}점, 남의 칸은 밟아도 0점이에요.`,
  mole: `🐹 칸은 1점, ⭐ 칸은 ${GOLD}점. 점점 빨리 사라져요.`,
  path: `먼저 건넌 차례로 ${ARRIVE.join(" · ")}점 (그 뒤도 ${ARRIVE[2]}점). 떨어지면 출발 줄로 돌아가요. 세 번 건너요.`,
  freeze: "노란불이 켜지면 곧 빨간불! 빨간불에 움직이면 발밑이 꺼져요. 밀려서 움직여도 걸려요.",
  ball: `👊로 공을 치면 내 공이 돼요. 내 공에 남이 맞으면 +${BALL_HIT}점, 맞은 사람은 −${BALL_LOSS}점. 공은 뛰어넘을 수 있어요.`,
};

function Sec({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500">{title}</h3>
      {children}
    </section>
  );
}

/** 게임 중 📖 버튼 — 전체 룰북(boardGameRule/바닥오락실/바닥오락실.md)의 요약 */
export default function RulebookModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("basic");
  return (
    <Overlay title="📖 바닥 오락실 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-4 text-sm text-white/80 light:text-slate-700">
        <div className="flex flex-wrap gap-1.5" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`rounded-full border px-3 py-1 text-xs font-bold ${tab === t.id ? "border-amber-400 bg-amber-500/20 text-amber-100 light:text-amber-800" : "border-white/15 text-white/60 light:border-slate-300 light:text-slate-600"}`}>
              {t.label}
            </button>
          ))}
        </div>
        {tab === "basic" && (
          <>
            <Sec title="한눈에">
              <ul className={LIST}>
                <li>
                  <b>라운드마다 다른 모드</b>가 나와요. 마지막 라운드는 {MASH.emoji} <b>{MASH.name}</b> — 10초마다 모드가 바뀌고 점수가 {FINAL_K}배예요.
                </li>
                <li>
                  색이 바뀌는 건 <b>경고</b>, 칸이 사라지는 건 <b>결과</b>예요. 붉게 덜컹거리는 칸에서 벗어나세요.
                </li>
                <li>
                  떨어져도 탈락은 없어요. 볼풀에 퐁 빠졌다가 {OUT_MS / 1000}초 뒤 돌아와요.
                </li>
                <li>칸이 막 사라진 순간에도 아주 잠깐은 점프할 수 있어요. 포기하지 마세요!</li>
              </ul>
            </Sec>
            <Sec title="👊 밀치기">
              <ul className={LIST}>
                <li>앞에 있는 사람을 휙 밀어요. {SHOVE.cd / 1000}초마다 쓸 수 있어요.</li>
                <li>점수는 없지만, 구멍 앞에서 밀면 상대가 떨어져요.</li>
              </ul>
            </Sec>
            <Sec title="조작">
              <ul className={LIST}>
                <li>컴퓨터: WASD · 방향키로 뛰기, Space 점프, J · Shift · 마우스 왼쪽 밀치기</li>
                <li>휴대폰: 왼쪽 막대로 뛰고, 오른쪽 점프 · 👊 단추</li>
              </ul>
            </Sec>
          </>
        )}
        {tab === "modes" && (
          <ul className="flex flex-col gap-2">
            {MODES.map((m) => (
              <li key={m} className="flex items-start gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 light:border-slate-200">
                <span className="text-xl leading-none">{MODE_INFO[m].emoji}</span>
                <span className="break-keep">
                  <b>{MODE_INFO[m].name}</b> — {MODE_INFO[m].rule}
                  <span className="mt-0.5 block text-xs text-white/55 light:text-slate-500">{MORE[m]}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {tab === "score" && (
          <>
            <Sec title="라운드 점수 → 등수 점수">
              <ul className={LIST}>
                <li>
                  라운드가 끝나면 그 라운드에서 모은 점수로 등수를 매기고, 1등부터 <b>{RANK_POINTS.join(" · ")}점</b>을 받아요.
                </li>
                <li>같은 점수면 같은 등수, 같은 점수예요. 0점이면 등수 점수도 0점이에요.</li>
                <li>
                  {MASH.emoji} {MASH.name}은 등수 점수가 {FINAL_K}배예요.
                </li>
                <li>
                  떨어지면 그 라운드 점수에서 −{FALL_COST}점. 🕳️ 바닥 낙하는 든 💎를, 🧠 길 외우기는 시간을 잃는 걸로 대신해요.
                </li>
              </ul>
            </Sec>
            <Sec title="우승">
              <ul className={LIST}>
                <li>등수 점수를 모두 더해 가장 많은 사람이 우승해요.</li>
                <li>같으면 1등을 더 많이 한 사람, 그래도 같으면 라운드 점수를 모두 더해 가려요.</li>
              </ul>
            </Sec>
          </>
        )}
      </div>
    </Overlay>
  );
}
