"use client";

import { isSfxEffectivelyMuted, useAudioSettingsStore } from "@/lib/audio/audioSettings";
import { utteranceVoice, type CharacterVoice } from "@/lib/audio/characterVoice";
import type { Passenger, Sign } from "./engine";

/**
 * Voices for 공포의 엘리베이터 (browser TTS — quality depends on the device's Korean voices).
 *
 * - Passengers say their line when the doors open. The voice comes from the body you see
 *   (woman/man) and the passenger's id only — people and monsters are spoken the same way, so
 *   the sound never gives away what the picture doesn't. Everyone is a little slow and hushed.
 * - The hidden one never says a word (its line is "……").
 * - The jump scare: the monster's own line, very low and slow.
 * - While waiting for the others: now and then a whisper from the hallway.
 * Off with the board's 🗣 button (remembered per device), and silent whenever sound effects are muted.
 */

const PREF_KEY = "horror-elevator-voice";
const listeners = new Set<() => void>();
export function voiceOn(): boolean {
  try {
    return window.localStorage.getItem(PREF_KEY) !== "0";
  } catch {
    return true;
  }
}
export function setVoiceOn(on: boolean) {
  try {
    window.localStorage.setItem(PREF_KEY, on ? "1" : "0");
  } catch {
    /* private mode */
  }
  if (!on) stopVoice();
  for (const l of listeners) l();
}
export function subscribeVoice(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window && voiceOn() && !isSfxEffectivelyMuted(useAudioSettingsStore.getState());

export function stopVoice() {
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
}

function speak(gender: "f" | "m", slot: number, text: string, pitch: number, rate: number, vol: number) {
  if (!canSpeak()) return;
  const cv: CharacterVoice = { gender, slot, pitch, rate, volume: vol, persona: "focused" };
  const u = utteranceVoice(cv);
  if (!u) return;
  try {
    const ut = new SpeechSynthesisUtterance(text);
    ut.lang = "ko-KR";
    if (u.voice) ut.voice = u.voice;
    ut.pitch = Math.max(0, Math.min(2, u.pitch));
    ut.rate = Math.max(0.1, Math.min(2, u.rate));
    ut.volume = Math.min(1, vol * useAudioSettingsStore.getState().sfxVolume);
    window.speechSynthesis.speak(ut);
  } catch {
    // an old WebView without SpeechSynthesisUtterance — stay silent
  }
}

const FEMALE = new Set(["rb-denim", "rb-suit-f", "rb-leather"]);
/** woman or man, by the body the 3D hall draws (forms.ts) — loaded lazily, it pulls in three.js */
async function genderOf(p: Passenger): Promise<"f" | "m"> {
  try {
    const { formFor } = await import("./three/forms");
    return FEMALE.has(formFor(p.look, p.body.form ?? null, { wet: p.body.wet, badge: p.badge }).model) ? "f" : "m";
  } catch {
    return p.id % 2 ? "f" : "m";
  }
}

let lineToken = 0;
/** The passenger at the doors says its line (cut off when the next one comes). */
export function speakPassenger(p: Passenger) {
  const token = ++lineToken;
  stopVoice();
  if (!canSpeak() || !p.line || /^[.…\s]+$/.test(p.line)) return;
  void genderOf(p).then((g) => {
    if (token !== lineToken) return;
    // per passenger, not per kind: a small spread around the gender's band
    const spread = ((p.id * 37 + p.look.skin * 11 + p.look.hair * 5) % 9) / 9 - 0.5;
    const pitch = (g === "f" ? 1.12 : 0.82) + spread * 0.22;
    speak(g, p.id, p.line, pitch, 0.9, 0.85);
  });
}

const SCARE_LINES: Partial<Record<Sign, string>> = {
  reaper: "같이… 가야지…",
  redMask: "나… 예뻐…?",
  echo: "문 열어줘… 문 열어줘…",
  smile: "히히히…",
  wet: "같이… 들어가자…",
  fifth: "……눈… 마주쳤지…",
  twin: "이제… 내가 너야…",
  tall: "포… 포… 포…",
  tails: "간… 하나만…",
};
/** the jump scare: the monster's line, low and slow, over the growl */
export function speakScare(sign: Sign | null) {
  stopVoice();
  const line = (sign && SCARE_LINES[sign]) ?? "같이… 올라가요…";
  speak("f", 3, line, 0.05, 0.62, 1);
}

const WHISPERS = ["뒤… 돌아보지 마…", "거기… 누구 있어요…?", "문… 열어 줘…", "같이… 내려가자…", "오…층… 오…층…", "아직… 안 끝났어…", "네 이름… 알아…"];
/** a whisper from somewhere down the hall (cosmetic, while waiting for the others) */
export function speakWhisper() {
  const line = WHISPERS[Math.floor(Math.random() * WHISPERS.length)];
  speak(Math.random() < 0.5 ? "f" : "m", 7, line, 0.35, 0.7, 0.45);
}
