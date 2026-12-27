"use client";

import { useState } from "react";
import Overlay from "@/components/Overlay";
import {
  CALL_MAX,
  CALL_MIN,
  CALL_STYLE_INFO,
  CORRECTION_AT_MS,
  DOOR_GRACE_MS,
  DOWN_GUARD_MS,
  DOWN_MS,
  HAT_INFO,
  HEAL_MS,
  HP_MAX,
  HURT_SPEED,
  INCIDENT_CHANCE,
  INCIDENT_FROM_ROUND,
  INCIDENT_INFO,
  LEAK_REVEAL_FRAC,
  LIVES,
  LIVES_MAX_ROUNDS,
  LOCK_MS,
  MAX_VOID_STREAK,
  MODE_INFO,
  PUNCH_CD_MS,
  PUSH_CD_MS,
  RUN_MS,
  SCORE_ROUNDS,
  WANDER_MAX_MS,
  WANDER_MIN_MS,
  WAVE_MS,
  WAVE_WARN_MS,
} from "./data";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500";
const LIST = "list-disc space-y-1.5 pl-4 text-white/70 light:text-slate-600";

type Tab = "basic" | "controls" | "boats" | "push" | "incidents" | "modes" | "score";
const TABS: { id: Tab; label: string }[] = [
  { id: "basic", label: "🛟 기본" },
  { id: "controls", label: "🎮 조작" },
  { id: "boats", label: "🔒 보트 규칙" },
  { id: "push", label: "👊 밀치기·공격" },
  { id: "incidents", label: "🚨 돌발 상황" },
  { id: "modes", label: "🏅 모드" },
  { id: "score", label: "🧮 순위·동점" },
];

const sec = (ms: number) => `${Math.round(ms / 100) / 10}초`;
const pct = (v: number) => `${Math.round(v * 100)}%`;

/** 게임 중 📖 버튼 — 전체 룰북(boardGameRule/딱맞춰타/딱맞춰타.md)의 앱 적용판 요약. */
export default function RulebookModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("basic");
  return (
    <Overlay title="📖 딱 맞춰 타! 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-4 text-sm text-white/80 light:text-slate-700">
        <div className="flex flex-wrap gap-1.5" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`rounded-full border px-3 py-1 text-xs font-bold ${tab === t.id ? "border-amber-400 bg-amber-500/20 text-amber-100 light:text-amber-800" : "border-white/15 text-white/60 light:border-slate-300 light:text-slate-600"}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "basic" && (
          <>
            <section>
              <h3 className={H3}>목표</h3>
              <p className="break-keep text-white/70 light:text-slate-600">
                폭풍 치는 유람선 갑판이에요. 음악이 멈추고 <b>“3명!”</b>처럼 인원을 부르면, 열린 구명보트에 <b>딱 그 인원</b>이 타야 살아남아요. 한 명이라도 많거나 모자라면 그 보트는 가라앉아요. 서바이벌(기본)에서는 마지막까지 남은 한 명이 우승이에요.
              </p>
            </section>
            <section>
              <h3 className={H3}>한 라운드의 흐름</h3>
              <ol className="list-decimal space-y-1.5 pl-4 text-white/70 light:text-slate-600">
                <li>
                  <b>🎵 산책</b> ({sec(WANDER_MIN_MS)}~{sec(WANDER_MAX_MS)}, 매번 무작위 · 늘 음악 마디 끝에서 멈춰요): 음악이 흘러요. 보트 문은 모두 닫혀 있고, 언제 부를지 몰라요. 가운데 <b>🎶 댄스 원</b>(굴뚝을 둘러싼 불빛 고리)에 서 있으면 흥 ⭐이 쌓여요.
                </li>
                <li>
                  <b>📢 호출</b>: 음악이 뚝 끊기고 뱃고동과 함께 인원({CALL_MIN}~{CALL_MAX}명)을 불러요. 숫자를 읽는 잠깐 동안 보트 위에 ⏳가 떠요 — 이때는 아직 못 타요.
                </li>
                <li>
                  <b>🏃 질주</b> (갑판 크기에 따라 {sec(RUN_MS.small)}~{sec(RUN_MS.large)}): 일부 보트의 문이 열려요(노란 번호표 🚪). 열린 보트에 정확히 그 인원이 들어가면 문이 잠겨요.
                </li>
                <li>
                  <b>⚖️ 판정</b>: 시간이 끝나거나 열린 보트가 모두 잠기면 판정해요. 살아남은 보트는 바다로 내려가고, 못 탄 사람은 바다에 풍덩!
                </li>
              </ol>
            </section>
            <section>
              <h3 className={H3}>몇 척이 열리나</h3>
              <ul className={LIST}>
                <li>
                  열리는 보트 수 × 부른 인원은 <b>항상 남은 사람 수보다 적어요</b>. 그래서 매 라운드 자리가 모자라요 — 다 잘 맞춰도 대략 4~5명 중 1명은 못 타요.
                </li>
                <li>바로 앞 라운드와 같은 숫자는 되도록 다시 부르지 않아요.</li>
                <li>
                  <b>🏁 결승</b>: 두 명만 남으면 “1명!” — 보트 한 척에 먼저 타는 사람이 우승이에요.
                </li>
              </ul>
            </section>
            <section>
              <h3 className={H3}>🐦 유령 갈매기 (탈락한 사람)</h3>
              <ul className={LIST}>
                <li>탈락하면 갑판 위를 나는 갈매기가 돼요. 몸은 없어서 보트 인원에 끼지 않아요.</li>
                <li>매 라운드 호출 순간부터 문이 열리고 3초 안에 “살아남을 보트”를 하나 골라요. 맞히면 갈매기 점수 +1 (결과 화면 🐦 예언가 상).</li>
                <li>갈매기 점수는 순위에는 들어가지 않아요 — 떨어진 뒤에도 끝까지 같이 즐기기 위한 거예요.</li>
              </ul>
            </section>
          </>
        )}

        {tab === "controls" && (
          <section className="flex flex-col gap-3">
            <div>
              <h3 className={H3}>키보드</h3>
              <ul className={LIST}>
                <li>👁️ 1인칭 이동: WASD(보는 쪽이 앞). 둘러보기: 화면을 눌러 마우스, 또는 Q/E · ←→</li>
                <li>🤚 밀치기: Space (K · Shift · 마우스 오른쪽) · 👊 공격: J/F (마우스 왼쪽) · 🩹 붕대: R/H</li>
                <li>V: 1인칭 ↔ 위에서 보기. 위에서 볼 때는 WASD와 방향키 모두 이동이에요.</li>
              </ul>
            </div>
            <div>
              <h3 className={H3}>터치</h3>
              <ul className={LIST}>
                <li>화면 왼쪽 아래 아무 곳이나 끌면 조이스틱이 생겨요.</li>
                <li>1인칭에서는 화면의 나머지 아무 곳이나 끌면 둘러봐요.</li>
                <li>오른쪽 아래 🤚 밀치기 · 👊 공격, 다치면 🩹 붕대 버튼이 나와요. 다시 쓸 수 있을 때까지 테두리가 차올라요.</li>
                <li>탈락하면 화면 아래에 보트 번호 버튼(🐦 예측)이 나와요.</li>
              </ul>
            </div>
            <div>
              <h3 className={H3}>화면 읽는 법</h3>
              <ul className={LIST}>
                <li>
                  🧭 왼쪽 위 방향 지도: <b>위쪽이 내가 보는 쪽</b>이에요. 흰 화살표가 나, 노란 원이 열린 보트, 초록이 잠긴 보트, 작은 점이 다른 사람이에요.
                </li>
                <li>화면 밖에 있는 열린 보트는 번호표가 왼쪽·오른쪽 끝에 ◀ ▶ 화살표와 거리(m)로 붙어요. 맞거나 밀리면 빨간 호가 어느 쪽인지 알려 줘요.</li>
                <li>사람마다 색과 함께 모양(● ▲ ■ ◆ ★ …)이 붙어서, 색을 구분하기 어려워도 알아볼 수 있어요. 내 머리 위에는 ▼ 표시.</li>
                <li>보트 번호표: 노랑 🚪 열림 · 초록 🔒 잠김(안전) · 파랑 🕳️ 구멍 · 회색 ✗ 가라앉음. 숫자는 “안에 있는 인원/부른 인원”, %는 잠금 게이지예요.</li>
                <li>2D(위에서 보기)에서는 보트 상태를 테두리 모양으로도 보여 줘요: 닫힘 ✕ · 열림 점선 · 잠김 굵은 실선.</li>
                <li>⚙️ 버튼에서 1인칭·위에서 3D·2D와 화질을 바꿀 수 있어요. 휴대폰은 자동으로 가벼운 화질이에요.</li>
                <li>잠기면 초록, 실패하면 빨강, 호출·정정은 노랑으로 화면 가장자리가 번쩍여요 — 소리를 꺼도 알 수 있어요.</li>
              </ul>
            </div>
          </section>
        )}

        {tab === "boats" && (
          <section className="flex flex-col gap-3">
            <div>
              <h3 className={H3}>🔒 잠금 — 살아남는 방법</h3>
              <ul className={LIST}>
                <li>
                  열린 보트 안 인원이 부른 숫자와 <b>딱 맞는 상태가 {sec(LOCK_MS)} 이어지면</b> 문이 잠겨요. 잠긴 보트 안 사람은 그 라운드 안전 확정!
                </li>
                <li>게이지가 차는 동안 누가 들어오거나 나가면 게이지가 처음부터 다시 시작해요 (“뚝” 소리).</li>
                <li>잠긴 보트는 문이 닫혀서 아무도 들어가거나 나올 수 없어요. 안에서는 밀치기도 못 해요.</li>
                <li>
                  시간이 끝나는 순간 아직 잠기지 않았더라도 <b>인원이 딱 맞는 열린 보트</b>에 있으면 살아요. 시계가 0이 된 뒤 {sec(DOOR_GRACE_MS)} 동안은 “🚪 문 닫히는 중” — 휴대폰·느린 인터넷의 입력이 방장에게 닿는 시간이라 그때까지 탄 것도 인정해요 (⏱ 아슬아슬).
                </li>
                <li>인원이 넘친 보트, 모자란 보트, 닫힌 보트 근처, 갑판 위 — 모두 실패예요.</li>
              </ul>
            </div>
            <div>
              <h3 className={H3}>보트 안에 있다는 기준</h3>
              <ul className={LIST}>
                <li>보트는 난간 밖에 붙은 동그란 구명정이에요. 몸 중심이 보트 바닥 원 안에 들어가야 “탔다”로 세요. 문턱에 걸쳐 있으면 안 탄 거예요.</li>
                <li>보트 문은 갑판 쪽으로 하나씩, 문 앞에 화살표가 있어요.</li>
              </ul>
            </div>
            <div>
              <h3 className={H3}>무효 라운드</h3>
              <ul className={LIST}>
                <li>서바이벌·목숨 모드에서 아무도 못 타면 그 라운드는 무효 — 아무도 탈락하지 않아요.</li>
                <li>무효가 {MAX_VOID_STREAK}번 연속이면 그 자리에서 끝내고, 흥 ⭐으로 순위를 정해요.</li>
              </ul>
            </div>
          </section>
        )}

        {tab === "push" && (
          <section className="flex flex-col gap-3">
            <div>
              <h3 className={H3}>👊 공격 · 🤕 부상 · 🩹 붕대</h3>
              <ul className={LIST}>
                <li>공격도 호출·질주 중에만. 바로 앞 한 사람을 때려 체력을 1 깎아요(체력 {HP_MAX}, {sec(PUNCH_CD_MS)}마다 한 번). 밀치기보다 덜 밀려나요.</li>
                <li>
                  체력이 0이 되면 {sec(DOWN_MS)} 넘어졌다가 <b>🤕 부상</b>으로 일어나요: 속도가 {pct(HURT_SPEED)}로 줄고 공격을 못 해요. 밀치기는 할 수 있어요. 일어난 뒤 {sec(DOWN_GUARD_MS)} 동안은 맞지 않아요.
                </li>
                <li>
                  <b>🩹 붕대</b>: 가만히 {sec(HEAL_MS)} 있으면 체력이 가득 차고 부상이 나아요. 움직이거나 맞거나 밀리면 취소돼요. 라운드가 바뀌면 모두 저절로 나아요.
                </li>
                <li>넘어진 사람도 보트 안에 있으면 한 명으로 세요 — 넘친 보트에서 눕히면 오히려 못 나가요. 밀어내야 해요!</li>
                <li>잠긴 보트 안 사람은 때릴 수 없고, 방 옵션에서 공격을 끌 수 있어요.</li>
              </ul>
            </div>
            <h3 className={H3}>🤚 밀치기</h3>
            <ul className={LIST}>
              <li>🤚 밀치기는 <b>호출·질주 중에만</b> 쓸 수 있어요. 산책 중에는 못 밀어요. 방 옵션에서 끌 수 있어요(그래도 몸끼리는 부딪혀요).</li>
              <li>바라보는 방향 앞쪽, 가까운 한 사람을 확 밀어요. 밀린 사람은 잠깐 💫 휘청이며 쭉 미끄러지고, 민 사람도 살짝 뒤로 밀려요.</li>
              <li>다시 쓰려면 {sec(PUSH_CD_MS)} 기다려야 해요. 헛손질해도 기다려요.</li>
              <li>넘친 보트에서 누군가를 밀어내 인원을 맞추는 게 핵심이에요. 보트 밖으로 밀어낸 횟수는 🤚 밀어내기 선수 상으로 남아요.</li>
              <li>잠긴 보트 안 사람은 문이 닫혀 있어서 밀 수 없어요. 일찍 맞춰 잠그는 게 가장 안전해요.</li>
            </ul>
          </section>
        )}

        {tab === "incidents" && (
          <section className="flex flex-col gap-3">
            <p className="break-keep text-white/70 light:text-slate-600">
              방 옵션 “돌발 상황”이 켜져 있으면 {INCIDENT_FROM_ROUND}라운드부터, 남은 사람이 4명 이상일 때 라운드마다 {pct(INCIDENT_CHANCE)} 확률로 아래 중 하나가 일어나요. 호출 때 배너로 먼저 알려 줘요.
            </p>
            <div>
              <h3 className={H3}>
                {INCIDENT_INFO.correction.emoji} {INCIDENT_INFO.correction.name}
              </h3>
              <p className="break-keep text-white/70 light:text-slate-600">문이 열리고 {sec(CORRECTION_AT_MS)} 뒤 “아니, ○명!”으로 숫자가 하나 늘거나 줄어요. 그때까지 잠긴 보트도 모두 다시 열리고 게이지가 처음부터예요. 정정되기 전에는 일찍 판정하지 않아요.</p>
            </div>
            <div>
              <h3 className={H3}>
                {INCIDENT_INFO.leaky.emoji} {INCIDENT_INFO.leaky.name}
              </h3>
              <p className="break-keep text-white/70 light:text-slate-600">
                보트가 한 척 더 열리지만 그중 하나는 구멍이 나 있어요. 거품이 올라오는 보트를 잘 보세요. 그 보트는 인원을 맞춰도 게이지가 {pct(LEAK_REVEAL_FRAC)}에서 펑 터지며 정체가 드러나요. 문은 열린 채라 빨리 나와 다른 보트로 가면 돼요. 끝까지 그 안에 있으면 실패예요.
              </p>
            </div>
            <div>
              <h3 className={H3}>
                {INCIDENT_INFO.wave.emoji} {INCIDENT_INFO.wave.name}
              </h3>
              <p className="break-keep text-white/70 light:text-slate-600">
                질주 중에 경고 화살표가 뜨고 {sec(WAVE_WARN_MS)} 뒤 갑판이 화살표 쪽으로 기울어 {sec(WAVE_MS)} 동안 모두 그쪽으로 미끄러져요. 보트 안 사람은 괜찮아요. 파도가 지나가기 전에는 일찍 판정하지 않아요.
              </p>
            </div>
            <div>
              <h3 className={H3}>
                {INCIDENT_INFO.hats.emoji} {INCIDENT_INFO.hats.name} (6명 이상)
              </h3>
              <p className="break-keep text-white/70 light:text-slate-600">
                남은 사람이 반반 {HAT_INFO[0].symbol} {HAT_INFO[0].name} / {HAT_INFO[1].symbol} {HAT_INFO[1].name}를 써요 (색·모양·이름표로 표시). 이 라운드는 <b>같은 모자끼리 딱 N명</b>이어야 잠기고 살아요. 열리는 보트 수는 같은 모자끼리 만들 수 있는 팀 수를 넘지 않아요.
              </p>
            </div>
          </section>
        )}

        {tab === "modes" && (
          <section className="flex flex-col gap-3">
            <div>
              <h3 className={H3}>
                {MODE_INFO.survival.emoji} {MODE_INFO.survival.name} (기본)
              </h3>
              <p className="break-keep text-white/70 light:text-slate-600">한 번 못 타면 바로 탈락. 마지막 한 명이 우승이에요. 8명이면 보통 5~6라운드, 2분 안팎.</p>
            </div>
            <div>
              <h3 className={H3}>
                {MODE_INFO.lives.emoji} {MODE_INFO.lives.name}
              </h3>
              <p className="break-keep text-white/70 light:text-slate-600">
                모두 목숨 {LIVES}개로 시작해요. 못 탈 때마다 하나씩 잃고 0개가 되면 탈락. 한 명만 남거나 {LIVES_MAX_ROUNDS}라운드가 끝나면 끝나요. 처음 하는 사람이 섞여 있을 때 좋아요.
              </p>
            </div>
            <div>
              <h3 className={H3}>
                {MODE_INFO.score.emoji} {MODE_INFO.score.name}
              </h3>
              <p className="break-keep text-white/70 light:text-slate-600">아무도 탈락하지 않고 {SCORE_ROUNDS}라운드를 해요. 살아남은 라운드마다 1점, 가장 많이 산 사람이 우승. 아무도 못 타도 무효 없이 모두 0점이에요.</p>
            </div>
            <div>
              <h3 className={H3}>인원 부르는 방식</h3>
              <ul className={LIST}>
                <li>
                  {CALL_STYLE_INFO.number.emoji} {CALL_STYLE_INFO.number.name} (기본): {CALL_STYLE_INFO.number.short}
                </li>
                <li>
                  {CALL_STYLE_INFO.horn.emoji} {CALL_STYLE_INFO.horn.name}: {CALL_STYLE_INFO.horn.short}. 다 울린 뒤에 문이 열려요.
                </li>
                <li>
                  {CALL_STYLE_INFO.math.emoji} {CALL_STYLE_INFO.math.name}: {CALL_STYLE_INFO.math.short}. 문이 열리면 답이 숫자로 바뀌어요.
                </li>
              </ul>
            </div>
          </section>
        )}

        {tab === "score" && (
          <section className="flex flex-col gap-3">
            <ul className={LIST}>
              <li>서바이벌: 늦게 탈락할수록 높은 순위. 같은 라운드에 함께 떨어지면 흥 ⭐(산책 중 댄스 원에 있던 시간)이 많은 사람이 위. 그래도 같으면 같은 등수.</li>
              <li>목숨 3개: 끝까지 남음 → 남은 목숨 → 늦게 탈락 → 살아남은 라운드 수 → 흥 ⭐ 순서.</li>
              <li>점수전: 살아남은 라운드 수 → 흥 ⭐ 순서.</li>
              <li>결과 화면 상: 🛟 생존왕 · 🚌 막차 장인(잠긴 보트에 마지막으로 탄 횟수) · 🤚 밀어내기 선수 · ⭐ 흥 부자 · ⏱ 아슬아슬(끝나기 1.5초 안에 타서 산 횟수) · 🐦 갈매기 예언가.</li>
              <li>나간 사람은 10초 뒤 AI가 대신 뛰고(🤖대신), 돌아오면 돌려받아요. 방장이 나가면 남은 사람 중 한 명이 판을 이어받아요.</li>
            </ul>
          </section>
        )}
      </div>
    </Overlay>
  );
}
