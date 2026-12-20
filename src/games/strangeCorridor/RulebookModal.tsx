"use client";

import { useState } from "react";
import Overlay from "@/components/Overlay";
import { BASE_POINTS, FLOORS, LOOK_MS, MINUTE_CHOICES, REVEAL_MS, SPEED_POINTS, STREAK_CAP, STREAK_STEP, STUDY_MS } from "./engine";
import { EXIT_SIGN, FLOOR_INFO } from "./escape";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500";
const LIST = "list-disc space-y-1.5 pl-4 text-white/70 light:text-slate-600";

type Tab = "escape" | "basic" | "round" | "anomaly" | "score" | "controls";
const TABS: { id: Tab; label: string }[] = [
  { id: "escape", label: "🏃 탈출 모드" },
  { id: "basic", label: "🔍 클래식" },
  { id: "round", label: "⏱️ 라운드" },
  { id: "anomaly", label: "🚨 이상 현상" },
  { id: "score", label: "🧮 점수" },
  { id: "controls", label: "🎮 조작" },
];

/** 게임 중 📖 버튼 — boardGameRule/이상한복도/이상한복도.md 의 앱 적용판. */
export default function RulebookModal({ onClose, classic = false }: { onClose: () => void; classic?: boolean }) {
  const [tab, setTab] = useState<Tab>(classic ? "basic" : "escape");
  return (
    <Overlay title="📖 이상한 복도 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-4 text-sm text-white/80 light:text-slate-700">
        <div className="flex flex-wrap gap-1.5" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`rounded-full border px-3 py-1 text-xs font-bold ${tab === t.id ? "border-emerald-400 bg-emerald-500/20 text-emerald-100 light:text-emerald-800" : "border-white/15 text-white/60 light:border-slate-300 light:text-slate-600"}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "escape" && (
          <>
            <section>
              <h3 className={H3}>목표</h3>
              <p className="break-keep text-white/70 light:text-slate-600">
                끝없이 이어지는 밤의 건물에서 <b>출구 {EXIT_SIGN}</b>까지 가면 탈출이에요. 복도는 원래 모습 그대로이거나, <b>딱 한 곳</b>이 이상해져 있어요. 각자 자기 속도로 걷는 레이스 — 가장 먼저 빠져나간 사람이 1등이에요.
              </p>
            </section>
            <section>
              <h3 className={H3}>판단 = 이동</h3>
              <ul className={LIST}>
                <li>
                  <b>🚨 달라진 곳이 있다</b> → 뒤쪽 문으로 <b>◀ 되돌아가기</b>
                </li>
                <li>
                  <b>✅ 아무것도 없다</b> → 복도 끝 <b>▶ 다음 복도</b>, 또는 <b>▲▼ 계단</b>으로 다른 층
                </li>
                <li>맞히면 입구에 걸린 노란 표지판의 출구 번호가 올라가고, 틀리면 떨어져요. 지난 복도가 실제로 어땠는지는 다음 복도에서 바로 알려줘요.</li>
                <li>문·계단으로 직접 걸어 들어가거나, 🎯 화면 가운데 조준점을 문에 맞추고 클릭(또는 E), 아래 버튼을 눌러도 돼요.</li>
              </ul>
            </section>
            <section>
              <h3 className={H3}>층 고르기 (계단은 &ldquo;이상 없음&rdquo;일 때만)</h3>
              <ul className={LIST}>
                {FLOORS.map((f) => (
                  <li key={f}>
                    {FLOOR_INFO[f].icon} <b>{FLOOR_INFO[f].name}</b> ({FLOOR_INFO[f].tag}) — 맞히면 +{FLOOR_INFO[f].gain} · {FLOOR_INFO[f].risk}
                    {f === "2F" ? " · 미세한 변화(위치·기울기)가 많아요" : f === "B1" ? " · 어둡고(🔦 손전등) 무서운 일이 자주 생겨요" : " · 알아보기 쉬운 변화 위주"}
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h3 className={H3}>기준 복도</h3>
              <ul className={LIST}>
                <li>처음 시작할 때, 출구 0으로 떨어진 뒤, 처음 가 보는 층의 첫 복도는 <b>기준 복도</b>예요 — 이상현상이 절대 없고 점수도 없어요. 원래 모습을 외우는 시간이에요.</li>
                <li>기준 복도에서는 뒤로 갈 수 없어요(🔒). 앞이나 계단으로 출발하세요.</li>
              </ul>
            </section>
            <section>
              <h3 className={H3}>시간과 순위</h3>
              <ul className={LIST}>
                <li>제한 시간 {MINUTE_CHOICES.join("·")}분 중 방장이 골라요. 모두 탈출하거나 시간이 끝나면 게임 끝.</li>
                <li>순위: 탈출한 순서 → 최고 출구 번호 → 지금 출구 번호 → 실수가 적은 순.</li>
                <li>먼저 탈출하면 아직 걷는 사람의 복도를 골라 관전할 수 있어요.</li>
              </ul>
            </section>
          </>
        )}

        {tab === "basic" && (
          <section>
            <h3 className={H3}>목표</h3>
            <p className="break-keep text-white/70 light:text-slate-600">
              한밤의 같은 복도를 몇 번이고 걸어요. 처음엔 <b>평범한 복도</b>를 외우고, 그다음부터는 걸을 때마다 복도가 그대로일 수도, <b>딱 한 곳</b>이 이상해져 있을 수도 있어요. 모두 동시에 답해요 — 이상한 곳을 직접 누르거나, &ldquo;이상 없음&rdquo;. 빨리, 연달아 맞힐수록 점수가 커요. 1~8명, 혼자서도 OK.
            </p>
          </section>
        )}

        {tab === "round" && (
          <section>
            <h3 className={H3}>라운드 진행</h3>
            <ul className={LIST}>
              <li>
                <b>기억하기</b>({STUDY_MS / 1000}초): 이상이 없는 원래 복도. 모두 &ldquo;다 외웠어요&rdquo;를 누르면 바로 시작해요.
              </li>
              <li>
                <b>복도 걷기</b>({LOOK_MS / 1000}초 × 8 또는 12번): 복도 안을 자유롭게 걸어 다니며 살펴봐요(매 복도 입구에서 출발). 모두 답하거나 시간이 끝나면 정답 공개.
              </li>
              <li>
                <b>정답 공개</b>({REVEAL_MS / 1000}초): 바뀐 곳이 빨갛게 깜빡이고, 누가 맞혔는지 보여줘요.
              </li>
              <li>
                <b>🛗 건물 이동</b>: 4번 걸을 때마다 다른 건물(오피스·병원·학교·호텔)의 새 복도로 옮겨가요 — 8번이면 2곳, 12번이면 3곳. 옮길 때마다 새 복도를 다시 <b>기억하기</b>부터 해요.
              </li>
              <li>이상한 복도는 약 65%. 평범한 복도는 한 판에 최소 2번 나오고, 3번 연속으로는 나오지 않아요.</li>
            </ul>
          </section>
        )}

        {tab === "anomaly" && (
          <section>
            <h3 className={H3}>이상 현상의 종류</h3>
            <ul className={LIST}>
              <li>사라짐 · 색 바뀜 · 커짐 · 그림/글자 바뀜(문 번호, 그림, 포스터, 창밖, 비상구 표지) · 원래 없던 것(손자국, 발자국, 사람 그림자)</li>
              <li>
                <b>어려움</b>에서만: 자리가 옮겨짐 · 기울어짐.
              </li>
              <li>사라진 것을 고르려면 <b>그게 있던 자리</b>를 누르세요.</li>
              <li>🫣 공포 연출(방 설정)을 끄면 사람 그림자가 나오지 않고, 틀려도 화면이 붉게 깜빡이지 않아요.</li>
              <li>뒤로 갈수록 불이 어두워지고 한 등이 깜빡여요 — 깜빡임 자체는 이상 현상이 아니에요.</li>
            </ul>
          </section>
        )}

        {tab === "score" && (
          <section>
            <h3 className={H3}>점수</h3>
            <ul className={LIST}>
              <li>
                맞히면 {BASE_POINTS}점 + 속도 보너스(바로 답하면 {SPEED_POINTS}, 시간이 다 되면 0) + 연속 보너스(앞서 연달아 맞힌 수 × {STREAK_STEP}, 최대 {STREAK_CAP}).
              </li>
              <li>틀리거나 시간 안에 답하지 못하면 0점, 연속 기록이 끊겨요.</li>
              <li>최종 점수가 높은 순, 같으면 맞힌 수가 많은 순.</li>
            </ul>
          </section>
        )}

        {tab === "controls" && (
          <section>
            <h3 className={H3}>조작</h3>
            <ul className={LIST}>
              <li>🧊 3D: 조이스틱(휴대폰, 끝까지 밀면 달리기)·WASD/방향키(PC, Shift 달리기)로 걷고, Space·점프 버튼으로 점프, R로 뒤돌기, 바닥을 누르면 그곳까지 걸어가요. 드래그(PC는 우클릭으로 마우스 시점 고정, ESC 해제 · 휠 줌)로 둘러보기(기본은 내 캐릭터 어깨 너머 3인칭, 왼쪽 위 버튼으로 👁️ 1인칭), 좌우로 걸으면 시점도 그쪽으로 돌아가요(마우스 고정 중엔 제외). <b>🎯 화면 가운데 조준점</b>이 가리키는 물건은 노랗게 빛나고 이름표가 떠요 — 마우스 위치와 상관없이 <b>클릭 또는 E</b>로 그것을 지목해요(휴대폰은 🎯 지목 버튼, 물건을 직접 눌러도 OK). 지목하면 내 캐릭터가 먼저 손을 뻗어 만지고, 👆 손가락이 톡 누르고 ✔ 체크를 남겨요 → &ldquo;🚨 여기가 이상해요&rdquo;로 확정. 🖼️ 2D 원근 그림으로도 같은 복도를 볼 수 있어요.</li>
              <li>키보드: N = 이상 없음, Enter = 고른 곳으로 확정.</li>
              <li>자리는 색 + 모양(●◆▲■★✚⬟✦)으로 구분해요. 소리로 알리는 정답·오답은 화면 문구로도 나와요.</li>
            </ul>
          </section>
        )}
      </div>
    </Overlay>
  );
}
