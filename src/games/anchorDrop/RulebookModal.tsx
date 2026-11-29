"use client";

import Overlay from "@/components/Overlay";
import { PSYCH_NOTES, TIER_INFO } from "./data";
import { ANCHOR_MS, ANCHOR_TIERS, CLOSEST_PTS, ESTIMATE_SECONDS, FLASH_MS, GUESS_PTS, HERD_MS, KIND_INFO, MISSION_INFO, WIDTHS, type RoundKind } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";
const TABLE =
  "w-full border-collapse text-xs [&_td]:border [&_td]:border-white/10 light:[&_td]:border-slate-200 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-white/10 light:[&_th]:border-slate-200 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left";

const KINDS: RoundKind[] = ["roulette", "normal", "flash", "herd", "double"];

export default function AnchorDropRulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="⚓ 닻 내리기 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="break-keep text-white/70 light:text-slate-600">
            &ldquo;에베레스트는 몇 m?&rdquo; 처럼 <b>아무도 정확히는 모르는 숫자</b>를 맞히는 3~8인 심리 게임이에요. 그런데 문제보다 <span className={EM}>⚓ 닻(숫자 하나)</span>이 먼저 보여요. 사람은 먼저 본 숫자에 끌려가는데(앵커링 효과), 그 닻을 내린 사람은 정답을 알고 있고 <b>비밀 미션</b>까지 갖고 있어요. 믿을까, 거꾸로 갈까? 모든 라운드가 끝나면 총점 1등이 우승! 약 8~20분.
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 한 라운드의 흐름</h3>
          <ol className="flex list-decimal flex-col gap-1 pl-5 break-keep">
            <li>
              <b>⚓ 닻 내리기</b> ({ANCHOR_MS / 1000}초) — 앵커 한 명만 문제·정답·비밀 미션을 봐요. 숫자 하나와 📢 한마디(“🙂 이건 진짜예요” 등)를 골라 닻을 내려요. 나머지는 문제도 아직 못 봐요.
            </li>
            <li>
              <b>🧭 추정</b> ({ESTIMATE_SECONDS.join("/")}초 중 방장이 정함, ⏱️ 번개는 {FLASH_MS / 1000}초) — 닻과 문제가 함께 공개되면, 앵커를 뺀 모두가 동시에 몰래 ① 내 추정 숫자 ② 확신 폭 ③ 앵커의 미션 추리를 내요.
            </li>
            <li>
              <b>⭐ 공개</b> — 정답·미션·모두의 추정이 수직선에 한꺼번에 나오고, 점수와 &lsquo;심리 리포트&rsquo;(얼마나 끌려갔나)를 보여 줘요. 모두 ▶를 누르면 다음 라운드.
            </li>
          </ol>
          <p className="mt-1 break-keep text-xs text-white/55 light:text-slate-500">앵커는 돌아가며 맡아요. 방장이 &lsquo;한 바퀴&rsquo;(모두 1번씩) 또는 &lsquo;두 바퀴&rsquo;(모두 2번씩)를 고르고, 바퀴마다 맨 앞에 🎡 룰렛 라운드가 하나 붙어요.</p>
        </section>

        <section>
          <h3 className={H3}>2. 앵커의 비밀 미션 (라운드마다 무작위, 각 1/3)</h3>
          <table className={TABLE}>
            <tbody>
              {(["honest", "up", "down"] as const).map((m) => (
                <tr key={m}>
                  <td className="whitespace-nowrap">
                    {MISSION_INFO[m].icon} {MISSION_INFO[m].label}
                  </td>
                  <td className="break-keep">{m === "honest" ? "추정가가 적중(자기 확신 폭 안에 정답)하면 성공" : `추정이 정답의 🎯 범위보다 ${m === "up" ? "높으면" : "낮으면"} 성공`}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 break-keep text-xs">
            앵커 점수 = 추정을 낸 사람 중 성공한 비율: {ANCHOR_TIERS.map((t) => `${t.share >= 1 ? "전원" : t.share < 0.01 ? "1명 이상" : `${Math.round(t.share * 100)}%↑`} +${t.pts}`).join(" · ")}. 닻 숫자는 아무거나 괜찮아요 — 정직 미션이라도 일부러 살짝 틀릴 수 있고, 끌어올리기라도 정답을 그대로 말할 수 있어요.
          </p>
        </section>

        <section>
          <h3 className={H3}>3. 추정가의 점수</h3>
          <table className={TABLE}>
            <thead>
              <tr>
                <th>확신 폭</th>
                <th>적중 조건 (🟡 보통 문제 기준)</th>
                <th>점수</th>
              </tr>
            </thead>
            <tbody>
              {WIDTHS.map((w) => (
                <tr key={w.label}>
                  <td>
                    {w.icon} {w.label}
                  </td>
                  <td className="break-keep">정답과 차이 {w.rel * 100}% 이내 (연도 문제 ±{w.k * 10}년 · % 문제 ±{w.k * 2}%p)</td>
                  <td>+{w.pts}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 break-keep text-xs">
            문제마다 난이도가 붙어 폭이 달라져요: {(["easy", "normal", "hard"] as const).map((t) => `${TIER_INFO[t].icon} ${TIER_INFO[t].label} ×${TIER_INFO[t].scale}`).join(" · ")} — 예) 🎯이 🟢 쉬운 문제는 ±6%, 🔴 어려운 문제는 ±14%. 화면의 문제 옆에 표시돼요. 누구나 정확히 아는 문제(한글날 연도, 24×60×60 같은 계산)는 아예 내지 않아요 — 앵커링은 모를 때 일어나거든요.
          </p>
          <p className="mt-1 break-keep text-xs">
            + 가장 가까운 추정 <b>+{CLOSEST_PTS}</b>(동점은 모두) · 미션을 맞히면 <b>+{GUESS_PTS}</b> · 시간 안에 못 내면 0점. 동점이면 🎯 좁게 적중이 많은 쪽이 앞서요.
          </p>
        </section>

        <section>
          <h3 className={H3}>4. 라운드 종류</h3>
          <ul className="flex flex-col gap-1">
            {KINDS.map((k) => (
              <li key={k} className="break-keep">
                <b>
                  {KIND_INFO[k].icon} {KIND_INFO[k].label}
                </b>{" "}
                — {KIND_INFO[k].rule}
                {k === "herd" ? ` (${HERD_MS / 1000}초, 그대로 가도 돼요)` : ""}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. 읽을거리 — 판단의 단서</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5 break-keep">
            <li>🗂 앵커 기록: 지난 라운드에 그 사람이 닻을 정답에서 얼마나 떨어뜨렸는지(×1.6, 정답 그대로…)와 성공 인원이 남아요.</li>
            <li>📢 한마디와 💬 채팅은 마음대로 — 거짓말도 전략이에요. (단, 정답을 검색하는 건 반칙!)</li>
            <li>🧠 내 감 + 닻 + 미션 확률(1/3씩)을 섞어서 판단하세요. 닻이 내 감과 비슷하면 정직일 수도, 살짝만 비튼 거짓일 수도 있어요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>6. 게임 속 심리학</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-xs break-keep">
            {[PSYCH_NOTES.anchor[0], PSYCH_NOTES.roulette[0], PSYCH_NOTES.precise[0], PSYCH_NOTES.crowd[0], PSYCH_NOTES.herd[0], PSYCH_NOTES.confidence[0], PSYCH_NOTES.expert[1]].map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-white/55 light:text-slate-500">끝나면 각자의 ⚓ 닻 끌림 지수 · 🎯 과신 정도 · 🔮 독심술 적중률과 칭호(🪨 바위, 🎈 풍선, 🎭 거짓말 장인…)를 보여 줘요.</p>
        </section>

        <section>
          <h3 className={H3}>7. 온라인 · 봇</h3>
          <p className="break-keep text-xs">
            🔒 서버 판정: 미션·남의 추정·다음 문제는 서버만 알고 내 기기엔 오지 않아요. 연결이 끊기거나 2번 연속 시간을 넘기면 투표로 AI가 대신해요. AI 봇 Lv.1~5는 사람처럼 닻에 끌리고(낮을수록 많이), Lv.6~10은 확률로 미션을 저울질해요. 낮은 레벨 봇은 거짓말할 때 말버릇이 티 나요!
          </p>
        </section>
      </div>
    </Overlay>
  );
}
