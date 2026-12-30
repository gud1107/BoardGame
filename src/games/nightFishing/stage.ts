import type { MutableRefObject } from "react";
import type { Angler, LiveFight } from "./angler";
import type { FishingState, Seat } from "./engine";

/** What a stage (3D or 2D) needs to draw the lake. */
export interface StageProps {
  state: FishingState;
  viewer: Seat;
  names: Record<Seat, string>;
  angler: Angler;
  /** The match clock, ms since the first cast was allowed. */
  clock: () => number;
  live: MutableRefObject<Record<Seat, LiveFight | null>>;
}
