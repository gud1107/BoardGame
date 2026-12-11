"use client";

import Overlay from "@/components/Overlay";
import {
  BASKET_SIZE,
  BASKETS,
  COL_BONUS,
  COLOR_BONUS,
  COLOR_IDS,
  COLORS,
  COMMISSION_IDS,
  COMMISSIONS,
  COMMISSIONS_PER_GAME,
  FIRST_ROUND_MS,
  FLOOR_PENALTY,
  MAX_PLAYERS,
  MIN_PLAYERS,
  PER_COLOR,
  ROUND_CAP,
  ROW_BONUS,
  SIZE,
  THREAD_PENALTY,
  TURN_MS,
} from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-rose-300 light:text-rose-700";
const TIP = "rounded-xl border border-rose-300/30 bg-rose-300/10 light:border-rose-300 light:bg-rose-50 px-3 py-2 text-xs";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🧵 조각보 공방 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            오방색 천 조각을 바구니에서 골라 와 <span className={EM}>나만의 조각보</span>를 한 칸씩 꿰매는 퍼즐 게임이에요. 무엇을 가져올지만큼, <b>남에게 무엇을 남길지</b>도 중요해요. {MIN_PLAYERS}~{MAX_PLAYERS}인, 5라운드 안팎, 약 10~15분.
          </p>
        </section>

        <section>
          <h3 className={H3}>0. 처음이라면 이것만 기억하세요</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              내 차례: 바구니 하나(또는 가운데 자투리 상자)에서 <b>한 가지 색 천을 전부</b> 가져와요.
            </li>
            <li>
              가져온 천을 <b>바느질 줄</b> 하나에 올려요. 줄이 꽉 차면 그 줄의 조각보 가로줄에 <b>한 칸을 꿰매고</b> 점수를 받아요.
            </li>
            <li>
              줄에 안 들어가는 천은 <b>바닥</b>으로 떨어져 라운드 끝에 감점. 막히면 <b>💡 추천</b>.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>1. 구성</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              천 조각 5색 × {PER_COLOR}장:{" "}
              {COLOR_IDS.map((c) => (
                <span key={c} className="mr-2 whitespace-nowrap">
                  {COLORS[c].shape} {COLORS[c].full}
                </span>
              ))}
              — 색 말고 모양 기호(●▲■◆★)로도 구분돼요.
            </li>
            <li>
              바구니: 2인 {BASKETS[2]}개 · 3인 {BASKETS[3]}개 · 4인 {BASKETS[4]}개. 라운드마다 주머니에서 {BASKET_SIZE}장씩 채워요.
            </li>
            <li>
              내 판: 바느질 줄 {SIZE}개(1~{SIZE}칸 계단) · {SIZE}×{SIZE} 조각보 · 바닥 줄.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>2. 내 차례 진행</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              <b>가져오기</b>: 바구니 하나에서 한 색을 전부 가져오면 나머지 천은 가운데 <b>자투리 상자</b>로 가요. 또는 자투리 상자에서 한 색을 전부 가져와요.
            </li>
            <li>
              <b>🧵 실타래</b>: 그 라운드에 자투리 상자에서 처음 가져간 사람은 실타래를 받아 −{THREAD_PENALTY}점, 대신 <b>다음 라운드 첫 차례</b>가 돼요.
            </li>
            <li>
              <b>올리기</b>: 가져온 천을 바느질 줄 하나에 올려요(줄 n은 n칸). 한 줄에는 한 색만, 넘치는 천은 바닥으로. 바로 바닥에 내려놓아도 돼요.
            </li>
            <li>
              <b>✂️ 꿰매기</b>: 줄이 꽉 차는 순간 같은 번호의 조각보 가로줄에서 빈칸을 골라 한 장을 꿰매요. 남은 천은 버려지고 줄은 비워져요. 꿰맨 줄은 <b>그 라운드 동안 잠겨요</b>(줄마다 라운드당 한 번).
            </li>
            <li>
              시간: 한 차례 {TURN_MS / 1000}초(첫 라운드 {FIRST_ROUND_MS / 1000}초). 시간이 지나면 💡 추천대로 자동 진행해요.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>3. 꿰매기 규칙과 점수</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              조각보의 <b>같은 가로줄·같은 세로줄에는 같은 색이 한 번만</b> 들어가요. 그래서 그 줄에 이미 있는 색은 그 바느질 줄에 올릴 수도 없어요.
            </li>
            <li>
              꿰맨 칸 점수 = <b>1 + 위아래양옆 이미 채워진 칸 수</b> (최대 5).
            </li>
            <li>
              즉시 보너스: 가로줄 완성 +{ROW_BONUS} · 세로줄 완성 +{COL_BONUS} · 한 색 {SIZE}장 모두 꿰맴 +{COLOR_BONUS}.
            </li>
            <li>
              바닥 감점(라운드 끝, 1장째부터): {FLOOR_PENALTY.map((p) => `−${p}`).join(" ")} · 그 이상은 추가 감점 없음. 점수는 0 아래로 내려가지 않아요.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>4. 라운드 끝 · 게임 끝</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>바구니와 자투리 상자가 모두 비면 라운드 끝: 바닥 감점 → 잠긴 줄 풀기 → 바구니 다시 채우기. 덜 찬 바느질 줄은 다음 라운드로 그대로 이어져요(더는 들어갈 칸이 없는 줄은 풀려요).</li>
            <li>
              누군가 조각보 <b>가로줄 하나를 완성</b>하면 그 라운드까지만 하고 끝나요. 줄마다 라운드당 한 번만 꿰맬 수 있어서 <b>최소 5라운드</b>예요. ({ROUND_CAP}라운드가 끝나도 종료)
            </li>
            <li>
              <b>의뢰서 보너스</b>: 게임마다 아래 중 {COMMISSIONS_PER_GAME}장이 공개돼요. 끝날 때 조건을 채운 사람은 모두 받아요.
            </li>
          </ul>
          <ul className="mt-1 grid grid-cols-1 gap-1 text-xs sm:grid-cols-2">
            {COMMISSION_IDS.map((id) => (
              <li key={id} className="rounded-lg bg-white/5 light:bg-slate-100 px-2 py-1">
                {COMMISSIONS[id].emoji} <b>{COMMISSIONS[id].name}</b> +{COMMISSIONS[id].points} — {COMMISSIONS[id].desc}
              </li>
            ))}
          </ul>
          <p className="mt-1">점수가 가장 높은 사람 우승. 동점이면 완성한 가로줄이 많은 사람, 그래도 같으면 공동 순위.</p>
        </section>

        <div className={TIP}>
          💡 <b>초보 팁</b> — 가운데부터 꿰매면 이웃 점수가 쑥쑥 · 큰 바느질 줄(4·5칸)은 일찍 시작해야 채울 수 있어요 · 바닥 1~2장은 괜찮지만 3장부터 아파요 · 남이 꼭 필요한 색만 남기지 않게, 남는 천이 어디로 갈지도 보세요.
        </div>
      </div>
    </Overlay>
  );
}
