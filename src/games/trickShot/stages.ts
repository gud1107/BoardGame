import { seededRng, shuffle } from "@/lib/rng";

/**
 * 트릭샷 쇼 — the six stage kinds and the seeded stage plan
 * (rulebook: boardGameRule/트릭샷쇼/트릭샷쇼.md §3).
 *
 * Every player plays the *same* stages with the same seed, so the friends
 * swing, the pipes slide and the bandits pop up identically for everyone;
 * only the shooting differs.
 */

export type Kind = "rescue" | "pipes" | "juggle" | "saloon" | "fruit" | "ufo";
export const KINDS: Kind[] = ["rescue", "pipes", "juggle", "saloon", "fruit", "ufo"];

export interface KindInfo {
  icon: string;
  name: string;
  /** One-line goal on the intro card. */
  goal: string;
  /** What to avoid / the twist. */
  warn: string;
  /** "aim" = tap where to shoot; "line" = fixed gun, tap anywhere to fire. */
  aim: "aim" | "line";
}

export const KIND_INFO: Record<Kind, KindInfo> = {
  rescue: {
    icon: "🪢",
    name: "친구를 구해라",
    goal: "밧줄을 쏴서 끊어요 — 친구가 움직이는 뗏목 위로 떨어지게!",
    warn: "친구 몸을 맞히면 아군 사격 · 악당(윈치)을 쏘면 내려가는 게 멈춰요",
    aim: "aim",
  },
  pipes: {
    icon: "🍎",
    name: "파이프 너머 사과",
    goal: "고정된 총 — 아무 데나 탭하면 발사! 파이프 틈이 열릴 때 사과를 맞혀요",
    warn: "총알은 6발 남짓 · 파이프에 맞으면 박혀요 · 🟣 독사과는 쏘지 마세요",
    aim: "line",
  },
  juggle: {
    icon: "🥫",
    name: "깡통 저글링",
    goal: "떨어지는 깡통을 계속 맞혀서 공중에 띄워요 — 목표 횟수 이상!",
    warn: "깡통이 땅에 닿으면 끝 · 한가운데를 맞히면 정중앙 보너스",
    aim: "aim",
  },
  saloon: {
    icon: "🤠",
    name: "무법자 소탕",
    goal: "창문에 나타나는 무법자를 쏴요 — 놓치면 반격당해요!",
    warn: "시민은 쏘지 마세요 · 인질 뒤에 숨은 놈은 머리만 노려요",
    aim: "aim",
  },
  fruit: {
    icon: "🍉",
    name: "과일 사격장",
    goal: "튀어 오르는 과일을 공중에서 맞혀요 · 연속으로 맞히면 콤보!",
    warn: "💣 폭탄은 절대 쏘지 마세요 · ✨ 황금 과일은 보너스",
    aim: "aim",
  },
  ufo: {
    icon: "🛸",
    name: "UFO 납치 저지",
    goal: "소가 빨려 올라가요! UFO의 빛나는 돔을 여러 번 맞혀 격추해요",
    warn: "보호막이 켜지면 튕겨요 · 소를 맞히면 아군 사격",
    aim: "aim",
  },
};

export interface StageSpec {
  kind: Kind;
  /** Stage seed (same for every player). */
  seed: number;
  /** Difficulty 0–1: ramps over the game, +0.35 in 🔥 hard mode. */
  lv: number;
}

/**
 * The game's stage list. Every block of six plays each kind once in a seeded
 * order (no kind twice in a row across blocks); difficulty ramps from the
 * first stage to the last.
 */
export function stagePlan(seed: number, rounds: number, hard: boolean): StageSpec[] {
  const rng = seededRng((seed ^ 0x7c15f) | 0);
  const kinds: Kind[] = [];
  while (kinds.length < rounds) {
    let block = shuffle([...KINDS], rng);
    if (kinds.length && block[0] === kinds[kinds.length - 1]) block = [...block.slice(1), block[0]];
    kinds.push(...block);
  }
  return kinds.slice(0, rounds).map((kind, i) => {
    const ramp = rounds > 1 ? i / (rounds - 1) : 0;
    const lv = Math.min(1, Math.round((ramp * 0.6 + (hard ? 0.38 : 0)) * 100) / 100);
    return { kind, seed: Math.floor(rng() * 2 ** 31), lv };
  });
}
