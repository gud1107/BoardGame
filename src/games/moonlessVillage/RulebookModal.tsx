"use client";

import Overlay from "@/components/Overlay";
import { COMPOSITION } from "./roles";
import { DAY_SECONDS, MAX_PLAYERS, MAX_WHISPERS_PER_DAY, MIN_PLAYERS } from "./engine";
import { ScriptSheet } from "./MoonlessVillageBoard";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🌑 그믐 마을 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            {MIN_PLAYERS}~{MAX_PLAYERS}명이 하는 <span className={EM}>진행자가 이끄는 정체 추리</span> 게임. 달 없는 그믐밤, 마을 사람 속에 <b>악령</b>과 <b>앞잡이</b>가 숨어 있어요. 밤에는 진행자가 능력에 따라 비밀 정보를 주고 악령은 한 명씩 죽여요. 낮에는 증언하고(거짓말도 돼요) 지명·투표로 한 명을 처형해요.
          </p>
          <p className="mt-2">
            🌅 <b>선(마을) 승리</b>: 악령이 죽는다 · 🌑 <b>악 승리</b>: 살아 있는 사람이 2명이 된다
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 팀</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>🏠 마을 사람(선) — 정보를 받거나 마을을 지키는 능력</li>
            <li>🌀 곤란한 사람(선) — 선이지만 능력이 마을을 곤란하게 함</li>
            <li>🗡️ 앞잡이(악) — 악령을 돕고, 악 팀끼리 서로를 앎</li>
            <li>🌑 악령(악) — 딱 1명. 둘째 밤부터 매일 밤 사람을 죽임</li>
          </ul>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[22rem] text-center text-xs">
              <thead className="text-white/50 light:text-slate-500">
                <tr>
                  <th className="py-1">인원</th>
                  <th>🏠</th>
                  <th>🌀</th>
                  <th>🗡️</th>
                  <th>🌑</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(COMPOSITION).map(([n, c]) => (
                  <tr key={n} className="border-t border-white/10 light:border-slate-200">
                    <td className="py-0.5">{n}명</td>
                    <td>{c.villager}</td>
                    <td>{c.troubled}</td>
                    <td>{c.minion}</td>
                    <td>{c.demon}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-xs text-white/55 light:text-slate-500">악 팀은 이번 판에 없는 선한 역할 3개(거짓 역할 후보)를 알고 시작해요.</p>
        </section>

        <section>
          <h3 className={H3}>2. 진행자</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>🤖 <b>자동 진행자</b>: 게임이 모든 판정. 방장도 플레이.</li>
            <li>
              🧑 <b>방장 진행자</b>: 방장은 역할 없이 <b>그리모어</b>(모든 역할·중독·밤 선택)를 보며, 각자에게 줄 밤 정보(중독·몽유병자에겐 거짓도 가능), 악의 거짓 역할 3개를 정하고, ⏭ 다음 단계 · ⏳ +30초 · 📜 공지로 진행해요.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>3. 밤</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>밤 능력이 있는 산 사람이 <b>동시에</b> 대상을 골라요 (첫 밤 50초, 이후 40초 · 안 고르면 무작위).</li>
            <li>처리 순서: 🧪 중독 → 🧹 주인 → 🛡️ 보호 → 🕵️ 밀정 → 🌑 처치(보호받은 사람·장승지기는 안 죽음) → 정보(새벽 기준).</li>
            <li>그 밤에 죽는 사람도 정보는 받아요. 새벽에 죽은 사람만 발표되고 역할은 비밀.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>4. 낮</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              <b>토론</b> (첫날 {DAY_SECONDS.short}/{DAY_SECONDS.normal}/{DAY_SECONDS.long}초, 이후 80%): 🏘 광장에서 대화, 📢 <b>증언</b>(역할 + 정보를 문장 틀로 — 거짓말도 같은 틀), 🤫 귓속말(하루 {MAX_WHISPERS_PER_DAY}번, 누가 누구에게 했는지는 공개). 산 사람이 모두 &apos;토론 마치기&apos;를 누르면 지명으로.
            </li>
            <li>
              <b>지명</b>: 산 사람만, 하루 한 번(촌장·선동꾼 두 번). 산 사람만 지명되고, 한 사람은 하루 한 번만. 지명 → 변론(15초) → 투표.
            </li>
            <li>
              <b>투표</b>: 모두 동시에 찬성/반대, 끝나면 공개. 죽은 사람은 한 판에 한 번 👻 <b>유령표</b>로 찬성 가능. 찬성이 <b>살아 있는 사람 절반 이상(올림)</b>이면서 처형대의 표보다 <b>많으면</b> 처형대에 올라요. <b>같으면</b> 처형대가 비어요.
            </li>
            <li>
              <b>처형</b>: 낮이 끝날 때 처형대 위 사람이 처형돼요(역할 비공개 · 입문 옵션은 선/악 공개). 3명 남은 날 처형이 없으면 👑 촌장(중독 아님)이 있을 때 선 승리.
            </li>
          </ol>
          <p className="mt-1 text-xs text-white/55 light:text-slate-500">🏹 화살과 🥁 북은 누구나 한 판에 한 번 &quot;시도&quot;할 수 있지만, 진짜 사냥꾼·고수가 아니면 아무 일도 일어나지 않는 게 모두에게 보여요. 🐦 까치가 밤에 죽었다면 다음 낮에 한 명이 악인지 확인해요.</p>
        </section>

        <section>
          <h3 className={H3}>5. 중독 · 몽유병 · 감지 착오</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>🧪 중독은 그 밤과 다음 낮까지. 정보가 틀릴 수 있고, 보호·장승·화살·촌장·겁쟁이 능력이 안 통해요.</li>
            <li>🌙 몽유병자는 자기가 (없는) 마을 사람인 줄 알아요. 능력은 안 통하고 정보는 대개 틀려요. 본인은 끝까지 몰라요.</li>
            <li>🎒 떠돌이는 악으로, 🦊 둔갑여우는 선으로 감지될 수 있어요.</li>
            <li>결과 화면에서 모든 정보의 진위(✅ 사실 · 🌀 감지 착오 · ⚠️ 거짓)가 공개돼요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>6. 승리</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>악령이 죽으면 선 승리 — 단, 그 직전 5명 이상 살아 있고 🦊 여우가 살아 있으면 여우가 몰래 새 악령이 돼요.</li>
            <li>살아 있는 사람이 2명 이하가 되면 악 승리.</li>
            <li>이긴 팀은 죽었어도 모두 승리. 진행자는 순위 없음.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>7. 역할 23종</h3>
          <ScriptSheet players={0} />
        </section>
      </div>
    </Overlay>
  );
}
