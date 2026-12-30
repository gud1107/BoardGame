import { advance, ballLive, ballS, newBody, press, shoved, type Body, type BodyEvent, type Env, type MoveInput, type Press } from "./body";
import { courseOf, finishOf, leadS, type Report } from "./sim";
import { roundBody, type Snap, type SnapBuffer } from "./net";

/**
 * 내 기기가 굴리는 내 썰매. 누르자마자 움직이고, 부딪힘도 여기서 바로 난다.
 * 결과는 `report()`로 방장에게 알린다. 방장이 대신 몰았으면(`fix`가 올랐으면) 그 자리로 따라간다.
 */
export class LocalSled {
  body: Body = newBody();
  at = 0;
  fix = 0;
  private key = "";

  /** 새 판이거나 방장이 고쳤으면 스냅샷의 내 썰매로 맞춘다 */
  sync(s: Snap, seat: number): boolean {
    const p = s.players[seat];
    if (!p) return false;
    const key = `${s.seed}:${s.round}`;
    if (key === this.key && p.fix <= this.fix) return false;
    this.key = key;
    this.fix = p.fix;
    this.at = p.at;
    this.body = pickBody(p);
    return true;
  }

  private env(s: Snap, seat: number, buf: SnapBuffer, now: number): Env {
    const t = buf.hostNow(now) - s.runAt;
    const ava = buf.avalanche(now);
    return { course: courseOf(s), finish: finishOf(s.options), ride: s.players[seat].ride, others: buf.others(seat, now), lead: s.seatCount > 1 ? leadS(s) : 0, ava: (at) => ava + (s.avaV * (at - t)) / 1000, balls: s.balls };
  }

  update(s: Snap, seat: number, buf: SnapBuffer, now: number, inp: MoveInput): BodyEvent[] {
    const out: BodyEvent[] = [];
    const to = buf.hostNow(now) - s.runAt;
    if (to <= this.at || (s.phase !== "run" && s.phase !== "settle" && s.phase !== "countdown")) return out;
    advance(this.body, this.at, to, inp, this.env(s, seat, buf, now), out);
    this.at = to;
    return out;
  }

  press(s: Snap, seat: number, buf: SnapBuffer, now: number): Press {
    if (s.phase !== "run" || this.at <= 0) return null;
    return press(this.body, this.at, buf.others(seat, now));
  }

  shoved(s: Snap, seat: number, dir: number, power: number): boolean {
    return shoved(this.body, this.at, dir, power, s.players[seat].ride);
  }

  /** 방금 나를 친 눈덩이의 주인 */
  ballOwner(s: Snap): number {
    const near = s.balls.filter((b) => ballLive(b, this.at)).sort((a, b) => Math.abs(ballS(a, this.at) - this.body.s) - Math.abs(ballS(b, this.at) - this.body.s))[0];
    return near?.by ?? -1;
  }

  report(s: Snap): Report {
    return { round: s.round, fix: this.fix, at: Math.round(this.at * 10) / 10, b: roundBody(this.body) };
  }
}

const KEYS = Object.keys(newBody()) as (keyof Body)[];
export function pickBody(p: Body): Body {
  const out = newBody() as unknown as Record<string, unknown>;
  for (const k of KEYS) out[k] = p[k];
  return out as unknown as Body;
}
