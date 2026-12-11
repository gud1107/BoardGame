"use client";

import Overlay from "@/components/Overlay";
import { CHOOSE_SECONDS, DEFAULT_OPTIONS, HAZARD_COPIES, HAZARD_IDS, HAZARDS, MAX_PLAYERS, MIN_PLAYERS, RELICS, REVIEW_MS, TUNING } from "./engine";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 light:text-slate-500 uppercase";
const EM = "text-amber-300 light:text-amber-700";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="👹 도깨비 동굴 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <p className="text-white/70 light:text-slate-600">
            밤마다 모두 함께 도깨비 동굴에 들어가 보석을 줍는 {MIN_PLAYERS}~{MAX_PLAYERS}인 눈치 게임. 카드가 한 장 뒤집힐 때마다 <span className={EM}>⛏️ 더 들어갈지, 🏃 돌아갈지</span>를 모두 몰래 동시에 골라요. 깊이 갈수록 보석은 쌓이지만, 같은 위험을 두 번 만나면 동굴이 무너져 주머니를 몽땅 잃어요. {DEFAULT_OPTIONS.nights}번의 밤(짧게 3밤) 뒤 📦 상자 + 유물 점수가 가장 높은 사람이 우승! 약 8~15분.
          </p>
        </section>

        <section>
          <h3 className={H3}>1. 동굴 카드 (밤마다 새로 섞어요)</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              💎 <b>보석</b> {TUNING.gems.length}장: {TUNING.gems.join(" · ")}
            </li>
            <li>
              ⚠️ <b>위험</b> {HAZARD_IDS.length}종 × {HAZARD_COPIES}장: {HAZARD_IDS.map((h) => `${HAZARDS[h].emoji} ${HAZARDS[h].name}(${HAZARDS[h].shape})`).join(" · ")}
            </li>
            <li>
              🔨 <b>뚝딱</b> {TUNING.bonks}장: 길에 떨어진 보석이 두 배(최소 +{TUNING.minBonk})
            </li>
            <li>
              🏺 <b>유물</b>: 밤마다 1장씩 늘어나요 — {RELICS.map((r) => `${r.emoji} ${r.name} ${r.value}점`).join(" · ")} (3밤 게임은 뒤의 세 개). 뒤집히지 않은 유물은 다음 밤에도 동굴에 남아요.
            </li>
          </ul>
        </section>

        <section>
          <h3 className={H3}>2. 한 걸음</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>밤이 시작되면 모두 동굴 안. 첫 카드가 바로 뒤집혀요.</li>
            <li>
              동굴 안에 있는 사람은 모두 몰래 <b>⛏️ 더 들어가기</b> 또는 <b>🏃 돌아가기</b>를 골라요 (기본 {DEFAULT_OPTIONS.chooseSeconds}초, 방에서 {CHOOSE_SECONDS.join("/")}초 선택). 시간이 다 되면 돌아가기로 처리돼요.
            </li>
            <li>
              모두 고르면 동시에 공개. <b>돌아가는 사람</b>은 👝 주머니를 📦 상자에 넣고(이제 안전), 길에 떨어진 보석을 똑같이 나눠 가져요(나머지는 길에). <b>딱 한 명만</b> 돌아가면 길 위의 유물까지 전부 가져가요.
            </li>
            <li>
              아직 안에 사람이 있으면 다음 카드를 뒤집어요.
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                <li>💎 보석: 안에 있는 사람끼리 똑같이 나눠 주머니에, 나머지는 길에.</li>
                <li>🔨 뚝딱: 길 보석 두 배.</li>
                <li>🏺 유물: 길 위에 놓여요 (혼자 돌아가는 사람의 몫).</li>
                <li>
                  ⚠️ 위험: 처음 나온 종류는 경고일 뿐. <b>이번 밤에 이미 나온 종류가 또 나오면 동굴이 무너져요</b> — 안에 있던 사람은 주머니를 모두 잃고, 그 위험 카드 1장은 게임에서 빠져요.
                </li>
              </ul>
            </li>
            <li>모두 돌아가거나 동굴이 무너지면 그 밤은 끝. 길에 남은 보석과 유물은 사라져요. 카드가 다 떨어지면 안에 있던 사람은 주머니를 들고 무사히 나와요.</li>
          </ol>
        </section>

        <section>
          <h3 className={H3}>3. 🧧 부적 (게임 내내 한 번)</h3>
          <p>동굴이 무너질 때 안에 있고 주머니가 비어 있지 않으면 자동으로 타면서 주머니의 절반(내림)을 상자로 지켜 줘요. 한 번 쓰면 끝 — 누가 아직 부적을 갖고 있는지는 모두 볼 수 있어요.</p>
        </section>

        <section>
          <h3 className={H3}>4. 화면 도움말</h3>
          <p>
            &quot;다음 카드에 무너질 확률&quot;은 남은 카드 중 이미 나온 위험과 같은 카드의 비율이에요 (어떤 카드가 남았는지는 공개 정보, 순서는 비밀). 밤 사이 결과 화면은 {REVIEW_MS / 1000}초 뒤 자동으로 넘어가요.
          </p>
        </section>

        <section>
          <h3 className={H3}>5. 승리</h3>
          <p>📦 상자 보석 + 유물 점수가 가장 높은 사람이 우승. 동점이면 유물이 많은 사람, 그래도 같으면 공동 우승.</p>
        </section>

        <section>
          <h3 className={H3}>6. 온라인 공정성</h3>
          <p>서버 판정이 켜진 방에서는 카드 순서와 남의 선택이 내 기기에 아예 오지 않아요. 연속 2번 시간 초과하거나 연결이 끊기면 투표로 AI 봇이 대신 플레이해요.</p>
        </section>
      </div>
    </Overlay>
  );
}
