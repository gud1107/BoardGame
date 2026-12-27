/** 한판 붙자! 보기 설정 (이 기기에 저장): 3D/2D 와 3D 화질 */

export type ViewMode = "3d" | "2d";
export type Quality = "auto" | "high" | "low";
export interface ViewPref {
  mode: ViewMode;
  quality: Quality;
}

const KEY = "hanpan-fight:view";
export const DEFAULT_PREF: ViewPref = { mode: "3d", quality: "auto" };

export function loadPref(): ViewPref {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? "{}");
    return { mode: v.mode === "2d" ? "2d" : "3d", quality: v.quality === "high" || v.quality === "low" ? v.quality : "auto" };
  } catch {
    return DEFAULT_PREF;
  }
}

export function savePref(v: ViewPref) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    /* 저장 안 돼도 됨 */
  }
}

export function webglOk(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
}

/** 화면 움직임을 줄여 달라고 했나 (기기 설정이나 게임 메뉴) */
export const calmScreen = () => (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false) || !!document.documentElement.dataset.reduceMotion;
