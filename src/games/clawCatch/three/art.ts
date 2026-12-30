import * as THREE from "three";

/** Canvas textures for the machine and the arcade behind it. */

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const star = (g: CanvasRenderingContext2D, x: number, y: number, r: number) => {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const q = i % 2 ? r * 0.45 : r;
    g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
  }
  g.closePath();
  g.fill();
};

/** Back wall of the box: pastel sky with clouds and stars. */
export const wallTexture = () =>
  canvas(1024, 1024, (g) => {
    const k = g.createLinearGradient(0, 0, 0, 1024);
    k.addColorStop(0, "#6a5be0");
    k.addColorStop(0.55, "#c58af0");
    k.addColorStop(1, "#ffc4dd");
    g.fillStyle = k;
    g.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 46; i++) {
      g.fillStyle = `rgba(255,255,255,${0.25 + ((i * 37) % 50) / 100})`;
      star(g, (i * 211) % 1024, (i * 137) % 620, 6 + ((i * 7) % 16));
    }
    g.fillStyle = "rgba(255,255,255,0.5)";
    for (const [x, y, s] of [
      [180, 760, 1.2],
      [560, 820, 1.6],
      [900, 730, 1.1],
      [380, 600, 0.8],
    ]) {
      for (const [dx, dy, r] of [
        [-60, 10, 44],
        [-15, -18, 58],
        [42, 4, 48],
        [84, 16, 32],
      ]) {
        g.beginPath();
        g.arc(x + dx * s, y + dy * s, r * s, 0, 7);
        g.fill();
      }
    }
  });

/** Soft mat the plushes lie on. */
export const matTexture = () =>
  canvas(512, 512, (g) => {
    g.fillStyle = "#ffe9f1";
    g.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        g.fillStyle = (x + y) % 2 ? "#ffd2e2" : "#fff3f7";
        g.fillRect(x * 64, y * 64, 64, 64);
      }
    g.fillStyle = "rgba(255,140,180,0.55)";
    for (let i = 0; i < 16; i++) star(g, 64 * (((i * 5) % 8) + 0.5), 64 * (((i * 3) % 8) + 0.5), 13);
  });

/** Candy stripes for the chute rim. */
export const stripeTexture = () => {
  const t = canvas(128, 32, (g) => {
    g.fillStyle = "#fff7e0";
    g.fillRect(0, 0, 128, 32);
    g.fillStyle = "#ff4f7b";
    for (let x = -32; x < 160; x += 32) {
      g.beginPath();
      g.moveTo(x, 32);
      g.lineTo(x + 16, 32);
      g.lineTo(x + 32, 0);
      g.lineTo(x + 16, 0);
      g.fill();
    }
  });
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(3, 1);
  return t;
};

export const signTexture = () =>
  canvas(1024, 200, (g) => {
    const k = g.createLinearGradient(0, 0, 1024, 0);
    k.addColorStop(0, "#ff5c8d");
    k.addColorStop(0.5, "#ff9a5c");
    k.addColorStop(1, "#ffcf4a");
    g.fillStyle = k;
    g.fillRect(0, 0, 1024, 200);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = "900 118px 'Pretendard','Apple SD Gothic Neo','Malgun Gothic',sans-serif";
    g.lineWidth = 20;
    g.lineJoin = "round";
    g.strokeStyle = "#7a1746";
    g.strokeText("인형뽑기 한판", 512, 106);
    g.fillStyle = "#fffbe8";
    g.fillText("인형뽑기 한판", 512, 106);
    g.fillStyle = "#fffbe8";
    star(g, 90, 100, 44);
    star(g, 934, 100, 44);
  });

/** The room behind: dark arcade with out-of-focus neon. */
export const roomTexture = () =>
  canvas(1024, 512, (g) => {
    const k = g.createLinearGradient(0, 0, 0, 512);
    k.addColorStop(0, "#120a2a");
    k.addColorStop(0.7, "#2a1246");
    k.addColorStop(1, "#160a26");
    g.fillStyle = k;
    g.fillRect(0, 0, 1024, 512);
    const hues = ["#ff4f9a", "#4fd8ff", "#ffd34d", "#8b6bff", "#4dffb8", "#ff7a4d"];
    for (let i = 0; i < 90; i++) {
      const x = (i * 173.3) % 1024;
      const y = 60 + ((i * 97.7) % 380);
      const r = 8 + ((i * 13) % 30);
      const b = g.createRadialGradient(x, y, r * 0.55, x, y, r);
      b.addColorStop(0, `${hues[i % 6]}44`);
      b.addColorStop(0.85, `${hues[i % 6]}33`);
      b.addColorStop(1, `${hues[i % 6]}00`);
      g.fillStyle = b;
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.fill();
    }
  });

/** Front of a neighbouring machine: lit window, a heap of toys, a hanging claw. Small on purpose — it reads as out of focus. */
export const neighbourTexture = (body: string, glow: string, toys: readonly string[]) =>
  canvas(144, 240, (g) => {
    g.fillStyle = body;
    g.fillRect(0, 0, 144, 240);
    g.fillStyle = glow;
    g.fillRect(8, 8, 128, 20);
    g.fillStyle = "rgba(255,255,255,0.7)";
    for (let i = 0; i < 9; i++) {
      g.beginPath();
      g.arc(16 + i * 14, 18, 3, 0, 7);
      g.fill();
    }
    const k = g.createLinearGradient(0, 36, 0, 176);
    k.addColorStop(0, "#241447");
    k.addColorStop(1, glow);
    g.fillStyle = k;
    g.fillRect(12, 36, 120, 140);
    g.fillStyle = "rgba(230,235,255,0.75)";
    g.fillRect(12, 42, 120, 3);
    g.fillRect(83, 45, 2, 34);
    g.fillRect(77, 78, 14, 6);
    g.fillRect(74, 84, 3, 15);
    g.fillRect(91, 84, 3, 15);
    g.save();
    g.beginPath();
    g.rect(12, 36, 120, 140);
    g.clip();
    for (let i = 0; i < 22; i++) {
      const row = Math.floor(i / 8);
      const x = 18 + (i % 8) * 16 + row * 7;
      const y = 130 + ((i * 7) % 9) + (i % 3) * 3 + (2 - row) * -9 + row * 14;
      g.fillStyle = toys[(i * 5) % toys.length];
      for (const [dx, dy, r] of [
        [-7, -9, 4.5],
        [7, -9, 4.5],
        [0, 0, 11],
      ]) {
        g.beginPath();
        g.arc(x + dx, y + dy, r, 0, 7);
        g.fill();
      }
      g.fillStyle = "rgba(20,10,30,0.75)";
      g.fillRect(x - 5, y - 2, 2.4, 3);
      g.fillRect(x + 3, y - 2, 2.4, 3);
    }
    g.restore();
    g.fillStyle = "rgba(255,255,255,0.12)";
    g.beginPath();
    g.moveTo(40, 36);
    g.lineTo(66, 36);
    g.lineTo(30, 176);
    g.lineTo(12, 176);
    g.lineTo(12, 150);
    g.fill();
    g.fillStyle = "rgba(0,0,0,0.35)";
    g.fillRect(16, 190, 44, 34);
    g.fillStyle = "#ffd34d";
    g.beginPath();
    g.arc(104, 204, 9, 0, 7);
    g.fill();
    g.fillStyle = "rgba(10,4,24,0.34)";
    g.fillRect(0, 0, 144, 240);
  });

/** Diagonal sheen on the front glass. */
export const glassTexture = () =>
  canvas(256, 256, (g) => {
    g.clearRect(0, 0, 256, 256);
    const k = g.createLinearGradient(0, 0, 256, 256);
    k.addColorStop(0, "rgba(255,255,255,0)");
    k.addColorStop(0.3, "rgba(255,255,255,0)");
    k.addColorStop(0.36, "rgba(255,255,255,0.16)");
    k.addColorStop(0.46, "rgba(255,255,255,0.05)");
    k.addColorStop(0.5, "rgba(255,255,255,0.11)");
    k.addColorStop(0.56, "rgba(255,255,255,0)");
    k.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = k;
    g.fillRect(0, 0, 256, 256);
  });

/** Emoji label sprite (wish heart, slip mark). */
export const emojiTexture = (text: string) =>
  canvas(128, 128, (g) => {
    g.font = "92px 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, 64, 70);
  });

/** Round soft glow. */
export const glowTexture = () =>
  canvas(128, 128, (g) => {
    const k = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    k.addColorStop(0, "rgba(255,255,255,0.95)");
    k.addColorStop(0.35, "rgba(255,255,255,0.35)");
    k.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = k;
    g.fillRect(0, 0, 128, 128);
  });
