"use client";

import Overlay from "@/components/Overlay";
import { BAG_SIZE, BANNER_WEIGHT, BANNERS, FIRST_TURN_MS, HAND_SIZE, MAX_PLAYERS, MIN_PLAYERS, TURN_MS, VALUE } from "./engine";
import { TileSvg } from "./TileArt";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-emerald-300 light:text-emerald-700";
const TIP = "rounded-xl border border-emerald-300/30 bg-emerald-300/10 light:border-emerald-300 light:bg-emerald-50 px-3 py-2 text-xs";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🏯 한양 성곽 잇기 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            조선의 새 도읍 한양을 모두 함께 짓지만, 공은 가장 많이 지은 사람에게! 타일을 이어 붙여 <span className={EM}>성곽 마을</span>과 <span className={EM}>길</span>을 완성하고, 완성된 구역의 점수를 기여도 1·2등이 나눠 갖는 <b>타일 놓기</b> 게임이에요. 말(일꾼) 대신 내가 놓은 타일 자체가 기여가 돼요. {MIN_PLAYERS}~{MAX_PLAYERS}인, 약 15~20분.
          </p>
        </section>

        <section>
          <h3 className={H3}>0. 처음이라면 이것만 기억하세요</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              손에 타일 {HAND_SIZE}장(모두 공개). 내 차례엔 <b>1장을 골라</b> 지도에 붙이고, 1장을 새로 뽑아요.
            </li>
            <li>
              맞닿는 변은 <b>성곽은 성곽, 길은 길, 풀밭은 풀밭</b>끼리 모두 맞아야 해요. 초록 점선 칸이 놓을 수 있는 자리예요.
            </li>
            <li>
              구역이 완성되면 <b>기여 1등이 전부, 2등이 절반</b>. 막히면 <b>💡 추천</b>.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>1. 타일의 세 가지 변</h3>
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex flex-col items-center gap-1 text-xs">
              <TileSvg kind="C3m" size={64} />
              🏯 성곽 마을 + 🏮 장터
            </span>
            <span className="flex flex-col items-center gap-1 text-xs">
              <TileSvg kind="C3r" size={64} />
              🚪 성문 (길이 끝남)
            </span>
            <span className="flex flex-col items-center gap-1 text-xs">
              <TileSvg kind="Rj" size={64} />
              🛤️ 세 갈래 (길이 끝남)
            </span>
            <span className="flex flex-col items-center gap-1 text-xs">
              <TileSvg kind="C2s" size={64} />
              따로 떨어진 두 마을
            </span>
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              <b>성곽 마을</b>: 돌담으로 둘러싸인 기와지붕 구역. 담이 빈틈없이 닫히면 완성.
            </li>
            <li>
              <b>길</b>: 양 끝이 성문 · 갈림길 · 우물에서 멈추거나 고리로 이어져, 빈칸으로 열린 끝이 하나도 없으면 완성.
            </li>
            <li>풀밭은 점수가 없어요. 이어 붙이기만 맞으면 돼요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>2. 준비</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              가운데에 시작 타일 1장. 주머니 타일 수는 인원에 따라 2인 {BAG_SIZE[2]} · 3인 {BAG_SIZE[3]} · 4인 {BAG_SIZE[4]} · 5인 {BAG_SIZE[5]}장 (모두 같은 수만큼 놓도록 맞춤).
            </li>
            <li>
              각자 타일 {HAND_SIZE}장을 받아 앞에 펼쳐 둬요(모두 공개). 깃발 🚩 {BANNERS}개씩.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>3. 내 차례</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>손 타일 1장을 골라 지도에 붙여요. 이미 놓인 타일과 한 변 이상 닿아야 하고, 닿는 변은 모두 맞아야 해요. 돌려 놓아도 돼요.</li>
            <li>
              원하면 방금 놓은 타일의 마을이나 길 하나에 <b>🚩 깃발</b>을 꽂아요 (기여 +{BANNER_WEIGHT}). 같은 구역에 내 깃발은 하나만 · 이미 완성된 구역엔 안 돼요.
            </li>
            <li>이 타일로 완성된 구역을 바로 정산하고, 주머니에서 1장 뽑아요.</li>
            <li>
              차례가 왔는데 어디에도 놓을 수 없는 타일은 자동으로 버리고 새로 뽑아요. 시간 제한 {TURN_MS / 1000}초(첫 바퀴 {FIRST_TURN_MS / 1000}초) — 넘기면 추천 자리에 자동으로 놓아요.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>4. 기여와 정산</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <b>🧱 기여</b> = 그 구역에 내가 놓은 타일 수 + 내 깃발 × {BANNER_WEIGHT}. (한 타일이 같은 구역에 두 번 닿아도 1)
            </li>
            <li>
              구역이 완성되면 기여가 <b>가장 높은 사람 모두 점수 전부</b>, <b>그다음 기여인 사람 모두 절반</b>(내림). 기여 0이면 못 받아요.
            </li>
            <li>완성된 구역의 깃발은 주인에게 돌아가 다시 쓸 수 있어요.</li>
          </ul>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-white/50 light:text-slate-500">
                <tr>
                  <th className="py-1">구역</th>
                  <th className="py-1">완성</th>
                  <th className="py-1">게임 끝 미완성 (1등만)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="py-1">🏯 성곽 마을</td>
                  <td>
                    칸당 {VALUE.wallTile} + 🏮 장터당 {VALUE.market}
                  </td>
                  <td>
                    칸당 {VALUE.wallTileOpen} + 🏮당 {VALUE.marketOpen}
                  </td>
                </tr>
                <tr>
                  <td className="py-1">🛤️ 길</td>
                  <td>칸당 {VALUE.roadTile}</td>
                  <td>2칸당 1</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className={`${TIP} mt-2`}>
            예) ●가 3장, ▲가 1장 + 깃발을 놓은 5칸 마을(🏮1)이 닫히면 값은 5×2+2 = 12점. 기여 ● 3, ▲ 1+2 = 3 → 둘 다 1등이라 <b>둘 다 12점</b>!
          </div>
        </section>

        <section>
          <h3 className={H3}>5. 게임 끝</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>주머니와 모든 손 타일이 비면 끝. 미완성 구역은 위 표의 작은 값을 기여 1등만 받아요.</li>
            <li>가장 높은 점수가 우승. 동점이면 1등으로 완성한 구역이 많은 사람.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>6. 요령</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>남의 큰 마을에 타일을 붙여 기여를 따라잡으면 점수를 나눠 갖거나 빼앗을 수 있어요. 깃발은 그걸 막는 방패예요.</li>
            <li>깃발은 구역이 닫혀야 돌아와요. 너무 큰 구역에 일찍 꽂으면 끝까지 묶일 수 있어요.</li>
            <li>손 타일이 모두 공개라, 상대가 다음에 무엇을 닫을 수 있는지 보고 막을 수 있어요.</li>
            <li>칸을 눌러 보면 그 구역의 크기 · 값 · 기여 현황이 나와요.</li>
          </ul>
        </section>
      </div>
    </Overlay>
  );
}
