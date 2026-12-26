import type { GameState, Seat } from "./engine";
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

/** A solver swung one rival's lamp (a screen effect only — never part of the score). */
export interface LampShake {
  stage: number;
  from: Seat;
  to: Seat;
}

/**
 * Keep a swing that came in over the room channel: one per solver and round.
 * It can arrive before this device has fetched the server view that says the
 * sender solved it, so that is checked when the lamp swings (`dueShakes`),
 * never here — a swing dropped on arrival would be lost for good.
 */
export function noteShake(prev: readonly LampShake[], raw: unknown, s: Pick<GameState, "stage" | "seatCount" | "options"> | null): LampShake[] {
  const { stage, from, to } = (raw ?? {}) as Partial<LampShake>;
  const seat = (x: unknown): x is Seat => typeof x === "number" && Number.isInteger(x) && x >= 0 && x < (s?.seatCount ?? 8);
  if (typeof stage !== "number" || !seat(from) || !seat(to) || from === to || stage < (s?.stage ?? 0) || s?.options.shake === false) return prev as LampShake[];
  if (prev.some((x) => x.stage === stage && x.from === from)) return prev as LampShake[];
  return [...prev.filter((x) => x.stage >= (s?.stage ?? 0)), { stage, from, to }];
}

/** Swings aimed at my lamp whose sender is known to have solved this round. */
export function dueShakes(shakes: readonly LampShake[], v: Pick<GameState, "stage" | "subs">, me: Seat): LampShake[] {
  return shakes.filter((x) => x.to === me && x.stage === v.stage && !!v.subs[x.from]?.solved);
}

/** 0..1 strength of the lamp swing at `now`. */
export function shakeAt(sim: Pick<Sim, "shakeFrom" | "shakeTo">, now: number): number {
  if (now <= sim.shakeFrom || now >= sim.shakeTo) return 0;
  const t = (now - sim.shakeFrom) / (sim.shakeTo - sim.shakeFrom);
  return Math.min(1, t * 8) * (1 - t) ** 0.7;
}

export { IDENTITY };
