"use client";

import { useState, type ReactNode } from "react";
import Overlay from "@/components/Overlay";
import MoveList from "./MoveList";
import { Face } from "./art";
import { FIGHTERS, ROUND_SEC, STAGES } from "./data";
import { GUESS_MS, HEAL, MAX_PLAYERS, STAND_IN } from "./series";

const LIST = "list-disc space-y-1.5 pl-4 break-keep text-white/75 light:text-slate-600";

export type RuleTab = "basic" | "controls" | "moves" | "deep" | "modes";
const TABS: { id: RuleTab; label: string }[] = [
  { id: "basic", label: "🥊 기본" },
  { id: "controls", label: "🎮 조작" },
  { id: "moves", label: "📜 기술표" },
  { id: "deep", label: "🌀 한 걸음 더" },
  { id: "modes", label: "🏆 방식·온라인" },
];

function Sec({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-white/55 light:text-slate-500">{title}</h3>
      {children}
    </section>
  );
}

function Row({ k, children }: { k: string; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 light:border-slate-200 light:bg-slate-50">
      <b className="w-20 shrink-0 text-white light:text-slate-900">{k}</b>
      <span className="min-w-0 flex-1 break-keep text-white/70 light:text-slate-600">{children}</span>
    </li>
  );
}

const KEYS: [what: string, keys: string, pad: string][] = [
  ["이동 · 앉기", "← → ↓ (A D S)", "십자 · 스틱"],
  ["점프", "↑ (W)", "위"],
  ["약", "J 또는 Z", "X"],
  ["강", "K 또는 X", "Y"],
  ["필살", "L 또는 C", "A"],
  ["잡기", "U 또는 V", "B"],
  ["초필살 · 탈출", "I 또는 Space", "RB"],
  ["막기", "O 또는 F (뒤로 가기도 막기)", "LT · RT"],
  ["대시", "Shift (← ← · → → 도 돼요)", "LB"],
];

/** 시합 중 📖 버튼 — 전체 룰북(boardGameRule/한판붙자/한판붙자.md)의 앱 적용판 요약. */
export default function RulebookModal({ onClose, first = 0, tab: open = "basic" }: { onClose: () => void; /** 기술표에 먼저 보일 선수 */ first?: number; tab?: RuleTab }) {
  const [tab, setTab] = useState<RuleTab>(open);
  const [who, setWho] = useState(first);
  return (
    <Overlay title="📖 한판 붙자! 룰북" onClose={onClose} wide>
      <div className="flex flex-col gap-4 text-sm text-white/80 light:text-slate-700">
        <div className="flex flex-wrap gap-1.5" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`min-h-9 rounded-full border px-3 text-xs font-bold ${tab === t.id ? "border-amber-400 bg-amber-500/20 text-amber-100 light:text-amber-800" : "border-white/15 text-white/65 light:border-slate-300 light:text-slate-600"}`}>
              {t.label}
            </button>
          ))}
        </div>

        {tab === "basic" && (
          <>
            <Sec title="목표">
              <p className="break-keep text-white/75 light:text-slate-600">
                상대의 체력을 먼저 0으로 만들면 <b>한판!</b> {ROUND_SEC}초가 지나면 체력이 더 많이(비율로) 남은 쪽이 이겨요.
              </p>
            </Sec>
            <Sec title="가위바위보처럼 물고 물려요">
              <ul className="flex flex-col gap-1.5">
                <Row k="때리기">잡으려고 다가오는 상대를 이겨요.</Row>
                <Row k="막기">때리기를 막아요. 필살기는 막아도 체력이 조금 닳지만, 막다가 쓰러지지는 않아요.</Row>
                <Row k="잡기">막고 있는 상대를 메쳐요. 뛰는 상대는 못 잡아요.</Row>
              </ul>
            </Sec>
            <Sec title="막는 높이">
              <ul className={LIST}>
                <li>
                  대부분은 서서도 앉아서도 막혀요. <b>아래 + 약·강</b>은 <b>앉아서</b>, <b>앞 + 강</b>과 <b>뛰며 치는 기술</b>은 <b>서서</b> 막아야 해요.
                </li>
                <li>기술표에 「앉아 막기」·「서서 막기」로 적혀 있어요.</li>
              </ul>
            </Sec>
            <Sec title="기력 (체력 아래 파란 막대)">
              <ul className={LIST}>
                <li>때리면 많이, 맞거나 막아도 조금 차요. 라운드가 바뀌어도 남아요.</li>
                <li>
                  가득 차면 <b>초필살기</b> 한 번. 맞는 중에 같은 단추를 누르면 절반을 써서 상대를 밀치고 <b>탈출</b>해요. (초필살기를 맞는 중에는 못 써요)
                </li>
              </ul>
            </Sec>
            <Sec title="무대">
              <p className="break-keep text-white/75 light:text-slate-600">{STAGES.map((s) => `${s.emoji} ${s.ko}`).join(" · ")} — 모양만 다르고 넓이와 규칙은 같아요.</p>
            </Sec>
          </>
        )}

        {tab === "controls" && (
          <>
            <Sec title="키보드 · 게임패드">
              <div className="overflow-x-auto rounded-lg border border-white/10 light:border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-white/[0.06] text-white/60 light:bg-slate-100 light:text-slate-500">
                    <tr>
                      <th className="px-3 py-1.5 font-semibold">하는 일</th>
                      <th className="px-3 py-1.5 font-semibold">키보드</th>
                      <th className="px-3 py-1.5 font-semibold">게임패드</th>
                    </tr>
                  </thead>
                  <tbody>
                    {KEYS.map(([a, b, c]) => (
                      <tr key={a} className="border-t border-white/10 light:border-slate-200">
                        <th className="px-3 py-1.5 font-bold whitespace-nowrap text-white light:text-slate-900">{a}</th>
                        <td className="px-3 py-1.5 break-keep">{b}</td>
                        <td className="px-3 py-1.5 whitespace-nowrap">{c}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs break-keep text-white/60 light:text-slate-500">P 또는 Esc — 메뉴. 혼자 할 때는 시합이 멈춰요.</p>
            </Sec>
            <Sec title="터치">
              <ul className={LIST}>
                <li>왼쪽을 끌면 움직여요. 위로 끌면 점프, 아래로 끌면 앉기.</li>
                <li>오른쪽 단추 일곱 개 — 약 · 강 · 필살 · 초필살 · 잡기 · 막기 · 대시. 맞는 중에는 초필살 단추가 「탈출」로 바뀌어요.</li>
                <li>폰을 가로로 들면 무대가 화면을 꽉 채워요.</li>
              </ul>
            </Sec>
            <Sec title="한 키보드로 둘이">
              <ul className={LIST}>
                <li>
                  <b>1P</b> — W A S D 이동 · F 약 · G 강 · H 필살 · R 잡기 · T 초필살 · E 막기 · 왼쪽 Shift 대시
                </li>
                <li>
                  <b>2P</b> — 방향키 이동 · J 약 · K 강 · L 필살 · U 잡기 · I 초필살 · O 막기 · 오른쪽 Shift 대시 (숫자판 1~6, 0도 돼요)
                </li>
                <li>게임패드가 있으면 2P가, 두 개면 하나씩 써요.</li>
              </ul>
            </Sec>
          </>
        )}

        {tab === "moves" && (
          <>
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6" role="group" aria-label="선수">
              {FIGHTERS.map((f, i) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={who === i}
                  onClick={() => setWho(i)}
                  className={`flex flex-col items-center gap-1 rounded-xl border p-1.5 text-xs font-bold ${who === i ? "border-amber-400 bg-amber-500/15 text-white light:text-slate-900" : "border-white/10 text-white/65 light:border-slate-200 light:text-slate-600"}`}
                >
                  <Face ch={i} className="size-11 rounded-lg bg-slate-900/70" />
                  {f.name}
                </button>
              ))}
            </div>
            <p className="text-xs break-keep text-white/65 light:text-slate-600">
              <b className="text-white light:text-slate-900">
                {FIGHTERS[who].emoji} {FIGHTERS[who].name} · {FIGHTERS[who].style}
              </b>{" "}
              — {FIGHTERS[who].line}. 체력 {FIGHTERS[who].hp}. 숫자는 피해, 「앞」은 상대가 있는 쪽이에요.
            </p>
            <MoveList ch={who} />
          </>
        )}

        {tab === "deep" && (
          <>
            <Sec title="이어 치기">
              <ul className={LIST}>
                <li>
                  <b>약 → 약 → 약 → 필살</b>처럼 닿은 직후에 다음 단추를 누르면 이어져요(마루는 앞 + 필살). 약에서 강으로, 강에서 필살로, 필살에서 초필살로도 이어져요. 앞·아래는 공격 단추와 함께 눌러요.
                </li>
                <li>길게 이을수록 한 대의 피해가 줄어요. 공중에 뜬 상대는 다섯 번까지 더 칠 수 있어요.</li>
                <li>띄운 상대가 벽에 부딪히면 튕겨 나와 한 번 더 칠 틈이 생겨요.</li>
              </ul>
            </Sec>
            <Sec title="더 아픈 순간">
              <ul className={LIST}>
                <li>
                  <b>카운터</b> — 상대가 기술을 내미는 도중에 때리면 피해가 1.2배이고 더 오래 굳어요.
                </li>
                <li>
                  <b>빈틈 공격</b> — 큰 기술을 막은 뒤에는 상대가 잠깐 못 움직여요. 그때가 내 차례예요.
                </li>
              </ul>
            </Sec>
            <Sec title="지키는 기술">
              <ul className={LIST}>
                <li>
                  <b>정확히 막기</b> — 맞기 직전에 막기를 누르면 체력이 닳지 않고, 거의 굳지 않고, 기력까지 올라요. 계속 누르고 있으면 나오지 않아요.
                </li>
                <li>
                  <b>잡기 풀기</b> — 잡히는 순간 잡기를 누르면 서로 떨어져요. 필살·초필살 잡기는 못 풀어요.
                </li>
                <li>
                  <b>낙법</b> — 날아가다 땅에 닿을 때 대시를 누르면 뒤로 굴러 일어나요. 누운 채로 점프를 누르고 있으면 빨리 일어나요.
                </li>
                <li>
                  <b>뒤로 대시</b> — 처음 잠깐은 무엇에도 맞지 않아요.
                </li>
              </ul>
            </Sec>
            <Sec title="아슬아슬한 끝">
              <ul className={LIST}>
                <li>체력이 30% 아래면 받는 피해가 10%, 15% 아래면 20% 줄어요. 마지막까지 뒤집을 틈이 있어요.</li>
                <li>비긴 라운드는 둘 다 1승. 둘이 함께 목표에 닿으면 체력 30%로 20초 연장전을 해요. 그래도 비기면 더 많이 때린 쪽이 이겨요.</li>
              </ul>
            </Sec>
          </>
        )}

        {tab === "modes" && (
          <>
            <Sec title="혼자서">
              <ul className={LIST}>
                <li>
                  <b>🏆 연승 도전</b> — 한 단계씩 세지는 상대와 단판 승부를 이어 가요. 몇 명까지 꺾는지가 기록이에요. 남은 체력과 기력을 그대로 들고 가고, 이길 때마다 조금 회복해요(한 대도 안 맞으면 더). 처음 세 상대는 덜 회복된 몸으로 나오고, 열 번 이긴 뒤로는 기력을 채우고 나와요.
                </li>
                <li>
                  <b>🤖 봇과 1:1</b> — Lv.1~10. 봇도 사람처럼 단추만 눌러요. 단계가 높을수록 빨리 알아채고, 높이를 맞게 막고, 길게 이어 쳐요.
                </li>
                <li>
                  <b>🎯 연습장</b> — 「조작 배우기」 아홉 단계로 걷기부터 초필살까지 익혀요. 자유 연습에서는 체력이 저절로 차고 시간이 안 가요. 상대가 무엇을 할지(서 있기·막기·앉아 막기·점프·주먹·다리 걸기)도 골라요.
                </li>
              </ul>
            </Sec>
            <Sec title={`방에서 (2~${MAX_PLAYERS}명)`}>
              <ul className={LIST}>
                <li>
                  <b>둘이면 1:1</b> — 단판 · 3판 2승 · 5판 3승.
                </li>
                <li>
                  <b>셋부터는 연승전</b> — 이긴 사람이 링에 남고 다음 도전자가 올라와요. 이긴 사람은 체력을 {HEAL / 10}% 회복하고 기력을 그대로 들고 가요. 도전자가 모두 정한 횟수만큼 올라오면 끝. 링 밖에 있는 동안에는 선수를 바꿀 수 있어요.
                </li>
                <li>순위는 이긴 판 → 준 피해 순이에요.</li>
                <li>
                  기다리는 동안에는 구경하며 응원해요. 시합 시작 {GUESS_MS / 1000}초 안에 처음 응원한 쪽이 이기면 <b>승부 예측</b> 적중!
                </li>
                <li>빈자리는 AI 봇이 채워요. 시작한 뒤에 온 사람은 봇 자리를 물려받거나, 구경하다 다음 게임부터 함께해요.</li>
              </ul>
            </Sec>
            <Sec title="온라인에서 공정하게">
              <ul className={LIST}>
                <li>두 사람의 기기가 누른 단추만 주고받으며 똑같은 시합을 각자 계산해요. 내 단추는 상대가 멀리 있어도 바로 나가요.</li>
                <li>인터넷이 느리면 상대의 모습이 살짝 앞으로 건너뛰어 보일 수 있어요. 판정은 두 기기에서 똑같아요.</li>
                <li>
                  상대가 끊기면 잠깐 기다렸다가 AI(Lv.{STAND_IN})가 이어서 싸워요. 돌아오면 다시 조종해요. 방장이 나가도 다른 사람이 이어받아 시합은 계속돼요.
                </li>
              </ul>
            </Sec>
          </>
        )}
      </div>
    </Overlay>
  );
}
