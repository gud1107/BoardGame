import { FLOOR, H, SEAT_COLORS, SEAT_SHAPES, W, WIRE_LOOKS, type StageDef } from "./data";

/**
 * 시한폭탄 사격장 그림 — 이미지 파일 없이 전부 캔버스 코드 (룰북 §11).
 * 배경(스테이지마다)과 사격장 부스(커튼·카운터)는 오프스크린에 한 번 구워 두고, 표적은 매 프레임 그린다.
 * 색만으로 구분하지 않는다: 폭탄은 어둡고 둥근 몸 + 숫자 시계, 풍선 친구는 밝은 풍선 + 얼굴 + 줄,
 * 전선과 좌석 십자선은 색 + 모양(▲●■◆★).
 */

type Ctx = CanvasRenderingContext2D;

function mulberry(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ── 배경 ───────────────────────────────────────────────────────────── */

function dockBg(c: Ctx) {
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#2b1d4f");
  g.addColorStop(0.45, "#c3546b");
  g.addColorStop(0.7, "#f6a25a");
  g.addColorStop(1, "#f9d18a");
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  // 해
  const sun = c.createRadialGradient(470, 300, 10, 470, 300, 120);
  sun.addColorStop(0, "rgba(255,240,200,.95)");
  sun.addColorStop(0.3, "rgba(255,200,120,.5)");
  sun.addColorStop(1, "rgba(255,160,90,0)");
  c.fillStyle = sun;
  c.fillRect(300, 160, 340, 280);
  // 바다
  c.fillStyle = "#3a3f6e";
  c.fillRect(0, 318, W, H - 318);
  c.strokeStyle = "rgba(255,210,160,.35)";
  c.lineWidth = 1.5;
  const rnd = mulberry(7);
  for (let i = 0; i < 40; i++) {
    const y = 324 + rnd() * 90;
    const x = rnd() * W;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + 14 + rnd() * 30, y);
    c.stroke();
  }
  // 크레인
  c.fillStyle = "#1c1533";
  c.strokeStyle = "#1c1533";
  const crane = (x: number, h: number, arm: number, flip: number) => {
    c.fillRect(x - 6, 318 - h, 12, h);
    c.lineWidth = 3;
    for (let y = 318 - h; y < 318; y += 16) {
      c.beginPath();
      c.moveTo(x - 6, y);
      c.lineTo(x + 6, y + 16);
      c.stroke();
    }
    c.fillRect(x - 30 * flip, 318 - h - 8, arm * flip, 8);
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(x + (arm - 24) * flip, 318 - h);
    c.lineTo(x + (arm - 24) * flip, 318 - h + 50);
    c.stroke();
  };
  crane(90, 190, 170, 1);
  crane(560, 160, 140, -1);
  // 컨테이너
  const cols = ["#3c2a55", "#2f2448", "#45305c"];
  for (let i = 0; i < 14; i++) {
    const x = 20 + i * 46;
    const stack = 1 + ((i * 7) % 3);
    for (let k = 0; k < stack; k++) {
      c.fillStyle = cols[(i + k) % 3];
      c.fillRect(x, 318 - 22 * (k + 1), 44, 21);
      c.strokeStyle = "rgba(255,255,255,.06)";
      c.lineWidth = 1;
      for (let l = 6; l < 44; l += 6) {
        c.beginPath();
        c.moveTo(x + l, 318 - 22 * (k + 1) + 2);
        c.lineTo(x + l, 318 - 22 * k - 3);
        c.stroke();
      }
    }
  }
  // 갈매기
  c.strokeStyle = "rgba(40,25,60,.6)";
  c.lineWidth = 1.6;
  for (const [x, y] of [
    [210, 90],
    [240, 110],
    [380, 70],
  ]) {
    c.beginPath();
    c.moveTo(x - 8, y);
    c.quadraticCurveTo(x - 4, y - 5, x, y);
    c.quadraticCurveTo(x + 4, y - 5, x + 8, y);
    c.stroke();
  }
}

function marketBg(c: Ctx) {
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#0b1133");
  g.addColorStop(0.6, "#2a1a4a");
  g.addColorStop(1, "#4a2048");
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  const rnd = mulberry(11);
  for (let i = 0; i < 60; i++) {
    c.fillStyle = `rgba(255,255,255,${0.2 + rnd() * 0.5})`;
    c.fillRect(rnd() * W, rnd() * 160, 1.4, 1.4);
  }
  // 대관람차
  c.strokeStyle = "rgba(255,190,240,.25)";
  c.lineWidth = 2;
  c.beginPath();
  c.arc(520, 170, 110, 0, Math.PI * 2);
  c.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    c.beginPath();
    c.moveTo(520, 170);
    c.lineTo(520 + Math.cos(a) * 110, 170 + Math.sin(a) * 110);
    c.stroke();
    c.fillStyle = ["#ff8fc8", "#8fd5ff", "#ffe28f"][i % 3];
    c.globalAlpha = 0.5;
    c.beginPath();
    c.arc(520 + Math.cos(a) * 110, 170 + Math.sin(a) * 110, 6, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = 1;
  }
  // 노점 지붕
  for (let i = 0; i < 6; i++) {
    const x = -20 + i * 118;
    const top = 250 + (i % 2) * 14;
    c.fillStyle = "#1a1030";
    c.fillRect(x + 8, top + 26, 100, H - top);
    const stripes = ["#d9475b", "#f4e9d8"];
    for (let k = 0; k < 8; k++) {
      c.fillStyle = stripes[k % 2];
      c.globalAlpha = 0.55;
      c.beginPath();
      c.moveTo(x + k * 14.5, top + 26);
      c.lineTo(x + 10 + k * 13, top);
      c.lineTo(x + 23 + k * 13, top);
      c.lineTo(x + 14.5 + (k + 1) * 14.5, top + 26);
      c.fill();
    }
    c.globalAlpha = 1;
    // 노점 불빛
    const lg = c.createRadialGradient(x + 58, top + 70, 4, x + 58, top + 70, 70);
    lg.addColorStop(0, "rgba(255,200,120,.45)");
    lg.addColorStop(1, "rgba(255,200,120,0)");
    c.fillStyle = lg;
    c.fillRect(x - 20, top, 160, 160);
  }
  // 등 줄
  for (const [y0, sag] of [
    [70, 40],
    [120, 30],
  ]) {
    c.strokeStyle = "rgba(20,10,30,.9)";
    c.lineWidth = 1.2;
    c.beginPath();
    for (let x = 0; x <= W; x += 8) {
      const y = y0 + Math.sin((x / W) * Math.PI * 3) * 6 + sag * Math.sin((x / W) * Math.PI);
      if (x === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();
    for (let x = 20; x < W; x += 44) {
      const y = y0 + Math.sin((x / W) * Math.PI * 3) * 6 + sag * Math.sin((x / W) * Math.PI) + 8;
      const col = ["#ff6b6b", "#ffd166", "#ff9ff3", "#7bdff2"][(x / 44) % 4 | 0];
      const glow = c.createRadialGradient(x, y, 1, x, y, 18);
      glow.addColorStop(0, col);
      glow.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = glow;
      c.fillRect(x - 18, y - 18, 36, 36);
      c.fillStyle = col;
      c.beginPath();
      c.ellipse(x, y, 5, 7, 0, 0, Math.PI * 2);
      c.fill();
    }
  }
}

function towerBg(c: Ctx) {
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#0d1a3a");
  g.addColorStop(0.55, "#29467a");
  g.addColorStop(1, "#6b7fb0");
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  const rnd = mulberry(23);
  for (let i = 0; i < 80; i++) {
    c.fillStyle = `rgba(255,255,255,${0.15 + rnd() * 0.5})`;
    c.fillRect(rnd() * W, rnd() * 200, 1.2, 1.2);
  }
  // 달
  c.fillStyle = "rgba(255,250,230,.9)";
  c.beginPath();
  c.arc(110, 80, 26, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#14234a";
  c.beginPath();
  c.arc(121, 73, 24, 0, Math.PI * 2);
  c.fill();
  // 도시 지붕
  c.fillStyle = "#121c38";
  let x = 0;
  while (x < W) {
    const w = 30 + rnd() * 50;
    const h = 60 + rnd() * 90;
    c.fillRect(x, H - h - 40, w, h + 40);
    c.fillStyle = "rgba(255,220,140,.5)";
    for (let wy = H - h - 30; wy < H - 50; wy += 14) for (let wx = x + 5; wx < x + w - 6; wx += 10) if (rnd() < 0.3) c.fillRect(wx, wy, 4, 6);
    c.fillStyle = "#121c38";
    x += w + 2;
  }
  // 시계탑
  c.fillStyle = "#0c1430";
  c.fillRect(270, 120, 100, 360);
  c.beginPath();
  c.moveTo(262, 122);
  c.lineTo(320, 40);
  c.lineTo(378, 122);
  c.fill();
  c.fillStyle = "rgba(255,236,180,.9)";
  c.beginPath();
  c.arc(320, 170, 34, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "#0c1430";
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(320, 170);
  c.lineTo(320, 146);
  c.moveTo(320, 170);
  c.lineTo(338, 176);
  c.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    c.fillRect(320 + Math.cos(a) * 28 - 1, 170 + Math.sin(a) * 28 - 1, 2, 2);
  }
}

/** 사격장 부스: 위 커튼 + 아래 나무 카운터 (표적 위에 덮어 그린다) */
export function drawBooth(c: Ctx) {
  // 커튼 술
  c.fillStyle = "#8e1b2c";
  c.fillRect(0, 0, W, 16);
  for (let x = 0; x < W; x += 40) {
    const g = c.createLinearGradient(0, 10, 0, 34);
    g.addColorStop(0, "#b8263b");
    g.addColorStop(1, "#7a1424");
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(x, 14);
    c.quadraticCurveTo(x + 20, 44, x + 40, 14);
    c.fill();
  }
  c.fillStyle = "#f2c14e";
  for (let x = 20; x < W; x += 40) {
    c.beginPath();
    c.arc(x, 29, 2.6, 0, Math.PI * 2);
    c.fill();
  }
  // 카운터
  const g = c.createLinearGradient(0, FLOOR, 0, H);
  g.addColorStop(0, "#a86a3a");
  g.addColorStop(0.15, "#7c4a26");
  g.addColorStop(1, "#4a2a15");
  c.fillStyle = g;
  c.fillRect(0, FLOOR, W, H - FLOOR);
  c.fillStyle = "#d39a5b";
  c.fillRect(0, FLOOR, W, 5);
  c.strokeStyle = "rgba(0,0,0,.25)";
  c.lineWidth = 1;
  for (let x = 0; x < W; x += 80) {
    c.beginPath();
    c.moveTo(x, FLOOR + 6);
    c.lineTo(x, H);
    c.stroke();
  }
  // 간판
  c.fillStyle = "#1d0f08";
  c.fillRect(W / 2 - 92, FLOOR + 14, 184, 28);
  c.strokeStyle = "#f2c14e";
  c.lineWidth = 2;
  c.strokeRect(W / 2 - 92, FLOOR + 14, 184, 28);
  c.fillStyle = "#f2c14e";
  c.font = "900 15px system-ui, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText("💣 시한폭탄 사격장", W / 2, FLOOR + 29);
}

const bgCache = new Map<string, HTMLCanvasElement>();

export function stageBackground(stage: StageDef["id"], scale: number): HTMLCanvasElement {
  const key = `${stage}@${scale}`;
  const hit = bgCache.get(key);
  if (hit) return hit;
  const cv = document.createElement("canvas");
  cv.width = Math.round(W * scale);
  cv.height = Math.round(H * scale);
  const c = cv.getContext("2d")!;
  c.scale(scale, scale);
  if (stage === "dock") dockBg(c);
  else if (stage === "market") marketBg(c);
  else towerBg(c);
  bgCache.set(key, cv);
  return cv;
}

const boothCache = new Map<number, HTMLCanvasElement>();
export function boothLayer(scale: number): HTMLCanvasElement {
  const hit = boothCache.get(scale);
  if (hit) return hit;
  const cv = document.createElement("canvas");
  cv.width = Math.round(W * scale);
  cv.height = Math.round(H * scale);
  const c = cv.getContext("2d")!;
  c.scale(scale, scale);
  drawBooth(c);
  boothCache.set(scale, cv);
  return cv;
}

/* ── 모양 ───────────────────────────────────────────────────────────── */

export function shapePath(c: Ctx, shape: (typeof SEAT_SHAPES)[number] | "star", x: number, y: number, r: number) {
  c.beginPath();
  if (shape === "circle") c.arc(x, y, r, 0, Math.PI * 2);
  else if (shape === "tri") {
    c.moveTo(x, y - r);
    c.lineTo(x + r * 0.95, y + r * 0.7);
    c.lineTo(x - r * 0.95, y + r * 0.7);
    c.closePath();
  } else if (shape === "square") c.rect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6);
  else if (shape === "diamond") {
    c.moveTo(x, y - r);
    c.lineTo(x + r, y);
    c.lineTo(x, y + r);
    c.lineTo(x - r, y);
    c.closePath();
  } else {
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
      const rr = i % 2 ? r * 0.45 : r;
      if (i === 0) c.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      else c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    c.closePath();
  }
}

/* ── 표적 ───────────────────────────────────────────────────────────── */

export function fuseColor(frac: number): string {
  return frac > 0.5 ? "#5fe08a" : frac > 0.25 ? "#ffc93f" : "#ff4d4d";
}

/** 폭탄 몸 (일반·장갑·분열·꼬마·쌍둥이) */
export function drawBomb(c: Ctx, x: number, y: number, r: number, kind: "bomb" | "armor" | "cluster" | "mini" | "twin", fuse: number, fuseMax: number, now: number, opts: { hp?: number; primed?: number; low?: boolean; hud?: boolean }) {
  const crit = fuse <= 0;
  const frac = Math.max(0, fuse / fuseMax);
  const flash = crit && Math.floor(now / 70) % 2 === 0;
  // 그림자 (3D 층이 있으면 몸통·그림자·심지는 3D가 그린다 — 여기선 시간 고리·숫자 판·장갑 칸만)
  if (!opts.hud) {
    c.fillStyle = "rgba(0,0,0,.25)";
    c.beginPath();
    c.ellipse(x + 3, y + r * 0.9, r * 0.8, r * 0.25, 0, 0, Math.PI * 2);
    c.fill();
  }
  // 시간 고리
  c.lineWidth = 4;
  c.strokeStyle = "rgba(0,0,0,.45)";
  c.beginPath();
  c.arc(x, y, r + 6, 0, Math.PI * 2);
  c.stroke();
  c.strokeStyle = crit ? (flash ? "#fff" : "#ff4d4d") : fuseColor(frac);
  c.beginPath();
  c.arc(x, y, r + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (crit ? 1 : frac));
  c.stroke();
  if (opts.hud) {
    if (kind === "armor") armorPips(c, x, y, r, opts.hp ?? 3);
    fusePlate(c, x, y, r, kind, fuse, frac, crit, flash);
    primedRing(c, x, y, r, opts.primed);
    return;
  }
  // 몸
  const base = kind === "armor" ? ["#c9d3de", "#6b7787", "#2c3440"] : kind === "twin" ? ["#8c7cff", "#3b2f88", "#1a1446"] : kind === "cluster" ? ["#ff9b5c", "#8a3b1c", "#2b130b"] : ["#5a6b8c", "#1e2638", "#0a0e18"];
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, base[0]);
  g.addColorStop(0.45, base[1]);
  g.addColorStop(1, base[2]);
  c.fillStyle = flash ? "#ffefef" : g;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
  c.lineWidth = 1.5;
  c.strokeStyle = "rgba(255,255,255,.55)";
  c.stroke();
  if (kind === "armor") {
    // 장갑 띠 + 리벳
    c.strokeStyle = "rgba(30,36,46,.8)";
    c.lineWidth = 3;
    c.beginPath();
    c.ellipse(x, y, r, r * 0.35, 0, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = "#e8eef5";
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      c.beginPath();
      c.arc(x + Math.cos(a) * r * 0.82, y + Math.sin(a) * r * 0.3, 1.6, 0, Math.PI * 2);
      c.fill();
    }
    armorPips(c, x, y, r, opts.hp ?? 3);
  } else if (kind === "cluster") {
    c.strokeStyle = "rgba(255,200,140,.6)";
    c.lineWidth = 1.4;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      c.beginPath();
      c.arc(x + Math.cos(a) * r * 0.45, y + Math.sin(a) * r * 0.45, r * 0.32, 0, Math.PI * 2);
      c.stroke();
    }
  } else if (kind === "twin") {
    c.fillStyle = "rgba(255,255,255,.85)";
    c.font = `900 ${Math.round(r * 0.55)}px system-ui, sans-serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("⛓", x, y + r * 0.45);
  }
  // 하이라이트
  c.fillStyle = "rgba(255,255,255,.35)";
  c.beginPath();
  c.ellipse(x - r * 0.38, y - r * 0.45, r * 0.25, r * 0.14, -0.6, 0, Math.PI * 2);
  c.fill();
  // 꼭지 + 심지 + 불꽃
  c.fillStyle = "#3a4152";
  c.fillRect(x - r * 0.25, y - r - 4, r * 0.5, 6);
  c.strokeStyle = "#c9a26b";
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(x, y - r - 4);
  c.quadraticCurveTo(x + r * 0.35, y - r - 14, x + r * 0.2, y - r - 20);
  c.stroke();
  if (!opts.low || Math.floor(now / 90) % 2 === 0) {
    const sx = x + r * 0.2;
    const sy = y - r - 21;
    const sg = c.createRadialGradient(sx, sy, 0, sx, sy, 9);
    sg.addColorStop(0, "#fff8c0");
    sg.addColorStop(0.4, "#ffb020");
    sg.addColorStop(1, "rgba(255,80,0,0)");
    c.fillStyle = sg;
    c.beginPath();
    c.arc(sx, sy, 7 + Math.sin(now / 40) * 2, 0, Math.PI * 2);
    c.fill();
  }
  fusePlate(c, x, y, r, kind, fuse, frac, crit, flash);
  primedRing(c, x, y, r, opts.primed);
}

function armorPips(c: Ctx, x: number, y: number, r: number, hp: number) {
  // 남은 장갑 칸
  for (let i = 0; i < 3; i++) {
    c.fillStyle = i < hp ? "#ffd23f" : "rgba(255,255,255,.18)";
    c.strokeStyle = "#1b1f27";
    c.lineWidth = 1;
    c.beginPath();
    c.rect(x - 15 + i * 11, y + r * 0.42, 8, 6);
    c.fill();
    c.stroke();
  }
}

function fusePlate(c: Ctx, x: number, y: number, r: number, kind: "bomb" | "armor" | "cluster" | "mini" | "twin", fuse: number, frac: number, crit: boolean, flash: boolean) {
  // 숫자 판
  if (kind !== "mini" || r >= 16) {
    const secs = crit ? "!!" : fuse < 1000 ? (fuse / 1000).toFixed(1) : String(Math.ceil(fuse / 1000));
    const pw = kind === "mini" ? 22 : 30;
    const ph = kind === "mini" ? 13 : 17;
    const py = kind === "armor" ? y - 6 : y - 2;
    c.fillStyle = "rgba(5,8,14,.85)";
    c.fillRect(x - pw / 2, py - ph / 2, pw, ph);
    c.fillStyle = crit ? (flash ? "#fff" : "#ff4d4d") : fuseColor(frac);
    c.font = `800 ${kind === "mini" ? 11 : 15}px ui-monospace, Menlo, monospace`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(secs, x, py + 0.5);
  }
}

function primedRing(c: Ctx, x: number, y: number, r: number, primed: number | undefined) {
  // 쌍둥이 한쪽 맞음
  if (primed !== undefined && primed > 0) {
    c.strokeStyle = "#fff";
    c.lineWidth = 3;
    c.setLineDash([4, 3]);
    c.beginPath();
    c.arc(x, y, r + 12, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * primed);
    c.stroke();
    c.setLineDash([]);
  }
}

const BALLOON = [
  ["#ffd1dc", "#ff8fab"],
  ["#fff1a8", "#ffd23f"],
  ["#c8f7dc", "#6fdba0"],
  ["#d7e3ff", "#8fb0ff"],
];

/** 풍선 친구 — 쏘면 안 되는 표적 */
export function drawBalloon(c: Ctx, x: number, y: number, r: number, id: number, now: number) {
  const [hi, lo] = BALLOON[id % BALLOON.length];
  // 줄
  c.strokeStyle = "rgba(255,255,255,.75)";
  c.lineWidth = 1.2;
  c.beginPath();
  c.moveTo(x, y + r * 1.08);
  c.bezierCurveTo(x + 6, y + r * 1.5, x - 6, y + r * 1.9, x + Math.sin(now / 300) * 3, y + r * 2.3);
  c.stroke();
  // 몸
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r * 1.1);
  g.addColorStop(0, "#ffffff");
  g.addColorStop(0.3, hi);
  g.addColorStop(1, lo);
  c.fillStyle = g;
  c.beginPath();
  c.ellipse(x, y, r * 0.92, r * 1.05, 0, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "rgba(255,255,255,.9)";
  c.lineWidth = 2;
  c.stroke();
  // 매듭
  c.fillStyle = lo;
  c.beginPath();
  c.moveTo(x - 4, y + r * 1.1);
  c.lineTo(x + 4, y + r * 1.1);
  c.lineTo(x, y + r * 0.98);
  c.fill();
  // 얼굴
  c.fillStyle = "#2a2233";
  const blink = Math.floor((now + id * 777) / 160) % 22 === 0;
  for (const dx of [-0.32, 0.32]) {
    if (blink) c.fillRect(x + dx * r - 3, y - r * 0.12, 6, 1.6);
    else {
      c.beginPath();
      c.arc(x + dx * r, y - r * 0.1, 2.6, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.strokeStyle = "#2a2233";
  c.lineWidth = 1.8;
  c.beginPath();
  c.arc(x, y + r * 0.12, r * 0.25, 0.15 * Math.PI, 0.85 * Math.PI);
  c.stroke();
  c.fillStyle = "rgba(255,120,150,.45)";
  for (const dx of [-0.55, 0.55]) {
    c.beginPath();
    c.ellipse(x + dx * r, y + r * 0.12, 4, 2.6, 0, 0, Math.PI * 2);
    c.fill();
  }
  // 하이라이트
  c.fillStyle = "rgba(255,255,255,.7)";
  c.beginPath();
  c.ellipse(x - r * 0.4, y - r * 0.5, r * 0.16, r * 0.26, -0.5, 0, Math.PI * 2);
  c.fill();
}

/** ⏱️ 멈춤 시계 · ✚ 구급 상자 · 💥 폭발탄 상자 */
export function drawItem(c: Ctx, x: number, y: number, r: number, kind: "clock" | "med" | "blast", now: number) {
  const bob = Math.sin(now / 200) * 1.5;
  y += bob;
  // 빛
  const glow = c.createRadialGradient(x, y, r * 0.4, x, y, r * 1.9);
  glow.addColorStop(0, kind === "clock" ? "rgba(255,220,120,.55)" : kind === "med" ? "rgba(255,255,255,.5)" : "rgba(255,150,60,.55)");
  glow.addColorStop(1, "rgba(0,0,0,0)");
  c.fillStyle = glow;
  c.fillRect(x - r * 2, y - r * 2, r * 4, r * 4);
  if (kind === "clock") {
    c.fillStyle = "#c99a2e";
    c.fillRect(x - 3, y - r - 6, 6, 6);
    const g = c.createRadialGradient(x - 5, y - 6, 2, x, y, r);
    g.addColorStop(0, "#fff3c4");
    g.addColorStop(1, "#d4a42c");
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#fffaf0";
    c.beginPath();
    c.arc(x, y, r * 0.74, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "#3b2a10";
    c.lineWidth = 2;
    const a = now / 400;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55);
    c.moveTo(x, y);
    c.lineTo(x, y - r * 0.4);
    c.stroke();
  } else if (kind === "med") {
    c.fillStyle = "#f8fbff";
    c.strokeStyle = "#9aa7b8";
    c.lineWidth = 1.5;
    c.beginPath();
    c.roundRect(x - r, y - r * 0.8, r * 2, r * 1.6, 4);
    c.fill();
    c.stroke();
    c.fillStyle = "#e23b4e";
    c.fillRect(x - 3.5, y - r * 0.55, 7, r * 1.1);
    c.fillRect(x - r * 0.55, y - 3.5, r * 1.1, 7);
  } else {
    c.fillStyle = "#b8662a";
    c.strokeStyle = "#5a2e10";
    c.lineWidth = 2;
    c.beginPath();
    c.roundRect(x - r, y - r * 0.85, r * 2, r * 1.7, 3);
    c.fill();
    c.stroke();
    c.strokeStyle = "rgba(90,46,16,.7)";
    c.beginPath();
    c.moveTo(x - r, y - r * 0.85);
    c.lineTo(x + r, y + r * 0.85);
    c.moveTo(x + r, y - r * 0.85);
    c.lineTo(x - r, y + r * 0.85);
    c.stroke();
    c.fillStyle = "#ffe14d";
    shapePath(c, "star", x, y, r * 0.62);
    c.fill();
    c.strokeStyle = "#5a2e10";
    c.lineWidth = 1.2;
    c.stroke();
  }
}

/** 보스 몸 (스테이지마다 장식이 다르다) */
export function drawBossBody(c: Ctx, stage: StageDef["id"], x: number, y: number, r: number, fuse: number, fuseMax: number, now: number, rewinding: boolean) {
  const crit = fuse <= 0;
  const frac = Math.max(0, fuse / fuseMax);
  if (stage === "dock") {
    // 크레인 사슬
    c.strokeStyle = "#2a2238";
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(x, 0);
    c.lineTo(x, y - r - 12);
    c.stroke();
    c.fillStyle = "#3d3550";
    c.beginPath();
    c.arc(x, y - r - 12, 9, 0, Math.PI * 2);
    c.fill();
  } else if (stage === "market") {
    // 회전목마 지붕
    c.fillStyle = "#d9475b";
    c.beginPath();
    c.moveTo(x - r - 30, y - r - 2);
    c.lineTo(x, y - r - 50);
    c.lineTo(x + r + 30, y - r - 2);
    c.closePath();
    c.fill();
    c.fillStyle = "#f4e9d8";
    for (let i = -3; i <= 3; i += 2) {
      c.beginPath();
      c.moveTo(x + i * 14 - 7, y - r - 2 - (3 - Math.abs(i)) * 6);
      c.lineTo(x, y - r - 50);
      c.lineTo(x + i * 14 + 7, y - r - 2 - (3 - Math.abs(i)) * 6);
      c.fill();
    }
  } else {
    // 시계 바늘 장식
    c.strokeStyle = "rgba(255,236,180,.5)";
    c.lineWidth = 2;
    c.beginPath();
    c.arc(x, y, r + 22, 0, Math.PI * 2);
    c.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      c.fillStyle = "rgba(255,236,180,.8)";
      c.fillRect(x + Math.cos(a) * (r + 22) - 2, y + Math.sin(a) * (r + 22) - 2, 4, 4);
    }
  }
  const flash = crit && Math.floor(now / 60) % 2 === 0;
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, "#6f7f9f");
  g.addColorStop(0.5, "#252d42");
  g.addColorStop(1, "#090c14");
  c.fillStyle = flash ? "#ffe0e0" : g;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "#ffd23f";
  c.lineWidth = 3;
  c.setLineDash([10, 7]);
  c.beginPath();
  c.arc(x, y, r - 6, 0, Math.PI * 2);
  c.stroke();
  c.setLineDash([]);
  // 큰 시계
  c.fillStyle = "#05080e";
  c.beginPath();
  c.roundRect(x - 40, y - 18, 80, 36, 6);
  c.fill();
  c.strokeStyle = "rgba(255,255,255,.25)";
  c.lineWidth = 1.5;
  c.stroke();
  c.fillStyle = rewinding ? "#8fb0ff" : crit ? (flash ? "#fff" : "#ff4d4d") : fuseColor(frac);
  c.font = "800 22px ui-monospace, Menlo, monospace";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(rewinding ? "--.-" : crit ? "!!!" : (Math.max(0, fuse) / 1000).toFixed(1), x, y + 1);
  c.fillStyle = "rgba(255,255,255,.28)";
  c.beginPath();
  c.ellipse(x - r * 0.42, y - r * 0.5, r * 0.22, r * 0.12, -0.6, 0, Math.PI * 2);
  c.fill();
}

/** 전선 꼬리표 */
export function drawWire(c: Ctx, cx: number, cy: number, x: number, y: number, r: number, look: number, now: number, hintNext: boolean) {
  const L = WIRE_LOOKS[look];
  c.strokeStyle = L.color;
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(cx + (x - cx) * 0.55, cy + (y - cy) * 0.55);
  const mx = (cx + x) / 2 + Math.sin(now / 300 + look) * 8;
  const my = (cy + y) / 2 + 14;
  c.quadraticCurveTo(mx, my, x, y);
  c.stroke();
  c.fillStyle = "#10141f";
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
  c.lineWidth = 3;
  c.strokeStyle = L.color;
  c.stroke();
  c.fillStyle = L.color;
  shapePath(c, L.shape, x, y, r * 0.55);
  c.fill();
  if (hintNext) {
    c.strokeStyle = `rgba(255,255,255,${0.5 + 0.5 * Math.sin(now / 120)})`;
    c.lineWidth = 2;
    c.beginPath();
    c.arc(x, y, r + 6, 0, Math.PI * 2);
    c.stroke();
  }
}

/** 십자선 (좌석 색 + 모양) */
export function drawCrosshair(c: Ctx, x: number, y: number, seat: number, mine: boolean, label?: string) {
  const col = SEAT_COLORS[seat % 4];
  const sh = SEAT_SHAPES[seat % 4];
  const r = mine ? 14 : 11;
  c.save();
  c.globalAlpha = mine ? 1 : 0.75;
  c.lineWidth = mine ? 3.4 : 2.4;
  c.strokeStyle = "rgba(0,0,0,.6)";
  shapePath(c, sh, x, y, r);
  c.stroke();
  c.lineWidth = mine ? 2 : 1.4;
  c.strokeStyle = col;
  shapePath(c, sh, x, y, r);
  c.stroke();
  c.beginPath();
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    c.moveTo(x + dx * (r * 0.45), y + dy * (r * 0.45));
    c.lineTo(x + dx * (r + 6), y + dy * (r + 6));
  }
  c.stroke();
  c.fillStyle = col;
  c.fillRect(x - 1, y - 1, 2, 2);
  if (label) {
    c.font = "700 10px system-ui, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "top";
    c.fillStyle = "rgba(0,0,0,.6)";
    const w = c.measureText(label).width + 6;
    c.fillRect(x - w / 2, y + r + 8, w, 13);
    c.fillStyle = col;
    c.fillText(label, x, y + r + 9);
  }
  c.restore();
}
