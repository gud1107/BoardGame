"use client";

import { useState } from "react";
import Overlay from "@/components/Overlay";
import { KINDS } from "./data";
import { AIM_TIMEOUT_MS, aimMs, BUSY_TABLE, TICKETS_PER_STAR, WISH_BONUS } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500";
const LIST = "list-disc space-y-1.5 pl-4 break-keep text-white/70 light:text-slate-600";

type Tab = "basic" | "claw" | "score" | "controls";
const TABS: { id: Tab; label: string }[] = [
  { id: "basic", label: "🧸 기본" },
  { id: "claw", label: "✊ 집게 요령" },
  { id: "score", label: "⭐ 점수" },
  { id: "controls", label: "🎮 조작" },
];

/** 게임 중 📖 버튼 — boardGameRule/인형뽑기한판/인형뽑기한판.md 의 앱 적용판. */
export default function RulebookModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("basic");
  return (
    <Overlay title="📖 인형뽑기 한판 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-4 text-sm text-white/80 light:text-slate-700">
        <div className="flex flex-wrap gap-1.5" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`rounded-full border px-3 py-1 text-xs font-bold ${tab === t.id ? "border-pink-400 bg-pink-500/20 text-pink-100 light:text-pink-800" : "border-white/15 text-white/60 light:border-slate-300 light:text-slate-600"}`}>
              {t.label}
            </button>
          ))}
        </div>

        {tab === "basic" && (
          <>
            <section>
              <h3 className={H3}>목표</h3>
              <p className="break-keep text-white/70 light:text-slate-600">기계 한 대를 모두 같이 써요. 앞사람이 밀어 놓은 인형이 바로 내 기회! 코인을 다 쓸 때까지 인형을 뽑아 ⭐을 가장 많이 모으면 이겨요.</p>
            </section>
            <section>
              <h3 className={H3}>차례</h3>
              <ul className={LIST}>
                <li>한 바퀴에 한 사람이 코인 하나씩. 다음 바퀴는 <b>별이 적은 사람부터</b> 해요.</li>
                <li>고르는 시간은 {AIM_TIMEOUT_MS / 1000}초({BUSY_TABLE}명부터는 {aimMs(BUSY_TABLE) / 1000}초). 다 되면 집게가 그 자리에서 저절로 내려가요.</li>
                <li>바퀴가 끝날 때마다 빈자리만큼 새 인형이 들어와요. 마지막 바퀴 전에는 <b>🐷 황금 돼지</b>가 떨어져요(둘이 하면 한 바퀴 더 일찍).</li>
                <li>혼자 하면 코인이 두 배(힘 코인도 2개). 마지막 코인 3개가 남으면 황금 돼지가 나와요.</li>
              </ul>
            </section>
          </>
        )}

        {tab === "claw" && (
          <section>
            <h3 className={H3}>잘 뽑는 법</h3>
            <ul className={LIST}>
              <li><b>겨누기</b> — 인형의 <b>머리와 몸 사이</b>가 가장 잘 잡혀요. 👀 옆에서 보기로 앞뒤 거리를 꼭 확인하세요.</li>
              <li><b>흔들림</b> — 급하게 멈추면 집게가 흔들려요. 멎은 다음 내리면 정확해요.</li>
              <li><b>악력</b> — 잡은 인형은 무게와 흔들림 때문에 점점 미끄러져요. 막대가 바닥나면 그 자리에서 툭!</li>
              <li><b>✊ 꽉 잡기</b> — 올라가는 동안 딱 한 번. 흔들림 바늘이 <b>금색 가운데</b>일 때 누르면 크게, 초록이면 조금 회복해요. 빨강이면 오히려 미끄러져요. 처음 세 번은 가운데에서 바늘이 느려져요.</li>
              <li><b>🔥 힘 코인</b> — 한 사람에 하나. 내리기 전에 켜면 이번 코인은 훨씬 천천히 미끄러져요. 무거운 인형용으로 아껴 두세요.</li>
              <li>출구에서 먼 인형일수록 오래 버텨야 해요. 놓쳐도 출구 쪽으로 옮겨 놓은 셈이지만, 다음 사람이 가져갈 수도 있어요.</li>
              <li>옆 인형이 밀려서 출구로 떨어져도 뽑은 걸로 쳐요.</li>
            </ul>
          </section>
        )}

        {tab === "score" && (
          <>
            <section>
              <h3 className={H3}>인형</h3>
              <ul className="grid grid-cols-2 gap-1.5 text-white/75 light:text-slate-600">
                {KINDS.map((k) => (
                  <li key={k.id} className="rounded-lg bg-white/[0.05] px-2 py-1.5 light:bg-slate-50">
                    {k.emoji} {k.name} <b>⭐{k.stars}</b> <span className="text-xs text-white/50 light:text-slate-500">{k.size === "S" ? "가벼움" : k.size === "M" ? "보통" : "무거움"}</span>
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h3 className={H3}>보너스</h3>
              <ul className={LIST}>
                <li><b>💗 소원 인형</b> — 사람마다 하나씩 달라요. 내 소원 인형을 뽑을 때마다 ⭐+{WISH_BONUS}. 상자 안에서 하트가 떠 있어요.</li>
                <li><b>🎫 예측</b> — 남의 차례에는 「뽑는다 / 놓친다」를 골라요. 집게가 내려가기 전까지 바꿀 수 있고, 맞히면 티켓 1장. {TICKETS_PER_STAR}장마다 ⭐1.</li>
                <li>동점이면 뽑은 인형 수 → 티켓 수. 그래도 같으면 공동 순위예요.</li>
              </ul>
            </section>
          </>
        )}

        {tab === "controls" && (
          <section>
            <h3 className={H3}>조작</h3>
            <ul className={LIST}>
              <li><b>휴대폰</b> — 왼쪽 조이스틱을 끌어 움직이고, 오른쪽 큰 단추로 내리기 · 꽉!</li>
              <li><b>컴퓨터</b> — ←↑↓→ 또는 WASD로 이동, Space로 내리기 · 꽉!, C로 옆에서 보기, F로 힘 코인.</li>
              <li>옆에서 볼 때는 조이스틱도 화면에 보이는 방향대로 움직여요.</li>
              <li>노란 고리(조준 빛)는 집게가 닿을 자리예요. 방장이 끌 수 있어요.</li>
            </ul>
          </section>
        )}
      </div>
    </Overlay>
  );
}
