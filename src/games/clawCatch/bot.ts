import { clampBotLevel, type BotLevel } from "@/games/shared/bot/botDifficulty";
import { HOME_X, HOME_Z, KIND, TROLLEY_X, TROLLEY_Z } from "./data";
import { coinsLeft, neckOf, WISH_BONUS, type ClawState, type EngineAction, type Guess, type Seat } from "./engine";
import { clampDrop, PileSim, type DropInput, type Plush } from "./sim";

/**
 * 인형뽑기 한판 bots (rulebook §8). A level changes three human things:
 * how far off the claw comes down, how well the plush is picked (value ×
 * how easy it looks), and how many ticks off the 꽉 잡기 press is — or
 * whether the bot remembers to press at all. Lv.8+ also tries its best few
 * ideas out in the simulator before moving.
 */

type Rng = () => number;
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const skill = (level: BotLevel) => (clampBotLevel(level) - 1) / 9;
const gauss = (rng: Rng) => rng() + rng() + rng() - 1.5;

/** 0..1 guess at how catchable a plush is, from what anyone can see. */
function ease(pile: readonly Plush[], d: Plush): number {
  const n = neckOf(d);
  let cover = 0;
  for (const o of pile) {
    if (o.id === d.id) continue;
    const m = neckOf(o);
    const dd = (m.x - n.x) * (m.x - n.x) + (m.z - n.z) * (m.z - n.z);
    if (dd < 1.7 && m.y > n.y + 0.25) cover += 0.3;
  }
  const far = Math.sqrt((n.x - HOME_X) * (n.x - HOME_X) + (n.z - HOME_Z) * (n.z - HOME_Z));
  const out = Math.abs(n.x) > TROLLEY_X || Math.abs(n.z) > TROLLEY_Z ? 0.12 : 0;
  return Math.max(0.03, 1.05 - far * 0.055 - (KIND[d.kind].weight - 0.75) * 0.42 - cover - out);
}

function aimAt(d: Plush, off: number, rng: Rng, strong: boolean): DropInput {
  const n = neckOf(d);
  return clampDrop({ x: (n.x + gauss(rng) * off) * 1000, z: (n.z + gauss(rng) * off) * 1000, sx: gauss(rng) * off * 160, sz: gauss(rng) * off * 160, vx: 0, vz: 0, strong });
}

export function chooseDrop(s: ClawState, seat: Seat, level: BotLevel, rng: Rng = Math.random): DropInput {
  const k = skill(level);
  const noise = lerp(2.6, 0.25, k);
  const rated = s.pile
    .map((d) => {
      const value = KIND[d.kind].stars + (s.wishes[seat] === d.kind ? WISH_BONUS : 0);
      return { d, score: value * ease(s.pile, d) + gauss(rng) * noise };
    })
    .sort((a, b) => b.score - a.score);
  const off = lerp(1.3, 0.24, k);
  if (rated.length === 0) return clampDrop({ x: 0, z: 0, sx: 0, sz: 0, vx: 0, vz: 0, strong: false });
  const coins = coinsLeft(s, seat);
  const wantStrong = (d: Plush) => {
    if (s.strongLeft[seat] <= 0) return false;
    if (coins <= s.strongLeft[seat]) return true;
    // a novice burns it whenever; a good one keeps it for something heavy
    return k < 0.3 ? rng() < 0.4 : KIND[d.kind].weight > 1.4;
  };
  let pick = rated[0].d;
  if (level >= 8) {
    let best = -1;
    for (const { d } of rated.slice(0, 3)) {
      const got = tryOut(s, seat, aimAt(d, 0, rng, wantStrong(d)));
      if (got > best) {
        best = got;
        pick = d;
      }
    }
  }
  return aimAt(pick, off, rng, wantStrong(pick));
}

/** Stars this drop would bring in with a clean squeeze. */
function tryOut(s: ClawState, seat: Seat, drop: DropInput): number {
  const sim = new PileSim(s.pile, drop);
  while (!sim.done && sim.tick < 1500) {
    if (sim.canSqueeze && sim.grip < 0.58 && Math.abs(sim.swing) < 0.18) sim.squeezeAt = sim.tick + 1;
    sim.step();
  }
  let got = 0;
  for (const e of sim.events)
    if (e.kind === "collect") {
      const kind = s.pile.find((d) => d.id === e.id)!.kind;
      got += KIND[kind].stars + (s.wishes[seat] === kind ? WISH_BONUS : 0);
    }
  return got;
}

/** The tick to press 꽉 잡기 on (null = never). Plays the run ahead to find the swing's middle, then misses it by a human amount. */
export function chooseSqueeze(s: ClawState, level: BotLevel, rng: Rng = Math.random): number | null {
  if (!s.run) return null;
  const k = skill(level);
  if (rng() < lerp(0.6, 0.02, k)) return null;
  const sim = new PileSim(s.pile, s.run.drop);
  let prev = 9;
  while (!sim.done && sim.tick < 1500) {
    sim.step();
    if (sim.decided && sim.stage !== "drop" && sim.stage !== "close") return null;
    const sw = Math.abs(sim.swing);
    if (sim.canSqueeze && sim.grip < lerp(0.75, 0.58, k) && sw < 0.22 && sw <= prev) {
      return Math.max(1, sim.tick + 1 + Math.round(gauss(rng) * lerp(28, 6, k)));
    }
    prev = sw;
  }
  return null;
}

export function chooseGuess(s: ClawState, level: BotLevel, rng: Rng = Math.random): Guess {
  // knows the odds roughly: a strong coin and few heavy plushes on top make a catch likelier
  const p = 0.5 + (s.strongLeft[s.activeSeat] > 0 ? 0.05 : 0) + (rng() - 0.5) * lerp(0.9, 0.5, skill(level));
  return p > 0.5 ? "catch" : "miss";
}

export function chooseBotAction(s: ClawState, seat: Seat, level: BotLevel, rng: Rng = Math.random): EngineAction | null {
  if (s.phase === "aim") return { type: "drop", seat, turn: s.turn, drop: chooseDrop(s, seat, level, rng) };
  if (s.phase === "run") return { type: "finish", seat, turn: s.turn, squeezeAt: chooseSqueeze(s, level, rng) };
  return null;
}
