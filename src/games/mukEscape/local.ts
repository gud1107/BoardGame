import { advance, between, newBody, type Body, type BodyEvent, type MoveInput } from "./body";
import type { Cut } from "./data";
import type { Snap } from "./net";
import { roundScript, type Report } from "./sim";

/**
 * 내 기기가 굴리는 내 묵. 누르자마자 움직이고, 칼 판정도 여기서 바로 난다.
 * 결과는 `report()`로 방장에게 알린다. 방장이 대신 판정했으면(`fix`가 올랐으면) 그 결과를 따라간다.
 */
export class LocalMuk {
  body: Body = newBody();
  at = 0;
  fix = 0;
  private key = "";
  private by = -1;
  private seenHand = new Set<number>();

  /** 새 판이거나 방장이 고쳤으면 스냅샷의 내 묵으로 맞춘다 */
  sync(s: Snap, seat: number): boolean {
    const p = s.players[seat];
    if (!p) return false;
    const key = `${s.seed}:${s.round}`;
    if (key === this.key && p.fix <= this.fix) return false;
    // 같은 판에서 고쳐진 것만 방장이 본 시각부터, 새 판은 처음부터
    this.key = key;
    this.fix = p.fix;
    this.at = p.at;
    this.by = -1;
    this.seenHand = new Set(s.hand.filter((c) => c.t <= p.at).map((c) => c.id));
    this.body = { x: p.x, v: p.v, poly: [...p.poly], pct: p.pct, alive: p.alive, deadAt: p.deadAt, hits: p.hits, close: p.close, acorns: p.acorns };
    return true;
  }

  update(s: Snap, runT: number, inp: MoveInput): BodyEvent[] {
    const out: BodyEvent[] = [];
    const to = Math.min(runT, s.runMs);
    if (to <= this.at || (s.phase !== "run" && s.phase !== "settle" && s.phase !== "countdown")) return out;
    const sc = roundScript(s);
    // 늦게 도착한 사람 칼은 도착한 순간 판정한다 (0.6초까지)
    const hand = s.hand.filter((c) => !this.seenHand.has(c.id) && c.t <= to && c.t > this.at - 600);
    for (const c of hand) this.seenHand.add(c.id);
    const cuts: Cut[] = [...(sc ? between(sc.cuts, this.at, to) : []), ...hand.map((c) => (c.t <= this.at ? { ...c, t: this.at + 0.5 } : c))].sort((a, b) => a.t - b.t);
    advance(this.body, this.at, to, inp, cuts, sc?.acorns ?? [], out);
    this.at = to;
    for (const e of out) if (e.k === "hit") this.by = e.cut.by ?? -1;
    return out;
  }

  report(s: Snap): Report {
    const b = this.body;
    const r = (v: number) => Math.round(v * 1000) / 1000;
    return { round: s.round, fix: this.fix, at: Math.round(this.at), x: r(b.x), v: r(b.v), poly: b.poly.map(r), alive: b.alive, deadAt: Math.round(b.deadAt), hits: b.hits, close: b.close, acorns: b.acorns, by: this.by };
  }
}
