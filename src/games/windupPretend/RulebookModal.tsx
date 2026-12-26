"use client";

import { useState } from "react";
import Overlay from "@/components/Overlay";
import {
  BELL_COOL_MS, BELL_MS, BURST_MS, DIZZY_MS, GAGS, GAG_INFO, GAUGE_MIN, GAUGE_RELIEF, KEY_MAX, KEY_REGEN_MS, NUT_MS, PRANK_COOL_MS, PT_CANDY, PT_ESCAPE, PT_LAST, PT_SWEEP, SCATTER_MS, TUNES, TUNE_INFO, candyNeed, catchPoints,
} from "./data";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500";
const LIST = "list-disc space-y-1.5 pl-4 text-white/70 light:text-slate-600";
type Tab = "basic" | "controls" | "doll" | "keeper" | "score";
const TABS: { id: Tab; label: string }[] = [
  { id: "basic", label: "🎵 곡과 장난" },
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
            <h3 className={H3}>오르골 곡 — 태엽 인형은 모두 이렇게 해요</h3>
            <ul className={LIST}>
              {TUNES.map((k) => (
                <li key={k}>
                  {TUNE_INFO[k].icon} <b>{TUNE_INFO[k].name}</b> — {TUNE_INFO[k].todo}
                </li>
              ))}
            </ul>
            <h3 className={`${H3} mt-4`}>장난 — 라운드마다 하나씩 받아요</h3>
            <ul className={LIST}>
              {GAGS.map((g) => (
                <li key={g}>
                  {GAG_INFO[g].icon} <b>{GAG_INFO[g].name}</b> ({s(GAG_INFO[g].ms)}) — {GAG_INFO[g].desc}. <span className="text-amber-200 light:text-amber-700">{TUNE_INFO[GAG_INFO[g].cover].icon} {TUNE_INFO[GAG_INFO[g].cover].name} 곡에 묻혀요</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-white/60 light:text-slate-500">진짜 태엽 인형도 가끔 고장 나서 똑같은 장난을 쳐요. 그래서 장난 한 번 봤다고 사람이라고 단정할 수는 없어요.</p>
          </section>
        )}
        {tab === "doll" && (
          <section>
            <h3 className={H3}>살아 있는 인형</h3>
            <ul className={LIST}>
              <li>곡에 맞춰 태엽 인형처럼 움직여요. 화면 위에 다음 곡이 미리 나와요.</li>
              <li>장난기 게이지는 가만히 있어도 차요. {GAUGE_MIN} 이상이면 장난을 쳐서 {GAUGE_RELIEF}만큼 풀 수 있어요. 달리면 두 배로 차요.</li>
              <li>🍬 노랗게 빛나는 단지 곁에서 장난을 끝내면 별사탕 1개! 빛은 인형 눈에만 보이지만, 단지 뚜껑이 열리는 건 시계공도 봐요.</li>
              <li>게이지가 꽉 차면 {s(BURST_MS)} 동안 크게 터져요. 못 움직이고 별사탕도 없어요.</li>
              <li>별사탕을 다 모으면(인형 3명이면 {candyNeed(3)}개) 양쪽 벽의 고양이 문이 열려요. 닿으면 탈출!</li>
              <li>🔩 나사 응가는 바닥에 나사를 {s(NUT_MS)} 남겨요. 고장 난 태엽 인형도 나사를 흘려요.</li>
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
              <li>🔔 멈춤 종을 치면 {s(BELL_MS)} 동안 모든 태엽 인형이 딱 멈춰요. 그때 움직이는 인형이 있다면? ({s(BELL_COOL_MS)}마다 한 번)</li>
              <li>단서: 곡과 다른 몸짓, 늦은 반응, 달리기, 단지 근처, 바닥의 나사.</li>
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
              <li>인형: E 곡 따라 하기 · Q 또는 클릭 장난치기</li>
              <li>시계공: 클릭 또는 Q 태엽 감기 · F 멈춤 종</li>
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
