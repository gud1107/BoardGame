"use client";

import { useEffect, useMemo, useRef, type MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import VrmBody, { addCrouch, addWalk, setBone, BODY } from "@/games/shared/three/VrmBody";
import { BlobShadow } from "@/games/shared/three/sceneFx";
import { CHARACTER_PRESETS, resolveLook, type PersonLook } from "@/lib/character/avatar";
import type { Passenger } from "../engine";
import { formFor, hairStrands, paintBody, paintHead, type FormSpec, type Hair, type RbModel } from "./forms";

/**
 * One passenger walking up the hall toward the open elevator — a Rocketbox body dressed by
 * forms.ts. The walk is timed off `t0` (when the doors opened) so it reaches the doors at
 * {@link ARRIVE_FRAC} of the passenger's time on every device and steps straight in — nobody stands
 * waiting. People keep an even pace; monsters hang back, then rush the doors.
 *
 * World: the doors are at z = 0, the hall runs toward −z, the camera stands inside at +z.
 */

export const ARRIVE_FRAC = 0.95;
/** where it stops in front of the doors */
export const DOOR_STOP_Z = -0.95;
/** where it first appears (farther on slower nights) */
export const startZ = (seconds: number) => -6 - Math.min(12, seconds * 1.26);

export type FigureMode = "walk" | "in" | "shut";

type Drawable = Pick<Passenger, "id" | "look" | "body" | "badge">;

const PRESET_OF: Record<RbModel, string> = { "rb-track": "jaehoon", "rb-stripe": "minseok", "rb-suit-m": "taejun", "rb-denim": "seoyeon", "rb-suit-f": "naomi", "rb-leather": "claire" };
const lookCache = new Map<RbModel, PersonLook>();
function rbLook(model: RbModel): PersonLook {
  let l = lookCache.get(model);
  if (!l) {
    const i = CHARACTER_PRESETS.findIndex((p) => p.id === PRESET_OF[model]);
    const p = CHARACTER_PRESETS[Math.max(0, i)];
    l = resolveLook(Math.max(0, i), ["none"], { ...p.look, presetId: p.id });
    lookCache.set(model, l);
  }
  return l;
}

export function specOf(p: Drawable): FormSpec {
  return formFor(p.look, p.body.form ?? null, { wet: p.body.wet, badge: p.badge });
}

type StdMat = THREE.MeshStandardMaterial & { userData: { heDressed?: boolean } };

/** Dress a freshly loaded body: painted textures, gloss, glow, see-through, faded legs, long arms. */
function dress(vrm: VRM, spec: FormSpec, seed: number, owned: THREE.Texture[]) {
  const mats: StdMat[] = [];
  vrm.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (const mat of (Array.isArray(m.material) ? m.material : [m.material]) as StdMat[]) {
      if (mat.name === "real_lash" && spec.paint.noLash) m.visible = false;
      if (!mats.includes(mat)) mats.push(mat);
    }
  });
  const hasPaint = Object.keys(spec.paint).length > 0;
  for (const mat of mats) {
    const map = mat.map;
    const img = map?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
    if (hasPaint && img && img.width && (mat.name === "real_face" || mat.name === "real_body")) {
      try {
        const canvas = mat.name === "real_face" ? paintHead(img, spec.paint, seed) : paintBody(img, spec.paint, spec.wet);
        const tex = new THREE.CanvasTexture(canvas);
        tex.flipY = map!.flipY;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = map!.wrapS;
        tex.wrapT = map!.wrapT;
        tex.anisotropy = 4;
        owned.push(tex);
        mat.map = tex;
      } catch {
        // a tainted / unreadable image: keep the photo as it is
      }
    } else if (spec.wet && mat.name === "real_body") mat.color.multiplyScalar(0.7);
    if (spec.metal) {
      mat.metalness = 1;
      mat.color.set("#d8dde2");
    }
    if (spec.roughness !== null) mat.roughness = spec.roughness;
    else if (spec.wet) mat.roughness = 0.3;
    if (spec.emissive && "emissive" in mat) {
      mat.emissive = new THREE.Color(spec.emissive);
      mat.emissiveIntensity = 0.14;
    }
    if (spec.opacity < 1) {
      mat.transparent = true;
      mat.opacity = spec.opacity;
      mat.alphaTest = 0;
    }
    if (spec.fadeLegs && mat.name === "real_body") {
      mat.transparent = true;
      mat.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vBindY;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvBindY = position.y;");
        sh.fragmentShader = sh.fragmentShader
          .replace("#include <common>", "#include <common>\nvarying float vBindY;")
          .replace("#include <alphatest_fragment>", "diffuseColor.a *= smoothstep(0.2, 0.68, vBindY);\n#include <alphatest_fragment>");
      };
      mat.customProgramCacheKey = () => "he-fadelegs";
    }
    mat.needsUpdate = true;
    mat.userData.heDressed = true;
  }
  if (spec.longArms) {
    for (const b of ["leftLowerArm", "rightLowerArm"] as const) vrm.humanoid.getRawBoneNode(b)?.scale.setScalar(1.7);
    for (const b of ["leftHand", "rightHand"] as const) vrm.humanoid.getRawBoneNode(b)?.scale.setScalar(1.45);
  }
}

// ───────────────────────── props ─────────────────────────

function HairCurtain({ hair }: { hair: Exclude<Hair, "none"> }) {
  const strands = useMemo(() => hairStrands(), []);
  const white = hair === "long-white";
  const front = hair !== "long-black";
  const color = white ? "#e9e6df" : "#0a0908";
  const mat = useMemo(() => {
    const t = strands.clone();
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.set(4, 1);
    t.needsUpdate = true;
    return new THREE.MeshStandardMaterial({ color, map: t, alphaTest: 0.35, transparent: false, side: THREE.DoubleSide, roughness: hair === "wet-black" ? 0.25 : 0.6 });
  }, [strands, color, hair]);
  const len = white ? 0.95 : 0.78;
  useEffect(() => () => mat.dispose(), [mat]);
  return (
    <group position={[0, 0, -0.012]}>
      {/* scalp */}
      <mesh position={[0, -0.03, 0]} material={mat} scale={[0.92, 1.0, 1.04]}>
        <sphereGeometry args={[0.104, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.42]} />
      </mesh>
      {/* back + sides */}
      <mesh position={[0, -0.05 - len / 2, -0.004]} material={mat}>
        <cylinderGeometry args={[0.096, 0.19, len, 28, 10, true, Math.PI * 0.3, Math.PI * 2 - Math.PI * 0.6]} />
      </mesh>
      {front &&
        // two curtains over the face with a dark parting down the middle
        [-1, 1].map((side) => (
          <mesh key={side} position={[0, 0.03 - 0.33, 0.03]} material={mat}>
            <cylinderGeometry args={[0.1, 0.15, 0.66, 10, 8, true, side < 0 ? -Math.PI * 0.34 : Math.PI * 0.035, Math.PI * 0.305]} />
          </mesh>
        ))}
    </group>
  );
}

/** 달걀귀신: a smooth egg where the face should be */
function EggFace() {
  return (
    <mesh position={[0, -0.045, 0.04]} scale={[0.082, 0.112, 0.07]}>
      <sphereGeometry args={[1, 32, 24]} />
      <meshStandardMaterial color="#ece4da" roughness={0.42} />
    </mesh>
  );
}

let sackTex: THREE.CanvasTexture | null = null;
function sackTexture(): THREE.CanvasTexture {
  {
    if (sackTex) return sackTex;
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 256;
    const g = c.getContext("2d")!;
    g.fillStyle = "#8a7552";
    g.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 4000; i++) {
      g.fillStyle = `rgba(${Math.random() < 0.5 ? "40,30,15" : "190,170,130"},${Math.random() * 0.18})`;
      g.fillRect(Math.random() * 512, Math.random() * 256, 1 + Math.random() * 3, 1);
    }
    for (let y = 0; y < 256; y += 3) {
      g.fillStyle = "rgba(30,22,10,.08)";
      g.fillRect(0, y, 512, 1);
    }
    // the front (u = 0.25 faces +z on a sphere)… eyes X X, a stitched mouth, a brown stain
    const cx = 128;
    g.strokeStyle = "#120c06";
    g.lineWidth = 7;
    g.lineCap = "round";
    for (const ex of [cx - 26, cx + 26]) {
      g.beginPath();
      g.moveTo(ex - 12, 100);
      g.lineTo(ex + 12, 124);
      g.moveTo(ex + 12, 100);
      g.lineTo(ex - 12, 124);
      g.stroke();
    }
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(cx - 34, 160);
    g.quadraticCurveTo(cx, 172, cx + 34, 160);
    g.stroke();
    for (let k = -28; k <= 28; k += 9) {
      g.beginPath();
      g.moveTo(cx + k, 154);
      g.lineTo(cx + k + 2, 176);
      g.stroke();
    }
    g.fillStyle = "rgba(80,10,6,.55)";
    g.beginPath();
    g.ellipse(cx + 18, 196, 22, 30, 0.3, 0, Math.PI * 2);
    g.fill();
    sackTex = new THREE.CanvasTexture(c);
    sackTex.colorSpace = THREE.SRGBColorSpace;
    return sackTex;
  }
}

/** 낯선 이웃: a burlap sack over the head, eyes and mouth stitched on */
function SackHead() {
  const map = useMemo(() => sackTexture(), []);
  return (
    <group position={[0, 0.0, 0.0]}>
      <mesh scale={[0.13, 0.16, 0.14]} rotation-y={-Math.PI / 2}>
        <sphereGeometry args={[1, 32, 24]} />
        <meshStandardMaterial map={map} roughness={0.98} />
      </mesh>
      <mesh position={[0, -0.135, -0.005]} rotation-x={Math.PI / 2}>
        <torusGeometry args={[0.075, 0.009, 8, 24]} />
        <meshStandardMaterial color="#5b4a30" roughness={1} />
      </mesh>
    </group>
  );
}

function Gat() {
  return (
    <group position={[0, 0.075, -0.01]}>
      <mesh position={[0, -0.03, 0]}>
        <cylinderGeometry args={[0.27, 0.27, 0.006, 40]} />
        <meshStandardMaterial color="#060606" transparent opacity={0.82} roughness={0.5} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 0.04, 0]}>
        <cylinderGeometry args={[0.085, 0.098, 0.14, 24]} />
        <meshStandardMaterial color="#080808" transparent opacity={0.9} roughness={0.5} />
      </mesh>
    </group>
  );
}

function WideHat() {
  return (
    <group position={[0, 0.05, -0.01]} rotation-x={0.12}>
      <mesh>
        <cylinderGeometry args={[0.34, 0.34, 0.008, 40]} />
        <meshStandardMaterial color="#eeeae0" roughness={0.85} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 0.06, 0]}>
        <cylinderGeometry args={[0.1, 0.115, 0.12, 24]} />
        <meshStandardMaterial color="#e8e2d4" roughness={0.85} />
      </mesh>
    </group>
  );
}

function Mask() {
  return (
    <mesh position={[0, -0.07, 0.03]}>
      <cylinderGeometry args={[0.088, 0.078, 0.085, 22, 1, true, -1.05, 2.1]} />
      <meshStandardMaterial color="#f1f2f0" roughness={0.9} side={THREE.DoubleSide} />
    </mesh>
  );
}

function FoxEars() {
  return (
    <group>
      {[-1, 1].map((s) => (
        <group key={s} position={[s * 0.065, 0.035, -0.01]} rotation-z={-s * 0.35}>
          <mesh position={[0, 0.05, 0]}>
            <coneGeometry args={[0.038, 0.11, 12]} />
            <meshStandardMaterial color="#c4682c" roughness={0.95} />
          </mesh>
          <mesh position={[0, 0.045, 0.012]} scale={[0.6, 0.8, 0.4]}>
            <coneGeometry args={[0.038, 0.11, 12]} />
            <meshStandardMaterial color="#f5e6d6" roughness={0.95} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** nine tapered tails fanned out behind the hips, swaying */
function FoxTails() {
  const group = useRef<THREE.Group>(null);
  const geos = useMemo(() => {
    const out: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 9; k++) {
      const a = (k / 8 - 0.5) * 2.4;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, -0.08),
        new THREE.Vector3(Math.sin(a) * 0.12, 0.05, -0.3),
        new THREE.Vector3(Math.sin(a) * 0.4, 0.3 + Math.cos(a) * 0.15, -0.5),
        new THREE.Vector3(Math.sin(a) * 0.55, 0.75 + Math.cos(a) * 0.2, -0.45),
      ]);
      const TS = 20, RS = 10;
      const g = new THREE.TubeGeometry(curve, TS, 0.07, RS, false);
      const pos = g.attributes.position as THREE.BufferAttribute;
      const col = new Float32Array(pos.count * 3);
      const c = new THREE.Vector3();
      const v = new THREE.Vector3();
      for (let i = 0; i <= TS; i++) {
        const u = i / TS;
        curve.getPointAt(u, c);
        const taper = 0.35 + Math.sin(Math.min(1, u * 1.15) * Math.PI) * 0.9;
        for (let j = 0; j <= RS; j++) {
          const idx = i * (RS + 1) + j;
          v.fromBufferAttribute(pos, idx).sub(c).multiplyScalar(taper).add(c);
          pos.setXYZ(idx, v.x, v.y, v.z);
          const tip = THREE.MathUtils.smoothstep(u, 0.78, 0.95);
          col[idx * 3] = 0.62 + tip * 0.34;
          col[idx * 3 + 1] = 0.22 + tip * 0.7;
          col[idx * 3 + 2] = 0.07 + tip * 0.85;
        }
      }
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      g.computeVertexNormals();
      out.push(g);
    }
    return out;
  }, []);
  useEffect(() => () => geos.forEach((g) => g.dispose()), [geos]);
  useFrame(({ clock }) => {
    const g = group.current;
    if (!g) return;
    const t = clock.elapsedTime;
    g.children.forEach((c, k) => {
      c.rotation.y = Math.sin(t * 1.6 + k * 0.7) * 0.12;
      c.rotation.x = Math.sin(t * 1.1 + k) * 0.06;
    });
  });
  return (
    <group ref={group} scale={0.72}>
      {geos.map((g, k) => (
        <mesh key={k} geometry={g}>
          <meshStandardMaterial vertexColors roughness={0.95} />
        </mesh>
      ))}
    </group>
  );
}

function GlowEyes() {
  return (
    <group position={[0, -0.03, 0.098]}>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.032, 0, 0]}>
          <sphereGeometry args={[0.009, 10, 8]} />
          <meshBasicMaterial color="#ffffff" toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

function Umbrella() {
  return (
    <group rotation-x={0.08}>
      <mesh position={[0, -0.42, 0]}>
        <cylinderGeometry args={[0.007, 0.007, 0.84, 8]} />
        <meshStandardMaterial color="#222" metalness={0.6} roughness={0.4} />
      </mesh>
      <mesh position={[0, -0.5, 0]}>
        <coneGeometry args={[0.045, 0.62, 12]} />
        <meshStandardMaterial color="#1e2a3c" roughness={0.6} />
      </mesh>
    </group>
  );
}

let badgeTex: THREE.CanvasTexture | null = null;
function badgeTexture(): THREE.CanvasTexture {
  {
    if (badgeTex) return badgeTex;
    const c = document.createElement("canvas");
    c.width = 96;
    c.height = 128;
    const g = c.getContext("2d")!;
    g.fillStyle = "#f8fafc";
    g.fillRect(0, 0, 96, 128);
    g.fillStyle = "#0f766e";
    g.fillRect(0, 0, 96, 34);
    g.fillStyle = "#fff";
    g.font = "bold 22px sans-serif";
    g.textAlign = "center";
    g.fillText("방문증", 48, 25);
    g.fillStyle = "#334155";
    g.fillRect(24, 46, 48, 52);
    g.fillStyle = "#0f172a";
    g.font = "bold 16px sans-serif";
    g.fillText("VISITOR", 48, 120);
    badgeTex = new THREE.CanvasTexture(c);
    badgeTex.colorSpace = THREE.SRGBColorSpace;
    return badgeTex;
  }
}

function Badge() {
  const map = useMemo(() => badgeTexture(), []);
  return (
    <group position={[0, -0.07, 0.125]}>
      <mesh>
        <planeGeometry args={[0.07, 0.093]} />
        <meshStandardMaterial map={map} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.1, -0.01]}>
        <boxGeometry args={[0.012, 0.13, 0.002]} />
        <meshStandardMaterial color="#0f766e" />
      </mesh>
    </group>
  );
}

/** water dripping off a drowned / rain-soaked body */
function Drips({ height }: { height: number }) {
  const N = 14;
  const ref = useRef<THREE.InstancedMesh>(null);
  const st = useRef<Float32Array | null>(null);
  const m4 = useMemo(() => new THREE.Matrix4(), []);
  useFrame((_, dtRaw) => {
    const mesh = ref.current;
    if (!mesh) return;
    const dt = Math.min(dtRaw, 0.05);
    const s = (st.current ??= Float32Array.from({ length: N * 4 }, (_, i) => (i % 4 === 1 ? Math.random() * height : (Math.random() - 0.5) * 0.4)));
    for (let i = 0; i < N; i++) {
      const o = i * 4;
      s[o + 3] += dt * 3.2;
      s[o + 1] -= s[o + 3] * dt;
      if (s[o + 1] < 0) {
        s[o] = (Math.random() - 0.5) * 0.42;
        s[o + 1] = height * (0.3 + Math.random() * 0.55);
        s[o + 2] = (Math.random() - 0.5) * 0.25;
        s[o + 3] = 0;
      }
      m4.makeTranslation(s[o], s[o + 1], s[o + 2]);
      mesh.setMatrixAt(i, m4);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, N]} frustumCulled={false}>
      <sphereGeometry args={[0.008, 6, 4]} />
      <meshStandardMaterial color="#a9c6d4" roughness={0.05} metalness={0.1} transparent opacity={0.75} />
    </instancedMesh>
  );
}

// ───────────────────────── the figure ─────────────────────────

const ease = (u: number) => (u < 0.88 ? u / 0.94 : 0.88 / 0.94 + (1 - 0.88 / 0.94) * Math.sin(((u - 0.88) / 0.12) * (Math.PI / 2)));
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const STRIDE: Record<FormSpec["motion"], number> = { walk: 1.35, glide: 1, shamble: 0.85, backward: 1.15, crawl: 0.75, stutter: 1, glitch: 1.3, limp: 1.05, stalk: 1.9 };
/** how far along the hall a monster is at each moment: lagging, then a dash over the last stretch */
const RUSH_AT = 0.72;
const RUSH_FROM = 0.52;
const rush = (u: number) => (u < RUSH_AT ? (u / RUSH_AT) * RUSH_FROM : RUSH_FROM + (1 - RUSH_FROM) * ((u - RUSH_AT) / (1 - RUSH_AT)));
/** a let-in passenger: the lights blink this long, then it dashes in at this speed (m/s) … */
const IN_BLINK_S = 0.12;
const IN_SPEED = 2.6;
/** … and is through the doors (out of the picture) after this long — past the flip window (DOOR_CLOSE_MS) */
const IN_GONE_S = 0.9;
/** how far a passenger shut out comes up to the doors / is shoved back from them (m/s) */
const SHUT_Z = -0.42;
const SHOVE_SPEED = 7;

export interface PassengerFigureProps {
  p: Drawable;
  seconds: number;
  mode: FigureMode;
  /** the figure asks the hall lights to blink (mannequin steps, let-in cut) — performance seconds until */
  blinkRef: MutableRefObject<number>;
  /** written every frame while shown: head position + whether now is a good moment for a picture */
  headRef?: MutableRefObject<FigureHead>;
  onReady?: () => void;
  /** stand still here (x, z) as if already at the doors — previews / portraits */
  place?: readonly [number, number];
  /** loaded and dressed but not shown yet (the next passenger) */
  hidden?: boolean;
}

export interface FigureHead {
  pos: THREE.Vector3;
  /** came up to the doors, or just had the call made on it */
  pose: boolean;
}

/** walking state, advanced every frame (performance seconds) */
interface Move {
  z: number;
  x: number;
  phase: number;
  jumpZ: number;
  pose: number;
  /** first frame it was shown (its own clock — the hidden preload doesn't start walking) */
  t0: number;
  mode: FigureMode;
  /** when the current mode began */
  modeAt: number;
  inZ: number;
  inX: number;
}

interface Live {
  mode: FigureMode;
  seconds: number;
  place?: readonly [number, number];
  hidden: boolean;
}

/** where an upside-down figure hangs from (just under the corridor ceiling, 2.55 m) */
const INVERT_Y = 2.5;

/** One frame of movement: where along the hall, how fast the legs go. Mutates `m` and the group. */
function stepFigure(g: THREE.Group, m: Move, L: Live, spec: FormSpec, monster: boolean, z0: number, id: number, t: number, dtRaw: number, blinkRef: MutableRefObject<number>, headRef: MutableRefObject<FigureHead> | undefined, tmp: THREE.Vector3) {
  const dt = Math.min(dtRaw, 0.05);
  const now = performance.now() / 1000;
  if (L.hidden) {
    g.visible = false;
    m.t0 = NaN;
    return;
  }
  if (Number.isNaN(m.t0)) m.t0 = now;
  if (L.mode !== m.mode) {
    m.mode = L.mode;
    m.modeAt = now;
    m.inZ = Math.max(m.z, DOOR_STOP_Z);
    m.inX = m.x;
    if (L.mode === "in") blinkRef.current = now + IN_BLINK_S;
  }
  const walkDur = Math.max(2.5, L.seconds * ARRIVE_FRAC);
  const e = L.place ? 1e4 : now - m.t0;
  const u = clamp01(e / walkDur);
  let zWant = z0 + (DOOR_STOP_Z - z0) * (monster ? rush(u) : ease(u));
  let x = 0;
  if (spec.motion === "stutter") {
    // only moves while the lights are out
    const steps = 7;
    const k = Math.floor(u * steps);
    const target = z0 + (DOOR_STOP_Z - z0) * (k / steps);
    if (target !== m.jumpZ) {
      blinkRef.current = now + 0.16;
      m.jumpZ = target;
      m.pose = (Math.sin(k * 12.9898 + id) * 43758.5453) % 1;
      m.pose = Math.abs(m.pose);
    }
    zWant = m.jumpZ;
  } else if (spec.motion === "glitch") {
    const q = Math.floor(e * 5);
    const r = Math.sin(q * 91.7 + id) * 43758.5;
    const jitter = r - Math.floor(r);
    zWant += (jitter - 0.5) * 0.5 * (1 - u);
    x = (jitter - 0.5) * 0.3 * (1 - u);
  }
  const k = now - m.modeAt;
  if (m.mode === "in") {
    // the lights blink, and it's at the doors — then it steps in past you
    zWant = k < IN_BLINK_S ? m.z : Math.min(1.3, Math.max(m.inZ, DOOR_STOP_Z) + (k - IN_BLINK_S) * IN_SPEED);
    x = k < IN_BLINK_S ? m.x : Math.min(0.5, (k - IN_BLINK_S) * 0.9);
  } else if (m.mode === "shut") {
    // caught halfway through the doors: shoved back out; a monster outside throws itself at them
    zWant = m.z > SHUT_Z ? Math.max(SHUT_Z, m.z - dt * SHOVE_SPEED) : Math.min(SHUT_Z, m.z + dt * (monster ? 7 : 2.6));
    x = m.x * Math.max(0, 1 - dt * 8);
  }
  const prevZ = m.z;
  m.z = zWant;
  m.x = x;
  if (L.place) {
    m.x = L.place[0];
    m.z = L.place[1];
  }
  const v = Math.abs(m.z - prevZ) / Math.max(dt, 1e-3);
  const dir = spec.motion === "backward" ? -1 : 1;
  m.phase += dir * (Math.min(v, 6) / STRIDE[spec.motion]) * Math.PI * 2 * dt;
  g.visible = !(m.mode === "in" && k > IN_GONE_S);
  const bob = spec.motion === "glide" ? Math.sin(t * 1.4 + id) * 0.025 : 0;
  // upside down from the ceiling: feet at the ceiling, head hanging toward the floor
  g.position.set(m.x, spec.invert ? INVERT_Y + bob : spec.hover + bob, m.z);
  g.rotation.y = spec.motion === "backward" ? Math.PI : 0;
  g.rotation.z = spec.invert ? Math.PI : 0;
  if (headRef) {
    tmp.set(0, spec.headY + 0.12 + spec.hover, 0);
    g.localToWorld(tmp);
    headRef.current.pos.copy(tmp);
    headRef.current.pose = (m.mode === "walk" && e > walkDur) || (m.mode === "in" && k > 0.2 && k < 0.4) || (m.mode === "shut" && k < 0.1);
  }
}

/** Joint targets for this frame (VrmBody's channel conventions). */
function poseFigure(o: Float32Array, t: number, m: Move, L: Live, spec: FormSpec, id: number, monster: boolean) {
  const walkDur = Math.max(2.5, L.seconds * ARRIVE_FRAC);
  const since = Number.isNaN(m.t0) ? 0 : performance.now() / 1000 - m.t0;
  const moving = L.place ? 0 : m.mode !== "walk" ? 1 : clamp01((walkDur - since) * 2);
  const tw = Math.sin(t * 7.3 + id) * Math.sin(t * 2.1);
  switch (spec.motion) {
    case "walk":
    case "glitch":
      addWalk(o, m.phase, moving);
      break;
    case "stalk":
      addWalk(o, m.phase, moving * 0.9);
      o[BODY.head] += 0.22;
      o[BODY.spine] += 0.12;
      break;
    case "limp":
      addWalk(o, m.phase, moving * 0.8);
      o[BODY.spine + 2] += Math.sin(m.phase) * 0.12;
      setBone(o, "leftUpperArm", 0.05, 0, 0.05);
      break;
    case "shamble":
      addWalk(o, m.phase, moving * 0.7);
      setBone(o, "rightUpperArm", -1.3 + Math.sin(t * 2) * 0.06, 0, -0.12);
      setBone(o, "leftUpperArm", -1.2 + Math.sin(t * 2.3) * 0.06, 0, 0.12);
      setBone(o, "rightLowerArm", -0.2);
      setBone(o, "leftLowerArm", -0.25);
      o[BODY.head + 2] += 0.35;
      o[BODY.spine] += 0.18;
      break;
    case "backward":
      addWalk(o, m.phase, moving);
      // the head screwed all the way round, watching you over its back
      o[BODY.neck + 1] += 1.45;
      o[BODY.head + 1] += 1.6;
      break;
    case "crawl":
      addWalk(o, m.phase, moving, "sneak");
      // low on all fours: deep crouch, back bent flat, arms reaching for the floor, face up
      addCrouch(o, 0.62);
      o[BODY.spine] += 0.75;
      o[BODY.chest] += 0.35;
      o[BODY.neck] -= 0.4;
      o[BODY.head] -= 0.8;
      setBone(o, "rightUpperArm", -1.25 + Math.sin(m.phase) * 0.45, 0, -0.12);
      setBone(o, "leftUpperArm", -1.25 - Math.sin(m.phase) * 0.45, 0, 0.12);
      setBone(o, "rightLowerArm", -0.15);
      setBone(o, "leftLowerArm", -0.15);
      break;
    case "glide":
      setBone(o, "rightUpperLeg", 0.08);
      setBone(o, "leftUpperLeg", 0.04);
      setBone(o, "rightLowerLeg", 0.18);
      setBone(o, "leftLowerLeg", 0.12);
      setBone(o, "rightUpperArm", 0.06 + Math.sin(t * 0.9) * 0.04, 0, -0.02);
      setBone(o, "leftUpperArm", 0.06 + Math.sin(t * 0.8) * 0.04, 0, 0.02);
      o[BODY.head] += 0.32;
      o[BODY.neck] += 0.12;
      break;
    case "stutter": {
      // a mannequin: rigid, a new pose every time the lights come back
      const k = m.pose;
      setBone(o, "rightUpperArm", -0.2 - k * 0.9, 0, -0.25);
      setBone(o, "leftUpperArm", -0.1 - (1 - k) * 0.7, 0, 0.3);
      o[BODY.head + 1] += (k - 0.5) * 0.8;
      o[BODY.head + 2] += (k - 0.5) * 0.4;
      break;
    }
  }
  if (spec.tilt) {
    o[BODY.head + 2] += spec.tilt;
    o[BODY.neck + 2] += spec.tilt * 0.35;
  }
  // monsters twitch while they wait at the doors; on a shut door they throw themselves at it
  if (monster) {
    if (moving < 0.5 && m.mode === "walk") {
      o[BODY.head + 1] += tw > 0.92 ? 0.25 : 0;
      o[BODY.head] += Math.sin(t * 0.7) * 0.06;
    }
    if (m.mode === "shut") {
      const bang = Math.max(0, Math.sin(t * 9));
      setBone(o, "rightUpperArm", -1.55 - bang * 0.25, 0, -0.1);
      setBone(o, "leftUpperArm", -1.5 - bang * 0.25, 0, 0.1);
    }
  }
}

export default function PassengerFigure({ p, seconds, mode, blinkRef, headRef, onReady, place, hidden = false }: PassengerFigureProps) {
  const spec = useMemo(() => specOf(p), [p]);
  const look = useMemo(() => rbLook(spec.model), [spec.model]);
  const root = useRef<THREE.Group>(null);
  const live = useRef<Live>({ mode, seconds, place, hidden });
  useEffect(() => {
    live.current = { mode, seconds, place, hidden };
  });
  const owned = useRef<THREE.Texture[]>([]);
  const dressedFor = useRef<VRM | null>(null);
  useEffect(() => {
    const list = owned.current;
    return () => {
      for (const t of list) t.dispose();
      list.length = 0;
    };
  }, []);
  const z0 = startZ(seconds);
  const mv = useRef<Move>({ z: z0, x: 0, phase: 0, jumpZ: z0, pose: 0.5, t0: NaN, mode: "walk", modeAt: 0, inZ: 0, inX: 0 });
  const H = spec.headY;
  const seed = p.id * 131 + p.look.top * 7 + 3;
  const tmp = useMemo(() => new THREE.Vector3(), []);
  const monster = !!p.body.form;

  useFrame(({ clock }, dt) => {
    if (root.current) stepFigure(root.current, mv.current, live.current, spec, monster, z0, p.id, clock.elapsedTime, dt, blinkRef, headRef, tmp);
  });
  const pose = (o: Float32Array, t: number) => poseFigure(o, t, mv.current, live.current, spec, p.id, monster);
  const ik = (vrm: VRM) => {
    if (dressedFor.current !== vrm) {
      dressedFor.current = vrm;
      dress(vrm, spec, seed, owned.current);
    }
  };

  const head = (
    <>
      {spec.hair !== "none" && <HairCurtain hair={spec.hair} />}
      {spec.props.includes("gat") && <Gat />}
      {spec.props.includes("hat") && <WideHat />}
      {spec.props.includes("mask") && <Mask />}
      {spec.props.includes("fox") && <FoxEars />}
      {spec.props.includes("eyesGlow") && <GlowEyes />}
      {spec.props.includes("egg") && <EggFace />}
      {spec.props.includes("sack") && <SackHead />}
    </>
  );

  return (
    <group ref={root} position={[0, 0, z0]} visible={false}>
      {!spec.invert && <BlobShadow radius={0.34 * (H / 1.45)} opacity={spec.hover > 0.1 ? 0.35 : spec.opacity < 1 ? 0.3 : 0.85} />}
      <group position-y={0}>
        <VrmBody
          look={look}
          seed={seed}
          headY={H}
          pose={pose}
          follow={spec.motion === "stutter" ? 60 : 12}
          ik={ik}
          onReady={onReady}
          head={head}
          handR={spec.props.includes("umbrella") ? <Umbrella /> : undefined}
          attach={{
            ...(spec.props.includes("fox") ? { hips: <FoxTails /> } : {}),
            ...(spec.props.includes("badge") ? { upperChest: <Badge /> } : {}),
          }}
          fallback={null}
        />
      </group>
      {spec.wet && <Drips height={H + 0.15} />}
    </group>
  );
}
