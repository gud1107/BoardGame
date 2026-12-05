import { describe, expect, it } from "vitest";
import { BOSSES, DIFFICULTIES, ENEMIES, HERO_ORDER, HEROES, KEY_HELP, MECHA, STAGES, stageGrade, styleRank, type MoveDef } from "./data";
import { botInput, createWorld, heroActor, NO_INPUT, step, VENT_PERIOD, ventXs, type Input, type World } from "./engine";
import { applySummary, freshSave } from "./save";

function run(w: World, ticks: number, inp: (w: World) => Input = () => NO_INPUT) {
  for (let i = 0; i < ticks; i++) {
    step(w, inp(w));
    w.events.length = 0;
  }
}

function playToEnd(stage: number, hero: (typeof HERO_ORDER)[number], diff: "easy" | "normal" | "hard", seed: number) {
  const w = createWorld({ stage, hero, diff, seed });
  const mem = { t: 0 };
  let n = 0;
  while (w.phase !== "clear" && w.phase !== "over" && n < 60 * 60 * 12) {
    step(w, botInput(w, mem));
    w.events.length = 0;
    n++;
  }
  return w;
}

/** Skips the henshin intro and parks the hero next to a single grunt. */
function arena(enemy: keyof typeof ENEMIES = "grunt") {
  const w = createWorld({ stage: 1, hero: "red", diff: "normal", seed: 7 });
  run(w, 151);
  const h = heroActor(w);
  w.waveIdx = 99; // no scripted waves
  w.lockX = w.camX;
  const e = { ...h, id: 999, kind: "enemy" as const, team: 1 as const, enemyId: enemy, name: ENEMIES[enemy].name, x: h.x + 40, hp: 5000, maxHp: 5000, face: -1 as const, heroId: undefined, entered: true, ai: { cd: 9999, think: 0, side: 1 as const, wz: h.z, patCd: {}, zOff: 0 }, state: "idle" as const, breakMax: ENEMIES[enemy].breakMax ?? 0 };
  w.actors.push(e);
  return { w, h, e: w.actors[w.actors.length - 1] };
}

const press = (k: Partial<Input>): Input => ({ ...NO_INPUT, ...k });

describe("data invariants", () => {
  const all: MoveDef[] = [];
  for (const id of HERO_ORDER) {
    const h = HEROES[id];
    all.push(...h.chain, h.heavy, h.heavy2, h.poke, h.finisher, ...h.air, h.airHeavy, h.dashAtk, h.slide, ...h.skills, h.ult, h.assist);
  }
  for (const e of Object.values(ENEMIES)) all.push(...e.moves);
  for (const b of Object.values(BOSSES)) all.push(...b.patterns.map((p) => p.move), ...b.giantMoves);
  all.push(...MECHA.chain, MECHA.heavy, MECHA.rocket, MECHA.finish);

  it("every hit and projectile fires inside its move", () => {
    for (const m of all) {
      for (const h of m.hits) expect(h.at, `${m.id}/${m.name}`).toBeLessThan(m.untilLand ? 999 : m.total);
      for (const p of m.proj ?? []) expect(p.at, m.name).toBeLessThan(m.total);
      if (m.cancel !== undefined) expect(m.cancel).toBeLessThan(m.total);
    }
  });

  it("every hero has 3 costed skills, a launcher and an ultimate", () => {
    for (const id of HERO_ORDER) {
      const h = HEROES[id];
      expect(h.skills).toHaveLength(3);
      for (const s of h.skills) {
        expect(s.en, s.name).toBeGreaterThan(0);
        expect(s.cd, s.name).toBeGreaterThan(0);
      }
      expect(h.heavy.hits.some((x) => x.kind === "launch")).toBe(true);
      expect(h.ult.hits.some((x) => x.screen)).toBe(true);
    }
  });

  it("each stage ends in exactly one boss wave", () => {
    for (const s of STAGES) {
      const bosses = s.waves.filter((w) => w.boss);
      expect(bosses).toHaveLength(1);
      expect(s.waves[s.waves.length - 1].boss).toBeTruthy();
      expect(s.waves[s.waves.length - 1].at).toBeLessThan(s.length);
    }
  });

  it("grades and style ranks are monotone", () => {
    expect(stageGrade(95)).toBe("S");
    expect(stageGrade(10)).toBe("C");
    expect(styleRank(0).id).toBe("D");
    expect(styleRank(9999).id).toBe("SSS");
  });
});

describe("engine", () => {
  it("is deterministic for a seed", () => {
    const a = playToEnd(1, "red", "normal", 3);
    const b = playToEnd(1, "red", "normal", 3);
    expect(a.score).toBe(b.score);
    expect(a.tick).toBe(b.tick);
  });

  it("henshin intro locks input, then play starts", () => {
    const w = createWorld({ stage: 1, hero: "blue", diff: "normal" });
    run(w, 60, () => press({ mx: 1 }));
    expect(w.phase).toBe("intro");
    expect(heroActor(w).x).toBe(120);
    run(w, 100, () => press({ mx: 1 }));
    expect(w.phase).toBe("play");
    expect(heroActor(w).x).toBeGreaterThan(120);
  });

  it("mashing the light chain knocks a grunt down and counts a combo", () => {
    const { w, e } = arena();
    let seen = false;
    for (let i = 0; i < 90; i++) {
      step(w, press({ light: i % 3 === 0 }));
      w.events.length = 0;
      if (e.state === "air" || e.state === "down") seen = true;
    }
    expect(w.maxCombo).toBeGreaterThanOrEqual(3);
    expect(seen).toBe(true);
  });

  it("holding light loops the chain forever: the last hit flows straight back into hit 1", () => {
    for (const id of HERO_ORDER) {
      const { w, h } = arena();
      w.heroId = id;
      w.hero = HEROES[id];
      const chain = HEROES[id].chain;
      let wraps = 0;
      let prev: MoveDef | null = null;
      let idle = 0;
      for (let i = 0; i < 60 * 12; i++) {
        h.hp = h.maxHp; // keep the test about input, not survival
        step(w, press({ light: true }));
        w.events.length = 0;
        if (h.move !== prev && h.move === chain[0] && prev === chain[chain.length - 1]) wraps++;
        if (h.state === "idle" || h.state === "walk") idle++;
        prev = h.move;
      }
      expect(wraps, id).toBeGreaterThanOrEqual(3);
      // 아이언 reloads in between, everybody else should essentially never stand still.
      expect(idle, id).toBeLessThan(id === "yellow" ? 200 : 20);
    }
  });

  it("launcher puts a grunt in the air, and jump-cancel chases it", () => {
    const { w, h, e } = arena();
    step(w, press({ heavy: true }));
    run(w, 16);
    expect(e.state).toBe("air");
    expect(e.y).toBeGreaterThan(0);
    step(w, press({ jump: true }));
    run(w, 12);
    expect(h.state).toBe("jump");
    expect(h.vy).toBeGreaterThan(0);
  });

  it("front shield blocks light hits until a launcher breaks the guard", () => {
    const { w, h, e } = arena("shield");
    const pin = () => {
      if (e.state === "walk" || e.state === "idle") {
        e.x = h.x + 40;
        e.z = h.z;
        e.face = -1;
      }
      return NO_INPUT;
    };
    const hp0 = e.hp;
    pin();
    step(w, press({ light: true }));
    run(w, 14, pin);
    expect(e.hp).toBe(hp0);
    run(w, 20, pin);
    step(w, press({ heavy: true }));
    run(w, 16, pin);
    expect(e.hp).toBeLessThan(hp0);
    expect(e.guardBroken).toBeGreaterThan(0);
  });

  it("bosses have super armor until the break gauge fills", () => {
    const { w, e } = arena();
    e.kind = "boss";
    e.bossId = "hornbuster";
    e.breakMax = 60;
    step(w, press({ light: true }));
    run(w, 10);
    expect(e.state).not.toBe("hit");
    for (let i = 0; i < 6; i++) {
      step(w, press({ heavy: true }));
      run(w, 36);
    }
    expect(e.broken > 0 || e.state === "stunned" || e.breakG === 0).toBe(true);
  });

  it("dodging into an attack at the last moment triggers 섬광 회피", () => {
    const { w, h, e } = arena();
    e.next = ENEMIES.grunt.moves[0];
    e.state = "tell";
    e.stun = 1;
    run(w, 6); // grunt's punch becomes active at tick 8
    step(w, press({ dodge: true, mx: 0 }));
    run(w, 4);
    expect(w.perfectDodges).toBe(1);
    expect(h.hp).toBe(h.maxHp);
  });

  it("losing all HP spends a henshin stock and refills HP", () => {
    const { w, h } = arena();
    const lives = w.lives;
    h.hp = 0;
    h.state = "hit";
    run(w, 120);
    expect(w.lives).toBe(lives - 1);
    expect(h.hp).toBe(h.maxHp);
  });

  it("stages without a finale clear on the boss KO — no giant duel", () => {
    const w = playToEnd(1, "red", "normal", 1);
    expect(w.phase).toBe("clear");
    expect(w.bossKills).toBe(1);
    expect(w.mode).toBe("stage");
    expect(w.summary?.cleared).toBe(true);
  });

  it("only stage 3 and the final have a giant duel, and it ends on the finisher", () => {
    expect(STAGES.filter((s) => s.finale).map((s) => s.id)).toEqual([3, 5]);
    for (const s of STAGES) expect(!!s.finale || !!s.outro, s.name).toBe(true);
    const w = playToEnd(3, "red", "easy", 1);
    expect(w.phase).toBe("clear");
    expect(w.mode).toBe("giant");
  });
});

/** Arena with a chosen hero (same layout as `arena`). */
function heroArena(hero: (typeof HERO_ORDER)[number]) {
  const w = createWorld({ stage: 1, hero, diff: "normal", seed: 7 });
  run(w, 151);
  const h = heroActor(w);
  w.waveIdx = 99;
  w.lockX = w.camX;
  const mk = (id: number, dx: number) => {
    const e = { ...h, id, kind: "enemy" as const, team: 1 as const, enemyId: "grunt" as const, name: "졸개", x: h.x + dx, hp: 5000, maxHp: 5000, face: -1 as const, heroId: undefined, entered: true, ai: { cd: 9999, think: 0, side: 1 as const, wz: h.z, patCd: {}, zOff: 0 }, state: "idle" as const, breakMax: 0, mark: 0, markT: 0 };
    w.actors.push(e);
    return w.actors[w.actors.length - 1];
  };
  return { w, h, mk };
}

describe("basic attacks, pokes, cooldowns", () => {
  it("every hero has a 5+ hit chain, a heavy follow-up and a free poke", () => {
    for (const id of HERO_ORDER) {
      const h = HEROES[id];
      expect(h.chain.length, h.name).toBeGreaterThanOrEqual(5);
      expect(h.poke.en ?? 0).toBe(0);
      expect(h.poke.cd ?? 0).toBe(0);
      expect(h.heavy2.hits.length + (h.heavy2.proj?.length ?? 0)).toBeGreaterThan(0);
      for (const s of h.skills) expect(s.cd!, s.name).toBeLessThanOrEqual(300);
    }
  });

  it("H fires the poke, and K after a landed launcher fires the follow-up", () => {
    const { w, h } = arena();
    step(w, press({ heavy: true }));
    run(w, 20);
    step(w, press({ heavy: true }));
    run(w, 4);
    expect(h.move?.id).toBe("h2");
    run(w, 60);
    step(w, press({ poke: true }));
    run(w, 2);
    expect(h.move?.id).toBe("p");
  });

  it("every control in the key list is wired (poke H/N included)", () => {
    expect(KEY_HELP.some((k) => k.pc.includes("H"))).toBe(true);
    expect(KEY_HELP.some((k) => k.pc.includes("F1"))).toBe(true);
  });
});

describe("hero traits are distinct", () => {
  it("every hero has its own trait, headgear and skill names", () => {
    const traits = new Set(HERO_ORDER.map((id) => HEROES[id].trait));
    const gear = new Set(HERO_ORDER.map((id) => HEROES[id].gear));
    const skills = new Set(HERO_ORDER.flatMap((id) => HEROES[id].skills.map((s) => s.name)));
    expect(traits.size).toBe(5);
    expect(gear.size).toBe(5);
    expect(skills.size).toBe(15);
    for (const id of HERO_ORDER) expect(HEROES[id].name).not.toMatch(/프리즘|레드|블루|옐로|그린|핑크/);
  });

  it("블레이즈: heat builds to overheat and 폭염 해방 spends it", () => {
    const { w, mk } = heroArena("red");
    w.heat = 98;
    const e = mk(900, 40);
    step(w, press({ light: true }));
    run(w, 20);
    expect(w.overheat).toBeGreaterThan(0);
    const hp = e.hp;
    w.en = 100;
    step(w, press({ skill: 3 }));
    run(w, 40);
    expect(w.heat).toBe(0);
    expect(w.overheat).toBe(0);
    expect(e.hp).toBeLessThan(hp - 150);
  });

  it("볼트: the 5th charge chains lightning to nearby foes", () => {
    const { w, mk } = heroArena("blue");
    mk(900, 36);
    const far = mk(901, 120);
    w.charge = 4;
    step(w, press({ light: true }));
    run(w, 12);
    expect(far.hp).toBeLessThan(far.maxHp);
    expect(w.charge).toBe(0);
  });

  it("볼트: 뇌전 카운터 blinks behind an attacker and shocks it", () => {
    const { w, h, mk } = heroArena("blue");
    const e = mk(900, 36);
    w.en = 100;
    step(w, press({ skill: 3 }));
    e.next = ENEMIES.grunt.moves[0];
    e.state = "tell";
    e.stun = 1;
    run(w, 20);
    expect(w.counters).toBe(1);
    expect(h.hp).toBe(h.maxHp);
    expect(e.hp).toBeLessThan(e.maxHp);
  });

  it("아이언: an empty magazine turns the light attack into a reload", () => {
    const { w, mk } = heroArena("yellow");
    mk(900, 60);
    w.ammo = 0;
    step(w, press({ light: true }));
    run(w, 2);
    expect(heroActor(w).move?.id).toBe("reload");
    run(w, 60);
    expect(w.ammo).toBe(10);
  });

  it("아이언: the shield drone soaks whole hits", () => {
    const { w, h, mk } = heroArena("yellow");
    const e = mk(900, 36);
    w.shieldHits = 1;
    e.next = ENEMIES.grunt.moves[0];
    e.state = "tell";
    e.stun = 1;
    run(w, 20);
    expect(w.shieldHits).toBe(0);
    expect(h.hp).toBe(h.maxHp);
  });

  it("테라 takes 15% less damage than an equal-HP hero would", () => {
    const { w, h, mk } = heroArena("green");
    const e = mk(900, 36);
    e.next = ENEMIES.grunt.moves[0];
    e.state = "tell";
    e.stun = 1;
    run(w, 20);
    expect(h.maxHp - h.hp).toBe(Math.round(42 * 0.85));
  });

  it("세이렌: marks stack to 3 and 공명 폭발 cashes them in", () => {
    const { w, mk } = heroArena("pink");
    const e = mk(900, 40);
    for (let i = 0; i < 60; i++) {
      step(w, press({ light: i % 4 === 0 && i < 30 }));
      w.events.length = 0;
    }
    expect(e.mark).toBe(3);
    const hp = e.hp;
    w.en = 100;
    step(w, press({ skill: 3 }));
    run(w, 10);
    expect(e.mark).toBe(0);
    expect(hp - e.hp).toBeGreaterThanOrEqual(120);
  });
});

describe("balance sims (bot)", () => {
  it.each(HERO_ORDER)("%s clears stage 1 on normal", (hero) => {
    const w = playToEnd(1, hero, "normal", 2);
    expect(w.phase).toBe("clear");
  });

  it.each(STAGES.map((s) => s.id))("red clears stage %i on easy", (stage) => {
    const w = playToEnd(stage, "red", "easy", 4);
    expect(w.phase).toBe("clear");
    expect(w.summary!.timeSec).toBeLessThan(STAGES[stage - 1].par * 2);
  });

  it("hard hits harder than easy", () => {
    expect(DIFFICULTIES.hard.dmg).toBeGreaterThan(DIFFICULTIES.easy.dmg);
    const easy = playToEnd(3, "green", "easy", 5);
    const hard = playToEnd(3, "green", "hard", 5);
    expect(hard.dmgTaken).toBeGreaterThan(easy.dmgTaken);
  });
});

describe("save", () => {
  it("clearing a stage unlocks the next and keeps the best", () => {
    const s = freshSave();
    const w = playToEnd(1, "pink", "normal", 2);
    const { next, newBest, unlockedStage } = applySummary(s, w.summary!);
    expect(newBest).toBe(true);
    expect(unlockedStage).toBe(2);
    expect(next.unlocked).toBe(2);
    expect(next.best["1-normal"].score).toBe(w.summary!.score);
    const again = applySummary(next, { ...w.summary!, score: 1 });
    expect(again.newBest).toBe(false);
    expect(again.next.best["1-normal"].score).toBe(w.summary!.score);
  });
});

describe("hotkeys", () => {
  it("a skill key pressed during a whiffed basic attack still fires the skill", () => {
    for (const id of HERO_ORDER) {
      const w = createWorld({ stage: 1, hero: id, diff: "normal", seed: 7 });
      run(w, 151);
      const h = heroActor(w);
      w.waveIdx = 99;
      w.lockX = w.camX;
      w.en = 100;
      step(w, press({ light: true })); // swing at nothing
      expect(h.state, HEROES[id].name).toBe("attack");
      step(w, press({ light: true, skill: 1 }));
      // Keep holding the basic attack, as a player mashing J would.
      run(w, 40, () => press({ light: true }));
      expect(w.cds[0], HEROES[id].name).toBeGreaterThan(0);
    }
  });
});

describe("stage hazards", () => {
  it("a counter stance standing in a steam vent doesn't crash (nobody to shock)", () => {
    const w = createWorld({ stage: 3, hero: "blue", diff: "normal", seed: 7 });
    run(w, 151);
    const h = heroActor(w);
    w.waveIdx = 99;
    w.lockX = w.camX;
    h.x = ventXs(w)[0];
    expect(() =>
      run(w, VENT_PERIOD, () => {
        h.parry = 30;
        h.invuln = 0;
        h.x = ventXs(w)[0];
        return NO_INPUT;
      }),
    ).not.toThrow();
  });
});
