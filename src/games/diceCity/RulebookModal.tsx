"use client";

import Overlay from "@/components/Overlay";
import { BUILDING_IDS, BUILDINGS, DICE, FIRST_ROUND_MS, GOAL_IDS, GOALS, GOALS_PER_GAME, PARK_SCORES, PICKS, ROUND_MS, ROUNDS, SIZE, TUNING, WILD } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";
const TABLE = "w-full border-collapse text-xs [&_td]:border [&_td]:border-white/10 light:[&_td]:border-slate-200 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-white/10 light:[&_th]:border-slate-200 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left";
const TIP = "rounded-xl border border-amber-300/30 bg-amber-300/10 light:border-amber-300 light:bg-amber-50 px-3 py-2 text-xs";

/** A tiny static 3×3 example map. */
function Mini({ cells, caption }: { cells: string[]; caption: string }) {
  return (
    <figure className="flex flex-col items-center gap-1">
      <div className="grid grid-cols-3 gap-0.5 rounded-lg bg-black/30 light:bg-slate-200 p-1">
        {cells.map((c, i) => (
          <span key={i} className="flex h-8 w-8 items-center justify-center rounded bg-white/10 light:bg-white text-lg">
            {c}
          </span>
        ))}
      </div>
      <figcaption className="whitespace-pre-line text-center text-[11px] text-white/60 light:text-slate-500">{caption}</figcaption>
    </figure>
  );
}

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🎲 주사위 도시계획 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            나는 새 도시의 <span className={EM}>시장</span>! 매 라운드 모두가 <b>같은 주사위 {DICE}개</b>를 보고, 그중 <b>{PICKS}개</b>를 골라 내 {SIZE}×{SIZE} 지도에 건물을 지어요. 건물마다 점수 내는 방법이 달라서 <b>어디에 무엇을 붙여 짓는지</b>가 전부예요. {ROUNDS}라운드가 끝나면 지도가 꽉 차고, 점수가 가장 높은 시장이 우승! 1~8인, 약 10~15분.
            모두가 <b>동시에</b> 진행하니 기다리는 시간이 없어요. 혼자서도 최고 점수에 도전할 수 있어요.
          </p>
        </section>

        <section>
          <h3 className={H3}>0. 처음이라면 이것만 기억하세요</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              <b>주사위를 누르고 → 빛나는 칸을 누르면</b> 건물이 지어져요. 이걸 두 번 하고 <b>🏗️ 건설 확정</b>.
            </li>
            <li>
              건물은 <b>이미 지은 건물 바로 옆(상하좌우)</b>에만 지을 수 있어요. 처음엔 한가운데 🏛️ 시청 옆부터!
            </li>
            <li>
              헷갈리면 <b>💡 추천</b> 버튼 — 봇이 고른 좋은 수를 보여줘요. 지도 칸을 누르면 그 칸이 왜 그 점수인지 설명해줘요.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>1. 라운드 진행 (모두 동시에)</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              🎲 주사위 {DICE}개가 굴러가요. 면은 {BUILDING_IDS.map((b) => BUILDINGS[b].emoji).join(" ")} 과 {WILD.emoji} {WILD.name}(아무 건물이나) — 6면이 같은 확률이에요.
            </li>
            <li>
              그중 <b>{PICKS}개</b>를 골라 하나씩 지어요. 두 번째 건물은 방금 지은 건물 옆이어도 돼요. 다른 사람과 같은 주사위를 골라도 괜찮아요 — 주사위는 모두의 것!
            </li>
            <li>
              <b>🏗️ 건설 확정</b>을 누르면 끝. 모두 확정하면 다음 라운드로 넘어가요. 제한 시간: 1~2라운드 {FIRST_ROUND_MS / 1000}초, 그 뒤 {ROUND_MS / 1000}초. 시간이 지나면 가장 점수가 좋은 자리에 자동으로 지어져요.
            </li>
          </ol>
          <p className="mt-2 text-xs text-white/60 light:text-slate-500">
            지도는 {SIZE * SIZE}칸 중 시청 1칸을 뺀 {SIZE * SIZE - 1}칸이라, {ROUNDS}라운드 × {PICKS}채로 딱 맞게 가득 차요. 빈칸이 남는 일은 없어요.
          </p>
        </section>

        <section>
          <h3 className={H3}>2. 건물 점수표 (게임이 끝났을 때 계산)</h3>
          <table className={TABLE}>
            <thead>
              <tr>
                <th>건물</th>
                <th>점수 내는 법</th>
              </tr>
            </thead>
            <tbody>
              {(["house", "park", "shop", "factory", "plaza", "hall"] as const).map((b) => (
                <tr key={b}>
                  <td className="whitespace-nowrap">
                    {BUILDINGS[b].emoji} {BUILDINGS[b].name}
                  </td>
                  <td>{BUILDINGS[b].rule}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-white/60 light:text-slate-500">
            &quot;옆&quot;은 언제나 <b>상하좌우 4칸</b>이에요(대각선은 아님). 점수는 게임 중에도 지도 위에 계속 표시돼요. 공원 덩어리 점수: {PARK_SCORES.slice(1).map((v, i) => `${i + 1}칸 ${v}`).join(" · ")}{" "}
            (6칸 이상은 {PARK_SCORES[PARK_SCORES.length - 1]}).
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-4">
            <Mini cells={["🌳", "🌳", "🏠", "🏠", "🌳", "🏠", "·", "·", "·"]} caption={"🌳 3칸이 이어짐 → 6점\n🏠 3채 모두 공원 옆 → 각 3점"} />
            <Mini cells={["🏠", "🏪", "🏠", "·", "⛲", "·", "·", "·", "·"]} caption={"🏪 옆 주택 2채 + ⛲ 번화가 2 → 4점"} />
            <Mini cells={["🏭", "🏭", "🏭", "·", "·", "·", "·", "·", "·"]} caption={"맨 윗줄(가장자리) 공장 3개\n공단 보너스로 각 3점 = 9점"} />
          </div>
        </section>

        <section>
          <h3 className={H3}>3. ⭐ 자유 면과 🔧 특례 허가</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <b>⭐ 자유</b> 면이 나오면 그 주사위로 <b>원하는 건물</b>을 지을 수 있어요.
            </li>
            <li>
              <b>🔧 특례 허가</b>: 한 사람당 {TUNING.permits}장. 고른 주사위 하나의 면을 원하는 건물로 바꿔요(라운드당 1장까지). 다 안 쓰고 끝나면 남은 1장당 +{TUNING.permitBonus}점 — 아껴둘지, 결정적인 순간에 쓸지 골라요.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>4. 공공 목표 (게임마다 {GOALS_PER_GAME}개 · 경쟁)</h3>
          <p>
            모두가 같은 목표 {GOALS_PER_GAME}개를 봐요. 라운드가 끝날 때 목표를 이룬 사람은 점수를 받아요: <b>가장 먼저 이룬 사람 +{TUNING.goalFirst}</b>(같은 라운드에 이룬 사람은 모두 1등), 그 뒤에 이룬 사람은 +{TUNING.goalLater}. 한 번 받은 목표 점수는 건물을 바꿔도 사라지지 않아요.
          </p>
          <ul className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2">
            {GOAL_IDS.map((g) => (
              <li key={g}>
                {GOALS[g].emoji} <b>{GOALS[g].name}</b> — {GOALS[g].desc}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. 게임 끝 · 승리</h3>
          <p>
            {ROUNDS}라운드가 끝나면 <b>건물 점수 + 목표 점수 + 남은 🔧 특례</b>를 더해요. 가장 높은 사람이 우승, 동점이면 목표 점수가 높은 사람. 혼자 할 때는 내 최고 점수를 깨는 게 목표예요(봇 평균은 약 75점).
          </p>
        </section>

        <section>
          <h3 className={H3}>6. 초보자 팁</h3>
          <div className="flex flex-col gap-1.5">
            <p className={TIP}>🏭 공장은 <b>가장자리에, 서로 붙여서</b>. 주택과는 멀리 — 주택 옆이면 그 주택이 −2점이에요.</p>
            <p className={TIP}>🌳 공원은 <b>한 덩어리로 키울수록</b> 점수가 폭발해요(4칸이면 10점). 공원 사이사이에 🏠 주택을 끼우면 주택도 +2!</p>
            <p className={TIP}>⛲ 광장은 <b>여러 종류에 둘러싸일 곳</b>에 미리 지어두세요. 🏪 상가는 주택 사이 + 시청·광장 옆이 명당이에요.</p>
            <p className={TIP}>빈칸이 줄어드는 후반엔 &quot;아무 데나&quot;가 아니라 &quot;남은 칸에 맞는 건물&quot;을 고르는 게 중요해요. 공공 목표 진행도는 화면 위 카드에 보여요.</p>
          </div>
        </section>
      </div>
    </Overlay>
  );
}
