"use client";

import { useState, type ReactNode } from "react";
import Overlay from "@/components/Overlay";
import { ACORN_GAIN, CHARGE_MAX, CHARGE_MS, CHEF_RUN_MS, DEAD_PCT, ENDLESS_MS, GRID_CD_MS, HEATS, HEAT_INFO, REVENGE_CD_MS, RUN_MS, SEAT_COLOR_NAMES, SEAT_SYMBOLS, SECTIONS } from "./data";

const LIST = "list-disc space-y-1.5 pl-4 break-keep text-white/70 light:text-slate-600";
const TABS = [
  { id: "basic", label: "🥣 기본" },
  { id: "cuts", label: "🔪 칼질" },
  { id: "party", label: "🎉 여럿이" },
  { id: "chef", label: "👨‍🍳 주방장" },
] as const;

function Sec({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500">{title}</h3>
      {children}
    </section>
  );
}

/** 게임 중 📖 버튼 — 전체 룰북(boardGameRule/묵사발은싫어/묵사발은싫어.md)의 요약 */
export default function RulebookModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("basic");
  return (
    <Overlay title="📖 묵사발은 싫어! 룰북" onClose={onClose} wide>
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
            <Sec title="목표">
              <ul className={LIST}>
                <li>나는 도마 위의 도토리묵! 앞으로는 저절로 가요. <b>좌우로만 움직여</b> 칼을 피해 할머니 앞까지 가요 ({RUN_MS / 1000}초).</li>
                <li>칼에 닿으면 <b>그 선대로 잘려 나가고 큰 쪽이 남아요</b>. 가장자리면 조금, 한가운데면 반토막!</li>
                <li><b>{DEAD_PCT}%도 안 남으면 🥣 묵사발</b>. 도착했을 때 남은 %가 점수예요.</li>
              </ul>
            </Sec>
            <Sec title="조작">
              <ul className={LIST}>
                <li>휴대폰: 화면 아무 데나 대고 좌우로 끌기</li>
                <li>컴퓨터: ←→ 또는 A·D, 마우스로 끌기</li>
              </ul>
            </Sec>
            <Sec title="알아 두면 좋아요">
              <ul className={LIST}>
                <li>어떤 판이든 <b>한 번도 안 베이는 길이 꼭 있어요</b>.</li>
                <li>얇아지면 좁은 틈도 지나가요. 대신 한 번만 더 베이면 위험해요.</li>
                <li>🌰 도토리를 먹으면 {ACORN_GAIN}%씩 자라요 (100%까지).</li>
                <li>살짝 스친 건 💨 아슬! — 베인 게 아니에요.</li>
              </ul>
            </Sec>
            <Sec title="맛 (난이도)">
              <ul className={LIST}>
                {HEATS.map((h) => (
                  <li key={h}>
                    {HEAT_INFO[h].emoji} <b>{HEAT_INFO[h].name}</b> — {HEAT_INFO[h].desc}
                  </li>
                ))}
              </ul>
            </Sec>
          </>
        )}
        {tab === "cuts" && (
          <>
            <Sec title="칼은 이렇게 와요">
              <ul className={LIST}>
                <li>도마에 <b>빨간 선</b>이 뜨고, 점점 굵어지다가 그 자리에 칼이 떨어져요.</li>
                <li><b>보라 선</b>은 다른 사람이 놓은 칼이에요.</li>
              </ul>
            </Sec>
            <Sec title="여섯 토막 (10초씩)">
              <ul className="flex flex-col gap-2">
                {SECTIONS.map((s) => (
                  <li key={s.name} className="flex items-start gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 light:border-slate-200">
                    <span className="text-xl leading-none">{s.emoji}</span>
                    <span className="break-keep">
                      <b>{s.name}</b> — {s.tip}
                    </span>
                  </li>
                ))}
              </ul>
            </Sec>
            <Sec title="♾️ 끝없는 도마">
              <p className="break-keep text-white/70 light:text-slate-600">할머니까지의 거리가 없어요. 묵사발이 될 때까지 몇 초 버티나! 1분 뒤부터 토막이 섞이고 칼이 점점 빨라져요 (최대 {ENDLESS_MS / 60000}분).</p>
            </Sec>
          </>
        )}
        {tab === "party" && (
          <Sec title="🥣 다 함께 도망 (2~6명)">
            <ul className={LIST}>
              <li>모두 <b>똑같은 칼질</b>을 동시에 받아요. 흐릿한 묵이 다른 사람이에요. 서로 부딪히지 않아요.</li>
              <li>도착하면 남은 %만큼 점수. 묵사발은 버틴 만큼 0~9점 — 완주한 사람이 늘 앞서요.</li>
              <li>🥄 <b>사발의 복수</b> (옵션): 묵사발이 되면 {REVENGE_CD_MS / 1000}초마다 칼을 하나 놓을 수 있어요. 점수는 없어요.</li>
              <li>동점이면 덜 베인 사람 → 💨 아슬이 많은 사람 순서예요.</li>
              <li>자리 표시: {SEAT_SYMBOLS.map((s, i) => `${s} ${SEAT_COLOR_NAMES[i]}`).join(" · ")}</li>
            </ul>
          </Sec>
        )}
        {tab === "chef" && (
          <Sec title="👨‍🍳 돌아가며 주방장 (2~6명)">
            <ul className={LIST}>
              <li>한 판은 {CHEF_RUN_MS / 1000}초. 한 명이 주방장, 나머지는 묵이에요. 모두 같은 횟수만큼 주방장을 해요.</li>
              <li>주방장은 <b>도마를 그어서</b> 칼을 놓아요. 톡 누르면 세로 칼, 비스듬히 그으면 어슷썰기.</li>
              <li>기운 ◆ {CHARGE_MAX}칸, {(CHARGE_MS / 1000).toFixed(1)}초마다 한 칸. 썰기는 한 칸, 🎭 헛칼은 반 칸이에요.</li>
              <li>🧊 깍둑썰기는 세 줄을 한꺼번에 ({GRID_CD_MS / 1000}초마다). 헛칼은 떨어지기 직전에 사라져요.</li>
              <li>묵은 남은 %만큼, 주방장은 <b>묵들이 평균 잃은 %</b>만큼 점수를 받아요.</li>
            </ul>
          </Sec>
        )}
      </div>
    </Overlay>
  );
}
