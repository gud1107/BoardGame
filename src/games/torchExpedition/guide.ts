import { CARDS, CLASS_IDS, CLASSES, ENEMIES, ROOMS, type CardDef } from "./content";
import { applyAction, attackTarget, canPlay, cardCost, cardFx, cardName, moveOf, seatPending, type CardInst, type EnemyState, type GameState, type Seat } from "./engine";

/**
 * 처음 하는 사람을 위한 "지금 할 일" 길잡이 — 화면에 이미 보이는 정보(예고·손패·체력)만으로 한 줄 조언을 만든다.
 * 순수 함수라 규칙에 영향이 없고, 다른 사람 화면과도 무관하다. 최선의 수를 푸는 게 아니라 "왜 이걸 누르면
 * 되는지"를 알려 주는 것이 목적: ① 지금 쓰러뜨릴 수 있나 ② 맞기 전에 막아야 하나 ③ 아니면 공격.
 */

export interface Guide {
  tone: "act" | "warn" | "wait";
  icon: string;
  title: string;
  body: string;
  /** 추천 카드(손패 uid · 보상/상점 카드 uid) */
  cards: number[];
  /** 추천 문·유물 번호, 모닥불 선택 등 */
  picks: (number | string)[];
  endTurn: boolean;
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

/** 이 카드를 이 적에게 냈을 때 줄어드는 HP. 엔진을 한 번 돌려 보는 것이라 힘·약화·취약·방어가 모두 반영된다. */
export function previewDamage(v: GameState, me: Seat, uid: number, enemy: EnemyState): number {
  if (!canPlay(v, me, uid, enemy.uid)) return 0;
  const after = applyAction(v, { type: "PLAY", seat: me, uid, target: enemy.uid });
  if (!after.combat) return enemy.hp;
  const left = after.combat.enemies.find((e) => e.uid === enemy.uid)?.hp ?? 0;
  return Math.max(0, enemy.hp - Math.max(0, left));
}

const has = (c: CardInst, ...ks: string[]) => cardFx(c).some((f) => ks.includes(f.k));
const hurts = (d: CardDef) => d.type === "attack";
const list = (seats: Seat[], names: Record<Seat, string>) => seats.map((s) => names[s] ?? `${s + 1}번`).join(", ");

export function guideOf(v: GameState, me: Seat, names: Record<Seat, string>, selected: CardInst | null): Guide | null {
  const g = (tone: Guide["tone"], icon: string, title: string, body: string, more: Partial<Guide> = {}): Guide => ({ tone, icon, title, body, cards: [], picks: [], endTurn: false, ...more });
  const waiting = v.heroes.map((_, s) => s).filter((s) => s !== me && seatPending(v, s));
  const wait = (done: string) => g("wait", "⏳", done, waiting.length ? `${list(waiting, names)} 님을 기다리고 있어요.` : "곧 이어져요.");
  const mine = v.heroes[me];

  switch (v.phase) {
    case "pick": {
      if (mine.cls) return wait(`${CLASSES[mine.cls].emoji} ${CLASSES[mine.cls].name} 준비 완료!`);
      const free = CLASS_IDS.filter((c) => !v.heroes.some((h) => h.cls === c));
      const easy = (["knight", "cleric", "mage", "blade"] as const).find((c) => free.includes(c));
      return g("act", "🧭", "함께 갈 영웅을 한 명 골라요", easy ? `처음이라면 ${CLASSES[easy].emoji} ${CLASSES[easy].name} 추천 — ${easy === "knight" ? "체력이 가장 많아 잘 안 쓰러져요." : easy === "cleric" ? "체력을 회복할 수 있어 버티기 쉬워요." : easy === "mage" ? "불을 붙여 두면 적이 알아서 닳아요." : "공격 카드만 잘 내도 강해요."}` : "남은 영웅을 골라요.", { picks: easy ? [easy] : [] });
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
      return combatGuide(v, me, names, selected, g, wait);
    case "reward": {
      const offer = v.offers[me];
      if (!offer) return wait("🎁 카드를 골랐어요");
      const best = [...offer].sort((a, b) => CARDS[b.id].value - CARDS[a.id].value)[0];
      return g("act", "🎁", "이긴 보상! 카드 한 장을 내 덱에 넣어요", "고른 카드는 다음 전투부터 손에 들어와요. 마음에 드는 게 없으면 건너뛰어도 괜찮아요.", { cards: best ? [best.uid] : [] });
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

function combatGuide(
  v: GameState,
  me: Seat,
  names: Record<Seat, string>,
  selected: CardInst | null,
  g: (tone: Guide["tone"], icon: string, title: string, body: string, more?: Partial<Guide>) => Guide,
  wait: (done: string) => Guide,
): Guide {
  const c = v.combat!;
  const h = c.heroes[me];
  if (h.down) return g("wait", "😵", "쓰러졌어요", "동료가 이기면 다시 일어나요. 조금만 응원해 주세요!");
  if (h.ended) return wait("✔ 턴을 마쳤어요");
  if (selected) {
    const t = CARDS[selected.id].target;
    return t === "enemy"
      ? g("act", "👆", `「${cardName(selected)}」 — 누구에게 쓸까요?`, "노란 고리가 빛나는 적을 눌러요. 숫자는 줄어들 체력이에요.")
      : g("act", "👆", `「${cardName(selected)}」 — 누구에게 쓸까요?`, "초록 고리가 빛나는 동료를 눌러요. 나에게 써도 돼요.");
  }
  const alive = c.enemies.filter((e) => e.hp > 0);
  const downed = c.heroes.some((x) => x.down);
  const usable = h.hand.filter((x) => cardCost(x) >= 0 && cardCost(x) <= h.energy && (CARDS[x.id].target !== "downed" || downed));
  if (!usable.length) return g("act", "⏭", h.hand.length ? "더 낼 카드가 없어요 → 턴 종료" : "손패를 다 썼어요 → 턴 종료", "다음 라운드에 ⚡에너지와 카드 5장을 새로 받아요.", { endTurn: true });

  const threat = threatOf(v);
  const hp = v.heroes[me].hp;
  // ① 지금 쓰러뜨릴 수 있는 적
  for (const e of [...alive].sort((a, b) => a.hp - b.hp)) {
    const kill = usable.filter((x) => CARDS[x.id].target === "enemy" && hurts(CARDS[x.id]) && previewDamage(v, me, x.uid, e) >= e.hp).sort((a, b) => cardCost(a) - cardCost(b))[0];
    if (kill) return g("act", "🎯", `「${ENEMIES[e.id].name}」 지금 쓰러뜨릴 수 있어요!`, `「${cardName(kill)}」 카드를 쓰면 끝 — 쓰러진 적은 공격하지 못해요.`, { cards: [kill.uid] });
  }
  // ② 막기: 나 → 위험한 동료
  if (threat[me] > 0) {
    const guard = usable.filter((x) => has(x, "block", "blockAll", "blockT") && !hurts(CARDS[x.id]));
    if (guard.length)
      return g(threat[me] >= hp ? "warn" : "act", "🛡️", threat[me] >= hp ? `위험! 이대로면 쓰러져요 (피해 ${threat[me]})` : `적이 나를 노려요 — 피해 ${threat[me]}`, "빛나는 방어 카드를 내면 그만큼 덜 아파요.", { cards: guard.map((x) => x.uid) });
  }
  const ally = c.heroes.findIndex((x, s) => s !== me && !x.down && threat[s] >= v.heroes[s].hp);
  if (ally >= 0) {
    const help = usable.filter((x) => has(x, "blockT", "blockAll", "heal", "healAll", "taunt"));
    if (help.length) return g("warn", "🤝", `${names[ally] ?? `${ally + 1}번`} 님이 위험해요!`, "빛나는 카드로 동료를 지켜 주세요.", { cards: help.map((x) => x.uid) });
  }
  if (hp <= v.heroes[me].maxHp * 0.5) {
    const heal = usable.filter((x) => has(x, "heal", "healAll"));
    if (heal.length) return g("act", "💖", "체력이 절반 아래예요", "빛나는 회복 카드를 써 보세요.", { cards: heal.map((x) => x.uid) });
  }
  // ③ 공격 → 나머지
  const hit = usable.filter((x) => hurts(CARDS[x.id]) || has(x, "burn"));
  if (hit.length) return g("act", "⚔️", threat[me] > 0 ? "막을 카드가 없으니 공격해요" : "지금은 맞을 걱정이 없어요 — 공격!", `⚡${h.energy} 남았어요. 빛나는 카드를 눌러 적의 체력을 깎아요.`, { cards: hit.map((x) => x.uid) });
  return g("act", "🎴", `아직 ⚡${h.energy} 남았어요`, "빛나는 카드를 더 내거나, 다 했으면 턴 종료를 눌러요.", { cards: usable.map((x) => x.uid), endTurn: true });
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
      ["🃏", "카드를 내서 싸우고, 이길 때마다 새 카드를 얻어 강해져요."],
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
    title: "싸우는 법 — 세 가지만 기억해요",
    lines: [
      ["👀", "적 머리 위 = 다음 행동이에요. ⚔️12면 피해 12, 바닥의 붉은 화살이 노리는 사람이에요."],
      ["🃏", "카드 왼쪽 위 숫자만큼 ⚡에너지를 써요. 매 라운드 ⚡3으로 여러 장 낼 수 있어요."],
      ["⏭", "다 냈으면 턴 종료! 모두 끝내면 적이 움직이고, 새 카드 5장을 받아요."],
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
