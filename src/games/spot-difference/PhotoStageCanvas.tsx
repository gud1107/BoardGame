"use client";

import { useEffect, useRef } from "react";
import type { PhotoDiffSpot } from "./engine";

/**
 * Renders one side (original or modified) of a user-uploaded photo stage.
 * The "modified" side is produced by applying each spot's seeded `effect`
 * to a small circular region of the *same* source image via the Canvas 2D
 * API — no server round-trip, no image library. Every client renders this
 * from the same `imageDataUrl` (broadcast once at game-start) and the same
 * deterministic `spots` (derived purely from the shared seed in engine.ts),
 * so every device ends up pixel-identical without transmitting the result.
 *
 * `realistic` (📷 실사 사진 pack, photoPack.ts): every edit is a soft-edged
 * photo manipulation instead of a filter blob — an object swapped for a nearby
 * one (clone), recoloured, flipped, enlarged or tilted — blended in with a
 * radial feather so the seam doesn't give the spot away.
 */
export default function PhotoStageCanvas({
  imageDataUrl,
  spots,
  variant,
  realistic = false,
  className,
}: {
  imageDataUrl: string;
  spots: PhotoDiffSpot[];
  variant: "original" | "modified";
  realistic?: boolean;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancelled = false;
    const img = new window.Image();
    img.onload = () => {
      if (cancelled) return;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) return;
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      ctx.drawImage(img, 0, 0);
      if (variant === "modified") {
        for (const spot of spots) {
          if (realistic) applyRealisticEdit(ctx, img, spot, canvas.width, canvas.height);
          else applyDiffEffect(ctx, img, spot, canvas.width, canvas.height);
        }
      }
    };
    img.src = imageDataUrl;
    return () => {
      cancelled = true;
    };
  }, [imageDataUrl, spots, variant, realistic]);

  return <canvas ref={canvasRef} className={className} />;
}

function applyDiffEffect(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  spot: PhotoDiffSpot,
  width: number,
  height: number,
) {
  const cx = (spot.xPct / 100) * width;
  const cy = (spot.yPct / 100) * height;
  const r = (spot.rPct / 100) * Math.min(width, height);
  const sx = cx - r;
  const sy = cy - r;
  const size = r * 2;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();

  switch (spot.effect) {
    case "hue":
      ctx.filter = `hue-rotate(${Math.round(110 + spot.intensity * 150)}deg) saturate(1.7)`;
      ctx.drawImage(img, sx, sy, size, size, sx, sy, size, size);
      break;
    case "invert":
      ctx.filter = "invert(1)";
      ctx.drawImage(img, sx, sy, size, size, sx, sy, size, size);
      break;
    case "grayscale":
      ctx.filter = "grayscale(1) brightness(1.15)";
      ctx.drawImage(img, sx, sy, size, size, sx, sy, size, size);
      break;
    case "blur":
      ctx.filter = `blur(${(3 + spot.intensity * 5).toFixed(1)}px)`;
      ctx.drawImage(img, sx - r, sy - r, size + r * 2, size + r * 2, sx - r, sy - r, size + r * 2, size + r * 2);
      break;
    case "tint":
      ctx.drawImage(img, sx, sy, size, size, sx, sy, size, size);
      ctx.fillStyle = `hsla(${Math.round(spot.intensity * 360)}, 90%, 55%, 0.45)`;
      ctx.fillRect(sx, sy, size, size);
      break;
    case "mirror":
      // Mirrors this patch horizontally around its own center (cx) — the
      // scale/translate pair maps x -> 2*cx - x, which stays inside the
      // already-clipped circle since the patch is symmetric about cx.
      ctx.translate(cx * 2, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(img, sx, sy, size, size, sx, sy, size, size);
      break;
    case "mosaic": {
      const resolution = Math.max(3, Math.round(7 - spot.intensity * 4));
      const tiny = document.createElement("canvas");
      tiny.width = resolution;
      tiny.height = resolution;
      const tinyCtx = tiny.getContext("2d");
      if (tinyCtx) {
        tinyCtx.drawImage(img, sx, sy, size, size, 0, 0, resolution, resolution);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tiny, 0, 0, resolution, resolution, sx, sy, size, size);
      }
      break;
    }
  }

  ctx.restore();
}

/**
 * Feathered realistic edit: the transformed patch is drawn into an offscreen
 * square, faded out from 60% to 100% of the radius, then laid over the photo.
 */
function applyRealisticEdit(ctx: CanvasRenderingContext2D, img: HTMLImageElement, spot: PhotoDiffSpot, width: number, height: number) {
  const cx = (spot.xPct / 100) * width;
  const cy = (spot.yPct / 100) * height;
  const r = (spot.rPct / 100) * Math.min(width, height);
  const pad = Math.ceil(r) + 1;
  const off = document.createElement("canvas");
  off.width = pad * 2;
  off.height = pad * 2;
  const o = off.getContext("2d");
  if (!o) return;

  o.save();
  o.translate(pad, pad);
  let srcX = cx;
  let srcY = cy;
  switch (spot.effect) {
    case "mirror":
      o.scale(-1, 1);
      break;
    case "enlarge": {
      const k = 1.25 + spot.intensity * 0.15;
      o.scale(k, k);
      break;
    }
    case "rotate": {
      const deg = 30 + (spot.intensity - 0.5) * 40;
      o.rotate(((spot.intensity > 0.75 ? 1 : -1) * deg * Math.PI) / 180);
      break;
    }
    case "clone":
      srcX = cx + ((spot.dxPct ?? 0) / 100) * width;
      srcY = cy + ((spot.dyPct ?? 0) / 100) * height;
      break;
  }
  o.drawImage(img, -srcX, -srcY);
  o.restore();

  if (spot.effect === "recolor") recolorPatch(o, off.width, off.height, r, 90 + spot.intensity * 180);

  o.globalCompositeOperation = "destination-in";
  const g = o.createRadialGradient(pad, pad, r * 0.6, pad, pad, r);
  g.addColorStop(0, "rgba(0,0,0,1)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  o.fillStyle = g;
  o.fillRect(0, 0, off.width, off.height);
  ctx.drawImage(off, cx - pad, cy - pad);
}

/**
 * Hue rotation by pixel (the CSS hue-rotate matrix) plus a saturation lift —
 * `ctx.filter` isn't on every Safari. Only the *object* changes colour: each
 * pixel is weighted by how far it is from the rim's average colour, so the sea
 * around a boat stays sea instead of becoming a tinted disc.
 * scripts/spot-photos/build.mjs measures visibility with the same weighting.
 */
function recolorPatch(o: CanvasRenderingContext2D, w: number, h: number, r: number, deg: number) {
  const data = o.getImageData(0, 0, w, h);
  const rim = rimMean(data.data, w, h, r);
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const sn = Math.sin(a);
  const m = [
    0.213 + c * 0.787 - sn * 0.213, 0.715 - c * 0.715 - sn * 0.715, 0.072 - c * 0.072 + sn * 0.928,
    0.213 - c * 0.213 + sn * 0.143, 0.715 + c * 0.285 + sn * 0.14, 0.072 - c * 0.072 - sn * 0.283,
    0.213 - c * 0.213 - sn * 0.787, 0.715 - c * 0.715 + sn * 0.715, 0.072 + c * 0.928 + sn * 0.072,
  ];
  const sat = 1.35;
  const p = data.data;
  for (let i = 0; i < p.length; i += 4) {
    const R = p[i];
    const G = p[i + 1];
    const B = p[i + 2];
    const wgt = objectWeight(R, G, B, rim);
    if (wgt <= 0) continue;
    let r2 = m[0] * R + m[1] * G + m[2] * B;
    let g2 = m[3] * R + m[4] * G + m[5] * B;
    let b2 = m[6] * R + m[7] * G + m[8] * B;
    const l = 0.299 * r2 + 0.587 * g2 + 0.114 * b2;
    r2 = l + (r2 - l) * sat;
    g2 = l + (g2 - l) * sat;
    b2 = l + (b2 - l) * sat;
    p[i] = R + (r2 - R) * wgt;
    p[i + 1] = G + (g2 - G) * wgt;
    p[i + 2] = B + (b2 - B) * wgt;
  }
  o.putImageData(data, 0, 0);
}

/** Average colour of the ring between 85% and 100% of the radius — the spot's "background". */
function rimMean(p: Uint8ClampedArray, w: number, h: number, r: number): [number, number, number] {
  const cx = w / 2;
  const cy = h / 2;
  let n = 0;
  const sum = [0, 0, 0];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d < r * 0.85 || d > r) continue;
      const i = (y * w + x) * 4;
      sum[0] += p[i];
      sum[1] += p[i + 1];
      sum[2] += p[i + 2];
      n++;
    }
  return n ? [sum[0] / n, sum[1] / n, sum[2] / n] : [0, 0, 0];
}

/** 0 for background-coloured pixels, ramping to 1 for clearly different ones. */
function objectWeight(R: number, G: number, B: number, rim: [number, number, number]): number {
  const d = (Math.abs(R - rim[0]) + Math.abs(G - rim[1]) + Math.abs(B - rim[2])) / 3;
  return Math.min(1, Math.max(0, (d - 18) / 30));
}
