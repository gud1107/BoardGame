"use client";

import Overlay from "@/components/Overlay";
import { CardFace, FruitIcon } from "./CardArt";
import {
  BELL_COUNT,
  CARDS,
  CLAIM_WINDOW_MS,
  COUNT_COPIES,
  FLIP_GAP_MS,
  FRUIT_CARD_COUNT,
  FRUIT_NAMES,
  HARD_CAP_MIN,
  LATENCY_ALLOW_MS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  MONKEY,
  MONKEY_CARDS,
  STALE_GRACE_MS,
  TURN_MS,
  WRONG_LOCK_MS,
} from "./data";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500";
const P = "text-white/70 light:text-slate-600";
const sec = (ms: number) => `${ms / 1000}초`;

const find = (fruit: number, n: number) => CARDS.findIndex((c) => c.fruit === fruit && c.n === n);

/**
 * 게임 안 룰북 (📖). boardGameRule/과일종땡/과일종땡.md 를 줄인 것 — 숫자는 data.ts에서 읽어 어긋나지 않는다.
 */
export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="📖 과일 종 땡! 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <h3 className={H3}>목표</h3>
          <p className={P}>
            {MIN_PLAYERS}~{MAX_PLAYERS}명 실시간 눈치 게임. 차례대로 과일 카드를 한 장씩 펼치다가, <b>펼쳐진 맨 위 카드들 중 한 과일이 딱 {BELL_COUNT}개</b>가 되는 순간 가운데 종을 먼저 치면 펼쳐진 카드를
            전부 가져가요. 카드가 다 떨어지면 탈락, 마지막까지 남거나 시간이 끝났을 때 카드가 가장 많은 사람이 우승!
          </p>
        </section>

        <section>
          <h3 className={H3}>카드</h3>
          <p className={P}>
            과일 4종 —{" "}
            {FRUIT_NAMES.map((f, i) => (
              <span key={f} className="mx-0.5 inline-flex items-center gap-0.5">
                <FruitIcon fruit={i} size={16} />
                {f}
              </span>
            ))}
            . 과일마다 1개 {COUNT_COPIES[1]}장 · 2개 {COUNT_COPIES[2]}장 · 3개 {COUNT_COPIES[3]}장 · 4개 {COUNT_COPIES[4]}장 · 5개 {COUNT_COPIES[5]}장, 모두 {FRUIT_CARD_COUNT}장.
          </p>
          <div className="mt-2 flex items-end justify-center gap-2">
            <CardFace card={find(0, 2)} width={56} />
            <span className="pb-8 text-lg font-black">+</span>
            <CardFace card={find(1, 4)} width={56} />
            <span className="pb-8 text-lg font-black">+</span>
            <CardFace card={find(0, 3)} width={56} />
            <span className="pb-8 text-xs font-bold text-amber-300 light:text-amber-700">
              → 사과 2+3 = {BELL_COUNT}
              <br />
              🔔 땡!
            </span>
          </div>
        </section>

        <section>
          <h3 className={H3}>진행</h3>
          <ul className={`list-disc space-y-1 pl-5 ${P}`}>
            <li>카드를 똑같이 나눠 엎어 둬요. 나눠 떨어지지 않는 카드는 종 아래에 — 처음 종을 맞게 친 사람이 가져가요.</li>
            <li>
              내 차례에 엎은 더미 맨 위 카드를 내 앞에 펼쳐요(위에 겹쳐 쌓기). <b>보이는 건 사람마다 맨 위 한 장뿐</b>이에요. 차례는 시계 방향.
            </li>
            <li>
              {sec(TURN_MS)} 안에 안 뒤집으면 자동으로 뒤집혀요. 카드가 바뀐 뒤 {sec(FLIP_GAP_MS)}은 다음 카드를 못 뒤집어요(너무 빨리 넘겨 5를 지나치지 않게).
            </li>
            <li>엎은 카드가 없는 사람은 차례를 건너뛰어요. 펼친 카드가 남아 있으면 아직 종을 칠 수 있어요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>🔔 종 치기</h3>
          <ul className={`list-disc space-y-1 pl-5 ${P}`}>
            <li>
              맨 위 카드들을 다 더해서 <b>한 과일이 정확히 {BELL_COUNT}개</b>면 종! 4개·6개는 안 돼요. 다른 과일끼리는 더하지 않아요.
            </li>
            <li>맞으면 모든 사람의 펼친 카드를 전부 가져가 내 엎은 더미 맨 아래에 넣어요. 그리고 내가 다음 카드를 뒤집어요.</li>
            <li>
              <b>잘못 치면</b> 다른 사람 모두에게 내 엎은 카드를 1장씩 줘요. 그리고 {sec(WRONG_LOCK_MS)} 동안 종을 못 쳐요.
            </li>
            <li>버튼 · 3D 종 · Space 키 어느 것으로 쳐도 같아요. 뒤집기는 버튼 · 내 카드 더미 · Enter.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>🐒 원숭이 소동 모드</h3>
          <p className={P}>
            원숭이 카드 {MONKEY_CARDS}장을 더해요({CARDS.filter((c) => c.fruit === MONKEY).length + FRUIT_CARD_COUNT}장). <b>원숭이가 맨 위에 보이면 과일 수와 상관없이 종!</b> 원숭이는 과일로 세지 않아요.
          </p>
        </section>

        <section>
          <h3 className={H3}>끝</h3>
          <ul className={`list-disc space-y-1 pl-5 ${P}`}>
            <li>엎은 카드도 펼친 카드도 없으면 탈락. 한 명만 남으면 그 사람이 우승.</li>
            <li>시간 제한(3·5·8분)이 끝나면 가진 카드(엎은 + 펼친)가 많은 순. &quot;끝까지&quot;도 {HARD_CAP_MIN}분이 최대예요.</li>
            <li>같으면 잘못 친 종이 적은 사람 → 맞게 친 종이 많은 사람.</li>
            <li>아무도 뒤집을 카드가 없으면 각자 자기 펼친 카드를 섞어 다시 엎고 이어 가요.</li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>누가 먼저였나 (온라인 공정성)</h3>
          <p className={P}>
            카드가 <b>내 화면에 그려진 순간</b>부터 종을 누른 순간까지를 내 기기에서 재요. 방장은 첫 종이 도착하면 {sec(CLAIM_WINDOW_MS)} 더 기다렸다가 <b>가장 먼저 친 사람</b>에게 줘요. 방장 기준보다{" "}
            {sec(LATENCY_ALLOW_MS)} 넘게 이르다고 하면 믿지 않고 끌어올려요. 5가 보이는 순간 다음 사람이 뒤집어 버려도, 바로 전 카드에 대고 친 종이 {sec(STALE_GRACE_MS)} 안에 도착하면 그 카드로
            판정해요. 판정을 기다리는 동안에는 아무도 뒤집을 수 없어요.
          </p>
        </section>

        <section>
          <h3 className={H3}>AI 봇</h3>
          <p className={P}>
            봇도 펼쳐진 카드만 보고 쳐요. Lv.1은 5를 알아채는 데 평균 1.4초에 아깝게 4·6일 때 자주 헛손질하고, Lv.10은 0.56초에 거의 안 틀려요. 0.8초쯤 걸리는 보통 사람은 Lv.5까지는 잘
            이기고, Lv.7이면 반반, Lv.9부터는 어려워요.
          </p>
        </section>
      </div>
    </Overlay>
  );
}
