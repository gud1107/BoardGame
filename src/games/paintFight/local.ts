import { BUCKET, GUN, ROLLER, smallTeamRadiusK, teamOf } from "./data";
import { moveBody, newBody, type Body } from "./body";
import { ballPos, isOut, rollerSpots, volley, type Ball, type PlayerInput } from "./sim";
import type { Snap, SnapBuffer } from "./net";

/** 지금 누르고 있는 것 */
export interface Ctl {
  mx: number;
  mz: number;
  aim: number;
  dist: number;
  fire: boolean;
  slide: boolean;
}

/**
 * 내 기기가 움직이는 내 몸. 누르자마자 움직이고, 손님이면 내 물감도 방장 대답을 기다리지 않고
 * 바로 날아가 바닥에 묻는다(명중과 점수는 방장이 정한다). 방장이 자리를 옮기면(`fix`) 그 자리로 맞춘다.
 */
export class LocalPlayer {
  body: Body = newBody();
  bomb = 0;
  rain = 0;
  /** 손님 화면에서만 쓰는, 미리 그리는 내 물감 */
  balls: Ball[] = [];
  private fix = -1;
  private key = "";
  private at = 0;
  private nextFire = 0;
  private fired = 0;
  private shots = 0;
  private seq = -1;

  /** 풍선·먹구름 단추 (누른 횟수를 보내서 한 번 누른 게 두 번 나가지 않는다) */
  press(what: "bomb" | "rain") {
    this[what]++;
  }

  sync(s: Snap, seat: number) {
    const p = s.players[seat];
    if (!p) return;
    const key = `${s.seed}:${s.round}`;
    if (key === this.key && p.fix <= this.fix) return;
    if (key !== this.key) {
      this.balls = [];
      this.nextFire = 0;
    }
    this.key = key;
    this.fix = p.fix;
    this.shots = p.shots;
    this.body = { x: p.x, z: p.z, vx: 0, vz: 0, face: p.face, slide: false, coast: 0 };
  }

  /** 한 프레임. `predict`면 내 물감을 미리 그린다 */
  tick(buf: SnapBuffer, seat: number, now: number, ctl: Ctl, predict: boolean) {
    const s = buf.latest();
    const a = buf.arena();
    const p = s?.players[seat];
    const dt = Math.min(100, Math.max(0, now - this.at));
    this.at = now;
    if (!s || !a || !p) return;
    this.sync(s, seat);
    const live = buf.simLive(now);
    if (s.phase !== "fight" || isOut(p, live) || p.away) {
      this.body.vx = 0;
      this.body.vz = 0;
      this.body.slide = false;
      if (s.phase === "countdown") this.body.face = ctl.aim;
      this.balls = [];
      return;
    }
    const cells = buf.cells(now);
    const team = teamOf(seat);
    // 긴 프레임은 나눠서 움직인다 (벽을 뚫지 않게)
    for (let left = dt; left > 0; left -= 20) moveBody(this.body, ctl, Math.min(20, left), a, cells, team, p.weapon);
    if (!predict) return;
    const rk = smallTeamRadiusK(s.teamSize[team], s.teamSize[1 - team]);
    this.predictFire(buf, s, seat, now, live, ctl, rk);
    const keep: Ball[] = [];
    for (const b of this.balls) {
      if (live < b.t1) {
        keep.push(b);
        continue;
      }
      if (b.end !== 0) continue;
      const q = ballPos(b, b.t1);
      buf.guess(q.x, q.z, b.r, team, now);
    }
    this.balls = keep;
  }

  private predictFire(buf: SnapBuffer, s: Snap, seat: number, now: number, live: number, ctl: Ctl, rk: number) {
    if (!ctl.fire) return;
    const p = s.players[seat];
    const a = buf.arena()!;
    const b = this.body;
    const push = () => {
      for (const v of volley(a, p.weapon, seat, this.shots, b.x, b.z, b.face, ctl.dist, live, rk)) this.balls.push({ ...v, id: this.seq--, seat, vol: 0 });
      this.shots++;
    };
    if (p.weapon === "roller") {
      if (now - this.fired > 200 && now >= this.nextFire && p.ink >= ROLLER.flickCost) {
        this.nextFire = now + ROLLER.flickCd;
        push();
      }
      this.fired = now;
      if (p.ink > 1 && Math.hypot(b.vx, b.vz) > 0.5) for (const [x, z] of rollerSpots(b.x, b.z, b.face)) buf.guess(x, z, ROLLER.r * rk, teamOf(seat), now);
      return;
    }
    const W = p.weapon === "gun" ? GUN : BUCKET;
    if (now < this.nextFire || p.ink < W.cost) return;
    this.nextFire = Math.max(now - 17, this.nextFire) + W.every;
    this.fired = now;
    push();
  }

  report(s: Snap, ctl: Ctl): PlayerInput {
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const b = this.body;
    return { r: s.round, fx: this.fix, x: r2(b.x), z: r2(b.z), vx: r2(b.vx), vz: r2(b.vz), a: Math.round(b.face * 1000) / 1000, d: r2(ctl.dist), f: ctl.fire ? 1 : 0, s: b.slide ? 1 : 0, b: this.bomb, q: this.rain };
  }
}
