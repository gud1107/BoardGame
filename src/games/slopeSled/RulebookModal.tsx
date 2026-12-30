"use client";

import { useState, type ReactNode } from "react";
import Overlay from "@/components/Overlay";
import { BALL_CD_MS, CRASH_MS, FALL_MS, RACE_LEN, RANK_POINTS, RIDES, RIDE_INFO, SEAT_COLOR_NAMES, SEAT_SYMBOLS } from "./data";

const LIST = "list-disc space-y-1.5 pl-4 break-keep text-white/70 light:text-slate-600";
const TABS = [
  { id: "basic", label: "🛷 기본" },
  { id: "road", label: "🌲 비탈길" },
  { id: "party", label: "👊 여럿이" },
  { id: "ride", label: "🔴 탈것" },
] as const;

function Sec({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500">{title}</h3>
      {children}
    </section>
  );
}

/** 게임 중 📖 버튼 — 전체 룰북(boardGameRule/비탈길썰매/비탈길썰매.md)의 요약 */
export default function RulebookModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("basic");
  return (
    <Overlay title="📖 비탈길 썰매 룰북" onClose={onClose} wide>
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
                <li>썰매는 저절로 내려가요. <b>좌우로 피하면서</b> 뒤에서 쫓아오는 눈사태보다 빨리 달아나요.</li>
                <li>눈사태에 따라잡히면 그 판은 끝이에요.</li>
              </ul>
            </Sec>
            <Sec title="조작">
              <ul className={LIST}>
                <li>휴대폰: 화면을 좌우로 끌기 · 💨 누르고 있기 · 👊 단추</li>
                <li>컴퓨터: ←→(A·D) 방향 · ↑(W) 웅크리기 · Space 단추</li>
                <li>💨 <b>웅크리기</b>: 빨라지지만 방향이 둔해져요. 앞이 트였을 때!</li>
                <li>👊 <b>단추 하나</b>: 옆에 누가 있으면 밀치기, 공중에 혼자면 🌀 회전.</li>
              </ul>
            </Sec>
            <Sec title="빨라지는 법">
              <ul className={LIST}>
                <li>🐟 붕어빵을 지나가면 잠깐 빨라져요. 붕어빵이 놓인 길은 늘 지나갈 수 있는 길이에요.</li>
                <li>🌀 점프대에서 뜨자마자 돌면, 착지할 때 크게 빨라져요. <b>다 못 돌고 떨어지면 넘어져요.</b></li>
                <li>💨 나무 옆을 아슬아슬하게 스쳐도 조금 빨라져요.</li>
                <li>앞사람 바로 뒤에 붙으면 바람을 덜 받아요.</li>
              </ul>
            </Sec>
          </>
        )}
        {tab === "road" && (
          <Sec title="비탈길에서 만나는 것들">
            <ul className={LIST}>
              <li>🌲 나무 · 🪨 바위: 부딪히면 {(CRASH_MS / 1000).toFixed(1)}초쯤 굴러요. 바위는 뛰어넘을 수 있어요.</li>
              <li>⛄ 눈사람: 뚫고 지나갈 수 있지만 느려져요.</li>
              <li>🧊 <b>빙하 틈</b>: 주황 화살표 점프대로만 건널 수 있어요. 빠지면 {(FALL_MS / 1000).toFixed(1)}초 뒤 건너편으로 기어 나와요.</li>
              <li>🟦 얼음판: 빠르지만 방향이 잘 안 들어요. 미리 자리를 잡으세요.</li>
              <li>길 밖 푹신한 눈에서는 많이 느려져요. 굽잇길에서는 바깥으로 쏠려요.</li>
              <li>어떤 판이든 <b>지나갈 수 있는 길이 꼭 있어요</b>.</li>
            </ul>
          </Sec>
        )}
        {tab === "party" && (
          <>
            <Sec title="놀이 방법 (2~8명)">
              <ul className={LIST}>
                <li>🏠 <b>산장까지 경주</b>: {RACE_LEN.toLocaleString()}m. 먼저 닿은 순서 → 묻힌 사람은 멀리 간 순서.</li>
                <li>🌨️ <b>마지막 썰매</b>: 끝이 없어요. 눈사태가 점점 빨라지고, 오래 버틴 순서예요.</li>
                <li>판마다 {RANK_POINTS.join(" · ")}점. 모든 판을 더해서 순위를 정해요.</li>
                <li>동점이면 판을 더 많이 이긴 사람 → 마지막 판에서 앞선 사람.</li>
              </ul>
            </Sec>
            <Sec title="👊 밀치기">
              <ul className={LIST}>
                <li>바로 옆 사람을 옆으로 밀어내요. <b>빙하 틈 앞 점프대</b>에서 가장 무서워요!</li>
                <li>공중에서 밀리면 더 멀리 날아가고, 돌던 회전도 끊겨요.</li>
                <li>웅크리고 있으면 덜 밀려요. 한 번 밀린 사람은 잠깐 동안 다시 안 밀려요.</li>
                <li>아무도 없는데 누르면 헛손질 — 조금 느려져요.</li>
              </ul>
            </Sec>
            <Sec title="⛄ 눈덩이 복수 (옵션)">
              <ul className={LIST}>
                <li>묻힌 사람은 {(BALL_CD_MS / 1000).toFixed(1)}초마다 큰 눈덩이를 굴려요. 맞은 썰매는 느려지고 휘청거려요.</li>
                <li>달리는 사람에게는 눈 위에 <b>빨간 줄</b>로 미리 보여요. 줄에서 비키거나 뛰면 피해요.</li>
              </ul>
            </Sec>
            <Sec title="자리 표시">
              <p className="break-keep text-white/70 light:text-slate-600">{SEAT_SYMBOLS.map((s, i) => `${s} ${SEAT_COLOR_NAMES[i]}`).join(" · ")} — 등에도 모양이 붙어 있어요.</p>
            </Sec>
          </>
        )}
        {tab === "ride" && (
          <Sec title="탈것 (방에 들어갈 때 골라요)">
            <ul className="flex flex-col gap-2">
              {RIDES.map((r) => (
                <li key={r} className="flex items-start gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 light:border-slate-200">
                  <span className="text-xl leading-none">{RIDE_INFO[r].emoji}</span>
                  <span className="break-keep">
                    <b>{RIDE_INFO[r].name}</b> — {RIDE_INFO[r].desc}
                  </span>
                </li>
              ))}
            </ul>
          </Sec>
        )}
      </div>
    </Overlay>
  );
}
