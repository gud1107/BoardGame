"use client";

import Overlay from "@/components/Overlay";
import { DEFAULT_OPTIONS, FAST_FRAC, MAX_PLAYERS, MIN_PLAYERS, NIGHT_PLAN, NIGHTS, PACE_NAMES, PACE_SCALE, PACES, POINTS, REVEAL_MS, SIGN_INFO, SIGNS, TOOL_NAMES } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-rose-300 light:text-rose-700";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🛗 공포의 엘리베이터 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            당신은 오래된 아파트의 엘리베이터 야간 관리인. 문이 열릴 때마다 복도에 손님이 서 있어요. <span className={EM}>사람은 태우고, 사람 흉내를 내는 귀신·괴물은 절대 태우지 마세요.</span> 모두 <b>똑같은 손님</b>을 같은 순서로 맞이하고, 더 정확하게(그리고 빨리) 가려낸 사람이 이겨요. {MIN_PLAYERS}명(혼자 근무)~{MAX_PLAYERS}명.
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 손님 한 명</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>띵— 문이 열리면 손님이 이름과 가는 층을 말해요 (말풍선).</li>
            <li>
              살펴봐요: 👀 눈으로, 🔦 <b>손전등</b>(벽에 생기는 그림자 · 정전된 밤의 어두운 아래쪽), 🪞 <b>복도 거울</b>(비친 모습), 📋 <b>입주민 명부</b>(이름·층), 🗒 <b>오늘 밤 기록</b>(이미 온 사람).
            </li>
            <li>
              <b>🚪 태우기</b>(사람) 또는 <b>⛔ 문 닫기</b>(괴물). 손님마다 제한 시간이 있고, 다 지나면 문이 저절로 닫혀요.
            </li>
            <li>키보드: 1/Z 태우기 · 2/X 문 닫기 · F 손전등 · M 거울 · L 명부(모바일).</li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>2. 괴물의 징후 — 괴물은 딱 하나만 갖고 있어요</h3>
          <ul className="grid gap-1 sm:grid-cols-2">
            {SIGNS.map((s) => {
              const i = SIGN_INFO[s];
              return (
                <li key={s} className="rounded-lg bg-white/5 px-2 py-1 text-[12.5px] light:bg-slate-100">
                  {i.icon} <b>{i.name}</b> <span className="text-white/45 light:text-slate-400">· {TOOL_NAMES[i.tool]} · 난이도 {"●".repeat(i.tier)}</span>
                  <br />
                  <span className="text-white/65 light:text-slate-600">{i.how}</span>
                  <br />
                  <span className="text-[11px] text-rose-200/70 light:text-rose-700">정체: {i.monster}</span>
                </li>
              );
            })}
          </ul>
          <p className="mt-1.5 text-white/60 light:text-slate-500">사람은 이 중 어느 것도 갖고 있지 않아요. 안경·마스크·우산·모자는 그냥 옷차림이에요(😷 빨간 마스크는 마스크가 아니라 &lsquo;예뻐요?&rsquo;라는 말이 징후). 그날 밤 나올 수 있는 징후만 📕 징후표에 보여요.</p>
        </section>

        <section>
          <h3 className={H3}>3. 밤 진행 (기본 {DEFAULT_OPTIONS.nights}밤 · 짧게 3밤)</h3>
          <ul className="list-disc space-y-1 pl-5">
            {NIGHT_PLAN[5].map((d, k) => {
              const n = NIGHTS[d];
              const extra = [n.rain && "☔ 비(젖은 손님 정상)", n.dark && "🔌 정전(아래쪽이 어두움)", n.visitors && "🪪 방문객(방문증 있으면 명부에 없어도 사람)", n.twins && "👥 도플갱어"].filter(Boolean).join(" · ");
              return (
                <li key={d}>
                  <b>
                    {k + 1}밤 {n.title}
                  </b>
                  : 손님 {n.passengers}명 · 괴물 {n.monsters[0] === n.monsters[1] ? n.monsters[0] : `${n.monsters[0]}~${n.monsters[1]}`}명 · 한 명당 {n.seconds}초{extra ? ` · ${extra}` : ""}
                </li>
              );
            })}
            <li>3밤 게임은 1·3·5번째 밤만. 속도: {PACES.map((p) => `${PACE_NAMES[p]} ×${PACE_SCALE[p]}`).join(" · ")}.</li>
            <li>
              <b>정답은 밤이 끝나야 공개돼요.</b> 모두 근무를 마치면 내가 태운 괴물이 하나씩 정체를 드러내요 (😱 주의). {REVEAL_MS / 1000}초 뒤 다음 밤.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>4. 점수</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              맞는 판단(사람 태움 · 괴물 막음) <b>+{POINTS.right}</b>, 제한 시간의 앞 {Math.round(FAST_FRAC * 100)}%(타이머 초록 구간) 안에 맞히면 ⚡ <b>+{POINTS.fast}</b> 더.
            </li>
            <li>
              사람을 돌려보냄 <b>{POINTS.turned}</b> · 괴물을 태움 <b>{POINTS.eaten}</b> · 시간 초과는 사람이면 {POINTS.left}, 괴물이면 {POINTS.missed}.
            </li>
            <li>
              🛗 완벽한 밤(전부 맞힘) <b>+{POINTS.perfect}</b>. 무조건 다 태우거나 다 닫으면 손해예요.
            </li>
            <li>⭐ 별(혼자 근무 기록 겸 동점 판정): 60% 이상 정답 ⭐ · 괴물 0명(사람 1명 이상 태움) ⭐ · 완벽한 밤 ⭐.</li>
            <li>점수 → 별 → 정답 수 → 총 판단 시간 순으로 순위. 모두 같으면 공동.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. 팁</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>얼굴 → 손 → 발 → 말 순서로 훑어요. 눈 깜빡임은 몇 초 지켜봐야 보여요.</li>
            <li>명부는 층 순서로 정렬돼 있어요. 손님이 말한 층(초록 줄)에서 이름을 찾아보세요.</li>
            <li>확실할 땐 빨리 — ⚡ 보너스. 애매하면 도구를 써요. 시간 초과는 &lsquo;문 닫기&rsquo;보다 언제나 손해예요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>6. 온라인 공정성</h3>
          <p>서버 판정이 켜진 방에서는 누가 괴물인지, 다음 밤 손님, 남의 판단이 밤이 끝나기 전엔 내 기기에 오지 않아요(화면에 보이는 모습과 말만 와요). 봇은 레벨에 따라 징후를 &lsquo;알아챌&rsquo; 확률이 달라요. 연속 2밤 아무것도 판단하지 않거나 연결이 끊기면 투표로 AI 봇이 대신 근무해요.</p>
        </section>
      </div>
    </Overlay>
  );
}
