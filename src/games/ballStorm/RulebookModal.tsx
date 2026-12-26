"use client";

import { useState, type ReactNode } from "react";
import Overlay from "@/components/Overlay";
import { ARENA_INFO, BALL_INFO, BALL_KINDS, CANNON_CD_MS, CRATE_COST, PAY_BASE, PAY_LAST, PAY_SURVIVE_MAX, PTS_DRAW, PTS_KO, PTS_PLACE, SEAT_COLOR_NAMES, SEAT_SYMBOLS, SOLO_REWARD_COINS, STORM_MS, TOOL_INFO, TOOL_KINDS, UP_COST, UP_INFO, rollCdMs } from "./data";

const LIST = "list-disc space-y-1.5 pl-4 text-white/70 light:text-slate-600";

type Tab = "basic" | "controls" | "balls" | "tools" | "party";
const TABS: { id: Tab; label: string }[] = [
  { id: "basic", label: "⛈️ 기본" },
  { id: "controls", label: "🎮 조작" },
  { id: "balls", label: "🔴 공 종류" },
  { id: "tools", label: "🏪 상점·도구" },
  { id: "party", label: "🏆 점수·관중" },
];

function Sec({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500">{title}</h3>
      {children}
    </section>
  );
}

function Card({ emoji, name, note, desc }: { emoji: string; name: string; note: string; desc: string }) {
  return (
    <li className="flex items-start gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 light:border-slate-200">
      <span className="text-xl leading-none">{emoji}</span>
      <span className="break-keep">
        <b>{name}</b> — {desc}
        <span className="block text-xs text-white/50 light:text-slate-500">{note}</span>
      </span>
    </li>
  );
}

/** 게임 중 📖 버튼 — 전체 룰북(boardGameRule/공벼락/공벼락.md)의 앱 적용판 요약. */
export default function RulebookModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("basic");
  return (
    <Overlay title="📖 공벼락 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-4 text-sm text-white/80 light:text-slate-700">
        <div className="flex flex-wrap gap-1.5" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`rounded-full border px-3 py-1 text-xs font-bold ${tab === t.id ? "border-sky-400 bg-sky-500/20 text-sky-100 light:text-sky-800" : "border-white/15 text-white/60 light:border-slate-300 light:text-slate-600"}`}>
              {t.label}
            </button>
          ))}
        </div>

        {tab === "basic" && (
          <>
            <Sec title="목표">
              <p className="break-keep text-white/70 light:text-slate-600">
                사방의 대포가 쏘는 공을 피해 <b>끝까지 살아남으세요</b>. <b>한 대만 맞아도 그 라운드는 아웃</b>이에요.
              </p>
            </Sec>
            <Sec title="두 가지 방법">
              <ul className={LIST}>
                <li>
                  <b>🏆 혼자 기록 도전</b> — 맞을 때까지 몇 초 버티나. 🪙 코인 {SOLO_REWARD_COINS}개마다 도구 상자나 업그레이드를 저절로 받아요. 공개 랭킹에 올라가요.
                </li>
                <li>
                  <b>🎉 파티</b> (2~8명) — 3·5·7라운드 점수 합으로 우승을 가려요. 빈자리는 AI 봇(Lv.1~10).
                </li>
              </ul>
            </Sec>
            <Sec title="화면 읽기">
              <ul className={LIST}>
                <li>
                  <b>벽에서 뻗는 색 띠</b> = 대포의 조준선. 띠가 굵고 진해지면 곧 쏴요.
                </li>
                <li>
                  <b>바닥의 빨간 점</b> = 1초 안에 나에게 오는 공의 길. 벽에 튕겨 돌아오는 길도 그려져요.
                </li>
                <li>사람 색으로 바뀐 공은 그 사람이 되받아친 공이에요.</li>
              </ul>
            </Sec>
            <Sec title="점점 어려워져요">
              <ul className={LIST}>
                <li>공은 벽·기둥에 튕길 때마다 4%씩 빨라지고, 정해진 횟수를 튕기면 터져 사라져요.</li>
                <li>{STORM_MS / 1000}초가 지나면 ⛈️ 공벼락 — 공이 훨씬 자주 쏟아져요.</li>
                <li>뒤 라운드일수록 새 공이 더 일찍 나와요.</li>
              </ul>
            </Sec>
            <Sec title="경기장">
              <ul className={LIST}>
                {Object.values(ARENA_INFO).map((a) => (
                  <li key={a.name}>
                    {a.emoji} <b>{a.name}</b> — {a.desc}
                  </li>
                ))}
              </ul>
            </Sec>
          </>
        )}

        {tab === "controls" && (
          <>
            <Sec title="키보드">
              <ul className={LIST}>
                <li>WASD / 방향키 — 이동</li>
                <li>Space / K — ⤴ 점프: 작은 공을 넘어요. 🌑 바위 공은 못 넘어요.</li>
                <li>
                  Shift / L — 🌀 구르기: 구르는 동안은 <b>공이 몸을 통과</b>해요 ({rollCdMs(0) / 1000}초마다). 상대를 들이받으면 밀쳐내요.
                </li>
                <li>E / J — 도구 쓰기 (처음엔 🏏 방망이)</li>
                <li>C — 카메라 (비스듬히 ↔ 위에서)</li>
              </ul>
            </Sec>
            <Sec title="터치">
              <ul className={LIST}>
                <li>왼쪽을 끌어 이동, 오른쪽 버튼으로 도구 · 점프 · 구르기.</li>
              </ul>
            </Sec>
            <Sec title="판정">
              <ul className={LIST}>
                <li>몸 가장자리를 살짝 스치면 맞은 게 아니라 💨 아슬!이에요.</li>
                <li>온라인 판은 방장 기기가 판정해요. 인터넷이 느리면 조금 일찍 피하세요.</li>
              </ul>
            </Sec>
          </>
        )}

        {tab === "balls" && (
          <Sec title="공 종류 (첫 라운드에 나오는 때)">
            <ul className="flex flex-col gap-2">
              {BALL_KINDS.map((k) => (
                <Card key={k} emoji={BALL_INFO[k].emoji} name={BALL_INFO[k].name} desc={BALL_INFO[k].desc} note={BALL_INFO[k].unlock === 0 ? "처음부터" : `${BALL_INFO[k].unlock}초부터`} />
              ))}
            </ul>
          </Sec>
        )}

        {tab === "tools" && (
          <>
            <Sec title="🪙 코인">
              <ul className={LIST}>
                <li>
                  라운드마다 기본 {PAY_BASE} + 버틴 10초마다 1(최대 {PAY_SURVIVE_MAX}) + 바닥에서 주운 코인. 점수 꼴찌는 +{PAY_LAST}.
                </li>
                <li>코인은 판이 끝나면 사라져요 — 모두 같은 조건에서 시작해요.</li>
              </ul>
            </Sec>
            <Sec title="몸놀림">
              <ul className="flex flex-col gap-2">
                {Object.values(UP_INFO).map((u) => (
                  <Card key={u.name} emoji={u.emoji} name={u.name} desc={u.desc} note={`값 ${UP_COST.join(" → ")} 코인`} />
                ))}
                <Card emoji="🎁" name="도구 상자" desc="도구 다섯 중 하나. 이미 있으면 한 단계 강해져요 (최대 Lv.3)" note={`값 ${CRATE_COST} 코인`} />
              </ul>
            </Sec>
            <Sec title="도구 (한 번에 하나만 들어요)">
              <ul className="flex flex-col gap-2">
                {TOOL_KINDS.map((k) => (
                  <Card key={k} emoji={TOOL_INFO[k].emoji} name={TOOL_INFO[k].name} desc={TOOL_INFO[k].desc} note={TOOL_INFO[k].levels} />
                ))}
              </ul>
            </Sec>
          </>
        )}

        {tab === "party" && (
          <>
            <Sec title="라운드 점수">
              <ul className={LIST}>
                <li>
                  마지막 생존자 +{PTS_PLACE[0]} · 2등 +{PTS_PLACE[1]}(3인 이상) · 3등 +{PTS_PLACE[2]}(4인 이상)
                </li>
                <li>도구로 튕겨 내거나 얼린 공이 상대를 맞히면 +{PTS_KO} (그 공이 세 번 튕길 때까지)</li>
                <li>마지막 사람들이 같은 순간 맞으면 그 사람들끼리 +{PTS_DRAW}씩</li>
                <li>동점이면 라운드 1등 수 → 버틴 시간 순</li>
              </ul>
            </Sec>
            <Sec title="🎪 관중 대포 (옵션)">
              <ul className={LIST}>
                <li>탈락하면 관중석 대포를 잡아요. ←→로 벽을 따라 조준하고 아무 행동 키로 쏴요 ({CANNON_CD_MS / 1000}초마다).</li>
                <li>맞히면 점수 대신 🪙 +1 — 탈락한 사람이 우승자를 정하지 않도록 했어요.</li>
              </ul>
            </Sec>
            <Sec title="자리 표시">
              <p className="text-white/70 light:text-slate-600">색과 모양을 함께 써요: {SEAT_SYMBOLS.map((s, i) => `${s} ${SEAT_COLOR_NAMES[i]}`).join(" · ")}</p>
            </Sec>
          </>
        )}
      </div>
    </Overlay>
  );
}
