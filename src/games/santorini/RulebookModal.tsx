"use client";

import Overlay from "@/components/Overlay";
import { DRAFT_MS, FIRST_ROUND_BONUS_MS, GOD_IDS, GOD_INFO, SUPPLY_START, TIMER_INFO } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-sky-300 light:text-sky-700";
const TABLE = "w-full border-collapse text-xs [&_td]:border [&_td]:border-white/10 light:[&_td]:border-slate-200 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-white/10 light:[&_th]:border-slate-200 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left";
const TIP = "rounded-xl border border-sky-300/30 bg-sky-300/10 light:border-sky-300 light:bg-sky-50 px-3 py-2 text-xs";

/** Side view of one cell: grass, level 1-3 and a dome. */
function LevelsFigure() {
  const block = (x: number, y: number, w: number, h: number, fill: string) => <rect x={x - w / 2} y={y} width={w} height={h} rx={1.2} fill={fill} stroke="#7a6f5b" strokeWidth={0.5} />;
  const col = (x: number, label: string, h: number, dome = false, worker?: string) => (
    <g key={label}>
      <rect x={x - 13} y={60} width={26} height={4} fill="#76a34b" />
      {h >= 1 && block(x, 50, 22, 10, "#e9e2d2")}
      {h >= 2 && block(x, 40, 18, 10, "#f2ede2")}
      {h >= 3 && block(x, 31, 14, 9, "#ffffff")}
      {dome && <path d={`M ${x - 7} ${60 - h * 9.7} A 7 7 0 0 1 ${x + 7} ${60 - h * 9.7} Z`} fill="#1d5fd6" />}
      {worker && <circle cx={x} cy={60 - h * 9.7 - 5} r={4} fill={worker} stroke="#111" strokeWidth={0.6} />}
      <text x={x} y={72} textAnchor="middle" fontSize={5} fill="currentColor">
        {label}
      </text>
    </g>
  );
  return (
    <figure className="flex flex-col items-center gap-1">
      <svg viewBox="0 0 170 76" className="w-full max-w-md text-white/70 light:text-slate-600">
        {col(18, "땅", 0, false, "#ef4444")}
        {col(52, "1층", 1)}
        {col(86, "2층", 2, false, "#ef4444")}
        {col(120, "3층", 3)}
        {col(152, "돔", 3, true)}
        <path d="M 92 22 Q 104 10 116 20" fill="none" stroke="#4ade80" strokeWidth={1.2} markerEnd="url(#rb-ar)" />
        <text x={104} y={8} textAnchor="middle" fontSize={5} fill="#4ade80">
          2층 → 3층 = 승리!
        </text>
        <defs>
          <marker id="rb-ar" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto">
            <path d="M0 0L10 5L0 10z" fill="#4ade80" />
          </marker>
        </defs>
      </svg>
      <figcaption className="text-center text-[11px] text-white/60 light:text-slate-500">올라갈 땐 한 층씩, 내려갈 땐 몇 층이든 · 돔이 덮이면 아무도 못 가요</figcaption>
    </figure>
  );
}

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🏛️ 산토리니 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            에게해의 작은 섬 5×5칸. 내 차례마다 일꾼 하나를 <b>한 칸 옮기고</b>, 그 일꾼 옆에 <b>한 층 지어요</b>. 1층 → 2층 → 3층 → 돔. 내 일꾼이 <span className={EM}>3층 위로 걸어 올라가면 승리</span>! 2~3인 개인전, 4인은 2:2 팀전, 약 10~20분. 원하면 <b>신의 능력</b> 10종을 더해요.
          </p>
        </section>

        <section>
          <h3 className={H3}>0. 처음이라면 이것만 기억하세요</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              <b>일꾼(노란 고리)을 누르고 → 초록 원판 칸</b>을 누르면 이동. 그다음 <b>흰 미리보기</b>가 뜬 칸을 누르면 한 층 지어요.
            </li>
            <li>
              올라갈 땐 <b>한 층까지</b>만. 상대가 2층에서 3층 옆에 서면 화면에 <b>⚠️ 붉은 깃발</b> — 그 3층에 <b>돔</b>을 올려 막아요.
            </li>
            <li>
              헷갈리면 <b>💡 추천 수</b>, 잘못 옮겼으면 짓기 전에 <b>↩ 되돌리기</b>.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>1. 준비</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>섬 25칸(열 A~E, 행 1~5). 블록은 원작 수량 그대로 1층 {SUPPLY_START.l1} · 2층 {SUPPLY_START.l2} · 3층 {SUPPLY_START.l3} · 돔 {SUPPLY_START.dome}개 — 떨어지면 그 층은 더 못 지어요.</li>
            <li>첫 차례는 무작위. 첫 차례 사람부터 차례대로 내(팀) 일꾼 2개를 빈 칸에 놓아요. 가운데가 갈 곳이 많아 유리해요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>2. 한 차례 = 이동 → 건설</h3>
          <LevelsFigure />
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              <b>이동</b>: 일꾼 하나를 둘레 8칸 중 한 칸으로(대각선 OK). 빈 칸이고 돔이 없어야 해요. <b>올라가기는 한 층까지</b>, 내려가기는 몇 층이든.
            </li>
            <li>
              <b>건설</b>: <b>방금 옮긴 일꾼</b> 둘레 8칸 중 빈 칸 하나에 한 층. 3층 위엔 돔. 방금 떠난 칸에도 지을 수 있어요.
            </li>
            <li>
              <b>승리</b>: 이동으로 2층에서 <b>3층 위로 올라서는 순간</b>(짓기 전에 바로 끝). 3층에서 옆 3층으로 옮기는 건 승리가 아니에요.
            </li>
            <li>
              <b>탈락</b>: 차례가 왔는데 옮길 수 없거나, 어디로 옮겨도 지을 곳이 없으면 탈락. 2인·팀전은 그대로 패배, 3인은 그 사람 일꾼을 치우고 나머지끼리 계속해요. 다른 사람이 모두 탈락하면 승리.
            </li>
          </ul>
          <p className={`${TIP} mt-2`}>
            💡 화면은 &quot;옮긴 뒤 지을 곳이 없는 이동&quot;을 처음부터 보여주지 않아요. 원작에선 그런 이동을 하면 지는데, 다른 이동이 있으면 아무도 고르지 않고 다른 이동이 없으면 어차피 탈락이라 결과는 같아요.
          </p>
        </section>

        <section>
          <h3 className={H3}>3. 신의 능력 (방 옵션)</h3>
          <p className="mb-2">
            <b>📜 끔</b>(고전) · <b>🎲 무작위</b>(사람·팀마다 다른 신) · <b>🃏 드래프트</b>(사람 수+1장 중 <b>가장 늦게 두는 사람부터</b> 고르기, 첫 차례 사람은 남은 두 장 중에서 — 드래프트 {DRAFT_MS / 1000}초). 능력은 써도 되고 안 써도 돼요(아테나·판은 항상 켜짐).
          </p>
          <table className={TABLE}>
            <thead>
              <tr>
                <th>신</th>
                <th>언제</th>
                <th>능력</th>
              </tr>
            </thead>
            <tbody>
              {GOD_IDS.map((g) => (
                <tr key={g}>
                  <td className="whitespace-nowrap font-bold">
                    {GOD_INFO[g].emoji} {GOD_INFO[g].name}
                  </td>
                  <td className="whitespace-nowrap">{GOD_INFO[g].when}</td>
                  <td>{GOD_INFO[g].power}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
            <li>아폴론에게 자리를 바뀐 일꾼, 미노타우로스에게 밀린 일꾼은 3층에 놓여도 승리가 아니에요(스스로 올라간 게 아니라서).</li>
            <li>아르테미스는 두 이동 중 어느 쪽에서든 3층에 오르면 승리. 데메테르·헤파이스토스는 첫 건설 뒤 &quot;그만 짓기&quot;로 멈출 수 있어요.</li>
            <li>헤르메스 걷기: &quot;🪽 헤르메스 걷기&quot; → 일꾼 누르기 → 같은 높이로 이어진 하늘색 칸 누르기(두 일꾼 다 가능) → &quot;걷기 확정&quot; → 둘 중 하나 옆에 짓기.</li>
            <li>프로메테우스: &quot;🔥 이동 전에 먼저 짓기&quot; → 지을 칸 → 그 일꾼이 위로 오르지 않고 이동 → 또 짓기.</li>
            <li>아틀라스: 건설 단계에 &quot;🌍 돔으로 짓기&quot;를 켜면 어느 높이에든 돔.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>4. 시간 제한</h3>
          <table className={TABLE}>
            <thead>
              <tr>
                <th>단계</th>
                {(["blitz", "normal", "relaxed"] as const).map((t) => (
                  <th key={t}>{TIMER_INFO[t].label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ["일꾼 놓기", "place"],
                  ["이동", "move"],
                  ["건설", "build"],
                ] as const
              ).map(([label, k]) => (
                <tr key={k}>
                  <td>{label}</td>
                  {(["blitz", "normal", "relaxed"] as const).map((t) => (
                    <td key={t}>{TIMER_INFO[t][k] / 1000}초</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs">첫 바퀴는 +{FIRST_ROUND_BONUS_MS / 1000}초. 시간이 지나면 그 차례를 엔진이 대신 끝까지 둬요(모든 화면에서 같은 결과). 3번 연속 시간 초과나 연결 끊김이면 &quot;AI로 바꿀까요?&quot; 투표.</p>
        </section>

        <section>
          <h3 className={H3}>5. 전략 한 줌</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <b>높이가 힘</b>: 2층 일꾼 옆에 3층이 두 군데 생기면 한 번에 둘 다 막을 수 없어요(이중 위협).
            </li>
            <li>
              <b>돔은 방패</b>: 상대가 오르려는 3층엔 돔. 단, 돔은 내 길도 막아요.
            </li>
            <li>
              <b>가운데를 지켜요</b>: 가장자리 일꾼은 갈 곳이 적어 갇히기 쉬워요. 상대 일꾼을 구석에 가두면 탈락시킬 수도 있어요.
            </li>
            <li>
              <b>상대 옆에 2층을 짓지 마세요</b>: 상대가 먼저 올라가요. 상대가 못 오를 높이 차(2층 이상)를 만드는 것도 방법.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>6. AI 봇 레벨</h3>
          <p>
            봇은 이동 + 건설을 한 차례 통째로 계획해요. Lv.1~5는 한 차례 앞(모든 레벨이 &quot;상대가 다음에 바로 이길 수 있는지&quot;는 봐요), Lv.6~8은 상대 응수까지 두 차례, Lv.9~10은 세 차례 앞을 내다봐요. 셀프플레이에서 Lv.10은 Lv.1에게 60판 전승, 같은 레벨끼리 선·후공은 53:47.
          </p>
        </section>
      </div>
    </Overlay>
  );
}
