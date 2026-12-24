"use client";

import Overlay from "@/components/Overlay";
import {
  DOUBLE_WIN_POINTS,
  EXCHANGE_SECONDS,
  GIFT_SECONDS,
  GRAND_CALL_POINTS,
  GRAND_SECONDS,
  SMALL_CALL_POINTS,
  SPECIALS,
  SUITS,
  TARGETS,
  TEAM_INFO,
  TURN_SECONDS,
  COMPASS,
  ROPE,
  FOX,
  TIGER,
  DEFAULT_OPTIONS,
} from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";
const TABLE = "w-full text-left text-xs";
const TR = "border-t border-white/10 light:border-slate-200";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🐯 호랑이 고개 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            4명이 <span className={EM}>2:2 팀</span>을 이뤄 겨루는 <b>팀 클라이밍 카드 게임</b>. 바닥에 깔린 조합과 같은 모양으로 한 단계씩 더 높게 &quot;올라타며&quot; 손패를 비워요. 라운드마다 점수 카드를 모으고, 1등을 걸고 외치는 🗣 장담으로 큰 점수를 노리세요. 먼저 목표 점수({TARGETS.join("/")}점, 기본 {DEFAULT_OPTIONS.target})를 넘긴 팀이 고개를 넘어 승리!
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 팀과 자리</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              마주 앉은 사람이 짝꿍: 1·3번 자리 = {TEAM_INFO[0].emoji} <b>{TEAM_INFO[0].name}</b>, 2·4번 자리 = {TEAM_INFO[1].emoji} <b>{TEAM_INFO[1].name}</b>.
            </li>
            <li>차례는 자리 순서(1→2→3→4→1…)로 돌아요. 화면에선 짝꿍이 위, 다음 차례 상대가 오른쪽(▶), 이전 상대가 왼쪽(◀)이에요.</li>
            <li>손패 장수는 모두에게 보이지만 카드 내용은 나만 봐요. 짝꿍과 카드 내용을 채팅으로 말하지 않기가 약속이에요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>2. 카드 56장</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              계절 4벌 × 2~10·J·Q·K·A (52장): {SUITS.map((s) => `${s.emoji} ${s.name}`).join(" · ")}. 높낮이는 숫자만 보고, 계절(무늬)은 💣 스트레이트 플러시를 만들 때만 따져요.
            </li>
            <li>산신 카드 4장:</li>
          </ul>
          <div className="mt-1 overflow-x-auto">
            <table className={TABLE}>
              <tbody>
                {[COMPASS, ROPE, FOX, TIGER].map((id) => (
                  <tr key={id} className={TR}>
                    <td className="whitespace-nowrap py-1 pr-2 font-bold">
                      {SPECIALS[id].emoji} {SPECIALS[id].name}
                    </td>
                    <td className="py-1">{SPECIALS[id].help}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-xs">
            <b>점수 카드</b>: 5 = 5점 · 10과 K = 10점 · 🐯 +25 · 🦊 −25 (나머지 0점). 한 라운드 카드 점수는 언제나 합 <b>100</b>.
          </p>
        </section>

        <section>
          <h3 className={H3}>3. 라운드 준비 — 나누기 · 큰 장담 · 교환</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              먼저 <b>8장</b>씩 받아요. 8장만 보고 <b>📣 큰 장담</b>을 할지 정해요({GRAND_SECONDS}초, 안 고르면 안 함): 이번 라운드에 내가 1등으로 나가면 +{GRAND_CALL_POINTS}, 못 하면 −{GRAND_CALL_POINTS}.
            </li>
            <li>네 명이 다 고르면 나머지 6장을 받아 14장이 돼요.</li>
            <li>
              <b>🔁 교환</b>({EXCHANGE_SECONDS}초): 다음 상대·짝꿍·이전 상대에게 한 장씩, 모두 동시에 뒷면으로 건네요. 안 고르면 가장 낮은 카드 3장이 자동으로 나가요.
            </li>
            <li>교환이 끝나면 🧭 나침반을 가진 사람이 첫 트릭을 열어요.</li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>4. 낼 수 있는 조합</h3>
          <div className="overflow-x-auto">
            <table className={TABLE}>
              <thead className="text-white/60 light:text-slate-500">
                <tr>
                  <th className="py-1 pr-2">조합</th>
                  <th className="py-1 pr-2">예</th>
                  <th className="py-1">비고</th>
                </tr>
              </thead>
              <tbody>
                <tr className={TR}>
                  <td className="py-1 pr-2 font-bold">한 장</td>
                  <td className="py-1 pr-2">7</td>
                  <td className="py-1">🧭(1) &lt; 2 &lt; … &lt; A &lt; 🐯. 🦊 한 장은 직전 카드 +½ (선일 땐 1½).</td>
                </tr>
                <tr className={TR}>
                  <td className="py-1 pr-2 font-bold">페어 · 트리플</td>
                  <td className="py-1 pr-2">99 · KKK</td>
                  <td className="py-1">🦊가 한 장을 대신할 수 있어요.</td>
                </tr>
                <tr className={TR}>
                  <td className="py-1 pr-2 font-bold">풀하우스</td>
                  <td className="py-1 pr-2">888 + 33</td>
                  <td className="py-1">트리플 숫자로 비교. 🦊가 낀 33 55+🦊는 더 높게(555+33) 읽어요.</td>
                </tr>
                <tr className={TR}>
                  <td className="py-1 pr-2 font-bold">스트레이트</td>
                  <td className="py-1 pr-2">5-6-7-8-9</td>
                  <td className="py-1">5장 이상 연속, 무늬 상관없음. 🧭는 1로 낄 수 있고, 🦊는 빈칸 하나를 메우거나 끝을 늘려요(🦊는 1이 될 수 없음). 맨 위 숫자로 비교.</td>
                </tr>
                <tr className={TR}>
                  <td className="py-1 pr-2 font-bold">계단</td>
                  <td className="py-1 pr-2">44-55-66</td>
                  <td className="py-1">연속된 페어 2쌍 이상. 맨 위 페어로 비교.</td>
                </tr>
                <tr className={TR}>
                  <td className="py-1 pr-2 font-bold">💣 산사태</td>
                  <td className="py-1 pr-2">JJJJ · 🌸3-4-5-6-7</td>
                  <td className="py-1">같은 숫자 4장(포카드) 또는 같은 계절 5장 이상 연속(스트레이트 플러시). 🦊·🧭는 못 넣어요.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h3 className={H3}>5. 트릭 진행</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>선을 잡은 사람은 아무 조합이나 내요.</li>
            <li>
              다음 사람부터 차례로: 바닥과 <b>같은 종류·같은 장수</b>이면서 <b>더 높은</b> 조합을 내거나 <b>패스</b>. 패스해도 다음에 차례가 오면 다시 낼 수 있어요.
            </li>
            <li>마지막으로 낸 사람을 뺀 모두가 연달아 패스하면, 그 사람이 바닥 카드를 전부 가져가고(트릭) 다시 선을 잡아요.</li>
            <li>
              한 수 제한 시간은 기본 {DEFAULT_OPTIONS.turnSeconds}초(방에서 {TURN_SECONDS.join("/")}초). 시간이 다 되면 선일 땐 가장 낮은 한 장, 아닐 땐 패스가 자동으로 돼요.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>6. 💣 산사태</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>산사태는 어떤 조합(🐯 포함)도 이겨요. 산사태끼리는 스트레이트 플러시 &gt; 포카드, 같은 종류면 더 긴 쪽 → 더 높은 쪽.</li>
            <li>
              <b>차례가 아니어도</b> 바닥에 카드가 있으면 언제든 터뜨릴 수 있어요(내 조합 위에도 가능). 터뜨리면 그 다음 사람부터 이어서 진행해요.
            </li>
            <li>빈 바닥(남의 선)에는 끼어들 수 없어요. 내 선에선 그냥 내도 돼요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>7. 산신 카드 자세히</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <b>🧭 나침반</b>: 한 장이나 스트레이트(1로)로 낼 때 <b>소원 숫자</b>(2~A)를 지목할 수 있어요. 그 숫자의 <b>진짜 카드</b>를 가진 사람은 자기 차례에 그 카드가 들어간 조합을 낼 수 있으면 <b>반드시</b> 내야 하고, 그때는 패스할 수 없어요. 선이면 그 숫자를 넣어 선을 열어야 해요. 산사태로만 낼 수 있는 경우엔 의무가 아니에요(원하면 산사태로 들어줘도 돼요). 🦊로 그 숫자를 대신하는 건 소원을 들어준 게 아니에요. 소원은 누군가 들어줄 때까지 계속돼요.
            </li>
            <li>
              <b>🪢 밧줄</b>: 내가 선일 때 혼자서만 낼 수 있어요. 즉시 바닥에서 사라지고 <b>짝꿍</b>이 선을 잡아요(짝꿍이 이미 나갔다면 짝꿍 다음 사람). 0점.
            </li>
            <li>
              <b>🦊 여우</b>: 페어·트리플·풀하우스·스트레이트·계단 속에서 아무 숫자나 대신해요. 한 장으로 내면 바로 앞 카드보다 ½ 높아요(A 위엔 A½). 🐯는 못 이기고, 산사태에는 못 넣어요. 가져간 팀은 −25점.
            </li>
            <li>
              <b>🐯 호랑이</b>: 가장 센 한 장(산사태만 이김). 호랑이로 트릭을 따면 그 트릭(+25 포함)을 <b>상대 두 명 중 한 명에게</b> 넘겨야 해요({GIFT_SECONDS}초, 안 고르면 손패가 많은 상대에게).
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>8. 손패를 다 내면 · 라운드 끝</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>손패를 다 낸 사람은 등수(🥇🥈🥉)가 정해지고 쉬어요. 그 사람이 마지막으로 낸 카드가 아무도 못 이기면 트릭은 그 사람 것, 선은 다음 사람에게.</li>
            <li>
              <b>🏔️ 쌍봉 등정</b>: 짝꿍 둘이 1·2등으로 나가면 라운드가 그 자리에서 끝나고 그 팀이 <b>+{DOUBLE_WIN_POINTS}</b>(카드 점수는 세지 않음).
            </li>
            <li>그 외엔 한 명만 남는 순간 라운드 끝(바닥의 트릭은 마지막으로 이긴 사람 것). 꼴찌는 딴 트릭을 <b>1등에게</b>, 남은 손패를 <b>상대 팀</b>에게 줘요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>9. 점수</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>팀마다 딴 트릭의 카드 점수를 더해요(합 100).</li>
            <li>
              장담: 🗣 장담(14장을 보고 내 <b>첫 카드를 내기 전</b>까지 언제든, 교환 중에도 가능) 성공 +{SMALL_CALL_POINTS} / 실패 −{SMALL_CALL_POINTS}. 📣 큰 장담 ±{GRAND_CALL_POINTS}. 성공 = 장담한 사람이 1등. 한 사람은 한 라운드에 하나만, 짝꿍 둘 다 장담할 수도 있어요(한 명은 반드시 실패).
            </li>
            <li>라운드 점수를 누적해, 라운드가 끝났을 때 목표 점수 이상이면서 앞선 팀이 승리. 동점이면 한 라운드 더.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>10. 요령</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>낮은 낱장은 짐이에요. 스트레이트·계단·풀하우스로 묶어서 털어 내세요.</li>
            <li>짝꿍이 이기고 있는 트릭은 굳이 덮지 마세요. 짝꿍이 장담했다면 상대를 막고 🪢 밧줄로 선을 넘겨 주세요.</li>
            <li>상대가 장담했다면 A·🐯·산사태로 선을 빼앗아 1등을 막으세요.</li>
            <li>🧭 소원은 내가 없는 높은 숫자(A·K)를 지목하면 상대의 힘 카드를 끌어낼 수 있어요.</li>
            <li>막히면 💡 추천 버튼이 AI가 생각한 수를 골라 줘요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>11. 온라인 공정성</h3>
          <p>서버 판정이 켜진 방에서는 다른 사람의 손패와 아직 안 받은 6장이 내 기기에 아예 오지 않아요. 연속 2번 시간 초과하거나 연결이 끊기면 투표로 AI 봇이 대신 플레이해요(큰 장담을 안 고른 건 시간 초과로 세지 않아요).</p>
        </section>
      </div>
    </Overlay>
  );
}
