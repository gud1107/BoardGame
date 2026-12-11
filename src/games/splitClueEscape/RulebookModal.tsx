"use client";

import Overlay from "@/components/Overlay";
import { DIFFICULTY, SHAPES, THEMES, THEME_IDS, type Difficulty } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-violet-300 light:text-violet-700";
const TABLE = "w-full border-collapse text-xs [&_td]:border [&_td]:border-white/10 light:[&_td]:border-slate-200 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-white/10 light:[&_th]:border-slate-200 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left";
const TIP = "rounded-xl border border-violet-300/30 bg-violet-300/10 light:border-violet-300 light:bg-violet-50 px-3 py-2 text-xs";

const DEVICES: { icon: string; name: string; operator: string; holders: string; tip: string }[] = [
  { icon: "🖼️", name: "상징 액자", operator: "그림 9개 키패드 — 순서대로 누르기", holders: "몇 번째 자리에 어떤 그림이 있는지 (여러 명이면 자리를 나눠 가짐)", tip: "키패드엔 닮은 그림이 섞여 있어요(🌙/🌛, 🔑/🗝️ …). '얼굴 있는 달'처럼 구체적으로!" },
  { icon: "💡", name: "전선 상자", operator: "전선 3~6가닥 — 하나만 자르기", holders: "가닥 수별 설명서(규칙 목록). 위에서부터 처음 맞는 규칙 하나만 적용", tip: "조작 담당이 먼저 '몇 가닥, 위에서부터 무슨 색'을 불러 주세요. 선마다 무늬와 색 이름이 같이 적혀 있어요." },
  { icon: "🗄️", name: "지도 서랍장", operator: "4×4 / 5×5 서랍 — 하나만 열기", holders: "✕ 표시된 보물 지도 · (보통·어려움 3인 이상) '한 칸 옮기라'는 쪽지", tip: "서랍과 지도에 같은 그림(촛대·현미경 …)이 있으니 그걸 기준으로 설명하면 빨라요." },
  { icon: "🧰", name: "숫자 자물쇠", operator: "3~4자리 다이얼 (조작 담당도 단서 1장쯤 있음)", holders: "'둘째 자리는 짝수', '합이 17' 같은 단서 — 모두의 단서를 합쳐야 답이 하나로 정해짐", tip: "단서는 📢 버튼으로 채팅에 그대로 보낼 수 있어요." },
  { icon: "🕰️", name: "시계", operator: "시·분(5분 단위) 바늘 맞추기", holders: "바늘 시계 그림 · (보통·어려움 3인 이상) '이 시계는 20분 빨라요' 같은 쪽지", tip: "쪽지가 여러 장이면 모두 더해요. 12시를 넘어가면 1시부터 다시." },
  { icon: "🚪", name: "마지막 문", operator: "문에 새겨진 모양 순서대로 다섯 숫자", holders: "앞 장치를 열 때마다 받은 🗝️ 열쇠 조각 (모양 = 숫자)", tip: "조각은 계속 내 화면 아래에 남아 있어요. 문 앞에서 다 같이 불러 주세요." },
];

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🗝️ 방탈출: 나눠진 단서 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            갇힌 방의 <span className={EM}>장치 6개</span>를 하나씩 열고 제한 시간 안에 탈출하는 <b>2~4인 협동</b> 게임이에요. 장치마다 <b>🔧 조작 담당</b> 한 명만 답을 넣을 수 있고, 답에 필요한 단서는 <b>다른 사람들 화면에 나뉘어</b> 있어요. 채팅으로 설명하고, 묻고, 맞춰 보세요. 퍼즐은 매 판 새로 만들어져서 외워서 풀 수 없어요.
          </p>
        </section>

        <section>
          <h3 className={H3}>0. 처음이라면 이것만</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              화면 위 배너에 내가 <b>🔧 조작 담당</b>인지 <b>🔎 단서 담당</b>인지 나와요. 조작 담당은 장치마다 돌아가며 바뀌어요.
            </li>
            <li>
              단서 담당은 내 화면의 그림·설명서·쪽지를 <b>채팅으로 설명</b>해요. 글로 된 단서는 📢 버튼으로 그대로 보낼 수 있어요.
            </li>
            <li>
              <b>틀리면</b> 시간이 깎이고, <b>💡 힌트</b>도 시간이 깎여요. 장치를 열 때마다 누군가 <b>🗝️ 열쇠 조각</b>을 얻어요 — 마지막 문에 필요해요.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>1. 장치 6가지</h3>
          <p className="mb-2 text-xs text-white/60 light:text-slate-500">앞의 다섯 개는 판마다 순서가 섞이고, 마지막은 항상 문이에요.</p>
          <div className="overflow-x-auto">
            <table className={TABLE}>
              <thead>
                <tr>
                  <th>장치</th>
                  <th>🔧 조작 담당 화면</th>
                  <th>🔎 단서 담당 화면</th>
                </tr>
              </thead>
              <tbody>
                {DEVICES.map((d) => (
                  <tr key={d.name}>
                    <td className="whitespace-nowrap font-semibold">
                      {d.icon} {d.name}
                    </td>
                    <td>{d.operator}</td>
                    <td>
                      {d.holders}
                      <div className="mt-0.5 text-[11px] text-white/50 light:text-slate-500">💬 {d.tip}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h3 className={H3}>2. 시간 · 오답 · 힌트</h3>
          <div className="overflow-x-auto">
            <table className={TABLE}>
              <thead>
                <tr>
                  <th>난이도</th>
                  <th>제한 시간</th>
                  <th>오답·힌트 1번</th>
                  <th>힌트</th>
                  <th>특징</th>
                </tr>
              </thead>
              <tbody>
                {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => {
                  const x = DIFFICULTY[d];
                  return (
                    <tr key={d}>
                      <td className="whitespace-nowrap">{x.label}</td>
                      <td>{x.timeMs / 60_000}분</td>
                      <td>−{x.penaltyMs / 1000}초</td>
                      <td>{x.hints}개</td>
                      <td>
                        그림 {x.symbols}개 · 암호 {x.codeLen}자리 · 서랍 {x.grid}×{x.grid} · 규칙 {x.wireRules}줄{x.twists ? " · 쪽지 반전" : ""}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
            <li>힌트는 누구나 쓸 수 있고(두 번 눌러 확정), 모두에게 보여요. 정답을 한 조각씩 알려줘요(예: 첫째 자리 숫자, 정답 서랍의 줄).</li>
            <li>틀린 전선은 잘린 채로, 틀린 서랍은 🚫로 남아요.</li>
            <li>시간이 0이 되면 실패. 벌점으로 0이 되어도 바로 끝나요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>3. 🗝️ 열쇠 조각과 마지막 문</h3>
          <p className="text-xs">
            장치 다섯 개를 열 때마다 조각이 하나씩 나와요. 조각은 모양 하나와 숫자 하나({SHAPES.map((s) => `${s.glyph}${s.name}`).join(" · ")})이고, 문의 조작 담당이 아닌 사람들에게 돌아가요. 문에는 모양 다섯 개가 순서대로 새겨져 있어서, 조각 숫자를 그 순서로 맞추면 탈출!
          </p>
        </section>

        <section>
          <h3 className={H3}>4. 결과</h3>
          <p className="text-xs">탈출하면 남은 시간(벌점 포함)으로 별을 받아요: 제한 시간의 40% 이상 남으면 ★★★, 15% 이상 ★★, 그 밖엔 ★. 협동 게임이라 탈출하면 모두 1등, 실패하면 모두 2등으로 기록돼요.</p>
        </section>

        <section>
          <h3 className={H3}>5. 테마 · 봇</h3>
          <ul className="list-disc space-y-1 pl-5 text-xs">
            {THEME_IDS.map((t) => (
              <li key={t}>
                {THEMES[t].emoji} <b>{THEMES[t].name}</b> — {THEMES[t].intro}
              </li>
            ))}
            <li>
              <b>🤖 AI 봇</b>은 자기 화면의 단서를 채팅으로 알려줘요(레벨이 높을수록 빨리). 사람이 있으면 조작은 항상 사람이 맡아요. 봇이 조작 담당이 되는 건 사람이 나가서 봇으로 바뀐 경우뿐이고, 그땐 봇이 잠시 뒤 직접 열어요.
            </li>
          </ul>
        </section>

        <div className={TIP}>💡 팁: 조작 담당이 먼저 “내 화면엔 ○○가 있어”라고 말해 주면 단서 담당이 무엇을 설명해야 할지 바로 알 수 있어요. 숨긴 단서를 다른 앱(음성 통화 등)으로 나눠도 괜찮아요 — 협동 게임이니까요!</div>
      </div>
    </Overlay>
  );
}
