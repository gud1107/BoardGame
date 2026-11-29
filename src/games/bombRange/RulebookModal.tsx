"use client";

import { useState } from "react";
import Overlay from "@/components/Overlay";
import { BLAST_SHOTS, BOSS_BOOM_LIVES, CLUTCH_MS, DIFF, FREEZE_MS, MAG, RELOAD_MS, SCORE, STAGES, TARGETS, TWIN_WINDOW_MS, WIRE_LOOKS, WRONG_WIRE_MS } from "./data";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500";
const LIST = "list-disc space-y-1.5 pl-4 text-white/70 light:text-slate-600";

type Tab = "basic" | "controls" | "targets" | "boss" | "team" | "score";
const TABS: { id: Tab; label: string }[] = [
  { id: "basic", label: "💣 기본" },
  { id: "controls", label: "🎮 조작" },
  { id: "targets", label: "🎯 표적" },
  { id: "boss", label: "✂ 보스 폭탄" },
  { id: "team", label: "🤝 협동" },
  { id: "score", label: "🧮 점수" },
];

const s = (ms: number) => `${ms / 1000}초`;

/** 게임 중 📖 버튼 — 전체 룰북(boardGameRule/시한폭탄사격장/시한폭탄사격장.md)의 앱 적용판 요약. */
export default function RulebookModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("basic");
  return (
    <Overlay title="📖 시한폭탄 사격장 룰북" onClose={onClose} wide>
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
            <h3 className={H3}>목표</h3>
            <ul className={LIST}>
              <li>1~4명이 한 사격장을 함께 지키는 협동 사격 게임이에요. 폭탄마다 숫자 시계가 있고, 0이 되면 쾅 — 팀 목숨 1개가 사라져요.</li>
              <li>시간이 다 되기 전에 쏘아 해체하세요. 하얗고 밝은 🎈 풍선 친구는 절대 쏘면 안 돼요 (목숨 −1).</li>
              <li>스테이지는 웨이브 3개 + 보스 폭탄. 보스의 전선을 정해진 순서대로 끊으면 스테이지 돌파!</li>
              <li>스테이지: {STAGES.map((st) => st.name).join(" → ")} (1 스테이지만 하는 짧은 판도 있어요).</li>
              <li>
                난이도: {(["easy", "normal", "hard"] as const).map((d) => `${DIFF[d].label} (목숨 ${DIFF[d].lives}${d === "easy" ? " · 시간 넉넉" : d === "hard" ? " · 시간 짧게" : ""})`).join(" · ")}. 사람이 많을수록 표적도 많이 나와요.
              </li>
              <li>목숨이 0이 되면 작전 실패. 마지막 보스까지 해체하면 작전 성공 — 모두 1등이에요.</li>
            </ul>
          </section>
        )}

        {tab === "controls" && (
          <section>
            <h3 className={H3}>조작</h3>
            <ul className={LIST}>
              <li>🖱 마우스: 움직여 조준 · 왼쪽 클릭 발사 · 오른쪽 클릭 또는 R / Space 재장전.</li>
              <li>📱 휴대폰: 쏘고 싶은 곳을 톡 — 손가락은 판정이 조금 넓어요. 재장전은 오른쪽 아래 🔄 버튼.</li>
              <li>
                탄창 {MAG}발 · 재장전 {s(RELOAD_MS)} · 다 쏘면 저절로 재장전돼요. 빗나가도 벌점은 없지만 연속 명중이 끊겨요.
              </li>
              <li>내 십자선은 좌석 색 + 모양(● ▲ ■ ◆)이라 색이 비슷해도 누구 것인지 알 수 있어요.</li>
            </ul>
          </section>
        )}

        {tab === "targets" && (
          <section>
            <h3 className={H3}>표적</h3>
            <ul className={LIST}>
              {(["bomb", "armor", "cluster", "twin", "civ", "clock", "med", "blast"] as const).map((k) => (
                <li key={k}>
                  <b className="text-white/90 light:text-slate-800">{TARGETS[k].name}</b> — {TARGETS[k].desc}
                </li>
              ))}
              <li>
                시간이 0이 된 폭탄은 잠깐(0.25초) 깜빡인 뒤 터져요 — 그 틈에 맞혀도 해체. 남은 시간 {s(CLUTCH_MS)} 안에 해체하면 <b>간발!</b> +{SCORE.clutch}.
              </li>
              <li>
                ⏱️ 멈춤 시계 {s(FREEZE_MS)} · 💥 폭발탄 {BLAST_SHOTS}발 · 쌍둥이 짝은 {s(TWIN_WINDOW_MS)} 안에.
              </li>
            </ul>
          </section>
        )}

        {tab === "boss" && (
          <section>
            <h3 className={H3}>보스 폭탄</h3>
            <ul className={LIST}>
              <li>웨이브 3개를 넘기면 큰 시계가 달린 보스 폭탄이 나와요. 둘레에 전선 꼬리표가 달려 있어요.</li>
              <li>화면 위에 보이는 순서대로 전선을 쏘아 끊으세요. 전선은 색 + 모양으로 구분돼요: {WIRE_LOOKS.map((w) => w.label).join(" · ")}.</li>
              <li>순서가 틀린 전선을 쏘면 보스 시간 −{s(WRONG_WIRE_MS)}.</li>
              <li>보스 시간이 다 되면 큰 폭발 — 목숨 −{BOSS_BOOM_LIVES}, 전선이 새 순서로 다시 감겨요.</li>
              <li>{STAGES.map((st) => `${st.name}: ${st.boss.name} (전선 ${st.boss.wires}${st.boss.spin ? " · 빙글빙글 돌아요" : ""}${st.boss.shuffleMs ? ` · ${st.boss.shuffleMs / 1000}초마다 자리가 섞여요` : ""})`).join(" · ")}</li>
              <li>보스 중에도 작은 폭탄과 풍선 친구가 계속 나와요 — 누가 전선을, 누가 폭탄을 맡을지 나눠 보세요.</li>
            </ul>
          </section>
        )}

        {tab === "team" && (
          <section>
            <h3 className={H3}>협동</h3>
            <ul className={LIST}>
              <li>목숨은 팀이 함께 써요. 다른 사람 십자선이 화면에 보이니 같은 폭탄을 둘이 쏘지 말고 나눠 맡으세요.</li>
              <li>쌍둥이 폭탄은 두 사람이 하나씩 동시에 쏘면 쉬워요 (혼자라면 빠르게 두 발).</li>
              <li>누가 나가면 10초 뒤 AI가 대신 쏘고, 다시 들어오면 돌려받아요. 방장이 나가도 남은 사람이 판을 이어받아요.</li>
              <li>AI 동료 Lv.1~10: 레벨이 높을수록 조준이 빠르고 정확하며 급한 폭탄부터 골라요.</li>
            </ul>
          </section>
        )}

        {tab === "score" && (
          <section>
            <h3 className={H3}>점수</h3>
            <ul className={LIST}>
              <li>
                해체 점수: 폭탄 {TARGETS.bomb.score} · 장갑 {TARGETS.armor.score} (한 발마다 +{SCORE.armorHit}) · 분열 {TARGETS.cluster.score} · 꼬마 {TARGETS.mini.score} · 쌍둥이 {TARGETS.twin.score} (+둘 다 {SCORE.twinBonus}) · 전선 {TARGETS.wire.score}.
              </li>
              <li>연속 명중 5발마다 ×0.1씩 (최대 ×2.0). 빗나가거나 폭탄이 터지면 끊겨요 (이미 남이 해체한 표적은 괜찮아요).</li>
              <li>
                풍선 친구 {TARGETS.civ.score} · 순서 틀린 전선 {SCORE.wireWrong} · 보스 해체: 모두 +{SCORE.bossTeam}, 마지막 전선 +{SCORE.bossLastCut}.
              </li>
              <li>
                스테이지 돌파: 각자 +{SCORE.stageClear} + 남은 목숨 1개당 +{SCORE.perLife}.
              </li>
              <li>결과 화면 점수 1위가 MVP예요. 작전 성공이면 모두 1등, 실패면 모두 2등으로 기록돼요.</li>
            </ul>
          </section>
        )}
      </div>
    </Overlay>
  );
}
