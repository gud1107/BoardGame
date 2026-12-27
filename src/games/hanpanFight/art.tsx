"use client";

import { fighterAt } from "./data";

/** 선수 그림 (public/games/hanpan-fight, 게임의 3D 모델을 그대로 찍은 투명 배경 상반신) */
export const portrait = (ch: number) => `/games/hanpan-fight/${fighterAt(ch).id}.webp`;

/** 그림에서 얼굴 가운데 (너비·높이 비율) */
const FACE: readonly (readonly [number, number])[] = [
  [0.55, 0.29],
  [0.44, 0.4],
  [0.56, 0.3],
  [0.38, 0.37],
  [0.41, 0.27],
  [0.37, 0.35],
];
const ZOOM = 2.5;
/** 그림은 640×800 */
const TALL = 1.25;

/** 얼굴만 네모나게 */
export function Face({ ch, flip = false, className = "" }: { ch: number; flip?: boolean; className?: string }) {
  const [fx, fy] = FACE[ch % FACE.length];
  const at = (f: number, z: number) => `${Math.max(0, Math.min(100, ((f * z - 0.5) / (z - 1)) * 100)).toFixed(1)}%`;
  return (
    <span
      aria-hidden
      className={`block bg-no-repeat ${className}`}
      style={{ backgroundImage: `url(${portrait(ch)})`, backgroundSize: `${ZOOM * 100}% auto`, backgroundPosition: `${at(fx, ZOOM)} ${at(fy, ZOOM * TALL)}`, transform: flip ? "scaleX(-1)" : undefined }}
    />
  );
}

/** 상반신 그림 */
export function Bust({ ch, flip = false, className = "" }: { ch: number; flip?: boolean; className?: string }) {
  // 투명 배경의 장식 그림이라 next/image 최적화가 필요 없다 (30~46KB)
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={portrait(ch)} alt="" draggable={false} width={640} height={800} className={`pointer-events-none select-none ${className}`} style={flip ? { transform: "scaleX(-1)" } : undefined} />;
}
