import { nextWaypoint, standPoint, type Layout, type Slot } from "./arena";
import { COOKER_INFO, CUTTABLE, DISH_INFO, THROW_RANGE, type DishId, type IngKind, type Need } from "./data";
import {
  cookerAccepts,
  itemOf,
  layoutOf,
  needOf,
  press,
  rnd,
  setInput,
  slotAction,
  tableWants,
  workTarget,
  type BotMemory,
  type HostRuntime,
  type Item,
  type MatchState,
  type PlayerState,
} from "./sim";

/**
 * 포장마차 대소동 AI (룰북 §11).
 *
 * 생각할 때마다 가게 전체를 보고 "지금 할 한 걸음"을 정한다(칸 앞에서 🤲 누르기 / 🔪 누르고 있기 / 테이블로 걸어가기).
 * 손에 든 것이 있으면 그것을 어디로 가져갈지, 빈손이면 우선순위(불 → 담기 → 서빙 → 탄 음식 → 사이다 → 손질 →
 * 기구 채우기 → 설거지 → 고양이)로 할 일을 고른다. 다른 봇이 예약한 일은 건너뛴다.
 * 레벨이 오를수록 빨리 생각하고(생각 간격), 빠르고, 덜 헤매고, 미리 접시를 들고 기다리고, 재료를 던져 넣는다.
 */

export interface BotParams {
  think: number;
  speed: number;
  /** 할 일 고를 때 헤맬 확률 (두 번째 후보) */
  sloppy: number;
  /** 🔥 불 끄기 */
  fire: boolean;
  /** 익는 중인 기구 앞에 접시 들고 미리 기다리기 */
  prefetch: boolean;
  /** 🎯 재료 던져 넣기 */
  throws: boolean;
  aimErr: number;
  dash: boolean;
  /** 🐈 고양이 쫓기 */
  cat: boolean;
}

export const BOT_PARAMS: Record<number, BotParams> = {
  1: { think: 800, speed: 0.5, sloppy: 0.35, fire: false, prefetch: false, throws: false, aimErr: 0.3, dash: false, cat: false },
  2: { think: 680, speed: 0.57, sloppy: 0.28, fire: false, prefetch: false, throws: false, aimErr: 0.26, dash: false, cat: false },
  3: { think: 560, speed: 0.66, sloppy: 0.22, fire: true, prefetch: false, throws: false, aimErr: 0.22, dash: false, cat: false },
  4: { think: 460, speed: 0.75, sloppy: 0.16, fire: true, prefetch: true, throws: false, aimErr: 0.18, dash: false, cat: true },
  5: { think: 380, speed: 0.85, sloppy: 0.11, fire: true, prefetch: true, throws: false, aimErr: 0.14, dash: true, cat: true },
  6: { think: 320, speed: 0.9, sloppy: 0.08, fire: true, prefetch: true, throws: true, aimErr: 0.1, dash: true, cat: true },
  7: { think: 270, speed: 0.94, sloppy: 0.05, fire: true, prefetch: true, throws: true, aimErr: 0.07, dash: true, cat: true },
  8: { think: 230, speed: 0.97, sloppy: 0.03, fire: true, prefetch: true, throws: true, aimErr: 0.05, dash: true, cat: true },
  9: { think: 190, speed: 1, sloppy: 0.015, fire: true, prefetch: true, throws: true, aimErr: 0.03, dash: true, cat: true },
  10: { think: 150, speed: 1, sloppy: 0, fire: true, prefetch: true, throws: true, aimErr: 0.015, dash: true, cat: true },
};

export function paramsFor(lv: number): BotParams {
  return BOT_PARAMS[Math.max(1, Math.min(10, Math.round(lv)))] ?? BOT_PARAMS[5];
}

const r01 = (rt: HostRuntime) => rnd(rt.botRng);

/* ── 가게 읽기 ─────────────────────────────────────────────────────── */

/** 메뉴별: 기다리는 수 · 만드는 중(기구·접시) */
export function demand(s: MatchState): Record<DishId, { want: number; making: number }> {
  const L = layoutOf(s);
  const out = {} as Record<DishId, { want: number; making: number }>;
  for (const d of Object.keys(DISH_INFO) as DishId[]) out[d] = { want: 0, making: 0 };
  for (const t of s.tables) {
    if (t.state !== "wait") continue;
    t.dishes.forEach((d, i) => {
      if (!t.served[i]) out[d].want += 1;
    });
  }
  for (const sl of L.slots) {
    if (sl.kind !== "cooker" || !sl.cooker) continue;
    const st = s.slots[sl.id];
    if (st.cs === "cooking" || st.cs === "done" || (st.cs === "idle" && st.contents.length > 0)) out[COOKER_INFO[sl.cooker].dish].making += 1;
  }
  for (const it of s.items) {
    if (it.where === "gone") continue;
    if (it.kind === "plate" && it.food && it.food !== "burnt") out[it.food].making += 1;
    if (it.kind === "cider") out.cider.making += 1;
  }
  return out;
}

/** 다른 봇이 예약한 키 */
function reservedKeys(rt: HostRuntime, seat: number): Set<string> {
  const out = new Set<string>();
  for (const q of rt.state.players) {
    if (q.seat === seat || !q.bot) continue;
    const k = rt.bots[q.seat]?.key;
    if (k) out.add(k);
  }
  return out;
}

/** 칸·바닥에 놓인 물건 중 조건에 맞고 남이 노리지 않는 가장 가까운 것 */
function loose(s: MatchState, p: PlayerState, taken: Set<string>, pred: (it: Item) => boolean): Item | null {
  let best: Item | null = null;
  let bd = Infinity;
  for (const it of s.items) {
    if (it.where !== "slot" && it.where !== "floor") continue;
    if (!pred(it) || taken.has(`take:${it.id}`)) continue;
    const d = Math.hypot(it.x - p.x, it.z - p.z);
    if (d < bd) {
      bd = d;
      best = it;
    }
  }
  return best;
}

function nearestSlot(L: Layout, p: PlayerState, pred: (sl: Slot) => boolean): Slot | null {
  let best: Slot | null = null;
  let bd = Infinity;
  for (const sl of L.slots) {
    if (!pred(sl)) continue;
    const d = Math.hypot(sl.x - p.x, sl.z - p.z);
    if (d < bd) {
      bd = d;
      best = sl;
    }
  }
  return best;
}

/* ── 걸음 정하기 ─────────────────────────────────────────────────── */

function setStep(m: BotMemory, L: Layout, p: PlayerState, job: string, act: BotMemory["act"], key: string, where: { slot?: Slot; item?: Item; x?: number; z?: number }) {
  m.job = job;
  m.act = act;
  m.key = key;
  if (where.slot) {
    const sp = standPoint(L, where.slot, p.x, p.z);
    m.target = where.slot.id;
    m.tx = sp.x;
    m.tz = sp.z;
  } else if (where.item) {
    const it = where.item;
    m.target = it.where === "slot" ? it.slot : -1;
    if (it.where === "slot") {
      const sp = standPoint(L, L.slots[it.slot], p.x, p.z);
      m.tx = sp.x;
      m.tz = sp.z;
    } else {
      m.tx = it.x;
      m.tz = it.z;
    }
  } else {
    m.target = -1;
    m.tx = where.x ?? p.x;
    m.tz = where.z ?? p.z;
  }
}

/** 빈손으로 이 재료(need)를 구하는 걸음 */
function obtain(rt: HostRuntime, p: PlayerState, m: BotMemory, need: Need, goal: number, taken: Set<string>): boolean {
  const s = rt.state;
  const L = layoutOf(s);
  const ready = loose(s, p, taken, (it) => it.kind === need.ing && it.cut === need.cut);
  if (ready) {
    m.goal = goal;
    setStep(m, L, p, "take", "grab", `take:${ready.id}`, { item: ready });
    return true;
  }
  if (need.cut) {
    // 도마 위 안 썬 재료 → 썰기
    const raw = L.slots.find((sl) => sl.kind === "board" && (() => {
      const it = itemOf(s, s.slots[sl.id].item);
      return !!it && it.kind === need.ing && !it.cut;
    })() && !taken.has(`chop:${sl.id}`));
    if (raw) {
      m.goal = goal;
      setStep(m, L, p, "chop", "work", `chop:${raw.id}`, { slot: raw });
      return true;
    }
  }
  const crate = nearestSlot(L, p, (sl) => (sl.kind === "crate" || sl.kind === "ice") && sl.ing === need.ing && !s.slots[sl.id].soldOut);
  if (!crate) return false;
  m.goal = goal;
  setStep(m, L, p, "crate", "grab", `fill:${goal}:${need.ing}:${need.cut ? 1 : 0}`, { slot: crate });
  return true;
}

/** 테이블 쪽 서빙 자리 */
function tablePoint(L: Layout, k: number): { x: number; z: number } {
  const t = L.tables[k];
  return { x: t.x, z: t.z - 1.05 };
}

/** 이 메뉴를 기다리는 테이블 중 가장 급한 곳 */
function urgentTable(s: MatchState, it: Item): number {
  let best = -1;
  let bl = Infinity;
  s.tables.forEach((t, k) => {
    if (tableWants(t, it) < 0) return;
    const left = t.deadline - s.t;
    if (left < bl) {
      bl = left;
      best = k;
    }
  });
  return best;
}

function decide(rt: HostRuntime, p: PlayerState, prm: BotParams) {
  const s = rt.state;
  const L = layoutOf(s);
  const m = rt.bots[p.seat];
  const taken = reservedKeys(rt, p.seat);
  const held = itemOf(s, p.hold);
  const fires = L.slots.filter((sl) => s.slots[sl.id].cs === "fire");
  const trash = L.slots.find((sl) => sl.kind === "trash")!;
  const dem = demand(s);

  if (held) {
    m.key = held.kind === "plate" && m.goal >= 0 ? `plate:${m.goal}` : "";
    switch (held.kind) {
      case "ext": {
        if (fires.length) {
          const f = fires.reduce((a, b) => (Math.hypot(a.x - p.x, a.z - p.z) <= Math.hypot(b.x - p.x, b.z - p.z) ? a : b));
          setStep(m, L, p, "spray", "work", `fire:${f.id}`, { slot: f });
        } else {
          const hook = L.slots.find((sl) => sl.kind === "hook")!;
          setStep(m, L, p, "hook", "grab", "", { slot: hook });
        }
        return;
      }
      case "trash":
        setStep(m, L, p, "trash", "grab", "", { slot: trash });
        return;
      case "cider": {
        const k = urgentTable(s, held);
        if (k >= 0) {
          const tp = tablePoint(L, k);
          setStep(m, L, p, "serve", "serve", `serve:${held.id}`, { x: tp.x, z: tp.z });
        } else {
          const ice = L.slots.find((sl) => sl.kind === "ice")!;
          setStep(m, L, p, "return", "grab", "", { slot: ice });
        }
        return;
      }
      case "plate": {
        if (held.food === "burnt") {
          setStep(m, L, p, "trash", "grab", "", { slot: trash });
          return;
        }
        if (held.food) {
          const k = urgentTable(s, held);
          if (k >= 0) {
            const tp = tablePoint(L, k);
            m.goal = -1;
            setStep(m, L, p, "serve", "serve", "", { x: tp.x, z: tp.z });
          } else {
            // 기다리는 손님이 없으면 배식대에 내려놓는다
            const c = nearestSlot(L, p, (sl) => sl.kind === "counter" && s.slots[sl.id].item < 0);
            if (c) setStep(m, L, p, "stash", "grab", "", { slot: c });
            else setStep(m, L, p, "trash", "grab", "", { slot: trash });
          }
          return;
        }
        // 빈 접시: 담을 기구 찾기 (다 익음 / 탐 → 우선, 익는 중이면 앞에서 기다림)
        let best: Slot | null = null;
        let bs = -Infinity;
        for (const sl of L.slots) {
          if (sl.kind !== "cooker" || !sl.cooker) continue;
          const st = s.slots[sl.id];
          if (taken.has(`plate:${sl.id}`) && sl.id !== m.goal) continue;
          let v = -Infinity;
          if (st.cs === "done") v = 30 + (dem[COOKER_INFO[sl.cooker].dish].want > 0 ? 10 : 0);
          else if (st.cs === "burnt") v = 12;
          else if (st.cs === "cooking") v = 5 + (st.prog / COOKER_INFO[sl.cooker].cookMs) * 10;
          if (v === -Infinity) continue;
          v -= Math.hypot(sl.x - p.x, sl.z - p.z) * 0.6;
          if (sl.id === m.goal) v += 6;
          if (v > bs) {
            bs = v;
            best = sl;
          }
        }
        if (best) {
          m.goal = best.id;
          const st = s.slots[best.id];
          setStep(m, L, p, "plate", st.cs === "cooking" ? "wait" : "grab", `plate:${best.id}`, { slot: best });
        } else {
          const rack = L.slots.find((sl) => sl.kind === "rack")!;
          m.goal = -1;
          setStep(m, L, p, "return", "grab", "", { slot: rack });
        }
        return;
      }
      default: {
        // 재료: 목표 기구에 넣기 / 썰어야 하면 도마로
        const n = needOf(held)!;
        const want = (sl: Slot) => sl.kind === "cooker" && cookerAccepts(sl, s.slots[sl.id], n);
        let goal: Slot | null = m.goal >= 0 && want(L.slots[m.goal]) ? L.slots[m.goal] : null;
        if (!goal) goal = nearestSlot(L, p, (sl) => want(sl) && (s.slots[sl.id].contents.length > 0 || dem[COOKER_INFO[sl.cooker!].dish].want > dem[COOKER_INFO[sl.cooker!].dish].making));
        if (goal) {
          m.goal = goal.id;
          const d = Math.hypot(goal.x - p.x, goal.z - p.z);
          const canThrow = prm.throws && held.kind !== "egg" && d > 2.4 && d < THROW_RANGE * 0.9 && p.z > goal.z;
          setStep(m, L, p, "insert", canThrow ? "throw" : "grab", `fill:${goal.id}:${n.ing}:${n.cut ? 1 : 0}`, { slot: goal });
          if (canThrow) {
            m.tx = p.x;
            m.tz = p.z;
          }
          return;
        }
        // 썰면 쓰는 재료인가
        if (CUTTABLE.includes(held.kind as IngKind) && !held.cut) {
          const cutWant = nearestSlot(L, p, (sl) => sl.kind === "cooker" && cookerAccepts(sl, s.slots[sl.id], { ing: n.ing, cut: true }) && (s.slots[sl.id].contents.length > 0 || dem[COOKER_INFO[sl.cooker!].dish].want > dem[COOKER_INFO[sl.cooker!].dish].making));
          const board = nearestSlot(L, p, (sl) => sl.kind === "board" && s.slots[sl.id].item < 0);
          if (cutWant && board) {
            m.goal = cutWant.id;
            setStep(m, L, p, "toBoard", "grab", `chop:${board.id}`, { slot: board });
            return;
          }
        }
        // 쓸 데가 없으면 상자에 되돌리거나 버린다
        const crate = !held.cut ? L.slots.find((sl) => (sl.kind === "crate" || sl.kind === "ice") && sl.ing === held.kind) : null;
        m.goal = -1;
        setStep(m, L, p, "return", "grab", "", { slot: crate ?? trash });
        return;
      }
    }
  }

  // ── 빈손: 할 일 후보 ─────────────────────────────────────────
  const cands: (() => boolean)[] = [];
  // 1. 🔥 불 → 소화기
  if (prm.fire && fires.length) {
    cands.push(() => {
      const ext = s.items.find((it) => it.kind === "ext" && (it.where === "slot" || it.where === "floor"));
      if (!ext || taken.has(`take:${ext.id}`)) return false;
      setStep(m, L, p, "ext", "grab", `take:${ext.id}`, { item: ext });
      return true;
    });
  }
  // 2. 다 익은 음식 담기 (접시 가져오기)
  const doneCookers = L.slots.filter((sl) => sl.kind === "cooker" && s.slots[sl.id].cs === "done" && !taken.has(`plate:${sl.id}`));
  const soonCookers = prm.prefetch ? L.slots.filter((sl) => sl.kind === "cooker" && s.slots[sl.id].cs === "cooking" && s.slots[sl.id].prog / COOKER_INFO[sl.cooker!].cookMs > 0.45 && !taken.has(`plate:${sl.id}`)) : [];
  const platesFor = [...doneCookers, ...soonCookers];
  if (platesFor.length) {
    cands.push(() => {
      const goal = platesFor.reduce((a, b) => (Math.hypot(a.x - p.x, a.z - p.z) <= Math.hypot(b.x - p.x, b.z - p.z) ? a : b));
      const plate = loose(s, p, taken, (it) => it.kind === "plate" && it.food === null);
      m.goal = goal.id;
      if (plate) {
        setStep(m, L, p, "getPlate", "grab", `take:${plate.id}`, { item: plate });
        return true;
      }
      const rack = L.slots.find((sl) => sl.kind === "rack")!;
      if (s.slots[rack.id].clean <= 0) return false;
      setStep(m, L, p, "getPlate", "grab", `plate:${goal.id}`, { slot: rack });
      return true;
    });
  }
  // 3. 담긴 접시 서빙
  cands.push(() => {
    const dish = loose(s, p, taken, (it) => it.kind === "plate" && !!it.food && it.food !== "burnt" && urgentTable(s, it) >= 0);
    if (!dish) return false;
    setStep(m, L, p, "fetchDish", "grab", `take:${dish.id}`, { item: dish });
    return true;
  });
  // 4. 탄 음식 꺼내기 (불 나기 전에)
  const burnt = L.slots.filter((sl) => sl.kind === "cooker" && s.slots[sl.id].cs === "burnt" && !taken.has(`burnt:${sl.id}`));
  if (burnt.length) {
    cands.push(() => {
      setStep(m, L, p, "burnt", "grab", `burnt:${burnt[0].id}`, { slot: burnt[0] });
      return true;
    });
  }
  // 5. 사이다
  if (dem.cider.want > dem.cider.making) {
    cands.push(() => {
      if (taken.has("cider")) {
        // 여러 잔이면 둘째 봇도 가도 된다
        if (dem.cider.want - dem.cider.making < 2) return false;
      }
      const ice = L.slots.find((sl) => sl.kind === "ice")!;
      setStep(m, L, p, "cider", "grab", "cider", { slot: ice });
      return true;
    });
  }
  // 6. 기구 채우기 (모자란 메뉴, 채우다 만 기구 우선)
  const fillables: { sl: Slot; need: Need; pri: number }[] = [];
  for (const sl of L.slots) {
    if (sl.kind !== "cooker" || !sl.cooker) continue;
    const st = s.slots[sl.id];
    if (st.cs !== "idle") continue;
    const dish = COOKER_INFO[sl.cooker].dish;
    const dd = dem[dish];
    const partial = st.contents.length > 0;
    if (!partial && dd.want <= dd.making) continue;
    for (const n of DISH_INFO[dish].needs) {
      if (st.contents.some((x) => x.ing === n.ing && x.cut === n.cut)) continue;
      if (taken.has(`fill:${sl.id}:${n.ing}:${n.cut ? 1 : 0}`)) continue;
      fillables.push({ sl, need: n, pri: (partial ? 8 : 0) + (dd.want - dd.making) * 2 - Math.hypot(sl.x - p.x, sl.z - p.z) * 0.15 });
    }
  }
  fillables.sort((a, b) => b.pri - a.pri);
  for (const f of fillables.slice(0, 3)) cands.push(() => obtain(rt, p, m, f.need, f.sl.id, taken));
  // 7. 도마 위 재료 썰기 (누가 올려 두고 간 것)
  const boards = L.slots.filter((sl) => {
    if (sl.kind !== "board" || taken.has(`chop:${sl.id}`)) return false;
    const it = itemOf(s, s.slots[sl.id].item);
    return !!it && CUTTABLE.includes(it.kind as IngKind) && !it.cut;
  });
  if (boards.length) {
    cands.push(() => {
      setStep(m, L, p, "chop", "work", `chop:${boards[0].id}`, { slot: boards[0] });
      return true;
    });
  }
  // 8. 설거지
  const sink = L.slots.find((sl) => sl.kind === "sink")!;
  const rack = L.slots.find((sl) => sl.kind === "rack")!;
  const cleanNow = s.slots[rack.id].clean + s.items.filter((it) => it.kind === "plate" && it.food === null && it.where !== "gone").length;
  if (s.slots[sink.id].dirty > 0 && !taken.has("wash")) {
    const urgent = cleanNow <= 2;
    const job = () => {
      setStep(m, L, p, "wash", "work", "wash", { slot: sink });
      return true;
    };
    if (urgent) cands.splice(Math.min(cands.length, 2), 0, job);
    else cands.push(job);
  }
  // 9. 🐈 고양이
  if (prm.cat && s.cat && s.cat.phase === "in") {
    cands.splice(Math.min(cands.length, 1), 0, () => {
      if (taken.has("cat")) return false;
      setStep(m, L, p, "cat", "walk", "cat", { x: s.cat!.x, z: s.cat!.z });
      return true;
    });
  }
  // 바닥 재료 줍기는 맨 뒤 (쓸 데가 있을 때만 위에서 집는다)
  let first = true;
  for (const c of cands) {
    if (first && cands.length > 1 && r01(rt) < prm.sloppy) {
      first = false;
      continue;
    }
    first = false;
    if (c()) return;
  }
  // 할 일 없음: 주방 가운데에서 대기
  const island = L.strips.find((x) => x.kind === "island")!.r;
  m.goal = -1;
  setStep(m, L, p, "idle", "wait", "", { x: (island.x0 + island.x1) / 2 + ((p.seat % 3) - 1) * 2.4, z: island.z0 - 0.9 });
}

/* ── 움직이기 ───────────────────────────────────────────────────── */

function steer(rt: HostRuntime, p: PlayerState, tx: number, tz: number, prm: BotParams, work: boolean) {
  const s = rt.state;
  const L = layoutOf(s);
  const w = nextWaypoint(L, p.x, p.z, tx, tz);
  const dx = w.x - p.x;
  const dz = w.z - p.z;
  const d = Math.hypot(dx, dz);
  const k = d < 1e-4 ? 0 : (Math.min(1, d / 0.35) * prm.speed) / d;
  const inp = rt.inputs[p.seat];
  setInput(rt, p.seat, { mx: dx * k, mz: dz * k, grab: inp.grab, use: inp.use, dash: inp.dash, work, aim: inp.aim });
}

export function botThink(rt: HostRuntime, seat: number) {
  const s = rt.state;
  const p = s.players[seat];
  if (!p) return;
  const m = rt.bots[seat];
  const prm = paramsFor(p.lv);
  const L = layoutOf(s);

  if (s.t >= m.nextThinkAt) {
    m.nextThinkAt = s.t + prm.think * (0.8 + r01(rt) * 0.4);
    decide(rt, p, prm);
    if (Math.hypot(p.x - m.lastX, p.z - m.lastZ) > 0.25 || m.act === "wait" || m.act === "work") {
      m.lastX = p.x;
      m.lastZ = p.z;
      m.stuckAt = s.t;
    } else if (s.t - m.stuckAt > 1500) {
      m.stuckAt = s.t;
      m.job = "unstick";
      m.act = "walk";
      m.key = "";
      m.tx = p.x + (r01(rt) - 0.5) * 3;
      m.tz = p.z + (r01(rt) - 0.5) * 3;
      m.nextThinkAt = s.t + 600;
    }
  }
  if (m.job === "cat" && s.cat) {
    m.tx = s.cat.x;
    m.tz = s.cat.z;
  }

  const at = Math.hypot(m.tx - p.x, m.tz - p.z);
  const sl = m.target >= 0 ? L.slots[m.target] : null;
  const close = at < 0.4 || (!!sl && Math.hypot(sl.x - p.x, sl.z - p.z) < 1.15);

  if (m.act === "throw" && sl) {
    // 제자리에서 겨냥해 던진다
    const d = Math.hypot(sl.x - p.x, sl.z - p.z);
    const err = (r01(rt) - 0.5) * 2 * prm.aimErr;
    const a = Math.atan2(sl.z - p.z, sl.x - p.x) + err;
    const inp = rt.inputs[p.seat];
    setInput(rt, p.seat, { mx: Math.cos(a) * 0.01, mz: Math.sin(a) * 0.01, grab: inp.grab, use: inp.use, dash: inp.dash, work: false, aim: Math.max(0.25, Math.min(1, (d - 0.5) / THROW_RANGE)) });
    p.face = a;
    press(rt, p.seat, "use");
    m.act = "pause";
    m.nextThinkAt = s.t + 250;
    return;
  }

  if (m.act === "pause") {
    steer(rt, p, p.x, p.z, prm, false);
    return;
  }
  if (close && sl && (m.act === "grab" || m.act === "work" || m.act === "wait")) {
    // 칸 앞: 멈추고 바라보고 누른다
    p.face = Math.atan2(sl.z - p.z, sl.x - p.x);
    if (m.act === "work") {
      const ok = workTarget(s, p).slot === sl.id;
      steer(rt, p, p.x, p.z, prm, ok);
      if (!ok) m.nextThinkAt = Math.min(m.nextThinkAt, s.t + 80);
      return;
    }
    steer(rt, p, m.tx, m.tz, prm, false);
    const cs = s.slots[sl.id].cs;
    if (m.act === "grab" || (m.act === "wait" && sl.kind === "cooker" && (cs === "done" || cs === "burnt"))) {
      if (slotAction(s, p, sl.id).ok) {
        press(rt, p.seat, "grab");
        m.nextThinkAt = s.t + 90;
        m.act = "pause";
      } else m.nextThinkAt = Math.min(m.nextThinkAt, s.t + 60);
    }
    return;
  }
  if (m.act === "grab" && m.target < 0 && at < 0.5) {
    // 바닥 물건
    press(rt, p.seat, "grab");
    m.nextThinkAt = s.t + 90;
    m.act = "pause";
    return;
  }
  if (m.act === "wait" && at < 0.4) {
    steer(rt, p, p.x, p.z, prm, false);
    return;
  }
  steer(rt, p, m.tx, m.tz, prm, false);
  // 💨 멀고 길이 곧으면 돌진
  if (prm.dash && s.t >= p.dashCdAt && at > 6) {
    const w = nextWaypoint(L, p.x, p.z, m.tx, m.tz);
    if (Math.abs(w.x - m.tx) < 0.01 && Math.abs(w.z - m.tz) < 0.01) press(rt, p.seat, "dash");
  }
}
