"use client";

import Overlay from "@/components/Overlay";
import { DEFAULT_OPTIONS, DICE, LANDMARKS, LINK_POINTS, MAX_PLAYERS, MIN_PLAYERS, PLACE_SECONDS, SHAPES, SIZE, TUNING } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-sky-300 light:text-sky-700";

const face = (s: (typeof DICE)[number][number]) => `${SHAPES[s].glyph} ${SHAPES[s].name}`;

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🗺️ 골목 지도 그리기 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            모두 똑같은 {SIZE}×{SIZE} 동네 지도를 받고, 매 라운드 똑같은 <span className={EM}>길 주사위 2개</span>를 보고 각자 내 지도에 길을 그려요. 랜드마크를 한 골목으로 많이 이을수록, <span className={EM}>🛵 배달 주문</span>을 빨리 끝낼수록 점수가 커지고, 어디로도 안 가는 길 끝은 감점. 모두 동시에 그려서 기다림이 거의 없어요. {MIN_PLAYERS}명(혼자 연습)~{MAX_PLAYERS}명.
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 지도</h3>
          <p>
            랜드마크 {LANDMARKS.length}곳 — {LANDMARKS.map((l) => `${l.emoji} ${l.name}`).join(" · ")} — 이 모두의 지도에 똑같은 자리에 찍혀 있어요 (판마다 자리가 바뀌어요). 랜드마크는 네 방향 어디서든 길이 들어와요.
          </p>
        </section>

        <section>
          <h3 className={H3}>2. 라운드 (기본 {DEFAULT_OPTIONS.rounds}라운드 · 짧게 9라운드)</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              길 주사위 2개를 굴려요. 주사위 A: {DICE[0].map(face).join(" · ")} / 주사위 B: {DICE[1].map(face).join(" · ")}.
            </li>
            <li>
              모두 몰래, 나온 길 <b>두 개를 모두</b> 내 지도의 빈칸에 그려요. 어느 칸이든, 어느 방향으로 돌려도 돼요 (기본 {DEFAULT_OPTIONS.placeSeconds}초, 방에서 {PLACE_SECONDS.join("/")}초).
            </li>
            <li>모두 확정하면 그림이 한꺼번에 공개돼요. 시간이 다 되면 자동으로 무난한 자리에 그려져요.</li>
            <li>그린 길은 지울 수 없어요.</li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>3. 길 모양</h3>
          <ul className="list-disc space-y-1 pl-5">
            {(Object.keys(SHAPES) as (keyof typeof SHAPES)[]).map((k) => (
              <li key={k}>
                {SHAPES[k].glyph} <b>{SHAPES[k].name}</b>
                {k === "gate" ? " — 한쪽으로만 열린 길. 반대쪽은 대문으로 닫혀 있어서 막다른 길이 아니에요." : k === "cross" ? " — 네 방향 모두 열린 길 (주사위 B에만 있어요)." : ""}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3 className={H3}>4. 골목과 점수 (게임이 끝날 때)</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>옆 칸끼리 길 끝이 맞닿거나 길이 랜드마크에 닿으면 하나의 골목으로 이어져요.</li>
            <li>
              🏘️ <b>연결</b>: 골목마다 이은 랜드마크 수로 점수 — {LINK_POINTS.slice(2).map((p, i) => `${i + 2}곳 ${p}`).join(" · ")}. 한 골목으로 몰수록 커져요.
            </li>
            <li>
              🛵 <b>배달 주문</b>: 주문에 적힌 두 곳을 한 골목으로 이으면 완료. 그 주문을 가장 먼저 끝낸 라운드의 사람(같은 라운드면 모두)은 ⭐{TUNING.orderFirst}, 그 뒤에 끝내면 ⭐{TUNING.orderLater}. 처음에 {TUNING.ordersAtStart}장, 그 뒤 {TUNING.orderEvery}라운드마다 1장씩 새로 나와요.
            </li>
            <li>
              🚧 <b>막다른 길</b>: 지도 밖, 빈칸, 다른 길의 막힌 옆면을 향한 길 끝 하나마다 −{TUNING.deadEnd}. 화면에서 주황 ✕는 아직 빈칸이라 고칠 수 있는 끝, 빨강 ✕는 이미 막힌 끝이에요.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. 승리</h3>
          <p>점수가 가장 높은 사람이 우승. 동점이면 막다른 길이 적은 사람, 그래도 같으면 공동 우승. 혼자 하면 내 점수가 기록돼요.</p>
        </section>

        <section>
          <h3 className={H3}>6. 팁</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>지도를 다 채울 만큼 길이 많지 않아요. 랜드마크 사이 가장 짧은 길을 먼저 생각하세요.</li>
            <li>쓸 데 없는 길은 🚪 대문이나 서로 맞물리는 자리에 묻어 두면 감점을 줄일 수 있어요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>7. 온라인 공정성</h3>
          <p>서버 판정이 켜진 방에서는 다음 주사위·배달 주문과 이번 라운드 남의 그림이 내 기기에 아예 오지 않아요. 연속 2번 시간 초과하거나 연결이 끊기면 투표로 AI 봇이 대신 그려요.</p>
        </section>
      </div>
    </Overlay>
  );
}
