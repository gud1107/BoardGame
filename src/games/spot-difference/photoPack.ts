/**
 * "📷 실사 사진" stage pack — real CC0 photos (photoPack.generated.ts, built by
 * scripts/spot-photos/build.mjs) whose differences are realistic, feathered
 * photo edits (PhotoStageCanvas.tsx `realistic`) drawn per match from each
 * photo's build-time pool of busy, edit-visible regions.
 *
 * Spot id = `${sceneId}#${poolIndex}` — like themeScenes' `${themeId}:${mutationId}`,
 * the id alone tells the renderer/answer sheet what changed, so nothing extra
 * travels in state beyond the spot itself.
 */
import { PHOTO_PACK, PHOTO_PACK_R_PCT, type PhotoPackEffect, type PhotoPackScene } from "./photoPack.generated";

export { PHOTO_PACK };
export type { PhotoPackScene };

export interface GallerySpot {
  id: string;
  xPct: number;
  yPct: number;
  rPct: number;
  effect: PhotoPackEffect;
  intensity: number;
  dxPct?: number;
  dyPct?: number;
}

export function findPhotoScene(id: string): PhotoPackScene | undefined {
  return PHOTO_PACK.find((p) => p.id === id);
}

export function galleryScenePrefix(spotId: string): string {
  const i = spotId.lastIndexOf("#");
  return i > 0 ? spotId.slice(0, i) : "";
}

/**
 * Seeded draw of `count` pool spots, each given one of its visible edits —
 * preferring an edit kind not used yet on this picture, so one stage mixes
 * clones, recolors, flips, … instead of five of the same trick.
 */
export function pickGallerySpots(scene: PhotoPackScene, rng: () => number, count: number): GallerySpot[] {
  const idx = scene.pool.map((_, i) => i);
  const n = Math.min(count, idx.length);
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(rng() * (idx.length - i));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  const used = new Set<PhotoPackEffect>();
  return idx.slice(0, n).map((poolIndex) => {
    const p = scene.pool[poolIndex];
    const fresh = p.fx.filter((f) => !used.has(f));
    const options = fresh.length > 0 ? fresh : p.fx;
    const effect = options[Math.floor(rng() * options.length)];
    used.add(effect);
    const intensity = 0.5 + rng() * 0.5;
    return {
      id: `${scene.id}#${poolIndex}`,
      xPct: p.xPct,
      yPct: p.yPct,
      rPct: PHOTO_PACK_R_PCT,
      effect,
      intensity,
      ...(effect === "clone" ? { dxPct: p.dxPct, dyPct: p.dyPct } : {}),
    };
  });
}

/** Same "recently played go last" deck as themeScenes' `nextRecentSceneIds`, for photo ids. */
export function nextRecentPhotoIds(prev: string[], played: string[], cap = PHOTO_PACK.length - 1): string[] {
  const playedPhotos = played.filter((id) => findPhotoScene(id));
  const merged = [...prev.filter((id) => findPhotoScene(id) && !playedPhotos.includes(id)), ...playedPhotos];
  return merged.slice(Math.max(0, merged.length - cap));
}
