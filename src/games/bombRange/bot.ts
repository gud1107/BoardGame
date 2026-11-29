import { EXPLOSIVE, FIRE_GAP_MS, STEP_MS, TARGETS, TWIN_WINDOW_MS } from "./data";
import { botReload, fuseAt, pickAt, rnd, shoot, targetPos, wireTarget, type HostRuntime, type Target } from "./sim";

/**
 * 시한폭탄 사격장 AI 요원 (룰북 §9). 레벨 1~10.
 *
 * 표적 움직임이 전부 식이라 봇은 앞날을 정확히 안다 — 그대로 두면 사람보다 잘 쏘므로 레벨로
 * ① 조준 속도 ② 조준 오차(표적마다 새로 뽑는 흔들림) ③ 표적을 바꾼 뒤 반응 시간 ④ 발사 간격
 * ⑤ 급한 폭탄을 고르는 정확도 ⑥ 풍선 친구가 겹칠 때 참는 확률을 나눈다.
 * 조준점은 매 스텝 움직이고(다른 사람 화면에 부드럽게 보이게), 고르기는 생각 간격마다 한다.
 */

function gauss(rng: { rng: number }): number {
  const u = Math.max(1e-6, rnd(rng));
  const v = rnd(rng);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function botParams(level: number) {
  const L = Math.max(0, Math.min(1, (level - 1) / 9));
  return {
    think: 160 - 100 * L,
    aimSpeed: 520 + 680 * L,
    err: 22 - 16 * L,
    react: 560 - 420 * L,
    gap: Math.max(FIRE_GAP_MS, 330 - 210 * L),
    sloppy: 0.4 * (1 - L),
    civCare: 0.15 + 0.83 * L,
  };
}

export function botThink(rt: HostRuntime, seat: number) {
  const s = rt.state;
  const p = s.players[seat];
  const m = rt.bots[seat];
  const P = botParams(p.level);
  const t = s.t;

  // 고르기 (생각 간격마다)
  let tg: Target | null = m.aim >= 0 ? (s.targets.find((q) => q.id === m.aim) ?? null) : null;
  if (t >= m.nextThinkAt || (m.aim >= 0 && !tg)) {
    m.nextThinkAt = t + P.think * (0.7 + 0.6 * rnd(rt.botRng));
    const next = chooseTarget(rt, seat, P.sloppy, P.aimSpeed);
    if ((next?.id ?? -1) !== m.aim) {
      m.aim = next?.id ?? -1;
      m.lockAt = t + P.react * (0.6 + 0.8 * rnd(rt.botRng));
      m.ex = gauss(rt.botRng) * P.err;
      m.ey = gauss(rt.botRng) * P.err;
    }
    tg = next;
    if (m.ammo <= 0 || (!tg && m.ammo < 4)) botReload(m, t);
  }

  // 조준점 움직이기 (매 스텝)
  let gx = 320;
  let gy = 230;
  if (tg) {
    const lead = targetPos(s, tg, t + 90);
    gx = lead.x + m.ex;
    gy = lead.y + m.ey;
  }
  const dx = gx - p.ax;
  const dy = gy - p.ay;
  const d = Math.hypot(dx, dy);
  const stepPx = (P.aimSpeed * STEP_MS) / 1000 * (tg ? 1 : 0.25);
  if (d <= stepPx) {
    p.ax = gx;
    p.ay = gy;
  } else {
    p.ax += (dx / d) * stepPx;
    p.ay += (dy / d) * stepPx;
  }

  // 쏘기
  if (!tg || t < m.lockAt || t < m.nextShotAt || t < m.reloadUntil || m.ammo <= 0) return;
  const now = targetPos(s, tg, t);
  const r = TARGETS[tg.kind].r;
  if (Math.hypot(now.x - p.ax, now.y - p.ay) > r * 1.15 + Math.abs(m.ex) * 0.4) return;
  const under = pickAt(s, p.ax, p.ay, t);
  if (under && under.kind === "civ" && rnd(rt.botRng) < P.civCare) {
    m.nextShotAt = t + 120;
    return;
  }
  m.ammo--;
  m.nextShotAt = t + P.gap * (0.8 + 0.4 * rnd(rt.botRng));
  shoot(rt, seat, p.ax, p.ay, t, -2);
  // 다음 발은 오차를 조금 다시 (계속 같은 자리로 빗나가지 않게)
  m.ex = m.ex * 0.45 + gauss(rt.botRng) * P.err * 0.5;
  m.ey = m.ey * 0.45 + gauss(rt.botRng) * P.err * 0.5;
  if (m.ammo <= 0) botReload(m, t);
}

/** 가장 급한 표적 (시간 + 조준 이동 시간 + 다른 봇과 겹침) */
function chooseTarget(rt: HostRuntime, seat: number, sloppy: number, aimSpeed: number): Target | null {
  const s = rt.state;
  const p = s.players[seat];
  const t = s.t;
  const wire = wireTarget(s);
  const claimed = new Map<number, number>();
  for (const q of s.players) if (q.seat !== seat && q.bot && rt.bots[q.seat].aim >= 0) claimed.set(rt.bots[q.seat].aim, (claimed.get(rt.bots[q.seat].aim) ?? 0) + 1);
  // 사람 조준점 근처 표적도 "누가 맡았다"로 본다
  const humanAim = s.players.filter((q) => q.seat !== seat && !q.bot).map((q) => ({ x: q.ax, y: q.ay }));
  const cands: { tg: Target; cost: number }[] = [];
  for (const tg of s.targets) {
    if (tg.kind === "civ") continue;
    if (tg.kind === "wire" && tg !== wire) continue;
    const pos = targetPos(s, tg, t);
    if (pos.x < 0 || pos.x > 640 || pos.y < 0 || pos.y > 480) continue;
    const travel = (Math.hypot(pos.x - p.ax, pos.y - p.ay) / aimSpeed) * 1000;
    let urgency: number;
    if (EXPLOSIVE[tg.kind]) {
      urgency = fuseAt(s, tg, t);
      if (tg.kind === "armor") urgency -= 900;
      if (tg.kind === "twin") {
        const mate = s.targets.find((q) => q.id === tg.pair);
        if (mate && mate.primedAt > 0 && t - mate.primedAt < TWIN_WINDOW_MS) urgency = -2000;
        else if (tg.primedAt > 0) urgency += 3000;
      }
    } else if (tg.kind === "wire") {
      const b = s.boss!;
      urgency = Math.min(2600, b.fuse / Math.max(1, b.order.length - b.cut) - 1500);
    } else if (tg.kind === "med") urgency = s.lives < s.maxLives ? 1200 : 6000;
    else if (tg.kind === "clock") urgency = s.targets.filter((q) => EXPLOSIVE[q.kind]).length >= 3 ? 1500 : 4500;
    else urgency = 3200;
    let cost = urgency + travel;
    const c = claimed.get(tg.id) ?? 0;
    if (c > 0 && tg.kind !== "armor" && tg.kind !== "wire") cost += 1400 * c;
    if (humanAim.some((h) => Math.hypot(h.x - pos.x, h.y - pos.y) < TARGETS[tg.kind].r * 1.6)) cost += 900;
    cands.push({ tg, cost });
  }
  if (!cands.length) return null;
  cands.sort((a, b) => a.cost - b.cost);
  if (cands.length > 1 && rnd(rt.botRng) < sloppy) return cands[1 + Math.floor(rnd(rt.botRng) * Math.min(3, cands.length - 1))].tg;
  return cands[0].tg;
}
