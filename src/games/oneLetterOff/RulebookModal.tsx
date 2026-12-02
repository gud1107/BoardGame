"use client";

import Overlay from "@/components/Overlay";
import { MAX_HINTS, ROUND_OPTIONS, STEP_SECONDS } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";
const TABLE =
  "w-full border-collapse text-xs [&_td]:border [&_td]:border-white/10 light:[&_td]:border-slate-200 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-white/10 light:[&_th]:border-slate-200 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left";

export default function OneLetterOffRulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🔤 한끗 차이 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="break-keep text-white/70 light:text-slate-600">
            화이트보드에 <b>&quot;디버거&quot;</b>라고 적혀 있어요. 그런데 이 단어는 <span className={EM}>딱 한 글자가 틀렸어요</span>. 어느 칸이 틀렸고, 원래 단어는 뭘까요? (정답: <b>햄버거</b>) 2~6인, 한 판 약 10분.
          </p>
          <p className="mt-2 break-keep rounded-lg border border-white/10 px-3 py-2 text-xs text-white/65 light:border-slate-200 light:text-slate-600">
            ✌️ <b>두 글자 모드</b>(방 옵션 &quot;바뀐 글자 수&quot;): 두 칸이 바뀌어 있어요 — <b>고무줄</b> → <b>고양이</b>. 짚기로 바뀐 칸을 하나 찾을 때마다 다른 사람에겐 &quot;1/2&quot;처럼 개수만 보이고, 외칠 때는 정확히 두 글자를 바꿔야 해요. 2번째 귓속말은 바뀐 두 글자의 원래 초성을 앞에서부터 알려 줘요. 라운드는 (글자 수 + 4)스텝까지.
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 한 스텝의 흐름</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5 break-keep">
            <li>
              풀이자 모두가 <b>몰래 동시에</b> 아래 넷 중 하나를 골라요({STEP_SECONDS.join("/")}초 중 방장이 고른 시간). 모두 고르면 한꺼번에 공개!
            </li>
            <li>시간 안에 못 고르면 넘어가요. 두 번 연속이면 AI 봇 대체 투표가 열려요.</li>
            <li>누군가 정답을 맞히거나, (글자 수 + 3)스텝이 지나면 라운드 끝. 정답이 공개돼요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>2. 고를 수 있는 것</h3>
          <table className={TABLE}>
            <tbody>
              <tr>
                <td className="whitespace-nowrap">🔍 글자 짚기</td>
                <td className="break-keep">
                  칸 하나를 골라 &quot;여기가 바뀐 글자?&quot;를 물어요. <b>어느 칸을 짚었는지는 나만</b> 알고, 다른 사람에겐 <b>성공 ✨ / 실패 💨</b>만 보여요.
                </td>
              </tr>
              <tr>
                <td className="whitespace-nowrap">📣 정답 외치기</td>
                <td className="break-keep">
                  문제에서 한 글자만 바꾼 단어를 외쳐요. <b>외친 단어는 모두에게 들려요</b>(음성으로도). 맞히면 점수, 틀리면 −1점 — 그리고 내가 어느 칸을 노렸는지 다들 알게 돼요!
                </td>
              </tr>
              <tr>
                <td className="whitespace-nowrap">🤫 귓속말</td>
                <td className="break-keep">
                  출제자(또는 진행자)가 나에게만 힌트를 속삭여요(라운드에 {MAX_HINTS}번). 1번째: 정답의 분류(먹는 거야 · 타고 다니는 거야 …), 2번째: 바뀐 칸 원래 글자의 초성. 남들은 &quot;👂 귓속말을 들었다&quot;만 알아요.
                </td>
              </tr>
              <tr>
                <td className="whitespace-nowrap">⏭ 넘기기</td>
                <td className="break-keep">이번 스텝은 생각만 해요.</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section>
          <h3 className={H3}>3. 점수</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5 break-keep">
            <li>정답: 1스텝 <b>5점</b> · 2스텝 4점 · 3스텝 3점 · 그 뒤 2점. 같은 스텝에 여럿이 맞히면 모두 점수.</li>
            <li>틀린 외침: −1점(0점 아래로는 안 내려가요). 이미 누가 틀린 단어는 다시 외칠 수 없어요.</li>
            <li>
              <b>출제자 모드</b>(3인+): 한 명씩 돌아가며 정답·바꿀 칸·바꿔 넣을 글자·분류를 정해요. 출제자는 <span className={EM}>적당히 어려운 문제</span>일수록 이득 — 3스텝 이후에 풀리면 +4, 1~2스텝 만에 풀리면 +1, 아무도 못 풀면 0점.
            </li>
            <li>진행자 출제는 {ROUND_OPTIONS.join("/")}라운드, 출제자 모드는 인원수만큼 라운드. 합계가 가장 높은 사람이 우승(동점은 공동 우승).</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>4. 요령</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5 break-keep">
            <li>남이 짚기에 성공했다면? 그 사람은 다음 스텝에 외칠 거예요 — 서두르세요.</li>
            <li>바뀐 칸을 찾은 사람이 틀리게 외치면, 그 단어가 어느 칸을 바꿨는지 보세요. 공짜 단서예요!</li>
            <li>확신 없이 외치면 −1점에 단서까지 넘겨줘요. 귓속말로 초성을 듣고 외치는 것도 방법.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. 숨김 정보</h3>
          <p className="break-keep text-white/70 light:text-slate-600">
            서버 판정 대전에서는 정답·바뀐 칸·남이 짚은 칸·남의 귓속말이 라운드가 끝날 때까지 내 기기에 아예 오지 않아요. 남이 짚을 때의 연출도 화이트보드 전체를 똑같이 훑어서 칸이 드러나지 않아요.
          </p>
        </section>
      </div>
    </Overlay>
  );
}
