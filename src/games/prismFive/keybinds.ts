/**
 * Rebindable keyboard controls (⚙ 설정 → 키 설정). Each action owns up to two
 * `KeyboardEvent.code`s; Esc is never bindable so the pause/settings escape
 * hatch always works.
 */

export type BindAction =
  | "left"
  | "right"
  | "up"
  | "down"
  | "light"
  | "heavy"
  | "poke"
  | "jump"
  | "dodge"
  | "s1"
  | "s2"
  | "s3"
  | "ult"
  | "assist"
  | "pause"
  | "help"
  | "mute";

export type Binds = Record<BindAction, string[]>;

export const BIND_SLOTS = 2;

export const BIND_ORDER: { group: string; items: { id: BindAction; label: string }[] }[] = [
  {
    group: "이동",
    items: [
      { id: "left", label: "왼쪽" },
      { id: "right", label: "오른쪽" },
      { id: "up", label: "안쪽 라인 (위)" },
      { id: "down", label: "바깥쪽 라인 (아래)" },
      { id: "jump", label: "점프" },
      { id: "dodge", label: "회피" },
    ],
  },
  {
    group: "공격",
    items: [
      { id: "light", label: "기본 공격 (누르고 있으면 무한 연타)" },
      { id: "heavy", label: "강공격" },
      { id: "poke", label: "견제기 (누르고 있으면 연사)" },
    ],
  },
  {
    group: "스킬·필살",
    items: [
      { id: "s1", label: "스킬 1" },
      { id: "s2", label: "스킬 2" },
      { id: "s3", label: "스킬 3" },
      { id: "ult", label: "필살기" },
      { id: "assist", label: "팀 어시스트" },
    ],
  },
  {
    group: "시스템",
    items: [
      { id: "pause", label: "일시정지 (Esc는 항상 동작)" },
      { id: "help", label: "단축키 보기" },
      { id: "mute", label: "소리 켜기/끄기" },
    ],
  },
];

export const DEFAULT_BINDS: Binds = {
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
  up: ["KeyW", "ArrowUp"],
  down: ["KeyS", "ArrowDown"],
  light: ["KeyJ", "KeyZ"],
  heavy: ["KeyK", "KeyX"],
  poke: ["KeyH", "KeyN"],
  jump: ["Space", "KeyC"],
  dodge: ["KeyL", "ShiftLeft"],
  s1: ["KeyU", "Digit1"],
  s2: ["KeyI", "Digit2"],
  s3: ["KeyO", "Digit3"],
  ult: ["KeyF", "KeyV"],
  assist: ["KeyG", "KeyB"],
  pause: ["KeyP"],
  help: ["Slash", "F1"],
  mute: ["KeyM"],
};

const ACTIONS = Object.keys(DEFAULT_BINDS) as BindAction[];

/** Merges a stored (possibly partial / corrupt) bind map over the defaults. */
export function sanitizeBinds(raw: unknown): Binds {
  const out: Binds = { ...DEFAULT_BINDS };
  if (!raw || typeof raw !== "object") return out;
  const r = raw as Record<string, unknown>;
  for (const a of ACTIONS) {
    const v = r[a];
    if (Array.isArray(v)) out[a] = v.filter((c): c is string => typeof c === "string" && c.length > 0 && c !== "Escape").slice(0, BIND_SLOTS);
  }
  return out;
}

/** Binds `code` to `action` in `slot`, removing it from wherever else it was. */
export function rebind(b: Binds, action: BindAction, slot: number, code: string): Binds {
  const next = {} as Binds;
  for (const a of ACTIONS) next[a] = b[a].filter((c) => c !== code);
  const list = [...next[action]];
  if (slot >= list.length) list.push(code);
  else list[slot] = code;
  next[action] = list.slice(0, BIND_SLOTS);
  return next;
}

export function unbind(b: Binds, action: BindAction, slot: number): Binds {
  return { ...b, [action]: b[action].filter((_, i) => i !== slot) };
}

/** code → action lookup used by the game loop. */
export function codeMap(b: Binds): Map<string, BindAction> {
  const m = new Map<string, BindAction>();
  for (const a of ACTIONS) for (const c of b[a]) if (!m.has(c)) m.set(c, a);
  return m;
}

const NAMED: Record<string, string> = {
  Space: "Space",
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ShiftLeft: "Shift",
  ShiftRight: "R-Shift",
  ControlLeft: "Ctrl",
  ControlRight: "R-Ctrl",
  AltLeft: "Alt",
  AltRight: "R-Alt",
  Enter: "Enter",
  Tab: "Tab",
  Backspace: "⌫",
  Slash: "?",
  Comma: ",",
  Period: ".",
  Semicolon: ";",
  Quote: "'",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
};

export function keyLabel(code: string): string {
  if (NAMED[code]) return NAMED[code];
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad")) return `Num${code.slice(6)}`;
  return code;
}

export function bindLabel(b: Binds, a: BindAction): string {
  return b[a].length ? b[a].map(keyLabel).join(" · ") : "(없음)";
}
