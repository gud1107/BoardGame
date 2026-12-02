/**
 * App-style menu sounds (2026-12-02): the short ticks/chirps that make the
 * hub feel like a console menu instead of a web page — a soft tick as focus
 * moves between game cards, a rising two-note chirp on "enter", a falling
 * one on "back/close", and so on. All synthesized (same no-asset,
 * no-licensing reasoning as `soundEngine.ts`) on that engine's shared
 * AudioContext, through their own gain so they follow `uiMuted` instead of
 * the game SFX flags.
 *
 * Callers: `AppUiSounds.tsx` (one delegated listener for the whole site),
 * `Overlay.tsx` (open/close), `SoundToggleButton.tsx`.
 */

import { useAudioSettingsStore } from "./audioSettings";
import { getSoundEngine } from "./soundEngine";

export type UiSoundKind = "move" | "tap" | "select" | "back" | "toggleOn" | "toggleOff" | "open" | "close";

/** Fired on `window` the first time a UI sound is actually heard while the one-time prompt is still unanswered. */
export const UI_SOUND_FIRST_PLAY_EVENT = "ui-sound-first-play";

const COOLDOWN_MS: Record<UiSoundKind, number> = {
  move: 40,
  tap: 50,
  select: 80,
  back: 80,
  toggleOn: 60,
  toggleOff: 60,
  open: 120,
  close: 120,
};

const lastPlayed = new Map<UiSoundKind, number>();
let uiGain: GainNode | null = null;
let gainCtx: AudioContext | null = null;
let firstPlayAnnounced = false;

function output(ctx: AudioContext): GainNode {
  if (!uiGain || gainCtx !== ctx) {
    uiGain = ctx.createGain();
    uiGain.gain.value = 0.9;
    uiGain.connect(ctx.destination);
    gainCtx = ctx;
  }
  return uiGain;
}

/** One enveloped oscillator blip: `from`→`to` Hz over `dur` seconds, starting `delay` seconds from now. */
function blip(
  ctx: AudioContext,
  out: AudioNode,
  { from, to, dur, peak, delay = 0, type = "sine" }: { from: number; to: number; dur: number; peak: number; delay?: number; type?: OscillatorType },
) {
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t0);
  osc.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(out);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

/** Short band-passed noise puff — the "air" under open/close. */
function puff(ctx: AudioContext, out: AudioNode, { from, to, dur, peak }: { from: number; to: number; dur: number; peak: number }) {
  const t0 = ctx.currentTime;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = 1.2;
  bp.frequency.setValueAtTime(from, t0);
  bp.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + dur * 0.35);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(bp).connect(g).connect(out);
  src.start(t0);
}

function render(kind: UiSoundKind, ctx: AudioContext, out: AudioNode) {
  // ±3% pitch jitter so rapid repeats (scrolling through cards) don't sound robotic.
  const j = 0.97 + Math.random() * 0.06;
  switch (kind) {
    case "move":
      blip(ctx, out, { from: 1900 * j, to: 1500 * j, dur: 0.028, peak: 0.07 });
      break;
    case "tap":
      blip(ctx, out, { from: 1050 * j, to: 640 * j, dur: 0.05, peak: 0.1, type: "triangle" });
      break;
    case "select":
      blip(ctx, out, { from: 880, to: 900, dur: 0.06, peak: 0.1, type: "triangle" });
      blip(ctx, out, { from: 1318, to: 1340, dur: 0.11, peak: 0.1, type: "triangle", delay: 0.05 });
      break;
    case "back":
      blip(ctx, out, { from: 1046, to: 1020, dur: 0.06, peak: 0.08, type: "triangle" });
      blip(ctx, out, { from: 698, to: 660, dur: 0.1, peak: 0.08, type: "triangle", delay: 0.05 });
      break;
    case "toggleOn":
      blip(ctx, out, { from: 700, to: 1150, dur: 0.07, peak: 0.09 });
      break;
    case "toggleOff":
      blip(ctx, out, { from: 1100, to: 620, dur: 0.07, peak: 0.08 });
      break;
    case "open":
      blip(ctx, out, { from: 420, to: 980, dur: 0.13, peak: 0.06 });
      puff(ctx, out, { from: 600, to: 2600, dur: 0.16, peak: 0.05 });
      break;
    case "close":
      blip(ctx, out, { from: 900, to: 420, dur: 0.11, peak: 0.055 });
      puff(ctx, out, { from: 2400, to: 500, dur: 0.13, peak: 0.04 });
      break;
  }
}

/**
 * Plays a menu sound if menu sounds are on. `fromGesture: false` (hover,
 * focus moved by script) never creates/resumes the AudioContext — browsers
 * only allow that inside a real click/tap/key handler, so those cues stay
 * silent until the visitor's first click. Returns whether it played.
 */
export function playUiSound(kind: UiSoundKind, { fromGesture = true }: { fromGesture?: boolean } = {}): boolean {
  if (typeof window === "undefined") return false;
  const settings = useAudioSettingsStore.getState();
  if (settings.uiMuted) return false;
  const engine = getSoundEngine();
  if (!fromGesture && !engine.isContextRunning()) return false;
  const now = performance.now();
  const last = lastPlayed.get(kind);
  if (last !== undefined && now - last < COOLDOWN_MS[kind]) return false;
  const ctx = engine.getAudioContext();
  if (!ctx) return false;
  lastPlayed.set(kind, now);
  render(kind, ctx, output(ctx));
  if (!settings.uiPromptSeen && !firstPlayAnnounced) {
    firstPlayAnnounced = true;
    window.dispatchEvent(new Event(UI_SOUND_FIRST_PLAY_EVENT));
  }
  return true;
}
