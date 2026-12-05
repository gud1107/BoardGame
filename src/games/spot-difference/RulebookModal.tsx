"use client";

import Overlay from "@/components/Overlay";

export default function RulebookModal({ onClose }: { onClose: () => void }) {
  return (
    <Overlay title="📖 틀린 그림 찾기 룰북" onClose={onClose}>
      <div className="flex flex-col gap-5 text-sm text-white/80 light:text-slate-700">
        <section>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500">목표</h3>
          <p className="text-white/70 light:text-slate-600">
            원본 그림과 살짝 다른 수정본 그림이 나란히 놓입니다. 각 팀이 찾아낸{" "}
            <span className="text-amber-300 light:text-amber-600">틀린 곳의 총합(누적 개수)</span>으로 승패를 가릅니다 — 번갈아
            맞히는 방식이 아니라, 팀원 누구든 언제든 클릭할 수 있어요.
          </p>
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500">승리 조건</h3>
          <ul className="list-disc space-y-1 pl-4 text-white/70 light:text-slate-600">
            <li>모든 스테이지의 모든 차이를 먼저 다 찾으면 그 즉시 게임이 끝나고, 더 많이 찾은 팀이 승리합니다.</li>
            <li>제한 시간이 다 되면, 그때까지 더 많은 차이를 찾은 팀이 승리합니다.</li>
            <li>양 팀 총합이 같으면 공동 승리로 처리됩니다.</li>
          </ul>
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500">오답 페널티</h3>
          <p className="text-white/70 light:text-slate-600">
            틀린 위치를 클릭하면 <span className="text-rose-300 light:text-rose-600">2초간</span> 내 클릭이 잠깁니다. 팀원이 함께
            찾는 게임이니 신중하게 클릭하세요.
          </p>
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500">힌트</h3>
          <p className="text-white/70 light:text-slate-600">
            팀마다 힌트를 <span className="text-amber-300 light:text-amber-600">2회</span> 사용할 수 있습니다. 힌트를 쓰면 아직
            발견하지 못한 차이 중 하나가 우리 팀에게만 파동/위글 애니메이션으로 표시됩니다.
          </p>
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500">모드</h3>
          <ul className="list-disc space-y-1 pl-4 text-white/70 light:text-slate-600">
            <li>
              <span className="text-white/90 light:text-slate-900">🙋 혼자 하기</span> — 팀 없이 혼자 제한 시간에 도전해요. 모든
              스테이지의 차이를 다 찾으면 클리어! 힌트 2번, 오답 잠금은 같아요.
            </li>
            <li>
              <span className="text-white/90 light:text-slate-900">📷 실사 사진</span> — 채소 가게 · 요트 정박장 · 향신료 시장 · 오래된
              도서관 · 산호초 등 실제 사진 23장(자유 이용 사진). 사진마다 물건이 많은 곳 중 매 판 5곳이 골라져, 다른 물건으로
              바뀌거나 · 색이 바뀌거나 · 좌우로 뒤집히거나 · 커지거나 · 기울어져요. 가장자리를 부드럽게 섞어서 진짜 사진처럼
              보여요. 1~5 스테이지, 보너스 라운드(같은 그림 찾기 제외)도 돼요.
            </li>
            <li>
              <span className="text-white/90 light:text-slate-900">그림 스테이지</span> — 사이버펑크 골목 · 온실 티하우스 · 마법 서재 ·
              심해 연구 돔 · 바자르 · 우주 정거장 · 베이커리 · 오락실 · 캠핑장 · 유령 저택, 10개 테마 그림(스테이지당 5개
              차이). 테마마다 바뀔 수 있는 곳이 8~9군데 있고 매 판 그중 5곳이 무작위로 골라져서, 같은 그림이어도 정답
              위치가 매번 달라요. 방장이 최근에 한 그림은 뒤로 미뤄져서 연달아 같은 그림이 나오지 않아요. 방 만들 때 1~4 스테이지를 이어서 플레이할 수 있어요.
            </li>
            <li>
              <span className="text-white/90 light:text-slate-900">내 사진으로 게임하기 📸</span> — 직접 업로드한 사진 하나를 원본
              그대로 두고, 색상 반전/모자이크/블러/좌우 반전 등 자동 변형을 몇 군데(5~10곳) 적용해 문제를
              생성합니다. 어디가 바뀌었는지는 아무도 미리 알 수 없어요.
            </li>
          </ul>
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500">🎁 보너스 라운드 (기본 스테이지)</h3>
          <p className="mb-2 text-white/70 light:text-slate-600">
            방장이 고른 수(없음/1/2/4판)만큼 스테이지 사이사이에 끼어요. 한 판에 같은 종류는 한 번씩, 보너스마다 제한 시간{" "}
            <span className="text-amber-300 light:text-amber-600">+30초</span>.
          </p>
          <ul className="list-disc space-y-1 pl-4 text-white/70 light:text-slate-600">
            <li>
              <span className="text-white/90 light:text-slate-900">🪞 대칭 거울</span> — 오른쪽은 좌우가 뒤집힌 거울 속 그림. 차이 5곳, 1곳 = 2점.
            </li>
            <li>
              <span className="text-white/90 light:text-slate-900">🧠 기억력</span> — 원본을 5초만 보여 주고 가려요. 바뀐 그림에서 기억으로 3곳을 찾아요. 1곳 = 2점.
            </li>
            <li>
              <span className="text-white/90 light:text-slate-900">🌫️ 흐려지는 그림</span> — 30초에 걸쳐 두 그림이 점점 뿌예져요. 차이 5곳, 1곳 = 2점.
            </li>
            <li>
              <span className="text-white/90 light:text-slate-900">🔍 같은 그림 찾기</span> — 4장 중 원본과 완전히 같은 1장을 먼저 고른 팀이{" "}
              <span className="text-amber-300 light:text-amber-600">3점</span>. 틀리면 4초 잠기고 그 카드는 모두에게 ❌로 공개돼요. 이 판에선 힌트를 못 써요.
            </li>
          </ul>
        </section>
      </div>
    </Overlay>
  );
}
