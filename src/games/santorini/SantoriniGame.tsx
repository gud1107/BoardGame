"use client";

import { useBotDriver } from "@/games/shared/room/useBotDriver";
import { shareInvite } from "@/lib/site/shareInvite";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { RealtimeChannel, RealtimePresenceState } from "@supabase/supabase-js";
import { getSupabase } from "@/lib/supabase/client";
import { getDeviceId } from "@/lib/identity/deviceId";
import GameLeaveGuardModal from "@/components/GameLeaveGuardModal";
import Avatar from "@/components/common/Avatar";
import { useGameLeaveGuard } from "@/hooks/useGameLeaveGuard";
import { useBackgroundResync } from "@/hooks/useBackgroundResync";
import { useActiveRoomListing } from "@/games/shared/room/useActiveRoomListing";
import { trackGameEvent } from "@/lib/analytics/gameEvents";
import RoomNicknameField, { type RoomIdentityValue } from "@/components/identity/RoomNicknameField";
import type { PlayableGameProps } from "@/games/types";
import {
  applyAction,
  computeRankings,
  isStateSyncStale,
  MAX_PLAYERS,
  MIN_PLAYERS,
  normalizeOptions,
  DEFAULT_OPTIONS,
  startGame,
  TIMER_INFO,
  type EngineAction,
  type SantoriniOptions,
  type SantoriniState,
  type SeatIndex,
} from "./engine";
import { SIDE_COLORS, SIDE_SHAPES } from "./SantoriniBoard";
import { chooseBotAction } from "./bot";
import SantoriniBoard from "./SantoriniBoard";
import SantoriniRulebookModal from "./RulebookModal";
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
import { santoriniStatDetails } from "./stats";
import { withUniqueNames } from "@/games/shared/room/uniqueNames";
import { DESYNC_DIGEST_EVENT, desyncOnDigest, desyncSkipSyncAnswer, useDesyncGuard } from "@/games/shared/room/useDesyncGuard";
import { distinctSeatsFilled, reseatBots } from "@/games/shared/room/reseatBots";
import { cleanRoomCodeInput, generateRoomCode, isRoomCode } from "@/games/shared/room/roomCode";

/**
 * Online-room entry point for 산토리니 — the same lockstep room flow as
 * YutPartyGame.tsx (docs/cloud-sync.md): every client replays the same
 * `EngineAction`s from a shared seed. Turn-based: one seat acts at a time
 * (draft → place → move/build micro steps), and the host runs bot seats when
 * it's theirs. Room options (gods off/random/draft, timer) ride on the host's
 * presence record and the `game-start` payload. 4 players = 2:2 teams.
 */

type Occupant = {
  deviceId: string;
  seat: SeatIndex;
  name: string;
  playerId?: string;
  isHost?: boolean;
  targetPlayerCount?: number;
  options?: Partial<SantoriniOptions>;
};
type Phase =
  | "choose"
  | "enter-name"
  | "connecting"
  | "waiting"
  | "playing"
  | "post-game"
  | "room-full"
  | "supabase-missing"
  | "channel-error";

function getStoredSeat(code: string): number | null {
  const v = window.localStorage.getItem(`santorini-seat-${code}`);
  if (v === null) return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}

function storeSeat(code: string, seat: number) {
  window.localStorage.setItem(`santorini-seat-${code}`, String(seat));
}

function randomSeed(): number {
  return Math.floor(Math.random() * 1_000_000_000);
}

export default function SantoriniGame({ onComplete }: PlayableGameProps) {
  const [roomFromUrl] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("room");
  });

  const [phase, setPhase] = useState<Phase>(roomFromUrl ? "enter-name" : "choose");
  const [intent, setIntent] = useState<"create" | "join">(roomFromUrl ? "join" : "create");
  const [identity, setIdentity] = useState<RoomIdentityValue>({ name: "" });
  const [codeInput, setCodeInput] = useState(roomFromUrl ?? "");
  const [targetPlayerCount, setTargetPlayerCount] = useState(2);
  const [roomOptions, setRoomOptions] = useState<Partial<SantoriniOptions>>({ ...DEFAULT_OPTIONS });
  const roomOptionsRef = useRef<Partial<SantoriniOptions>>(roomOptions);
  useEffect(() => {
    roomOptionsRef.current = roomOptions;
  }, [roomOptions]);
  // 🎯 practice: fill the other seat with a bot as soon as the room is up
  const practiceRef = useRef(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [showRulebook, setShowRulebook] = useState(false);

  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [mySeat, setMySeat] = useState<SeatIndex | null>(null);
  const [myName, setMyName] = useState("");
  const [myPlayerId, setMyPlayerId] = useState<string | undefined>(undefined);
  const [occupants, setOccupants] = useState<Occupant[]>([]);
  const [gameState, setGameState] = useState<SantoriniState | null>(null);
  const [finalResult, setFinalResult] = useState<{ winnerName: string; tied: boolean } | null>(null);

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
  const lastStepRef = useRef<{ step: number; since: number; timeouts: Record<number, number> }>({ step: -1, since: 0, timeouts: {} });
  // every place/move/build has a 20-90 s timer (a timed-out seat auto-plays), so only a seat that keeps timing out gets a vote
  const IDLE_TIMEOUTS_FOR_VOTE = 3;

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
  // Host broadcasts a digest of its settled state; a drifted client pulls the host's copy back.
  useDesyncGuard({ channelRef, state: gameState, isHost, active: phase === "playing" });

  const gameStateRef = useRef<SantoriniState | null>(null);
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
    const channel = supabase.channel(`santorini-room-${roomCode}`, {
      config: { broadcast: { self: true }, presence: { key: deviceId } },
    });
    channelRef.current = channel;
    startSentRef.current = false;

    channel.on("broadcast", { event: "game-start" }, ({ payload }) => {
      const seed = payload?.seed as number;
      const playerCount = payload?.playerCount as number;
      const roster = (payload?.botSeats as SeatIndex[] | undefined) ?? [];
      const levels = (payload?.botLevels as BotLevel[] | undefined) ?? [];
      playerCountRef.current = playerCount;
      botSeatsRef.current = roster;
      setBotSeats(roster);
      botLevelsRef.current = levels;
      setBotLevels(levels);
      botTakeoverRef.current = INITIAL_BOT_TAKEOVER_STATE;
      setBotTakeover(INITIAL_BOT_TAKEOVER_STATE);
      const opts = payload?.options as Partial<SantoriniOptions> | undefined;
      setGameState(startGame(playerCount, seed, opts));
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
      const eligible = occupantsRef.current.filter(
        (o) => o.seat !== Number(event.seatKey) && !botSeatsRef.current.includes(o.seat) && !takenOverSeats.has(o.seat),
      ).length;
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
          payload: { state: gameStateRef.current, botSeats: botSeatsRef.current, botLevels: botLevelsRef.current, botTakeover: botTakeoverRef.current },
        });
      } else if (isHost) {
        channel.send({ type: "broadcast", event: "bot-roster", payload: { botSeats: botSeatsRef.current, botLevels: botLevelsRef.current } });
      }
    });

    channel.on("broadcast", { event: "state-sync" }, ({ payload }) => {
      const state = payload?.state as SantoriniState | undefined;
      if (!state) return;
      // See engine.ts's `isStateSyncStale` doc — rejects a snapshot that
      // raced behind this client's own already-applied `game-action`.
      if (isStateSyncStale(gameStateRef.current, state)) return;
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
        await channel.track({
          deviceId,
          seat,
          name: myName,
          playerId: myPlayerId,
          ...(isHost ? { isHost: true, targetPlayerCount: playerCountRef.current, options: roomOptionsRef.current } : {}),
        } satisfies Occupant);
        requestStateSync();
        if (isHost && practiceRef.current) {
          // 🎯 practice: every other seat becomes a bot right away, so the game starts at once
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
    // The actually-filled seat count (the host may start early with bots/fewer
    // seats) — never deal hands to phantom seats nobody will play.
    const filledCount = Math.min(playerCountRef.current, occupantsRef.current.length + botSeatsRef.current.length);
    channelRef.current?.send({
      type: "broadcast",
      event: "game-start",
      payload: { seed: randomSeed(), playerCount: filledCount, botSeats: botSeatsRef.current, botLevels: botLevelsRef.current, options: normalizeOptions(roomOptionsRef.current) },
    });
  }, []);

  useEffect(() => {
    if (phase !== "waiting" || !isHost || startSentRef.current) return;
    if (distinctSeatsFilled(occupants.map((o) => o.seat), botSeats, knownTargetPlayerCount)) {
      sendGameStart();
    }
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

  // Host-only: fill every currently-empty seat with a bot of one chosen
  // level in a single click (same "bot-roster" broadcast as `addBotAtSeat`,
  // just with every empty seat appended at once instead of one).
  const fillEmptySeatsWithBots = useCallback(
    (level: BotLevel) => {
      if (!isHost) return;
      const taken = new Set<SeatIndex>([...occupants.map((o) => o.seat), ...botSeatsRef.current]);
      const emptySeats = Array.from({ length: knownTargetPlayerCount }, (_, seat) => seat as SeatIndex).filter(
        (seat) => !taken.has(seat),
      );
      if (emptySeats.length === 0) return;
      const nextSeats = [...botSeatsRef.current, ...emptySeats];
      const nextLevels = [...botLevelsRef.current, ...emptySeats.map(() => level)];
      botSeatsRef.current = nextSeats;
      setBotSeats(nextSeats);
      botLevelsRef.current = nextLevels;
      setBotLevels(nextLevels);
      channelRef.current?.send({
        type: "broadcast",
        event: "bot-roster",
        payload: { botSeats: nextSeats, botLevels: nextLevels },
      });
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
    const keepIdx = reseat.from;
    if (reseat.changed) {
      setBotSeats(reseat.seats);
      setBotLevels(keepIdx.map((i) => botLevels[i]));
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

  // See DalmutiGame.tsx's 2026-09-03 freeze-fix comment: depends on a
  // stable string key (not the whole `botTakeover` object) so an unrelated
  // seat's vote/convert broadcast can't reset a bot's in-flight action
  // timer via `useBotAutoplay`.
  const takeoverSeatKey = Object.keys(botTakeover.takeovers).sort().join(",");
  const takeoverSeats = useMemo(() => (takeoverSeatKey ? (takeoverSeatKey.split(",").map(Number) as SeatIndex[]) : []), [takeoverSeatKey]);
  const allBotSeatSet = useMemo(() => new Set([...botSeatSet, ...takeoverSeats]), [botSeatSet, takeoverSeats]);

  const allBotSeatSetRef = useRef<Set<SeatIndex>>(new Set());
  useEffect(() => {
    allBotSeatSetRef.current = allBotSeatSet;
  }, [allBotSeatSet]);
  // turn-based: the actor is whoever's turn it is, when that seat is a bot
  const pendingBot = useCallback((state: SantoriniState): SeatIndex | null => (state.phase !== "gameOver" && allBotSeatSetRef.current.has(state.turn) ? state.turn : null), []);

  const chooseAction = useCallback((state: SantoriniState, actor: SeatIndex): EngineAction | null => {
    const idx = botSeatsRef.current.indexOf(actor);
    const level = idx >= 0 ? (botLevelsRef.current[idx] ?? DEFAULT_BOT_LEVEL) : DEFAULT_BOT_LEVEL;
    return chooseBotAction(state, actor, level);
  }, []);

  const botDriver = useBotDriver({ isHost, occupants, mySeat, playing: phase === "playing", channelRef });
  useBotAutoplay<SantoriniState, EngineAction, SeatIndex>({
    active: botDriver && phase === "playing" && gameState?.phase !== "gameOver",
    state: gameState,
    currentActor: pendingBot,
    botSeats: allBotSeatSet,
    chooseAction,
    dispatch: handleAction,
    // slow enough to follow the worker hop and the block drop (≈0.45 s each)
    minDelayMs: 800,
    maxDelayMs: 1400,
    watchdogMs: 6000,
  });

  // "무응답(idle)" takeover trigger — a human seat whose own actions were made by
  // the timer IDLE_TIMEOUTS_FOR_VOTE times in a row gets a takeover vote. Turn-based:
  // a seat's count only resets when that seat acts itself (other seats' steps don't).
  useEffect(() => {
    if (phase !== "playing" || !gameState) return;
    const track = lastStepRef.current;
    if (track.step === gameState.step) return;
    const prevStep = track.step;
    track.step = gameState.step;
    if (prevStep < 0) {
      track.since = gameState.seq;
      return;
    }
    const fresh = gameState.log.filter((e) => e.seq > (track.since || 0));
    track.since = gameState.seq;
    const timedOut = new Set(fresh.filter((e) => e.kind === "timeout").map((e) => e.seat));
    const actedThemselves = new Set(fresh.filter((e) => (e.kind === "move" || e.kind === "build" || e.kind === "place" || e.kind === "pick" || e.kind === "hermes" || e.kind === "skip" || e.kind === "undo") && !timedOut.has(e.seat)).map((e) => e.seat));
    for (let seat = 0; seat < gameState.playerCount; seat++) {
      if (timedOut.has(seat)) track.timeouts[seat] = (track.timeouts[seat] ?? 0) + 1;
      else if (actedThemselves.has(seat)) track.timeouts[seat] = 0;
      if ((track.timeouts[seat] ?? 0) < IDLE_TIMEOUTS_FOR_VOTE) continue;
      if (botSeatsRef.current.includes(seat)) continue;
      const seatKey = String(seat);
      if (activeVoteFor(botTakeoverRef.current, seatKey) || isSeatTakenOver(botTakeoverRef.current, seatKey)) continue;
      track.timeouts[seat] = 0;
      const occ = occupantsRef.current.find((o) => o.seat === seat);
      channelRef.current?.send({
        type: "broadcast",
        event: "bot-takeover-event",
        payload: {
          event: {
            type: "vote-start",
            seatKey,
            reason: "idle",
            startedAt: Date.now(),
            originalUserId: occ?.playerId ?? `${roomCode}:${seat}`,
            originalName: occ?.name ?? namesRef.current[seat] ?? "상대",
          },
        },
      });
    }
  }, [phase, gameState, roomCode]);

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
      map[seat] = seat === mySeat ? myName : (occ?.name ?? (botIdx >= 0 ? botDisplayName(botIdx, botLevels[botIdx]) : "상대"));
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
    const winners = rankings.filter((r) => r.rank === 1);
    onComplete({
      rankings: rankings.map((r) => ({ playerId: ids[r.seat], rank: r.rank })),
      self: selfResult(mySeat, rankings, { takeovers: botTakeover.takeovers, botSeats, botLevels }, (seat, rank) => santoriniStatDetails(gameState, seat, rank)),
      finishedAt: new Date().toISOString(),
    });
    const team = gameState.playerCount === 4;
    const winnerName = team ? `${winners[0].side === 0 ? "붉은 팀" : "보라 팀"} (${winners.map((w) => names[w.seat]).join(", ")})` : names[winners[0].seat];
    setFinalResult({ winnerName, tied: gameState.winnerSide === null && winners.length > 1 });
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
    setPhase("choose");
  }

  const shareUrl = typeof window !== "undefined" && roomCode ? `${window.location.origin}${window.location.pathname}?room=${roomCode}` : "";

  const { exitConfirmOpen, cancelExit, confirmExit } = useGameLeaveGuard(roomCode !== null, handleLeave);
  useBackgroundResync(roomCode !== null, requestStateSync);
  // Desktop lobby dashboard "실시간 활성 대기실" panel (src/app/page.tsx) —
  // best-effort, see useActiveRoomListing.ts.
  useActiveRoomListing({
    gameId: "santorini",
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
        {showRulebook && <SantoriniRulebookModal onClose={() => setShowRulebook(false)} />}
      </>
    );
  }

  if (phase === "supabase-missing") {
    return withGuard(
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-amber-400/30 bg-amber-400/10 light:border-amber-300 light:bg-amber-50 p-8 text-center">
        <span className="text-3xl">⚠️</span>
        <h2 className="text-lg font-bold text-white light:text-slate-900">온라인 대전을 사용할 수 없어요</h2>
        <p className="max-w-sm text-sm text-amber-100/80 light:text-amber-800">
          산토리니는 실시간 온라인 대전 전용이라 Supabase 설정이 필요합니다.
          <code className="mx-1 rounded bg-black/30 light:bg-slate-200 light:text-slate-800 px-1.5 py-0.5 text-xs">.env.local</code>
          에 <code className="rounded bg-black/30 light:bg-slate-200 light:text-slate-800 px-1.5 py-0.5 text-xs">NEXT_PUBLIC_SUPABASE_URL</code> /
          <code className="mx-1 rounded bg-black/30 light:bg-slate-200 light:text-slate-800 px-1.5 py-0.5 text-xs">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>
          를 채워주세요 (README 참고).
        </p>
      </div>
    );
  }

  if (phase === "room-full") {
    return withGuard(
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-rose-400/30 bg-rose-400/10 light:border-rose-300 light:bg-rose-50 p-8 text-center">
        <span className="text-3xl">🚫</span>
        <h2 className="text-lg font-bold text-white light:text-slate-900">이미 다른 사람이 참여 중인 방이에요</h2>
        <p className="text-sm text-rose-100/80 light:text-rose-700">코드를 다시 확인하거나 새로운 방을 만들어보세요.</p>
        <button onClick={handleLeave} className="mt-2 rounded-full bg-sky-600 px-5 py-2 text-sm font-semibold text-white hover:bg-sky-500">
          처음으로
        </button>
      </div>
    );
  }

  if (phase === "channel-error") {
    return withGuard(
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-rose-400/30 bg-rose-400/10 light:border-rose-300 light:bg-rose-50 p-8 text-center">
        <span className="text-3xl">📡</span>
        <h2 className="text-lg font-bold text-white light:text-slate-900">연결에 실패했습니다</h2>
        <button onClick={handleLeave} className="mt-2 rounded-full bg-sky-600 px-5 py-2 text-sm font-semibold text-white hover:bg-sky-500">
          다시 시도
        </button>
      </div>
    );
  }

  if (phase === "choose") {
    return withGuard(
      <RulebookGate
        gameId="santorini"
        icon="🏛️"
        title="산토리니"
        description={<p className="text-sm text-white/50 light:text-slate-500">에게해의 작은 섬, 일꾼을 한 칸 옮기고 한 층 지어요. 1층 → 2층 → 3층 → 돔! 내 일꾼이 3층 위로 올라서면 승리, 상대가 오르려는 3층엔 돔을 덮어 막아요. 🃏 신의 능력 10종(선택) · 2~3인 개인전 · 4인 2:2 팀전 · 빈자리는 AI 봇(Lv.1~10)이 채워요.</p>}
        actions={
          <div className="mt-2 flex w-full max-w-xs flex-col gap-2">
            <button
              onClick={() => {
                setIntent("create");
                practiceRef.current = false;
                setPhase("enter-name");
              }}
              className="w-full rounded-xl bg-sky-600 py-3 text-sm font-semibold text-white transition hover:bg-sky-500"
            >
              🏛️ 방 만들기
            </button>
            <button
              onClick={() => {
                setIntent("create");
                setTargetPlayerCount(2);
                practiceRef.current = true;
                setPhase("enter-name");
              }}
              className="w-full rounded-xl border border-sky-400/40 bg-sky-400/10 py-3 text-sm font-semibold text-sky-100 light:text-sky-800 transition hover:bg-sky-400/20"
            >
              🎯 봇과 바로 한 판
            </button>
            <button
              onClick={() => {
                setIntent("join");
                trackGameEvent("santorini", "invite_click");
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
      />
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
              className="rounded-lg border border-white/10 bg-white/5 light:border-slate-300 light:bg-white px-3 py-2 text-center text-lg font-semibold tracking-[0.3em] text-white light:text-slate-900 placeholder:text-white/20 light:placeholder:text-slate-400 focus:border-sky-400 focus:outline-none"
            />
          </label>
        )}
        {intent === "create" && (
          <label className="flex flex-col gap-1.5 text-sm text-white/70 light:text-slate-600">
            인원 수 ({MIN_PLAYERS}~{MAX_PLAYERS}명)
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setTargetPlayerCount((n) => Math.max(MIN_PLAYERS, n - 1))}
                className="h-8 w-8 rounded-full border border-white/15 light:border-slate-300 text-white/80 light:text-slate-700 hover:border-white/30 light:hover:border-slate-400"
              >
                −
              </button>
              <span className="w-8 text-center text-lg font-semibold text-white light:text-slate-900">{targetPlayerCount}</span>
              <button
                type="button"
                onClick={() => setTargetPlayerCount((n) => Math.min(MAX_PLAYERS, n + 1))}
                className="h-8 w-8 rounded-full border border-white/15 light:border-slate-300 text-white/80 light:text-slate-700 hover:border-white/30 light:hover:border-slate-400"
              >
                +
              </button>
            </div>
          </label>
        )}
        {intent === "create" && <RoomOptionsForm playerCount={targetPlayerCount} value={roomOptions} onChange={setRoomOptions} />}
        {formError && <p className="rounded-lg bg-rose-500/10 light:bg-rose-50 px-3 py-2 text-xs text-rose-300 light:text-rose-700">{formError}</p>}
        <div className="flex gap-2">
          <button onClick={() => setPhase("choose")} className="flex-1 rounded-xl border border-white/15 light:border-slate-300 py-2.5 text-sm text-white/70 light:text-slate-600 hover:border-white/30 light:hover:border-slate-400">
            뒤로
          </button>
          <button onClick={enterRoom} className="flex-1 rounded-xl bg-sky-600 py-2.5 text-sm font-semibold text-white hover:bg-sky-500">
            {intent === "create" ? "방 만들기" : "참여하기"}
          </button>
        </div>
      </div>
    );
  }

  const teamWaiting = knownTargetPlayerCount === 4;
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
            <OptionChips playerCount={knownTargetPlayerCount} options={normalizeOptions(isHost ? roomOptions : host?.options)} />
            {isHost && occupants.length + botSeats.length < knownTargetPlayerCount && (
              <FillEmptySeatsButton
                emptyCount={knownTargetPlayerCount - occupants.length - botSeats.length}
                onFill={fillEmptySeatsWithBots}
              />
            )}
            <div className="mt-2 flex flex-col gap-1.5">
              {Array.from({ length: knownTargetPlayerCount }, (_, seat) => {
                const occ = occupants.find((o) => o.seat === seat);
                const botIdx = botSeats.indexOf(seat);
                const isBot = botIdx >= 0;
                return (
                  <div key={seat} className="flex items-center justify-between gap-3 text-sm text-white/70 light:text-slate-600">
                    <span className="flex items-center gap-1.5">
                      {occ && <Avatar size={20} />}
                      <span style={{ color: SIDE_COLORS[teamWaiting ? seat % 2 : seat] }}>{SIDE_SHAPES[teamWaiting ? seat % 2 : seat]}</span>
                      {seat === mySeat ? "나" : `${seat + 1}번`}: {occ ? occ.name : isBot ? <BotSeatBadge label={botLabel(botIdx, botLevels[botIdx])} /> : <span className="text-white/50 light:text-slate-400">대기 중...</span>}
                    </span>
                    {isHost && seat !== mySeat && !occ && (isBot ? <RemoveBotButton onClick={() => removeBotAtSeat(seat)} /> : <AddBotButton onAddWithLevel={(level) => addBotAtSeat(seat, level)} />)}
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-white/55 light:text-slate-400">{knownTargetPlayerCount}명이 모이면 자동으로 게임이 시작됩니다. AI 봇으로도 채울 수 있어요.</p>
            {isHost && occupants.length + botSeats.length >= MIN_PLAYERS && occupants.length + botSeats.length < knownTargetPlayerCount && (
              <button onClick={sendGameStart} className="rounded-full bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500">
                지금 시작 ({occupants.length + botSeats.length}명)
              </button>
            )}
            <button onClick={() => setShowRulebook(true)} className="tap-44 rounded-full border border-white/10 light:border-slate-200 px-3 py-1 text-[11px] text-white/50 light:text-slate-500 hover:border-white/25 light:hover:border-slate-400">
              📖 룰북
            </button>
          </>
        )}
      </div>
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
        <SantoriniBoard
          state={gameState}
          viewerSeat={mySeat}
          names={names}
          connectedSeats={connectedSeats}
          isHost={isHost}
          onAction={handleAction}
          onGameEnd={handleGameEnd}
          onRulebook={() => setShowRulebook(true)}
        />
      </>
    );
  }

  if (phase === "post-game" && finalResult) {
    return withGuard(
      <div className="flex flex-col items-center gap-5 rounded-2xl border border-white/10 bg-white/[0.03] light:border-slate-200 light:bg-white/90 light:shadow-sm p-8 text-center">
        <span className="text-4xl">🏆</span>
        <p className="text-white/80 light:text-slate-700">
          {finalResult.winnerName}
          {finalResult.tied ? " 님 외 공동 우승으로 게임이 끝났어요." : " 님 우승으로 게임이 끝났어요."}
        </p>
        <div className="flex gap-2">
          <button onClick={handleLeave} className="rounded-xl border border-white/15 light:border-slate-300 px-4 py-2.5 text-sm text-white/70 light:text-slate-600 hover:border-white/30 light:hover:border-slate-400">
            나가기
          </button>
          <button onClick={handleRematch} className="rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-500">
            다시하기
          </button>
        </div>
      </div>
    );
  }

  return withGuard(null);
}

const OPT_BTN = "rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition";
const optClass = (on: boolean) =>
  `${OPT_BTN} ${on ? "border-sky-400 bg-sky-400/20 text-sky-100 light:text-sky-800" : "border-white/15 light:border-slate-300 text-white/60 light:text-slate-500 hover:border-white/30"}`;

/** Host-only room rules: god powers (off/random/draft) and the timer. */
function RoomOptionsForm({ playerCount, value, onChange }: { playerCount: number; value: Partial<SantoriniOptions>; onChange: (v: Partial<SantoriniOptions>) => void }) {
  const eff = normalizeOptions(value);
  const set = (patch: Partial<SantoriniOptions>) => onChange({ ...value, ...patch });
  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-white/10 light:border-slate-200 bg-black/20 light:bg-slate-50 p-3 text-sm text-white/70 light:text-slate-600">
      <div className="text-xs font-bold text-white/80 light:text-slate-700">🎛️ 판 규칙</div>
      {playerCount === 4 && <p className="text-[11px]">🤝 4인은 2:2 팀전 (1·3번 vs 2·4번) — 팀이 일꾼 2개를 같이 써요.</p>}
      {playerCount === 3 && <p className="text-[11px]">👥 3인은 각자 일꾼 2개 — 더 둘 수 없는 사람이 빠지고 나머지끼리 계속해요.</p>}
      <div className="flex flex-col gap-1">
        <span className="text-[11px]">신의 능력</span>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={optClass(eff.gods === "off")} onClick={() => set({ gods: "off" })}>📜 끔 (고전, 처음이라면)</button>
          <button type="button" className={optClass(eff.gods === "random")} onClick={() => set({ gods: "random" })}>🎲 무작위</button>
          <button type="button" className={optClass(eff.gods === "draft")} onClick={() => set({ gods: "draft" })}>🃏 드래프트 (골라 쓰기)</button>
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-[11px]">시간 제한 (이동 기준)</span>
        <div className="flex flex-wrap gap-1.5">
          {(["blitz", "normal", "relaxed"] as const).map((t) => (
            <button key={t} type="button" className={optClass(eff.timer === t)} onClick={() => set({ timer: t })}>
              {TIMER_INFO[t].label} {TIMER_INFO[t].move / 1000}초
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function OptionChips({ playerCount, options }: { playerCount: number; options: SantoriniOptions }) {
  const chips = [playerCount === 4 ? "🤝 2:2 팀전" : "👤 개인전", options.gods === "off" ? "📜 신 없음" : options.gods === "random" ? "🎲 신 무작위" : "🃏 신 드래프트", TIMER_INFO[options.timer].label];
  return (
    <div className="flex flex-wrap justify-center gap-1">
      {chips.map((c) => (
        <span key={c} className="rounded-full bg-white/10 light:bg-slate-100 px-2 py-0.5 text-[11px] text-white/70 light:text-slate-600">
          {c}
        </span>
      ))}
    </div>
  );
}
