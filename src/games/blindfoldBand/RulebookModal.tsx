"use client";

import Overlay from "@/components/Overlay";
import { COPIES, MAX_CUES, MAX_PLAYERS, MIN_PLAYERS, MODES, NUMS, PART_IDS, PARTS, TURN_SECONDS } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-indigo-300 light:text-indigo-700";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🎼 눈 가린 악단 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            {MIN_PLAYERS}~{MAX_PLAYERS}명이 한 팀이 되는 협동 카드 게임. 모두 악보 카드를 <span className={EM}>바깥쪽으로 들고 있어서, 동료의 카드는 다 보이는데 내 카드만 안 보여요.</span> 다섯 파트를 1→5 순서로 무대에 올려 최대한 높은 점수(최대 25점)를 함께 노려요. 약 15~25분.
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 카드 (50장)</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              다섯 파트: {PART_IDS.map((p) => `${PARTS[p].emoji} ${PARTS[p].name}(${PARTS[p].shape})`).join(" · ")} — 색깔뿐 아니라 이모지와 모양으로도 구분돼요.
            </li>
            <li>
              파트마다 번호 1~5: {NUMS.map((n) => `${n}번 ${COPIES[n]}장`).join(" · ")}. <b>5번은 딱 한 장</b>이라 버리면 그 파트는 끝까지 완성할 수 없어요.
            </li>
            <li>손패: 2~3명이면 5장, 4~5명이면 4장. 남은 카드는 뒤집힌 악보 더미가 돼요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>2. 내 차례 — 셋 중 하나</h3>
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>
              <b>🎫 단서 주기</b> (단서 토큰 1개 사용): 동료 한 명을 골라 <b>파트 하나</b> 또는 <b>번호 하나</b>를 알려 줘요. 그 동료의 손에서 해당하는 카드가 <b>전부</b> 표시돼요 (해당 카드가 한 장도 없는 단서는 줄 수 없어요). 받은 사람의 카드 아래에 아는 정보가 계속 남아요.
            </li>
            <li>
              <b>🗑 넘기기</b>: 내 카드 한 장을 버리고 단서 토큰을 1개 돌려받아요 (최대 {MAX_CUES}개 — 가득 차 있으면 넘길 수 없어요). 새 카드를 한 장 뽑아요.
            </li>
            <li>
              <b>🎵 연주하기</b>: 내 카드 한 장을 내요. 그 파트의 다음 번호(처음엔 1)면 무대에 올라가고, 아니면 <b>💥 삑사리</b> — 카드는 버려지고 삑사리가 1번 쌓여요. 새 카드를 한 장 뽑아요. 파트의 5번까지 완성하면 박수와 함께 단서 토큰 +1!
            </li>
          </ol>
          <p className="mt-1.5 text-[12px] text-white/60 light:text-slate-500">
            제한 시간(방에서 {TURN_SECONDS.join("/")}초)이 지나면 가장 오래된 단서 없는 카드를 넘기고, 단서가 가득 차 있으면 다음 사람의 가장 새 카드 번호를 알려 줘요.
          </p>
        </section>

        <section>
          <h3 className={H3}>3. 공연이 끝나는 때</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>삑사리가 한도에 닿으면 즉시 중단 — 그때까지 무대에 올린 점수는 그대로 남아요.</li>
            <li>악보 더미가 바닥나면 그다음 사람부터 한 바퀴 — 마지막 카드를 뽑은 사람까지 모두 한 턴씩 더 하고 끝 (🔔 마지막 소절).</li>
            <li>다섯 파트를 모두 5까지 올리면 그 즉시 25점 만점!</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>4. 난이도 · 성공 기준</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              {MODES.rehearsal.label}: {MODES.rehearsal.hint} (처음이라면 추천)
            </li>
            <li>
              {MODES.concert.label}: {MODES.concert.hint}
            </li>
            <li>점수는 무대에 올라간 카드 수. 목표를 넘기면 모두 함께 승리, 못 넘기면 모두 함께 패배예요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. 화면 도움말</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>내 카드에는 지금까지 받은 단서로 남은 가능성(파트·번호)이 표시돼요. 무대·버린 카드·동료 손을 다 따져서 <b>🎯 연주 확정</b>이면 무조건 맞는 카드, <b>🗑 필요 없음</b>이면 버려도 되는 카드예요.</li>
            <li>버린 카드 목록의 ⚠️는 그 카드가 이제 하나도 남지 않았다는 뜻 — 그 파트의 최대 점수가 줄어들어요.</li>
            <li>무대 점수가 5점 오를 때마다 배경 음악에 악기가 한 겹씩 더해져요 (25점이면 풀 오케스트라).</li>
            <li>음성·채팅으로 내 카드를 직접 말해 주는 건 반칙이에요 — 단서는 꼭 🎫 단서 주기로!</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>6. 온라인 공정성</h3>
          <p>서버 판정이 켜진 방에서는 내 카드 앞면과 악보 더미 순서가 내 기기에 아예 오지 않아요. 연속 2번 시간 초과하거나 연결이 끊기면 투표로 AI 봇이 대신 연주해요.</p>
        </section>
      </div>
    </Overlay>
  );
}
