"use client";

import Overlay from "@/components/Overlay";
import { BALLS, MAX_TAKEBACKS, OFFER_MS, REMOVE_MS, RULE_INFO, TIMER_INFO } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-emerald-300 light:text-emerald-700";
const TABLE = "w-full border-collapse text-xs [&_td]:border [&_td]:border-white/10 light:[&_td]:border-slate-200 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-white/10 light:[&_th]:border-slate-200 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left";
const TIP = "rounded-xl border border-emerald-300/30 bg-emerald-300/10 light:border-emerald-300 light:bg-emerald-50 px-3 py-2 text-xs";

/**
 * A top-down 4×4 base: `l`/`d` = light/dark balls as "xy" pairs (0-3),
 * `up` = balls on the 2nd level as "xy" (0-2, sitting between four),
 * `ring` = cells outlined (gold = a square, teal = a spot you may use).
 */
function Mini({ l = [], d = [], up = [], ring = [], ringColor = "#facc15", caption }: { l?: string[]; d?: string[]; up?: { xy: string; c: "l" | "d" }[]; ring?: string[]; ringColor?: string; caption: string }) {
  const U = 22;
  const p = (xy: string, lvl = 0) => [U * 0.9 + (Number(xy[0]) + lvl * 0.5) * U, U * 0.9 + (3 - Number(xy[1]) - lvl * 0.5) * U] as const;
  const ball = (x: number, y: number, c: "l" | "d", key: string) => <circle key={key} cx={x} cy={y} r={U * 0.46} fill={c === "l" ? "#ecd3a6" : "#5b3520"} stroke="rgba(0,0,0,.35)" strokeWidth={0.8} />;
  return (
    <figure className="flex flex-col items-center gap-1">
      <svg viewBox={`0 0 ${U * 4.8} ${U * 4.8}`} className="w-28">
        <rect width={U * 4.8} height={U * 4.8} rx={8} fill="#d9b37e" />
        {Array.from({ length: 16 }, (_, i) => {
          const [x, y] = p(`${i % 4}${Math.floor(i / 4)}`);
          return <circle key={i} cx={x} cy={y} r={U * 0.4} fill="rgba(60,30,8,.25)" />;
        })}
        {l.map((xy) => ball(...p(xy), "l", `l${xy}`))}
        {d.map((xy) => ball(...p(xy), "d", `d${xy}`))}
        {up.map((u) => ball(...p(u.xy, 1), u.c, `u${u.xy}`))}
        {ring.map((xy) => {
          const [x, y] = p(xy);
          return <circle key={`r${xy}`} cx={x} cy={y} r={U * 0.5} fill="none" stroke={ringColor} strokeWidth={2.4} />;
        })}
      </svg>
      <figcaption className="text-center text-[11px] text-white/60 light:text-slate-500">{caption}</figcaption>
    </figure>
  );
}

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🔺 피라미드 쌓기 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            두 사람이 나무 공 {BALLS}개씩 들고, 4×4 판 위에 번갈아 공을 놓아 <b>4층 피라미드</b>(16 + 9 + 4 + 1 = 30칸)를 쌓아요. <span className={EM}>꼭대기에 마지막 공을 올리는 사람이 승리</span>하고, 내 차례가 왔는데 남은 공이 없으면 패배예요. 결국 <b>공을 아끼는 사람</b>이 이기는 게임! 1:1, 한 판 5~15분.
          </p>
        </section>

        <section>
          <h3 className={H3}>내 차례에 할 수 있는 것 (둘 중 하나)</h3>
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>
              <b>🟤 공 놓기</b> — 내 남은 공 하나를 빈 자리에 놓아요. 1층은 아무 데나, 2층부터는 <b>아래 공 4개가 모두 받치는 자리</b>에만 놓을 수 있어요(색은 상관없음).
            </li>
            <li>
              <b>⬆️ 공 올리기</b> — 판 위에 있는 <b>내 공</b> 중 위에 아무것도 없는 공을 <b>더 높은 층</b>의 빈 자리로 옮겨요. 내 남은 공을 쓰지 않으니 <span className={EM}>공 1개를 아낀 셈</span>. 단, 그 공이 받치고 있던 자리로는 못 옮겨요.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>✨ 정사각형을 만들면 공 되찾기</h3>
          <p className="mb-2">
            방금 놓은(또는 올린) 공으로 <b>같은 색 공 4개가 2×2 정사각형</b>이 되면, 판 위의 <b>위에 아무것도 없는 내 공</b>을 1개 또는 2개 다시 가져와요(방금 놓은 공도 OK). 어느 층에서 만들어도 돼요. 되찾기는 선택이라 &lsquo;회수 끝내기&rsquo;로 바로 끝낼 수도 있어요.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Mini l={["00", "10", "01", "11"]} d={["20", "30"]} ring={["00", "10", "01", "11"]} caption="밝은 공 2×2 → 1~2개 되찾기" />
            <Mini l={["00", "10", "01"]} d={["11", "20", "21"]} up={[{ xy: "00", c: "d" }]} caption="2층 공은 아래 4개가 받쳐야 해요" />
            <Mini l={["00", "10", "01"]} d={["20", "21", "30"]} ring={["11"]} ringColor="#f97316" caption="🟠 상대가 여기 두면 정사각형 — 막기!" />
          </div>
        </section>

        <section>
          <h3 className={H3}>규칙 두 가지 (방장이 골라요)</h3>
          <table className={TABLE}>
            <thead>
              <tr>
                <th>규칙</th>
                <th>공을 되찾는 모양</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{RULE_INFO.classic.label} (추천)</td>
                <td>같은 색 2×2 정사각형 (1·2·3층 어디서든)</td>
              </tr>
              <tr>
                <td>{RULE_INFO.lines.label}</td>
                <td>정사각형 + 1층 가로·세로 4개 한 줄 + 2층 가로·세로 3개 한 줄</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section>
          <h3 className={H3}>시간 · 무르기 · 기권</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              한 수 {TIMER_INFO.blitz.move / 1000} · {TIMER_INFO.normal.move / 1000} · {TIMER_INFO.relaxed.move / 1000}초(방 옵션), 되찾기는 {REMOVE_MS / 1000}초. 시간이 지나면 컴퓨터가 무난한 수를 대신 두고, 3번 연속이면 AI 대체 투표가 열려요.
            </li>
            <li>
              ↩ 무르기는 상대가 수락해야 해요(한 판 {MAX_TAKEBACKS}번, {OFFER_MS / 1000}초 안에 답이 없으면 거절). 수락되면 내 마지막 차례 직전으로 돌아가요.
            </li>
            <li>🏳️ 기권하면 바로 상대 승리.</li>
          </ul>
        </section>

        <section className="flex flex-col gap-2">
          <h3 className={H3}>이기는 요령</h3>
          <div className={TIP}>💰 남은 공 수가 곧 점수예요. 상대보다 공이 많으면 꼭대기는 자연히 내 차지가 돼요.</div>
          <div className={TIP}>⬆️ 올릴 수 있으면 올리세요 — 판 위의 공은 그대로인데 내 남은 공은 하나 덜 써요.</div>
          <div className={TIP}>🟠 같은 색 3개 + 빈칸 1개는 위험 신호. 상대 것이면 먼저 막고, 내 것이면 노려요.</div>
          <div className={TIP}>🧱 1층에 내가 놓은 공이 상대의 2층 자리를 열어 주기도 해요. 놓기 전에 &lsquo;이 공으로 누가 위층을 쓰게 되나&rsquo;를 보세요.</div>
        </section>
      </div>
    </Overlay>
  );
}
