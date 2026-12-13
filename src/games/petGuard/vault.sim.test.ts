import { describe, expect, it } from "vitest";
import { scenarioById } from "./scenarios";
import { layoutCost, roundScore, runSim, type Piece, type Scenario } from "./sim";
import { designVaultLayout } from "./bot";
import { roundSeed, startGame, SURVIVE_PTS, VAULT_START, vaultPoints } from "./engine";

/**
 * 🏦 금고 모드 self-play behind rulebook §9: a planning Lv.8 bot beats a
 * Lv.3 one, and hoarding the whole vault (build nothing) loses clearly —
 * leftover coins are worth half a point, so they never beat surviving.
 */
type Policy = (sc: Scenario, rs: number, bs: number, wallet: number, up: Scenario[]) => Piece[];

function play(policy: Policy, games: number): number {
  let total = 0;
  for (let g = 0; g < games; g++) {
    const st = startGame(4, 7000 + g * 131, "vault");
    let wallet = VAULT_START;
    for (let r = 0; r < 6; r++) {
      const sc = scenarioById(st.scenarios[r]);
      const rs = roundSeed(st, r);
      const lay = policy(sc, rs, rs ^ (g + 5), wallet, st.scenarios.slice(r + 1).map(scenarioById));
      const spent = layoutCost(lay);
      wallet -= spent;
      const o = runSim(sc, lay, (g + r) % 6, rs);
      total += o.survived ? SURVIVE_PTS : roundScore(sc, o, spent);
    }
    total += vaultPoints(wallet);
  }
  return total / games;
}

describe("pet guard vault mode balance", () => {
  it("planning beats a weak bot and hoarding", () => {
    const games = 6;
    const smart = play((sc, rs, bs, w, up) => designVaultLayout(sc, 8, rs, bs, w, up), games);
    const weak = play((sc, rs, bs, w, up) => designVaultLayout(sc, 3, rs, bs, w, up), games);
    const hoard = play(() => [], games);
    expect(smart).toBeGreaterThan(weak);
    expect(smart).toBeGreaterThan(hoard * 1.4);
  }, 180_000);

  it("a bot never overspends its vault", () => {
    const st = startGame(2, 4242, "vault");
    let wallet = 9;
    for (let r = 0; r < 6; r++) {
      const sc = scenarioById(st.scenarios[r]);
      const lay = designVaultLayout(sc, 10, roundSeed(st, r), r + 1, wallet, st.scenarios.slice(r + 1).map(scenarioById));
      expect(layoutCost(lay)).toBeLessThanOrEqual(wallet);
      wallet -= layoutCost(lay);
    }
  }, 120_000);
});
