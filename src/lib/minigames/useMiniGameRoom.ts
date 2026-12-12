"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RealtimeChannel, RealtimePresenceState } from "@supabase/supabase-js";
import { v4 as uuid } from "uuid";
import { getSupabase } from "@/lib/supabase/client";
import {
  botValue,
  commitHash,
  deriveSession,
  idleValue,
  INVALID,
  MINI_INFO,
  pickTimeoutMs,
  reactionDelayMs,
  REACTION_TIMEOUT_MS,
  REVEAL_GRACE_MS,
  roundLeadInMs,
  type MiniCommit,
  type MiniKind,
  type MiniParticipant,
  type MiniPurpose,
  type MiniReveal,
  type MiniSessionView,
  type MiniStart,
} from "./engine";

/**
 * 미니게임 세션의 네트워크 어댑터. 채팅의 `useRealtimeChat`처럼 **자기 채널을 직접 연다**
 * (`mg-<channelKey>`) — 그래서 각 게임의 방 채널 프로토콜을 건드리지 않고 어떤 방에든 붙는다.
 *
 * 채널에 흐르는 건 전부 `mg` 이벤트 하나(`payload.t`로 구분):
 *  - `start`   진행자가 새 세션을 연다(참가자·시드 포함)
 *  - `commit`  내 선택의 해시
 *  - `reveal`  내 선택 원문(+salt). 살아있는 사람 전원의 커밋이 모인 뒤에만 보낸다
 *  - `cancel`  진행자가 세션을 접는다
 *  - `sync-req`/`sync`  늦게 들어온(재접속한) 클라이언트가 지금까지의 이벤트를 받아 간다
 *
 * 상태는 이벤트 목록뿐이고 화면용 상황은 매 렌더 `deriveSession`으로 다시 계산한다.
 * 봇 값·시간 초과는 진행자(start.by) 클라이언트의 400ms 틱이 `forced` 공개로 처리한다.
 */

type Wire =
  | { t: "start"; start: MiniStart }
  | { t: "commit"; c: MiniCommit }
  | { t: "reveal"; r: MiniReveal }
  | { t: "cancel"; sid: string; from: string }
  | { t: "sync-req"; from: string }
  | { t: "sync"; start: MiniStart; commits: MiniCommit[]; reveals: MiniReveal[] };

export interface MiniTallyRow {
  name: string;
  wins: number;
}

interface Store {
  start: MiniStart | null;
  commits: MiniCommit[];
  reveals: MiniReveal[];
  /** `${sid}|${round}` → 이 클라이언트가 그 라운드를 처음 본 시각(performance.now). */
  roundSeenAt: Record<string, number>;
  /** 이 채널에서 끝난 판들의 승수(이 기기가 본 것만). */
  tally: Record<string, MiniTallyRow>;
  recorded: string[];
  presence: string[];
  dismissedSid: string | null;
}

const EMPTY: Store = { start: null, commits: [], reveals: [], roundSeenAt: {}, tally: {}, recorded: [], presence: [], dismissedSid: null };

const commitKey = (c: MiniCommit) => `${c.sid}|${c.round}|${c.id}`;
const revealKey = (r: MiniReveal) => `${r.sid}|${r.round}|${r.id}|${r.forced ? 1 : 0}|${r.from}`;
const roundKey = (sid: string, round: number) => `${sid}|${round}`;

function mergeUnique<T>(list: T[], add: T[], keyOf: (x: T) => string): T[] {
  if (add.length === 0) return list;
  const seen = new Set(list.map(keyOf));
  const out = [...list];
  for (const x of add) {
    const k = keyOf(x);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(x);
    }
  }
  return out;
}

/** 새 세션 시작을 받아들일지 — 진행 중인 판을 남이 덮어쓰지 못하게. */
function acceptsStart(store: Store, next: MiniStart): boolean {
  const cur = store.start;
  if (!cur) return true;
  if (cur.sid === next.sid) return false;
  if (next.by === cur.by) return true;
  const view = deriveSession(cur, store.commits, store.reveals);
  return view.done || !store.presence.includes(cur.by);
}

function reduce(store: Store, msg: Wire): Store {
  switch (msg.t) {
    case "start":
      if (!acceptsStart(store, msg.start)) return store;
      return { ...store, start: msg.start, commits: [], reveals: [], dismissedSid: null };
    case "commit":
      if (!store.start || msg.c.sid !== store.start.sid) return store;
      return { ...store, commits: mergeUnique(store.commits, [msg.c], commitKey) };
    case "reveal":
      if (!store.start || msg.r.sid !== store.start.sid) return store;
      return { ...store, reveals: mergeUnique(store.reveals, [msg.r], revealKey) };
    case "cancel":
      if (!store.start || store.start.sid !== msg.sid || store.start.by !== msg.from) return store;
      return { ...store, start: null, commits: [], reveals: [] };
    case "sync": {
      if (store.start?.sid === msg.start.sid) {
        return {
          ...store,
          commits: mergeUnique(store.commits, msg.commits, commitKey),
          reveals: mergeUnique(store.reveals, msg.reveals, revealKey),
        };
      }
      if (!acceptsStart(store, msg.start)) return store;
      return { ...store, start: msg.start, commits: msg.commits, reveals: msg.reveals, dismissedSid: null };
    }
    case "sync-req":
      return store;
  }
}

/** 이벤트 반영 뒤 파생 기록(라운드 첫 관측 시각, 승수)을 갱신한다. 이벤트 핸들러에서만 호출. */
function afterApply(store: Store, now: number): Store {
  if (!store.start) return store;
  const view = deriveSession(store.start, store.commits, store.reveals);
  let next = store;
  const rk = roundKey(store.start.sid, view.round);
  if (!view.done && next.roundSeenAt[rk] === undefined) next = { ...next, roundSeenAt: { ...next.roundSeenAt, [rk]: now } };
  if (view.done && view.winner && !next.recorded.includes(store.start.sid)) {
    const p = store.start.participants.find((x) => x.id === view.winner);
    const row = next.tally[view.winner] ?? { name: p?.name ?? "?", wins: 0 };
    next = { ...next, recorded: [...next.recorded, store.start.sid], tally: { ...next.tally, [view.winner]: { name: row.name, wins: row.wins + 1 } } };
  }
  return next;
}

function randomSalt(): string {
  const a = new Uint32Array(4);
  crypto.getRandomValues(a);
  return Array.from(a, (x) => x.toString(16)).join("");
}

export interface UseMiniGameRoomOptions {
  /** 채널 구분자 — 같은 값을 쓰는 클라이언트끼리 같은 미니게임을 본다. null이면 연결 안 함. */
  channelKey: string | null;
  /** 이 기기의 참가자 id(deviceId)와 표시 이름. */
  me: { id: string; name: string } | null;
}

export interface MiniGameRoom {
  connected: boolean;
  meId: string | null;
  view: MiniSessionView | null;
  presence: string[];
  tally: Record<string, MiniTallyRow>;
  dismissed: boolean;
  /** 진행자가 채널을 떠났는가(진행 중인 판이 멈춤 → 누구나 새 판 시작 가능). */
  hostGone: boolean;
  /** 이 기기가 지금 라운드에 이미 냈는가(에코 전 낙관적 표시 포함). */
  submittedThisRound: boolean;
  /** 이 라운드를 이 기기가 처음 본 시각(performance.now 기준). */
  roundSeenAt: number | null;
  startSession: (input: { kind: MiniKind; purpose: MiniPurpose; title?: string; participants: MiniParticipant[] }) => string | null;
  submit: (value: number) => void;
  cancel: () => void;
  dismiss: () => void;
}

export function useMiniGameRoom({ channelKey, me }: UseMiniGameRoomOptions): MiniGameRoom {
  const [store, setStore] = useState<Store>(EMPTY);
  const storeRef = useRef<Store>(EMPTY);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const [connected, setConnected] = useState(false);
  const meRef = useRef(me);
  useEffect(() => {
    meRef.current = me;
  }, [me]);
  const meId = me?.id ?? null;

  /** 내 비공개 선택: `${sid}|${round}` → 값과 salt. 공개 때까지 이 기기에만 있다. */
  const pendingRef = useRef(new Map<string, { value: number; salt: string }>());
  /** 이미 보낸 공개/대리 공개 — 틱마다 중복 전송 방지. */
  const sentRef = useRef(new Set<string>());
  const [optimistic, setOptimistic] = useState<string | null>(null);
  /** 진행자: 공개 대기 시작 시각 / 봇 반응시간(라운드별 한 번만 뽑음). */
  const graceRef = useRef(new Map<string, number>());
  const botMsRef = useRef(new Map<string, number>());

  const apply = useCallback((msg: Wire) => {
    const next = afterApply(reduce(storeRef.current, msg), performance.now());
    if (next === storeRef.current) return;
    storeRef.current = next;
    setStore(next);
  }, []);

  const send = useCallback((msg: Wire) => {
    channelRef.current?.send({ type: "broadcast", event: "mg", payload: msg });
  }, []);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase || !channelKey || !meId) return;
    const channel = supabase.channel(`mg-${channelKey}`, {
      config: { broadcast: { self: true }, presence: { key: meId } },
    });
    channelRef.current = channel;

    channel.on("broadcast", { event: "mg" }, ({ payload }) => {
      const msg = payload as Wire | undefined;
      if (!msg || typeof msg !== "object") return;
      if (msg.t === "sync-req") {
        const s = storeRef.current;
        // 끝난 판은 넘기지 않는다 — 늦게 온 사람에게 지난 결과 창이 뜨지 않게.
        if (s.start && msg.from !== meId && !deriveSession(s.start, s.commits, s.reveals).done) {
          channel.send({ type: "broadcast", event: "mg", payload: { t: "sync", start: s.start, commits: s.commits, reveals: s.reveals } satisfies Wire });
        }
        return;
      }
      apply(msg);
    });
    channel.on("presence", { event: "sync" }, () => {
      const raw = channel.presenceState() as RealtimePresenceState<{ id: string }>;
      const ids = Object.keys(raw).sort();
      const prev = storeRef.current.presence;
      if (ids.join(",") === prev.join(",")) return;
      storeRef.current = { ...storeRef.current, presence: ids };
      setStore(storeRef.current);
    });
    channel.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        setConnected(true);
        await channel.track({ id: meId });
        channel.send({ type: "broadcast", event: "mg", payload: { t: "sync-req", from: meId } satisfies Wire });
      } else if (status === "CLOSED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        setConnected(false);
      }
    });

    return () => {
      supabase.removeChannel(channel);
      if (channelRef.current === channel) channelRef.current = null;
      storeRef.current = EMPTY;
      setStore(EMPTY);
      setConnected(false);
    };
  }, [channelKey, meId, apply]);

  const view = useMemo(() => (store.start ? deriveSession(store.start, store.commits, store.reveals) : null), [store.start, store.commits, store.reveals]);

  // 진행 중인 판이 있으면 400ms 틱: (1) 내 공개 (2) 진행자라면 봇 값·시간 초과 처리.
  const activeSid = view && !view.done ? view.start.sid : null;
  useEffect(() => {
    if (!activeSid || !meId) return;
    const tick = () => {
      const s = storeRef.current;
      if (!s.start || s.start.sid !== activeSid) return;
      const v = deriveSession(s.start, s.commits, s.reveals);
      if (v.done) return;
      const start = s.start;
      const info = MINI_INFO[start.kind];
      const r = v.round;
      const rk = roundKey(start.sid, r);
      const humansAlive = v.alive.filter((id) => !start.participants.find((p) => p.id === id)?.bot);
      const botsAlive = v.alive.filter((id) => start.participants.find((p) => p.id === id)?.bot);
      // 커밋했거나 진행자가 대신 낸 사람은 "냈다"로 본다 — 안 그러면 대리 공개된 사람 때문에 공개가 멈춘다.
      const allHumansCommitted = humansAlive.every((id) => v.committed.includes(id) || v.revealed.includes(id));

      // (1) 내 공개: 살아있는 사람 전원 커밋이 모인 뒤에만.
      const mine = pendingRef.current.get(rk);
      if (info.commit && mine && allHumansCommitted && !sentRef.current.has(`own|${rk}`)) {
        sentRef.current.add(`own|${rk}`);
        send({ t: "reveal", r: { sid: start.sid, round: r, id: meId, value: mine.value, salt: mine.salt, from: meId } });
      }

      if (start.by !== meId) return;
      const seenAt = s.roundSeenAt[rk];
      if (seenAt === undefined) return;
      const elapsed = performance.now() - seenAt - roundLeadInMs(start.kind, r);
      const force = (id: string, value: number, tag: string) => {
        const k = `${tag}|${rk}|${id}`;
        if (sentRef.current.has(k)) return;
        sentRef.current.add(k);
        send({ t: "reveal", r: { sid: start.sid, round: r, id, value, forced: true, from: meId } });
      };

      if (info.commit) {
        // 봇: 사람 전원이 커밋한 뒤에 공개(봇 수를 보고 낼 수 없게).
        // 사람이 다 탈락해 봇끼리만 남아도 관전할 수 있게 최소 1.2초는 "생각"한다.
        if (allHumansCommitted && elapsed > 1_200) for (const id of botsAlive) force(id, botValue(start.kind, v.alive.length), "bot");
        // 안 낸 사람: 무작위로 대신 냄.
        if (elapsed > pickTimeoutMs(start.kind, start.seed, r)) {
          for (const id of humansAlive) if (!v.committed.includes(id)) force(id, idleValue(start.kind, v.alive.length), "idle");
        }
        // 커밋하고 공개 안 하는 사람: 몰수패.
        if (allHumansCommitted) {
          const graceKey = `grace|${rk}`;
          const graceStart = graceRef.current.get(graceKey) ?? performance.now();
          graceRef.current.set(graceKey, graceStart);
          if (performance.now() - graceStart > REVEAL_GRACE_MS) {
            for (const id of humansAlive) if (!v.revealed.includes(id)) force(id, INVALID, "forfeit");
          }
        }
      } else {
        // 반응속도: 봇은 신호 + 자기 반응시간 뒤에, 안 누른 사람은 시간 초과.
        const signal = reactionDelayMs(start.seed, r);
        for (const id of botsAlive) {
          const ms = botMsRef.current.get(`${rk}|${id}`) ?? botValue("reaction", v.alive.length);
          botMsRef.current.set(`${rk}|${id}`, ms);
          if (elapsed > signal + ms) force(id, ms, "bot");
        }
        if (elapsed > pickTimeoutMs(start.kind, start.seed, r)) {
          for (const id of humansAlive) if (!v.revealed.includes(id)) force(id, REACTION_TIMEOUT_MS, "idle");
        }
      }
    };
    const timer = window.setInterval(tick, 400);
    tick();
    return () => window.clearInterval(timer);
  }, [activeSid, meId, send]);

  const startSession = useCallback<MiniGameRoom["startSession"]>(
    ({ kind, purpose, title, participants }) => {
      const self = meRef.current;
      if (!self || !channelRef.current) return null;
      const start: MiniStart = {
        sid: uuid(),
        kind,
        purpose,
        title,
        participants,
        seed: Math.floor(Math.random() * 2 ** 31),
        by: self.id,
        at: Date.now(),
      };
      if (!acceptsStart(storeRef.current, start)) return null;
      send({ t: "start", start });
      return start.sid;
    },
    [send],
  );

  const submit = useCallback(
    (value: number) => {
      const self = meRef.current;
      const s = storeRef.current;
      if (!self || !s.start) return;
      const v = deriveSession(s.start, s.commits, s.reveals);
      if (v.done || !v.alive.includes(self.id)) return;
      const rk = roundKey(s.start.sid, v.round);
      if (sentRef.current.has(`submit|${rk}`)) return;
      sentRef.current.add(`submit|${rk}`);
      setOptimistic(rk);
      if (MINI_INFO[s.start.kind].commit) {
        const salt = randomSalt();
        pendingRef.current.set(rk, { value, salt });
        send({ t: "commit", c: { sid: s.start.sid, round: v.round, id: self.id, hash: commitHash(s.start.sid, v.round, self.id, value, salt) } });
      } else {
        send({ t: "reveal", r: { sid: s.start.sid, round: v.round, id: self.id, value, from: self.id } });
      }
    },
    [send],
  );

  const cancel = useCallback(() => {
    const s = storeRef.current;
    const self = meRef.current;
    if (!s.start || !self || s.start.by !== self.id) return;
    send({ t: "cancel", sid: s.start.sid, from: self.id });
  }, [send]);

  const dismiss = useCallback(() => {
    const s = storeRef.current;
    if (!s.start) return;
    storeRef.current = { ...s, dismissedSid: s.start.sid };
    setStore(storeRef.current);
  }, []);

  const rk = view ? roundKey(view.start.sid, view.round) : null;
  const submittedThisRound = !!view && !!meId && !view.done && (optimistic === rk || view.committed.includes(meId) || view.revealed.includes(meId));

  return {
    connected,
    meId,
    view,
    presence: store.presence,
    tally: store.tally,
    dismissed: !!view && store.dismissedSid === view.start.sid,
    hostGone: !!view && !view.done && store.presence.length > 0 && !store.presence.includes(view.start.by),
    submittedThisRound,
    roundSeenAt: rk ? (store.roundSeenAt[rk] ?? null) : null,
    startSession,
    submit,
    cancel,
    dismiss,
  };
}
