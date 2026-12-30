import type { MutableRefObject } from "react";
import type { ClawState, Seat } from "./engine";
import type { AimRig, ClawView, LiveAim, LiveBeat, ReplayEvent, RunPlayer } from "./replay";

/** What a stage (3D or the flat fallback) needs from the board. */
export interface StageProps {
  state: ClawState;
  viewer: Seat;
  player: RunPlayer;
  rig: AimRig;
  /** The viewer may steer right now. */
  canAim: boolean;
  aim: MutableRefObject<LiveAim | null>;
  beat: MutableRefObject<LiveBeat | null>;
  view: "front" | "side";
  onEvent: (e: ReplayEvent) => void;
  onBusy: (busy: boolean) => void;
  onAim: (a: LiveAim) => void;
  /** Every frame: gauges are written straight to the DOM. */
  onHud: (v: ClawView) => void;
}

/** The stick, −1..1 on screen (x right, y up). Written by the pad / keys, read once a frame. */
export const stick = { x: 0, y: 0 };

/** Screen direction → box direction for the view you're looking from. */
export function steer(view: "front" | "side"): { x: number; z: number } {
  return view === "front" ? { x: stick.x, z: -stick.y } : { x: -stick.y, z: -stick.x };
}

export interface FrameMemo {
  last: number;
  busy: boolean | null;
  turn: number | null;
}
export const newMemo = (): FrameMemo => ({ last: 0, busy: null, turn: null });

/** One frame of the machine: steer, step the run, tell the board. */
export function stageFrame(p: StageProps, m: FrameMemo, now: number): ClawView {
  const dt = m.last === 0 ? 0 : Math.min(0.1, (now - m.last) / 1000);
  m.last = now;
  let aim = p.aim.current;
  if (p.canAim) {
    if (m.turn !== p.state.turn) {
      m.turn = p.state.turn;
      p.rig.reset(p.player.spot.x, p.player.spot.z);
    }
    const d = steer(p.view);
    p.rig.step(dt, d.x, d.z);
    aim = { turn: p.state.turn, x: p.rig.x, z: p.rig.z, sx: p.rig.sx, sz: p.rig.sz, at: now };
    p.onAim(aim);
  }
  const v = p.player.sample(p.state, p.viewer, now, aim, p.beat.current, p.onEvent);
  if (m.busy !== v.busy) {
    m.busy = v.busy;
    p.onBusy(v.busy);
  }
  p.onHud(v);
  return v;
}
