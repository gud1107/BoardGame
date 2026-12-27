import { describe, expect, it } from "vitest";
import { hand, noise } from "./hands.testutil";
import { FightRoom, type RoomEvent } from "./room";
import { DEFAULT_OPTIONS, type SeriesOptions } from "./series";
import { hashSim } from "./sim";

/**
 * 가짜 통신으로 여러 기기를 함께 돌린다: 지연·흔들림·끊김·새로고침·멈춘 휴대폰.
 * 사람 자리는 봇의 손이 단추만 누르고, 시합 계산과 진행표는 실제 코드 그대로다.
 */

interface Dev {
  id: number;
  seat: number;
  room: FightRoom;
  /** 명단에 있나 · 통신이 되나 · 코드가 돌고 있나 */
  listed: boolean;
  net: boolean;
  run: boolean;
  isHost: boolean;
  push: ReturnType<typeof hand>;
  acc: number;
  upd: number;
  skew: number;
}
interface Mail {
  at: number;
  to: number;
  event: RoomEvent | "presence";
  body: string;
}

class World {
  t = 0;
  devs: Dev[] = [];
  mail: Mail[] = [];
  rnd = noise(4242);
  last = new Map<string, number>();
  log: string[] = [];
  sent: Partial<Record<RoomEvent, number>> = {};

  constructor(
    public lag = 60,
    public jitter = 30,
  ) {}

  join(seat: number, host = false, level = 6): Dev {
    const id = this.devs.length;
    const d = { id, seat, listed: true, net: true, run: true, isHost: host, push: hand(level, id * 31 + 7), acc: 0, upd: 0, skew: 1000 + id * 777 } as Dev;
    this.devs.push(d);
    d.room = this.brain(d, host);
    this.roster();
    return d;
  }

  brain(d: Dev, host: boolean): FightRoom {
    return new FightRoom(
      {
        send: (event, payload) => {
          this.sent[event] = (this.sent[event] ?? 0) + 1;
          if (d.net) this.post(d.id, event, payload);
        },
        changed: () => {},
        now: () => this.t + d.skew,
        rnd: this.rnd,
        probe: async () => d.net,
        hosting: (on) => {
          this.log.push(`${this.t} ${d.seat}번 ${on ? "방장이 됨" : "물러남"}`);
          d.isHost = on;
          this.roster();
        },
        cheer: () => {},
      },
      d.seat,
      host,
    );
  }

  post(from: number, event: Mail["event"], payload: unknown) {
    const body = JSON.stringify(payload);
    for (const d of this.devs) {
      if (d.id === from || !d.net) continue;
      const key = `${from}-${d.id}`;
      const at = Math.max(this.last.get(key) ?? 0, this.t + this.lag + this.rnd() * this.jitter);
      this.last.set(key, at);
      this.mail.push({ at, to: d.id, event, body });
    }
  }

  /** 명단이 바뀌었다 */
  roster() {
    const on = this.devs.filter((d) => d.listed);
    this.post(-1, "presence", { seats: on.map((d) => d.seat), hosts: on.filter((d) => d.isHost).map((d) => d.seat) });
  }

  /** 창을 닫음 */
  quit(d: Dev) {
    d.listed = d.net = d.run = false;
    this.roster();
  }

  /** 휴대폰이 멈춤: 명단에는 남아 있다 */
  freeze(d: Dev) {
    d.net = d.run = false;
  }

  thaw(d: Dev) {
    d.net = d.run = true;
    this.roster();
  }

  /** 새로고침: 머릿속이 비고 같은 자리로 돌아온다 */
  reload(d: Dev) {
    d.listed = d.net = d.run = true;
    d.isHost = false;
    d.room = this.brain(d, false);
    this.roster();
    for (const h of this.devs) if (h.room.host && h.run && h.net) h.room.hello();
  }

  step() {
    this.t += 4;
    const due = this.mail.filter((m) => m.at <= this.t).sort((a, b) => a.at - b.at);
    if (due.length) this.mail = this.mail.filter((m) => m.at > this.t);
    for (const m of due) {
      const d = this.devs[m.to];
      if (!d.run || !d.net) continue;
      const x = JSON.parse(m.body);
      if (m.event === "presence") d.room.presence(x.seats, x.hosts);
      else d.room.on(m.event, x);
    }
    for (const d of this.devs) {
      if (!d.run) continue;
      const r = d.room.runner, s = d.room.series;
      if (r && s && s.phase !== "load" && s.phase !== "pick") {
        d.acc += 4 * r.pace();
        while (d.acc >= 1000 / 60) {
          d.acc -= 1000 / 60;
          r.tick(r.me >= 0 ? d.push(r.sim, r.me as 0 | 1) : 0);
          r.drain();
        }
        d.room.frame();
      } else d.acc = 0;
      if (s?.phase === "load" && r) d.room.ready();
      if (s?.phase === "pick" && !s.seats[d.seat]?.ready) d.room.pick(d.seat % 6, true);
      d.upd += 4;
      if (d.upd >= 200) {
        d.upd = 0;
        d.room.update();
      }
    }
  }

  /** `stop`이 참이 될 때까지. 걸린 시간(ms) */
  async until(stop: () => boolean, limit = 400_000): Promise<number> {
    const from = this.t;
    while (!stop()) {
      this.step();
      if (this.t % 200 === 0) await null;
      if (this.t - from > limit) throw new Error(`시간 초과: ${this.devs.map((d) => `${d.seat}:${d.room.series?.phase} ${d.room.notice()}`).join(" ")}\n${this.log.join("\n")}`);
    }
    return this.t - from;
  }
}

const alive = (w: World) => w.devs.filter((d) => d.run);
const phase = (w: World, p: string) => alive(w).every((d) => d.room.series?.phase === p);
const outcome = (d: Dev) => {
  const s = d.room.series!;
  return JSON.stringify({ log: s.log, ranks: s.ranks, seats: s.seats.map((r) => [r.w, r.l, r.dmg]) });
};
/** 지금 시합에서 모두의 확인된 상태가 같은 프레임에서 같은가 */
function agree(w: World) {
  const seen = new Map<number, number>();
  for (const d of alive(w)) {
    if (!d.room.fresh()) continue;
    const s = d.room.runner!.settled();
    const h = hashSim(s);
    if (seen.has(s.frame)) expect(seen.get(s.frame)).toBe(h);
    seen.set(s.frame, h);
    expect(d.room.runner!.desync).toBe(false);
  }
}

const open = (w: World, seats: { bot: number }[], opt: Partial<SeriesOptions> = {}) => w.devs.find((d) => d.room.host)!.room.start(seats, { ...DEFAULT_OPTIONS, ...opt });
const humans = (n: number) => Array.from({ length: n }, () => ({ bot: 0 }));

describe("한판 붙자! 온라인 방", () => {
  it("1:1: 고르기부터 끝까지 두 기기의 결과가 같다", async () => {
    const w = new World();
    w.join(0, true);
    w.join(1);
    open(w, humans(2));
    await w.until(() => phase(w, "fight"));
    await w.until(() => phase(w, "over"));
    expect(outcome(w.devs[1])).toBe(outcome(w.devs[0]));
    expect(w.devs[0].room.series!.log).toHaveLength(1);
    // 다시 하기: 시합 번호는 이어진다
    const no = w.devs[0].room.series!.match!.no;
    open(w, humans(2), { need: 1 });
    await w.until(() => phase(w, "fight"));
    expect(w.devs[1].room.series!.match!.no).toBe(no + 1);
    await w.until(() => phase(w, "over"));
    expect(outcome(w.devs[1])).toBe(outcome(w.devs[0]));
  }, 120_000);

  it("넷이서 연승전 (봇 하나): 구경하는 기기도 같은 시합을 본다", async () => {
    const w = new World(70, 50);
    w.join(0, true);
    w.join(1);
    w.join(2);
    open(w, [...humans(3), { bot: 6 }], { laps: 1 });
    for (let i = 0; i < 40; i++) {
      await w.until(() => true);
      for (let k = 0; k < 500; k++) w.step();
      agree(w);
    }
    await w.until(() => phase(w, "over"));
    for (const d of w.devs) expect(outcome(d)).toBe(outcome(w.devs[0]));
    expect(w.devs[0].room.series!.log).toHaveLength(3);
    expect(w.sent.need ?? 0).toBe(0);
  }, 120_000);

  it("상대가 나가면 AI가 이어 싸우고, 돌아오면 다시 조종한다", async () => {
    const w = new World();
    const a = w.join(0, true), b = w.join(1);
    open(w, humans(2), { need: 3 });
    await w.until(() => phase(w, "fight"));
    await w.until(() => a.room.runner!.sim.frame > 500);
    w.quit(b);
    const waited = await w.until(() => a.room.series!.seats[1].away);
    expect(waited).toBeGreaterThan(5000);
    expect(waited).toBeLessThan(8500);
    const f = a.room.runner!.sim.frame;
    await w.until(() => a.room.runner!.sim.frame > f + 200, 6000);
    w.reload(b);
    await w.until(() => b.room.series?.seats[1].away === false && b.room.fresh(), 4000);
    expect(b.room.runner!.rules.ai).toEqual([0, 0]);
    await w.until(() => a.room.runner!.confirmed() > f + 500 && b.room.runner!.confirmed() > f + 500, 9000);
    agree(w);
    await w.until(() => phase(w, "over"));
    expect(outcome(b)).toBe(outcome(a));
  }, 120_000);

  it("선수가 새로고침하면 몇 초 안에 이어진다 (AI로 바뀌지 않는다)", async () => {
    const w = new World();
    const a = w.join(0, true), b = w.join(1);
    open(w, humans(2));
    await w.until(() => phase(w, "fight") && a.room.runner!.sim.frame > 700);
    w.quit(b);
    for (let i = 0; i < 700; i++) w.step(); // 2.8초
    w.reload(b);
    const back = await w.until(() => b.room.fresh() && b.room.runner!.confirmed() > 760, 5000);
    expect(back).toBeLessThan(3000);
    expect(a.room.series!.seats[1].away).toBe(false);
    agree(w);
    await w.until(() => phase(w, "over"));
    expect(outcome(b)).toBe(outcome(a));
  }, 120_000);

  it("방장이 싸우다 나가면 상대가 이어받고 AI와 끝까지 싸운다", async () => {
    const w = new World();
    const a = w.join(0, true), b = w.join(1);
    open(w, humans(2));
    await w.until(() => phase(w, "fight") && b.room.runner!.sim.frame > 600);
    w.quit(a);
    const took = await w.until(() => b.room.host);
    expect(took).toBeLessThan(5000);
    expect(b.room.series!.seats[0].away).toBe(true);
    const f = b.room.runner!.sim.frame;
    await w.until(() => b.room.runner!.sim.frame > f + 120, 4000);
    // 옛 방장이 돌아오면 자기 자리를 되찾는다
    w.reload(a);
    await w.until(() => a.room.fresh() && !b.room.series!.seats[0].away, 5000);
    expect(a.room.host).toBe(false);
    await w.until(() => phase(w, "over"));
    expect(outcome(a)).toBe(outcome(b));
  }, 120_000);

  it("구경하던 방장이 나가도 두 선수의 시합은 멈추지 않는다", async () => {
    const w = new World();
    w.join(0, true);
    w.join(1);
    w.join(2);
    open(w, humans(3), { laps: 1 });
    // 방장이 링 밖에 있는 시합을 기다린다
    await w.until(() => phase(w, "fight") && w.devs[0].room.mySide() === -1 && w.devs[1].room.runner!.sim.frame > 400);
    const [p, q] = [w.devs[1], w.devs[2]];
    const from = p.room.runner!.sim.frame;
    w.quit(w.devs[0]);
    for (let i = 0; i < 1000; i++) w.step(); // 4초
    expect(p.room.runner!.confirmed() - from).toBeGreaterThan(220);
    await w.until(() => p.room.host || q.room.host);
    await w.until(() => phase(w, "over"));
    expect(outcome(q)).toBe(outcome(p));
  }, 120_000);

  it("멈춘 휴대폰(명단에는 남음)이 방장이어도 이어지고, 깨어나면 손님으로 물러난다", async () => {
    const w = new World();
    const a = w.join(0, true), b = w.join(1);
    w.join(2);
    open(w, humans(3), { laps: 1 });
    await w.until(() => phase(w, "fight") && w.devs[1].room.runner!.sim.frame > 300);
    w.freeze(a);
    await w.until(() => b.room.host || w.devs[2].room.host, 14_000);
    const h = b.room.host ? b : w.devs[2];
    for (let i = 0; i < 1500; i++) w.step();
    w.thaw(a);
    await w.until(() => !a.room.host, 5000);
    expect(w.devs.filter((d) => d.room.host)).toEqual([h]);
    await w.until(() => phase(w, "over"));
    for (const d of w.devs) expect(outcome(d)).toBe(outcome(h));
  }, 120_000);

  it("늦게 들어온 구경꾼도 싸우는 중인 시합을 이어서 본다", async () => {
    const w = new World(90, 60);
    w.join(0, true);
    const b = w.join(1);
    open(w, humans(2));
    await w.until(() => phase(w, "fight") && b.room.runner!.sim.frame > 900);
    const c = w.join(2);
    w.devs[0].room.hello();
    await w.until(() => c.room.fresh() && c.room.runner!.sim.frame > 950, 4000);
    // 선수들은 아무것도 느끼지 못한다: 판본이 그대로다
    expect(c.room.series!.match!.gen).toBe(0);
    agree(w);
    await w.until(() => phase(w, "over"));
    expect(outcome(c)).toBe(outcome(w.devs[0]));
  }, 120_000);

  it("시작한 뒤에 온 사람이 싸우던 봇의 자리를 물려받는다", async () => {
    const w = new World();
    const a = w.join(0, true);
    open(w, [{ bot: 0 }, { bot: 4 }]);
    await w.until(() => phase(w, "fight") && a.room.runner!.sim.frame > 400);
    const b = w.join(1);
    a.room.hello();
    await w.until(() => a.room.series!.match!.rules.ai[1] === 0 && b.room.fresh() && a.room.fresh(), 6000);
    expect(a.room.series!.seats[1]).toMatchObject({ bot: 0, away: false });
    // 하던 시합이 이어진다 (처음부터 다시 하지 않는다)
    expect(a.room.runner!.sim.frame).toBeGreaterThan(400);
    agree(w);
    await w.until(() => phase(w, "over"));
    expect(outcome(b)).toBe(outcome(a));
  }, 120_000);

  it("링 밖에서 기다리던 봇의 자리를 물려받으면 다음 차례에 사람이 싸운다", async () => {
    const w = new World();
    const a = w.join(0, true);
    w.join(1);
    open(w, [...humans(2), { bot: 3 }], { laps: 1 });
    await w.until(() => phase(w, "fight"));
    const c = w.join(2);
    a.room.hello();
    await w.until(() => a.room.series!.seats[2].bot === 0 && !a.room.series!.seats[2].away, 8000);
    await w.until(() => phase(w, "over"));
    for (const d of w.devs) expect(outcome(d)).toBe(outcome(a));
    expect(c.room.series!.seats[2].in).toBeGreaterThan(0);
  }, 120_000);

  it("통신이 3초 끊겼다 돌아와도 그대로 이어진다", async () => {
    const w = new World();
    const a = w.join(0, true), b = w.join(1);
    open(w, humans(2));
    await w.until(() => phase(w, "fight") && b.room.runner!.sim.frame > 500);
    b.net = false;
    for (let i = 0; i < 750; i++) w.step();
    b.net = true;
    const f = a.room.runner!.sim.frame;
    await w.until(() => a.room.runner!.confirmed() > f + 240 && b.room.runner!.confirmed() > f + 240, 6000);
    expect(a.room.series!.seats[1].away).toBe(false);
    agree(w);
    await w.until(() => phase(w, "over"));
    expect(outcome(b)).toBe(outcome(a));
  }, 120_000);

  it("방장 화면이 꺼져 끝을 못 봐도 선수의 보고로 넘어간다", async () => {
    const w = new World();
    const a = w.join(0, true);
    w.join(1);
    w.join(2);
    open(w, humans(3), { laps: 1 });
    await w.until(() => phase(w, "fight") && a.room.mySide() === -1 && a.room.fresh());
    const no = a.room.series!.match!.no;
    // 방장 기기에서 시합 화면만 멈춘다 (진행표는 돈다)
    const r = a.room.runner!;
    r.tick = () => false;
    await w.until(() => a.room.series!.log.length >= no);
    await w.until(() => phase(w, "over"));
    for (const d of w.devs) expect(outcome(d)).toBe(outcome(a));
  }, 120_000);

  it("고르기 시간에 방장이 나가도 시작된다", async () => {
    const w = new World();
    const a = w.join(0, true), b = w.join(1);
    w.join(2);
    open(w, humans(3), { laps: 1 });
    await w.until(() => phase(w, "pick"));
    for (let i = 0; i < 40; i++) w.step();
    w.quit(a);
    await w.until(() => phase(w, "fight"), 20_000);
    expect(b.room.host).toBe(true);
    await w.until(() => phase(w, "over"));
    expect(outcome(w.devs[2])).toBe(outcome(b));
  }, 120_000);

  it("승부 예측은 시작 직후에만 인정한다", async () => {
    const w = new World();
    w.join(0, true);
    w.join(1);
    w.join(2);
    open(w, humans(3), { laps: 1 });
    await w.until(() => phase(w, "fight"));
    const s = w.devs[0].room.series!;
    const fan = w.devs.find((d) => !s.match!.seats.includes(d.seat))!;
    fan.room.cheer(1);
    await w.until(() => w.devs.every((d) => d.room.series!.match!.bets[fan.seat] === 1), 2000);
    // 마음을 바꿔도 처음 응원이 예측이다
    fan.room.cheer(0);
    for (let i = 0; i < 200; i++) w.step();
    expect(w.devs[0].room.series!.match!.bets[fan.seat]).toBe(1);
    await w.until(() => phase(w, "over"));
    const log = w.devs[0].room.series!.log[0];
    expect(w.devs[0].room.series!.seats[fan.seat].guess).toBe(log.w === s.match!.seats[1] ? 1 : 0);
  }, 120_000);

  it("계산이 어긋나면 알아채고 다시 맞춘다", async () => {
    const w = new World();
    const a = w.join(0, true), b = w.join(1);
    open(w, humans(2));
    await w.until(() => phase(w, "fight") && b.room.runner!.sim.frame > 500);
    b.room.runner!.sim.f[0].hp -= 37;
    b.room.runner!.sim.f[1].x += 90;
    await w.until(() => a.room.series!.match!.gen > 0, 6000);
    await w.until(() => a.room.fresh() && b.room.fresh() && b.room.runner!.confirmed() > 760, 6000);
    agree(w);
    await w.until(() => phase(w, "over"));
    expect(outcome(b)).toBe(outcome(a));
  }, 120_000);

  it("둘 다 떠나고 상태를 가진 사람이 없으면 AI끼리 처음부터 다시 연다", async () => {
    const w = new World();
    w.join(0, true);
    w.join(1);
    const c = w.join(2);
    open(w, humans(3), { laps: 1 });
    await w.until(() => phase(w, "fight") && c.room.series!.match!.seats.includes(0) && c.room.runner!.sim.frame > 200);
    const m = c.room.series!.match!;
    const out = w.devs.find((d) => !m.seats.includes(d.seat))!;
    // 구경꾼이 새로고침해서 진행표만 받은 순간 둘 다 나간다
    w.reload(out);
    await w.until(() => !!out.room.series, 1000);
    for (const d of w.devs) if (d !== out) w.quit(d);
    await w.until(() => out.room.host, 12_000);
    expect(out.room.fresh()).toBe(false);
    await w.until(() => out.room.series!.phase === "over", 400_000);
    expect(out.room.series!.seats[out.seat].in).toBeGreaterThan(0);
  }, 120_000);

  /** `HANPAN_FUZZ=300 npx vitest run src/games/hanpanFight/room.sim.test.ts -t 무작위` */
  it("무작위로 나가고 새로고침하고 멈춰도 판은 끝나고 결과가 같다", async () => {
    const runs = Number(process.env.HANPAN_FUZZ ?? 12), first = Number(process.env.HANPAN_FUZZ_FROM ?? 1);
    for (let seed = first; seed < first + runs; seed++) {
      const rnd = noise(seed * 7919 + 3);
      const w = new World(30 + rnd() * 120, 10 + rnd() * 90);
      const n = 2 + Math.floor(rnd() * 4);
      for (let i = 0; i < n; i++) w.join(i, i === 0, 3 + Math.floor(rnd() * 6));
      const bot = rnd() < 0.5;
      open(w, [...humans(n), ...(bot ? [{ bot: 5 }] : [])], { need: 2, laps: 1 });
      const say = (x: string) => w.log.push(`${w.t} ${x}`);
      const later: { at: number; go: () => void }[] = [];
      if (bot && rnd() < 0.6)
        later.push({
          at: 3000 + rnd() * 60_000,
          go: () => {
            say(`${n}번 봇 자리에 사람이 들어옴`);
            w.join(n, false, 5);
            for (const h of w.devs) if (h.room.host && h.run && h.net) h.room.hello();
          },
        });
      let next = 4000;
      try {
        await w.until(() => {
          for (const e of later.splice(0)) if (e.at <= w.t) e.go();
          else later.push(e);
          if (w.t >= next && w.t < 150_000) {
            next = w.t + 1500 + rnd() * 9000;
            const up = w.devs.filter((d) => d.run && d.net);
            const d = up[Math.floor(rnd() * up.length)];
            // 진행표를 가진 사람이 한 명은 남아야 한다 (모두 떠난 방은 끝난 방이다)
            if (up.filter((x) => x !== d && x.room.series).length >= 1) {
              const back = 300 + rnd() * rnd() * 22_000;
              const kind = rnd();
              if (kind < 0.35) {
                say(`${d.seat}번 새로고침 ${Math.round(back)}ms`);
                w.quit(d);
                later.push({ at: w.t + back, go: () => w.reload(d) });
              } else if (kind < 0.65) {
                say(`${d.seat}번 휴대폰 멈춤 ${Math.round(back)}ms`);
                w.freeze(d);
                later.push({ at: w.t + back, go: () => w.thaw(d) });
              } else {
                say(`${d.seat}번 통신 끊김 ${Math.round(back)}ms`);
                d.net = false;
                later.push({ at: w.t + back, go: () => ((d.net = true), w.roster()) });
              }
            }
          }
          return !later.length && w.t > 6000 && w.devs.every((d) => d.run && d.net && d.room.series?.phase === "over");
        }, 1_500_000);
        const hosts = w.devs.filter((d) => d.room.host);
        for (let i = 0; i < 1500; i++) w.step();
        expect(w.devs.filter((d) => d.room.host).length, `방장 ${hosts.map((d) => d.seat)}`).toBe(1);
        for (const d of w.devs) expect(outcome(d)).toBe(outcome(w.devs[0]));
      } catch (e) {
        throw new Error(`seed ${seed} (${n}명): ${(e as Error).message}\n${w.log.slice(-30).join("\n")}`);
      }
    }
  }, 600_000);
});
