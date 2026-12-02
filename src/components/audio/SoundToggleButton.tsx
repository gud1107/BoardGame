"use client";

import { useState } from "react";
import { useAudioSettingsStore } from "@/lib/audio/audioSettings";
import { getSoundEngine } from "@/lib/audio/soundEngine";
import { playUiSound } from "@/lib/audio/uiSound";
import SoundSettingsModal from "./SoundSettingsModal";

/**
 * Global sound widget for `SiteHeader` — one-tap master toggle plus a small
 * ⚙ affordance that opens `SoundSettingsModal` for the BGM/SFX sliders. The
 * toggle click is also, for many visitors, the very first user gesture of
 * the session — it calls `getSoundEngine().unlock()` to satisfy the browser
 * autoplay policy (resumes the shared AudioContext) at the same moment it
 * flips the flag.
 *
 * Three states since menu sounds were split out (2026-12-02, `uiMuted`):
 *  🔈 game audio muted, menu sounds on (the first-visit default) → tap: turn game audio on too
 *  🔊 everything on                                              → tap: mute everything
 *  🔇 everything muted                                           → tap: turn everything on
 */
export default function SoundToggleButton() {
  const masterMuted = useAudioSettingsStore((s) => s.masterMuted);
  const uiMuted = useAudioSettingsStore((s) => s.uiMuted);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const state = !masterMuted ? "all" : uiMuted ? "none" : "ui";
  const icon = state === "all" ? "🔊" : state === "ui" ? "🔈" : "🔇";
  const label =
    state === "all"
      ? "소리 모두 끄기"
      : state === "ui"
        ? "메뉴 효과음만 켜짐 — 눌러서 게임 소리도 켜기"
        : "소리 켜기";

  function handleToggle() {
    const store = useAudioSettingsStore.getState();
    store.markUiPromptSeen(); // they found the control — no need for the first-sound toast
    getSoundEngine().unlock();
    if (state === "all") {
      store.setMasterMuted(true);
      store.setUiMuted(true);
      return;
    }
    store.setMasterMuted(false);
    store.setUiMuted(false);
    getSoundEngine().playWoodTap(); // audible confirmation right as game sound turns on
    playUiSound("toggleOn");
  }

  return (
    <div className="flex items-center gap-1" data-ui-sound="none">
      <button
        onClick={handleToggle}
        className="grid h-8 w-8 place-items-center rounded-full border border-white/15 text-sm text-white/70 transition hover:border-white/30 hover:text-white light:border-slate-300 light:text-slate-600 light:hover:border-slate-400 light:hover:text-slate-900"
        aria-label={label}
        title={label}
      >
        {icon}
      </button>
      <button
        onClick={() => {
          playUiSound("tap");
          setSettingsOpen(true);
        }}
        className="grid h-6 w-6 place-items-center rounded-full text-[11px] text-white/40 transition hover:text-white/70 light:text-slate-400 light:hover:text-slate-600"
        aria-label="사운드 설정 열기"
        title="사운드 설정"
      >
        ⚙
      </button>
      {settingsOpen && <SoundSettingsModal onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
