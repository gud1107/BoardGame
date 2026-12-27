/**
 * 딱 맞춰 타! — 규칙 수치와 공용 타입 (룰북: boardGameRule/딱맞춰타/딱맞춰타.md).
 *
 * 짝짓기 놀이("3명! 모여라!")를 폭풍 치는 여객선 갑판으로 옮긴 실시간 3D 서바이벌.
 * 단위: 거리 m, 속도 m/s, 시간 ms(시뮬 시각). 수치는 `balance.sim.test.ts` 셀프플레이로 맞췄다.
 */

export const GAME_ID = "lifeboat-rush";
/** 방 최소 인원 (봇 포함) — 둘이면 매 판이 "1명!" 결승이라 셋부터 */
export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 12;
/** 처음 방 만들 때 권하는 인원 */
export const DEFAULT_PLAYERS = 8;

/** survival = 탈락하면 끝(마지막 1명 우승) · lives = 목숨 3개 · score = 정해진 라운드 동안 살아남은 횟수 */
export type GameMode = "survival" | "lives" | "score";
/** 호출 방식: 숫자 / 👏 뱃고동 횟수(점이 하나씩 켜짐) / ➗ 계산식 */
export type CallStyle = "number" | "horn" | "math";

export interface GameOptions {
  mode: GameMode;
  callStyle: CallStyle;
  /** 🚨 돌발 사건 (정정 방송·구멍 난 보트·큰 파도·모자 규칙) */
  incidents: boolean;
  /** 🤚 밀치기 */
  push: boolean;
  /** 👊 공격 · 🤕 부상 · 🩹 붕대 */
  fight: boolean;
}

export const DEFAULT_OPTIONS: GameOptions = { mode: "survival", callStyle: "number", incidents: true, push: true, fight: true };

export function sanitizeOptions(o: Partial<GameOptions> | null | undefined): GameOptions {
  const mode: GameMode = o?.mode === "lives" || o?.mode === "score" ? o.mode : "survival";
  const callStyle: CallStyle = o?.callStyle === "horn" || o?.callStyle === "math" ? o.callStyle : "number";
  return { mode, callStyle, incidents: o?.incidents !== false, push: o?.push !== false, fight: o?.fight !== false };
}

export const MODE_INFO: Record<GameMode, { emoji: string; name: string; short: string }> = {
  survival: { emoji: "🛟", name: "서바이벌", short: "정원을 못 맞추면 탈락 — 마지막 한 명이 우승" },
  lives: { emoji: "❤️", name: "목숨 3개", short: "못 맞출 때마다 목숨 하나 — 다 잃으면 탈락 (최대 15라운드)" },
  score: { emoji: "🏅", name: "점수전", short: "아무도 탈락하지 않아요 — 8라운드 동안 가장 많이 살아남은 사람이 우승" },
};

export const CALL_STYLE_INFO: Record<CallStyle, { emoji: string; name: string; short: string }> = {
  number: { emoji: "🔢", name: "숫자", short: "화면에 큰 숫자 + 뱃고동" },
  horn: { emoji: "📯", name: "뱃고동 세기", short: "뱃고동이 울린 횟수만큼 점이 하나씩 켜져요 — 끝까지 세야 해요" },
  math: { emoji: "➗", name: "계산식", short: "“7 − 4명!”처럼 식으로 불러요" },
};

/** 목숨 모드 목숨 수 · 최대 라운드 */
export const LIVES = 3;
export const LIVES_MAX_ROUNDS = 15;
/** 점수전 라운드 수 */
export const SCORE_ROUNDS = 8;
/** 전원 실패로 무효가 이만큼 이어지면 흥 점수로 순위를 정하고 끝낸다 */
export const MAX_VOID_STREAK = 3;

/* ── 자리 표시: 색 + 모양 (색각 이상이어도 모양으로 구분) ───────────────── */

export const SEAT_COLORS = ["#f97316", "#3b82f6", "#eab308", "#10b981", "#a855f7", "#ec4899", "#14b8a6", "#f43f5e", "#84cc16", "#6366f1", "#f59e0b", "#06b6d4"] as const;
export const SEAT_SYMBOLS = ["●", "▲", "■", "◆", "★", "♥", "✚", "⬟", "♣", "♠", "☀", "☾"] as const;
export const SEAT_COLOR_NAMES = ["주황", "파랑", "노랑", "초록", "보라", "분홍", "청록", "빨강", "연두", "남색", "호박", "하늘"] as const;

/** 🎩 모자 규칙: 모자 두 종류 — 색 + 모양 + 이름으로 함께 표시 */
export const HAT_INFO = [
  { name: "동그라미 모자", symbol: "○", color: "#fb923c" },
  { name: "세모 모자", symbol: "△", color: "#38bdf8" },
] as const;

/** 보트 번호 표시 */
export const BOAT_LABELS = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩"] as const;

/* ── 시간 ───────────────────────────────────────────────────────────── */

export const STEP_MS = 1000 / 60;
/** 첫 카운트다운 */
export const COUNTDOWN_MS = 3500;
/**
 * 🎵 갑판 산책은 배경음 왈츠 마디(3/4 · 96BPM = 1.875초) 단위로 끝난다 — 호출이 늘 마디 끝에 떨어져
 * "음악이 멈추면 뛴다"가 귀로도 맞는다. 4마디(악절 끝, 쉼표에서 멈춤)가 절반, 5·6마디(악절 중간에서
 * 뚝)가 나머지라 언제 부를지는 여전히 모른다. lifeboatRushSound의 BGM_BPM과 맞아야 한다(테스트가 확인).
 */
export const WANDER_BAR_MS = 1875;
export const WANDER_BARS = [4, 4, 5, 6] as const;
/** 첫 라운드는 조작 익히기로 조금 길게: 6마디(11.3초) 고정 — 8마디(15초)는 처음 하는 사람에게도 지루했다 */
export const FIRST_WANDER_BARS = [6] as const;
export const WANDER_MIN_MS = Math.min(...WANDER_BARS) * WANDER_BAR_MS;
export const WANDER_MAX_MS = Math.max(...WANDER_BARS) * WANDER_BAR_MS;
/** 📢 호출 → 문이 열리기까지 (숫자를 읽는 시간). 뱃고동 세기는 울리는 동안 + 이만큼 */
export const CALL_READ_MS = 600;
/** 📯 뱃고동 세기: 한 번 울리는 간격 */
export const HORN_GAP_MS = 520;
/** 🏃 질주 시간 (문이 열린 뒤) — 갑판 크기별 */
export const RUN_MS = { small: 9000, mid: 10_000, large: 11_000 } as const;
/** ⏱ 시계가 0이 된 뒤 문이 닫히기까지 (휴대폰 손님의 입력 지연 흡수: 스냅샷 0.1초 + 왕복 0.1~0.2초) */
export const DOOR_GRACE_MS = 300;
/** ⚖️ 판정 연출 */
export const JUDGE_MS = 3200;
/** 무효 라운드(전원 실패)는 조금 짧게 */
export const VOID_JUDGE_MS = 2400;

/* ── 몸 ─────────────────────────────────────────────────────────────── */

export const BODY_R = 0.4;
/** 가속 30, 마찰 6.4 → 최고 속도 약 4.7m/s */
export const ACCEL = 30;
export const DRAG = 6.4;
export const BASE_SPEED = ACCEL / DRAG;
export const RESTITUTION = 0.35;
/** 휘청(밀쳐짐) 동안 마찰 — 낮아서 쭉 밀려간다 */
export const STAGGER_DRAG = 2.6;

/* ── 🤚 밀치기 ───────────────────────────────────────────────────────── */

export const PUSH_CD_MS = 3500;
/** 앞쪽 이 거리(몸 중심 사이) 안, 이 각도 안의 가장 가까운 사람 */
export const PUSH_RANGE = 1.45;
export const PUSH_CONE = (70 * Math.PI) / 180;
export const PUSH_SPEED = 7.2;
export const PUSH_STAGGER_MS = 380;
/** 민 사람도 살짝 뒤로 */
export const PUSH_RECOIL = 1.2;

/* ── 👊 공격 · 🤕 부상 · 🩹 붕대 ──────────────────────────────────── */

/** 체력 — 라운드마다 가득 찬다 */
export const HP_MAX = 3;
export const PUNCH_CD_MS = 700;
/** 밀치기보다 짧고 좁다 */
export const PUNCH_RANGE = 1.35;
export const PUNCH_CONE = (50 * Math.PI) / 180;
export const PUNCH_SPEED = 3;
export const PUNCH_STAGGER_MS = 160;
/** 체력이 0이 되면 이만큼 넘어져 있다 → 일어나면 🤕 부상 */
export const DOWN_MS = 1100;
/** 일어난 뒤 이만큼은 맞지 않는다 (연속으로 눕히기 방지) */
export const DOWN_GUARD_MS = 1500;
/** 🤕 부상: 이동 속도 배율 (붕대를 감거나 라운드가 끝날 때까지) */
export const HURT_SPEED = 0.62;
/** 🩹 붕대: 가만히 이만큼 있으면 체력이 가득 — 움직이거나 맞으면 취소 */
export const HEAL_MS = 1600;

/* ── 🔒 보트 ─────────────────────────────────────────────────────────── */

/** 딱 N명인 상태가 이만큼 이어지면 문이 잠겨 안전 확정 */
export const LOCK_MS = 1200;
/** 🕳️ 구멍 난 보트는 잠금 게이지가 여기까지 차면 정체가 드러난다 */
export const LEAK_REVEAL_FRAC = 0.7;

/* ── 🎶 댄스 원 (산책 중 흥 점수) ───────────────────────────────────── */

/** 산책 중 이 고리 안에 있으면 흥 ⭐이 쌓인다 (동점 판정·점수전 보조) */
export const DANCE_IN = 1.5;
export const DANCE_OUT = 3.7;

/* ── 🚨 돌발 사건 ───────────────────────────────────────────────────── */

export type IncidentKind = "correction" | "leaky" | "wave" | "hats";
export const INCIDENT_FROM_ROUND = 2;
export const INCIDENT_CHANCE = 0.5;
/** 🔁 정정 방송: 문이 열리고 이만큼 뒤 숫자가 바뀐다 */
export const CORRECTION_AT_MS = 3000;
/** 🌊 큰 파도: 경고 → 기울기 */
export const WAVE_WARN_MS = 1200;
export const WAVE_MS = 1600;
export const WAVE_ACCEL = 9;

export const INCIDENT_INFO: Record<IncidentKind, { emoji: string; name: string; desc: string }> = {
  correction: { emoji: "🔁", name: "정정 방송", desc: `문이 열리고 ${CORRECTION_AT_MS / 1000}초 뒤 "아니, ○명!"으로 숫자가 바뀌어요 — 잠긴 보트도 다시 열려요` },
  leaky: { emoji: "🕳️", name: "구멍 난 보트", desc: "열린 보트 하나는 구멍이 나 있어요 — 잠금 게이지가 차다 말고 펑! 거품이 보이는 보트를 조심해요" },
  wave: { emoji: "🌊", name: "큰 파도", desc: "경고 화살표 뒤 갑판이 한쪽으로 기울어 모두 미끄러져요 (보트 안은 괜찮아요)" },
  hats: { emoji: "🎩", name: "모자 규칙", desc: "모두 ○/△ 모자를 써요 — 같은 모자끼리만 보트가 잠겨요" },
};

/** 이번 라운드의 생존 목표 비율 범위 (열리는 보트 수를 정할 때) */
export const SURVIVE_MIN = 0.74;
export const SURVIVE_MAX = 0.86;
/** 부르는 숫자 범위 */
export const CALL_MIN = 2;
export const CALL_MAX = 5;

/** ms → "3.2" */
export function fmtSec(ms: number): string {
  return (Math.max(0, Math.ceil(ms / 100)) / 10).toFixed(1);
}
