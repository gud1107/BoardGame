import { getSoundEngine } from "@/lib/audio/soundEngine";
import type { WeaponKind } from "./analyze";
import type { InkEvent } from "./engine";
import { haptic, impactSound } from "@/games/shared/impact";

/**
 * Maps 낙서 결투 moments onto the project's shared, code-synthesized SFX
 * (src/lib/audio/soundEngine.ts — no mp3 assets). Reuses existing cues only.
 */

type ShotEvent = Extract<InkEvent, { kind: "shot" }>;

export function playCardRevealSound() {
  getSoundEngine().playCardFlick();
}

export function playLaunchSound() {
  getSoundEngine().playCardDrawWhoosh();
}

export function playImpactSound(ev: ShotEvent) {
  playImpactKind(ev.stats.kind, ev.hits.length, ev.killed.length, ev.crit);
}

/** Impact cue from the bare facts (moving mode's events carry no full ShotEvent). */
export function playImpactKind(kind: WeaponKind, hitCount: number, killedCount: number, crit: boolean) {
  const sfx = getSoundEngine();
  // 잉크 포탄이 떨어지는 무게: 공용 효과음 위에 철퍽·쾅 레이어를 깐다
  if (killedCount > 0) {
    sfx.playEliminationSlam();
    impactSound("crit", 1);
    haptic([45, 35, 60]);
    return;
  }
  if (hitCount === 0) {
    sfx.playPassWhiff();
    impactSound("splat", 0.35);
    return;
  }
  impactSound(kind === "bomb" ? "boom" : kind === "lightning" ? "crack" : kind === "spear" ? "thump" : "splat", crit ? 1 : 0.55 + Math.min(0.35, hitCount * 0.12));
  if (crit || kind === "bomb") haptic(40);
  switch (kind) {
    case "bomb":
      sfx.playMineBlast();
      return;
    case "lightning":
      sfx.playLwaClashSpark();
      return;
    case "spear":
      sfx.playCardSubmitImpact();
      return;
    default:
      sfx.playCardSlam(crit);
  }
}

export function playWallSound() {
  getSoundEngine().playWoodTap();
}

export function playMyTurnSound() {
  getSoundEngine().playMyTurnChime();
}

export function playScribbleTick() {
  getSoundEngine().playUiClickTick();
}

export function playVictorySound() {
  getSoundEngine().playFinishFanfare();
}
