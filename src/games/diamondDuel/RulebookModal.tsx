"use client";

import Overlay from "@/components/Overlay";
import { EXTRA_CAP, INNING_OPTIONS, PITCH_INFO, PITCH_SECONDS, PITCH_TYPES, RELIEF_STAMINA } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";
const TABLE =
  "w-full border-collapse text-xs [&_td]:border [&_td]:border-white/10 light:[&_td]:border-slate-200 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-white/10 light:[&_th]:border-slate-200 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left";

export default function DiamondDuelRulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="⚾ 야구 수싸움 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="break-keep text-white/70 light:text-slate-600">
            볼카운트·아웃·주자·진루까지 <b>진짜 야구 규칙</b>으로 돌아가는 2~4인 야구 게임이에요. 다른 점은 딱 하나 — 공 하나하나가 <span className={EM}>투수와 타자의 동시 수싸움</span>이라는 것. 투수는 구종과 코스를, 타자는 칠지 말지와 노릴 코스·구종을 <b>몰래 동시에</b> 정하고 한꺼번에 공개해요. 상대의 버릇을 읽은 쪽이 이겨요. 기본 3이닝 약 10~15분.
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 팀과 순서</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5 break-keep">
            <li>2인이면 1:1, 3~4인이면 좌석 번호로 🧢 원정(1·3번) / 🏠 홈(2·4번) 팀이 갈려요. 원정이 먼저 공격(초), 홈이 나중(말).</li>
            <li>공격 팀은 타석마다 타순이 돌고, 수비 팀은 이닝마다 투수가 돌아가요. 팀원이 고른 수는 같은 팀만 볼 수 있어요.</li>
            <li>이닝 수는 방장이 {INNING_OPTIONS.join(" / ")}이닝 중에서 골라요. 한 사람이 정해진 시간({PITCH_SECONDS.join("/")}초 중 선택) 안에 못 고르면 투수는 한가운데 직구, 타자는 지켜보기로 처리돼요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>2. 투수가 고르는 것</h3>
          <table className={TABLE}>
            <tbody>
              {PITCH_TYPES.map((p) => (
                <tr key={p}>
                  <td className="whitespace-nowrap">
                    {PITCH_INFO[p].icon} {PITCH_INFO[p].label}
                  </td>
                  <td className="break-keep">{PITCH_INFO[p].desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 break-keep">
            <li>
              <b>코스</b>: 스트라이크존 9칸(높은·가운데·낮은 × 몸쪽·한가운데·바깥쪽) 또는 존 밖 유인구 4곳(높은·낮은·몸쪽·바깥쪽 볼). 타자가 안 치면 존 = 스트라이크, 밖 = 볼.
            </li>
            <li>
              <b>실투</b>: 공은 가끔 노린 곳에서 한 칸 벗어나요. 변화구(특히 커브)와 지친 투수일수록 자주. 유인구가 실투 나면 존 안으로 들어와요.
            </li>
            <li>
              <b>🚷 피치아웃</b>(도루할 주자가 있을 때): 바깥으로 빼는 공 — 볼 1개지만 도루를 거의 잡아요. <b>🙅 고의4구</b>: 바로 1루로 내보내요.
            </li>
            <li>
              <b>체력</b>: 공마다 줄고(직구가 가장 많이), 실점하면 더 줄어요. 60 아래부터 실투가 늘고 타자가 잘 맞혀요. <b>🔄 불펜 교체</b>로 체력 {RELIEF_STAMINA}의 새 투수가 나와요(3이닝 1명 · 5이닝 2명 · 9이닝 3명, 반 이닝에 1번).
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>3. 타자가 고르는 것</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5 break-keep">
            <li>
              <b>🏏 스윙</b>: 존 9칸 중 노릴 곳 + 노림수(구종 하나 또는 🎲 아무거나). 실제 공과 가까울수록 잘 맞고, <b>노림수가 맞으면</b> 타이밍이 완벽해 장타가 나와요. 빠른 공을 노렸는데 느린 공이 오면(또는 반대) 타이밍이 크게 어긋나요. 아무거나는 무난하지만 장타가 적어요.
            </li>
            <li>
              <b>체크 스윙</b>: 존 밖 공에 스윙했어도, 노린 곳에서 멀리 벗어난 공일수록 방망이를 멈춰 볼이 될 수 있어요.
            </li>
            <li>
              <b>👀 지켜보기</b>: 존이면 스트라이크, 밖이면 볼. <b>🤏 번트</b>: 주자를 한 베이스씩 보내고 타자는 아웃(희생번트). 가끔 번트 안타·뜬공·선행 주자 아웃. 투 스트라이크에서 번트 파울은 삼진.
            </li>
            <li>
              <b>🏃 도루</b>(앞 베이스가 빈 선행 주자): 공을 안 맞히면 도루 결과가 나요. 직구·피치아웃에 약하고 커브·체인지업에 강해요. 타자가 공을 맞히면 런앤히트 — 안타 때 주자가 한 베이스 더 가요(병살 없음).
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>4. 타구와 주루 (진짜 야구 그대로)</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5 break-keep">
            <li>맞힌 공은 파울 · 땅볼 · 뜬공 · 직선타 · 안타 · 2루타 · 3루타 · 홈런 중 하나. 잘 맞을수록 안타와 장타가 많아요.</li>
            <li>볼넷은 밀어내기 진루, 2아웃 전 1루 주자가 있으면 땅볼 병살, 3루 주자는 뜬공에 희생플라이로 득점할 수 있어요. 안타 때 2루 주자는 자주 홈까지(2아웃이면 무조건 출발).</li>
            <li>3아웃이면 공수 교대. 마지막 회 말에 홈 팀이 앞서는 순간 <b>끝내기</b>, 마지막 회 초가 끝났을 때 홈 팀이 앞서면 말 공격 없이 끝나요.</li>
            <li>동점이면 연장 — 연장은 <b>승부치기</b>(무사 2루, 직전 타자가 2루 주자)로 시작해요. 연장 {EXTRA_CAP}회까지 승부가 안 나면 무승부.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. 수싸움 요령</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5 break-keep">
            <li>화면의 🔎 성향표는 지금까지 <b>공개된 공</b>으로만 만들어져요 — 상대가 어느 카운트에서 어떤 공을 자주 던지는지, 어디를 자주 노리는지가 보여요. 상대도 내 표를 보고 있어요.</li>
            <li>타자 유리 카운트(3볼 등)에선 투수가 스트라이크를 던져야 하고, 투수 유리 카운트(투 스트라이크)에선 유인구가 늘어요. 그걸 역이용하는 게 수싸움!</li>
            <li>매번 같은 공(예: 한가운데 직구)은 AI 봇도 금방 읽고 장타로 응징해요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>6. 숨김 정보와 공정성</h3>
          <p className="break-keep">온라인 판은 서버가 판정해요 — 공개 전까지 상대의 선택은 내 기기에 아예 오지 않아요. 서버가 없을 때의 대체 모드(락스텝)에서는 숨김이 약하니 매너를 지켜 주세요. AI 봇(Lv.1~10)도 상대의 선택을 보지 않고 성향표만 읽어요.</p>
        </section>
      </div>
    </Overlay>
  );
}
