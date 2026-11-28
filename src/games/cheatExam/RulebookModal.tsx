"use client";

import Overlay from "@/components/Overlay";
import { SUBJECTS, SUBJECT_ORDER, TUNING } from "./data";
import { BEAT_SECONDS, searchesFor } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";
const TABLE =
  "w-full border-collapse text-xs [&_td]:border [&_td]:border-white/10 light:[&_td]:border-slate-200 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-white/10 light:[&_th]:border-slate-200 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left";

const pct = (v: number) => `${Math.round(v * 100)}%`;

export default function CheatExamRulebookModal({ onClose }: { onClose: () => void }) {
  const sig = TUNING.signal;
  const ko = SUBJECTS.korean;
  return (
    <Overlay title="📝 제1교시 부정행위 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="break-keep text-white/70 light:text-slate-600">
            가상의 <b>대국민 모의수능</b> 날. 3~6명이 번갈아 <span className={EM}>👮 감독관</span>과 <span className={EM}>✍️ 수험생</span>이 되어, 들키지 않고 커닝해 점수를 올리거나 커닝하는 사람을 잡아내요. 교시는 인원수만큼 있고(모두 한 번씩 감독관), 끝나면 총점 1등이 우승! 약 8~15분. 모든 순간은 <b>동시에 몰래</b> 골라요. (실제 시험에서 부정행위는 그 자리에서 0점 처리돼요. 게임에서만!)
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 교실과 순간</h3>
          <p className="break-keep">
            교실은 <b>3분단 × 2줄</b>. 수험생 자리는 교시마다 무작위로 바뀌고, 빈자리엔 😐 모범생이 앉아요. 한 교시는 보통 <b>6순간</b>(한국사는 4)이고, 순간마다 {BEAT_SECONDS.join("/")}초(방장이 정함) 안에 모두가 동시에 고른 뒤 한꺼번에 공개돼요. 교시당 점수 상한은 {TUNING.periodCap}점.
          </p>
        </section>

        <section>
          <h3 className={H3}>2. 수험생 — 한 순간에 하나</h3>
          <table className={TABLE}>
            <thead>
              <tr>
                <th>행동</th>
                <th>점수</th>
                <th>교탁 감시 때 부스럭 확률</th>
                <th>비고</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>✏️ 풀기</td>
                <td>정답 +{ko.solvePts} (수학 +{SUBJECTS.math.solvePts})</td>
                <td>{pct(sig.solve)} (기침·지우개 떨어뜨림)</td>
                <td>사람마다 다른 4지선다. 흔적 없음</td>
              </tr>
              <tr>
                <td>👀 훔쳐보기</td>
                <td>+{ko.peekPts}</td>
                <td>{pct(sig.peek)}</td>
                <td>흔적 1</td>
              </tr>
              <tr>
                <td>📝 쪽지</td>
                <td>나 +{TUNING.noteSenderPts} · 받는 사람 +{ko.noteTargetPts}</td>
                <td>
                  {pct(sig.noteSend)} / 받는 쪽 {pct(sig.noteRecv)}
                </td>
                <td>같은·옆 분단에게만. <b>받는 사람도 흔적 1</b> (도움일까, 함정일까?)</td>
              </tr>
              <tr>
                <td>🧴 지우개 메모</td>
                <td>+{TUNING.eraserPts}</td>
                <td>{pct(sig.eraser)}</td>
                <td>교시당 1번. 흔적 1 + 🎒 소지품 검사에 교시 내내 걸림</td>
              </tr>
              <tr>
                <td>🚻 화장실</td>
                <td>+{TUNING.toiletPts}</td>
                <td>—</td>
                <td>교시당 1번. 모두에게 공개. 🚶 복도 순찰에 {pct(TUNING.hallwayCatch)} 확률로 걸림</td>
              </tr>
            </tbody>
          </table>
          <p className="mt-2 break-keep text-xs text-white/60 light:text-slate-500">
            커닝(👀📝🧴🚻)으로 얻은 점수는 <b>커닝 점수</b>로 따로 쌓여요. 적발되면 이것만 몰수 — ✏️ 정직하게 푼 점수는 지켜져요.
          </p>
        </section>

        <section>
          <h3 className={H3}>3. 감독관 — 어디를 볼지 하나 + 🚨 적발(선택)</h3>
          <ul className="list-disc space-y-1 pl-5 break-keep">
            <li>
              <b>🔦 분단 집중 감시</b>: 그 분단에서 커닝하면 {pct(TUNING.witness)} 확률로 <b>현행범 적발</b>(쪽지를 받기만 한 사람 {pct(TUNING.witnessRecv)}). 대신 다른 분단의 부스럭은 ×{TUNING.watchOther}.
            </li>
            <li>
              <b>🧑‍🏫 교탁에서 훑기</b>: 모두의 부스럭이 기본 확률로 보여요.
            </li>
            <li>
              <b>🚶 복도 순찰</b>: 이번 순간 🚻 화장실 간 사람을 {pct(TUNING.hallwayCatch)} 확률로 잡아요. 교실 부스럭은 ×{TUNING.hallway}.
            </li>
            <li>
              <b>🎒 소지품 검사</b>(교시당 {searchesFor(4)}번, 수험생 4명 이상이면 {searchesFor(5)}번): 한 명을 골라 🧴 지우개 메모를 쓴 적이 있으면 적발. 교실 부스럭은 ×{TUNING.search}.
            </li>
            <li>
              <b>🚨 적발 카드</b>(교시당 {TUNING.accuseCards}장): 함께 한 명을 지목할 수 있어요. <span className={EM}>현행범 원칙</span> — 그 사람이 <b>이번 순간이나 바로 전 순간</b>에 커닝했으면 성공, 아니면 실패해요. 실패하면 감독관 −{TUNING.falsePenalty}점, 억울한 수험생 +{TUNING.grievance}점.
            </li>
          </ul>
          <p className="mt-2 break-keep text-xs text-white/60 light:text-slate-500">
            🫨 부스럭은 모두에게 공개되지만 정직한 사람도 가끔 내요. 각 자리의 <b>의심도</b>는 공개된 기록만으로 계산한 &quot;지금 지목하면 성공할 확률&quot;이에요.
          </p>
        </section>

        <section>
          <h3 className={H3}>4. 적발되면</h3>
          <ul className="list-disc space-y-1 pl-5 break-keep">
            <li>
              <b>🟨 1번째 — 경고</b>: 이번 교시 커닝 점수 몰수 + 벌점 −{TUNING.catchPenalty}. 흔적은 압수돼 사라지고 시험은 계속 봐요.
            </li>
            <li>
              <b>🟥 2번째 — 퇴실</b>: 이번 교시 점수 전부 0 + 벌점 −{TUNING.catchPenalty}. 남은 순간은 구경해요.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. 교시 점수</h3>
          <ul className="list-disc space-y-1 pl-5 break-keep">
            <li>수험생: 남은 교시 점수(상한 {TUNING.periodCap}) + 억울함 보상 − 벌점</li>
            <li>
              감독관: 기본점(수험생 2명 {TUNING.proctorBase[2]} · 3명 {TUNING.proctorBase[3]} · 4명 {TUNING.proctorBase[4]} · 5명 {TUNING.proctorBase[5]}) + 적발 1건당 +{TUNING.catchPts} − 헛짚기 1번당 {TUNING.falsePenalty}
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>6. 과목마다 다른 변수</h3>
          <table className={TABLE}>
            <tbody>
              {SUBJECT_ORDER.map((id, i) => (
                <tr key={id}>
                  <td className="whitespace-nowrap">
                    {i + 1}교시 {SUBJECTS[id].emoji} {SUBJECTS[id].name}
                  </td>
                  <td className="break-keep">{SUBJECTS[id].twist}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-xs text-white/50 light:text-slate-500">인원수만큼 앞에서부터 진행해요 (3인 = 국어·수학·영어).</p>
        </section>

        <section>
          <h3 className={H3}>7. 시간 초과 · 이탈</h3>
          <p className="break-keep">
            시간 안에 못 고르면 수험생은 멍때리기(0점), 감독관은 교탁에서 훑기로 자동 처리돼요. 연속 2번 시간 초과하거나 나가면 투표로 AI 봇이 대신해요. 온라인 서버가 켜져 있으면 🔒 남의 행동·흔적은 내 기기에 아예 오지 않아요.
          </p>
        </section>
      </div>
    </Overlay>
  );
}
