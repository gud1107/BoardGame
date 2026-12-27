import * as THREE from "three";
import { CARDS } from "../content";
import type { FxEvent } from "../engine";

/**
 * 3D 던전이 읽는 연출 장부. 보드가 fx를 한 박자씩 풀어낼 때마다 `push`로 알려 주면, 장면은 매 프레임
 * "그 일이 몇 초 전에 있었나"(`since`)만 읽어 움직인다 — React를 다시 그리지 않는다. 규칙에는 관여하지 않는다.
 * ref는 엔진과 같다: "h0" = 0번 영웅, "e12" = uid 12 적.
 */

export type Beat = "swing" | "cast" | "guard" | "hurt" | "heal" | "act" | "die" | "down" | "revive" | "summon" | "cheer";

export interface Shot {
  from: string;
  to: string;
  color: string;
  at: number;
}
export interface Burst {
  ref: string;
  color: string;
  n: number;
  /** 위로 천천히(회복·방어) / 사방으로 튐(타격) */
  up: boolean;
}

export const nowS = () => performance.now() / 1000;
export const SHOT_S = 0.26;

const CLASS_SHOT: Record<string, string> = { mage: "#ff8a3c", cleric: "#fff2a8", blade: "#e8d5ff", knight: "#cfe3ff", neutral: "#ffb454", curse: "#999999" };

export class StageFx {
  private beats = new Map<string, number>();
  private aims = new Map<string, string>();
  private spots = new Map<string, THREE.Vector3>();
  private queue: Burst[] = [];
  shots: Shot[] = [];
  shakeAt = -9;
  shakeAmp = 0;

  mark(ref: string, beat: Beat) {
    this.beats.set(`${ref}|${beat}`, nowS());
  }
  /** 그 일이 있은 뒤 지난 초(없었으면 아주 큰 수). */
  since(ref: string, beat: Beat): number {
    const t = this.beats.get(`${ref}|${beat}`);
    return t === undefined ? 1e6 : nowS() - t;
  }
  aimOf(ref: string): THREE.Vector3 | undefined {
    const to = this.aims.get(ref);
    return to ? this.spots.get(to) : undefined;
  }
  /** 캐릭터가 자기 가슴 높이 위치를 매 프레임 알려 준다. */
  place(ref: string, x: number, y: number, z: number) {
    const p = this.spots.get(ref);
    if (p) p.set(x, y, z);
    else this.spots.set(ref, new THREE.Vector3(x, y, z));
  }
  spot(ref: string): THREE.Vector3 | undefined {
    return this.spots.get(ref);
  }
  burst(ref: string, color: string, n: number, up = false) {
    this.queue.push({ ref, color, n, up });
  }
  takeBursts(): Burst[] {
    if (!this.queue.length) return this.queue;
    const q = this.queue;
    this.queue = [];
    return q;
  }
  shake(amp: number) {
    this.shakeAt = nowS();
    this.shakeAmp = amp;
  }

  push(f: FxEvent) {
    switch (f.t) {
      case "play": {
        const d = CARDS[f.card];
        const me = `h${f.seat}`;
        const melee = d.type === "attack" && (d.cls === "knight" || d.cls === "blade" || d.id === "n_torch");
        if (f.target) this.aims.set(me, f.target);
        else this.aims.delete(me);
        this.mark(me, melee ? "swing" : d.target === "self" && d.type === "skill" ? "guard" : "cast");
        if (!melee && f.target && f.target !== me) this.shots.push({ from: me, to: f.target, color: CLASS_SHOT[d.cls] ?? "#ffffff", at: nowS() + 0.1 });
        if (this.shots.length > 12) this.shots = this.shots.slice(-12);
        break;
      }
      case "hit":
        if (f.n > 0) {
          this.mark(f.to, "hurt");
          this.burst(f.to, f.to.startsWith("h") ? "#ff5a5a" : "#ffd27a", Math.min(22, 6 + f.n));
          if (f.n >= 15 || (f.to.startsWith("h") && f.n >= 10)) this.shake(Math.min(0.16, 0.05 + f.n * 0.004));
        } else {
          this.mark(f.to, "guard");
          this.burst(f.to, "#8fd3ff", 8);
        }
        break;
      case "block":
        this.mark(f.to, "guard");
        this.burst(f.to, "#6cc4ff", 8, true);
        break;
      case "heal":
        this.mark(f.to, "heal");
        this.burst(f.to, "#8dff9a", 14, true);
        break;
      case "burnTick":
        this.mark(f.to, "hurt");
        this.burst(f.to, "#ff7a1f", 14, true);
        break;
      case "status":
        this.burst(f.to, f.s === "burn" ? "#ff7a1f" : f.s === "stun" ? "#ffe45c" : "#c79bff", 7, true);
        break;
      case "die":
        this.mark(f.to, "die");
        this.burst(f.to, "#ffe9b0", 26);
        break;
      case "down":
        this.mark(f.to, "down");
        this.shake(0.14);
        break;
      case "revive":
      case "phoenix":
        this.mark(f.to, "revive");
        this.burst(f.to, "#fff0a0", 24, true);
        break;
      case "summon":
        this.mark(f.to, "summon");
        this.burst(f.to, "#a26bff", 18, true);
        break;
      case "act":
        this.mark(f.from, "act");
        break;
      case "win":
      case "victory":
        for (let s = 0; s < 4; s++) this.mark(`h${s}`, "cheer");
        break;
      case "camp":
        this.mark(`h${f.seat}`, "heal");
        break;
      default:
        break;
    }
  }
}

/**
 * 3D 위치에 붙는 DOM 이름표. 장면이 `anchor`로 3D 좌표를 알려 주고, 보드가 `bind`로 실제 요소를 맡기면
 * Projector가 매 프레임 화면 좌표로 옮긴다(글자는 늘 선명한 HTML 그대로).
 */
export class AnchorHub {
  private els = new Map<string, HTMLElement>();
  private pos = new Map<string, THREE.Vector3>();
  private binders = new Map<string, (el: HTMLElement | null) => void>();
  /** 같은 key면 늘 같은 콜백(React가 다시 붙이지 않게). */
  bind(key: string): (el: HTMLElement | null) => void {
    let b = this.binders.get(key);
    if (!b) {
      b = (el) => {
        if (el) this.els.set(key, el);
        else this.els.delete(key);
      };
      this.binders.set(key, b);
    }
    return b;
  }
  anchor(key: string, x: number, y: number, z: number) {
    const p = this.pos.get(key);
    if (p) p.set(x, y, z);
    else this.pos.set(key, new THREE.Vector3(x, y, z));
  }
  /** 화면 좌표로 옮기고, 같은 무리(적·문…)끼리는 좌우로 밀어 겹치지 않게 한다. */
  project(camera: THREE.Camera, w: number, h: number) {
    const rows = new Map<string, { el: HTMLElement; x: number; y: number; w: number; h: number }[]>();
    for (const [key, el] of this.els) {
      const p = this.pos.get(key);
      if (!p) continue;
      V.copy(p).project(camera);
      const item = { el, x: ((V.x + 1) / 2) * w, y: ((1 - V.y) / 2) * h, w: el.offsetWidth, h: el.offsetHeight };
      const row = rows.get(key[0]);
      if (row) row.push(item);
      else rows.set(key[0], [item]);
    }
    for (const [kind, row] of rows) {
      const gap = 4;
      row.sort((a, b) => a.x - b.x);
      let edge = 2;
      for (const it of row) {
        it.x = Math.max(it.x, edge + it.w / 2);
        edge = it.x + it.w / 2 + gap;
      }
      edge = w - 2;
      for (let i = row.length - 1; i >= 0; i--) {
        const it = row[i];
        it.x = Math.min(it.x, edge - it.w / 2);
        edge = it.x - it.w / 2 - gap;
      }
      for (const it of row) {
        // 문·유물·영웅 이름은 가운데, 적 말풍선은 머리 위(위로 넘치면 화면 안으로)
        const top = Math.max(2, Math.min(h - it.h - 2, kind === "e" || kind === "n" || kind === "d" ? it.y - it.h : it.y));
        it.el.style.transform = `translate(${(it.x - it.w / 2).toFixed(1)}px, ${top.toFixed(1)}px)`;
        it.el.style.visibility = "visible";
      }
    }
  }
}
const V = new THREE.Vector3();
