import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { botThink } from "./bot";
import { SnapBuffer, isSnap, makeSnap, type Snap } from "./net";
import { applyInput, createHost, createMatch, hostStep, type HostRuntime, type PlayerInput } from "./sim";

/**
 * 가상 인터넷 시험 (룰북 §9): 방장과 손님 사이에 지연을 넣고, 손님은 **자기 화면에 보이는 것만** 보고 피한다.
 * 화면과 판정이 어긋나면 같은 실력이 지연만큼 일찍 죽는다.
 * `BALL_STORM_NET=파일 npx vitest run src/games/ballStorm/netplay.sim.test.ts`로 표를 찍는다.
 */

interface Result {
  sec: number;
  /** 누른 뒤 내 화면에서 몸이 움직이기까지 (ms) */
  reactMs: number[];
  /** 맞을 때 화면에서도 공이 몸에 닿아 있었나 — 가장 가까웠던 틈 (m, 0이면 닿음) */
  gap: number;
}

function playRemote(seed: number, rttMs: number, predict: boolean, jitter = 0.25): Result {
  const L = rttMs / 2;
  const host = createHost(createMatch(seed, [{ bot: false, level: 9 }], { arena: "court" }));
  const buf = new SnapBuffer();
  const up: { at: number; f: () => void }[] = [];
  const down: { at: number; f: () => void }[] = [];
  let rngv = seed * 7919 + 1;
  const rnd = () => ((rngv = (rngv * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const send = (q: typeof up, now: number, f: () => void) => {
    // 웹소켓처럼 순서는 지킨다
    const at = Math.max(q.length ? q[q.length - 1].at : 0, now + L * (1 + rnd() * jitter * 2));
    q.push({ at, f });
  };
  const ack: { v: [number, number] | null } = { v: null };
  let lastTick = 0;
  let lastSnap = -100;
  let seq = 0;
  let n = 0;
  let lastKey = "";
  let lastSent = -1000;
  const counters = { jump: 5, roll: 5, tool: 5 };
  // 손님의 손: 화면으로 만든 판을 보고 봇 두뇌가 생각한다. 손놀림은 방장 쪽 봇과 같은 실력
  let brain: HostRuntime | null = null;
  const react: number[] = [];
  const recent: { at: number; gap: number }[] = [];
  let pending: { at: number; dir: { x: number; z: number }; v: number } | null = null;
  for (let now = 0; now < 240_000; now += 4) {
    while (up.length && up[0].at <= now) up.shift()!.f();
    while (down.length && down[0].at <= now) down.shift()!.f();
    if (now - lastTick >= 33) {
      hostStep(host, now - lastTick);
      lastTick = now;
      if (now - lastSnap >= 100) {
        lastSnap = now;
        const s = JSON.parse(JSON.stringify({ ...makeSnap(host.state, ++seq), ack: [ack.v ? [ack.v[0], Math.round(now - ack.v[1])] : 0] })) as Snap;
        expect(isSnap(s)).toBe(true);
        send(down, now, () => {});
        const item = down[down.length - 1];
        item.f = () => buf.push(s, item.at);
      }
    }
    if (host.state.phase === "roundEnd" || host.state.phase === "gameOver") break;
    if (now % 16 !== 0) continue;
    const snap = buf.latest();
    let inp: PlayerInput = { mx: 0, mz: 0, ...counters, buy: 5, item: null };
    if (snap && snap.phase === "fight") {
      const me = buf.pose(0, 0, now)!;
      const balls = buf.balls(now);
      const own = (predict && buf.myself(now)) || snap.players[0];
      const t = predict ? buf.viewNow(now) : buf.hostNow(now);
      const seen = { ...snap, t, balls: balls.map((b) => ({ ...b })), players: [{ ...own, x: me.x, y: me.y, z: me.z, bot: true, lv: 9, stats: { ...own.stats }, owned: { ...own.owned } }], events: [] };
      if (!brain) brain = createHost(seen, null);
      brain.state = seen;
      brain.req[0] = { jump: -1, roll: -1, tool: -1 };
      const old = { ...brain.move[0] };
      botThink(brain, 0);
      for (const k of ["jump", "roll", "tool"] as const) if (brain.req[0][k] >= 0) counters[k]++;
      const m = brain.move[0];
      inp = { mx: Math.round(m.mx * 100) / 100, mz: Math.round(m.mz * 100) / 100, ...counters, buy: 5, item: null };
      // 멈춰 있다 움직이기 시작한 때부터 화면의 몸이 따라오기까지
      if (!pending && Math.hypot(old.mx, old.mz) < 0.1 && Math.hypot(m.mx, m.mz) > 0.9 && own.air === "none") pending = { at: now, dir: { x: me.x, z: me.z }, v: 0 };
      if (pending && Math.hypot(me.x - pending.dir.x, me.z - pending.dir.z) > 0.12) {
        react.push(now - pending.at);
        pending = null;
      }
      if (pending && now - pending.at > 700) pending = null;
      const ghost = t < own.ghostUntil || t < own.shieldUntil;
      const near = ghost || own.y > 0.3 ? 9 : Math.min(9, ...balls.map((b) => Math.hypot(b.x - me.x, b.z - me.z) - b.r - 0.32 * 0.72));
      recent.push({ at: now, gap: Math.max(0, near) });
      if (recent.length > 40) recent.shift();
    }
    const key = JSON.stringify(inp);
    if (key !== lastKey || now - lastSent >= 250) {
      lastKey = key;
      lastSent = now;
      const id = ++n;
      if (predict) buf.sent(0, id, inp, now);
      const item: { at: number; f: () => void } = { at: 0, f: () => {} };
      send(up, now, () => {});
      item.at = up[up.length - 1].at;
      item.f = () => {
        applyInput(host, 0, inp);
        ack.v = [id, item.at];
      };
      up[up.length - 1] = item;
    }
  }
  return { sec: host.state.players[0].stats.bestSurviveMs / 1000 || (host.state.t - host.state.fightStart) / 1000, reactMs: react, gap: Math.min(...recent.map((r) => r.gap)) };
}

const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? NaN;
const OUT = process.env.BALL_STORM_NET;

function row(rtt: number, predict: boolean, games: number) {
  const r = Array.from({ length: games }, (_, i) => playRemote(100 + i, rtt, predict));
  return { sec: median(r.map((x) => x.sec)), react: median(r.flatMap((x) => x.reactMs)), unseen: r.filter((x) => x.gap > 0.15).length / games };
}

describe("손님 예측 (가상 인터넷)", () => {
  it("왕복 150ms: 누르자마자 움직이고, 화면에선 안 닿았는데 맞는 일이 크게 준다", () => {
    const old = row(150, false, 12);
    const now = row(150, true, 12);
    // 0.12m 가는 데 가속으로 80ms쯤 걸린다 — 그 이상 기다리지 않는다
    expect(now.react).toBeLessThanOrEqual(100);
    expect(now.unseen).toBeLessThanOrEqual(0.35);
    expect(now.unseen).toBeLessThan(old.unseen - 0.3);
    expect(now.sec).toBeGreaterThan(old.sec);
  }, 60_000);

  it.runIf(OUT)("표", () => {
    const lines: string[] = [];
    for (const rtt of [20, 80, 150, 250])
      for (const p of [false, true]) {
        const r = row(rtt, p, 40);
        lines.push(`RTT ${rtt}ms ${p ? "예측 " : "이전 "} 생존 중앙값 ${r.sec.toFixed(1)}초  누름→움직임 ${r.react}ms  화면에선 안 닿았는데 맞음 ${(r.unseen * 100).toFixed(0)}%`);
      }
    writeFileSync(OUT!, lines.join("\n") + "\n");
  }, 600_000);
});
