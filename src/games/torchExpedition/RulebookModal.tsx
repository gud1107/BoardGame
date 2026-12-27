"use client";

import Overlay from "@/components/Overlay";
import { BIOMES, CARDS, CLASSES, CLASS_IDS, ENEMIES, EVENTS, POWERS, RELICS, RELIC_IDS, ROOMS, TUNING, type EnemyMove, type RoomKind } from "./content";
import { DEFAULT_OPTIONS, MAX_PLAYERS, MIN_PLAYERS, TURN_SECONDS, cardText } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";

function moveText(m: EnemyMove): string {
  const p: string[] = [];
  if (m.atk) p.push(`${m.all ? "모두에게 " : ""}공격 ${m.atk}${m.hits ? `×${m.hits}` : ""}`);
  if (m.block) p.push(`방어 ${m.block}`);
  if (m.str) p.push(`힘 +${m.str}`);
  if (m.strAll) p.push(`모든 적 힘 +${m.strAll}`);
  if (m.weak) p.push(`약화 ${m.weak}${m.debuffAll ? "(모두)" : ""}`);
  if (m.vuln) p.push(`취약 ${m.vuln}${m.debuffAll ? "(모두)" : ""}`);
  if (m.heal) p.push(`회복 ${m.heal}`);
  if (m.summon) p.push(`${ENEMIES[m.summon].name} ×${m.summonCount ?? 1} 소환`);
  if (m.eatTorch) p.push("횃불 1을 먹고 방어 12 (횃불이 없으면 힘 +3)");
  return `${m.name}(${p.join(", ")})`;
}

function EnemyLine({ id }: { id: string }) {
  const e = ENEMIES[id];
  return (
    <li>
      {e.emoji} <b>{e.name}</b> HP {e.hp} — {e.moves.map(moveText).join(" → ")}
      {e.pattern === "random" ? " (무작위)" : " (순서대로)"}
    </li>
  );
}

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  const rooms: RoomKind[] = ["combat", "elite", "event", "treasure", "campfire", "shop", "guardian", "boss"];
  return (
    <Overlay title="🔥 횃불 원정대 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            {MIN_PLAYERS}~{MAX_PLAYERS}명이 함께하는 <span className={EM}>협동 로그라이크 덱빌딩</span>. 각자 영웅 하나를 맡아 던전을 3층(짧게 2층) 내려가요. 문을 하나씩 열며 싸우고, 이길 때마다 카드를 골라 덱을 키워요. 🔥 <span className={EM}>횃불</span>이 꺼지기 전에 마지막 층의 🌑 <b>어둠을 먹는 자</b>를 쓰러뜨리면 <b>모두 승리</b>, 한 전투에서 모두 쓰러지면 <b>모두 패배</b>예요.
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 준비 — 영웅 고르기</h3>
          <p>먼저 고른 사람이 임자예요(같은 영웅 중복 불가). 30초 안에 못 고르면 남은 영웅이 자동 배정돼요. 모두 골드 30으로 시작해요.</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {CLASS_IDS.map((id) => {
              const c = CLASSES[id];
              return (
                <li key={id}>
                  {c.emoji} <b>{c.name}</b> (HP {c.hp}) — {c.role}. 시작 덱 10장: {[...new Set(c.starter)].map((cid) => `${CARDS[cid].name}×${c.starter.filter((x) => x === cid).length}`).join(", ")}
                </li>
              );
            })}
          </ul>
        </section>

        <section>
          <h3 className={H3}>2. 던전 — 문 고르기와 횃불</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>한 층은 방 5개: 앞의 4번은 문 2~3개 중 하나를 고르고, 5번째는 층 수문장(마지막 층은 최종 보스)이에요. 층 전체의 문 모양은 미리 보여요.</li>
            <li>
              <b>모두 투표</b>해서 가장 많이 고른 문을 열어요. 동점이면 <b>🔦 횃불잡이</b>(방마다 한 명씩 돌아가며 맡아요)의 표를 따라요. 모두 투표하면 바로, 30초가 지나면 그때까지의 표로 열려요.
            </li>
            <li>
              방에 들어갈 때마다 <span className={EM}>🔥 횃불 1</span>이 타요 (시작 {TUNING.torchStart}, 최대 {TUNING.torchMax}). 태울 횃불이 없으면 <b>🌑 어둠</b>: 모두 HP −{TUNING.darkHpLoss}(1 아래로는 안 내려가요), 그 방의 적은 힘 +{TUNING.darkEnemyStr}(보스는 +{TUNING.darkBossStr}).
            </li>
          </ol>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {rooms.map((k) => (
              <li key={k}>
                {ROOMS[k].emoji} <b>{ROOMS[k].name}</b> — {ROOMS[k].hint}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3 className={H3}>3. 전투 — 모두 동시에</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              라운드가 시작되면 모두 방어가 0이 되고, ⚡에너지 {TUNING.energy}를 받고, 카드 {TUNING.handSize}장을 뽑아요(손패 최대 {TUNING.maxHand}장, 뽑을 카드가 없으면 버린 카드를 섞어요).
            </li>
            <li>
              적 머리 위 말풍선이 <b>다음 행동 예고</b>예요. ⚔️ 공격은 노리는 영웅까지 보여 줘요. 📣<b>도발</b>한 영웅이 있으면 단일 공격은 모두 그 영웅에게 가요. 노린 영웅이 그새 쓰러졌으면 다른 영웅을 때려요.
            </li>
            <li>
              모두 <b>동시에</b> 원하는 만큼 카드를 내요(카드 왼쪽 위 숫자 = 에너지). 내는 즉시 효과가 나고 모두에게 보여요. 다 냈으면 <b>⏭ 턴 종료</b>. 기본 {DEFAULT_OPTIONS.turnSeconds}초(방에서 {TURN_SECONDS.join("/")}초), 시간이 다 되면 자동 턴 종료.
            </li>
            <li>
              모두 턴을 마치면 <b>적 차례</b>: ① 적의 🔥화상 피해(방어 무시) 후 화상 1 감소 ② 적이 왼쪽부터 예고한 행동(적의 방어는 자기 차례가 시작될 때 사라져요) ③ 남은 손패는 버리고, 약화·취약이 1씩 줄고, 적이 다음 행동을 예고해요.
            </li>
            <li>
              HP가 0이 되면 <b>😵 쓰러짐</b> — 이번 전투에서 빠져요. 이기면 HP {Math.round(TUNING.reviveFrac * 100)}%로 일어나지만 <b>쓰러진 동료 1명마다 횃불 −1</b>(업고 가느라). 사제의 🕊️부활은 전투 중에 바로 일으켜요. 모두 쓰러지면 원정 실패.
            </li>
          </ol>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            <li>
              피해 = 카드 숫자 + 💪힘. 🌀<b>약화</b>면 주는 피해 ×0.75, 🎯<b>취약</b>이면 받는 피해 ×1.5(내림). 🛡️<b>방어</b>가 피해를 먼저 막아요.
            </li>
            <li>
              🔥<b>화상</b>: 적 차례 시작에 화상만큼 피해(방어 무시), 그 뒤 1 감소. 💫<b>기절</b>: 적의 다음 행동 취소(수문장·보스는 면역). <b>소멸</b> 카드는 이번 전투에서 다시 안 나와요. <b>지속</b> 카드는 낸 뒤 전투 끝까지 효과가 남아요.
            </li>
            <li>적 숫자는 인원에 맞게 바뀌어요 — HP ×{TUNING.hpMul.slice(1).join("/")} · 단일 공격 ×{TUNING.atkMul.slice(1).join("/")} · 전체 공격 ×{TUNING.allMul.slice(1).join("/")} (1/2/3/4명). 3명 이상이면 일반 전투에 약한 적이 하나 더 나와요.</li>
          </ul>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/65 light:text-slate-500">
            {Object.values(POWERS).map((p) => (
              <span key={p.name}>
                {p.emoji} {p.name}: {p.text(0).replace(" 0", " N").replace("+0", "+N")}
              </span>
            ))}
          </div>
        </section>

        <section>
          <h3 className={H3}>4. 보상 · 모닥불 · 상인</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              전투 승리: 모두 골드 +{TUNING.goldNormal}~{TUNING.goldNormal + 5}(정예 {TUNING.goldElite}, 수문장 {TUNING.goldGuardian}) · 각자 내 직업(+공용) 카드 3장 중 1장을 덱에 넣거나 건너뛰기. 정예는 🔥+1, 정예·수문장은 <b>유물 3개 중 하나를 투표</b>로 골라요.
            </li>
            <li>수문장을 쓰러뜨리면 계단을 내려가며 모두 HP {Math.round(TUNING.guardianHealFrac * 100)}% 회복.</li>
            <li>
              🏕️ 모닥불(각자 하나): 😴 휴식 HP {Math.round(TUNING.restFrac * 100)}% · 🔨 연마 카드 1장 강화(+) · 🪵 장작 횃불 +{TUNING.woodTorch}.
            </li>
            <li>
              🛒 상인(각자 자기 골드로): 직업 카드 3장(일반 {TUNING.priceCommon}~, 희귀 {TUNING.priceRare}~) + 공용 1장 · 🗑️ 카드 제거 {TUNING.priceRemove} (한 번) · 🩹 붕대 HP +{TUNING.bandageHeal} {TUNING.priceBandage} (한 번) · 🔥 횃불 +{TUNING.shopTorch} {TUNING.priceTorch} (원정대 합쳐 {TUNING.shopTorchLimit}번).
            </li>
            <li>시간이 다 되면 보상은 건너뛰기, 모닥불은 휴식, 상점은 쇼핑 끝으로 처리돼요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. 카드 목록 (괄호 = 강화 후)</h3>
          {[...CLASS_IDS, "neutral" as const].map((cls) => (
            <div key={cls} className="mb-2">
              <b className="text-white light:text-slate-900">{cls === "neutral" ? "🎒 공용" : `${CLASSES[cls].emoji} ${CLASSES[cls].name}`}</b>
              <ul className="mt-0.5 list-disc space-y-0.5 pl-5 text-xs">
                {Object.values(CARDS)
                  .filter((d) => d.cls === cls)
                  .map((d) => (
                    <li key={d.id}>
                      {d.emoji} <b>{d.name}</b> [{d.cost}{d.upCost !== undefined ? `→${d.upCost}` : ""}] {d.rarity === "basic" ? "기본" : d.rarity === "rare" ? "희귀" : "일반"} — {cardText({ uid: 0, id: d.id, up: false })} ({cardText({ uid: 0, id: d.id, up: true })})
                    </li>
                  ))}
              </ul>
            </div>
          ))}
          <p className="text-xs text-white/60">😱 공포(저주): 낼 수 없고 손패만 차지해요. 상점에서 제거할 수 있어요.</p>
        </section>

        <section>
          <h3 className={H3}>6. 적</h3>
          {BIOMES.map((b, i) => (
            <div key={b.name} className="mb-2">
              <b className="text-white light:text-slate-900">
                {b.emoji} {i + 1}층 「{b.name}」
              </b>
              <ul className="mt-0.5 list-disc space-y-0.5 pl-5 text-xs">
                {[...new Set(b.normals.flat())].map((id) => (
                  <EnemyLine key={id} id={id} />
                ))}
                {b.elites.map((id) => (
                  <EnemyLine key={id} id={id} />
                ))}
                <EnemyLine id={b.guardian} />
                {b.guardian === "eater" && <EnemyLine id="shade" />}
              </ul>
            </div>
          ))}
          <ul className="list-disc pl-5 text-xs">
            <EnemyLine id="mimic" />
          </ul>
          <p className="mt-1 text-xs text-white/60">2층 원정은 1·2층을 지나 2층 끝에서 어둠을 먹는 자(HP 80%)와 싸워요.</p>
        </section>

        <section>
          <h3 className={H3}>7. 유물 (원정대 공용)</h3>
          <ul className="list-disc space-y-0.5 pl-5 text-xs">
            {RELIC_IDS.map((r) => (
              <li key={r}>
                {RELICS[r].emoji} <b>{RELICS[r].name}</b> — {RELICS[r].text}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3 className={H3}>8. 사건 (모두 투표)</h3>
          <ul className="list-disc space-y-0.5 pl-5 text-xs">
            {EVENTS.map((e) => (
              <li key={e.id}>
                {e.emoji} <b>{e.name}</b> — {e.options.map((o) => `${o.label}: ${o.desc}`).join(" / ")}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-white/60">한 원정에서 같은 사건은 다시 나오지 않아요. HP를 잃는 효과는 1 아래로 내려가지 않아요.</p>
        </section>

        <section>
          <h3 className={H3}>9. 이탈 · 무응답</h3>
          <p>나간 사람이나 2번 연속 시간을 넘긴 사람은 투표로 AI 봇이 대신 맡을 수 있어요. 돌아오면 자리를 되찾아요. 방장이 나가도 남은 사람 중 한 명이 진행을 이어받아요.</p>
        </section>

        <section>
          <h3 className={H3}>화면과 도움말</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li><b>3D 던전</b>: 문·영웅·적을 직접 눌러도 되고, 아래 칸을 눌러도 돼요. 오른쪽 위 단추로 2D와 바꿔요.</li>
            <li><b>적 머리 위</b> = 다음 행동과 노리는 사람. 빨간 바탕이면 나도 맞아요. 바닥의 붉은 화살이 노리는 사람을 가리켜요.</li>
            <li><b>미리보기</b>: 공격 카드를 고르면 적마다 줄어들 체력이 나와요. 카드를 고르지 않고 적이나 동료를 누르면 지금 상태를 풀어서 알려 줘요.</li>
            <li><b>💡 도움말</b>: 지금 할 일과 추천을 알려 줘요. 추천은 도움일 뿐이라 따르지 않아도 돼요. ✕로 끄고, ?로 이 단계 설명을 다시 봐요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>단축키 (전투)</h3>
          <p className="text-xs">1~9 카드 고르기 · E 턴 종료 · Esc 대상 고르기 취소</p>
        </section>
      </div>
    </Overlay>
  );
}
