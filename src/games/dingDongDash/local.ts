import { moveBody, newBody, type Body } from "./body";
import { moveCtx, type PlayerInput } from "./sim";
import type { Snap, SnapBuffer } from "./net";

/** 지금 누르고 있는 것 */
export interface Ctl {
  mx: number;
  mz: number;
  sprint: boolean;
}

/**
 * 내 기기가 움직이는 내 몸. 누르자마자 움직이고, 방장이 자리를 옮기면(`fix`) 그 자리로 맞춘다.
 * 화면이 멈춰 있는 동안(증강 공개)에는 `moveCtx`의 빠르기가 0이라 저절로 멈춘다.
 */
export class LocalPlayer {
  body: Body = newBody();
  act = 0;
  second = 0;
  vote = -1;
  private wantLunge = false;
  private fix = -1;
  private key = "";
  private at = 0;

  /** 장소 투표 — 방장 스냅샷이 오기 전에도 바로 보이게 여기 먼저 적는다 */
  choose(id: number) {
    this.vote = id;
  }

  /** 단추 (누른 횟수를 보내서 한 번 누른 게 두 번 나가지 않는다) */
  press(what: "act" | "second") {
    this[what]++;
    if (what === "act") this.wantLunge = true;
  }

  sync(s: Snap, seat: number) {
    const p = s.players[seat];
    if (!p) return;
    const key = `${s.seed}:${s.round}`;
    if (key === this.key && p.fix <= this.fix) return;
    if (key !== this.key) this.vote = p.vote;
    this.key = key;
    this.fix = p.fix;
    this.body = { x: p.x, z: p.z, vx: 0, vz: 0, face: p.face, stam: p.stam, sprint: false, tired: p.tired, lunge: 0, rec: 0, cd: 0, straight: 0 };
  }

  tick(buf: SnapBuffer, seat: number, now: number, ctl: Ctl) {
    const s = buf.latest();
    const p = s?.players[seat];
    const dt = Math.min(100, Math.max(0, now - this.at));
    this.at = now;
    if (!s || !p) return;
    this.sync(s, seat);
    const live = s.phase === "ring" || s.phase === "chase";
    if (!live || p.away || p.status !== "run" || (s.phase === "ring" && seat === s.chaser)) {
      this.body.vx = this.body.vz = 0;
      this.body.sprint = false;
      this.body.lunge = this.body.rec = 0;
      this.wantLunge = false;
      return;
    }
    const c = moveCtx(s, p, buf.simLive(now));
    // 긴 프레임은 나눠서 움직인다 (벽을 뚫지 않게)
    for (let left = dt; left > 0; left -= 20) {
      moveBody(this.body, { ...ctl, lunge: this.wantLunge }, Math.min(20, left), c);
      this.wantLunge = false;
    }
  }

  report(s: Snap): PlayerInput {
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const b = this.body;
    return { r: s.round, fx: this.fix, x: r2(b.x), z: r2(b.z), vx: r2(b.vx), vz: r2(b.vz), a: r2(b.face), s: b.sprint ? 1 : 0, l: b.lunge > 0 ? 1 : b.rec > 0 ? 2 : 0, b: this.act, q: this.second, v: this.vote };
  }
}
