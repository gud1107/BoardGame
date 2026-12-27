"use client";

import { useState } from "react";
import Overlay from "@/components/Overlay";
import { ARRIVE_MS, BOXES, BOX_LIFE_MS, BUBBLE_INVULN_MS, CLAIM_AT, DRINK_EVERY, DRINK_MS, GRAZE_PER_STAR, HARD_CAP_MS, INVULN_MS, LEVEL_MS, MAX_CARRY, MAX_STARS, POWER, RUSH_AT_MS, SCENES, SOLO_BUBBLE_COST, TIERS } from "./data";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500";
const LIST = "list-disc space-y-1.5 pl-4 text-white/70 light:text-slate-600";

type Tab = "basic" | "work" | "controls" | "parcel" | "flow" | "tips";
const TABS: { id: Tab; label: string }[] = [
  { id: "basic", label: "📦 기본" },
  { id: "work", label: "🚪 배송 업무" },
  { id: "controls", label: "🎮 조작" },
  { id: "parcel", label: "🚚 떠넘기기" },
  { id: "flow", label: "🕒 근무 시간표" },
  { id: "tips", label: "💡 팁" },
];

/** 게임 중 📖 버튼 — 전체 룰북(boardGameRule/탄막택배/탄막택배.md)의 앱 적용판 요약. */
export default function RulebookModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("basic");
  const s = (ms: number) => `${ms / 1000}초`;
  return (
    <Overlay title="📖 탄막 택배 룰북" onClose={onClose} wide>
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
              <li>2~6명이 각자 맡은 배송 구역에서 일해요. 오토바이·지게차·차량 행렬(탄)을 피하며 마지막까지 버티는 사람이 1등이에요. 늦게 탈락할수록 순위가 높아요.</li>
              <li>📦 상자를 들고 송장에 적힌 호수 문 앞까지 나르면 ⭐ <b>실적</b>이 돼요. 모은 ⭐를 <b>발송</b>하면 그만큼 물량(탄막)이 상대 구역으로 넘어가요.</li>
              <li>
                <b>판정점</b>은 캐릭터 가운데 작은 흰 점뿐이에요. 탄에 맞으면 체력 1칸을 잃고, ⭐가 절반으로 줄고, 들고 있던 상자가 깨져요. 그 뒤 {s(INVULN_MS)} 동안 무적이에요.
              </li>
              <li>
                탄은 모양으로 구분해요. <b>동그라미</b>는 모두에게 똑같이 오는 기본 탄이고, <b>네모 상자</b>는 누군가 보낸 택배 탄이에요(보낸 사람 색과 기호). <b>속 빈 보라 고리</b>는 탈락한 사람의 👻 유령 돌풍 탄이에요(가운데 점이 쏜 사람 색). 색이 잘 안 보여도 모양으로 알 수 있어요.
              </li>
              <li>혼자 연습에서 AI를 0명으로 하면 <b>혼자 버티기</b>예요. 몇 초나 버티는지 기록에 도전해요.</li>
            </ul>
          </section>
        )}

        {tab === "work" && (
          <section className="flex flex-col gap-3">
            <div>
              <h3 className={H3}>배송 순서</h3>
              <ul className={LIST}>
                <li>상자에 닿으면 저절로 들어요. 한 번에 최대 {MAX_CARRY}개까지 쌓아 들 수 있어요.</li>
                <li>들고 있는 짐의 문(101·102·201·202호)이 노랗게 빛나요. 발판 위에 잠깐 서면 📷 사진을 찍고 배송 완료예요.</li>
                <li>🔕 <b>부재중</b>이면 같은 짐을 아래쪽 📮 무인 택배함까지 다시 날라야 해요.</li>
                <li>상자는 {s(BOX_LIFE_MS)} 안에 들어야 해요. 놓친 상자(미배송)가 {CLAIM_AT}건 쌓이면 📞 <b>클레임 탄막</b>이 내 구역에 와요.</li>
                <li>탄에 맞으면 맨 위 상자 하나가 깨져요.</li>
                <li>{DRINK_EVERY}건 배송할 때마다 고객이 문 앞에 둔 🥤 음료수를 마셔요. {s(DRINK_MS)} 동안 무거운 짐도 폭염도 거뜬해요.</li>
              </ul>
            </div>
            <div>
              <h3 className={H3}>짐 종류</h3>
              <ul className={LIST}>
                {Object.values(BOXES).map((b) => (
                  <li key={b.name}>
                    {b.emoji} <b>{b.name}</b> ⭐{b.stars} — {b.desc} (걸음 −{Math.round(b.slow * 100)}%)
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        {tab === "controls" && (
          <section>
            <h3 className={H3}>조작</h3>
            <ul className={LIST}>
              <li>이동: WASD / 방향키, 또는 마당을 손가락·마우스로 끌기 (움직인 만큼 따라와요)</li>
              <li>천천히: Shift, 휴대폰은 두 손가락. 판정점이 크게 보여요</li>
              <li>📦 발송: Space / J 또는 큰 노란 버튼. 들고 있는 ⭐를 한 번에 전부 보내요</li>
              <li>🫧 뽁뽁이: X / K. 한 판에 1번, 지금 내 마당에 나와 있는 탄을 모두 지우고 {s(BUBBLE_INVULN_MS)} 무적이에요</li>
              <li>👻 유령 돌풍: 탈락한 뒤 Space 또는 보라 버튼. 10초마다 살아 있는 <b>모두의</b> 마당에 똑같은 탄 비를 내려요 — 누구 편도 들 수 없어 공평하고, 막판이 빨리 와요</li>
              <li>🎯 표적: 위(넓은 화면은 오른쪽) 상대 마당을 누르거나 E / Tab. 같은 마당을 한 번 더 누르면 자동 표적(체력이 가장 많은 상대)으로 돌아가요</li>
            </ul>
          </section>
        )}

        {tab === "parcel" && (
          <section className="flex flex-col gap-3">
            <div>
              <h3 className={H3}>⭐ 모으기</h3>
              <ul className={LIST}>
                <li>배송을 끝내면 짐에 따라 ⭐ 1~2개예요. 상자는 모든 구역에 같은 순간·같은 자리·같은 호수로 와서 공평해요.</li>
                <li>탄을 아슬아슬하게 스치면 ✨ 게이지가 차요. {GRAZE_PER_STAR}번 스치면 ⭐ 하나예요.</li>
                <li>⭐는 최대 {MAX_STARS}개까지 들 수 있어요.</li>
              </ul>
            </div>
            <div>
              <h3 className={H3}>📦 발송과 공격력</h3>
              <ul className={LIST}>
                <li>
                  한 번에 보내는 ⭐가 많을수록 공격력이 더 크게 늘어요: ⭐1 → {POWER[1]} · ⭐2 → {POWER[2]} · ⭐3 → {POWER[3]} · ⭐4 → {POWER[4]} · ⭐5 → {POWER[5]}
                </li>
                <li>보낸 택배는 {s(ARRIVE_MS)} 뒤에 도착해요. 상대 마당 가장자리에 🚚 트럭과 남은 시간이 보여요.</li>
                <li>
                  <b>반송(상쇄)</b>: 나에게 택배가 오는 중에 발송하면, 내 공격력만큼 오던 택배를 먼저 지우고 남은 만큼만 표적에게 가요.
                </li>
                <li>탈락한 사람에게 가던 택배는 사라져요.</li>
                <li>혼자 버티기에서는 보낼 상대가 없어서, ⭐ {SOLO_BUBBLE_COST}개로 다 쓴 🫧 뽁뽁이를 다시 채워요.</li>
              </ul>
            </div>
            <div>
              <h3 className={H3}>도착 탄막 (공격력별)</h3>
              <ul className={LIST}>
                {Object.entries(TIERS).map(([k, v]) => (
                  <li key={k}>
                    {k}: {v.emoji} <b>{v.name}</b> — {v.desc}
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        {tab === "flow" && (
          <section>
            <h3 className={H3}>진행</h3>
            <ul className={LIST}>
              <li>3초 준비 뒤 시작해요. 기본 탄막(동그라미)은 모든 마당에 같은 모양·같은 시각·같은 발사 지점으로 와요. 조준 탄만 각자의 위치를 노려요.</li>
              <li>07:00에 출근해요. {s(LEVEL_MS)}마다 두 시간이 흐르고 현장 상황이 바뀌면서, 기본 탄막도 늘고 종류가 많아져요.</li>
              {SCENES.map((c) => (
                <li key={c.id}>
                  {c.emoji} <b>{c.name}</b> — {c.desc}
                </li>
              ))}
              <li>{s(RUSH_AT_MS)}(19:00)부터는 끝까지 야간이에요. 탄막이 빨라지고 잦아지고, 무거운 짐이 늘어요.</li>
              <li>{s(HARD_CAP_MS)}가 지나도 안 끝나면 남은 체력 → 보낸 공격력 순으로 순위를 정해요.</li>
              <li>방 옵션: 체력 3칸(기본)/5칸(길게) · 기본 탄막 순한맛/보통맛/매운맛.</li>
              <li>온라인에서 끊기면 10초 뒤 AI가 대신하고, 다시 들어오면 돌려받아요. 방장이 나가면 다른 사람이 판을 이어받아요.</li>
            </ul>
          </section>
        )}

        {tab === "tips" && (
          <section>
            <h3 className={H3}>팁</h3>
            <ul className={LIST}>
              <li>같은 방향 상자를 두세 개 쌓아 한 번에 돌면 빨라요. 대신 무거우면 느려지고, 맞으면 깨져요.</li>
              <li>🐕 개 조심 집은 내려놓자마자 옆으로 비켜서세요. 문 쪽에서 달려들어요.</li>
              <li>⭐5개를 모아 🚛 특급 컨테이너(공격력 7)를 보내면 가장 세요. 하지만 맞으면 절반을 잃으니, 위험할 땐 먼저 보내는 것도 방법이에요.</li>
              <li>🚚 딩동 소리와 트럭이 보이면 ⭐를 아껴 뒀다가 반송하세요. 발송 버튼이 초록색으로 깜빡여요.</li>
              <li>예고(원·점선)가 보이면 그 자리에서 탄이 나와요. 레이저 점선은 0.9초 뒤에 켜져요.</li>
              <li>뽁뽁이는 체력이 1칸 남았을 때 아껴 두면 든든해요.</li>
            </ul>
          </section>
        )}
      </div>
    </Overlay>
  );
}
