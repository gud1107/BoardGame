"use client";

import Overlay from "@/components/Overlay";
import {
  BUY_LIMIT,
  CARD_KINDS,
  CARDS,
  cardEffect,
  ELEMENT_IDS,
  ELEMENTS,
  FIRST_TURN_MS,
  GOAL_STARS,
  HAND_SIZE,
  HEAD_START,
  MARKET_SLOTS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  ORDER_COUNT,
  ORDER_SLOTS,
  ROUND_CAP,
  START_DECK,
  TURN_MS,
  WILD,
} from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";
const TIP = "rounded-xl border border-amber-300/30 bg-amber-300/10 light:border-amber-300 light:bg-amber-50 px-3 py-2 text-xs";

const startCounts = START_DECK.reduce<Record<string, number>>((a, k) => ({ ...a, [k]: (a[k] ?? 0) + 1 }), {});

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="⚗️ 연금술 공방 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            모두 똑같은 허름한 재료 카드 {START_DECK.length}장으로 시작하는 견습 연금술사. 시장에서 더 좋은 재료를 사 모아 <span className={EM}>나만의 덱을 키우고</span>, 원소를 모아 물약 주문을 완성해 ⭐을 모으는 <b>덱빌딩</b> 게임이에요. {MIN_PLAYERS}~{MAX_PLAYERS}인, 약 15분.
          </p>
        </section>

        <section>
          <h3 className={H3}>0. 처음이라면 이것만 기억하세요</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              내 차례엔 손패 {HAND_SIZE}장을 <b>전부 한꺼번에</b> 써요. 💰 동전과 🔥💧🌿 원소가 자동으로 모여요.
            </li>
            <li>
              원소로 <b>🧪 주문 완성</b> → ⭐ 획득. 💰로 <b>🛒 카드 사기</b>(턴마다 {BUY_LIMIT}장까지) → 산 카드는 버림 더미로 갔다가 다음에 섞여 나와요.
            </li>
            <li>
              다 했으면 <b>턴 끝내기</b>. 막히면 <b>💡 추천</b>이 다음 할 일을 골라 줘요.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>1. 자원</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>💰 동전 — 카드를 사는 데만 써요.</li>
            <li>
              원소 3종:{" "}
              {ELEMENT_IDS.map((e) => (
                <span key={e} className="mr-2 whitespace-nowrap">
                  {ELEMENTS[e].shape} {ELEMENTS[e].emoji} {ELEMENTS[e].name}
                </span>
              ))}
              — 주문을 완성하는 데 써요. 색 말고 모양 기호(▲●■)로도 구분돼요.
            </li>
            <li>
              {WILD.shape} {WILD.emoji} {WILD.name} — 어떤 원소로든 쓸 수 있는 만능 원소.
            </li>
            <li>쓰고 남은 자원은 턴이 끝나면 사라져요(모아 둘 수 없어요).</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>2. 내 차례 진행</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              손패 {HAND_SIZE}장 공개. 🃏<b>+장</b> 카드가 있으면 덱에서 그만큼 더 뽑아 함께 써요(새로 뽑은 카드의 +장도 이어서 적용).
            </li>
            <li>
              <b>🎵 공명</b>: 이번 손패에 같은 원소 아이콘이 3개 이상이면 즉시 ⭐+1, 5개 이상이면 ⭐+2 (원소마다 따로, ✨은 안 세요).
            </li>
            <li>순서 자유로 원하는 만큼:</li>
          </ol>
          <ul className="mt-1 list-disc space-y-1 pl-10">
            <li>
              <b>🧪 주문 완성</b>: 공개된 주문 {ORDER_SLOTS}장 중 하나의 원소를 내고 ⭐을 받아요. 원소만 있으면 한 턴에 여러 장도 OK. 빈자리는 주문 더미에서 채워요(전체 {ORDER_COUNT}장).
            </li>
            <li>
              <b>🛒 카드 사기</b>(턴마다 최대 {BUY_LIMIT}장): 시장 {MARKET_SLOTS}칸 또는 언제나 살 수 있는 🪙 은화·🧈 금괴. 산 카드는 버림 더미로 가요. 시장 빈칸은 바로 채워져요.
            </li>
            <li>
              <b>🔥 녹이기</b>: 녹이기 능력이 있는 카드를 썼다면 그 수만큼, 이번 손패의 카드를 골라 <b>영영 없앨</b> 수 있어요. 약한 카드를 빼면 좋은 카드가 더 자주 나와요(이번 턴에 낸 자원은 그대로 써요).
            </li>
          </ul>
          <ol className="mt-1 list-decimal space-y-1 pl-5" start={4}>
            <li>
              <b>턴 끝내기</b>: 쓴 카드와 산 카드를 모두 버림 더미로 → 덱에서 새 손패 {HAND_SIZE}장(덱이 모자라면 버림 더미를 섞어 새 덱으로). 다음 손패는 남의 차례 동안 미리 볼 수 있어요.
            </li>
            <li>
              시간: 한 턴 {TURN_MS / 1000}초(첫 라운드 {FIRST_TURN_MS / 1000}초). 시간이 지나면 💡 추천대로 자동 진행 후 턴이 넘어가요.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>3. 카드</h3>
          <p className="mb-1.5 text-xs text-white/60 light:text-slate-500">
            시작 덱:{" "}
            {Object.entries(startCounts)
              .map(([k, n]) => `${CARDS[k as keyof typeof CARDS].emoji} ${CARDS[k as keyof typeof CARDS].name}×${n}`)
              .join(" · ")}
          </p>
          <ul className="grid grid-cols-1 gap-1 text-xs sm:grid-cols-2">
            {CARD_KINDS.filter((k) => CARDS[k].source !== "start").map((k) => (
              <li key={k} className="rounded-lg bg-white/5 light:bg-slate-100 px-2 py-1">
                {CARDS[k].emoji} <b>{CARDS[k].name}</b> <span className="text-white/50 light:text-slate-500">💰{CARDS[k].cost}</span> — {cardEffect(CARDS[k])}
                {CARDS[k].source === "stock" ? " · 무제한" : ` · ${CARDS[k].count}장`}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3 className={H3}>4. 주문서</h3>
          <p>원소 2~6개짜리 물약 주문 {ORDER_COUNT}장. 섞인 원소·큰 주문일수록 ⭐이 커요: 같은 원소 2개 ⭐2 · 3개 ⭐4 · 4개 ⭐6 · 🔥💧🌿 하나씩 ⭐4 · 🔥2💧2🌿1 ⭐7 · 🔥2💧2🌿2 ⭐10.</p>
        </section>

        <section>
          <h3 className={H3}>5. 게임 끝</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              누군가 <b>⭐{GOAL_STARS}</b> 이상이 되면 그 라운드를 끝까지 돌고 끝나요 — 모두 같은 횟수만큼 차례를 가져요. (주문서가 바닥나거나 {ROUND_CAP}라운드가 끝나도 종료)
            </li>
            <li>⭐이 가장 많은 사람 우승. 동점이면 주문을 더 많이 완성한 사람이 앞서고, 그래도 같으면 공동 순위.</li>
            <li>
              첫 차례는 무작위. 늦게 시작하는 사람은 먼저 시장·주문을 고를 기회가 적어서 ⭐을 조금 들고 시작해요: 2인 {HEAD_START[2].join("/")} · 3인 {HEAD_START[3].join("/")} · 4인 {HEAD_START[4].join("/")}.
            </li>
          </ul>
        </section>

        <div className={TIP}>
          💡 <b>초보 팁</b> — 초반엔 원소 카드(💰2)와 은화로 덱을 키우고, 한 원소를 밀어 🎵 공명을 노려 보세요 · 🫙 금 간 플라스크와 👛 동전 주머니는 녹여 없애면 덱이 강해져요 · 🃏+장 카드는 덱이 클수록 좋아요 · 후반엔 💰보다 원소가 ⭐이 돼요.
        </div>
      </div>
    </Overlay>
  );
}
