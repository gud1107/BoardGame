"use client";

import Overlay from "@/components/Overlay";
import { DEFAULT_OPTIONS, DOOR_CLOSE_MS, FAST_FRAC, HIDDEN_SIGN, MAX_PLAYERS, MIN_PLAYERS, NIGHT_PLAN, NIGHTS, PACE_NAMES, PACE_SCALE, PACES, POINTS, REVEAL_MS, SIGN_INFO, SIGNS } from "./engine";
import { LockedThumb, MonsterThumb, useHiddenSeen } from "./MonsterArt";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-rose-300 light:text-rose-700";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🛗 공포의 엘리베이터 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            당신은 오래된 아파트의 엘리베이터 야간 관리인. 문이 열릴 때마다 긴 복도 끝에서 손님이 걸어와요. <span className={EM}>사람은 태우고, 귀신·괴물은 절대 태우지 마세요.</span> 괴물은 정체를 숨기지 않지만 복도는 어둡고 멀어요 — 가까이 오기 전에 알아볼수록 점수가 커요. 모두 <b>똑같은 손님</b>을 같은 순서로 맞이하고, 더 정확하게(그리고 빨리) 가려낸 사람이 이겨요. {MIN_PLAYERS}명(혼자 근무)~{MAX_PLAYERS}명.
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 손님 한 명</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>띵— 문이 열리면 복도 끝에서 손님이 걸어오며 이름과 가는 층을 말해요 (말풍선). 사람은 고른 걸음으로 오고, 괴물은 멀리서 머뭇거리다 막판에 달려들어요. 문 앞에서 기다려 주지 않고, 문에 닿는 순간 그대로 걸어 들어와요.</li>
            <li>
              살펴봐요: 👀 생김새와 걸음걸이, 🔦 <b>손전등</b>(정전된 밤엔 켜야 멀리까지 보여요 · 한 번 켜면 계속 켜져 있어요), 📋 <b>입주민 명부</b>(이름·층), 🗒 <b>오늘 밤 기록</b>(이미 온 사람).
            </li>
            <li>
              엘리베이터 조작반의 <b>◀▶ 열림</b>(사람 — 태우기) 또는 <b>▶◀ 닫힘</b>(괴물 — 안 태우기) 버튼을 눌러요. 화면 속 벽에 붙은 버튼도 눌려요. 손님이 문에 닿을 때까지가 제한 시간이고, 그때까지 아무것도 안 누르면 <b>손님이 그대로 들어와요 — 괴물도요!</b>
            </li>
            <li>
              잘못 눌렀다면 <b>{DOOR_CLOSE_MS / 1000}초 안에 반대 버튼</b>으로 뒤집어요: 들어오던 괴물은 ▶◀ 닫힘으로 코앞에서 막고, 닫히던 문은 ◀▶ 열림으로 다시 열어요. 몇 번이든 되지만 제한 시간 안에서만이고, 판단 시간은 마지막에 누른 때로 계산해요. 저절로 들어온 손님은 되돌릴 수 없어요.
            </li>
            <li>키보드: 1/Z ◀▶ 열림 · 2/X ▶◀ 닫힘 · F 손전등 · L 명부(모바일).</li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>2. 괴물 도감 — 22종(+ 도감에 없는 하나), 생김새부터 달라요</h3>
          <ul className="grid gap-1 sm:grid-cols-2">
            {SIGNS.map((s) => {
              const i = SIGN_INFO[s];
              return (
                <li key={s} className="flex gap-2 rounded-lg bg-white/5 px-2 py-1.5 text-[12.5px] light:bg-slate-100">
                  <MonsterThumb sign={s} w={66} />
                  <span>
                  {i.icon} <b>{i.monster}</b> <span className="text-white/45 light:text-slate-400">· {i.name} · 난이도 {"●".repeat(i.tier)}</span>
                  <br />
                  <span className="text-white/65 light:text-slate-600">{i.how}</span>
                  <br />
                  <span className="text-[11px] text-rose-200/70 light:text-rose-700">{i.lore}</span>
                  </span>
                </li>
              );
            })}
            <HiddenCard />
          </ul>
          <p className="mt-1.5 text-white/60 light:text-slate-500">사람은 평범한 실제 사람 모습이에요(비 오는 밤엔 젖어 있거나 우산을 들고, 방문객은 목에 방문증). 그날 밤 나올 수 있는 괴물만 📕 괴물 도감에 보여요.</p>
        </section>

        <section>
          <h3 className={H3}>3. 밤 진행 (기본 {DEFAULT_OPTIONS.nights}밤 · 짧게 3밤)</h3>
          <ul className="list-disc space-y-1 pl-5">
            {NIGHT_PLAN[5].map((d, k) => {
              const n = NIGHTS[d];
              const extra = [n.rain && "☔ 비(젖은 손님 정상)", n.dark && "🔌 정전(🔦 손전등 필수)", n.visitors && "🪪 방문객(방문증 있으면 명부에 없어도 사람)", n.twins && "👥 도플갱어"].filter(Boolean).join(" · ");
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
              사람을 돌려보냄 <b>{POINTS.turned}</b> · 괴물을 태움 <b>{POINTS.eaten}</b> · 저절로 탄 손님도 태운 것으로 계산해요(사람 +{POINTS.right}, 괴물 {POINTS.eaten}, ⚡ 없음). 자리를 비워 아예 못 맞이한 손님은 사람이면 {POINTS.left}, 괴물이면 {POINTS.missed}.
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
            <li>확실할 땐 빨리 — ⚡ 보너스. 애매하면 도구를 써요. 괴물 앞에서 머뭇거리면 그대로 타 버려요.</li>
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

/** The hidden one: a locked "???" card until this device has met it in a night's reveal. */
function HiddenCard() {
  const seen = useHiddenSeen();
  const i = SIGN_INFO[HIDDEN_SIGN];
  return (
    <li className="flex gap-2 rounded-lg border border-rose-400/30 bg-rose-950/30 px-2 py-1.5 text-[12.5px] light:bg-rose-50">
      {seen ? <MonsterThumb sign={HIDDEN_SIGN} w={66} /> : <LockedThumb w={66} />}
      <span>
        {seen ? (
          <>
            {i.icon} <b>{i.monster}</b> <span className="text-white/45 light:text-slate-400">· 히든</span>
            <br />
            <span className="text-white/65 light:text-slate-600">{i.how}</span>
            <br />
            <span className="text-[11px] text-rose-200/70 light:text-rose-700">{i.lore}</span>
          </>
        ) : (
          <>
            🕳 <b>???</b> <span className="text-white/45 light:text-slate-400">· 도감에 없는 것</span>
            <br />
            <span className="text-white/65 light:text-slate-600">밤이 깊어지면, 이 도감에 없는 무언가가 탄다는 소문이 있어요. 사람처럼 안 보이면 — 문을 닫으세요.</span>
          </>
        )}
      </span>
    </li>
  );
}
