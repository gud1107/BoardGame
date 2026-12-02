"use client";

import { useState } from "react";
import Overlay from "@/components/Overlay";
import { TIER_INFO } from "./color";
import { MAKE_MS, MAX_PLAYERS, MEMO_CHOICES, MIN_PLAYERS, PAINT_EXTRA_MS, RESOLVED_MS } from "./engine";
import { MAX_DROPS } from "./paint";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500";
const LIST = "list-disc space-y-1.5 pl-4 text-white/70 light:text-slate-600";

type Tab = "basic" | "modes" | "score" | "end" | "controls";
const TABS: { id: Tab; label: string }[] = [
  { id: "basic", label: "🎨 기본" },
  { id: "modes", label: "🧠 모드" },
  { id: "score", label: "💯 점수" },
  { id: "end", label: "🏁 끝과 순위" },
  { id: "controls", label: "🎮 조작·팁" },
];

/** 게임 중 📖 버튼 — boardGameRule/그색그대로/그색그대로.md 의 앱 적용판. */
export default function RulebookModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("basic");
  return (
    <Overlay title="📖 그 색 그대로 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-4 text-sm text-white/80 light:text-slate-700">
        <div className="flex flex-wrap gap-1.5" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`rounded-full border px-3 py-1 text-xs font-bold ${tab === t.id ? "border-sky-400 bg-sky-500/20 text-sky-100 light:text-sky-800" : "border-white/15 text-white/60 light:border-slate-300 light:text-slate-600"}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "basic" && (
          <section>
            <h3 className={H3}>목표: 본 색을 똑같이 다시 만들기</h3>
            <ul className={LIST}>
              <li>
                {MIN_PLAYERS}~{MAX_PLAYERS}명(혼자 연습 가능). 한 판은 5색 또는 10색이에요.
              </li>
              <li>매 라운드 목표 색이 하나 나오고, 모두가 동시에 🌈 색상 · 💧 채도 · ☀️ 밝기 슬라이더로 그 색을 만들어요.</li>
              <li>만든 색은 잠긴 채(암호처럼) 보내져서, 모두 펼치기 전엔 다른 사람 색을 볼 수 없어요.</li>
              <li>모두 제출하면(또는 시간이 끝나면) 한꺼번에 펼쳐서 목표 색과 나란히 비교하고 점수를 매겨요. 결과는 {RESOLVED_MS / 1000}초 동안 보여줘요.</li>
            </ul>
          </section>
        )}

        {tab === "modes" && (
          <section>
            <h3 className={H3}>세 가지 모드 (방 만들 때 고르기)</h3>
            <ul className={LIST}>
              <li>
                🧠 <b>외워서</b> — 목표 색을 {MEMO_CHOICES.join("/")}초 동안 보여주고 숨겨요. 기억만으로 {MAKE_MS.memory / 1000}초 안에 만들어요. 기본 모드.
              </li>
              <li>
                👀 <b>보면서</b> — 목표 색이 내 색 옆에 계속 보여요. 대신 {MAKE_MS.match / 1000}초로 짧아요. 색 감각 연습용.
              </li>
              <li>
                🏷️ <b>이름만</b> — &ldquo;라벤더&rdquo; &ldquo;테라코타&rdquo; 같은 색 이름만 나와요. 흔히 쓰는 표준 색값과 비교하니, 이름을 얼마나 정확히 아는지 겨뤄요. {MAKE_MS.name / 1000}초.
              </li>
              <li>목표 색은 색상 전체에서 고르지만, 너무 어둡거나 거의 회색인 색은 폰 화면에서 구분이 어려워 빼요. 연달아 비슷한 색은 나오지 않아요.</li>
            </ul>
            <h3 className={`${H3} mt-4`}>만드는 방법 (🧠·👀에서 고르기)</h3>
            <ul className={LIST}>
              <li>
                🎚️ <b>슬라이더</b> — 색상·채도·밝기를 직접 움직여요. 기본.
              </li>
              <li>
                🎨 <b>물감 섞기</b> — 빨강·노랑·파랑·흰색·검정 물감을 한 방울씩 컵에 떨어뜨려 섞어요(한 물감 최대 {MAX_DROPS}방울). 빛이 아니라 물감처럼 섞여서 노랑+파랑=초록, 빨강+파랑=보라, 셋 다 넣으면 갈색이 돼요.
              </li>
              <li>
                🖌️ 화가처럼 섞어요 — ① 물감 통을 눌러 붓에 묻히고 ② 팔레트를 톡 눌러 떨어뜨리고 ③ 팔레트를 빙글빙글 문질러 나이프로 섞어요. 섞어야 진짜 색이 보여요(안 섞어도 점수는 넣은 물감 그대로 계산해요).
              </li>
              <li>↩️ 되돌리기(Ctrl+Z)로 방금 한 일을 취소하고, 물감 칩의 ✕로 한 방울씩 덜어내고, 🗑️ 비우기(Delete)로 팔레트를 비워요.</li>
              <li>물감은 비율이 같으면 같은 색이에요(빨2·파2 = 빨1·파1). 흰색은 밝게, 검정은 어둡게 해요.</li>
              <li>목표 색은 진짜 물감 레시피로 만든 색이라 100점이 항상 가능해요. 결과에서 정답 레시피를 보여줘요. 만들기 시간은 {PAINT_EXTRA_MS / 1000}초 더 길어요.</li>
            </ul>
          </section>
        )}

        {tab === "score" && (
          <section>
            <h3 className={H3}>💯 점수 (라운드마다 0~100점)</h3>
            <ul className={LIST}>
              <li>
                두 색이 <b>사람 눈에 얼마나 달라 보이는지</b>를 재는 국제 표준 색차 공식(CIEDE2000, ΔE)으로 비교해요. 그래서 회색에 가까운 색은 색상이 좀 틀려도 덜 깎이고, 쨍한 색은 조금만 틀려도 많이 깎여요.
              </li>
              <li>점수 = 100 ÷ (1 + (ΔE ÷ 12)²). ΔE 2(거의 구분 안 됨) → 97점 · 5 → 85점 · 10 → 59점 · 20 → 27점.</li>
              <li>
                {TIER_INFO.perfect.icon} {TIER_INFO.perfect.min}점 이상 완벽 · {TIER_INFO.great.icon} {TIER_INFO.great.min}+ 거의 똑같음 · {TIER_INFO.good.icon} {TIER_INFO.good.min}+ 비슷함 · {TIER_INFO.close.icon} {TIER_INFO.close.min}+ 아쉬움 · {TIER_INFO.miss.icon} 그 아래
              </li>
              <li>슬라이더를 한 번도 안 움직이면 그 라운드는 0점(제출 안 함)이에요. 움직였다면 시간이 끝날 때 그 색이 자동 제출돼요.</li>
              <li>결과 화면의 💡 힌트가 색상·채도·밝기 중 어디가 가장 틀렸는지 알려줘요.</li>
            </ul>
          </section>
        )}

        {tab === "end" && (
          <section>
            <h3 className={H3}>끝과 순위</h3>
            <ul className={LIST}>
              <li>모든 색이 끝나면 총점(5색 500점 · 10색 1000점 만점)이 가장 높은 사람이 우승.</li>
              <li>총점이 같으면 한 라운드 최고 점수가 높은 사람이 위, 그것도 같으면 공동 순위.</li>
              <li>💎 매의 눈(라운드 1등을 가장 많이 한 사람) · 🎨 흔들림 없는 손(최고·최저 점수 차가 가장 작은 사람) 칭호가 붙어요.</li>
              <li>📋 결과 복사로 &ldquo;🟪🟩🟨&rdquo; 한 줄 결과를 친구에게 보낼 수 있어요.</li>
            </ul>
          </section>
        )}

        {tab === "controls" && (
          <section>
            <h3 className={H3}>조작과 팁</h3>
            <ul className={LIST}>
              <li>슬라이더 끌기 · 양옆 −/+ 버튼으로 1씩 · 슬라이더를 누른 뒤 ←→ 키로 미세 조정 · Enter로 제출.</li>
              <li>슬라이더 시작 위치는 사람마다 랜덤이라 가만히 둬도 유리한 사람은 없어요.</li>
              <li>🔢 숫자 켜기: 슬라이더 값을 숫자로 보여줘요. 색을 구분하기 어려운 분(색각 이상)도 &ldquo;밝기 70쯤&rdquo;처럼 숫자로 기억할 수 있어요.</li>
              <li>화면 밝기·야간 모드·블루라이트 필터에 따라 색이 다르게 보여요. 공정하게 하려면 필터를 끄고 밝기를 중간 이상으로 맞추세요.</li>
              <li>소리로 알리는 신호(제출·결과)는 모두 화면 문구로도 나와요.</li>
            </ul>
          </section>
        )}
      </div>
    </Overlay>
  );
}
