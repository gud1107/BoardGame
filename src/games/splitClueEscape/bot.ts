import {
  answerOf,
  clockNoteText,
  fmtTime,
  fragmentsRevealed,
  mapNoteText,
  SHAPES,
  wireFallbackText,
  wireRuleText,
  type EscapeState,
  type SeatIndex,
} from "./engine";

/**
 * 방탈출 bots. A bot can't read the chat, so:
 * - as a clue holder it says what's on its own screen, the way a teammate
 *   would (positions, rule pages, notes, fragments) — it never says the answer
 *   it isn't holding;
 * - as the operator (all-bot games, or a seat a bot took over) it "listens"
 *   and enters the answer after a level-based delay, sometimes fumbling once.
 */

type Rng = () => number;
const lv = (level: number) => Math.max(1, Math.min(10, Math.round(level)));

/** ms before a bot starts talking about a new device (Lv.10 ≈ 3 s, Lv.1 ≈ 14 s) */
export function botFirstLineDelay(level: number, rng: Rng): number {
  const l = lv(level);
  return Math.round((15 - l * 1.2) * 1000 * (0.8 + rng() * 0.4));
}
/** ms between two of a bot's lines */
export function botNextLineDelay(level: number, rng: Rng): number {
  return Math.round((2600 - lv(level) * 120) * (0.8 + rng() * 0.5));
}

/** Lines a seat would say about the current device (empty = nothing on its screen). */
export function botClueLines(s: EscapeState, seat: SeatIndex): string[] {
  if (s.phase === "gameOver") return [];
  const p = s.puzzles[s.stage];
  const lines: string[] = [];
  switch (p.kind) {
    case "symbols": {
      const part = p.parts.find((x) => x.seat === seat);
      if (part) lines.push(`제 그림엔 ${part.positions.map((i) => `${i + 1}번째 ${p.seq[i]}`).join(", ")} 이렇게 있어요.`);
      break;
    }
    case "wires": {
      const h = p.pageHolders.find((x) => x.seat === seat);
      if (!h) break;
      const mine = h.pages.map((i) => p.pages[i]);
      const page = mine.find((pg) => pg.count === p.wires.length);
      lines.push(`저는 ${mine.map((pg) => pg.count).join("·")}가닥용 설명서를 갖고 있어요. 전선 몇 가닥이에요?`);
      if (page) {
        lines.push(`${page.count}가닥 설명서 읽어 드릴게요, 위에서부터 처음 맞는 걸로!`);
        page.rules.forEach((r, i) => lines.push(`${i + 1}) ${wireRuleText(r)}`));
        lines.push(`${page.rules.length + 1}) ${wireFallbackText(page)}`);
      } else {
        lines.push(`${p.wires.length}가닥이면 제 설명서엔 없네요. 다른 분 거예요!`);
      }
      break;
    }
    case "map": {
      if (p.viewer === seat) {
        const [r, c] = p.mark;
        const near = p.landmarks.find((l) => Math.abs(l.r - r) + Math.abs(l.c - c) === 1);
        lines.push(`지도에 X 표시가 위에서 ${r + 1}번째 줄, 왼쪽에서 ${c + 1}번째 칸에 있어요.`);
        if (near) lines.push(`${near.icon} ${near.name} 바로 ${near.r < r ? "아래" : near.r > r ? "위" : near.c < c ? "오른쪽" : "왼쪽"} 칸이에요.`);
      }
      const note = p.notes.find((n) => n.seat === seat);
      if (note) lines.push(`제 쪽지: "${mapNoteText(note)}"`);
      break;
    }
    case "code": {
      const mine = p.clues.filter((c) => c.seat === seat);
      mine.forEach((c, i) => lines.push(`${i === 0 ? "제 단서: " : "그리고 "}${c.text}`));
      break;
    }
    case "clock": {
      if (p.viewer === seat) lines.push(`시계 바늘이 ${fmtTime(p.shown)}을 가리키고 있어요.`);
      const note = p.notes.find((n) => n.seat === seat);
      if (note) lines.push(`제 쪽지: "${clockNoteText(note)}"`);
      break;
    }
    case "door": {
      const mine = fragmentsRevealed(s).filter((f) => f.seat === seat);
      if (mine.length) lines.push(`제 열쇠 조각: ${mine.map((f) => `${SHAPES[f.shape].glyph} ${SHAPES[f.shape].name} = ${f.digit}`).join(", ")}`);
      else lines.push("저는 열쇠 조각이 없어요!");
      break;
    }
  }
  return lines;
}

/** A plausible wrong answer for the current device (a bot's fumble). */
export function wrongAnswer(s: EscapeState, rng: Rng): string {
  const right = answerOf(s, s.stage);
  const p = s.puzzles[s.stage];
  for (let i = 0; i < 20; i++) {
    let v: string;
    switch (p.kind) {
      case "symbols": {
        const seq = [...p.seq];
        const k = Math.floor(rng() * seq.length);
        seq[k] = p.keypad[Math.floor(rng() * p.keypad.length)];
        v = seq.join(",");
        break;
      }
      case "wires":
        v = String(Math.floor(rng() * p.wires.length));
        break;
      case "map":
        v = `${Math.floor(rng() * p.size)},${Math.floor(rng() * p.size)}`;
        break;
      case "clock":
        v = `${p.shown.h}:${p.shown.m}`;
        break;
      default: {
        const d = right.split("");
        const k = Math.floor(rng() * d.length);
        d[k] = String((Number(d[k]) + 1 + Math.floor(rng() * 8)) % 10);
        v = d.join("");
      }
    }
    if (v !== right) return v;
  }
  return right.split("").reverse().join("") === right ? "x" : right.split("").reverse().join("");
}

export interface BotOperatorPlan {
  /** ms after the device opens */
  atMs: number;
  value: string;
}
/** The operator bot's entries for the current device: maybe one fumble, then the answer. */
export function botOperatorPlan(s: EscapeState, level: number, rng: Rng): BotOperatorPlan[] {
  const l = lv(level);
  const p = s.puzzles[s.stage];
  const weight = p.kind === "code" || p.kind === "wires" ? 1.35 : p.kind === "door" ? 1.1 : 1;
  const think = (48 - l * 3.6) * 1000 * weight * (0.75 + rng() * 0.5);
  const plan: BotOperatorPlan[] = [];
  if (rng() < (10 - l) * 0.045) plan.push({ atMs: Math.round(think * 0.7), value: wrongAnswer(s, rng) });
  plan.push({ atMs: Math.round(think), value: answerOf(s, s.stage) });
  return plan;
}
