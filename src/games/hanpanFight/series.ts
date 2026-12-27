/**
 * 한판 붙자! 방의 진행 (룰북 §3): 선수 고르기 → 대결 → 다음 도전자 → 순위.
 *
 * 방장 기기만 이 상태를 바꾸고, 바뀔 때마다 모두에게 통째로 보낸다. 시합 자체(누가 언제 무엇을 눌렀나)는
 * 여기 없다 — 두 선수의 기기가 입력만 주고받으며 각자 계산한다(rollback.ts). 그래서 방장이 나가도 마지막으로
 * 받은 이 상태만 있으면 누구든 이어서 진행할 수 있다.
 *
 * 함수는 모두 새 상태를 돌려주는 순수 함수다. 시간은 `tick`에 지난 ms로, 무작위는 `rnd`로 받는다.
 */

import { FIGHTERS, GAUGE_MAX, ROUND_SEC, SHOTS, STAGES, type StageId } from "./data";
import { SKILLS } from "./bot";
import { SIM_VERSION, maxHp, type Rules, type Sim } from "./sim";

export const GAME_ID = "hanpan-fight";
export const MIN_PLAYERS = 2;
/** 연승전은 한 번 지면 나머지가 다 싸울 때까지 기다린다. 6명이면 길어야 3분 남짓이다 */
export const MAX_PLAYERS = 6;

export const PICK_MS = 25_000;
export const LOAD_MS = 12_000;
/** 둘 다 준비돼도 대결 화면을 이만큼은 보여 준다 */
export const LOAD_MIN_MS = 1700;
export const RESULT_MS = 6000;
export const DUEL_RESULT_MS = 1500;
/** 이긴 선수가 다음 상대를 만나기 전에 회복하는 체력 (‰) */
export const HEAL = 400;
/** 자리를 비운 사람 대신 싸우는 AI의 단계 */
export const STAND_IN = 5;
/** 시합이 시작되고 이때까지 한 응원만 승부 예측으로 친다 */
export const GUESS_MS = 12_000;

export interface SeriesOptions {
  /** 둘이 할 때: 몇 번 이겨야 하나 (1 단판 · 2 = 3판 2승 · 3 = 5판 3승) */
  need: 1 | 2 | 3;
  /** 셋 이상: 한 사람이 링에 오르는 횟수. 0 = 인원에 맞춰 */
  laps: 0 | 1 | 2 | 3;
  stage: "mix" | StageId;
}
export const DEFAULT_OPTIONS: SeriesOptions = { need: 2, laps: 0, stage: "mix" };

export function sanitizeOptions(raw: unknown): SeriesOptions {
  const o = (raw ?? {}) as Partial<SeriesOptions>;
  return {
    need: o.need === 1 || o.need === 3 ? o.need : 2,
    laps: o.laps === 1 || o.laps === 2 || o.laps === 3 ? o.laps : 0,
    stage: STAGES.some((s) => s.id === o.stage) ? (o.stage as StageId) : "mix",
  };
}

export const lapsOf = (o: SeriesOptions, players: number) => o.laps || (players >= 5 ? 1 : 2);

export interface SeatRec {
  /** 고른 선수 · 고르기를 마쳤나 · 봇 단계 (0 = 사람) · 자리를 비워 AI가 대신 싸우나 */
  ch: number;
  ready: boolean;
  bot: number;
  away: boolean;
  /** 링에 오른 횟수 · 이긴 판 · 진 판 · 지금 연승 · 최다 연승 */
  in: number;
  w: number;
  l: number;
  run: number;
  best: number;
  /** 준 피해 · 최대 연속 · 완승 · 맞힌 승부 예측 */
  dmg: number;
  combo: number;
  perfect: number;
  guess: number;
}

export interface Match {
  no: number;
  /** [왼쪽, 오른쪽] 자리. 연승전은 이긴 사람이 왼쪽, 도전자가 오른쪽 */
  seats: [number, number];
  stage: number;
  rules: Rules;
  /** 상태를 새로 나눠 줄 때마다 오른다 (다른 번호의 입력은 버린다) */
  gen: number;
  loaded: [boolean, boolean];
  /** 자리마다 이길 것 같다고 응원한 쪽 (−1 없음) */
  bets: number[];
}

export interface LogRow {
  /** 이긴 자리 · 진 자리 · 그때의 연승 수 · 완승인가 */
  w: number;
  l: number;
  run: number;
  perfect: boolean;
}

export interface Series {
  v: 1;
  /** 시합 계산의 지문: 다른 버전끼리는 같은 시합을 계산할 수 없다 */
  sig: number;
  opt: SeriesOptions;
  phase: "pick" | "load" | "fight" | "result" | "over";
  /** 이 단계가 끝날 때까지 남은 ms (fight에서는 지난 ms) */
  left: number;
  seats: SeatRec[];
  queue: number[];
  match: Match | null;
  /** 이긴 선수가 다음 판에 들고 가는 것 (‰ · 기력) */
  carry: { seat: number; hp: number; gauge: number } | null;
  log: LogRow[];
  ranks: number[] | null;
  /** 이 방에서 지금까지 연 시합의 수: 다시 시작해도 번호가 겹치지 않아 옛 시합의 늦은 단추가 섞이지 않는다 */
  from: number;
}

/** 기술표·봇 버릇까지 넣은 지문. 하나라도 다르면 두 기기의 계산이 어긋난다 */
export const SIGNATURE: number = (() => {
  const text = JSON.stringify([SIM_VERSION, FIGHTERS, SHOTS, SKILLS]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h | 0;
})();

export type Rnd = () => number;
const int = (rnd: Rnd, n: number) => Math.min(n - 1, Math.floor(rnd() * n));

function shuffled(list: readonly number[], rnd: Rnd): number[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = int(rnd, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** `ch`가 없으면 아무 선수나. 봇은 바로 준비된다 */
export function newSeries(seats: { bot: number; ch?: number; away?: boolean }[], opt: SeriesOptions, rnd: Rnd, from = 0): Series {
  const order = seats.map((_, i) => i);
  return {
    v: 1,
    sig: SIGNATURE,
    opt,
    phase: "pick",
    left: PICK_MS,
    seats: seats.map((s) => ({
      ch: s.ch !== undefined && FIGHTERS[s.ch] ? s.ch : int(rnd, FIGHTERS.length),
      ready: s.bot > 0,
      bot: s.bot,
      away: !!s.away,
      in: 0, w: 0, l: 0, run: 0, best: 0, dmg: 0, combo: 0, perfect: 0, guess: 0,
    })),
    queue: seats.length > 2 ? shuffled(order, rnd) : order,
    match: null,
    carry: null,
    log: [],
    ranks: null,
    from,
  };
}

export const isDuel = (s: Series) => s.seats.length === 2;
/** 지금 단계에서 그 자리의 사람이 싸우나 (0 왼쪽 · 1 오른쪽 · −1 구경) */
export const sideOf = (s: Series, seat: number): 0 | 1 | -1 => (s.match?.seats[0] === seat ? 0 : s.match?.seats[1] === seat ? 1 : -1);
/** 사람이 조종하지 않는 자리의 봇 단계 */
const aiOf = (r: SeatRec) => (r.bot > 0 ? r.bot : r.away ? STAND_IN : 0);

/** 지금 선수를 바꿀 수 있나: 고르기 시간, 그리고 연승전에서 링 밖에 있는 동안 */
export function canPick(s: Series, seat: number): boolean {
  const r = s.seats[seat];
  if (!r || r.bot > 0 || s.phase === "over") return false;
  if (s.phase === "pick") return true;
  if (isDuel(s) || !s.match) return false;
  if (sideOf(s, seat) < 0) return true;
  return s.phase === "result" && s.log.at(-1)?.l === seat;
}

const withSeat = (s: Series, seat: number, patch: Partial<SeatRec>): Series => ({ ...s, seats: s.seats.map((r, i) => (i === seat ? { ...r, ...patch } : r)) });

export function pick(s: Series, seat: number, ch: number, ready: boolean): Series {
  if (!canPick(s, seat) || !FIGHTERS[ch]) return s;
  return withSeat(s, seat, { ch, ready: s.phase === "pick" ? ready : s.seats[seat].ready });
}

/** 응원. 시합마다 처음 응원한 쪽이 승부 예측이 된다 */
export function bet(s: Series, seat: number, side: number): Series {
  const m = s.match;
  if (!m || (side !== 0 && side !== 1) || !s.seats[seat] || sideOf(s, seat) >= 0 || m.bets[seat] >= 0) return s;
  if (s.phase !== "load" && !(s.phase === "fight" && s.left < GUESS_MS)) return s;
  return { ...s, match: { ...m, bets: m.bets.map((b, i) => (i === seat ? side : b)) } };
}

/** 그 쪽 기기가 3D를 다 불러왔다 */
export function loaded(s: Series, no: number, side: number): Series {
  const m = s.match;
  if (!m || m.no !== no || s.phase !== "load" || (side !== 0 && side !== 1) || m.loaded[side]) return s;
  return { ...s, match: { ...m, loaded: side === 0 ? [true, m.loaded[1]] : [m.loaded[0], true] } };
}

/** 자리를 비움/돌아옴. 싸우는 중이면 그 자리의 조종이 AI ↔ 사람으로 바뀌고 `gen`이 오른다 */
export function setAway(s: Series, seat: number, away: boolean): Series {
  const r = s.seats[seat];
  if (!r || r.bot > 0 || r.away === away) return s;
  const n = withSeat(s, seat, { away });
  const side = sideOf(s, seat);
  if (side === -1 || !n.match || (s.phase !== "fight" && s.phase !== "load")) return n;
  const ai: [number, number] = [...n.match.rules.ai];
  ai[side] = aiOf(n.seats[seat]);
  const ld: [boolean, boolean] = [...n.match.loaded];
  if (away) ld[side] = true;
  return { ...n, match: { ...n.match, gen: n.match.gen + 1, loaded: ld, rules: { ...n.match.rules, ai } } };
}

/**
 * 봇 자리에 사람이 들어왔다: 그 봇의 전적을 물려받는다. 싸우는 중이면 그 사람의 기기가 준비될 때까지
 * (setAway) AI가 마저 싸운다.
 */
export function claim(s: Series, seat: number): Series {
  return s.seats[seat]?.bot ? withSeat(s, seat, { bot: 0, away: true, ready: s.phase !== "pick" }) : s;
}

/** 이 시합을 처음부터 다시 연다 (이어 갈 상태를 가진 사람이 아무도 없다) */
export function reopen(s: Series): Series {
  const m = s.match;
  return m && s.phase === "fight" ? { ...s, phase: "load", left: LOAD_MS, match: { ...m, gen: m.gen + 1, loaded: [m.rules.ai[0] > 0, m.rules.ai[1] > 0] } } : s;
}

/** 상태를 새로 나눠 준다 (어긋났거나 다시 들어온 사람이 있다) */
export const bumpGen = (s: Series): Series => (s.match ? { ...s, match: { ...s.match, gen: s.match.gen + 1 } } : s);

function openMatch(s: Series, left: number, right: number, rnd: Rnd): Series {
  const duel = isDuel(s);
  const A = s.seats[left], B = s.seats[right];
  const keep = s.carry && s.carry.seat === left ? s.carry : null;
  const prev = s.match?.stage ?? -1;
  let stage = STAGES.findIndex((x) => x.id === s.opt.stage);
  if (stage < 0) {
    stage = int(rnd, prev < 0 ? STAGES.length : STAGES.length - 1);
    if (prev >= 0 && stage >= prev) stage++;
  }
  const ai: [number, number] = [aiOf(A), aiOf(B)];
  const rules: Rules = {
    chars: [A.ch, B.ch],
    need: duel ? s.opt.need : 1,
    sec: ROUND_SEC,
    hp: [keep ? keep.hp : 1000, 1000],
    gauge: [keep ? keep.gauge : 0, 0],
    ai,
    seed: 1 + int(rnd, 2_000_000_000),
  };
  return {
    ...s,
    phase: "load",
    left: LOAD_MS,
    seats: s.seats.map((r, i) => (i === right || (i === left && !keep) ? { ...r, in: r.in + 1 } : r)),
    queue: s.queue.filter((q) => q !== left && q !== right),
    match: { no: (s.match?.no ?? s.from) + 1, seats: [left, right], stage, rules, gen: 0, loaded: [ai[0] > 0, ai[1] > 0], bets: s.seats.map(() => -1) },
  };
}

/** 다음 도전자. 모두 정한 횟수만큼 올랐으면 −1 */
export function nextUp(s: Series): number {
  if (isDuel(s)) return -1;
  const q = s.queue[0];
  return q !== undefined && s.seats[q].in < lapsOf(s.opt, s.seats.length) ? q : -1;
}

function close(s: Series): Series {
  return { ...s, phase: "over", left: 0, ranks: ranksOf(s) };
}

/** 이긴 판 → 준 피해 순. 둘 다 같으면 같은 등수 */
export function ranksOf(s: Series): number[] {
  const better = (a: SeatRec, b: SeatRec) => a.w > b.w || (a.w === b.w && a.dmg > b.dmg);
  return s.seats.map((r) => 1 + s.seats.filter((o) => better(o, r)).length);
}

/** 시간을 흘린다. 단계가 끝나면 다음 단계로 넘어간다 */
export function tick(s: Series, dt: number, rnd: Rnd): Series {
  if (s.phase === "over") return s;
  if (s.phase === "fight") return { ...s, left: s.left + dt };
  const left = s.left - dt;
  switch (s.phase) {
    case "pick": {
      // 사람이 모두 고르면 잠깐 뒤에 시작
      const all = s.seats.every((r) => r.ready || r.away);
      const t = all ? Math.min(left, 700) : left;
      if (t > 0) return { ...s, left: t };
      const [a, b] = isDuel(s) ? [0, 1] : s.queue;
      return openMatch(s, a, b, rnd);
    }
    case "load": {
      const ready = s.match!.loaded.every(Boolean) && LOAD_MS - left >= LOAD_MIN_MS;
      return ready || left <= 0 ? { ...s, phase: "fight", left: 0 } : { ...s, left };
    }
    case "result": {
      if (left > 0) return { ...s, left };
      const up = nextUp(s);
      return up < 0 || !s.carry ? close(s) : openMatch(s, s.carry.seat, up, rnd);
    }
  }
}

/** 시합이 끝났다. `end` = 두 기기가 똑같이 계산한 마지막 상태 */
export function finish(s: Series, side: 0 | 1, end: Sim): Series {
  const m = s.match;
  if (!m || (s.phase !== "fight" && s.phase !== "load")) return s;
  const w = m.seats[side], l = m.seats[1 - side];
  const perfect = end.f[side].sP > 0;
  const run = s.seats[w].run + 1;
  const seats = s.seats.map((r, i): SeatRec => {
    const guess = r.guess + (m.bets[i] === side ? 1 : 0);
    const k = i === m.seats[0] ? 0 : i === m.seats[1] ? 1 : -1;
    if (k === -1) return { ...r, guess };
    const b = end.f[k];
    const base = { ...r, dmg: r.dmg + b.sD, combo: Math.max(r.combo, b.sC), perfect: r.perfect + b.sP };
    return k === side ? { ...base, w: r.w + 1, run, best: Math.max(r.best, run) } : { ...base, l: r.l + 1, run: 0 };
  });
  const hp = Math.round((end.f[side].hp * 1000) / maxHp(m.rules, side));
  return {
    ...s,
    phase: "result",
    left: isDuel(s) ? DUEL_RESULT_MS : RESULT_MS,
    seats,
    queue: isDuel(s) ? s.queue : [...s.queue, l],
    carry: { seat: w, hp: Math.min(1000, Math.max(0, hp) + HEAL), gauge: Math.min(GAUGE_MAX, Math.max(0, end.f[side].gauge)) },
    log: [...s.log, { w, l, run, perfect }].slice(-40),
  };
}

/** 다른 기기가 보낸 진행 상태가 쓸 만한가 */
export function isSeries(x: unknown): x is Series {
  const s = x as Series;
  if (!s || typeof s !== "object" || s.v !== 1 || !Number.isFinite(s.sig) || !Number.isFinite(s.left) || !Number.isInteger(s.from)) return false;
  if (!["pick", "load", "fight", "result", "over"].includes(s.phase)) return false;
  if (!Array.isArray(s.seats) || s.seats.length < MIN_PLAYERS || s.seats.length > MAX_PLAYERS || !Array.isArray(s.queue) || !Array.isArray(s.log)) return false;
  if (!s.seats.every((r) => r && FIGHTERS[r.ch] && Number.isFinite(r.w) && Number.isFinite(r.dmg))) return false;
  if (s.ranks !== null && !(Array.isArray(s.ranks) && s.ranks.length === s.seats.length)) return false;
  const m = s.match;
  if (m === null) return s.phase === "pick";
  return (
    Array.isArray(m.seats) && m.seats.length === 2 && m.seats.every((q) => !!s.seats[q]) && !!STAGES[m.stage] && Number.isInteger(m.no) && Number.isInteger(m.gen) &&
    Array.isArray(m.loaded) && Array.isArray(m.bets) && !!m.rules && [m.rules.chars, m.rules.hp, m.rules.gauge, m.rules.ai].every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isInteger)) &&
    m.rules.chars.every((c) => !!FIGHTERS[c]) && [m.rules.need, m.rules.sec, m.rules.seed].every(Number.isInteger)
  );
}

/** 끝난 뒤의 상 (값이 0이면 뺀다) */
export function awards(s: Series): { icon: string; title: string; seats: number[]; value: string }[] {
  const of = (icon: string, title: string, f: (r: SeatRec) => number, unit: string) => {
    const max = Math.max(...s.seats.map(f));
    return { icon, title, seats: max > 0 ? s.seats.flatMap((r, i) => (f(r) === max ? [i] : [])) : [], value: `${max.toLocaleString()}${unit}` };
  };
  return [
    of("🔥", "최다 연승", (r) => (r.best > 1 ? r.best : 0), "연승"),
    of("💥", "가장 센 주먹", (r) => r.dmg, " 피해"),
    of("🌀", "이어 치기 장인", (r) => (r.combo > 2 ? r.combo : 0), "대"),
    of("✨", "한 대도 안 맞기", (r) => r.perfect, "번"),
    of("🔮", "승부사의 눈", (r) => r.guess, "번 적중"),
  ].filter((a) => a.seats.length > 0);
}
