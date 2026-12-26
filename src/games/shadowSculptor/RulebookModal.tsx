"use client";

import Overlay from "@/components/Overlay";
import { DEFAULT_OPTIONS, HINT_COST, MAX_PLAYERS, MIN_PLAYERS, NEAR_POINT, PLACE_POINTS, QUICK_BONUS, REVEAL_MS, ROUND_TIERS, SOLVE_SECONDS, TIERS } from "./engine";
import { SILHOUETTES } from "./shapes";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🏮 그림자 조각가 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 break-keep text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            등불 앞에 뜻 모를 조각이 떠 있어요. 이리저리 돌리다 보면 <span className={EM}>딱 한 각도</span>에서 한지에 비친 그림자가 토끼가 되고, 주전자가 되고, 성이 돼요. 모두 <b>똑같은 조각</b>을 동시에 돌려서 먼저 찾는 사람이 점수를 많이 가져가요. {MIN_PLAYERS}명(혼자 연습)~{MAX_PLAYERS}명, 그림자 {SILHOUETTES.length}가지.
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 돌리기</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <b>끌기</b>: 좌우 · 위아래로 돌아가요. <b>두 손가락 비틀기</b>나 <b>↺ ↻ 버튼</b>(누르고 있기): 그림자를 시계처럼 기울여요.
            </li>
            <li>PC: 마우스로 끌기 · 오른쪽 버튼으로 끌면 기울이기 · 방향키나 WASD로 돌리기 · Q / E로 기울이기.</li>
            <li>조각이 두 개인 판에서는 조각을 누르거나 [조각 1] [조각 2] 버튼(숫자 1 · 2)으로 고른 뒤 돌려요.</li>
            <li>정답에 가까워지면 저절로 천천히 돌아가서 마지막 몇 도를 맞추기 쉬워요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>2. 맞추기</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              그림자가 <b>밑그림(주황색 선)</b>과 겹칠수록 <b>등불 5개</b>가 하나씩 켜져요. 다 켜진 채로 잠깐 멈추면 저절로 딱 맞춰지고 그림이 살아나요.
            </li>
            <li>
              판정은 각도가 아니라 <b>눈에 보이는 그림자</b>로 해요. 그래서 버섯처럼 좌우가 같은 모양은 <b>뒤에서 비춰도 정답</b>이에요. 토끼처럼 좌우가 다르면 뒤집힌 그림자는 정답이 아니에요.
            </li>
            <li>정답에서 약 9도 안이면 통과예요. 얇은 모양도 둥근 모양도 봐주는 정도가 같아요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>3. 다섯 판 (짧게 3판은 {ROUND_TIERS[3].map((t) => t + 1).join(" · ")}번째)</h3>
          <ol className="list-decimal space-y-1 pl-5">
            {TIERS.map((t) => (
              <li key={t.name}>
                <b>{t.name}</b> — {t.hint} · ⚡ {t.quick}초
              </li>
            ))}
          </ol>
          <p className="mt-1.5">
            한 판 제한 {DEFAULT_OPTIONS.seconds}초(방에서 {SOLVE_SECONDS.join(" / ")}초). 모두 찾으면 바로 결과, {REVEAL_MS / 1000}초 뒤 다음 판.
          </p>
        </section>

        <section>
          <h3 className={H3}>4. 점수</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              찾은 순서대로 {PLACE_POINTS.map((p, i) => `${i + 1}등 ${p}점`).join(" · ")}, 그 뒤로도 찾은 사람은 {PLACE_POINTS[PLACE_POINTS.length - 1]}점. 시간이 같으면 같은 등수.
            </li>
            <li>
              ⚡ 정해진 시간 안에 찾으면 +{QUICK_BONUS}. 💡 힌트를 쓴 판은 −{HINT_COST} (0점 아래로는 안 내려가요).
            </li>
            <li>못 찾았어도 끝날 때 거의 맞춰 뒀으면(등불 4개 가까이) +{NEAR_POINT}.</li>
            <li>⭐ 별(혼자 연습 기록 겸 동점 판정): 찾기 ⭐ · 힌트 없이 ⭐ · ⚡ 시간 안에 ⭐.</li>
            <li>점수 → 별 → 총 걸린 시간 순으로 순위. 셋 다 같으면 공동.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. 힌트와 등불 흔들기</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>💡 판이 시작되고 15초가 지나면 쓸 수 있어요. 조수가 조각을 정답 근처까지 돌려 줘요. 마무리는 내 손으로!</li>
            <li>
              🏮 먼저 찾은 사람은 한 판에 한 번, 아직 못 찾은 <b>한 명을 골라</b> 등불을 흔들 수 있어요. 2.6초 동안 그림자가 출렁여요. 보이는 것만 흔들릴 뿐 조각의 각도나 판정은 그대로예요. 방에서 끌 수 있어요.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>6. 팁</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>조각들을 잇는 가는 막대는 언제나 빛과 나란해요. 막대가 점으로 보이게 돌리면 정답 방향이에요 — 마지막 판에서는 옆면이 비스듬해서 덜 도와줘요.</li>
            <li>가장 큰 덩어리의 그림자부터 맞추고, 가는 부분(귀, 다리, 손잡이)으로 기울기를 맞추세요.</li>
            <li>등불이 두 개인 판은 그림자 두 개가 함께 맞아요. 쉬워 보이는 쪽부터 맞추면 나머지도 따라와요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>7. 온라인 공정성</h3>
          <p>서버 판정이 켜진 방에서는 정답 각도, 다음 판 조각, 남이 맞춘 각도가 내 기기에 오지 않아요. 받는 조각 자료도 엉뚱한 방향으로 돌려 둔 채로 와요. 연속 2번 손을 안 대거나 연결이 끊기면 투표로 AI 봇이 대신해요.</p>
        </section>
      </div>
    </Overlay>
  );
}
