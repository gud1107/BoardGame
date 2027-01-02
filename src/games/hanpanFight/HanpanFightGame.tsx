"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { RealtimeChannel, RealtimePresenceState } from "@supabase/supabase-js";
import GameLeaveGuardModal from "@/components/GameLeaveGuardModal";
import RoomNicknameField, { type RoomIdentityValue } from "@/components/identity/RoomNicknameField";
import { AddBotButton, BotSeatBadge, FillEmptySeatsButton, RemoveBotButton } from "@/components/lobby/BotSeatControls";
import RulebookGate from "@/components/lobby/RulebookGate";
import { DEFAULT_BOT_LEVEL, type BotLevel } from "@/games/shared/bot/botDifficulty";
import { botLabel } from "@/games/shared/bot/botNaming";
import { startTicker } from "@/games/shared/room/hostWatch";
import { distinctSeatsFilled, reseatBots } from "@/games/shared/room/reseatBots";
import { cleanRoomCodeInput, generateRoomCode, isRoomCode } from "@/games/shared/room/roomCode";
import { withUniqueNames } from "@/games/shared/room/uniqueNames";
import { useActiveRoomListing } from "@/games/shared/room/useActiveRoomListing";
import { selfResult } from "@/games/shared/selfResult";
import type { PlayableGameProps } from "@/games/types";
import { useBackgroundResync } from "@/hooks/useBackgroundResync";
import { useGameLeaveGuard } from "@/hooks/useGameLeaveGuard";
import { trackGameEvent } from "@/lib/analytics/gameEvents";
import { getDeviceId } from "@/lib/identity/deviceId";
import { shareInvite } from "@/lib/site/shareInvite";
import { getSupabase } from "@/lib/supabase/client";
import { Choice, lastFighter } from "./FighterPicker";
import LocalModes, { type LocalMode } from "./LocalModes";
import RoomStage, { type Cheer } from "./RoomStage";
import RulebookModal from "./RulebookModal";
import { STAGES } from "./data";
import { getHanpanSound } from "./hanpanSound";
import { loadBest } from "./ladder";
import type { Netplay } from "./rollback";
import { FightRoom, ROOM_EVENTS, type RoomIO, type RoomNotice } from "./room";
import { DEFAULT_OPTIONS, GAME_ID, MAX_PLAYERS, MIN_PLAYERS, lapsOf, sanitizeOptions, sideOf, type Series, type SeriesOptions } from "./series";
import { addFight, emptyTally, seriesDetails } from "./stats";

/**
 * 한판 붙자! 의 첫 화면과 온라인 방 (룰북 §3·§11).
 *
 * 방 만들기·참여·좌석·초대 링크·봇 좌석은 다른 실시간 게임과 같은 프로토콜이고, 시작한 뒤의 진행은 모두
 * `FightRoom`(room.ts)이 맡는다. 여기서는 Supabase 채널을 그 두뇌에 이어 주고 화면으로 옮기기만 한다.
 *
 * - 자리는 먼저 앉은 사람이 갖는다(`since`). 새로고침해도 비어 있으면 같은 자리로 돌아온다.
 * - 대기실에서 방장이 나가면 앞자리 사람이 방장이 된다. 시작한 뒤의 이어받기는 room.ts가 한다.
 * - 시작한 뒤에 온 사람은 빈자리에서 구경하다 다음 판에 끼거나, 봇 자리를 물려받는다.
 */

type Occupant = {
  deviceId: string;
  seat: number;
  name: string;
  playerId?: string;
  /** 이 자리에 앉은 시각: 자리가 겹치면 먼저 앉은 사람이 그대로 있는다 */
  since?: number;
  isHost?: boolean;
  targetPlayerCount?: number;
  opts?: SeriesOptions;
};

/** 시작한 뒤에는 phase가 "waiting"인 채로 진행표(view.s)가 있다. elsewhere = 같은 브라우저의 다른 탭이 이 방을 이어받았다 */
type Phase = "choose" | "enter-name" | "local" | "connecting" | "waiting" | "room-full" | "elsewhere" | "supabase-missing" | "channel-error";

interface View {
  s: Series | null;
  runner: Netplay | null;
  host: boolean;
  stale: boolean;
}
const EMPTY: View = { s: null, runner: null, host: false, stale: false };

/** 대기실에서 방장이 사라진 뒤 앞자리 사람이 맡기까지 */
const LOBBY_GRACE_MS = 4000;
const CHEER_MS = 1600;

const NOTICES: Record<Exclude<RoomNotice, "none" | "stale">, string> = {
  rival: "📡 상대의 신호를 기다리는 중…",
  host: "📡 방장 연결이 끊겼어요 — 잠깐만요…",
  heir: "📡 다른 사람이 진행을 이어받는 중…",
  state: "📡 시합을 이어받는 중…",
};

/** 되돌아가지 않고, 기기가 잠든 시간도 세는 시각 (ms) */
const clock = (() => {
  let last = 0, add = 0;
  return () => {
    const t = Date.now();
    if (t < last) add += last - t;
    last = t;
    return t + add;
  };
})();

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const seatKey = (code: string) => `${GAME_ID}-seat-${code}`;
function getStoredSeat(code: string): number | null {
  try {
    const v = window.localStorage.getItem(seatKey(code));
    const n = Number(v);
    return v !== null && Number.isInteger(n) && n >= 0 && n < MAX_PLAYERS ? n : null;
  } catch {
    return null;
  }
}
function storeSeat(code: string, seat: number) {
  try {
    window.localStorage.setItem(seatKey(code), String(seat));
  } catch {
    /* 저장 못 해도 진행 */
  }
}

/** 한 기기에 하나씩, 나중에 들어온 것만: 새로고침 직후에는 옛 접속이 잠깐 남아 있고, 다른 탭에서 열 수도 있다 */
function newestPerDevice(all: readonly Occupant[]): Occupant[] {
  const out = new Map<string, Occupant>();
  for (const o of all) if ((o.since ?? 0) >= (out.get(o.deviceId)?.since ?? 0)) out.set(o.deviceId, o);
  return [...out.values()];
}

/** 앉을 자리: 빈자리, 없으면 봇 자리(그 봇을 물려받는다), 그것도 없으면 −1 */
function freeSeat(taken: ReadonlySet<number>, bots: readonly number[], limit: number): number {
  const all = Array.from({ length: limit }, (_, q) => q).filter((q) => !taken.has(q));
  return all.find((q) => !bots.includes(q)) ?? all[0] ?? -1;
}

/** 지금 시작하면 몇 명이 하나. 가운데 빈자리는 봇이 채운다 */
const tableSize = (target: number, humans: readonly number[], bots: number) => Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, target, Math.max(humans.length + bots, ...humans.map((q) => q + 1))));

const STAGE_CHOICES = [{ value: "mix" as SeriesOptions["stage"], label: "🎲 판마다 바뀜" }, ...STAGES.map((s) => ({ value: s.id as SeriesOptions["stage"], label: `${s.emoji} ${s.ko}` }))];

function optionLine(o: SeriesOptions, players: number): string {
  const stage = STAGE_CHOICES.find((c) => c.value === o.stage)!.label;
  return `${players === 2 ? `1:1 · ${o.need === 1 ? "단판" : `${o.need * 2 - 1}판 ${o.need}승`}` : `연승전 · 한 사람 ${lapsOf(o, players)}번씩`} · ${stage}`;
}

const Box = ({ tone, icon, title, children }: { tone: "amber" | "rose"; icon: string; title: string; children: ReactNode }) => (
  <div className={`flex flex-col items-center gap-3 rounded-2xl border p-8 text-center light:shadow-sm ${tone === "amber" ? "border-amber-400/30 bg-amber-400/10" : "border-rose-400/30 bg-rose-400/10"}`}>
    <span className="text-3xl">{icon}</span>
    <h2 className="text-lg font-bold text-white light:text-slate-900">{title}</h2>
    {children}
  </div>
);
const GOLD = "mt-2 rounded-full bg-amber-500 px-5 py-2 text-sm font-semibold text-slate-900 hover:bg-amber-400";
const QUIET = "rounded-full border border-white/15 px-4 py-2 text-xs text-white/70 hover:border-white/35 light:border-slate-300 light:text-slate-600";
const PANEL = "flex flex-col gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-6 light:border-slate-200 light:bg-white light:shadow-sm";

export default function HanpanFightGame({ onComplete }: PlayableGameProps) {
  const [roomFromUrl] = useState<string | null>(() => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("room")));
  const [phase, setPhase] = useState<Phase>(roomFromUrl ? "enter-name" : "choose");
  const [intent, setIntent] = useState<"create" | "join">(roomFromUrl ? "join" : "create");
  const [localMode, setLocalMode] = useState<LocalMode>("climb");
  const [identity, setIdentity] = useState<RoomIdentityValue>({ name: "" });
  const [codeInput, setCodeInput] = useState(roomFromUrl ?? "");
  const [target, setTarget] = useState(2);
  const [options, setOptions] = useState<SeriesOptions>(DEFAULT_OPTIONS);
  const [formError, setFormError] = useState<string | null>(null);
  const [rules, setRules] = useState(false);
  /** 이 기기의 연승 도전 최고 기록 · 터치 기기인가 (마운트 뒤에 읽는다) */
  const [best, setBest] = useState(0);
  const [touch, setTouch] = useState(false);
  useEffect(() => {
    if (phase !== "choose") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBest(loadBest());
    setTouch(window.matchMedia?.("(pointer: coarse)").matches ?? false);
  }, [phase]);

  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [mySeat, setMySeat] = useState<number | null>(null);
  const [myName, setMyName] = useState("");
  const [myPlayerId, setMyPlayerId] = useState<string | undefined>(undefined);
  const [occupants, setOccupants] = useState<Occupant[]>([]);
  /** 자리마다 마지막으로 앉아 있던 사람의 이름 (나간 뒤에도 전적표에 이름이 남는다) */
  const [known, setKnown] = useState<Readonly<Record<number, string>>>({});
  const [bots, setBots] = useState<{ seats: number[]; levels: BotLevel[] }>({ seats: [], levels: [] });
  const [amHost, setAmHost] = useState(false);
  const [view, setView] = useState<View>(EMPTY);
  const [left, setLeft] = useState(0);
  const [alarm, setAlarm] = useState<RoomNotice>("none");
  const [flash, setFlash] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [cheers, setCheers] = useState<Cheer[]>([]);

  const roomRef = useRef<FightRoom | null>(null);
  const ioRef = useRef<RoomIO | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const seatRef = useRef<number | null>(null);
  const sinceRef = useRef(0);
  const hostRef = useRef(false);
  const targetRef = useRef(target);
  const optionsRef = useRef(options);
  const occupantsRef = useRef<Occupant[]>([]);
  const botsRef = useRef(bots);
  /** 이 방에서 방장을 본 적이 있나 (없으면 코드가 틀렸을 수도 있다) */
  const [metHost, setMetHost] = useState(false);
  const shownRef = useRef<View & { key: string }>({ ...EMPTY, key: "" });
  /**
   * 이번 시리즈에서 내가 싸운 시합들. 마지막 단추까지 확인된 뒤에 세려고 계산기를 들고 있는다.
   * `live` = 끝나기 전부터 보고 있었다 (끝난 방에 새로고침해 들어온 기기가 전적을 두 번 적지 않게)
   */
  const foughtRef = useRef<{ from: number; count: number; live: boolean; list: { runner: Netplay; side: 0 | 1; won: boolean }[] }>({ from: -1, count: 0, live: false, list: [] });
  /** 지난번에 쓰던 선수를 이미 골라 두었나 */
  const suggestedRef = useRef(false);
  const doneRef = useRef(-1);
  const flashTimer = useRef(0);

  const say = useCallback((text: string) => {
    setFlash(text);
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(null), 4000);
  }, []);

  /** 방의 두뇌가 바뀌었다: 화면에 보이는 것이 달라졌을 때만 다시 그린다 (2초마다 오는 되풀이는 거른다) */
  const show = useCallback(() => {
    const room = roomRef.current;
    if (!room) return;
    const s = room.series;
    if (s) {
      if (foughtRef.current.from !== s.from || s.log.length < foughtRef.current.count) foughtRef.current = { from: s.from, count: s.log.length, live: false, list: [] };
      const f = foughtRef.current;
      if (s.phase !== "over") f.live = true;
      if (s.log.length > f.count) {
        f.count = s.log.length;
        const side = sideOf(s, room.seat);
        if (side !== -1 && room.runner?.me === side) f.list.push({ runner: room.runner, side, won: s.log.at(-1)!.w === room.seat });
      }
    }
    const next = { s, runner: room.runner, host: room.host, stale: room.stale, key: s ? JSON.stringify({ ...s, left: 0 }) : "" };
    const now = shownRef.current;
    if (now.key === next.key && now.runner === next.runner && now.host === next.host && now.stale === next.stale) return;
    shownRef.current = next;
    setView({ s, runner: next.runner, host: next.host, stale: next.stale });
  }, []);

  /** 명단에 올릴 나 */
  const me = useCallback(
    (host: boolean): Occupant => ({
      deviceId: getDeviceId(),
      seat: seatRef.current ?? 0,
      name: myName,
      playerId: myPlayerId,
      since: sinceRef.current,
      ...(host ? { isHost: true, targetPlayerCount: targetRef.current, opts: optionsRef.current } : {}),
    }),
    [myName, myPlayerId],
  );

  const sendRoster = useCallback(() => {
    // 시작한 뒤에는 진행표에 남은 봇만 (사람이 물려받은 자리는 빠진다)
    const s = roomRef.current?.series;
    const { seats, levels } = botsRef.current;
    const keep = seats.map((q, i) => ({ q, lv: levels[i] })).filter(({ q }) => !s || !!s.seats[q]?.bot);
    void channelRef.current?.send({ type: "broadcast", event: "bot-roster", payload: { botSeats: keep.map((k) => k.q), botLevels: keep.map((k) => k.lv) } });
  }, []);

  const changeBots = useCallback(
    (seats: number[], levels: BotLevel[]) => {
      botsRef.current = { seats, levels };
      setBots(botsRef.current);
      sendRoster();
    },
    [sendRoster],
  );

  const becomeHost = useCallback((on: boolean) => {
    hostRef.current = on;
    setAmHost(on);
  }, []);

  /** 방에서 손을 뗀다. 채널은 roomCode가 비면서 닫힌다 */
  const yieldRoom = useCallback(() => {
    roomRef.current = null;
    seatRef.current = null;
    shownRef.current = { ...EMPTY, key: "" };
    becomeHost(false);
    setView(EMPTY);
    setMySeat(null);
    setRoomCode((code) => {
      if (code) setCodeInput(code);
      return null;
    });
    setPhase("elsewhere");
  }, [becomeHost]);

  function enterRoom() {
    setFormError(null);
    if (!getSupabase()) return setPhase("supabase-missing");
    const code = intent === "create" ? generateRoomCode() : codeInput.trim();
    if (intent === "join" && !isRoomCode(code)) return setFormError("6자리 초대 코드를 정확히 입력하세요.");
    targetRef.current = intent === "create" ? target : MAX_PLAYERS;
    optionsRef.current = options;
    roomRef.current = null;
    seatRef.current = null;
    shownRef.current = { ...EMPTY, key: "" };
    doneRef.current = -1;
    suggestedRef.current = false;
    foughtRef.current = { from: -1, count: 0, live: false, list: [] };
    becomeHost(intent === "create");
    setMetHost(false);
    setView(EMPTY);
    setMyName(identity.name.trim() || "플레이어");
    setMyPlayerId(identity.name.trim() ? identity.playerId : undefined);
    setRoomCode(code);
    setPhase("connecting");
  }

  /** 이 자리로 방의 두뇌를 새로 만든다 */
  const sit = useCallback((seat: number) => {
    seatRef.current = seat;
    sinceRef.current = Date.now();
    setMySeat(seat);
    const room = new FightRoom(ioRef.current!, seat, hostRef.current);
    roomRef.current = room;
    const list = occupantsRef.current;
    room.presence(
      list.map((o) => o.seat),
      list.filter((o) => o.isHost).map((o) => o.seat),
    );
  }, []);

  // --- 채널 ---------------------------------------------------------------
  useEffect(() => {
    if (!roomCode) return;
    const supabase = getSupabase();
    if (!supabase) return;
    let dead = false;
    const deviceId = getDeviceId();
    const channel = supabase.channel(`${GAME_ID}-room-${roomCode}`, { config: { broadcast: { self: false }, presence: { key: deviceId } } });
    channelRef.current = channel;
    const ask = () => void channel.send({ type: "broadcast", event: "state-request", payload: {} });
    let cheerId = 0, shoutAt = 0;

    ioRef.current = {
      // 끊긴 동안에는 보내지 않는다 (밀린 단추가 늦게 가도 쓸모가 없고, 다시 이으면 상태를 새로 받는다)
      send: (event, payload) => {
        if (channel.state === "joined") void channel.send({ type: "broadcast", event, payload });
      },
      changed: show,
      now: clock,
      rnd: Math.random,
      probe: async () => (await channel.track(me(false))) === "ok",
      hosting: (on) => {
        const s = roomRef.current?.series;
        if (on && s) {
          targetRef.current = Math.max(targetRef.current, s.seats.length);
          optionsRef.current = s.opt;
          setTarget(targetRef.current);
          setOptions(s.opt);
        }
        becomeHost(on);
        void channel.track(me(on));
        say(on ? "👑 방장이 나가서 내가 진행을 이어받았어요" : "📡 끊긴 사이 다른 사람이 진행을 이어받았어요");
      },
      cheer: (seat, side) => {
        const id = ++cheerId, now = clock();
        if (now - shoutAt > 220) {
          shoutAt = now;
          getHanpanSound().play("shout");
        }
        setCheers((c) => [...c.slice(-9), { id, seat, side }]);
        window.setTimeout(() => setCheers((c) => c.filter((x) => x.id !== id)), CHEER_MS);
      },
    };

    for (const event of ROOM_EVENTS) channel.on("broadcast", { event }, ({ payload }) => roomRef.current?.on(event, payload));
    let gotRoster = () => {};
    const roster = new Promise<void>((r) => (gotRoster = r));
    channel.on("broadcast", { event: "bot-roster" }, ({ payload }) => {
      const seats = payload?.botSeats, levels = payload?.botLevels;
      if (!Array.isArray(seats) || !Array.isArray(levels) || seats.length !== levels.length || ![...seats, ...levels].every(Number.isInteger)) return;
      botsRef.current = { seats, levels: levels as BotLevel[] };
      setBots(botsRef.current);
      gotRoster();
    });
    channel.on("broadcast", { event: "state-request" }, () => {
      const room = roomRef.current;
      if (!room?.host) return;
      sendRoster();
      room.hello();
    });

    let gotList = () => {};
    const firstList = new Promise<void>((r) => (gotList = r));
    channel.on("presence", { event: "sync" }, () => {
      const list = withUniqueNames(newestPerDevice(Object.values(channel.presenceState() as RealtimePresenceState<Occupant>).flat())) as Occupant[];
      if (seatRef.current !== null && (list.find((o) => o.deviceId === deviceId)?.since ?? 0) > sinceRef.current) {
        // 같은 브라우저의 다른 탭이 이 방에 들어왔다. 두 탭이 한 선수를 함께 조종하지 않게 이 탭은 비켜 준다
        yieldRoom();
        return;
      }
      occupantsRef.current = list;
      setOccupants(list);
      setKnown((k) => (list.every((o) => k[o.seat] === o.name) ? k : { ...k, ...Object.fromEntries(list.map((o) => [o.seat, o.name])) }));
      const host = list.find((o) => o.isHost);
      if (host && host.deviceId !== deviceId) {
        // 방장이 나가면 이 값으로 이어받는다
        targetRef.current = host.targetPlayerCount ?? MAX_PLAYERS;
        optionsRef.current = sanitizeOptions(host.opts);
      }
      if (host) setMetHost(true);
      roomRef.current?.presence(
        list.map((o) => o.seat),
        list.filter((o) => o.isHost).map((o) => o.seat),
      );
      gotList();
    });

    channel.subscribe(async (status) => {
      if (dead) return;
      if (status === "SUBSCRIBED") {
        setOffline(false);
        await Promise.race([firstList, wait(800)]);
        if (dead) return;
        if (seatRef.current === null) {
          let seat = getStoredSeat(roomCode);
          if (seat === null) {
            // 봇이 앉은 자리는 방장만 안다: 물어보고 고른다
            if (occupantsRef.current.some((o) => o.isHost)) {
              ask();
              await Promise.race([roster, wait(700)]);
              if (dead) return;
            }
            const list = occupantsRef.current;
            seat = freeSeat(new Set(list.map((o) => o.seat)), botsRef.current.seats, list.find((o) => o.isHost)?.targetPlayerCount ?? MAX_PLAYERS);
            if (seat < 0) return setPhase("room-full");
            storeSeat(roomCode, seat);
          }
          sit(seat);
        }
        await channel.track(me(hostRef.current));
        if (dead) return;
        ask();
        setPhase((p) => (p === "connecting" || p === "channel-error" ? "waiting" : p));
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        // 하던 판이면 화면을 그대로 두고 다시 잇는다 (채널은 스스로 재접속한다)
        if (roomRef.current?.series) setOffline(true);
        else setPhase("channel-error");
      }
    });
    return () => {
      dead = true;
      void supabase.removeChannel(channel);
      if (channelRef.current === channel) channelRef.current = null;
    };
  }, [roomCode, me, show, sit, say, becomeHost, sendRoster, yieldRoom]);

  const inRoom = roomCode !== null;
  useEffect(() => (inRoom ? startTicker(200, () => roomRef.current?.update()) : undefined), [inRoom]);

  const deviceId = typeof window !== "undefined" ? getDeviceId() : "";
  const host = occupants.find((o) => o.isHost);
  const s = phase === "waiting" ? view.s : null;
  const playing = s !== null;
  const seatsWanted = amHost ? target : (host?.targetPlayerCount ?? target);

  // 남은 시간과 알림 (시합 중에는 시간이 바뀌지 않아 다시 그리지 않는다)
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      const room = roomRef.current, now = room?.series?.phase;
      if (!room || !now) return;
      setLeft(now === "fight" || now === "over" ? 0 : Math.ceil(room.left() / 1000));
      setAlarm(room.notice());
    }, 250);
    return () => window.clearInterval(id);
  }, [playing]);

  // 자리가 겹치면 나중에 앉은 사람이 옮긴다 (동시에 들어왔거나, 나갔다 온 사이 다른 사람이 앉았다)
  useEffect(() => {
    if (mySeat === null || !roomCode || phase !== "waiting") return;
    const other = occupants.find((o) => o.seat === mySeat && o.deviceId !== deviceId);
    if (!other) return;
    const mine = sinceRef.current, theirs = other.since ?? 0;
    if (mine < theirs || (mine === theirs && deviceId < other.deviceId)) return;
    const seat = freeSeat(new Set(occupants.filter((o) => o.deviceId !== deviceId).map((o) => o.seat)), botsRef.current.seats, targetRef.current);
    if (seat < 0) {
      setPhase("room-full");
      return;
    }
    storeSeat(roomCode, seat);
    sit(seat);
    void channelRef.current?.track(me(hostRef.current));
    void channelRef.current?.send({ type: "broadcast", event: "state-request", payload: {} });
  }, [occupants, mySeat, phase, deviceId, roomCode, me, sit]);

  // 대기실에서 방장이 나갔다: 앞자리 사람이 맡는다. 돌아온 방장과 겹치면 앞자리가 그대로 맡는다
  const waiting = phase === "waiting" && !playing;
  useEffect(() => {
    if (!waiting || mySeat === null || !metHost) return;
    const change = (on: boolean) => {
      becomeHost(on);
      if (on) {
        setTarget(targetRef.current);
        setOptions(optionsRef.current);
      }
      roomRef.current = new FightRoom(ioRef.current!, mySeat, on);
      void channelRef.current?.track(me(on));
      say(on ? "👑 방장이 나가서 내가 방장이 됐어요" : "👑 원래 방장이 돌아왔어요");
    };
    if (amHost) {
      if (occupants.some((o) => o.isHost && o.deviceId !== deviceId && o.seat < mySeat)) change(false);
      return;
    }
    if (occupants.some((o) => o.isHost) || !occupants.length || Math.min(...occupants.map((o) => o.seat)) !== mySeat) return;
    const t = window.setTimeout(() => change(true), LOBBY_GRACE_MS);
    return () => window.clearTimeout(t);
  }, [waiting, mySeat, metHost, amHost, occupants, deviceId, me, becomeHost, say]);

  // --- 방장: 봇 · 시작 ------------------------------------------------------
  // 사람이 봇 자리에 앉으면 봇이 빈자리로 비킨다
  useEffect(() => {
    if (!waiting || !amHost) return;
    const r = reseatBots(bots.seats, occupants.map((o) => o.seat), target, true);
    if (r.changed)
      changeBots(
        r.seats,
        r.from.map((i) => bots.levels[i]),
      );
  }, [waiting, amHost, bots, occupants, target, changeBots]);

  /** 시작 · 한 번 더 */
  const startGame = useCallback(() => {
    const room = roomRef.current;
    if (!room?.host) return;
    const prev = room.series;
    const humans = [...new Set([room.seat, ...occupantsRef.current.map((o) => o.seat)])].filter((q) => q < MAX_PLAYERS);
    const spare = [...botsRef.current.levels];
    const count = prev ? Math.max(prev.seats.length, ...humans.map((q) => q + 1)) : tableSize(targetRef.current, humans, spare.length);
    room.start(
      Array.from({ length: count }, (_, q) => {
        const was = prev?.seats[q];
        if (humans.includes(q)) return { bot: 0, ch: was?.ch };
        // 나간 사람의 자리는 AI가 대신 싸우다가 돌아오면 돌려준다
        if (was) return { bot: was.bot, ch: was.ch, away: was.bot === 0 };
        return { bot: spare.shift() ?? DEFAULT_BOT_LEVEL };
      }),
      prev?.opt ?? optionsRef.current,
    );
  }, []);

  // 자리가 다 차면 시작
  useEffect(() => {
    if (waiting && amHost && distinctSeatsFilled(occupants.map((o) => o.seat), bots.seats, target)) startGame();
  }, [waiting, amHost, occupants, bots, target, startGame]);

  // 첫 고르기에서는 지난번에 쓰던 선수를 골라 둔다 (준비는 직접)
  const fresh = s?.phase === "pick" && s.from === 0 && mySeat !== null && s.seats[mySeat]?.ready === false;
  useEffect(() => {
    if (!fresh || suggestedRef.current) return;
    suggestedRef.current = true;
    roomRef.current?.pick(lastFighter(), false);
  }, [fresh]);

  // --- 이름 ----------------------------------------------------------------
  const table = s?.seats;
  const names = useMemo(() => {
    const out: Record<number, string> = { ...known };
    for (const o of occupants) out[o.seat] = o.name;
    let n = 0;
    table?.forEach((r, q) => {
      if (r.bot) out[q] = `🤖 봇 ${++n}`;
      else out[q] ??= `${q + 1}번 선수`;
    });
    return out;
  }, [known, occupants, table]);

  // --- 끝 -------------------------------------------------------------------
  useEffect(() => {
    if (!s || s.phase !== "over" || !s.ranks || mySeat === null || doneRef.current === s.from || !foughtRef.current.live) return;
    const ranks = s.ranks;
    const t = window.setTimeout(() => {
      doneRef.current = s.from;
      const tally = foughtRef.current.list.reduce((a, x) => addFight(a, x.runner.settled(), x.side, x.won), emptyTally());
      const rows = ranks.map((rank, seat) => ({ seat, rank })).sort((a, b) => a.rank - b.rank);
      const ai = s.seats.flatMap((r, q) => (r.bot ? [q] : []));
      onComplete({
        rankings: rows.map(({ seat, rank }) => ({ playerId: occupantsRef.current.find((o) => o.seat === seat)?.playerId ?? `${roomCode}:${seat}`, rank })),
        self: selfResult(
          mySeat,
          rows,
          { botSeats: ai, botLevels: ai.map((q) => s.seats[q].bot), takeovers: Object.fromEntries(s.seats.flatMap((r, q) => (r.away ? [[String(q), true]] : []))) },
          (seat, rank) => seriesDetails(tally, s.seats[seat], s.seats.length, rank),
        ),
        finishedAt: new Date().toISOString(),
      });
    }, 2500);
    return () => window.clearTimeout(t);
  }, [s, mySeat, roomCode, onComplete]);

  function handleLeave() {
    if (channelRef.current) void getSupabase()?.removeChannel(channelRef.current);
    channelRef.current = null;
    roomRef.current = null;
    seatRef.current = null;
    shownRef.current = { ...EMPTY, key: "" };
    becomeHost(false);
    botsRef.current = { seats: [], levels: [] };
    occupantsRef.current = [];
    window.history.replaceState(null, "", window.location.pathname);
    setRoomCode(null);
    setMySeat(null);
    setOccupants([]);
    setKnown({});
    setBots(botsRef.current);
    setView(EMPTY);
    setCheers([]);
    setFlash(null);
    setOffline(false);
    setAlarm("none");
    setIdentity({ name: "" });
    setCodeInput("");
    setIntent("create");
    setPhase("choose");
  }

  const shareUrl = typeof window !== "undefined" && roomCode ? `${window.location.origin}${window.location.pathname}?room=${roomCode}` : "";
  const { exitConfirmOpen, cancelExit, confirmExit } = useGameLeaveGuard(inRoom || phase === "local", handleLeave);
  useBackgroundResync(inRoom, () => void channelRef.current?.send({ type: "broadcast", event: "state-request", payload: {} }));
  useActiveRoomListing({
    gameId: GAME_ID,
    roomCode,
    isHost: amHost,
    isWaiting: waiting,
    isPlaying: playing && s.phase !== "over",
    hostName: myName,
    playerCount: occupants.length,
    botCount: bots.seats.length,
    occupants,
    maxPlayers: seatsWanted,
    unlisted: false,
  });

  const cheerAt = useRef(0);
  const onCheer = useCallback((side: 0 | 1) => {
    if (clock() - cheerAt.current < 300) return;
    cheerAt.current = clock();
    roomRef.current?.cheer(side);
  }, []);
  const onPick = useCallback((ch: number, ready: boolean) => roomRef.current?.pick(ch, ready), []);
  const onReady = useCallback(() => roomRef.current?.ready(), []);
  const onFrame = useCallback(() => roomRef.current?.frame(), []);

  function withGuard(node: ReactNode) {
    return (
      <>
        {node}
        {rules && <RulebookModal onClose={() => setRules(false)} />}
        <GameLeaveGuardModal open={exitConfirmOpen} onCancel={cancelExit} onConfirm={confirmExit} />
      </>
    );
  }

  if (view.stale)
    return withGuard(
      <Box tone="amber" icon="🔄" title="게임이 업데이트됐어요">
        <p className="text-sm break-keep text-white/70 light:text-slate-600">방장과 게임 버전이 달라요. 새로고침하고 초대 코드 {roomCode}로 다시 들어와 주세요. 그래도 같으면 방장도 새로고침해야 해요.</p>
        <button type="button" onClick={() => window.location.reload()} className={GOLD}>
          새로고침
        </button>
      </Box>,
    );
  if (phase === "supabase-missing")
    return withGuard(
      <Box tone="amber" icon="⚠️" title="온라인 방을 사용할 수 없어요">
        <p className="text-sm text-white/60 light:text-slate-500">연승 도전과 봇 대전은 할 수 있어요.</p>
        <button type="button" onClick={() => setPhase("choose")} className={GOLD}>
          처음으로
        </button>
      </Box>,
    );
  if (phase === "room-full" || phase === "channel-error")
    return withGuard(
      <Box tone="rose" icon={phase === "room-full" ? "🚫" : "📡"} title={phase === "room-full" ? "이미 꽉 찬 방이에요" : "연결에 실패했습니다"}>
        <button type="button" onClick={handleLeave} className={GOLD}>
          처음으로
        </button>
      </Box>,
    );

  if (phase === "elsewhere")
    return withGuard(
      <Box tone="amber" icon="🪟" title="다른 탭에서 이 방에 들어갔어요">
        <p className="text-sm break-keep text-white/70 light:text-slate-600">한 사람은 한 탭에서만 싸울 수 있어요. 새로 연 탭에서 이어 하거나, 여기로 다시 가져올 수 있어요.</p>
        <button
          type="button"
          onClick={() => {
            setIntent("join");
            setPhase("enter-name");
          }}
          className={GOLD}
        >
          여기서 이어 하기
        </button>
      </Box>,
    );

  if (phase === "local") return withGuard(<LocalModes mode={localMode} onComplete={onComplete} onExit={() => setPhase("choose")} onMode={setLocalMode} />);

  if (phase === "choose") {
    const solo = (mode: LocalMode) => () => {
      setLocalMode(mode);
      setPhase("local");
    };
    const side = "min-h-11 rounded-xl border border-white/15 px-2 text-sm font-semibold text-white/80 transition hover:border-white/35 light:border-slate-300 light:text-slate-700";
    return withGuard(
      <RulebookGate
        gameId={GAME_ID}
        icon="👊"
        title="한판 붙자!"
        description={
          <p className="text-sm break-keep text-white/50 light:text-slate-500">
            여섯 무술인이 링에서 맞붙는 실시간 3D 격투! 약·강·필살을 이어 치고, 뒤로 버텨 막고, 막는 상대는 잡아 던져요. 맞히고 막으며 모은 기력으로 초필살 한 방! 🥋 태권도 한결 · 🐂 씨름 마루 · 🥊 복싱 번개 · 🧿 부적술 아라 · 🎭 탈춤 덩실 · 🗡️ 검술 서린. 혼자면 🔥 연승 도전, 온라인은 둘이면 1:1, 셋~여섯이면 이긴 사람이 링에 남는 👑 연승전. 빈자리는 AI 봇(Lv.1~10).
          </p>
        }
        actions={
          <div className="mt-2 flex w-full max-w-xs flex-col gap-2">
            <button type="button" onClick={solo("climb")} className="min-h-12 w-full rounded-xl bg-gradient-to-r from-amber-400 to-rose-500 text-sm font-black text-slate-950 transition hover:brightness-110">
              🏆 연승 도전{best > 0 ? ` (최고 ${best}연승)` : ""}
            </button>
            <button
              type="button"
              onClick={() => {
                setIntent("create");
                setPhase("enter-name");
              }}
              className="min-h-12 w-full rounded-xl bg-amber-400 text-sm font-semibold text-slate-900 transition hover:bg-amber-300"
            >
              🎲 방 만들기 (2~{MAX_PLAYERS}명)
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setIntent("join");
                  trackGameEvent(GAME_ID, "invite_click");
                  setPhase("enter-name");
                }}
                className={side}
              >
                🔑 초대 코드
              </button>
              <button type="button" onClick={solo("bot")} className={side}>
                🤖 봇과 1:1
              </button>
              <button type="button" onClick={solo("train")} className={side}>
                🎯 연습장
              </button>
              {touch ? (
                <button type="button" onClick={() => setRules(true)} className={side}>
                  📜 기술표
                </button>
              ) : (
                <button type="button" onClick={solo("pair")} className={side}>
                  🎮 한 PC로 둘이
                </button>
              )}
            </div>
            <p className="text-xs break-keep text-white/50 light:text-slate-500">처음이면 🎯 연습장의 「조작 배우기」부터 해 보세요.</p>
          </div>
        }
      />,
    );
  }

  if (phase === "enter-name")
    return withGuard(
      <div className={PANEL}>
        <h2 className="text-base font-bold text-white light:text-slate-900">{intent === "create" ? "방 만들기" : "초대 코드로 참여"}</h2>
        <div className="flex flex-col gap-1.5 text-sm text-white/70 light:text-slate-600">
          내 닉네임
          <RoomNicknameField value={identity} onChange={setIdentity} onEnter={enterRoom} accent="amber" />
        </div>
        {intent === "join" ? (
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
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-center text-lg font-semibold tracking-[0.3em] text-white focus:border-amber-400 focus:outline-none light:border-slate-300 light:bg-white light:text-slate-900"
            />
          </label>
        ) : (
          <>
            <Choice label="인원" value={target} options={[2, 3, 4, 5, 6].map((n) => ({ value: n, label: n === 2 ? "2명 (1:1)" : `${n}명 (연승전)` }))} onChange={setTarget} />
            {target === 2 ? (
              <Choice
                label="승부"
                value={options.need}
                options={[
                  { value: 1, label: "단판" },
                  { value: 2, label: "3판 2승 (기본)" },
                  { value: 3, label: "5판 3승" },
                ]}
                onChange={(need) => setOptions({ ...options, need })}
              />
            ) : (
              <Choice
                label="한 사람이 링에 오르는 횟수 — 이긴 사람은 체력을 조금 회복하고 링에 남아요"
                value={options.laps}
                options={[{ value: 0, label: `알맞게 (${lapsOf({ ...options, laps: 0 }, target)}번)` }, ...([1, 2, 3] as const).map((n) => ({ value: n, label: `${n}번` }))]}
                onChange={(laps) => setOptions({ ...options, laps })}
              />
            )}
            <Choice label="무대" value={options.stage} options={STAGE_CHOICES} onChange={(stage) => setOptions({ ...options, stage })} />
          </>
        )}
        {formError && <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-300 light:text-rose-700">{formError}</p>}
        <div className="flex gap-2">
          <button type="button" onClick={() => setPhase("choose")} className="min-h-11 flex-1 rounded-xl border border-white/15 text-sm text-white/70 light:border-slate-300 light:text-slate-600">
            뒤로
          </button>
          <button type="button" onClick={enterRoom} className="min-h-11 flex-1 rounded-xl bg-amber-400 text-sm font-semibold text-slate-900 hover:bg-amber-300">
            {intent === "create" ? "방 만들기" : "참여하기"}
          </button>
        </div>
      </div>,
    );

  if (s && mySeat !== null) {
    const watching = sideOf(s, mySeat) < 0;
    const text = alarm === "none" || alarm === "stale" ? null : alarm === "rival" && watching ? "📡 두 선수의 신호를 기다리는 중…" : NOTICES[alarm];
    return withGuard(
      <RoomStage
        s={s}
        runner={view.runner}
        seat={mySeat}
        names={names}
        host={view.host}
        left={left}
        notice={offline ? "📡 연결이 끊겼어요 — 다시 잇는 중…" : (flash ?? text)}
        cheers={cheers}
        onPick={onPick}
        onCheer={onCheer}
        onReady={onReady}
        onFrame={onFrame}
        onRestart={startGame}
        onLeave={handleLeave}
      />,
    );
  }

  // --- 대기실 ----------------------------------------------------------------
  if (phase === "connecting" || mySeat === null)
    return withGuard(
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-center text-sm text-white/60 light:border-slate-200 light:bg-white light:text-slate-500 light:shadow-sm">연결하는 중...</div>,
    );
  const filled = occupants.length + bots.seats.length;
  const size = tableSize(
    seatsWanted,
    occupants.map((o) => o.seat),
    bots.seats.length,
  );
  const shown = amHost ? options : sanitizeOptions(host?.opts);
  const taken = new Set([...occupants.map((o) => o.seat), ...bots.seats]);
  return withGuard(
    <div className="flex flex-col items-center gap-5 rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center sm:p-8 light:border-slate-200 light:bg-white light:shadow-sm">
      <p className="text-sm text-white/50 light:text-slate-500">초대 코드</p>
      <p className="text-4xl font-bold tracking-[0.3em] text-white light:text-slate-900">{roomCode}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" onClick={() => void shareInvite(shareUrl)} className={`tap-44 ${QUIET}`}>
          🔗 초대 링크 복사
        </button>
        <button type="button" onClick={() => setRules(true)} className={QUIET}>
          📜 기술표 · 룰북
        </button>
      </div>
      {flash && (
        <p role="status" className="rounded-xl bg-amber-400/90 px-3 py-2 text-xs font-bold text-slate-900">
          {flash}
        </p>
      )}
      {!amHost && !metHost ? (
        <p className="max-w-sm text-sm break-keep text-amber-200 light:text-amber-700">이 코드의 방에 아직 아무도 없어요. 코드가 맞는지 확인하거나, 방장이 들어올 때까지 기다려 주세요.</p>
      ) : (
        <>
          <p className="text-xs text-white/60 light:text-slate-500">{optionLine(shown, seatsWanted)}</p>
          <p className="text-xs text-white/50 light:text-slate-500">
            {filled} / {seatsWanted}명 참여 중
          </p>
          {amHost && filled < seatsWanted && (
            <FillEmptySeatsButton
              emptyCount={seatsWanted - filled}
              onFill={(level) => {
                const empty = Array.from({ length: seatsWanted }, (_, q) => q).filter((q) => !taken.has(q));
                changeBots([...bots.seats, ...empty], [...bots.levels, ...empty.map(() => level)]);
              }}
            />
          )}
          <div className="flex w-full max-w-sm flex-col gap-1.5">
            {Array.from({ length: seatsWanted }, (_, seat) => {
              const occ = occupants.find((o) => o.seat === seat);
              const i = bots.seats.indexOf(seat);
              return (
                <div key={seat} className="flex min-h-9 items-center justify-between gap-2 text-sm text-white/70 light:text-slate-600">
                  <span className="min-w-0 truncate">
                    {seat === mySeat ? "나" : `${seat + 1}번`}: {occ ? `${occ.isHost ? "👑 " : ""}${occ.name}` : i >= 0 ? <BotSeatBadge label={botLabel(i, bots.levels[i])} /> : <span className="text-white/50 light:text-slate-400">대기 중...</span>}
                  </span>
                  {amHost &&
                    !occ &&
                    (i >= 0 ? (
                      <RemoveBotButton
                        onClick={() =>
                          changeBots(
                            bots.seats.filter((_, j) => j !== i),
                            bots.levels.filter((_, j) => j !== i),
                          )
                        }
                      />
                    ) : (
                      <AddBotButton onAddWithLevel={(lv) => changeBots([...bots.seats, seat], [...bots.levels, lv])} />
                    ))}
                </div>
              );
            })}
          </div>
          {amHost && filled >= MIN_PLAYERS && filled < seatsWanted && (
            <button type="button" onClick={startGame} className="min-h-10 rounded-full bg-amber-400 px-5 text-sm font-semibold text-slate-900 hover:bg-amber-300">
              지금 시작 ({size}명{size > filled ? ", 빈자리는 봇" : ""})
            </button>
          )}
          {amHost && filled < MIN_PLAYERS && <p className="text-xs break-keep text-white/55 light:text-slate-500">최소 {MIN_PLAYERS}명이 필요해요 — 봇을 넣어도 돼요.</p>}
          {!amHost && <p className="text-xs text-white/55 light:text-slate-500">자리가 다 차거나 방장이 시작하면 바로 들어가요.</p>}
        </>
      )}
      <button type="button" onClick={handleLeave} className="tap-44 px-2 text-xs text-white/60 underline-offset-2 hover:underline light:text-slate-500">
        나가기
      </button>
    </div>,
  );
}
