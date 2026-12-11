"use client";

import Overlay from "@/components/Overlay";
import { BID_MS, exactBonus, FIRST_BID_MS, MAX_PLAYERS, MIN_PLAYERS, PLAY_MS, RANKS, ROUND_HANDS, ROUNDS, SUIT_IDS, SUITS, TOPPING_IDS, TOPPINGS, TUNING } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";
const TIP = "rounded-xl border border-amber-300/30 bg-amber-300/10 light:border-amber-300 light:bg-amber-50 px-3 py-2 text-xs";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🌙 야식 트릭 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            새벽 1시, 배달 앱을 켠 친구들. 오늘 밤 <span className={EM}>야식을 몇 판이나 차지할지</span> 미리 말해 두고, 딱 그만큼만 가져가면 보너스! 🍗치킨·🍕피자·🍜라면·🥟만두 카드로 하는 <b>트릭테이킹</b> 게임이에요. {MIN_PLAYERS}~{MAX_PLAYERS}인, {ROUNDS}라운드, 약 15분.
          </p>
        </section>

        <section>
          <h3 className={H3}>0. 처음이라면 이것만 기억하세요</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              <b>숫자 버튼으로 예측 → 🎯 확정</b>. 이번 판에 트릭을 몇 개 가져갈지 정하는 거예요. 모르겠으면 <b>💡 추천</b>.
            </li>
            <li>
              카드를 낼 땐 <b>먼저 나온 무늬를 따라 내야</b> 해요(없을 때만 아무거나). 낼 수 없는 카드는 흐리게 보여요.
            </li>
            <li>
              예측을 다 채웠다면 그다음부턴 <b>트릭을 피하는</b> 게 이득이에요. 더 가져가면 보너스가 날아가요.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>1. 카드</h3>
          <p>
            무늬 4종 × 숫자 1~{RANKS} = {SUIT_IDS.length * RANKS}장.{" "}
            {SUIT_IDS.map((s) => (
              <span key={s} className="mr-2 whitespace-nowrap">
                {SUITS[s].shape} {SUITS[s].emoji} {SUITS[s].name}
              </span>
            ))}
            — 색 말고도 모양 기호(♥◆♣♠)로 구분할 수 있어요.
          </p>
        </section>

        <section>
          <h3 className={H3}>2. 한 라운드 진행</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              카드를 섞어 모두에게 나눠 줘요. 라운드마다 손패가 늘어요: {ROUND_HANDS.join(" → ")}장.
            </li>
            <li>
              🌙 <b>토핑 카드</b>를 1장 뒤집어 이번 판 규칙을 정해요(아래 3번).
            </li>
            <li>
              <b>예측(동시·비밀)</b>: 모두 이번 판 트릭을 몇 개 가져갈지 0~손패 수 중에서 골라요. 전원이 정하면 한꺼번에 공개돼요. 합계가 트릭 수와 같을 필요는 없어요.
            </li>
            <li>
              <b>트릭</b>: 선(🎬)이 아무 카드나 1장 내면, 시계 방향으로 1장씩 내요. 먼저 나온 무늬가 손에 있으면 반드시 그 무늬를 내야 해요. 모두 내면 가장 센 카드를 낸 사람이 트릭을 가져가고 다음 트릭의 선이 돼요.
            </li>
            <li>
              <b>센 카드</b>: ⭐ 으뜸패가 나왔으면 가장 높은 으뜸패. 아니면 먼저 나온 무늬 중 가장 높은 숫자. 다른 무늬(으뜸패 아님)는 숫자가 커도 못 이겨요.
            </li>
            <li>
              손패를 다 내면 채점. 첫 라운드 선은 무작위이고, 라운드마다 다음 사람에게 넘어가요.
            </li>
            <li>
              시간: 예측 {BID_MS / 1000}초(첫 라운드 {FIRST_BID_MS / 1000}초) · 카드 1장 {PLAY_MS / 1000}초. 시간이 지나면 고른 것이, 안 골랐으면 추천이 자동으로 들어가요.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>3. 🌙 토핑 카드 {TOPPING_IDS.length}장 (게임마다 {ROUNDS}장이 나와요)</h3>
          <ul className="grid grid-cols-1 gap-1 text-xs sm:grid-cols-2">
            {TOPPING_IDS.map((t) => (
              <li key={t} className="rounded-lg bg-white/5 light:bg-slate-100 px-2 py-1">
                {TOPPINGS[t].emoji} <b>{TOPPINGS[t].name}</b> — {TOPPINGS[t].rule}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3 className={H3}>4. 점수</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>가져간 트릭 1개마다 <b>+{TUNING.trickPoint}점</b> (예측과 상관없이).</li>
            <li>
              예측을 <b>정확히</b> 맞히면 보너스 <b>+{TUNING.exactBase} + {TUNING.exactPerBid}×예측</b>: 0개 예측 +{exactBonus(0)}, 1개 +{exactBonus(1)}, 3개 +{exactBonus(3)}… 🍱 곱빼기 라운드는 보너스 두 배.
            </li>
            <li>틀리면 보너스 없이 트릭 점수만. 감점은 없어요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. 게임 끝</h3>
          <p>{ROUNDS}라운드 합계가 가장 높은 사람 우승. 동점이면 예측을 정확히 맞힌 라운드가 많은 사람이 앞서고, 그래도 같으면 공동 순위예요.</p>
        </section>

        <div className={TIP}>
          💡 <b>초보 팁</b> — 높은 숫자와 ⭐ 으뜸패가 많으면 크게 예측 · 🌙 새벽 반전 판엔 낮은 숫자가 세요 · 한 무늬가 아예 없으면 그 무늬가 나올 때 으뜸패로 끊을 수 있어요 · 예측을 채웠으면 센 카드부터 버리세요.
        </div>
      </div>
    </Overlay>
  );
}
