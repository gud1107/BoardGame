import { describe, expect, it } from "vitest";
import { botInput } from "./bot";
import { MAX_AHEAD, Netplay, readPacket, resume, type InputPacket } from "./rollback";
import { hashSim, newSim, packSim, unpackSim, winnerOf, type Ev, type Rules, type Sim } from "./sim";
import { advance } from "./play";

const rules = (seed: number, ai: [number, number] = [0, 0], a = 0, b = 2): Rules => ({ chars: [a, b], need: 2, sec: 60, hp: [1000, 1000], gauge: [0, 0], ai, seed });

/** 정해진 규칙으로 흔들리는 가짜 난수 */
function noise(seed: number) {
  let x = seed | 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

/** 사람 대신 단추를 누르는 손: 자기 화면을 보고 봇처럼 누르되, 봇의 생각은 이 손 안에만 둔다 */
function hand(side: 0 | 1, level: number, seed: number) {
  const mind = newSim(rules(seed));
  const keys = ["aP", "aT", "aR", "aI", "aS"] as const;
  return (s: Sim): number => {
    const view: Sim = { ...s, rng: mind.rng, f: [{ ...s.f[0] }, { ...s.f[1] }] };
    for (const k of keys) view.f[side][k] = mind.f[side][k];
    const out = botInput(view, side, level);
    mind.rng = view.rng;
    for (const k of keys) mind.f[side][k] = view.f[side][k];
    return out;
  };
}

interface Mail { at: number; to: number; side: 0 | 1; p: InputPacket }

/** 두 선수 + 관전자를 지연이 있는 통신으로 끝까지 */
function duel(seed: number, oneWayMs: number, jitterMs: number, o: { lateStart?: number; cut?: [number, number] } = {}) {
  const r = rules(seed, [0, 0], seed % 6, (seed * 5 + 2) % 6);
  const net = [new Netplay(r, 0), new Netplay(r, 1), new Netplay(r, -1)];
  const hands = [hand(0, 8, seed * 3 + 1), hand(1, 7, seed * 7 + 5)];
  const rnd = noise(seed * 977 + 13);
  const mail: Mail[] = [];
  const clock = [0, 0, 0];
  const startAt = [0, o.lateStart ?? 0, 120];
  const last: number[] = [-1, -1];
  const sent = [0, 0];
  const events: Ev[][] = [[], [], []];
  let t = 0;
  const lag = () => oneWayMs + rnd() * jitterMs;
  // TCP처럼 순서는 지켜진다: 앞 편지보다 먼저 도착하지 않는다
  const arrive = [0, 0, 0, 0, 0, 0];
  while (t < 60_000 * 8) {
    t += 4;
    for (let i = mail.length - 1; i >= 0; i--) {
      if (mail[i].at > t) continue;
      const m = mail.splice(i, 1)[0];
      net[m.to].receive(m.side, m.p);
    }
    for (let k = 0; k < 3; k++) {
      if (t < startAt[k]) continue;
      clock[k] += 4 * net[k].pace();
      while (clock[k] >= 1000 / 60) {
        clock[k] -= 1000 / 60;
        const mask = k < 2 ? hands[k](net[k].sim) : 0;
        net[k].tick(mask);
        events[k].push(...net[k].drain());
        if (k < 2) {
          const side = k as 0 | 1;
          // 단추가 바뀌면 바로(33ms 간격), 아니면 67ms마다
          const gap = t - sent[k];
          if ((mask !== last[k] && gap >= 32) || gap >= 66) {
            last[k] = mask;
            sent[k] = t;
            const p = readPacket(JSON.parse(JSON.stringify(net[k].packet())))!;
            for (const to of [1 - k, 2]) {
              const cut = o.cut && t >= o.cut[0] && t < o.cut[1];
              if (cut) continue;
              const slot = k * 3 + to;
              arrive[slot] = Math.max(arrive[slot], t + lag());
              mail.push({ at: arrive[slot], to, side, p });
            }
          }
        }
      }
    }
    // 편지는 온 순서대로 처리한다
    mail.sort((a, b) => b.at - a.at);
    if (net.every((n) => winnerOf(n.settled()) >= 0)) break;
  }
  return { net, events, t };
}

describe("한판 붙자! 롤백", () => {
  it("지연이 있어도 두 선수와 관전자가 똑같은 시합을 본다", () => {
    for (let seed = 1; seed <= 8; seed++) {
      const { net, events } = duel(seed, 60, 40);
      const w = net.map((n) => winnerOf(n.settled()));
      expect(w[0]).toBeGreaterThanOrEqual(0);
      expect(w[1]).toBe(w[0]);
      expect(w[2]).toBe(w[0]);
      expect(net.some((n) => n.desync)).toBe(false);
      expect(net[0].rollbacks).toBeGreaterThan(20);
      expect(net[0].deepest).toBeLessThanOrEqual(MAX_AHEAD);
      expect(net[2].rollbacks).toBe(0);
      // 라운드가 끝난 횟수처럼 확인된 뒤에만 알리는 사건은 셋이 정확히 같다
      const late = (e: Ev[]) => e.filter((x) => x.k === "roundEnd" || x.k === "ko" || x.k === "over").map((x) => `${x.k}${x.f}${x.s}`).join();
      expect(late(events[1])).toBe(late(events[0]));
      expect(late(events[2])).toBe(late(events[0]));
      // 때리는 소리는 거의 겹치지 않는다 (예측이 틀려도 같은 사건은 한 번만)
      const hits = events.map((e) => e.filter((x) => x.k === "hit").length);
      expect(Math.abs(hits[0] - hits[2])).toBeLessThanOrEqual(Math.ceil(hits[2] * 0.2));
    }
  }, 120_000);

  it("멈칫하는 시간이 짧다: 한 방향 60ms에서는 거의 없고 150ms에서도 시합이 끝난다", () => {
    const near = duel(11, 60, 30);
    expect(near.net[0].stalls / near.net[0].sim.frame).toBeLessThan(0.01);
    const far = duel(12, 150, 60);
    expect(winnerOf(far.net[0].settled())).toBeGreaterThanOrEqual(0);
    expect(far.net[0].stalls / far.net[0].sim.frame).toBeLessThan(0.12);
  }, 120_000);

  it("한쪽이 0.7초 늦게 시작하거나 2초 끊겨도 다시 맞는다", () => {
    const a = duel(21, 70, 30, { lateStart: 700 });
    expect(winnerOf(a.net[1].settled())).toBe(winnerOf(a.net[0].settled()));
    // 두 기기의 시계가 가까워진다
    expect(Math.abs(a.net[0].sim.frame - a.net[1].sim.frame)).toBeLessThan(20);
    const b = duel(22, 60, 30, { cut: [6000, 8000] });
    expect(winnerOf(b.net[1].settled())).toBe(winnerOf(b.net[0].settled()));
    expect(b.net.some((n) => n.desync)).toBe(false);
  }, 120_000);

  it("상태를 보내고 받아 이어 갈 수 있다 (끊긴 사람을 AI가 대신 · 늦게 온 관전자)", () => {
    const { net } = duel(31, 60, 30);
    void net;
    const r = rules(5);
    const s = newSim(r);
    const h0 = hand(0, 7, 1), h1 = hand(1, 7, 2);
    for (let i = 0; i < 900; i++) advance(s, r, h0(s), h1(s));
    const packed = JSON.parse(JSON.stringify(packSim(s)));
    expect(hashSim(unpackSim(packed)!)).toBe(hashSim(s));
    const taken = resume({ ...r, ai: [0, 6] }, 0, packed)!;
    for (let i = 0; i < 60 * 240 && winnerOf(taken.sim) < 0; i++) taken.tick(h0(taken.sim));
    expect(winnerOf(taken.sim)).toBeGreaterThanOrEqual(0);
    expect(unpackSim([1, 2, 3])).toBeNull();
    expect(unpackSim(packed.map((v: number, i: number) => (i === 4 ? 0.5 : v)))).toBeNull();
  }, 120_000);

  it("받은 묶음이 이상하면 버린다", () => {
    expect(readPacket(null)).toBeNull();
    expect(readPacket({ f: 1, v: [1], a: 0, n: 0, d: 0 })).toBeNull();
    expect(readPacket({ f: 1, v: [99999, 1], a: 0, n: 0, d: 0 })).toBeNull();
    expect(readPacket({ f: 1, v: [16, 3], a: 0, n: 5, d: 0.5 })).toMatchObject({ f: 1, n: 5 });
  });
});
