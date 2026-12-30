"use client";

import { useEffect, useMemo, useRef, type MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { TEAM_COLORS } from "../data";
import type { Arena } from "../arena";
import type { SceneShared } from "../stage";

/**
 * 물감이 묻은 바닥. 칸(0.5m) 배열을 작은 텍스처로 올리고, 셰이더가 잡음으로 가장자리를 흩뜨려
 * 네모 칸이 아니라 흘러내린 물감처럼 보이게 한다. 물감 두께로 빛을 꺾어 젖은 듯 반짝인다.
 * 팀은 색과 함께 무늬(귤 = 물방울, 블루베리 = 빗금)로도 갈린다.
 */

const PARS = /* glsl */ `
uniform sampler2D uPaint;
uniform vec2 uCells;
uniform vec2 uHalf;
uniform vec3 uCa;
uniform vec3 uCb;
uniform float uPat;
varying vec2 vFloor;
float pfHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float pfNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(pfHash(i), pfHash(i + vec2(1.0, 0.0)), f.x), mix(pfHash(i + vec2(0.0, 1.0)), pfHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// r = 귤 양, g = 블루베리 양, b = 방금 묻음
vec3 pfPaint(vec2 p) {
  vec2 w = vec2(pfNoise(p * 1.9), pfNoise(p * 1.9 + 31.7)) - 0.5;
  w += (vec2(pfNoise(p * 5.3 + 7.1), pfNoise(p * 5.3 + 53.0)) - 0.5) * 0.45;
  return texture2D(uPaint, (p + uHalf + w * 0.62) / (uHalf * 2.0)).rgb;
}
float pfThick(vec3 s) { return smoothstep(0.34, 0.66, s.r + s.g) * (0.55 + 0.45 * smoothstep(0.0, 0.4, abs(s.r - s.g))); }
`;

const COLOR = /* glsl */ `
#include <color_fragment>
vec3 pfS = pfPaint(vFloor);
float pfCov = smoothstep(0.40, 0.50, pfS.r + pfS.g);
float pfSide = smoothstep(-0.05, 0.05, pfS.g - pfS.r);
vec3 pfCol = mix(uCa, uCb, pfSide);
vec2 pfQ = vFloor * 1.15;
vec2 pfCell = fract(vec2(pfQ.x + 0.5 * step(1.0, mod(pfQ.y * 1.0, 2.0)), pfQ.y)) - 0.5;
float pfDots = smoothstep(0.23, 0.18, length(pfCell));
float pfLines = smoothstep(0.30, 0.36, abs(fract((vFloor.x + vFloor.y) * 0.8) - 0.5));
float pfMark = mix(pfDots, pfLines, pfSide);
pfCol = mix(pfCol, mix(pfCol, vec3(1.0), 0.55), pfMark * uPat);
pfCol *= 0.92 + 0.16 * pfNoise(vFloor * 2.7);
// 물감 가장자리는 조금 진하게 고인다
float pfRim = pfCov * (1.0 - smoothstep(0.50, 0.72, pfS.r + pfS.g));
pfCol *= 1.0 - pfRim * 0.22;
pfCol += pfS.b * 0.12;
vec2 pfTile = abs(fract(vFloor * 0.5) - 0.5);
float pfSeam = 1.0 - smoothstep(0.0, 0.012, min(pfTile.x, pfTile.y));
vec3 pfBase = diffuseColor.rgb * (1.0 - pfSeam * 0.13) * (0.965 + 0.05 * pfNoise(vFloor * 0.7));
diffuseColor.rgb = mix(pfBase, pfCol, pfCov);
`;

const ROUGH = /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.2, pfCov);
`;

const NORMAL = /* glsl */ `
#include <normal_fragment_maps>
{
  float e = 0.11;
  float h0 = pfThick(pfS);
  float hx = pfThick(pfPaint(vFloor + vec2(e, 0.0)));
  float hz = pfThick(pfPaint(vFloor + vec2(0.0, e)));
  float ripple = (pfNoise(vFloor * 3.1) - 0.5) * 0.10 * pfCov;
  vec3 n = normalize(vec3((h0 - hx) * 0.75 + ripple, 1.0, (h0 - hz) * 0.75 + ripple));
  normal = normalize((viewMatrix * vec4(n, 0.0)).xyz);
}
`;

type FloorUniforms = { uPaint: { value: THREE.DataTexture }; uCells: { value: THREE.Vector2 }; uHalf: { value: THREE.Vector2 }; uCa: { value: THREE.Color }; uCb: { value: THREE.Color }; uPat: { value: number } };

function makeFloor(a: Arena) {
  const data = new Uint8Array(a.cols * a.rows * 4);
  const tex = new THREE.DataTexture(data, a.cols, a.rows, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  const uniforms: FloorUniforms = {
    uPaint: { value: tex },
    uCells: { value: new THREE.Vector2(a.cols, a.rows) },
    uHalf: { value: new THREE.Vector2(a.hw, a.hl) },
    uCa: { value: new THREE.Color(TEAM_COLORS[0]) },
    uCb: { value: new THREE.Color(TEAM_COLORS[1]) },
    uPat: { value: 0.3 },
  };
  const mat = new THREE.MeshStandardMaterial({ color: "#f3f1ea", roughness: 0.82 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vFloor;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvFloor = vec2(position.x, -position.y);");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${PARS}`)
      .replace("#include <color_fragment>", COLOR)
      .replace("#include <roughnessmap_fragment>", ROUGH)
      .replace("#include <normal_fragment_maps>", NORMAL);
  };
  return { a, data, tex, mat, uniforms, amount: new Float32Array(a.cols * a.rows * 3), version: -1, busy: true };
}
type Floor = ReturnType<typeof makeFloor>;

/** 칸 값을 향해 물감이 스르륵 번지게 한 프레임 다가간다 */
function flow(f: Floor, sh: SceneShared, dt: number, pattern: number) {
  f.uniforms.uPat.value = pattern;
  const now = performance.now();
  const cells = sh.buf.cells(now);
  if (cells.length !== f.a.cols * f.a.rows) return;
  if (f.version !== sh.buf.version) {
    f.version = sh.buf.version;
    f.busy = true;
  }
  if (!f.busy) return;
  const k = 1 - Math.exp(-dt * 17);
  const cool = Math.exp(-dt * 2.6);
  let busy = false;
  const m = f.amount;
  const d = f.data;
  for (let i = 0, j = 0, q = 0; i < cells.length; i++, j += 3, q += 4) {
    const c = cells[i];
    const r = c === 1 ? 1 : 0;
    const g = c === 2 ? 1 : 0;
    const dr = r - m[j];
    const dg = g - m[j + 1];
    if (dr > 0.5 || dg > 0.5) m[j + 2] = 1;
    if (Math.abs(dr) + Math.abs(dg) + m[j + 2] < 0.01) continue;
    m[j] += dr * k;
    m[j + 1] += dg * k;
    m[j + 2] *= cool;
    d[q] = m[j] * 255;
    d[q + 1] = m[j + 1] * 255;
    d[q + 2] = m[j + 2] * 255;
    busy = true;
  }
  f.busy = busy;
  if (busy) f.tex.needsUpdate = true;
}

export default function PaintFloor({ arena, shared, pattern, shadows }: { arena: Arena; shared: MutableRefObject<SceneShared>; pattern: boolean; shadows: boolean }) {
  const floor = useMemo(() => makeFloor(arena), [arena]);
  const ref = useRef(floor);
  useEffect(() => {
    ref.current = floor;
    return () => {
      floor.tex.dispose();
      floor.mat.dispose();
    };
  }, [floor]);
  useFrame((_, dt) => flow(ref.current, shared.current, Math.min(dt, 0.05), pattern ? 1 : 0.22));
  return (
    <mesh rotation-x={-Math.PI / 2} material={floor.mat} receiveShadow={shadows}>
      <planeGeometry args={[arena.hw * 2, arena.hl * 2]} />
    </mesh>
  );
}
