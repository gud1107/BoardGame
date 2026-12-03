import { VRM_MODEL_GENDER, VRM_WARDROBE, type VrmModel } from "@/lib/character/avatar";
import type { PersonLook } from "@/games/shared/three/SeatedPerson";
import { modelFor } from "@/games/shared/three/VrmPerson";

/** The classic VRoid bodies whose own outfit is a school uniform (VRM_WARDROBE). */
const GIRL_UNIFORMS: readonly VrmModel[] = ["vroid-d", "vroid-shino"];
const BOY_UNIFORM: VrmModel = "vroid-fumiriya";

/**
 * The player's own character in a school uniform: classic-family bodies keep their face and hair and
 * borrow a uniform top/skirt/shoes (girls: red- or blue-ribbon 교복 by seat, boys: the necktie 교복);
 * bodies outside that family (Seed-san, Tanis, the photo-real ones…) can't be re-dressed, so they
 * come as the uniform model itself. Painted uniform colours are kept (no outfit tint).
 */
export function inUniform(look: PersonLook, seed: number): PersonLook {
  const model = modelFor(look, seed);
  const gender = VRM_MODEL_GENDER[model];
  const uniform = gender === "f" ? (GIRL_UNIFORMS.includes(model) ? model : GIRL_UNIFORMS[seed % 2]) : BOY_UNIFORM;
  if (VRM_WARDROBE[model]) {
    if (model === uniform) return { ...look, model, outfitFrom: undefined, shoesFrom: undefined, outfitDye: false };
    return { ...look, model, outfitFrom: uniform, shoesFrom: uniform, outfitDye: false };
  }
  return { ...look, model: uniform, gender, hairFrom: undefined, outfitFrom: undefined, shoesFrom: undefined, hairDye: false, outfitDye: false };
}
