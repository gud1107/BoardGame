import { describe, expect, it } from "vitest";
import { CARDS, CLASS_IDS } from "./content";
import { applyAction, canPlay, seatPending, startGame, type EnemyState, type GameState } from "./engine";
import { chooseBotAction } from "./bot";
import { FIRST_TIPS, guideOf, previewDamage, threatOf } from "./guide";

const NAMES = { 0: "가", 1: "나", 2: "다", 3: "라" };

function dummy(over: Partial<EnemyState> = {}): EnemyState {
  return { uid: 900, id: "slime", hp: 50, maxHp: 50, block: 0, str: 0, weak: 0, vuln: 0, burn: 0, stun: false, moveIdx: 0, intent: { move: 0, target: 0 }, atkMul: 1, allMul: 1, ...over };
}

/** n명이 첫 전투에 들어가 적 하나(이끼 슬라임, 몸통 박치기 6 → 0번)와 정해진 손패로 마주 선 상태. */
function fight(n: number, hand: string[], enemy: Partial<EnemyState> = {}): GameState {
  let s = startGame(n, 7);
  for (let seat = 0; seat < n; seat++) s = applyAction(s, { type: "PICK", seat, cls: CLASS_IDS[seat] });
  const door = s.doors[0].indexOf("combat");
  for (let seat = 0; seat < n; seat++) s = applyAction(s, { type: "VOTE", seat, stage: s.stage, choice: door });
  const c = structuredClone(s);
  c.combat!.enemies = [dummy(enemy)];
  c.combat!.heroes[0].hand = hand.map((id, i) => ({ uid: 5000 + i, id, up: false }));
  c.combat!.heroes[0].energy = 3;
  return c;
}

describe("횃불 원정대 — 길잡이", () => {
  it("예상 피해가 실제로 적 차례에 받는 피해와 같다", () => {
    let s = fight(1, ["k_guard"]);
    s = applyAction(s, { type: "PLAY", seat: 0, uid: 5000 });
    const threat = threatOf(s)[0];
    const before = s.heroes[0].hp;
    const after = applyAction(s, { type: "END_TURN", seat: 0, round: 1 });
    expect(threat).toBe(1); // 6 − 방어 5
    expect(before - after.heroes[0].hp).toBe(threat);
  });

  it("미리보기 숫자가 실제로 깎이는 체력과 같다 (취약 · 방어 포함)", () => {
    const s = fight(1, ["k_strike"], { vuln: 1, block: 2 });
    const shown = previewDamage(s, 0, 5000, s.combat!.enemies[0]);
    const after = applyAction(s, { type: "PLAY", seat: 0, uid: 5000, target: 900 });
    expect(shown).toBe(7); // 6×1.5 − 2
    expect(50 - after.combat!.enemies[0].hp).toBe(shown);
  });

  it("쓰러뜨릴 수 있으면 공격을, 맞을 차례면 방어를, 낼 카드가 없으면 턴 종료를 권한다", () => {
    const kill = guideOf(fight(1, ["k_guard", "k_strike"], { hp: 5 }), 0, NAMES, null)!;
    expect(kill.cards).toEqual([5001]);
    const guard = guideOf(fight(1, ["k_strike", "k_guard"]), 0, NAMES, null)!;
    expect(guard.cards).toEqual([5001]);
    const empty = guideOf(fight(1, []), 0, NAMES, null)!;
    expect(empty.endTurn).toBe(true);
  });

  it("원정 내내: 내가 할 일이 남았으면 늘 안내가 있고, 추천은 실제로 고를 수 있는 것뿐이다", () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 8; seed++) {
      const n = (seed % 4) + 1;
      let s = startGame(n, seed);
      for (let i = 0; i < 2500 && s.phase !== "ended"; i++) {
        seen.add(s.phase);
        const g = guideOf(s, 0, NAMES, null);
        expect(g, s.phase).not.toBeNull();
        if (!seatPending(s, 0)) {
          expect(g!.tone, `${s.phase}: ${g!.title}`).toBe("wait");
        } else if (s.phase === "combat") {
          const c = s.combat!;
          expect(g!.cards.length > 0 || g!.endTurn).toBe(true);
          for (const uid of g!.cards) {
            const card = c.heroes[0].hand.find((x) => x.uid === uid)!;
            const target = CARDS[card.id].target;
            const targets = target === "enemy" ? c.enemies.filter((e) => e.hp > 0).map((e) => e.uid) : target === "ally" || target === "downed" ? c.heroes.map((_, k) => k) : [undefined];
            expect(targets.some((t) => canPlay(s, 0, uid, t)), `${s.phase} ${card.id}`).toBe(true);
          }
        } else if (s.phase === "map") {
          for (const p of g!.picks) expect(s.doors[s.step][p as number]).toBeDefined();
        } else if (s.phase === "pick") {
          for (const p of g!.picks) expect(s.heroes.some((h) => h.cls === p)).toBe(false);
        }
        const seat = s.heroes.findIndex((_, k) => seatPending(s, k));
        // 봇은 사건 문을 거의 고르지 않아서, 나오면 일부러 들어가 본다
        const event = s.phase === "map" ? s.doors[s.step].indexOf("event") : -1;
        const a = seat < 0 ? null : event >= 0 ? ({ type: "VOTE", seat, stage: s.stage, choice: event } as const) : chooseBotAction(s, seat, 8);
        if (!a) break;
        s = applyAction(s, a);
      }
    }
    for (const p of ["pick", "map", "combat", "reward", "relic", "event", "campfire", "shop"]) expect(seen, p).toContain(p);
  });

  it("결과를 뺀 모든 단계에 처음 한 번 보여 줄 설명이 있다", () => {
    for (const p of ["pick", "map", "combat", "reward", "relic", "event", "campfire", "shop"] as const) expect(FIRST_TIPS[p]?.lines.length, p).toBeGreaterThan(0);
  });
});
