"use client";

import { useState, type ReactNode } from "react";
import Overlay from "@/components/Overlay";
import { BOMB, FINAL_K, FINAL_MS, HIDE_MS, RESPAWN_MS, TEAM_COLORS, TEAM_EMOJI, TEAM_NAMES, TEAM_PATTERN, TEAM_SYMBOLS, WEAPONS, WEAPON_INFO } from "./data";

const LIST = "list-disc space-y-1.5 pl-4 break-keep text-white/70 light:text-slate-600";
const TABS = [
  { id: "basic", label: "🎨 기본" },
  { id: "move", label: "🌊 움직임" },
  { id: "tool", label: "🔫 도구" },
  { id: "team", label: "🤝 팀" },
] as const;

function Sec({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500">{title}</h3>
      {children}
    </section>
  );
}

/** 게임 중 📖 버튼 — 전체 룰북(boardGameRule/물감총싸움/물감총싸움.md)의 요약 */
export default function RulebookModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("basic");
  return (
    <Overlay title="📖 물감 총싸움 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-4 text-sm text-white/80 light:text-slate-700">
        <div className="flex flex-wrap gap-1.5" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`rounded-full border px-3 py-1 text-xs font-bold ${tab === t.id ? "border-amber-400 bg-amber-500/20 text-amber-100 light:text-amber-800" : "border-white/15 text-white/60 light:border-slate-300 light:text-slate-600"}`}>
              {t.label}
            </button>
          ))}
        </div>
        {tab === "basic" && (
          <>
            <Sec title="이기는 법">
              <ul className={LIST}>
                <li>
                  시간이 끝났을 때 <b>바닥을 더 넓게 칠한 팀</b>이 그 판을 이겨요.
                </li>
                <li>상대를 적시는 건 점수가 아니에요. 잠깐 쉬게 만들어 칠할 시간을 버는 거예요.</li>
                <li>벽과 양쪽 출발 자리는 점수에 안 들어가요. 상대 색 위에도 덮어 칠할 수 있어요.</li>
                <li>
                  막판 {FINAL_MS / 1000}초에는 물감과 먹구름이 {FINAL_K}배 빨리 차고, 마지막 {HIDE_MS / 1000}초에는 점수를 가려요.
                </li>
              </ul>
            </Sec>
            <Sec title="조작">
              <ul className={LIST}>
                <li>컴퓨터: WASD 달리기 · 마우스로 겨누기 · 왼쪽 단추 칠하기 · Shift(Space) 미끄러지기 · 오른쪽 단추(E) 풍선 · Q(F) 먹구름</li>
                <li>휴대폰: 왼손 막대로 달리고, 오른손 막대로 겨누면 저절로 나가요. 안 쏘고 우리 색 위를 달리면 저절로 미끄러져요.</li>
              </ul>
            </Sec>
          </>
        )}
        {tab === "move" && (
          <>
            <Sec title="발밑 색이 중요해요">
              <ul className={LIST}>
                <li>
                  🌊 <b>우리 색</b>: 빨리 걷고, 미끄러지면 거의 두 배로 빨라요. 물감도 확 차고, 상대에게 이름표가 안 보여요.
                </li>
                <li>
                  🐌 <b>상대 색</b>: 절반 속도로 느려지고 미끄러질 수 없어요. 칠하면서 나아가요.
                </li>
                <li>쏘는 동안에는 미끄러질 수 없어요.</li>
              </ul>
            </Sec>
            <Sec title="💦 흠뻑 젖으면">
              <ul className={LIST}>
                <li>그 자리에 상대 물감이 크게 튀고, {RESPAWN_MS / 1000}초 뒤 출발 자리로 돌아가요. 돌아온 직후엔 잠깐 안 젖어요.</li>
                <li>맞아도 잠깐 피해 있으면 금방 말라요.</li>
              </ul>
            </Sec>
          </>
        )}
        {tab === "tool" && (
          <>
            <Sec title="도구 (방에 들어갈 때 골라요)">
              <ul className="flex flex-col gap-2">
                {WEAPONS.map((w) => (
                  <li key={w} className="flex items-start gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 light:border-slate-200">
                    <span className="text-xl leading-none">{WEAPON_INFO[w].emoji}</span>
                    <span className="break-keep">
                      <b>{WEAPON_INFO[w].name}</b> — {WEAPON_INFO[w].how}
                    </span>
                  </li>
                ))}
              </ul>
            </Sec>
            <Sec title="모두가 가진 것">
              <ul className={LIST}>
                <li>
                  💣 <b>물감 풍선</b>: 물감통의 {BOMB.cost}%를 써서 던져요. 터진 자리가 크게 칠해지고, 한가운데 있던 상대는 바로 흠뻑!
                </li>
                <li>
                  🌧️ <b>물감 먹구름</b>: 새로 많이 칠하면 모여요. 겨눈 쪽으로 흘러가며 비를 뿌려요. 비 밑에 있는 상대는 젖어요. (방 옵션)
                </li>
              </ul>
            </Sec>
          </>
        )}
        {tab === "team" && (
          <>
            <Sec title="팀 (2~8명)">
              <ul className={LIST}>
                {[0, 1].map((t) => (
                  <li key={t}>
                    {TEAM_EMOJI[t]} <b style={{ color: TEAM_COLORS[t] }}>{TEAM_SYMBOLS[t]}</b> <b>{TEAM_NAMES[t]}</b> — {t === 0 ? "1·3·5·7번 자리" : "2·4·6·8번 자리"}, 바닥 무늬는 {TEAM_PATTERN[t]}
                  </li>
                ))}
                <li>5명부터는 더 넓은 마당에서 해요.</li>
                <li>사람 수가 다르면 적은 팀이 조금 더 넓게 칠하고, 물감이 빨리 차고, 빨리 돌아와요.</li>
              </ul>
            </Sec>
            <Sec title="승부">
              <ul className={LIST}>
                <li>정한 판 수의 과반을 먼저 이긴 팀이 승리해요. 한 판은 똑같이 칠하면 무승부예요.</li>
                <li>마지막까지 이긴 판이 같으면 모든 판에서 칠한 넓이를 더해 가려요.</li>
              </ul>
            </Sec>
            <Sec title="색이 잘 안 갈리면">
              <p className="break-keep text-white/70 light:text-slate-600">위쪽 ◍ 무늬 진하게 단추를 켜세요. 바닥의 물방울·빗금 무늬가 또렷해져요.</p>
            </Sec>
          </>
        )}
      </div>
    </Overlay>
  );
}
