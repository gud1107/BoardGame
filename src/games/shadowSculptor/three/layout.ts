/**
 * Where things stand for a canvas of a given shape. The camera sees 10 units
 * of height at z = 0; wide canvases put the sculpture on the left and the
 * screens on the right, tall ones (phones) put the screens on top.
 */
export const VIEW_H = 10;
export const FOV = 34;
export const CAM_Z = VIEW_H / 2 / Math.tan((FOV * Math.PI) / 360);
/** half a screen, in silhouette units (a silhouette reaches 1) */
export const SCREEN_HALF = 1.42;

export interface SceneLayout {
  /** centre and side of each paper screen */
  screens: { x: number; y: number; side: number }[];
  sculpts: { x: number; y: number; scale: number }[];
  lamp: { x: number; y: number };
}

export function layoutFor(aspect: number, screens: number, sculpts: number): SceneLayout {
  const w = VIEW_H * Math.max(0.5, Math.min(2.6, aspect));
  if (aspect >= 1.2) {
    const side = screens === 1 ? Math.min(7.8, w * 0.52) : Math.min(5.6, w * 0.315);
    const right = w / 2 - side / 2 - 0.45;
    const sx = screens === 1 ? [right] : [right - side - 0.5, right];
    const free = (sx[0] - side / 2 + w / 2) / 2; // half of what is left of the screens
    const cx = -w / 2 + free;
    const scale = Math.min(1.85, free * 0.58);
    return {
      screens: sx.map((x) => ({ x, y: 0.55, side })),
      sculpts: sculpts === 1 ? [{ x: cx, y: -0.2, scale }] : [
        { x: cx - free * 0.12, y: 2.1, scale: Math.min(1.25, scale) },
        { x: cx + free * 0.12, y: -1.75, scale: Math.min(1.25, scale) },
      ],
      lamp: { x: -w / 2 + 2.3, y: -4.5 },
    };
  }
  const side = screens === 1 ? Math.min(5.7, w * 0.78) : Math.min(5.2, w * 0.46);
  const scale = Math.min(1.12, w * (sculpts === 1 ? 0.2 : 0.135));
  return {
    screens: screens === 1 ? [{ x: 0, y: 1.75, side }] : [-1, 1].map((d) => ({ x: d * (side / 2 + 0.12), y: 2.1, side })),
    sculpts: sculpts === 1 ? [{ x: 0, y: -2.85, scale }] : [-1, 1].map((d) => ({ x: d * w * 0.22, y: -2.7, scale })),
    lamp: { x: 0, y: -5.1 },
  };
}
