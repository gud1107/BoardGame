"use client";

import Overlay from "@/components/Overlay";
import { BANKRUPT_LIMITS, CALL_MS, CATCH_PENALTY, DEFAULT_OPTIONS, MAX_PLAYERS, MIN_PLAYERS, TURN_SECONDS, handSizeFor } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";
const TD = "border border-white/10 px-2 py-1 light:border-slate-200";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🃏 원카드 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            {MIN_PLAYERS}~{MAX_PLAYERS}명이 트럼프로 하는 손패 털기 게임. 맨 위 카드와 <span className={EM}>같은 무늬나 같은 숫자</span>를 내고, 공격 카드로 남에게 카드를 먹이며, <b>먼저 손패를 다 털면 승리</b>! 약 5~10분.
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 준비</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>트럼프 52장 + 조커 2장(흑백·컬러). 방에서 조커를 뺄 수 있어요.</li>
            <li>
              손패: {[2, 5, 7].map((n) => `${n === 2 ? "2~4" : n === 5 ? "5~6" : "7~8"}인 ${handSizeFor(n)}장`).join(" · ")}. 남은 카드는 엎어서 덱.
            </li>
            <li>덱에서 한 장을 뒤집어 시작 — 3·4·5·6·8·9·10 같은 평범한 숫자가 나올 때까지 뒤집어요(특수 카드는 덱 맨 밑으로).</li>
            <li>첫 차례는 무작위, 처음엔 정방향(1→2→3…)으로 돌아요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>2. 내 차례</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              맨 위 카드와 <b>같은 무늬</b> 또는 <b>같은 숫자(문자)</b>인 카드를 한 장 내요. <b>조커</b>는 언제든 낼 수 있어요.
            </li>
            <li>
              낼 카드가 없으면(또는 아끼고 싶으면) <b>덱에서 1장</b> 뽑고 차례 끝. 뽑은 카드를 바로 내지는 못해요.
            </li>
            <li>맨 위가 조커면 다음 사람은 아무 카드나 낼 수 있어요.</li>
            <li>
              첫 차례는 무작위(🚩 선), 그다음은 <b>시계 방향</b>이에요. 화면 위 줄의 맨 앞이 <b>지금</b>, 그 옆이 <b>다음</b> 사람이고, 테이블의 금색 화살표가 다음 사람을 가리켜요.
            </li>
            <li>
              빛나는 카드를 <b>누르거나 위로 밀면</b> 내요.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>3. 특수 카드</h3>
          <table className="w-full border-collapse text-xs">
            <tbody>
              <tr>
                <td className={TD}>
                  <b>2</b>
                </td>
                <td className={TD}>공격 — 다음 사람 +2장</td>
              </tr>
              <tr>
                <td className={TD}>
                  <b>A</b> / <b>♠A</b>
                </td>
                <td className={TD}>공격 +3장 / 스페이드 A는 +5장</td>
              </tr>
              <tr>
                <td className={TD}>
                  <b>흑백 조커</b> / <b>컬러 조커</b>
                </td>
                <td className={TD}>공격 +5장 / +7장 · 아무 때나 낼 수 있고, 다음 사람은 아무 무늬나 OK</td>
              </tr>
              <tr>
                <td className={TD}>
                  <b>3</b>
                </td>
                <td className={TD}>같은 무늬 2 공격을 막아요(공격이 사라짐)</td>
              </tr>
              <tr>
                <td className={TD}>
                  <b>J</b>
                </td>
                <td className={TD}>점프 — 다음 사람을 건너뛰어요</td>
              </tr>
              <tr>
                <td className={TD}>
                  <b>Q</b>
                </td>
                <td className={TD}>방향 전환 (2명만 남았으면 J처럼 내가 한 번 더)</td>
              </tr>
              <tr>
                <td className={TD}>
                  <b>K</b>
                </td>
                <td className={TD}>한 번 더 — 내가 이어서 한 장 더 (못 내면 1장 뽑기)</td>
              </tr>
              <tr>
                <td className={TD}>
                  <b>7</b>
                </td>
                <td className={TD}>무늬 바꾸기 — 다음에 낼 무늬를 내가 정해요 (다른 7은 무늬와 상관없이 낼 수 있어요)</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section>
          <h3 className={H3}>4. 공격 받기 · 받아치기 · 막기</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              공격을 받은 사람은 <b>받아치기</b>: 지금 공격과 <b>같거나 센</b> 공격 카드를 내면 공격이 <b>누적</b>돼 다음 사람에게 넘어가요. (무늬·숫자 맞추기는 그대로, 조커는 언제나 · 맨 위가 조커면 무늬 상관없이 센 공격만)
            </li>
            <li>
              <b>막기</b>: 맨 위가 2면 <b>같은 무늬 3</b>으로 공격을 없애요. 누적된 2 공격도 한 번에!
            </li>
            <li>둘 다 못 하면 덱을 눌러 누적된 장수를 모두 먹고 차례 끝. 공격 중엔 일반 카드·J·Q·K·7을 못 내요.</li>
            <li>예) ♥2(+2) → ♥A(+3, 누적 5) → ♠A? ♥A 위라 숫자 A가 같아 OK(+5, 누적 10) → 컬러 조커(+7, 누적 17)!</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. 🙌 원카드! / 🚨 잡았다!</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              카드를 내서 <b>한 장</b>이 남으면 {CALL_MS / 1000}초 동안 버튼이 떠요. 본인이 <b>🙌 원카드!</b>를 먼저 누르면 안전.
            </li>
            <li>
              다른 사람이 <b>🚨 잡았다!</b>를 먼저 누르면 그 사람이 <b>{CATCH_PENALTY}장</b> 먹어요. 아무도 안 누르면 그냥 넘어가요.
            </li>
            <li>
              두 장일 때 내 차례에 <b>🙌 원카드 외치며 내기</b>를 켜 두면 내는 순간 외친 걸로 쳐요(잡힐 틈이 없어요).
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>6. 덱 · 파산 · 끝</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>덱이 떨어지면 맨 위 한 장만 남기고 버린 카드를 섞어 새 덱으로. 그래도 모자라면 있는 만큼만 먹어요.</li>
            <li>
              <b>파산</b>: 손패가 방에서 정한 장수({BANKRUPT_LIMITS.filter((n) => n > 0).join("/")}장, 기본 {DEFAULT_OPTIONS.bankrupt}장)가 되면 탈락, 카드는 덱에 섞여 들어가요. &quot;없음&quot;도 고를 수 있어요.
            </li>
            <li>
              <b>🏁 1등이 나오면 끝</b>(기본): 누군가 다 털면 우승, 나머지는 남은 장수가 적은 순(파산은 맨 뒤). <b>🏃 끝까지</b>: 다 턴 사람은 차례대로 등수를 받고 빠지며, 한 명이 남을 때까지 계속.
            </li>
            <li>마지막 한 장이 공격·특수 카드여도 다 털면 끝이에요. 다른 사람이 모두 파산해도 남은 사람이 우승.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>7. 시간 · 이탈</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              한 번 내는 시간 기본 {DEFAULT_OPTIONS.turnSeconds}초 (방에서 {TURN_SECONDS.join("/")}초). 시간이 다 되면 1장 뽑기, 공격 중이면 공격을 받아요.
            </li>
            <li>연속 2번 시간 초과하거나 연결이 끊기면 투표로 AI 봇이 대신 플레이 — 돌아오면 자리를 되찾을 수 있어요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>8. 요령</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>공격 카드·조커는 손이 무거울 땐 방어용으로 아끼고, 다음 사람이 한두 장 남았을 때 쏘세요.</li>
            <li>남이 덱에서 뽑을 때 맨 위 무늬를 봐 두면, 그 사람에게 없는 무늬로 7을 바꿔 줄 수 있어요.</li>
            <li>K 뒤에 낼 카드가 있을 때만 K를 쓰고, 조커나 7을 마지막 한 장으로 남기면 거의 확실히 털어요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>9. 온라인 공정성</h3>
          <p>서버 판정이 켜진 방에서는 남의 손패와 덱 순서가 내 기기에 아예 오지 않아요. 원카드/잡았다는 서버에 먼저 도착한 쪽이 이겨요.</p>
        </section>
      </div>
    </Overlay>
  );
}
