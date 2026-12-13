"use client";

import Overlay from "@/components/Overlay";
import { BEAT_TIERS, COMBO_CAP, COMBO_STEP, COUNT_BEATS, GRADE_INFO, HEAVE_MULT, HEAVE_ONE_HAND, MAX_PLAYERS, MAX_SETS, MIN_PLAYERS, SET_BEATS, SYNC_BONUS, SYNC_MIN_PLAYERS, TIER_LEN } from "./data";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500";
const P = "text-white/70 light:text-slate-600";
const bpm = (ms: number) => Math.round(60000 / ms);

/**
 * 게임 안 룰북 (📖). boardGameRule/줄다리기레이스/줄다리기레이스.md 를 줄인 것 — 숫자는 data.ts에서 읽어 어긋나지 않는다.
 */
export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="📖 줄다리기 레이스 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <h3 className={H3}>목표</h3>
          <p className={P}>
            🔴 홍팀과 🔵 청팀이 줄 하나를 사이에 두고 맞당겨요. 줄 가운데 깃발이 <b>우리 팀 끝선</b>에 닿으면 세트 승리! {MIN_PLAYERS}~{MAX_PLAYERS}명, 자리 번호로 팀이 나뉘어요(1·3·5·7번 홍팀, 2·4·6·8번 청팀).
            <b> 빨리 누르는 게임이 아니라 박자를 맞추는 게임</b>이에요.
          </p>
        </section>

        <section>
          <h3 className={H3}>한 세트의 흐름</h3>
          <ol className={`list-decimal space-y-1 pl-5 ${P}`}>
            <li>준비 박자 {COUNT_BEATS}번(하나·둘·셋·넷) 뒤 휘슬과 함께 시작.</li>
            <li>
              박자 줄의 동그라미가 왼쪽 <b>노란 원</b>에 겹치는 순간 한 번 누르기. 박자는 {TIER_LEN}박자마다 빨라져요 ({BEAT_TIERS.map(bpm).join(" → ")} BPM).
            </li>
            <li>
              {SET_BEATS}박자(약 30초)가 지나면 줄이 기운 쪽이 이겨요. 정확히 가운데면 그 세트에서 더 세게 당긴 팀, 그것도 같으면 무승부(다시).
            </li>
          </ol>
          <p className={`mt-2 text-xs ${P}`}>조작: 🫲 왼손 버튼(F / D / Space) · 🫱 오른손 버튼(J / K / Enter). 평소엔 아무 손이나 한 번, 손가락이 닿는 순간을 재요.</p>
        </section>

        <section>
          <h3 className={H3}>판정과 힘</h3>
          <ul className={`space-y-1 ${P}`}>
            <li>
              <b style={{ color: GRADE_INFO.perfect.color }}>완벽</b> ±{GRADE_INFO.perfect.window}ms → 힘 {GRADE_INFO.perfect.power} · <b style={{ color: GRADE_INFO.great.color }}>좋아</b> ±{GRADE_INFO.great.window}ms → 힘{" "}
              {GRADE_INFO.great.power} · <b style={{ color: GRADE_INFO.good.color }}>괜찮아</b> ±{GRADE_INFO.good.window}ms → 힘 {GRADE_INFO.good.power} · 그 밖은 빗나감(0).
            </li>
            <li>
              <b>콤보</b>: 박자를 빠짐없이 이어 맞히면 한 번마다 +{Math.round(COMBO_STEP * 100)}%, 최대 ×{(1 + COMBO_CAP * COMBO_STEP).toFixed(1)}. 빗나가거나 한 박자를 건너뛰면 끊겨요.
            </li>
            <li>
              <b>영차!</b> {TIER_LEN}번째 박자마다 금색 동그라미 — <b>두 손을 같이</b>(두 엄지 / F+J) 누르면 힘 ×{HEAVE_MULT}, 한 손이면 ×{HEAVE_ONE_HAND}. 직전 박자부터 버튼이 금색으로 깜빡여요.
            </li>
            <li>
              <b style={{ color: GRADE_INFO.slip.color }}>헛손질</b>: 한 박자에 두 번 이상 누르면 줄이 우리 쪽에서 {-GRADE_INFO.slip.power}만큼 미끄러지고 콤보가 끊겨요. <b>연타는 오히려 손해!</b>
            </li>
            <li>
              <b>🤝 호흡 착착</b> ({SYNC_MIN_PLAYERS}인 이상): 팀 <b>전원</b>이 같은 박자에 좋아 이상을 내면 줄이 {SYNC_BONUS}만큼 더 끌려와요. 혼자 잘하는 것보다 다 같이 맞추는 게 세요.
            </li>
            <li>팀 힘은 팀원 힘의 <b>평균</b>이라 인원이 달라도(1:2, 2:3) 공평해요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>박자는 내 기기에서 재요</h3>
          <p className={P}>
            세트 시작 시각만 방장에게서 받고, 박자는 내 화면의 시계로 그려요. 내가 누른 순간과 내 화면의 박자 차이를 재서 보내므로 방장과의 인터넷 거리(핑)는 판정에 들어가지 않아요. 세트 도중엔 시계를 다시
            맞추지 않아 박자가 튀지 않아요.
          </p>
        </section>

        <section>
          <h3 className={H3}>승리</h3>
          <p className={P}>
            단판 또는 3판 2선승(방장이 고름). 무승부 세트만 이어지면 {MAX_SETS}세트째에 이긴 세트 → 판 전체에서 당긴 힘 순으로 정해요. 순위는 이긴 팀 전원 1위, 팀 안에서는 당긴 힘 순으로 보여 줘요.
          </p>
        </section>

        <section>
          <h3 className={H3}>봇 · 자리 비움</h3>
          <p className={P}>
            🤖 봇은 레벨이 높을수록 박자가 정확하고(오차 Lv.1 ≈ 120ms → Lv.10 ≈ 30ms) 박자를 덜 놓쳐요. 낮은 레벨은 가끔 헛손질도 해요. 한 세트에서 16박자 넘게 아무것도 누르지 않으면 자리 비움 투표가 떠요.
          </p>
        </section>

        <section>
          <h3 className={H3}>접근성</h3>
          <p className={P}>박자 소리가 없어도 박자 줄의 동그라미와 노란 원의 반짝임으로 똑같이 맞출 수 있어요. 팀은 색과 함께 🔴/🔵 표시와 왼쪽/오른쪽 위치로, 자리는 모양 기호(●■▲◆…)로도 구분돼요.</p>
        </section>
      </div>
    </Overlay>
  );
}
