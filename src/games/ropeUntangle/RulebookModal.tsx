"use client";

import Overlay from "@/components/Overlay";
import { CLEAN_BONUS, DEFAULT_OPTIONS, HALF_POINT, LEN_NAMES, MAX_PLAYERS, MIN_PLAYERS, PLACE_POINTS, REVEAL_MS, ROUND_TIERS, SOLVE_SECONDS, TIERS } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🪢 엉킨 줄 풀기 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            나무 못판 위에 색색의 줄이 엉켜 있어요. 줄 끝 매듭을 빈 구멍으로 옮겨 <span className={EM}>어떤 줄도 서로 겹치지 않게</span> 풀면 성공. 모두 <b>똑같은 판</b>을 동시에 풀고, 빨리·적은 수로 풀수록 점수가 커요. {MIN_PLAYERS}명(혼자 연습)~{MAX_PLAYERS}명.
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 줄과 못판</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>줄마다 양 끝이 구멍 하나씩에 꽂혀 있어요. 매듭에 적힌 글자(A, B, C…)와 색으로 줄을 구분해요.</li>
            <li>
              줄은 쌓여 있어요. <b>위에 놓인 줄이 아래 줄과 엇갈리면, 아래 줄은 눌려서(🔒) 들 수 없어요.</b>
            </li>
            <li>
              줄은 <b>팽팽하게</b> 걸려 있어서 늘어나지도 줄어들지도 않아요 — {LEN_NAMES[1]}(바로 옆·대각선 구멍), {LEN_NAMES[2]}(두 칸 또는 두 칸+한 칸 옆), {LEN_NAMES[3]}(대각선 두 칸, 세 칸, 세 칸+한 칸 옆). 매듭을 집으면 📌 반대쪽 끝을 중심으로 닿는 띠가 보이고, 띠 위의 빈 구멍(초록)으로만 갈 수 있어요. 아닌 구멍을 누르면 &lsquo;너무 멀어요/가까워요&rsquo;로 알려 줘요.
            </li>
            <li>
              왜 길이를 고정했나요? 줄을 마음대로 줄일 수 있으면 모든 줄을 바로 옆 구멍으로 접기만 하면 끝나서 퍼즐이 사라져요. 대신 <b>어느 쪽 끝을 들지</b>는 언제나 내 마음 — 한쪽 끝이 갈 곳이 없으면 반대쪽 끝을 잡아 보세요.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>2. 한 수</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>눌리지 않은 줄의 매듭 하나를 집어요 (끌거나, 눌러서 고르기). 또는 <b>빈 구멍을 먼저</b> 누르면 그 구멍에 닿는 매듭이 깜빡이고, 하나를 누르면 바로 옮겨져요 (닿는 매듭이 하나뿐이면 자동으로 집혀요).</li>
            <li>그 줄 길이에 맞는 빈 구멍으로 옮겨요. 다른 쪽 끝은 그대로예요.</li>
            <li>
              옮긴 줄은 <b>맨 위</b>로 올라가요 — 이제 그 줄과 엇갈리는 줄은 모두 그 아래에 깔려요.
            </li>
            <li>↩ 무르기와 ↺ 처음부터는 언제든 자유. 제출할 때 남아 있는 수만 셉니다.</li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>3. 꼬임</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>두 줄이 엇갈리면 꼬임 1개 (빨간 ✕).</li>
            <li>한 줄이 다른 줄의 매듭(꽂힌 구멍) 위를 곧게 지나가도 꼬임이에요.</li>
            <li>꼬임이 0이 되는 순간 자동으로 제출돼요. 아무것과도 안 엇갈린 줄은 초록 빛이 나요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>4. 판 진행 (기본 {DEFAULT_OPTIONS.rounds}판 · 짧게 3판)</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              판이 갈수록 커져요: {ROUND_TIERS[5].map((t) => `${TIERS[t].cols}×${TIERS[t].rows}에 줄 ${TIERS[t].ropes}개`).join(" → ")} (3판이면 1·3·5번째 판).
            </li>
            <li>
              한 판 제한 시간 {DEFAULT_OPTIONS.seconds}초 (방에서 {SOLVE_SECONDS.join("/")}초). 모두 제출하면 바로 결과, {REVEAL_MS / 1000}초 뒤 다음 판.
            </li>
            <li>퍼즐은 풀린 판에서 거꾸로 섞어 만들어서 언제나 풀 수 있어요. <b>기준 수</b>는 알려진 가장 짧은 풀이의 수예요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. 점수</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              푼 순서(시간)대로 {PLACE_POINTS.map((p, i) => `${i + 1}등 ${p}점`).join(" · ")}, 그 뒤로도 푼 사람은 {PLACE_POINTS[PLACE_POINTS.length - 1]}점. 시간이 같으면 적은 수가 앞.
            </li>
            <li>
              💎 <b>깔끔 보너스</b>: 기준 수 이하로 풀면 +{CLEAN_BONUS}.
            </li>
            <li>못 풀어도 꼬임을 처음의 절반 이하로 줄였으면 +{HALF_POINT} (✋ 여기까지 제출 또는 시간 종료 직전 자동 제출).</li>
            <li>⭐ 별(혼자 연습 기록 겸 동점 판정): 풀기 ⭐ · 기준 수 이하 ⭐ · &lsquo;4초 + 기준 수×3초&rsquo; 안에 ⭐.</li>
            <li>점수 → 별 → 총 걸린 시간 순으로 순위. 셋 다 같으면 공동.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>6. 팁</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>맨 위 줄부터 봐요. 위 줄을 치우면 아래 줄이 풀려나요.</li>
            <li>옮긴 줄이 맨 위로 오니까, 다른 줄을 다시 깔아 버리지 않는 자리를 고르세요.</li>
            <li>혼자 연습에서는 💡 힌트로 다음 한 수를 볼 수 있어요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>7. 온라인 공정성</h3>
          <p>서버 판정이 켜진 방에서는 다음 판 퍼즐, 기준 풀이, 남의 수순이 내 기기에 오지 않아요. 봇은 기준 풀이를 보지 않고 직접 풀어요. 연속 2번 손을 안 대거나 연결이 끊기면 투표로 AI 봇이 대신 풀어요.</p>
        </section>
      </div>
    </Overlay>
  );
}
