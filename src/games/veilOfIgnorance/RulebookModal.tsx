"use client";

import Overlay from "@/components/Overlay";
import { CREED_MS, DEFAULT_OPTIONS, FATE_DRAWS, GENERATIONS, LIFE_MS, MAX_PLAYERS, MIN_PLAYERS, START_VOICES, VEIL, VEIL_SCHEDULE, VOTE_SECONDS } from "./engine";
import { CLASSES, COMPOSITION, CREEDS, LAWS, LAW_SLOTS, LEANS, REVOLT_GAP, REVOLT_LOSS } from "./society";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-indigo-300 light:text-indigo-700";
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🎭 무지의 장막 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 break-keep text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            {MIN_PLAYERS}~{MAX_PLAYERS}명이 즐기는 <span className={EM}>투표 · 심리 게임</span>. 철학자 존 롤스의 물음 — <b>“내가 누구로 태어날지 모른다면 어떤 사회를 고르겠는가?”</b> — 을 직접 살아 봐요. 신분을 모르는 채 법에 투표하고, 장막이 걷히면 그 법 아래에서 살아가요. 철학을 몰라도 카드의 숫자만 읽으면 돼요. 약 6~12분.
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 신분과 신념</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              신분은 다섯: {CLASSES.map((c) => `${c.icon} ${c.name}(수입 ${c.base})`).join(" · ")}. 인원에 따라 몇 명씩 태어나는지는 모두에게 공개돼요.
            </li>
            <li>
              시작할 때 <b>비밀 신념</b>을 하나 골라요({CREED_MS / 1000}초). 그 조건이 이뤄진 세대마다 비밀 점수를 받고, 신념은 게임이 끝나야 공개돼요.
            </li>
          </ul>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <tbody>
                {CREEDS.map((c) => (
                  <tr key={c.id} className="border-t border-white/10 light:border-slate-200">
                    <td className="py-1 pr-2 font-bold">
                      {c.icon} {c.name}
                    </td>
                    <td className="py-1 pr-2">{c.goal}</td>
                    <td className="whitespace-nowrap py-1 font-bold">+{c.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h3 className={H3}>2. 한 세대의 흐름</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              <b>시대와 장막</b>: 이번 세대만의 시대 상황(풍년, 전쟁…)과 내 신분 힌트를 봐요. 첫 세대는 늘 🕊️ 평화로운 시대예요.
            </li>
            <li>
              <b>투표</b>({VOTE_SECONDS.join("/")}초): 성향이 다른 법 두 장에 각각 찬성·반대·기권. 숫자는 그 신분의 수입이 매 세대 얼마나 변하는지예요. <b>찬성이 더 많아야 통과</b>, 같은 수면 부결.
            </li>
            <li>
              <b>📣 목소리</b>: 처음에 {START_VOICES}개. 세대마다 하나까지 써서 한 투표를 <b>두 표</b>로 만들어요. 끝까지 남긴 목소리는 하나에 1점.
            </li>
            <li>
              <b>탄생과 삶</b>({LIFE_MS / 1000}초): 개표 → 장막이 걷히고 신분 공개 → 법과 시대를 더한 <b>수입만큼 점수</b>. 수입은 0 아래로 내려가지 않아요.
            </li>
          </ol>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              법전은 {LAW_SLOTS}칸. 통과된 법은 계속 시행되고, 넘치면 <b>가장 오래된 법이 사라져요</b>.
            </li>
            <li>
              가장 낮은 신분으로 산 사람은 <b>📣 목소리 +1</b> (마지막 세대 제외).
            </li>
            <li>
              <b>운명의 저울</b>: 신분은 {FATE_DRAWS}번 섞어 본 뒤 그동안의 운을 가장 고르게 만드는 결과로 정해요. 그래서 잘살아 온 사람이 다시 부자로 태어나기는 어려운 편이에요.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>3. 장막</h3>
          <ul className="list-disc space-y-1 pl-5">
            {([0, 1, 2, 3] as const).map((lv) => (
              <li key={lv}>
                {VEIL[lv].icon} <b>{VEIL[lv].name}</b> — {VEIL[lv].text}
              </li>
            ))}
          </ul>
          <p className="mt-1">
            {GENERATIONS.map((n) => `${n}세대: ${VEIL_SCHEDULE[n].map((lv) => VEIL[lv].icon).join("")}`).join(" · ")} (기본 {DEFAULT_OPTIONS.generations}세대). 신분이 셋뿐인 3인전에서는 옅은 장막도 “둘 중 하나”예요. 힌트는 언제나 진짜예요.
          </p>
        </section>

        <section>
          <h3 className={H3}>4. 🔥 혁명</h3>
          <p>
            가장 높은 수입과 가장 낮은 수입의 차이가 <b>{REVOLT_GAP} 이상</b>이면 혁명이 일어나요. 그 세대에 가장 부유한 신분의 수입은 0, 나머지는 −{REVOLT_LOSS}. 법은 그대로 남아요.
          </p>
        </section>

        <section>
          <h3 className={H3}>5. 게임 끝</h3>
          <p>
            마지막 세대가 끝나면 신념을 공개하고 <b>수입 합 + 신념 점수 + 남은 목소리</b>가 가장 높은 사람이 이겨요. 동점이면 ① 신념 점수 ② 더 낮은 신분으로 살아온 사람 순, 그래도 같으면 공동 순위. 그리고 모두의 <b>철학 성향 카드</b>가 나와요 — 점수가 아니라 이야깃거리예요.
          </p>
        </section>

        <section>
          <h3 className={H3}>6. 말하기</h3>
          <p>언제든 자유롭게 말해도 돼요. 힌트를 밝혀도 되고, 거짓말을 해도 돼요. 장막이 걷히기 전까지는 아무도 확인할 수 없으니까요.</p>
        </section>

        <section>
          <h3 className={H3}>7. 법 카드 {LAWS.length}장</h3>
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-left text-xs">
              <thead className="text-white/60 light:text-slate-500">
                <tr>
                  <th className="py-1 pr-2">법</th>
                  {CLASSES.map((c) => (
                    <th key={c.id} className="px-1 py-1 text-center">
                      {c.icon}
                      <span className="sr-only">{c.name}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {LAWS.map((l) => (
                  <tr key={l.id} className="border-t border-white/10 light:border-slate-200">
                    <td className="py-1 pr-2">
                      {LEANS[l.lean].icon} {l.name}
                    </td>
                    {l.deltas.map((d, i) => (
                      <td key={i} className="px-1 py-1 text-center font-bold tabular-nums">
                        {signed(d)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-xs text-white/60 light:text-slate-500">
            {Object.values(LEANS)
              .map((l) => `${l.icon} ${l.label}`)
              .join(" · ")}
            . 3인·4인 마을에서는 없는 신분에게만 영향을 주는 법이 빠져요. (인원별 구성 — 4명: {COMPOSITION[4].map((n, i) => (n ? `${CLASSES[i].icon}${n}` : "")).join("")}, 8명: {COMPOSITION[8].map((n, i) => (n ? `${CLASSES[i].icon}${n}` : "")).join("")})
          </p>
        </section>

        <section>
          <h3 className={H3}>8. 온라인 · 봇</h3>
          <p>서버 판정이 켜진 방에서는 이번 생의 신분이 장막이 걷히기 전까지 내 기기에도 오지 않아요. 연속 2번 시간 초과하거나 연결이 끊기면 투표로 AI 봇이 대신 살아가요. 봇도 저마다 신념을 하나씩 품고 투표해요.</p>
        </section>
      </div>
    </Overlay>
  );
}
