"use client";

import Overlay from "@/components/Overlay";
import { BOMB_GIFT, CLUE_SECONDS, DEFAULT_OPTIONS, GUESS_SECONDS, MAX_NUMBER, MAX_PLAYERS, MAX_TURNS, MIN_PLAYERS } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🕵️ 암호 단어 작전 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            ☀️ 해 팀과 🌙 달 팀의 단어 첩보전. 단어 25개 중 어느 것이 우리 요원인지는 팀마다 한 명, <span className={EM}>🕵️ 암호관</span>만 알아요. 암호관이 <b>단어 하나 + 숫자</b>로 힌트를 주면 팀원들이 투표로 단어를 열어요. 우리 요원을 먼저 모두 찾는 팀이 승리. {MIN_PLAYERS}~{MAX_PLAYERS}명, 빈자리는 AI 봇.
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 팀과 카드</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>홀수 번 자리는 ☀️ 해 팀, 짝수 번 자리는 🌙 달 팀(1번부터 번갈아). 팀마다 암호관 1명, 나머지는 요원.</li>
            <li>먼저 시작하는 팀(무작위)의 요원 카드 9장, 다른 팀 8장. 먼저 하는 대신 한 장 더 찾아야 해요.</li>
            <li>🗝️ <b>열쇠</b> 1장: 먼저 연 팀의 요원 한 명으로 쳐요(남은 요원 −1). 열어도 차례가 계속돼요.</li>
            <li>💣 <b>폭탄</b> 1장: 연 팀은 차례가 끝나고, 상대 팀의 요원 {BOMB_GIFT}명이 저절로 공개돼요(상대에게 선물).</li>
            <li>👤 <b>시민</b> 6장: 열면 차례가 끝나요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>2. 차례</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              암호관이 <b>한 단어</b>와 <b>숫자(1~{MAX_NUMBER})</b>를 보내요. 예: “바다 3” = 바다와 관련된 우리 요원이 3명. 제한 시간 기본 {DEFAULT_OPTIONS.clueSeconds}초(방에서 {CLUE_SECONDS.join("/")}초), 시간이 다 되면 자동 힌트가 나가요.
            </li>
            <li>
              요원들은 단어를 눌러 투표해요. 요원 <b>과반</b>이 같은 단어를 고르면 열려요(요원 1명이면 바로). 봇 팀원은 사람이 먼저 고른 단어에 표를 보태요.
            </li>
            <li>우리 요원이나 🗝️ 열쇠면 계속, 최대 <b>숫자 + 1번</b>까지 열 수 있어요. 시민·상대 요원·💣이면 차례 끝.</li>
            <li>
              ✋ <b>그만</b>에 과반이 투표하면 차례를 넘겨요. 한 번 열 때마다 시간이 다시 차요(기본 {DEFAULT_OPTIONS.guessSeconds}초, {GUESS_SECONDS.join("/")}초).
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>3. 힌트 규칙</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>띄어쓰기 없는 한 단어(한글·영문). 숫자·기호는 안 돼요.</li>
            <li>아직 열리지 않은 판 위 단어와 같거나, 그 단어를 품거나(판에 “고래”가 있으면 “고래상어” 금지), 그 단어 안에 들어가는 말은 못 써요.</li>
            <li>암호관은 게임 중 채팅을 못 해요. 정답 지도는 암호관 두 명의 화면에만 보여요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>4. 승리</h3>
          <p>
            찾아야 할 요원이 0이 되는 순간 그 팀 승리 — 상대가 실수로 우리 요원을 열어 줘도, 💣 선물로 채워져도 마찬가지예요. {MAX_TURNS}턴이 지나면 남은 요원이 적은 팀이 이겨요(같으면 나중에 시작한 팀).
          </p>
        </section>

        <section>
          <h3 className={H3}>5. 봇과 힌트</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>봇은 약 100개 주제(바다, 겨울, 빨강, 동화…)와 판 단어 사이의 연상으로 힌트를 주고 알아들어요.</li>
            <li>봇 팀원과 할 때 힌트 칸 아래에 봇이 그 힌트를 아는지 표시돼요. 💡 추천은 봇이라면 줄 만한 안전한 힌트예요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>6. 온라인 공정성</h3>
          <p>서버 판정이 켜진 방에서는 정답 지도가 암호관이 아닌 사람의 기기에 아예 오지 않아요. 암호관이 연속 2번 시간 초과하거나 연결이 끊기면 투표로 AI 봇이 대신해요.</p>
        </section>
      </div>
    </Overlay>
  );
}
