"use client";

import { shareInvite } from "@/lib/site/shareInvite";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { RealtimeChannel, RealtimePresenceState } from "@supabase/supabase-js";
import { getSupabase } from "@/lib/supabase/client";
import { getDeviceId } from "@/lib/identity/deviceId";
import GameLeaveGuardModal from "@/components/GameLeaveGuardModal";
import { useGameLeaveGuard } from "@/hooks/useGameLeaveGuard";
import { useBackgroundResync } from "@/hooks/useBackgroundResync";
import { useActiveRoomListing } from "@/games/shared/room/useActiveRoomListing";
import { trackGameEvent } from "@/lib/analytics/gameEvents";
import { getSpotSound } from "./spotSound";
import RoomNicknameField, { type RoomIdentityValue } from "@/components/identity/RoomNicknameField";
import type { PlayableGameProps } from "@/games/types";
import {
  applyAction,
  botBonusFirstDelayMs,
  botScanDelayMs,
  BONUS_EXTRA_SECONDS,
  MAX_BONUS_ROUNDS,
  stageKind,
  BUILTIN_STAGE_POOL_SIZE,
  GALLERY_BONUS_KINDS,
  GALLERY_STAGE_POOL_SIZE,
  isSoloMatch,
  foundSpotCount,
  totalSpotCount,
  chooseHumanizedBotAction,
  computeRankings,
  computeTeamRankings,
  defaultTeamAssignment,
  DEFAULT_TIMER_SECONDS,
  MAX_PLAYERS,
  startGame,
  type EngineAction,
  type SeatIndex,
  type SpotDifferenceState,
  type StageSource,
  type TeamId,
} from "./engine";
import SpotDifferenceBoard from "./SpotDifferenceBoard";
import { nextRecentSceneIds } from "./themeScenes";
import { nextRecentPhotoIds } from "./photoPack";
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
import { v4 as uuid } from "uuid";
import type { ChatMessage, SendResult } from "@/lib/chat/types";
import { checkThrottle, recordSend, INITIAL_THROTTLE_STATE, type ThrottleState } from "@/lib/chat/throttle";
import { filterProfanity } from "@/lib/chat/profanity";
import { stripControlChars } from "@/lib/chat/sanitize";
import { loadRecentMessages, mergeHistoryIntoMessages, persistMessage } from "@/lib/chat/history";
import { formatBotTakeoverLog } from "@/lib/chat/systemLog";
import ChatDrawer from "@/components/chat/ChatDrawer";
import { selfResult } from "@/games/shared/selfResult";
import { spotDifferenceStatDetails } from "./stats";
import { withUniqueNames } from "@/games/shared/room/uniqueNames";
import { DESYNC_DIGEST_EVENT, desyncOnDigest, desyncSkipSyncAnswer, useDesyncGuard } from "@/games/shared/room/useDesyncGuard";
import { distinctSeatsFilled, reseatBots } from "@/games/shared/room/reseatBots";
import { cleanRoomCodeInput, generateRoomCode, isRoomCode } from "@/games/shared/room/roomCode";
import { acceptChatMessage } from "@/lib/chat/incoming";

/**
 * Pure system-log line formatter for the in-game chat system-log pilot (see
 * GameMeta.chatEnabled, PerudoGame.tsx/DalmutiGame.tsx) — takes an
 * already-resolved plain name + team label instead of importing engine.ts,
 * so the pure reducer stays untouched. e.g. "지수님이 (A팀) 틀린 곳을 찾았습니다"
 * for a `click` action that actually lands on an undiscovered spot — the
 * single most game-defining "correct guess" moment in Spot the Difference
 * (vs. a miss, which just locks that seat out for a moment).
 */
function formatSpotDifferenceFindLog(name: string, teamLabel: string, same = false): string {
  if (same) return `${name}님이 (${teamLabel}) 똑같은 그림을 골랐습니다 🔍`;
  return `${name}님이 (${teamLabel}) 틀린 곳을 찾았습니다`;
}

/**
 * Online-room multiplayer entry point, same lockstep pattern as every other
 * game here (NoThanksGame/AvalonGame/GridPokerGame): every connected client
 * independently computes the full `SpotDifferenceState` from a shared RNG
 * seed plus replayed `EngineAction`s broadcast over Supabase Realtime —
 * there is no server-authoritative engine.
 *
 * The one thing this game broadcasts that no other game here does is a
 * whole *image* (photo mode's uploaded picture, downscaled/compressed
 * client-side first) inside the one-time `game-start` payload — every
 * client then derives the identical diff-spot answer key and rendered
 * "modified" canvas purely from that image + the shared seed (see
 * engine.ts/PhotoStageCanvas.tsx), so nothing else needs to travel over the
 * wire. Known limitation: very large/detailed photos can exceed Supabase
 * Realtime's broadcast payload size after compression — see README.
 */

type Occupant = {
  deviceId: string;
  seat: SeatIndex;
  name: string;
  playerId?: string;
  isHost?: boolean;
  targetPlayerCount?: number;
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

type GameMode = "gallery" | "builtin" | "photo";

function getStoredSeat(code: string): number | null {
  const v = window.localStorage.getItem(`spot-difference-seat-${code}`);
  if (v === null) return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}

function storeSeat(code: string, seat: number) {
  window.localStorage.setItem(`spot-difference-seat-${code}`, String(seat));
}

// Per-device "recently played themes" deck — read by the host into the
// game-start payload (so every client orders stages identically), updated
// on every client when a builtin match starts. Best-effort: storage can be
// unavailable (private mode etc.), in which case we just skip the deck.
const RECENT_SCENES_KEY = "spot-difference-recent-scenes";
const RECENT_PHOTOS_KEY = "spot-difference-recent-photos";

function recentKeyFor(source: StageSource): string | null {
  return source.kind === "builtin" ? RECENT_SCENES_KEY : source.kind === "gallery" ? RECENT_PHOTOS_KEY : null;
}

function readRecentScenes(source: StageSource): string[] {
  const key = recentKeyFor(source);
  if (!key) return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function rememberScenes(source: StageSource, played: string[]) {
  const key = recentKeyFor(source);
  if (!key) return;
  const next = source.kind === "gallery" ? nextRecentPhotoIds : nextRecentSceneIds;
  try {
    window.localStorage.setItem(key, JSON.stringify(next(readRecentScenes(source), played)));
  } catch {
    // storage unavailable — the deck is a nicety, not required
  }
}

function randomSeed(): number {
  return Math.floor(Math.random() * 1_000_000_000);
}

const TIMER_PRESETS = [60, 90, 120, 180];
const STAGE_COUNT_PRESETS = [1, 2, 3, 4].filter((n) => n <= BUILTIN_STAGE_POOL_SIZE);
const GALLERY_STAGE_COUNT_PRESETS = [1, 2, 3, 5].filter((n) => n <= GALLERY_STAGE_POOL_SIZE);
const DIFF_COUNT_PRESETS = [5, 8, 10];
const BONUS_ROUND_PRESETS = [0, 1, 2, MAX_BONUS_ROUNDS];
const MAX_PHOTO_DIMENSION = 900;
const MAX_PHOTO_BYTES = 170_000;

/** Downscales + JPEG-compresses an uploaded photo entirely client-side, so the resulting data URL stays small enough to broadcast over Supabase Realtime. */
async function compressImageToDataUrl(file: File): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error("파일을 읽지 못했습니다."));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new window.Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("이미지를 불러오지 못했습니다."));
    el.src = rawDataUrl;
  });
  // Centre-crop to the board's 4:3 frame. Without it a portrait/square photo
  // was letterboxed by object-contain while clicks were measured against the
  // whole 4:3 panel — the hit circles drifted off the visible changes.
  const srcAspect = img.naturalWidth / img.naturalHeight;
  const cropW = srcAspect > 4 / 3 ? img.naturalHeight * (4 / 3) : img.naturalWidth;
  const cropH = srcAspect > 4 / 3 ? img.naturalHeight : img.naturalWidth * (3 / 4);
  const cropX = (img.naturalWidth - cropW) / 2;
  const cropY = (img.naturalHeight - cropH) / 2;
  const scale = Math.min(1, MAX_PHOTO_DIMENSION / Math.max(cropW, cropH));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(cropW * scale));
  canvas.height = Math.max(1, Math.round(cropH * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("이 브라우저는 이미지 편집을 지원하지 않습니다.");
  ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, canvas.width, canvas.height);

  let quality = 0.8;
  let out = canvas.toDataURL("image/jpeg", quality);
  while (out.length > MAX_PHOTO_BYTES * 1.4 && quality > 0.25) {
    quality -= 0.1;
    out = canvas.toDataURL("image/jpeg", quality);
  }
  return out;
}

export default function SpotDifferenceGame({ onComplete }: PlayableGameProps) {
  const [roomFromUrl] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("room");
  });

  const [phase, setPhase] = useState<Phase>(roomFromUrl ? "enter-name" : "choose");
  const [intent, setIntent] = useState<"create" | "join">(roomFromUrl ? "join" : "create");
  const [identity, setIdentity] = useState<RoomIdentityValue>({ name: "" });
  const [codeInput, setCodeInput] = useState(roomFromUrl ?? "");
  const [targetPlayerCount, setTargetPlayerCount] = useState(4);

  // Host-only room settings, carried into `startGame` via the `game-start`
  // broadcast payload — same "ref snapshot -> payload -> state field"
  // pattern documented in grid-poker/engine.ts's `TimerSettings`.
  const [mode, setMode] = useState<GameMode>("gallery");
  // 🙋 혼자 하기: a 1-seat room (still the same Realtime channel, so the whole
  // start/replay path is shared) that starts as soon as the host is in.
  const [solo, setSolo] = useState(false);
  const [stageCount, setStageCount] = useState(1);
  const [diffCount, setDiffCount] = useState(5);
  const [bonusRounds, setBonusRounds] = useState(2);
  const [timerSeconds, setTimerSeconds] = useState(DEFAULT_TIMER_SECONDS);
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [mySeat, setMySeat] = useState<SeatIndex | null>(null);
  const [myName, setMyName] = useState("");
  const [myPlayerId, setMyPlayerId] = useState<string | undefined>(undefined);
  const [occupants, setOccupants] = useState<Occupant[]>([]);
  const [gameState, setGameState] = useState<SpotDifferenceState | null>(null);
  const [finalResult, setFinalResult] = useState<{ tied: boolean; winningTeam: TeamId; solo?: { cleared: boolean; found: number; total: number } } | null>(null);
  // Room chat + in-game system log (see GameMeta.chatEnabled, piloted in
  // PerudoGame.tsx/DalmutiGame.tsx). Shares this component's own room
  // channel instead of opening a second Realtime subscription.
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatCooldownUntil, setChatCooldownUntil] = useState<number | null>(null);
  const chatThrottleRef = useRef<ThrottleState>(INITIAL_THROTTLE_STATE);
  // Seats currently played by an AI bot instead of a human — host-controlled
  // (ARCHITECTURE.md §7), broadcast via "bot-roster" so every client renders
  // the same lobby/board without a server. `botLevels[i]` is the Level 1–10
  // difficulty for `botSeats[i]` (parallel arrays, same index). This game's
  // free-for-all real-time clicking (no single "active seat") can't use the
  // shared `useBotAutoplay` hook — see the custom per-bot-seat timer effect
  // below instead (engine.ts's bot-support module doc explains why).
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

  // Mid-game "seat disconnected → AI bot" — see botTakeover.ts for the
  // vote/conversion state machine this mirrors (same wiring as
  // DalmutiGame.tsx/CoyoteGame.tsx). Unlike every turn-based game here, this
  // one has no single "current actor" to time out (every seat can click at
  // any moment — see the per-bot-seat timer effect below), so only the
  // "disconnected" trigger applies; there's no well-defined "idle" decision
  // to watch for a stuck seat.
  const [botTakeover, setBotTakeover] = useState<BotTakeoverState>(INITIAL_BOT_TAKEOVER_STATE);
  const botTakeoverRef = useRef<BotTakeoverState>(INITIAL_BOT_TAKEOVER_STATE);
  function applyBotTakeoverEvent(event: BotTakeoverEvent) {
    const next = reduceBotTakeover(botTakeoverRef.current, event);
    botTakeoverRef.current = next;
    setBotTakeover(next);
  }
  // A vote this client has already dismissed without voting — re-shown if a
  // *different* vote (different seat or restarted timer) comes in.
  const [dismissedVoteKey, setDismissedVoteKey] = useState<string | null>(null);
  const phaseRef = useRef<Phase>(phase);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const channelRef = useRef<RealtimeChannel | null>(null);
  // Shared by the initial post-subscribe sync and `useBackgroundResync`
  // (below) — see that hook's doc comment for why the `state !== "joined"`
  // check is enough of a fallback even though realtime-js's own reconnect
  // logic already covers the common case.
  function requestStateSync() {
    const channel = channelRef.current;
    if (!channel) return;
    if (channel.state !== "joined") channel.subscribe();
    channel.send({ type: "broadcast", event: "state-request", payload: {} });
  }
  const startSentRef = useRef(false);
  const playerCountRef = useRef(targetPlayerCount);
  const sourceRef = useRef<StageSource>({ kind: "builtin" });
  const stageCountRef = useRef(stageCount);
  const diffCountRef = useRef(diffCount);
  const bonusRoundsRef = useRef(bonusRounds);
  const timerSecondsRef = useRef(timerSeconds);
  const isHost = intent === "create";
  // Host broadcasts a digest of its settled state; a drifted client pulls the host's copy back.
  useDesyncGuard({ channelRef, state: gameState, isHost, active: phase === "playing" });

  const gameStateRef = useRef<SpotDifferenceState | null>(null);
  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);

  // Kept in sync so the `game-action` broadcast handler (registered once,
  // inside the channel-setup effect below) can resolve a seat to its display
  // name for the system log without closing over a stale value.
  const namesRef = useRef<Record<SeatIndex, string>>({});

  // Read inside the channel-setup effect's broadcast handlers (registered
  // once, doesn't re-run on every `occupants` change) to avoid closing over
  // a stale snapshot — same reasoning as `gameStateRef`/`botSeatsRef`.
  const occupantsRef = useRef<Occupant[]>([]);
  useEffect(() => {
    occupantsRef.current = occupants;
  }, [occupants]);

  useEffect(() => {
    // Detective waltz (spotSound.ts) replaces the shared soundEngine's tension loop for this game.
    if (phase !== "playing") return;
    getSpotSound().setBgmWanted(true);
    return () => getSpotSound().setBgmWanted(false);
  }, [phase]);

  async function handlePhotoSelected(file: File | undefined) {
    if (!file) return;
    setPhotoError(null);
    setPhotoBusy(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setPhotoDataUrl(dataUrl);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : "사진을 처리하지 못했습니다.");
    } finally {
      setPhotoBusy(false);
    }
  }

  function enterRoom() {
    setFormError(null);
    getSpotSound().unlock();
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
    if (intent === "create" && mode === "photo" && !photoDataUrl) {
      setFormError("먼저 사진을 업로드해주세요.");
      return;
    }
    playerCountRef.current = intent === "create" && solo ? 1 : targetPlayerCount;
    sourceRef.current =
      mode === "photo" && photoDataUrl ? { kind: "photo", imageDataUrl: photoDataUrl } : mode === "gallery" ? { kind: "gallery" } : { kind: "builtin" };
    stageCountRef.current = stageCount;
    diffCountRef.current = diffCount;
    bonusRoundsRef.current = mode === "builtin" ? bonusRounds : mode === "gallery" ? Math.min(bonusRounds, GALLERY_BONUS_KINDS.length) : 0;
    timerSecondsRef.current = timerSeconds;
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
    const channel = supabase.channel(`spot-difference-room-${roomCode}`, {
      config: { broadcast: { self: true }, presence: { key: deviceId } },
    });
    channelRef.current = channel;
    startSentRef.current = false;

    const chatChannel = `room:spot-difference:${roomCode}`;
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
      const source = (payload?.source as StageSource | undefined) ?? { kind: "builtin" };
      const stageCountPayload = payload?.stageCount as number | undefined;
      const diffCountPayload = payload?.diffCount as number | undefined;
      const bonusRoundsPayload = (payload?.bonusRounds as number | undefined) ?? 0;
      const timerSecondsPayload = payload?.timerSeconds as number | undefined;
      const roster = (payload?.botSeats as SeatIndex[] | undefined) ?? [];
      const levels = (payload?.botLevels as BotLevel[] | undefined) ?? [];
      playerCountRef.current = playerCount;
      sourceRef.current = source;
      stageCountRef.current = stageCountPayload ?? 1;
      diffCountRef.current = diffCountPayload ?? 5;
      bonusRoundsRef.current = bonusRoundsPayload;
      timerSecondsRef.current = timerSecondsPayload ?? DEFAULT_TIMER_SECONDS;
      botSeatsRef.current = roster;
      setBotSeats(roster);
      botLevelsRef.current = levels;
      setBotLevels(levels);
      // A rematch is a fresh game — any takeover from the previous round
      // shouldn't silently carry a seat's control into this one.
      botTakeoverRef.current = INITIAL_BOT_TAKEOVER_STATE;
      setBotTakeover(INITIAL_BOT_TAKEOVER_STATE);
      const recentSceneIds = (payload?.recentSceneIds as string[] | undefined) ?? [];
      const started = startGame(playerCount, seed, {
        source,
        stageCount: stageCountPayload,
        recentSceneIds,
        diffCount: diffCountPayload,
        bonusRounds: bonusRoundsPayload,
        timerSeconds: timerSecondsPayload,
      });
      rememberScenes(source, started.builtinSceneIds);
      setGameState(started);
      setFinalResult(null);
      setPhase("playing");
    });

    channel.on("broadcast", { event: "game-action" }, ({ payload }) => {
      const action = payload?.action as EngineAction;
      const prevState = gameStateRef.current;
      // System-log pilot (see GameMeta.chatEnabled): every connected client
      // derives the same human-readable line independently from comparing
      // the pre/post-action state — no change to the pure reducer in
      // engine.ts. A `click` only counts as the headline "found a
      // difference" event when it actually increases the total found-spot
      // count (a miss or a redundant re-click of an already-found spot
      // leaves that total unchanged) — same distinction `click()` itself
      // makes internally. Deliberately not persisted to `chat_messages`
      // (unlike user messages), since every client would otherwise write a
      // duplicate row, and it's trivially re-derivable from the replayed
      // action log anyway.
      if ((action.type === "click" || action.type === "pick") && prevState) {
        const nextState = applyAction(prevState, action);
        const countFound = (s: SpotDifferenceState) => s.stages.reduce((sum, stage) => sum + Object.keys(stage.foundBy).length, 0);
        if (countFound(nextState) > countFound(prevState)) {
          const team = prevState.teamOf[action.seat];
          setChatMessages((prev) => [
            ...prev,
            {
              id: uuid(),
              channel: chatChannel,
              deviceId: "system",
              senderName: "시스템",
              body: formatSpotDifferenceFindLog(namesRef.current[action.seat] ?? "상대", team === "A" ? "A팀" : "B팀", action.type === "pick"),
              type: "SYSTEM",
              createdAt: new Date().toISOString(),
            },
          ]);
        }
        setGameState(nextState);
        return;
      }
      setGameState((prev) => (prev ? applyAction(prev, action) : prev));
    });

    // Host-authoritative AI bot roster — broadcast whenever the host
    // adds/removes a bot seat in the waiting room, so every client renders
    // the same lobby/board without a server.
    channel.on("broadcast", { event: "bot-roster" }, ({ payload }) => {
      const roster = (payload?.botSeats as SeatIndex[] | undefined) ?? [];
      const levels = (payload?.botLevels as BotLevel[] | undefined) ?? [];
      botSeatsRef.current = roster;
      setBotSeats(roster);
      botLevelsRef.current = levels;
      setBotLevels(levels);
    });

    // Bot-takeover vote/conversion — see botTakeover.ts. Every client
    // replays the identical event stream through the same pure reducer; a
    // client whose own `vote-cast` (including its own) just crossed the
    // majority threshold is the one that fires `convert`.
    channel.on("broadcast", { event: "bot-takeover-event" }, ({ payload }) => {
      const event = payload?.event as BotTakeoverEvent | undefined;
      if (!event) return;
      if (event.type === "convert") {
        const vote = botTakeoverRef.current.votes[event.seatKey];
        if (vote) {
          setChatMessages((prev) => [
            ...prev,
            {
              id: uuid(),
              channel: chatChannel,
              deviceId: "system",
              senderName: "시스템",
              body: formatBotTakeoverLog(vote.originalName),
              type: "SYSTEM",
              createdAt: new Date().toISOString(),
            },
          ]);
        }
      }
      applyBotTakeoverEvent(event);
      if (event.type !== "vote-cast") return;
      const vote = botTakeoverRef.current.votes[event.seatKey];
      if (!vote) return; // already converted/cancelled by a faster broadcast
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
          payload: {
            state: gameStateRef.current,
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
      const state = payload?.state as SpotDifferenceState | undefined;
      if (!state) return;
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

    // Real disconnect (tab closed, network dropped, or an explicit leave) —
    // fires identically on every connected client (Supabase Presence is
    // server-synced, not local-only), so whichever seat(s) left are known to
    // everyone at once. Only kicks off a takeover vote mid-game, for a seat
    // that isn't already a bot; `leftPresences` still carries the leaving
    // occupant's `playerId`/`name` even though they're already gone from
    // `presenceState()` by the time anyone could look them up again.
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
    const taken = new Set([
      ...occupants.filter((o) => o.deviceId !== deviceId).map((o) => o.seat),
      ...botSeatsRef.current,
    ]);
    let next = 0;
    while (taken.has(next)) next++;
    storeSeat(roomCode, next);
    setMySeat(next);
    channelRef.current?.track({
      deviceId,
      seat: next,
      name: myName,
      playerId: myPlayerId,
      ...(isHost ? { isHost: true, targetPlayerCount: playerCountRef.current } : {}),
    } satisfies Occupant);
  }, [occupants, mySeat, phase, deviceId, roomCode, myName, myPlayerId, isHost]);

  function sendGameStart() {
    startSentRef.current = true;
    channelRef.current?.send({
      type: "broadcast",
      event: "game-start",
      payload: {
        seed: randomSeed(),
        recentSceneIds: readRecentScenes(sourceRef.current),
        playerCount: playerCountRef.current,
        source: sourceRef.current,
        stageCount: stageCountRef.current,
        diffCount: diffCountRef.current,
        bonusRounds: bonusRoundsRef.current,
        timerSeconds: timerSecondsRef.current,
        botSeats: botSeatsRef.current,
        botLevels: botLevelsRef.current,
      },
    });
  }

  // A seat counts as "filled" whether it's a connected human or a bot the host added.
  useEffect(() => {
    if (phase !== "waiting" || !isHost || startSentRef.current) return;
    if (distinctSeatsFilled(occupants.map((o) => o.seat), botSeats, knownTargetPlayerCount)) {
      sendGameStart();
    }
  }, [occupants, botSeats, phase, knownTargetPlayerCount, isHost]);

  // Host-only: fill/empty an empty seat with an AI bot (ARCHITECTURE.md §7).
  // Only ever offered for a seat with no connected human — a real player is
  // never forcibly replaced. If a human later claims a seat a bot was
  // occupying, the eviction logic below automatically drops the bot.
  function addBotAtSeat(seat: SeatIndex, level: BotLevel) {
    if (!isHost) return;
    if (botSeatsRef.current.includes(seat) || occupants.some((o) => o.seat === seat)) return;
    const nextSeats = [...botSeatsRef.current, seat];
    const nextLevels = [...botLevelsRef.current, level];
    botSeatsRef.current = nextSeats;
    setBotSeats(nextSeats);
    botLevelsRef.current = nextLevels;
    setBotLevels(nextLevels);
    channelRef.current?.send({ type: "broadcast", event: "bot-roster", payload: { botSeats: nextSeats, botLevels: nextLevels } });
  }

  // Host-only: fill every currently-empty seat with a bot of one chosen
  // level in a single click (same "bot-roster" broadcast as `addBotAtSeat`,
  // just with every empty seat appended at once instead of one).
  function fillEmptySeatsWithBots(level: BotLevel) {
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
  }

  function removeBotAtSeat(seat: SeatIndex) {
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
  }

  // A human physically claiming a seat always wins over a bot placeholder —
  // derived during render (not an effect), same "compare and setState during
  // render" pattern the seat-conflict self-heal above uses.
  if (isHost && botSeats.length > 0) {
    const reseat = reseatBots(botSeats, occupants.map((o) => o.seat), knownTargetPlayerCount, phase === "waiting");
    const keepIdx = reseat.from;
    if (reseat.changed) {
      setBotSeats(reseat.seats);
      setBotLevels(keepIdx.map((i) => botLevels[i]));
    }
  }

  function handleAction(action: EngineAction) {
    channelRef.current?.send({ type: "broadcast", event: "game-action", payload: { action } });
  }

  function sendChatMessage(rawBody: string): SendResult {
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
      channel: `room:spot-difference:${roomCode}`,
      deviceId,
      // the roster label (withUniqueNames), so a shared nickname reads "상어 2" in chat too
      senderName: occupantsRef.current.find((o) => o.deviceId === deviceId)?.name || myName || "게스트",
      body: clean,
      type: "USER",
      createdAt: new Date(now).toISOString(),
    };
    channelRef.current?.send({ type: "broadcast", event: "chat-message", payload: { message } });
    void persistMessage(message);
    return { ok: true };
  }

  // Seats a takeover vote has actually converted — unioned with the lobby
  // `botSeats` roster below wherever bot-seat membership matters (the
  // per-seat timer effect, occupancy, display). Depending on a stable,
  // content-derived string key (rather than the whole `botTakeover` object)
  // means this only produces a new reference when the *set of taken-over
  // seats* itself actually changes — see DalmutiGame.tsx's 2026-09-03
  // freeze-fix comment for why that matters elsewhere; here it just avoids
  // needlessly re-running the timer effect below on an unrelated seat's vote.
  const takeoverSeatKey = Object.keys(botTakeover.takeovers).sort().join(",");
  const takeoverSeats = useMemo(
    () => (takeoverSeatKey ? (takeoverSeatKey.split(",").map(Number) as SeatIndex[]) : []),
    [takeoverSeatKey],
  );
  const allBotSeats = useMemo(() => [...botSeats, ...takeoverSeats], [botSeats, takeoverSeats]);

  // Real-time free-for-all: there's no single "active seat", so the shared
  // `useBotAutoplay` hook (built around one pending decision at a time)
  // doesn't fit — see engine.ts's bot-support module doc. Instead, every bot
  // seat (lobby-added or takeover-converted) gets its own independent
  // repeating timer (host-only) paced like a human scanning the picture:
  // a longer first-find delay per stage, shorter scans between finds, and
  // an extra stun pause after a wrong click (engine.ts `BOT_PACING`).
  useEffect(() => {
    if (!isHost || phase !== "playing" || allBotSeats.length === 0) return;
    const timers: number[] = [];
    let cancelled = false;

    allBotSeats.forEach((seat) => {
      // A takeover seat has no per-seat lobby-chosen level (it was human-
      // controlled until now) — fall back to the room's default level.
      const idx = botSeats.indexOf(seat);
      const level = idx >= 0 ? (botLevels[idx] ?? DEFAULT_BOT_LEVEL) : DEFAULT_BOT_LEVEL;
      // Stage whose "first find" scan this bot already sat through — a new
      // stage (or a fresh effect run) restarts with the long first-find delay.
      let scannedStage = -1;
      const schedule = (extraMs: number) => {
        if (cancelled || gameStateRef.current?.phase !== "playing") return;
        const stageIdx = gameStateRef.current.currentStageIndex;
        const firstOfStage = scannedStage !== stageIdx;
        scannedStage = stageIdx;
        const bonusMs = firstOfStage ? botBonusFirstDelayMs(stageKind(gameStateRef.current.stages[stageIdx])) : 0;
        timers.push(window.setTimeout(tick, extraMs + bonusMs + botScanDelayMs(level, firstOfStage)));
      };
      const tick = () => {
        if (cancelled) return;
        const state = gameStateRef.current;
        if (!state || state.phase !== "playing") return;
        if (state.currentStageIndex !== scannedStage) {
          // Stage advanced while this bot was mid-scan — start the new picture from scratch.
          schedule(0);
          return;
        }
        const decision = chooseHumanizedBotAction(state, seat, level);
        if (!decision) {
          // Locked out or nothing left right now — glance again shortly.
          timers.push(window.setTimeout(tick, 400));
          return;
        }
        handleAction(decision.action);
        schedule(decision.kind === "miss" ? decision.stunMs : 0);
      };
      schedule(0);
    });

    return () => {
      cancelled = true;
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [isHost, phase, allBotSeats, botSeats, botLevels]);

  function castTakeoverVote(seatKey: string) {
    channelRef.current?.send({ type: "broadcast", event: "bot-takeover-event", payload: { event: { type: "vote-cast", seatKey, voterDeviceId: deviceId } } });
  }
  // Unified "yes" affordance — the vote target proving presence cancels the
  // pending vote; the same button after the seat has already converted
  // instead reclaims control.
  function proveStillHereOrReclaim(seatKey: string) {
    const type = isSeatTakenOver(botTakeover, seatKey) ? "reclaim" : "vote-cancel";
    channelRef.current?.send({ type: "broadcast", event: "bot-takeover-event", payload: { event: { type, seatKey } } });
  }

  // Other real, non-bot occupants besides `seat` — the eligible-voter
  // denominator for that seat's vote.
  function eligibleVoterCountFor(seatKey: string): number {
    const takenOverSeats = new Set(Object.keys(botTakeover.takeovers).map(Number));
    return occupants.filter((o) => o.seat !== Number(seatKey) && !botSeats.includes(o.seat) && !takenOverSeats.has(o.seat)).length;
  }

  const ids: Record<SeatIndex, string> = useMemo(() => {
    const map: Record<SeatIndex, string> = {};
    const count = gameState?.playerCount ?? knownTargetPlayerCount;
    for (let seat = 0; seat < count; seat++) {
      const occ = occupants.find((o) => o.seat === seat);
      // A takeover seat's `originalUserId` must win over the live occupant
      // lookup — a real disconnect means `occ` is undefined here.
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

  const connectedSeats = useMemo(
    () => new Set([...occupants.map((o) => o.seat), ...botSeats, ...takeoverSeats]),
    [occupants, botSeats, takeoverSeats],
  );
  const previewTeamOf = useMemo(() => defaultTeamAssignment(knownTargetPlayerCount), [knownTargetPlayerCount]);

  function handleGameEnd() {
    if (!gameState || gameState.phase !== "gameOver") return;
    const rankings = computeRankings(gameState);
    const teamRanks = computeTeamRankings(gameState);
    const winningTeam = teamRanks[0].team;
    const tied = teamRanks.filter((r) => r.rank === 1).length > 1;
    onComplete({
      rankings: rankings.map((r) => ({ playerId: ids[r.seat], rank: r.rank })),
      self: selfResult(mySeat, rankings, { takeovers: botTakeover.takeovers, botSeats, botLevels }, (seat, rank) =>
        spotDifferenceStatDetails(
          gameState,
          seat,
          rank,
          botSeats.flatMap((s, i) => (gameState.teamOf[s] !== gameState.teamOf[seat] ? [botLevels[i]] : [])),
        ),
      ),
      finishedAt: new Date().toISOString(),
    });
    const found = foundSpotCount(gameState);
    const total = totalSpotCount(gameState);
    setFinalResult({ tied, winningTeam, ...(isSoloMatch(gameState) ? { solo: { cleared: found >= total, found, total } } : {}) });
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
    setPhotoDataUrl(null);
    setPhotoError(null);
    setSolo(false);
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
    setPhase("choose");
  }

  const shareUrl =
    typeof window !== "undefined" && roomCode
      ? `${window.location.origin}${window.location.pathname}?room=${roomCode}`
      : "";

  const { exitConfirmOpen, cancelExit, confirmExit } = useGameLeaveGuard(roomCode !== null, handleLeave);
  useBackgroundResync(roomCode !== null, requestStateSync);
  // Desktop lobby dashboard "실시간 활성 대기실" panel (src/app/page.tsx) —
  // best-effort, see useActiveRoomListing.ts.
  useActiveRoomListing({
    gameId: "spot-difference",
    roomCode,
    isHost,
    // A solo run is never a joinable room — keep it off the lobby's live-room list.
    isWaiting: phase === "waiting" && !(isHost && solo),
    isPlaying: phase === "playing",
    hostName: myName,
    playerCount: occupants.length,
    botCount: botSeats.length,
    occupants,
    maxPlayers: knownTargetPlayerCount,
  });

  // Mobile back-gesture / browser back-button exit guard, and mobile
  // background-tab resync — both shared across every online game; see
  // `useGameLeaveGuard` / `useBackgroundResync` for the full explanation.
  function withGuard(node: ReactNode) {
    return (
      <>
        {node}
        <GameLeaveGuardModal open={exitConfirmOpen} onCancel={cancelExit} onConfirm={confirmExit} />
      </>
    );
  }

  if (phase === "supabase-missing") {
    return withGuard(
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-8 text-center light:border-amber-400/40 light:bg-amber-50 light:shadow-sm">
        <span className="text-3xl">⚠️</span>
        <h2 className="text-lg font-bold text-white light:text-slate-900">온라인 대전을 사용할 수 없어요</h2>
        <p className="max-w-sm text-sm text-amber-100/80 light:text-amber-700">
          틀린 그림 찾기는 실시간 온라인 대전 전용이라 Supabase 설정이 필요합니다.
          <code className="mx-1 rounded bg-black/30 px-1.5 py-0.5 text-xs light:bg-slate-200 light:text-slate-700">.env.local</code>
          에 <code className="rounded bg-black/30 px-1.5 py-0.5 text-xs light:bg-slate-200 light:text-slate-700">NEXT_PUBLIC_SUPABASE_URL</code> /
          <code className="mx-1 rounded bg-black/30 px-1.5 py-0.5 text-xs light:bg-slate-200 light:text-slate-700">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>
          를 채워주세요 (README 참고).
        </p>
      </div>
    );
  }

  if (phase === "room-full") {
    return withGuard(
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-rose-400/30 bg-rose-400/10 p-8 text-center light:border-rose-300 light:bg-rose-50 light:shadow-sm">
        <span className="text-3xl">🚫</span>
        <h2 className="text-lg font-bold text-white light:text-slate-900">이미 다른 사람이 참여 중인 방이에요</h2>
        <p className="text-sm text-rose-100/80 light:text-rose-700">코드를 다시 확인하거나 새로운 방을 만들어보세요.</p>
        <button
          onClick={handleLeave}
          className="mt-2 rounded-full bg-fuchsia-600 px-5 py-2 text-sm font-semibold text-white hover:bg-fuchsia-500"
        >
          처음으로
        </button>
      </div>
    );
  }

  if (phase === "channel-error") {
    return withGuard(
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-rose-400/30 bg-rose-400/10 p-8 text-center light:border-rose-300 light:bg-rose-50 light:shadow-sm">
        <span className="text-3xl">📡</span>
        <h2 className="text-lg font-bold text-white light:text-slate-900">연결에 실패했습니다</h2>
        <button
          onClick={handleLeave}
          className="mt-2 rounded-full bg-fuchsia-600 px-5 py-2 text-sm font-semibold text-white hover:bg-fuchsia-500"
        >
          다시 시도
        </button>
      </div>
    );
  }

  if (phase === "choose") {
    return withGuard(
      <RulebookGate
        gameId="spot-difference"
        icon="🔍"
        title="틀린 그림 찾기 온라인 대전"
        description={
          <p className="text-sm text-white/50 light:text-slate-500">
            혼자 제한 시간에 도전하거나, 2~{MAX_PLAYERS}명이 두 팀으로 나뉘어 실시간으로 함께 찾아요. 📷 실사 사진 {GALLERY_STAGE_POOL_SIZE}장 · 🖼️ 그림 {BUILTIN_STAGE_POOL_SIZE}장.
          </p>
        }
        actions={
          <div className="mt-2 flex w-full max-w-xs flex-col gap-2">
            <button
              onClick={() => {
                setIntent("create");
                setSolo(true);
                setPhase("enter-name");
              }}
              className="w-full rounded-xl bg-gradient-to-r from-fuchsia-600 to-violet-600 py-3 text-sm font-semibold text-white transition hover:from-fuchsia-500 hover:to-violet-500"
            >
              🙋 혼자 하기
            </button>
            <button
              onClick={() => {
                setIntent("create");
                setSolo(false);
                setPhase("enter-name");
              }}
              className="w-full rounded-xl border border-fuchsia-400/50 bg-fuchsia-500/10 py-3 text-sm font-semibold text-fuchsia-100 transition hover:bg-fuchsia-500/20 light:border-fuchsia-400 light:bg-fuchsia-50 light:text-fuchsia-700"
            >
              🎲 방 만들기 (함께 하기)
            </button>
            <button
              onClick={() => {
                setIntent("join");
                setSolo(false);
                trackGameEvent("spot-difference", "invite_click");
                setPhase("enter-name");
              }}
              className="w-full rounded-xl border border-white/15 py-3 text-sm font-semibold text-white/80 transition hover:border-white/30 light:border-slate-300 light:text-slate-700 light:hover:border-slate-400"
            >
              🔑 초대 코드로 참여
            </button>
          </div>
        }
      />
    );
  }

  if (phase === "enter-name") {
    return withGuard(
      <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-6 light:border-slate-200 light:bg-white light:shadow-sm">
        <h2 className="text-base font-bold text-white light:text-slate-900">{intent === "join" ? "초대 코드로 참여" : solo ? "🙋 혼자 하기" : "방 만들기"}</h2>
        {intent === "create" && solo && (
          <p className="-mt-2 text-xs text-white/50 light:text-slate-500">제한 시간 안에 모든 스테이지의 틀린 곳을 찾으면 클리어! 힌트 2번, 오답은 2초 잠금.</p>
        )}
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
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-center text-lg font-semibold tracking-[0.3em] text-white placeholder:text-white/20 focus:border-fuchsia-400 focus:outline-none light:border-slate-300 light:bg-slate-100 light:text-slate-900 light:placeholder:text-slate-400"
            />
          </label>
        )}
        {intent === "create" && (
          <>
            {!solo && (
            <label className="flex flex-col gap-1.5 text-sm text-white/70 light:text-slate-600">
              인원 수 (2~{MAX_PLAYERS}명, 팀은 자동으로 절반씩 나뉩니다)
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setTargetPlayerCount((n) => Math.max(2, n - 1))}
                  className="h-8 w-8 rounded-full border border-white/15 text-white/80 hover:border-white/30 light:border-slate-300 light:text-slate-700 light:hover:border-slate-400"
                >
                  −
                </button>
                <span className="w-8 text-center text-lg font-semibold text-white light:text-slate-900">{targetPlayerCount}</span>
                <button
                  type="button"
                  onClick={() => setTargetPlayerCount((n) => Math.min(MAX_PLAYERS, n + 1))}
                  className="h-8 w-8 rounded-full border border-white/15 text-white/80 hover:border-white/30 light:border-slate-300 light:text-slate-700 light:hover:border-slate-400"
                >
                  +
                </button>
              </div>
            </label>
            )}

            <div className="flex flex-col gap-1.5 text-sm text-white/70 light:text-slate-600">
              게임 모드
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => setMode("gallery")}
                  className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                    mode === "gallery"
                      ? "border-fuchsia-400/60 bg-fuchsia-400/10 text-fuchsia-100 light:border-fuchsia-500 light:bg-fuchsia-50 light:text-fuchsia-700"
                      : "border-white/15 text-white/60 hover:border-white/30 light:border-slate-300 light:text-slate-500 light:hover:border-slate-400"
                  }`}
                >
                  <p className="font-semibold">📷 실사 사진</p>
                  <p className="text-white/50 light:text-slate-500">시장·항구·도서관 등 {GALLERY_STAGE_POOL_SIZE}장, 자연스럽게 합성된 차이</p>
                </button>
                <button
                  type="button"
                  onClick={() => setMode("builtin")}
                  className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                    mode === "builtin"
                      ? "border-fuchsia-400/60 bg-fuchsia-400/10 text-fuchsia-100 light:border-fuchsia-500 light:bg-fuchsia-50 light:text-fuchsia-700"
                      : "border-white/15 text-white/60 hover:border-white/30 light:border-slate-300 light:text-slate-500 light:hover:border-slate-400"
                  }`}
                >
                  <p className="font-semibold">🖼️ 그림 스테이지</p>
                  <p className="text-white/50 light:text-slate-500">일러스트 {BUILTIN_STAGE_POOL_SIZE}장 + 같은 그림 찾기</p>
                </button>
                <button
                  type="button"
                  onClick={() => setMode("photo")}
                  className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                    mode === "photo"
                      ? "border-fuchsia-400/60 bg-fuchsia-400/10 text-fuchsia-100 light:border-fuchsia-500 light:bg-fuchsia-50 light:text-fuchsia-700"
                      : "border-white/15 text-white/60 hover:border-white/30 light:border-slate-300 light:text-slate-500 light:hover:border-slate-400"
                  }`}
                >
                  <p className="font-semibold">📸 내 사진으로 게임하기</p>
                  <p className="text-white/50 light:text-slate-500">직접 업로드한 사진을 자동 변형</p>
                </button>
              </div>
            </div>

            {mode !== "photo" && (
              <label className="flex flex-col gap-1.5 text-sm text-white/70 light:text-slate-600">
                스테이지 수 (스테이지당 차이 5개)
                <div className="flex gap-1.5">
                  {(mode === "gallery" ? GALLERY_STAGE_COUNT_PRESETS : STAGE_COUNT_PRESETS).map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setStageCount(n)}
                      className={`tap-44 rounded-full border px-3 py-1 text-xs transition ${
                        stageCount === n
                          ? "border-fuchsia-400/60 bg-fuchsia-400/15 text-fuchsia-200 light:border-fuchsia-500 light:bg-fuchsia-50 light:text-fuchsia-700"
                          : "border-white/15 text-white/60 hover:border-white/30 light:border-slate-300 light:text-slate-500 light:hover:border-slate-400"
                      }`}
                    >
                      {n}스테이지
                    </button>
                  ))}
                </div>
              </label>
            )}

            {mode !== "photo" && (
              <label className="flex flex-col gap-1.5 text-sm text-white/70 light:text-slate-600">
                🎁 보너스 라운드
                <div className="flex flex-wrap gap-1.5">
                  {BONUS_ROUND_PRESETS.filter((n) => mode === "builtin" || n <= GALLERY_BONUS_KINDS.length).map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setBonusRounds(n)}
                      className={`tap-44 rounded-full border px-3 py-1 text-xs transition ${
                        bonusRounds === n
                          ? "border-amber-400/60 bg-amber-400/15 text-amber-200 light:border-amber-500 light:bg-amber-50 light:text-amber-700"
                          : "border-white/15 text-white/60 hover:border-white/30 light:border-slate-300 light:text-slate-500 light:hover:border-slate-400"
                      }`}
                    >
                      {n === 0 ? "없음" : `${n}판`}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] text-white/55 light:text-slate-500">
                  🪞 대칭 거울 · 🧠 기억력 · 🌫️ 흐려지는 그림{mode === "builtin" ? " · 🔍 같은 그림 찾기" : ""} 중 무작위 (서로 다른 종류). 스테이지 사이사이에 끼고, 점수 2~3배 · 판마다 제한 시간 +{BONUS_EXTRA_SECONDS}초
                </span>
              </label>
            )}

            {mode === "photo" && (
              <div className="flex flex-col gap-1.5 text-sm text-white/70 light:text-slate-600">
                사진 업로드 (가운데를 4:3으로 잘라서 써요)
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handlePhotoSelected(e.target.files?.[0])}
                  className="text-xs text-white/60 file:mr-3 file:rounded-full file:border-0 file:bg-fuchsia-600 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-fuchsia-500 light:text-slate-500"
                />
                {photoBusy && <p className="text-xs text-white/55 light:text-slate-500">사진 처리 중...</p>}
                {photoError && <p className="text-xs text-rose-300 light:text-rose-600">{photoError}</p>}
                {photoDataUrl && (
                  // eslint-disable-next-line @next/next/no-img-element -- client-only object/data URL preview, next/image would gain nothing here
                  <img src={photoDataUrl} alt="업로드한 사진 미리보기" className="mt-1 h-24 w-full rounded-lg object-cover light:border light:border-slate-300 light:shadow-sm" />
                )}
                <label className="mt-1 flex flex-col gap-1.5">
                  차이 개수
                  <div className="flex gap-1.5">
                    {DIFF_COUNT_PRESETS.map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setDiffCount(n)}
                        className={`tap-44 rounded-full border px-3 py-1 text-xs transition ${
                          diffCount === n
                            ? "border-fuchsia-400/60 bg-fuchsia-400/15 text-fuchsia-200 light:border-fuchsia-500 light:bg-fuchsia-50 light:text-fuchsia-700"
                            : "border-white/15 text-white/60 hover:border-white/30 light:border-slate-300 light:text-slate-500 light:hover:border-slate-400"
                        }`}
                      >
                        {n}곳
                      </button>
                    ))}
                  </div>
                </label>
              </div>
            )}

            <label className="flex flex-col gap-1.5 text-sm text-white/70 light:text-slate-600">
              제한 시간
              <div className="flex flex-wrap gap-1.5">
                {TIMER_PRESETS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setTimerSeconds(s)}
                    className={`tap-44 rounded-full border px-3 py-1 text-xs transition ${
                      timerSeconds === s
                        ? "border-fuchsia-400/60 bg-fuchsia-400/15 text-fuchsia-200 light:border-fuchsia-500 light:bg-fuchsia-50 light:text-fuchsia-700"
                        : "border-white/15 text-white/60 hover:border-white/30 light:border-slate-300 light:text-slate-500 light:hover:border-slate-400"
                    }`}
                  >
                    {s}초
                  </button>
                ))}
              </div>
            </label>
          </>
        )}
        {formError && <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-300 light:bg-rose-50 light:text-rose-700">{formError}</p>}
        <div className="flex gap-2">
          <button
            onClick={() => setPhase("choose")}
            className="flex-1 rounded-xl border border-white/15 py-2.5 text-sm text-white/70 hover:border-white/30 light:border-slate-300 light:text-slate-600 light:hover:border-slate-400"
          >
            뒤로
          </button>
          <button
            onClick={enterRoom}
            disabled={photoBusy}
            className="flex-1 rounded-xl bg-fuchsia-600 py-2.5 text-sm font-semibold text-white hover:bg-fuchsia-500 disabled:opacity-40"
          >
            {intent === "join" ? "참여하기" : solo ? "시작하기" : "방 만들기"}
          </button>
        </div>
      </div>
    );
  }

  if (phase === "connecting" || phase === "waiting") {
    return withGuard(
      <>
      <div className="flex flex-col items-center gap-5 rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-center light:border-slate-200 light:bg-white light:shadow-sm">
        {phase === "connecting" || (isHost && solo) ? (
          <p className="text-sm text-white/50 light:text-slate-500">{solo ? "🔍 사진을 펼치는 중..." : "연결하는 중..."}</p>
        ) : (
          <>
            <p className="text-sm text-white/50 light:text-slate-500">초대 코드</p>
            <p className="text-4xl font-bold tracking-[0.3em] text-white light:text-slate-900">{roomCode}</p>
            <button
              onClick={() => void shareInvite(shareUrl)}
              className="tap-44 rounded-full border border-white/15 px-4 py-2 text-xs text-white/70 hover:border-white/30 light:border-slate-300 light:text-slate-600 light:hover:border-slate-400"
            >
              🔗 초대 링크 복사
            </button>
            <p className="text-xs text-white/50 light:text-slate-500">
              {occupants.length + botSeats.length} / {knownTargetPlayerCount}명 참여 중
            </p>
            {isHost && occupants.length + botSeats.length < knownTargetPlayerCount && (
              <FillEmptySeatsButton
                emptyCount={knownTargetPlayerCount - occupants.length - botSeats.length}
                onFill={fillEmptySeatsWithBots}
              />
            )}
            <div className="mt-2 flex flex-col gap-1.5">
              {Array.from({ length: knownTargetPlayerCount }, (_, seat) => {
                const occ = occupants.find((o) => o.seat === seat);
                const team = previewTeamOf[seat];
                const botIdx = botSeats.indexOf(seat);
                const isBot = botIdx >= 0;
                return (
                  <p key={seat} className="flex items-center justify-between gap-2 text-sm text-white/70 light:text-slate-600">
                    <span>
                      <span className={team === "A" ? "text-sky-300 light:text-sky-600" : "text-rose-300 light:text-rose-600"}>[{team}팀]</span>{" "}
                      {seat === mySeat ? "나" : `${seat + 1}번`}:{" "}
                      {occ ? occ.name : isBot ? <BotSeatBadge label={botLabel(botIdx, botLevels[botIdx])} /> : <span className="text-white/50 light:text-slate-400">대기 중...</span>}
                    </span>
                    {isHost && !occ && (
                      <span>
                        {isBot ? (
                          <RemoveBotButton onClick={() => removeBotAtSeat(seat)} />
                        ) : (
                          <AddBotButton onAddWithLevel={(level) => addBotAtSeat(seat, level)} />
                        )}
                      </span>
                    )}
                  </p>
                );
              })}
            </div>
            <p className="text-xs text-white/55 light:text-slate-500">{knownTargetPlayerCount}명이 모이면 자동으로 게임이 시작됩니다.</p>
            {isHost && occupants.length + botSeats.length >= 2 && occupants.length + botSeats.length < knownTargetPlayerCount && (
              <button
                onClick={sendGameStart}
                className="rounded-full bg-fuchsia-600 px-4 py-2 text-xs font-semibold text-white hover:bg-fuchsia-500"
              >
                지금 시작 ({occupants.length + botSeats.length}명)
              </button>
            )}
          </>
        )}
      </div>
      <ChatDrawer messages={chatMessages} onSend={sendChatMessage} myDeviceId={deviceId} cooldownUntil={chatCooldownUntil} title="대기실 채팅" />
      </>
    );
  }

  if (phase === "playing" && gameState && mySeat !== null) {
    const myVoteAsTarget = activeVoteFor(botTakeover, String(mySeat));
    const iAmTakenOver = isSeatTakenOver(botTakeover, String(mySeat));
    const voteToShow = Object.values(botTakeover.votes).find(
      (v) => v.seatKey !== String(mySeat) && `${v.seatKey}:${v.startedAt}` !== dismissedVoteKey,
    );
    return withGuard(
      <>
      {myVoteAsTarget && (
        <BotTakeoverSelfBanner mode="prove-presence" onConfirm={() => proveStillHereOrReclaim(String(mySeat))} />
      )}
      {!myVoteAsTarget && iAmTakenOver && (
        <BotTakeoverSelfBanner mode="reclaim" onConfirm={() => proveStillHereOrReclaim(String(mySeat))} />
      )}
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
      <SpotDifferenceBoard
        state={gameState}
        viewerSeat={mySeat}
        names={names}
        connectedSeats={connectedSeats}
        onAction={handleAction}
        onGameEnd={handleGameEnd}
      />
      <ChatDrawer messages={chatMessages} onSend={sendChatMessage} myDeviceId={deviceId} cooldownUntil={chatCooldownUntil} title="게임 채팅" />
      </>
    );
  }

  if (phase === "post-game" && finalResult) {
    return withGuard(
      <>
      <div className="flex flex-col items-center gap-5 rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-center light:border-slate-200 light:bg-white light:shadow-sm">
        {finalResult.solo ? (
          <>
            <span className="text-4xl">{finalResult.solo.cleared ? "🎉" : "⏰"}</span>
            <p className="text-white/80 light:text-slate-700">
              {finalResult.solo.cleared ? "모든 틀린 곳을 찾았어요! 다른 사진으로 또 도전해 보세요." : `${finalResult.solo.total}곳 중 ${finalResult.solo.found}곳을 찾았어요.`}
            </p>
          </>
        ) : (
          <>
            <span className="text-4xl">{finalResult.tied ? "🤝" : "🏆"}</span>
            <p className="text-white/80 light:text-slate-700">
              {finalResult.tied ? "두 팀이 비겼어요!" : `${finalResult.winningTeam === "A" ? "팀 A" : "팀 B"} 승리로 게임이 끝났어요.`}
            </p>
          </>
        )}
        <div className="flex gap-2">
          <button
            onClick={handleLeave}
            className="rounded-xl border border-white/15 px-4 py-2.5 text-sm text-white/70 hover:border-white/30 light:border-slate-300 light:text-slate-600 light:hover:border-slate-400"
          >
            나가기
          </button>
          <button
            onClick={handleRematch}
            className="rounded-xl bg-fuchsia-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-fuchsia-500"
          >
            다시하기
          </button>
        </div>
      </div>
      <ChatDrawer messages={chatMessages} onSend={sendChatMessage} myDeviceId={deviceId} cooldownUntil={chatCooldownUntil} title="게임 채팅" />
      </>
    );
  }

  return withGuard(null);
}
