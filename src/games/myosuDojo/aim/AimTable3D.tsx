"use client";

import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { fastShaders } from "@/games/shared/three/glSetup";
import { AdaptiveResolution } from "@/games/shared/three/sceneFx";
import { ballTexture } from "@/games/billiards/three/ballTextures";
import { stoneMaterial } from "@/games/alkkagi/three/materials";
import type { AimAdapter, AimStage, Body, Frame, Params } from "./types";

/**
 * 묘수 도장의 3D 조준 화면 (설계: docs/reports/2026-12-06-2d-to-3d-design.md §2).
 * 판 표면은 어댑터의 `drawTable`(+ 조준선)을 캔버스 텍스처로 그대로 붙이고, 공·알·스톤만 3D 물체로 세운다.
 * 카메라는 판 아래쪽(2D 화면의 아래 = 내가 치는 쪽)에서 비스듬히 내려다보며 판 전체가 들어오게 맞춘다.
 * 입력은 판 평면에 레이캐스트한 세계 좌표를 AimScreen에 돌려준다 — 정밀 조정은 기존 버튼·슬라이더 그대로.
 *
 * 좌표: 2D 세계 (x, y) → 3D (x·k, 0, y·k), k = 10 / 판의 긴 변.
 */

export type Look3D = "pool" | "goban" | "sheet";

export interface AimTable3DProps<S extends AimStage> {
  adapter: AimAdapter<S>;
  stage: S;
  params: Params;
  bodies: Body[];
  /** Current replay frame (null = aiming). */
  frame: Frame | null;
  showGuide: boolean;
  look: Look3D;
  lowDetail: boolean;
  onDown: (wx: number, wy: number, pointerId: number) => void;
  onMove: (wx: number, wy: number) => void;
  onUp: () => void;
}

const TEX_PX = 1024;

/** Paint the 2D table + aim guide exactly as the 2D screen does, into one texture. */
function useSurface<S extends AimStage>(adapter: AimAdapter<S>, stage: S, params: Params, showGuide: boolean) {
  const v = adapter.view;
  const vw = v.maxX - v.minX;
  const vh = v.maxY - v.minY;
  const canvas = useMemo(() => {
    const c = document.createElement("canvas");
    const s = TEX_PX / Math.max(vw, vh);
    c.width = Math.round(vw * s);
    c.height = Math.round(vh * s);
    return c;
  }, [vw, vh]);
  const tex = useMemo(() => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, [canvas]);
  useEffect(() => {
    const ctx = canvas.getContext("2d")!;
    const scale = canvas.width / vw;
    const px = (x: number, y: number): [number, number] => [(x - v.minX) * scale, (y - v.minY) * scale];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    adapter.drawTable(ctx, stage, px, scale);
    if (showGuide) {
      for (const g of adapter.guide(stage, params)) {
        if (g.pts.length < 2) continue;
        ctx.strokeStyle = g.color ?? "rgba(255,255,255,0.9)";
        ctx.lineWidth = Math.max(3, scale * 0.08);
        ctx.lineCap = "round";
        ctx.setLineDash(g.dashed ? [scale * 0.3, scale * 0.2] : []);
        ctx.beginPath();
        g.pts.forEach(([x, y], i) => {
          const [a, b] = px(x, y);
          if (i === 0) ctx.moveTo(a, b);
          else ctx.lineTo(a, b);
        });
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    markDirty(tex);
  }, [adapter, stage, params, showGuide, canvas, tex, vw, v.minX, v.minY]);
  useEffect(() => () => tex.dispose(), [tex]);
  return tex;
}

/** Re-upload a canvas texture after its canvas was repainted. */
function markDirty(tex: THREE.Texture) {
  tex.needsUpdate = true;
}

/* ── pieces ───────────────────────────────────────────────────────── */

const sphere = new THREE.SphereGeometry(1, 32, 24);
const sphereLow = new THREE.SphereGeometry(1, 18, 12);
const goStone = (() => {
  // a go stone: a sphere squashed into a lens
  const g = new THREE.SphereGeometry(1, 32, 16);
  g.scale(1, 0.42, 1);
  return g;
})();
const graniteMat = new THREE.MeshStandardMaterial({ color: "#6b7280", roughness: 0.55, metalness: 0.05 });
const graniteBand = new THREE.MeshStandardMaterial({ color: "#9ca3af", roughness: 0.35 });
const kingMat = new THREE.MeshStandardMaterial({ color: "#e7b43a", metalness: 0.85, roughness: 0.28, emissive: "#3a2400", emissiveIntensity: 0.4 });

function PoolBall({ id, r, low }: { id: number; r: number; low: boolean }) {
  const map = useMemo(() => ballTexture(id, false), [id]);
  return (
    <mesh geometry={low ? sphereLow : sphere} scale={r} position-y={r} castShadow raycast={() => null}>
      <meshPhysicalMaterial map={map} roughness={0.18} clearcoat={1} clearcoatRoughness={0.08} />
    </mesh>
  );
}

function GoStone({ black, king, r }: { black: boolean; king: boolean; r: number }) {
  const mat = useMemo(() => stoneMaterial(black ? 0 : 1), [black]);
  return (
    <group raycast={() => null}>
      <mesh geometry={goStone} material={mat} scale={r} position-y={r * 0.42} castShadow raycast={() => null} />
      {king && (
        <mesh material={kingMat} position-y={r * 0.86} rotation-x={-Math.PI / 2} raycast={() => null}>
          <torusGeometry args={[r * 0.45, r * 0.1, 8, 24]} />
        </mesh>
      )}
    </group>
  );
}

function CurlStone({ color, r }: { color: string; r: number }) {
  const h = r * 0.62;
  return (
    <group raycast={() => null}>
      <mesh material={graniteMat} position-y={h / 2} castShadow raycast={() => null}>
        <cylinderGeometry args={[r * 0.92, r, h, 32]} />
      </mesh>
      <mesh material={graniteBand} position-y={h * 0.55} raycast={() => null}>
        <cylinderGeometry args={[r * 1.005, r * 1.005, h * 0.22, 32]} />
      </mesh>
      {/* handle */}
      <mesh position={[0, h + r * 0.08, 0]} raycast={() => null}>
        <cylinderGeometry args={[r * 0.28, r * 0.32, r * 0.16, 16]} />
        <meshStandardMaterial color={color} roughness={0.4} />
      </mesh>
      <mesh position={[0, h + r * 0.24, r * 0.25]} rotation-x={Math.PI / 2} raycast={() => null}>
        <capsuleGeometry args={[r * 0.09, r * 0.5, 4, 10]} />
        <meshStandardMaterial color={color} roughness={0.35} />
      </mesh>
    </group>
  );
}

function SelectRing({ r, color }: { r: number; color: string }) {
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={0.004} raycast={() => null}>
      <ringGeometry args={[r * 1.12, r * 1.32, 40]} />
      <meshBasicMaterial color={color} transparent opacity={0.95} />
    </mesh>
  );
}

function Piece({ b, look, k, low, ring }: { b: Body; look: Look3D; k: number; low: boolean; ring: boolean }) {
  const r = b.r * k;
  return (
    <group>
      {look === "pool" ? <PoolBall id={b.id} r={r} low={low} /> : look === "goban" ? <GoStone black={b.color === "#111827"} king={!!b.label} r={r} /> : <CurlStone color={b.color} r={r} />}
      {ring && b.ring && <SelectRing r={r} color={b.ring} />}
    </group>
  );
}

/* ── camera fit ───────────────────────────────────────────────────── */

const ELEV = { pool: 0.95, goban: 0.98, sheet: 0.9 } satisfies Record<Look3D, number>;

function FitCamera({ w, h, look }: { w: number; h: number; look: Look3D }) {
  const { camera, size } = useThree();
  useEffect(() => fitCamera(camera as THREE.PerspectiveCamera, size.width / Math.max(1, size.height), w, h, look), [camera, size.width, size.height, w, h, look]);
  return null;
}

/** Point the camera at the board from the look's elevation, as close as possible with every corner in frame. */
function fitCamera(cam: THREE.PerspectiveCamera, aspect: number, w: number, h: number, look: Look3D) {
  cam.fov = 38;
  cam.aspect = aspect;
  const elev = ELEV[look];
  const dir = new THREE.Vector3(0, Math.sin(elev), Math.cos(elev));
  const corners = [
    new THREE.Vector3(-w / 2, 0.3, -h / 2),
    new THREE.Vector3(w / 2, 0.3, -h / 2),
    new THREE.Vector3(-w / 2, 0, h / 2),
    new THREE.Vector3(w / 2, 0, h / 2),
  ];
  const target = new THREE.Vector3(0, 0, h * 0.04);
  // the closest distance where every corner still lands inside the frame
  let lo = 2;
  let hi = 80;
  const p = new THREE.Vector3();
  for (let i = 0; i < 28; i++) {
    const d = (lo + hi) / 2;
    cam.position.copy(target).addScaledVector(dir, d);
    cam.lookAt(target);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    const fits = corners.every((c) => {
      p.copy(c).project(cam);
      return Math.abs(p.x) < 0.96 && Math.abs(p.y) < 0.94 && p.z < 1;
    });
    if (fits) hi = d;
    else lo = d;
  }
  cam.position.copy(target).addScaledVector(dir, hi);
  cam.lookAt(target);
  cam.updateProjectionMatrix();
}

/* ── the scene ────────────────────────────────────────────────────── */

function Pieces({ bodies, frame, look, k, cx, cy, low, showRing }: { bodies: Body[]; frame: Frame | null; look: Look3D; k: number; cx: number; cy: number; low: boolean; showRing: boolean }) {
  const groups = useRef<(THREE.Group | null)[]>([]);
  const frameRef = useRef(frame);
  useEffect(() => {
    frameRef.current = frame;
  }, [frame]);
  // positions follow the replay frame; pool balls also roll (rotation from the distance travelled)
  useFrame(() => {
    const fr = frameRef.current;
    bodies.forEach((b, i) => {
      const g = groups.current[i];
      if (!g) return;
      const x = fr ? fr[i * 2] : b.x;
      const y = fr ? fr[i * 2 + 1] : b.y;
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        g.visible = false;
        return;
      }
      g.visible = true;
      const nx = (x - cx) * k;
      const nz = (y - cy) * k;
      if (look === "pool") {
        const dx = nx - g.position.x;
        const dz = nz - g.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 1e-5 && dist < 2) {
          const axis = new THREE.Vector3(dz, 0, -dx).normalize();
          const ball = g.children[0]?.children[0];
          if (ball) ball.rotateOnWorldAxis(axis, dist / (b.r * k));
        }
      }
      g.position.set(nx, 0, nz);
    });
  });
  return (
    <group>
      {bodies.map((b, i) => (
        <group
          key={`${b.id}-${i}`}
          ref={(g) => {
            groups.current[i] = g;
          }}
          position={[(b.x - cx) * k, 0, (b.y - cy) * k]}
        >
          <Piece b={b} look={look} k={k} low={low} ring={showRing} />
        </group>
      ))}
    </group>
  );
}

function Room({ w, h, look }: { w: number; h: number; look: Look3D }) {
  const pad = Math.max(w, h) * 0.04;
  const frame = look === "pool" ? "#3b1d0b" : look === "goban" ? "#8a5a2b" : "#cbd5e1";
  return (
    <group>
      {/* the table / board body under the painted surface */}
      <mesh position={[0, -0.37, 0]} receiveShadow castShadow>
        <boxGeometry args={[w + pad, 0.7, h + pad]} />
        <meshStandardMaterial color={frame} roughness={0.6} />
      </mesh>
      {/* floor */}
      <mesh rotation-x={-Math.PI / 2} position-y={look === "goban" ? -0.7 : -3} receiveShadow>
        <planeGeometry args={[200, 200]} />
        <meshStandardMaterial color={look === "sheet" ? "#dbeafe" : "#1c1917"} roughness={0.9} />
      </mesh>
    </group>
  );
}

export default function AimTable3D<S extends AimStage>(props: AimTable3DProps<S>) {
  const { adapter, stage, params, bodies, frame, showGuide, look, lowDetail } = props;
  const v = adapter.view;
  const vw = v.maxX - v.minX;
  const vh = v.maxY - v.minY;
  const k = 10 / Math.max(vw, vh);
  const cx = (v.minX + v.maxX) / 2;
  const cy = (v.minY + v.maxY) / 2;
  const w = vw * k;
  const h = vh * k;
  const tex = useSurface(adapter, stage, params, showGuide);
  const cb = useRef(props);
  useEffect(() => {
    cb.current = props;
  });
  const toWorld = (e: ThreeEvent<PointerEvent>) => [e.point.x / k + cx, e.point.z / k + cy] as const;
  const high = !lowDetail;
  return (
    <Canvas
      onCreated={fastShaders}
      shadows={high}
      dpr={high ? [1, 1.75] : [1, 1.5]}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      camera={{ fov: 38, position: [0, 10, 10], near: 0.05, far: 400 }}
      style={{ touchAction: "none" }}
    >
      <color attach="background" args={[look === "sheet" ? "#0f172a" : "#0c0a09"]} />
      <hemisphereLight args={["#fff7ed", "#1c1917", 0.75]} />
      <ambientLight intensity={0.3} />
      <directionalLight
        position={[-w * 0.3, 14, h * 0.2]}
        intensity={2.2}
        castShadow={high}
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-8}
        shadow-camera-right={8}
        shadow-camera-top={8}
        shadow-camera-bottom={-8}
        shadow-bias={-0.0004}
      />
      <pointLight position={[0, 6, 0]} intensity={look === "pool" ? 30 : 12} distance={20} color="#fff3d6" />
      <FitCamera w={w} h={h} look={look} />
      <Room w={w} h={h} look={look} />
      <mesh
        rotation-x={-Math.PI / 2}
        receiveShadow
        onPointerDown={(e) => {
          e.stopPropagation();
          (e.target as Element | null)?.setPointerCapture?.(e.pointerId);
          const [x, y] = toWorld(e);
          cb.current.onDown(x, y, e.pointerId);
        }}
        onPointerMove={(e) => {
          const [x, y] = toWorld(e);
          cb.current.onMove(x, y);
        }}
        onPointerUp={() => cb.current.onUp()}
        onPointerLeave={() => cb.current.onUp()}
      >
        <planeGeometry args={[w, h]} />
        <meshStandardMaterial map={tex} roughness={look === "sheet" ? 0.25 : 0.85} />
      </mesh>
      <Pieces bodies={bodies} frame={frame} look={look} k={k} cx={cx} cy={cy} low={lowDetail} showRing={!frame} />
      <AdaptiveResolution max={high ? 1.75 : 1.5} />
    </Canvas>
  );
}
