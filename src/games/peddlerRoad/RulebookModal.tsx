"use client";

import Overlay from "@/components/Overlay";
import {
  BASE_PRICE,
  CARDS,
  DEED_FAME,
  FAIR_BONUS,
  FIRST_TURN_MS,
  GOODS_COST,
  GOODS_SUPPLY,
  HAND_SIZE,
  MARKET_SLOTS,
  MAX_BUYS,
  MAX_PLAYERS,
  MAX_ROUNDS,
  MIN_PLAYERS,
  ORDER_FAME,
  STARTING_DECK,
  TARGET,
  TOOL_KINDS,
  TOWNS,
  TURN_MS,
} from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";
const TIP = "rounded-xl border border-amber-300/30 bg-amber-300/10 light:border-amber-300 light:bg-amber-50 px-3 py-2 text-xs";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  const coins = STARTING_DECK.filter((k) => k === "coin").length;
  const sandals = STARTING_DECK.filter((k) => k === "sandal").length;
  return (
    <Overlay title="🎒 보부상 장돌림 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            닷새마다 열리는 장터 여섯 곳을 돌며 장사하는 보부상들의 <b>덱빌딩</b> 게임이에요. 특산물을 <span className={EM}>산지에서 싸게 사서 먼 장터에 비싸게</span> 팔아 ⭐ 명성을 쌓고, 나귀 · 주막 · 은전 같은 도구로 덱을 키워요. {MIN_PLAYERS}~{MAX_PLAYERS}인, 약 15분.
          </p>
        </section>

        <section>
          <h3 className={H3}>0. 처음이라면 이것만 기억하세요</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              내 차례엔 손패 {HAND_SIZE}장을 <b>한꺼번에</b> 써요: 🩴 발만큼 걷고 → 도착한 장터에서 팔고 → 🪙 냥으로 최대 {MAX_BUYS}장 사기.
            </li>
            <li>
              특산물은 <b>산지에서 멀수록 비싸요</b>. 판 물건은 덱에서 영영 빠져요.
            </li>
            <li>
              누군가 목표 ⭐에 닿으면 그 라운드까지만 하고 끝. 막히면 <b>💡 추천</b>.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>1. 장터 고리</h3>
          <p>여섯 장터가 고리로 이어져 있어요. 양쪽 어느 방향으로든 걸을 수 있고, 가장 먼 장터는 3칸 떨어져 있어요.</p>
          <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs sm:grid-cols-3">
            {TOWNS.map((t) => (
              <span key={t.name} className="rounded-lg bg-white/5 light:bg-slate-100 px-2 py-1">
                {t.icon} <b>{t.name}</b> — 특산 {CARDS[t.good].icon} {CARDS[t.good].name}
              </span>
            ))}
          </div>
        </section>

        <section>
          <h3 className={H3}>2. 준비</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              각자 🪙 엽전 {coins}장 + 🩴 짚신 {sandals}장으로 덱을 섞고 {HAND_SIZE}장을 뽑아요. 보부상 말은 고리에 고르게 흩어져 시작해요.
            </li>
            <li>
              시장에 도구 카드 {MARKET_SLOTS}장을 펼쳐요. 특산물은 종류마다 {GOODS_SUPPLY}장씩.
            </li>
            <li>
              뒷 순번일수록 시작 명성을 조금 받아요: 2인 {ORDER_FAME[2].join(" · ")} · 3인 {ORDER_FAME[3].join(" · ")} · 4인 {ORDER_FAME[4].join(" · ")}⭐ (첫 차례부터 순서대로).
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>3. 내 차례</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              <b>차례 시작</b>: 🏮 주막 · 🧭 길잡이가 손에 있으면 카드를 더 뽑아요(새로 뽑힌 주막도 또 뽑아요).
            </li>
            <li>
              <b>걷기</b>: 손패의 🩴 발 합계까지 고리를 따라 옮겨요(머물러도 돼요).
            </li>
            <li>
              <b>팔기</b>: 도착한 장터에서 손에 든 특산물을 원하는 만큼 팔아 ⭐을 얻어요. 판 카드는 덱에서 영영 빠져요.
            </li>
            <li>
              <b>사기</b>: 손패의 🪙 냥 합계로 최대 {MAX_BUYS}장 — 시장의 도구 카드, 또는 <b>지금 있는 장터의 특산물</b>({GOODS_COST}냥). 산 카드는 버린 더미로 가요.
            </li>
            <li>
              <b>정리</b>: 📒 장부가 있으면 손패 1장을 덱에서 영영 빼요(그 카드는 이번 차례에 못 써요).
            </li>
            <li>남은 손패를 버리고 {HAND_SIZE}장을 새로 뽑아요 — 다음 손패는 남들 차례 동안 미리 볼 수 있어요. 덱이 떨어지면 버린 더미를 섞어요.</li>
          </ol>
          <p className="mt-2 text-xs text-white/55 light:text-slate-500">
            제한 시간 첫 라운드 {FIRST_TURN_MS / 1000}초 · 이후 {TURN_MS / 1000}초. 시간이 지나면 💡 추천대로 자동으로 장사해요.
          </p>
        </section>

        <section>
          <h3 className={H3}>4. 시세</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              산지에서 1칸 {BASE_PRICE[1]}⭐ · 2칸 {BASE_PRICE[2]}⭐ · 3칸 {BASE_PRICE[3]}⭐. 산지에서는 못 팔아요.
            </li>
            <li>한 장터에서 같은 특산물이 팔릴 때마다 그 값이 1씩 내려가요(최소 1). 라운드가 바뀔 때마다 1씩 회복돼요.</li>
            <li>
              라운드마다 장터 하나가 🎉 <b>장날</b> — 거기서 팔면 1건마다 +{FAIR_BONUS}⭐. 🗣️ 흥정꾼은 판매마다 +1⭐.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. 도구 카드</h3>
          <div className="grid grid-cols-1 gap-1 text-xs sm:grid-cols-2">
            {TOOL_KINDS.map((k) => (
              <span key={k} className="rounded-lg bg-white/5 light:bg-slate-100 px-2 py-1">
                {CARDS[k].icon} <b>{CARDS[k].name}</b> 🪙{CARDS[k].cost} — {CARDS[k].text} ({CARDS[k].count}장)
              </span>
            ))}
          </div>
        </section>

        <section>
          <h3 className={H3}>6. 게임 끝</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              명성(판매 ⭐ + 📜 증서 1장당 {DEED_FAME}⭐)이 2인 {TARGET[2]} · 3인 {TARGET[3]} · 4인 {TARGET[4]}에 닿으면 🔔 그 라운드가 마지막. 모두 같은 횟수만큼 차례를 가져요.
            </li>
            <li>아무도 못 닿으면 {MAX_ROUNDS}라운드에서 끝나요.</li>
            <li>명성이 가장 높은 사람이 우승. 동점이면 판매 건수가 많은 사람.</li>
          </ul>
        </section>

        <div className={TIP}>
          💡 요령: 특산물만 사면 손패가 물건으로 막혀 못 걷고, 도구만 사면 팔 물건이 없어요. 🫏 나귀로 멀리 가는 길을 열고, 손에 든 물건이 비싸게 팔릴 장터로 가세요. 남들이 방금 판 장터는 값이 떨어져 있어요!
        </div>
      </div>
    </Overlay>
  );
}
