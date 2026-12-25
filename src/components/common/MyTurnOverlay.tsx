"use client";

import { useEffect, useRef, useState } from "react";
import { getSoundEngine } from "@/lib/audio/soundEngine";
import { seatAutopilotEndedWithin, useSeatOnAutopilot } from "@/lib/seatAutopilot";

/** A turn that's already mine when "다시 플레이하기" is pressed within this long still rings the bell. */
const RECLAIM_CHIME_MS = 1500;

const VISIBLE_MS = 1200;

/** Dispatched on window whenever a board's MY TURN banner would show (also with the banner pref off). */
export const MY_TURN_EVENT = "game:my-turn";

/** Banner text for a phase where several seats choose at once (no turn order). */
export const SIMULTANEOUS_LABEL = "골라주세요!";

/* ── 내 차례 배너 크기 설정 (⋯ 메뉴 + 🔊 사운드 설정, 2026-12-24) ────────── */

export type MyTurnBannerPref = "auto" | "big" | "small" | "off";
const BANNER_KEY = "my-turn-banner-pref";
export const MY_TURN_BANNER_PREFS: MyTurnBannerPref[] = ["auto", "big", "small", "off"];
export const MY_TURN_BANNER_LABEL: Record<MyTurnBannerPref, string> = { auto: "자동", big: "크게", small: "작게", off: "끔" };
export const MY_TURN_BANNER_HELP = "자동: 보통은 크게, 매번 내가 고르는 게임(커닝 시험·야구 수싸움)과 몇 초마다 차례가 돌아오는 과일 종은 작게 · 벨소리는 소리 설정을 따라요";

/**
 * auto (default) = big, or small in a game that passes `frequent` ·
 * big = center pop + shockwave · small = slim chip at the top, board stays clear ·
 * off = no banner (the chime still follows the sound settings).
 */
export function readMyTurnBannerPref(): MyTurnBannerPref {
  try {
    const v = localStorage.getItem(BANNER_KEY);
    return v === "big" || v === "small" || v === "off" ? v : "auto";
  } catch {
    return "auto";
  }
}

/** The size a banner shows at, given the saved setting and whether this game fires it very often. */
export function resolveMyTurnBanner(pref: MyTurnBannerPref, frequent: boolean): "big" | "small" | "off" {
  return pref === "auto" ? (frequent ? "small" : "big") : pref;
}

export function writeMyTurnBannerPref(pref: MyTurnBannerPref) {
  try {
    localStorage.setItem(BANNER_KEY, pref);
  } catch {
    /* private mode */
  }
}

export interface MyTurnAlertMemo {
  /** isMyTurn as of the last step. */
  was: boolean;
  /** The turn arrived while the tab was hidden; show the banner once the tab is visible again. */
  deferred: boolean;
}

/**
 * Pure edge logic behind `useMyTurnAlert` (unit-tested in MyTurnOverlay.test.ts).
 * `chime`: play the bell now (also while hidden, so the player in another tab hears it).
 * `banner`: show the banner now (never while hidden: the animation would run unseen).
 */
export function myTurnAlertStep(memo: MyTurnAlertMemo, isMyTurn: boolean, hidden: boolean): { memo: MyTurnAlertMemo; chime: boolean; banner: boolean } {
  if (!isMyTurn) return { memo: { was: false, deferred: false }, chime: false, banner: false };
  if (!memo.was) return { memo: { was: true, deferred: hidden }, chime: true, banner: !hidden };
  if (memo.deferred && !hidden) return { memo: { was: true, deferred: false }, chime: false, banner: true };
  return { memo, chime: false, banner: false };
}

/**
 * Hub-wide "내 턴입니다" 알림 훅 (2026-09-05 세션) — 턴이 *막* 나에게 넘어온
 * 순간(false→true 전환)에만 배너를 띄우고 공용 `playMyTurnChime()` 벨소리를
 * 한 번 울린다. 이미 내 턴인 채로 다른 이유(무관한 상태 갱신)로 리렌더될
 * 때는 재발동하지 않도록 이전 값을 ref로 들고 엣지만 감지 — 페루도가
 * 2026-09-04에 처음 도입했던 `turnFxToken`/`wasMyTurnRef` 패턴을 그대로
 * 승격한 것. `token`은 나→남→나로 여러 번 턴이 돌아와도 매번 배너 CSS
 * 애니메이션이 새로 재생되도록 배너의 `key`로 꽂는 용도.
 *
 * 마운트 시점에 이미 내 차례면(새로고침·재접속·봇 대신하기에서 복귀) 그
 * 자리에서 바로 한 번 뜬다. 다른 탭에 있는 동안 차례가 오면 벨만 먼저 울리고
 * 배너는 탭으로 돌아온 순간 띄운다(2026-12-24).
 *
 * `<MyTurnOverlay>`가 이 훅을 내부에서 이미 쓰므로, 대부분의 보드는 훅을
 * 직접 쓸 필요 없이 컴포넌트만 렌더하면 된다. 사운드/타이밍만 별도로
 * 재사용하고 싶은 특수 케이스를 위해 훅도 함께 export.
 */
export function useMyTurnAlert(isMyTurnRaw: boolean, sound = true, label = "MY TURN!", frequent = false) {
  // A bot is playing this seat (takeover): it isn't the player's turn to act, so no banner or chime (lib/seatAutopilot.ts).
  const autopilot = useSeatOnAutopilot();
  const isMyTurn = isMyTurnRaw && !autopilot;
  const [token, setToken] = useState(0);
  const [visible, setVisible] = useState(false);
  const [shownLabel, setShownLabel] = useState(label);
  const [size, setSize] = useState<"big" | "small">("big");
  const memoRef = useRef<MyTurnAlertMemo>({ was: false, deferred: false });
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Latest props for the visibilitychange listener (bound once).
  const latestRef = useRef({ isMyTurn, sound, label, frequent });
  useEffect(() => {
    latestRef.current = { isMyTurn, sound, label, frequent }; // declared first, so it runs before the edge effect below
  });

  useEffect(() => {
    const run = () => {
      const { isMyTurn: mine, sound: withSound, label: text, frequent: often } = latestRef.current;
      const step = myTurnAlertStep(memoRef.current, mine, typeof document !== "undefined" && document.hidden);
      memoRef.current = step.memo;
      // Back from a bot takeover with the turn already mine: ring even where the board's
      // suite owns the chime (sound={false}) — its cue waits for a turn change that won't come.
      if (step.chime && (withSound || seatAutopilotEndedWithin(RECLAIM_CHIME_MS))) {
        const engine = getSoundEngine();
        engine.unlock(); // best-effort — a user gesture already happened earlier in the room lobby
        engine.playMyTurnChime();
      }
      if (!step.banner) return;
      // 😇 천사 도우미처럼 페이지 공용 리스너용 — 배너 설정이 "끔"이어도 신호는 보낸다
      window.dispatchEvent(new Event(MY_TURN_EVENT));
      const shown = resolveMyTurnBanner(readMyTurnBannerPref(), often);
      if (shown === "off") return;
      setSize(shown);
      setShownLabel(text); // frozen for this banner, even if the phase changes mid-animation
      setToken((t) => t + 1);
      setVisible(true);
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      hideTimerRef.current = setTimeout(() => setVisible(false), VISIBLE_MS);
    };
    run();
    document.addEventListener("visibilitychange", run);
    return () => document.removeEventListener("visibilitychange", run);
  }, [isMyTurn]);

  useEffect(
    () => () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    },
    [],
  );

  return { visible, token, label: shownLabel, size };
}

/**
 * 화면 중앙 "MY TURN!" 배너 — 모든 턴제 허브 게임이 `<MyTurnOverlay
 * isMyTurn={isMyTurn} />` 한 줄로 동일하게 재사용한다(게임별 재구현 없음).
 * 탄성 스케일 팝업(0.5→1.05→1) + 골드/네온 텍스트 + 원형 충격파 방출 후
 * 1.2초 시점에 위로 페이드아웃. `pointer-events-none`을 강제해 배너가 떠
 * 있는 동안에도 카드/주사위/말 등 게임 조작이 즉시 가능하다.
 *
 * 글자 뒤 반투명 검은 판 + 짙은 외곽선: 라이트 모드·하늘색 테이블처럼 밝은
 * 배경에서도 금색 글자가 묻히지 않게(2026-12-24).
 *
 * `sound={false}`: 게임 자체 사운드 세트에 이미 "내 차례" 효과음이 있는
 * 보드(오목·산토리니 등)는 배너만 띄우고 공용 벨소리는 생략 — 두 소리가
 * 겹쳐 울리지 않게.
 *
 * `label`: 여러 명이 동시에 고르는 단계는 순서가 있는 것처럼 보이지 않게
 * `SIMULTANEOUS_LABEL`("골라주세요!")을 넘긴다.
 *
 * `frequent`: 매 순간·매 투구마다 내가 고르는 게임(커닝 시험 4인 기준 판당 22회, 야구 수싸움
 * 판당 평균 76회 — 봇 셀프플레이 측정 2026-12-24)이나 한 차례가 최대 4초(TURN_MS)라 몇 초마다 차례가 돌아오는 과일 종처럼
 * 배너가 새 정보를 주지 못하는 게임은 설정이 "자동"일 때 작게 띄운다. 플레이어가 크게/작게/끔을 직접 고르면 그게 우선.
 */
export default function MyTurnOverlay({ isMyTurn, sound = true, label, frequent = false }: { isMyTurn: boolean; sound?: boolean; label?: string; frequent?: boolean }) {
  const alert = useMyTurnAlert(isMyTurn, sound, label, frequent);
  if (!alert.visible) return null;
  if (alert.size === "small") {
    // "작게"(또는 자동 + frequent): 윗부분의 얇은 칩 — 충격파 없이, 판을 가리지 않게
    return (
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-14 z-[97] flex justify-center sm:top-16">
        <span
          key={`chip-${alert.token}`}
          className="my-turn-pop-fade rounded-full bg-black/70 px-3.5 py-1 text-base font-extrabold tracking-wide break-keep text-amber-300 shadow-[0_4px_14px_rgba(0,0,0,0.35)] ring-1 ring-amber-300/50"
        >
          {alert.label}
        </span>
      </div>
    );
  }
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[97] flex items-center justify-center">
      <div key={`wave-${alert.token}`} className="my-turn-shockwave absolute h-24 w-24 rounded-full border-amber-300/70 sm:h-32 sm:w-32" />
      <span
        key={`text-${alert.token}`}
        className="my-turn-pop-fade relative rounded-2xl bg-black/55 px-5 py-2 text-4xl font-extrabold tracking-wide break-keep text-amber-300 shadow-[0_6px_24px_rgba(0,0,0,0.35)] [paint-order:stroke_fill] [-webkit-text-stroke:2px_rgba(66,32,6,0.9)] [text-shadow:0_0_18px_rgba(251,191,36,0.85),0_0_36px_rgba(250,204,21,0.5)] sm:text-5xl"
      >
        {alert.label}
      </span>
    </div>
  );
}
