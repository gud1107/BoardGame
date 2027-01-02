"use client";

import { shareInvite } from "@/lib/site/shareInvite";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { RealtimeChannel, RealtimePresenceState } from "@supabase/supabase-js";
import { v4 as uuid } from "uuid";
import { getSupabase } from "@/lib/supabase/client";
import { getDeviceId } from "@/lib/identity/deviceId";
import { actingHostOf } from "@/games/wordTower/actionOrder";
import GameLeaveGuardModal from "@/components/GameLeaveGuardModal";
import Avatar from "@/components/common/Avatar";
import { useGameLeaveGuard } from "@/hooks/useGameLeaveGuard";
import { useBackgroundResync } from "@/hooks/useBackgroundResync";
import { useActiveRoomListing } from "@/games/shared/room/useActiveRoomListing";
import { trackGameEvent } from "@/lib/analytics/gameEvents";
import RoomNicknameField, { type RoomIdentityValue } from "@/components/identity/RoomNicknameField";
import ChatPanel from "@/components/chat/ChatPanel";
import ChatDrawer from "@/components/chat/ChatDrawer";
import type { ChatMessage, SendResult } from "@/lib/chat/types";
import { checkThrottle, recordSend, INITIAL_THROTTLE_STATE, type ThrottleState } from "@/lib/chat/throttle";
import { filterProfanity } from "@/lib/chat/profanity";
import { stripControlChars } from "@/lib/chat/sanitize";
import { loadRecentMessages, mergeHistoryIntoMessages, persistMessage } from "@/lib/chat/history";
import type { PlayableGameProps } from "@/games/types";
import { seededRng } from "@/lib/rng";
import {
  applyAction,
  computeRankings,
  DEFAULT_OPTIONS,
  DIFFICULTY,
  isStateSyncStale,
  MAX_PLAYERS,
  MIN_PLAYERS,
  normalizeOptions,
  startGame,
  THEMES,
  THEME_IDS,
  type Difficulty,
  type EngineAction,
  type EscapeOptions,
  type EscapeState,
  type SeatIndex,
} from "./engine";
import { botClueLines, botFirstLineDelay, botNextLineDelay, botOperatorPlan } from "./bot";
import SplitClueEscapeBoard from "./SplitClueEscapeBoard";
import SplitClueEscapeRulebookModal from "./RulebookModal";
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
import { splitClueEscapeStatDetails } from "./stats";
import { withUniqueNames } from "@/games/shared/room/uniqueNames";
import { DESYNC_DIGEST_EVENT, desyncOnDigest, desyncSkipSyncAnswer, useDesyncGuard } from "@/games/shared/room/useDesyncGuard";
import { distinctSeatsFilled, reseatBots } from "@/games/shared/room/reseatBots";
import { cleanRoomCodeInput, generateRoomCode, isRoomCode } from "@/games/shared/room/roomCode";
import { acceptChatMessage } from "@/lib/chat/incoming";

/**
 * Online-room entry point for 방탈출: 나눠진 단서 — the lockstep room flow of
 * YutPartyGame.tsx (docs/cloud-sync.md), minus turns: any operator can enter an
 * answer at any time. Differences:
 * - a shared clock: game-start / state-sync carry the host's `Date.now()` so
 *   every client keeps a `clockOffset`, and actions are stamped in host time;
 * - the room chat is the game's main tool (inline ChatPanel during play);
 * - the host runs bot seats: a bot clue holder posts what's on its screen to
 *   the chat, a bot operator enters its answer after a level-based delay.
 */

const GAME_ID = "split-clue-escape";
/** a short "get ready" gap before the clock starts */
const START_DELAY_MS = 3_000;

type Occupant = {
  deviceId: string;
  seat: SeatIndex;
  name: string;
  playerId?: string;
  isHost?: boolean;
  targetPlayerCount?: number;
  options?: Partial<EscapeOptions>;
};
type Phase = "choose" | "enter-name" | "connecting" | "waiting" | "playing" | "post-game" | "room-full" | "supabase-missing" | "channel-error";

function getStoredSeat(code: string): number | null {
  const v = window.localStorage.getItem(`${GAME_ID}-seat-${code}`);
  if (v === null) return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}
function storeSeat(code: string, seat: number) {
  window.localStorage.setItem(`${GAME_ID}-seat-${code}`, String(seat));
}
function randomSeed(): number {
  return Math.floor(Math.random() * 1_000_000_000);
}

export default function SplitClueEscapeGame({ onComplete }: PlayableGameProps) {
  const [roomFromUrl] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("room");
  });

  const [phase, setPhase] = useState<Phase>(roomFromUrl ? "enter-name" : "choose");
  const [intent, setIntent] = useState<"create" | "join">(roomFromUrl ? "join" : "create");
  const [identity, setIdentity] = useState<RoomIdentityValue>({ name: "" });
  const [codeInput, setCodeInput] = useState(roomFromUrl ?? "");
  const [targetPlayerCount, setTargetPlayerCount] = useState(3);
  const [roomOptions, setRoomOptions] = useState<Partial<EscapeOptions>>({ ...DEFAULT_OPTIONS });
  const roomOptionsRef = useRef<Partial<EscapeOptions>>(roomOptions);
  useEffect(() => {
    roomOptionsRef.current = roomOptions;
  }, [roomOptions]);
  const practiceRef = useRef(false);
  const [practice, setPractice] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [showRulebook, setShowRulebook] = useState(false);

  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [mySeat, setMySeat] = useState<SeatIndex | null>(null);
  const [myName, setMyName] = useState("");
  const [myPlayerId, setMyPlayerId] = useState<string | undefined>(undefined);
  const [occupants, setOccupants] = useState<Occupant[]>([]);
  const [gameState, setGameState] = useState<EscapeState | null>(null);
  const [finalResult, setFinalResult] = useState<{ escaped: boolean } | null>(null);
  /** host clock − my clock */
  const [clockOffset, setClockOffset] = useState(0);
  const clockOffsetRef = useRef(0);
  const setOffset = (hostNow: unknown) => {
    if (typeof hostNow !== "number" || !Number.isFinite(hostNow)) return;
    const off = hostNow - Date.now();
    clockOffsetRef.current = off;
    setClockOffset(off);
  };

  const [botSeats, setBotSeats] = useState<SeatIndex[]>([]);
  const botSeatsRef = useRef<SeatIndex[]>([]);
  useEffect(() => {
    botSeatsRef.current = botSeats;
  }, [botSeats]);
  const [botLevels, setBotLevels] = useState<BotLevel[]>([]);
  const botLevelsRef = useRef<BotLevel[]>([]);
  useEffect(() => {
    botLevelsRef.current = botLevels;
  }, [botLevels]);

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

  // room chat — the team's walkie-talkie
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatCooldownUntil, setChatCooldownUntil] = useState<number | null>(null);
  const chatThrottleRef = useRef<ThrottleState>(INITIAL_THROTTLE_STATE);

  const channelRef = useRef<RealtimeChannel | null>(null);
  function requestStateSync() {
    const channel = channelRef.current;
    if (!channel) return;
    if (channel.state !== "joined") channel.subscribe();
    channel.send({ type: "broadcast", event: "state-request", payload: {} });
  }
  const startSentRef = useRef(false);
  const playerCountRef = useRef(targetPlayerCount);
  const isHost = intent === "create";
  useDesyncGuard({ channelRef, state: gameState, isHost, active: phase === "playing" });

  const gameStateRef = useRef<EscapeState | null>(null);
  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);
  const occupantsRef = useRef<Occupant[]>([]);
  useEffect(() => {
    occupantsRef.current = occupants;
  }, [occupants]);
  const namesRef = useRef<Record<SeatIndex, string>>({});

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
    const channel = supabase.channel(`${GAME_ID}-room-${roomCode}`, {
      config: { broadcast: { self: true }, presence: { key: deviceId } },
    });
    channelRef.current = channel;
    startSentRef.current = false;

    const chatChannel = `room:${GAME_ID}:${roomCode}`;
    void loadRecentMessages(chatChannel).then((history) => {
      setChatMessages((prev) => mergeHistoryIntoMessages(prev, history));
    });
    channel.on("broadcast", { event: "chat-message" }, ({ payload }) => {
      const message = acceptChatMessage(payload?.message);
      if (!message || typeof message.body !== "string") return;
      setChatMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev.slice(-150), message]));
    });

    channel.on("broadcast", { event: "game-start" }, ({ payload }) => {
      const seed = payload?.seed as number;
      const playerCount = payload?.playerCount as number;
      const roster = (payload?.botSeats as SeatIndex[] | undefined) ?? [];
      const levels = (payload?.botLevels as BotLevel[] | undefined) ?? [];
      const startAt = payload?.startAt as number;
      setOffset(payload?.hostNow);
      playerCountRef.current = playerCount;
      botSeatsRef.current = roster;
      setBotSeats(roster);
      botLevelsRef.current = levels;
      setBotLevels(levels);
      botTakeoverRef.current = INITIAL_BOT_TAKEOVER_STATE;
      setBotTakeover(INITIAL_BOT_TAKEOVER_STATE);
      const opts = payload?.options as Partial<EscapeOptions> | undefined;
      setGameState(startGame(playerCount, seed, opts, roster, startAt));
      setFinalResult(null);
      setPhase("playing");
    });

    channel.on("broadcast", { event: "bot-roster" }, ({ payload }) => {
      const roster = (payload?.botSeats as SeatIndex[] | undefined) ?? [];
      const levels = (payload?.botLevels as BotLevel[] | undefined) ?? [];
      botSeatsRef.current = roster;
      setBotSeats(roster);
      botLevelsRef.current = levels;
      setBotLevels(levels);
    });

    channel.on("broadcast", { event: "game-action" }, ({ payload }) => {
      const action = payload?.action as EngineAction;
      setGameState((prev) => (prev ? applyAction(prev, action) : prev));
    });

    channel.on("broadcast", { event: "bot-takeover-event" }, ({ payload }) => {
      const event = payload?.event as BotTakeoverEvent | undefined;
      if (!event) return;
      applyBotTakeoverEvent(event);
      if (event.type !== "vote-cast") return;
      const vote = botTakeoverRef.current.votes[event.seatKey];
      if (!vote) return;
      const takenOverSeats = new Set(Object.keys(botTakeoverRef.current.takeovers).map(Number));
      const eligible = occupantsRef.current.filter((o) => o.seat !== Number(event.seatKey) && !botSeatsRef.current.includes(o.seat) && !takenOverSeats.has(o.seat)).length;
      if (voteThresholdMet(voteYesCount(botTakeoverRef.current, event.seatKey), eligible)) {
        channel.send({ type: "broadcast", event: "bot-takeover-event", payload: { event: { type: "convert", seatKey: event.seatKey, at: Date.now() } } });
      }
    });

    channel.on("broadcast", { event: DESYNC_DIGEST_EVENT }, ({ payload }) => desyncOnDigest(channelRef, payload));
    channel.on("broadcast", { event: "state-request" }, ({ payload }) => {
      if (desyncSkipSyncAnswer(channelRef, payload)) return;
      if (gameStateRef.current) {
        channel.send({
          type: "broadcast",
          event: "state-sync",
          payload: {
            state: gameStateRef.current,
            botSeats: botSeatsRef.current,
            botLevels: botLevelsRef.current,
            botTakeover: botTakeoverRef.current,
            // the sender's idea of host time, so a rejoining client can rebuild its clock offset
            hostNow: Date.now() + clockOffsetRef.current,
          },
        });
      } else if (isHost) {
        channel.send({ type: "broadcast", event: "bot-roster", payload: { botSeats: botSeatsRef.current, botLevels: botLevelsRef.current } });
      }
    });

    channel.on("broadcast", { event: "state-sync" }, ({ payload }) => {
      const state = payload?.state as EscapeState | undefined;
      if (!state) return;
      if (isStateSyncStale(gameStateRef.current, state)) return;
      // keep my own offset once I have one from game-start; a fresh joiner takes the sender's
      if (!gameStateRef.current) setOffset(payload?.hostNow);
      const roster = (payload?.botSeats as SeatIndex[] | undefined) ?? [];
      const levels = (payload?.botLevels as BotLevel[] | undefined) ?? [];
      const takeover = (payload?.botTakeover as BotTakeoverState | undefined) ?? INITIAL_BOT_TAKEOVER_STATE;
      botSeatsRef.current = roster;
      setBotSeats(roster);
      botLevelsRef.current = levels;
      setBotLevels(levels);
      botTakeoverRef.current = takeover;
      setBotTakeover(takeover);
      setGameState(state);
      setFinalResult(null);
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

    channel.on("presence", { event: "leave" }, ({ leftPresences: leftNow }) =>
      afterDisconnectGrace(channel, leftNow, (leftPresences) => {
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
      }),
    );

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
        await channel.track({
          deviceId,
          seat,
          name: myName,
          playerId: myPlayerId,
          ...(isHost ? { isHost: true, targetPlayerCount: playerCountRef.current, options: roomOptionsRef.current } : {}),
        } satisfies Occupant);
        requestStateSync();
        if (isHost && practiceRef.current) {
          practiceRef.current = false;
          const seats = Array.from({ length: playerCountRef.current }, (_, i) => i).filter((i) => i !== seat);
          const levels = seats.map(() => DEFAULT_BOT_LEVEL);
          botSeatsRef.current = seats;
          setBotSeats(seats);
          botLevelsRef.current = levels;
          setBotLevels(levels);
          channel.send({ type: "broadcast", event: "bot-roster", payload: { botSeats: seats, botLevels: levels } });
        }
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
      ...(isHost ? { isHost: true, targetPlayerCount: playerCountRef.current, options: roomOptionsRef.current } : {}),
    } satisfies Occupant);
  }, [occupants, mySeat, phase, deviceId, roomCode, myName, myPlayerId, isHost]);

  const sendGameStart = useCallback(() => {
    startSentRef.current = true;
    const filledCount = Math.min(playerCountRef.current, occupantsRef.current.length + botSeatsRef.current.length);
    const hostNow = Date.now();
    channelRef.current?.send({
      type: "broadcast",
      event: "game-start",
      payload: {
        seed: randomSeed(),
        playerCount: filledCount,
        botSeats: botSeatsRef.current,
        botLevels: botLevelsRef.current,
        options: normalizeOptions(roomOptionsRef.current),
        hostNow,
        startAt: hostNow + START_DELAY_MS,
      },
    });
  }, []);

  useEffect(() => {
    if (phase !== "waiting" || !isHost || startSentRef.current) return;
    if (distinctSeatsFilled(occupants.map((o) => o.seat), botSeats, knownTargetPlayerCount)) sendGameStart();
  }, [occupants, botSeats, phase, knownTargetPlayerCount, isHost, sendGameStart]);

  const addBotAtSeat = useCallback(
    (seat: SeatIndex, level: BotLevel) => {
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
      const taken = new Set<SeatIndex>([...occupants.map((o) => o.seat), ...botSeatsRef.current]);
      const emptySeats = Array.from({ length: knownTargetPlayerCount }, (_, seat) => seat as SeatIndex).filter((seat) => !taken.has(seat));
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
    (seat: SeatIndex) => {
      if (!isHost) return;
      const idx = botSeatsRef.current.indexOf(seat);
      if (idx < 0) return;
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

  const handleAction = useCallback((action: EngineAction) => {
    channelRef.current?.send({ type: "broadcast", event: "game-action", payload: { action } });
  }, []);

  function castTakeoverVote(seatKey: string) {
    channelRef.current?.send({ type: "broadcast", event: "bot-takeover-event", payload: { event: { type: "vote-cast", seatKey, voterDeviceId: deviceId } } });
  }
  function proveStillHereOrReclaim(seatKey: string) {
    const type = isSeatTakenOver(botTakeover, seatKey) ? "reclaim" : "vote-cancel";
    channelRef.current?.send({ type: "broadcast", event: "bot-takeover-event", payload: { event: { type, seatKey } } });
  }

  const takeoverSeatKey = Object.keys(botTakeover.takeovers).sort().join(",");
  const takeoverSeats = useMemo(() => (takeoverSeatKey ? (takeoverSeatKey.split(",").map(Number) as SeatIndex[]) : []), [takeoverSeatKey]);
  const allBotKey = [...new Set([...botSeats, ...takeoverSeats])].sort().join(",");

  const levelOf = (seat: SeatIndex): number => {
    const idx = botSeatsRef.current.indexOf(seat);
    return idx >= 0 ? (botLevelsRef.current[idx] ?? DEFAULT_BOT_LEVEL) : DEFAULT_BOT_LEVEL;
  };

  // ── chat ──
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
      const message: ChatMessage = {
        id: uuid(),
        channel: `room:${GAME_ID}:${roomCode}`,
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
    [roomCode, myName, deviceId],
  );
  const shareToChat = useCallback((text: string) => void sendChatMessage(text), [sendChatMessage]);

  // ── bots run on one device: the room creator while present, else the lowest seated human ──
  // (a creator-only driver froze every bot — and any taken-over seat — once the creator left)
  const botDriver = phase === "playing" ? (actingHostOf(occupants) ?? (isHost ? deviceId : null)) === deviceId : isHost;

  // ── host-run bots: clue holders talk, operators enter answers ──
  const stageKey = gameState && gameState.phase === "playing" ? `${gameState.startedAt}:${gameState.stage}` : null;
  const spokenRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!botDriver || phase !== "playing" || !stageKey) return;
    const s = gameStateRef.current;
    if (!s) return;
    const bots = allBotKey ? allBotKey.split(",").map(Number) : [];
    const timers: number[] = [];
    const startIn = Math.max(0, s.startedAt - (Date.now() + clockOffsetRef.current));
    const rng = seededRng(s.startedAt + s.stage * 7919);
    const channel = channelRef.current;
    for (const seat of bots) {
      const op = s.puzzles[s.stage].operator;
      if (seat === op) {
        // operator bot: answer on its own schedule (from when the device opened)
        const opened = s.stage === 0 ? s.startedAt : s.startedAt + (s.solvedAt[s.stage - 1] ?? 0);
        for (const step of botOperatorPlan(s, levelOf(seat), rng)) {
          const wait = Math.max(500, opened + step.atMs - (Date.now() + clockOffsetRef.current));
          timers.push(
            window.setTimeout(() => {
              const cur = gameStateRef.current;
              if (!cur || cur.phase !== "playing" || cur.stage !== s.stage) return;
              handleAction({ type: "answer", seat, stage: s.stage, value: step.value, at: Date.now() + clockOffsetRef.current });
            }, wait),
          );
        }
        continue;
      }
      const key = `${stageKey}:${seat}`;
      if (spokenRef.current.has(key)) continue;
      const lines = botClueLines(s, seat);
      if (!lines.length) continue;
      let at = startIn + botFirstLineDelay(levelOf(seat), rng);
      lines.forEach((body, i) => {
        timers.push(
          window.setTimeout(() => {
            const cur = gameStateRef.current;
            if (!cur || cur.phase !== "playing" || cur.stage !== s.stage) return;
            // only a bot that got its whole say out is done for this device
            if (i === lines.length - 1) spokenRef.current.add(key);
            const message: ChatMessage = {
              id: uuid(),
              channel: `room:${GAME_ID}:${roomCode}`,
              deviceId: `bot:${seat}`,
              senderName: namesRef.current[seat] ?? `🤖 ${seat + 1}번`,
              body,
              type: "USER",
              createdAt: new Date().toISOString(),
            };
            channel?.send({ type: "broadcast", event: "chat-message", payload: { message } });
          }, at),
        );
        at += botNextLineDelay(levelOf(seat), rng);
      });
    }
    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
    // levelOf reads refs only
  }, [botDriver, phase, stageKey, allBotKey, handleAction, roomCode]);

  const ids: Record<SeatIndex, string> = useMemo(() => {
    const map: Record<SeatIndex, string> = {};
    const count = gameState?.playerCount ?? knownTargetPlayerCount;
    for (let seat = 0; seat < count; seat++) {
      const occ = occupants.find((o) => o.seat === seat);
      map[seat] = botTakeover.takeovers[seat]?.originalUserId ?? occ?.playerId ?? `${roomCode}:${seat}`;
    }
    return map;
  }, [roomCode, gameState, knownTargetPlayerCount, occupants, botTakeover]);

  const names: Record<SeatIndex, string> = useMemo(() => {
    const map: Record<SeatIndex, string> = {};
    const count = gameState?.playerCount ?? knownTargetPlayerCount;
    for (let seat = 0; seat < count; seat++) {
      const takeover = botTakeover.takeovers[seat];
      if (takeover) {
        map[seat] = `🤖 AI ${takeover.originalName}`;
        continue;
      }
      const occ = occupants.find((o) => o.seat === seat);
      const botIdx = botSeats.indexOf(seat);
      map[seat] = seat === mySeat ? myName : (occ?.name ?? (botIdx >= 0 ? botDisplayName(botIdx, botLevels[botIdx]) : "동료"));
    }
    return map;
  }, [occupants, mySeat, myName, gameState, knownTargetPlayerCount, botSeats, botLevels, botTakeover]);
  useEffect(() => {
    namesRef.current = names;
  }, [names]);

  const connectedSeats = useMemo(() => new Set([...occupants.map((o) => o.seat), ...botSeats, ...takeoverSeats]), [occupants, botSeats, takeoverSeats]);

  function eligibleVoterCountFor(seatKey: string): number {
    const takenOverSeats = new Set(Object.keys(botTakeover.takeovers).map(Number));
    return occupants.filter((o) => o.seat !== Number(seatKey) && !botSeats.includes(o.seat) && !takenOverSeats.has(o.seat)).length;
  }

  function handleGameEnd() {
    if (!gameState || gameState.phase !== "gameOver") return;
    const rankings = computeRankings(gameState);
    onComplete({
      rankings: rankings.map((r) => ({ playerId: ids[r.seat], rank: r.rank })),
      self: selfResult(mySeat, rankings, { takeovers: botTakeover.takeovers, botSeats, botLevels }, (seat) => splitClueEscapeStatDetails(gameState, seat)),
      finishedAt: new Date().toISOString(),
    });
    setFinalResult({ escaped: gameState.outcome === "escaped" });
    setPhase("post-game");
  }

  function handleRematch() {
    sendGameStart();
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
    setFinalResult(null);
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
    setChatCooldownUntil(null);
    chatThrottleRef.current = INITIAL_THROTTLE_STATE;
    spokenRef.current = new Set();
    setPhase("choose");
  }

  const shareUrl = typeof window !== "undefined" && roomCode ? `${window.location.origin}${window.location.pathname}?room=${roomCode}` : "";

  const { exitConfirmOpen, cancelExit, confirmExit } = useGameLeaveGuard(roomCode !== null, handleLeave);
  useBackgroundResync(roomCode !== null, requestStateSync);
  useActiveRoomListing({
    gameId: GAME_ID,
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
        {showRulebook && <SplitClueEscapeRulebookModal onClose={() => setShowRulebook(false)} />}
      </>
    );
  }

  if (phase === "supabase-missing") {
    return withGuard(
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-amber-400/30 bg-amber-400/10 light:border-amber-300 light:bg-amber-50 p-8 text-center">
        <span className="text-3xl">⚠️</span>
        <h2 className="text-lg font-bold text-white light:text-slate-900">온라인 대전을 사용할 수 없어요</h2>
        <p className="max-w-sm text-sm text-amber-100/80 light:text-amber-800">방탈출은 실시간 온라인 협동 전용이라 Supabase 설정이 필요합니다 (README 참고).</p>
      </div>,
    );
  }

  if (phase === "room-full") {
    return withGuard(
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-rose-400/30 bg-rose-400/10 light:border-rose-300 light:bg-rose-50 p-8 text-center">
        <span className="text-3xl">🚫</span>
        <h2 className="text-lg font-bold text-white light:text-slate-900">이미 다른 사람이 참여 중인 방이에요</h2>
        <p className="text-sm text-rose-100/80 light:text-rose-700">코드를 다시 확인하거나 새로운 방을 만들어보세요.</p>
        <button onClick={handleLeave} className="mt-2 rounded-full bg-violet-600 px-5 py-2 text-sm font-semibold text-white hover:bg-violet-500">
          처음으로
        </button>
      </div>,
    );
  }

  if (phase === "channel-error") {
    return withGuard(
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-rose-400/30 bg-rose-400/10 light:border-rose-300 light:bg-rose-50 p-8 text-center">
        <span className="text-3xl">📡</span>
        <h2 className="text-lg font-bold text-white light:text-slate-900">연결에 실패했습니다</h2>
        <button onClick={handleLeave} className="mt-2 rounded-full bg-violet-600 px-5 py-2 text-sm font-semibold text-white hover:bg-violet-500">
          다시 시도
        </button>
      </div>,
    );
  }

  if (phase === "choose") {
    return withGuard(
      <RulebookGate
        gameId={GAME_ID}
        icon="🗝️"
        title="방탈출: 나눠진 단서"
        description={
          <p className="text-sm text-white/50 light:text-slate-500">
            갇힌 방의 장치 6개를 제한 시간 안에 열고 탈출! 장치마다 🔧 조작 담당 한 명만 답을 넣을 수 있고, 단서는 다른 사람들 화면에 나뉘어 있어요 — 채팅으로 설명하며 함께 풀어요. 매 판 새로 만들어지는 퍼즐 · 2~4인 협동 · 빈자리는 AI 봇이 채팅으로 단서를 알려줘요.
          </p>
        }
        actions={
          <div className="mt-2 flex w-full max-w-xs flex-col gap-2">
            <button
              onClick={() => {
                setIntent("create");
                practiceRef.current = false;
                setPractice(false);
                setPhase("enter-name");
              }}
              className="w-full rounded-xl bg-violet-600 py-3 text-sm font-semibold text-white transition hover:bg-violet-500"
            >
              🗝️ 방 만들기
            </button>
            <button
              onClick={() => {
                setIntent("create");
                setTargetPlayerCount(3);
                practiceRef.current = true;
                setPractice(true);
                setPhase("enter-name");
              }}
              className="w-full rounded-xl border border-violet-400/40 bg-violet-400/10 py-3 text-sm font-semibold text-violet-100 light:text-violet-800 transition hover:bg-violet-400/20"
            >
              🎯 봇 2명과 바로 탈출
            </button>
            <button
              onClick={() => {
                setIntent("join");
                trackGameEvent(GAME_ID, "invite_click");
                setPhase("enter-name");
              }}
              className="w-full rounded-xl border border-white/15 light:border-slate-300 py-3 text-sm font-semibold text-white/80 light:text-slate-700 transition hover:border-white/30 light:hover:border-slate-400"
            >
              🔑 초대 코드로 참여
            </button>
            <button onClick={() => setShowRulebook(true)} className="w-full rounded-xl border border-white/10 light:border-slate-200 py-2.5 text-xs text-white/50 light:text-slate-500 transition hover:border-white/25 light:hover:border-slate-400">
              📖 룰북 보기
            </button>
          </div>
        }
      />,
    );
  }

  if (phase === "enter-name") {
    return withGuard(
      <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-white/[0.03] light:border-slate-200 light:bg-white/90 light:shadow-sm p-6">
        <h2 className="text-base font-bold text-white light:text-slate-900">{intent === "create" ? "방 만들기" : "초대 코드로 참여"}</h2>
        <div className="flex flex-col gap-1.5 text-sm text-white/70 light:text-slate-600">
          내 닉네임
          <RoomNicknameField value={identity} onChange={setIdentity} onEnter={enterRoom} accent="fuchsia" />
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
              className="rounded-lg border border-white/10 bg-white/5 light:border-slate-300 light:bg-white px-3 py-2 text-center text-lg font-semibold tracking-[0.3em] text-white light:text-slate-900 placeholder:text-white/20 light:placeholder:text-slate-400 focus:border-violet-400 focus:outline-none"
            />
          </label>
        )}
        {intent === "create" && !practice && (
          <label className="flex flex-col gap-1.5 text-sm text-white/70 light:text-slate-600">
            인원 수 ({MIN_PLAYERS}~{MAX_PLAYERS}명)
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => setTargetPlayerCount((n) => Math.max(MIN_PLAYERS, n - 1))} className="h-8 w-8 rounded-full border border-white/15 light:border-slate-300 text-white/80 light:text-slate-700 hover:border-white/30 light:hover:border-slate-400">
                −
              </button>
              <span className="w-8 text-center text-lg font-semibold text-white light:text-slate-900">{targetPlayerCount}</span>
              <button type="button" onClick={() => setTargetPlayerCount((n) => Math.min(MAX_PLAYERS, n + 1))} className="h-8 w-8 rounded-full border border-white/15 light:border-slate-300 text-white/80 light:text-slate-700 hover:border-white/30 light:hover:border-slate-400">
                +
              </button>
            </div>
          </label>
        )}
        {intent === "create" && <RoomOptionsForm value={roomOptions} onChange={setRoomOptions} />}
        {formError && <p className="rounded-lg bg-rose-500/10 light:bg-rose-50 px-3 py-2 text-xs text-rose-300 light:text-rose-700">{formError}</p>}
        <div className="flex gap-2">
          <button onClick={() => setPhase("choose")} className="flex-1 rounded-xl border border-white/15 light:border-slate-300 py-2.5 text-sm text-white/70 light:text-slate-600 hover:border-white/30 light:hover:border-slate-400">
            뒤로
          </button>
          <button onClick={enterRoom} className="flex-1 rounded-xl bg-violet-600 py-2.5 text-sm font-semibold text-white hover:bg-violet-500">
            {intent === "create" ? "방 만들기" : "참여하기"}
          </button>
        </div>
      </div>,
    );
  }

  const waitingOptions = normalizeOptions(isHost ? roomOptions : host?.options);
  if (phase === "connecting" || phase === "waiting") {
    return withGuard(
      <div className="flex flex-col items-center gap-5 rounded-2xl border border-white/10 bg-white/[0.03] light:border-slate-200 light:bg-white/90 light:shadow-sm p-8 text-center">
        {phase === "connecting" ? (
          <p className="text-sm text-white/50 light:text-slate-500">연결하는 중...</p>
        ) : (
          <>
            <p className="text-sm text-white/50 light:text-slate-500">초대 코드</p>
            <p className="text-4xl font-bold tracking-[0.3em] text-white light:text-slate-900">{roomCode}</p>
            <button onClick={() => void shareInvite(shareUrl)} className="tap-44 rounded-full border border-white/15 light:border-slate-300 px-4 py-2 text-xs text-white/70 light:text-slate-600 hover:border-white/30 light:hover:border-slate-400">
              🔗 초대 링크 복사
            </button>
            <p className="text-xs text-white/50 light:text-slate-500">
              {occupants.length + botSeats.length} / {knownTargetPlayerCount}명 참여 중
            </p>
            <div className="flex flex-wrap justify-center gap-1">
              {[DIFFICULTY[waitingOptions.difficulty].label, waitingOptions.theme === "random" ? "🎲 랜덤 테마" : `${THEMES[waitingOptions.theme].emoji} ${THEMES[waitingOptions.theme].name}`, `⏳ ${DIFFICULTY[waitingOptions.difficulty].timeMs / 60_000}분`].map((c) => (
                <span key={c} className="rounded-full bg-white/10 light:bg-slate-100 px-2 py-0.5 text-[11px] text-white/70 light:text-slate-600">
                  {c}
                </span>
              ))}
            </div>
            {isHost && occupants.length + botSeats.length < knownTargetPlayerCount && <FillEmptySeatsButton emptyCount={knownTargetPlayerCount - occupants.length - botSeats.length} onFill={fillEmptySeatsWithBots} />}
            <div className="mt-2 flex flex-col gap-1.5">
              {Array.from({ length: knownTargetPlayerCount }, (_, seat) => {
                const occ = occupants.find((o) => o.seat === seat);
                const botIdx = botSeats.indexOf(seat);
                const isBot = botIdx >= 0;
                return (
                  <div key={seat} className="flex items-center justify-between gap-3 text-sm text-white/70 light:text-slate-600">
                    <span className="flex items-center gap-1.5">
                      {occ && <Avatar size={20} />}
                      {seat === mySeat ? "나" : `${seat + 1}번`}: {occ ? occ.name : isBot ? <BotSeatBadge label={botLabel(botIdx, botLevels[botIdx])} /> : <span className="text-white/50 light:text-slate-400">대기 중...</span>}
                    </span>
                    {isHost && seat !== mySeat && !occ && (isBot ? <RemoveBotButton onClick={() => removeBotAtSeat(seat)} /> : <AddBotButton onAddWithLevel={(level) => addBotAtSeat(seat, level)} />)}
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-white/55 light:text-slate-400">{knownTargetPlayerCount}명이 모이면 자동으로 시작돼요. 봇은 채팅으로 자기 단서를 알려줘요(레벨이 높을수록 빨리).</p>
            {isHost && occupants.length + botSeats.length >= MIN_PLAYERS && occupants.length + botSeats.length < knownTargetPlayerCount && (
              <button onClick={sendGameStart} className="rounded-full bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500">
                지금 시작 ({occupants.length + botSeats.length}명)
              </button>
            )}
            <button onClick={() => setShowRulebook(true)} className="tap-44 rounded-full border border-white/10 light:border-slate-200 px-3 py-1 text-[11px] text-white/50 light:text-slate-500 hover:border-white/25 light:hover:border-slate-400">
              📖 룰북
            </button>
          </>
        )}
        <ChatDrawer messages={chatMessages} onSend={sendChatMessage} myDeviceId={deviceId} cooldownUntil={chatCooldownUntil} title="대기실 채팅" />
      </div>,
    );
  }

  if (phase === "playing" && gameState && mySeat !== null) {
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
        <StartCountdown state={gameState} clockOffset={clockOffset} />
        <SplitClueEscapeBoard
          state={gameState}
          viewerSeat={mySeat}
          names={names}
          connectedSeats={connectedSeats}
          isHost={botDriver}
          clockOffset={clockOffset}
          onAction={handleAction}
          onShare={shareToChat}
          onGameEnd={handleGameEnd}
          onRulebook={() => setShowRulebook(true)}
          chat={<ChatPanel messages={chatMessages} onSend={sendChatMessage} myDeviceId={deviceId} cooldownUntil={chatCooldownUntil} placeholder="단서를 설명해 주세요…" />}
        />
      </>,
    );
  }

  if (phase === "post-game" && finalResult) {
    return withGuard(
      <div className="flex flex-col items-center gap-5 rounded-2xl border border-white/10 bg-white/[0.03] light:border-slate-200 light:bg-white/90 light:shadow-sm p-8 text-center">
        <span className="text-4xl">{finalResult.escaped ? "🎉" : "⌛"}</span>
        <p className="text-white/80 light:text-slate-700">{finalResult.escaped ? "모두 함께 탈출했어요! 다른 방에도 도전해 볼까요?" : "이번엔 갇히고 말았어요. 새 퍼즐로 다시 도전!"}</p>
        <div className="flex gap-2">
          <button onClick={handleLeave} className="rounded-xl border border-white/15 light:border-slate-300 px-4 py-2.5 text-sm text-white/70 light:text-slate-600 hover:border-white/30 light:hover:border-slate-400">
            나가기
          </button>
          {isHost && (
            <button onClick={handleRematch} className="rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-500">
              새 방에 다시 갇히기
            </button>
          )}
        </div>
        {!isHost && <p className="text-xs text-white/50 light:text-slate-500">방장이 다시 시작하면 바로 이어져요.</p>}
      </div>,
    );
  }

  return withGuard(null);
}

/** "3, 2, 1" over the board until the shared clock starts. */
function StartCountdown({ state, clockOffset }: { state: EscapeState; clockOffset: number }) {
  const [left, setLeft] = useState(() => state.startedAt - (Date.now() + clockOffset));
  useEffect(() => {
    if (left <= 0) return;
    const id = window.setInterval(() => setLeft(state.startedAt - (Date.now() + clockOffset)), 200);
    return () => window.clearInterval(id);
  }, [left, state.startedAt, clockOffset]);
  if (left <= 0 || state.stage > 0) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-black/60">
      <div className="text-center text-white">
        <div className="text-sm font-semibold">{THEMES[state.theme].intro}</div>
        <div className="mt-2 text-7xl font-black tabular-nums">{Math.ceil(left / 1000)}</div>
      </div>
    </div>
  );
}

const OPT_BTN = "rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition";
const optClass = (on: boolean) => `${OPT_BTN} ${on ? "border-violet-400 bg-violet-400/20 text-violet-100 light:text-violet-800" : "border-white/15 light:border-slate-300 text-white/60 light:text-slate-500 hover:border-white/30"}`;

/** Host-only room rules: difficulty and theme. */
function RoomOptionsForm({ value, onChange }: { value: Partial<EscapeOptions>; onChange: (v: Partial<EscapeOptions>) => void }) {
  const eff = normalizeOptions(value);
  const set = (patch: Partial<EscapeOptions>) => onChange({ ...value, ...patch });
  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-white/10 light:border-slate-200 bg-black/20 light:bg-slate-50 p-3 text-sm text-white/70 light:text-slate-600">
      <div className="text-xs font-bold text-white/80 light:text-slate-700">🎛️ 방 설정</div>
      <div className="flex flex-col gap-1">
        <span className="text-[11px]">난이도</span>
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => (
            <button key={d} type="button" className={optClass(eff.difficulty === d)} onClick={() => set({ difficulty: d })}>
              {DIFFICULTY[d].label} · {DIFFICULTY[d].timeMs / 60_000}분
            </button>
          ))}
        </div>
        <span className="text-[10px] text-white/45 light:text-slate-400">
          {eff.difficulty === "easy" ? "짧은 암호 · 쪽지 반전 없음 · 오답 −15초 · 힌트 5개" : eff.difficulty === "normal" ? "3인 이상이면 쪽지 반전 등장 · 오답 −30초 · 힌트 3개" : "긴 그림 순서 · 규칙 4줄 · 오답 −45초 · 힌트 2개"}
        </span>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-[11px]">테마</span>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={optClass(eff.theme === "random")} onClick={() => set({ theme: "random" })}>
            🎲 랜덤
          </button>
          {THEME_IDS.map((t) => (
            <button key={t} type="button" className={optClass(eff.theme === t)} onClick={() => set({ theme: t })}>
              {THEMES[t].emoji} {THEMES[t].name}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
