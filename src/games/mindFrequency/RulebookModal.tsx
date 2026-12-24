"use client";

import Overlay from "@/components/Overlay";
import { ALL_TUNED_BONUS, BOOST_MISS_PENALTY, CLUE_SECONDS, DEFAULT_OPTIONS, LAPS, MAX_PLAYERS, MIN_PLAYERS, MISS_ZONE, REVEAL_MS, TARGET_MAX, TARGET_MIN, TUNE_SECONDS, ZONES } from "./engine";
import { CLUE_MAX, META_WORDS, SPECTRUM_COUNT } from "./spectrums";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="📻 마음 주파수 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            {MIN_PLAYERS}~{MAX_PLAYERS}명이 즐기는 <span className={EM}>감 맞히기 파티 게임</span>. 이번 라운드의 🎙 <b>DJ</b>만 라디오 다이얼 위 <b>비밀 주파수</b>를 보고, 양 끝이 정해진 채널에 맞춰 <b>단어 하나</b>를 사연으로 보내요. 나머지 청취자는 <b>각자 몰래</b> 바늘을 돌려 그 주파수를 맞혀요. 모두 같은 횟수만큼 DJ를 하면 끝, 총점 1등이 승리! 약 8~20분.
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 준비</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              다이얼은 0~100칸(화면엔 88.0~108.0 MHz). 채널 카드 {SPECTRUM_COUNT}장 — 왼쪽 끝이 0, 오른쪽 끝이 100이에요. 예: ❄️ 차가운 ↔ 뜨거운 🔥
            </li>
            <li>
              첫 DJ는 무작위, 이후 자리 순서대로. <b>총 라운드 = 인원 × 바퀴 수</b>({LAPS.join("·")}바퀴, 기본 {DEFAULT_OPTIONS.laps}).
            </li>
            <li>
              모두 0점에서 시작하고, 🎯 <b>확신 칩</b>을 바퀴 수만큼 받아요.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>2. 🎙 DJ 단계 (기본 {DEFAULT_OPTIONS.clueSeconds}초)</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              DJ에게만 채널 카드 <b>2장</b>과 비밀 주파수({TARGET_MIN}~{TARGET_MAX}칸 중 무작위)가 보여요. 다이얼엔 점수 띠도 함께 보여요.
            </li>
            <li>카드 하나를 고르고, 그 채널에서 비밀 주파수쯤에 놓일 사연을 보내요. 고르지 않은 카드는 덱 아래로.</li>
            <li>
              사연 규칙: {CLUE_MAX}자 이내 · <b>숫자 금지</b> · 고른 카드의 <b>양 끝 말 금지</b>(세 글자 이상이면 앞 두 글자, 예: 뜨거운 → &quot;뜨거&quot;) · 위치를 가리키는 말 금지({META_WORDS.slice(0, 8).join(", ")} 등) · 욕설 금지.
            </li>
            <li>
              시간이 다 되면 <b>자동 송출</b>(가까운 기본 단어)로 라운드는 진행되고, 그 라운드 DJ 점수는 0점. 제한 시간은 방에서 {CLUE_SECONDS.join("/")}초.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>3. 🎧 튜닝 단계 (기본 {DEFAULT_OPTIONS.tuneSeconds}초)</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>채널과 사연이 공개돼요. 청취자는 각자 다이얼을 끌거나 눌러(◀▶로 미세 조정) 바늘을 맞추고 🔒 확정해요.</li>
            <li>남의 바늘은 공개 전까지 안 보이고, 누가 확정했는지만 보여요. 한 번 확정하면 못 바꿔요.</li>
            <li>
              확정할 때 🎯 확신 칩을 걸 수 있어요: 점수 <b>×2</b>, 대신 0점이면 <b>−{BOOST_MISS_PENALTY}</b>.
            </li>
            <li>
              모두 확정하면 바로 공개. 시간({TUNE_SECONDS.join("/")}초) 안에 확정 못 하면 그 라운드 0점(칩은 남아요).
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>4. 📡 공개 · 점수</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-white/60 light:text-slate-500">
                <tr>
                  <th className="py-1 pr-2">바늘과 정답 거리</th>
                  <th className="py-1 pr-2">구역</th>
                  <th className="py-1">점수</th>
                </tr>
              </thead>
              <tbody>
                {ZONES.map((z, i) => (
                  <tr key={z.points} className="border-t border-white/10 light:border-slate-200">
                    <td className="py-1 pr-2">
                      {i === 0 ? 0 : ZONES[i - 1].maxDist + 1}~{z.maxDist}칸
                    </td>
                    <td className="py-1 pr-2">
                      {z.icon} {z.label}
                    </td>
                    <td className="py-1 font-bold">{z.points}</td>
                  </tr>
                ))}
                <tr className="border-t border-white/10 light:border-slate-200">
                  <td className="py-1 pr-2">{ZONES[ZONES.length - 1].maxDist + 1}칸 이상</td>
                  <td className="py-1 pr-2">
                    {MISS_ZONE.icon} {MISS_ZONE.label}
                  </td>
                  <td className="py-1 font-bold">0</td>
                </tr>
              </tbody>
            </table>
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              <b>DJ 점수</b> = 확정한 청취자들 기본 점수(확신 칩 전)의 <b>평균을 반올림</b> + 모든 청취자가 2점 이상이면 📶 <b>전원 수신 +{ALL_TUNED_BONUS}</b>.
            </li>
            <li>총점은 0점 아래로 내려가지 않아요. 공개는 {REVEAL_MS / 1000}초 동안 보여 주고 다음 라운드로.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. 게임 끝 · 동점</h3>
          <p>마지막 라운드가 끝나면 총점 1등이 승리. 동점이면 ① 📡 완벽 수신 횟수 ② DJ로 얻은 점수 ③ 바늘 오차 합(작을수록 위, 시간 초과는 50칸) 순으로 가리고, 그래도 같으면 공동 순위.</p>
        </section>

        <section>
          <h3 className={H3}>6. 요령</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>DJ: 나만 아는 단어보다 <b>모두가 비슷하게 떠올릴</b> 단어가 점수가 커요(평균 + 전원 수신).</li>
            <li>두 카드 중 비밀 주파수 근처에 딱 맞는 단어가 떠오르는 쪽을 고르세요. 막히면 💡 힌트.</li>
            <li>청취자: 확신 칩은 사연이 확 와닿을 때! 남은 청취 라운드가 칩 수와 같아지면 아끼지 말고 쓰세요.</li>
            <li>공개 전에 채팅으로 위치를 말하는 건 반칙이에요 🤫</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>7. 온라인 · 봇</h3>
          <p>
            서버 판정이 켜진 방에서는 비밀 주파수가 DJ가 아닌 사람의 기기에 오지 않고, 남의 바늘도 공개 전엔 오지 않아요. 연속 2번 시간 초과하거나 연결이 끊기면 투표로 AI 봇이 대신 플레이해요. 봇은 채널마다 단어 사전을 갖고 있어서, 사전에 없는 사연은 비슷한 단어로 짐작하거나 감으로 찍어요(DJ 화면이 알려 줘요).
          </p>
        </section>
      </div>
    </Overlay>
  );
}
