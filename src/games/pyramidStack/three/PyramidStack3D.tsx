"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { fastShaders } from "@/games/shared/three/glSetup";
import { StudioEnvironment } from "@/games/shared/three/sceneFx";
import { BALLS, CELLS, CX, CY, LV, TOP } from "../engine";

/**
 * 피라미드 쌓기 3D 보드 (rulebook §8) — display + click input only. The board
 * component owns every rule decision; this scene draws the position, the
 * highlights it is given and reports what was clicked.
 *
 * World: a level-l spot (x, y) sits at X = x − 1.5 + l/2, Z = 1.5 − y − l/2,
 * height BASE_Y + l·√½ (balls of diameter 1 nest in the gaps of the layer
 * below). Light's reserve groove is at +Z, dark's at −Z; the camera (not the
 * board) turns for the dark player.
 *
 * The newest event (place · raise · take back) is one separate ball that
 * flies along an arc; every other ball is static. Highlights share a few
 * materials whose glow pulses in one useFrame.
 *
 * Lint rules this file follows (React Compiler, see omok/three): no ref
 * reads during render; camera, positions and materials touched only in
 * effects or useFrame.
 */

export interface FlyEvent {
  /** log seq — a new value starts a new flight */
  seq: number;
  kind: "place" | "raise" | "remove";
  color: 1 | 2;
  /** board spot (place/raise: destination · remove: where it left) */
  cell: number;
  /** raise: the spot it left */
  from?: number;
}

export interface PyramidStack3DProps {
  board: readonly number[];
  /** balls left in the light (1) and dark (2) reserves */
  reserve: { 1: number; 2: number };
  fly: FlyEvent | null;
  /** empty spots I may tap (placement or raise targets) */
  spots: readonly number[];
  /** spots tinted as raise targets (blue) instead of placements (teal) */
  spotsAreRaise: boolean;
  /** my balls that may be raised (soft gold) */
  raisable: readonly number[];
  /** the ball picked to raise (lifted, blue) */
  selected: number | null;
  /** my balls I may take back (coral pulse) */
  removable: readonly number[];
  /** balls of the shape just made (gold) */
  shapeCells: readonly number[];
  /** empty spots where the rival would complete a shape (orange halo) */
  threats: readonly number[];
  /** 💡 suggested destination (sky halo) */
  hint: number | null;
  /** colour whose ghost appears on the spots (0 = none) */
  ghost: 0 | 1 | 2;
  /** view from dark's side */
  flip: boolean;
  /** top ball placed → victory light */
  topWin: boolean;
  quality: "high" | "low";
  onSpot: (cell: number) => void;
  onBall: (cell: number) => void;
  onMiss: () => void;
}

const R = 0.5;
const H = Math.SQRT1_2;
const BASE_Y = 0.38;
const TW = 8.36;
const TD = 8.96;

export function spotPos(c: number): THREE.Vector3 {
  const l = LV[c];
  return new THREE.Vector3(CX[c] - 1.5 + l * 0.5, BASE_Y + l * H, 1.5 - CY[c] - l * 0.5);
}
/** reserve groove slot k (0-14) of a colour: light at +Z, dark at −Z */
export function slotPos(color: 1 | 2, k: number): THREE.Vector3 {
  const f = color === 1 ? 1 : -1;
  const row = k < 8 ? 0 : 1;
  const x = row ? -3 + (k - 8) : -3.5 + k;
  return new THREE.Vector3(x * f, BASE_Y, f * (2.95 + row * 0.95));
}

/* ── textures (deterministic, drawn once) ── */

function rng(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
function grain(g: CanvasRenderingContext2D, w: number, h: number, col: string, seed: number, n: number, amp0: number) {
  const r = rng(seed);
  g.strokeStyle = col;
  for (let i = 0; i < n; i++) {
    const y0 = r() * h;
    const amp = amp0 * (0.3 + r());
    const fr = ((0.6 + r() * 2.2) / w) * 6.283;
    const ph = r() * 6.283;
    g.globalAlpha = 0.035 + r() * 0.11;
    g.lineWidth = 0.6 + r() * 2.6;
    g.beginPath();
    for (let x = 0; x <= w; x += 12) {
      const y = y0 + Math.sin(x * fr + ph) * amp + Math.sin(x * fr * 3.3 + ph * 2) * amp * 0.25;
      if (x) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
  }
  g.globalAlpha = 1;
}
function woodTexture(w: number, h: number, base: string, line: string, seed: number, n: number, amp: number): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  grain(g, w, h, line, seed, n, amp);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
function rr(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
/** board top: birch grain, the 4×4 play area with dimples, two reserve grooves */
function topTexture(scale: number): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = Math.round(TW * scale);
  c.height = Math.round(TD * scale);
  const g = c.getContext("2d")!;
  const px = (x: number) => (x + TW / 2) * scale;
  const pz = (z: number) => (z + TD / 2) * scale;
  g.fillStyle = "#d9b37e";
  g.fillRect(0, 0, c.width, c.height);
  grain(g, c.width, c.height, "#8a5a2b", 11, 420, scale * 0.13);
  const dimple = (x: number, z: number, r: number, a: number) => {
    const cx = px(x);
    const cy = pz(z);
    const rad = r * scale;
    const gr = g.createRadialGradient(cx, cy - rad * 0.12, rad * 0.1, cx, cy, rad);
    gr.addColorStop(0, `rgba(52,26,8,${a})`);
    gr.addColorStop(0.6, `rgba(52,26,8,${a * 0.6})`);
    gr.addColorStop(0.9, `rgba(52,26,8,${a * 0.15})`);
    gr.addColorStop(1, "rgba(52,26,8,0)");
    g.fillStyle = gr;
    g.beginPath();
    g.arc(cx, cy, rad, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "rgba(255,240,214,.35)";
    g.lineWidth = Math.max(1, scale / 80);
    g.beginPath();
    g.arc(cx, cy, rad * 0.86, 0.35, 2.8);
    g.stroke();
  };
  g.fillStyle = "rgba(96,54,20,.15)";
  rr(g, px(-2.35), pz(-2.35), 4.7 * scale, 4.7 * scale, 0.28 * scale);
  g.fill();
  g.strokeStyle = "rgba(70,38,12,.5)";
  g.lineWidth = scale / 40;
  g.stroke();
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) dimple(x - 1.5, y - 1.5, 0.45, 0.62);
  // column / row letters like the 2D board (A-D left→right, 1-4 front→back on light's side)
  g.fillStyle = "rgba(70,38,12,.55)";
  g.font = `700 ${Math.round(scale * 0.24)}px system-ui, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (let i = 0; i < 4; i++) {
    g.fillText("ABCD"[i], px(i - 1.5), pz(2.15));
    g.fillText(String(i + 1), px(-2.15), pz(1.5 - i));
  }
  for (const s of [1, -1]) {
    const z0 = s > 0 ? 2.42 : -4.38;
    g.fillStyle = "rgba(70,38,12,.2)";
    rr(g, px(-4.05), pz(z0), 8.1 * scale, 1.96 * scale, 0.5 * scale);
    g.fill();
    g.strokeStyle = "rgba(70,38,12,.42)";
    g.lineWidth = scale / 50;
    g.stroke();
    for (let k = 0; k < BALLS; k++) {
      const p = slotPos(s > 0 ? 1 : 2, k);
      dimple(p.x, p.z, 0.38, 0.45);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/* ── shared geometry & materials ── */

const BALL_HI = new THREE.SphereGeometry(R, 48, 32);
const BALL_LO = new THREE.SphereGeometry(R, 24, 16);
const GHOST_GEO = new THREE.SphereGeometry(R * 0.94, 28, 18);
const HALO_GEO = new THREE.TorusGeometry(0.47, 0.045, 10, 48).rotateX(Math.PI / 2);

function makeMaterials() {
  const lightTex = woodTexture(1024, 512, "#f2dfb8", "#b4834d", 21, 170, 14);
  const darkTex = woodTexture(1024, 512, "#6b3f25", "#26140a", 37, 170, 14);
  const ball = (map: THREE.Texture, rough: number) => new THREE.MeshPhysicalMaterial({ map, roughness: rough, clearcoat: 0.42, clearcoatRoughness: 0.26 });
  const glow = (map: THREE.Texture, rough: number, col: string) => {
    const m = ball(map, rough);
    m.emissive = new THREE.Color(col);
    m.emissiveIntensity = 0.3;
    return m;
  };
  return {
    base: { 1: ball(lightTex, 0.33), 2: ball(darkTex, 0.4) },
    raisable: { 1: glow(lightTex, 0.33, "#f2c36b"), 2: glow(darkTex, 0.4, "#f2c36b") },
    selected: { 1: glow(lightTex, 0.33, "#4a9dff"), 2: glow(darkTex, 0.4, "#4a9dff") },
    removable: { 1: glow(lightTex, 0.33, "#ff5a3a"), 2: glow(darkTex, 0.4, "#ff5a3a") },
    shape: { 1: glow(lightTex, 0.33, "#facc15"), 2: glow(darkTex, 0.4, "#facc15") },
  };
}
type Mats = ReturnType<typeof makeMaterials>;
/** one shared set per page (textures are drawn once; a remount reuses them) */
let MATS: Mats | null = null;
const getMats = (): Mats => (MATS ??= makeMaterials());

/* ── pieces ── */

function Board({ quality }: { quality: "high" | "low" }) {
  const shadows = quality === "high";
  const top = useMemo(() => new THREE.MeshStandardMaterial({ map: topTexture(quality === "high" ? 200 : 110), roughness: 0.55 }), [quality]);
  const side = useMemo(() => new THREE.MeshStandardMaterial({ map: woodTexture(1024, 256, "#c99a62", "#7c4f25", 5, 140, 10), roughness: 0.62 }), []);
  const slab = useMemo(() => new RoundedBoxGeometry(8.8, 0.56, 9.4, 6, 0.22), []);
  useEffect(
    () => () => {
      top.map?.dispose();
      top.dispose();
    },
    [top],
  );
  useEffect(
    () => () => {
      side.map?.dispose();
      side.dispose();
      slab.dispose();
    },
    [side, slab],
  );
  return (
    <group>
      <mesh geometry={slab} material={side} position={[0, -0.28, 0]} castShadow={shadows} receiveShadow={shadows} />
      <mesh material={top} position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow={shadows}>
        <planeGeometry args={[TW, TD]} />
      </mesh>
      <mesh position={[0, -0.57, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow={shadows}>
        <planeGeometry args={[60, 60]} />
        <shadowMaterial opacity={0.38} />
      </mesh>
    </group>
  );
}

function Ball({ pos, material, quality, onClick, cell }: { pos: THREE.Vector3; material: THREE.Material; quality: "high" | "low"; cell?: number; onClick?: (cell: number) => void }) {
  const shadows = quality === "high";
  return (
    <mesh
      geometry={quality === "high" ? BALL_HI : BALL_LO}
      material={material}
      position={pos}
      castShadow={shadows}
      receiveShadow={shadows}
      onClick={
        onClick && cell !== undefined
          ? (e: ThreeEvent<MouseEvent>) => {
              if (e.delta > 8) return;
              e.stopPropagation();
              onClick(cell);
            }
          : undefined
      }
    />
  );
}

/** The newest event's ball: flies along an arc from its source, then rests at its target. */
function FlyingBall({ from, to, material, quality, arc }: { from: THREE.Vector3; to: THREE.Vector3; material: THREE.Material; quality: "high" | "low"; arc: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const t0 = useRef<number | null>(null);
  useFrame((st) => {
    const m = ref.current;
    if (!m) return;
    if (t0.current === null) t0.current = st.clock.elapsedTime;
    const k = Math.min(1, (st.clock.elapsedTime - t0.current) / 0.55);
    const e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
    m.position.lerpVectors(from, to, e);
    m.position.y += Math.sin(Math.PI * e) * arc;
    m.rotation.y = e * 2.5;
  });
  const shadows = quality === "high";
  return <mesh ref={ref} geometry={quality === "high" ? BALL_HI : BALL_LO} material={material} position={from} castShadow={shadows} receiveShadow={shadows} />;
}

function Ghost({ cell, color, tint, onSpot }: { cell: number; color: 0 | 1 | 2; tint: string; onSpot: (c: number) => void }) {
  const [hover, setHover] = useState(false);
  const ref = useRef<THREE.MeshStandardMaterial>(null);
  const p = useMemo(() => spotPos(cell), [cell]);
  useFrame((st) => {
    const m = ref.current;
    if (!m) return;
    m.opacity = hover ? 0.78 : 0.4 + 0.14 * Math.sin(st.clock.elapsedTime * 3 + p.x * 1.3 + p.z);
  });
  return (
    <mesh
      geometry={GHOST_GEO}
      position={p}
      scale={hover ? 1.05 : 1}
      renderOrder={7}
      onClick={(e) => {
        if (e.delta > 8) return;
        e.stopPropagation();
        onSpot(cell);
      }}
      onPointerOver={(e) => {
        if (e.pointerType !== "mouse") return;
        e.stopPropagation();
        setHover(true);
      }}
      onPointerOut={() => setHover(false)}
    >
      <meshStandardMaterial ref={ref} color={hover && color ? (color === 1 ? "#f2dfb8" : "#6b3f25") : tint} emissive={tint} emissiveIntensity={hover ? 0.5 : 1.1} transparent opacity={0.45} depthWrite={false} roughness={0.35} />
    </mesh>
  );
}

function Halo({ cell, color, speed = 5 }: { cell: number; color: string; speed?: number }) {
  const ref = useRef<THREE.MeshBasicMaterial>(null);
  const p = useMemo(() => spotPos(cell), [cell]);
  useFrame((st) => {
    if (ref.current) ref.current.opacity = 0.45 + 0.4 * ((Math.sin(st.clock.elapsedTime * speed) + 1) / 2);
  });
  return (
    <mesh geometry={HALO_GEO} position={[p.x, p.y - (LV[cell] === 0 ? R * 0.74 : 0.05), p.z]} renderOrder={8}>
      <meshBasicMaterial ref={ref} color={color} transparent opacity={0.8} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

/** A soft pillar of light over the finished pyramid. */
function VictoryLight() {
  const ref = useRef<THREE.MeshBasicMaterial>(null);
  const p = spotPos(TOP);
  useFrame((st) => {
    if (ref.current) ref.current.opacity = 0.18 + 0.12 * Math.sin(st.clock.elapsedTime * 2.5);
  });
  return (
    <mesh position={[p.x, p.y + 3.2, p.z]}>
      <cylinderGeometry args={[0.35, 0.75, 6, 32, 1, true]} />
      <meshBasicMaterial ref={ref} color="#fde68a" transparent opacity={0.25} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
    </mesh>
  );
}

/** Pulses every glow material in one place. */
function GlowPulse() {
  useFrame((st) => {
    const t = st.clock.elapsedTime;
    const mats = getMats();
    for (const c of [1, 2] as const) {
      mats.raisable[c].emissiveIntensity = 0.12 + 0.1 * Math.sin(t * 4);
      mats.selected[c].emissiveIntensity = 0.55 + 0.12 * Math.sin(t * 5);
      mats.removable[c].emissiveIntensity = 0.38 + 0.26 * Math.sin(t * 4.2);
      mats.shape[c].emissiveIntensity = 0.35 + 0.2 * Math.sin(t * 3);
    }
  });
  return null;
}

/* ── camera ── */

const EL0 = 0.92;

function CameraRig({ flip }: { flip: boolean }) {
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
        o.zoom = Math.max(0.5, Math.min(1.4, o.zoom * (pinch / Math.max(1, d))));
        pinch = d;
        return;
      }
      const w = el.clientWidth || 1;
      o.userAz -= ((cur.x - prev.x) / w) * 3;
      o.el = Math.max(0.3, Math.min(1.45, o.el + ((cur.y - prev.y) / w) * 2));
    };
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const o = orbit.current;
      o.zoom = Math.max(0.5, Math.min(1.4, o.zoom * (e.deltaY > 0 ? 1.08 : 0.93)));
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
    o.az += (base + o.userAz - o.az) * Math.min(1, dt * 6);
    // fit the whole board (with both reserve grooves) — by height for wide frames, by width for narrow ones
    const aspect = frame.size.width / Math.max(1, frame.size.height);
    const tanHalf = Math.tan(((cam.fov / 2) * Math.PI) / 180);
    const byHeight = (5.7 * (0.7 + 0.3 * Math.cos(o.el))) / tanHalf;
    const byWidth = 4.85 / (tanHalf * aspect);
    const dist = Math.max(byHeight, byWidth) * 1.04 * o.zoom;
    cam.position.set(Math.sin(o.az) * Math.cos(o.el) * dist, Math.sin(o.el) * dist + 0.6, Math.cos(o.az) * Math.cos(o.el) * dist);
    cam.lookAt(Math.sin(o.az) * 0.35, 0.5, Math.cos(o.az) * 0.35);
  });
  return null;
}

/* ── scene ── */

function Scene(props: PyramidStack3DProps) {
  const { board, reserve, fly, spots, spotsAreRaise, raisable, selected, removable, shapeCells, threats, hint, ghost, topWin, quality, onSpot, onBall } = props;
  const mats = useMemo(() => getMats(), []);
  const raisableSet = useMemo(() => new Set(raisable), [raisable]);
  const removableSet = useMemo(() => new Set(removable), [removable]);
  const shapeSet = useMemo(() => new Set(shapeCells), [shapeCells]);

  // the flying ball's source / target and what the static layer must skip
  const flight = useMemo(() => {
    if (!fly) return null;
    if (fly.kind === "place") return { from: slotPos(fly.color, reserve[fly.color]), to: spotPos(fly.cell), arc: 2.1, skipCell: fly.cell, skipSlot: -1 };
    if (fly.kind === "raise") return { from: spotPos(fly.from ?? fly.cell), to: spotPos(fly.cell), arc: 1.4, skipCell: fly.cell, skipSlot: -1 };
    return { from: spotPos(fly.cell), to: slotPos(fly.color, reserve[fly.color] - 1), arc: 2.3, skipCell: -1, skipSlot: reserve[fly.color] - 1 };
  }, [fly, reserve]);
  // the flight is only valid while the board still shows its result
  const flightOk = !!(fly && flight && (fly.kind === "remove" ? board[fly.cell] === 0 && reserve[fly.color] > 0 : board[fly.cell] === fly.color));

  const matFor = (c: number, color: 1 | 2) =>
    removableSet.has(c) ? mats.removable[color] : c === selected ? mats.selected[color] : shapeSet.has(c) ? mats.shape[color] : raisableSet.has(c) ? mats.raisable[color] : mats.base[color];

  const statics: ReactNode[] = [];
  for (let c = 0; c < CELLS; c++) {
    const v = board[c] as 0 | 1 | 2;
    if (!v || (flightOk && flight!.skipCell === c)) continue;
    const p = spotPos(c);
    if (c === selected) p.y += 0.16;
    statics.push(<Ball key={`b${c}`} cell={c} pos={p} material={matFor(c, v)} quality={quality} onClick={onBall} />);
  }
  for (const color of [1, 2] as const)
    for (let k = 0; k < reserve[color]; k++) {
      if (flightOk && fly!.kind === "remove" && fly!.color === color && k === flight!.skipSlot) continue;
      statics.push(<Ball key={`r${color}-${k}`} pos={slotPos(color, k)} material={mats.base[color]} quality={quality} />);
    }

  const tint = spotsAreRaise ? "#4a9dff" : "#1fc9a2";
  return (
    <>
      <Board quality={quality} />
      <GlowPulse />
      {statics}
      {flightOk && <FlyingBall key={`f${fly!.seq}`} from={flight!.from} to={flight!.to} arc={flight!.arc} material={fly!.kind === "remove" ? mats.base[fly!.color] : matFor(fly!.cell, fly!.color)} quality={quality} />}
      {spots.map((c) => (
        <Ghost key={`g${c}`} cell={c} color={ghost} tint={tint} onSpot={onSpot} />
      ))}
      {threats.map((c) => (
        <Halo key={`t${c}`} cell={c} color="#f97316" speed={6} />
      ))}
      {hint !== null && <Halo key={`h${hint}`} cell={hint} color="#38bdf8" />}
      {topWin && <VictoryLight />}
    </>
  );
}

export default function PyramidStack3D(props: PyramidStack3DProps) {
  const high = props.quality === "high";
  // a camera drag ends with a click too — only a short tap on empty space cancels a pick
  const downAt = useRef<{ x: number; y: number } | null>(null);
  return (
    <Canvas
      onCreated={fastShaders}
      shadows={high ? "soft" : false}
      dpr={high ? [1, 2] : [1, 1.5]}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance", toneMappingExposure: 1.05 }}
      camera={{ fov: 36, position: [0, 10, 8], near: 0.1, far: 200 }}
      style={{ touchAction: "none", background: "radial-gradient(120% 90% at 50% 32%, #336b5b 0%, #183b31 55%, #0a1d18 100%)" }}
      onPointerDown={(e) => {
        downAt.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerMissed={(e) => {
        const d = downAt.current;
        const ev = e as MouseEvent;
        if (ev.button === 0 && d && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 8) props.onMiss();
      }}
    >
      <StudioEnvironment intensity={0.55} />
      <hemisphereLight args={["#e4f2ec", "#3a2a1a", 0.45]} />
      <directionalLight
        position={[4.5, 11, 6]}
        intensity={2.2}
        color="#fff1dc"
        castShadow={high}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={7}
        shadow-camera-bottom={-7}
        shadow-camera-near={1}
        shadow-camera-far={30}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      <Scene {...props} />
      <CameraRig flip={props.flip} />
    </Canvas>
  );
}
