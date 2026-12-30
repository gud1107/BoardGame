import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { BotLevel } from "@/games/shared/bot/botDifficulty";
import { botAct } from "./bot";
import { FISH, SPECIES } from "./data";
import { applyAction, computeRankings, startGame, totalOf, type FishingState, type Minutes } from "./engine";
import { autoFight } from "./fight";
import { handOf } from "./bot";

/** `FISHING_SIM=200 FISHING_OUT=out.txt npx vitest run …/balance.sim.test.ts` for the rulebook tables. */
const GAMES = Number(process.env.FISHING_SIM ?? 6);
const OUT = process.env.FISHING_OUT;
const lines: string[] = [];
const say = (s: string) => {
  lines.push(s);
  if (OUT) writeFileSync(OUT, lines.join("\n"));
};

export function playBots(levels: BotLevel[], seed: number, minutes: Minutes): FishingState {
  let s = startGame(levels.length, seed, { minutes });
  for (let t = 0; t < s.length + 90_000 && s.phase === "night"; t += 100) {
    for (let seat = 0; seat < levels.length; seat++) {
      const a = botAct(s, seat, levels[seat], t);
      if (a) s = applyAction(s, a);
    }
    s = applyAction(s, { type: "end", t });
  }
  return s;
}
const sum = (s: FishingState, key: string) => Object.values(s.statTally ?? {}).reduce((a, r) => a + (r[key] ?? 0), 0);

describe("self-play", { timeout: 240_000 }, () => {
  it("fights: bigger fish are harder, a better hand lands more", () => {
    const n = Math.max(40, GAMES);
    const rate: Record<string, number[]> = {};
    const rate2 = { hold: { react: 9, lean: 0, limit: 9, ease: 9, lag: 0, greed: 1 }, noLean: { react: 0.35, lean: 0, limit: 0.85, ease: 0.6, lag: 0.22, greed: 0 } };
    for (const [name, hand] of Object.entries(rate2))
      say(`${name}: ` + FISH.map((id) => `${id} ${Math.round((100 * Array.from({ length: n }, (_, i) => autoFight({ species: id, mm: SPECIES[id].min + ((SPECIES[id].max - SPECIES[id].min) * (i % 10)) / 9, perfect: false, wear: 0, dist: 11 }, i * 977 + 5, hand)).filter((r) => r.outcome === "land").length) / n)}%`).join(" "));
    for (const id of FISH) {
      rate[id] = [1, 5, 10].map((lv) => {
        let ok = 0;
        let ms = 0;
        for (let i = 0; i < n; i++) {
          const sp = SPECIES[id];
          const r = autoFight({ species: id, mm: sp.min + ((sp.max - sp.min) * (i % 10)) / 9, perfect: false, wear: 0, dist: 11 }, i * 977 + 5, handOf(lv));
          if (r.outcome === "land") ok++;
          ms += r.ms;
        }
        say(`${id} Lv${lv} land ${Math.round((100 * ok) / n)}% ${(ms / n / 1000).toFixed(1)}s`);
        return ok / n;
      });
    }
    expect(rate.minnow[0]).toBeGreaterThan(0.9);
    expect(rate.carp[2]).toBeGreaterThan(rate.carp[0]);
    expect(rate.lord[2]).toBeGreaterThan(rate.lord[0]);
  });

  it("same level: everybody has a night worth talking about", () => {
    for (const lv of [1, 3, 5, 7, 10] as BotLevel[]) {
      let total = 0;
      let fish = 0;
      let hooks = 0;
      let casts = 0;
      let lords = 0;
      let first = 0;
      let empty = 0;
      const species: Record<string, number> = {};
      for (let g = 0; g < GAMES; g++) {
        const s = playBots([lv, lv, lv, lv], 1000 + g * 37, 4);
        expect(s.phase).toBe("ended");
        for (let i = 0; i < 4; i++) {
          total += totalOf(s, i);
          if (s.caught[i].length === 0) empty++;
          for (const c of s.caught[i]) species[c.species] = (species[c.species] ?? 0) + 1;
        }
        fish += sum(s, "fish");
        hooks += sum(s, "hooks");
        casts += sum(s, "casts");
        lords += sum(s, "lords");
        if (computeRankings(s)[0].seat === 0) first++;
      }
      const p = GAMES * 4;
      say(`4p Lv${lv}: score ${(total / p / 10).toFixed(1)} fish ${(fish / p).toFixed(1)} hooks ${(hooks / p).toFixed(1)} casts ${(casts / p).toFixed(1)} lord ${Math.round((100 * lords) / GAMES)}% empty ${empty} seat0 ${Math.round((100 * first) / GAMES)}% ${JSON.stringify(species)}`);
      expect(fish / p).toBeGreaterThan(1);
    }
  });

  it("a better angler wins more often than not", () => {
    for (const n of [2, 3, 6]) {
      const w = Array.from({ length: n }, () => 0);
      for (let g = 0; g < GAMES; g++) w[computeRankings(playBots(Array.from({ length: n }, () => 5 as BotLevel), 300 + g * 41, 4))[0].seat]++;
      say(`${n}p Lv5 wins by seat ${w.map((x) => `${Math.round((100 * x) / GAMES)}%`).join(" ")}`);
    }
    for (const [a, b] of [
      [1, 10],
      [5, 10],
      [3, 6],
      [8, 10],
    ] as [BotLevel, BotLevel][]) {
      let wins = 0;
      for (let g = 0; g < GAMES * 2; g++) {
        const flip = g % 2 === 0;
        const s = playBots(flip ? [a, b] : [b, a], 5000 + g * 13, 4);
        if (computeRankings(s)[0].seat === (flip ? 1 : 0)) wins++;
      }
      say(`Lv${b} beats Lv${a}: ${Math.round((50 * wins) / GAMES)}%`);
      if (b - a >= 9) expect(wins / (GAMES * 2)).toBeGreaterThan(0.6);
    }
  });

  it("alone: the record grows with skill", () => {
    const mid = (lv: BotLevel, minutes: Minutes) => {
      const v = Array.from({ length: GAMES * 2 }, (_, g) => totalOf(playBots([lv], 9000 + g * 7, minutes), 0)).sort((x, y) => x - y);
      say(`solo ${minutes}m Lv${lv}: median ${(v[v.length >> 1] / 10).toFixed(1)} max ${(v[v.length - 1] / 10).toFixed(1)}`);
      return v[v.length >> 1];
    };
    const low = mid(1, 4);
    for (const m of [3, 4, 6] as Minutes[]) mid(5, m);
    expect(mid(10, 4)).toBeGreaterThan(low);
  });
});
