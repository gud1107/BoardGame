import { describe, expect, it } from "vitest";
import { standPoint } from "./arena";
import { botThink } from "./bot";
import { ANGRY_PENALTY, CHOP_MS, COOKER_INFO, EXTINGUISH_MS, FIRE_AFTER_MS, FIRE_PENALTY, STEP_MS, WASH_MS, sanitizeOptions, starTargets, type CookerKind } from "./data";
import { isSnap, makeSnap, stateFromSnap } from "./net";
import { computeRanks, createHost, createMatch, interactTarget, itemOf, layoutOf, plateCount, press, seatGuest, setInput, starsFor, step, type HostRuntime } from "./sim";
import { pochaPanicStatDetails } from "./stats";

/** 포장마차 대소동 규칙 단위 테스트 (룰북 §3~§10). */

function open(n = 1, seed = 11): HostRuntime {
  const seats = Array.from({ length: n }, () => ({ bot: false, level: 5 }));
  const rt = createHost(createMatch(seed, seats, { incidents: false, roles: false }));
  while (rt.state.phase !== "work") step(rt);
  rt.state.nextGuestAt = Number.POSITIVE_INFINITY; // 손님은 테스트가 직접 앉힌다
  return rt;
}

const run = (rt: HostRuntime, ms: number) => {
  for (let i = 0; i < Math.ceil(ms / STEP_MS); i++) step(rt);
};

/** 칸 앞에 서서 칸을 바라본다 */
function standAt(rt: HostRuntime, seat: number, slotId: number) {
  const L = layoutOf(rt.state);
  const sl = L.slots[slotId];
  const p = rt.state.players[seat];
  const q = standPoint(L, sl, p.x, p.z);
  p.x = q.x;
  p.z = q.z;
  p.vx = 0;
  p.vz = 0;
  p.face = Math.atan2(sl.z - p.z, sl.x - p.x);
}

function tap(rt: HostRuntime, seat: number, what: "grab" | "use" | "dash" = "grab") {
  press(rt, seat, what);
  step(rt);
}

const slotOf = (rt: HostRuntime, pred: (s: ReturnType<typeof layoutOf>["slots"][number]) => boolean) => layoutOf(rt.state).slots.find(pred)!.id;
const crate = (rt: HostRuntime, ing: string) => slotOf(rt, (s) => (s.kind === "crate" || s.kind === "ice") && s.ing === ing);
const cooker = (rt: HostRuntime, k: CookerKind) => slotOf(rt, (s) => s.kind === "cooker" && s.cooker === k);
const held = (rt: HostRuntime, seat = 0) => itemOf(rt.state, rt.state.players[seat].hold);

function fetch(rt: HostRuntime, ing: string, seat = 0) {
  standAt(rt, seat, crate(rt, ing));
  tap(rt, seat);
  expect(held(rt, seat)?.kind).toBe(ing);
}

function putIn(rt: HostRuntime, slotId: number, seat = 0) {
  standAt(rt, seat, slotId);
  tap(rt, seat);
}

function plateFromRack(rt: HostRuntime, seat = 0) {
  standAt(rt, seat, slotOf(rt, (s) => s.kind === "rack"));
  tap(rt, seat);
  expect(held(rt, seat)?.kind).toBe("plate");
}

describe("pocha-panic setup", () => {
  it("sanitizes options and builds a deterministic shop per seat count", () => {
    expect(sanitizeOptions({ seconds: 999 as never, level: "x" as never })).toEqual({ seconds: 180, level: "normal", incidents: true, roles: true });
    for (const n of [1, 2, 3, 4, 5, 6]) {
      const s = createMatch(1, Array.from({ length: n }, () => ({ bot: true, level: 3 })));
      const L = layoutOf(s);
      expect(s.slots.length).toBe(L.slots.length);
      expect(s.tables.length).toBe(L.tables.length);
      const rack = L.slots.find((x) => x.kind === "rack")!;
      expect(s.slots[rack.id].clean).toBe(plateCount(n));
      expect(s.items.filter((b) => b.kind === "ext")).toHaveLength(1);
      expect(s.targets).toEqual(starTargets(n, 180, "normal"));
      expect(s.targets[0]).toBeLessThan(s.targets[1]);
      expect(s.targets[1]).toBeLessThan(s.targets[2]);
    }
  });

  it("same seed + same bots = same shift", { timeout: 60_000 }, () => {
    const sim = () => {
      const rt = createHost(createMatch(5, [{ bot: true, level: 6 }, { bot: true, level: 4 }], { seconds: 120 }), botThink);
      while (rt.state.phase !== "gameOver") step(rt);
      return [rt.state.score, rt.state.served, rt.state.angry, rt.state.fires];
    };
    expect(sim()).toEqual(sim());
  });
});

describe("pocha-panic cooking", () => {
  it("crate → pot → done → plate", () => {
    const rt = open();
    const pot = cooker(rt, "pot");
    fetch(rt, "eomuk");
    putIn(rt, pot);
    expect(rt.state.slots[pot].cs).toBe("cooking");
    expect(held(rt)).toBeUndefined();
    run(rt, COOKER_INFO.pot.cookMs + 50);
    expect(rt.state.slots[pot].cs).toBe("done");
    expect(rt.state.events.some((e) => e.k === "cookDone")).toBe(true);
    plateFromRack(rt);
    putIn(rt, pot);
    expect(held(rt)?.food).toBe("eomuk");
    expect(rt.state.slots[pot].cs).toBe("idle");
  });

  it("a cooker refuses the wrong ingredient and says why", () => {
    const rt = open();
    const pan = cooker(rt, "pan");
    fetch(rt, "pa"); // 안 썬 파 — 계란말이에는 송송 파
    standAt(rt, 0, pan);
    const t = interactTarget(rt.state, rt.state.players[0]);
    expect(t.target).toBeNull();
    expect(t.why).toBe("wrongIng");
    tap(rt, 0);
    expect(held(rt)?.kind).toBe("pa");
    expect(rt.state.events.some((e) => e.k === "blocked" && e.why === "wrongIng")).toBe(true);
  });

  it("chopping on a board needs the work button held", () => {
    const rt = open();
    const board = slotOf(rt, (s) => s.kind === "board");
    fetch(rt, "pa");
    putIn(rt, board);
    standAt(rt, 0, board);
    setInput(rt, 0, { work: true });
    run(rt, CHOP_MS * 0.5);
    setInput(rt, 0, { work: false });
    run(rt, 500);
    const it = itemOf(rt.state, rt.state.slots[board].item)!;
    expect(it.cut).toBe(false);
    expect(rt.state.slots[board].prog).toBeGreaterThan(0); // 진행은 남는다
    setInput(rt, 0, { work: true });
    run(rt, CHOP_MS * 0.6);
    expect(itemOf(rt.state, rt.state.slots[board].item)!.cut).toBe(true);
    expect(rt.state.players[0].stats.chops).toBe(1);
  });

  it("eggroll needs egg + chopped pa, in any order", () => {
    const rt = open();
    const pan = cooker(rt, "pan");
    const board = slotOf(rt, (s) => s.kind === "board");
    fetch(rt, "pa");
    putIn(rt, board);
    standAt(rt, 0, board);
    setInput(rt, 0, { work: true });
    run(rt, CHOP_MS + 50);
    setInput(rt, 0, { work: false });
    step(rt);
    tap(rt, 0);
    expect(held(rt)?.cut).toBe(true);
    putIn(rt, pan);
    expect(rt.state.slots[pan].cs).toBe("idle");
    expect(rt.state.slots[pan].contents).toHaveLength(1);
    fetch(rt, "egg");
    putIn(rt, pan);
    expect(rt.state.slots[pan].cs).toBe("cooking");
  });

  it("left alone a grill burns, catches fire, spreads, and an extinguisher puts it out", () => {
    const rt = open();
    const grill = cooker(rt, "grill");
    fetch(rt, "chicken");
    putIn(rt, grill);
    const info = COOKER_INFO.grill;
    run(rt, info.cookMs + info.burnMs + 50);
    expect(rt.state.slots[grill].cs).toBe("burnt");
    run(rt, FIRE_AFTER_MS + 50);
    expect(rt.state.slots[grill].cs).toBe("fire");
    expect(rt.state.fires).toBe(1);
    expect(rt.state.score).toBe(-FIRE_PENALTY);
    // 소화기
    standAt(rt, 0, slotOf(rt, (s) => s.kind === "hook"));
    tap(rt, 0);
    expect(held(rt)?.kind).toBe("ext");
    standAt(rt, 0, grill);
    setInput(rt, 0, { work: true });
    run(rt, EXTINGUISH_MS + 100);
    expect(rt.state.slots[grill].cs).toBe("idle");
    expect(rt.state.players[0].stats.extinguished).toBeGreaterThanOrEqual(1);
  });

  it("a burnt dish goes in the trash", () => {
    const rt = open();
    const pan = cooker(rt, "pot");
    fetch(rt, "eomuk");
    putIn(rt, pan);
    run(rt, COOKER_INFO.pot.cookMs + COOKER_INFO.pot.burnMs + 50);
    expect(rt.state.slots[pan].cs).toBe("burnt");
    standAt(rt, 0, pan);
    tap(rt, 0);
    expect(held(rt)?.kind).toBe("trash");
    putIn(rt, slotOf(rt, (s) => s.kind === "trash"));
    expect(held(rt)).toBeUndefined();
    expect(rt.state.players[0].stats.trashed).toBe(1);
  });
});

describe("pocha-panic guests", () => {
  it("serving the ordered dish earns price + tip, and the plate comes back dirty", () => {
    const rt = open();
    const s = rt.state;
    const L = layoutOf(s);
    seatGuest(s, 0, ["cider"], false);
    fetch(rt, "cider");
    const p = s.players[0];
    p.x = L.tables[0].x;
    p.z = L.tables[0].z - 1.05;
    step(rt);
    expect(s.tables[0].served[0]).toBe(true);
    expect(s.score).toBeGreaterThanOrEqual(8);
    expect(s.served).toBe(1);
    expect(p.stats.serves).toBe(1);
    // 접시 메뉴
    const pot = cooker(rt, "pot");
    seatGuest(s, 1, ["eomuk"], false);
    fetch(rt, "eomuk");
    putIn(rt, pot);
    run(rt, COOKER_INFO.pot.cookMs + 50);
    plateFromRack(rt);
    putIn(rt, pot);
    const before = s.score;
    p.x = L.tables[1].x;
    p.z = L.tables[1].z - 1.05;
    step(rt);
    expect(s.score).toBeGreaterThan(before + 14);
    const sink = slotOf(rt, (x) => x.kind === "sink");
    run(rt, 15_000);
    expect(s.slots[sink].dirty).toBeGreaterThanOrEqual(1);
  });

  it("the wrong dish is refused at a table", () => {
    const rt = open();
    const s = rt.state;
    const L = layoutOf(s);
    seatGuest(s, 0, ["chicken"], false);
    fetch(rt, "cider");
    s.players[0].x = L.tables[0].x;
    s.players[0].z = L.tables[0].z - 1.05;
    step(rt);
    expect(s.tables[0].served[0]).toBe(false);
    expect(held(rt)?.kind).toBe("cider");
    expect(s.events.some((e) => e.k === "blocked" && e.why === "wrongTable")).toBe(true);
  });

  it("a guest who waits too long leaves angry", () => {
    const rt = open();
    const s = rt.state;
    seatGuest(s, 0, ["ramen"], false);
    run(rt, s.tables[0].patienceMs + 200);
    expect(s.angry).toBe(1);
    expect(s.score).toBe(-ANGRY_PENALTY);
    expect(s.events.some((e) => e.k === "angry")).toBe(true);
  });

  it("washing turns dirty plates into clean ones", () => {
    const rt = open();
    const s = rt.state;
    const sink = slotOf(rt, (x) => x.kind === "sink");
    const rack = slotOf(rt, (x) => x.kind === "rack");
    s.slots[sink].dirty = 2;
    const clean = s.slots[rack].clean;
    standAt(rt, 0, sink);
    setInput(rt, 0, { work: true });
    run(rt, WASH_MS * 2 + 100);
    expect(s.slots[sink].dirty).toBe(0);
    expect(s.slots[rack].clean).toBe(clean + 2);
    expect(s.players[0].stats.washes).toBe(2);
  });

  it("with no clean plates the rack says why", () => {
    const rt = open();
    const rack = slotOf(rt, (x) => x.kind === "rack");
    rt.state.slots[rack].clean = 0;
    standAt(rt, 0, rack);
    expect(interactTarget(rt.state, rt.state.players[0]).why).toBe("noPlate");
  });
});

describe("pocha-panic throwing", () => {
  it("an egg thrown onto the floor breaks", () => {
    const rt = open();
    const s = rt.state;
    const L = layoutOf(s);
    fetch(rt, "egg");
    const p = s.players[0];
    p.x = -L.W / 2 + 1.2;
    p.z = L.passZ1 + 0.8;
    p.face = 0;
    tap(rt, 0, "use");
    expect(s.events.some((e) => e.k === "throw")).toBe(true);
    run(rt, 1500);
    expect(s.events.some((e) => e.k === "eggBreak")).toBe(true);
    expect(s.items.some((b) => b.kind === "egg")).toBe(false);
  });

  it("an empty-handed teammate catches a thrown ingredient", () => {
    const rt = open(2);
    const s = rt.state;
    const L = layoutOf(s);
    fetch(rt, "tteok", 0);
    const [a, b] = s.players;
    a.x = -L.W / 2 + 1.2;
    a.z = L.passZ1 + 0.8;
    a.face = 0;
    b.x = a.x + 3;
    b.z = a.z;
    b.vx = b.vz = 0;
    tap(rt, 0, "use");
    run(rt, 1200);
    expect(held(rt, 1)?.kind).toBe("tteok");
    expect(b.stats.catches).toBe(1);
  });

  it("plates cannot be thrown", () => {
    const rt = open();
    plateFromRack(rt);
    tap(rt, 0, "use");
    expect(held(rt)?.kind).toBe("plate");
    expect(rt.state.events.some((e) => e.k === "blocked" && e.why === "noThrow")).toBe(true);
  });
});

describe("pocha-panic net + results", () => {
  it("snapshots round-trip and a new host can continue the shift", () => {
    const rt = createHost(createMatch(3, [{ bot: true, level: 5 }, { bot: true, level: 5 }], { seconds: 120 }), botThink);
    run(rt, 30_000);
    const snap = makeSnap(rt.state, 7);
    const wire = JSON.parse(JSON.stringify(snap));
    expect(isSnap(wire)).toBe(true);
    const st = stateFromSnap(wire);
    expect(st.items.length).toBe(rt.state.items.length);
    const rt2 = createHost(st, botThink);
    while (rt2.state.phase !== "gameOver") step(rt2);
    expect(rt2.state.phase).toBe("gameOver");
    expect(rt2.state.ranks).not.toBeNull();
  });

  it("stars, ranks and stat details follow the team score", () => {
    const rt = open(2);
    const s = rt.state;
    expect(starsFor(s, s.targets[0] - 1)).toBe(0);
    expect(starsFor(s, s.targets[0])).toBe(1);
    expect(starsFor(s, s.targets[2])).toBe(3);
    s.score = s.targets[1];
    expect(computeRanks(s)).toEqual([1, 1]);
    s.score = 0;
    expect(computeRanks(s).every((r) => r >= 1)).toBe(true);
    const d = pochaPanicStatDetails(s, 0);
    expect(d.teamScore).toBe(0);
    expect(typeof d.serves).toBe("number");
  });
});
