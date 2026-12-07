"use client";

import Overlay from "@/components/Overlay";
import { BIG_NODES, FIRST_TURN_BONUS_MS, MOVE_MS, NODE_XY, THROW_MS, TILE_COUNT, TILE_INFO, TILE_KINDS, YUT_INFO, YUT_VALUES, yutOdds } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";
const TABLE = "w-full border-collapse text-xs [&_td]:border [&_td]:border-white/10 light:[&_td]:border-slate-200 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-white/10 light:[&_th]:border-slate-200 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left";
const TIP = "rounded-xl border border-amber-300/30 bg-amber-300/10 light:border-amber-300 light:bg-amber-50 px-3 py-2 text-xs";

/** The board with the three shortcut routes drawn on it. */
function MiniBoard() {
  const P = 8;
  const pt = (n: number) => ({ x: P + NODE_XY[n][0] * (100 - 2 * P), y: P + NODE_XY[n][1] * (100 - 2 * P) });
  const route = (nodes: number[], color: string, dash?: string) => <polyline points={nodes.map((n) => `${pt(n).x},${pt(n).y}`).join(" ")} fill="none" stroke={color} strokeWidth={2.2} strokeDasharray={dash} strokeLinecap="round" strokeLinejoin="round" opacity={0.9} />;
  return (
    <figure className="flex flex-col items-center gap-1">
      <svg viewBox="0 0 100 100" className="w-56 max-w-full rounded-lg bg-[#f1dfb8]">
        <rect x={P} y={P} width={100 - 2 * P} height={100 - 2 * P} fill="none" stroke="#6b3d16" strokeWidth={0.6} />
        <line x1={pt(5).x} y1={pt(5).y} x2={pt(15).x} y2={pt(15).y} stroke="#6b3d16" strokeWidth={0.6} />
        <line x1={pt(10).x} y1={pt(10).y} x2={pt(0).x} y2={pt(0).y} stroke="#6b3d16" strokeWidth={0.6} />
        {route([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 0], "#9ca3af", "2 2")}
        {route([5, 20, 21, 22, 23, 24, 15], "#f97316")}
        {route([10, 25, 26, 22, 27, 28, 0], "#2563eb")}
        {route([21, 22, 27], "#16a34a")}
        {NODE_XY.map((_, n) => (
          <circle key={n} cx={pt(n).x} cy={pt(n).y} r={BIG_NODES.has(n) ? 4.2 : 2.6} fill={BIG_NODES.has(n) ? "#c9a06a" : "#fff7e6"} stroke="#6b3d16" strokeWidth={0.5} />
        ))}
        <text x={pt(0).x} y={pt(0).y + 7.5} textAnchor="middle" fontSize={4} fontWeight={800} fill="#6b3d16">
          출발·골
        </text>
        <text x={pt(0).x - 1} y={pt(0).y - 12} textAnchor="end" fontSize={4} fill="#6b3d16">
          ↑ 시작
        </text>
      </svg>
      <figcaption className="text-center text-[11px] text-white/60 light:text-slate-500">
        회색 점선 = 바깥 한 바퀴(20칸) · <span className="text-orange-400">주황</span> = 모 모퉁이에 멈췄을 때 · <span className="text-blue-400">파랑</span> = 뒷모 모퉁이에 멈췄을 때(가장 짧음) · <span className="text-green-500">초록</span> = 한가운데(방)에 멈췄을 때
      </figcaption>
    </figure>
  );
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  const odds = yutOdds(true);
  const oddsNoBack = yutOdds(false);
  return (
    <Overlay title="🥢 윷판 대소동 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            설날 마당의 그 <span className={EM}>윷놀이</span>를 온라인으로! 윷가락 4개를 던져 나온 만큼 말을 옮기고, 내 말끼리 <b>업고</b>, 상대 말을 <b>잡고</b>, 모퉁이에서 <b>지름길</b>로 질러서 말을 모두 먼저 집(참먹이)으로 돌려보내면 이겨요. <b>🎪 대소동 모드</b>에선 판 위에 선물·방패·덫·순풍 칸이 생겨 한 판이 더 시끌벅적해져요. 2~4인(4인은 2:2 팀전 가능), 약 8~15분.
          </p>
        </section>

        <section>
          <h3 className={H3}>0. 처음이라면 이것만 기억하세요</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              내 차례에 <b>🥢 윷 던지기</b>(스페이스바도 돼요). <b>윷·모</b>가 나오면 한 번 더 던져요.
            </li>
            <li>
              다 던졌으면 <b>나온 결과를 하나 고르고 → 빛나는 말을 누르면</b> 움직여요. 오른쪽 목록에 &quot;💥잡기 · 🤝업기 · 🏁골인&quot;처럼 결과가 미리 적혀 있어서 그냥 눌러도 돼요.
            </li>
            <li>
              헷갈리면 <b>💡 추천 수 보기</b>. 판의 칸을 누르면 그 칸이 무엇인지 설명해줘요.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>1. 윷 던지기 — 결과와 확률</h3>
          <p className="mb-2">
            윷가락은 평평한 <b>배</b>와 둥근 <b>등</b>이 있어요. 배가 위로 나온 가락 수로 결과가 정해져요. 가락 하나에는 &quot;빽&quot; 표시가 있어서, <b>그 가락 하나만</b> 배가 나오면 <b>빽도</b>예요. 진짜 윷가락처럼 배가 나올 확률이 조금 더 높아요(가락당 58%).
          </p>
          <table className={TABLE}>
            <thead>
              <tr>
                <th>결과</th>
                <th>배가 나온 가락</th>
                <th>이동</th>
                <th>확률 (빽도 없음일 때)</th>
              </tr>
            </thead>
            <tbody>
              {YUT_VALUES.map((v) => (
                <tr key={v}>
                  <td className="whitespace-nowrap font-bold" style={{ color: YUT_INFO[v].color }}>
                    {YUT_INFO[v].animal} {YUT_INFO[v].name}
                  </td>
                  <td>{v === -1 ? "빽 표시 가락 1개만" : v === 5 ? "0개 (모두 등)" : v === 1 ? "1개 (빽 표시 아닌 것)" : `${v}개`}</td>
                  <td>{YUT_INFO[v].steps}</td>
                  <td className="tabular-nums">
                    {pct(odds[v])}
                    {v === -1 ? " (0%)" : v === 1 ? ` (${pct(oddsNoBack[1])})` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-white/60 light:text-slate-500">개·걸이 가장 흔하고(각 33~36%), 모는 약 3%로 아주 귀해요. 윷·모가 연달아 나오면 결과가 계속 쌓여요(예: 모 → 윷 → 걸 = 5·4·3을 차례로 씀).</p>
        </section>

        <section>
          <h3 className={H3}>2. 한 차례의 흐름</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>던질 기회는 1번. 윷·모가 나오면 +1번, 상대 말을 잡아도 +1번.</li>
            <li>
              던진 결과들은 <b>원하는 순서로, 원하는 말에</b> 하나씩 써요. 새 말을 판에 올려도 되고, 이미 나간 말을 더 움직여도 돼요.
            </li>
            <li>
              결과는 <b>반드시 써야</b> 해요. 쓸 수 있는 말이 하나도 없을 때만(예: 판에 말이 없는데 빽도) 그 결과는 <b>무효</b>가 돼요.
            </li>
            <li>결과를 다 쓰면 다음 사람(시계 방향) 차례.</li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>3. 윷판과 지름길</h3>
          <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
            <MiniBoard />
            <ul className="list-disc space-y-1 pl-5">
              <li>
                말은 오른쪽 아래 <b>참먹이(출발)</b>에서 시작해 <b>위로 → 왼쪽으로 → 아래로 → 오른쪽으로</b>(시계 반대 방향) 한 바퀴 돌아와요. 바깥으로만 돌면 20칸.
              </li>
              <li>
                <b>큰 동그라미</b>(모퉁이 3곳 + 한가운데 &quot;방&quot;)에 <b>딱 멈추면</b>, 다음 이동은 대각선 <b>지름길</b>로 가요. 지나가기만 하면 지름길을 못 타요.
              </li>
              <li>
                오른쪽 위 <b>모 모퉁이</b>에 멈추면 → 대각선으로 가운데를 지나 왼쪽 아래 찌모로(11칸 남음). 왼쪽 위 <b>뒷모</b>에 멈추면 → 가운데를 지나 곧장 참먹이로(6칸 남음, 가장 짧음).
              </li>
              <li>
                대각선을 타다가 <b>한가운데(방)에 딱 멈추면</b>, 다음엔 참먹이 쪽 짧은 대각선으로 꺾어요(3칸 남음).
              </li>
            </ul>
          </div>
        </section>

        <section>
          <h3 className={H3}>4. 업기 · 잡기 · 빽도</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <b>🤝 업기</b>: 내 말이 있는 칸에 멈추면 그 말을 업어요. 업힌 말들은 한 덩어리로 같이 움직이고(&quot;2동·3동&quot;), 같이 골인해요. 대신 잡히면 <b>한꺼번에</b> 출발점으로!
            </li>
            <li>
              <b>💥 잡기</b>: 상대 말이 있는 칸에 <b>딱 멈추면</b> 그 말(업힌 말 전부)을 출발점으로 돌려보내고 <b>한 번 더 던져요</b>. 지나가기만 하면 못 잡아요.
            </li>
            <li>
              <b>↩ 빽도</b>: 판 위의 말 하나(덩어리)를 <b>왔던 길로 1칸</b> 되돌려요. 뒤로 간 칸에 상대가 있으면 잡을 수도 있어요! 판에 말이 하나도 없으면 무효. 첫 칸(도 자리)에서 빽도면 참먹이로 돌아가 서는데, 그 말은 다음에 아무 결과나 나오면 바로 골인해요.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>5. 골인 · 승리</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              참먹이를 <b>지나가면</b> 골인(🏁). 기본 규칙(전통)은 참먹이에 <b>딱 멈추면 아직 골인이 아니라</b> 거기서 기다렸다가, 다음에 아무 결과나 쓰면 골인이에요. 방 옵션에서 &quot;밟으면 바로 골인&quot;으로 바꿀 수 있어요.
            </li>
            <li>
              자기(팀) 말을 <b>모두 먼저 골인</b>시키면 승리! 나머지 순위는 골인한 말 수 → 판 위에서 간 거리 순이에요. 팀전은 같은 팀이 같은 순위.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>6. 🎪 대소동 칸 (대소동 모드)</h3>
          <p className="mb-2">
            판 위에 이벤트 칸이 항상 {TILE_COUNT}개 있어요. 그 칸에 <b>딱 멈춰야</b> 발동하고(지나가면 아무 일 없음), 한 번 쓰면 사라진 뒤 <b>다른 빈 칸에 새로 생겨요</b>. 모퉁이·한가운데·참먹이·첫 두 칸에는 생기지 않아요.
          </p>
          <table className={TABLE}>
            <tbody>
              {TILE_KINDS.map((k) => (
                <tr key={k}>
                  <td className="whitespace-nowrap font-bold">
                    {TILE_INFO[k].emoji} {TILE_INFO[k].name}
                  </td>
                  <td>{TILE_INFO[k].desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-white/60 light:text-slate-500">
            <li>🚀 순풍으로 간 칸·🪤 덫으로 밀려난 칸에 상대가 있으면 잡고, 내 말이 있으면 업어요. 거기 또 다른 이벤트 칸이 있으면 이어서 발동해요(최대 3번).</li>
            <li>🛡️ 방패 말이 있는 칸에는 다른 편이 <b>멈출 수 없어요</b>(그 결과로는 그 말을 고를 수 없음). 방패는 그 말이 다시 움직이면 사라져요. 순풍·덫이 방패 칸에 떨어지면 그 효과는 헛돌아요(제자리).</li>
            <li>골인하는 이동에는 이벤트가 발동하지 않아요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>7. 🤝 2:2 팀전 (4인)</h3>
          <p>
            1·3번 자리가 <b>홍팀</b>, 2·4번 자리가 <b>청팀</b>. 차례는 홍→청→홍→청으로 번갈아 와요. 팀원은 <b>같은 말들을 함께</b> 써요 — 내 차례엔 우리 팀 어느 말이든 움직일 수 있고, 팀원 말 위에 멈추면 업어요. 한 팀의 말이 모두 골인하면 그 팀 둘 다 1등!
          </p>
        </section>

        <section>
          <h3 className={H3}>8. 방 옵션 · 시간 제한</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>방장이 정해요: 🎪 대소동 / 📜 전통 · 개인전 / 2:2 팀전(4인일 때) · 말 2~4개(기본: 2인·팀전 4개, 3~4인 개인전 3개) · 빽도 있음/없음 · 참먹이 규칙.</li>
            <li>
              시간 제한: 던지기 {THROW_MS / 1000}초, 말 옮기기 {MOVE_MS / 1000}초(첫 바퀴엔 +{FIRST_TURN_BONUS_MS / 1000}초). 시간이 지나면 자동으로 던지거나 💡 추천 수로 움직여요. 3번 연속 시간 초과면 다른 사람들이 AI로 바꾸자는 투표를 할 수 있어요.
            </li>
            <li>빈자리는 AI 봇(Lv.1~10)으로 채울 수 있고, 🎯 &quot;봇과 바로 한 판&quot;은 1:1로 바로 시작해요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>9. 초보자 팁</h3>
          <div className="flex flex-col gap-1.5">
            <p className={TIP}>🏃 <b>모퉁이에 딱 멈추는 수</b>가 최고의 수인 경우가 많아요. 특히 왼쪽 위 뒷모에 서면 6칸만 남아요.</p>
            <p className={TIP}>
              🎯 상대 말 바로 뒤 <b>1~3칸</b>은 위험 지대 — 개·걸(가장 흔함)에 잡혀요. 반대로 상대가 내 앞 2~3칸에 있으면 잡을 기회!
            </p>
            <p className={TIP}>🤝 업으면 빨라지지만 잡히면 전부 잃어요. 이기고 있을 땐 흩어서, 지고 있을 땐 업어서 한 방을 노려 보세요.</p>
            <p className={TIP}>↩ 빽도는 손해만은 아니에요. 바로 뒤의 상대를 잡거나, 참먹이 뒤 첫 칸에서 쓰면 다음 차례에 바로 골인할 수도 있어요.</p>
          </div>
        </section>
      </div>
    </Overlay>
  );
}
