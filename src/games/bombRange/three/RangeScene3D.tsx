"use client";

import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { fastShaders } from "@/games/shared/three/glSetup";
import { AdaptiveResolution, StudioEnvironment } from "@/games/shared/three/sceneFx";
import { H, STAGES, TARGETS, W, type StageDef } from "../data";
import { boothLayer, stageBackground } from "../art";
import type { SnapBuffer } from "../net";
import { BOSS_R, bossCenter, fuseAt, targetPos, type Target } from "../sim";

/**
 * 시한폭탄 사격장 3D 무대 (설계: docs/reports/2026-12-06-2d-to-3d-design.md §4).
 * 카메라는 표적 평면(640×480)에 정면으로 고정 — 평면 위 (x, y)가 화면 위 같은 자리라서 판정·네트코드·봇은 그대로다.
 * 뒤 벽은 2D 무대 그림, 앞은 2D 부스 그림을 판으로 세우고(그림체 유지), 그 사이에 폭탄 몸통·풍선·아이템·보스 몸통을 3D로 띄운다. 시간 고리·숫자 판·전선·조준점·파편·글자는
 * 위에 겹친 2D 캔버스(Range.tsx, `scene3d`)가 그린다. 내가 맞혀서 미리 숨긴 표적(`gone`)과 화면 흔들림은 2D 층과 공유한다.
 *
 * 좌표: 3D x = 평면 x, 3D y = H − 평면 y, z = 0이 표적 평면 (+z = 카메라 쪽).
 */

export interface RangeLink {
  gone: Map<number, number>;
  shake: { until: number; amp: number };
}

export interface RangeScene3DProps {
  buf: SnapBuffer;
  link: MutableRefObject<RangeLink>;
  low: boolean;
}

const CAM_Z = 900;
const FOV = (2 * Math.atan(H / 2 / CAM_Z) * 180) / Math.PI;

/** The camera always projects the 640×480 plane onto the whole canvas (same stretch as the 2D layer). */
function PlaneCamera({ link }: { link: MutableRefObject<RangeLink> }) {
  const set = useThree((s) => s.set);
  useEffect(() => {
    const c = new THREE.PerspectiveCamera(FOV, W / H, 10, 4000);
    c.position.set(W / 2, H / 2, CAM_Z);
    c.lookAt(W / 2, H / 2, 0);
    set({ camera: c });
  }, [set]);
  useFrame(({ camera }) => {
    const cam = camera as THREE.PerspectiveCamera;
    // the 2D layer shakes by (sx, sy) px — move the camera the same way
    const now = performance.now();
    const s = link.current.shake;
    let sx = 0;
    let sy = 0;
    if (s.until > now) {
      const k = (s.until - now) / 400;
      sx = (Math.random() - 0.5) * s.amp * k * 2;
      sy = (Math.random() - 0.5) * s.amp * k * 2;
    }
    cam.position.set(W / 2 - sx, H / 2 + sy, CAM_Z);
    cam.aspect = W / H;
    cam.updateProjectionMatrix();
  });
  return null;
}

/* ── materials ────────────────────────────────────────────────────── */

const sphereGeo = new THREE.SphereGeometry(1, 28, 20);
const capGeo = new THREE.CylinderGeometry(0.28, 0.32, 0.22, 16);
const bandGeo = new THREE.TorusGeometry(1.0, 0.07, 8, 36);
const rivetGeo = new THREE.SphereGeometry(0.07, 8, 6);
const glowTex = (() => {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,250,210,1)");
  r.addColorStop(0.35, "rgba(255,170,40,0.9)");
  r.addColorStop(1, "rgba(255,80,0,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();

const BODY: Record<"bomb" | "armor" | "cluster" | "mini" | "twin", string> = {
  bomb: "#3a4868",
  armor: "#8d99a8",
  cluster: "#b8532a",
  mini: "#3d4868",
  twin: "#4b3cb0",
};
const BALLOONS = ["#ff8fab", "#ffd23f", "#6fdba0", "#8fb0ff"];

function wickGeo(): THREE.TubeGeometry {
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 1.08, 0), new THREE.Vector3(0.35, 1.5, 0.1), new THREE.Vector3(0.2, 1.8, 0.15));
  return new THREE.TubeGeometry(curve, 10, 0.05, 6, false);
}
const WICK = wickGeo();
const wickMat = new THREE.MeshStandardMaterial({ color: "#c9a26b", roughness: 0.8 });
const capMat = new THREE.MeshStandardMaterial({ color: "#3a4152", metalness: 0.7, roughness: 0.35 });
const rivetMat = new THREE.MeshStandardMaterial({ color: "#e8eef5", metalness: 0.9, roughness: 0.25 });

/* ── targets ──────────────────────────────────────────────────────── */

interface Ctx3D {
  buf: SnapBuffer;
  link: MutableRefObject<RangeLink>;
  clock: SimClock;
}

/** Shared sim time for this frame (a class so the per-frame write is a method call). */
class SimClock {
  t = 0;
  tick(buf: SnapBuffer) {
    this.t = buf.simNow(performance.now());
  }
}

/** A group that follows the target's spot each frame (hidden once it's gone). */
function useTarget(ctx: Ctx3D, id: number, onFrame?: (grp: THREE.Group, tg: Target, now: number, t: number) => void) {
  const g = useRef<THREE.Group>(null);
  useFrame(() => {
    const grp = g.current;
    if (!grp) return;
    const snap = ctx.buf.latest();
    const tg = snap?.targets.find((q) => q.id === id);
    if (!snap || !tg || ctx.link.current.gone.has(id)) {
      grp.visible = false;
      return;
    }
    const p = targetPos(snap, tg, ctx.clock.t);
    grp.visible = true;
    grp.position.set(p.x, H - p.y, 0);
    onFrame?.(grp, tg, performance.now(), ctx.clock.t);
  });
  return g;
}

function Bomb({ ctx, id, kind }: { ctx: Ctx3D; id: number; kind: keyof typeof BODY }) {
  const body = useRef<THREE.MeshStandardMaterial>(null);
  const spark = useRef<THREE.Sprite>(null);
  const r = TARGETS[kind].r;
  const base = useMemo(() => new THREE.Color(BODY[kind]), [kind]);
  const flash = useMemo(() => new THREE.Color("#ffefef"), []);
  const g = useTarget(ctx, id, (grp, tg, now, t) => {
    const snap = ctx.buf.latest()!;
    const f = fuseAt(snap, tg, t);
    const crit = f <= 0;
    const on = crit && Math.floor(now / 70) % 2 === 0;
    const frac = Math.max(0, f / Math.max(1, tg.fuseMax));
    if (body.current) {
      body.current.color.copy(on ? flash : base);
      // the body warms up red as the fuse runs out
      body.current.emissive.setRGB(0.9 * (1 - frac) * (1 - frac), 0.12 * (1 - frac), 0);
      body.current.emissiveIntensity = crit ? 1.4 : 0.6;
    }
    if (spark.current) {
      const s = r * (0.55 + Math.sin(now / 40) * 0.12) * (crit ? 1.6 : 1);
      spark.current.scale.set(s, s, 1);
    }
    grp.rotation.z = Math.sin(now / 260 + id) * 0.12;
  });
  return (
    <group ref={g} visible={false}>
      <group scale={r}>
        <mesh geometry={sphereGeo} castShadow>
          <meshStandardMaterial ref={body} color={BODY[kind]} metalness={kind === "armor" ? 0.75 : 0.35} roughness={kind === "armor" ? 0.25 : 0.3} envMapIntensity={1.4} />
        </mesh>
        <mesh geometry={capGeo} position-y={1.0} material={capMat} />
        <mesh geometry={WICK} material={wickMat} />
        {kind === "armor" && (
          <group>
            <mesh geometry={bandGeo} rotation-x={Math.PI / 2} material={rivetMat} scale={[1.02, 1.02, 1.4]} />
            {Array.from({ length: 8 }, (_, i) => {
              const a = (i / 8) * Math.PI * 2;
              return <mesh key={i} geometry={rivetGeo} material={rivetMat} position={[Math.cos(a) * 1.01, 0, Math.sin(a) * 1.01]} />;
            })}
          </group>
        )}
        {kind === "cluster" &&
          [0, 1, 2].map((i) => {
            const a = (i / 3) * Math.PI * 2 + 0.5;
            return (
              <mesh key={i} geometry={sphereGeo} position={[Math.cos(a) * 0.55, Math.sin(a) * 0.55, 0.62]} scale={0.38}>
                <meshStandardMaterial color="#ff9b5c" roughness={0.4} />
              </mesh>
            );
          })}
      </group>
      <sprite ref={spark} position={[r * 0.2, r * 1.85, r * 0.2]} renderOrder={3}>
        <spriteMaterial map={glowTex} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </sprite>
    </group>
  );
}

function faceTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#2a2233";
  for (const dx of [-24, 24]) {
    g.beginPath();
    g.arc(64 + dx, 56, 8, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = "#2a2233";
  g.lineWidth = 6;
  g.lineCap = "round";
  g.beginPath();
  g.arc(64, 70, 18, 0.15 * Math.PI, 0.85 * Math.PI);
  g.stroke();
  g.fillStyle = "rgba(255,120,150,.55)";
  for (const dx of [-40, 40]) {
    g.beginPath();
    g.ellipse(64 + dx, 74, 11, 7, 0, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function Balloon({ ctx, id }: { ctx: Ctx3D; id: number }) {
  const face = useMemo(() => faceTexture(), []);
  const r = TARGETS.civ.r;
  const color = BALLOONS[id % BALLOONS.length];
  const string = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -1.05, 0), new THREE.Vector3(0.2, -1.5, 0), new THREE.Vector3(-0.2, -1.9, 0), new THREE.Vector3(0.1, -2.35, 0)]);
    return new THREE.TubeGeometry(curve, 12, 0.025, 4, false);
  }, []);
  const g = useTarget(ctx, id, (grp, _tg, now) => {
    grp.rotation.z = Math.sin(now / 420 + id) * 0.1;
  });
  return (
    <group ref={g} visible={false}>
      <group scale={r}>
        <mesh geometry={sphereGeo} scale={[0.92, 1.05, 0.92]}>
          <meshPhysicalMaterial color={color} roughness={0.15} clearcoat={1} clearcoatRoughness={0.1} sheen={0.5} />
        </mesh>
        <mesh position={[0, -1.08, 0]} rotation-x={Math.PI}>
          <coneGeometry args={[0.14, 0.16, 10]} />
          <meshStandardMaterial color={color} roughness={0.3} />
        </mesh>
        <mesh geometry={string}>
          <meshBasicMaterial color="#f1f5f9" />
        </mesh>
        <mesh position={[0, 0, 0.93]}>
          <planeGeometry args={[1.25, 1.25]} />
          <meshBasicMaterial map={face} transparent depthWrite={false} />
        </mesh>
      </group>
    </group>
  );
}

const ITEM_ICON: Record<"clock" | "med" | "blast", string> = { clock: "⏱️", med: "✚", blast: "💥" };
const ITEM_COLOR: Record<"clock" | "med" | "blast", string> = { clock: "#e9b949", med: "#f1f5f9", blast: "#f08a3c" };

function iconTexture(icon: string, color: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.font = "90px system-ui, 'Apple Color Emoji', 'Segoe UI Emoji', sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = icon === "✚" ? "#e11d48" : color;
  g.fillText(icon, 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function Item({ ctx, id, kind }: { ctx: Ctx3D; id: number; kind: "clock" | "med" | "blast" }) {
  const spin = useRef<THREE.Group>(null);
  const icon = useMemo(() => iconTexture(ITEM_ICON[kind], ITEM_COLOR[kind]), [kind]);
  const r = TARGETS[kind].r;
  const g = useTarget(ctx, id, (_grp, _tg, now) => {
    if (spin.current) {
      spin.current.rotation.y = Math.sin(now / 500) * 0.5;
      spin.current.position.y = Math.sin(now / 200) * 1.5;
    }
  });
  return (
    <group ref={g} visible={false}>
      <sprite scale={[r * 3.6, r * 3.6, 1]} renderOrder={1}>
        <spriteMaterial map={glowTex} transparent opacity={0.45} depthWrite={false} blending={THREE.AdditiveBlending} />
      </sprite>
      <group ref={spin} scale={r}>
        <mesh castShadow>
          <boxGeometry args={[1.5, 1.5, 1.0]} />
          <meshStandardMaterial color={kind === "med" ? "#f8fafc" : kind === "clock" ? "#7c5a12" : "#5b2a10"} roughness={0.5} metalness={kind === "clock" ? 0.6 : 0.1} />
        </mesh>
        <mesh position-z={0.51}>
          <planeGeometry args={[1.3, 1.3]} />
          <meshBasicMaterial map={icon} transparent depthWrite={false} />
        </mesh>
      </group>
    </group>
  );
}

/** The big stage bomb: hangs from a crane, sits under a carousel roof, or in the clock's face. */
function BossBody({ ctx, stage }: { ctx: Ctx3D; stage: StageDef["id"] }) {
  const g = useRef<THREE.Group>(null);
  const body = useRef<THREE.MeshStandardMaterial>(null);
  const roof = useRef<THREE.Group>(null);
  useFrame(() => {
    const snap = ctx.buf.latest();
    const grp = g.current;
    if (!grp) return;
    if (!snap?.boss || snap.seg !== "boss") {
      grp.visible = false;
      return;
    }
    grp.visible = true;
    const t = ctx.clock.t;
    const c = bossCenter(snap, t);
    grp.position.set(c.x, H - c.y, -20);
    const b = snap.boss;
    const frozen = t < snap.freezeUntil;
    const rewinding = t < b.rewindUntil;
    const fuse = b.fuse - (frozen || rewinding ? 0 : Math.max(0, t - Math.max(snap.t, snap.freezeUntil)));
    const frac = Math.max(0, fuse / b.fuseMax);
    const now = performance.now();
    if (body.current) {
      body.current.emissive.setRGB(rewinding ? 0.2 : 0.9 * (1 - frac), rewinding ? 0.35 : 0.1 * (1 - frac), rewinding ? 0.9 : 0);
      body.current.emissiveIntensity = fuse <= 0 && Math.floor(now / 70) % 2 === 0 ? 2 : 0.7;
    }
    if (roof.current) roof.current.rotation.y = now / 1400;
  });
  return (
    <group ref={g} visible={false}>
      <group scale={BOSS_R}>
        <mesh geometry={sphereGeo} castShadow>
          <meshStandardMaterial ref={body} color="#2a3150" metalness={0.6} roughness={0.3} />
        </mesh>
        <mesh geometry={bandGeo} rotation-x={Math.PI / 2} material={rivetMat} scale={[1.01, 1.01, 1.6]} />
        <mesh geometry={bandGeo} material={rivetMat} scale={[1.01, 1.01, 1.6]} />
        <mesh geometry={capGeo} position-y={1.0} scale={1.6} material={capMat} />
      </group>
      {stage === "dock" && (
        <mesh position={[0, BOSS_R + 260, 0]}>
          <cylinderGeometry args={[2.5, 2.5, 520, 6]} />
          <meshStandardMaterial color="#2a2238" metalness={0.6} />
        </mesh>
      )}
      {stage === "market" && (
        <group ref={roof} position={[0, BOSS_R + 18, 0]}>
          <mesh>
            <coneGeometry args={[BOSS_R + 34, 52, 12]} />
            <meshStandardMaterial color="#d9475b" roughness={0.5} />
          </mesh>
          {Array.from({ length: 12 }, (_, i) => {
            const a = (i / 12) * Math.PI * 2;
            return (
              <mesh key={i} position={[Math.cos(a) * (BOSS_R + 30), -24, Math.sin(a) * (BOSS_R + 30)]}>
                <sphereGeometry args={[3.5, 8, 6]} />
                <meshStandardMaterial color="#ffe9a8" emissive="#ffcf6b" emissiveIntensity={1.5} />
              </mesh>
            );
          })}
        </group>
      )}
      {stage === "tower" && (
        <mesh position-z={-6}>
          <torusGeometry args={[BOSS_R + 22, 3, 8, 48]} />
          <meshStandardMaterial color="#e8d6a0" metalness={0.7} roughness={0.3} />
        </mesh>
      )}
    </group>
  );
}

/** Mounts one component per live target; re-renders only when the set of ids changes. */
function Targets({ ctx }: { ctx: Ctx3D }) {
  const [list, setList] = useState<{ id: number; kind: Target["kind"] }[]>([]);
  const key = useRef("");
  useFrame(() => {
    const snap = ctx.buf.latest();
    if (!snap) return;
    const ids = snap.targets.filter((q) => q.kind !== "wire").map((q) => `${q.id}:${q.kind}`);
    const k = ids.join(",");
    if (k === key.current) return;
    key.current = k;
    setList(snap.targets.filter((q) => q.kind !== "wire").map((q) => ({ id: q.id, kind: q.kind })));
  });
  return (
    <group>
      {list.map(({ id, kind }) =>
        kind === "civ" ? (
          <Balloon key={id} ctx={ctx} id={id} />
        ) : kind === "clock" || kind === "med" || kind === "blast" ? (
          <Item key={id} ctx={ctx} id={id} kind={kind} />
        ) : kind === "wire" ? null : (
          <Bomb key={id} ctx={ctx} id={id} kind={kind} />
        ),
      )}
    </group>
  );
}

/* ── painted set: the 2D stage art as the back wall, the 2D booth as the front frame ── */

/** A plane at depth `z` sized to exactly fill the camera's view there. */
function FillPlane({ map, z, renderOrder = 0 }: { map: THREE.Texture; z: number; renderOrder?: number }) {
  const k = (CAM_Z - z) / CAM_Z;
  return (
    <mesh position={[W / 2, H / 2, z]} renderOrder={renderOrder}>
      <planeGeometry args={[W * k, H * k]} />
      <meshBasicMaterial map={map} transparent toneMapped={false} depthWrite={renderOrder === 0} />
    </mesh>
  );
}

function canvasTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function StageSet({ ctx }: { ctx: Ctx3D }) {
  const [stage, setStage] = useState<StageDef["id"]>("dock");
  useFrame(() => {
    const s = ctx.buf.latest();
    const id = (STAGES[s?.stage ?? 0] ?? STAGES[0]).id;
    if (id !== stage) setStage(id);
  });
  const back = useMemo(() => canvasTexture(stageBackground(stage, 2)), [stage]);
  const booth = useMemo(() => canvasTexture(boothLayer(2)), []);
  useEffect(() => () => back.dispose(), [back]);
  return (
    <group>
      <FillPlane map={back} z={-260} />
      <BossBody ctx={ctx} stage={stage} />
      {/* the booth sits in front of every target, like the 2D layer order */}
      <FillPlane map={booth} z={120} renderOrder={10} />
    </group>
  );
}

function Clock({ buf, clock }: { buf: SnapBuffer; clock: SimClock }) {
  useFrame(() => clock.tick(buf));
  return null;
}

export default function RangeScene3D({ buf, link, low }: RangeScene3DProps) {
  const [clock] = useState(() => new SimClock());
  const ctx = useMemo<Ctx3D>(() => ({ buf, link, clock }), [buf, link, clock]);
  return (
    <Canvas onCreated={fastShaders} dpr={low ? [1, 1.25] : [1, 1.75]} gl={{ antialias: !low, powerPreference: "high-performance" }} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
      <PlaneCamera link={link} />
      <Clock buf={buf} clock={clock} />
      <StudioEnvironment intensity={0.9} />
      <hemisphereLight args={["#ffe9c7", "#3a3350", 1.1]} />
      <ambientLight intensity={0.25} />
      <directionalLight position={[W * 0.2, H * 1.6, 700]} intensity={2.3} color="#fff3dc" />
      <pointLight position={[W / 2, H - 40, 220]} intensity={1.2} distance={0} decay={0} color="#ffd8a8" />
      <StageSet ctx={ctx} />
      <Targets ctx={ctx} />
      <AdaptiveResolution max={low ? 1.25 : 1.75} />
    </Canvas>
  );
}
