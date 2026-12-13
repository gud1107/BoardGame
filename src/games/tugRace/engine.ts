import {
  beatAt,
  comboMult,
  COUNT_BEATS,
  END_GRACE_MS,
  GRADE_INFO,
  gradeOf,
  HEAVE_MULT,
  HEAVE_ONE_HAND,
  INTRO_MS,
  isHeaveBeat,
  MAX_PLAYERS,
  MAX_SETS,
  MIN_PLAYERS,
  nearestBeat,
  ROPE_K,
  SET_BEATS,
  SET_END_MS,
  SETS_INFO,
  SYNC_BONUS,
  SYNC_MIN_PLAYERS,
  teamOf,
  WIN_LINE,
  type Grade,
  type SetsOption,
  type Team,
} from "./data";

/**
 * 줄다리기 레이스 엔진 (룰북 §3~§7). 방장 권위 실시간 — 방장이 20ms마다 `tick`을 돌리고 입력은 도착하는 대로
 * `applyAction`. 순수 함수: 같은 객체를 돌려주면 "바뀐 것 없음".
 *
 * 공정성의 핵심: **박자 오차는 각자 기기에서 잰다.** 박자표(`beatAt`)는 모두가 아는 고정 표이고, 세트 첫 박자 시각
 * (`pullAt`, 방장 시계)만 상태에 실린다. 각 기기는 그 시각을 자기 시계로 옮겨 박자를 그리고, 내가 누른 순간과
 * 가장 가까운 박자의 차이(ms)를 보낸다 → 방장과의 핑은 화면의 박자도 똑같이 늦추므로 승부에 들어가지 않는다.
 *
 * 연타 방지: 한 박자에 두 번째 입력부터는 "헛손질"(줄이 우리 쪽에서 미끄러짐 + 콤보 끊김).
 *
 * 두 손 영차: 영차 박자에 두 손을 같이 누르면(`both`) ×2, 한 손이면 ×1.25. 두 손을 합치는 건 각 기기가 한다.
 * 호흡 착착: 4인 이상에서 한 팀 전원이 같은 박자에 좋아 이상 → 팀 보너스 (마지막 팀원 입력이 도착한 순간).
 */

export type SeatIndex = number;

export interface SeatStats {
  perfect: number;
  great: number;
  good: number;
  miss: number;
  slips: number;
  /** 누르지 않고 지나간 박자 (세트 끝에 셈) */
  idle: number;
  maxCombo: number;
  /** 줄을 당긴 힘 합 (헛손질 뺌) */
  force: number;
  /** 영차 박자에 완벽 */
  heavePerfects: number;
  /** 영차 박자에 두 손으로 잡은 횟수 */
  twoHands: number;
  /** 우리 팀 호흡 착착에 함께한 횟수 */
  syncs: number;
}

export interface SeatLive {
  combo: number;
  /** 마지막으로 입력이 기록된 박자 (없으면 -1) */
  lastBeat: number;
  /** 마지막으로 좋아·괜찮아 이상을 낸 박자 */
  lastHit: number;
  /** 마지막 판정 — 화면 팝업용 */
  lastGrade: Grade | null;
  lastSeq: number;
  /** 이번 세트에 누른 서로 다른 박자 수 */
  pressed: number;
}

export interface SetRecord {
  winner: Team | null;
  /** 줄이 끝선에 닿아 끝났는지 (아니면 시간 끝) */
  pulledOver: boolean;
  rope: number;
  beats: number;
}

export interface TugState {
  playerCount: number;
  setsOption: SetsOption;
  phase: "intro" | "count" | "pull" | "setEnd" | "finished";
  phaseAt: number;
  /** 지금 세트의 첫 박자 시각 (방장 시계). count 동안에도 미리 정해져 있다. */
  pullAt: number;
  setNo: number;
  setWins: [number, number];
  /** 줄 위치: − 홍팀 쪽, + 청팀 쪽 */
  rope: number;
  /** 이번 세트 팀별 당긴 힘 합 (무승부 판정용) */
  setForce: [number, number];
  live: SeatLive[];
  stats: SeatStats[];
  sets: SetRecord[];
  /** 판 전체에 붙는 입력 일련번호 (팝업 구분용) */
  seq: number;
  /** 마지막 호흡 착착 (화면 연출용) — seq로 새 것인지 안다 */
  sync: { team: Team; beat: number; seq: number } | null;
  winner: Team | null;
}

/** `both`: 두 손으로 같이 잡음 (영차 박자에서만 의미가 있다). */
export type TugAction = { type: "pull"; seat: SeatIndex; beat: number; off: number; both?: boolean };

function emptyStats(): SeatStats {
  return { perfect: 0, great: 0, good: 0, miss: 0, slips: 0, idle: 0, maxCombo: 0, force: 0, heavePerfects: 0, twoHands: 0, syncs: 0 };
}
function freshLive(): SeatLive {
  return { combo: 0, lastBeat: -1, lastHit: -99, lastGrade: null, lastSeq: 0, pressed: 0 };
}

export function teamSizes(n: number): [number, number] {
  const red = Math.ceil(n / 2);
  return [red, n - red];
}

export function createGame(opts: { playerCount: number; sets?: SetsOption; now: number }): TugState {
  const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, opts.playerCount));
  return {
    playerCount: n,
    setsOption: opts.sets === 1 ? 1 : 3,
    phase: "intro",
    phaseAt: opts.now,
    pullAt: opts.now + INTRO_MS + COUNT_BEATS * beatAt(1),
    setNo: 0,
    setWins: [0, 0],
    rope: 0,
    setForce: [0, 0],
    live: Array.from({ length: n }, freshLive),
    stats: Array.from({ length: n }, emptyStats),
    sets: [],
    seq: 0,
    sync: null,
    winner: null,
  };
}

export const isFinished = (s: TugState): boolean => s.phase === "finished";

/** 방장 시각 now의 박자 번호 (지난 박자 중 가장 가까운). */
export function beatNow(s: TugState, now: number): number {
  return nearestBeat(now - s.pullAt);
}

function startCount(s: TugState, now: number): TugState {
  return {
    ...s,
    phase: "count",
    phaseAt: now,
    pullAt: now + COUNT_BEATS * beatAt(1),
    rope: 0,
    setForce: [0, 0],
    sync: null,
    live: s.live.map(() => freshLive()),
  };
}

function endSet(s: TugState, now: number, pulledOver: boolean): TugState {
  let winner: Team | null = null;
  if (s.rope <= -WIN_LINE || (s.rope < 0 && !pulledOver)) winner = 0;
  else if (s.rope >= WIN_LINE || (s.rope > 0 && !pulledOver)) winner = 1;
  else if (s.setForce[0] !== s.setForce[1]) winner = s.setForce[0] > s.setForce[1] ? 0 : 1;
  const lastBeat = Math.min(SET_BEATS - 1, Math.max(0, nearestBeat(now - s.pullAt)));
  // 누르지 않고 지나간 박자
  const stats = s.stats.map((st, seat) => ({ ...st, idle: st.idle + Math.max(0, lastBeat + 1 - s.live[seat].pressed) }));
  const setWins: [number, number] = [...s.setWins];
  if (winner !== null) setWins[winner]++;
  return {
    ...s,
    phase: "setEnd",
    phaseAt: now,
    stats,
    setWins,
    sets: [...s.sets, { winner, pulledOver, rope: Math.round(s.rope * 10) / 10, beats: lastBeat + 1 }],
  };
}

function afterSet(s: TugState, now: number): TugState {
  const need = SETS_INFO[s.setsOption].wins;
  if (s.setWins[0] >= need || s.setWins[1] >= need) return { ...s, phase: "finished", phaseAt: now, winner: s.setWins[0] >= need ? 0 : 1 };
  if (s.sets.length >= MAX_SETS) {
    // 무승부 세트만 이어진 경우 — 이긴 세트 → 당긴 힘 합 → 홍팀
    const total: [number, number] = [0, 0];
    s.stats.forEach((st, seat) => (total[teamOf(seat)] += st.force));
    const winner: Team = s.setWins[0] !== s.setWins[1] ? (s.setWins[0] > s.setWins[1] ? 0 : 1) : total[1] > total[0] ? 1 : 0;
    return { ...s, phase: "finished", phaseAt: now, winner };
  }
  return startCount({ ...s, setNo: s.setNo + 1 }, now);
}

/** 시간 진행. 방장만 호출한다. */
export function tick(s: TugState, now: number): TugState {
  switch (s.phase) {
    case "finished":
      return s;
    case "intro":
      return now - s.phaseAt >= INTRO_MS ? startCount(s, now) : s;
    case "count":
      return now >= s.pullAt ? { ...s, phase: "pull", phaseAt: now } : s;
    case "pull":
      return now >= s.pullAt + beatAt(SET_BEATS - 1) + END_GRACE_MS ? endSet(s, now, false) : s;
    case "setEnd":
      return now - s.phaseAt >= SET_END_MS ? afterSet(s, now) : s;
  }
}

/** 입력 적용 (도착 순서대로). */
export function applyAction(s: TugState, a: TugAction, now: number): TugState {
  // 첫 박자를 살짝 일찍 누른 입력은 준비(count) 중에 도착할 수 있다
  if (a.type !== "pull" || (s.phase !== "pull" && s.phase !== "count")) return s;
  const seat = a.seat;
  if (!Number.isInteger(seat) || seat < 0 || seat >= s.playerCount) return s;
  if (!Number.isInteger(a.beat) || a.beat < 0 || a.beat >= SET_BEATS || !Number.isFinite(a.off)) return s;
  // 아직 오지 않은 박자(2박자 넘게 앞)·너무 오래된 박자는 무시
  const cur = beatNow(s, now);
  if (a.beat > cur + 1 || a.beat < cur - 4) return s;
  const l = s.live[seat];
  if (a.beat < l.lastBeat) return s;

  const team = teamOf(seat);
  const [red, blue] = teamSizes(s.playerCount);
  const size = team === 0 ? red : blue;
  let grade: Grade;
  let force: number;
  let combo = l.combo;
  let lastHit = l.lastHit;
  if (a.beat === l.lastBeat) {
    grade = "slip";
    force = GRADE_INFO.slip.power;
    combo = 0;
  } else {
    grade = gradeOf(a.off);
    if (grade === "miss") {
      combo = 0;
      force = 0;
    } else {
      combo = lastHit === a.beat - 1 ? combo + 1 : 1;
      lastHit = a.beat;
      force = GRADE_INFO[grade].power * comboMult(combo - 1) * (isHeaveBeat(a.beat) ? (a.both === true ? HEAVE_MULT : HEAVE_ONE_HAND) : 1);
    }
  }
  force = Math.round(force * 100) / 100;

  const st = { ...s.stats[seat] };
  if (grade === "slip") st.slips++;
  else st[grade]++;
  if (force > 0) st.force = Math.round((st.force + force) * 100) / 100;
  st.maxCombo = Math.max(st.maxCombo, combo);
  if (grade === "perfect" && isHeaveBeat(a.beat)) st.heavePerfects++;
  if (force > 0 && isHeaveBeat(a.beat) && a.both === true) st.twoHands++;
  let stats = [...s.stats];
  stats[seat] = st;

  const seq = s.seq + 1;
  const live = [...s.live];
  live[seat] = { combo, lastBeat: a.beat, lastHit, lastGrade: grade, lastSeq: seq, pressed: l.pressed + (grade === "slip" ? 0 : 1) };

  const dir = team === 0 ? -1 : 1;
  let rope = Math.round((s.rope + (dir * force * ROPE_K) / size) * 100) / 100;
  const setForce: [number, number] = [...s.setForce];
  if (force > 0) setForce[team] = Math.round((setForce[team] + force / size) * 100) / 100;

  // 호흡 착착 — 팀 전원이 이 박자에 좋아 이상
  let sync = s.sync;
  const strong = (g: Grade | null) => g === "perfect" || g === "great";
  if (s.playerCount >= SYNC_MIN_PLAYERS && strong(grade) && !(sync && sync.team === team && sync.beat === a.beat)) {
    const mates = live.map((_, p) => p).filter((p) => teamOf(p) === team);
    if (mates.every((p) => live[p].lastHit === a.beat && strong(live[p].lastGrade))) {
      sync = { team, beat: a.beat, seq };
      rope = Math.round((rope + dir * SYNC_BONUS * ROPE_K) * 100) / 100;
      setForce[team] = Math.round((setForce[team] + SYNC_BONUS) * 100) / 100;
      stats = stats.map((x, p) => (teamOf(p) === team ? { ...x, syncs: x.syncs + 1 } : x));
    }
  }

  const next: TugState = { ...s, live, stats, seq, sync, rope: Math.max(-WIN_LINE, Math.min(WIN_LINE, rope)), setForce };
  if (Math.abs(rope) >= WIN_LINE) return endSet(next, now, true);
  return next;
}

/** 순위: 이긴 팀 먼저, 팀 안은 당긴 힘 순. 랭킹 점수는 이긴 팀 1, 진 팀 2. */
export function computeRanking(s: TugState): { seat: SeatIndex; rank: number }[] {
  const seats = Array.from({ length: s.playerCount }, (_, i) => i);
  const w = s.winner ?? 0;
  const byForce = (x: SeatIndex, y: SeatIndex) => s.stats[y].force - s.stats[x].force || x - y;
  const winners = seats.filter((p) => teamOf(p) === w).sort(byForce);
  const losers = seats.filter((p) => teamOf(p) !== w).sort(byForce);
  return [...winners.map((seat) => ({ seat, rank: 1 })), ...losers.map((seat) => ({ seat, rank: 2 }))];
}

/** 팀 안 MVP (당긴 힘이 가장 큰 사람). */
export function mvpOf(s: TugState, team: Team): SeatIndex | null {
  let best: SeatIndex | null = null;
  for (let p = 0; p < s.playerCount; p++) if (teamOf(p) === team && (best === null || s.stats[p].force > s.stats[best].force)) best = p;
  return best;
}

export function accuracy(st: SeatStats): number {
  const total = st.perfect + st.great + st.good + st.miss + st.slips + st.idle;
  return total ? Math.round(((st.perfect + st.great * 0.7 + st.good * 0.4) / total) * 100) : 0;
}
