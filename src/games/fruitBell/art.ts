/**
 * 과일 종 땡! 카드 그림 — 이 게임을 위해 새로 그린 단순한 벡터 그림(100×100 좌표).
 * 2D 보드는 SVG로, 3D 카드는 같은 도형을 캔버스(Path2D)로 그려 텍스처로 쓴다 → 두 화면이 똑같이 보인다.
 * React·three를 import하지 않아 엔진 테스트에서도 읽을 수 있다.
 */

export type Shape =
  | { kind: "path"; d: string; fill: string; stroke?: string; width?: number }
  | { kind: "circle"; cx: number; cy: number; r: number; fill: string; stroke?: string; width?: number }
  | { kind: "ellipse"; cx: number; cy: number; rx: number; ry: number; rot?: number; fill: string; stroke?: string; width?: number };

const OUT = "#3b2a1a";

/** 사과: 둥근 하트 모양 몸통 + 꼭지 + 잎 + 하이라이트. */
const APPLE: Shape[] = [
  { kind: "path", d: "M50 30 C38 18 12 22 12 50 C12 76 32 92 50 86 C68 92 88 76 88 50 C88 22 62 18 50 30 Z", fill: "#e2453c", stroke: OUT, width: 3 },
  { kind: "path", d: "M50 31 C49 22 51 14 55 8", fill: "none", stroke: "#6b3f1d", width: 5 },
  { kind: "path", d: "M54 18 C62 6 78 8 82 14 C74 24 62 24 54 18 Z", fill: "#4caf50", stroke: OUT, width: 2.5 },
  { kind: "ellipse", cx: 30, cy: 44, rx: 6, ry: 11, rot: -20, fill: "#ffffff88" },
];

/** 바나나: 초승달 모양 + 갈색 끝. */
const BANANA: Shape[] = [
  { kind: "path", d: "M18 22 C14 56 34 86 74 84 C86 83 90 78 88 74 C58 76 36 58 32 24 C31 16 20 15 18 22 Z", fill: "#f2c230", stroke: OUT, width: 3 },
  { kind: "path", d: "M24 30 C26 54 42 72 70 78", fill: "none", stroke: "#d49b12", width: 3 },
  { kind: "path", d: "M16 18 L19 10 L26 12 L25 20 Z", fill: "#6b4a22", stroke: OUT, width: 2 },
  { kind: "circle", cx: 87, cy: 76, r: 3.5, fill: "#6b4a22" },
];

/** 포도: 알 9개 송이 + 줄기 + 잎. */
const GRAPE: Shape[] = [
  ...(
    [
      [36, 34],
      [52, 32],
      [68, 34],
      [44, 48],
      [60, 48],
      [36, 60],
      [52, 62],
      [68, 60],
      [52, 78],
    ] as [number, number][]
  ).map(([cx, cy]): Shape => ({ kind: "circle", cx, cy, r: 9.5, fill: "#7b4bb7", stroke: OUT, width: 2.5 })),
  ...(
    [
      [33, 31],
      [49, 29],
      [65, 31],
      [41, 45],
      [57, 45],
      [33, 57],
      [49, 59],
      [65, 57],
      [49, 75],
    ] as [number, number][]
  ).map(([cx, cy]): Shape => ({ kind: "circle", cx, cy, r: 2.6, fill: "#ffffff77" })),
  { kind: "path", d: "M52 23 C52 16 55 10 60 6", fill: "none", stroke: "#6b3f1d", width: 4.5 },
  { kind: "path", d: "M58 14 C66 4 84 6 88 14 C80 22 66 22 58 14 Z", fill: "#5fae4a", stroke: OUT, width: 2.5 },
];

/** 귤: 둥근 몸통 + 껍질 점 + 꼭지 잎. */
const TANGERINE: Shape[] = [
  { kind: "ellipse", cx: 50, cy: 56, rx: 37, ry: 33, fill: "#f58a1f", stroke: OUT, width: 3 },
  ...(
    [
      [34, 48],
      [46, 42],
      [62, 46],
      [70, 60],
      [40, 66],
      [56, 70],
      [28, 60],
    ] as [number, number][]
  ).map(([cx, cy]): Shape => ({ kind: "circle", cx, cy, r: 1.8, fill: "#d76a0c" })),
  { kind: "circle", cx: 50, cy: 25, r: 4, fill: "#4c7a2c", stroke: OUT, width: 2 },
  { kind: "path", d: "M52 24 C58 12 74 12 78 18 C70 28 58 28 52 24 Z", fill: "#4caf50", stroke: OUT, width: 2.5 },
  { kind: "ellipse", cx: 34, cy: 44, rx: 6, ry: 10, rot: -30, fill: "#ffffff66" },
];

/** 원숭이(🐒 원숭이 소동 전용): 동그란 얼굴 + 귀 + 밝은 입가 + 눈. 이 게임용으로 새로 그린 얼굴. */
export const MONKEY_SHAPES: Shape[] = [
  { kind: "circle", cx: 18, cy: 48, r: 13, fill: "#8a5a34", stroke: OUT, width: 3 },
  { kind: "circle", cx: 82, cy: 48, r: 13, fill: "#8a5a34", stroke: OUT, width: 3 },
  { kind: "circle", cx: 18, cy: 48, r: 7, fill: "#e9c39b" },
  { kind: "circle", cx: 82, cy: 48, r: 7, fill: "#e9c39b" },
  { kind: "circle", cx: 50, cy: 50, r: 34, fill: "#8a5a34", stroke: OUT, width: 3 },
  { kind: "path", d: "M50 40 C40 26 22 34 26 50 C22 64 32 82 50 82 C68 82 78 64 74 50 C78 34 60 26 50 40 Z", fill: "#e9c39b" },
  { kind: "circle", cx: 40, cy: 48, r: 5, fill: "#2a1a10" },
  { kind: "circle", cx: 60, cy: 48, r: 5, fill: "#2a1a10" },
  { kind: "circle", cx: 41.5, cy: 46.5, r: 1.6, fill: "#ffffff" },
  { kind: "circle", cx: 61.5, cy: 46.5, r: 1.6, fill: "#ffffff" },
  { kind: "path", d: "M44 62 C46 60 54 60 56 62", fill: "none", stroke: "#2a1a10", width: 2.5 },
  { kind: "path", d: "M38 70 C44 78 56 78 62 70", fill: "none", stroke: "#2a1a10", width: 3 },
];

export const FRUIT_SHAPES: Shape[][] = [APPLE, BANANA, GRAPE, TANGERINE];

/** 캔버스에 도형 묶음을 그린다 (x, y = 왼쪽 위, size = 한 변). 3D 텍스처·썸네일용. */
export function drawShapes(ctx: CanvasRenderingContext2D, shapes: readonly Shape[], x: number, y: number, size: number, rot = 0) {
  ctx.save();
  ctx.translate(x + size / 2, y + size / 2);
  if (rot) ctx.rotate(rot);
  ctx.scale(size / 100, size / 100);
  ctx.translate(-50, -50);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const sh of shapes) {
    let path: Path2D;
    if (sh.kind === "path") path = new Path2D(sh.d);
    else {
      path = new Path2D();
      if (sh.kind === "circle") path.arc(sh.cx, sh.cy, sh.r, 0, Math.PI * 2);
      else path.ellipse(sh.cx, sh.cy, sh.rx, sh.ry, ((sh.rot ?? 0) * Math.PI) / 180, 0, Math.PI * 2);
    }
    if (sh.fill !== "none") {
      ctx.fillStyle = sh.fill;
      ctx.fill(path);
    }
    if (sh.stroke) {
      ctx.strokeStyle = sh.stroke;
      ctx.lineWidth = sh.width ?? 2;
      ctx.stroke(path);
    }
  }
  ctx.restore();
}
