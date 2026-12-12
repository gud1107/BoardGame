"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { playUiSound } from "@/lib/audio/uiSound";
import {
  describeOutcome,
  describeValue,
  FALSE_START,
  MINI_INFO,
  pickTimeoutMs,
  reactionDelayMs,
  roundLeadInMs,
  RPS_ICON,
  RPS_LABEL,
  type MiniRoundResult,
  type MiniSessionView,
} from "@/lib/minigames/engine";
import type { MiniGameRoom } from "@/lib/minigames/useMiniGameRoom";

/**
 * 미니게임 진행 화면. `useMiniGameRoom`이 돌려준 room 하나만 받아 그린다.
 *  - `variant="modal"`: 화면 가운데 막는 창(선 정하기 — 모두가 봐야 함)
 *  - `variant="dock"`: 화면 아래쪽 떠 있는 카드(유령 대기실처럼 본게임을 가리지 않아야 할 때)
 * 결과는 색만이 아니라 아이콘·글자로도 보여 준다(색각 이상·무음 플레이).
 */
export default function MiniGameArena({
  room,
  variant = "modal",
  onClose,
  anchorClassName = "bottom-4 right-4",
}: {
  room: MiniGameRoom;
  variant?: "modal" | "dock";
  onClose?: () => void;
  /** dock일 때 화면 고정 위치. */
  anchorClassName?: string;
}) {
  const { view } = room;
  if (!view || room.dismissed) return null;
  if (typeof document === "undefined") return null;

  const close = () => {
    room.dismiss();
    onClose?.();
  };
  const body = <ArenaBody room={room} view={view} onClose={close} />;

  if (variant === "dock") {
    return createPortal(
      <div className={`fixed z-40 max-h-[70vh] w-[min(22rem,calc(100vw-1.5rem))] overflow-y-auto ${anchorClassName}`}>
      <div className="overflow-hidden rounded-2xl border border-white/15 bg-[#151022]/95 shadow-2xl backdrop-blur light:border-slate-200 light:bg-white/95">
        {body}
      </div>
      </div>,
      document.body,
    );
  }
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/10 bg-[#151022] shadow-2xl light:border-slate-200 light:bg-white">{body}</div>
    </div>,
    document.body,
  );
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(performance.now());
    const t = window.setInterval(tick, 200);
    const first = window.setTimeout(tick, 0);
    return () => {
      window.clearInterval(t);
      window.clearTimeout(first);
    };
  }, [active]);
  return now;
}

function ArenaBody({ room, view, onClose }: { room: MiniGameRoom; view: MiniSessionView; onClose: () => void }) {
  const { start } = view;
  const info = MINI_INFO[start.kind];
  const nameOf = (id: string) => start.participants.find((p) => p.id === id)?.name ?? "?";
  const isBot = (id: string) => !!start.participants.find((p) => p.id === id)?.bot;
  const me = room.meId;
  const iAmIn = !!me && view.alive.includes(me) && !view.done;
  const iAmHost = me === start.by;
  const last: MiniRoundResult | undefined = view.rounds.at(-1);
  const now = useNow(!view.done);

  const leadIn = roundLeadInMs(start.kind, view.round);
  const deadline = room.roundSeenAt === null ? null : room.roundSeenAt + leadIn + pickTimeoutMs(start.kind, start.seed, view.round);
  const secondsLeft = deadline === null || now === 0 ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
  const inLeadIn = room.roundSeenAt !== null && now !== 0 && now < room.roundSeenAt + leadIn;

  const status = (id: string): { icon: string; text: string } => {
    if (view.done) return id === view.winner ? { icon: "👑", text: "승리" } : { icon: "❌", text: "탈락" };
    if (!view.alive.includes(id)) return { icon: "❌", text: "탈락" };
    if (view.revealed.includes(id)) return { icon: "✅", text: "냄" };
    if (view.committed.includes(id)) return { icon: "🔒", text: "냄(비공개)" };
    return { icon: "⏳", text: "고민 중" };
  };

  return (
    <div className="flex flex-col gap-3 p-4 text-white light:text-slate-900">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-white/50 light:text-slate-500">
            {start.purpose === "first-player" ? "선 정하기" : start.title ?? "미니게임"}
            {!view.done && ` · ${view.round}라운드`}
          </p>
          <h3 className="text-lg font-bold">
            {info.icon} {info.label}
          </h3>
        </div>
        <div className="flex shrink-0 items-center gap-1 whitespace-nowrap">
          {secondsLeft !== null && !view.done && (
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs tabular-nums text-white/80 light:bg-slate-100 light:text-slate-700" aria-label={`남은 시간 ${secondsLeft}초`}>
              ⏱ {secondsLeft}s
            </span>
          )}
          {iAmHost && !view.done && start.purpose === "free" && (
            <button onClick={room.cancel} className="rounded-lg px-2 py-1 text-xs text-white/60 hover:bg-white/10 light:text-slate-500 light:hover:bg-slate-100">
              중단
            </button>
          )}
          {(view.done || start.purpose === "free") && (
            <button onClick={onClose} aria-label="닫기" className="rounded-lg px-2 py-1 text-sm text-white/60 hover:bg-white/10 light:text-slate-500 light:hover:bg-slate-100">
              ✕
            </button>
          )}
        </div>
      </div>

      <p className="text-xs leading-relaxed text-white/60 light:text-slate-600">{info.rule}</p>

      <ul className="flex flex-wrap gap-1.5" aria-label="참가자">
        {start.participants.map((p) => {
          const st = status(p.id);
          const out = st.icon === "❌";
          return (
            <li
              key={p.id}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${
                p.id === view.winner && view.done
                  ? "border-amber-300/60 bg-amber-300/15 font-bold text-amber-100 light:text-amber-700"
                  : out
                    ? "border-white/5 text-white/35 line-through light:text-slate-400"
                    : "border-white/15 text-white/85 light:border-slate-200 light:text-slate-700"
              }`}
            >
              <span aria-hidden>{st.icon}</span>
              {p.bot && <span aria-hidden>🤖</span>}
              <span>{p.name}</span>
              {p.id === me && <span className="text-white/50 light:text-slate-400">(나)</span>}
              <span className="sr-only">{st.text}</span>
            </li>
          );
        })}
      </ul>

      {last && <RoundResult result={last} view={view} nameOf={nameOf} isBot={isBot} />}

      {room.hostGone && <p className="rounded-lg bg-amber-400/15 px-3 py-2 text-xs text-amber-100 light:text-amber-800">진행자가 나가서 판이 멈췄어요. 새 판을 시작할 수 있어요.</p>}

      {view.done ? (
        <div className="rounded-xl border border-amber-300/40 bg-amber-300/10 px-3 py-3 text-center">
          <p className="text-2xl" aria-hidden>
            👑
          </p>
          <p className="text-base font-bold">{view.winner ? `${nameOf(view.winner)}님 승리!` : "결판이 나지 않았어요"}</p>
          {start.purpose === "first-player" && view.winner && <p className="mt-1 text-sm text-white/70 light:text-slate-600">{nameOf(view.winner)}님이 선(先)으로 시작해요.</p>}
        </div>
      ) : iAmIn ? (
        room.submittedThisRound ? (
          <p className="rounded-lg bg-white/5 px-3 py-3 text-center text-sm text-white/70 light:bg-slate-50 light:text-slate-600">
            {info.commit ? "냈어요! 다른 사람을 기다리는 중… (모두 낸 뒤에 한꺼번에 공개돼요)" : "기록했어요! 다른 사람을 기다리는 중…"}
          </p>
        ) : (
          <InputPad room={room} view={view} disabled={inLeadIn && start.kind !== "reaction"} />
        )
      ) : (
        <p className="rounded-lg bg-white/5 px-3 py-2 text-center text-xs text-white/55 light:bg-slate-50 light:text-slate-500">
          {me && start.participants.some((p) => p.id === me) ? "탈락했어요 — 남은 사람들의 승부를 지켜봐요." : "관전 중이에요."}
        </p>
      )}
    </div>
  );
}

function RoundResult({ result, view, nameOf, isBot }: { result: MiniRoundResult; view: MiniSessionView; nameOf: (id: string) => string; isBot: (id: string) => boolean }) {
  const { kind } = view.start;
  return (
    <div className="rounded-xl bg-white/5 px-3 py-2 light:bg-slate-50" aria-live="polite">
      <p className="mb-1 text-[11px] font-semibold text-white/50 light:text-slate-500">
        {result.round}라운드 결과
        {kind === "number" && result.target !== undefined && (
          <span className="ml-1 text-white/80 light:text-slate-700">
            · 목표 {result.target} ({result.targetRule === "two-thirds" ? "평균×⅔" : "비밀 숫자"})
          </span>
        )}
      </p>
      <ul className="flex flex-col gap-0.5 text-sm">
        {result.contenders.map((id) => {
          const won = result.survivors.includes(id);
          return (
            <li key={id} className="flex items-center justify-between gap-2">
              <span className={won ? "font-semibold" : "text-white/50 light:text-slate-400"}>
                {won ? "⭕" : "✖️"} {isBot(id) ? "🤖 " : ""}
                {nameOf(id)}
              </span>
              <span className="tabular-nums">{describeValue(result, kind, id)}</span>
            </li>
          );
        })}
      </ul>
      <p className="mt-1 text-xs font-semibold text-amber-200 light:text-amber-700">{describeOutcome(result, nameOf)}</p>
    </div>
  );
}

function InputPad({ room, view, disabled }: { room: MiniGameRoom; view: MiniSessionView; disabled: boolean }) {
  const submit = (v: number) => {
    playUiSound("select");
    room.submit(v);
  };
  switch (view.start.kind) {
    case "rps":
      return (
        <div className="grid grid-cols-3 gap-2">
          {[0, 1, 2].map((v) => (
            <PadButton key={v} disabled={disabled} onClick={() => submit(v)}>
              <span className="text-3xl" aria-hidden>
                {RPS_ICON[v]}
              </span>
              <span className="text-sm font-semibold">{RPS_LABEL[v]}</span>
            </PadButton>
          ))}
        </div>
      );
    case "dice":
      return (
        <PadButton
          disabled={disabled}
          onClick={() => {
            const a = new Uint32Array(1);
            crypto.getRandomValues(a);
            submit(a[0] & 0x7fffffff);
          }}
        >
          <span className="text-3xl" aria-hidden>
            🎲🎲
          </span>
          <span className="text-sm font-semibold">굴리기</span>
        </PadButton>
      );
    case "number":
      return <NumberPad disabled={disabled} onSubmit={submit} />;
    case "reaction":
      return <ReactionPad key={`${view.start.sid}|${view.round}`} room={room} view={view} />;
  }
}

function PadButton({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-[4.5rem] flex-col items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2 py-3 transition hover:border-white/40 hover:bg-white/10 active:scale-95 disabled:opacity-40 light:border-slate-200 light:bg-white light:hover:bg-slate-50"
    >
      {children}
    </button>
  );
}

function NumberPad({ onSubmit, disabled }: { onSubmit: (v: number) => void; disabled: boolean }) {
  const [n, setN] = useState(33);
  const clamp = (x: number) => Math.max(0, Math.min(100, Math.round(Number.isFinite(x) ? x : 0)));
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <input type="range" min={0} max={100} value={n} onChange={(e) => setN(clamp(Number(e.target.value)))} className="h-8 flex-1" aria-label="낼 숫자" />
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={100}
          value={n}
          onChange={(e) => setN(clamp(Number(e.target.value)))}
          className="w-16 rounded-lg border border-white/15 bg-black/30 px-2 py-1.5 text-center text-lg font-bold tabular-nums light:border-slate-300 light:bg-white"
          aria-label="낼 숫자 직접 입력"
        />
      </div>
      <button
        onClick={() => onSubmit(n)}
        disabled={disabled}
        className="min-h-11 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-violet-500 disabled:opacity-40"
      >
        🔒 {n} 몰래 내기
      </button>
    </div>
  );
}

/**
 * 반응속도 패드. 라운드를 처음 본 시각 + 여유 + 신호 지연이 지나면 정확히 그 순간
 * setTimeout 콜백에서 신호 시각을 찍고, 누른 시각과의 차이를 이 기기에서 잰다
 * (네트워크 지연과 무관). 여유 시간 중 누르는 건 무시, 신호 전에 누르면 부정 출발.
 */
function ReactionPad({ room, view }: { room: MiniGameRoom; view: MiniSessionView }) {
  const [signalAt, setSignalAt] = useState<number | null>(null);
  const [armed, setArmed] = useState(false);
  const seenAt = room.roundSeenAt;
  const leadIn = roundLeadInMs("reaction", view.round);
  const delay = reactionDelayMs(view.start.seed, view.round);

  useEffect(() => {
    if (seenAt === null) return;
    const toArm = seenAt + leadIn - performance.now();
    const toSignal = seenAt + leadIn + delay - performance.now();
    const a = window.setTimeout(() => setArmed(true), Math.max(0, toArm));
    const s = window.setTimeout(() => setSignalAt(performance.now()), Math.max(0, toSignal));
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(s);
    };
  }, [seenAt, leadIn, delay]);

  const press = () => {
    if (!armed) return;
    if (signalAt === null) {
      room.submit(FALSE_START);
      return;
    }
    room.submit(Math.round(performance.now() - signalAt));
  };

  const go = signalAt !== null;
  return (
    <button
      onPointerDown={(e) => {
        e.preventDefault();
        press();
      }}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          press();
        }
      }}
      className={`flex min-h-[8rem] w-full touch-manipulation select-none flex-col items-center justify-center gap-1 rounded-2xl border-2 text-center transition-colors ${
        go ? "border-emerald-300 bg-emerald-500 text-white" : armed ? "border-rose-400/60 bg-rose-900/60 text-rose-100" : "border-white/15 bg-white/5 text-white/70 light:text-slate-600"
      }`}
    >
      <span className="text-4xl" aria-hidden>
        {go ? "⚡" : armed ? "✋" : "👀"}
      </span>
      <span className="text-lg font-black">{go ? "지금! 누르세요!" : armed ? "기다리세요…" : "준비하세요"}</span>
      <span className="text-xs opacity-80">{go ? "" : armed ? "신호 전에 누르면 부정 출발" : "곧 시작해요 — 화면을 탭하거나 스페이스"}</span>
    </button>
  );
}
