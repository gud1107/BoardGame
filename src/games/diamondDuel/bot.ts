import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import {
  ALL_LOCS,
  LOC_AWAY,
  LOC_HIGH,
  LOC_IN,
  LOC_LOW,
  PITCH_INFO,
  PITCH_TYPES,
  ZONE_CELLS,
  aimDistance,
  checkSwingChance,
  countGroup,
  duelView,
  fatigueOf,
  fieldingTeam,
  inZone,
  pendingSeats,
  stealableFrom,
  swingOdds,
  type BatChoice,
  type CountGroup,
  type EngineAction,
  type GameState,
  type Loc,
  type PitchChoice,
  type PitchType,
  type Seat,
} from "./engine";

/**
 * 야구 수싸움 bots — they only ever look at their own seat's view (`duelView`),
 * so the other side's secret pick is never visible to them. What they "read"
 * is the public tendency table every revealed pitch adds to.
 *
 *   pitcher — weights spots by the count (ahead → chase the edges and ball
 *             zones, behind → throw strikes) and by skill (corners up, the
 *             middle down), steers away from the cells this batter keeps
 *             aiming at, throws the pitch type furthest from what the batter
 *             sits on, pitchouts against habitual stealers, brings in the
 *             bullpen when gassed.
 *   batter  — predicts the pitcher's type/spot mix for this count from the
 *             table (low levels use a generic prior), then picks the swing or
 *             take with the best expected run value.
 */

type Rng = () => number;

const skillOf = (level: number) => Math.max(0, Math.min(1, (level - 1) / 9));

function weighted<T>(rng: Rng, items: [T, number][]): T {
  const total = items.reduce((a, [, w]) => a + Math.max(0, w), 0);
  let u = rng() * total;
  for (const [v, w] of items) {
    u -= Math.max(0, w);
    if (u <= 0) return v;
  }
  return items[items.length - 1][0];
}

const tendOf = (v: GameState, seat: Seat) => v.tend[seat] ?? {};

/* ── pitcher ──────────────────────────────────────────────────────── */

function pitchLocWeights(v: GameState, level: number): [Loc, number][] {
  const k = skillOf(level);
  const g = countGroup(v.balls, v.strikes);
  const bt = tendOf(v, v.batter);
  const aims = ZONE_CELLS.map((c) => bt[`aim:${c}`] ?? 0);
  const aimTotal = aims.reduce((a, b) => a + b, 0);
  const swings = bt[`b:${g}:sw`] ?? 0;
  const seen = (bt[`b:${g}:sw`] ?? 0) + (bt[`b:${g}:tk`] ?? 0) + (bt[`b:${g}:bu`] ?? 0);
  const swingRate = seen >= 3 ? swings / seen : 0.5;
  return ALL_LOCS.map((l): [Loc, number] => {
    let w: number;
    if (inZone(l)) {
      const corner = l === 0 || l === 2 || l === 6 || l === 8;
      w = l === 4 ? 1 - 0.85 * k : corner ? 1 + 1.2 * k : 1 + 0.4 * k;
      if (g === "behind") w += l === 4 ? 0.4 : 0.3;
      // stay away from where this batter keeps swinging
      if (aimTotal >= 3 && level >= 4) {
        const near = ZONE_CELLS.reduce((a, c, i) => a + (aimDistance(c, l) <= 1 ? aims[i] : 0), 0) / aimTotal;
        w *= 1 - 0.55 * k * near;
      }
      // low strikes are safer
      if (l >= 6) w *= 1 + 0.25 * k;
    } else {
      w = g === "ahead" ? 3.0 + 1.2 * k : g === "even" ? 2.3 + 0.6 * k : 1.7;
      if (v.balls === 3) w *= 0.55;
      // free swingers chase
      if (g !== "behind") w *= 0.6 + swingRate * 0.8 * (0.5 + k);
    }
    return [l, Math.max(0.02, w)];
  });
}

function pitchTypeWeights(v: GameState, level: number): [PitchType, number][] {
  const k = skillOf(level);
  const g = countGroup(v.balls, v.strikes);
  const bt = tendOf(v, v.batter);
  const sitTotal = PITCH_TYPES.reduce((a, t) => a + (bt[`sit:${t}`] ?? 0), 0);
  const fat = fatigueOf(v.stamina[fieldingTeam(v)]);
  return PITCH_TYPES.map((t): [PitchType, number] => {
    let w = t === "fast" ? 0.42 : t === "slider" ? 0.24 : t === "curve" ? 0.14 : 0.2;
    if (g === "behind") w *= t === "fast" ? 1.6 : 0.7;
    if (g === "ahead") w *= t === "fast" ? 0.8 : 1.25;
    if (t === "curve") w *= 1 - fat * 0.5;
    if (sitTotal >= 3 && level >= 4) {
      // throw what's furthest from what they sit on
      const exp = PITCH_TYPES.reduce((a, s) => a + ((bt[`sit:${s}`] ?? 0) / sitTotal) * Math.abs(PITCH_INFO[s].cls - PITCH_INFO[t].cls), 0);
      const same = (bt[`sit:${t}`] ?? 0) / sitTotal;
      w *= Math.max(0.15, 1 + k * (exp * 0.6 - same * 1.2));
    }
    return [t, w];
  });
}

export function choosePitch(v: GameState, level: number, rng: Rng): PitchChoice {
  const k = skillOf(level);
  const from = stealableFrom(v.bases);
  if (from !== null && v.balls < 3) {
    const bt = tendOf(v, v.batter);
    const chances = bt.stealChance ?? 0;
    const rate = chances >= 2 ? (bt.steal ?? 0) / chances : 0.1;
    if (level >= 4 && rng() < k * 0.6 * rate) return { kind: "pitchout" };
  }
  // late, close, first base open, runner in scoring position, two outs → walk the hitter
  const late = v.inning >= v.options.innings;
  const diff = Math.abs(v.score[0] - v.score[1]);
  if (level >= 7 && late && diff <= 1 && v.outs === 2 && v.bases[0] === null && (v.bases[1] !== null || v.bases[2] !== null) && v.balls === 0 && v.strikes === 0 && rng() < 0.2) return { kind: "ibb" };
  // novices fall back on habits: lots of fastballs over the heart of the plate
  if (rng() < 0.55 * (1 - k)) {
    const type = weighted<PitchType>(rng, [["fast", 0.65], ["slider", 0.15], ["curve", 0.08], ["change", 0.12]]);
    const loc = weighted<Loc>(rng, [[4, 3], [1, 1.5], [3, 1.5], [5, 1.5], [7, 1.5], [0, 0.6], [2, 0.6], [6, 0.6], [8, 0.6], [LOC_HIGH, 0.4], [LOC_LOW, 0.4], [LOC_IN, 0.3], [LOC_AWAY, 0.4]]);
    return { kind: "pitch", type, loc };
  }
  return { kind: "pitch", type: weighted(rng, pitchTypeWeights(v, level)), loc: weighted(rng, pitchLocWeights(v, level)) };
}

/* ── batter ───────────────────────────────────────────────────────── */

const GENERIC_ZONE: Record<CountGroup, number> = { ahead: 0.45, even: 0.6, behind: 0.75 };
const GENERIC_TYPE: Record<PitchType, number> = { fast: 0.42, slider: 0.24, curve: 0.14, change: 0.2 };

/** The batter's belief about the next pitch: P(type) and P(loc), mixing the generic prior with this pitcher's table. */
export function predictPitch(v: GameState, level: number): { type: Record<PitchType, number>; loc: Record<number, number> } {
  const k = skillOf(level);
  const g = countGroup(v.balls, v.strikes);
  const pt = tendOf(v, v.pitcher);
  const read = level >= 3 ? k : 0;
  const typeCounts = PITCH_TYPES.map((t) => (pt[`pt:${g}:${t}`] ?? 0) + (pt[`pt:${t}`] ?? 0) * 0.3);
  const tc = typeCounts.reduce((a, b) => a + b, 0);
  const type = {} as Record<PitchType, number>;
  PITCH_TYPES.forEach((t, i) => {
    const prior = GENERIC_TYPE[t];
    const obs = (typeCounts[i] + prior * 3) / (tc + 3);
    type[t] = prior * (1 - read) + obs * read;
  });
  const zoneP = GENERIC_ZONE[g];
  const locCounts = ALL_LOCS.map((l) => pt[`pl:${g}:${l}`] ?? 0);
  const lc = locCounts.reduce((a, b) => a + b, 0);
  const loc: Record<number, number> = {};
  ALL_LOCS.forEach((l, i) => {
    const prior = inZone(l) ? (zoneP / 9) * (l === 4 ? 0.7 : 1.04) : (1 - zoneP) / 4;
    const obs = (locCounts[i] + prior * 4) / (lc + 4);
    loc[l] = prior * (1 - read) + obs * read;
  });
  return { type, loc };
}

/** Rough run values of each pitch result for the batting side at this count. */
function values(v: GameState) {
  const strikeOut = v.strikes === 2;
  const walk = v.balls === 3;
  return {
    strike: strikeOut ? -0.3 : -0.06 - v.strikes * 0.03,
    ball: walk ? 0.32 : 0.05 + v.balls * 0.02,
    foul: strikeOut ? 0 : -0.05,
  };
}

function inPlayValue(q: number): number {
  const hitP = Math.max(0.1, Math.min(0.6, 0.18 + 0.3 * q));
  const hr = Math.max(0, Math.min(0.4, (q - 0.55) * 0.55));
  return hitP * (0.55 + hr * 1.4) - (1 - hitP) * 0.27;
}

export function swingValue(v: GameState, pred: ReturnType<typeof predictPitch>, aim: Loc, sit: PitchType | null): number {
  const val = values(v);
  const fat = fatigueOf(v.stamina[fieldingTeam(v)]);
  let ev = 0;
  for (const l of ALL_LOCS) {
    const pl = pred.loc[l];
    if (pl < 0.002) continue;
    for (const t of PITCH_TYPES) {
      const p = pl * pred.type[t];
      const hold = checkSwingChance(aim, l, false);
      if (hold > 0) ev += p * hold * val.ball;
      const o = swingOdds(aim, sit, l, t, fat);
      const pp = p * (1 - hold);
      const q = Math.max(0, o.quality);
      const foulP = Math.max(0.12, Math.min(0.45, 0.42 - 0.22 * q));
      ev += pp * (o.contact * (foulP * val.foul + (1 - foulP) * inPlayValue(q)) + (1 - o.contact) * val.strike);
    }
  }
  return ev;
}

export function takeValue(v: GameState, pred: ReturnType<typeof predictPitch>): number {
  const val = values(v);
  const pz = ZONE_CELLS.reduce((a, l) => a + pred.loc[l], 0);
  return pz * val.strike + (1 - pz) * val.ball;
}

export function chooseBat(v: GameState, level: number, rng: Rng): BatChoice {
  const k = skillOf(level);
  const from = stealableFrom(v.bases);
  const pt = tendOf(v, v.pitcher);
  const pitchouts = (pt.pitchout ?? 0) / Math.max(1, pt.runnerOn ?? 0);
  const steal = from !== null && v.outs < 2 && v.strikes < 2 && rng() < (0.06 + 0.1 * k) * (1 - Math.min(0.8, pitchouts * 2)) * (from === 2 ? 0.5 : 1);
  // sacrifice bunt late in a close game
  const late = v.inning >= v.options.innings - 1;
  const close = Math.abs(v.score[0] - v.score[1]) <= 1;
  if (!steal && v.outs === 0 && v.strikes < 2 && (v.bases[0] !== null || v.bases[1] !== null) && v.bases[2] === null && ((late && close && rng() < 0.3 * k) || rng() < 0.03)) {
    return { kind: "bunt", steal: false };
  }
  if (rng() < 0.5 * (1 - k)) {
    // novice habits: hack at the middle looking fastball (even on 3-0), take a lot early in the count
    if (v.strikes === 0 && v.balls < 3 && rng() < 0.35) return { kind: "take", steal };
    const aim = weighted<Loc>(rng, [[4, 4], [1, 1], [3, 1], [5, 1], [7, 1], [0, 0.3], [2, 0.3], [6, 0.3], [8, 0.3]]);
    return { kind: "swing", aim, sit: rng() < 0.6 ? "fast" : null, steal };
  }
  const pred = predictPitch(v, level);
  const swings: { c: BatChoice; ev: number }[] = [];
  const sits: (PitchType | null)[] = level >= 3 ? [null, ...PITCH_TYPES] : [null];
  for (const aim of ZONE_CELLS) for (const sit of sits) swings.push({ c: { kind: "swing", aim, sit, steal }, ev: swingValue(v, pred, aim, sit) });
  // soft-max: sharper with level
  const temp = 0.05 - 0.044 * k;
  const best = Math.max(...swings.map((o) => o.ev));
  // first take-or-swing (one option against the best swing), then which swing
  const take = takeValue(v, pred);
  const pSwing = 1 / (1 + Math.exp((take - best) / temp));
  if (rng() >= pSwing) return { kind: "take", steal };
  return weighted(
    rng,
    swings.map((o) => [o.c, Math.exp((o.ev - best) / temp)] as [BatChoice, number]),
  );
}

/* ── entry ────────────────────────────────────────────────────────── */

export function botHasWork(state: GameState, seat: Seat): boolean {
  return pendingSeats(state).includes(seat);
}

export function chooseBotAction(state: GameState, seat: Seat, level: BotLevel | number, rng: Rng = Math.random): EngineAction | null {
  if (!botHasWork(state, seat)) return null;
  const v = state.viewer === seat ? state : duelView(state, seat);
  if (v.phase === "result") return { type: "READY", seat, stage: v.stage };
  if (v.phase !== "pitch") return null;
  if (seat === v.pitcher && !v.pIn) {
    const f = fieldingTeam(v);
    if (level >= 3 && v.relievers[f] > 0 && !v.relievedThisHalf && v.stamina[f] < 25 + level * 1.5) return { type: "RELIEF", seat, stage: v.stage };
    return { type: "PITCH", seat, stage: v.stage, choice: choosePitch(v, level, rng) };
  }
  if (seat === v.batter && !v.bIn) return { type: "BAT", seat, stage: v.stage, choice: chooseBat(v, level, rng) };
  return null;
}
