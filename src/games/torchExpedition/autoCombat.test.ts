import { describe, expect, it } from "vitest";
import { HERO_AI_LEVEL, chooseBotAction, nextFighter } from "./bot";
import { CLASS_IDS } from "./content";
import { COMBAT_GUARD_MS, applyAction, seatPending, startGame, type GameState } from "./engine";
import { fighterDelayMs, fxTimes } from "./pacing";

/** n명이 첫 문의 전투에 막 들어간 상태. */
function intoCombat(n: number, seed = 7): GameState {
  let s = startGame(n, seed);
  for (let seat = 0; seat < n; seat++) s = applyAction(s, { type: "PICK", seat, cls: CLASS_IDS[seat] });
  const door = s.doors[0].indexOf("combat");
  for (let seat = 0; seat < n; seat++) s = applyAction(s, { type: "VOTE", seat, stage: s.stage, choice: door });
  expect(s.phase).toBe("combat");
  return s;
}
/** 방 화면과 같은 방식으로 전투 한 걸음. */
function step(s: GameState): GameState {
  const seat = nextFighter(s)!;
  const next = applyAction(s, chooseBotAction(s, seat, HERO_AI_LEVEL)!);
  expect(next).not.toBe(s);
  return next;
}

describe("횃불 원정대 — 스스로 싸우는 전투", () => {
  it("아무도 조작하지 않아도 전투가 끝까지 간다 (1~4명)", () => {
    for (let n = 1; n <= 4; n++) {
      for (let seed = 1; seed <= 5; seed++) {
        let s = intoCombat(n, seed);
        for (let i = 0; i < 600 && s.phase === "combat"; i++) s = step(s);
        expect(s.phase, `${n}명 seed ${seed}`).not.toBe("combat");
      }
    }
  });

  it("영웅들이 번갈아 싸운다 — 한 명이 다 낼 때까지 나머지가 서 있지 않는다", () => {
    let s = intoCombat(3);
    const order: number[] = [];
    for (let i = 0; i < 3; i++) {
      order.push(nextFighter(s)!);
      s = step(s);
    }
    expect(new Set(order).size).toBeGreaterThan(1);
  });

  it("쓰러지거나 턴을 마친 영웅은 고르지 않고, 전투 밖에서는 아무도 고르지 않는다", () => {
    const s = structuredClone(intoCombat(2));
    s.combat!.heroes[0].down = true;
    expect(nextFighter(s)).toBe(1);
    s.combat!.heroes[1].ended = true;
    expect(nextFighter(s)).toBeNull();
    expect(nextFighter(startGame(2, 1))).toBeNull();
  });

  it("영웅이 스스로 싸워도 자리를 비운 사람의 무응답 기록은 지워지지 않는다", () => {
    let s = structuredClone(intoCombat(2));
    s.idleStreak = [1, 0];
    for (let i = 0; i < 12 && s.phase === "combat"; i++) s = step(s);
    expect(s.idleStreak[0]).toBe(1);
  });

  it("적 차례 연출이 다 보인 뒤에 영웅이 움직이고, 한 라운드가 안전장치 시간을 넘지 않는다", () => {
    for (let seed = 1; seed <= 6; seed++) {
      let s = intoCombat(4, seed);
      let round = s.combat!.round;
      let spent = 0;
      let longest = 0;
      for (let i = 0; i < 600 && s.phase === "combat"; i++) {
        const delay = fighterDelayMs(s);
        if (s.fx.some((f) => f.t === "enemyTurn")) expect(delay).toBeGreaterThan(Math.max(...fxTimes(s.fx)));
        if (s.combat!.round !== round) {
          round = s.combat!.round;
          spent = 0;
        }
        spent += delay + 200;
        longest = Math.max(longest, spent);
        s = step(s);
      }
      expect(longest).toBeLessThan(COMBAT_GUARD_MS / 2);
    }
  });

  it("전투가 끝나면 선택은 다시 사람 몫이다", () => {
    let s = intoCombat(2, 3);
    for (let i = 0; i < 600 && s.phase === "combat"; i++) s = step(s);
    expect(s.phase).toBe("reward");
    expect(nextFighter(s)).toBeNull();
    expect(seatPending(s, 0) && seatPending(s, 1)).toBe(true);
  });
});
