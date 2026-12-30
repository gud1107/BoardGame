import * as THREE from "three";

/**
 * The lake surface: one plane, one shader. Everything that shines on it is
 * worked out per pixel — the moon's streak, each float's and lantern's light,
 * expanding ripples, the glow over a school and the lord's shadow.
 */

export const LIGHTS = 12;
export const RIPPLES = 14;
export const SPOTS = 5;

const VERT = /* glsl */ `
varying vec3 vP;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = /* glsl */ `
varying vec3 vP;
uniform float uTime;
uniform vec3 uLow, uHigh, uDeep, uMoonDir, uMoonCol;
uniform vec4 uL[LIGHTS];
uniform vec3 uLC[LIGHTS];
uniform vec4 uR[RIPPLES];
uniform vec4 uS[SPOTS];
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
void main() {
  vec2 p = vP.xz;
  vec2 g = vec2(0.0);
  g += vec2(0.8, 0.6) * cos(dot(p, vec2(0.8, 0.6)) * 1.7 + uTime * 0.9) * 0.028;
  g += vec2(-0.5, 0.86) * cos(dot(p, vec2(-0.5, 0.86)) * 3.1 + uTime * 1.3) * 0.024;
  g += vec2(0.2, -0.98) * cos(dot(p, vec2(0.2, -0.98)) * 5.7 - uTime * 1.7) * 0.018;
  g += vec2(-0.93, -0.36) * cos(dot(p, vec2(-0.93, -0.36)) * 9.3 + uTime * 2.3) * 0.012;
  float crest = 0.0;
  for (int i = 0; i < RIPPLES; i++) {
    vec4 r = uR[i];
    if (r.w <= 0.0) continue;
    vec2 d = p - r.xy;
    float l = length(d) + 0.001;
    float front = r.z * 1.9;
    float w = sin((l - front) * 8.0) * exp(-abs(l - front) * 2.4) * r.w * exp(-r.z * 1.3);
    g += d / l * w * 0.45;
    crest += max(0.0, w);
  }
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 v = normalize(cameraPosition - vP);
  vec3 r = reflect(-v, n);
  float fres = 0.05 + 0.95 * pow(1.0 - max(dot(n, v), 0.0), 4.0);
  vec3 sky = mix(uLow, uHigh, smoothstep(0.0, 0.55, r.y));
  vec3 col = mix(uDeep, sky, clamp(fres, 0.0, 0.92));
  float m = max(dot(r, uMoonDir), 0.0);
  col += uMoonCol * (min(1.0, pow(m, 520.0) * 1.1) + pow(m, 60.0) * 0.1);
  for (int i = 0; i < LIGHTS; i++) {
    float k = uL[i].w;
    if (k <= 0.0) continue;
    vec3 d = uL[i].xyz - vP;
    float l = length(d);
    float s = pow(max(dot(r, d / l), 0.0), 110.0);
    col += uLC[i] * k * (s * 1.7 / (1.0 + l * 0.12) + 0.16 / (1.0 + l * l * 2.2));
  }
  for (int i = 0; i < SPOTS; i++) {
    vec4 s = uS[i];
    if (s.z <= 0.0) continue;
    float l = length(p - s.xy);
    float rad = s.w > 0.5 ? 3.0 : 2.1;
    float in1 = smoothstep(rad, rad * 0.2, l);
    float ring = smoothstep(0.12, 0.0, abs(l - rad));
    vec2 cell = floor(p * 5.0);
    float tw = step(0.8, hash(cell + floor(uTime * 2.0 + hash(cell) * 4.0))) * smoothstep(0.42, 0.1, length(fract(p * 5.0) - 0.5));
    vec3 c = s.w > 0.5 ? vec3(1.0, 0.68, 0.16) : vec3(0.2, 0.95, 0.8);
    if (s.w > 0.5) col *= 1.0 - 0.55 * in1;
    col += c * s.z * (in1 * 0.12 + ring * 0.42 + in1 * tw * 0.8);
  }
  col += vec3(0.5, 0.62, 0.72) * crest * 0.32;
  float far = smoothstep(18.0, 55.0, length(p));
  col = mix(col, uLow, far * 0.7);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export class Water {
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.ShaderMaterial;
  private next = 0;
  constructor() {
    const v4 = (n: number) => Array.from({ length: n }, () => new THREE.Vector4());
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      defines: { LIGHTS, RIPPLES, SPOTS },
      uniforms: {
        uTime: { value: 0 },
        uLow: { value: new THREE.Color() },
        uHigh: { value: new THREE.Color() },
        uDeep: { value: new THREE.Color("#03121c") },
        uMoonDir: { value: new THREE.Vector3(0, 0.4, -1).normalize() },
        uMoonCol: { value: new THREE.Color("#fff2cf") },
        uL: { value: v4(LIGHTS) },
        uLC: { value: Array.from({ length: LIGHTS }, () => new THREE.Color()) },
        uR: { value: v4(RIPPLES) },
        uS: { value: v4(SPOTS) },
      },
    });
    this.mesh = new THREE.Mesh(new THREE.CircleGeometry(15.4, 48).rotateX(-Math.PI / 2), this.mat);
  }
  light(i: number, x: number, y: number, z: number, k: number, c: THREE.Color) {
    (this.mat.uniforms.uL.value as THREE.Vector4[])[i]?.set(x, y, z, k);
    (this.mat.uniforms.uLC.value as THREE.Color[])[i]?.copy(c);
  }
  spot(i: number, x: number, z: number, k: number, lord: boolean) {
    (this.mat.uniforms.uS.value as THREE.Vector4[])[i]?.set(x, z, k, lord ? 1 : 0);
  }
  ripple(x: number, z: number, amp: number) {
    (this.mat.uniforms.uR.value as THREE.Vector4[])[this.next++ % RIPPLES].set(x, z, 0, amp);
  }
  step(dt: number) {
    this.mat.uniforms.uTime.value += dt;
    for (const r of this.mat.uniforms.uR.value as THREE.Vector4[]) {
      if (r.w <= 0) continue;
      r.z += dt;
      if (r.z > 3.2) r.w = 0;
    }
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
