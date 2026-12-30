import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { KindId } from "../data";

/**
 * The plush toys, built from soft balls (no model files). Each kind is two
 * merged meshes — fur (vertex colours, felt-like) and gloss (eyes, noses,
 * the golden pig's coat) — in the body's frame: origin at the body ball's
 * middle, head up +y, face +z (same layout as PARTS in data.ts).
 */

export interface PlushGeo {
  fur: THREE.BufferGeometry;
  gloss: THREE.BufferGeometry;
}

type V3 = [number, number, number];

class Builder {
  fur: THREE.BufferGeometry[] = [];
  gloss: THREE.BufferGeometry[] = [];
  constructor(private readonly hi: boolean) {}

  private put(list: THREE.BufferGeometry[], g: THREE.BufferGeometry, color: string, at: V3, scale: V3, rot: V3) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale));
    g.applyMatrix4(m);
    const n = g.getAttribute("normal");
    const pos = g.getAttribute("position");
    const col = new Float32Array(pos.count * 3);
    const c = new THREE.Color(color);
    for (let i = 0; i < pos.count; i++) {
      // soft shading baked in: darker underneath and low down
      const k = 0.84 + 0.12 * n.getY(i) + 0.05 * Math.min(1, Math.max(-1, pos.getY(i)));
      col[i * 3] = c.r * k;
      col[i * 3 + 1] = c.g * k;
      col[i * 3 + 2] = c.b * k;
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    list.push(g);
    return this;
  }
  /** A soft ball (stretched by `s`). */
  ball(color: string, r: number, at: V3, s: V3 = [1, 1, 1], rot: V3 = [0, 0, 0]) {
    const big = r > 0.4;
    return this.put(this.fur, new THREE.SphereGeometry(r, this.hi ? (big ? 28 : 16) : big ? 16 : 10, this.hi ? (big ? 20 : 12) : big ? 12 : 8), color, at, s, rot);
  }
  shine(color: string, r: number, at: V3, s: V3 = [1, 1, 1], rot: V3 = [0, 0, 0]) {
    return this.put(this.gloss, new THREE.SphereGeometry(r, this.hi ? 16 : 10, this.hi ? 12 : 8), color, at, s, rot);
  }
  torus(color: string, r: number, t: number, at: V3, rot: V3 = [0, 0, 0], s: V3 = [1, 1, 1]) {
    return this.put(this.fur, new THREE.TorusGeometry(r, t, this.hi ? 10 : 6, this.hi ? 28 : 16), color, at, s, rot);
  }
  eyes(x = 0.25, y = 1.02, z = 0.6, r = 0.088, color = "#17120f") {
    for (const s of [-1, 1]) {
      this.shine(color, r, [s * x, y, z], [1, 1.18, 0.6]);
      this.shine("#ffffff", r * 0.36, [s * x + r * 0.28, y + r * 0.42, z + r * 0.5]);
    }
    return this;
  }
  blush(color = "#ff9fb0", x = 0.42, y = 0.84, z = 0.5) {
    for (const s of [-1, 1]) this.ball(color, 0.1, [s * x, y, z], [1.2, 0.75, 0.45], [0, s * 0.6, 0]);
    return this;
  }
  /** Body, head, arms, feet with pads — shared by nearly everyone. */
  base(o: { coat: string; belly: string; head?: string; arm?: string; foot?: string; pad?: string }) {
    this.ball(o.coat, 0.62, [0, 0, 0], [1, 1.03, 0.94]);
    this.ball(o.belly, 0.5, [0, -0.03, 0.17], [0.88, 0.94, 0.92]);
    this.ball(o.head ?? o.coat, 0.66, [0, 0.94, 0.02], [1.08, 0.96, 0.98]);
    for (const s of [-1, 1]) {
      this.ball(o.arm ?? o.coat, 0.2, [s * 0.6, 0.12, 0.2], [0.85, 1.55, 0.9], [0.5, 0, s * 0.7]);
      this.ball(o.foot ?? o.coat, 0.3, [s * 0.42, -0.33, 0.38], [0.95, 0.95, 1.1]);
      this.ball(o.pad ?? o.belly, 0.16, [s * 0.44, -0.3, 0.67], [1, 1, 0.35]);
    }
    return this;
  }
  done(): PlushGeo {
    const fur = mergeGeometries(this.fur, false)!;
    const gloss = mergeGeometries(this.gloss, false)!;
    for (const g of [...this.fur, ...this.gloss]) g.dispose();
    return { fur, gloss };
  }
}

const RECIPES: Record<KindId, (b: Builder) => void> = {
  chick: (b) => {
    b.ball("#ffd84a", 0.62, [0, 0, 0], [1.04, 1, 0.98]).ball("#ffe88a", 0.48, [0, -0.05, 0.2], [0.9, 0.9, 0.9]);
    b.ball("#ffd84a", 0.66, [0, 0.94, 0.02], [1.04, 0.98, 1]);
    for (const s of [-1, 1]) {
      b.ball("#ffc928", 0.26, [s * 0.62, 0.08, 0.05], [0.55, 1.15, 1.05], [0, 0, s * 0.45]);
      b.ball("#ff9a3c", 0.27, [s * 0.4, -0.38, 0.42], [1, 0.55, 1.25]);
    }
    b.ball("#ff9a3c", 0.17, [0, 0.86, 0.68], [1.25, 0.6, 0.95]).ball("#f2832a", 0.13, [0, 0.79, 0.66], [1.1, 0.5, 0.8]);
    b.ball("#ffc928", 0.12, [0, 1.62, 0.02], [0.7, 1.5, 0.7]).ball("#ffc928", 0.1, [0.12, 1.57, 0], [0.7, 1.3, 0.7], [0, 0, -0.6]);
    b.eyes(0.26, 1.03, 0.6).blush("#ffab6e", 0.45, 0.86, 0.48);
  },
  frog: (b) => {
    b.base({ coat: "#5cc95a", belly: "#e2f5b8", foot: "#49b24b", pad: "#e2f5b8" });
    for (const s of [-1, 1]) {
      b.ball("#5cc95a", 0.24, [s * 0.36, 1.52, 0.16]);
      b.shine("#ffffff", 0.17, [s * 0.37, 1.56, 0.26], [1, 1, 0.75]);
      b.shine("#17120f", 0.1, [s * 0.36, 1.56, 0.37], [1, 1.15, 0.6]);
      b.shine("#ffffff", 0.035, [s * 0.36 + 0.03, 1.61, 0.42]);
    }
    b.torus("#2f8a3a", 0.3, 0.022, [0, 0.94, 0.52], [0.25, 0, 0], [1, 0.5, 1]);
    b.ball("#5cc95a", 0.36, [0, 1.06, 0.36], [1.1, 0.62, 0.86]).blush("#ff9f8c", 0.47, 0.9, 0.46);
  },
  bunny: (b) => {
    b.base({ coat: "#fbf4f4", belly: "#ffe3ea", pad: "#ffb6c8" });
    for (const s of [-1, 1]) {
      b.ball("#fbf4f4", 0.2, [s * 0.27, 1.86, -0.04], [0.85, 2.5, 0.55], [0, 0, -s * 0.16]);
      b.ball("#ffb6c8", 0.14, [s * 0.27, 1.86, 0.06], [0.75, 2.5, 0.35], [0, 0, -s * 0.16]);
    }
    b.ball("#ffffff", 0.2, [0, 0.83, 0.56], [1.3, 0.85, 0.7]).shine("#ff7f9d", 0.06, [0, 0.91, 0.7], [1.3, 0.9, 0.7]);
    b.ball("#ffffff", 0.2, [0, -0.2, -0.62]).torus("#6fb7ff", 0.42, 0.075, [0, 0.5, 0.04], [Math.PI / 2 + 0.08, 0, 0]);
    b.ball("#6fb7ff", 0.14, [0.14, 0.45, 0.48], [1.3, 0.9, 0.5], [0, 0, 0.4]).ball("#6fb7ff", 0.14, [-0.14, 0.45, 0.48], [1.3, 0.9, 0.5], [0, 0, -0.4]).ball("#3f8fe0", 0.07, [0, 0.45, 0.54]);
    b.eyes().blush();
  },
  cat: (b) => {
    b.base({ coat: "#8f9bb0", belly: "#eef1f6", foot: "#eef1f6", pad: "#ff9fb0" });
    for (const s of [-1, 1]) {
      b.ball("#8f9bb0", 0.25, [s * 0.42, 1.48, 0], [0.8, 1.25, 0.5], [0, 0, -s * 0.5]);
      b.ball("#ff9fb0", 0.16, [s * 0.42, 1.48, 0.09], [0.75, 1.15, 0.3], [0, 0, -s * 0.5]);
      b.ball("#6d788d", 0.09, [s * 0.6, 1.02, 0.3], [0.5, 0.35, 1.5]);
      b.ball("#6d788d", 0.09, [s * 0.62, 0.86, 0.26], [0.5, 0.35, 1.5]);
    }
    for (const x of [-0.16, 0, 0.16]) b.ball("#6d788d", 0.09, [x, 1.53, 0.2], [0.5, 0.45, 1.6], [0.55, 0, 0]);
    b.ball("#eef1f6", 0.2, [0, 0.82, 0.55], [1.45, 0.85, 0.75]).shine("#ff7f9d", 0.055, [0, 0.91, 0.7], [1.4, 0.8, 0.6]);
    b.ball("#8f9bb0", 0.13, [0.3, -0.1, -0.68], [1, 1, 2], [0.7, 0.5, 0]).ball("#6d788d", 0.13, [0.45, 0.18, -0.86], [1, 1.6, 1]);
    b.torus("#ef4444", 0.42, 0.055, [0, 0.5, 0.04], [Math.PI / 2 + 0.08, 0, 0]).shine("#ffd34d", 0.1, [0, 0.42, 0.52]);
    b.eyes(0.26, 1.03, 0.6, 0.095).blush();
  },
  bear: (b) => {
    b.base({ coat: "#b9783f", belly: "#f0d2a4", pad: "#f0d2a4" });
    for (const s of [-1, 1]) b.ball("#b9783f", 0.24, [s * 0.47, 1.47, 0], [1, 1, 0.65]).ball("#f0d2a4", 0.15, [s * 0.47, 1.47, 0.11], [1, 1, 0.4]);
    b.ball("#f0d2a4", 0.25, [0, 0.82, 0.52], [1.2, 0.88, 0.85]).shine("#3a2114", 0.085, [0, 0.93, 0.73], [1.35, 0.9, 0.7]);
    b.ball("#b9783f", 0.17, [0, -0.25, -0.6]);
    b.torus("#e0453a", 0.43, 0.09, [0, 0.5, 0.04], [Math.PI / 2 + 0.08, 0, 0]).ball("#e0453a", 0.13, [0.26, 0.26, 0.54], [0.8, 2, 0.45], [0, 0, 0.25]);
    b.eyes().blush("#f08a72");
  },
  penguin: (b) => {
    b.ball("#2f4a7a", 0.62, [0, 0, 0], [1.02, 1.05, 0.95]).ball("#ffffff", 0.52, [0, -0.03, 0.17], [0.9, 1, 0.92]);
    b.ball("#2f4a7a", 0.66, [0, 0.94, 0.02], [1.06, 0.97, 0.98]);
    for (const s of [-1, 1]) {
      b.ball("#ffffff", 0.36, [s * 0.21, 0.94, 0.35], [0.9, 1.08, 0.9]);
      b.ball("#2f4a7a", 0.22, [s * 0.64, 0.05, 0.08], [0.5, 1.75, 0.95], [0, 0, s * 0.4]);
      b.ball("#ffab2e", 0.27, [s * 0.4, -0.4, 0.42], [1, 0.5, 1.25]);
    }
    b.ball("#ffab2e", 0.15, [0, 0.88, 0.7], [1.25, 0.65, 1]);
    b.torus("#ffd34d", 0.43, 0.08, [0, 0.5, 0.04], [Math.PI / 2 + 0.08, 0, 0]).ball("#ffd34d", 0.12, [-0.24, 0.26, 0.55], [0.85, 2, 0.45], [0, 0, -0.2]);
    b.eyes(0.24, 1.04, 0.64).blush("#ff9fb0", 0.42, 0.84, 0.54);
  },
  dino: (b) => {
    b.base({ coat: "#35b8a6", belly: "#fff0bd", pad: "#fff0bd" });
    b.ball("#35b8a6", 0.36, [0, 0.84, 0.46], [1.2, 0.78, 1]);
    for (const s of [-1, 1]) b.shine("#14584f", 0.032, [s * 0.12, 0.98, 0.79]).ball("#ffffff", 0.06, [s * 0.2, 0.66, 0.72], [0.8, 1.2, 0.8]);
    const spikes: V3[] = [
      [0, 1.62, -0.02],
      [0, 1.42, -0.42],
      [0, 1.06, -0.66],
      [0, 0.55, -0.6],
      [0, 0.12, -0.66],
    ];
    spikes.forEach((at, i) => b.ball("#ff8a5c", 0.17 - i * 0.012, at, [0.5, 1.15, 1.15], [-0.5 - i * 0.3, 0, 0]));
    b.ball("#35b8a6", 0.3, [0, -0.28, -0.62], [0.9, 0.8, 1.4]).ball("#35b8a6", 0.18, [0, -0.3, -1.0], [0.8, 0.8, 1.5]);
    b.eyes(0.36, 1.16, 0.46, 0.095).blush("#ff9f8c", 0.5, 0.86, 0.42);
  },
  panda: (b) => {
    b.base({ coat: "#f6f5f2", belly: "#ffffff", arm: "#2b2a30", foot: "#2b2a30", pad: "#d9d5d0" });
    b.ball("#2b2a30", 0.5, [0, 0.27, -0.03], [1.12, 0.5, 1]);
    for (const s of [-1, 1]) {
      b.ball("#2b2a30", 0.25, [s * 0.48, 1.47, 0], [1, 1, 0.65]);
      b.ball("#2b2a30", 0.19, [s * 0.27, 1.0, 0.5], [0.85, 1.15, 0.6], [0, s * 0.3, -s * 0.45]);
    }
    b.ball("#ffffff", 0.22, [0, 0.8, 0.55], [1.2, 0.82, 0.8]).shine("#2b2a30", 0.075, [0, 0.89, 0.73], [1.35, 0.85, 0.7]);
    b.eyes(0.25, 1.02, 0.62, 0.075).blush("#ffb0bd", 0.46, 0.82, 0.48);
    b.ball("#6cc04a", 0.09, [0.5, 0.2, 0.52], [0.7, 4, 0.7], [0.2, 0, -0.5]).ball("#8ddb63", 0.12, [0.72, 0.5, 0.5], [1.6, 0.5, 0.4], [0, 0, 0.5]);
  },
  goldpig: (b) => {
    const g = "#ffc23a";
    b.shine(g, 0.63, [0, 0, 0], [1.08, 1.02, 1]).shine(g, 0.66, [0, 0.94, 0.02], [1.1, 0.96, 0.98]);
    for (const s of [-1, 1]) {
      b.shine(g, 0.2, [s * 0.6, 0.1, 0.2], [0.9, 1.45, 0.9], [0.5, 0, s * 0.7]);
      b.shine(g, 0.29, [s * 0.42, -0.34, 0.36]);
      b.shine("#f5a81c", 0.22, [s * 0.42, 1.46, 0.08], [0.95, 1.15, 0.45], [0.5, 0, -s * 0.5]);
      b.shine("#a85d00", 0.045, [s * 0.09, 0.86, 0.8], [0.8, 1.3, 0.5]);
      b.shine("#3a2114", 0.08, [s * 0.27, 1.05, 0.59], [1, 1.2, 0.6]);
    }
    b.shine("#ffd978", 0.22, [0, 0.86, 0.64], [1.2, 0.88, 0.65]);
    // lucky coin on the belly + a red ribbon (the only cloth on it)
    b.shine("#fff0b3", 0.24, [0, -0.02, 0.57], [1, 1, 0.25]).shine("#e08e00", 0.09, [0, -0.02, 0.63], [1, 1, 0.3]);
    b.torus("#e0243a", 0.44, 0.07, [0, 0.5, 0.04], [Math.PI / 2 + 0.08, 0, 0]).ball("#e0243a", 0.13, [0.15, 1.66, 0.05], [1.3, 0.9, 0.6], [0, 0, 0.4]).ball("#e0243a", 0.13, [-0.15, 1.66, 0.05], [1.3, 0.9, 0.6], [0, 0, -0.4]);
  },
};

const cache = new Map<string, PlushGeo>();
export function plushGeo(kind: KindId, hi: boolean): PlushGeo {
  const key = `${kind}${hi ? 1 : 0}`;
  let g = cache.get(key);
  if (!g) {
    const b = new Builder(hi);
    RECIPES[kind](b);
    g = b.done();
    cache.set(key, g);
  }
  return g;
}

function feltTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#808080";
  g.fillRect(0, 0, 128, 128);
  // short crossing fibres
  for (let i = 0; i < 2600; i++) {
    const v = 90 + ((i * 73) % 110);
    g.strokeStyle = `rgba(${v},${v},${v},0.5)`;
    g.lineWidth = 0.8;
    const x = (i * 57.3) % 128;
    const y = (i * 91.7) % 128;
    const a = i * 2.4;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 3);
  return t;
}

export interface PlushMats {
  fur: THREE.Material;
  gloss: THREE.Material;
  gold: THREE.Material;
}
const mats = new Map<boolean, PlushMats>();
export function plushMats(hi: boolean): PlushMats {
  let m = mats.get(hi);
  if (!m) {
    const bump = feltTexture();
    m = {
      fur: hi
        ? new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.92, bumpMap: bump, bumpScale: 0.9, sheen: 0.7, sheenRoughness: 0.55, sheenColor: new THREE.Color("#fff3ea") })
        : new THREE.MeshLambertMaterial({ vertexColors: true }),
      gloss: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0 }),
      gold: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.24, metalness: 0.72, emissive: "#6b3d00", emissiveIntensity: 0.35 }),
    };
    mats.set(hi, m);
  }
  return m;
}
