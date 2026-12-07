"use client";

import Overlay from "@/components/Overlay";
import { CAMEL_IDS, CAMELS, FINAL_PAYOUTS, FIRST_TURN_MS, LEG_TICKETS, START_COIN_TABLE, TRACK, TURN_MS, WEATHER_IDS, WEATHERS, type CamelId } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";
const TABLE = "w-full border-collapse text-xs [&_td]:border [&_td]:border-white/10 light:[&_td]:border-slate-200 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-white/10 light:[&_th]:border-slate-200 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left";
const TIP = "rounded-xl border border-amber-300/30 bg-amber-300/10 light:border-amber-300 light:bg-amber-50 px-3 py-2 text-xs";

function Chip({ c }: { c: CamelId }) {
  return (
    <span className="inline-block rounded px-1 text-[11px] font-black" style={{ background: CAMELS[c].color, color: CAMELS[c].ink }}>
      {CAMELS[c].name}
    </span>
  );
}

/** A tiny side view of a few spaces with stacks (bottom → top). */
function Lane({ cols, caption }: { cols: { sp: number; stack: CamelId[]; tile?: string }[]; caption: string }) {
  return (
    <figure className="flex flex-col items-center gap-1">
      <div className="flex items-end gap-1 rounded-lg bg-black/30 light:bg-slate-200 p-1.5">
        {cols.map((col) => (
          <div key={col.sp} className="flex w-12 flex-col items-stretch gap-px">
            {[...col.stack].reverse().map((c) => (
              <span key={c} className="rounded-sm text-center text-[10px] font-black leading-4" style={{ background: CAMELS[c].color, color: CAMELS[c].ink }}>
                {CAMELS[c].name.slice(0, 2)}
              </span>
            ))}
            <span className="mt-0.5 rounded bg-amber-700/60 text-center text-[10px] font-bold text-amber-50">
              {col.tile ?? ""}
              {col.sp}칸
            </span>
          </div>
        ))}
      </div>
      <figcaption className="whitespace-pre-line text-center text-[11px] text-white/60 light:text-slate-500">{caption}</figcaption>
    </figure>
  );
}

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="🐫 낙타 경주 도박장 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            해 질 녘 사막 카지노의 낙타 경주! 낙타 다섯 마리({CAMEL_IDS.map((c) => CAMELS[c].dot).join("")})는 <b>아무의 것도 아니고</b>, 우리는 관중석의 <span className={EM}>도박꾼</span>이에요. 내 차례엔 딱 하나 — 주사위를 뽑아 낙타를 달리게 하거나, 구간 1등에 걸거나, 트랙에 사막 타일을 깔거나, 최종 우승·꼴찌에 비밀 베팅을 해요. 낙타가 {TRACK}칸을 넘어 결승선을 통과하면 끝, <b>코인이 가장 많은 사람</b>이 우승! 2~8인, 약 15~25분.
          </p>
        </section>

        <section>
          <h3 className={H3}>0. 처음이라면 이것만 기억하세요</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              낙타는 <b>등에 탄 낙타를 모두 태우고</b> 달려요. 같은 칸에 도착하면 <b>맨 위</b>에 올라타고, <b>위에 있을수록 앞선 순위</b>예요.
            </li>
            <li>
              주사위 5개가 다 나오면 <b>구간 정산</b> — 1등 낙타 표는 표에 적힌 코인, 2등은 +1, 나머지는 −1.
            </li>
            <li>
              헷갈리면 <b>📊 배당판</b>의 확률과 기대 코인을 보거나 <b>💡 추천</b>을 누르세요.
            </li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>1. 내 차례 — 넷 중 하나</h3>
          <table className={TABLE}>
            <tbody>
              <tr>
                <th>🎲 주사위 뽑기</th>
                <td>항아리에서 주사위 하나를 무작위로 뽑아 굴려요(면 1·2·3). 그 색 낙타가 달리고, 나는 즉시 <b>+1코인</b>.</td>
              </tr>
              <tr>
                <th>🎫 구간 베팅</th>
                <td>
                  아무 낙타의 <b>맨 위</b> 표를 가져가요. 낙타마다 표는 {LEG_TICKETS.join(" · ")} 순서. 같은 낙타 표를 여러 장 가져도 돼요.
                </td>
              </tr>
              <tr>
                <th>🌴 사막 타일</th>
                <td>
                  내 타일을 🌴 오아시스(+1칸, 위에 올라탐) 또는 🏜️ 신기루(−1칸, 아래로 깔림) 면으로 2~{TRACK}칸에 놓거나 옮겨요. 낙타가 있는 칸, 다른 사람 타일과 같은 칸·바로 옆 칸은 안 돼요. 낙타 무리가 도착할 때마다 <b>도착한 낙타 수만큼 코인</b>!
                </td>
              </tr>
              <tr>
                <th>🏁 최종 베팅</th>
                <td>
                  아직 안 쓴 색 카드를 🏆 최종 우승 또는 💀 최종 꼴찌 더미에 <b>뒷면으로</b> 깔아요. 색마다 한 게임에 한 장. 끝나면 먼저 깐 순서대로 맞힌 사람이 {FINAL_PAYOUTS.join(" · ")}(이후 1), 틀리면 −1.
                </td>
              </tr>
            </tbody>
          </table>
        </section>

        <section>
          <h3 className={H3}>2. 낙타가 달리는 법</h3>
          <div className="flex flex-wrap justify-center gap-4">
            <Lane
              cols={[
                { sp: 3, stack: ["red", "yellow", "green"] },
                { sp: 4, stack: [] },
                { sp: 5, stack: ["blue"] },
              ]}
              caption={"전: 3칸에 불꽃·해바라기·선인장(위)\n해바라기 주사위 2!"}
            />
            <Lane
              cols={[
                { sp: 3, stack: ["red"] },
                { sp: 4, stack: [] },
                { sp: 5, stack: ["blue", "yellow", "green"] },
              ]}
              caption={"후: 해바라기가 선인장을 태우고\n5칸의 물결 위에 올라탐"}
            />
          </div>
          <p className="mt-2 text-xs">
            순위: <Chip c="green" /> &gt; <Chip c="yellow" /> &gt; <Chip c="blue" /> &gt; <Chip c="red" /> — 앞 칸이 먼저, 같은 칸이면 위가 먼저. 🌴에 도착하면 1칸 더 가서 맨 위, 🏜️에 도착하면 1칸 뒤로 가서 맨 아래. 타일 효과는 이어지지 않아요.
          </p>
        </section>

        <section>
          <h3 className={H3}>3. 구간 정산 (주사위 5개가 다 나오면)</h3>
          <table className={TABLE}>
            <thead>
              <tr>
                <th>내 표의 낙타가</th>
                <th>코인</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>1등</td>
                <td>표에 적힌 값 ({LEG_TICKETS.join(" · ")}) — 🎉 축제의 밤이면 +2</td>
              </tr>
              <tr>
                <td>2등</td>
                <td>+1</td>
              </tr>
              <tr>
                <td>그 밖</td>
                <td>−1 (0 아래로는 안 내려가요)</td>
              </tr>
            </tbody>
          </table>
          <p className="mt-2 text-xs">정산 뒤 표·사막 타일·주사위가 모두 돌아오고, 다음 날씨 카드가 공개돼요.</p>
        </section>

        <section>
          <h3 className={H3}>4. 날씨 카드 (구간마다 1장, 첫 구간은 ☀️)</h3>
          <table className={TABLE}>
            <tbody>
              {WEATHER_IDS.map((w) => (
                <tr key={w}>
                  <th className="whitespace-nowrap">
                    {WEATHERS[w].emoji} {WEATHERS[w].name}
                  </th>
                  <td>{WEATHERS[w].rule}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section>
          <h3 className={H3}>5. 결승선 · 최종 정산</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>낙타가 {TRACK}칸을 넘는 순간 경주 끝. 진행 중이던 구간을 바로 정산해요(남은 주사위는 굴리지 않아요).</li>
            <li>🏆 더미를 깐 순서대로 공개: 우승 낙타를 맞힌 사람은 맞힌 순서대로 {FINAL_PAYOUTS.join(" · ")} · 1 …, 틀린 카드는 −1. 💀 더미도 꼴찌 낙타로 똑같이.</li>
            <li>코인이 가장 많은 사람이 우승! 같으면 공동 순위.</li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>6. 시작 코인 (차례 순서대로)</h3>
          <table className={TABLE}>
            <tbody>
              {Object.entries(START_COIN_TABLE).map(([n, row]) => (
                <tr key={n}>
                  <th className="whitespace-nowrap">{n}인</th>
                  <td>{row.join(" · ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-white/60 light:text-slate-500">먼저 하는 사람이 5코인 표를 먼저 집는 이점이 있어서, 봇끼리 수천 판을 돌려 뒤 순서에 조금씩 더 줬어요.</p>
        </section>

        <section>
          <h3 className={H3}>7. 시간 · 화면</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              첫 바퀴는 {FIRST_TURN_MS / 1000}초, 그다음은 {TURN_MS / 1000}초. 시간이 지나면 자동으로 주사위를 뽑아요.
            </li>
            <li>🧊 3D에선 항아리를 누르면 주사위 뽑기, 베팅표를 누르면 구간 베팅, 타일 모드에선 빛나는 칸을 눌러요. 🖼️ 2D로 바꾸면 2줄 트랙(윗줄 1→8, 아랫줄 9→16)으로 보여요.</li>
            <li>📊 배당판: 이번 구간 1·2등 확률(모든 경우를 정확히 계산), 전체 경주 🏆/💀 확률(모의 경주), 표의 기대 코인.</li>
          </ul>
        </section>

        <div className={TIP}>
          💡 <b>팁</b> — 무리의 맨 아래 낙타는 위의 낙타들을 모두 태우고 달려서 순위를 뒤집기 쉬워요. 남이 건 낙타 앞에 🏜️ 신기루를 깔아 끌어내리고, 쌓인 무리가 지나갈 길목에 🌴 오아시스를 깔면 코인이 쏟아져요. 최종 베팅은 일찍 깔수록 크게 받지만 틀리면 −1!
        </div>
      </div>
    </Overlay>
  );
}
