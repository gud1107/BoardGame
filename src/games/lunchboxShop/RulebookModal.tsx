"use client";

import Overlay from "@/components/Overlay";
import { DECK, DISHES, FIRST_PICK_MS, FOOD_IDS, handSizeFor, ORDER_IDS, orderText, PICK_MS, ROUNDS, TUNING } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-orange-300 light:text-orange-700";
const TABLE = "w-full border-collapse text-xs [&_td]:border [&_td]:border-white/10 light:[&_td]:border-slate-200 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-white/10 light:[&_th]:border-slate-200 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left";
const TIP = "rounded-xl border border-orange-300/30 bg-orange-300/10 light:border-orange-300 light:bg-orange-50 px-3 py-2 text-xs";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🍱 도시락 가게 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            나는 동네 <span className={EM}>도시락 가게 사장님</span>! 손님 줄이 길어서 반찬을 고를 시간이 없어요. 반찬 카드 손패에서 <b>1장만 골라 내 도시락에 담고</b>, 남은 카드는 옆 가게로 넘겨요. 넘겨받은 손패에서 또 1장… 손패가 바닥나면 도시락을 채점해요. 아침·점심·저녁 {ROUNDS}라운드 합계가 가장 높은 사장님이 우승! 2~7인, 약 10분. 모두 <b>동시에</b> 고르니 기다리는 시간이 거의 없어요.
          </p>
        </section>

        <section>
          <h3 className={H3}>0. 처음이라면 이것만 기억하세요</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              <b>카드를 누르고 → 🍱 담기</b>. 끝! 카드 위 <b>+숫자</b>는 지금 담으면 바로 늘어나는 점수예요.
            </li>
            <li>
              내가 넘긴 카드는 옆 사람이 가져갈 수 있어요. <b>상대에게 꼭 필요한 카드를 먼저 빼 오는 것</b>도 전략.
            </li>
            <li>
              헷갈리면 <b>💡 추천</b> — 봇이 고르는 카드를 보여줘요.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>1. 라운드 진행 (모두 동시에)</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              카드를 잘 섞어 모두에게 손패를 나눠 줘요: 2인 {handSizeFor(2)}장 · 3인 {handSizeFor(3)}장 · 4인 {handSizeFor(4)}장 · 5~7인 {handSizeFor(5)}장.
            </li>
            <li>모두 손패에서 1장을 골라 담아요. 전원이 고르면 동시에 공개되고 내 도시락에 들어가요.</li>
            <li>
              남은 손패를 넘겨요 — <b>1·3라운드는 다음 사람(➡️)</b>, <b>2라운드는 이전 사람(⬅️)</b>에게. 방향이 바뀌니 같은 사람에게 계속 좋은 카드를 넘겨주지 않아요.
            </li>
            <li>손패가 1장 남으면 그 카드는 자동으로 담겨요. 손패가 바닥나면 채점 → 도시락을 비우고 다음 라운드.</li>
            <li>
              한 번 고르는 시간은 {PICK_MS / 1000}초(첫 두 번은 {FIRST_PICK_MS / 1000}초). 시간이 지나면 고른 카드가, 안 골랐으면 추천 카드가 자동으로 담겨요.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>2. 반찬 점수 (라운드 끝에 채점)</h3>
          <table className={TABLE}>
            <thead>
              <tr>
                <th>반찬</th>
                <th>색</th>
                <th>점수</th>
              </tr>
            </thead>
            <tbody>
              {FOOD_IDS.map((f) => (
                <tr key={f}>
                  <td>
                    {DISHES[f].emoji} {DISHES[f].name} ×{DECK[f]}
                  </td>
                  <td>{DISHES[f].colorName}</td>
                  <td>{DISHES[f].rule}</td>
                </tr>
              ))}
              <tr>
                <td>
                  {DISHES.order.emoji} {DISHES.order.name} ×{DECK.order}
                </td>
                <td>—</td>
                <td>{DISHES.order.rule}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section>
          <h3 className={H3}>3. 보너스</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              🌈 <b>오방색 세트</b>: 빨강🌶️·노랑🍳·초록🥬·검정🍖·흰색🍙 반찬을 하나씩 모을 때마다 <b>+{TUNING.setBonus}점</b>. 두 벌을 모으면 +{TUNING.setBonus * 2}점.
            </li>
            <li>
              🤝 <b>고기+채소 짝</b>: 🍖 불고기 1장 + 🥬 나물 1장마다 <b>+{TUNING.pairBonus}점</b>. 남는 쪽은 짝 없이 기본 점수만.
            </li>
            <li>
              🌶️ <b>잘 익은 김치</b>: 김치 {TUNING.kimchiRipeAt}장부터는 장당 {TUNING.kimchiRipe}점 — 2장에서 멈추면 2점뿐이에요.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>4. 📝 주문서 {ORDER_IDS.length}종</h3>
          <ul className="grid grid-cols-2 gap-1 text-xs sm:grid-cols-3">
            {ORDER_IDS.map((o) => (
              <li key={o} className="rounded-lg bg-white/5 light:bg-slate-100 px-2 py-1">
                📝 {orderText(o)}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-white/60 light:text-slate-500">
            라운드 끝에 적힌 반찬을 모두 갖고 있으면 +{TUNING.orderDone}, 아니면 {TUNING.orderFail}. 같은 반찬을 여러 주문서와 세트에 함께 세도 돼요.
          </p>
        </section>

        <section>
          <h3 className={H3}>5. 게임 끝</h3>
          <p>
            {ROUNDS}라운드 점수 합계가 가장 높은 사장님 우승. 동점이면 🌈 오방색 세트를 더 많이 만든 사람이 앞서고, 그래도 같으면 공동 순위예요.
          </p>
        </section>

        <div className={TIP}>
          💡 <b>초보 팁</b> — 김치는 3장을 모을 자신이 있을 때만 · 주먹밥은 남들이 얼마나 모았는지 보고(다른 도시락은 모두 공개) · 손패가 몇 장 안 남았을 땐 주문서를 피하세요.
        </div>
      </div>
    </Overlay>
  );
}
