"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { fastShaders } from "@/games/shared/three/glSetup";

/**
 * 오목 3D 바둑판 (rulebook §8) — display + click input only. The board
 * component owns every rule decision; this scene draws the position and the
 * highlights it is given and reports the clicked intersection via `onCell`.
 *
 * World: intersection (row r, col c) sits at x = c − h, z = r − h with
 * h = (N−1)/2, on the board top (y = 0). Row N−1 (rank 1) is +z = black's
 * side; the camera (not the board) turns for the white player.
 *
 * One invisible plane takes every click and snaps to the nearest
 * intersection (225-361 per-cell meshes would cost far more), and a drag
 * longer than a few pixels is a camera turn, not a click. Stones are two
 * InstancedMeshes (black / white) whose matrices are written in an effect;
 * only the newest stone is its own mesh so it can drop in.
 *
 * Lint rules this file follows (React Compiler, see santorini/three): no
 * ref reads during render; camera, positions and materials touched only in
 * effects or useFrame.
 */

export interface Omok3DProps {
  size: number;
  /** 0 empty · 1 black · 2 white, row-major */
  board: readonly number[];
  /** newest stone (drops in, red mark) */
  last: number | null;
  winLine: readonly number[] | null;
  forbidden: readonly number[];
  threats: readonly number[];
  hint: number | null;
  /** tapped once, waiting for the confirm tap */
  pending: number | null;
  /** colour of the ghost stone (1 black / 2 white), 0 = no ghost (not my turn) */
  ghost: 0 | 1 | 2;
  /** view from white's side (camera turned 180°) */
  flip: boolean;
  quality: "high" | "low";
  onCell: (cell: number) => void;
}

const STONE_R = 0.46;
const STONE_H = 0.42; // y scale of the sphere → a flat go stone
const BOARD_T = 0.7; // board thickness

const half = (N: number) => (N - 1) / 2;
const xz = (N: number, cell: number): [number, number] => [(cell % N) - half(N), Math.floor(cell / N) - half(N)];

/* ── shared geometry & materials ── */

const STONE_GEO = (() => {
  const g = new THREE.SphereGeometry(STONE_R, 32, 16);
  g.scale(1, STONE_H, 1);
  g.translate(0, STONE_R * STONE_H * 0.92, 0);
  return g;
})();
const STONE_GEO_LOW = (() => {
  const g = new THREE.SphereGeometry(STONE_R, 18, 10);
  g.scale(1, STONE_H, 1);
  g.translate(0, STONE_R * STONE_H * 0.92, 0);
  return g;
})();
const RING_GEO = new THREE.RingGeometry(0.36, 0.48, 40).rotateX(-Math.PI / 2);
const DISC_GEO = new THREE.CircleGeometry(0.1, 20).rotateX(-Math.PI / 2);
const X_BAR = new THREE.BoxGeometry(0.5, 0.02, 0.08);

const MAT = {
  black: new THREE.MeshPhysicalMaterial({ color: "#16181c", roughness: 0.32, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.25 }),
  white: new THREE.MeshPhysicalMaterial({ color: "#f3f1ea", roughness: 0.38, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.3, sheen: 0.3, sheenColor: new THREE.Color("#ffffff") }),
  side: new THREE.MeshStandardMaterial({ color: "#c9934e", roughness: 0.62 }),
  leg: new THREE.MeshStandardMaterial({ color: "#7a4d22", roughness: 0.7 }),
  table: new THREE.MeshStandardMaterial({ color: "#3b2415", roughness: 0.85 }),
};

/** Kaya-wood board top with the grid, star points and coordinates, drawn once per size. */
function boardTexture(N: number, px: number): THREE.CanvasTexture {
  const W = N + 1; // board top spans N+1 units (half a unit margin + labels)
  const c = document.createElement("canvas");
  c.width = c.height = px;
  const g = c.getContext("2d")!;
  const u = px / W;
  // wood
  const grad = g.createLinearGradient(0, 0, px, px);
  grad.addColorStop(0, "#e6b86e");
  grad.addColorStop(0.5, "#dcac5f");
  grad.addColorStop(1, "#e3b468");
  g.fillStyle = grad;
  g.fillRect(0, 0, px, px);
  // grain: deterministic sine stripes
  for (let i = 0; i < 140; i++) {
    const y = (i / 140) * px;
    const wob = Math.sin(i * 1.7) * u * 0.3;
    g.strokeStyle = `rgba(150, 95, 40, ${0.05 + 0.05 * Math.abs(Math.sin(i * 2.3))})`;
    g.lineWidth = Math.max(1, (px / 1024) * (1 + Math.abs(Math.sin(i * 0.9)) * 2));
    g.beginPath();
    g.moveTo(0, y + wob);
    for (let x = 0; x <= px; x += px / 16) g.lineTo(x, y + wob + Math.sin(x / (u * 2.3) + i) * u * 0.12);
    g.stroke();
  }
  // grid
  const o = u; // first line one unit in
  g.strokeStyle = "rgba(30, 18, 8, 0.88)";
  g.lineWidth = Math.max(1.5, px / 900);
  for (let i = 0; i < N; i++) {
    g.beginPath();
    g.moveTo(o, o + i * u);
    g.lineTo(o + (N - 1) * u, o + i * u);
    g.moveTo(o + i * u, o);
    g.lineTo(o + i * u, o + (N - 1) * u);
    g.stroke();
  }
  g.lineWidth = Math.max(3, px / 420);
  g.strokeRect(o, o, (N - 1) * u, (N - 1) * u);
  // star points
  const lines = N === 19 ? [3, 9, 15] : [3, 7, 11];
  g.fillStyle = "rgba(30, 18, 8, 0.95)";
  for (const r of lines)
    for (const cc of lines) {
      if (N !== 19 && (r === 7) !== (cc === 7)) continue;
      g.beginPath();
      g.arc(o + cc * u, o + r * u, u * 0.11, 0, Math.PI * 2);
      g.fill();
    }
  // coordinates (A-T without I, ranks bottom→top)
  const cols = "ABCDEFGHJKLMNOPQRST";
  g.fillStyle = "rgba(60, 35, 12, 0.75)";
  g.font = `700 ${Math.round(u * 0.32)}px system-ui, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (let i = 0; i < N; i++) {
    g.fillText(cols[i], o + i * u, o * 0.42);
    g.fillText(cols[i], o + i * u, o + (N - 1) * u + o * 0.58);
    g.fillText(String(N - i), o * 0.4, o + i * u);
    g.fillText(String(N - i), o + (N - 1) * u + o * 0.6, o + i * u);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/* ── pieces ── */

function Goban({ N, quality }: { N: number; quality: "high" | "low" }) {
  const tex = useMemo(() => boardTexture(N, quality === "high" ? 2048 : 1024), [N, quality]);
  useEffect(() => () => tex.dispose(), [tex]);
  const W = N + 1;
  const shadows = quality === "high";
  const top = useMemo(() => new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 }), [tex]);
  useEffect(() => () => top.dispose(), [top]);
  return (
    <group>
      {/* body: 5 plain sides + textured top */}
      <mesh position={[0, -BOARD_T / 2, 0]} material={MAT.side} castShadow={shadows} receiveShadow={shadows}>
        <boxGeometry args={[W, BOARD_T, W]} />
      </mesh>
      <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} material={top} receiveShadow={shadows}>
        <planeGeometry args={[W, W]} />
      </mesh>
      {/* legs */}
      {[
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ].map(([sx, sz]) => (
        <mesh key={`${sx}${sz}`} position={[sx * (W / 2 - 1.2), -BOARD_T - 0.35, sz * (W / 2 - 1.2)]} material={MAT.leg} castShadow={shadows}>
          <cylinderGeometry args={[0.55, 0.38, 0.7, 16]} />
        </mesh>
      ))}
      {/* table */}
      <mesh position={[0, -BOARD_T - 0.72, 0]} rotation={[-Math.PI / 2, 0, 0]} material={MAT.table} receiveShadow={shadows}>
        <planeGeometry args={[W * 5, W * 5]} />
      </mesh>
    </group>
  );
}

/** All settled stones of one colour as one instanced mesh. */
function StoneSet({ N, board, color, skip, quality }: { N: number; board: readonly number[]; color: 1 | 2; skip: number | null; quality: "high" | "low" }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const cap = N * N;
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3(1, 1, 1);
    let n = 0;
    for (let p = 0; p < board.length; p++) {
      if (board[p] !== color || p === skip) continue;
      const [x, z] = xz(N, p);
      // tiny deterministic jitter + spin so the stones don't look stamped
      const j = Math.sin(p * 12.9898) * 0.025;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p * 1.3);
      m.compose(new THREE.Vector3(x + j, 0, z - j), q, s);
      mesh.setMatrixAt(n++, m);
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [N, board, color, skip]);
  const shadows = quality === "high";
  return <instancedMesh ref={ref} args={[quality === "high" ? STONE_GEO : STONE_GEO_LOW, color === 1 ? MAT.black : MAT.white, cap]} castShadow={shadows} receiveShadow={shadows} frustumCulled={false} />;
}

/** The newest stone: drops from above with a small bounce, then a red "last move" dot. */
function FreshStone({ N, cell, color, quality }: { N: number; cell: number; color: 1 | 2; quality: "high" | "low" }) {
  const g = useRef<THREE.Group>(null);
  const t0 = useRef<number | null>(null);
  const [x, z] = xz(N, cell);
  useFrame((st) => {
    const grp = g.current;
    if (!grp) return;
    if (t0.current === null) t0.current = st.clock.elapsedTime;
    const t = st.clock.elapsedTime - t0.current;
    const d = 0.22;
    let y = 0;
    if (t < d) y = 1.4 * (1 - (t / d) ** 2);
    else if (t < d + 0.12) y = Math.sin(((t - d) / 0.12) * Math.PI) * 0.06;
    grp.position.set(x, y, z);
    if (t < d + 0.05 && t >= d) camKick.v = Math.max(camKick.v, 0.6);
  });
  const shadows = quality === "high";
  return (
    <group ref={g} position={[x, 1.4, z]}>
      <mesh geometry={quality === "high" ? STONE_GEO : STONE_GEO_LOW} material={color === 1 ? MAT.black : MAT.white} castShadow={shadows} receiveShadow={shadows} />
      <mesh geometry={DISC_GEO} position={[0, STONE_R * STONE_H * 1.86 + 0.004, 0]} renderOrder={5}>
        <meshBasicMaterial color="#ef4444" toneMapped={false} />
      </mesh>
    </group>
  );
}

function Pulse({ children, speed = 4, min = 0.35, max = 0.9 }: { children: ReactNode; speed?: number; min?: number; max?: number }) {
  const g = useRef<THREE.Group>(null);
  useFrame((st) => {
    const grp = g.current;
    if (!grp) return;
    const k = (Math.sin(st.clock.elapsedTime * speed) + 1) / 2;
    grp.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
      if (m && "opacity" in m) m.opacity = min + (max - min) * k;
    });
  });
  return <group ref={g}>{children}</group>;
}

function Ring({ N, cell, color, y = 0.012, scale = 1 }: { N: number; cell: number; color: string; y?: number; scale?: number }) {
  const [x, z] = xz(N, cell);
  return (
    <mesh geometry={RING_GEO} position={[x, y, z]} scale={scale} renderOrder={6}>
      <meshBasicMaterial color={color} transparent opacity={0.8} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

function ForbiddenX({ N, cell }: { N: number; cell: number }) {
  const [x, z] = xz(N, cell);
  return (
    <group position={[x, 0.015, z]}>
      {[Math.PI / 4, -Math.PI / 4].map((r) => (
        <mesh key={r} geometry={X_BAR} rotation={[0, r, 0]} renderOrder={6}>
          <meshBasicMaterial color="#dc2626" transparent opacity={0.85} depthWrite={false} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

function Ghost({ N, cell, color, strong }: { N: number; cell: number; color: 1 | 2; strong: boolean }) {
  const [x, z] = xz(N, cell);
  const half_ = half(N);
  return (
    <group>
      <mesh geometry={STONE_GEO_LOW} position={[x, 0, z]} renderOrder={7}>
        <meshBasicMaterial color={color === 1 ? "#111" : "#fafafa"} transparent opacity={strong ? 0.7 : 0.4} depthWrite={false} />
      </mesh>
      {strong && (
        <>
          <mesh position={[x, 0.006, 0]} renderOrder={4}>
            <boxGeometry args={[0.06, 0.004, half_ * 2 + 0.2]} />
            <meshBasicMaterial color="#38bdf8" transparent opacity={0.55} depthWrite={false} toneMapped={false} />
          </mesh>
          <mesh position={[0, 0.006, z]} renderOrder={4}>
            <boxGeometry args={[half_ * 2 + 0.2, 0.004, 0.06]} />
            <meshBasicMaterial color="#38bdf8" transparent opacity={0.55} depthWrite={false} toneMapped={false} />
          </mesh>
        </>
      )}
    </group>
  );
}

/** Glowing bar through the winning five + rising light. */
function WinBeam({ N, line }: { N: number; line: readonly number[] }) {
  const g = useRef<THREE.Group>(null);
  const [x0, z0] = xz(N, line[0]);
  const [x1, z1] = xz(N, line[line.length - 1]);
  const len = Math.hypot(x1 - x0, z1 - z0) + 0.9;
  const ang = Math.atan2(z1 - z0, x1 - x0);
  useFrame((st) => {
    const grp = g.current;
    if (!grp) return;
    const k = (Math.sin(st.clock.elapsedTime * 3) + 1) / 2;
    grp.scale.set(1, 1 + k * 0.4, 1 + k * 0.4);
  });
  return (
    <group>
      <group ref={g} position={[(x0 + x1) / 2, STONE_R * STONE_H * 2 + 0.05, (z0 + z1) / 2]} rotation={[0, -ang, 0]}>
        <mesh renderOrder={9}>
          <boxGeometry args={[len, 0.07, 0.16]} />
          <meshBasicMaterial color="#fde047" transparent opacity={0.85} depthWrite={false} toneMapped={false} />
        </mesh>
      </group>
      {line.map((c) => (
        <Pulse key={c} speed={5}>
          <Ring N={N} cell={c} color="#facc15" y={STONE_R * STONE_H * 2 + 0.02} scale={1.15} />
        </Pulse>
      ))}
    </group>
  );
}

/** The click plane: snaps to the nearest intersection; drags (camera turns) are not clicks. */
function PickPlane({ N, onCell, onHover }: { N: number; onCell: (c: number) => void; onHover: (c: number | null) => void }) {
  const toCell = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    const h = half(N);
    const c = Math.round(e.point.x + h);
    const r = Math.round(e.point.z + h);
    if (c < 0 || r < 0 || c >= N || r >= N) return null;
    return r * N + c;
  };
  return (
    <mesh
      position={[0, 0.01, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
      onClick={(e) => {
        if (e.delta > 8) return;
        e.stopPropagation();
        const c = toCell(e);
        if (c !== null) onCell(c);
      }}
      onPointerMove={(e) => {
        if (e.pointerType !== "mouse") return;
        onHover(toCell(e));
      }}
      onPointerLeave={() => onHover(null)}
    >
      <planeGeometry args={[N, N]} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
    </mesh>
  );
}

/* ── camera ── */

/** default camera elevation (rad) — steep enough that far rows stay readable */
const EL0 = 1.2;

/** Shared between the fresh stone (writer) and the camera rig (reader). */
const camKick = { v: 0 };

function CameraRig({ N, flip }: { N: number; flip: boolean }) {
  const gl = useThree((s) => s.gl);
  const base = flip ? Math.PI : 0;
  const orbit = useRef({ az: base, el: EL0, zoom: 1, userAz: 0 });
  const lastFlip = useRef(flip);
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
        o.zoom = Math.max(0.55, Math.min(1.4, o.zoom * (pinch / Math.max(1, d))));
        pinch = d;
        return;
      }
      const w = el.clientWidth || 1;
      o.userAz -= ((cur.x - prev.x) / w) * 3;
      o.el = Math.max(0.45, Math.min(1.5, o.el + ((cur.y - prev.y) / w) * 2));
    };
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const o = orbit.current;
      o.zoom = Math.max(0.55, Math.min(1.4, o.zoom * (e.deltaY > 0 ? 1.08 : 0.93)));
    };
    const reset = () => {
      const o = orbit.current;
      o.userAz = 0;
      o.el = EL0;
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
    if (lastFlip.current !== flip) {
      lastFlip.current = flip;
      o.userAz = 0;
    }
    const want = base + o.userAz;
    o.az += (want - o.az) * Math.min(1, dt * 6);
    // fit the whole board (+ coordinate margin) in view: by height for wide frames, by width for narrow ones
    const aspect = frame.size.width / Math.max(1, frame.size.height);
    const tanHalf = Math.tan(((cam.fov / 2) * Math.PI) / 180);
    const extent = (N + 1) * 0.56;
    const byHeight = (extent * (0.55 + 0.45 * Math.sin(o.el))) / tanHalf;
    const byWidth = extent / (tanHalf * aspect);
    const dist = Math.max(byHeight, byWidth) * 1.06 * o.zoom;
    const k = camKick.v;
    camKick.v = k * Math.pow(0.01, dt);
    const dip = k > 0.01 ? -k * 0.04 : 0;
    cam.position.set(Math.sin(o.az) * Math.cos(o.el) * dist, Math.sin(o.el) * dist + dip, Math.cos(o.az) * Math.cos(o.el) * dist);
    cam.lookAt(0, -0.3, 0);
  });
  return null;
}

/* ── scene ── */

function Scene(props: Omok3DProps & { hover: number | null; setHover: (c: number | null) => void }) {
  const { size: N, board, last, winLine, forbidden, threats, hint, pending, ghost, quality, onCell, hover, setHover } = props;
  const lastColor = last !== null ? (board[last] as 1 | 2) : 0;
  const ghostCell = pending ?? (hover !== null && board[hover] === 0 && !forbidden.includes(hover) ? hover : null);
  return (
    <>
      <Goban N={N} quality={quality} />
      <StoneSet N={N} board={board} color={1} skip={lastColor === 1 ? last : null} quality={quality} />
      <StoneSet N={N} board={board} color={2} skip={lastColor === 2 ? last : null} quality={quality} />
      {last !== null && lastColor !== 0 && <FreshStone key={`${last}-${lastColor}`} N={N} cell={last} color={lastColor} quality={quality} />}
      {forbidden.map((c) => (
        <ForbiddenX key={`f${c}`} N={N} cell={c} />
      ))}
      {threats.map((c) => (
        <Pulse key={`t${c}`} speed={6}>
          <Ring N={N} cell={c} color="#f97316" />
        </Pulse>
      ))}
      {hint !== null && (
        <Pulse key={`h${hint}`} speed={5}>
          <Ring N={N} cell={hint} color="#38bdf8" scale={1.1} />
        </Pulse>
      )}
      {ghost !== 0 && ghostCell !== null && <Ghost N={N} cell={ghostCell} color={ghost} strong={pending === ghostCell} />}
      {winLine && winLine.length > 0 && <WinBeam N={N} line={winLine} />}
      <PickPlane N={N} onCell={onCell} onHover={setHover} />
    </>
  );
}

export default function Omok3D(props: Omok3DProps) {
  const high = props.quality === "high";
  const [hover, setHover] = useState<number | null>(null);
  const W = props.size + 1;
  return (
    <Canvas
      onCreated={fastShaders}
      shadows={high ? "soft" : false}
      dpr={high ? [1, 2] : [1, 1.5]}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance", toneMappingExposure: 1.02 }}
      camera={{ fov: 38, position: [0, 18, 8], near: 0.1, far: 300 }}
      style={{ touchAction: "none", background: "radial-gradient(ellipse at 50% 40%, #5b3a22 0%, #2a170b 70%, #160b05 100%)" }}
    >
      <hemisphereLight args={["#fff6e6", "#3a2412", 0.7]} />
      <directionalLight
        position={[W * 0.35, W * 1.1, W * 0.55]}
        intensity={1.55}
        color="#fff1d6"
        castShadow={high}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-W * 0.75}
        shadow-camera-right={W * 0.75}
        shadow-camera-top={W * 0.75}
        shadow-camera-bottom={-W * 0.75}
        shadow-camera-near={1}
        shadow-camera-far={W * 4}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      <directionalLight position={[-W * 0.6, W * 0.4, -W * 0.5]} intensity={0.35} color="#c7dcff" />
      <Scene {...props} hover={hover} setHover={setHover} />
      <CameraRig N={props.size} flip={props.flip} />
    </Canvas>
  );
}
