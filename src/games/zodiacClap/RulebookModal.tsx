"use client";

import Overlay from "@/components/Overlay";
import { COPIES, DEAL, DEFAULT_OPTIONS, LUCKY_POINTS, MAX_PLAYERS, MIN_PLAYERS, SHOW_FAIL_MS, SHOW_TRIO_MS, TARGETS, TURN_SECONDS } from "./engine";
import { ZODIAC } from "./cards";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="👏 짝짝짝 십이지 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            {MIN_PLAYERS}~{MAX_PLAYERS}명이 십이지 축제에 모여 <span className={EM}>같은 띠 셋</span>을 찾는 기억력·눈치 카드 게임. 손패 양 끝과 마당 카드를 한 장씩 뒤집어, 같은 띠가 셋 이어지면 <b>짝짝짝!</b> 약 6~12분.
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 카드와 준비</h3>
          <div className="mb-2 flex flex-wrap gap-1 text-xs">
            {ZODIAC.map((z) => (
              <span key={z.n} className="rounded-md bg-white/10 px-1.5 py-0.5 light:bg-slate-100">
                <b>{z.n}</b> {z.emoji} {z.name}
              </span>
            ))}
          </div>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              띠마다 <b>{COPIES}장</b>, 모두 36장. 카드엔 숫자가 크게 적혀 있어요.
            </li>
            <li>
              손패는 인원에 따라 나눠요 —{" "}
              {[3, 4, 5, 6].map((n) => `${n}인 ${DEAL[n].hand}장(마당 ${DEAL[n].yard})`).join(" · ")}. 남은 카드는 <b>🏮 마당</b>에 엎어 둬요.
            </li>
            <li>
              손패는 <b>작은 수 → 큰 수</b>로 정렬되고 나만 봐요.
            </li>
            <li>
              시작할 때 <b>🎊 올해의 띠</b>가 무작위로 정해져요 — 이 띠 셋은 <b>{LUCKY_POINTS}점</b>!
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>2. 내 차례 — 한 장씩 뒤집기</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              <b>🔽 누구든(나 포함) 제일 작은 수</b>, <b>🔼 제일 큰 수</b>, 또는 <b>🏮 마당의 엎어 둔 카드</b> 중 하나를 뒤집어요.
            </li>
            <li>같은 사람의 제일 작은 수를 또 고르면 그다음으로 작은 카드가 뒤집혀요(큰 수도 같음).</li>
            <li>
              뒤집은 카드가 모두 같은 띠면 <b>계속</b> 뒤집어야 해요. 중간에 멈출 수 없어요.
            </li>
            <li>
              <b>👏 셋째 장까지 같은 띠</b> → 짝짝짝! 세 장은 내 것(점수), 차례 끝.
            </li>
            <li>
              <b>💨 다른 띠가 나오면 꽝</b> → 뒤집은 카드는 모두 제자리로, 차례 끝. 잠깐 보여 주니 <b>잘 기억해 두세요!</b>
            </li>
          </ol>
          <p className="mt-1 text-xs text-white/55 light:text-slate-500">
            결과가 나면 카드를 짝짝짝 {SHOW_TRIO_MS / 1000}초 · 꽝 {SHOW_FAIL_MS / 1000}초 동안 그대로 보여 준 뒤 정리해요.
          </p>
        </section>

        <section>
          <h3 className={H3}>3. 점수와 승리</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              짝 하나 <b>1점</b>, 🎊 올해의 띠 짝 <b>{LUCKY_POINTS}점</b>.
            </li>
            <li>
              목표 점수에 먼저 닿으면 그 순간 우승 — 방에서 {TARGETS.map((n) => `${n}점`).join(" / ")} 중 골라요(기본 {DEFAULT_OPTIONS.target}점).
            </li>
            <li>나머지는 점수 순위. 점수는 모두 합쳐 13점이라 판이 끝나지 않는 일은 없어요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>4. 시간 · 차례</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              카드 한 장 고르는 시간 기본 {DEFAULT_OPTIONS.turnSeconds}초 (방에서 {TURN_SECONDS.join("/")}초).
            </li>
            <li>한 장도 안 뒤집고 시간이 다 되면 차례 넘김, 뒤집던 중이면 꽝처럼 모두 제자리로.</li>
            <li>손패가 떨어진 사람도 차례는 와요 — 남의 카드와 마당만 뒤집어요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. 🧠 기억력 모드 / 📝 메모 모드</h3>
          <p>
            기본은 <b>기억력 모드</b> — 지난 차례에 뒤집혔던 카드는 기억으로만! 기록엔 &quot;몇 장째에서 꽝&quot;만 남아요. 처음이라면 <b>메모 모드</b>로 방을 만들면 공개됐던 카드가 기록과 📝 기억 노트에 남아요.
          </p>
        </section>

        <section>
          <h3 className={H3}>6. 헷갈리는 것</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>같은 숫자 셋이 다 내 손에 있으면 내 작은(큰) 수를 세 번 → 혼자 짝짝짝. 단, 손패 끝에 있어야 닿아요.</li>
            <li>손패 한가운데 숫자는 직접 못 골라요. 양 끝부터 벗겨 내야 닿아요.</li>
            <li>짝짝짝 뒤엔 더 뒤집지 않고 차례가 끝나요.</li>
            <li>2점인 사람이 올해의 띠를 모으면 4점 — 넘는 순간 우승.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>7. 요령</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>누가 제일 작은 수로 🐭1을 보였다면, 1이 사라지기 전까지 그 사람의 제일 작은 수는 계속 1이에요.</li>
            <li>남의 꽝도 정보예요. 그 위치를 기억하면 내 차례에 공짜로 써요.</li>
            <li>내 제일 작은 수가 둘이면 둘을 먼저 뒤집고 한 장만 찾으면 돼요 — 대신 모두가 봐요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>8. 온라인 공정성</h3>
          <p>서버 판정이 켜진 방에서는 남의 손패와 엎어 둔 마당 카드가 내 기기에 아예 오지 않고, 기억력 모드에선 지난 공개 기록도 오지 않아요. 연속 2번 시간 초과하거나 연결이 끊기면 투표로 AI 봇이 대신 플레이해요.</p>
        </section>
      </div>
    </Overlay>
  );
}
