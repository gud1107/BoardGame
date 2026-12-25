"use client";

import Overlay from "@/components/Overlay";
import { CARD_COUNT, CLUE_MAX } from "./cards";
import { ALL_OR_NONE_POINTS, DECOY_VOTE_POINTS, DEFAULT_OPTIONS, FINDER_POINTS, HAND_SIZE, LAPS, MAX_PLAYERS, MIN_PLAYERS, PICK_SECONDS, STORY_SECONDS, TELLER_POINTS, VOTE_SECONDS } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🎴 꿈결 화첩 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            {MIN_PLAYERS}~{MAX_PLAYERS}명이 즐기는 <span className={EM}>그림 카드 이야기 파티 게임</span>. 이번 라운드의 🌙 <b>이야기꾼</b>이 꿈 카드 한 장을 몰래 고르고 <b>한 줄 이야기</b>를 들려줘요. 나머지는 그 이야기에 어울리는 내 카드를 몰래 섞어 넣고, 섞인 카드 속에서 이야기꾼의 카드를 찾아요. <b>너무 뻔해도, 너무 어려워도</b> 이야기꾼은 0점! 약 15~40분.
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 준비</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              꿈 카드 {CARD_COUNT}장(배경 + 주인공 + 소품 + 변형으로 그린 그림)을 섞어 모두에게 <b>{HAND_SIZE}장</b>씩 나눠 줘요.
            </li>
            <li>
              첫 이야기꾼은 무작위, 이후 자리 순서대로. <b>총 라운드 = 인원 × 바퀴 수</b>({LAPS.join("·")}바퀴, 기본 {DEFAULT_OPTIONS.laps}). 모두 같은 횟수만큼 이야기꾼이 돼요.
            </li>
            <li>
              모두 🔄 <b>꿈 바꾸기</b> 토큰을 바퀴 수만큼 받아요. 카드 1장을 버리고 새로 1장 뽑을 수 있어요.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>2. 🌙 이야기 단계 (기본 {DEFAULT_OPTIONS.storySeconds}초)</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>이야기꾼은 손패 중 1장을 몰래 고르고, 그 카드에 대한 한 줄 이야기(1~{CLUE_MAX}자)를 써서 📡 들려주기를 눌러요.</li>
            <li>단어 하나, 문장, 의성어, 노래 제목, 속담… 뭐든 돼요. 욕설만 안 돼요.</li>
            <li>
              봇이 함께라면 이야기 칸 아래에 <b>🤖 봇이 아는 말인지</b> 알려 줘요. 봇이 모르는 말이면 봇은 거의 아무 카드나 찍어요.
            </li>
            <li>
              시간이 다 되면 무작위 카드와 그 카드의 기본 단어로 <b>자동 이야기</b>가 나가고, 그 라운드 이야기꾼은 0점. 제한 시간은 방에서 {STORY_SECONDS.join("/")}초.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>3. 🖌 덧칠 단계 (기본 {DEFAULT_OPTIONS.pickSeconds}초)</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              이야기꾼이 아닌 사람은 이야기에 가장 어울리는 내 카드를 몰래 <b>1장</b> 내요(<b>3인전은 2장</b>). 이야기꾼의 카드로 착각하게 할수록 좋아요.
            </li>
            <li>내기 전에 🔄 꿈 바꾸기로 고른 카드를 바꿀 수 있어요(토큰이 남은 만큼, 한 번에 1장).</li>
            <li>누가 냈는지만 보이고 무엇을 냈는지는 안 보여요. 한 번 내면 못 바꿔요.</li>
            <li>시간({PICK_SECONDS.join("/")}초) 안에 안 내면 손패에서 무작위로 자동 제출돼요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>4. 🔎 찾기 단계 (기본 {DEFAULT_OPTIONS.voteSeconds}초)</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>이야기꾼의 카드와 덧칠한 카드가 섞여 1번부터 번호를 달고 펼쳐져요(4인 4장, 8인 8장). <b>3인전은 덱의 🌫 꿈 더미 카드 1장을 더 섞어 6장</b> — 꿈 더미에 간 표는 못 찾음이고 점수 없음.</li>
            <li>
              이야기꾼이 아닌 사람은 이야기꾼의 카드라고 생각하는 1장에 몰래 투표해요. <b>내 카드에는 투표할 수 없어요.</b> 이야기꾼은 투표하지 않아요.
            </li>
            <li>시간({VOTE_SECONDS.join("/")}초) 안에 투표하지 않으면 투표 없음(찾기 점수 없음).</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. ✨ 펼치기 · 점수</h3>
          <p className="mb-2">카드 주인이 하나씩 밝혀지고, 표가 내려앉은 뒤 이야기꾼의 카드가 빛나요.</p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-white/50 light:text-slate-500">
                <tr>
                  <th className="py-1 pr-2">경우</th>
                  <th className="py-1 pr-2">이야기꾼</th>
                  <th className="py-1 pr-2">나머지</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10 light:divide-slate-200">
                <tr>
                  <td className="py-1 pr-2">✨ 몇 명만 찾음</td>
                  <td className={`py-1 pr-2 font-bold ${EM}`}>+{TELLER_POINTS}</td>
                  <td className="py-1 pr-2">찾은 사람 +{FINDER_POINTS}</td>
                </tr>
                <tr>
                  <td className="py-1 pr-2">🙈 모두 찾음</td>
                  <td className="py-1 pr-2">0</td>
                  <td className="py-1 pr-2">모두 +{ALL_OR_NONE_POINTS}</td>
                </tr>
                <tr>
                  <td className="py-1 pr-2">🌫 아무도 못 찾음</td>
                  <td className="py-1 pr-2">0</td>
                  <td className="py-1 pr-2">모두 +{ALL_OR_NONE_POINTS}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              그리고 이야기꾼이 아닌 사람은 <b>내 카드가 받은 표 1표당 +{DECOY_VOTE_POINTS}</b>(3인전은 내 2장이 받은 표 합).
            </li>
            <li>“모두 찾음 / 아무도 못 찾음”은 투표한 사람 기준. 투표 안 한 사람도 +{ALL_OR_NONE_POINTS}는 받아요.</li>
            <li>자동 이야기 라운드의 이야기꾼은 0점. 아무도 투표하지 않으면 그 라운드는 점수 없음.</li>
            <li>펼친 뒤 탁자 카드는 버림 더미로 가고, 모두 손패를 {HAND_SIZE}장으로 채워요(덱이 비면 버림 더미를 섞어요).</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>6. 끝 · 승리</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>총 라운드를 마치면 총점 1등 승리.</li>
            <li>동점이면 🔎 찾은 횟수 → 🎭 받은 표 → 🌙 이야기꾼 점수 순, 그래도 같으면 공동 순위.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>7. 팁 · 약속</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>그림 전체보다 <b>일부·느낌·비유</b>를 말해 보세요. “고래”보다 “잠 못 드는 밤”.</li>
            <li>🔍를 누르면 카드를 크게 볼 수 있어요. 탁자 카드는 번호로 불러요.</li>
            <li>채팅으로 “내 카드는 파란 거야”처럼 알려 주지 않기가 약속이에요.</li>
            <li>🔒 서버 판정: 남의 손패, 공개 전 이야기꾼 카드, 누가 무엇을 냈고 어디에 투표했는지는 개발자 도구로도 볼 수 없어요.</li>
          </ul>
        </section>
      </div>
    </Overlay>
  );
}
