import { JUDGE_MS } from "./data";
import { POD_R, type DeckGeo } from "./deck";
import type { SnapBuffer } from "./net";
import { inGame, type MatchState, type PlayerState } from "./sim";

/**
 * 무대(3D·2D)와 보드가 같이 쓰는 화면 계산 — three.js를 끌어오지 않는 가벼운 모듈.
 * 판정 때 보트가 내려가는 깊이, 탈락자가 바다로 떨어지는 궤적, 매 프레임 공유 객체.
 */

export interface SceneShared {
  buf: SnapBuffer;
  mySeat: number;
  /** 화면 흔들림 세기 (0~1, 보드가 올리고 여기서 줄인다) */
  shake: number;
  /** 이름표 DOM (자리 순서) */
  labels: (HTMLDivElement | null)[];
  /** 보트 번호표 DOM (보트 순서) */
  boatLabels: (HTMLDivElement | null)[];
  /** 👁️ 1인칭으로 보는 중 (보기 설정) */
  fp: boolean;
  /** 1인칭 시선: 시뮬 방향각(x=cos, z=sin) · 위아래 */
  yaw: number;
  pitch: number;
  /** 방금 누른 행동 (내 손 연출, 누른 순간 바로) */
  act: { kind: "push" | "punch" | null; at: number; n: number };
  /** 움직임 줄이기 설정 */
  calm: boolean;
}

/** 지금 이 화면이 내 눈으로 보는 중인가 (탈락·끝난 뒤엔 위에서 본다) */
export function firstPerson(sh: SceneShared, snap: MatchState): boolean {
  const me = snap.players[sh.mySeat];
  return sh.fp && !!me && inGame(snap, me) && snap.phase !== "gameOver";
}

/** 바다 높이 (갑판 = 0) */
export const SEA_Y = -3.6;

/* ── 판정 연출 공용 계산 (무대·캐릭터·2D 같이 씀) ───────────────────── */

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const ease = (u: number) => u * u * (3 - 2 * u);

/** 판정 중 보트가 내려가는 깊이 (살아남은 보트는 바다로 내려가고, 가라앉는 보트는 기울며 잠긴다) */
export function boatDrop(snap: MatchState, b: number, simNow: number): { y: number; tilt: number } {
  const st = snap.boats[b]?.state;
  if (snap.phase !== "judge" || (st !== "saved" && st !== "sunk")) return { y: 0, tilt: 0 };
  const u = clamp01((simNow - snap.phaseStart - 700) / (JUDGE_MS - 1000));
  if (st === "saved") return { y: (SEA_Y + 0.6) * ease(u), tilt: Math.sin(u * Math.PI * 3) * 0.04 };
  return { y: -0.9 * ease(u), tilt: 0.35 * ease(u) };
}

/** 이번 판정에서 바다로 떨어지는 사람의 풍덩 궤적 (null = 해당 없음) */
export function splashPath(snap: MatchState, p: PlayerState, simNow: number, geo: DeckGeo): { x: number; y: number; z: number; u: number } | null {
  if (snap.phase !== "judge" || p.outRound !== snap.round || p.alive) return null;
  const u = (simNow - snap.phaseStart - 900) / 1300;
  if (u < 0) return null;
  const r = Math.hypot(p.x, p.z) || 1;
  const dx = p.x / r;
  const dz = p.z / r;
  // 가장 가까운 보트 사이(난간)로 넘어간다
  const end = geo.radius + POD_R * 2 + 0.6;
  const k = clamp01(u);
  const rr = r + (end - r) * k;
  const y = 2.2 * 4 * k * (1 - k) + (SEA_Y - 0.3) * k * k;
  return { x: dx * rr, y, z: dz * rr, u };
}

