"use client";

import Overlay from "@/components/Overlay";
import { COPIES, CURSE_CRACKS, DEFAULT_OPTIONS, DIFFICULTIES, LEVELS, MAX_PLAYERS, MIN_PLAYERS, TURN_SECONDS } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-cyan-300 light:text-cyan-700";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🔮 봉인 해제단 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            {MIN_PLAYERS}~{MAX_PLAYERS}명이 한 팀이 되어 고대 서고의 봉인을 푸는 <span className={EM}>협동 추리</span> 게임. 저마다 숫자 룬 한 줄을 들고 있지만 숫자는 <b>자기만</b> 볼 수 있어요. 팀원의 숨은 룬을 추리해 같은 숫자끼리 짝을 맞춰 여세요. ⚡ 봉인 균열이 가득 차기 전에 모든 숫자 룬을 열면 모두 승리, 깨지면 모두 패배! 약 6~18분.
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 준비</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              숫자 룬은 1부터 최대 숫자까지 각 <b>{COPIES}개</b>씩. 난이도에 따라 ☠ <b>저주석</b>이 섞여요 — 저주석은 두 숫자 사이 값(예: 6.5)이라 정렬된 줄 속 그 자리에 숨어 있어요.
            </li>
            <li>
              룬을 모두에게 고르게 나눠 주고, 각자 <b>작은 수 → 큰 수</b> 순서로 정렬해요. 내 줄의 숫자와 저주석은 나만 보여요.
            </li>
            <li>
              시작할 때 사람마다 룬 하나가 <b>👁 단서</b>로 모두에게 공개돼요. 공개됐을 뿐 아직 열린 건 아니라서, 같은 숫자를 가진 팀원이 짝을 맞춰야 열려요.
            </li>
            <li>첫 차례는 무작위, 이후 자리 순서대로 돌아가요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>2. 내 차례 — 선언하기</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              팀원의 줄에서 아직 열리지 않은 룬 <b>하나</b>를 골라요.
            </li>
            <li>
              <b>내 줄에 숨어 있는 숫자</b> 하나를 외쳐요 (가진 숫자만 외칠 수 있어요).
            </li>
            <li>
              <b>✨ 맞으면 (공명)</b>: 그 룬과 내 룬 하나(같은 숫자 중 왼쪽 것)가 함께 열려요.
            </li>
            <li>
              <b>💥 틀리면</b>: 균열 +1. 그 룬에 표식이 붙어요 — <b>↑</b> 실제 숫자가 외친 수보다 큼 / <b>↓</b> 작음. 그리고 내 이름 옆에 <b>🗣 갖고 있음: 외친 수</b>가 기록돼요(내가 그 수를 가졌다는 게 드러나니까요). 그 숫자를 열면 기록은 지워져요.
            </li>
            <li>
              <b>☠ 저주석을 고르면</b>: 균열 +{CURSE_CRACKS}, 저주석은 공개돼 더는 위험하지 않아요.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>3. 🌟 단독 해제</h3>
          <p>
            어떤 숫자의 <b>남은 사본이 전부 내 줄에</b> 있으면(예: 7이 이미 2개 열렸고 남은 2개가 다 내 것), 선언 대신 그 숫자를 위험 없이 한꺼번에 열 수 있어요. 화면이 알아서 알려 줘요.
          </p>
        </section>

        <section>
          <h3 className={H3}>4. 차례 넘기기 · 시간</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>숨은 숫자 룬이 하나도 안 남은 사람은 차례를 건너뛰어요.</li>
            <li>
              한 턴 제한 시간은 기본 {DEFAULT_OPTIONS.turnSeconds}초 (방에서 {TURN_SECONDS.join("/")}초). 시간이 다 되면 아무것도 하지 않고 차례가 넘어가요 — 균열은 늘지 않아요.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. 난이도 · 균열 한도</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-white/60 light:text-slate-500">
                <tr>
                  <th className="py-1 pr-2">난이도</th>
                  <th className="py-1 pr-2">숫자</th>
                  <th className="py-1 pr-2">☠</th>
                  <th className="py-1">균열 한도 (2·3·4·5인)</th>
                </tr>
              </thead>
              <tbody>
                {DIFFICULTIES.map((d) => (
                  <tr key={d} className="border-t border-white/10 light:border-slate-200">
                    <td className="py-1 pr-2">
                      {LEVELS[d].emoji} {LEVELS[d].label}
                    </td>
                    <td className="py-1 pr-2">
                      1~{LEVELS[d].maxValue} ×{COPIES}
                    </td>
                    <td className="py-1 pr-2">{LEVELS[d].cursed}</td>
                    <td className="py-1">{[2, 3, 4, 5].map((n) => LEVELS[d].cracks[n]).join(" · ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-xs text-white/55 light:text-slate-500">인원이 많을수록 내 손의 숫자는 적고 읽어야 할 줄은 길어져서 한도가 늘어나요.</p>
        </section>

        <section>
          <h3 className={H3}>6. 추리 요령</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>줄은 정렬돼 있어요. 열린 룬 사이에 낀 ? 룬은 그 두 숫자 사이 값이에요.</li>
            <li>숫자 현황판(● 열림 · ◆ 내 것 · ○ 어딘가 숨음)으로 남은 사본을 세어 보세요. 4개가 다 열린 숫자는 더 없어요.</li>
            <li>🗣 기록은 공짜 정보 — 팀원이 7을 가졌다면, 내 7로 그 사람 줄의 7 자리를 노려 보세요.</li>
            <li>
              <b>숫자를 채팅으로 직접 말하지 않기</b>가 이 게임의 약속이에요 🤫 &quot;내 줄 끝 쪽이 커&quot; 같은 말도 아껴 두면 더 재밌어요.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>7. 온라인 공정성</h3>
          <p>서버 판정이 켜진 방에서는 팀원의 숨은 숫자가 내 기기에 아예 오지 않아요. 연속 2번 시간 초과하거나 연결이 끊기면 투표로 AI 봇이 대신 플레이해요.</p>
        </section>
      </div>
    </Overlay>
  );
}
