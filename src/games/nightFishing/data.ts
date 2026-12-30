/**
 * 밤낚시 대물 대회 — fixed numbers and lake geometry
 * (boardGameRule/밤낚시대물대회/밤낚시대물대회.md). No React, no three.js.
 */

export type SpeciesId = "minnow" | "crucian" | "carp" | "catfish" | "eel" | "snakehead" | "boot" | "lord";
export type BaitId = "paste" | "worm" | "shrimp";
export type Zone = "open" | "lily" | "deep";

export interface Species {
  id: SpeciesId;
  name: string;
  emoji: string;
  /** Shortest / longest, in mm. */
  min: number;
  max: number;
  /** Pull at the shortest / longest (1 = as hard as a hand can hold). */
  pull: [number, number];
  /** How long the float says "now" (ms). */
  window: number;
  /** 0..1: how often it changes direction. */
  agile: number;
  /** 0..1: how often a run turns into a jump (바늘털이). */
  jumpy: number;
  /** What the float does — shown in the rulebook. */
  tell: string;
}

export const SPECIES: Record<SpeciesId, Species> = {
  minnow: { id: "minnow", name: "피라미", emoji: "🐟", min: 70, max: 140, pull: [0.1, 0.16], window: 900, agile: 0.6, jumpy: 0, tell: "파르르 잔떨림 — 그냥 두면 지나가요" },
  crucian: { id: "crucian", name: "붕어", emoji: "🐠", min: 160, max: 460, pull: [0.25, 0.62], window: 1500, agile: 0.35, jumpy: 0, tell: "천천히 쑤욱 솟아올라요" },
  carp: { id: "carp", name: "잉어", emoji: "🎏", min: 380, max: 960, pull: [0.48, 0.98], window: 1150, agile: 0.3, jumpy: 0.12, tell: "두 번 끄덕이고 쑥 잠겨요" },
  catfish: { id: "catfish", name: "메기", emoji: "🐡", min: 350, max: 980, pull: [0.48, 0.95], window: 1300, agile: 0.2, jumpy: 0, tell: "옆으로 스르르 끌려가요" },
  eel: { id: "eel", name: "장어", emoji: "🐍", min: 400, max: 900, pull: [0.34, 0.76], window: 1700, agile: 0.9, jumpy: 0.05, tell: "가늘게 떨다 비스듬히 누워요" },
  snakehead: { id: "snakehead", name: "가물치", emoji: "🦈", min: 400, max: 920, pull: [0.5, 0.96], window: 800, agile: 0.45, jumpy: 0.4, tell: "예고 없이 퍽! 사라져요" },
  boot: { id: "boot", name: "헌 장화", emoji: "🥾", min: 0, max: 0, pull: [0.3, 0.3], window: 2600, agile: 0, jumpy: 0, tell: "묵직하게 가라앉아 꼼짝도 안 해요" },
  lord: { id: "lord", name: "저수지의 주인", emoji: "🐉", min: 1180, max: 1340, pull: [1.08, 1.12], window: 1600, agile: 0.5, jumpy: 0.2, tell: "물이 통째로 부풀었다가 쑥!" },
};
/** Fish the rulebook lists, small to big. */
export const FISH: SpeciesId[] = ["minnow", "crucian", "eel", "catfish", "snakehead", "carp", "lord"];

/** 월척: a crucian of one 자 (30.3 cm). */
export const WOLCHEOK_MM = 303;
/** Points in tenths: 1 mm = 0.1점, crucian count double. */
export const pointsOf = (species: SpeciesId, mm: number) => (species === "crucian" ? mm * 2 : mm);
export const NET_SIZE = 3;

export interface Bait {
  id: BaitId;
  name: string;
  emoji: string;
  /** Multiplies the wait. */
  wait: number;
  /** Chance that small fry nibble first. */
  fry: number;
  /** Size curve: lower = bigger fish more often. */
  size: number;
  note: string;
  taste: Partial<Record<SpeciesId, number>>;
}
export const BAITS: Record<BaitId, Bait> = {
  paste: { id: "paste", name: "떡밥", emoji: "🍡", wait: 0.8, fry: 0.5, size: 1.08, note: "금방 물어요 · 붕어 잉어", taste: { crucian: 1.6, carp: 1.7, catfish: 0.35, eel: 0.35, snakehead: 0.2 } },
  worm: { id: "worm", name: "지렁이", emoji: "🪱", wait: 1, fry: 0.4, size: 1, note: "골고루 · 장어 메기", taste: { crucian: 0.9, carp: 0.7, catfish: 1.4, eel: 1.8, snakehead: 0.8 } },
  shrimp: { id: "shrimp", name: "새우", emoji: "🦐", wait: 1.35, fry: 0, size: 0.72, note: "오래 기다려요 · 큰 놈", taste: { crucian: 1.1, carp: 0.35, catfish: 1.3, eel: 0.8, snakehead: 1.9 } },
};
export const BAIT_IDS: BaitId[] = ["paste", "worm", "shrimp"];

export const BASE_WEIGHT: Partial<Record<SpeciesId, number>> = { crucian: 34, carp: 18, catfish: 16, eel: 14, snakehead: 12, boot: 3 };
export const ZONE_TASTE: Record<Zone, Partial<Record<SpeciesId, number>>> = {
  open: {},
  lily: { crucian: 1.5, snakehead: 2.6, carp: 0.5, catfish: 0.7 },
  deep: { carp: 2, catfish: 1.6, crucian: 0.55, snakehead: 0.4 },
};
export const ZONE_INFO: Record<Zone, { name: string; emoji: string; note: string }> = {
  open: { name: "맨바닥", emoji: "🌊", note: "골고루" },
  lily: { name: "수초밭", emoji: "🪷", note: "붕어 · 가물치" },
  deep: { name: "깊은 골", emoji: "🌀", note: "잉어 · 메기" },
};

/* ── the lake: everybody sits around it ── */
export const LAKE_R = 14;
export const SEAT_R = 15.2;
export const DEEP_R = 4.4;
export const LILY_R = 2.7;
/** A cast this close to a school joins it. */
export const SCHOOL_R = 2.1;
export const LORD_R = 3;

export interface Pt {
  x: number;
  z: number;
}
/** Seats are spread evenly; seat 0 sits at +z. */
export function seatPos(seat: number, count: number): Pt {
  const a = (seat / count) * Math.PI * 2;
  return { x: Math.sin(a) * SEAT_R, z: Math.cos(a) * SEAT_R };
}
/** How far a cast can go from this seat in this direction (`aim` rad off the middle, + = right). */
export function castSpot(seat: number, count: number, aim: number, power: number): Pt {
  const s = seatPos(seat, count);
  const base = Math.atan2(-s.x, -s.z);
  const a = base - aim;
  const dx = Math.sin(a);
  const dz = Math.cos(a);
  // far edge of the water along this line
  const b = s.x * dx + s.z * dz;
  const far = -b + Math.sqrt(Math.max(0, b * b - (SEAT_R * SEAT_R - (LAKE_R - 1.4) * (LAKE_R - 1.4))));
  const near = 3.4;
  const d = near + (Math.max(near + 1, far) - near) * Math.max(0, Math.min(1, power));
  return clampToLake({ x: s.x + dx * d, z: s.z + dz * d });
}
export const AIM_MAX = 0.82;
export function clampToLake(p: Pt): Pt {
  const l = Math.sqrt(p.x * p.x + p.z * p.z);
  const m = LAKE_R - 1.2;
  return l > m ? { x: (p.x / l) * m, z: (p.z / l) * m } : p;
}
export const dist = (a: Pt, b: Pt) => Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.z - b.z) * (a.z - b.z));

export const SEAT_COLORS = ["#fb7185", "#38bdf8", "#a3e635", "#fbbf24", "#c084fc", "#2dd4bf"] as const;
export const SEAT_SYMBOLS = ["●", "▲", "■", "◆", "★", "✚"] as const;
export const cm = (tenths: number) => (tenths / 10).toFixed(1);
