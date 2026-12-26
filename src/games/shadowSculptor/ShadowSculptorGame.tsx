"use client";

import { useBotDriver } from "@/games/shared/room/useBotDriver";
import { shareInvite } from "@/lib/site/shareInvite";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { RealtimeChannel, RealtimePresenceState } from "@supabase/supabase-js";
import { getSupabase } from "@/lib/supabase/client";
import { getDeviceId } from "@/lib/identity/deviceId";
import GameLeaveGuardModal from "@/components/GameLeaveGuardModal";
import { useGameLeaveGuard } from "@/hooks/useGameLeaveGuard";
import { useBackgroundResync } from "@/hooks/useBackgroundResync";
import { useActiveRoomListing } from "@/games/shared/room/useActiveRoomListing";
import { trackGameEvent } from "@/lib/analytics/gameEvents";
import RoomNicknameField, { type RoomIdentityValue } from "@/components/identity/RoomNicknameField";
import type { PlayableGameProps } from "@/games/types";
import { seatToken, startSecureMatch, storeMatchId, storedMatchId, useSecureMatch } from "@/lib/secureMatch/client";
import {
  SOLVE_SECONDS,
  DEFAULT_OPTIONS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  shadowView,
  applyAction,
  computeRankings,
  stageDurationMs as roundDurationMs,
  startGame,
  winnerSeats,
  type EngineAction,
  type GameOptions,
  type GameState,
  type Seat,
} from "./engine";
import { botHasWork, chooseBotAction } from "./bot";
import { shadowSculptorStats } from "./stats";
import ShadowSculptorBoard, { SEAT_COLORS, type LampShake, type LiveProgress } from "./ShadowSculptorBoard";
import ShadowSculptorRulebookModal from "./RulebookModal";
import { getShadowSound } from "./shadowSound";
import { useBotAutoplay } from "@/games/shared/bot/useBotAutoplay";
import { botDisplayName, botLabel } from "@/games/shared/bot/botNaming";
import { AddBotButton, BotSeatBadge, FillEmptySeatsButton, RemoveBotButton } from "@/components/lobby/BotSeatControls";
import RulebookGate from "@/components/lobby/RulebookGate";
import { BotTakeoverSelfBanner, BotTakeoverVoteModal } from "@/components/lobby/BotTakeoverVoteModal";
import { DEFAULT_BOT_LEVEL, type BotLevel } from "@/games/shared/bot/botDifficulty";
import {
  activeVoteFor,
  INITIAL_BOT_TAKEOVER_STATE,
  isSeatTakenOver,
  reduceBotTakeover,
  voteThresholdMet,
  voteYesCount,
  type BotTakeoverEvent,
  type BotTakeoverState,
} from "@/games/shared/bot/botTakeover";
import { afterDisconnectGrace } from "@/games/shared/room/disconnectGrace";
import { selfResult } from "@/games/shared/selfResult";
import { withUniqueNames } from "@/games/shared/room/uniqueNames";
import { DESYNC_DIGEST_EVENT, desyncOnDigest, desyncSkipSyncAnswer, useDesyncGuard } from "@/games/shared/room/useDesyncGuard";
import { distinctSeatsFilled, reseatBots } from "@/games/shared/room/reseatBots";
import { v4 as uuid } from "uuid";
import type { ChatMessage, SendResult } from "@/lib/chat/types";
import { checkThrottle, recordSend, INITIAL_THROTTLE_STATE, type ThrottleState } from "@/lib/chat/throttle";
import { filterProfanity } from "@/lib/chat/profanity";
import { stripControlChars } from "@/lib/chat/sanitize";
import { loadRecentMessages, mergeHistoryIntoMessages, persistMessage } from "@/lib/chat/history";
import { formatBotTakeoverLog } from "@/lib/chat/systemLog";
import ChatDrawer from "@/components/chat/ChatDrawer";
import { cleanRoomCodeInput, generateRoomCode, isRoomCode } from "@/games/shared/room/roomCode";
import { acceptChatMessage } from "@/lib/chat/incoming";

/**
 * 그림자 조각가 온라인 방 (그림자 조각가 방 코드에서 갈라져 나옴 — 같은 서버 판정·락스텝·봇 대체·채팅 구조).
 *
 * 🔒 서버 판정(secure.ts, src/lib/secureMatch): 서버가 준비돼 있고 모든 사람이 좌석 토큰 해시를
 * 갖고 있으면, 방장이 `/api/match`에 대전을 열고 `match-start`로 id만 알린다. 각 기기는 자기
 * 좌석의 보기(`shadowView`)만 서버에서 받는다 — 정답 각도·다음 판·남의 각도가 기기에 오지 않는다.
 *
 * 락스텝(대체): 서버가 없거나(503) 옛 탭이 섞이면 시드를 나눠 각자 재현한다.
 *
 * 맞춰 가는 정도는 `shadow-progress`, 먼저 맞춘 사람의 등불 흔들기는 `lamp-shake` 방송으로만 오간다 —
 * 둘 다 화면 효과라 엔진(점수)에는 영향이 없다.
 * 이탈/무응답(연속 2번 손 안 댐) → 투표 기반 AI 봇 대체.
 */

const GAME_KEY = "shadow-sculptor";
const IDLE_STREAK_FOR_VOTE = 2;

type Occupant = {
  deviceId: string;
  seat: Seat;
  name: string;
  playerId?: string;
  tokenHash?: string;
  isHost?: boolean;
  targetPlayerCount?: number;
};

type Phase = "choose" | "enter-name" | "connecting" | "waiting" | "playing" | "post-game" | "room-full" | "supabase-missing" | "channel-error";

function getStoredSeat(code: string): number | null {
  let v: string | null = null;
  try {
    v = window.localStorage.getItem(`${GAME_KEY}-seat-${code}`);
  } catch {
    return null;
  }
  if (v === null) return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}

function storeSeat(code: string, seat: number) {
  try {
    window.localStorage.setItem(`${GAME_KEY}-seat-${code}`, String(seat));
  } catch {
    // 저장 실패 — 이 탭이 살아 있는 동안만 자리를 기억한다
  }
}

function randomSeed(): number {
  return Math.floor(Math.random() * 1_000_000_000);
}

function OptionRow<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string; hint?: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-col gap-1.5 text-sm text-white/70 light:text-slate-600">
      {label}
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            title={o.hint}
            onClick={() => onChange(o.value)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              value === o.value
                ? "border-amber-400/60 bg-amber-400/10 text-amber-100 light:text-amber-700"
                : "border-white/15 text-white/60 hover:border-white/30 light:border-slate-300 light:text-slate-500 light:hover:border-slate-400"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function ShadowSculptorGame({ onComplete }: PlayableGameProps) {
  const [roomFromUrl] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("room");
  });

  const [phase, setPhase] = useState<Phase>(roomFromUrl ? "enter-name" : "choose");
  const [intent, setIntent] = useState<"create" | "join">(roomFromUrl ? "join" : "create");
  const [identity, setIdentity] = useState<RoomIdentityValue>({ name: "" });
  const [codeInput, setCodeInput] = useState(roomFromUrl ?? "");
  const [targetPlayerCount, setTargetPlayerCount] = useState(4);
  const [options, setOptions] = useState<GameOptions>(DEFAULT_OPTIONS);
  const [formError, setFormError] = useState<string | null>(null);
  const [showRulebook, setShowRulebook] = useState(false);

  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [mySeat, setMySeat] = useState<Seat | null>(null);
  const [myName, setMyName] = useState("");
  const [myPlayerId, setMyPlayerId] = useState<string | undefined>(undefined);
  const [occupants, setOccupants] = useState<Occupant[]>([]);
  const [lockstepState, setGameState] = useState<GameState | null>(null);
  const [finalWinners, setFinalWinners] = useState<Seat[] | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [progress, setProgress] = useState<Record<Seat, LiveProgress>>({});
  const [shakes, setShakes] = useState<LampShake[]>([]);
  const [chatCooldownUntil, setChatCooldownUntil] = useState<number | null>(null);
  const chatThrottleRef = useRef<ThrottleState>(INITIAL_THROTTLE_STATE);

  const [botSeats, setBotSeats] = useState<Seat[]>([]);
  const botSeatsRef = useRef<Seat[]>([]);
  useEffect(() => {
    botSeatsRef.current = botSeats;
  }, [botSeats]);
  const [botLevels, setBotLevels] = useState<BotLevel[]>([]);
  const botLevelsRef = useRef<BotLevel[]>([]);
  useEffect(() => {
    botLevelsRef.current = botLevels;
  }, [botLevels]);
  const botSeatSet = useMemo(() => new Set(botSeats), [botSeats]);

  const [botTakeover, setBotTakeover] = useState<BotTakeoverState>(INITIAL_BOT_TAKEOVER_STATE);
  const botTakeoverRef = useRef<BotTakeoverState>(INITIAL_BOT_TAKEOVER_STATE);
  function applyBotTakeoverEvent(event: BotTakeoverEvent) {
    const next = reduceBotTakeover(botTakeoverRef.current, event);
    botTakeoverRef.current = next;
    setBotTakeover(next);
  }
  const [dismissedVoteKey, setDismissedVoteKey] = useState<string | null>(null);
  const phaseRef = useRef<Phase>(phase);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const [secureMatchId, setSecureMatchId] = useState<string | null>(null);
  const secureMatchIdRef = useRef<string | null>(null);
  const [seatTok, setSeatTok] = useState<{ token: string; hash: string } | null>(null);
  const secureRefreshRef = useRef<() => void>(() => {});
  function requestStateSync() {
    secureRefreshRef.current();
    const channel = channelRef.current;
    if (!channel) return;
    if (channel.state !== "joined") channel.subscribe();
    channel.send({ type: "broadcast", event: "state-request", payload: {} });
  }
  const startSentRef = useRef(false);
  const playerCountRef = useRef(targetPlayerCount);
  const optionsRef = useRef<GameOptions>(options);
  const isHost = intent === "create";
  // 락스텝일 때만: 방장이 상태 요약을 보내고, 어긋난 기기는 방장 상태를 다시 받는다.
  useDesyncGuard({ channelRef, state: lockstepState, isHost, active: phase === "playing" && !secureMatchId });

  const lockstepRef = useRef<GameState | null>(null);
  useEffect(() => {
    lockstepRef.current = lockstepState;
  }, [lockstepState]);
  const gameStateRef = useRef<GameState | null>(null);

  const occupantsRef = useRef<Occupant[]>([]);
  useEffect(() => {
    occupantsRef.current = occupants;
  }, [occupants]);

  const namesRef = useRef<Record<Seat, string>>({});

  function enterRoom() {
    setFormError(null);
    if (!getSupabase()) {
      setPhase("supabase-missing");
      return;
    }
    const name = identity.name.trim() || "플레이어";
    const code = intent === "create" ? generateRoomCode() : codeInput.trim();
    if (intent === "join" && !isRoomCode(code)) {
      setFormError("6자리 초대 코드를 정확히 입력하세요.");
      return;
    }
    playerCountRef.current = targetPlayerCount;
    optionsRef.current = options;
    getShadowSound().unlock();
    setMyName(name);
    setMyPlayerId(identity.name.trim() ? identity.playerId : undefined);
    setRoomCode(code);
    setPhase("connecting");
  }

  useEffect(() => {
    if (!roomCode) return;
    const supabase = getSupabase();
    if (!supabase) return;
    const deviceId = getDeviceId();
    const channel = supabase.channel(`${GAME_KEY}-room-${roomCode}`, {
      config: { broadcast: { self: true }, presence: { key: deviceId } },
    });
    channelRef.current = channel;
    startSentRef.current = false;

    const chatChannel = `room:${GAME_KEY}:${roomCode}`;
    void loadRecentMessages(chatChannel).then((history) => {
      setChatMessages((prev) => mergeHistoryIntoMessages(prev, history));
    });
    channel.on("broadcast", { event: "chat-message" }, ({ payload }) => {
      const message = acceptChatMessage(payload?.message);
      if (!message) return;
      setChatMessages((prev) => [...prev, message]);
    });

    channel.on("broadcast", { event: "game-start" }, ({ payload }) => {
      const seed = payload?.seed as number;
      const playerCount = payload?.playerCount as number;
      const roomOptions = { ...DEFAULT_OPTIONS, ...((payload?.options as Partial<GameOptions> | undefined) ?? {}) };
      const roster = (payload?.botSeats as Seat[] | undefined) ?? [];
      const levels = (payload?.botLevels as BotLevel[] | undefined) ?? [];
      playerCountRef.current = playerCount;
      optionsRef.current = roomOptions;
      setOptions(roomOptions);
      botSeatsRef.current = roster;
      setBotSeats(roster);
      botLevelsRef.current = levels;
      setBotLevels(levels);
      botTakeoverRef.current = INITIAL_BOT_TAKEOVER_STATE;
      setBotTakeover(INITIAL_BOT_TAKEOVER_STATE);
      secureMatchIdRef.current = null;
      setSecureMatchId(null);
      setGameState(startGame(playerCount, seed, roomOptions));
      setFinalWinners(null);
      setPhase("playing");
    });

    channel.on("broadcast", { event: "match-start" }, ({ payload }) => {
      const matchId = payload?.matchId as string | undefined;
      if (!matchId) return;
      const fresh = secureMatchIdRef.current !== matchId;
      const roster = (payload?.botSeats as Seat[] | undefined) ?? [];
      const levels = (payload?.botLevels as BotLevel[] | undefined) ?? [];
      botSeatsRef.current = roster;
      setBotSeats(roster);
      botLevelsRef.current = levels;
      setBotLevels(levels);
      const takeover = payload?.botTakeover as BotTakeoverState | undefined;
      if (takeover || fresh) {
        botTakeoverRef.current = takeover ?? INITIAL_BOT_TAKEOVER_STATE;
        setBotTakeover(botTakeoverRef.current);
      }
      if (!fresh) return;
      secureMatchIdRef.current = matchId;
      setSecureMatchId(matchId);
      storeMatchId(GAME_KEY, roomCode, `${Date.now()}|${matchId}`);
      setGameState(null);
      setFinalWinners(null);
      setPhase("playing");
    });

    channel.on("broadcast", { event: "match-version" }, () => {
      secureRefreshRef.current();
    });

    channel.on("broadcast", { event: "game-action" }, ({ payload }) => {
      if (secureMatchIdRef.current) return;
      const action = payload?.action as EngineAction;
      setGameState((prev) => (prev ? applyAction(prev, action) : prev));
    });

    channel.on("broadcast", { event: "shadow-progress" }, ({ payload }) => {
      const seat = payload?.seat as number | undefined;
      const p = payload?.progress as LiveProgress | undefined;
      if (typeof seat !== "number" || !p) return;
      setProgress((prev) => ({ ...prev, [seat]: p }));
    });

    channel.on("broadcast", { event: "lamp-shake" }, ({ payload }) => {
      const { stage, from, to } = (payload ?? {}) as Partial<LampShake>;
      const s = gameStateRef.current;
      if (!s || s.phase !== "solve" || stage !== s.stage || typeof from !== "number" || typeof to !== "number" || from === to) return;
      if (!s.options.shake || !s.subs[from]?.solved || s.subs[to] || to < 0 || to >= s.seatCount) return;
      // 한 판에 한 번씩만 — 같은 사람이 또 보낸 건 버린다
      setShakes((prev) => (prev.some((x) => x.stage === stage && x.from === from) ? prev : [...prev.filter((x) => x.stage === stage), { stage, from, to }]));
    });

    channel.on("broadcast", { event: "bot-roster" }, ({ payload }) => {
      const roster = (payload?.botSeats as Seat[] | undefined) ?? [];
      const levels = (payload?.botLevels as BotLevel[] | undefined) ?? [];
      botSeatsRef.current = roster;
      setBotSeats(roster);
      botLevelsRef.current = levels;
      setBotLevels(levels);
    });

    channel.on("broadcast", { event: "bot-takeover-event" }, ({ payload }) => {
      const event = payload?.event as BotTakeoverEvent | undefined;
      if (!event) return;
      if (event.type === "convert") {
        const vote = botTakeoverRef.current.votes[event.seatKey];
        if (vote) {
          setChatMessages((prev) => [
            ...prev,
            { id: uuid(), channel: chatChannel, deviceId: "system", senderName: "시스템", body: formatBotTakeoverLog(vote.originalName), type: "SYSTEM", createdAt: new Date().toISOString() },
          ]);
        }
      }
      applyBotTakeoverEvent(event);
      if (event.type !== "vote-cast") return;
      const vote = botTakeoverRef.current.votes[event.seatKey];
      if (!vote) return;
      const takenOverSeats = new Set(Object.keys(botTakeoverRef.current.takeovers).map(Number));
      const eligible = occupantsRef.current.filter(
        (o) => o.seat !== Number(event.seatKey) && !botSeatsRef.current.includes(o.seat) && !takenOverSeats.has(o.seat),
      ).length;
      if (voteThresholdMet(voteYesCount(botTakeoverRef.current, event.seatKey), eligible)) {
        channel.send({
          type: "broadcast",
          event: "bot-takeover-event",
          payload: { event: { type: "convert", seatKey: event.seatKey, at: Date.now() } },
        });
      }
    });

    channel.on("broadcast", { event: DESYNC_DIGEST_EVENT }, ({ payload }) => desyncOnDigest(channelRef, payload));
    channel.on("broadcast", { event: "state-request" }, ({ payload }) => {
      if (secureMatchIdRef.current) {
        // 서버 판정 중엔 상태 대신 대전 id만 알려 준다 — 각자 자기 몫을 서버에서 받는다.
        channel.send({
          type: "broadcast",
          event: "match-start",
          payload: { matchId: secureMatchIdRef.current, botSeats: botSeatsRef.current, botLevels: botLevelsRef.current, botTakeover: botTakeoverRef.current },
        });
        return;
      }
      if (desyncSkipSyncAnswer(channelRef, payload)) return;
      if (lockstepRef.current) {
        channel.send({
          type: "broadcast",
          event: "state-sync",
          payload: {
            state: lockstepRef.current,
            botSeats: botSeatsRef.current,
            botLevels: botLevelsRef.current,
            botTakeover: botTakeoverRef.current,
          },
        });
      } else if (isHost) {
        channel.send({ type: "broadcast", event: "bot-roster", payload: { botSeats: botSeatsRef.current, botLevels: botLevelsRef.current } });
      }
    });

    channel.on("broadcast", { event: "state-sync" }, ({ payload }) => {
      const state = payload?.state as GameState | undefined;
      if (!state || secureMatchIdRef.current) return;
      // 이미 더 진행된 상태를 들고 있으면(재접속 응답이 늦게 온 경우) 덮어쓰지 않는다.
      const mine = lockstepRef.current;
      if (mine && mine.seed === state.seed && mine.stage > state.stage) return;
      const roster = (payload?.botSeats as Seat[] | undefined) ?? [];
      const levels = (payload?.botLevels as BotLevel[] | undefined) ?? [];
      const takeover = (payload?.botTakeover as BotTakeoverState | undefined) ?? INITIAL_BOT_TAKEOVER_STATE;
      botSeatsRef.current = roster;
      setBotSeats(roster);
      botLevelsRef.current = levels;
      setBotLevels(levels);
      botTakeoverRef.current = takeover;
      setBotTakeover(takeover);
      optionsRef.current = state.options;
      setOptions(state.options);
      setGameState(state);
      setFinalWinners(null);
      setPhase("playing");
    });

    let resolveFirstSync = () => {};
    const firstSync = new Promise<void>((resolve) => {
      resolveFirstSync = resolve;
    });
    let sawFirstSync = false;

    channel.on("presence", { event: "sync" }, () => {
      const raw = channel.presenceState() as RealtimePresenceState<Occupant>;
      setOccupants(withUniqueNames(Object.values(raw).flat()));
      if (!sawFirstSync) {
        sawFirstSync = true;
        resolveFirstSync();
      }
    });

    channel.on("presence", { event: "leave" }, ({ leftPresences: leftNow }) => afterDisconnectGrace(channel, leftNow, (leftPresences) => {
      if (phaseRef.current !== "playing") return;
      for (const p of leftPresences as unknown as Occupant[]) {
        if (botSeatsRef.current.includes(p.seat)) continue;
        if (activeVoteFor(botTakeoverRef.current, String(p.seat)) || isSeatTakenOver(botTakeoverRef.current, String(p.seat))) continue;
        channel.send({
          type: "broadcast",
          event: "bot-takeover-event",
          payload: {
            event: {
              type: "vote-start",
              seatKey: String(p.seat),
              reason: "disconnected",
              startedAt: Date.now(),
              originalUserId: p.playerId ?? `${roomCode}:${p.seat}`,
              originalName: p.name,
            },
          },
        });
      }
    }));

    channel.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        await Promise.race([firstSync, new Promise((resolve) => setTimeout(resolve, 800))]);
        let seat = getStoredSeat(roomCode);
        if (seat === null) {
          const raw = channel.presenceState() as RealtimePresenceState<Occupant>;
          const existing = Object.values(raw).flat();
          const taken = new Set([...existing.map((o) => o.seat), ...botSeatsRef.current]);
          seat = 0;
          while (taken.has(seat)) seat++;
          const hostRecord = existing.find((o) => o.isHost);
          if (hostRecord && seat >= hostRecord.targetPlayerCount!) {
            setPhase("room-full");
            return;
          }
          storeSeat(roomCode, seat);
        }
        setMySeat(seat);
        const tok = await seatToken(GAME_KEY, roomCode);
        setSeatTok(tok);
        // 새로고침 직후 남은 사람이 봇뿐이면 아무도 대전 id를 다시 알려 주지 않는다 — 이 기기 기록으로 이어 받는다.
        const stored = storedMatchId(GAME_KEY, roomCode)?.split("|");
        if (stored?.length === 2 && Date.now() - Number(stored[0]) < 3 * 3600_000 && !secureMatchIdRef.current) {
          secureMatchIdRef.current = stored[1];
          setSecureMatchId(stored[1]);
          setPhase("playing");
        }
        await channel.track({
          deviceId,
          seat,
          name: myName,
          playerId: myPlayerId,
          ...(tok ? { tokenHash: tok.hash } : {}),
          ...(isHost ? { isHost: true, targetPlayerCount: playerCountRef.current } : {}),
        } satisfies Occupant);
        requestStateSync();
        setPhase((p) => (p === "connecting" ? "waiting" : p));
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        setPhase("channel-error");
      }
    });

    return () => {
      supabase.removeChannel(channel);
      if (channelRef.current === channel) channelRef.current = null;
    };
  }, [roomCode, myName, myPlayerId, isHost]);

  const deviceId = typeof window !== "undefined" ? getDeviceId() : "";
  const host = occupants.find((o) => o.isHost);
  const knownTargetPlayerCount = host?.targetPlayerCount ?? targetPlayerCount;
  const reclaimAttemptsRef = useRef(0);

  useEffect(() => {
    if (mySeat === null || !roomCode || phase === "playing" || phase === "post-game" || phase === "room-full") return;
    const conflicting = occupants.filter((o) => o.seat === mySeat && o.deviceId !== deviceId);
    if (conflicting.length === 0) {
      reclaimAttemptsRef.current = 0;
      return;
    }
    const iShouldMove = conflicting.some((o) => o.deviceId < deviceId);
    if (!iShouldMove) return;
    if (reclaimAttemptsRef.current >= 3) {
      setPhase("room-full");
      return;
    }
    reclaimAttemptsRef.current += 1;
    const taken = new Set([...occupants.filter((o) => o.deviceId !== deviceId).map((o) => o.seat), ...botSeatsRef.current]);
    let next = 0;
    while (taken.has(next)) next++;
    storeSeat(roomCode, next);
    setMySeat(next);
    channelRef.current?.track({
      deviceId,
      seat: next,
      name: myName,
      playerId: myPlayerId,
      ...(seatTok ? { tokenHash: seatTok.hash } : {}),
      ...(isHost ? { isHost: true, targetPlayerCount: playerCountRef.current } : {}),
    } satisfies Occupant);
  }, [occupants, mySeat, phase, deviceId, roomCode, myName, myPlayerId, isHost, seatTok]);

  const sendGameStart = useCallback(() => {
    startSentRef.current = true;
    // "지금 시작"으로 정원보다 적게 시작하면 실제 앉은 인원만큼만 좌석을 만든다. 중간에 비는
    // 좌석(누가 나갔다 등)은 기본 레벨 봇으로 채워 매 라운드 시간 초과로 멈추지 않게 한다.
    const humanSeats = occupantsRef.current.map((o) => o.seat);
    const taken = new Set([...humanSeats, ...botSeatsRef.current]);
    const count = Math.max(MIN_PLAYERS, Math.min(playerCountRef.current, Math.max(taken.size, ...humanSeats.map((s) => s + 1))));
    const gaps = Array.from({ length: count }, (_, s) => s).filter((s) => !taken.has(s));
    if (gaps.length > 0) {
      botSeatsRef.current = [...botSeatsRef.current, ...gaps];
      botLevelsRef.current = [...botLevelsRef.current, ...gaps.map(() => DEFAULT_BOT_LEVEL)];
    }
    const legacyStart = () =>
      channelRef.current?.send({
        type: "broadcast",
        event: "game-start",
        payload: {
          seed: randomSeed(),
          playerCount: count,
          options: optionsRef.current,
          botSeats: botSeatsRef.current,
          botLevels: botLevelsRef.current,
        },
      });
    // 사람 좌석이 모두 토큰 해시를 갖고 있을 때만 서버 판정 — 옛 버전 탭이 섞이면 락스텝.
    const humans = occupantsRef.current.filter((o) => o.seat < count && !botSeatsRef.current.includes(o.seat));
    if (humans.length === 0 || humans.some((o) => !o.tokenHash)) {
      legacyStart();
      return;
    }
    const bots: Record<number, number> = {};
    botSeatsRef.current.forEach((seat, i) => {
      if (seat < count) bots[seat] = botLevelsRef.current[i] ?? DEFAULT_BOT_LEVEL;
    });
    void startSecureMatch({
      game: GAME_KEY,
      playerCount: count,
      options: optionsRef.current,
      seatHashes: Object.fromEntries(humans.map((o) => [o.seat, o.tokenHash!])),
      bots,
    }).then((matchId) => {
      if (!matchId) {
        legacyStart();
        return;
      }
      channelRef.current?.send({
        type: "broadcast",
        event: "match-start",
        payload: { matchId, botSeats: botSeatsRef.current, botLevels: botLevelsRef.current },
      });
    });
  }, []);

  useEffect(() => {
    if (phase !== "waiting" || !isHost || startSentRef.current) return;
    // 두 사람이 동시에 들어오면 잠깐 같은 자리를 잡을 수 있다 — 자리가 모두 다를 때만 시작
    if (distinctSeatsFilled(occupants.map((o) => o.seat), botSeats, knownTargetPlayerCount)) sendGameStart();
  }, [occupants, botSeats, phase, knownTargetPlayerCount, isHost, sendGameStart]);

  const addBotAtSeat = useCallback(
    (seat: Seat, level: BotLevel) => {
      if (!isHost) return;
      if (botSeatsRef.current.includes(seat) || occupants.some((o) => o.seat === seat)) return;
      const nextSeats = [...botSeatsRef.current, seat];
      const nextLevels = [...botLevelsRef.current, level];
      botSeatsRef.current = nextSeats;
      setBotSeats(nextSeats);
      botLevelsRef.current = nextLevels;
      setBotLevels(nextLevels);
      channelRef.current?.send({ type: "broadcast", event: "bot-roster", payload: { botSeats: nextSeats, botLevels: nextLevels } });
    },
    [isHost, occupants],
  );

  const fillEmptySeatsWithBots = useCallback(
    (level: BotLevel) => {
      if (!isHost) return;
      const taken = new Set<Seat>([...occupants.map((o) => o.seat), ...botSeatsRef.current]);
      const emptySeats = Array.from({ length: knownTargetPlayerCount }, (_, seat) => seat as Seat).filter((seat) => !taken.has(seat));
      if (emptySeats.length === 0) return;
      const nextSeats = [...botSeatsRef.current, ...emptySeats];
      const nextLevels = [...botLevelsRef.current, ...emptySeats.map(() => level)];
      botSeatsRef.current = nextSeats;
      setBotSeats(nextSeats);
      botLevelsRef.current = nextLevels;
      setBotLevels(nextLevels);
      channelRef.current?.send({ type: "broadcast", event: "bot-roster", payload: { botSeats: nextSeats, botLevels: nextLevels } });
    },
    [isHost, occupants, knownTargetPlayerCount],
  );

  const removeBotAtSeat = useCallback(
    (seat: Seat) => {
      if (!isHost) return;
      const idx = botSeatsRef.current.indexOf(seat);
      if (idx === -1) return;
      const nextSeats = botSeatsRef.current.filter((_, i) => i !== idx);
      const nextLevels = botLevelsRef.current.filter((_, i) => i !== idx);
      botSeatsRef.current = nextSeats;
      setBotSeats(nextSeats);
      botLevelsRef.current = nextLevels;
      setBotLevels(nextLevels);
      channelRef.current?.send({ type: "broadcast", event: "bot-roster", payload: { botSeats: nextSeats, botLevels: nextLevels } });
    },
    [isHost],
  );

  if (isHost && botSeats.length > 0) {
    const reseat = reseatBots(botSeats, occupants.map((o) => o.seat), knownTargetPlayerCount, phase === "waiting");
    if (reseat.changed) {
      setBotSeats(reseat.seats);
      setBotLevels(reseat.from.map((i) => botLevels[i]));
    }
  }

  // 서버 판정: 마감·봇 차례를 서버에 먼저 알리는 순서 — 보통 첫 번째 사람만 보낸다.
  const humanRank = useMemo(() => {
    const seats = occupants
      .map((o) => o.seat)
      .filter((s) => !(String(s) in botTakeover.takeovers))
      .sort((a, b) => a - b);
    return Math.max(0, mySeat === null ? 0 : seats.indexOf(mySeat));
  }, [occupants, botTakeover, mySeat]);
  const secure = useSecureMatch<GameState>({
    matchId: secureMatchId,
    seat: mySeat,
    token: seatTok?.token ?? null,
    tickerRank: humanRank,
    announce: (version) => channelRef.current?.send({ type: "broadcast", event: "match-version", payload: { version } }),
  });
  useEffect(() => {
    secureRefreshRef.current = secure.refresh;
  }, [secure.refresh]);
  // 서버 판정이면 서버가 준 내 몫의 상태(이미 보기), 아니면 락스텝 전체 상태.
  const gameState = secureMatchId ? secure.view : lockstepState;
  useEffect(() => {
    gameStateRef.current = gameState;
    // 끝난 판은 새로고침해도 다시 열지 않는다(결과가 두 번 기록되지 않게).
    if (secureMatchId && gameState?.phase === "ended" && roomCode) storeMatchId(GAME_KEY, roomCode, "");
  }, [gameState, secureMatchId, roomCode]);
  // 화면에 그리는 건 언제나 내 좌석의 보기
  const myView = useMemo(() => {
    if (!gameState || mySeat === null) return null;
    return gameState.viewer === mySeat ? gameState : shadowView(gameState, mySeat);
  }, [gameState, mySeat]);

  const secureAct = secure.act;
  const handleAction = useCallback(
    (action: EngineAction) => {
      if (secureMatchIdRef.current) secureAct(action);
      else channelRef.current?.send({ type: "broadcast", event: "game-action", payload: { action } });
    },
    [secureAct],
  );

  const sendChatMessage = useCallback(
    (rawBody: string): SendResult => {
      const now = Date.now();
      const check = checkThrottle(chatThrottleRef.current, now);
      if (!check.ok) {
        setChatCooldownUntil(check.lockedUntil ?? null);
        return { ok: false, lockedUntil: check.lockedUntil };
      }
      const trimmed = stripControlChars(rawBody);
      if (!trimmed) return { ok: false };
      const { clean } = filterProfanity(trimmed);
      chatThrottleRef.current = recordSend(chatThrottleRef.current, now);
      setChatCooldownUntil(chatThrottleRef.current.lockedUntil);
      const deviceId = getDeviceId();
      const message: ChatMessage = {
        id: uuid(),
        channel: `room:${GAME_KEY}:${roomCode}`,
        deviceId,
        senderName: occupantsRef.current.find((o) => o.deviceId === deviceId)?.name || myName || "게스트",
        body: clean,
        type: "USER",
        createdAt: new Date(now).toISOString(),
      };
      channelRef.current?.send({ type: "broadcast", event: "chat-message", payload: { message } });
      void persistMessage(message);
      return { ok: true };
    },
    [roomCode, myName],
  );

  function castTakeoverVote(seatKey: string) {
    channelRef.current?.send({ type: "broadcast", event: "bot-takeover-event", payload: { event: { type: "vote-cast", seatKey, voterDeviceId: deviceId } } });
  }
  function proveStillHereOrReclaim(seatKey: string) {
    const type = isSeatTakenOver(botTakeover, seatKey) ? "reclaim" : "vote-cancel";
    channelRef.current?.send({ type: "broadcast", event: "bot-takeover-event", payload: { event: { type, seatKey } } });
  }
  function eligibleVoterCountFor(seatKey: string): number {
    const takenOverSeats = new Set(Object.keys(botTakeover.takeovers).map(Number));
    return occupants.filter((o) => o.seat !== Number(seatKey) && !botSeats.includes(o.seat) && !takenOverSeats.has(o.seat)).length;
  }

  const takeoverSeatKey = Object.keys(botTakeover.takeovers).sort().join(",");
  const takeoverSeats = useMemo(() => (takeoverSeatKey ? (takeoverSeatKey.split(",").map(Number) as Seat[]) : []), [takeoverSeatKey]);
  const allBotSeatSet = useMemo(() => new Set([...botSeatSet, ...takeoverSeats]), [botSeatSet, takeoverSeats]);

  // 서버 판정 중 봇 대체/되찾기 — 봇은 서버가 돌리므로 바뀐 명단을 알린다(같은 명단이면 서버가 무시).
  const secureSetBots = secure.setBots;
  useEffect(() => {
    if (!secureMatchId) return;
    const bots: Record<number, number> = {};
    botSeatsRef.current.forEach((seat, i) => {
      bots[seat] = botLevelsRef.current[i] ?? DEFAULT_BOT_LEVEL;
    });
    for (const seat of takeoverSeats) bots[seat] = DEFAULT_BOT_LEVEL;
    secureSetBots(bots);
  }, [secureMatchId, takeoverSeats, secureSetBots]);

  // 락스텝 봇: 방장 기기가 전체 상태로 돌리되, 봇은 자기 좌석 보기만 보고 판단한다(bot.ts).
  const currentActor = useCallback((state: GameState): Seat | null => [...allBotSeatSet].sort((a, b) => a - b).find((s) => s < state.seatCount && botHasWork(state, s)) ?? null, [allBotSeatSet]);
  const chooseAction = useCallback((state: GameState, actor: Seat): EngineAction | null => {
    const idx = botSeatsRef.current.indexOf(actor);
    const level = idx >= 0 ? (botLevelsRef.current[idx] ?? DEFAULT_BOT_LEVEL) : DEFAULT_BOT_LEVEL;
    return chooseBotAction(state, actor, level);
  }, []);

  const botDriver = useBotDriver({ isHost, occupants, mySeat, playing: phase === "playing", channelRef });
  useBotAutoplay<GameState, EngineAction, Seat>({
    active: botDriver && phase === "playing" && !secureMatchId,
    state: lockstepState,
    currentActor,
    botSeats: allBotSeatSet,
    chooseAction,
    dispatch: handleAction,
    minDelayMs: 900,
    maxDelayMs: 2400,
  });

  // 라운드 타이머 — 락스텝: 이 기기가 stage 변화를 본 시각 기준, 방장만 TIMEOUT. 서버 판정: 서버 마감.
  // 같은 인터벌에서 무응답(연속 시간 초과) 봇 대체 투표도 시작한다.
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [stageSeen, setStageSeen] = useState<{ stage: number; at: number } | null>(null);
  const stageSeenRef = useRef<{ stage: number; at: number } | null>(null);
  const timeoutSentRef = useRef<number | null>(null);
  useEffect(() => {
    if (phase !== "playing") return;
    const interval = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      const state = gameStateRef.current;
      if (!state) return;
      const seen = stageSeenRef.current;
      if (!seen || seen.stage !== state.stage) {
        const next = { stage: state.stage, at: now };
        stageSeenRef.current = next;
        setStageSeen(next);
        return;
      }
      const duration = roundDurationMs(state);
      if (isHost && !secureMatchIdRef.current && duration > 0 && now - seen.at >= duration && timeoutSentRef.current !== state.stage) {
        timeoutSentRef.current = state.stage;
        channelRef.current?.send({ type: "broadcast", event: "game-action", payload: { action: { type: "TIMEOUT", stage: state.stage } } });
      }
      for (let seat = 0; seat < state.seatCount; seat++) {
        if (state.idleStreak[seat] < IDLE_STREAK_FOR_VOTE) continue;
        if (botSeatsRef.current.includes(seat)) continue;
        const seatKey = String(seat);
        if (activeVoteFor(botTakeoverRef.current, seatKey) || isSeatTakenOver(botTakeoverRef.current, seatKey)) continue;
        const occ = occupantsRef.current.find((o) => o.seat === seat);
        channelRef.current?.send({
          type: "broadcast",
          event: "bot-takeover-event",
          payload: {
            event: {
              type: "vote-start",
              seatKey,
              reason: "idle",
              startedAt: now,
              originalUserId: occ?.playerId ?? `${roomCode}:${seat}`,
              originalName: occ?.name ?? namesRef.current[seat] ?? "조각가",
            },
          },
        });
      }
    }, 250);
    return () => window.clearInterval(interval);
  }, [phase, isHost, roomCode]);

  const deadlineMs = secureMatchId
    ? secure.deadlineMs
    : gameState && stageSeen && stageSeen.stage === gameState.stage && roundDurationMs(gameState) > 0
      ? stageSeen.at + roundDurationMs(gameState)
      : null;
  // 이 판이 열린 시각 — 풀이 시간을 잰다(서버 판정이면 서버 마감에서 거꾸로).
  const roundStartMs = gameState && deadlineMs ? deadlineMs - roundDurationMs(gameState) : stageSeen && gameState && stageSeen.stage === gameState.stage ? stageSeen.at : null;

  const sendProgress = useCallback(
    (p: LiveProgress) => {
      if (mySeat === null) return;
      channelRef.current?.send({ type: "broadcast", event: "shadow-progress", payload: { seat: mySeat, progress: p } });
    },
    [mySeat],
  );

  const sendShake = useCallback(
    (stage: number, to: Seat) => {
      if (mySeat === null) return;
      channelRef.current?.send({ type: "broadcast", event: "lamp-shake", payload: { stage, from: mySeat, to } satisfies LampShake });
    },
    [mySeat],
  );

  const ids: Record<Seat, string> = useMemo(() => {
    const map: Record<Seat, string> = {};
    const count = gameState?.seatCount ?? knownTargetPlayerCount;
    for (let seat = 0; seat < count; seat++) {
      const occ = occupants.find((o) => o.seat === seat);
      map[seat] = botTakeover.takeovers[seat]?.originalUserId ?? occ?.playerId ?? `${roomCode}:${seat}`;
    }
    return map;
  }, [roomCode, gameState, knownTargetPlayerCount, occupants, botTakeover]);

  const names: Record<Seat, string> = useMemo(() => {
    const map: Record<Seat, string> = {};
    const count = gameState?.seatCount ?? knownTargetPlayerCount;
    for (let seat = 0; seat < count; seat++) {
      const occ = occupants.find((o) => o.seat === seat);
      const botIdx = botSeats.indexOf(seat);
      const takeover = botTakeover.takeovers[seat];
      if (takeover) {
        map[seat] = `🤖 AI ${takeover.originalName}`;
      } else {
        map[seat] = seat === mySeat ? myName : (occ?.name ?? (botIdx >= 0 ? botDisplayName(botIdx, botLevels[botIdx]) : `${seat + 1}번`));
      }
    }
    return map;
  }, [occupants, mySeat, myName, gameState, knownTargetPlayerCount, botSeats, botLevels, botTakeover]);
  useEffect(() => {
    namesRef.current = names;
  }, [names]);

  function handleGameEnd() {
    if (!myView || myView.phase !== "ended") return;
    const rankings = computeRankings(myView);
    onComplete({
      rankings: rankings.map((r) => ({ playerId: ids[r.seat], rank: r.rank })),
      self: selfResult(mySeat, rankings, { takeovers: botTakeover.takeovers, botSeats, botLevels }, (seat): Record<string, number> => shadowSculptorStats(myView, seat)),
      finishedAt: new Date().toISOString(),
    });
    setFinalWinners(winnerSeats(myView));
    if (roomCode) storeMatchId(GAME_KEY, roomCode, "");
    setPhase("post-game");
  }

  function handleLeave() {
    if (channelRef.current) {
      const supabase = getSupabase();
      supabase?.removeChannel(channelRef.current);
      channelRef.current = null;
    }
    window.history.replaceState(null, "", window.location.pathname);
    setRoomCode(null);
    setMySeat(null);
    setOccupants([]);
    setGameState(null);
    secureMatchIdRef.current = null;
    setSecureMatchId(null);
    setSeatTok(null);
    setFinalWinners(null);
    setIdentity({ name: "" });
    setMyPlayerId(undefined);
    setCodeInput("");
    botSeatsRef.current = [];
    setBotSeats([]);
    botLevelsRef.current = [];
    setBotLevels([]);
    botTakeoverRef.current = INITIAL_BOT_TAKEOVER_STATE;
    setBotTakeover(INITIAL_BOT_TAKEOVER_STATE);
    setDismissedVoteKey(null);
    setChatMessages([]);
    setProgress({});
    setShakes([]);
    setChatCooldownUntil(null);
    chatThrottleRef.current = INITIAL_THROTTLE_STATE;
    setPhase("choose");
  }

  const shareUrl = typeof window !== "undefined" && roomCode ? `${window.location.origin}${window.location.pathname}?room=${roomCode}` : "";

  const { exitConfirmOpen, cancelExit, confirmExit } = useGameLeaveGuard(roomCode !== null, handleLeave);
  useBackgroundResync(roomCode !== null, requestStateSync);
  useActiveRoomListing({
    gameId: GAME_KEY,
    roomCode,
    isHost,
    isWaiting: phase === "waiting",
    isPlaying: phase === "playing",
    hostName: myName,
    playerCount: occupants.length,
    botCount: botSeats.length,
    occupants,
    maxPlayers: knownTargetPlayerCount,
  });

  function withGuard(node: ReactNode) {
    return (
      <>
        {node}
        <GameLeaveGuardModal open={exitConfirmOpen} onCancel={cancelExit} onConfirm={confirmExit} />
        {showRulebook && <ShadowSculptorRulebookModal onClose={() => setShowRulebook(false)} />}
      </>
    );
  }

  if (phase === "supabase-missing") {
    return withGuard(
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-8 text-center light:shadow-sm">
        <span className="text-3xl">⚠️</span>
        <h2 className="break-keep text-lg font-bold text-white light:text-slate-900">온라인 방을 사용할 수 없어요</h2>
        <p className="max-w-sm break-keep text-sm text-amber-100/80 light:text-amber-800">그림자 조각가는 온라인 방 기반이라 Supabase 설정이 필요합니다.</p>
      </div>,
    );
  }

  if (phase === "room-full") {
    return withGuard(
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-rose-400/30 bg-rose-400/10 p-8 text-center light:shadow-sm">
        <span className="text-3xl">🚫</span>
        <h2 className="break-keep text-lg font-bold text-white light:text-slate-900">이미 다른 사람이 참여 중인 방이에요</h2>
        <button onClick={handleLeave} className="mt-2 rounded-full bg-orange-700 px-5 py-2 text-sm font-semibold text-white hover:bg-orange-600">
          처음으로
        </button>
      </div>,
    );
  }

  if (phase === "channel-error") {
    return withGuard(
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-rose-400/30 bg-rose-400/10 p-8 text-center light:shadow-sm">
        <span className="text-3xl">📡</span>
        <h2 className="break-keep text-lg font-bold text-white light:text-slate-900">연결에 실패했습니다</h2>
        <button onClick={handleLeave} className="mt-2 rounded-full bg-orange-700 px-5 py-2 text-sm font-semibold text-white hover:bg-orange-600">
          다시 시도
        </button>
      </div>,
    );
  }

  if (phase === "choose") {
    return withGuard(
      <RulebookGate
        gameId={GAME_KEY}
        icon="🏮"
        title="그림자 조각가"
        description={
          <p className="break-keep text-sm text-white/50 light:text-slate-500">
            등불 앞에 떠 있는 알 수 없는 조각. 빙글빙글 돌리다 보면 <b>딱 한 각도</b>에서 한지에 비친 그림자가 토끼가 되고, 주전자가 되고, 성이 돼요! 모두 똑같은 조각을 동시에 돌려서 빨리 찾은 순서대로 점수. 뒤로 갈수록 등불이 두 개, 조각이 두 개로 늘어나요. 먼저 찾으면 🏮 남의 등불을 흔들 수도 있어요 · 혼자 연습~8인 · 빈자리는 AI 봇 Lv.1~10.
          </p>
        }
        actions={
          <div className="mt-2 flex w-full max-w-xs flex-col gap-2">
            <button
              onClick={() => {
                setIntent("create");
                setPhase("enter-name");
              }}
              className="w-full rounded-xl bg-orange-700 py-3 text-sm font-semibold text-white transition hover:bg-orange-600"
            >
              🏮 방 만들기
            </button>
            <button
              onClick={() => {
                setIntent("join");
                trackGameEvent(GAME_KEY, "invite_click");
                setPhase("enter-name");
              }}
              className="w-full rounded-xl border border-white/15 py-3 text-sm font-semibold text-white/80 transition hover:border-white/30 light:border-slate-300 light:text-slate-700"
            >
              🔑 초대 코드로 참여
            </button>
            <button type="button" onClick={() => setShowRulebook(true)} className="w-full rounded-xl border border-white/10 py-2.5 text-xs text-white/50 transition hover:border-white/25 light:border-slate-200 light:text-slate-500">
              📖 룰북 보기
            </button>
          </div>
        }
      />,
    );
  }

  if (phase === "enter-name") {
    const setOpt = <K extends keyof GameOptions>(key: K, value: GameOptions[K]) => setOptions((o) => ({ ...o, [key]: value }));
    return withGuard(
      <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-6 light:border-slate-200 light:bg-white light:shadow-sm">
        <h2 className="break-keep text-base font-bold text-white light:text-slate-900">{intent === "create" ? "방 만들기" : "초대 코드로 참여"}</h2>
        <div className="flex flex-col gap-1.5 text-sm text-white/70 light:text-slate-600">
          내 닉네임
          <RoomNicknameField value={identity} onChange={setIdentity} onEnter={enterRoom} accent="amber" />
        </div>
        {intent === "join" && (
          <label className="flex flex-col gap-1.5 text-sm text-white/70 light:text-slate-600">
            초대 코드 (6자리)
            <input
              value={codeInput}
              onChange={(e) => setCodeInput(cleanRoomCodeInput(e.target.value))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  enterRoom();
                }
              }}
              placeholder="000000"
              inputMode="numeric"
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-center text-lg font-semibold tracking-[0.3em] text-white placeholder:text-white/20 focus:border-amber-400 focus:outline-none light:border-slate-300 light:bg-white light:text-slate-900 light:placeholder:text-slate-400"
            />
          </label>
        )}
        {intent === "create" && (
          <>
            <label className="flex flex-col gap-1.5 text-sm text-white/70 light:text-slate-600">
              인원 수 ({MIN_PLAYERS}~{MAX_PLAYERS}명)
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setTargetPlayerCount((n) => Math.max(MIN_PLAYERS, n - 1))}
                  className="h-8 w-8 rounded-full border border-white/15 text-white/80 hover:border-white/30 light:border-slate-300 light:text-slate-700"
                >
                  −
                </button>
                <span className="w-8 text-center text-lg font-semibold text-white light:text-slate-900">{targetPlayerCount}</span>
                <button
                  type="button"
                  onClick={() => setTargetPlayerCount((n) => Math.min(MAX_PLAYERS, n + 1))}
                  className="h-8 w-8 rounded-full border border-white/15 text-white/80 hover:border-white/30 light:border-slate-300 light:text-slate-700"
                >
                  +
                </button>
                <span className="flex gap-1 text-[11px]">
                  {SEAT_COLORS.slice(0, targetPlayerCount).map((c, i) => (
                    <b key={c} className="inline-flex h-5 w-5 items-center justify-center rounded-full text-slate-900" style={{ background: c }}>
                      {i + 1}
                    </b>
                  ))}
                </span>
              </div>
            </label>
            <OptionRow
              label="게임 길이"
              value={options.rounds}
              options={[
                { value: 5, label: "🏮 기본 5판", hint: "조각 하나 → 등불 두 개 → 조각 두 개 → 장인의 시험" },
                { value: 3, label: "⚡ 짧게 3판", hint: "첫 조각 · 두 개의 등불 · 쪼개진 조각" },
              ]}
              onChange={(v) => setOpt("rounds", v)}
            />
            <OptionRow
              label="한 판 제한 시간"
              value={options.seconds}
              options={SOLVE_SECONDS.map((sec) => ({ value: sec, label: `${sec}초`, hint: sec === 60 ? "빠르게" : sec === 120 ? "여유 있게" : "기본" }))}
              onChange={(v) => setOpt("seconds", v)}
            />
            <OptionRow
              label="밑그림"
              value={options.guide ? "on" : "off"}
              options={[
                { value: "on", label: "🖼️ 한지에 그려 주기", hint: "맞출 모양의 윤곽선이 한지에 보여요" },
                { value: "off", label: "🎴 작은 카드로만", hint: "윤곽선 없이 카드만 보고 맞춰요 — 어려움" },
              ]}
              onChange={(v) => setOpt("guide", v === "on")}
            />
            <OptionRow
              label="등불 흔들기"
              value={options.shake ? "on" : "off"}
              options={[
                { value: "on", label: "🏮 켜기", hint: "먼저 찾은 사람이 아직 못 찾은 한 명의 등불을 흔들 수 있어요" },
                { value: "off", label: "🕯️ 끄기", hint: "방해 없이 조용히" },
              ]}
              onChange={(v) => setOpt("shake", v === "on")}
            />
            <p className="-mt-1 break-keep text-xs text-white/45 light:text-slate-500">⏱ 약 {options.rounds === 5 ? "5~8" : "3~5"}분 · 1명이면 혼자 연습 · 모두 같은 조각을 동시에 돌려요</p>
          </>
        )}
        {formError && <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-300 light:bg-rose-50 light:text-rose-700">{formError}</p>}
        <div className="flex gap-2">
          <button onClick={() => setPhase("choose")} className="flex-1 rounded-xl border border-white/15 py-2.5 text-sm text-white/70 hover:border-white/30 light:border-slate-300 light:text-slate-600">
            뒤로
          </button>
          <button onClick={enterRoom} className="flex-1 rounded-xl bg-orange-700 py-2.5 text-sm font-semibold text-white hover:bg-orange-600">
            {intent === "create" ? "방 만들기" : "참여하기"}
          </button>
        </div>
      </div>,
    );
  }

  if (phase === "connecting" || phase === "waiting") {
    const filled = occupants.length + botSeats.length;
    return withGuard(
      <>
      <div className="flex flex-col items-center gap-5 rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-center light:border-slate-200 light:bg-white light:shadow-sm">
        {phase === "connecting" ? (
          <p className="text-sm text-white/50 light:text-slate-500">연결하는 중...</p>
        ) : (
          <>
            <p className="text-sm text-white/50 light:text-slate-500">초대 코드</p>
            <p className="text-4xl font-bold tracking-[0.3em] text-white light:text-slate-900">{roomCode}</p>
            <button onClick={() => void shareInvite(shareUrl)} className="rounded-full border border-white/15 px-4 py-2 text-xs text-white/70 hover:border-white/30 light:border-slate-300 light:text-slate-600">
              🔗 초대 링크 복사
            </button>
            {isHost && (
              <p className="break-keep text-xs text-white/55 light:text-slate-400">
                🏮 {options.rounds}판 · ⏱ 한 판 {options.seconds}초 · {options.guide ? "🖼️ 밑그림" : "🎴 카드만"}{options.shake ? " · 등불 흔들기" : ""}
              </p>
            )}
            <p className="text-xs text-white/50 light:text-slate-500">
              {filled} / {knownTargetPlayerCount}명 참여 중
            </p>
            {isHost && filled < knownTargetPlayerCount && <FillEmptySeatsButton emptyCount={knownTargetPlayerCount - filled} onFill={fillEmptySeatsWithBots} />}
            <div className="mt-2 flex flex-col gap-1.5">
              {Array.from({ length: knownTargetPlayerCount }, (_, seat) => {
                const occ = occupants.find((o) => o.seat === seat);
                const botIdx = botSeats.indexOf(seat);
                const isBot = botIdx >= 0;
                return (
                  <p key={seat} className="flex items-center justify-between gap-2 text-sm text-white/70 light:text-slate-600">
                    <span className="break-keep">
                      <b style={{ color: SEAT_COLORS[seat] }}>{seat + 1}</b> {seat === mySeat ? "나" : `${seat + 1}번`}:{" "}
                      {occ ? occ.name : isBot ? <BotSeatBadge label={botLabel(botIdx, botLevels[botIdx])} /> : <span className="text-white/50 light:text-slate-400">대기 중...</span>}
                    </span>
                    {isHost && !occ && <span>{isBot ? <RemoveBotButton onClick={() => removeBotAtSeat(seat)} /> : <AddBotButton onAddWithLevel={(level) => addBotAtSeat(seat, level)} />}</span>}
                  </p>
                );
              })}
            </div>
            <p className="break-keep text-xs text-white/55 light:text-slate-400">{knownTargetPlayerCount}명이 모이면 자동으로 게임이 시작됩니다.</p>
            <button type="button" onClick={() => setShowRulebook(true)} className="rounded-full border border-white/10 px-3 py-1 text-[11px] text-white/50 hover:border-white/25 light:border-slate-200 light:text-slate-500">
              📖 룰북
            </button>
            {isHost && filled >= MIN_PLAYERS && filled < knownTargetPlayerCount && (
              <button onClick={sendGameStart} className="rounded-full bg-orange-700 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-600">
                지금 시작 ({filled}명)
              </button>
            )}
          </>
        )}
      </div>
      <ChatDrawer messages={chatMessages} onSend={sendChatMessage} myDeviceId={deviceId} cooldownUntil={chatCooldownUntil} title="대기실 채팅" />
      </>,
    );
  }

  if (phase === "playing" && mySeat !== null && !myView) {
    return withGuard(
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-center">
        <p className="text-sm text-white/60 light:text-slate-500">🏮 등불 켜는 중…</p>
      </div>,
    );
  }

  if (phase === "playing" && myView && mySeat !== null) {
    if (mySeat >= myView.seatCount) {
      return withGuard(
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-center">
          <p className="break-keep text-sm text-white/70 light:text-slate-600">게임이 이미 {myView.seatCount}명으로 시작됐어요. 다음 판을 기다려 주세요.</p>
          <button onClick={handleLeave} className="rounded-full border border-white/15 px-4 py-2 text-xs text-white/70">
            나가기
          </button>
        </div>,
      );
    }
    const myVoteAsTarget = activeVoteFor(botTakeover, String(mySeat));
    const iAmTakenOver = isSeatTakenOver(botTakeover, String(mySeat));
    const voteToShow = Object.values(botTakeover.votes).find((v) => v.seatKey !== String(mySeat) && `${v.seatKey}:${v.startedAt}` !== dismissedVoteKey);
    return withGuard(
      <>
        {myVoteAsTarget && <BotTakeoverSelfBanner mode="prove-presence" onConfirm={() => proveStillHereOrReclaim(String(mySeat))} />}
        {!myVoteAsTarget && iAmTakenOver && <BotTakeoverSelfBanner mode="reclaim" onConfirm={() => proveStillHereOrReclaim(String(mySeat))} />}
        {voteToShow && (
          <BotTakeoverVoteModal
            targetName={names[Number(voteToShow.seatKey)] ?? voteToShow.originalName}
            reason={voteToShow.reason}
            yesCount={voteToShow.yesVoterDeviceIds.length}
            eligibleVoterCount={eligibleVoterCountFor(voteToShow.seatKey)}
            hasVoted={voteToShow.yesVoterDeviceIds.includes(deviceId)}
            onVoteYes={() => castTakeoverVote(voteToShow.seatKey)}
            onDismiss={() => setDismissedVoteKey(`${voteToShow.seatKey}:${voteToShow.startedAt}`)}
          />
        )}
        {takeoverSeats.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {takeoverSeats.map((seat) => (
              <BotSeatBadge key={seat} variant="takeover" label={botTakeover.takeovers[seat]?.originalName ?? "이탈"} />
            ))}
          </div>
        )}
        {secureMatchId && <p className="mb-1.5 text-right text-[10px] text-white/50 light:text-slate-400">🔒 서버 판정 — 정답 각도는 판이 끝날 때까지 내 기기에 오지 않아요</p>}
        <ShadowSculptorBoard
          state={myView}
          viewerSeat={mySeat}
          names={names}
          botSeats={allBotSeatSet}
          deadlineMs={deadlineMs}
          roundStartMs={roundStartMs}
          nowMs={nowMs}
          progress={progress}
          onAction={handleAction}
          onProgress={sendProgress}
          shakes={shakes}
          onShake={sendShake}
          onGameEnd={handleGameEnd}
          onRulebook={() => setShowRulebook(true)}
        />
        <ChatDrawer messages={chatMessages} onSend={sendChatMessage} myDeviceId={deviceId} cooldownUntil={chatCooldownUntil} title="게임 채팅" />
      </>,
    );
  }

  if (phase === "post-game" && finalWinners) {
    return withGuard(
      <>
      <div className="flex flex-col items-center gap-5 rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-center light:border-slate-200 light:bg-white light:shadow-sm">
        <span className="text-4xl">🏮</span>
        <p className="break-keep text-white/80 light:text-slate-700">{mySeat !== null && finalWinners.includes(mySeat) ? "🎉 오늘 밤 최고의 그림자 조각가! 한 판 더 해 볼까요?" : "🏮 아깝다! 한 판 더 해 볼까요?"}</p>
        <div className="flex gap-2">
          <button onClick={handleLeave} className="rounded-xl border border-white/15 px-4 py-2.5 text-sm text-white/70 hover:border-white/30 light:border-slate-300 light:text-slate-600">
            나가기
          </button>
          {isHost && (
            <button onClick={sendGameStart} className="rounded-xl bg-orange-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-600">
              다시하기
            </button>
          )}
        </div>
      </div>
      <ChatDrawer messages={chatMessages} onSend={sendChatMessage} myDeviceId={deviceId} cooldownUntil={chatCooldownUntil} title="게임 채팅" />
      </>,
    );
  }

  return withGuard(null);
}
