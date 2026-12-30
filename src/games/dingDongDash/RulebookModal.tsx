"use client";

import { useState, type ReactNode } from "react";
import Overlay from "@/components/Overlay";
import { AUG_INFO, BELL_FIRST, BELL_PTS, CATCH_PTS, CHASER_AUGS, CHASE_MS, DOOR_MAX_MS, ESCAPE_PTS, FAKES, HIDE_OPEN_MS, LAST_LAP_K, NERVE, PLACES, RUNNER_AUGS, SURVIVE_PTS, SWEEP_PTS, type Aug } from "./data";

const LIST = "list-disc space-y-1.5 pl-4 break-keep text-white/70 light:text-slate-600";
const TABS = [
  { id: "basic", label: "🔔 기본" },
  { id: "place", label: "🏠 장소" },
  { id: "aug", label: "🎁 증강" },
  { id: "tip", label: "💡 요령" },
] as const;

function Sec({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500">{title}</h3>
      {children}
    </section>
  );
}

function Augs({ list }: { list: readonly Aug[] }) {
  return (
    <ul className="grid gap-1.5 sm:grid-cols-2">
      {list.map((a) => (
        <li key={a} className="flex items-center gap-2 rounded-lg border border-white/10 px-2 py-1.5 light:border-slate-200">
          <span className="text-xl">{AUG_INFO[a].emoji}</span>
          <span className="break-keep">
            <b className="block text-xs">{AUG_INFO[a].name}</b>
            <span className="text-xs text-white/65 light:text-slate-600">{AUG_INFO[a].desc}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** 게임 중 📖 버튼 — 전체 룰북(boardGameRule/벨튀대작전/벨튀대작전.md)의 요약 */
export default function RulebookModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("basic");
  return (
    <Overlay title="📖 벨튀 대작전 룰북" onClose={onClose} wide>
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
            <Sec title="한 판의 흐름">
              <ol className="list-decimal space-y-1.5 pl-4 break-keep text-white/70 light:text-slate-600">
                <li>한 명이 🏠 집주인, 나머지는 🏃 벨튀단. 모두 똑같은 횟수로 집주인을 맡아요.</li>
                <li>벨튀단이 벨을 누를 집을 골라요. 표가 가장 많은 집으로 가고, 같으면 무작위예요.</li>
                <li>
                  문 앞에서 🔔 벨을 눌러요. 처음 누르면 +{BELL_FIRST}, 또 누르면 +{BELL_PTS}. 문에 가까이 버틸수록 배짱 점수가 빨리 쌓여요(초당 {NERVE.map((n) => n.per).join(" · ")}, 시간이 갈수록 더 빨리).
                </li>
                <li>집주인은 인터폰으로 지켜보다가 문을 벌컥! {FAKES}번까지 헛기침으로 겁줄 수도 있어요. {DOOR_MAX_MS / 1000}초가 지나면 문이 저절로 열려요.</li>
                <li>
                  화면이 멈추고 <b>양쪽의 랜덤 증강</b>이 공개돼요. 모두 확인을 누르면 바로 추격 시작!
                </li>
                <li>
                  {CHASE_MS / 1000}초 동안 도망쳐요. {HIDE_OPEN_MS[0] / 1000}초 뒤 아지트 두 곳, {HIDE_OPEN_MS[2] / 1000}초 뒤 마지막 한 곳이 열려요. 자리가 정해져 있으니 서둘러요.
                </li>
              </ol>
            </Sec>
            <Sec title="점수 (모두 장소 배율을 곱해요)">
              <ul className={LIST}>
                <li>아지트에 숨으면 배짱 점수 + {ESCAPE_PTS}, 끝까지 버티면 배짱 점수 + {SURVIVE_PTS}.</li>
                <li>잡히면 이번 판은 0점. 집주인은 한 명당 {CATCH_PTS} + 그 사람 배짱 점수의 절반을 가져가요.</li>
                <li>둘 이상을 모두 잡으면 싹쓸이 +{SWEEP_PTS}.</li>
                <li>한 사람이 집주인을 두 번 이상 맡는 경기에서는 마지막 바퀴의 점수가 {LAST_LAP_K}배예요.</li>
              </ul>
            </Sec>
            <Sec title="조작">
              <ul className={LIST}>
                <li>컴퓨터: WASD 움직이기 · Shift 전력질주 · Space 벨/쓰레기통 차기/덮치기/문 열기 · Q 겁주기 · 1~4 장소 고르기</li>
                <li>휴대폰: 왼쪽을 끌어 달리고, 오른쪽 단추로 벨 · 질주 · 쓰레기통 · 덮치기</li>
              </ul>
            </Sec>
          </>
        )}
        {tab === "place" && (
          <Sec title="어디를 고를까">
            <ul className="flex flex-col gap-2">
              {PLACES.map((q) => (
                <li key={q.id} className="flex items-center gap-3 rounded-xl border border-white/10 px-3 py-2 light:border-slate-200">
                  <span className="text-3xl">{q.emoji}</span>
                  <span className="flex-1 break-keep">
                    <b className="block">
                      {q.name} — {q.ownerEmoji} {q.owner}
                    </b>
                    <span className="text-xs text-white/65 light:text-slate-600">{q.desc}</span>
                  </span>
                  <b className="text-lg text-amber-300 light:text-amber-700">×{q.mult}</b>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-white/60 light:text-slate-500">방금 다녀온 집은 경계 중이라 바로 다시 고를 수 없어요.</p>
          </Sec>
        )}
        {tab === "aug" && (
          <>
            <Sec title="🏃 도망치는 사람 — 한 명에 하나씩">
              <Augs list={RUNNER_AUGS} />
            </Sec>
            <Sec title="🏠 쫓는 사람 — 상대가 1~2명이면 1개, 3~4명이면 2개, 5명이면 3개">
              <Augs list={CHASER_AUGS} />
            </Sec>
            <p className="text-xs break-keep text-white/60 light:text-slate-500">증강은 누르지 않아도 저절로 쓰여요.</p>
          </>
        )}
        {tab === "tip" && (
          <Sec title="알아 두면 좋아요">
            <ul className={LIST}>
              <li>창문에 불이 켜지고 문이 덜컹거리면 열리기 직전이에요. 헛기침일 때도 똑같이 보여요.</li>
              <li>집주인은 신발을 신느라 추격이 시작돼도 잠깐 못 움직여요. 할머니가 가장 오래 걸려요.</li>
              <li>전력질주 힘을 다 쓰면 잠깐 못 달려요. 바짝 쫓길 때를 위해 남겨 두세요.</li>
              <li>파란 쓰레기통 옆에서 차면 쓰레기가 쏟아져 집주인이 느려져요. 하나당 한 번뿐이에요.</li>
              <li>집주인의 덮치기는 빗나가면 잠깐 엎어져요. 담벼락 너머로는 잡을 수 없어요.</li>
              <li>게임 속에서만 즐겨요. 실제로 남의 집 벨을 누르고 달아나면 안 돼요!</li>
            </ul>
          </Sec>
        )}
      </div>
    </Overlay>
  );
}
