"use client";

import { useEffect, useState } from "react";
import { BIND_ORDER, BIND_SLOTS, DEFAULT_BINDS, keyLabel, rebind, unbind, type BindAction, type Binds } from "./keybinds";

export interface PrismSettings {
  muted: boolean;
  noShake: boolean;
  reduceFlash: boolean;
  binds: Binds;
}

/**
 * ⚙ 설정: key rebinding + sound / screen-effect toggles. Used both in-game
 * (the stage is paused while it is open) and from the menu.
 */
export default function SettingsPanel({
  settings,
  onChange,
  onClose,
  closeLabel = "닫기",
  touch = false,
}: {
  settings: PrismSettings;
  onChange: (patch: Partial<PrismSettings>) => void;
  onClose: () => void;
  closeLabel?: string;
  touch?: boolean;
}) {
  const [capture, setCapture] = useState<{ action: BindAction; slot: number } | null>(null);
  const binds = settings.binds;

  // While waiting for a key, swallow it before the game's own key handler sees it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!capture) {
        if (e.code === "Escape") {
          e.preventDefault();
          e.stopImmediatePropagation();
          onClose();
        }
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code === "Escape") {
        setCapture(null);
        return;
      }
      if (e.code === "Backspace" || e.code === "Delete") {
        onChange({ binds: unbind(binds, capture.action, capture.slot) });
        setCapture(null);
        return;
      }
      onChange({ binds: rebind(binds, capture.action, capture.slot, e.code) });
      setCapture(null);
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [capture, binds, onChange, onClose]);

  const toggle = (k: "muted" | "noShake" | "reduceFlash", label: string) => (
    <label className="flex items-center gap-1.5">
      <input type="checkbox" checked={settings[k]} onChange={(e) => onChange({ [k]: e.target.checked })} /> {label}
    </label>
  );

  return (
    <div className="flex h-full min-h-0 flex-col text-white">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="text-sm font-black">⚙ 설정</div>
        <button type="button" onClick={onClose} className="rounded-md bg-white/90 px-3 py-1 text-xs font-bold text-slate-900">
          {closeLabel}
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1 text-xs">
        <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg bg-white/5 p-2">
          {toggle("muted", "소리 끄기")}
          {toggle("noShake", "화면 흔들림 끄기")}
          {toggle("reduceFlash", "번쩍임·잔상 줄이기")}
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <div className="font-bold">⌨️ 키 설정</div>
            <button type="button" onClick={() => onChange({ binds: { ...DEFAULT_BINDS } })} className="rounded bg-white/10 px-2 py-0.5 text-[11px] hover:bg-white/20">
              기본값 복원
            </button>
          </div>
          <p className="mb-1 text-[11px] text-white/50">
            {touch ? "키보드를 연결하면 바꿀 수 있어요. " : ""}칸을 누르고 원하는 키를 누르세요 · Backspace = 비우기 · Esc = 취소. 이미 쓰는 키를 고르면 원래 자리에서 빠집니다.
          </p>
          {capture && (
            <div className="mb-1 animate-pulse rounded bg-yellow-400/20 px-2 py-1 text-center font-bold text-yellow-200">
              「{BIND_ORDER.flatMap((g) => g.items).find((i) => i.id === capture.action)?.label}」에 쓸 키를 누르세요…
            </div>
          )}
          {BIND_ORDER.map((g) => (
            <div key={g.group} className="mb-1.5">
              <div className="px-1 text-[10px] font-bold tracking-wide text-yellow-300/80">{g.group}</div>
              {g.items.map((it) => (
                <div key={it.id} className="flex items-center gap-1 border-t border-white/10 py-0.5">
                  <div className="min-w-0 flex-1 truncate px-1">{it.label}</div>
                  {Array.from({ length: BIND_SLOTS }, (_, slot) => {
                    const code = binds[it.id][slot];
                    const on = capture?.action === it.id && capture.slot === slot;
                    return (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => setCapture(on ? null : { action: it.id, slot: Math.min(slot, binds[it.id].length) })}
                        className={`w-16 rounded border px-1 py-0.5 font-mono text-[11px] ${on ? "border-yellow-300 bg-yellow-400/30" : code ? "border-white/25 bg-white/10 hover:bg-white/20" : "border-dashed border-white/20 text-white/30 hover:bg-white/10"}`}
                      >
                        {on ? "…" : code ? keyLabel(code) : "+"}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
