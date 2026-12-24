"use client";

import Overlay from "@/components/Overlay";
import { CARD_TYPE_IDS, CARD_TYPES, COMMISSION_PRIZE, COMMISSIONS, COMMISSION_IDS, DECK, FAM_INFO, TRIGGER_INFO, WISH_IDS, WISHES, ZONE_INFO, ZONES } from "./cards";
import { COMPOST_DRAW, COMPOST_MAX, DEFAULT_OPTIONS, HAND_LIMIT, MAX_PLAYERS, MIN_PLAYERS, NIGHT_DRAW, PATH_SIZE, SEED_CAP, START_HAND, START_SEEDS, STROLL_TAKE, TURN_SECONDS, WISH_SECONDS } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-yellow-300 light:text-amber-700";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🪲 반딧불 정원 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            밤의 정원을 가꾸는 {MIN_PLAYERS}~{MAX_PLAYERS}인 엔진 빌딩 카드 게임. <span className={EM}>카드 한 장을 세 가지로</span> 써요 — 🌱 정원에 <b>심거나</b>, 🌰 비용으로 <b>씨앗처럼 내거나</b>, 🍂 심은 카드 아래 <b>거름으로 끼우거나</b>. 정원의 카드는 밤마다 일해서 🌟 반딧불·씨앗·카드를 벌어 와요. {DEFAULT_OPTIONS.rounds}번째 밤(짧게 7번째)이 지나면 🌟가 가장 많은 정원이 우승!
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 구성</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              정원 카드 {DECK.length}장 ({CARD_TYPE_IDS.length}종). 카드마다 🌰 비용 · 🌟 점수 · 구역 · 종류 · 능력 · 씨앗 값(보통 1, 🌰×2 표시는 2)이 있어요.
            </li>
            <li>
              구역 3곳: {ZONES.map((z) => `${ZONE_INFO[z].emoji}${ZONE_INFO[z].name}(${ZONE_INFO[z].shape})`).join(" · ")} — 카드는 자기 구역 줄 맨 끝에 심어요. 모양 기호로도 구분돼요.
            </li>
            <li>종류 4가지: {Object.values(FAM_INFO).map((f) => `${f.emoji}${f.name}`).join(" · ")}</li>
            <li>
              🌰 씨앗 토큰(최대 {SEED_CAP}개), ✨ 🌟 반딧불 토큰, 💫 소원 카드 {WISH_IDS.length}장, 📜 의뢰 카드 {COMMISSION_IDS.length}장, 🔦 산책길(앞면 카드 {PATH_SIZE}장).
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>2. 준비</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>카드를 섞어 더미를 만들고, 산책길에 {PATH_SIZE}장을 앞면으로 펼쳐요.</li>
            <li>
              각자 카드 {START_HAND}장, 🌰 씨앗 {START_SEEDS[0]}개를 받아요. 첫 정원사는 무작위예요.
            </li>
            <li>📜 의뢰 2장을 공개해요 (모두의 목표).</li>
            <li>
              💫 소원 카드 2장을 받아 <b>1장을 몰래</b> 골라요 ({WISH_SECONDS}초, 시간이 지나면 첫 번째). 소원은 끝날 때 공개돼요.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>3. 내 차례 — 셋 중 하나</h3>
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              <b>🌱 심기</b>: 손의 카드 1장을 그 구역 줄 끝에 심어요. 비용은 손의 <b>다른 카드를 씨앗 값만큼 버려서</b>, 그리고/또는 🌰 토큰으로 내요. 거스름은 없고, 필요 없는 카드까지 낼 수는 없어요 (토큰은 모자란 만큼만). 그다음 그 카드의 🌱 능력이 한 번 일해요.
            </li>
            <li>
              <b>🔦 산책</b>: 산책길 카드와/또는 더미 맨 위에서 모두 {STROLL_TAKE}장을 가져와요 (더미는 여러 번 골라도 돼요). 빈 칸은 더미에서 채워요. 그다음 내 정원의 🔦 카드가 모두 일해요.
            </li>
            <li>
              <b>🍂 거름 주기</b>: 손의 카드 1~{COMPOST_MAX}장을 내 정원 카드 아래에 뒷면으로 끼워요 (여러 카드에 나눠도, 한 카드에 몰아도 돼요). 거름 1장 = 끝에 🌟1. 거름을 받은 카드의 🍂 능력은 <b>이번 행동에 한 번만</b> 일해요. 끝나면 카드 {COMPOST_DRAW}장을 뽑아요.
            </li>
          </ul>
          <p className="mt-1.5 text-white/60 light:text-slate-500">
            제한 시간 {TURN_SECONDS.join("/")}초(기본 {DEFAULT_OPTIONS.turnSeconds}초). 시간이 지나면 더미에서 {STROLL_TAKE}장 산책으로 자동 처리돼요.
          </p>
        </section>

        <section>
          <h3 className={H3}>4. 🌙 밤</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>모두 한 번씩 차례를 마치면 밤이 와요.</li>
            <li>
              {NIGHT_DRAW > 0 ? `모두 카드 ${NIGHT_DRAW}장을 뽑고, ` : "밤에 기본으로 받는 카드는 없어요. "}정원의 🌙 카드가 {ZONES.map((z) => ZONE_INFO[z].name).join(" → ")} 줄 순서로, 왼쪽부터 일해요.
            </li>
            <li>👀 카드의 &ldquo;한 밤에 최대 N번&rdquo; 횟수가 다시 채워져요.</li>
            <li>산책길 맨 왼쪽 카드가 시들어 버려지고, 나머지가 왼쪽으로 밀린 뒤 새 카드가 들어와요.</li>
            <li>다음 밤의 첫 정원사는 왼쪽(다음 자리) 사람이에요.</li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>5. 능력 아이콘</h3>
          <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {(["plant", "night", "stroll", "tuck", "watch", "end"] as const).map((t) => (
              <li key={t}>
                <b>
                  {TRIGGER_INFO[t].icon} {TRIGGER_INFO[t].name}
                </b>
                {t === "plant" && " — 심은 순간 한 번"}
                {t === "night" && " — 밤마다"}
                {t === "stroll" && " — 내가 산책할 때마다"}
                {t === "tuck" && " — 이 카드가 거름을 받을 때 (행동마다 한 번)"}
                {t === "watch" && " — 다른 사람이 그 행동을 할 때 (남의 차례에도!)"}
                {t === "end" && " — 게임이 끝날 때 점수"}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3 className={H3}>6. 카드 목록</h3>
          {ZONES.map((z) => (
            <div key={z} className="mb-2">
              <p className="mb-1 font-bold" style={{ color: ZONE_INFO[z].color }}>
                {ZONE_INFO[z].emoji} {ZONE_INFO[z].name} ({ZONE_INFO[z].shape})
              </p>
              <ul className="space-y-0.5 pl-1 text-[13px]">
                {CARD_TYPE_IDS.filter((id) => CARD_TYPES[id].zone === z).map((id) => {
                  const c = CARD_TYPES[id];
                  return (
                    <li key={id}>
                      {c.emoji} <b>{c.name}</b> {FAM_INFO[c.fam].emoji} · 🌰{c.cost} · 🌟{c.vp}
                      {c.seed === 2 ? " · 씨앗 값 2" : ""} · ×{c.copies} — {c.text}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>

        <section>
          <h3 className={H3}>7. 끝 & 점수</h3>
          <p>마지막 밤이 끝나면 각자 더해요:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>🃏 정원 카드에 적힌 🌟</li>
            <li>✨ 게임 중 모은 🌟 토큰</li>
            <li>🍂 거름 1장마다 🌟1</li>
            <li>🏁 끝날 때 능력 (🌲소나무 · 🐢남생이)</li>
            <li>💫 소원 (아래 표) — 높은 단계 하나만</li>
            <li>
              📜 의뢰 2장 — 각 의뢰 1등 🌟{COMMISSION_PRIZE.first} · 2등 🌟{COMMISSION_PRIZE.second} (2인: 🌟{COMMISSION_PRIZE.duoFirst} / 🌟{COMMISSION_PRIZE.duoSecond}). 1장 이상 있어야 하고, 동점이면 해당 순위 상을 합쳐 나눠요(내림).
            </li>
          </ul>
          <p className="mt-1 text-white/60 light:text-slate-500">동점이면 정원 카드가 많은 사람, 그래도 같으면 남은 🌰 + 손 카드가 많은 사람. 그래도 같으면 공동 순위. 남은 씨앗·손 카드는 점수가 아니에요.</p>
        </section>

        <section>
          <h3 className={H3}>8. 💫 소원</h3>
          <ul className="space-y-0.5 text-[13px]">
            {WISH_IDS.map((w) => (
              <li key={w}>
                {WISHES[w].emoji} <b>{WISHES[w].name}</b> — {WISHES[w].text} {WISHES[w].tiers[0][0]}장 → 🌟{WISHES[w].tiers[0][1]} · {WISHES[w].tiers[1][0]}장 → 🌟{WISHES[w].tiers[1][1]}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3 className={H3}>9. 📜 의뢰</h3>
          <ul className="space-y-0.5 text-[13px]">
            {COMMISSION_IDS.map((c) => (
              <li key={c}>
                {COMMISSIONS[c].emoji} <b>{COMMISSIONS[c].name}</b> — {COMMISSIONS[c].text}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3 className={H3}>10. 자주 묻는 것</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>손은 최대 {HAND_LIMIT}장 — 가득 차면 더 받지 못해요 (산책·밤·능력 모두). 🌰 토큰도 {SEED_CAP}개가 넘으면 버려져요.</li>
            <li>더미가 떨어지면 버린 카드(씨앗으로 낸 카드·시든 카드)를 섞어 새 더미를 만들어요. 그것도 없으면 그만큼 못 받아요.</li>
            <li>🌰 비용 0인 카드는 공짜로 심어요. 씨앗으로 낸 카드는 뒷면으로 버려져 남에게 보이지 않아요.</li>
            <li>🦔 고슴도치는 심자마자 고슴도치 자신 아래에도 거름을 줄 수 있어요 (🍂 능력 카드면 그 능력도 일해요).</li>
            <li>🐝 꿀벌의 &ldquo;양옆&rdquo;은 같은 줄 바로 왼쪽·오른쪽 카드예요. 나중에 옆에 심어도 세요.</li>
            <li>🦊 여우의 1등·꼴등은 지금 보이는 점수(카드 🌟 + 토큰 + 거름) 기준이에요.</li>
            <li>🔒 서버 판정 방에서는 남의 손패·소원·더미 순서가 내 기기에 아예 오지 않아요.</li>
          </ul>
        </section>
      </div>
    </Overlay>
  );
}
