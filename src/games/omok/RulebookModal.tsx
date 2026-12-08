"use client";

import Overlay from "@/components/Overlay";
import { FIRST_MOVE_BONUS_MS, MAX_DRAW_OFFERS, MAX_TAKEBACKS, OFFER_MS, RULE_INFO, TIMER_INFO } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";
const TABLE = "w-full border-collapse text-xs [&_td]:border [&_td]:border-white/10 light:[&_td]:border-slate-200 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-white/10 light:[&_th]:border-slate-200 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left";
const TIP = "rounded-xl border border-amber-300/30 bg-amber-300/10 light:border-amber-300 light:bg-amber-50 px-3 py-2 text-xs";

/**
 * A 7×7 corner of the board: `b`/`w` = stones as "rc" pairs (row, col 0-6),
 * `x` = the point being explained (red ✖ or green ○), `lines` = guide strokes.
 */
function Mini({ b, w = [], x, ok = false, caption }: { b: string[]; w?: string[]; x: string; ok?: boolean; caption: string }) {
  const U = 12;
  const p = (rc: string) => [U + Number(rc[1]) * U, U + Number(rc[0]) * U] as const;
  return (
    <figure className="flex flex-col items-center gap-1">
      <svg viewBox={`0 0 ${U * 8} ${U * 8}`} className="w-28">
        <rect width={U * 8} height={U * 8} rx={4} fill="#e2b264" />
        {Array.from({ length: 7 }, (_, i) => (
          <g key={i} stroke="#3b2410" strokeWidth={0.5}>
            <line x1={U} y1={U + i * U} x2={U * 7} y2={U + i * U} />
            <line x1={U + i * U} y1={U} x2={U + i * U} y2={U * 7} />
          </g>
        ))}
        {b.map((rc) => (
          <circle key={`b${rc}`} cx={p(rc)[0]} cy={p(rc)[1]} r={U * 0.44} fill="#111" />
        ))}
        {w.map((rc) => (
          <circle key={`w${rc}`} cx={p(rc)[0]} cy={p(rc)[1]} r={U * 0.44} fill="#f5f5f4" stroke="#999" strokeWidth={0.4} />
        ))}
        {ok ? (
          <circle cx={p(x)[0]} cy={p(x)[1]} r={U * 0.4} fill="none" stroke="#16a34a" strokeWidth={1.6} />
        ) : (
          <g stroke="#dc2626" strokeWidth={1.8} strokeLinecap="round">
            <line x1={p(x)[0] - 3.5} y1={p(x)[1] - 3.5} x2={p(x)[0] + 3.5} y2={p(x)[1] + 3.5} />
            <line x1={p(x)[0] - 3.5} y1={p(x)[1] + 3.5} x2={p(x)[0] + 3.5} y2={p(x)[1] - 3.5} />
          </g>
        )}
      </svg>
      <figcaption className="text-center text-[11px] text-white/60 light:text-slate-500">{caption}</figcaption>
    </figure>
  );
}

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="⚫ 오목 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            흑과 백이 번갈아 선이 만나는 점에 돌을 하나씩 둬요. 가로·세로·대각선으로 <span className={EM}>내 돌 5개를 한 줄로 먼저 이으면 승리</span>! 1:1, 한 판 5~15분. 흑이 먼저 두는 만큼 유리해서, 규칙에 따라 흑에게 <b>금수(못 두는 자리)</b>가 생겨요.
          </p>
        </section>

        <section>
          <h3 className={H3}>규칙 세 가지 (방장이 골라요)</h3>
          <table className={TABLE}>
            <thead>
              <tr>
                <th>규칙</th>
                <th>승리</th>
                <th>금수</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{RULE_INFO.renju.label} (추천)</td>
                <td>흑: 정확히 5목 · 백: 5목 이상</td>
                <td>흑만 3-3 · 4-4 · 장목</td>
              </tr>
              <tr>
                <td>{RULE_INFO.korean.label}</td>
                <td>흑·백 모두 정확히 5목 (6목 이상은 승리 아님)</td>
                <td>흑·백 모두 3-3 (4-4·4-3은 OK)</td>
              </tr>
              <tr>
                <td>{RULE_INFO.free.label}</td>
                <td>5목 이상이면 승리</td>
                <td>없음</td>
              </tr>
            </tbody>
          </table>
          <p className="mt-2 text-xs text-white/60 light:text-slate-500">
            <b>5목이 모든 것보다 먼저예요.</b> 5목을 완성하는 수는 3-3이든 4-4든 항상 둘 수 있고 바로 승리.
          </p>
        </section>

        <section>
          <h3 className={H3}>금수 한눈에</h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Mini b={["31", "32", "13", "23"]} x="33" caption="3-3: 열린 3이 두 개" />
            <Mini b={["30", "31", "32", "03", "13", "23"]} x="33" caption="4-4: 4가 두 개" />
            <Mini b={["30", "31", "32", "34", "35"]} x="33" caption="장목: 6개 이상" />
            <Mini b={["31", "32", "13", "23"]} w={["30"]} x="33" ok caption="한쪽 막힌 3은 3이 아님 → 둘 수 있음" />
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
            <li>
              <b>열린 3</b>: 한 수 더 두면 양쪽이 다 열린 4(<code>·●●●●·</code>)가 되는 3. 가운데가 한 칸 빈 3(<code>●·●●</code>)도 3이에요.
            </li>
            <li>
              <b>4</b>: 한 수 더 두면 5목이 되는 줄. 한 줄 안의 <code>●·●●●·●</code>도 4가 두 개라 4-4예요.
            </li>
            <li>렌주룰에서 열린 4로 가는 자리가 흑에게 금수뿐이면 그 3은 가짜 3이라 세지 않아요.</li>
            <li>
              화면의 <span className="text-rose-400">✖</span>가 지금 둘 수 없는 자리예요. 누르면 이유를 알려줘요(공식 렌주는 금수에 두면 패배지만, 여기선 그냥 못 둬요).
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>무르기 · 무승부 · 기권</h3>
          <ul className="list-disc space-y-1 pl-5 text-xs">
            <li>
              ↩ <b>무르기</b>: 상대가 수락하면 내 마지막 돌까지 되돌려요(그 뒤 상대 돌도 함께). 한 판에 {MAX_TAKEBACKS}번까지, 거절당해도 1번 쓴 걸로 쳐요.
            </li>
            <li>
              🤝 <b>무승부 제안</b>: 10수 이후, 같은 판 모양에선 한 번, 한 판에 {MAX_DRAW_OFFERS}번까지. 판이 꽉 차도 무승부.
            </li>
            <li>
              💬 제안을 받으면 {OFFER_MS / 1000}초 안에 수락/거절 — 답이 없으면 거절이에요. 🏳️ 기권은 두 번 눌러 확정.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>시간</h3>
          <p className="text-xs">
            한 수 {TIMER_INFO.blitz.move / 1000}초(⚡) · {TIMER_INFO.normal.move / 1000}초(⏱️) · {TIMER_INFO.relaxed.move / 1000}초(🍵), 첫 두 수는 +{FIRST_MOVE_BONUS_MS / 1000}초. 시간이 지나면 컴퓨터가 무난한 자리에 대신 둬요(상대 5목은 꼭 막음). 세 번 연속 시간이 지나면 AI로 바꿀지 투표가 열려요.
          </p>
        </section>

        <section>
          <h3 className={H3}>화면에서 두는 법</h3>
          <ul className="list-disc space-y-1 pl-5 text-xs">
            <li>점을 누르면 착수. 휴대폰은 기본이 <b>👆 두 번 눌러 착수</b>(한 번은 미리보기, 한 번 더 또는 ✅ 버튼) — 설정에서 끄고 켤 수 있어요. PC는 Enter 착수 · Esc 취소.</li>
            <li>🧊 3D: 드래그로 회전, 두 손가락/휠로 확대, 더블클릭으로 원래 시점. 백이면 백 쪽에서 봐요. 🖼️ 2D는 🔢 수순 번호를 켤 수 있어요.</li>
            <li>
              <span className="text-orange-400">🟠 주황 고리</span> = 상대가 두면 바로 5목인 자리, <span className="text-sky-400">💡 파란 고리</span> = 추천 수(Lv.8 봇의 생각), 빨간 점 = 마지막 수.
            </li>
            <li>끝나면 🔁 복기 슬라이더와 📜 기보로 한 수씩 되감아 볼 수 있어요. 다시하기는 흑·백을 바꿔요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>AI 봇</h3>
          <p className="text-xs">
            Lv.1~3 한눈에 좋아 보이는 자리(Lv.1~2는 가끔 막기를 놓쳐요) · Lv.4~5 공격·수비 균형, 5목은 절대 안 놓침 · Lv.6~7 두 수 앞 · Lv.8~10 네 수~여섯 수 앞 + 연속 4로 이기는 길(VCF) 찾기. 봇은 무르기를 항상 받아주고, 무승부는 판이 거의 찼거나 자기가 많이 불리할 때만 받아요.
          </p>
          <p className={`${TIP} mt-2`}>💡 흑은 한가운데에서 시작해 3을 두 방향으로 만들고, 백은 흑의 열린 3을 바로 한쪽 막는 게 기본이에요. 4-3(4와 열린 3을 동시에)이 대표적인 필승 모양!</p>
        </section>
      </div>
    </Overlay>
  );
}
