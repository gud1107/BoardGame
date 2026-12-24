"use client";

import Overlay from "@/components/Overlay";
import { CARDS, DECK, DEFAULT_OPTIONS, HAND_SIZE, MAP_IDS, MAPS, MAX_PLAYERS, PROGRAM_SECONDS, REGISTERS, ROUND_OPTIONS, TUNING, type CardKind } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-teal-300 light:text-teal-700";

const count = (k: CardKind) => DECK.filter((x) => x === k).length;

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🤖 로봇청소기 대소동 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            모두 같은 집 바닥 위의 로봇청소기가 되어 먼지를 빨아들여요. 매 라운드 이동 카드 <span className={EM}>{REGISTERS}장을 몰래 순서대로 꽂으면</span> 모두의 로봇이 한 칸씩 동시에 움직여요. 먼지는 <span className={EM}>내 ⚡충전기에 돌아와 비워야</span> 점수가 돼요. 혼자 연습~{MAX_PLAYERS}명, 빈자리는 AI 봇.
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 준비</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>10×10 집 바닥 — {MAP_IDS.map((id) => `${MAPS[id].emoji} ${MAPS[id].name}`).join(" · ")} 중 하나 (방에서 고르거나 무작위). 모든 바닥은 180° 돌려도 똑같아서 마주 보는 충전기끼리 공평해요.</li>
            <li>각자 가장자리의 ⚡충전기에서 방 안쪽을 보고 출발. 먼지통은 비어 있어요 (최대 {TUNING.binCap}칸).</li>
            <li>바닥 곳곳에 먼지 뭉치가 깔려 있어요 (가운데일수록 많이). 한 칸에 1~3개.</li>
            <li>모두 똑같은 카드 20장 덱을 섞어 들고, 라운드마다 {HAND_SIZE}장을 뽑아요. 덱이 떨어지면 버린 카드를 섞어 다시 써요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>2. 카드 (덱 20장)</h3>
          <ul className="grid gap-1 sm:grid-cols-2">
            {(Object.keys(CARDS) as CardKind[]).map((k) => (
              <li key={k}>
                <b>
                  {CARDS[k].icon} {CARDS[k].name}
                </b>{" "}
                ×{count(k)} — {CARDS[k].desc}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3 className={H3}>3. 라운드 (기본 {DEFAULT_OPTIONS.rounds}라운드 · {ROUND_OPTIONS.join("/")} 선택)</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              <b>프로그램</b> — 모두 동시에, 손패 {HAND_SIZE}장 중 {REGISTERS}장을 ①~⑤ 칸에 실행 순서대로 꽂고 확정해요 (기본 {DEFAULT_OPTIONS.programSeconds}초 · {PROGRAM_SECONDS.join("/")}초). 시간이 다 되면 꽂은 5장 그대로, 모자라면 무난한 카드가 자동으로 꽂혀요.
            </li>
            <li>
              <b>실행</b> — 모두의 카드가 공개되고 ①번 칸부터 차례로 실행돼요. 같은 칸에서는 <span className={EM}>먼지통이 가벼운 로봇부터</span> 움직이고, 같으면 이번 라운드 선부터 자리 순서대로. (선은 라운드마다 다음 사람에게.)
            </li>
            <li>
              각 칸이 끝날 때마다 바닥이 움직여요: 🚂 장난감 레일 위의 로봇은 화살표 쪽으로 1칸(앞이 막혔으면 그대로, 밀지 않음), 그다음 ↻↺ 회전 러그 위의 로봇은 그쪽으로 90° 돌아요.
            </li>
            <li>
              <b>라운드 정리</b> — 계단에 빠졌던 로봇은 자기 충전기에서 다시 출발(누가 서 있으면 가장 가까운 빈칸), 🐈 고양이가 🐾 자리로 옮기며 털 한 뭉치(먼지 1)를 남기고, 먼지 {TUNING.dustRoundBase}+인원수 개가 새로 날아들어요. 양말이 {TUNING.sockTarget}개보다 적으면 하나 떨어져요. 남은 손패는 버려요.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>4. 움직임</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>직진·후진은 한 칸씩 나눠 움직여요. 가구·벽·고양이에 부딪히면 &quot;쿵&quot; 하고 남은 칸은 멈춰요.</li>
            <li>
              <b>밀어내기</b> — 가는 길에 로봇이 있으면 밀어내요. 줄줄이 서 있으면 한꺼번에 밀고, 맨 끝이 가구·벽·고양이에 막히면 아무도 못 움직여요. <span className={EM}>밀린 로봇은 서 있던 칸에 먼지 1개를 흘려요</span> — 민 로봇이 그 칸에 들어가면 그대로 주워요.
            </li>
            <li>🟨 계단에 들어가면(밀려서도) 먼지통이 통째로 사라지고 이번 라운드는 거기서 끝 — 다음 라운드 충전기에서 다시 출발해요.</li>
            <li>💧 젖은 바닥에서 움직임이 끝나면 같은 방향으로 미끄러져요 — 앞이 막힐 때까지, 젖은 바닥이 이어지는 동안. (밀려서 도착해도 마찬가지, 미끄러질 땐 남을 밀지 않아요.)</li>
            <li>🧦 양말이 있는 칸에 들어가면 꿀꺽 — 다음에 실행할 카드 1장이 엉켜서 무효가 돼요.</li>
            <li>🐈 고양이 칸은 지나갈 수 없어요. 고양이는 라운드가 끝날 때 🐾 표시 칸으로 옮겨요(그 칸에 로봇이 있으면 그대로).</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. 먼지와 점수</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>먼지가 있는 칸에 들어가면(지나가기만 해도) 먼지통이 찰 때까지 빨아들여요. 가득 차면 &quot;가득!&quot; — 나머지는 바닥에 남아요.</li>
            <li>🌀 강력 흡입은 제자리 + 앞뒤좌우 4칸의 먼지를 한 번에. 💫 회오리 솔은 붙어 있는 로봇을 모두 한 칸씩 밀어내요(밀린 로봇은 먼지를 흘려요).</li>
            <li>
              <span className={EM}>내 ⚡충전기에 들어가면 먼지통을 비우고 그만큼 ⭐ 점수</span>. 남의 충전기는 그냥 바닥이에요.
            </li>
            <li>마지막 라운드가 끝났을 때 ⭐가 가장 많은 로봇이 우승. 먼지통에 남은 먼지는 점수가 아니에요! 동점이면 먼지통에 남은 먼지 → 추락이 적은 쪽, 그래도 같으면 공동 순위.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>6. 화면 도우미</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>👣 경로 미리보기 — 다른 로봇이 가만히 있다고 쳤을 때 내 로봇이 갈 길(①~⑤ 표시, 추락하면 ✕). 실제로는 다른 로봇과 부딪혀 달라질 수 있어요.</li>
            <li>실행 화면에서는 모두의 카드와 이번 칸의 움직이는 순서가 보여요. ⏩ 건너뛰기로 바로 결과를 볼 수 있어요.</li>
            <li>로봇마다 숫자가 적혀 있고 가운데 고리가 먼지통 게이지예요. 색만으로 구분하지 않아도 돼요.</li>
            <li>키보드: 1~8 카드 꽂기 · ⌫ 하나 빼기 · Enter 확정.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>7. 온라인</h3>
          <p>
            🔒 서버 판정 방에서는 남의 손패와 이번 라운드 프로그램이 내 기기에 아예 오지 않아요. 두 라운드 연속 시간 초과거나 연결이 끊기면 투표로 AI 봇이 대신 이어 해요. 봇 Lv.1~10 — 높을수록 모든 순서를 계산하고, Lv.7+는 계단 옆에서 조심하고, Lv.9+는 남을 계단으로 밀어내는 것도 노려요.
          </p>
        </section>
      </div>
    </Overlay>
  );
}
