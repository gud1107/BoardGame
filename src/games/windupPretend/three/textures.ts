import * as THREE from "three";

/** 캔버스로 직접 그린 무늬들 (외부 그림 없음) */
function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (g) draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  t.anisotropy = 4;
  return t;
}

export const floorTexture = () =>
  canvas(512, 512, (g) => {
    for (let r = 0; r < 8; r++) {
      const shift = (r % 2) * 128;
      for (let c = -1; c < 3; c++) {
        const l = 34 + ((r * 7 + c * 13 + 20) % 9);
        g.fillStyle = `hsl(27 42% ${l}%)`;
        g.fillRect(c * 256 + shift, r * 64, 254, 62);
        g.strokeStyle = `hsl(25 40% ${l - 6}%)`;
        for (let k = 0; k < 4; k++) {
          g.beginPath();
          g.moveTo(c * 256 + shift + 6, r * 64 + 10 + k * 14);
          g.bezierCurveTo(c * 256 + shift + 90, r * 64 + 4 + k * 15, c * 256 + shift + 160, r * 64 + 18 + k * 13, c * 256 + shift + 248, r * 64 + 10 + k * 14);
          g.stroke();
        }
      }
    }
  }, [7, 4.8]);

export const wallTexture = () =>
  canvas(256, 256, (g) => {
    g.fillStyle = "#2f4a5e";
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = "#365569";
    for (let x = 0; x < 256; x += 64) g.fillRect(x, 0, 32, 256);
    // 작은 톱니바퀴 무늬
    g.fillStyle = "#d9b45f";
    for (const [x, y] of [[48, 60], [176, 190]]) {
      for (let i = 0; i < 8; i++) {
        g.save();
        g.translate(x, y);
        g.rotate((i * Math.PI) / 4);
        g.fillRect(-3, -15, 6, 7);
        g.restore();
      }
      g.beginPath();
      g.arc(x, y, 10, 0, 7);
      g.fill();
      g.fillStyle = "#2f4a5e";
      g.beginPath();
      g.arc(x, y, 4, 0, 7);
      g.fill();
      g.fillStyle = "#d9b45f";
    }
  }, [12, 2]);

/** 인형 얼굴: 단추 눈 하나와 별 눈 하나, 바느질 입 */
export const faceTexture = () =>
  canvas(128, 128, (g) => {
    g.fillStyle = "#33241d";
    g.beginPath();
    g.arc(40, 56, 9, 0, 7);
    g.fill();
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 5 : 12;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      g.lineTo(88 + Math.cos(a) * r, 56 + Math.sin(a) * r);
    }
    g.fill();
    g.fillStyle = "#fff";
    g.beginPath();
    g.arc(43, 53, 2.6, 0, 7);
    g.fill();
    g.fillStyle = "rgba(233,106,96,.55)";
    for (const x of [24, 104]) {
      g.beginPath();
      g.arc(x, 78, 10, 0, 7);
      g.fill();
    }
    g.strokeStyle = "#33241d";
    g.lineWidth = 4;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(50, 84);
    g.quadraticCurveTo(64, 94, 78, 84);
    g.stroke();
    g.lineWidth = 3;
    for (const x of [56, 64, 72]) {
      g.beginPath();
      g.moveTo(x, 83);
      g.lineTo(x, 93);
      g.stroke();
    }
  });

export function labelTexture(text: string, color: string, bg = "rgba(10,14,22,.78)"): THREE.CanvasTexture {
  return canvas(256, 64, (g) => {
    g.font = "bold 34px sans-serif";
    const w = Math.min(250, g.measureText(text).width + 30);
    g.fillStyle = bg;
    g.beginPath();
    g.roundRect(128 - w / 2, 6, w, 52, 26);
    g.fill();
    g.fillStyle = color;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, 128, 34, 230);
  });
}

export const emojiTexture = (e: string) =>
  canvas(128, 128, (g) => {
    g.fillStyle = "rgba(255,247,222,.95)";
    g.beginPath();
    g.arc(64, 64, 60, 0, 7);
    g.fill();
    g.strokeStyle = "#c98f2d";
    g.lineWidth = 6;
    g.stroke();
    g.font = "70px sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(e, 64, 70);
  });
