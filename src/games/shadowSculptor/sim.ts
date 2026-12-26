import type { Quat } from "./geometry";
import { IDENTITY, qNorm } from "./geometry";

/**
 * What the board and the 3D scene share every frame without React renders.
 * The board turns `goal`; the scene eases `shown` towards it and draws both
 * the sculptures and their shadows from `shown`.
 */
export interface Sim {
  /** the pose the player has turned to */
  goal: Quat[];
  /** what is on screen right now */
  shown: Quat[];
  /** which sculpture drags turn (pair rounds) */
  active: number;
  /** how quickly `shown` follows (1/s) */
  follow: number;
  /** performance.now() when the shadow locked / was revealed; 0 = not yet */
  paintAt: number;
  /** the picture belongs to my own solve (sparkles) */
  mine: boolean;
  /** lamp swing window, performance.now() */
  shakeFrom: number;
  shakeTo: number;
  /** 0..1 — how close, warms the lamp */
  fit: number;
  /** sculpture centres on the canvas, 0..1 from the top left, + radius (of the height) */
  spots: { x: number; y: number; r: number }[];
}

export const SHAKE_MS = 2600;

export const newSim = (start: readonly Quat[]): Sim => ({
  goal: start.map((q) => [...q] as Quat),
  shown: start.map((q) => [...q] as Quat),
  active: 0,
  follow: 16,
  paintAt: 0,
  mine: false,
  shakeFrom: 0,
  shakeTo: 0,
  fit: 0,
  spots: [],
});

/** Ease one orientation towards another along the short way. */
export function approach(a: Quat, b: Quat, k: number): Quat {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = dot < 0 ? -1 : 1;
  const t = Math.max(0, Math.min(1, k));
  return qNorm([a[0] + (b[0] * s - a[0]) * t, a[1] + (b[1] * s - a[1]) * t, a[2] + (b[2] * s - a[2]) * t, a[3] + (b[3] * s - a[3]) * t]);
}

/** 0..1 strength of the lamp swing at `now`. */
export function shakeAt(sim: Pick<Sim, "shakeFrom" | "shakeTo">, now: number): number {
  if (now <= sim.shakeFrom || now >= sim.shakeTo) return 0;
  const t = (now - sim.shakeFrom) / (sim.shakeTo - sim.shakeFrom);
  return Math.min(1, t * 8) * (1 - t) ** 0.7;
}

export { IDENTITY };
