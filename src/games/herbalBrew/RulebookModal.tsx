"use client";

import Overlay from "@/components/Overlay";
import { CHOOSE_SECONDS, DEFAULT_OPTIONS, HERBS, MARKET, MAX_BUYS, MAX_PLAYERS, MIN_PLAYERS, RECIPE_IDS, RECIPES, SHOP_SECONDS, STARTER_BAG, TOX_LIMIT, TUNING } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";

const starter = (() => {
  const rows = new Map<string, number>();
  for (const h of STARTER_BAG) {
    const key = h.k === "poison" ? `${HERBS.poison.emoji} ${HERBS.poison.name}${h.v}` : `${HERBS[h.k].emoji} ${HERBS[h.k].name}`;
    rows.set(key, (rows.get(key) ?? 0) + 1);
  }
  return [...rows.entries()].map(([k, n]) => `${k}×${n}`).join(" · ");
})();

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🫖 탕약 달이기 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            한의원 견습생이 되어 매일 약재 주머니에서 하나씩 꺼내 약탕기에 넣는 {MIN_PLAYERS}~{MAX_PLAYERS}인 눈치 게임. 넣을수록 <span className={EM}>💪 약효</span>가 쌓이지만, <span className={EM}>☠️ 독기가 {TOX_LIMIT}을 넘으면 넘쳐요</span>. 번 엽전으로 장터에서 좋은 약재를 사 주머니를 키우고, {DEFAULT_OPTIONS.days}일(짧게 4일) 뒤 ⭐ 명성이 가장 높은 사람이 명의! 모두 동시에 진행해서 기다림이 거의 없어요.
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 처음 주머니 ({STARTER_BAG.length}개)</h3>
          <p>{starter}</p>
          <p className="mt-1 text-white/60 light:text-slate-500">누구의 주머니에 무엇이 들어 있는지는 모두 볼 수 있어요. 꺼내는 순서만 비밀이에요.</p>
        </section>

        <section>
          <h3 className={H3}>2. 하루 — 달이기</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>모두 주머니를 섞고 동시에 시작해요.</li>
            <li>
              <b>자동 구간</b>: 주머니에 남은 어떤 약재를 뽑아도 넘치지 않는 동안은 저절로 하나씩 넣어요.
            </li>
            <li>
              <b>눈치 구간</b>: 다음 약재가 넘치게 할 수 있으면, 아직 달이는 사람 모두가 몰래 <b>🥄 한 줌 더</b> 또는 <b>🔥 불 끄기</b>를 골라요 (기본 {DEFAULT_OPTIONS.chooseSeconds}초, 방에서 {CHOOSE_SECONDS.join("/")}초). 모두 고르면 동시에 넣어요. 시간이 다 되면 불 끄기.
            </li>
            <li>
              독기 = ☠️ 독초 숫자 + 🌶️ 부자 {TUNING.aconiteTox} − 🌿 감초 1. <b>{TOX_LIMIT}을 넘는 순간 넘침</b> — 그날 달이기는 끝나요.
            </li>
            <li>주머니가 비면 저절로 불이 꺼져요. 모두 끝나면 하루 정산.</li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>3. 약재</h3>
          <ul className="list-disc space-y-1 pl-5">
            {(Object.keys(HERBS) as (keyof typeof HERBS)[]).map((k) => (
              <li key={k}>
                {HERBS[k].emoji} <b>{HERBS[k].name}</b> ({HERBS[k].shape}) — {HERBS[k].text}
                {HERBS[k].cost > 0 ? ` · 🪙${HERBS[k].cost}` : " · 장터에 없음"}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3 className={H3}>4. 하루 정산</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              💪 약효 {TUNING.famePer}마다 ⭐ 명성 1, 약효 {TUNING.coinPer}마다 🪙 엽전 1 (🌰 대추 +1, 🍯 꿀 +{TUNING.honeyCoins}).
            </li>
            <li>
              💥 <b>넘친 탕약</b>: ⭐은 약효의 절반으로 계산하고 처방전·최고 탕약 보너스는 없어요. 🪙 엽전은 그대로 받아요.
            </li>
            <li>📜 오늘의 처방전을 맞추면 ⭐ 보너스 (안 넘친 탕약만).</li>
            <li>🏅 넘치지 않은 탕약 중 약효가 가장 높으면 ⭐+{TUNING.bestBonus} (동점이면 모두).</li>
            <li>
              🍵 밑국물: 하루를 시작할 때 1등보다 ⭐이 {TUNING.brothPer}점 뒤질 때마다 약효 +1로 시작해요 (최대 {TUNING.brothMax}).
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. 장터 (마지막 날 빼고 매일)</h3>
          <p>
            서로 다른 약재를 {MAX_BUYS}개까지 사서 주머니에 넣어요 ({SHOP_SECONDS}초, 모두 동시에 · 무엇을 샀는지는 장이 닫힐 때 공개). 파는 약재: {MARKET.map((k) => `${HERBS[k].emoji}${HERBS[k].name} ${HERBS[k].cost}`).join(" · ")}. 남은 엽전은 다음 날로 넘어가고, 게임이 끝나면 🪙 {TUNING.coinsPerFame}개마다 ⭐ 1이 돼요.
          </p>
        </section>

        <section>
          <h3 className={H3}>6. 처방전 (하루에 한 장, 다음 장도 미리 보여요)</h3>
          <ul className="list-disc space-y-1 pl-5">
            {RECIPE_IDS.map((r) => (
              <li key={r}>
                {RECIPES[r].emoji} <b>{RECIPES[r].name}</b>: {RECIPES[r].text} → ⭐+{RECIPES[r].bonus}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-white/60 light:text-slate-500">첫날 처방전은 처음 주머니로도 맞출 수 있는 것 중에서 나와요.</p>
        </section>

        <section>
          <h3 className={H3}>7. 승리</h3>
          <p>⭐ 명성이 가장 높은 사람이 우승. 동점이면 마지막 날 약효가 높은 사람, 그래도 같으면 공동 우승.</p>
        </section>

        <section>
          <h3 className={H3}>8. 온라인 공정성</h3>
          <p>서버 판정이 켜진 방에서는 주머니 순서와 남의 선택·장보기가 내 기기에 아예 오지 않아요. 연속 2번 시간 초과하거나 연결이 끊기면 투표로 AI 봇이 대신 플레이해요.</p>
        </section>
      </div>
    </Overlay>
  );
}
