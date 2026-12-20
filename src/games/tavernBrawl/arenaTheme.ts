import { useSyncExternalStore } from "react";

/**
 * 여관 난투 3D 맵(탁자·바닥) 테마 — 사용자가 고르고, 이 기기에만 저장된다(다른 플레이어 화면엔 영향 없음).
 * 그림(바닥 무늬)은 three/textures.ts의 floorTexture(id)가 그린다. 여기엔 three.js를 들이지 않아서
 * 2D 화면의 맵 고르기 UI도 가볍게 쓴다.
 */

export type ArenaThemeId = "tavern" | "castle" | "meadow" | "snow" | "volcano" | "arcane" | "deck";
export type PropKind = "candle" | "torch" | "lantern" | "crystal" | "brazier";

export interface ArenaTheme {
  id: ArenaThemeId;
  name: string;
  emoji: string;
  /** 고르기 UI 견본(CSS 배경) */
  swatch: string;
  bg: string;
  fogNear: number;
  fogFar: number;
  ambient: [string, number];
  hemi: [string, string, number];
  sun: [string, number];
  /** 모서리 소품의 조명 색·밝기 배수 */
  prop: PropKind;
  propLight: string;
  propPower: number;
  /** 탁자 아래 먼 바닥 */
  ground: string;
  /** 탁자 옆면 띠 */
  rim: string;
  rough: number;
  metal: number;
  /** 바닥 무늬가 스스로 빛나는 정도(용암 균열·마법 상감) */
  glow: number;
  /** 전투 가운데 선 색 */
  midline: string;
}

export const ARENA_THEMES: ArenaTheme[] = [
  {
    id: "tavern",
    name: "여관 탁자",
    emoji: "🍺",
    swatch: "repeating-linear-gradient(0deg,#5b3418 0 14px,#4a2a13 14px 16px)",
    bg: "#140c07",
    fogNear: 14,
    fogFar: 30,
    ambient: ["#ffe2c2", 0.45],
    hemi: ["#ffd7a8", "#2a1608", 0.55],
    sun: ["#fff1dc", 1.6],
    prop: "candle",
    propLight: "#ffb366",
    propPower: 1,
    ground: "#1a0f08",
    rim: "#3b2210",
    rough: 0.75,
    metal: 0,
    glow: 0,
    midline: "#fbbf24",
  },
  {
    id: "deck",
    name: "해적선 갑판",
    emoji: "🏴‍☠️",
    swatch: "repeating-linear-gradient(90deg,#a47148 0 18px,#5c3b1e 18px 20px)",
    bg: "#0b1a2a",
    fogNear: 14,
    fogFar: 34,
    ambient: ["#dbeafe", 0.5],
    hemi: ["#bfdbfe", "#1e293b", 0.6],
    sun: ["#fef3c7", 1.7],
    prop: "lantern",
    propLight: "#fcd34d",
    propPower: 0.9,
    ground: "#0c4a6e",
    rim: "#3f2a14",
    rough: 0.8,
    metal: 0,
    glow: 0,
    midline: "#fde68a",
  },
  {
    id: "castle",
    name: "성채 돌바닥",
    emoji: "🏰",
    swatch: "linear-gradient(135deg,#78716c 0 25%,#57534e 25% 50%,#6b6560 50% 75%,#4a4541 75%)",
    bg: "#0f1115",
    fogNear: 13,
    fogFar: 30,
    ambient: ["#e2e8f0", 0.4],
    hemi: ["#cbd5e1", "#1c1917", 0.5],
    sun: ["#f1f5f9", 1.5],
    prop: "torch",
    propLight: "#ff9f43",
    propPower: 1.15,
    ground: "#111113",
    rim: "#3f3c39",
    rough: 0.9,
    metal: 0,
    glow: 0,
    midline: "#fca5a5",
  },
  {
    id: "meadow",
    name: "햇살 초원",
    emoji: "🌿",
    swatch: "radial-gradient(circle at 30% 30%,#86efac 0 10%,transparent 11%),linear-gradient(#4d7c0f,#3f6212)",
    bg: "#9cc9e8",
    fogNear: 18,
    fogFar: 42,
    ambient: ["#ffffff", 0.6],
    hemi: ["#e0f2fe", "#365314", 0.7],
    sun: ["#fffbeb", 2.0],
    prop: "lantern",
    propLight: "#fde68a",
    propPower: 0.5,
    ground: "#365314",
    rim: "#4b3219",
    rough: 0.95,
    metal: 0,
    glow: 0,
    midline: "#fef08a",
  },
  {
    id: "snow",
    name: "얼어붙은 설원",
    emoji: "❄️",
    swatch: "linear-gradient(135deg,#f8fafc,#cbd5e1 60%,#bae6fd)",
    bg: "#1c2b3d",
    fogNear: 12,
    fogFar: 30,
    ambient: ["#dbeafe", 0.55],
    hemi: ["#e0f2fe", "#334155", 0.6],
    sun: ["#e0f2fe", 1.35],
    prop: "crystal",
    propLight: "#7dd3fc",
    propPower: 0.9,
    ground: "#cbd5e1",
    rim: "#64748b",
    rough: 0.55,
    metal: 0.05,
    glow: 0,
    midline: "#38bdf8",
  },
  {
    id: "volcano",
    name: "화산 분화구",
    emoji: "🌋",
    swatch: "linear-gradient(120deg,#1c1917 0 40%,#f97316 42%,#1c1917 46% 70%,#ea580c 72%,#1c1917 76%)",
    bg: "#140806",
    fogNear: 11,
    fogFar: 28,
    ambient: ["#fecaca", 0.35],
    hemi: ["#fb923c", "#1c0a05", 0.5],
    sun: ["#ffd8b0", 1.2],
    prop: "brazier",
    propLight: "#ff5a1f",
    propPower: 1.3,
    ground: "#2a0d06",
    rim: "#1c1917",
    rough: 0.85,
    metal: 0.1,
    glow: 0.7,
    midline: "#f97316",
  },
  {
    id: "arcane",
    name: "마법사의 서재",
    emoji: "🔮",
    swatch: "radial-gradient(circle,#c4b5fd 0 8%,transparent 9%),linear-gradient(135deg,#3b0764,#1e1b4b)",
    bg: "#0d0a1f",
    fogNear: 13,
    fogFar: 30,
    ambient: ["#e9d5ff", 0.4],
    hemi: ["#c4b5fd", "#1e1b4b", 0.55],
    sun: ["#ede9fe", 1.3],
    prop: "crystal",
    propLight: "#a78bfa",
    propPower: 1.1,
    ground: "#0f0a24",
    rim: "#2e1065",
    rough: 0.35,
    metal: 0.25,
    glow: 0.9,
    midline: "#c084fc",
  },
];

export const THEME_BY_ID = Object.fromEntries(ARENA_THEMES.map((t) => [t.id, t])) as Record<ArenaThemeId, ArenaTheme>;

export interface ArenaMapPref {
  id: ArenaThemeId;
  /** 바닥 색 덧칠(#ffffff = 원래 색) */
  tint: string;
  /** 밝기 배수 0.6~1.6 */
  bright: number;
}

const KEY = "tavern-brawl-map";
const DEFAULT: ArenaMapPref = { id: "tavern", tint: "#ffffff", bright: 1 };

let cur: ArenaMapPref | null = null;
const subs = new Set<() => void>();

function load(): ArenaMapPref {
  if (cur) return cur;
  cur = DEFAULT;
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(KEY) : null;
    if (raw) {
      const p = JSON.parse(raw) as Partial<ArenaMapPref>;
      cur = {
        id: p.id && p.id in THEME_BY_ID ? p.id : DEFAULT.id,
        tint: typeof p.tint === "string" && /^#[0-9a-f]{6}$/i.test(p.tint) ? p.tint : DEFAULT.tint,
        bright: typeof p.bright === "number" && p.bright >= 0.6 && p.bright <= 1.6 ? p.bright : DEFAULT.bright,
      };
    }
  } catch {
    // 저장된 값이 깨졌으면 기본값
  }
  return cur;
}

export function setArenaMap(patch: Partial<ArenaMapPref>) {
  cur = { ...load(), ...patch };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(cur));
  } catch {
    // 저장 못 해도 이번 화면은 바뀐다
  }
  subs.forEach((f) => f());
}

export function resetArenaMap() {
  setArenaMap(DEFAULT);
}

function subscribe(f: () => void) {
  subs.add(f);
  return () => void subs.delete(f);
}

export function useArenaMap(): ArenaMapPref {
  return useSyncExternalStore(subscribe, load, () => DEFAULT);
}
