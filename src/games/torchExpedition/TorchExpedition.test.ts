import { describe, expect, it } from "vitest";
import { BIOMES, CARDS, CLASSES, CLASS_IDS, ENEMIES, EVENTS, RELIC_IDS, TUNING } from "./content";
import { applyAction, cardText, computeRankings, seatPending, startGame, stageDurationMs, tallyVotes, torchbearer, type EnemyState, type EngineAction, type GameState } from "./engine";
import { chooseBotAction } from "./bot";
import { playOut } from "./selfPlay";
import { torchExpeditionStats } from "./stats";

function act(s: GameState, a: EngineAction): GameState {
  const n = applyAction(s, a);
  expect(n, JSON.stringify(a)).not.toBe(s);
  return n;
}

/** n명이 영웅을 고르고 첫 방(전투 문)에 들어간 상태. */
function intoCombat(n: number, seed = 7): GameState {
  let s = startGame(n, seed);
  for (let seat = 0; seat < n; seat++) s = act(s, { type: "PICK", seat, cls: CLASS_IDS[seat] });
  const door = s.doors[0].indexOf("combat");
  for (let seat = 0; seat < n; seat++) s = act(s, { type: "VOTE", seat, stage: s.stage, choice: door });
  expect(s.phase).toBe("combat");
  return s;
}

function dummy(over: Partial<EnemyState> = {}): EnemyState {
  return { uid: 900, id: "slime", hp: 50, maxHp: 50, block: 0, str: 0, weak: 0, vuln: 0, burn: 0, stun: false, moveIdx: 0, intent: { move: 0, target: 0 }, atkMul: 1, allMul: 1, ...over };
}

/** 손패를 지정 카드로 바꾼다. */
function giveHand(s: GameState, seat: number, ids: string[]): GameState {
  const c = structuredClone(s);
  c.combat!.heroes[seat].hand = ids.map((id, i) => ({ uid: 5000 + seat * 20 + i, id, up: false }));
  c.combat!.heroes[seat].energy = 3;
  return c;
}

describe("횃불 원정대 — 데이터", () => {
  it("모든 카드에 설명이 있고, 직업마다 시작 덱 10장·보상 카드가 있다", () => {
    for (const d of Object.values(CARDS)) {
      expect(cardText({ uid: 1, id: d.id, up: false }).length).toBeGreaterThan(2);
      expect(cardText({ uid: 1, id: d.id, up: true }).length).toBeGreaterThan(2);
    }
    for (const id of CLASS_IDS) {
      expect(CLASSES[id].starter).toHaveLength(10);
      for (const c of CLASSES[id].starter) expect(CARDS[c]?.cls).toBe(id);
      expect(Object.values(CARDS).filter((d) => d.cls === id && d.rarity === "common").length).toBeGreaterThanOrEqual(6);
      expect(Object.values(CARDS).filter((d) => d.cls === id && d.rarity === "rare").length).toBeGreaterThanOrEqual(3);
    }
  });
  it("층의 적·소환 대상이 모두 정의돼 있다", () => {
    for (const b of BIOMES) for (const id of [...b.normals.flat(), ...b.elites, b.guardian]) expect(ENEMIES[id], id).toBeDefined();
    for (const e of Object.values(ENEMIES)) for (const m of e.moves) if (m.summon) expect(ENEMIES[m.summon]).toBeDefined();
    expect(EVENTS.every((e) => e.options.length === 2)).toBe(true);
    expect(RELIC_IDS.length).toBeGreaterThanOrEqual(10);
  });
});

describe("횃불 원정대 — 진행", () => {
  it("영웅은 먼저 고른 사람이 임자, 모두 고르면 1층 지도", () => {
    let s = startGame(2, 1);
    expect(s.phase).toBe("pick");
    s = act(s, { type: "PICK", seat: 0, cls: "mage" });
    expect(applyAction(s, { type: "PICK", seat: 1, cls: "mage" })).toBe(s);
    s = act(s, { type: "PICK", seat: 1, cls: "knight" });
    expect(s.phase).toBe("map");
    expect(s.doors).toHaveLength(5);
    expect(s.doors[4]).toEqual(["guardian"]);
    expect(s.doors[3]).toContain("campfire");
    expect(s.doors[0]).toContain("combat");
    expect(s.heroes[1].deck).toHaveLength(10);
    expect(s.heroes[1].hp).toBe(CLASSES.knight.hp);
  });

  it("투표: 다수결, 동점이면 횃불잡이 표", () => {
    let s = startGame(4, 3);
    for (let seat = 0; seat < 4; seat++) s = act(s, { type: "PICK", seat, cls: CLASS_IDS[seat] });
    const tb = torchbearer(s);
    const votes = [0, 0, 1, 1];
    const t = structuredClone(s);
    t.votes = votes.map((v, i) => (i === tb ? 1 : v));
    t.votes[(tb + 1) % 4] = 0;
    t.votes[(tb + 2) % 4] = 0;
    t.votes[(tb + 3) % 4] = 1;
    expect(tallyVotes(t)).toBe(1);
  });

  it("방에 들어가면 횃불 1이 타고, 횃불이 없으면 어둠(HP −4, 적 힘 +2)", () => {
    let s = startGame(1, 5);
    s = act(s, { type: "PICK", seat: 0, cls: "knight" });
    const torch = s.torch;
    const door = s.doors[0].indexOf("combat");
    const dark = structuredClone(s);
    dark.torch = 0;
    s = act(s, { type: "VOTE", seat: 0, stage: s.stage, choice: door });
    expect(s.torch).toBe(torch - 1);
    const d = act(dark, { type: "VOTE", seat: 0, stage: dark.stage, choice: door });
    expect(d.heroes[0].hp).toBe(CLASSES.knight.hp - TUNING.darkHpLoss);
    expect(d.combat!.dark).toBe(true);
    expect(d.combat!.enemies.every((e) => e.str >= TUNING.darkEnemyStr)).toBe(true);
  });
});

describe("횃불 원정대 — 전투", () => {
  it("카드를 내면 에너지를 쓰고 피해가 들어가며 버린 카드로 간다", () => {
    let s = intoCombat(1);
    s = structuredClone(s);
    s.combat!.enemies = [dummy()];
    s = giveHand(s, 0, ["k_strike", "k_strike", "k_strike", "k_wall"]);
    s = act(s, { type: "PLAY", seat: 0, uid: 5000, target: 900 });
    expect(s.combat!.enemies[0].hp).toBe(44);
    expect(s.combat!.heroes[0].energy).toBe(2);
    expect(s.combat!.heroes[0].discard.some((c) => c.uid === 5000)).toBe(true);
    // 에너지 2로 2코스트 OK, 그다음 1코스트는 불가
    s = act(s, { type: "PLAY", seat: 0, uid: 5003 });
    expect(s.combat!.heroes[0].block).toBe(14);
    expect(applyAction(s, { type: "PLAY", seat: 0, uid: 5001, target: 900 })).toBe(s);
  });

  it("취약 ×1.5, 약화 ×0.75, 힘은 더해진다", () => {
    let s = structuredClone(intoCombat(1));
    s.combat!.enemies = [dummy({ vuln: 1 })];
    s = giveHand(s, 0, ["k_strike", "k_strike"]);
    s.combat!.heroes[0].str = 2;
    s = act(s, { type: "PLAY", seat: 0, uid: 5000, target: 900 });
    expect(s.combat!.enemies[0].hp).toBe(50 - 12); // (6+2)*1.5
    s = structuredClone(s);
    s.combat!.heroes[0].weak = 1;
    s.combat!.enemies[0].vuln = 0;
    s = act(s, { type: "PLAY", seat: 0, uid: 5001, target: 900 });
    expect(s.combat!.enemies[0].hp).toBe(38 - 6); // floor(8*0.75)
  });

  it("모두 턴을 마치면 적이 예고대로 행동 — 도발이 공격을 끌어온다", () => {
    let s = structuredClone(intoCombat(2));
    s.combat!.enemies = [dummy({ intent: { move: 0, target: 1 } })]; // 몸통 박치기 6 → 1번
    s = giveHand(s, 0, ["k_taunt"]);
    s = act(s, { type: "PLAY", seat: 0, uid: 5000 });
    const hp0 = s.heroes[0].hp;
    const hp1 = s.heroes[1].hp;
    s = act(s, { type: "END_TURN", seat: 0, round: 1 });
    expect(s.combat!.round).toBe(1);
    s = act(s, { type: "END_TURN", seat: 1, round: 1 });
    expect(s.combat!.round).toBe(2);
    expect(s.heroes[1].hp).toBe(hp1);
    expect(s.heroes[0].hp).toBe(hp0); // 방어 8이 6을 막음
    expect(s.combat!.heroes[0].hand.length).toBe(TUNING.handSize);
    expect(s.combat!.heroes[0].block).toBe(0);
  });

  it("화상은 적 차례 시작에 피해 주고 1 줄어든다", () => {
    let s = structuredClone(intoCombat(1));
    s.combat!.enemies = [dummy({ burn: 5 })];
    s = act(s, { type: "END_TURN", seat: 0, round: 1 });
    expect(s.combat!.enemies[0].hp).toBe(45);
    expect(s.combat!.enemies[0].burn).toBe(4);
  });

  it("모두 쓰러지면 원정 실패", () => {
    let s = structuredClone(intoCombat(1));
    s.heroes[0].hp = 3;
    s.combat!.enemies = [dummy({ intent: { move: 0, target: 0 } })];
    s = act(s, { type: "END_TURN", seat: 0, round: 1 });
    expect(s.phase).toBe("ended");
    expect(s.outcome?.won).toBe(false);
    expect(computeRankings(s).every((r) => r.rank === 2)).toBe(true);
  });

  it("이기면 쓰러진 동료가 일어나고(횃불 −1) 카드 보상 단계", () => {
    let s = structuredClone(intoCombat(2));
    s.combat!.enemies = [dummy({ hp: 3 })];
    s.combat!.heroes[1].down = true;
    s.combat!.heroes[1].ended = true;
    s.heroes[1].hp = 0;
    const torch = s.torch;
    s = giveHand(s, 0, ["k_strike"]);
    s = act(s, { type: "PLAY", seat: 0, uid: 5000, target: 900 });
    expect(s.phase).toBe("reward");
    expect(s.heroes[1].hp).toBe(Math.round(s.heroes[1].maxHp * TUNING.reviveFrac));
    expect(s.torch).toBe(torch - 1);
    expect(s.offers[0]).toHaveLength(3);
    const before = s.heroes[0].deck.length;
    s = act(s, { type: "REWARD", seat: 0, stage: s.stage, pick: 0 });
    s = act(s, { type: "REWARD", seat: 1, stage: s.stage, pick: -1 });
    expect(s.phase).toBe("map");
    expect(s.step).toBe(1);
    expect(s.heroes[0].deck.length).toBe(before + 1);
  });

  it("전투 시간 초과는 남은 영웅의 턴을 끝내지만 사람의 무응답으로 세지 않는다", () => {
    let s = intoCombat(2);
    s = act(s, { type: "TIMEOUT", stage: s.stage });
    expect(s.idleStreak).toEqual([0, 0]);
    expect(s.combat?.round ?? 99).not.toBe(1);
    expect(stageDurationMs(s)).toBeGreaterThan(0);
  });

  it("부활은 쓰러진 동료를 전투 중에 일으킨다", () => {
    let s = structuredClone(intoCombat(2));
    s.combat!.enemies = [dummy()];
    s.combat!.heroes[0].down = true;
    s.combat!.heroes[0].ended = true;
    s.heroes[0].hp = 0;
    s = giveHand(s, 1, ["c_revive"]);
    s = act(s, { type: "PLAY", seat: 1, uid: 5020, target: 0 });
    expect(s.combat!.heroes[0].down).toBe(false);
    expect(s.heroes[0].hp).toBe(15);
  });
});

describe("횃불 원정대 — 모닥불·상점", () => {
  it("연마는 카드를 강화하고, 모두 고르면 지도로", () => {
    let s = startGame(1, 11);
    s = act(s, { type: "PICK", seat: 0, cls: "mage" });
    const t = structuredClone(s);
    t.phase = "campfire";
    t.camp = [null];
    const uid = t.heroes[0].deck[0].uid;
    const n = act(t, { type: "CAMP", seat: 0, stage: t.stage, choice: "smith", uid });
    expect(n.heroes[0].deck[0].up).toBe(true);
    expect(n.phase).toBe("map");
  });
});

describe("횃불 원정대 — 셀프 플레이", () => {
  it("1~4명 봇 판이 끝까지 진행되고 같은 시드는 같은 결과", () => {
    for (const n of [1, 2, 3, 4]) {
      const a = playOut(Array(n).fill(8), 100 + n);
      expect(a.state.phase).toBe("ended");
      const b = playOut(Array(n).fill(8), 100 + n);
      expect(b.state.roomsEntered).toBe(a.state.roomsEntered);
      expect(b.state.outcome).toEqual(a.state.outcome);
      const st = torchExpeditionStats(a.state, 0);
      expect(st.cardsPlayed).toBeGreaterThan(0);
    }
  }, 60_000);

  it("2층 원정은 2층 끝 보스로 끝난다", () => {
    const { state } = playOut([8, 8], 321, { length: "short" });
    expect(state.floorPlan).toHaveLength(2);
    expect(state.outcome!.floor).toBeLessThanOrEqual(2);
  }, 30_000);

  it("봇은 할 일이 있는 좌석에서만 행동한다", () => {
    const s = intoCombat(2);
    expect(seatPending(s, 0)).toBe(true);
    const a = chooseBotAction(s, 0, 5);
    expect(a && "seat" in a && a.seat).toBe(0);
  });
});
