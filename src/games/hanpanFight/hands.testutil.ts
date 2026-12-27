import { botInput } from "./bot";
import { newSim, type Rules, type Sim } from "./sim";

/** 정해진 규칙으로 흔들리는 가짜 난수 */
export function noise(seed: number) {
  let x = seed | 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

/** 사람 대신 단추를 누르는 손: 자기 화면을 보고 봇처럼 누르되, 봇의 생각은 이 손 안에만 둔다 */
export function hand(level: number, seed: number) {
  const mind = newSim({ chars: [0, 0], need: 1, sec: 60, hp: [1000, 1000], gauge: [0, 0], ai: [0, 0], seed } as Rules);
  const keys = ["aP", "aT", "aR", "aI", "aS"] as const;
  return (s: Sim, side: 0 | 1): number => {
    const view: Sim = { ...s, rng: mind.rng, f: [{ ...s.f[0] }, { ...s.f[1] }] };
    for (const k of keys) view.f[side][k] = mind.f[side][k];
    const out = botInput(view, side, level);
    mind.rng = view.rng;
    for (const k of keys) mind.f[side][k] = view.f[side][k];
    return out;
  };
}
