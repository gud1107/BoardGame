"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { getGameMeta } from "@/games/registry";
import { PLAYABLE_GAME_COMPONENTS } from "@/games/playableGames";
import { fetchGameOverrides } from "@/lib/siteConfig/siteConfig";
import type { GameCompletionResult } from "@/games/types";
import { useBettingStore } from "@/store/bettingStore";
import { useSubscriptionStore } from "@/store/subscriptionStore";
import { saveGameResult } from "@/lib/db/repository";
import { endGamePlay, startGamePlay } from "@/lib/analytics/track";
import RoundResultEntry from "@/components/betting/RoundResultEntry";
import GameThumbnail from "@/components/GameThumbnail";
import BugReportFloatingButton from "@/components/bugReport/BugReportFloatingButton";
import HostAwayBanner from "@/components/common/HostAwayBanner";
import ThemeToggle from "@/components/theme/ThemeToggle";
import { GameFullscreenButton, GameLeaveButton, MAX_W_PX, useGameFullscreen } from "@/components/common/GameFullscreen";
import { recordMatchStat } from "@/lib/stats/playerStats";
import MatchRecordCard, { type MatchRecord } from "@/components/stats/MatchRecordCard";
import GameChampionChip from "@/components/stats/GameChampionChip";
import RewardTracker from "@/components/skins/RewardTracker";
import { FirstPlayCoachCard, RulesButton, RulesOverlay } from "@/components/guide/FirstPlayCoach";
import FirstPlayAngel, { MATCH_END_EVENT } from "@/components/guide/FirstPlayAngel";
import GameLeaveGuardModal from "@/components/GameLeaveGuardModal";
import SoundToggleButton from "@/components/audio/SoundToggleButton";
import { GameMoreMenu } from "@/components/common/GameMoreMenu";
import {
  applyReduceMotionPref,
  isMatchLive,
  readReduceMotionPref,
  useIdle,
  useLandscapeLock,
  useScreenWakeLock,
  useTurnTitleAlert,
  useUnloadWarning,
} from "@/components/common/GameImmersive";
import { useAudioSettingsStore } from "@/lib/audio/audioSettings";
import { getSoundEngine } from "@/lib/audio/soundEngine";

type Stage = "select" | "playing" | "record" | "done";
/** Frozen once per page load right after the subscription store hydrates — see the entitlement gate below. */
type GateStatus = "checking" | "ok" | "login-required" | "limit-reached";

export default function GamePlayPage() {
  const params = useParams<{ gameId: string }>();
  const game = getGameMeta(params.gameId);

  const session = useBettingStore((s) => s.session);
  const hydrated = useBettingStore((s) => s.hydrated);
  const init = useBettingStore((s) => s.init);
  const recordRound = useBettingStore((s) => s.recordRound);

  useEffect(() => {
    void init();
  }, [init]);

  // Entitlement gate: resolved once, right after the subscription store
  // finishes hydrating, and then frozen — never re-evaluated mid-game, so a
  // usage count ticking over while an online-multiplayer room is already in
  // progress can never yank a player out of it. It only decides whether
  // this page render *starts* a game at all.
  const subHydrated = useSubscriptionStore((s) => s.hydrated);
  const subConfigured = useSubscriptionStore((s) => s.configured);
  const loginRequired = useSubscriptionStore((s) => s.loginRequired);
  const entitlement = useSubscriptionStore((s) => s.entitlement);
  const initSubscription = useSubscriptionStore((s) => s.init);
  const recordPlay = useSubscriptionStore((s) => s.recordPlay);

  useEffect(() => {
    void initSubscription();
  }, [initSubscription]);

  // Admin visibility settings (/admin/games 게임 관리): a hidden or 준비중-
  // overridden game shows the 준비중 screen even when opened by URL.
  const [adminBlocked, setAdminBlocked] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void fetchGameOverrides().then((map) => {
      const o = game ? map.get(game.id) : undefined;
      if (!cancelled && o && (o.hidden || o.coming_soon)) setAdminBlocked(true);
    });
    return () => {
      cancelled = true;
    };
  }, [game]);

  const [gateStatus, setGateStatus] = useState<GateStatus>("checking");
  if (gateStatus === "checking" && subHydrated) {
    if (!subConfigured) {
      setGateStatus("ok"); // Accounts feature disabled entirely — behave exactly like before this feature existed.
    } else if (loginRequired) {
      setGateStatus("login-required");
    } else if (entitlement && !entitlement.allowed) {
      setGateStatus("limit-reached");
    } else {
      setGateStatus("ok");
    }
  }

  const playStartedAtRef = useRef<number | null>(null);
  // Analytics play id for the in-progress session, if the start call
  // succeeded — see the two effects below and `handleGameComplete`.
  const gamePlayIdRef = useRef<string | null>(null);
  // gameId captured alongside it, since `endGamePlay` needs it directly (the
  // local file store has no per-session row to look it up from) and a ref
  // avoids relying on the outer `game` closure staying fresh across renders.
  const gamePlayGameIdRef = useRef<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  // Online-multiplayer games run their own room lobby (create/join/waiting)
  // in place of this page's local participant-selection step.
  const [stage, setStage] = useState<Stage>(game?.onlineMultiplayer ? "playing" : "select");
  const [rulesOpen, setRulesOpen] = useState(false);
  // 🚪 나가기 확인창 — 온라인 대전 중이면 "봇이 이어서 해요" 안내
  const router = useRouter();
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaveLive, setLeaveLive] = useState(false);
  const openLeave = () => {
    setLeaveLive(isMatchLive());
    setLeaveOpen(true);
  };
  // 게임 소리는 처음엔 꺼져 있다 — 전체화면 시작 안내에 한 번에 켜는 버튼
  const soundOff = useAudioSettingsStore((s) => s.masterMuted);
  const turnSoundOn = () => {
    const store = useAudioSettingsStore.getState();
    store.markUiPromptSeen();
    getSoundEngine().unlock();
    store.setMasterMuted(false);
    store.setUiMuted(false);
    getSoundEngine().playWoodTap();
  };
  const [result, setResult] = useState<GameCompletionResult | null>(null);
  const [matchRecord, setMatchRecord] = useState<MatchRecord | null>(null);
  const closeMatchRecord = useCallback(() => setMatchRecord(null), []);

  useEffect(() => {
    if (stage === "playing" && playStartedAtRef.current === null) {
      playStartedAtRef.current = Date.now();
    }
    if (stage === "select") {
      playStartedAtRef.current = null; // "이 게임 다시하기" restarts the elapsed-time clock too.
      gamePlayIdRef.current = null; // ...and starts a fresh analytics play record too.
      gamePlayGameIdRef.current = null;
    }
  }, [stage]);

  const min = game?.players.min ?? 2;
  const max = game?.players.max ?? 2;

  // Default ad-hoc names are pre-filled (not just placeholders) so the
  // "게임 시작" button works immediately without typing anything — this is
  // what actually makes it "always enabled" for fixed player-count games
  // (min === max), where the count never changes and a placeholder-only
  // empty array would render zero inputs.
  const [adHocCount, setAdHocCount] = useState(min);
  const [adHocNames, setAdHocNames] = useState<string[]>(() =>
    Array.from({ length: min }, (_, i) => `Player ${i + 1}`),
  );
  const [namesForCount, setNamesForCount] = useState(min);
  if (adHocCount !== namesForCount) {
    setNamesForCount(adHocCount);
    setAdHocNames((prev) => Array.from({ length: adHocCount }, (_, i) => prev[i] ?? `Player ${i + 1}`));
  }

  // When a betting session is active, default the roster selection to its
  // first `min` participants so their nicknames drive the game immediately
  // — still freely adjustable via the buttons below.
  const [autoSelectedSessionId, setAutoSelectedSessionId] = useState<string | null>(null);
  if (session && session.id !== autoSelectedSessionId && selectedIds.length === 0) {
    setAutoSelectedSessionId(session.id);
    setSelectedIds(session.participants.slice(0, min).map((p) => p.playerId));
  }

  const activeParticipants = useMemo(() => {
    if (session) {
      return session.participants
        .filter((p) => selectedIds.includes(p.playerId))
        .map((p) => ({ id: p.playerId, name: p.name }));
    }
    return adHocNames.map((name, i) => ({ id: `adhoc-${i}`, name: name.trim() || `플레이어${i + 1}` }));
  }, [session, selectedIds, adHocNames]);

  // Analytics: record a game-start the moment a session actually starts
  // (stage -> "playing"), covering every game through this one
  // shared page rather than per-engine instrumentation. Guarded by the ref
  // (not just `stage` in the deps) so re-renders while still "playing"
  // (e.g. `activeParticipants` changing reference) never fire a second
  // start call for the same session.
  useEffect(() => {
    if (stage !== "playing" || !game || gamePlayIdRef.current !== null) return;
    let cancelled = false;
    gamePlayGameIdRef.current = game.id;
    void startGamePlay(game.id).then((playId) => {
      if (!cancelled) gamePlayIdRef.current = playId;
    });
    return () => {
      cancelled = true;
    };
  }, [stage, game, activeParticipants, min]);

  // Best-effort abandonment tracking: if this page unmounts (navigated
  // away) while a play is still open, record it as incomplete. A normal
  // finish already clears `gamePlayIdRef` in `handleGameComplete` below, so
  // this only ever fires for genuinely abandoned sessions.
  useEffect(() => {
    return () => {
      if (gamePlayIdRef.current) endGamePlay(gamePlayIdRef.current, false, gamePlayGameIdRef.current);
    };
  }, []);

  if (!game) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <p className="text-white/60 light:text-slate-500">존재하지 않는 게임입니다.</p>
        <Link href="/" className="mt-4 inline-block text-rose-300 underline light:font-semibold light:text-rose-700">
          대시보드로 돌아가기
        </Link>
      </div>
    );
  }

  if (!game.playable || adminBlocked) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="relative mx-auto flex h-28 w-24 items-center justify-center overflow-hidden rounded-lg bg-white/5 light:bg-slate-100">
          {/* imageClassName padding (not container padding) actually insets
              the art — next/image's `fill` positions absolutely against the
              container's padding box, so container padding alone wouldn't
              shrink it. */}
          <GameThumbnail
            game={game}
            className="text-5xl"
            imageClassName="object-contain p-2"
            imageSizes="96px"
          />
        </div>
        <h1 className="mt-4 text-xl font-bold text-white light:text-slate-900">{game.name}</h1>
        <p className="mt-2 text-sm text-white/50 light:text-slate-500">아직 준비 중인 게임입니다. 곧 만나보실 수 있어요!</p>
        <Link href="/" className="mt-6 inline-block text-rose-300 underline light:font-semibold light:text-rose-700">
          대시보드로 돌아가기
        </Link>
      </div>
    );
  }

  if (gateStatus === "login-required") {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <span className="text-4xl">🔒</span>
        <h1 className="mt-4 text-xl font-bold text-white light:text-slate-900">로그인이 필요합니다</h1>
        <p className="mt-2 text-sm text-white/50 light:text-slate-500">지금은 게스트 모드가 꺼져 있어 로그인한 회원만 플레이할 수 있어요.</p>
        <Link
          href={`/login?next=${encodeURIComponent(`/games/${game.id}`)}`}
          className="mt-6 inline-block rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-400"
        >
          로그인하러 가기
        </Link>
      </div>
    );
  }

  if (gateStatus === "limit-reached") {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <span className="text-4xl">⏳</span>
        <h1 className="mt-4 text-xl font-bold text-white light:text-slate-900">오늘의 이용 한도를 모두 사용했어요</h1>
        <p className="mt-2 text-sm text-white/50 light:text-slate-500">
          {entitlement?.unit === "minutes"
            ? `오늘 이용 시간(${entitlement.cap}분)을 모두 사용했습니다.`
            : `오늘 게임 횟수(${entitlement?.cap}회)를 모두 사용했습니다.`}{" "}
          내일 다시 초기화되거나, 구독을 업그레이드하면 더 많이 플레이할 수 있어요.
        </p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Link
            href="/account"
            className="rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-400"
          >
            구독 업그레이드
          </Link>
          <button
            disabled
            title="준비 중인 기능입니다"
            className="cursor-not-allowed rounded-xl border border-white/15 px-4 py-2.5 text-sm text-white/55 light:border-slate-200 light:text-slate-400"
          >
            코인 충전 (준비중)
          </button>
        </div>
      </div>
    );
  }

  const GameComponent = PLAYABLE_GAME_COMPONENTS[game.id];

  async function handleGameComplete(res: GameCompletionResult) {
    setResult(res);
    // 😇 천사 도우미: 다음 판 팁 / 졸업 · 봇이 내 자리를 마무리한 판은 완주·졸업으로 치지 않음
    window.dispatchEvent(new CustomEvent(MATCH_END_EVENT, { detail: { botPlayed: res.self?.botPlayed === true } }));
    endGamePlay(gamePlayIdRef.current, true, gamePlayGameIdRef.current);
    gamePlayIdRef.current = null;
    gamePlayGameIdRef.current = null;
    if (subConfigured) {
      const startedAt = playStartedAtRef.current ?? Date.now();
      const minutes = Math.max(1, Math.round((Date.now() - startedAt) / 60000));
      void recordPlay(minutes);
    }
    if (res.self && !res.self.botPlayed) {
      const self = res.self;
      const gameId = game!.id;
      void recordMatchStat(gameId, self, res.finishedAt).then((r) =>
        setMatchRecord({ id: `${gameId}-${res.finishedAt}`, gameId, self, totals: r?.totals ?? null, previous: r?.previous ?? null }),
      );
    }
    await saveGameResult({
      gameId: game!.id,
      gameName: game!.name,
      // Rankings are always exactly who played — a more reliable source than
      // activeParticipants, which online-multiplayer games leave empty since
      // they resolve identity through their own room instead.
      participantIds: res.rankings.map((r) => r.playerId),
      rankedPlayerIds: res.rankings.sort((a, b) => a.rank - b.rank).map((r) => r.playerId),
      playedAt: res.finishedAt,
      bettingSessionId: session?.id,
    });
    // Online games own their own post-game screen (rematch/leave) inside the
    // room; swapping this page's stage away from "playing" would unmount it
    // mid-transition and tear the Realtime channel down before it ever shows.
    if (game?.onlineMultiplayer) return;
    setStage(session ? "record" : "done");
  }

  async function handleConfirmRound(ranks: Record<string, number>) {
    await recordRound(game!.id, game!.name, ranks);
    setStage("done");
  }

  const canSelectFromRoster = Boolean(session);
  // Betting (roster) mode still needs a valid selection count, since it maps
  // straight into the payout table. Free-play (ad-hoc) mode always has
  // default names pre-filled, so its start button is always enabled.
  const selectionValid = canSelectFromRoster
    ? selectedIds.length >= min && selectedIds.length <= max
    : true;

  // 소환사의 협곡 alone gets a wider page container so its always-visible
  // player-aid sidebar (SummonersRiftGuideSidebar) can sit beside the board
  // on desktop instead of squeezing both into the standard max-w-2xl column
  // every other game here uses. 2026-08-21 페루도 무여백 트랙 세션: 페루도 also
  // gets a bumped-up (but not as wide as 소환사의 협곡's sidebar-driven 5xl)
  // container — its rectangular board's responsive cell size (see
  // `PerudoBoard.tsx`'s `--perudo-cell` CSS var) can grow up to ~78px/tile on
  // wide viewports, which needs more than the standard 2xl column has to
  // avoid the board pressing right up against the page gutter. 2026-08-21
  // 아발론 역할/목표 가이드 패널 세션: 아발론도 같은 이유로 5xl — its new
  // `AvalonRoleGuideSidebar` (see AvalonBoard.tsx) sits fixed beside the
  // round table on desktop, same sidebar-driven layout as 소환사의 협곡.
  // 2026-08-22 운명전쟁39 좌우 패널 분리 세션: 운명전쟁39는 좌측 `RankedLeaderboard`
  // + 우측 `PredictionStatusBoard` 두 개의 고정폭 사이드 패널을 동시에 메인
  // 보드 옆에 두므로(3열 레이아웃), 사이드바가 하나뿐인 위 게임들보다 폭이 더
  // 필요해 6xl을 씀. 2026-09-02 달무티 세금 교환 기록 패널 세션: 달무티도 같은
  // 이유로 5xl — 새 `ExchangeHistoryPanel`(DalmutiBoard.tsx)이 아발론/소환사의
  // 협곡과 동일하게 데스크톱에서 보드 옆에 항상 표시되는 고정폭 사이드바로 붙음
  // (AskUserQuestion으로 이 프로젝트의 유일한 상시 표시 사이드바 전례를 확인 후
  // 그대로 재사용). 2026-09-20 마피아 항시 표시 직업 HUD 세션: 마피아도 같은
  // 이유로 5xl — `RoleInspector`(MafiaBoard.tsx)가 아발론의
  // `AvalonRoleGuideSidebar`와 동일한 데스크톱 고정폭 사이드바 패턴.
  // 2026-09-25 스플렌더 대결: 좌측 승리 조건 패널 + 가운데 보석 보드|카드
  // 마켓 2열 + 우측 초보자 가이드 패널까지 4열이라 7xl. 2026-09-25 반지의 제왕:
  // 가운데땅에서의 대결(Duel for Middle-earth 재구축): 지도 | 카드 피라미드 |
  // 원정 트랙·랜드마크 3열 + 좌측 게임 기록 패널(w-60)까지 붙어 96rem.
  // 2026-09-26 배고픈 상어: 실시간 캔버스 액션이라 화면이 넓을수록 시야가 넓어져 6xl.
  // 2026-09-27 그림 전화기: 그림판(4:3)이 2xl 폭에선 너무 작아 3xl.
  // 2026-10-23 섬광전대 프리즘파이브: 16:9 횡스크롤 캔버스라 상어와 같은 6xl.
  // 2026-11-23 낙서 결투: 경기장을 20:9(1200폭)로 넓히면서 2xl 칸에선 너무 작아 5xl.
  const pageMaxWidth =
    game.id === "hungry-shark" || game.id === "bullet-parcel" || game.id === "muk-escape" || game.id === "night-fishing" || game.id === "floor-arcade" || game.id === "paint-fight" || game.id === "ding-dong-dash" || game.id === "slope-sled" || game.id === "claw-catch" || game.id === "prism-five" || game.id === "one-shot" || game.id === "pet-guard" || game.id === "bumper-arena" || game.id === "billiards-party" || game.id === "snowball-fort" || game.id === "windup-pretend" || game.id === "crown-thief" || game.id === "lifeboat-rush" || game.id === "toy-room-race" || game.id === "parcel-panic" || game.id === "pocha-panic" || game.id === "finders-keepers" || game.id === "thin-ice-party" || game.id === "pin-panic" || game.id === "ball-storm" || game.id === "hanpan-fight" || game.id === "crumble-climb" || game.id === "cloud-squadron" || game.id === "bomb-range" || game.id === "rope-climbers" || game.id === "beat-mayhem" || game.id === "hushed-ward" || game.id === "mannequin-mall" || game.id === "possession-night" || game.id === "tagger-among-us"
      ? "max-w-6xl"
      : game.id === "doodle-phone" || game.id === "shadow-sculptor" || game.id === "rope-untangle" || game.id === "robo-vacuum" || game.id === "seal-breakers" || game.id === "one-card" || game.id === "dream-sketchbook" || game.id === "zodiac-clap" || game.id === "tiger-pass" || game.id === "veil-of-ignorance" || game.id === "mind-frequency" || game.id === "horror-elevator" || game.id === "camel-derby" || game.id === "dice-city" || game.id === "yut-party" || game.id === "split-clue-escape" || game.id === "myosu-dojo" || game.id === "liar-game" || game.id === "word-tower" || game.id === "qplay" || game.id === "wobble-tower" || game.id === "alkkagi" || game.id === "domino-chain" || game.id === "curling" || game.id === "bowling-mayhem" || game.id === "mini-golf" || game.id === "cargo-stack" || game.id === "life-skit" || game.id === "hush-night" || game.id === "strange-corridor" || game.id === "hundred-tales" || game.id === "island-pioneers" || game.id === "noon-draw" || game.id === "tug-race" || game.id === "lunchbox-shop" || game.id === "midnight-trick" || game.id === "alchemy-workshop" || game.id === "jogakbo-workshop" || game.id === "dokkaebi-cave" || game.id === "herbal-brew" || game.id === "firefly-garden" || game.id === "torch-expedition" || game.id === "alley-map" || game.id === "hanyang-walls" || game.id === "peddler-road" || game.id === "cipher-words" || game.id === "blindfold-band" || game.id === "magic-shop" || game.id === "three-day-resolve" || game.id === "cheat-exam" || game.id === "anchor-drop" || game.id === "diamond-duel" || game.id === "one-letter-off" || game.id === "lightning-pair" || game.id === "fruit-bell"
      ? "max-w-3xl"
      : game.id === "lotr-duel"
      ? "max-w-[96rem]"
      : game.id === "splendor-duel" || game.id === "tavern-brawl"
      ? "max-w-7xl"
      : game.id === "summoners-rift" || game.id === "ink-duel" || game.id === "chess" || game.id === "santorini" || game.id === "omok" || game.id === "pyramid-stack" || game.id === "avalon" || game.id === "moonless-village" || game.id === "dalmuti" || game.id === "mafia" || game.id === "god-life-planner" || game.id === "coup"
        ? "max-w-5xl"
      : game.id === "destiny-war-39"
        ? "max-w-6xl"
        : game.id === "perudo"
          ? "max-w-4xl"
          : "max-w-2xl";

  return (
    <GamePageFrame pageMaxWidth={pageMaxWidth} playing={stage === "playing"} realtime={!!game.tags?.includes("실시간")}>
      {(fs) => (
    <>
      {/* 전체화면에선 이 줄이 화면 위에 붙어 있어 '작게'·'나가기'가 항상 보인다 */}
      <div
        ref={fs.barRef}
        data-fs-bar={fs.full ? "" : undefined}
        data-idle={fs.idle && !fs.autoHint ? "" : undefined}
        className={`flex items-center justify-between gap-3 ${
          fs.full
            ? "sticky top-0 z-40 -mx-2 mb-2 bg-slate-950/70 px-2 py-1 backdrop-blur-sm sm:-mx-4 sm:px-4 light:bg-white/75"
            : "mb-6"
        }`}
      >
        {/* 전체화면에선 제목 영역을 접는다(좌상단 🎁 보상 배지와 겹침 방지) */}
        <div className={`min-w-0 items-center gap-3 ${fs.full ? "hidden" : "flex"}`}>
          <div className="relative flex h-14 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md bg-white/5 light:bg-slate-100">
            <GameThumbnail
              game={game}
              className="text-3xl"
              imageClassName="object-contain p-1"
              imageSizes="44px"
            />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-white light:text-slate-900">{game.name}</h1>
            <p className="text-xs text-white/45 light:text-slate-500">
              {game.players.min === game.players.max
                ? `${game.players.min}인 전용`
                : `${game.players.min}~${game.players.max}인`}{" "}
              · {game.playTime.minMinutes}~{game.playTime.maxMinutes}분
            </p>
            {/* 1인 게임은 항상 1위라 랭킹에서 빠짐(/stats와 같은 기준) */}
            {game.players.max > 1 && <GameChampionChip gameId={game.id} gameName={game.name} />}
          </div>
        </div>
        {/* 인게임 유틸리티 영역의 원터치 테마 토글 — 모든 게임이 이 한 곳(공용
            GamePlayPage 셸)을 거치므로 게임별로 따로 배치할 필요 없음. 이미
            SiteHeader에도 있지만(로비/모든 페이지 공통), 턴 진행 중 손이 가는
            위치인 게임 제목 바로 옆에도 하나 더 노출해 달라는 요청 사항. */}
        {/* 전체화면 폰: 줄이 넘치면 잘리지 않고 두 줄로(끄기·나가기가 화면 밖으로 밀리지 않게) */}
        <div className={`ml-auto flex items-center ${fs.full ? "min-w-0 flex-wrap justify-end gap-1.5 sm:gap-2" : "shrink-0 gap-2"}`}>
          {/* ⛶ 전체화면 — 모든 게임 공통(화면 해상도에 맞춰 확대/확장) */}
          {stage === "playing" && fs.full && fs.autoHint && (
            <span role="status" className="flex items-center gap-2 text-xs text-white/60 light:text-slate-500">
              {soundOff && (
                <button
                  type="button"
                  onClick={turnSoundOn}
                  aria-label="소리 켜기"
                  className="rounded-full bg-amber-400/20 px-3 py-1.5 font-semibold text-amber-100 hover:bg-amber-400/30 light:bg-amber-100 light:text-amber-800"
                >
                  {/* 360px 폰에서 바가 두 줄이 되지 않게 짧게 */}
                  🔊 <span className="hidden sm:inline">소리 </span>켜기
                </button>
              )}
              <span className="hidden md:inline">전체화면으로 시작했어요 · 끄려면 →</span>
            </span>
          )}
          {stage === "playing" && fs.full && !(fs.autoHint && soundOff) && <SoundToggleButton />}
          {stage === "playing" && fs.full && <GameMoreMenu gameId={game.id} gameName={game.name} />}
          {stage === "playing" && <GameFullscreenButton full={fs.full} onToggle={fs.toggle} />}
          {stage === "playing" && fs.full && <GameLeaveButton onClick={openLeave} />}
          {/* 📖 30초 룰 — 방이 시작된 뒤에도 언제든(룸 화면의 룰북 탭은 시작하면 사라짐) */}
          <RulesButton gameId={game.id} onOpen={() => setRulesOpen(true)} />
          {/* 전체화면 폰에선 테마는 ⋯ 메뉴 안으로 */}
          <span className={fs.full && stage === "playing" ? "hidden sm:inline-flex" : "contents"}>
            <ThemeToggle />
          </span>
        </div>
      </div>

      {/* 📱 실시간 게임을 세로로 든 폰 — 가로 고정이 안 되는 기기(아이폰 등)에 한 줄 안내 */}
      {stage === "playing" && fs.portraitHint && (
        <p role="status" className="mb-2 rounded-xl border border-sky-300/30 bg-sky-500/10 px-3 py-2 text-center text-xs text-sky-100 light:border-sky-300 light:bg-sky-50 light:text-sky-800">
          📱 폰을 가로로 돌리면 더 넓게 볼 수 있어요
        </p>
      )}
      <GameLeaveGuardModal
        open={leaveOpen}
        onCancel={() => setLeaveOpen(false)}
        onConfirm={() => {
          setLeaveOpen(false);
          router.push("/");
        }}
        message={
          leaveLive
            ? "지금 나가면 봇이 내 자리를 이어서 해요. 로비로 돌아갈까요?"
            : "로비로 돌아갈까요? 진행 중인 판은 저장되지 않아요."
        }
      />

      {/* 첫 방문 안내 — 이 기기에서 이 게임을 처음 열 때 한 번만. 전체화면에선 숨김 */}
      {!fs.full && <FirstPlayCoachCard gameId={game.id} onOpenRules={() => setRulesOpen(true)} />}
      {rulesOpen && <RulesOverlay gameId={game.id} gameName={game.name} onClose={() => setRulesOpen(false)} />}
      {/* 😇 천사 도우미 — "처음이에요"를 고른 기기에서만, 왼쪽 아래(30초 룰 요약만 사용, 방에는 아무것도 안 보냄) */}
      {hydrated && (
        <FirstPlayAngel
          gameId={game.id}
          realtime={!!game.tags?.includes("실시간")}
          localLive={stage === "playing" && !game.onlineMultiplayer}
          askAllowed={fs.full}
          lifted={!fs.full}
          onOpenRules={() => setRulesOpen(true)}
        />
      )}

      {stage === "select" && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 light:border-slate-200 light:bg-white light:shadow-sm">
          {canSelectFromRoster ? (
            <>
              <p className="mb-3 text-sm text-white/70 light:text-slate-600">
                이번 판을 플레이할 참가자를 {min === max ? `${min}명` : `${min}~${max}명`} 선택하세요.
                (내기 참가자 목록에서)
              </p>
              <div className="flex flex-wrap gap-2">
                {session!.participants.map((p) => {
                  const selected = selectedIds.includes(p.playerId);
                  return (
                    <button
                      key={p.playerId}
                      onClick={() =>
                        setSelectedIds((prev) =>
                          selected
                            ? prev.filter((id) => id !== p.playerId)
                            : prev.length < max
                              ? [...prev, p.playerId]
                              : prev,
                        )
                      }
                      className={`rounded-full border px-3 py-1.5 text-sm transition ${
                        selected
                          ? "border-rose-400 bg-rose-500/20 text-white light:text-rose-900"
                          : "border-white/15 text-white/60 hover:border-white/30 light:border-slate-300 light:text-slate-600 light:hover:border-slate-400"
                      }`}
                    >
                      {p.name}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-white/55 light:text-slate-400">
                {selectedIds.length}/{max} 선택됨 · 선택되지 않은 참가자는 이번 판 상금/벌금에 영향을
                주지 않도록 다음 화면에서 조정할 수 있어요.
              </p>
            </>
          ) : (
            <>
              <p className="mb-3 text-sm text-white/70 light:text-slate-600">
                내기 없이 자유롭게 플레이합니다. 참가자 이름을 입력하세요.
              </p>
              {min !== max && (
                <div className="mb-3 flex items-center gap-2 text-sm text-white/70 light:text-slate-600">
                  <span>인원 수</span>
                  <button
                    onClick={() => setAdHocCount((c) => Math.max(min, c - 1))}
                    className="h-7 w-7 rounded-full border border-white/15 hover:border-white/40 light:border-slate-300 light:hover:border-slate-400"
                  >
                    −
                  </button>
                  <span className="w-6 text-center">{adHocCount}</span>
                  <button
                    onClick={() => setAdHocCount((c) => Math.min(max, c + 1))}
                    className="h-7 w-7 rounded-full border border-white/15 hover:border-white/40 light:border-slate-300 light:hover:border-slate-400"
                  >
                    +
                  </button>
                </div>
              )}
              <div className="flex flex-col gap-2">
                {adHocNames.map((name, i) => (
                  <input
                    key={i}
                    value={name}
                    onChange={(e) =>
                      setAdHocNames((prev) => prev.map((n, idx) => (idx === i ? e.target.value : n)))
                    }
                    placeholder={`플레이어${i + 1}`}
                    className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-rose-400 focus:outline-none light:border-slate-300 light:bg-white light:text-slate-900 light:placeholder:text-slate-400"
                  />
                ))}
              </div>
            </>
          )}

          <button
            disabled={!selectionValid}
            onClick={() => setStage("playing")}
            className="mt-5 w-full rounded-xl bg-rose-500 py-3 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-white/30 light:disabled:bg-slate-100 light:disabled:text-slate-400"
          >
            게임 시작
          </button>
        </div>
      )}

      <div ref={fs.contentRef} style={fs.contentStyle}>
        {stage === "playing" && hydrated && (
          <GameComponent participants={activeParticipants} onComplete={handleGameComplete} />
        )}
      </div>

      {/* 🎁 보상 도전 — 모든 게임 공통, 클라이언트에서만(localStorage로 접힘 상태를 기억) */}
      {/* 전체화면에선 숨기고, 새 보상을 달성했을 때만 잠깐 띄운다 */}
      {stage === "playing" && hydrated && <RewardTracker onlyWhenNew={fs.full} />}

      {matchRecord && <MatchRecordCard key={matchRecord.id} record={matchRecord} onClose={closeMatchRecord} />}

      {stage === "record" && session && result && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 light:border-slate-200 light:bg-white light:shadow-sm">
          <RoundResultEntry
            participants={session.participants}
            autoRanking={result.rankings}
            onConfirm={handleConfirmRound}
          />
        </div>
      )}

      {stage === "done" && result && (
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-center light:border-slate-200 light:bg-white light:shadow-sm">
          <span className="text-4xl">✅</span>
          <p className="text-white/80 light:text-slate-700">
            {session ? "결과가 내기에 반영되었습니다." : "게임이 종료되었습니다."}
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => {
                setStage("select");
                setSelectedIds([]);
                setResult(null);
              }}
              className="rounded-xl border border-white/15 px-4 py-2.5 text-sm text-white/70 hover:border-white/30 light:border-slate-300 light:text-slate-600 light:hover:border-slate-400"
            >
              이 게임 다시하기
            </button>
            <Link
              href="/"
              className="rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-400"
            >
              대시보드로
            </Link>
          </div>
        </div>
      )}

      <HostAwayBanner />
      <BugReportFloatingButton gameId={game.id} gameName={game.name} />
    </>
      )}
    </GamePageFrame>
  );
}

/**
 * Page column + shared fullscreen state. Immersive mode drops the fixed
 * column width (the board itself is scaled/widened by `useGameFullscreen`).
 */
type PageFs = ReturnType<typeof useGameFullscreen> & { idle: boolean; portraitHint: boolean; barRef: RefObject<HTMLDivElement | null> };

function GamePageFrame({
  pageMaxWidth,
  playing,
  realtime,
  children,
}: {
  pageMaxWidth: string;
  playing: boolean;
  realtime: boolean;
  children: (fs: PageFs) => ReactNode;
}) {
  const fs = useGameFullscreen(MAX_W_PX[pageMaxWidth] ?? 672);
  // 몰입 도우미(GameImmersive.tsx): 화면 꺼짐 방지 · 대전 중 새로고침 경고 · 다른 탭이면 🔔 내 차례 · 실시간 게임 가로 고정
  useScreenWakeLock(playing);
  useUnloadWarning(playing);
  useTurnTitleAlert(fs.contentRef, playing);
  const portraitHint = useLandscapeLock(playing && fs.full && realtime);
  const idle = useIdle(fs.full);
  useEffect(() => applyReduceMotionPref(readReduceMotionPref(), false), []);
  const { full, enter, exit, autoAllowed } = fs;
  // 윗줄 높이(폰에선 두 줄이 되기도 함)를 --fs-bar-h로 — 그 아래 떠 있는 공개방 표시·입장 알림이 나가기/룰을 가리지 않게(globals.css)
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = barRef.current;
    if (!full || !bar) return;
    const root = document.documentElement;
    const ro = new ResizeObserver(() => root.style.setProperty("--fs-bar-h", `${bar.offsetHeight}px`));
    ro.observe(bar);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--fs-bar-h");
    };
  }, [full]);
  // 게임 화면은 들어올 때마다 전체화면이 기본(2026-12-14, 12-20부터 기기에 기억하지 않음). '끄기'/Esc는 이번 방문에만.
  const autoTriedRef = useRef(false);
  useEffect(() => {
    if (!playing) {
      autoTriedRef.current = false;
      return;
    }
    if (autoTriedRef.current) return;
    autoTriedRef.current = true;
    if (!full && autoAllowed()) enter(true);
  }, [playing, full, enter, autoAllowed]);
  // 게임이 끝나 결과 화면으로 넘어가면 전체화면도 정리(설정은 그대로)
  useEffect(() => {
    if (!playing && full) exit(false);
  }, [playing, full, exit]);
  return (
    <div data-game-column="" className={full ? "mx-auto w-full max-w-none px-2 pt-2 pb-24 sm:px-4 sm:pb-6" : `mx-auto ${pageMaxWidth} px-4 pt-8 pb-24 sm:px-6 sm:pb-8`}>
      {children({ ...fs, idle, portraitHint, barRef })}
    </div>
  );
}
