import { COMPOSITION, ROLES, teamOf, type RoleId } from "./roles";
import { playerSeats, type GameState, type Seat, type Statement } from "./engine";

/**
 * Bot deduction (rulebook §9): enumerate every "who is evil" world — the
 * demon plus the minion set — and weight each by how well it explains the
 * public evidence: testimony (a good claimant is right unless poisoned/
 * sleepwalking, an evil one is usually lying), night deaths (the demon rarely
 * kills its own), executions/arrows that didn't end the game, the hunter's
 * and drummer's public results, and duplicate role claims. 12 players with 2
 * minions = 12 × C(11,2) = 660 worlds, cheap enough per bot action.
 *
 * Only reads what the given view shows, so it never peeks at hidden roles.
 */

export interface Belief {
  /** P(seat is the current demon) */
  demon: number[];
  /** P(seat is evil) */
  evil: number[];
  /** total weight (0 = evidence contradicts every world) */
  weight: number;
}

export interface DeduceOptions {
  /** chance a good claimant's statement is wrong anyway (poison, sleepwalker, misread) */
  eps: number;
  /** treat `me` as known good and trust my own notes */
  selfGood: boolean;
  /** extra known-evil seats (an evil bot reasoning "as the town" passes none) */
  knownEvil?: Seat[];
}

const P_EVIL_TRUE = 0.35;

export function holds(st: Statement, evil: Set<Seat>, demon: Seat): boolean {
  switch (st.kind) {
    case "count":
      return st.seats.filter((i) => evil.has(i)).length === st.value;
    case "demon":
      return st.seats.includes(demon) === (st.value === 1);
    case "minion":
      return st.seats.some((i) => evil.has(i) && i !== demon);
    case "good":
      return !evil.has(st.seats[0]);
    case "evil":
      return evil.has(st.seats[0]) === (st.value === 1);
    case "same":
      return (evil.has(st.seats[0]) === evil.has(st.seats[1])) === (st.value === 1);
    case "role": {
      const r = st.role as RoleId;
      if (!r || !(r in ROLES)) return true;
      if (ROLES[r].kind === "demon") return st.seats[0] === demon;
      if (ROLES[r].kind === "minion") return evil.has(st.seats[0]) && st.seats[0] !== demon;
      return !evil.has(st.seats[0]);
    }
    default:
      return true;
  }
}

export const stmtKey = (seat: Seat, st: Statement) => `${seat}|${st.kind}|${st.night}|${st.seats.join(",")}|${st.value}|${st.role ?? ""}|${st.about ?? ""}`;

function combos(pool: Seat[], k: number): Seat[][] {
  if (k === 0) return [[]];
  const out: Seat[][] = [];
  const rec = (start: number, acc: Seat[]) => {
    if (acc.length === k) {
      out.push([...acc]);
      return;
    }
    for (let i = start; i < pool.length; i++) {
      acc.push(pool[i]);
      rec(i + 1, acc);
      acc.pop();
    }
  };
  rec(0, []);
  return out;
}

/** Latest claimed role per seat. */
export function claimedRoles(v: GameState): Map<Seat, RoleId> {
  const out = new Map<Seat, RoleId>();
  for (const c of v.claims) if (c.role) out.set(c.seat, c.role);
  return out;
}

export function deduce(v: GameState, me: Seat, opt: DeduceOptions): Belief {
  const demon = Array(v.seatCount).fill(0);
  const evilP = Array(v.seatCount).fill(0);
  let total = 0;
  forEachWorld(v, me, opt, (evil, d, ms, w) => {
    total += w;
    // current demon: the original if alive, else the living minions share it (the fox took over)
    if (v.players[d].alive) demon[d] += w;
    else {
      const heirs = ms.filter((i) => v.players[i].alive);
      for (const h of heirs) demon[h] += w / heirs.length;
    }
    for (const i of evil) evilP[i] += w;
  });
  if (total > 0) {
    for (let i = 0; i < v.seatCount; i++) {
      demon[i] /= total;
      evilP[i] /= total;
    }
  }
  if (opt.selfGood && me >= 0) {
    demon[me] = 0;
    evilP[me] = 0;
  }
  return { demon, evil: evilP, weight: total };
}

/**
 * The world the town finds most believable among those with none of `exclude`
 * evil — evil bots claim what their bluff role would have seen in it, so the
 * lie fits the testimony already on the table. Ties break by `salt`.
 */
export function bestWorld(v: GameState, exclude: Set<Seat>, eps: number, salt: number): { evil: Set<Seat>; demon: Seat } | null {
  let best: { evil: Set<Seat>; demon: Seat } | null = null;
  let bestW = -1;
  forEachWorld(v, -1, { eps, selfGood: false }, (evil, d, _ms, w) => {
    for (const x of exclude) if (evil.has(x)) return;
    if (!v.players[d].alive) return;
    let tie = salt;
    for (const x of evil) tie = (Math.imul(tie ^ (x + 1), 0x9e3779b1) >>> 0) % 1_000_003;
    const score = w * (1 + tie / 1e9);
    if (score > bestW) {
      bestW = score;
      best = { evil: new Set(evil), demon: d };
    }
  });
  return best;
}

type WorldFn = (evil: Set<Seat>, demon: Seat, minions: Seat[], weight: number) => void;

function forEachWorld(v: GameState, me: Seat, opt: DeduceOptions, visit: WorldFn) {
  const seats = playerSeats(v);
  const n = seats.length;
  const comp = COMPOSITION[n];
  const minionCount = comp?.minion ?? 1;
  const known = new Set(opt.knownEvil ?? []);

  // evidence, flattened once
  const stmts: { seat: Seat; st: Statement }[] = [];
  const seen = new Set<string>();
  for (const c of v.claims) {
    if (opt.selfGood && c.seat === me) continue; // my own truth comes from my notes
    for (const st of c.stmts) {
      const key = stmtKey(c.seat, st);
      if (seen.has(key)) continue;
      seen.add(key);
      stmts.push({ seat: c.seat, st });
    }
  }
  const mine = opt.selfGood ? v.notes.filter((x) => x.seat === me).map((x) => x.stmt) : [];
  const roleClaims = claimedRoles(v);
  const dupPairs: [Seat, Seat][] = [];
  const byRole = new Map<RoleId, Seat[]>();
  for (const [seat, role] of roleClaims) byRole.set(role, [...(byRole.get(role) ?? []), seat]);
  for (const list of byRole.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) dupPairs.push([list[i], list[j]]);
  // a claim of an evil role or a role the script can't have is only made by evil
  const nightDead = v.deaths.filter((d) => d.cause === "night").map((d) => d.seat);
  const continuedAfter = v.deaths.filter((d) => d.cause === "execute" || d.cause === "hunter").map((d) => d.seat);
  const revealed = v.deaths.filter((d) => d.team);

  for (const d of seats) {
    if (opt.selfGood && d === me) continue;
    const pool = seats.filter((i) => i !== d && !(opt.selfGood && i === me));
    for (const ms of combos(pool, Math.min(minionCount, pool.length))) {
      const evil = new Set<Seat>([d, ...ms]);
      let ok = true;
      for (const k of known) if (!evil.has(k)) ok = false;
      if (!ok) continue;
      let w = 1;
      for (const r of revealed) if ((r.team === "evil") !== evil.has(r.seat)) w = 0;
      if (w === 0) continue;
      for (const { seat, st } of stmts) {
        const h = holds(st, evil, d);
        w *= evil.has(seat) ? (h ? P_EVIL_TRUE : 1 - P_EVIL_TRUE) : h ? 1 - opt.eps : opt.eps;
      }
      for (const st of mine) w *= holds(st, evil, d) ? 0.9 : 0.1;
      for (const [a, b] of dupPairs) if (!evil.has(a) && !evil.has(b)) w *= 0.06;
      for (const [seat, role] of roleClaims) if (teamOf(role) === "evil" && !evil.has(seat)) w *= 0.05;
      for (const x of nightDead) if (evil.has(x)) w *= 0.08;
      // the game went on after this death: if it was the demon, the fox must have taken over
      for (const x of continuedAfter) if (x === d) w *= 0.12;
      for (const ab of v.abilities) {
        if (ab.kind === "hunt") {
          const t = ab.targets[0];
          if (ab.outcome === "kill") w *= (evil.has(t) ? 1 : 0.04) * (evil.has(ab.seat) ? 0.02 : 1);
          else if (ab.outcome === "backfire") w *= (evil.has(t) ? 0.08 : 1) * (evil.has(ab.seat) ? 0.02 : 1);
          else w *= evil.has(ab.seat) ? 1 : 0.4;
        } else if (ab.outcome === "count") {
          const h = ab.targets.filter((i) => evil.has(i)).length === ab.value;
          w *= (h ? 1 - opt.eps : opt.eps) * (evil.has(ab.seat) ? 0.02 : 1);
        } else w *= evil.has(ab.seat) ? 1 : 0.4;
      }
      if (w <= 0) continue;
      visit(evil, d, ms, w);
    }
  }
}
