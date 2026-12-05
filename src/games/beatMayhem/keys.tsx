"use client";

import { useEffect, useRef, useState } from "react";
import { LANES, LANE_COLORS } from "./data";

/**
 * 박자 난장판 키 설정 — 줄 1~4(기본 D F J K)와 장난 쏘기(기본 Space).
 *
 * 설정은 이 기기의 `beat-mayhem:prefs`(보기·빠르기 등과 같은 묶음)에 저장된다. 게임 화면의 ⚙️·무대 위
 * ⌨️ 버튼·대기실·연습 설정 어디서든 같은 패널(`KeyBindPanel`)로 바꾼다 — 곡 도중에도 바꿀 수 있다.
 */

export const PREF_KEY = "beat-mayhem:prefs";
/** 줄 1~4, 장난 쏘기 */
export const DEFAULT_KEYS = ["KeyD", "KeyF", "KeyJ", "KeyK", "Space"];
export const KEY_SLOTS = ["1번 줄", "2번 줄", "3번 줄", "4번 줄", "⚡ 장난"];
/** 키 설정에 쓸 수 없는 키 (취소·포커스 이동·시스템) */
export const UNBINDABLE = new Set(["Escape", "Tab", "MetaLeft", "MetaRight", "ContextMenu", "F5", "F11", "F12"]);
/** 내 키에 안 쓴 경우에만 통하는 예비 키 */
export const SPARE_LANE: Record<string, number> = { ArrowLeft: 0, ArrowDown: 1, ArrowUp: 2, ArrowRight: 3 };
export const SPARE_PRANK = "Enter";

/** 자주 쓰는 배치 (한 번에 바꾸기) */
export const KEY_PRESETS: { name: string; keys: string[] }[] = [
  { name: "D F J K", keys: DEFAULT_KEYS },
  { name: "S D K L", keys: ["KeyS", "KeyD", "KeyK", "KeyL", "Space"] },
  { name: "A S K L", keys: ["KeyA", "KeyS", "KeyK", "KeyL", "Space"] },
  { name: "Z X , .", keys: ["KeyZ", "KeyX", "Comma", "Period", "Space"] },
  { name: "← ↓ ↑ →", keys: ["ArrowLeft", "ArrowDown", "ArrowUp", "ArrowRight", "Enter"] },
  { name: "1 2 3 4", keys: ["Digit1", "Digit2", "Digit3", "Digit4", "Space"] },
];

export function validKeys(v: unknown): string[] {
  if (!Array.isArray(v) || v.length !== DEFAULT_KEYS.length) return DEFAULT_KEYS;
  if (!v.every((k) => typeof k === "string" && k.length > 0 && k.length < 24 && !UNBINDABLE.has(k))) return DEFAULT_KEYS;
  return new Set(v).size === v.length ? (v as string[]) : DEFAULT_KEYS;
}

const ARROW_LABEL: Record<string, string> = { ArrowLeft: "←", ArrowDown: "↓", ArrowUp: "↑", ArrowRight: "→" };
const PUNCT_LABEL: Record<string, string> = { Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Backslash: "\\", BracketLeft: "[", BracketRight: "]", Minus: "-", Equal: "=", Backquote: "`" };
const MOD_LABEL: Record<string, string> = { ShiftLeft: "왼Shift", ShiftRight: "오른Shift", ControlLeft: "왼Ctrl", ControlRight: "오른Ctrl", AltLeft: "왼Alt", AltRight: "오른Alt" };
/** KeyboardEvent.code → 화면에 보일 짧은 글자 */
export function keyLabel(code: string): string {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad")) return `넘패드${code.slice(6)}`;
  return ARROW_LABEL[code] ?? PUNCT_LABEL[code] ?? MOD_LABEL[code] ?? code;
}

/** 저장된 키만 읽기 (대기실처럼 게임 화면 밖에서 쓸 때) */
export function loadKeys(): string[] {
  try {
    return validKeys(JSON.parse(window.localStorage.getItem(PREF_KEY) ?? "{}").keys);
  } catch {
    return DEFAULT_KEYS;
  }
}

/** 키만 저장 (다른 설정은 그대로 둔다) */
export function saveKeys(keys: string[]) {
  try {
    const v = JSON.parse(window.localStorage.getItem(PREF_KEY) ?? "{}");
    window.localStorage.setItem(PREF_KEY, JSON.stringify({ ...(v && typeof v === "object" ? v : {}), keys }));
  } catch {
    /* 저장 안 돼도 됨 */
  }
}

/** slot 칸에 code 키를 넣는다. 이미 다른 칸에 쓰던 키면 서로 맞바꾼다. */
export function rebind(keys: string[], slot: number, code: string): string[] {
  const next = [...keys];
  const other = next.indexOf(code);
  if (other >= 0 && other !== slot) next[other] = next[slot];
  next[slot] = code;
  return next;
}

const chip = "rounded-full border px-2.5 py-1";
const chipOff = "border-white/15 light:border-slate-300";

/**
 * 키 설정 칸들. 칸을 누른 뒤 아무 키나 누르면 그 키로 바뀐다 (Esc = 취소).
 * 칸을 고르는 동안에는 그 키가 게임 입력으로 새지 않는다 (window 캡처 단계에서 가로챔).
 */
export function KeyBindPanel({ keys, onChange, onClick, compact }: { keys: string[]; onChange: (keys: string[]) => void; onClick?: () => void; compact?: boolean }) {
  const [binding, setBinding] = useState<number | null>(null);
  const live = useRef({ keys, onChange });
  useEffect(() => {
    live.current = { keys, onChange };
  });

  useEffect(() => {
    if (binding === null) return;
    const grab = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.code === "Escape" || !e.code) {
        setBinding(null);
        return;
      }
      if (UNBINDABLE.has(e.code)) return;
      live.current.onChange(rebind(live.current.keys, binding, e.code));
      // 다음 칸으로 넘어가 줄 1~4를 한 번에 정할 수 있게 (장난 칸 다음엔 끝)
      setBinding(binding < KEY_SLOTS.length - 1 ? binding + 1 : null);
    };
    window.addEventListener("keydown", grab, true);
    return () => window.removeEventListener("keydown", grab, true);
  }, [binding]);

  const isDefault = keys.every((k, i) => k === DEFAULT_KEYS[i]);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {!compact && <span>키 설정</span>}
        {KEY_SLOTS.map((label, i) => (
          <button
            key={label}
            type="button"
            onClick={(e) => {
              // 포커스를 빼 둔다: 안 그러면 Space를 새 키로 고를 때 손을 떼는 순간 이 버튼이 다시 눌린다
              e.currentTarget.blur();
              onClick?.();
              setBinding(binding === i ? null : i);
            }}
            aria-label={`${label} 키 바꾸기 (지금 ${keyLabel(keys[i])})`}
            className={`flex items-center gap-1 ${chip} ${binding === i ? "animate-pulse border-amber-300 bg-amber-400/20 text-amber-100 light:text-amber-800" : chipOff}`}
            style={i < LANES ? { borderLeftColor: LANE_COLORS[i], borderLeftWidth: 4 } : undefined}
          >
            <span className="text-white/50 light:text-slate-500">{label}</span>
            <b className="min-w-[1.2rem] text-center text-white light:text-slate-900">{binding === i ? "…" : keyLabel(keys[i])}</b>
          </button>
        ))}
        {!isDefault && (
          <button type="button" onClick={() => { onClick?.(); setBinding(null); onChange(DEFAULT_KEYS); }} className={`${chip} ${chipOff}`}>
            ↺ 기본
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-white/50 light:text-slate-500">빠른 배치</span>
        {KEY_PRESETS.map((p) => {
          const on = p.keys.every((k, i) => k === keys[i]);
          return (
            <button
              key={p.name}
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onClick?.();
                setBinding(null);
                onChange(p.keys);
              }}
              className={`${chip} ${on ? "border-fuchsia-400 bg-fuchsia-500/20 text-fuchsia-100 light:text-fuchsia-800" : chipOff}`}
            >
              {p.name}
            </button>
          );
        })}
      </div>
      <span className="break-keep text-white/50 light:text-slate-500">
        {binding !== null ? `${KEY_SLOTS[binding]}에 쓸 키를 누르세요 (Esc 취소 · 이미 쓰는 키면 서로 바뀜 · 누르면 다음 칸으로)` : "칸을 누른 뒤 원하는 키를 누르세요 — 곡 도중에도 바로 바뀌어요. 안 쓴 화살표 · Enter는 예비 키로 통해요."}
      </span>
    </div>
  );
}

/** 게임 화면 밖(연습 설정·대기실)에서 쓰는 키 설정 — 저장소에서 읽고 바로 저장한다 */
export function KeyBindStandalone() {
  const [keys, setKeys] = useState<string[]>(DEFAULT_KEYS);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    /* eslint-disable-next-line react-hooks/set-state-in-effect -- 저장된 키는 마운트 뒤에 읽는다 (서버 렌더와 맞추기) */
    setKeys(loadKeys());
  }, []);
  return (
    <div className="flex w-full flex-col gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-left text-xs text-white/70 light:border-slate-200 light:bg-white light:text-slate-600">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex items-center justify-between gap-2 font-semibold">
        <span>
          ⌨️ 내 키: <b className="text-white light:text-slate-900">{keys.slice(0, LANES).map(keyLabel).join(" ")}</b> · 장난 <b className="text-white light:text-slate-900">{keyLabel(keys[LANES])}</b>
        </span>
        <span className="text-white/50 light:text-slate-500">{open ? "닫기 ▲" : "바꾸기 ▼"}</span>
      </button>
      {open && (
        <KeyBindPanel
          compact
          keys={keys}
          onChange={(k) => {
            setKeys(k);
            saveKeys(k);
          }}
        />
      )}
    </div>
  );
}
