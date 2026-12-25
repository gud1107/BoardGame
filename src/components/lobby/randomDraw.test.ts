import { describe, expect, it } from "vitest";
import { GAME_REGISTRY } from "@/games/registry";
import { PLAYER_FILTERS } from "@/constants/playerFilters";
import { RECENT_AVOID, drawGame, pushRecent } from "./randomDraw";

/** Deterministic PRNG so the measurement is stable. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const two = PLAYER_FILTERS.find((f) => f.label === "2인")!;
const pool = GAME_REGISTRY.filter((g) => g.playable && two.test(g.players.min, g.players.max));

function repeatRate(draw: (recent: string[]) => string, n = 3000): number {
  let recent: string[] = [];
  let repeats = 0;
  for (let i = 0; i < n; i++) {
    const id = draw(recent);
    if (recent.slice(-RECENT_AVOID).includes(id)) repeats++;
    recent = pushRecent(recent, id);
  }
  return repeats / n;
}

describe("drawGame recent-avoid", () => {
  it("never repeats any of the last 5 picks in the 2인 pool", () => {
    const rand = mulberry32(7);
    const rate = repeatRate((recent) => drawGame(pool, two.range, recent, rand)!.id);
    expect(rate).toBe(0);
  });

  it("measured: old rule (avoid only the last pick) vs new", () => {
    const rand = mulberry32(7);
    const old = repeatRate((recent) => drawGame(pool, two.range, recent.slice(-1), rand)!.id);
    console.log(`2인 pool ${pool.length}: "seen in last 5" ${(old * 100).toFixed(1)}% → 0%`);
    expect(old).toBeGreaterThan(0);
  });

  it("still favors well-fitting games over the long run", () => {
    const rand = mulberry32(11);
    let recent: string[] = [];
    let dedicated = 0;
    const n = 3000;
    for (let i = 0; i < n; i++) {
      const g = drawGame(pool, two.range, recent, rand)!;
      if (g.players.min === 2 && g.players.max === 2) dedicated++;
      recent = pushRecent(recent, g.id);
    }
    const flat = pool.filter((g) => g.players.min === 2 && g.players.max === 2).length / pool.length;
    console.log(`2인-only share with recent-avoid: ${((dedicated / n) * 100).toFixed(0)}% (flat ${(flat * 100).toFixed(0)}%)`);
    expect(dedicated / n).toBeGreaterThan(flat * 1.8);
  });

  it("small pools shrink the window but keep drawing, never the same game twice in a row", () => {
    const tiny = pool.slice(0, 2);
    const rand = mulberry32(3);
    let recent: string[] = [];
    for (let i = 0; i < 20; i++) {
      const g = drawGame(tiny, two.range, recent, rand)!;
      expect(g).toBeDefined();
      if (recent.length) expect(g.id).not.toBe(recent[recent.length - 1]);
      recent = pushRecent(recent, g.id);
    }
    expect(drawGame(pool.slice(0, 1), two.range, [pool[0].id])!.id).toBe(pool[0].id);
    expect(drawGame([], two.range, [])).toBeUndefined();
  });

  it("measured per filter: old vs new repeat-within-5 rate", () => {
    const rows: string[] = [];
    for (const f of PLAYER_FILTERS.filter((x) => x.range)) {
      const full = GAME_REGISTRY.filter((g) => g.playable && f.test(g.players.min, g.players.max));
      const narrow = full.filter((g) => g.genres?.includes("brain"));
      for (const [name, p] of [[f.label, full], [`${f.label}+머리싸움`, narrow]] as const) {
        if (p.length < 2) continue;
        const r1 = mulberry32(5);
        const r2 = mulberry32(5);
        const old = repeatRate((recent) => drawGame(p, f.range, recent.slice(-1), r1)!.id, 2000);
        const now = repeatRate((recent) => drawGame(p, f.range, recent, r2)!.id, 2000);
        rows.push(`${name} (${p.length}개): ${(old * 100).toFixed(0)}% → ${(now * 100).toFixed(0)}%`);
        if (p.length >= RECENT_AVOID + 3) expect(now).toBe(0);
      }
    }
    console.log(rows.join("\n"));
  });
});
