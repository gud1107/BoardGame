"use client";

import { useState } from "react";
import Overlay from "@/components/Overlay";
import { BALL_INFO, BALL_KINDS, BOWL_CD_MS, DASH_CD_MS, ITEM_INFO, PTS_BOWL, PTS_DRAW, PTS_PLACE, PTS_STAR, SEAT_COLOR_NAMES, SEAT_SYMBOLS } from "./data";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500";
const LIST = "list-disc space-y-1.5 pl-4 text-white/70 light:text-slate-600";

type Tab = "basic" | "controls" | "balls" | "items" | "party";
const TABS: { id: Tab; label: string }[] = [
  { id: "basic", label: "🎳 기본" },
  { id: "controls", label: "🎮 조작" },
  { id: "balls", label: "🌀 공 종류" },
  { id: "items", label: "🛡️ 아이템" },
  { id: "party", label: "😈 파티·볼러" },
];

/** 게임 중 📖 버튼 — 전체 룰북(boardGameRule/핀의반격/핀의반격.md)의 앱 적용판 요약. */
export default function RulebookModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("basic");
  return (
    <Overlay title="📖 핀의 반격 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-4 text-sm text-white/80 light:text-slate-700">
        <div className="flex flex-wrap gap-1.5" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`rounded-full border px-3 py-1 text-xs font-bold ${tab === t.id ? "border-amber-400 bg-amber-500/20 text-amber-100 light:text-amber-800" : "border-white/15 text-white/60 light:border-slate-300 light:text-slate-600"}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "basic" && (
          <>
            <section>
              <h3 className={H3}>목표</h3>
              <p className="break-keep text-white/70 light:text-slate-600">
                이번엔 <b>내가 볼링핀</b>이에요! 거대한 레인의 핀 데크 위에서, 저 끝에서 굴러오는 볼링공을 피해 <b>최대한 오래 서 있으면</b> 돼요. 공에 한 번 맞으면 쓰러져요.
              </p>
            </section>
            <section>
              <h3 className={H3}>두 가지 방법</h3>
              <ul className={LIST}>
                <li>
                  <b>🏆 혼자 기록 도전</b> — 끝없이 버티며 몇 초 버텼는지 기록해요. 내 최고 기록은 이 기기에, 공개 랭킹(🏆 혼자 최고 기록)에도 올라가요.
                </li>
                <li>
                  <b>🎉 파티 생존</b> (2~6명) — 한 레인에서 마지막까지 서 있는 사람이 라운드 1등. 1·3·5라운드 점수 합으로 우승을 가려요. 빈자리는 AI 봇(Lv.1~10).
                </li>
              </ul>
            </section>
            <section>
              <h3 className={H3}>점점 어려워져요</h3>
              <ul className={LIST}>
                <li>시간이 갈수록 공이 더 자주, 더 빨리 와요 (2분이면 처음의 1.8배).</li>
                <li>새 공 종류가 차례로 나와요 — 처음엔 🎳 볼링공뿐이다가 ⚡ 총알 공 · 🌀 훅 볼 · 🌕 왕 볼 · 🧱 볼 벽 · 🏀 통통 볼 · 💥 분열 볼.</li>
                <li>공의 40%쯤은 누군가를 노리고 굴러와요 — 구석에 가만히 있으면 위험해요.</li>
              </ul>
            </section>
            <section>
              <h3 className={H3}>지나갈 길이 보여요</h3>
              <p className="break-keep text-white/70 light:text-slate-600">
                핀 데크에 곧 닿을 공은 <b>바닥에 점선으로 지나갈 길</b>이 그려져요. 곧 올수록 밝아지고, 휘는 공은 휘게, 통통 볼은 낮게 지나가는 곳에만 그려져요. 점 크기가 공 크기예요.
              </p>
            </section>
          </>
        )}

        {tab === "controls" && (
          <>
            <section>
              <h3 className={H3}>키보드</h3>
              <ul className={LIST}>
                <li>WASD / 방향키 — 움직이기 (얼음과 달리 바로 서요)</li>
                <li>Space / K — 점프: 작은 공(🎳 ⚡ 🌀 💥)은 타이밍 맞춰 넘을 수 있어요. 🌕 왕 볼 · 🧱 볼 벽은 못 넘어요.</li>
                <li>Shift / J — 대시: 누른 쪽으로 휙 미끄러져요 ({DASH_CD_MS / 1000}초마다). 무적은 아니에요.</li>
                <li>C — 카메라 바꾸기 (뒤에서 → 1인칭 → 위에서)</li>
              </ul>
            </section>
            <section>
              <h3 className={H3}>터치</h3>
              <ul className={LIST}>
                <li>왼쪽 아무 데나 끌어서 이동, 오른쪽 ⤴ 점프 · 💨 대시 버튼.</li>
              </ul>
            </section>
            <section>
              <h3 className={H3}>판정</h3>
              <ul className={LIST}>
                <li>판정은 너그러워요 — 몸 가장자리를 살짝 스치는 건 맞은 게 아니라 <b>💨 아슬!</b>이에요.</li>
                <li>온라인 판은 방장 기기가 판정해요. 인터넷이 느리면 조금 일찍 피하세요.</li>
              </ul>
            </section>
          </>
        )}

        {tab === "balls" && (
          <section>
            <h3 className={H3}>공 종류 (등장 순서)</h3>
            <ul className="flex flex-col gap-2">
              {BALL_KINDS.map((k) => (
                <li key={k} className="flex items-start gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 light:border-slate-200">
                  <span className="text-xl leading-none">{BALL_INFO[k].emoji}</span>
                  <span className="break-keep">
                    <b>{BALL_INFO[k].name}</b> <span className="text-white/50 light:text-slate-400">({BALL_INFO[k].unlock === 0 ? "처음부터" : `${BALL_INFO[k].unlock}초부터`})</span> — {BALL_INFO[k].desc}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {tab === "items" && (
          <section>
            <h3 className={H3}>아이템 (방 옵션으로 끌 수 있어요)</h3>
            <ul className={LIST}>
              {Object.values(ITEM_INFO).map((it) => (
                <li key={it.name}>
                  {it.emoji} <b>{it.name}</b> — {it.desc}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-white/50 light:text-slate-400">혼자 기록 도전에는 ⭐ 별이 안 나와요. 아이템은 9초쯤마다 핀 데크 빈 곳에 떠요.</p>
          </section>
        )}

        {tab === "party" && (
          <>
            <section>
              <h3 className={H3}>라운드 점수</h3>
              <ul className={LIST}>
                <li>
                  끝까지 선 사람 +{PTS_PLACE[0]} · 2등 +{PTS_PLACE[1]}(3인 이상) · 3등 +{PTS_PLACE[2]}(4인 이상)
                </li>
                <li>⭐ 별 +{PTS_STAR} · 😈 볼러 공으로 쓰러뜨리면 +{PTS_BOWL}</li>
                <li>마지막 사람들이 같은 순간 쓰러지면 그 사람들끼리 +{PTS_DRAW}씩</li>
                <li>동점이면 라운드 1등 수 → 버틴 시간 순</li>
              </ul>
            </section>
            <section>
              <h3 className={H3}>😈 볼러의 복수 (옵션)</h3>
              <ul className={LIST}>
                <li>쓰러진 사람은 파울 라인 위 볼러가 돼요. ←→로 조준하고 Space/Shift(터치는 🎳 버튼)로 공을 굴려요.</li>
                <li>{BOWL_CD_MS / 1000}초에 한 번, 곧게 굴러가는 🎳 볼링공만 굴릴 수 있어요.</li>
              </ul>
            </section>
            <section>
              <h3 className={H3}>밀치기</h3>
              <ul className={LIST}>
                <li>대시로 다른 핀을 들이받으면 상대가 크게 밀리고 잠깐 휘청여요. 점수는 없지만 공 앞으로 밀어 넣을 수 있어요.</li>
              </ul>
            </section>
            <section>
              <h3 className={H3}>자리 표시</h3>
              <p className="text-white/70 light:text-slate-600">
                색과 모양을 함께 써요: {SEAT_SYMBOLS.map((s, i) => `${s} ${SEAT_COLOR_NAMES[i]}`).join(" · ")}
              </p>
            </section>
          </>
        )}
      </div>
    </Overlay>
  );
}
