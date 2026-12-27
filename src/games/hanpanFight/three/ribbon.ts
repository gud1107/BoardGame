import * as THREE from "three";

/**
 * 나풀거리는 천 띠 (한삼 · 머리띠 끈 · 허리끈). 점 몇 개를 이은 줄을 중력과 공기 저항으로 흔들고(베를레),
 * 카메라 쪽을 보는 얇은 띠로 편다. 월드 좌표라서 몸이 어떻게 돌아도 자연스럽게 뒤따라온다.
 */
export class Ribbon {
  readonly geo = new THREE.BufferGeometry();
  private p: Float32Array;
  private q: Float32Array;
  private pos: Float32Array;
  private nor: Float32Array;
  private born = false;

  constructor(
    private n: number,
    private seg: number,
    private w0: number,
    private w1: number,
    /** 흔들림이 서로 다르게 */
    private phase = 0,
  ) {
    this.p = new Float32Array(n * 3);
    this.q = new Float32Array(n * 3);
    this.pos = new Float32Array(n * 6);
    this.nor = new Float32Array(n * 6);
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    this.geo.setIndex(idx);
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("normal", new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
  }

  /** a = 매달린 자리 (월드), dt = 흐른 시간(초), t = 시각 */
  step(a: THREE.Vector3, dt: number, t: number) {
    const { p, q, n, seg } = this;
    if (!this.born || Math.hypot(a.x - p[0], a.y - p[1], a.z - p[2]) > 1.2) {
      this.born = true;
      for (let i = 0; i < n; i++) {
        p[i * 3] = q[i * 3] = a.x;
        p[i * 3 + 1] = q[i * 3 + 1] = a.y - i * seg;
        p[i * 3 + 2] = q[i * 3 + 2] = a.z;
      }
    }
    const h = Math.min(0.034, dt);
    p[0] = a.x;
    p[1] = a.y;
    p[2] = a.z;
    const drag = Math.pow(0.9, h * 60);
    const g = 7.2 * h * h;
    for (let i = 1; i < n; i++) {
      const o = i * 3;
      for (let j = 0; j < 3; j++) {
        const v = (p[o + j] - q[o + j]) * drag;
        q[o + j] = p[o + j];
        p[o + j] += v;
      }
      p[o + 1] -= g;
      p[o] += Math.sin(t * 2.3 + this.phase + i * 0.7) * 0.0011;
      if (p[o + 1] < 0.02) p[o + 1] = 0.02;
    }
    for (let it = 0; it < 3; it++)
      for (let i = 1; i < n; i++) {
        const o = i * 3, u = o - 3;
        const dx = p[o] - p[u], dy = p[o + 1] - p[u + 1], dz = p[o + 2] - p[u + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-4;
        const k = (d - seg) / d;
        const m = i === 1 ? 1 : 0.5;
        p[o] -= dx * k * m;
        p[o + 1] -= dy * k * m;
        p[o + 2] -= dz * k * m;
        if (i > 1) {
          p[u] += dx * k * 0.5;
          p[u + 1] += dy * k * 0.5;
          p[u + 2] += dz * k * 0.5;
        }
      }
    this.write(t);
  }

  private write(t: number) {
    const { p, n, pos, nor } = this;
    for (let i = 0; i < n; i++) {
      const o = i * 3, a = Math.max(0, i - 1) * 3, b = Math.min(n - 1, i + 1) * 3;
      const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1];
      const l = Math.hypot(dx, dy) || 1;
      // 너비는 화면과 나란하게, 조금씩 비틀어 천처럼
      const tw = Math.sin(t * 1.7 + this.phase + i * 0.9) * 0.45;
      const w = (this.w0 + (this.w1 - this.w0) * (i / (n - 1))) * 0.5 * Math.cos(tw);
      const nx = -dy / l, ny = dx / l;
      const z = Math.sin(tw) * w;
      const k = i * 6;
      pos[k] = p[o] + nx * w;
      pos[k + 1] = p[o + 1] + ny * w;
      pos[k + 2] = p[o + 2] + z;
      pos[k + 3] = p[o] - nx * w;
      pos[k + 4] = p[o + 1] - ny * w;
      pos[k + 5] = p[o + 2] - z;
      for (const e of [k, k + 3]) {
        nor[e] = nx * Math.sin(tw) * -1;
        nor[e + 1] = ny * Math.sin(tw) * -1 + 0.25;
        nor[e + 2] = 1;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
  }

  dispose() {
    this.geo.dispose();
  }
}
