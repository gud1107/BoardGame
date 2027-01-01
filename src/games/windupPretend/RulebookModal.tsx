"use client";

import { useState } from "react";
import Overlay from "@/components/Overlay";
import {
  BELL_COOL_MS, BELL_GAUGE, BELL_RANGE, BURST_MS, DIZZY_MS, GAGS, GAG_INFO, GAUGE_MIN, GAUGE_RELIEF, GIGGLE_MS, KEY_MAX, KEY_REGEN_MS, NUT_MS, PRANK_COOL_MS, PT_CANDY, PT_ESCAPE, PT_LAST, PT_SWEEP, ROUTINES, ROUTINE_INFO, SCATTER_MS, TWITCH_AT, candyNeed, catchPoints,
} from "./data";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500";
const LIST = "list-disc space-y-1.5 pl-4 text-white/70 light:text-slate-600";
type Tab = "basic" | "controls" | "doll" | "keeper" | "score";
const TABS: { id: Tab; label: string }[] = [
  { id: "basic", label: "🤹 장난과 티" },
  { id: "doll", label: "🧸 인형" },
  { id: "keeper", label: "🗝️ 시계공" },
  { id: "score", label: "🏆 점수" },
  { id: "controls", label: "🎮 조작" },
];
const s = (ms: number) => `${Math.round(ms / 100) / 10}초`;

/** 게임 중 📖 버튼 — 전체 룰북: boardGameRule/태엽인형인척/태엽인형인척.md */
export default function RulebookModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("basic");
  return (
    <Overlay title="📖 태엽 인형인 척 룰북" onClose={onClose} wide>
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
            <h3 className={H3}>태엽 인형 — 저마다 제 박자로 움직여요</h3>
            <p className="text-white/70 light:text-slate-600">
              걸어 다니다가 가끔 멈춰서 {ROUTINES.map((k) => `${ROUTINE_INFO[k].icon} ${ROUTINE_INFO[k].name}`).join(" · ")} 중 하나를 해요. 다 같이 맞추지 않으니, 나도 편하게 걷다가 가끔 섞어 주면 돼요.
            </p>
            <h3 className={`${H3} mt-4`}>장난 — 살아 있는 인형만 하는 크고 요란한 짓</h3>
            <ul className={LIST}>
              {GAGS.map((g) => (
                <li key={g}>
                  {GAG_INFO[g].icon} <b>{GAG_INFO[g].name}</b> ({s(GAG_INFO[g].ms)} · 소리 {GAG_INFO[g].loud}m) — {GAG_INFO[g].desc}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-white/60 light:text-slate-500">한 번 칠 때마다 다음 장난이 바뀌어요. 머리 위에 그림이 뜨고 색종이가 튀어 멀리서도 보여요.</p>
            <h3 className={`${H3} mt-4`}>그 밖에 티 나는 것</h3>
            <ul className={LIST}>
              <li>🫨 장난기가 {TWITCH_AT}을 넘으면 참느라 몸이 움찔거려요. 찰수록 더 자주!</li>
              <li>🤭 장난을 친 뒤 {s(GIGGLE_MS)} 동안은 킥킥대며 들썩여요.</li>
              <li>🏃 태엽 인형은 절대 달리지 않아요.</li>
            </ul>
            <p className="mt-3 text-white/60 light:text-slate-500">태엽 인형은 스스로 장난치지 않아요. 단, 무대 뒤 친구가 🎭 바람잡이로 고장 내면 똑같이 장난치고 들썩여요.</p>
          </section>
        )}
        {tab === "doll" && (
          <section>
            <h3 className={H3}>살아 있는 인형</h3>
            <ul className={LIST}>
              <li>태엽 인형 틈에 섞여 걸어요. 시계공이 안 보는 곳에서 장난을 치고, 다시 군중 속으로 사라지는 게 요령이에요.</li>
              <li>장난기 게이지는 가만히 있어도 차요. {GAUGE_MIN} 이상이면 장난을 쳐서 {GAUGE_RELIEF}만큼 풀 수 있어요. 달리면 두 배로 차요.</li>
              <li>🍬 노랗게 빛나는 단지 곁에서 장난을 끝내면 별사탕 1개! 빛은 인형 눈에만 보이지만, 단지 뚜껑이 열리는 건 시계공도 봐요.</li>
              <li>게이지가 꽉 차면 {s(BURST_MS)} 동안 크게 터져요. 못 움직이고 별사탕도 없어요.</li>
              <li>별사탕을 다 모으면(인형 3명이면 {candyNeed(3)}개) 양쪽 벽의 고양이 문이 열려요. 닿으면 탈출!</li>
              <li>🔩 나사 응가는 바닥에 나사를 {s(NUT_MS)} 남겨요. 바람잡이에 걸린 태엽 인형도 나사를 흘려요.</li>
              <li>잡히거나 탈출한 뒤에는 {s(PRANK_COOL_MS)}마다 🎭 바람잡이로 태엽 인형 하나를 고장 내 친구를 도와요.</li>
            </ul>
          </section>
        )}
        {tab === "keeper" && (
          <section>
            <h3 className={H3}>시계공</h3>
            <ul className={LIST}>
              <li>처음 {s(SCATTER_MS)}는 안경을 닦느라 못 움직여요.</li>
              <li>🗝️ 가까운 인형의 태엽을 감아 봐요. 살아 있는 인형이면 바로 장난감 상자로!</li>
              <li>진짜 태엽 인형이면 열쇠 힘이 하나 줄고 {s(DIZZY_MS)} 동안 어지러워요. 열쇠 힘은 최대 {KEY_MAX}개, {s(KEY_REGEN_MS)}마다 하나씩 차요.</li>
              <li>🔔 간지럼 종을 치면 {BELL_RANGE}m 안의 살아 있는 인형은 장난기가 {BELL_GAUGE} 차요. 넘치면 바로 움찔거리거나 터져요! ({s(BELL_COOL_MS)}마다 한 번)</li>
              <li>단서: 장난 그림과 소리, 움찔거림, 킥킥거림, 달리기, 방금 열린 단지, 바닥의 나사.</li>
            </ul>
          </section>
        )}
        {tab === "score" && (
          <section>
            <h3 className={H3}>점수 — 라운드마다 시계공이 바뀌고, 합이 높은 사람이 이겨요</h3>
            <ul className={LIST}>
              <li>🍬 별사탕 하나 +{PT_CANDY} · 🚪 탈출 +{PT_ESCAPE} · ⏰ 시간이 끝날 때까지 안 잡힘 +{PT_LAST}</li>
              <li>🗝️ 시계공: 한 명 잡을 때마다 2명 게임 +{catchPoints(1)} · 3명 +{catchPoints(2)} · 4명 +{catchPoints(3)} · 5~6명 +{catchPoints(5)}</li>
              <li>🧺 모두 잡으면 시계공 +{PT_SWEEP} 더</li>
            </ul>
          </section>
        )}
        {tab === "controls" && (
          <section>
            <h3 className={H3}>PC</h3>
            <ul className={LIST}>
              <li>WASD 이동 · Shift 달리기(티 나요) · 마우스 둘러보기</li>
              <li>인형: E 인형 동작(누를 때마다 바뀜) · Q 또는 클릭 장난치기</li>
              <li>시계공: 클릭 또는 Q 태엽 감기 · F 간지럼 종</li>
              <li>무대 뒤: Q 바람잡이 · 클릭 다른 인형 보기</li>
            </ul>
            <h3 className={`${H3} mt-4`}>휴대폰</h3>
            <ul className={LIST}>
              <li>왼쪽을 끌어 이동(끝까지 끌면 달리기) · 오른쪽을 끌어 둘러보기 · 오른쪽 아래 버튼</li>
            </ul>
          </section>
        )}
      </div>
    </Overlay>
  );
}
