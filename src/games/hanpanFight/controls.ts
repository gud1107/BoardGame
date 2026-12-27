/**
 * 한판 붙자! 조작 (룰북 §8): 키보드 · 게임패드 · 터치를 시합이 읽는 입력 비트(sim.ts `IN`)로 바꾼다.
 *
 * 시합은 1/60초마다 `read`로 지금 누른 것을 가져간다. 그 사이에 눌렀다 뗀 단추를 놓치지 않게, 누른 순간은
 * 한 번 읽힐 때까지 남겨 둔다(tap).
 */

import { IN } from "./sim";

/** solo 혼자 쓰는 키보드(왼손·오른손 배치를 둘 다 받는다) · p1·p2 한 키보드를 둘이 나눠 쓸 때 */
export type Layout = "solo" | "p1" | "p2";

export const KEYMAPS: Record<Layout, Readonly<Record<string, number>>> = {
  solo: {
    KeyA: IN.left, KeyD: IN.right, KeyW: IN.up, KeyS: IN.down,
    ArrowLeft: IN.left, ArrowRight: IN.right, ArrowUp: IN.up, ArrowDown: IN.down,
    KeyJ: IN.L, KeyK: IN.H, KeyL: IN.S, KeyU: IN.G, KeyI: IN.U, KeyO: IN.B,
    KeyZ: IN.L, KeyX: IN.H, KeyC: IN.S, KeyV: IN.G, KeyF: IN.B, Space: IN.U,
    ShiftLeft: IN.D, ShiftRight: IN.D,
  },
  p1: {
    KeyA: IN.left, KeyD: IN.right, KeyW: IN.up, KeyS: IN.down,
    KeyF: IN.L, KeyG: IN.H, KeyH: IN.S, KeyR: IN.G, KeyT: IN.U, KeyE: IN.B, ShiftLeft: IN.D,
  },
  p2: {
    ArrowLeft: IN.left, ArrowRight: IN.right, ArrowUp: IN.up, ArrowDown: IN.down,
    KeyJ: IN.L, KeyK: IN.H, KeyL: IN.S, KeyU: IN.G, KeyI: IN.U, KeyO: IN.B, ShiftRight: IN.D,
    Numpad1: IN.L, Numpad2: IN.H, Numpad3: IN.S, Numpad4: IN.G, Numpad5: IN.U, Numpad6: IN.B, Numpad0: IN.D,
  },
};

/** 표준 게임패드 단추 → 입력 */
const PAD: readonly (readonly [number, number])[] = [
  [2, IN.L], [3, IN.H], [0, IN.S], [1, IN.G], [5, IN.U], [4, IN.D], [6, IN.B], [7, IN.B],
  [12, IN.up], [13, IN.down], [14, IN.left], [15, IN.right],
];

interface PadLike {
  axes: readonly number[];
  buttons: readonly { pressed: boolean }[];
}

export function padMask(p: PadLike | null | undefined): number {
  if (!p) return 0;
  let m = 0;
  for (const [b, bit] of PAD) if (p.buttons[b]?.pressed) m |= bit;
  return m | stickMask(p.axes[0] ?? 0, p.axes[1] ?? 0, 0.45);
}

/** 조이스틱 기울기 → 8방향. 위(점프)는 실수로 눌리지 않게 더 뚜렷이 기울여야 한다 */
export function stickMask(x: number, y: number, dead = 0.34): number {
  const l = Math.hypot(x, y);
  if (l < dead) return 0;
  const ux = x / l, uy = y / l;
  let m = 0;
  if (ux < -0.38) m |= IN.left;
  else if (ux > 0.38) m |= IN.right;
  if (uy < -0.6 && l > 0.5) m |= IN.up;
  else if (uy > 0.5) m |= IN.down;
  return m;
}

const typing = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
};

export class InputHub {
  private held = new Set<string>();
  private tapped = new Set<string>();
  /** 터치: 조이스틱 · 누르고 있는 단추 · 방금 누른 단추 */
  private stick = 0;
  private touch = 0;
  private touchTap = 0;
  private off: (() => void) | null = null;
  /** 키보드·게임패드를 한 번이라도 썼나 (터치 단추를 숨길지 정한다) */
  used = { keys: false, pad: false };

  constructor(private two = false) {}

  /** 창에 귀를 붙인다. 돌려주는 함수로 뗀다 */
  listen(): () => void {
    this.off?.();
    const maps = this.two ? [KEYMAPS.p1, KEYMAPS.p2] : [KEYMAPS.solo];
    const mine = (code: string) => maps.some((m) => code in m);
    const down = (e: KeyboardEvent) => {
      if (typing(e) || !mine(e.code) || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      if (e.repeat) return;
      this.used.keys = true;
      this.held.add(e.code);
      this.tapped.add(e.code);
    };
    const up = (e: KeyboardEvent) => this.held.delete(e.code);
    const blur = () => this.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    this.off = () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      this.clear();
      this.off = null;
    };
    return () => this.off?.();
  }

  clear() {
    this.held.clear();
    this.tapped.clear();
    this.stick = 0;
    this.touch = 0;
    this.touchTap = 0;
  }

  setStick(x: number, y: number) {
    this.stick = stickMask(x, y);
  }
  press(bit: number) {
    this.touch |= bit;
    this.touchTap |= bit;
  }
  release(bit: number) {
    this.touch &= ~bit;
  }

  private keys(layout: Layout): number {
    const map = KEYMAPS[layout];
    let m = 0;
    for (const c of this.held) m |= map[c] ?? 0;
    for (const c of this.tapped) m |= map[c] ?? 0;
    return m;
  }

  /** 지금 누르고 있는 것 [1P, 2P]. 한 프레임에 한 번 부른다 */
  read(): [number, number] {
    const pads = typeof navigator !== "undefined" && navigator.getGamepads ? [...navigator.getGamepads()].filter((p) => !!p?.connected) : [];
    let a: number, b = 0;
    if (this.two) {
      // 게임패드가 하나면 2P가, 둘이면 하나씩 쓴다
      a = this.keys("p1") | (pads.length > 1 ? padMask(pads[0]) : 0);
      b = this.keys("p2") | padMask(pads[pads.length > 1 ? 1 : 0]);
    } else {
      let pad = 0;
      for (const p of pads) pad |= padMask(p);
      if (pad) this.used.pad = true;
      a = this.keys("solo") | pad | this.stick | this.touch | this.touchTap;
    }
    this.tapped.clear();
    this.touchTap = 0;
    return [a, b];
  }
}
