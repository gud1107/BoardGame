"use client";

import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { fastShaders } from "@/games/shared/three/glSetup";

/**
 * 산토리니 3D 섬 (rulebook §7, §9) — display + click input only. The board
 * component owns every rule decision; this scene gets the position plus the
 * highlights to draw and reports clicked cells through `onCell`.
 *
 * World: cell (row r, col c) sits at x = c − 2, z = r − 2 on the grass
 * (y = 0), so seat 0's side (row 5 → r = 4) is +z. The camera, not the
 * island, turns for other seats.
 *
 * Lint rules this file follows (React Compiler, see chess/three/Chess3D):
 * no ref reads during render; camera, positions and materials touched only
 * in useFrame. Light count is fixed (highlights are unlit meshes) so shaders
 * never recompile mid-game.
 */

export interface MoveTarget3D {
  cell: number;
  kind: "move" | "swap" | "push" | "hermes";
}
export interface BuildTarget3D {
  cell: number;
  /** resulting level 1-3, or 4 for a dome */
  level: number;
}
export interface Worker3D {
  id: number;
  side: number;
  cell: number;
}

export interface Santorini3DProps {
  heights: readonly number[];
  domes: readonly boolean[];
  workers: readonly Worker3D[];
  colors: readonly string[];
  /** camera azimuth for this viewer (radians, 0 = seat 0's side) */
  viewAngle: number;
  /** cells holding workers the viewer may pick */
  selectable: readonly number[];
  selected: number | null;
  moveTargets: readonly MoveTarget3D[];
  buildTargets: readonly BuildTarget3D[];
  placeTargets: readonly number[];
  threats: readonly number[];
  last: { from: number | null; to: number | null; builds: readonly number[] };
  hint: { from: number | null; to: number | null; build: number | null } | null;
  winnerCell: number | null;
  quality: "high" | "low";
  onCell: (cell: number) => void;
}

/** Top of each level (0 = grass). */
export const TOP = [0, 0.4, 0.76, 1.06, 1.06];
const xz = (cell: number): [number, number] => [(cell % 5) - 2, Math.floor(cell / 5) - 2];
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const noise = (i: number, k: number) => {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** Shared between FX (writers) and the camera rig (reader). */
const camShake = { v: 0 };

/* ── geometry ── */

function boxWithBevel(w: number, h: number, d: number, y0: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d, 1, 1, 1);
  g.translate(0, y0 + h / 2, 0);
  return g.toNonIndexed();
}
function strip(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  for (const p of parts) for (const name of Object.keys(p.attributes)) if (name !== "position" && name !== "normal" && name !== "uv") p.deleteAttribute(name);
  const g = mergeGeometries(parts)!;
  g.computeBoundingSphere();
  return g;
}

/** Level 1: wide plinth with a lip · level 2: walls with dark windows · level 3: small block on four columns. */
function buildLevelGeos() {
  const l1 = strip([boxWithBevel(0.92, 0.34, 0.92, 0), boxWithBevel(0.96, 0.06, 0.96, 0.34)]);
  const l2 = strip([boxWithBevel(0.8, 0.32, 0.8, TOP[1]), boxWithBevel(0.84, 0.04, 0.84, TOP[1] + 0.32)]);
  const windows: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    for (const off of [-0.2, 0.2]) {
      const g = new THREE.BoxGeometry(0.12, 0.16, 0.02);
      g.translate(off, TOP[1] + 0.16, 0.405);
      g.rotateY(a);
      windows.push(g.toNonIndexed());
    }
  }
  const win = strip(windows);
  const cols: THREE.BufferGeometry[] = [];
  for (const [x, z] of [
    [-0.26, -0.26],
    [0.26, -0.26],
    [-0.26, 0.26],
    [0.26, 0.26],
  ]) {
    const g = new THREE.CylinderGeometry(0.045, 0.05, 0.2, 10);
    g.translate(x, TOP[2] + 0.1, z);
    cols.push(g.toNonIndexed());
  }
  const l3 = strip([...cols, boxWithBevel(0.66, 0.1, 0.66, TOP[2] + 0.2), boxWithBevel(0.7, 0.03, 0.7, TOP[2]) ]);
  const dome = new THREE.SphereGeometry(0.33, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2);
  const domeRim = new THREE.TorusGeometry(0.33, 0.025, 8, 32).rotateX(Math.PI / 2);
  return { l1, l2, l3, win, dome, domeRim };
}
const LV = buildLevelGeos();

function buildWorkerGeo(): THREE.BufferGeometry {
  const pts: [number, number][] = [
    [0, 0],
    [0.2, 0],
    [0.21, 0.04],
    [0.17, 0.07],
    [0.13, 0.1],
    [0.1, 0.3],
    [0.15, 0.33],
    [0.15, 0.36],
    [0.07, 0.38],
  ];
  for (let i = 0; i <= 10; i++) {
    const a = -1.1 + ((Math.PI / 2 + 1.1) * i) / 10;
    pts.push([Math.max(0, Math.cos(a) * 0.11), 0.48 + Math.sin(a) * 0.11]);
  }
  return new THREE.LatheGeometry(
    pts.map(([x, y]) => new THREE.Vector2(x, y)),
    28,
  );
}
const WORKER_GEO = buildWorkerGeo();
const WORKER_BAND = new THREE.TorusGeometry(0.15, 0.018, 8, 28).rotateX(Math.PI / 2).translate(0, 0.345, 0);

const MAT = {
  stone: new THREE.MeshStandardMaterial({ color: "#f4efe4", roughness: 0.75 }),
  window: new THREE.MeshStandardMaterial({ color: "#26415f", roughness: 0.5 }),
  dome: new THREE.MeshStandardMaterial({ color: "#1d5fd6", roughness: 0.35, metalness: 0.1 }),
  grass: new THREE.MeshStandardMaterial({ color: "#7fb04a", roughness: 0.95 }),
  grassDark: new THREE.MeshStandardMaterial({ color: "#5e8d33", roughness: 1 }),
  cliff: new THREE.MeshStandardMaterial({ color: "#b89a74", roughness: 1 }),
  sand: new THREE.MeshStandardMaterial({ color: "#e7d4a6", roughness: 1 }),
  sea: new THREE.MeshStandardMaterial({ color: "#1c6fa6", roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.95 }),
  band: new THREE.MeshStandardMaterial({ color: "#f8fafc", roughness: 0.4 }),
};

function radialTexture(stops: [number, string][], size = 128): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) grad.addColorStop(o, col);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const tileGeo = new THREE.BoxGeometry(0.94, 0.12, 0.94).translate(0, -0.06, 0);
const unitPlane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const discGeo = new THREE.CircleGeometry(0.3, 32).rotateX(-Math.PI / 2);
const ringGeo = new THREE.RingGeometry(0.3, 0.4, 40).rotateX(-Math.PI / 2);
const smallRingGeo = new THREE.RingGeometry(0.22, 0.28, 32).rotateX(-Math.PI / 2);
const pillarGeo = new THREE.CylinderGeometry(0.35, 0.35, 6, 24, 1, true);
const flagGeo = new THREE.ConeGeometry(0.09, 0.26, 12);
const shardGeo = new THREE.BoxGeometry(0.07, 0.07, 0.07);

/* ── pieces ── */

/** A level piece (or dome) that drops in with a bounce when it is new. */
function Piece({ cell, level, fresh, shadows, onCell }: { cell: number; level: 1 | 2 | 3 | 4; fresh: boolean; shadows: boolean; onCell: (c: number) => void }) {
  const ref = useRef<THREE.Group>(null);
  const dust = useRef<THREE.Mesh>(null);
  const t0 = useRef(-1);
  const [x, z] = xz(cell);
  useFrame(({ clock }) => {
    const g = ref.current;
    if (!g) return;
    if (t0.current < 0) {
      t0.current = clock.elapsedTime;
      if (fresh) camShake.v = Math.max(camShake.v, level === 4 ? 2.2 : 1.2);
    }
    const el = clock.elapsedTime - t0.current;
    if (!fresh) {
      g.position.y = 0;
      g.scale.setScalar(1);
    } else {
      const k = clamp01(el / 0.42);
      g.position.y = (1 - k * k) * 1.6;
      const squash = k >= 1 ? 1 + Math.sin(clamp01((el - 0.42) / 0.25) * Math.PI) * 0.08 : 1;
      g.scale.set(squash, 2 - squash, squash);
    }
    const d = dust.current;
    if (d) {
      const k = clamp01((el - 0.4) / 0.6);
      d.visible = fresh && k > 0 && k < 1;
      d.scale.setScalar(0.8 + k * 1.6);
      (d.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.6;
    }
  });
  const click = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta <= 6) onCell(cell);
  };
  const base = level === 4 ? 0 : TOP[level - 1];
  return (
    <group position={[x, 0, z]}>
      <group ref={ref} onClick={click}>
        {level === 1 && <mesh geometry={LV.l1} material={MAT.stone} castShadow={shadows} receiveShadow={shadows} />}
        {level === 2 && (
          <>
            <mesh geometry={LV.l2} material={MAT.stone} castShadow={shadows} receiveShadow={shadows} />
            <mesh geometry={LV.win} material={MAT.window} />
          </>
        )}
        {level === 3 && <mesh geometry={LV.l3} material={MAT.stone} castShadow={shadows} receiveShadow={shadows} />}
        {level === 4 && <DomeMesh shadows={shadows} />}
      </group>
      <mesh ref={dust} geometry={ringGeo} position={[0, base + 0.01, 0]} visible={false} renderOrder={4}>
        <meshBasicMaterial color="#fff7e6" transparent opacity={0} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
}

/** The dome sits on whatever the cell had (its group is lifted by the parent). */
function DomeMesh({ shadows }: { shadows: boolean }) {
  return (
    <>
      <mesh geometry={LV.dome} material={MAT.dome} castShadow={shadows} />
      <mesh geometry={LV.domeRim} material={MAT.stone} />
    </>
  );
}

function DomeAt({ cell, height, fresh, shadows, onCell }: { cell: number; height: number; fresh: boolean; shadows: boolean; onCell: (c: number) => void }) {
  return (
    <group position={[0, TOP[height], 0]}>
      <Piece cell={cell} level={4} fresh={fresh} shadows={shadows} onCell={onCell} />
    </group>
  );
}

/** A worker: glides (and hops when climbing) to its cell; lifts while selected. */
function Worker({ w, height, color, selected, selectable, shadows, onCell }: { w: Worker3D; height: number; color: string; selected: boolean; selectable: boolean; shadows: boolean; onCell: (c: number) => void }) {
  const ref = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const anim = useRef<{ from: THREE.Vector3; to: THREE.Vector3; t0: number; cell: number; y: number } | null>(null);
  const pos = useRef<THREE.Vector3 | null>(null);
  const lift = useRef(0);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.15 }), [color]);
  useEffect(() => () => mat.dispose(), [mat]);
  useFrame(({ clock }) => {
    const g = ref.current;
    if (!g) return;
    const [x, z] = xz(w.cell);
    const y = TOP[height];
    if (!pos.current) pos.current = new THREE.Vector3(x, y, z);
    const a = anim.current;
    if (!a || a.cell !== w.cell || a.y !== y) {
      anim.current = { from: pos.current.clone(), to: new THREE.Vector3(x, y, z), t0: clock.elapsedTime, cell: w.cell, y };
    }
    const cur = anim.current!;
    const dist = cur.from.distanceTo(cur.to);
    const dur = dist < 0.01 ? 0 : 0.42 + Math.min(0.4, dist * 0.05);
    const k = dur ? clamp01((clock.elapsedTime - cur.t0) / dur) : 1;
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    pos.current.lerpVectors(cur.from, cur.to, e);
    const hop = dur ? Math.sin(Math.PI * k) * (0.35 + Math.abs(cur.to.y - cur.from.y) * 0.6) : 0;
    lift.current += ((selected ? 0.22 : 0) - lift.current) * 0.2;
    g.position.set(pos.current.x, pos.current.y + hop + lift.current, pos.current.z);
    g.rotation.y = selected ? clock.elapsedTime * 1.6 : 0;
    const r = ring.current;
    if (r) {
      r.position.set(pos.current.x, pos.current.y + 0.015, pos.current.z);
      const p = 0.5 + 0.5 * Math.sin(clock.elapsedTime * 5);
      r.visible = selectable || selected;
      (r.material as THREE.MeshBasicMaterial).opacity = selected ? 0.95 : 0.4 + p * 0.5;
      r.scale.setScalar(selected ? 1.15 : 1 + p * 0.08);
    }
  });
  const click = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta <= 6) onCell(w.cell);
  };
  return (
    <>
      <mesh ref={ring} geometry={smallRingGeo} renderOrder={5} visible={false}>
        <meshBasicMaterial color="#fde047" transparent opacity={0.6} depthWrite={false} toneMapped={false} />
      </mesh>
      <group ref={ref} onClick={click} scale={1.15}>
        <mesh geometry={WORKER_GEO} material={mat} castShadow={shadows} />
        <mesh geometry={WORKER_BAND} material={MAT.band} />
      </group>
    </>
  );
}

/* ── highlights ── */

function Pulse({ children, speed = 4, min = 0.35, max = 0.85 }: { children: ReactNode; speed?: number; min?: number; max?: number }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const g = ref.current;
    if (!g) return;
    const p = 0.5 + 0.5 * Math.sin(clock.elapsedTime * speed);
    g.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
      if (m && "opacity" in m) m.opacity = min + (max - min) * p;
    });
  });
  return <group ref={ref}>{children}</group>;
}

const KIND_COLOR: Record<MoveTarget3D["kind"], string> = { move: "#4ade80", swap: "#c084fc", push: "#fb923c", hermes: "#22d3ee" };

function MoveMarker({ t, height, onCell }: { t: MoveTarget3D; height: number; onCell: (c: number) => void }) {
  const [x, z] = xz(t.cell);
  return (
    <group position={[x, TOP[height] + 0.02, z]}>
      <Pulse>
        <mesh geometry={discGeo} renderOrder={6}>
          <meshBasicMaterial color={KIND_COLOR[t.kind]} transparent opacity={0.6} depthWrite={false} toneMapped={false} />
        </mesh>
      </Pulse>
      <mesh
        geometry={unitPlane}
        position={[0, 0.03, 0]}
        onClick={(e) => {
          e.stopPropagation();
          if (e.delta <= 6) onCell(t.cell);
        }}
      >
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  );
}

const ghostMat = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.45, depthWrite: false, toneMapped: false });
const ghostDomeMat = new THREE.MeshBasicMaterial({ color: "#60a5fa", transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false });

function BuildGhost({ t, height, onCell }: { t: BuildTarget3D; height: number; onCell: (c: number) => void }) {
  const [x, z] = xz(t.cell);
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const p = 0.5 + 0.5 * Math.sin(clock.elapsedTime * 4);
    ghostMat.opacity = 0.28 + p * 0.3;
    ghostDomeMat.opacity = 0.35 + p * 0.35;
    if (ref.current) ref.current.position.y = t.level === 4 ? TOP[height] + 0.04 + p * 0.06 : 0.04 + p * 0.06;
  });
  const geo = t.level === 1 ? LV.l1 : t.level === 2 ? LV.l2 : t.level === 3 ? LV.l3 : LV.dome;
  return (
    <group position={[x, 0, z]}>
      <group ref={ref}>
        <mesh
          geometry={geo}
          material={t.level === 4 ? ghostDomeMat : ghostMat}
          renderOrder={7}
          onClick={(e) => {
            e.stopPropagation();
            if (e.delta <= 6) onCell(t.cell);
          }}
        />
      </group>
      <mesh geometry={ringGeo} position={[0, TOP[height] + 0.02, 0]} renderOrder={6}>
        <meshBasicMaterial color={t.level === 4 ? "#60a5fa" : "#f8fafc"} transparent opacity={0.7} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
}

function Threat({ cell, height }: { cell: number; height: number }) {
  const [x, z] = xz(cell);
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.position.y = TOP[height] + 0.5 + Math.sin(clock.elapsedTime * 3) * 0.06;
  });
  return (
    <group position={[x, 0, z]}>
      <Pulse speed={6} min={0.3} max={0.9}>
        <mesh geometry={ringGeo} position={[0, TOP[height] + 0.025, 0]} renderOrder={6}>
          <meshBasicMaterial color="#ef4444" transparent opacity={0.6} depthWrite={false} toneMapped={false} />
        </mesh>
      </Pulse>
      <group ref={ref}>
        <mesh geometry={flagGeo} rotation={[Math.PI, 0, 0]}>
          <meshBasicMaterial color="#ef4444" toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

function TileMark({ cell, height, color, opacity }: { cell: number; height: number; color: string; opacity: number }) {
  const [x, z] = xz(cell);
  return (
    <mesh geometry={unitPlane} position={[x, TOP[height] + 0.012, z]} scale={0.9} renderOrder={3}>
      <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

function HintArrow({ from, to, hFrom, hTo }: { from: number; to: number; hFrom: number; hTo: number }) {
  const geo = useMemo(() => {
    const [x0, z0] = xz(from);
    const [x1, z1] = xz(to);
    const a = new THREE.Vector3(x0, TOP[hFrom] + 0.6, z0);
    const b = new THREE.Vector3(x1, TOP[hTo] + 0.25, z1);
    const mid = a.clone().lerp(b, 0.5);
    mid.y += 0.7;
    return new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 24, 0.035, 8, false);
  }, [from, to, hFrom, hTo]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <Pulse speed={5} min={0.5} max={1}>
      <mesh geometry={geo} renderOrder={8}>
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.9} depthWrite={false} toneMapped={false} />
      </mesh>
    </Pulse>
  );
}

/** Winner: a light pillar and gold confetti. */
function Victory({ cell, height }: { cell: number; height: number }) {
  const [x, z] = xz(cell);
  const pillar = useRef<THREE.Mesh>(null);
  const bits = useRef<THREE.InstancedMesh>(null);
  const t0 = useRef(-1);
  const N = 40;
  const dummy = useMemo(() => new THREE.Object3D(), []);
  useFrame(({ clock }) => {
    if (t0.current < 0) {
      t0.current = clock.elapsedTime;
      camShake.v = 3;
    }
    const el = clock.elapsedTime - t0.current;
    const p = pillar.current;
    if (p) {
      p.scale.set(0.6 + Math.sin(el * 3) * 0.08, clamp01(el / 0.6), 0.6 + Math.sin(el * 3) * 0.08);
      (p.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.15 * Math.sin(el * 4);
    }
    const m = bits.current;
    if (!m) return;
    for (let i = 0; i < N; i++) {
      const a = noise(i, 1) * Math.PI * 2;
      const sp = 0.6 + noise(i, 2) * 1.4;
      const t = (el + noise(i, 3) * 2) % 2.6;
      dummy.position.set(x + Math.cos(a) * sp * t * 0.6, TOP[height] + 0.6 + t * 1.8 - t * t * 0.9, z + Math.sin(a) * sp * t * 0.6);
      dummy.rotation.set(el * 3 + i, el * 2 + i, 0);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  });
  return (
    <>
      <mesh ref={pillar} geometry={pillarGeo} position={[x, TOP[height] + 3, z]} renderOrder={9}>
        <meshBasicMaterial color="#fde68a" transparent opacity={0.4} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
      <instancedMesh ref={bits} args={[shardGeo, undefined, N]} renderOrder={9}>
        <meshBasicMaterial color="#fbbf24" toneMapped={false} />
      </instancedMesh>
    </>
  );
}

/* ── island ── */

function Island({ shadows, onCell }: { shadows: boolean; onCell: (c: number) => void }) {
  const sea = useRef<THREE.Mesh>(null);
  const glow = useMemo(() => radialTexture([[0, "rgba(120,200,255,.55)"], [0.5, "rgba(60,150,220,.25)"], [1, "rgba(30,100,170,0)"]]), []);
  useEffect(() => () => glow.dispose(), [glow]);
  useFrame(({ clock }) => {
    if (sea.current) sea.current.position.y = -0.62 + Math.sin(clock.elapsedTime * 0.8) * 0.02;
  });
  const tiles: ReactNode[] = [];
  for (let c = 0; c < 25; c++) {
    const [x, z] = xz(c);
    tiles.push(
      <mesh
        key={c}
        geometry={tileGeo}
        material={(Math.floor(c / 5) + (c % 5)) % 2 ? MAT.grass : MAT.grassDark}
        position={[x, 0, z]}
        receiveShadow={shadows}
        onClick={(e) => {
          e.stopPropagation();
          if (e.delta <= 6) onCell(c);
        }}
      />,
    );
  }
  return (
    <>
      {tiles}
      {/* grass slab + sandy rim + rock cliff */}
      <mesh position={[0, -0.16, 0]} receiveShadow={shadows} material={MAT.grassDark}>
        <boxGeometry args={[5.2, 0.1, 5.2]} />
      </mesh>
      <mesh position={[0, -0.42, 0]} material={MAT.cliff} receiveShadow={shadows}>
        <cylinderGeometry args={[3.75, 4.3, 0.5, 9]} />
      </mesh>
      <mesh position={[0, -0.2, 0]} material={MAT.sand}>
        <cylinderGeometry args={[3.72, 3.78, 0.06, 9]} />
      </mesh>
      <mesh ref={sea} geometry={unitPlane} material={MAT.sea} scale={60} position={[0, -0.62, 0]} receiveShadow={shadows} />
      <mesh geometry={unitPlane} scale={11} position={[0, -0.6, 0]} renderOrder={1}>
        <meshBasicMaterial map={glow} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      {/* far islands with little white houses */}
      {[
        [-11, -9, 2.2],
        [12, -7, 1.6],
        [-13, 6, 1.4],
        [9, 12, 1.8],
      ].map(([x, z, s], i) => (
        <group key={i} position={[x, -0.6, z]} scale={s}>
          <mesh material={MAT.cliff}>
            <coneGeometry args={[1.2, 0.9, 7]} />
          </mesh>
          <mesh material={MAT.stone} position={[0.1, 0.42, 0]}>
            <boxGeometry args={[0.3, 0.22, 0.3]} />
          </mesh>
          <mesh material={MAT.dome} position={[0.1, 0.53, 0]}>
            <sphereGeometry args={[0.13, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
          </mesh>
        </group>
      ))}
    </>
  );
}

/* ── camera ── */

function CameraRig({ viewAngle }: { viewAngle: number }) {
  const gl = useThree((s) => s.gl);
  const orbit = useRef({ az: viewAngle, el: 0.88, zoom: 1, userAz: 0 });
  const lastView = useRef(viewAngle);
  useEffect(() => {
    const el = gl.domElement;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch: number | null = null;
    const down = (e: PointerEvent) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
    };
    const move = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const cur = { x: e.clientX, y: e.clientY };
      pointers.set(e.pointerId, cur);
      const o = orbit.current;
      if (pointers.size >= 2 && pinch) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        o.zoom = Math.max(0.6, Math.min(1.5, o.zoom * (pinch / Math.max(1, d))));
        pinch = d;
        return;
      }
      const w = el.clientWidth || 1;
      o.userAz -= ((cur.x - prev.x) / w) * 3.2;
      o.el = Math.max(0.35, Math.min(1.45, o.el + ((cur.y - prev.y) / w) * 2));
    };
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const o = orbit.current;
      o.zoom = Math.max(0.6, Math.min(1.5, o.zoom * (e.deltaY > 0 ? 1.08 : 0.93)));
    };
    const reset = () => {
      const o = orbit.current;
      o.userAz = 0;
      o.el = 0.88;
      o.zoom = 1;
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("dblclick", reset);
    el.addEventListener("wheel", wheel, { passive: false });
    for (const ev of ["pointerup", "pointerleave", "pointercancel"] as const) el.addEventListener(ev, up);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("dblclick", reset);
      el.removeEventListener("wheel", wheel);
      for (const ev of ["pointerup", "pointerleave", "pointercancel"] as const) el.removeEventListener(ev, up);
    };
  }, [gl]);
  useFrame((frame, dt) => {
    const cam = frame.camera as THREE.PerspectiveCamera;
    const o = orbit.current;
    if (lastView.current !== viewAngle) {
      lastView.current = viewAngle;
      o.userAz = 0;
    }
    const want = viewAngle + o.userAz;
    o.az += (want - o.az) * Math.min(1, dt * 6);
    const aspect = frame.size.width / Math.max(1, frame.size.height);
    // portrait phones: back off so the whole island fits across
    const fit = aspect < 1.15 ? 1 + (1.15 - aspect) * 0.95 : 1;
    const dist = 8.6 * fit * o.zoom;
    const s = camShake.v;
    camShake.v = s * Math.pow(0.02, dt);
    const jx = s > 0.01 ? (Math.random() - 0.5) * s * 0.03 : 0;
    const jy = s > 0.01 ? (Math.random() - 0.5) * s * 0.03 : 0;
    // az 0 = looking from +z (seat 0's side)
    cam.position.set(Math.sin(o.az) * Math.cos(o.el) * dist + jx, Math.sin(o.el) * dist + jy, Math.cos(o.az) * Math.cos(o.el) * dist);
    cam.lookAt(0, 0.25, 0);
  });
  return null;
}

/* ── scene ── */

function Scene(props: Santorini3DProps) {
  const { heights, domes, workers, colors, selectable, selected, moveTargets, buildTargets, placeTargets, threats, last, hint, winnerCell, onCell } = props;
  const shadows = props.quality === "high";
  const freshSet = new Set(last.builds);

  const pieces: ReactNode[] = [];
  for (let c = 0; c < 25; c++) {
    const h = heights[c];
    for (let lv = 1; lv <= h; lv++) {
      pieces.push(<Piece key={`${c}-${lv}`} cell={c} level={lv as 1 | 2 | 3} fresh={freshSet.has(c) && lv === h && !domes[c]} shadows={shadows} onCell={onCell} />);
    }
    if (domes[c]) pieces.push(<DomeAt key={`${c}-d`} cell={c} height={h} fresh={freshSet.has(c)} shadows={shadows} onCell={onCell} />);
  }

  const marks: ReactNode[] = [];
  if (last.from !== null) marks.push(<TileMark key="lf" cell={last.from} height={heights[last.from]} color="#facc15" opacity={0.25} />);
  if (last.to !== null) marks.push(<TileMark key="lt" cell={last.to} height={heights[last.to]} color="#facc15" opacity={0.35} />);
  for (const c of placeTargets) marks.push(<MoveMarker key={`p${c}`} t={{ cell: c, kind: "move" }} height={heights[c]} onCell={onCell} />);
  for (const t of moveTargets) marks.push(<MoveMarker key={`m${t.cell}`} t={t} height={heights[t.cell]} onCell={onCell} />);
  for (const t of buildTargets) marks.push(<BuildGhost key={`b${t.cell}-${t.level}`} t={t} height={heights[t.cell]} onCell={onCell} />);
  for (const c of threats) marks.push(<Threat key={`t${c}`} cell={c} height={heights[c]} />);
  if (hint?.from != null && hint.to != null) marks.push(<HintArrow key={`h${hint.from}-${hint.to}`} from={hint.from} to={hint.to} hFrom={heights[hint.from]} hTo={heights[hint.to]} />);
  if (hint?.build != null)
    marks.push(
      <Pulse key="hb" speed={5}>
        <mesh geometry={ringGeo} position={[xz(hint.build)[0], TOP[heights[hint.build]] + 0.03, xz(hint.build)[1]]} scale={1.15} renderOrder={8}>
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.8} depthWrite={false} toneMapped={false} />
        </mesh>
      </Pulse>,
    );
  const selSet = new Set(selectable);

  return (
    <>
      <Island shadows={shadows} onCell={onCell} />
      {pieces}
      {marks}
      {workers.map((w) => (
        <Worker key={w.id} w={w} height={heights[w.cell]} color={colors[w.side] ?? "#888"} selected={selected === w.cell} selectable={selSet.has(w.cell)} shadows={shadows} onCell={onCell} />
      ))}
      {winnerCell !== null && <Victory cell={winnerCell} height={heights[winnerCell]} />}
    </>
  );
}

export default function Santorini3D(props: Santorini3DProps) {
  const high = props.quality === "high";
  return (
    <Canvas
      onCreated={fastShaders}
      shadows={high ? "soft" : false}
      dpr={high ? [1, 1.75] : [1, 1.25]}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance", toneMappingExposure: 1.05 }}
      camera={{ fov: 40, position: [0, 7, 6], near: 0.1, far: 200 }}
      style={{ touchAction: "none", background: "linear-gradient(180deg, #7cc4f2 0%, #bfe3f7 46%, #2a7fb8 47%, #155e8c 100%)" }}
    >
      <fog attach="fog" args={["#a9d6f0", 14, 40]} />
      <hemisphereLight args={["#fff8ec", "#3d6d8f", 0.75]} />
      <directionalLight
        position={[5, 10, 6]}
        intensity={1.6}
        color="#fff4dd"
        castShadow={high}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-5}
        shadow-camera-right={5}
        shadow-camera-top={5}
        shadow-camera-bottom={-5}
        shadow-camera-near={1}
        shadow-camera-far={30}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      <directionalLight position={[-6, 4, -5]} intensity={0.45} color="#bcd7ff" />
      <Scene {...props} />
      <CameraRig viewAngle={props.viewAngle} />
    </Canvas>
  );
}
