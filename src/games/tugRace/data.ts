/**
 * 줄다리기 레이스 (tug-race) 숫자·표 — 룰북 boardGameRule/줄다리기레이스/줄다리기레이스.md 와 같은 값.
 * 엔진·봇·보드·룰북 모달이 모두 여기서 읽어서 서로 어긋나지 않는다.
 */

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;

export type Team = 0 | 1;
/** 짝수 자리 = 🔴 홍팀(왼쪽), 홀수 자리 = 🔵 청팀(오른쪽). */
export const teamOf = (seat: number): Team => (seat % 2 === 0 ? 0 : 1);
export const TEAM_INFO: Record<Team, { emoji: string; label: string; color: string; side: "왼쪽" | "오른쪽" }> = {
  0: { emoji: "🔴", label: "홍팀", color: "#ef4444", side: "왼쪽" },
  1: { emoji: "🔵", label: "청팀", color: "#3b82f6", side: "오른쪽" },
};

export type SetsOption = 1 | 3;
export const SETS_INFO: Record<SetsOption, { label: string; short: string; wins: number }> = {
  1: { label: "단판", short: "한 판으로 끝", wins: 1 },
  3: { label: "3판 2선승", short: "두 판을 먼저 이기는 팀이 우승", wins: 2 },
};
/** 무승부 세트가 이어져도 판이 끝나도록 — 이만큼 세트를 치르면 판정. */
export const MAX_SETS = 5;

/* ── 시간 ────────────────────────────────────────────────────────── */

/** 판 시작 소개 (팀 보여 주기). */
export const INTRO_MS = 2600;
/** 세트 시작 "하나·둘·셋·넷" 준비 박자 수 — 첫 박자 간격으로 센다. */
export const COUNT_BEATS = 4;
/** 세트 결과를 보여 주는 시간. */
export const SET_END_MS = 3200;

/**
 * 박자 간격 (ms). 8박자마다 빨라진다: 96 → 107 → 120 → 133 → 150 BPM.
 * `BEAT_TIERS[k]`는 k번째 8박자 묶음의 간격, 마지막 값이 끝까지 이어진다.
 */
export const BEAT_TIERS = [625, 560, 500, 450, 400];
export const TIER_LEN = 8;
/** 한 세트 최대 박자 수 (≈ 30초). 다 지나면 줄이 기운 쪽이 이긴다. */
export const SET_BEATS = 64;
/** 마지막 박자 뒤 늦게 오는 입력을 기다려 주는 시간. */
export const END_GRACE_MS = 350;

export function beatInterval(i: number): number {
  return BEAT_TIERS[Math.min(BEAT_TIERS.length - 1, Math.max(0, Math.floor(i / TIER_LEN)))];
}

/** 세트 첫 박자(0)부터 i번째 박자까지 걸리는 시간 (ms). 음수 i는 준비 박자. */
export function beatAt(i: number): number {
  if (i <= 0) return i * BEAT_TIERS[0];
  let t = 0;
  for (let k = 0; k < i; k++) t += beatInterval(k);
  return t;
}

/** 시각 t(첫 박자 기준 ms)에 가장 가까운 박자 번호. */
export function nearestBeat(t: number): number {
  if (t <= 0) return Math.round(t / BEAT_TIERS[0]) || 0;
  let i = 0;
  let at = 0;
  for (;;) {
    const next = at + beatInterval(i);
    if (t < next) return t - at <= next - t ? i : i + 1;
    at = next;
    i++;
  }
}

/** 8번째 박자마다 "영차!" — 힘이 두 배. */
export const isHeaveBeat = (i: number): boolean => i % TIER_LEN === TIER_LEN - 1;

/* ── 판정 ────────────────────────────────────────────────────────── */

export type Grade = "perfect" | "great" | "good" | "miss" | "slip";

export const GRADE_INFO: Record<Grade, { label: string; window: number; power: number; color: string }> = {
  perfect: { label: "완벽!", window: 45, power: 3, color: "#facc15" },
  great: { label: "좋아!", window: 100, power: 2, color: "#4ade80" },
  good: { label: "괜찮아", window: 160, power: 1, color: "#60a5fa" },
  miss: { label: "빗나감", window: Infinity, power: 0, color: "#94a3b8" },
  /** 한 박자에 두 번 이상 누름 — 손이 미끄러져 줄을 놓친다. */
  slip: { label: "헛손질!", window: 0, power: -2, color: "#f87171" },
};

export function gradeOf(offMs: number): Grade {
  const d = Math.abs(offMs);
  if (d <= GRADE_INFO.perfect.window) return "perfect";
  if (d <= GRADE_INFO.great.window) return "great";
  if (d <= GRADE_INFO.good.window) return "good";
  return "miss";
}

/** 연속 성공(좋아 이상 + 괜찮아) 콤보 1당 +5%, 최대 ×1.5. */
export const COMBO_STEP = 0.05;
export const COMBO_CAP = 10;
export const comboMult = (combo: number): number => 1 + Math.min(COMBO_CAP, combo) * COMBO_STEP;
/** 영차 박자: 두 손으로 같이 잡으면 ×2, 한 손이면 ×1.25. */
export const HEAVE_MULT = 2;
export const HEAVE_ONE_HAND = 1.25;
/** 두 손을 "같이" 눌렀다고 보는 간격 (ms). 이 안의 다른 손 입력은 헛손질이 아니라 한 번으로 합친다. */
export const TWO_HAND_WINDOW_MS = 90;

/**
 * 호흡 착착: 한 팀 전원이 같은 박자에 좋아 이상을 내면 팀 보너스로 줄이 SYNC_BONUS만큼 더 끌려온다.
 * 두 팀 모두 2명 이상일 때(4인 이상)만 — 1명 팀은 혼자라 늘 맞아 버리므로 3인전(2:1)은 꺼 둔다.
 */
export const SYNC_BONUS = 1.5;
export const SYNC_MIN_PLAYERS = 4;

/** 줄 위치: 홍팀 쪽이 −, 청팀 쪽이 +. ±WIN_LINE에 닿으면 세트 끝. */
export const WIN_LINE = 100;
/** 팀 힘(팀원 평균) 1당 줄이 움직이는 거리. 완벽 콤보 팀 vs 괜찮아 팀이면 ≈ 17초에 끝난다. */
export const ROPE_K = 1;

/* ── 자리 표시 ───────────────────────────────────────────────────── */

export const SEAT_COLORS = ["#ef4444", "#3b82f6", "#f97316", "#06b6d4", "#ec4899", "#6366f1", "#eab308", "#22c55e"];
/** 색만으로 구분하지 않도록 붙는 모양 기호. */
export const SEAT_SYMBOLS = ["●", "■", "▲", "◆", "★", "✚", "⬟", "♥"];
