"use client";

import { useState } from "react";
import Overlay from "@/components/Overlay";
import { BAITS, BAIT_IDS, cm, FISH, NET_SIZE, SPECIES, WOLCHEOK_MM, ZONE_INFO, type Zone } from "./data";
import { FLASH_DELAY_MS, FLASH_REST_MS, LAST_FISH_MS, LORD_TRIES } from "./engine";
import FishArt from "./FishArt";

const H3 = "mb-2 text-xs font-semibold tracking-wide text-white/50 uppercase light:text-slate-500";
const LIST = "list-disc space-y-1.5 pl-4 break-keep text-white/70 light:text-slate-600";

type Tab = "basic" | "float" | "fight" | "lake";
const TABS: { id: Tab; label: string }[] = [
  { id: "basic", label: "🎣 기본" },
  { id: "float", label: "🔴 찌 읽기" },
  { id: "fight", label: "💪 힘겨루기" },
  { id: "lake", label: "🌙 저수지" },
];

/** 게임 중 📖 버튼 — boardGameRule/밤낚시대물대회/밤낚시대물대회.md 의 앱 적용판. */
export default function RulebookModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("basic");
  return (
    <Overlay title="📖 밤낚시 대물 대회 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-4 text-sm text-white/80 light:text-slate-700">
        <div className="flex flex-wrap gap-1.5" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`rounded-full border px-3 py-1 text-xs font-bold ${tab === t.id ? "border-teal-400 bg-teal-500/20 text-teal-100 light:text-teal-800" : "border-white/15 text-white/60 light:border-slate-300 light:text-slate-600"}`}>
              {t.label}
            </button>
          ))}
        </div>

        {tab === "basic" && (
          <>
            <section>
              <h3 className={H3}>목표</h3>
              <p className="break-keep text-white/70 light:text-slate-600">
                저수지 하나에 다 같이 둘러앉아 <b>동시에</b> 낚시해요. 날이 샐 때까지 잡은 것 중 <b>가장 좋은 {NET_SIZE}마리</b>의 점수를 더해서 겨뤄요.
              </p>
            </section>
            <section>
              <h3 className={H3}>점수</h3>
              <ul className={LIST}>
                <li>길이 1cm = 1점. {NET_SIZE}마리가 넘으면 작은 것부터 저절로 놓아줘요.</li>
                <li>
                  🐠 붕어는 작아도 귀한 손님이라 <b>2배</b>. {cm(WOLCHEOK_MM)}cm(한 자)를 넘으면 「월척」이에요.
                </li>
                <li>🥾 장화는 0점. 동점이면 가장 큰 한 마리 → 잡은 수로 가려요.</li>
              </ul>
            </section>
            <section>
              <h3 className={H3}>한 번 낚는 순서</h3>
              <ol className="list-decimal space-y-1.5 pl-4 break-keep text-white/70 light:text-slate-600">
                <li>미끼를 고르고 ◀ ▶로 방향을 잡아요.</li>
                <li>🎣 버튼을 누르고 있으면 표시가 멀어져요. 원하는 곳에서 손을 떼면 던져요.</li>
                <li>찌를 보다가 진짜 입질에 ❗챔질.</li>
                <li>줄이 터지지 않게 감아서 끌어와요.</li>
              </ol>
            </section>
            <section>
              <h3 className={H3}>조작</h3>
              <ul className={LIST}>
                <li>📱 왼손 ◀ ▶, 오른손 큰 버튼.</li>
                <li>⌨️ ← → (A D), Space, 미끼 1 · 2 · 3.</li>
              </ul>
            </section>
          </>
        )}

        {tab === "float" && (
          <>
            <p className="break-keep text-white/70 light:text-slate-600">찌가 작게 까딱이는 건 아직 맛만 보는 중(예신)이에요. 그때 채면 놀라 달아나요. 그다음 크게 움직일 때가 진짜예요.</p>
            <ul className="flex flex-col gap-2">
              {FISH.map((id) => {
                const s = SPECIES[id];
                return (
                  <li key={id} className="flex items-center gap-3 rounded-xl bg-white/[0.04] px-3 py-2 light:bg-slate-50">
                    <FishArt species={id} className="h-10 w-20 shrink-0" />
                    <span className="min-w-0">
                      <b>{s.name}</b> <span className="text-xs text-white/50 light:text-slate-500">{Math.round(s.min / 10)}~{Math.round(s.max / 10)}cm{id === "crucian" ? " · 점수 2배" : ""}</span>
                      <span className="block text-xs break-keep text-white/70 light:text-slate-600">{s.tell}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
            <ul className={LIST}>
              <li>입질 한가운데서 채면 「정확한 챔질」 — 고기가 조금 지친 채로 시작해요.</li>
              <li>늦으면 미끼만 떼여요. 찌가 살짝 떠오르면 빈 바늘이니 거두고 다시 던져요.</li>
            </ul>
          </>
        )}

        {tab === "fight" && (
          <ul className={LIST}>
            <li>버튼을 누르고 있으면 감고, 떼면 줄을 풀어 줘요.</li>
            <li>장력이 초록이면 고기가 빨리 지쳐요. 빨강 끝에 잠깐이라도 머물면 줄이 끊어지고, 너무 느슨하면 바늘이 빠져요.</li>
            <li>고기가 왼쪽으로 달리면 대를 오른쪽 ▶, 오른쪽이면 ◀. 반대로 버텨야 힘이 빠져요.</li>
            <li>물 위로 뛰면(바늘털이) 손을 떼요. 감으면 확 당겨져요.</li>
            <li>큰 놈은 뜰채 앞에서 마지막으로 한 번 더 달려요. 마음 놓지 마세요!</li>
          </ul>
        )}

        {tab === "lake" && (
          <>
            <section>
              <h3 className={H3}>어디에 던질까</h3>
              <ul className={LIST}>
                <li>
                  🫧 <b>고기떼</b>: 거품이 올라오는 곳. 입질이 두 배 넘게 빠르고 더 커요. 두세 마리면 끝이라 먼저 낚는 사람이 임자예요.
                </li>
                {(Object.keys(ZONE_INFO) as Zone[]).map((z) => (
                  <li key={z}>
                    {ZONE_INFO[z].emoji} {ZONE_INFO[z].name}: {ZONE_INFO[z].note}
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h3 className={H3}>미끼</h3>
              <ul className={LIST}>
                {BAIT_IDS.map((b) => (
                  <li key={b}>
                    {BAITS[b].emoji} {BAITS[b].name}: {BAITS[b].note}
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h3 className={H3}>밤사이에</h3>
              <ul className={LIST}>
                <li>
                  🐉 <b>저수지의 주인</b>이 한 번 나타나요. 놓쳐도 지친 채로 다른 곳에 다시 떠올라요({LORD_TRIES}번까지). 남이 힘을 빼 놓은 주인을 낚아채 보세요.
                </li>
                <li>
                  🔦 <b>손전등</b>은 한 사람에 한 번. 남의 찌를 비추면 고기가 놀라 {FLASH_DELAY_MS / 1000}초 넘게 늦어져요. 한 번 당한 사람은 {FLASH_REST_MS / 1000}초 동안 안전해요. 누가 비췄는지는 모두가 알아요.
                </li>
                <li>🌫️ 새벽(마지막 4분의 1)에는 큰 고기가 움직이고, 안개가 껴서 남의 점수가 안 보여요.</li>
                <li>날이 샐 때 걸려 있던 고기는 {LAST_FISH_MS / 1000}초 안에 끌어내면 인정돼요.</li>
              </ul>
            </section>
          </>
        )}
      </div>
    </Overlay>
  );
}
