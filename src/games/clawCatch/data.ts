/**
 * 인형뽑기 한판 — 인형 도감과 기계 치수 (rulebook §2·§3).
 *
 * World units: a medium plush is ~2.2 tall. x = left/right, z = toward the
 * player (glass front), y = up, floor y = 0. The chute is the front-left corner.
 */

export type KindId = "chick" | "frog" | "bunny" | "cat" | "bear" | "penguin" | "dino" | "panda" | "goldpig";
export type Size = "S" | "M" | "L" | "G";

export interface Kind {
  id: KindId;
  name: string;
  emoji: string;
  size: Size;
  stars: number;
  /** Body scale. */
  scale: number;
  /** How fast the grip slips (1 = medium). */
  weight: number;
}

export const KINDS: readonly Kind[] = [
  { id: "chick", name: "병아리", emoji: "🐤", size: "S", stars: 2, scale: 0.8, weight: 0.75 },
  { id: "frog", name: "개구리", emoji: "🐸", size: "S", stars: 2, scale: 0.8, weight: 0.75 },
  { id: "bunny", name: "토끼", emoji: "🐰", size: "M", stars: 3, scale: 1, weight: 1 },
  { id: "cat", name: "고양이", emoji: "🐱", size: "M", stars: 3, scale: 1, weight: 1 },
  { id: "bear", name: "곰", emoji: "🐻", size: "M", stars: 3, scale: 1, weight: 1 },
  { id: "penguin", name: "펭귄", emoji: "🐧", size: "M", stars: 3, scale: 1, weight: 1 },
  { id: "dino", name: "공룡", emoji: "🦖", size: "L", stars: 5, scale: 1.24, weight: 1.6 },
  { id: "panda", name: "판다", emoji: "🐼", size: "L", stars: 5, scale: 1.24, weight: 1.6 },
  { id: "goldpig", name: "황금 돼지", emoji: "🐷", size: "G", stars: 7, scale: 1.05, weight: 1.6 },
];

export const KIND: Readonly<Record<KindId, Kind>> = Object.fromEntries(KINDS.map((k) => [k.id, k])) as Record<KindId, Kind>;
/** 소원 인형으로 나올 수 있는 종류 (중간 크기 넷 + 작은 둘). */
export const WISH_KINDS: readonly KindId[] = ["bunny", "cat", "bear", "penguin", "chick", "frog"];

/* ── machine ───────────────────────────────────────────────────────── */

export const HALF_W = 5;
export const HALF_D = 4;
/** Chute opening: x < CHUTE_X and z > CHUTE_Z. */
export const CHUTE_X = -2.1;
export const CHUTE_Z = 1.2;
export const GUARD_H = 1.7;
/** Where the claw parks and lets go. */
export const HOME_X = (-HALF_W + CHUTE_X) / 2;
export const HOME_Z = (HALF_D + CHUTE_Z) / 2;
/** Trolley travel limits. */
export const TROLLEY_X = 4.1;
export const TROLLEY_Z = 3.1;
export const RAIL_Y = 11;
/** Claw palm height while travelling. */
export const CARRY_Y = 8.4;
/** Prong length below the palm, and tip radius open / closed. */
export const PRONG = 1.95;
export const OPEN_R = 1.4;
export const SHUT_R = 0.42;

/** Particle layout of an upright plush (scale 1): body, head, left foot, right foot. */
export const PARTS: readonly { x: number; y: number; z: number; r: number; w: number }[] = [
  { x: 0, y: 0.64, z: 0, r: 0.62, w: 1 },
  { x: 0, y: 1.56, z: 0.04, r: 0.62, w: 1 },
  { x: -0.42, y: 0.32, z: 0.4, r: 0.31, w: 1.6 },
  { x: 0.42, y: 0.32, z: 0.4, r: 0.31, w: 1.6 },
];
export const NP = PARTS.length;
