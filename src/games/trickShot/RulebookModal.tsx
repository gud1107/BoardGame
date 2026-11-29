"use client";

import { useState } from "react";
import Overlay from "@/components/Overlay";
import { MAX_PLAYERS, MIN_PLAYERS, TIER_INFO } from "./engine";
import { KIND_INFO, KINDS } from "./stages";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500";
const LIST = "list-disc space-y-1.5 pl-4 text-white/70 light:text-slate-600";

type Tab = "basic" | "stages" | "score" | "end" | "controls";
const TABS: { id: Tab; label: string }[] = [
  { id: "basic", label: "🔫 기본" },
  { id: "stages", label: "🎪 스테이지" },
  { id: "score", label: "💯 점수" },
  { id: "end", label: "🏁 끝과 순위" },
  { id: "controls", label: "🎮 조작·팁" },
];

/** 게임 중 📖 버튼 — boardGameRule/트릭샷쇼/트릭샷쇼.md 의 앱 적용판. */
export default function RulebookModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("basic");
  return (
    <Overlay title="📖 트릭샷 쇼 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-4 text-sm text-white/80 light:text-slate-700">
        <div className="flex flex-wrap gap-1.5" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`rounded-full border px-3 py-1 text-xs font-bold ${tab === t.id ? "border-amber-400 bg-amber-500/20 text-amber-100 light:text-amber-800" : "border-white/15 text-white/60 light:border-slate-300 light:text-slate-600"}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "basic" && (
          <section>
            <h3 className={H3}>목표: 같은 무대, 누가 더 멋지게 쏘나</h3>
            <ul className={LIST}>
              <li>
                {MIN_PLAYERS}~{MAX_PLAYERS}명(혼자 연습 가능). 한 판은 6스테이지(종류마다 한 번) 또는 12스테이지예요.
              </li>
              <li>매 스테이지는 모두에게 <b>똑같은 상황</b>이에요 — 친구가 흔들리는 박자, 파이프 움직임, 무법자가 나오는 창문까지 같아요. 각자 자기 화면에서 동시에 쏴요.</li>
              <li>스테이지가 끝나면 점수(0~100)가 잠긴 채 보내지고, 모두 끝나면 한꺼번에 공개돼요.</li>
              <li>뒤로 갈수록 빨라지고(★), 🔥 하드 쇼는 처음부터 어려워요.</li>
            </ul>
          </section>
        )}

        {tab === "stages" && (
          <section>
            <h3 className={H3}>여섯 가지 상황</h3>
            <ul className={LIST}>
              {KINDS.map((k) => (
                <li key={k}>
                  {KIND_INFO[k].icon} <b>{KIND_INFO[k].name}</b> — {KIND_INFO[k].goal} <span className="text-white/50 light:text-slate-500">({KIND_INFO[k].warn})</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {tab === "score" && (
          <section>
            <h3 className={H3}>💯 스테이지 점수 (0~100)</h3>
            <ul className={LIST}>
              <li>🎯 목표 최대 70 — 구출한 친구 수, 맞힌 사과·무법자·과일 비율, 깡통 저글링 횟수, UFO 격추(못 하면 깎은 체력만큼 최대 42).</li>
              <li>🔫 명중률 최대 15 — 맞힌 총알 ÷ 쏜 총알. 목표를 거의 못 했으면 명중률 점수도 줄어요(아무 데나 안 쏘고 버티기 방지).</li>
              <li>⚡ 속도 최대 15 — 완전히 클리어했을 때만, 빨리 끝낼수록. (깡통 저글링은 종이 울릴 때까지 떠 있으면 만점)</li>
              <li>✨ 보너스 — 악당 헤드샷, 황금 사과·과일, 3연속 콤보, 정중앙 등. ⚠️ 감점 — 아군 사격 −10(폭탄·독사과 −12), 무법자 반격 −4.</li>
              <li>
                {TIER_INFO.perfect.icon} {TIER_INFO.perfect.min}+ · {TIER_INFO.great.icon} {TIER_INFO.great.min}+ · {TIER_INFO.good.icon} {TIER_INFO.good.min}+ · {TIER_INFO.meh.icon} {TIER_INFO.meh.min}+ · {TIER_INFO.miss.icon} 그 아래
              </li>
              <li>시간 안에 못 끝내면 그때까지의 기록이 자동 제출돼요.</li>
            </ul>
          </section>
        )}

        {tab === "end" && (
          <section>
            <h3 className={H3}>끝과 순위</h3>
            <ul className={LIST}>
              <li>모든 스테이지 점수 합이 가장 높은 사람이 우승. 같으면 한 스테이지 최고 점수, 그것도 같으면 공동 순위.</li>
              <li>🎯 명사수(10발 이상 중 명중률 1위) · 💀 헤드헌터(헤드샷 1위) · 🛟 구조대장(구출 1위) 칭호 — 단독 1위만.</li>
              <li>📋 결과 복사로 &ldquo;🪢🟩 🍎🟨&rdquo; 한 줄 결과를 보낼 수 있어요.</li>
            </ul>
          </section>
        )}

        {tab === "controls" && (
          <section>
            <h3 className={H3}>조작과 팁</h3>
            <ul className={LIST}>
              <li>쏘고 싶은 곳을 탭(PC는 클릭). 🍎 파이프 스테이지는 총이 고정이라 아무 데나 탭하거나 스페이스바.</li>
              <li>🪢 밧줄은 친구가 떨어질 곳을 생각하고 끊어요 — 흔들리는 방향으로 날아가요. 윈치의 악당을 먼저 쏘면 친구가 더 내려가지 않아요.</li>
              <li>🍎 총알이 파이프를 지나는 데 시간이 걸려요. 첫 틈이 열리는 순간 쏘면 뒤 틈도 차례로 열려요.</li>
              <li>🥫 깡통은 떨어지기 시작할 때(느릴 때) 맞히기가 쉬워요. 낮게 맞힐수록 높이 떠요.</li>
              <li>결정적인 한 발이면 슬로 모션 + 줌인 연출이 나와요. 소리로 나는 신호(반격·폭탄·구출)는 모두 화면 글자와 번쩍임으로도 보여요.</li>
            </ul>
          </section>
        )}
      </div>
    </Overlay>
  );
}
