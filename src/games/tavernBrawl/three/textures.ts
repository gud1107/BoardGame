import * as THREE from "three";
import { TRIBES, unitDef } from "../units";

/**
 * 3D용 캔버스 텍스처 — 페이지당 한 번만 만들어 모든 토큰이 공유한다(파일 자산 없음).
 * 카드 그림은 이모지 + 이름 + 등급 별, 숫자는 굵은 외곽선 글씨.
 */

const EMOJI_FONT = `"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
const TIER_COLORS: [string, string][] = [
  ["#475569", "#1e293b"],
  ["#475569", "#1e293b"],
  ["#059669", "#064e3b"],
  ["#0284c7", "#0c4a6e"],
  ["#7c3aed", "#4c1d95"],
  ["#f59e0b", "#9a3412"],
  ["#e11d48", "#881337"],
];

function finish(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

const cardCache = new Map<string, THREE.CanvasTexture>();
export function cardTexture(defId: string, golden: boolean): THREE.CanvasTexture {
  const key = `${defId}:${golden}`;
  const hit = cardCache.get(key);
  if (hit) return hit;
  const d = unitDef(defId);
  const W = 256;
  const H = 320;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const [top, bottom] = TIER_COLORS[d.tier];
  roundRect(g, 6, 6, W - 12, H - 12, 34);
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, top);
  grad.addColorStop(1, bottom);
  g.fillStyle = grad;
  g.fill();
  g.lineWidth = golden ? 14 : 8;
  g.strokeStyle = golden ? "#fde047" : d.tribe ? TRIBES[d.tribe].color : "#0f172a";
  g.stroke();
  if (golden) {
    const shine = g.createLinearGradient(0, 0, W, H);
    shine.addColorStop(0, "rgba(255,240,150,0.45)");
    shine.addColorStop(0.5, "rgba(255,255,255,0)");
    shine.addColorStop(1, "rgba(255,200,60,0.35)");
    g.fillStyle = shine;
    roundRect(g, 6, 6, W - 12, H - 12, 34);
    g.fill();
  }
  // 빛 번짐
  const glow = g.createRadialGradient(W / 2, 135, 10, W / 2, 135, 120);
  glow.addColorStop(0, "rgba(255,255,255,0.35)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `150px ${EMOJI_FONT}`;
  g.fillText(d.emoji, W / 2, 140);
  g.font = "bold 30px sans-serif";
  g.fillStyle = "#fde047";
  g.fillText("★".repeat(d.tier), W / 2, 34);
  g.font = "bold 30px 'Pretendard','Apple SD Gothic Neo','Malgun Gothic',sans-serif";
  g.lineWidth = 6;
  g.strokeStyle = "rgba(0,0,0,0.85)";
  const name = d.name.length > 7 ? `${d.name.slice(0, 6)}…` : d.name;
  g.strokeText(name, W / 2, 272);
  g.fillStyle = "#fff";
  g.fillText(name, W / 2, 272);
  if (d.tribe) {
    g.font = `40px ${EMOJI_FONT}`;
    g.fillText(TRIBES[d.tribe].emoji, W - 40, 40);
  }
  const t = finish(c);
  cardCache.set(key, t);
  return t;
}

const statCache = new Map<string, THREE.CanvasTexture>();
/** 공격력(주황)·체력(빨강) 보석 숫자. buffed면 숫자가 연두색. */
export function statTexture(value: number, kind: "atk" | "hp", buffed: boolean): THREE.CanvasTexture {
  const key = `${value}:${kind}:${buffed}`;
  const hit = statCache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(52, 48, 8, 64, 64, 60);
  if (kind === "atk") {
    grad.addColorStop(0, "#fde68a");
    grad.addColorStop(1, "#d97706");
  } else {
    grad.addColorStop(0, "#fda4af");
    grad.addColorStop(1, "#be123c");
  }
  g.beginPath();
  if (kind === "atk") {
    g.moveTo(64, 6);
    g.lineTo(122, 64);
    g.lineTo(64, 122);
    g.lineTo(6, 64);
    g.closePath();
  } else {
    g.arc(64, 64, 58, 0, Math.PI * 2);
  }
  g.fillStyle = grad;
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = "#1c1917";
  g.stroke();
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `900 ${value >= 100 ? 50 : 64}px sans-serif`;
  g.lineWidth = 10;
  g.strokeStyle = "#1c1917";
  g.strokeText(String(value), 64, 68);
  g.fillStyle = buffed ? "#bef264" : "#ffffff";
  g.fillText(String(value), 64, 68);
  const t = finish(c);
  statCache.set(key, t);
  return t;
}

const manaCache = new Map<string, THREE.CanvasTexture>();
/** 기력 칸(전투): 칸 수 = 스킬에 필요한 기력, 찬 칸은 파랑, 가득 차면 밝게 */
export function manaTexture(value: number, max: number, spent = false): THREE.CanvasTexture {
  const key = `${value}/${max}/${spent}`;
  const hit = manaCache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = 160;
  c.height = 32;
  const g = c.getContext("2d")!;
  const full = value >= max;
  g.fillStyle = "rgba(12,10,9,0.85)";
  g.beginPath();
  g.roundRect(0, 0, 160, 32, 14);
  g.fill();
  const gap = 6;
  const w = (160 - 12 - gap * (max - 1)) / max;
  for (let i = 0; i < max; i++) {
    g.fillStyle = spent ? "rgba(120,113,108,0.55)" : i < value ? (full ? "#7dd3fc" : "#2563eb") : "rgba(255,255,255,0.14)";
    g.beginPath();
    g.roundRect(6 + i * (w + gap), 7, w, 18, 8);
    g.fill();
  }
  if (full && !spent) {
    g.lineWidth = 3;
    g.strokeStyle = "#e0f2fe";
    g.beginPath();
    g.roundRect(1.5, 1.5, 157, 29, 13);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  manaCache.set(key, t);
  return t;
}

const textCache = new Map<string, THREE.CanvasTexture>();
/** 떠오르는 큰 숫자/글자 (피해·막음·버프) */
export function popupTexture(text: string, color: string): { tex: THREE.CanvasTexture; aspect: number } {
  const key = `${text}:${color}`;
  let t = textCache.get(key);
  const W = 256;
  const H = 128;
  if (!t) {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const g = c.getContext("2d")!;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `900 ${text.length > 4 ? 64 : 92}px 'Pretendard','Malgun Gothic',sans-serif`;
    g.lineJoin = "round";
    g.lineWidth = 16;
    g.strokeStyle = "#0c0a09";
    g.strokeText(text, W / 2, H / 2 + 4);
    g.shadowColor = color;
    g.shadowBlur = 18;
    g.fillStyle = color;
    g.fillText(text, W / 2, H / 2 + 4);
    t = finish(c);
    textCache.set(key, t);
  }
  return { tex: t, aspect: W / H };
}

const rowLabelCache = new Map<string, THREE.CanvasTexture>();
/** 탁자 바닥에 눕혀 놓는 줄 이름표("🛡️ 앞줄" / "🏹 뒷줄") — 색 말고 글자로도 줄을 구분(색각 이상 대비) */
export function rowLabelTexture(text: string, color: string): THREE.CanvasTexture {
  const key = `${text}:${color}`;
  const hit = rowLabelCache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = 320;
  c.height = 96;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgba(12,10,9,0.55)";
  g.beginPath();
  g.roundRect(4, 8, 312, 80, 40);
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = color;
  g.stroke();
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = "900 50px 'Pretendard','Malgun Gothic',sans-serif";
  g.fillStyle = "#fafaf9";
  g.fillText(text, 160, 50);
  const t = finish(c);
  rowLabelCache.set(key, t);
  return t;
}

let woodTex: THREE.CanvasTexture | null = null;
/** 여관 탁자 나뭇결 */
export function woodTexture(): THREE.CanvasTexture {
  if (woodTex) return woodTex;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = "#5b3418";
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9; i++) {
    g.fillStyle = i % 2 ? "rgba(0,0,0,0.12)" : "rgba(255,200,140,0.05)";
    g.fillRect(0, i * 57, 512, 3);
  }
  for (let i = 0; i < 260; i++) {
    const y = (i * 37.3) % 512;
    g.strokeStyle = `rgba(${i % 3 ? "30,15,5" : "160,100,50"},${0.08 + (i % 5) * 0.02})`;
    g.lineWidth = 1 + (i % 3);
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) g.lineTo(x, y + Math.sin((x + i * 13) / 60) * 4);
    g.stroke();
  }
  woodTex = finish(c);
  woodTex.wrapS = THREE.RepeatWrapping;
  woodTex.wrapT = THREE.RepeatWrapping;
  woodTex.repeat.set(3, 2);
  return woodTex;
}

/* ── 맵 테마 바닥 ─────────────────────────────────────────── */

/** 결정적 난수(같은 테마는 늘 같은 무늬) */
function rand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function plankFloor(g: CanvasRenderingContext2D, o: { base: string[]; seam: string; boards: number; nails?: boolean; vertical?: boolean }) {
  const r = rand(7);
  const n = o.boards;
  const h = 512 / n;
  g.save();
  if (o.vertical) {
    g.translate(512, 0);
    g.rotate(Math.PI / 2);
  }
  for (let i = 0; i < n; i++) {
    // 판자마다 색이 조금씩 다르고, 이음매 위치도 엇갈린다
    g.fillStyle = o.base[Math.floor(r() * o.base.length)];
    g.fillRect(0, i * h, 512, h);
    for (let k = 0; k < 40; k++) {
      const y = i * h + r() * h;
      g.strokeStyle = `rgba(${r() < 0.6 ? "20,10,3" : "255,220,170"},${0.05 + r() * 0.08})`;
      g.lineWidth = 0.6 + r() * 1.6;
      g.beginPath();
      g.moveTo(0, y);
      for (let x = 0; x <= 512; x += 32) g.lineTo(x, y + Math.sin((x + k * 37) / (40 + r() * 40)) * 1.6);
      g.stroke();
    }
    // 옹이
    if (r() < 0.55) {
      const kx = r() * 512;
      const ky = i * h + h * (0.3 + r() * 0.4);
      for (let j = 4; j > 0; j--) {
        g.strokeStyle = `rgba(30,14,4,${0.12 + j * 0.04})`;
        g.lineWidth = 1.2;
        g.beginPath();
        g.ellipse(kx, ky, j * 4.5, j * 2, 0, 0, Math.PI * 2);
        g.stroke();
      }
    }
    g.fillStyle = o.seam;
    g.fillRect(0, i * h, 512, 2.5);
    const cut = (i % 2 ? 0.35 : 0.75) * 512 + r() * 60;
    g.fillRect(cut, i * h, 2.5, h);
    if (o.nails) {
      g.fillStyle = "rgba(20,20,20,0.75)";
      for (const nx of [cut - 10, cut + 12]) {
        g.beginPath();
        g.arc(nx, i * h + h * 0.28, 2.4, 0, Math.PI * 2);
        g.arc(nx, i * h + h * 0.72, 2.4, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  g.restore();
}

function stoneFloor(g: CanvasRenderingContext2D) {
  const r = rand(11);
  g.fillStyle = "#2b2826";
  g.fillRect(0, 0, 512, 512);
  const rows = 6;
  const h = 512 / rows;
  for (let i = 0; i < rows; i++) {
    let x = i % 2 ? -h * 0.5 : 0;
    while (x < 512) {
      const w = h * (0.9 + r() * 0.8);
      const l = 34 + Math.floor(r() * 16);
      g.fillStyle = `hsl(30, ${4 + r() * 5}%, ${l}%)`;
      g.beginPath();
      g.roundRect(x + 3, i * h + 3, w - 6, h - 6, 6);
      g.fill();
      // 표면 얼룩·이끼
      for (let k = 0; k < 18; k++) {
        g.fillStyle = r() < 0.15 ? `rgba(70,95,40,${0.08 + r() * 0.12})` : `rgba(${r() < 0.5 ? "0,0,0" : "255,255,255"},${0.03 + r() * 0.05})`;
        g.beginPath();
        g.arc(x + r() * w, i * h + r() * h, 2 + r() * 9, 0, Math.PI * 2);
        g.fill();
      }
      // 금
      if (r() < 0.3) {
        g.strokeStyle = "rgba(0,0,0,0.35)";
        g.lineWidth = 1;
        g.beginPath();
        let cx = x + r() * w;
        let cy = i * h + 6;
        g.moveTo(cx, cy);
        for (let s = 0; s < 5; s++) {
          cx += (r() - 0.5) * 18;
          cy += h / 6;
          g.lineTo(cx, cy);
        }
        g.stroke();
      }
      g.strokeStyle = "rgba(255,255,255,0.08)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x + 6, i * h + 5);
      g.lineTo(x + w - 8, i * h + 5);
      g.stroke();
      x += w;
    }
  }
}

function grassFloor(g: CanvasRenderingContext2D) {
  const r = rand(23);
  const grd = g.createLinearGradient(0, 0, 512, 512);
  grd.addColorStop(0, "#5b8f1f");
  grd.addColorStop(1, "#4a7a17");
  g.fillStyle = grd;
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(${r() < 0.5 ? "40,70,10" : "140,190,60"},${0.08 + r() * 0.1})`;
    g.beginPath();
    g.arc(r() * 512, r() * 512, 20 + r() * 50, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 2600; i++) {
    const x = r() * 512;
    const y = r() * 512;
    g.strokeStyle = `hsla(${80 + r() * 30}, ${45 + r() * 25}%, ${22 + r() * 28}%, 0.8)`;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (r() - 0.5) * 4, y - 3 - r() * 6);
    g.stroke();
  }
  const petals = ["#fde047", "#f9fafb", "#f472b6", "#c4b5fd"];
  for (let i = 0; i < 46; i++) {
    const x = r() * 512;
    const y = r() * 512;
    const c = petals[Math.floor(r() * petals.length)];
    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * Math.PI * 2;
      g.fillStyle = c;
      g.beginPath();
      g.arc(x + Math.cos(a) * 2.6, y + Math.sin(a) * 2.6, 2, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = "#f59e0b";
    g.beginPath();
    g.arc(x, y, 1.4, 0, Math.PI * 2);
    g.fill();
  }
}

function snowFloor(g: CanvasRenderingContext2D) {
  const r = rand(31);
  g.fillStyle = "#e8eef5";
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 60; i++) {
    g.fillStyle = `rgba(${r() < 0.5 ? "148,163,184" : "255,255,255"},${0.1 + r() * 0.15})`;
    g.beginPath();
    g.ellipse(r() * 512, r() * 512, 20 + r() * 60, 8 + r() * 20, r() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  // 얼음 조각(푸른 판)
  for (let i = 0; i < 7; i++) {
    const cx = r() * 512;
    const cy = r() * 512;
    g.fillStyle = `rgba(125,211,252,${0.18 + r() * 0.12})`;
    g.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + r() * 0.4;
      const d = 22 + r() * 28;
      if (k === 0) g.moveTo(cx + Math.cos(a) * d, cy + Math.sin(a) * d);
      else g.lineTo(cx + Math.cos(a) * d, cy + Math.sin(a) * d);
    }
    g.closePath();
    g.fill();
    g.strokeStyle = "rgba(255,255,255,0.6)";
    g.lineWidth = 1;
    g.stroke();
  }
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(255,255,255,${0.5 + r() * 0.5})`;
    g.fillRect(r() * 512, r() * 512, 1.3, 1.3);
  }
}

function lavaFloor(g: CanvasRenderingContext2D, emissive: boolean) {
  const r = rand(47);
  g.fillStyle = emissive ? "#000000" : "#221c19";
  g.fillRect(0, 0, 512, 512);
  if (!emissive) {
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(${r() < 0.5 ? "0,0,0" : "90,80,75"},${0.15 + r() * 0.2})`;
      g.beginPath();
      g.arc(r() * 512, r() * 512, 3 + r() * 16, 0, Math.PI * 2);
      g.fill();
    }
  }
  // 갈라진 용암 틈(밑그림·발광 그림이 같은 씨앗으로 같은 자리에)
  const cr = rand(91);
  for (let i = 0; i < 10; i++) {
    let x = cr() * 512;
    let y = cr() * 512;
    const w = 1.5 + cr() * 4;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.beginPath();
    g.moveTo(x, y);
    for (let s = 0; s < 8; s++) {
      x += (cr() - 0.5) * 70;
      y += (cr() - 0.5) * 70;
      g.lineTo(x, y);
    }
    if (emissive) {
      g.strokeStyle = "#ff6a00";
      g.lineWidth = w * 2.6;
      g.globalAlpha = 0.35;
      g.stroke();
      g.globalAlpha = 1;
      g.strokeStyle = "#ffd27a";
      g.lineWidth = w;
      g.stroke();
    } else {
      g.strokeStyle = "#ea580c";
      g.lineWidth = w;
      g.stroke();
    }
  }
}

function marbleFloor(g: CanvasRenderingContext2D, emissive: boolean) {
  const r = rand(59);
  g.fillStyle = emissive ? "#000000" : "#2a1650";
  g.fillRect(0, 0, 512, 512);
  if (!emissive) {
    for (let i = 0; i < 80; i++) {
      g.strokeStyle = `rgba(${r() < 0.5 ? "196,181,253" : "15,5,40"},${0.06 + r() * 0.1})`;
      g.lineWidth = 0.8 + r() * 3;
      g.beginPath();
      let x = r() * 512;
      let y = r() * 512;
      g.moveTo(x, y);
      for (let s = 0; s < 6; s++) {
        x += (r() - 0.3) * 90;
        y += (r() - 0.5) * 50;
        g.quadraticCurveTo(x - 20, y + 15, x, y);
      }
      g.stroke();
    }
  }
  // 금빛 상감 격자 + 마름모 룬
  g.strokeStyle = emissive ? "#c4b5fd" : "#d4a72c";
  g.lineWidth = emissive ? 2 : 3;
  for (let i = 0; i <= 4; i++) {
    g.beginPath();
    g.moveTo(i * 128, 0);
    g.lineTo(i * 128, 512);
    g.moveTo(0, i * 128);
    g.lineTo(512, i * 128);
    g.stroke();
  }
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      const cx = i * 128 + 64;
      const cy = j * 128 + 64;
      g.beginPath();
      g.moveTo(cx, cy - 22);
      g.lineTo(cx + 22, cy);
      g.lineTo(cx, cy + 22);
      g.lineTo(cx - 22, cy);
      g.closePath();
      g.stroke();
      if ((i + j) % 2 === 0) {
        g.beginPath();
        g.arc(cx, cy, 6, 0, Math.PI * 2);
        g.fillStyle = emissive ? "#e9d5ff" : "#f5d27a";
        g.fill();
      }
    }
}

const floorCache = new Map<string, THREE.CanvasTexture>();
/** 맵 테마의 탁자 바닥 무늬(emissive = 스스로 빛나는 부분만, 없으면 null) */
export function floorTexture(id: string, emissive = false): THREE.CanvasTexture | null {
  if (id === "tavern" && !emissive) return woodTexture();
  if (emissive && id !== "volcano" && id !== "arcane") return null;
  const key = `${id}|${emissive ? 1 : 0}`;
  const hit = floorCache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const g = c.getContext("2d")!;
  switch (id) {
    case "deck":
      plankFloor(g, { base: ["#a47148", "#9a6840", "#b07a50", "#8f5f39"], seam: "#3b2410", boards: 7, nails: true, vertical: true });
      break;
    case "castle":
      stoneFloor(g);
      break;
    case "meadow":
      grassFloor(g);
      break;
    case "snow":
      snowFloor(g);
      break;
    case "volcano":
      lavaFloor(g, emissive);
      break;
    case "arcane":
      marbleFloor(g, emissive);
      break;
    default:
      plankFloor(g, { base: ["#5b3418"], seam: "#2a170a", boards: 9 });
  }
  const t = finish(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(id === "arcane" ? 2.25 : 3, id === "arcane" ? 1.5 : 2);
  floorCache.set(key, t);
  return t;
}

const tagCache = new Map<string, THREE.CanvasTexture>();
/** 3D 말 머리 위 꼬리표: 위줄 등급 별(★ × 등급, 황금은 금빛으로 빛남), 아래줄 종족·직업 아이콘 */
export function tagTexture(icons: string, colors: [string, string], tier: number, golden: boolean): THREE.CanvasTexture {
  const key = `${icons}|${colors.join()}|${tier}|${golden}`;
  const hit = tagCache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = 200;
  c.height = 140;
  const g = c.getContext("2d")!;
  // 별 줄
  g.textAlign = "center";
  g.textBaseline = "middle";
  const stars = "★".repeat(Math.max(1, tier));
  g.font = `900 ${tier >= 5 ? 34 : 40}px sans-serif`;
  g.lineJoin = "round";
  g.lineWidth = 9;
  g.strokeStyle = "#1c1917";
  g.strokeText(stars, 100, 30);
  if (golden) {
    g.shadowColor = "#fde047";
    g.shadowBlur = 18;
  }
  g.fillStyle = golden ? "#fef08a" : "#facc15";
  g.fillText(stars, 100, 30);
  g.shadowBlur = 0;
  // 종족·직업 꼬리표
  roundRect(g, 24, 62, 152, 70, 32);
  const grad = g.createLinearGradient(0, 0, 200, 0);
  grad.addColorStop(0, colors[0]);
  grad.addColorStop(1, colors[1]);
  g.fillStyle = "rgba(12,10,9,0.82)";
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = grad;
  g.stroke();
  g.font = `44px ${EMOJI_FONT}`;
  g.fillText(icons, 100, 99);
  const t = finish(c);
  tagCache.set(key, t);
  return t;
}

const plateCache = new Map<string, THREE.CanvasTexture>();
/** 아바타 머리 위 이름표: 이름 + 체력 */
export function plateTexture(name: string, hp: number | null, mine: boolean): THREE.CanvasTexture {
  const key = `${name}|${hp}|${mine}`;
  const hit = plateCache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = 320;
  c.height = 96;
  const g = c.getContext("2d")!;
  roundRect(g, 4, 6, 312, 84, 30);
  g.fillStyle = "rgba(12,10,9,0.85)";
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = mine ? "#4ade80" : "#f87171";
  g.stroke();
  g.textBaseline = "middle";
  g.font = "bold 34px 'Pretendard','Malgun Gothic',sans-serif";
  g.fillStyle = "#ffffff";
  const label = name.length > 7 ? `${name.slice(0, 6)}…` : name;
  g.textAlign = "left";
  g.fillText(label, 22, 48);
  if (hp !== null) {
    g.textAlign = "right";
    g.font = `bold 36px ${EMOJI_FONT}`;
    g.fillStyle = hp <= 10 ? "#fca5a5" : "#fecdd3";
    g.fillText(`❤${Math.max(0, hp)}`, 300, 50);
  }
  const t = finish(c);
  plateCache.set(key, t);
  return t;
}

const bubbleCache = new Map<string, THREE.CanvasTexture>();
/** 감정표현 말풍선 */
export function bubbleTexture(emoji: string, text: string): THREE.CanvasTexture {
  const key = `${emoji}|${text}`;
  const hit = bubbleCache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = 320;
  c.height = 150;
  const g = c.getContext("2d")!;
  roundRect(g, 6, 6, 308, 110, 40);
  g.fillStyle = "#ffffff";
  g.fill();
  g.beginPath();
  g.moveTo(140, 114);
  g.lineTo(160, 144);
  g.lineTo(180, 114);
  g.closePath();
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = "#1c1917";
  roundRect(g, 6, 6, 308, 110, 40);
  g.stroke();
  g.textBaseline = "middle";
  g.textAlign = "left";
  g.font = `64px ${EMOJI_FONT}`;
  g.fillText(emoji, 26, 64);
  g.font = "900 46px 'Pretendard','Malgun Gothic',sans-serif";
  g.fillStyle = "#1c1917";
  g.fillText(text, 110, 64);
  const t = finish(c);
  bubbleCache.set(key, t);
  return t;
}
