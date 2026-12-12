/**
 * 미니게임 4종(✊ 가위바위보 · 🎲 주사위 대결 · ⚡ 반응속도 · 🔢 숫자 맞히기) — 순수 규칙 엔진.
 *
 * 어떤 게임 방에든 붙일 수 있는 공용 "결정 장치"다. 쓰임새는 두 가지:
 *  - `first-player`: 본게임 시작 전에 선(先)을 정한다 (예: SplendorGame.tsx).
 *  - `free`: 그냥 즐기는 한 판 — 마피아 유령 대기실처럼 탈락자끼리 노는 용도.
 *
 * ## 세션 모델
 * 한 판(세션)은 `MiniStart` 하나 + 라운드별 `MiniCommit`/`MiniReveal` 이벤트 묶음이다.
 * `deriveSession`은 이 이벤트 집합을 접어서(fold) 현재 상황을 계산하는 순수 함수라서
 * 이벤트가 어떤 순서로 도착하든 같은 집합이면 모든 클라이언트가 같은 결과에 도달한다
 * (락스텝과 같은 원리 — ARCHITECTURE.md §1).
 *
 * ## 숨김 정보: 커밋 → 공개
 * 가위바위보·숫자·주사위는 "동시에 낸다"가 핵심인데 Realtime 브로드캐스트는 먼저 보낸 사람의
 * 값이 상대에게 먼저 보인다(docs/architecture.md §2 신뢰 모델). 그래서 각자 먼저
 * `sha256(sid|round|id|value|salt)`만 보내고(commit), 살아있는 사람 전원의 커밋이 모인 뒤에야
 * 원래 값과 salt를 공개(reveal)한다. 공개값이 커밋과 다르면 그 라운드는 몰수패(`INVALID`).
 * 주사위는 각자 낸 난수(nonce) 전부를 섞어서 굴리므로 진행자를 포함해 누구도 결과를 조작할 수 없다.
 * 반응속도는 신호 이후 각자 기기에서 잰 시간을 그대로 보고한다(핑과 무관하지만 자기 신고 —
 * 100ms 미만은 "예측 입력"으로 부정 출발 처리).
 *
 * ## 진행자(start.by)
 * 봇의 선택과 시간 초과 처리는 세션을 시작한 사람(진행자)만 `forced` 공개로 보낼 수 있다.
 * 봇 값은 사람 전원의 커밋이 모인 뒤에 공개하므로 봇의 수를 보고 낼 수 없다. 커밋해 놓고
 * 공개를 안 하는 사람(결과를 보고 버티기)은 몰수패, 아예 안 낸 사람은 무작위 값으로 대신 낸다.
 */

import { seededRng } from "@/lib/rng";
import { sha256Hex } from "./sha256";

export type MiniKind = "rps" | "dice" | "reaction" | "number";
export type MiniPurpose = "first-player" | "free";

export const MINI_KINDS: readonly MiniKind[] = ["rps", "dice", "reaction", "number"];

export interface MiniKindInfo {
  icon: string;
  label: string;
  /** 한 줄 규칙 — 미니게임 화면 상단에 항상 보인다(첫 판 유저 온보딩). */
  rule: string;
  /** 커밋→공개 2단계가 필요한가(동시 비공개 선택). 반응속도만 false. */
  commit: boolean;
  /** 이 인원 이상에서 추천(가위바위보는 다인원이면 비김이 잦다). */
  bestFor: string;
}

export const MINI_INFO: Record<MiniKind, MiniKindInfo> = {
  rps: {
    icon: "✊",
    label: "가위바위보",
    rule: "동시에 내요. 두 가지 손만 나오면 이긴 손만 남고, 한 가지거나 세 가지 모두 나오면 비겨서 다시 해요.",
    commit: true,
    bestFor: "2~3명 추천",
  },
  dice: {
    icon: "🎲",
    label: "주사위 대결",
    rule: "모두 주사위 2개를 굴려 합이 가장 큰 사람이 이겨요. 같으면 동점자끼리 다시 굴려요.",
    commit: true,
    bestFor: "인원 무관",
  },
  reaction: {
    icon: "⚡",
    label: "반응속도",
    rule: "「지금!」 신호가 뜨면 가장 빨리 누른 사람이 이겨요. 신호 전에 누르면 부정 출발로 탈락해요.",
    commit: false,
    bestFor: "인원 무관",
  },
  number: {
    icon: "🔢",
    label: "숫자 맞히기",
    rule: "0~100 중 숫자 하나를 몰래 내요. 3명 이상이면 모두의 평균×⅔, 2명이면 제출 뒤 정해지는 비밀 숫자에 가장 가까운 사람이 이겨요.",
    commit: true,
    bestFor: "3명 이상 추천",
  },
};

export interface MiniParticipant {
  /** 사람은 deviceId, 봇은 `bot-<seat>` 같은 호출자 정의 id. */
  id: string;
  name: string;
  bot?: boolean;
}

export interface MiniStart {
  sid: string;
  kind: MiniKind;
  purpose: MiniPurpose;
  /** 화면 제목 보조 문구(예: "선 정하기"). */
  title?: string;
  participants: MiniParticipant[];
  seed: number;
  /** 진행자 — 봇 값과 시간 초과(forced 공개)를 보낼 수 있는 유일한 사람. */
  by: string;
  at: number;
}

export interface MiniCommit {
  sid: string;
  round: number;
  id: string;
  hash: string;
}

export interface MiniReveal {
  sid: string;
  round: number;
  id: string;
  value: number;
  salt?: string;
  /** 진행자가 대신 낸 값(봇·시간 초과). 커밋 검증을 건너뛴다. */
  forced?: boolean;
  /** 보낸 사람 deviceId. forced는 start.by일 때만, 일반 공개는 본인일 때만 인정. */
  from: string;
}

/** 커밋해 놓고 공개하지 않았거나 커밋과 다른 값을 공개 — 그 라운드 몰수패. */
export const INVALID = -2;
/** 반응속도: 신호 전에 누름. */
export const FALSE_START = -1;
/** 반응속도: 신호 후 이 시간 안에 안 누르면 이 값으로 처리(지각). */
export const REACTION_TIMEOUT_MS = 9999;
/** 반응속도: 이보다 빠르면 사람이 반응한 게 아니라 예측 입력으로 본다. */
export const REACTION_MIN_HUMAN_MS = 100;
/** 이 라운드까지도 결판이 안 나면 남은 사람 중 추첨. */
export const MAX_ROUNDS = 5;

export const RPS_ICON = ["✊", "✋", "✌️"] as const;
export const RPS_LABEL = ["바위", "보", "가위"] as const;

export type RoundOutcome = "decided" | "narrowed" | "draw" | "lottery";

export interface MiniRoundResult {
  round: number;
  /** 이 라운드에 참가한(살아있던) 사람들, 참가 순서. */
  contenders: string[];
  values: Record<string, number>;
  /** 주사위: 각자 굴린 두 눈(몰수면 [0,0]). */
  dice?: Record<string, [number, number]>;
  /** 숫자 맞히기: 목표 숫자. */
  target?: number;
  /** 숫자 맞히기: 목표를 정한 방식. */
  targetRule?: "two-thirds" | "secret";
  survivors: string[];
  eliminated: string[];
  outcome: RoundOutcome;
}

export interface MiniSessionView {
  start: MiniStart;
  /** 지금 진행 중인 라운드(1부터). done이면 마지막 라운드 다음 번호. */
  round: number;
  alive: string[];
  rounds: MiniRoundResult[];
  done: boolean;
  winner: string | null;
  /** 1위(승자)부터 — 늦게 탈락할수록 앞. 같은 라운드 탈락자는 참가 순서. */
  ranking: string[];
  /** 현재 라운드에 커밋을 마친 사람(커밋형 게임만). */
  committed: string[];
  /** 현재 라운드에 공개(또는 대리 공개)까지 끝난 사람. */
  revealed: string[];
}

// ---------------------------------------------------------------------------
// 해시 / 시드 유틸
// ---------------------------------------------------------------------------

export function commitHash(sid: string, round: number, id: string, value: number, salt: string): string {
  return sha256Hex(`${sid}|${round}|${id}|${value}|${salt}`);
}

/** 문자열 → 32비트 시드(FNV-1a). 시드·라운드·추가 재료를 섞는다. */
export function mixSeed(seed: number, round: number, extra = ""): number {
  const s = `${seed}|${round}|${extra}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** 반응속도 라운드의 신호 지연(ms) — 1.5~4초. 모든 클라이언트가 같은 값을 쓴다. */
export function reactionDelayMs(seed: number, round: number): number {
  return 1500 + Math.floor(seededRng(mixSeed(seed, round, "signal"))() * 2500);
}

/** 사람이 고르는 데 주는 시간(ms). 반응속도는 신호 지연 + 4초. */
export function pickTimeoutMs(kind: MiniKind, seed: number, round: number): number {
  switch (kind) {
    case "rps":
      return 15_000;
    case "dice":
      return 12_000;
    case "number":
      return 25_000;
    case "reaction":
      return reactionDelayMs(seed, round) + 4_000;
  }
}

/**
 * 라운드가 열린 뒤 입력/신호까지 두는 여유(ms). 2라운드부터는 직전 결과를 읽을 시간,
 * 반응속도 1라운드는 규칙을 읽을 시간. 시간 초과·반응 신호는 모두 이 뒤부터 센다.
 */
export function roundLeadInMs(kind: MiniKind, round: number): number {
  if (round > 1) return 2_200;
  return kind === "reaction" ? 3_000 : 0;
}

/** 전원 커밋 뒤 공개를 기다려 주는 시간 — 넘기면 몰수패. */
export const REVEAL_GRACE_MS = 6_000;

// ---------------------------------------------------------------------------
// 값 검증
// ---------------------------------------------------------------------------

function isValidValue(kind: MiniKind, v: number): boolean {
  if (!Number.isInteger(v)) return false;
  switch (kind) {
    case "rps":
      return v >= 0 && v <= 2;
    case "number":
      return v >= 0 && v <= 100;
    case "dice":
      return v >= 0;
    case "reaction":
      return v === FALSE_START || (v >= 0 && v <= REACTION_TIMEOUT_MS);
  }
}

// ---------------------------------------------------------------------------
// 라운드 판정
// ---------------------------------------------------------------------------

/** paper(1) > rock(0), scissors(2) > paper(1), rock(0) > scissors(2). */
export function rpsBeats(a: number, b: number): boolean {
  return (a - b + 3) % 3 === 1;
}

function combinedKey(contenders: string[], values: Record<string, number>): string {
  return [...contenders]
    .sort()
    .map((id) => `${id}:${values[id]}`)
    .join(",");
}

export function resolveRound(start: MiniStart, round: number, contenders: string[], values: Record<string, number>): MiniRoundResult {
  const { kind, seed } = start;
  const valid = contenders.filter((id) => isValidValue(kind, values[id]));
  let survivors: string[];
  const extra: Partial<MiniRoundResult> = {};

  switch (kind) {
    case "rps": {
      const shapes = [...new Set(valid.map((id) => values[id]))];
      if (shapes.length === 2) {
        const [a, b] = shapes;
        const win = rpsBeats(a, b) ? a : b;
        survivors = valid.filter((id) => values[id] === win);
      } else {
        survivors = valid;
      }
      break;
    }
    case "dice": {
      const rng = seededRng(mixSeed(seed, round, combinedKey(contenders, values)));
      const dice: Record<string, [number, number]> = {};
      for (const id of contenders) {
        dice[id] = valid.includes(id) ? [1 + Math.floor(rng() * 6), 1 + Math.floor(rng() * 6)] : [0, 0];
      }
      const best = Math.max(...valid.map((id) => dice[id][0] + dice[id][1]));
      survivors = valid.filter((id) => dice[id][0] + dice[id][1] === best);
      extra.dice = dice;
      break;
    }
    case "number": {
      if (valid.length >= 3) {
        const avg = valid.reduce((s, id) => s + values[id], 0) / valid.length;
        extra.target = Math.round((avg * 2) / 3);
        extra.targetRule = "two-thirds";
      } else {
        extra.target = Math.floor(seededRng(mixSeed(seed, round, combinedKey(contenders, values)))() * 101);
        extra.targetRule = "secret";
      }
      const t = extra.target;
      const best = Math.min(...valid.map((id) => Math.abs(values[id] - t)));
      survivors = valid.filter((id) => Math.abs(values[id] - t) === best);
      break;
    }
    case "reaction": {
      const clean = valid.filter((id) => values[id] >= REACTION_MIN_HUMAN_MS);
      const best = Math.min(...clean.map((id) => values[id]));
      survivors = clean.filter((id) => values[id] === best);
      break;
    }
  }

  // 전원 몰수/부정 출발 → 아무도 못 이겼으니 그대로 다시.
  if (survivors.length === 0) survivors = [...contenders];

  let outcome: RoundOutcome = survivors.length === contenders.length ? "draw" : survivors.length === 1 ? "decided" : "narrowed";
  if (survivors.length > 1 && round >= MAX_ROUNDS) {
    const pick = survivors[Math.floor(seededRng(mixSeed(seed, round, "lottery"))() * survivors.length)];
    survivors = [pick];
    outcome = "lottery";
  }

  return {
    round,
    contenders,
    values: Object.fromEntries(contenders.map((id) => [id, values[id]])),
    ...extra,
    survivors,
    eliminated: contenders.filter((id) => !survivors.includes(id)),
    outcome,
  };
}

// ---------------------------------------------------------------------------
// 세션 접기
// ---------------------------------------------------------------------------

const key = (round: number, id: string) => `${round}|${id}`;

/**
 * 받은 이벤트 전부로 현재 세션 상태를 계산한다. 같은 이벤트 집합이면 도착 순서와 무관하게
 * 같은 결과. 다른 세션(sid)의 이벤트는 무시한다.
 */
export function deriveSession(start: MiniStart, commits: readonly MiniCommit[], reveals: readonly MiniReveal[]): MiniSessionView {
  const info = MINI_INFO[start.kind];
  const byId = new Map(start.participants.map((p) => [p.id, p]));

  const commitMap = new Map<string, MiniCommit>();
  for (const c of commits) {
    if (c.sid !== start.sid || !byId.has(c.id)) continue;
    const k = key(c.round, c.id);
    if (!commitMap.has(k)) commitMap.set(k, c); // 첫 커밋만 인정 — 바꿔치기 방지
  }

  // 본인 공개 > 진행자 대리 공개. 본인 공개는 커밋과 맞아야 인정.
  const own = new Map<string, MiniReveal>();
  const forced = new Map<string, MiniReveal>();
  for (const r of reveals) {
    if (r.sid !== start.sid) continue;
    const p = byId.get(r.id);
    if (!p) continue;
    const k = key(r.round, r.id);
    if (r.forced) {
      if (r.from === start.by && !forced.has(k)) forced.set(k, r);
    } else if (r.from === r.id && !p.bot && !own.has(k)) {
      own.set(k, r);
    }
  }

  /** 이 사람의 이 라운드 값. 아직 확정할 수 없으면 undefined. */
  function valueOf(round: number, id: string): number | undefined {
    const k = key(round, id);
    const mine = own.get(k);
    if (mine) {
      if (!info.commit) return mine.value;
      const c = commitMap.get(k);
      if (c) return c.hash === commitHash(start.sid, round, id, mine.value, mine.salt ?? "") ? mine.value : INVALID;
      // 커밋이 아직 안 왔으면 대리 공개가 있는지 본다.
    }
    const f = forced.get(k);
    if (f) return f.value;
    return undefined;
  }

  let alive = start.participants.map((p) => p.id);
  const rounds: MiniRoundResult[] = [];
  let round = 1;
  while (alive.length > 1) {
    const values: Record<string, number> = {};
    let complete = true;
    for (const id of alive) {
      const v = valueOf(round, id);
      if (v === undefined) {
        complete = false;
        break;
      }
      values[id] = v;
    }
    if (!complete) break;
    const res = resolveRound(start, round, alive, values);
    rounds.push(res);
    alive = res.survivors;
    round += 1;
  }

  const done = alive.length <= 1;
  const winner = alive.length === 1 ? alive[0] : null;
  const ranking: string[] = winner ? [winner] : [];
  for (let i = rounds.length - 1; i >= 0; i--) ranking.push(...rounds[i].eliminated);

  const committed = done || !info.commit ? [] : alive.filter((id) => commitMap.has(key(round, id)));
  const revealed = done ? [] : alive.filter((id) => valueOf(round, id) !== undefined);

  return { start, round, alive, rounds, done, winner, ranking, committed, revealed };
}

// ---------------------------------------------------------------------------
// 봇 / 대리 값
// ---------------------------------------------------------------------------

/**
 * 봇이 낼 값. 가위바위보·주사위는 무작위, 숫자는 3명 이상이면 "평균×⅔" 게임에서 흔한
 * 2~3단계 추론 구간(15~34), 반응속도는 사람 상위권과 비슷한 230~449ms.
 */
export function botValue(kind: MiniKind, contenderCount: number, rng: () => number = Math.random): number {
  switch (kind) {
    case "rps":
      return Math.floor(rng() * 3);
    case "dice":
      return Math.floor(rng() * 2 ** 31);
    case "number":
      return contenderCount >= 3 ? 15 + Math.floor(rng() * 20) : Math.floor(rng() * 101);
    case "reaction":
      return 230 + Math.floor(rng() * 220);
  }
}

/** 아예 아무것도 안 낸(자리 비운) 사람 대신 낼 값 — 반응속도는 지각 처리. */
export function idleValue(kind: MiniKind, contenderCount: number, rng: () => number = Math.random): number {
  return kind === "reaction" ? REACTION_TIMEOUT_MS : botValue(kind, contenderCount, rng);
}

/** 화면 표시용: 이 라운드에서 이 사람이 낸 값을 사람이 읽을 수 있게. */
export function describeValue(result: MiniRoundResult, kind: MiniKind, id: string): string {
  const v = result.values[id];
  if (v === INVALID) return "몰수";
  switch (kind) {
    case "rps":
      return `${RPS_ICON[v]} ${RPS_LABEL[v]}`;
    case "dice": {
      const d = result.dice?.[id] ?? [0, 0];
      return `${DICE_FACE[d[0]] ?? "–"}${DICE_FACE[d[1]] ?? "–"} = ${d[0] + d[1]}`;
    }
    case "number":
      return `${v} (차이 ${Math.abs(v - (result.target ?? 0))})`;
    case "reaction":
      if (v === FALSE_START) return "부정 출발";
      if (v < REACTION_MIN_HUMAN_MS) return `${v}ms (예측 입력 · 부정 출발)`;
      if (v >= REACTION_TIMEOUT_MS) return "시간 초과";
      return `${v}ms`;
  }
}

export const DICE_FACE: Record<number, string> = { 1: "⚀", 2: "⚁", 3: "⚂", 4: "⚃", 5: "⚄", 6: "⚅" };

/** 라운드 결과 한 줄 요약. */
export function describeOutcome(result: MiniRoundResult, nameOf: (id: string) => string): string {
  switch (result.outcome) {
    case "draw":
      return "비겼어요! 다시 해요.";
    case "lottery":
      return `${MAX_ROUNDS}판째도 결판이 안 나서 추첨으로 ${nameOf(result.survivors[0])}님이 뽑혔어요.`;
    case "decided":
      return `${nameOf(result.survivors[0])}님이 이겼어요!`;
    case "narrowed":
      return `${result.survivors.map(nameOf).join(", ")}님이 다음 라운드로 올라가요.`;
  }
}
