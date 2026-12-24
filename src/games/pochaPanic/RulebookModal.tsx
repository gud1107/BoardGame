"use client";

import { useState } from "react";
import Overlay from "@/components/Overlay";
import {
  ANGRY_PENALTY,
  CHOP_MS,
  COOKER_INFO,
  COOKER_KINDS,
  DASH_CD_MS,
  DISH_IDS,
  DISH_INFO,
  EAT_MS,
  EXTINGUISH_MS,
  FIRE_AFTER_MS,
  FIRE_PENALTY,
  FIRE_SPREAD_MS,
  GROUP_BONUS,
  INCIDENT_EVERY_MS,
  INCIDENT_FIRST_MS,
  INCIDENT_INFO,
  INCIDENT_KINDS,
  LEVEL_INFO,
  ROLES,
  ROLE_INFO,
  STAR_TITLES,
  THROW_RANGE,
  TIP_RATE,
  WASH_MS,
  type Level,
} from "./data";
import { RecipeLine } from "./RecipeLine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500";
const LIST = "list-disc space-y-1.5 pl-4 text-white/70 light:text-slate-600";

type Tab = "basic" | "controls" | "menu" | "cook" | "plates" | "roles" | "incidents" | "score";
const TABS: { id: Tab; label: string }[] = [
  { id: "basic", label: "🏮 기본" },
  { id: "controls", label: "🎮 조작" },
  { id: "menu", label: "📋 메뉴" },
  { id: "cook", label: "🔥 불·탐" },
  { id: "plates", label: "🍽️ 접시·손님" },
  { id: "roles", label: "🎭 역할" },
  { id: "incidents", label: "🚨 돌발 사건" },
  { id: "score", label: "★ 별" },
];

const sec = (ms: number) => `${ms / 1000}초`;

/** 게임 중 📖 버튼 — 전체 룰북(boardGameRule/포장마차대소동/포장마차대소동.md)의 앱 적용판 요약. */
export default function RulebookModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("basic");
  return (
    <Overlay title="📖 포장마차 대소동 룰북" onClose={onClose} wide>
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
            <h3 className={H3}>목표 (모두 한 팀)</h3>
            <ul className={LIST}>
              <li>밤 포장마차를 2·3·4분 동안 함께 운영해요. 거리 테이블 손님이 주문하면 재료를 꺼내 → (썰고) → 기구에 넣어 익히고 → 빈 접시에 담아 → 그 테이블로 가져가요.</li>
              <li>위쪽 벽에 재료 상자와 조리 기구, 가운데 섬에 🔪 도마, 왼쪽 벽에 🧽 개수대와 🍽️ 접시 선반, 오른쪽 벽에 🥤 아이스박스와 🧯 소화기 걸이가 있어요.</li>
              <li>주방과 거리 사이에는 나무 배식대가 있어요. 사람은 통로로만 지나가지만, 배식대 위에 올려 두면 반대편 사람이 집을 수 있어요.</li>
              <li>손님은 영업 후반으로 갈수록 자주 오고 비싼 메뉴를 시켜요. {(Object.keys(LEVEL_INFO) as Level[]).map((l) => `${LEVEL_INFO[l].emoji} ${LEVEL_INFO[l].name} ×${LEVEL_INFO[l].rate}`).join(" · ")}.</li>
            </ul>
          </section>
        )}

        {tab === "controls" && (
          <section>
            <h3 className={H3}>키보드 / 휴대폰</h3>
            <ul className={LIST}>
              <li>이동: WASD·방향키 / 왼쪽 화면을 끌어 조이스틱</li>
              <li>🤲 잡기·놓기·담기: Space·J·E / 큰 버튼 — 하얀 네모 테두리가 있는 칸을 상대해요. 상자에서 꺼내기, 조리대에 놓기, 기구에 넣기, 빈 접시로 다 익은 음식 담기, 쓰레기통에 버리기 모두 이 버튼이에요.</li>
              <li>🔪 작업: K·F / 🔪 버튼을 누르고 있기 — 빈손으로 도마 앞이면 손질({sec(CHOP_MS)}), 개수대 앞이면 설거지({sec(WASH_MS)}/장), 🧯 소화기를 들고 불 앞이면 소화({sec(EXTINGUISH_MS)}). 손을 떼면 멈추고 진행은 남아요.</li>
              <li>🎯 던지기: 재료를 들고 K·F를 톡 — 보는 방향으로 최대 {THROW_RANGE}m. 빈손인 동료가 가까이 있으면 받아요. 맞는 기구에 떨어지면 바로 들어가요(골인). 🥚 계란은 바닥에 떨어지면 깨져요. 접시·소화기는 못 던져요.</li>
              <li>💨 돌진: Shift·L — 잠깐 빠르게 ({sec(DASH_CD_MS)}마다). 사람끼리 부딪히면 밀려나요.</li>
              <li>접시를 들고 주문한 테이블 둘레 원 안에 들어가면 자동으로 내려놔요.</li>
            </ul>
          </section>
        )}

        {tab === "menu" && (
          <section>
            <h3 className={H3}>메뉴 6가지</h3>
            <ul className={LIST}>
              {DISH_IDS.map((d) => (
                <li key={d}>
                  {DISH_INFO[d].emoji} <b>{DISH_INFO[d].name}</b> {DISH_INFO[d].price}원 · 인내심 {DISH_INFO[d].patience}초 — <RecipeLine dish={d} />
                </li>
              ))}
              <li>🥤 사이다는 아이스박스에서 꺼내 접시 없이 그대로 가져가요.</li>
              <li>🔪 표시 재료는 도마에 놓고 썰어야 해요(🍥 어묵 → 썬 어묵, 🌿 파 → 송송 파). 어묵꼬치에는 안 썬 어묵, 떡볶이에는 썬 어묵이 들어가요.</li>
              <li>재료가 두 개인 메뉴는 기구에 둘 다 넣어야 익기 시작해요(순서 상관없음).</li>
            </ul>
          </section>
        )}

        {tab === "cook" && (
          <section>
            <h3 className={H3}>조리 기구</h3>
            <ul className={LIST}>
              {COOKER_KINDS.map((k) => (
                <li key={k}>
                  {COOKER_INFO[k].emoji} <b>{COOKER_INFO[k].name}</b> → {DISH_INFO[COOKER_INFO[k].dish].name} · {sec(COOKER_INFO[k].cookMs)} 익음 · 다 익고 {sec(COOKER_INFO[k].burnMs)} 지나면 {COOKER_INFO[k].fire ? "⬛ 탐" : "💦 불어 버림"}
                </li>
              ))}
              <li>기구 위 고리: 노랑 = 익는 중, 초록 ✓ = 다 익음(빨갛게 깜빡이면 곧 탐), 빨강 ⚠️ = 탐, 🔥 = 불.</li>
              <li>
                탄 음식은 빈 접시로 담거나 빈손으로 꺼내 🗑️에 버려요. 불 쓰는 기구(그릴·팬·철판)는 탄 채 {sec(FIRE_AFTER_MS)} 두면 🔥 불이 나요(−{FIRE_PENALTY}).
              </li>
              <li>불은 {sec(FIRE_SPREAD_MS)}마다 옆 기구로 번져요. 🧯 소화기를 들고 불 앞에서 작업 버튼을 누르고 있으면 꺼져요. 불난 기구는 쓸 수 없어요.</li>
            </ul>
          </section>
        )}

        {tab === "plates" && (
          <section>
            <h3 className={H3}>접시와 설거지</h3>
            <ul className={LIST}>
              <li>접시는 인원에 따라 4·5·7장뿐이에요. 손님이 다 먹고({sec(EAT_MS)}) 일어나면 접시가 잠시 뒤 개수대에 더러운 채로 쌓여요.</li>
              <li>개수대 앞에서 작업 버튼을 누르고 있으면 한 장씩 씻겨 선반으로 가요. 접시가 떨어지면 담을 수 없어요!</li>
            </ul>
            <h3 className={`${H3} mt-4`}>손님과 주문</h3>
            <ul className={LIST}>
              <li>주문표(위)는 급한 순서로 보여요. 인내심 막대가 초록 → 노랑 → 빨강으로 줄고 얼굴도 😊 → 😐 → 😠로 바뀌어요.</li>
              <li>제때 내면 메뉴 값 + 팁(남은 인내심만큼, 최대 값의 {Math.round(TIP_RATE * 100)}%). 연달아 서빙하면 🔥 연속 표시가 떠요.</li>
              <li>
                인내심이 다 떨어지면 😠 화내며 떠나요(−{ANGRY_PENALTY}). 👥 단체 손님은 메뉴 두 개 — 다 내면 +{GROUP_BONUS}.
              </li>
            </ul>
          </section>
        )}

        {tab === "roles" && (
          <section>
            <h3 className={H3}>🎭 역할 (켜기/끄기 가능)</h3>
            <ul className={LIST}>
              {ROLES.map((r) => (
                <li key={r}>
                  {ROLE_INFO[r].emoji} <b>{ROLE_INFO[r].name}</b> — {ROLE_INFO[r].desc}
                </li>
              ))}
              <li>판마다 섞어서 나눠요. 5~6명이면 두 번째 바퀴부터 겹쳐요. 역할은 &ldquo;잘하는 것&rdquo;일 뿐, 누구나 모든 일을 할 수 있어요.</li>
            </ul>
          </section>
        )}

        {tab === "incidents" && (
          <section>
            <h3 className={H3}>🚨 돌발 사건 (켜기/끄기 가능)</h3>
            <ul className={LIST}>
              <li>
                시작 {sec(INCIDENT_FIRST_MS)} 뒤부터 {sec(INCIDENT_EVERY_MS)}마다 하나 (같은 사건 연속 없음).
              </li>
              {INCIDENT_KINDS.map((k) => (
                <li key={k}>
                  {INCIDENT_INFO[k].emoji} <b>{INCIDENT_INFO[k].name}</b> ({sec(INCIDENT_INFO[k].ms)}) — {INCIDENT_INFO[k].desc}
                </li>
              ))}
            </ul>
          </section>
        )}

        {tab === "score" && (
          <section>
            <h3 className={H3}>★ 별</h3>
            <ul className={LIST}>
              <li>모두의 매출이 하나로 합쳐져요. 화난 손님 −{ANGRY_PENALTY}, 불 −{FIRE_PENALTY}.</li>
              <li>
                ★ 기준은 인원·영업 시간·손님 수로 정해지고 시작 화면과 매출 막대에 보여요: ★ {STAR_TITLES[1]} · ★★ {STAR_TITLES[2]} · ★★★ {STAR_TITLES[3]}. 별 1개 이상이면 모두 승리로 기록돼요.
              </li>
              <li>결과 화면에는 각자 서빙한 매출과 칼질·설거지·조리·소화 상장이 나와요.</li>
            </ul>
          </section>
        )}
      </div>
    </Overlay>
  );
}
