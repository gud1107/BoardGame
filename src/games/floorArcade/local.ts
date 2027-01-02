import { SHOVE } from "./data";
import { footTiles, knock, moveBody, newBody, pushApart, type Body } from "./body";
import { gridOf, tileAt, wrongStep, type Open, type World } from "./floor";
import type { Snap, SnapBuffer } from "./net";
import { isOut, worldOf, type PlayerInput } from "./sim";

/** 지금 누르고 있는 방향 (무대 기준) */
export interface Ctl {
  mx: number;
  mz: number;
  jump: boolean;
}

/** 내 기기에서 방금 일어난 일 — 방장 대답을 기다리지 않고 소리와 효과를 낸다 */
export type LocalEvent = { k: "jump" } | { k: "land" } | { k: "pick"; i: number; gold: boolean } | { k: "bomb"; i: number } | { k: "fall" } | { k: "knock" };

/**
 * 내 기기가 움직이는 내 몸. 떨어졌는지도 **내 화면의 내 위치**로 정한다(남이 늦어서 떨어지는 일이 없게).
 * 점수와 밀치기는 방장이 정하고, 방장이 자리를 옮기면(`fix`) 그 자리로 맞춘다.
 */
export class LocalPlayer {
  body: Body = newBody();
  /** 밀치기를 누른 횟수 (한 번 누른 게 두 번 나가지 않는다) */
  shoves = 0;
  /** 밀친 순간 (모션 · 재사용 대기 표시) */
  shovedAt = -9999;
  private falls = 0;
  private fellOn = -1;
  private fix = -1;
  private kn = 0;
  private key = "";
  private at = 0;
  private opens: (Open & { born: number })[] = [];
  private taken = new Map<number, number>();

  sync(s: Snap, seat: number) {
    const p = s.players[seat];
    if (!p) return;
    const key = `${s.seed}:${s.round}`;
    if (key === this.key && p.fix <= this.fix) return;
    if (key !== this.key) {
      this.opens = [];
      this.taken.clear();
    }
    this.key = key;
    this.fix = p.fix;
    this.kn = p.kn;
    this.body = { ...newBody(), x: p.x, y: p.y, z: p.z, vy: p.vy, face: p.face, gr: p.gr };
  }

  /** 내가 방금 밟아 꺼진 칸까지 더한 바닥 */
  world(s: Snap): World {
    const w = worldOf(s);
    return this.opens.length > 0 ? { ...w, opens: [...w.opens, ...this.opens] } : w;
  }
  isTaken(id: number): boolean {
    return this.taken.has(id);
  }

  tick(buf: SnapBuffer, seat: number, now: number, ctl: Ctl): LocalEvent[] {
    const out: LocalEvent[] = [];
    const s = buf.latest();
    const p = s?.players[seat];
    const dt = Math.min(100, Math.max(0, now - this.at));
    this.at = now;
    if (!s || !p) return out;
    this.sync(s, seat);
    if (p.away) {
      const q = buf.body(seat, now);
      if (q) Object.assign(this.body, q);
      return out;
    }
    const b = this.body;
    const live = buf.simLive(now);
    this.opens = this.opens.filter((o) => now - o.born < 700);
    for (const [id, until] of this.taken) if (until < now) this.taken.delete(id);
    if (p.kn !== this.kn) {
      this.kn = p.kn;
      if (!b.fall && !isOut(p, s.t)) {
        knock(b, p.kx, p.kz, SHOVE.up, SHOVE.stun);
        out.push({ k: "knock" });
      }
    }
    const still = s.phase === "result" || s.phase === "gameOver";
    const inp = { mx: still ? 0 : ctl.mx, mz: still ? 0 : ctl.mz, jump: !still && ctl.jump };
    ctl.jump = false;
    const g = gridOf(s.seatCount);
    // 긴 프레임은 나눠서 움직인다
    for (let left = dt; left > 0; left -= 17) {
      const h = Math.min(17, left);
      const t = live - left + h;
      const was = b.fall;
      const r = moveBody(b, inp, h, this.world(s), t);
      inp.jump = false;
      if (r.jumped) out.push({ k: "jump" });
      if (r.landed) out.push({ k: "land" });
      const i = tileAt(g, b.x, b.z);
      if (b.gr && s.phase === "play") {
        if (wrongStep(worldOf(s), i, t) && !this.opens.some((o) => o.i === i)) this.opens.push({ i, a: t - 100, b: t + 30_000, born: now });
        for (const m of buf.markList()) {
          if (m.i !== i || this.taken.has(m.id) || (m.k === 1 && m.s !== seat)) continue;
          this.taken.set(m.id, now + 700);
          if (m.k === 4) {
            for (const q of footTiles(s.seatCount, b.x, b.z)) this.opens.push({ i: q, a: t + 90, b: t + 1800, born: now });
            out.push({ k: "bomb", i });
          } else out.push({ k: "pick", i, gold: m.k === 3 });
        }
      }
      if (b.fall && !was) {
        this.falls++;
        this.fellOn = i;
        out.push({ k: "fall" });
      }
    }
    if (!b.fall)
      for (const o of s.players) {
        if (o.seat === seat || isOut(o, s.t)) continue;
        const q = buf.body(o.seat, now);
        if (q) pushApart(b, q.x, q.y, q.z, Math.min(1, dt / 40));
      }
    return out;
  }

  canShove(s: Snap, seat: number, live: number): boolean {
    const p = s.players[seat];
    return !!p && !this.body.fall && !isOut(p, s.t) && !p.away && this.body.stun <= 0 && live >= Math.max(p.shoveAt, this.shovedAt) + SHOVE.cd;
  }

  /** 밀치기를 눌렀다 */
  shove(live: number) {
    this.shoves++;
    this.shovedAt = live;
  }

  report(s: Snap): PlayerInput {
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const b = this.body;
    return { r: s.round, fx: this.fix, x: r2(b.x), y: r2(b.y), z: r2(b.z), vx: r2(b.vx), vz: r2(b.vz), a: r2(b.face), g: b.gr ? 1 : 0, f: this.falls, o: this.fellOn, p: this.shoves };
  }
}
