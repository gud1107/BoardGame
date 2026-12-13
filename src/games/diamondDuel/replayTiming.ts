import type { PitchResult, PitchType } from "./engine";

/**
 * One clock for a revealed pitch, shared by the 3D replay (Ballpark3D) and the board's
 * call-outs and sounds — so "스트라이크!" and the mitt pop land when the ball reaches the
 * plate on screen, and "안타!" when the batted ball comes down, not the instant the result
 * is revealed. Pure data (no three.js) so the board can import it without the 3D bundle.
 */

/** Seconds the pitch takes from the hand to the plate, per pitch type. */
export const FLIGHT: Record<PitchType, number> = { fast: 0.5, slider: 0.6, change: 0.74, curve: 0.8 };

export type Flight = "ground" | "line" | "fly" | "pop" | "hr" | "foul" | "bunt" | null;

/** Batted-ball shape: kind, carry (m), apex height (m) and seconds in the air / on the ground. */
export function flightOf(r: PitchResult): { flight: Flight; dist: number; height: number; air: number } {
  if (r.kind === "foul") return { flight: "foul", dist: 0, height: 13, air: 1.7 };
  if (r.kind === "bunt" || r.play === "SAC" || r.play === "BH") return { flight: "bunt", dist: 9, height: 0.4, air: 1.1 };
  if (r.kind !== "inplay" || !r.play) return { flight: null, dist: 0, height: 0, air: 0 };
  switch (r.play) {
    case "GO":
    case "DP":
    case "FC":
      return { flight: "ground", dist: 33, height: 0.6, air: 1.05 };
    case "PO":
      return { flight: "pop", dist: 26, height: 26, air: 2.5 };
    case "LO":
      return { flight: "line", dist: 46, height: 4.5, air: 0.95 };
    case "FO":
    case "SF":
      return { flight: "fly", dist: 84, height: 24, air: 2.6 };
    case "1B":
      return (r.no & 1) === 0 ? { flight: "line", dist: 58, height: 5, air: 1.1 } : { flight: "ground", dist: 52, height: 0.6, air: 1.3 };
    case "2B":
      return { flight: "line", dist: 88, height: 11, air: 1.9 };
    case "3B":
      return { flight: "fly", dist: 98, height: 16, air: 2.3 };
    case "HR":
      return { flight: "hr", dist: 128, height: 34, air: 3.2 };
    default:
      return { flight: "ground", dist: 30, height: 0.6, air: 1.0 };
  }
}

/** The 3D replay starts this long after the reveal (one frame of slack). */
export const REPLAY_LEAD = 0.1;

export interface ReplayBeats {
  /** The ball leaves the hand. */
  release: number;
  /** The ball reaches the plate: the call, the mitt pop or the bat's crack. */
  plate: number;
  /** A batted ball comes down / is caught (null when nothing was hit into play). */
  land: number | null;
  /** Everything has settled: runners home, the final word. */
  settle: number;
}

/**
 * Seconds after the reveal of each beat. `three` = the 3D replay's real timings; otherwise
 * the 2D result panel's quicker trace (its ball pops in at 0.85 s).
 */
export function replayBeats(r: PitchResult, three: boolean): ReplayBeats {
  const f = flightOf(r);
  if (!three) {
    const plate = 0.85;
    const land = f.flight && f.flight !== "foul" ? plate + 0.55 : null;
    return { release: 0.2, plate, land, settle: (land ?? plate) + 0.4 };
  }
  const ibb = r.pc.kind === "ibb";
  const type: PitchType | null = r.pc.kind === "pitch" ? r.pc.type : null;
  const release = REPLAY_LEAD + (ibb ? 0.55 : 0.9);
  const plate = release + (ibb ? 1.0 : FLIGHT[type ?? "fast"]);
  const land = f.flight && f.flight !== "foul" ? plate + f.air : null;
  return { release, plate, land, settle: (land ?? plate) + 0.6 };
}
