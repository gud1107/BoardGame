/**
 * 한판 붙자! 연습장 (룰북 §3-4): 연습 상대가 할 일과 「조작 배우기」 아홉 단계.
 *
 * 화면은 모른다. 시합의 사건(Ev)과 상태를 보고 배운 것을 세기만 한다. lessons.test.ts가 단계마다 실제로
 * 단추를 눌러 끝까지 가 본다.
 */

import { SLOTS, START_X, fighterAt } from "./data";
import { IN, PH, ST, moveOf, type Body, type Ev, type Sim } from "./sim";

/** stand 가만히 · guard 막기만 · crouch 앉아 막기 · jump 점프 · poke 다가와 약 · sweep 다가와 다리 걸기 */
export type Dummy = "stand" | "guard" | "crouch" | "jump" | "poke" | "sweep";

export const DUMMIES: readonly { value: Dummy; label: string }[] = [
  { value: "stand", label: "서 있기" },
  { value: "guard", label: "막기" },
  { value: "crouch", label: "앉아 막기" },
  { value: "jump", label: "점프" },
  { value: "poke", label: "약 치기" },
  { value: "sweep", label: "다리 걸기" },
];

/** 연습 상대(오른쪽)가 이번 프레임에 누를 것 */
export function dummyInput(mode: Dummy, s: Sim): number {
  const b = s.f[1], o = s.f[0];
  switch (mode) {
    case "stand":
      return 0;
    case "guard": {
      // 노리는 높이에 맞춰 막는다
      const m = o.st === ST.move ? moveOf(o) : null;
      return IN.B | (m?.hits.some((h) => h.level === "low") ? IN.down : 0);
    }
    case "crouch":
      return IN.B | IN.down;
    case "jump":
      return s.frame % 70 < 3 ? IN.up : 0;
    case "poke":
    case "sweep": {
      const low = mode === "sweep";
      const reach = fighterAt(b.ch).moves[low ? "CH" : "L1"].hits[0].box[1];
      const gap = Math.abs(o.x - b.x);
      const to = o.x < b.x ? IN.left : IN.right;
      if (gap > reach + 60) return to;
      const beat = s.frame % 84;
      if (beat < 2) return low ? IN.down | IN.H : IN.L;
      return low && beat > 70 ? IN.down : 0;
    }
  }
}

/** 연습장에서는 아무도 쓰러지지 않는다: 반 아래로 내려가지 않고, 이어 치기가 끝나면 다시 찬다 */
export function refill(s: Sim, full: readonly [boolean, boolean]) {
  for (const k of [0, 1] as const) {
    const b = s.f[k], max = fighterAt(b.ch).hp;
    b.hp = Math.max(b.hp, max >> 1);
    const busy = b.st === ST.hit || b.st === ST.fly || b.st === ST.down || b.st === ST.thrown || b.st === ST.rise;
    if (!busy) b.hp = Math.min(max, b.hp + Math.ceil(max / 60));
    if (full[k] && b.st !== ST.move) b.gauge = 1000;
  }
}

/** 시작 자리로 */
export function recenter(s: Sim) {
  s.phase = PH.fight;
  s.shots = [];
  s.stop = 0;
  s.frz = 0;
  for (const k of [0, 1] as const) {
    const b = s.f[k];
    Object.assign(b, { x: k ? START_X : -START_X, y: 0, vx: 0, vy: 0, sl: 0, face: k ? -1 : 1, st: ST.idle, t: 0, mv: -1, stun: 0, combo: 0, cdmg: 0, cro: 0, gd: 0 });
  }
}

export interface Lesson {
  title: string;
  why: string;
  /** 누르는 법: 키보드 · 터치 */
  keys: string;
  touch: string;
  foe: Dummy;
  /** 내 기력을 채워 둔다 */
  full?: boolean;
  goal: number;
}

export const LESSONS: readonly Lesson[] = [
  { title: "앞뒤로 걸어 보세요", why: "거리를 재는 게 싸움의 절반이에요.", keys: "← →", touch: "왼쪽을 끌어 좌우로", foe: "stand", goal: 1 },
  { title: "상대에게 달려드세요", why: "한 번에 거리를 좁혀요. 뒤로 두 번은 물러나기.", keys: "→ → 빠르게 두 번 (또는 → + Shift)", touch: "앞으로 끌면서 대시", foe: "stand", goal: 1 },
  { title: "약을 세 번 이어 치세요", why: "첫 대가 맞으면 나머지도 이어서 맞아요.", keys: "J J J", touch: "약 약 약", foe: "stand", goal: 1 },
  { title: "필살기를 두 번 맞히세요", why: "앞이나 아래를 함께 누르면 다른 기술이 나가요.", keys: "L · → + L · ↓ + L", touch: "필살 · 앞 + 필살 · 아래 + 필살", foe: "stand", goal: 2 },
  { title: "약 세 번에 필살기를 이으세요", why: "가장 쉽고 센 이어 치기예요. 이것만 해도 이겨요.", keys: "J J J 다음 바로 L", touch: "약 약 약 다음 바로 필살", foe: "stand", goal: 1 },
  { title: "상대의 주먹을 두 번 막으세요", why: "상대 반대쪽을 누르고 있으면 막아요.", keys: "← 누르고 있기 (또는 O)", touch: "뒤로 끌고 있기 (또는 막기)", foe: "poke", goal: 2 },
  { title: "다리 걸기를 앉아서 막으세요", why: "다리를 노리는 기술은 앉아서만 막혀요.", keys: "↓ ← 누르고 있기 (또는 ↓ + O)", touch: "아래쪽 뒤로 끌고 있기", foe: "sweep", goal: 2 },
  { title: "막고 있는 상대를 잡아 메치세요", why: "막기는 잡기에 져요.", keys: "가까이 가서 U", touch: "가까이 가서 잡기", foe: "guard", goal: 1 },
  { title: "초필살기를 맞히세요", why: "기력이 가득 차면 한 번 쓸 수 있어요.", keys: "가까이 가서 I (또는 스페이스)", touch: "가까이 가서 초필살", foe: "stand", full: true, goal: 1 },
];

/** 선수마다 이어지는 필살기가 다르다 (마루는 앞 + 필살) */
export function howTo(at: number, ch: number, touch: boolean): string {
  const l = LESSONS[at];
  const how = touch ? l.touch : l.keys;
  if (at !== 4) return how;
  const fin = fighterAt(ch).finish;
  if (touch) return how.replace("필살", fin === "S" ? "필살" : fin === "FS" ? "앞 + 필살" : "아래 + 필살");
  return how.replace(/L$/, fin === "S" ? "L" : fin === "FS" ? "→ + L" : "↓ + L");
}

const slotOf = (b: Body) => (b.st === ST.move && b.mv >= 0 ? SLOTS[b.mv] : null);

/** 배우기 진행. 한 프레임씩 `see`로 보여 준다 */
export class Coach {
  at = 0;
  count = 0;
  private walked = 0;
  private lastX = 0;
  /** 마지막으로 필살기를 쓴 프레임 */
  private special = -999;
  /** 방금 센 기술: 여러 번 맞는 기술을 한 번으로 센다 */
  private seen = -999;

  get lesson(): Lesson | null {
    return LESSONS[this.at] ?? null;
  }

  skip() {
    this.at = Math.min(LESSONS.length, this.at + 1);
    this.count = 0;
    this.walked = 0;
  }

  /** 돌려주는 값: 하나 셌나 · 단계를 마쳤나 */
  see(evs: readonly Ev[], s: Sim): "none" | "one" | "done" {
    const l = this.lesson;
    if (!l) return "none";
    const me = s.f[0], foe = s.f[1];
    let got = 0;
    if (this.at === 0) {
      if (me.wk) this.walked += Math.abs(me.x - this.lastX);
      if (this.walked > 1200) got = 1;
    }
    this.lastX = me.x;
    for (const e of evs) {
      const slot = slotOf(me);
      if (e.s === 0 && e.k === "swing" && (slot === "S" || slot === "FS" || slot === "DS")) this.special = e.f;
      const hit = (e.k === "hit" || e.k === "slam") && e.s === 0;
      const fresh = e.f - this.special < 75 && this.seen !== this.special;
      switch (this.at) {
        case 1:
          if (e.k === "dash" && e.s === 0 && e.a === 1) got++;
          break;
        case 2:
          if (hit && slot === "L3") got++;
          break;
        case 3:
          if ((hit || (e.k === "parry" && e.s === 0)) && fresh) {
            this.seen = this.special;
            got++;
          }
          break;
        case 4:
          if (hit && fresh && foe.combo >= 4) {
            this.seen = this.special;
            got++;
          }
          break;
        case 5:
          if ((e.k === "guard" || e.k === "just") && e.s === 0) got++;
          break;
        case 6:
          if ((e.k === "guard" || e.k === "just") && e.s === 0 && me.cro) got++;
          break;
        case 7:
          if (e.k === "slam" && e.s === 0) got++;
          break;
        case 8:
          if (hit && me.sS > 0 && (slot === "SUP" || s.shots.some((p) => p.own === 0) || e.k === "slam")) got++;
          break;
      }
    }
    if (!got) return "none";
    this.count += got;
    if (this.count < l.goal) return "one";
    this.skip();
    return "done";
  }
}
