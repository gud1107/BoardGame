import { CARDS, CLASS_IDS, CLASSES, ROOMS } from "./content";
import { attackTarget, moveOf, seatPending, type GameState, type Seat } from "./engine";

/**
 * 처음 하는 사람을 위한 "지금 할 일" 길잡이 — 화면에 이미 보이는 정보만으로 한 줄 조언을 만든다.
 * 순수 함수라 규칙에 영향이 없고, 다른 사람 화면과도 무관하다. 전투는 영웅들이 스스로 싸우므로 지켜보라고만 한다.
 */

export interface Guide {
  tone: "act" | "warn" | "wait";
  icon: string;
  title: string;
  body: string;
  /** 추천 카드(보상 카드 uid) */
  cards: number[];
  /** 추천 문·유물 번호, 모닥불 선택 등 */
  picks: (number | string)[];
}

/** 이번 적 차례에 각 영웅이 받을(방어 뒤) 예상 피해. */
export function threatOf(v: GameState): number[] {
  const c = v.combat;
  if (!c) return [];
  const raw = c.heroes.map(() => 0);
  for (const e of c.enemies) {
    if (e.hp <= 0 || e.stun || e.burn >= e.hp) continue;
    const mv = moveOf(e);
    if (!mv.atk) continue;
    const per = (seat: Seat) => {
      let n = Math.round(mv.atk! * (mv.all ? e.allMul : e.atkMul)) + e.str;
      if (e.weak > 0) n = Math.floor(n * 0.75);
      if (c.heroes[seat].vuln > 0) n = Math.floor(n * 1.5);
      return Math.max(0, n) * (mv.hits ?? 1);
    };
    if (mv.all) c.heroes.forEach((h, s) => !h.down && (raw[s] += per(s)));
    else {
      const t = attackTarget(c, e);
      if (t !== null) raw[t] += per(t);
    }
  }
  return c.heroes.map((h, s) => (h.down ? 0 : Math.max(0, raw[s] - h.block)));
}

const list = (seats: Seat[], names: Record<Seat, string>) => seats.map((s) => names[s] ?? `${s + 1}번`).join(", ");

export function guideOf(v: GameState, me: Seat, names: Record<Seat, string>): Guide | null {
  const g = (tone: Guide["tone"], icon: string, title: string, body: string, more: Partial<Guide> = {}): Guide => ({ tone, icon, title, body, cards: [], picks: [], ...more });
  const waiting = v.heroes.map((_, s) => s).filter((s) => s !== me && seatPending(v, s));
  const wait = (done: string) => g("wait", "⏳", done, waiting.length ? `${list(waiting, names)} 님을 기다리고 있어요.` : "곧 이어져요.");
  const mine = v.heroes[me];

  switch (v.phase) {
    case "pick": {
      if (mine.cls) return wait(`${CLASSES[mine.cls].emoji} ${CLASSES[mine.cls].name} 준비 완료!`);
      const free = CLASS_IDS.filter((c) => !v.heroes.some((h) => h.cls === c));
      const easy = (["knight", "cleric", "mage", "blade"] as const).find((c) => free.includes(c));
      return g("act", "🧭", "함께 갈 영웅을 한 명 골라요", easy ? `처음이라면 ${CLASSES[easy].emoji} ${CLASSES[easy].name} 추천 — ${easy === "knight" ? "체력이 가장 많아 잘 안 쓰러져요." : easy === "cleric" ? "체력을 회복할 수 있어 버티기 쉬워요." : easy === "mage" ? "불을 붙여 두면 적이 알아서 닳아요." : "연타가 빨라 적을 금방 줄여요."}` : "남은 영웅을 골라요.", { picks: easy ? [easy] : [] });
    }
    case "map": {
      if (v.votes[me] !== null) return wait("🚪 투표했어요");
      const doors = v.doors[v.step] ?? [];
      const at = (...ks: string[]) => doors.map((k, i) => (ks.includes(k) ? i : -1)).filter((i) => i >= 0);
      if (doors.length === 1) return g("warn", ROOMS[doors[0]].emoji, `마지막 문: ${ROOMS[doors[0]].name}`, "강한 적이 기다려요. 이기면 이 층을 통과해요 — 문을 눌러 들어가요.", { picks: [0] });
      const hurt = v.heroes.reduce((a, h) => a + h.hp / Math.max(1, h.maxHp), 0) / v.heroes.length;
      if (v.torch <= 2 && at("treasure", "campfire", "shop").length) return g("warn", "🔥", `횃불이 ${v.torch}개뿐이에요`, "다 꺼지면 모두 다치고 적이 강해져요. 횃불을 채울 수 있는 문이 좋아요.", { picks: at("treasure", "campfire", "shop") });
      if (hurt < 0.5 && at("campfire").length) return g("warn", "🏕️", "모두 많이 다쳤어요", "모닥불에서 쉬면 체력을 회복할 수 있어요.", { picks: at("campfire") });
      if (hurt < 0.5 && at("elite").length) return g("act", "🚪", "들어갈 문을 하나 골라요", "체력이 적으니 💀 정예는 피하는 게 안전해요.", { picks: at("treasure", "event", "shop", "combat").slice(0, 1) });
      if (at("treasure").length) return g("act", "🚪", "들어갈 문을 하나 골라요", "💰 보물은 싸우지 않고 골드와 횃불을 얻어요.", { picks: at("treasure") });
      return g("act", "🚪", "들어갈 문을 하나 골라요", at("combat").length ? "⚔️ 전투에서 이기면 새 카드를 얻어 점점 강해져요." : "문 아래 설명을 보고 마음에 드는 곳으로!", { picks: at("combat") });
    }
    case "combat":
      if (v.combat?.heroes[me].down) return g("wait", "😵", "쓰러졌어요", "동료가 이기면 다시 일어나요. 조금만 응원해 주세요!");
      return g("wait", "⚔️", "영웅들이 스스로 싸우고 있어요", "지켜보기만 하면 돼요. 이기면 새 카드를 골라 더 강하게 만들어 주세요.");
    case "reward": {
      const offer = v.offers[me];
      if (!offer) return wait("🎁 카드를 골랐어요");
      const best = [...offer].sort((a, b) => CARDS[b.id].value - CARDS[a.id].value)[0];
      return g("act", "🎁", "이긴 보상! 카드 한 장을 내 덱에 넣어요", "다음 전투부터 영웅이 이 카드로 싸워요. 마음에 드는 게 없으면 건너뛰어도 괜찮아요.", { cards: best ? [best.uid] : [] });
    }
    case "relic":
      return v.votes[me] !== null ? wait("✨ 투표했어요") : g("act", "✨", "유물을 하나 골라요", "유물은 원정이 끝날 때까지 모두에게 계속 효과가 있어요.");
    case "event":
      return v.votes[me] !== null ? wait("❓ 투표했어요") : g("act", "❓", "어떻게 할까요? 하나를 골라요", "버튼 아래에 무슨 일이 생기는지 적혀 있어요. 많이 고른 쪽으로 정해져요.");
    case "campfire": {
      if (v.camp[me]) return wait("🏕️ 골랐어요");
      const r = mine.hp / Math.max(1, mine.maxHp);
      if (r < 0.6) return g("act", "😴", "체력이 적으니 휴식을 추천해요", `지금 HP ${mine.hp}/${mine.maxHp} — 쉬면 회복돼요.`, { picks: ["rest"] });
      if (v.torch <= 2) return g("act", "🪵", "횃불이 부족해요 — 장작 추천", "모두가 함께 쓰는 횃불을 채워요.", { picks: ["wood"] });
      return g("act", "🔨", "체력이 넉넉하니 연마를 추천해요", "자주 쓰는 카드 한 장을 더 강하게 만들어요.", { picks: ["smith"] });
    }
    case "shop":
      if (v.shop?.[me].done) return wait("🛒 쇼핑 끝");
      return g("act", "🛒", `골드 ${mine.gold} — 필요한 것만 사요`, "안 사도 괜찮아요. 다 봤으면 「쇼핑 끝」을 눌러요.");
    default:
      return null;
  }
}

/** 상태 이상을 한 줄 우리말로 (적·영웅 자세히 보기). */
export const STATUS_HELP = {
  block: { emoji: "🛡️", name: "방어", text: "받는 피해를 이만큼 먼저 막아 줘요. 다음 차례가 되면 사라져요." },
  burn: { emoji: "🔥", name: "화상", text: "적 차례가 시작될 때 이만큼 피해(방어 무시). 그다음 1 줄어요." },
  weak: { emoji: "🌀", name: "약화", text: "주는 피해가 25% 줄어요. 숫자는 남은 라운드." },
  vuln: { emoji: "🎯", name: "취약", text: "받는 피해가 50% 늘어요. 숫자는 남은 라운드." },
  str: { emoji: "💪", name: "힘", text: "공격할 때마다 피해가 이만큼 더해져요." },
  stun: { emoji: "💫", name: "기절", text: "다음 행동을 쉬어요." },
  taunt: { emoji: "📣", name: "도발", text: "이번 라운드에 한 명을 노리는 공격을 모두 대신 받아요." },
} as const;

/** 단계마다 처음 한 번 보여 주는 설명 (그림 + 한 줄, 최대 3개). */
export const FIRST_TIPS: Partial<Record<GameState["phase"], { title: string; lines: [string, string][] }>> = {
  pick: {
    title: "처음 오셨나요? 이렇게 하는 게임이에요",
    lines: [
      ["🤝", "모두 한 팀! 던전 맨 아래의 🌑 어둠을 먹는 자를 쓰러뜨리면 함께 이겨요."],
      ["⚔️", "싸움은 영웅이 스스로 해요. 이길 때마다 새 카드를 골라 주면 더 강해져요."],
      ["🔥", "방에 들어갈 때마다 횃불이 1개씩 타요. 꺼지기 전에 내려가요."],
    ],
  },
  map: {
    title: "문 고르기",
    lines: [
      ["🚪", "3D 문이나 아래 칸을 눌러 투표해요. 가장 많이 고른 문이 열려요."],
      ["🔥", "문 하나를 열 때마다 횃불 1개가 타요. 0개면 모두 다치고 적이 강해져요."],
      ["💡", "보물 · 모닥불 · 상인에서 횃불을 채울 수 있어요."],
    ],
  },
  combat: {
    title: "싸움은 영웅이 알아서 해요",
    lines: [
      ["👀", "적 머리 위 = 다음 행동이에요. ⚔️12면 피해 12, 바닥의 붉은 화살이 노리는 사람이에요."],
      ["⚔️", "영웅들이 손에 든 카드로 번갈아 공격하고, 막고, 서로 지켜 줘요."],
      ["🎁", "내가 할 일은 준비! 문 · 카드 보상 · 유물 · 모닥불 · 상인에서 고른 것이 싸움 실력이 돼요."],
    ],
  },
  reward: {
    title: "카드 보상",
    lines: [
      ["🎁", "고른 카드는 내 덱에 들어가 이번 원정 내내 써요."],
      ["🎒", "덱이 너무 두꺼우면 좋은 카드가 늦게 나와요. 별로면 건너뛰어요."],
    ],
  },
  relic: { title: "유물", lines: [["✨", "낼 필요 없이 늘 켜져 있는 보너스예요. 모두에게 효과가 있어요."]] },
  event: { title: "사건", lines: [["❓", "모두 투표해서 정해요. 동점이면 🔦 횃불잡이가 고른 쪽이에요."]] },
  campfire: { title: "모닥불", lines: [["🏕️", "각자 하나만 골라요: 😴 회복 · 🔨 카드 강화 · 🪵 횃불 채우기"]] },
  shop: { title: "상인", lines: [["🛒", "골드는 각자 따로예요. 카드를 누르면 바로 사고, 🗑️ 로 약한 카드를 뺄 수 있어요."]] },
};
