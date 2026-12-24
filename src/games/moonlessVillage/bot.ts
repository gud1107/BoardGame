import { ROLES, VILLAGERS, teamOf, type RoleId } from "./roles";
import {
  aliveNeighbours,
  aliveSeats,
  canVote,
  morticianChoices,
  nominableTargets,
  pendingSeats,
  playerSeats,
  teacherHalf,
  villageView,
  type EngineAction,
  type GameState,
  type Seat,
  type Statement,
} from "./engine";
import { bestWorld, claimedRoles, deduce, holds, stmtKey, type Belief } from "./deduce";

/**
 * 그믐 마을 bots (rulebook §9). Every decision reads only the bot's own view.
 *
 * Good bots claim their (believed) role and every note as received, then
 * reason with `deduce`. Evil bots pick a bluff from the evil team's list and
 * a deterministic "fake world" (good players cast as the evil team), and
 * claim what that bluff role would have learnt in the fake world — so their
 * lies stay consistent day to day. Level (1-10) scales how well a bot reads
 * the evidence (eps), how much noise is mixed into its suspicion, and how
 * sharp the evil team's targeting is.
 */

type Rng = () => number;

export function botHasWork(state: GameState, seat: Seat): boolean {
  return pendingSeats(state).includes(seat);
}

const hash = (a: number, b: number, c: number) => {
  let h = (a * 73856093) ^ (b * 19349663) ^ (c * 83492791);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  return (h ^ (h >>> 15)) >>> 0;
};

function lv(level: number) {
  const L = Math.max(1, Math.min(10, Math.round(level) || 1));
  return { L, eps: 0.32 - L * 0.024, noise: (10 - L) * 0.05, sharp: L / 10 };
}

const myTeam = (v: GameState, me: Seat) => {
  const r = v.players[me]?.role;
  return r ? teamOf(r) : "good";
};

/** Suspicion as this bot sees it. Evil bots also get the "town's" view for blending in. */
function beliefs(v: GameState, me: Seat, level: number, rng: Rng): { mine: Belief; town: Belief } {
  const { eps, noise } = lv(level);
  const evil = myTeam(v, me) === "evil";
  const town = deduce(v, me, { eps, selfGood: !evil });
  if (!evil) {
    const mine = jitter(town, noise, rng);
    return { mine, town };
  }
  // evil knows the truth about its own team
  const team = playerSeats(v).filter((i) => v.players[i].role && teamOf(v.players[i].role!) === "evil");
  const demon = Array(v.seatCount).fill(0);
  const evilP = Array(v.seatCount).fill(0);
  for (const i of team) {
    evilP[i] = 1;
    if (ROLES[v.players[i].role!].kind === "demon") demon[i] = 1;
  }
  return { mine: { demon, evil: evilP, weight: 1 }, town: deduce(v, -1, { eps, selfGood: false }) };
}

function jitter(b: Belief, noise: number, rng: Rng): Belief {
  if (noise <= 0) return b;
  return {
    weight: b.weight,
    demon: b.demon.map((p) => Math.max(0, p + (rng() - 0.5) * noise)),
    evil: b.evil.map((p) => Math.min(1, Math.max(0, p + (rng() - 0.5) * noise * 1.4))),
  };
}

const score = (b: Belief, i: Seat) => b.demon[i] + 0.45 * b.evil[i];

function evilTeam(v: GameState): Seat[] {
  return playerSeats(v).filter((i) => v.players[i].role && teamOf(v.players[i].role!) === "evil");
}

// ───────────────────────── entry ─────────────────────────

export function chooseBotAction(state: GameState, seat: Seat, level: number, rng: Rng = Math.random): EngineAction | null {
  if (!pendingSeats(state).includes(seat)) return null;
  const v = state.viewer === seat ? state : villageView(state, seat);
  if (v.phase === "stNight") return { type: "ST_CONFIRM", seat, step: v.step };
  if (v.phase === "night") return { type: "NIGHT", seat, step: v.step, targets: nightTargets(v, seat, level, rng) };
  if (v.phase === "day") return dayAction(v, seat, level, rng);
  if (v.phase === "nominate") return nominateAction(v, seat, level, rng);
  if (v.phase === "defense") return { type: "DEFEND", seat, step: v.step, text: pickLine(DEFEND_LINES, rng) };
  if (v.phase === "vote") return { type: "VOTE", seat, step: v.step, yes: voteYes(v, seat, level, rng) };
  return null;
}

// ───────────────────────── night ─────────────────────────

function rankBy(seats: Seat[], key: (i: Seat) => number, rng: Rng, noise: number): Seat[] {
  return [...seats].map((i) => ({ i, k: key(i) + (rng() - 0.5) * noise })).sort((a, b) => b.k - a.k).map((x) => x.i);
}

/** How much a living good player threatens the evil team (for kills/poison). */
function threat(v: GameState, i: Seat, team: Set<Seat>): number {
  const role = claimedRoles(v).get(i);
  let t = 0;
  if (role && ROLES[role].info) t += 2;
  if (role === "shaman" || role === "physiognomist" || role === "fencewatcher") t += 1;
  if (role === "constable") t += 1.2;
  if (role === "totem") t -= 4; // can't be killed if real
  // their claimed facts point at the real team
  for (const c of v.claims) {
    if (c.seat !== i) continue;
    for (const st of c.stmts) if (st.seats.some((x) => team.has(x)) && holdsTeam(st, team, v)) t += 0.8;
  }
  return t;
}

function holdsTeam(st: Statement, team: Set<Seat>, v: GameState) {
  const demon = [...team].find((i) => v.players[i].role && ROLES[v.players[i].role!].kind === "demon") ?? -1;
  return holds(st, team, demon);
}

function nightTargets(v: GameState, me: Seat, level: number, rng: Rng): Seat[] {
  const need = v.needs[me];
  const role = v.players[me].role!;
  const { noise, sharp } = lv(level);
  const alive = aliveSeats(v);
  const others = alive.filter((i) => i !== me);
  const team = new Set(evilTeam(v));
  const take = (list: Seat[]) => {
    const out = [...new Set(list)].slice(0, need);
    // pad with anyone legal (shouldn't happen)
    for (const i of [...others, me]) if (out.length < need && !out.includes(i)) out.push(i);
    return out.slice(0, need);
  };
  const kind = ROLES[role].kind;
  if (kind === "demon") {
    const goods = others.filter((i) => !team.has(i));
    if (sharp < 0.35 || v.claims.length === 0) return take(rankBy(goods, () => 0, rng, 1));
    return take(rankBy(goods, (i) => threat(v, i, team) * sharp, rng, noise * 4 + 0.6));
  }
  if (role === "poisoner") {
    const goods = others.filter((i) => !team.has(i));
    return take(rankBy(goods, (i) => threat(v, i, team) * sharp, rng, noise * 4 + 0.8));
  }
  if (role === "spy") {
    const spied = new Set(v.notes.filter((n) => n.seat === me).map((n) => n.stmt.seats[0]));
    return take(rankBy(others.filter((i) => !team.has(i)), (i) => (spied.has(i) ? -5 : 0) + (claimedRoles(v).has(i) ? 1 : 0), rng, 1));
  }
  if (role === "mortician") {
    const dead = morticianChoices(v, me);
    const order = [...v.deaths].reverse().map((d) => d.seat);
    return take(rankBy(dead, (i) => -order.indexOf(i), rng, 0.1));
  }
  const { mine } = beliefs(v, me, level, rng);
  const trust = (i: Seat) => 1 - mine.evil[i];
  const unc = (i: Seat) => mine.evil[i] * (1 - mine.evil[i]);
  switch (role) {
    case "constable": {
      const info = (i: Seat) => (claimedRoles(v).get(i) && ROLES[claimedRoles(v).get(i)!].info ? 1 : 0);
      return take(rankBy(others, (i) => trust(i) + info(i) * sharp, rng, noise * 2));
    }
    case "servant":
      return take(rankBy(others, trust, rng, noise * 2));
    case "fencewatcher":
      return take(rankBy(alive, (i) => aliveNeighbours(v, i).reduce((a, x) => a + (x === me ? 0 : unc(x)), 0), rng, noise * 2 + 0.05));
    case "physiognomist": {
      const a = rankBy(others, trust, rng, noise)[0];
      const b = rankBy(others.filter((i) => i !== a), (i) => unc(i) + mine.demon[i], rng, noise * 2)[0];
      return take([a, b]);
    }
    case "shaman": {
      // best split: a trio whose demon chance is closest to one half
      const cands = rankBy(others, (i) => mine.demon[i], rng, noise).slice(0, 7);
      if (cands.length < 3) return take([...cands, me]);
      let best: Seat[] = cands.slice(0, 3);
      let bestGap = Infinity;
      for (let a = 0; a < cands.length; a++)
        for (let b = a + 1; b < cands.length; b++)
          for (let c = b + 1; c < cands.length; c++) {
            const p = mine.demon[cands[a]] + mine.demon[cands[b]] + mine.demon[cands[c]];
            const gap = Math.abs(0.5 - p) + rng() * noise * 0.3;
            if (gap < bestGap) {
              bestGap = gap;
              best = [cands[a], cands[b], cands[c]];
            }
          }
      return take(best);
    }
    default:
      return take(rankBy(others, () => 0, rng, 1));
  }
}

// ───────────────────────── day ─────────────────────────

function myClaimedKeys(v: GameState, me: Seat): Set<string> {
  const out = new Set<string>();
  for (const c of v.claims) if (c.seat === me) for (const st of c.stmts) out.add(stmtKey(me, st));
  return out;
}

function dayAction(v: GameState, me: Seat, level: number, rng: Rng): EngineAction {
  const meP = v.players[me];
  if (v.magpieOwed === me) {
    const { mine } = beliefs(v, me, level, rng);
    const t = rankBy(
      aliveSeats(v).filter((i) => i !== me),
      (i) => mine.evil[i] * (1 - mine.evil[i]) + mine.demon[i],
      rng,
      0.1,
    )[0];
    if (t !== undefined) return { type: "MAGPIE", seat: me, target: t };
  }
  const evil = myTeam(v, me) === "evil";
  if (meP.alive && !evil) {
    const role = meP.role;
    const { mine } = beliefs(v, me, level, rng);
    const { L } = lv(level);
    const others = aliveSeats(v).filter((i) => i !== me);
    if (role === "hunter" && !meP.usedHunt && others.length > 0) {
      const top = rankBy(others, (i) => mine.evil[i], rng, 0.02)[0];
      const bar = v.day >= 2 ? 0.78 - L * 0.012 : 0.9;
      if (mine.evil[top] >= bar) return { type: "HUNT", seat: me, target: top };
    }
    if (role === "drummer" && !meP.usedDrum && v.day >= 2 && others.length >= 3) {
      const trio = rankBy(others, (i) => mine.evil[i] * (1 - mine.evil[i]), rng, 0.05).slice(0, 3);
      return { type: "DRUM", seat: me, targets: trio };
    }
  }
  if (v.ready[me]) return { type: "READY", seat: me, step: v.step };
  const claim = evil ? evilClaim(v, me, level, rng) : goodClaim(v, me);
  const line = dayLine(v, me, level, rng, claim);
  if (claim) return { type: "CLAIM", seat: me, role: claim.role, stmts: claim.stmts, text: line, ready: true };
  if (line) return { type: "CLAIM", seat: me, role: null, stmts: [], text: line, ready: true };
  return { type: "READY", seat: me, step: v.step };
}

function goodClaim(v: GameState, me: Seat): { role: RoleId; stmts: Statement[] } | null {
  const role = v.players[me].role;
  if (!role) return null;
  const done = myClaimedKeys(v, me);
  const stmts = v.notes.filter((n) => n.seat === me && !done.has(stmtKey(me, n.stmt))).map((n) => n.stmt);
  const claimedBefore = v.claims.some((c) => c.seat === me && c.role === role);
  if (claimedBefore && stmts.length === 0) return null;
  return { role, stmts };
}

/**
 * The world the evil team pretends is true: the one the town currently finds
 * most believable with no real evil member in it (same for every evil bot,
 * so their lies agree). Falls back to a fixed order of good players.
 */
function fakeWorld(v: GameState): { evil: Set<Seat>; demon: Seat } {
  const team = new Set(evilTeam(v));
  const salt = [...team].reduce((a, b) => a * 31 + b + 1, 7);
  const best = bestWorld(v, team, 0.12, salt);
  if (best) return best;
  const goods = playerSeats(v)
    .filter((i) => !team.has(i) && v.players[i].alive)
    .sort((a, b) => hash(0, salt, a) - hash(0, salt, b));
  const fake = goods.slice(0, team.size);
  return { evil: new Set(fake), demon: fake[0] ?? -1 };
}

function bluffRole(v: GameState, me: Seat, level: number, rng: Rng): RoleId {
  const prior = v.claims.find((c) => c.seat === me && c.role)?.role;
  if (prior) return prior;
  const team = evilTeam(v).sort((a, b) => a - b);
  const claimed = new Set([...claimedRoles(v).values()]);
  const free = v.bluffs.filter((r) => !claimed.has(r));
  const idx = Math.max(0, team.indexOf(me));
  if (free.length > 0) {
    // spread the team over different bluffs, by seat order
    const mineIdx = v.bluffs.indexOf(v.bluffs[idx % Math.max(1, v.bluffs.length)]);
    const preferred = v.bluffs[mineIdx];
    if (preferred && !claimed.has(preferred)) return preferred;
    return free[idx % free.length];
  }
  // nothing left: a quiet villager role nobody has claimed yet (low levels just pick any)
  const quiet: RoleId[] = ["totem", "chief", "constable", "hunter", "drummer"];
  const pool = quiet.filter((r) => !claimed.has(r));
  if (lv(level).L <= 3 || pool.length === 0) return VILLAGERS[Math.floor(rng() * VILLAGERS.length)];
  return pool[0];
}

function evilClaim(v: GameState, me: Seat, level: number, rng: Rng): { role: RoleId; stmts: Statement[] } | null {
  const role = bluffRole(v, me, level, rng);
  const { L } = lv(level);
  const fw = fakeWorld(v);
  const team = new Set(evilTeam(v));
  const done = myClaimedKeys(v, me);
  const doneNights = new Set(v.claims.filter((c) => c.seat === me).flatMap((c) => c.stmts.map((s) => s.night)));
  const stmts: Statement[] = [];
  const others = playerSeats(v).filter((i) => i !== me);
  const aliveOthers = aliveSeats(v).filter((i) => i !== me);
  const order = (list: Seat[], salt: number) => [...list].sort((a, b) => hash(0, salt, a) - hash(0, salt, b));
  const sloppy = L <= 3 && rng() < 0.35;
  const evalFake = (st: Statement) => {
    if (sloppy) return { ...st, value: st.kind === "count" ? Math.floor(rng() * (st.seats.length + 1)) : rng() < 0.5 ? 1 : 0 };
    return st;
  };
  for (let n = 1; n <= v.night; n++) {
    if (doneNights.has(n)) continue;
    let st: Statement | null = null;
    switch (role) {
      case "lamplighter":
        if (n === 1) {
          const fakeMinion = [...fw.evil].find((i) => i !== fw.demon) ?? fw.demon;
          const other = order(others.filter((i) => i !== fakeMinion), 11)[0];
          if (fakeMinion >= 0 && other !== undefined) st = { kind: "minion", night: 1, seats: [fakeMinion, other].sort((a, b) => hash(me, n, a) - hash(me, n, b)), value: 1 };
        }
        break;
      case "teacher":
        if (n === 1) {
          const half = teacherHalf(v, me);
          st = evalFake({ kind: "count", night: 1, seats: half, value: half.filter((i) => fw.evil.has(i)).length });
        }
        break;
      case "fencewatcher": {
        const t = order(aliveOthers, 20 + n)[0];
        if (t !== undefined) {
          const nb = aliveNeighbours(v, t);
          st = evalFake({ kind: "count", night: n, seats: nb, value: nb.filter((i) => fw.evil.has(i)).length, about: t });
        }
        break;
      }
      case "shaman": {
        const trio = order(aliveOthers, 40 + n).slice(0, 3);
        if (trio.length === 3) st = evalFake({ kind: "demon", night: n, seats: trio, value: trio.includes(fw.demon) ? 1 : 0 });
        break;
      }
      case "wellkeeper": {
        // vouch for a teammate now and then (sharper bots do it more)
        const mates = [...team].filter((i) => i !== me && v.players[i].alive);
        const vouch = mates.length > 0 && rng() < 0.25 + L * 0.04;
        const t = vouch ? mates[0] : order(others.filter((i) => !fw.evil.has(i) && !team.has(i)), 60 + n)[0];
        if (t !== undefined) st = { kind: "good", night: n, seats: [t], value: 1 };
        break;
      }
      case "physiognomist": {
        const pair = order(aliveOthers, 80 + n).slice(0, 2);
        if (pair.length === 2) st = evalFake({ kind: "same", night: n, seats: pair, value: fw.evil.has(pair[0]) === fw.evil.has(pair[1]) ? 1 : 0 });
        break;
      }
      case "mortician": {
        if (n >= 2) {
          const dead = playerSeats(v).filter((i) => !v.players[i].alive && i !== me && !v.claims.some((c) => c.seat === me && c.stmts.some((s) => s.seats[0] === i)));
          const t = dead[dead.length - 1];
          if (t !== undefined) {
            const goodRoles: RoleId[] = ["lamplighter", "fencewatcher", "wellkeeper", "drifter", "coward", "chief", "totem"];
            st = { kind: "role", night: n, seats: [t], value: 1, role: goodRoles[hash(me, t, n) % goodRoles.length] };
          }
        }
        break;
      }
      case "constable":
        if (n >= 2) {
          const t = order(aliveOthers, 90 + n)[0];
          if (t !== undefined) st = { kind: "protect", night: n, seats: [t], value: 1 };
        }
        break;
    }
    if (st && !done.has(stmtKey(me, st))) stmts.push(st);
  }
  const claimedBefore = v.claims.some((c) => c.seat === me && c.role === role);
  if (claimedBefore && stmts.length === 0) return null;
  return { role, stmts };
}

// ───────────────────────── nominations & votes ─────────────────────────

function nominateAction(v: GameState, me: Seat, level: number, rng: Rng): EngineAction {
  const pass: EngineAction = { type: "PASS", seat: me, step: v.step };
  const targets = nominableTargets(v).filter((i) => i !== me);
  if (targets.length === 0) return pass;
  const { mine, town } = beliefs(v, me, level, rng);
  const alive = aliveSeats(v).length;
  const evil = myTeam(v, me) === "evil";
  const blockScore = v.block >= 0 ? score(evil ? town : mine, v.block) : -1;
  if (evil) {
    const team = new Set(evilTeam(v));
    const isDemon = ROLES[v.players[me].role!].kind === "demon";
    const goods = targets.filter((i) => !team.has(i));
    if (goods.length === 0) return pass;
    const fw = fakeWorld(v);
    const pickT = rankBy(goods, (i) => score(town, i) + (fw.evil.has(i) ? 0.25 : 0), rng, 0.15)[0];
    const eager = (isDemon ? 0.25 : 0.55) + (alive <= 5 ? 0.3 : 0);
    if (v.block >= 0 && !team.has(v.block)) return pass; // a good player is already on the block
    return rng() < eager ? { type: "NOMINATE", seat: me, step: v.step, target: pickT, text: pickLine(ACCUSE_LINES, rng) } : pass;
  }
  const best = rankBy(targets, (i) => score(mine, i), rng, 0.01)[0];
  const s = score(mine, best);
  if (s <= blockScore + 0.03) return pass;
  const { L } = lv(level);
  let go: boolean;
  if (alive <= 3) go = true;
  else if (alive === 4) go = mine.demon[best] >= 0.42;
  else go = mine.demon[best] >= 0.3 - L * 0.006 || mine.evil[best] >= 0.55;
  // only some of the village speaks up per round, so one obvious target doesn't get everyone at once
  if (go && rng() < 0.7) return { type: "NOMINATE", seat: me, step: v.step, target: best, text: pickLine(ACCUSE_LINES, rng) };
  return pass;
}

function voteYes(v: GameState, me: Seat, level: number, rng: Rng): boolean {
  const cur = v.current;
  if (!cur || !canVote(v, me)) return false;
  const t = cur.target;
  const meP = v.players[me];
  const ghost = !meP.alive;
  const { mine, town } = beliefs(v, me, level, rng);
  const alive = aliveSeats(v).length;
  if (myTeam(v, me) === "evil") {
    const team = new Set(evilTeam(v));
    if (team.has(t)) return false;
    if (ghost) return alive <= 5 && rng() < 0.8;
    // push good players to the block, a bit less eagerly when the town doesn't suspect them
    return rng() < 0.55 + score(town, t) * 0.6;
  }
  if (t === me) return false;
  const s = score(mine, t);
  const blockScore = v.block >= 0 ? score(mine, v.block) : -1;
  const others = aliveSeats(v).filter((i) => i !== me && i !== t);
  const bestOther = Math.max(0, ...others.map((i) => score(mine, i)));
  const { L } = lv(level);
  const bar = alive <= 3 ? 0 : alive === 4 ? 0.48 : 0.36 - L * 0.006;
  let yes = s >= bar && s > blockScore + 0.02 && s >= bestOther * (alive <= 4 ? 1 : 0.8);
  if (ghost && yes) yes = alive <= 6 || s >= 0.75;
  return yes;
}

// ───────────────────────── lines ─────────────────────────

const pickLine = (list: readonly string[], rng: Rng) => list[Math.floor(rng() * list.length)];

const DEFEND_LINES = [
  "저 아니에요! 제 증언 다시 한 번 봐 주세요.",
  "여기서 저를 처형하면 악령만 좋아해요.",
  "제 정보는 진짜예요. 다른 사람을 의심해 보세요.",
  "억울합니다… 저는 마을 편이에요.",
  "저를 지목한 사람이 더 수상하지 않나요?",
];
const ACCUSE_LINES = [
  "증언이 앞뒤가 안 맞아요.",
  "정보랑 겹치는 사람이 이분이에요.",
  "어젯밤 이후로 계속 수상해요.",
  "한번 처형대에 올려 봅시다.",
  "이분 말고는 설명이 안 돼요.",
];

function dayLine(v: GameState, me: Seat, level: number, rng: Rng, claim: { role: RoleId; stmts: Statement[] } | null): string {
  if (claim && claim.stmts.length === 0 && rng() < 0.5) return `${ROLES[claim.role].emoji} 저는 ${ROLES[claim.role].name}이에요.`;
  if (rng() < 0.45) return "";
  const { mine, town } = beliefs(v, me, level, rng);
  const b = myTeam(v, me) === "evil" ? town : mine;
  const team = myTeam(v, me) === "evil" ? new Set(evilTeam(v)) : new Set<Seat>();
  const cands = aliveSeats(v).filter((i) => i !== me && !team.has(i));
  if (cands.length === 0) return "";
  const top = rankBy(cands, (i) => score(b, i), rng, 0.05)[0];
  const lines = [`${top + 1}번이 제일 수상해요.`, `${top + 1}번 증언, 다들 어떻게 보세요?`, `저는 ${top + 1}번 쪽을 보고 있어요.`, `오늘은 ${top + 1}번부터 이야기해 보죠.`];
  return pickLine(lines, rng);
}
