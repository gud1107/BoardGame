"use client";

import { memo, useEffect, useMemo, useRef, type MutableRefObject, type ReactNode } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { resolveLook } from "@/games/shared/three/SeatedPerson";
import { roomCharacterOf, useRoomCharacters } from "@/lib/character/roomCharacters";
import { AdaptiveResolution } from "@/games/shared/three/sceneFx";
import { fastShaders } from "@/games/shared/three/glSetup";
import { applyCameraKick } from "@/games/shared/impact";
import { DANCE_IN, DANCE_OUT, SEAT_COLORS, WAVE_MS, WAVE_WARN_MS } from "../data";
import { DOOR_H, POD_R, deckFor, type DeckGeo } from "../deck";
import type { Snap } from "../net";
import { inGame, lockFrac, type PlayerState } from "../sim";
import { SEA_Y, boatDrop, firstPerson, splashPath, type SceneShared } from "../stage";

export type { SceneShared };
import { FxLayer, type FxItem } from "./Fx";
import FpHands, { poseHands } from "./FpHands";
import Runner, { type RunnerFrame, type RunnerMode } from "./Runner";

/**
 * 딱 맞춰 타! 3D 무대 (룰북 §11): 폭풍 치는 밤바다 위 여객선 꼭대기의 둥근 갑판.
 * 나무 갑판 + 흰 난간(보트 자리마다 끊김) + 빨간 굴뚝(연기) + 🎶 댄스 원(전구), 난간 밖에 매달린
 * 주황 구명보트(문 = 미닫이 철문, 램프 = 닫힘 빨강·열림 노랑 깜빡·잠김 초록·구멍 파랑, 바닥의 잠금 게이지,
 * 🕳️ 구멍 난 보트 밑의 거품), 🐦 탈락한 사람은 갈매기가 되어 하늘을 돈다. 비·번개·출렁이는 바다.
 * 🌊 큰 파도 때는 배 전체가 기울고 갑판에 방향 화살표가 뜬다.
 * 👁️ 1인칭이면 카메라가 내 눈 높이로 가고 내 몸 대신 두 손이 보인다. 화면 밖의 열린 보트는 번호표가 좌우 끝에 붙어
 * 어느 쪽·몇 m인지 알려 준다. 탈락하거나 판이 끝나면 위에서 보는 카메라로 돌아간다.
 * 이름표·보트 번호는 DOM(보드)이 그리고 여기서는 매 프레임 화면 좌표만 계산해 옮긴다.
 */

export interface DeckSceneProps {
  shared: MutableRefObject<SceneShared>;
  names: Record<number, string>;
  seatCount: number;
  quality: "high" | "low";
  fx: FxItem[];
  onFps?: (fps: number) => void;
  mySeat: number;
}

/* ── 하늘·비·번개 ───────────────────────────────────────────────────── */

function skyTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 4;
  c.height = 256;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, "#030712");
  grad.addColorStop(0.4, "#0f1b33");
  grad.addColorStop(0.62, "#1e2f4f");
  grad.addColorStop(0.75, "#2a3b5c");
  grad.addColorStop(1, "#111827");
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function Sky() {
  const tex = useMemo(() => skyTexture(), []);
  useEffect(() => () => tex.dispose(), [tex]);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    if (mat.current) mat.current.color.setScalar(1 + lightningAt(clock.elapsedTime) * 1.6);
  });
  return (
    <group>
      <mesh>
        <sphereGeometry args={[220, 24, 16]} />
        <meshBasicMaterial ref={mat} map={tex} side={THREE.BackSide} fog={false} depthWrite={false} />
      </mesh>
      {/* 달 (구름 사이로 희미하게) */}
      <mesh position={[-70, 60, -120]}>
        <sphereGeometry args={[6, 20, 12]} />
        <meshBasicMaterial color="#cbd5e1" fog={false} transparent opacity={0.55} />
      </mesh>
    </group>
  );
}

/** 0~1 사이 고정 난수 (렌더 중 Math.random을 쓰지 않으려고) */
function hash1(k: number): number {
  const x = Math.sin(k * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** 번개 밝기 (0~1): 10초마다 한 번, 그 안 무작위 시각에 두 번 번쩍. 시간만의 함수라 하늘·조명이 따로 계산해도 같다. */
function lightningAt(t: number): number {
  const k = Math.floor(t / 10);
  let best = 0;
  for (const kk of [k - 1, k]) {
    if (kk < 0) continue;
    const u = t - (kk * 10 + 3 + hash1(kk) * 6);
    const f = u < 0 ? 0 : u < 0.08 ? 1 : u < 0.16 ? 0.2 : u < 0.24 ? 0.8 : Math.max(0, 0.8 - (u - 0.24) * 3);
    best = Math.max(best, f);
  }
  return best;
}

/** 번개 조명 (화면 효과만, 판정과 무관) */
function Lightning() {
  const light = useRef<THREE.DirectionalLight>(null);
  useFrame(({ clock }) => {
    if (light.current) light.current.intensity = 0.15 + lightningAt(clock.elapsedTime) * 2.2;
  });
  return <directionalLight ref={light} position={[-30, 40, -20]} intensity={0.15} color="#dbeafe" />;
}

function Rain({ count, radius }: { count: number; radius: number }) {
  const ref = useRef<THREE.Points>(null);
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (hash1(i * 3) * 2 - 1) * radius;
      pos[i * 3 + 1] = hash1(i * 3 + 1) * 14 - 3;
      pos[i * 3 + 2] = (hash1(i * 3 + 2) * 2 - 1) * radius;
    }
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    return g;
  }, [count, radius]);
  useEffect(() => () => geo.dispose(), [geo]);
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    const a = geo.getAttribute("position") as THREE.BufferAttribute;
    const arr = a.array as Float32Array;
    for (let i = 0; i < count; i++) {
      arr[i * 3 + 1] -= dt * 16;
      arr[i * 3] += dt * 2.5;
      if (arr[i * 3 + 1] < SEA_Y) {
        arr[i * 3 + 1] = 11;
        arr[i * 3] = (Math.random() * 2 - 1) * radius;
      }
    }
    a.needsUpdate = true;
  });
  return (
    <points ref={ref} geometry={geo} frustumCulled={false}>
      <pointsMaterial color="#cbd5e1" size={0.06} transparent opacity={0.55} depthWrite={false} />
    </points>
  );
}

/* ── 바다 ───────────────────────────────────────────────────────────── */

function Ocean({ quality }: { quality: "high" | "low" }) {
  const seg = quality === "high" ? 56 : 1;
  const geo = useMemo(() => new THREE.PlaneGeometry(420, 420, seg, seg), [seg]);
  useEffect(() => () => geo.dispose(), [geo]);
  const base = useMemo(() => Float32Array.from(geo.getAttribute("position").array as Float32Array), [geo]);
  useFrame(({ clock }) => {
    if (seg === 1) return;
    const t = clock.elapsedTime;
    const a = geo.getAttribute("position") as THREE.BufferAttribute;
    const arr = a.array as Float32Array;
    for (let i = 0; i < arr.length; i += 3) {
      const x = base[i];
      const y = base[i + 1];
      arr[i + 2] = Math.sin(x * 0.08 + t * 1.1) * 0.55 + Math.sin(y * 0.11 - t * 0.8) * 0.45 + Math.sin((x + y) * 0.21 + t * 1.7) * 0.18;
    }
    a.needsUpdate = true;
    // 법선은 다시 계산하지 않는다: flatShading이라 셰이더가 면마다 법선을 구한다 (예전엔 매 프레임 낭비)
  });
  return (
    <mesh geometry={geo} rotation-x={-Math.PI / 2} position-y={SEA_Y} receiveShadow={false}>
      <meshStandardMaterial color="#0b2a4a" roughness={0.35} metalness={0.35} flatShading={quality === "high"} />
    </mesh>
  );
}

/* ── 배 ─────────────────────────────────────────────────────────────── */

function plankTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = "#9a6b3f";
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 16; i++) {
    g.fillStyle = i % 2 ? "#a3744a" : "#93653b";
    g.fillRect(0, i * 32, 512, 30);
    g.fillStyle = "rgba(40,20,5,0.55)";
    g.fillRect(0, i * 32 + 30, 512, 2);
    // 이음매
    const off = (i * 97) % 512;
    g.fillRect(off, i * 32, 2, 30);
    g.fillRect((off + 256) % 512, i * 32, 2, 30);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  t.anisotropy = 8;
  return t;
}

function hullTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#f1f5f9";
  g.fillRect(0, 0, 1024, 128);
  g.fillStyle = "#1e3a8a";
  g.fillRect(0, 84, 1024, 44);
  g.fillStyle = "#b91c1c";
  g.fillRect(0, 78, 1024, 8);
  // 둥근 창 (불 켜진 객실)
  for (let k = 0; k < 40; k++) {
    g.beginPath();
    g.arc(13 + k * 25.6, 40, 6, 0, Math.PI * 2);
    g.fillStyle = k % 3 === 0 ? "#fde68a" : "#334155";
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(2, 1);
  return t;
}

function Ship({ geo, quality }: { geo: DeckGeo; quality: "high" | "low" }) {
  const planks = useMemo(() => plankTexture(), []);
  const hull = useMemo(() => hullTexture(), []);
  useEffect(
    () => () => {
      planks.dispose();
      hull.dispose();
    },
    [planks, hull],
  );
  const R = geo.radius;
  // 난간 선분 = 중심 반지름 R 위에 있는 벽 / 나머지는 보트 뱃전
  const rails = useMemo(() => geo.walls.filter((s) => Math.abs(Math.hypot((s.ax + s.bx) / 2, (s.az + s.bz) / 2) - R) < 0.06), [geo, R]);
  const H = -SEA_Y + 0.6;
  return (
    <group>
      {/* 갑판 */}
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[R + 0.05, 72]} />
        <meshStandardMaterial map={planks} roughness={0.85} />
      </mesh>
      {/* 배 몸통 (윗면 뚜껑 없음 — 갑판과 겹치면 깜빡이는 줄무늬가 생긴다) */}
      <mesh position-y={-H / 2 - 0.04}>
        <cylinderGeometry args={[R + 0.05, R * 0.9, H, 64, 1, true]} />
        <meshStandardMaterial map={hull} roughness={0.6} side={THREE.DoubleSide} />
      </mesh>
      {/* 난간: 위 손잡이 + 기둥 */}
      {rails.map((s, i) => {
        const mx = (s.ax + s.bx) / 2;
        const mz = (s.az + s.bz) / 2;
        const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
        const a = Math.atan2(s.bz - s.az, s.bx - s.ax);
        return (
          <group key={i}>
            <mesh position={[mx, 1.0, mz]} rotation-y={-a}>
              <boxGeometry args={[len + 0.02, 0.07, 0.07]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.4} />
            </mesh>
            <mesh position={[mx, 0.55, mz]} rotation-y={-a}>
              <boxGeometry args={[len + 0.02, 0.04, 0.04]} />
              <meshStandardMaterial color="#e2e8f0" roughness={0.4} />
            </mesh>
            {i % 2 === 0 && (
              <mesh position={[s.ax, 0.5, s.az]}>
                <cylinderGeometry args={[0.04, 0.05, 1, 6]} />
                <meshStandardMaterial color="#f8fafc" roughness={0.4} />
              </mesh>
            )}
          </group>
        );
      })}
      <Funnel radius={geo.funnelR} quality={quality} />
    </group>
  );
}

function Funnel({ radius, quality }: { radius: number; quality: "high" | "low" }) {
  const smoke = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const g = smoke.current;
    if (!g) return;
    const t = clock.elapsedTime;
    g.children.forEach((c, i) => {
      const u = (t * 0.25 + i / g.children.length) % 1;
      c.position.set(u * 3.5, 4.4 + u * 4, Math.sin(i * 2.3 + t) * 0.3);
      c.scale.setScalar(0.5 + u * 1.6);
      ((c as THREE.Mesh).material as THREE.MeshStandardMaterial).opacity = 0.5 * (1 - u);
    });
  });
  return (
    <group>
      <mesh position-y={1.6} castShadow={quality === "high"}>
        <cylinderGeometry args={[radius * 0.92, radius, 3.2, 24]} />
        <meshStandardMaterial color="#dc2626" roughness={0.5} />
      </mesh>
      <mesh position-y={3.55}>
        <cylinderGeometry args={[radius * 0.9, radius * 0.92, 0.7, 24]} />
        <meshStandardMaterial color="#111827" roughness={0.6} />
      </mesh>
      <mesh position-y={2.4}>
        <cylinderGeometry args={[radius * 0.935, radius * 0.94, 0.25, 24]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.5} />
      </mesh>
      <group ref={smoke}>
        {Array.from({ length: quality === "high" ? 8 : 4 }, (_, i) => (
          <mesh key={i}>
            <sphereGeometry args={[0.5, 10, 8]} />
            <meshStandardMaterial color="#475569" roughness={1} transparent opacity={0.4} depthWrite={false} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** 🎶 댄스 원: 산책 중엔 바닥 고리가 빛나고 전구가 반짝, 질주 중엔 어둡게 */
const BULB_ON = ["#fde047", "#f472b6", "#60a5fa"].map((c) => new THREE.Color(c));
const BULB_OFF = new THREE.Color("#334155");

const DanceRing = memo(function DanceRing({ shared }: { shared: MutableRefObject<SceneShared> }) {
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  const bulbs = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const snap = shared.current.buf.latest();
    const on = snap?.phase === "wander" || snap?.phase === "countdown";
    const t = clock.elapsedTime;
    if (mat.current) mat.current.opacity = on ? 0.28 + 0.08 * Math.sin(t * Math.PI * 2) : 0.08;
    bulbs.current?.children.forEach((c, i) => {
      const m = (c as THREE.Mesh).material as THREE.MeshBasicMaterial;
      const lit = on ? (Math.floor(t * 3) + i) % 3 !== 0 : i % 4 === 0;
      m.color.copy(lit ? BULB_ON[i % 3] : BULB_OFF);
    });
  });
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position-y={0.012}>
        <ringGeometry args={[DANCE_IN, DANCE_OUT, 64]} />
        <meshBasicMaterial ref={mat} color="#c084fc" transparent opacity={0.25} depthWrite={false} />
      </mesh>
      <group ref={bulbs}>
        {Array.from({ length: 28 }, (_, i) => {
          const a = (i / 28) * Math.PI * 2;
          return (
            <mesh key={i} position={[Math.cos(a) * DANCE_OUT, 0.06, Math.sin(a) * DANCE_OUT]}>
              <sphereGeometry args={[0.07, 8, 6]} />
              <meshBasicMaterial color="#fde047" toneMapped={false} />
            </mesh>
          );
        })}
      </group>
    </group>
  );
});

/* ── 구명보트 ───────────────────────────────────────────────────────── */

const gaugeGeo = new THREE.BoxGeometry(0.2, 0.03, 0.08);
const bubbleGeo = new THREE.SphereGeometry(0.07, 8, 6);
const GAUGE_N = 20;
// 게이지 20칸·거품 10개는 보트마다 재질 하나를 나눠 쓴다 (예전엔 조각마다 따로)
const gaugeMat = new THREE.MeshBasicMaterial({ color: "#4ade80", toneMapped: false });
const bubbleMat = new THREE.MeshStandardMaterial({ color: "#bae6fd", transparent: true, opacity: 0.75, roughness: 0.1 });
const LAMP = {
  green: new THREE.Color("#22c55e"),
  leakOn: new THREE.Color("#38bdf8"),
  leakOff: new THREE.Color("#0c4a6e"),
  openOn: new THREE.Color("#facc15"),
  openOff: new THREE.Color("#78350f"),
  sunk: new THREE.Color("#1f2937"),
  closed: new THREE.Color("#7f1d1d"),
};
const HULL = new THREE.Color("#f97316");
const HULL_SUNK = new THREE.Color("#7c2d12");

const Lifeboat = memo(function Lifeboat({ geo, b, shared }: { geo: DeckGeo; b: number; shared: MutableRefObject<SceneShared> }) {
  const boat = geo.boats[b];
  const group = useRef<THREE.Group>(null);
  const gate = useRef<THREE.Group>(null);
  const lamp = useRef<THREE.MeshBasicMaterial>(null);
  const gauge = useRef<THREE.Group>(null);
  const bubbles = useRef<THREE.Group>(null);
  const hullMat = useRef<THREE.MeshStandardMaterial>(null);
  const arrow = useRef<THREE.Mesh>(null);
  const L = Math.hypot(boat.cx, boat.cz);
  const ang = Math.atan2(boat.dz, boat.dx);
  const doorLocal = boat.doorD - L; // 보트 중심에서 본 문 위치 (−x 쪽)
  const beta = Math.atan2(DOOR_H, L - boat.doorD);
  const gateY = useRef(0);
  const gaugeLit = useRef(-1);
  useFrame(({ clock }) => {
    const sh = shared.current;
    const snap = sh.buf.latest();
    const g = group.current;
    if (!snap || !g) return;
    const t = clock.elapsedTime;
    const now = sh.buf.simNow(performance.now());
    const bs = snap.boats[b];
    const st = bs?.state ?? "closed";
    const drop = boatDrop(snap, b, now);
    g.position.y = drop.y;
    g.rotation.z = drop.tilt;
    // 문: 열림·구멍 = 아래로 내려감, 나머지 = 닫힘
    const open = st === "open" || st === "leaky";
    const target = open ? -1.05 : 0;
    gateY.current += (target - gateY.current) * Math.min(1, 0.2);
    if (gate.current) gate.current.position.y = gateY.current;
    if (lamp.current) {
      const c =
        st === "locked" || st === "saved"
          ? LAMP.green
          : st === "leaky"
            ? Math.sin(t * 14) > 0
              ? LAMP.leakOn
              : LAMP.leakOff
            : st === "open"
              ? Math.sin(t * 8) > 0
                ? LAMP.openOn
                : LAMP.openOff
              : st === "sunk"
                ? LAMP.sunk
                : LAMP.closed;
      lamp.current.color.copy(c);
    }
    if (hullMat.current) hullMat.current.color.copy(st === "sunk" ? HULL_SUNK : HULL);
    // 잠금 게이지
    const frac = st === "open" ? lockFrac(snap, b) : st === "locked" || st === "saved" ? 1 : 0;
    const lit = frac > 0 ? Math.round(frac * GAUGE_N) : 0;
    if (gauge.current && lit !== gaugeLit.current) {
      gaugeLit.current = lit;
      gauge.current.children.forEach((c, i) => {
        c.visible = i < lit;
      });
    }
    // 🕳️ 구멍 난 보트 거품 (호출~질주 동안 모두에게 보임)
    const leaky = !!snap.call && snap.call.leaky === b && (snap.phase === "call" || snap.phase === "run" || snap.phase === "judge");
    if (bubbles.current) {
      bubbles.current.visible = leaky;
      if (leaky)
        bubbles.current.children.forEach((c, i) => {
          const u = (t * (0.6 + (i % 3) * 0.2) + i * 0.37) % 1;
          c.position.set(Math.cos(i * 2.1) * POD_R * 0.6, -1.1 + u * 1.4, Math.sin(i * 2.1) * POD_R * 0.6);
          c.scale.setScalar(0.5 + u * (st === "leaky" ? 2 : 1));
        });
    }
    // 열린 보트: 문 앞 바닥 화살표가 깜빡
    if (arrow.current) {
      arrow.current.visible = st === "open" && snap.phase === "run";
      (arrow.current.material as THREE.MeshBasicMaterial).opacity = 0.45 + 0.4 * Math.abs(Math.sin(t * 5));
    }
  });
  return (
    <group ref={group} position={[boat.cx, 0, boat.cz]}>
      <group rotation-y={-ang}>
        {/* 바닥 */}
        <mesh rotation-x={-Math.PI / 2} position-y={0.02} receiveShadow>
          <circleGeometry args={[POD_R, 40]} />
          <meshStandardMaterial color="#c08a52" roughness={0.9} />
        </mesh>
        {/* 뱃전 (문 쪽만 비움): three 원통의 θ=0은 +z, θ=π/2는 +x → 문(−x)은 θ=3π/2 */}
        <mesh position-y={0.36}>
          <cylinderGeometry args={[POD_R + 0.04, POD_R + 0.04, 0.72, 40, 1, true, (3 * Math.PI) / 2 + beta, Math.PI * 2 - beta * 2]} />
          <meshStandardMaterial ref={hullMat} color="#f97316" roughness={0.55} side={THREE.DoubleSide} />
        </mesh>
        <mesh position-y={0.74} rotation={[Math.PI / 2, 0, Math.PI + beta]}>
          <torusGeometry args={[POD_R + 0.04, 0.05, 6, 40, Math.PI * 2 - beta * 2]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.4} />
        </mesh>
        {/* 배 밑바닥 (반구) */}
        <mesh position-y={0.0} scale={[1, 0.62, 1]}>
          <sphereGeometry args={[POD_R + 0.04, 28, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
          <meshStandardMaterial color="#ea580c" roughness={0.6} side={THREE.DoubleSide} />
        </mesh>
        {/* 흰 띠 */}
        <mesh position-y={-0.25} rotation-x={Math.PI / 2}>
          <torusGeometry args={[POD_R * 0.97, 0.05, 6, 40]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.4} />
        </mesh>
        {/* 매다는 기둥 (다빗) */}
        {[-1, 1].map((sgn) => (
          <group key={sgn} position={[doorLocal + 0.15, 0, sgn * (DOOR_H + 0.35)]}>
            <mesh position-y={1.1}>
              <cylinderGeometry args={[0.06, 0.07, 2.2, 8]} />
              <meshStandardMaterial color="#e2e8f0" metalness={0.5} roughness={0.4} />
            </mesh>
            <mesh position={[0.55, 2.15, 0]} rotation-z={Math.PI / 2}>
              <cylinderGeometry args={[0.05, 0.05, 1.1, 8]} />
              <meshStandardMaterial color="#e2e8f0" metalness={0.5} roughness={0.4} />
            </mesh>
            <mesh position={[1.1, 1.45, 0]}>
              <cylinderGeometry args={[0.012, 0.012, 1.4, 4]} />
              <meshStandardMaterial color="#a8a29e" />
            </mesh>
          </group>
        ))}
        {/* 램프 */}
        <mesh position={[doorLocal + 0.15, 2.3, DOOR_H + 0.35]}>
          <sphereGeometry args={[0.13, 12, 8]} />
          <meshBasicMaterial ref={lamp} color="#7f1d1d" toneMapped={false} />
        </mesh>
        {/* 문 (미닫이 철문) */}
        <group position={[doorLocal, 0, 0]}>
          <group ref={gate}>
            <mesh position-y={0.5}>
              <boxGeometry args={[0.08, 0.95, DOOR_H * 2 + 0.05]} />
              <meshStandardMaterial color="#f8fafc" roughness={0.4} metalness={0.2} />
            </mesh>
            <mesh position={[0.045, 0.62, 0]}>
              <boxGeometry args={[0.01, 0.16, DOOR_H * 2]} />
              <meshStandardMaterial color="#dc2626" roughness={0.5} />
            </mesh>
          </group>
        </group>
        {/* 문 앞 화살표 (열린 보트) */}
        <mesh ref={arrow} position={[doorLocal - 0.75, 0.03, 0]} rotation-x={-Math.PI / 2} visible={false}>
          <shapeGeometry args={[arrowShape(0.55)]} />
          <meshBasicMaterial color="#fde047" transparent opacity={0.8} depthWrite={false} toneMapped={false} />
        </mesh>
        {/* 잠금 게이지 */}
        <group ref={gauge}>
          {Array.from({ length: GAUGE_N }, (_, i) => {
            const a = (i / GAUGE_N) * Math.PI * 2 + Math.PI;
            return (
              <mesh key={i} geometry={gaugeGeo} material={gaugeMat} position={[Math.cos(a) * 1.15, 0.04, -Math.sin(a) * 1.15]} rotation-y={a + Math.PI / 2} visible={false} />
            );
          })}
        </group>
        {/* 거품 */}
        <group ref={bubbles} visible={false}>
          {Array.from({ length: 10 }, (_, i) => (
            <mesh key={i} geometry={bubbleGeo} material={bubbleMat} />
          ))}
        </group>
      </group>
    </group>
  );
});

function arrowShape(r: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(r * 0.7, 0);
  s.lineTo(-r * 0.1, r * 0.5);
  s.lineTo(-r * 0.1, r * 0.2);
  s.lineTo(-r * 0.6, r * 0.2);
  s.lineTo(-r * 0.6, -r * 0.2);
  s.lineTo(-r * 0.1, -r * 0.2);
  s.lineTo(-r * 0.1, -r * 0.5);
  s.closePath();
  return s;
}

/** 🌊 큰 파도 경고: 갑판 위 큰 화살표 (경고 ~ 파도 끝) */
function WaveArrow({ shared, radius }: { shared: MutableRefObject<SceneShared>; radius: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const shape = useMemo(() => arrowShape(radius * 0.55), [radius]);
  useFrame(({ clock }) => {
    const m = ref.current;
    const snap = shared.current.buf.latest();
    if (!m) return;
    const c = snap?.call;
    const now = shared.current.buf.simNow(performance.now());
    const on = !!snap && !!c && c.waveAt > 0 && snap.phase === "run" && now >= c.waveAt - WAVE_WARN_MS && now < c.waveAt + WAVE_MS;
    m.visible = on;
    if (on && c) {
      m.rotation.set(-Math.PI / 2, 0, -c.waveDir);
      (m.material as THREE.MeshBasicMaterial).opacity = 0.25 + 0.25 * Math.abs(Math.sin(clock.elapsedTime * 8));
    }
  });
  return (
    <mesh ref={ref} position-y={0.03} visible={false}>
      <shapeGeometry args={[shape]} />
      <meshBasicMaterial color="#38bdf8" transparent opacity={0.4} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

/* ── 캐릭터 · 갈매기 ───────────────────────────────────────────────── */

export function modeOf(snap: Snap, p: PlayerState, simNow: number, geo: DeckGeo): RunnerMode {
  if (splashPath(snap, p, simNow, geo)) return "splash";
  if (snap.phase === "gameOver") return snap.ranks?.[p.seat] === 1 ? "cheer" : "sad";
  if (snap.phase === "judge") return p.lastResult === 1 ? "cheer" : p.lastResult === 0 ? "sad" : "idle";
  if (p.move === "down") return "down";
  if (p.move === "stagger") return "stagger";
  for (let i = snap.events.length - 1; i >= 0; i--) {
    const e = snap.events[i];
    if (snap.t - e.at > 350) break;
    if ((e.k === "push" || e.k === "punch") && e.s === p.seat) return e.k;
  }
  if (p.healAt >= 0) return "heal";
  if (p.pod >= 0 && Math.hypot(p.vx, p.vz) < 0.8) return "brace";
  const sp = Math.hypot(p.vx, p.vz);
  if ((snap.phase === "wander" || snap.phase === "countdown") && Math.hypot(p.x, p.z) >= DANCE_IN && Math.hypot(p.x, p.z) <= DANCE_OUT && sp < 2) return "dance";
  return sp > 0.6 ? "run" : "idle";
}

const RunnerSlot = memo(function RunnerSlot({ seat, names, shared, lowDetail, geo }: { seat: number; names: Record<number, string>; shared: MutableRefObject<SceneShared>; lowDetail: boolean; geo: DeckGeo }) {
  const chars = useRoomCharacters((st) => st.byName);
  const name = names[seat] ?? "";
  const look = useMemo(() => resolveLook(seat, ["none"], roomCharacterOf(chars, name)), [seat, chars, name]);
  const frame = useRef<RunnerFrame>({ x: 0, y: 0, z: 0, face: 0, mode: "idle", speed: 0, visible: false, hat: -1, glow: false, hurt: false });
  const read = () => {
    const sh = shared.current;
    const snap = sh.buf.latest();
    const p = snap?.players[seat];
    const f = frame.current;
    if (!snap || !p) {
      f.visible = false;
      return f;
    }
    const now = performance.now();
    const simNow = sh.buf.simNow(now);
    const splash = splashPath(snap, p, simNow, geo);
    if (!inGame(snap, p) && !splash) {
      f.visible = false;
      return f;
    }
    const pose = seat === sh.mySeat ? sh.buf.ahead(seat, now) : sh.buf.body(seat, now);
    if (!pose) {
      f.visible = false;
      return f;
    }
    // 1인칭: 내 몸은 숨긴다 (손만 보인다)
    f.visible = (!splash || splash.u < 1.15) && !(seat === sh.mySeat && firstPerson(sh, snap));
    f.x = splash ? splash.x : pose.x;
    f.z = splash ? splash.z : pose.z;
    f.y = splash ? splash.y : p.pod >= 0 ? boatDrop(snap, p.pod, simNow).y : 0;
    f.face = splash ? Math.atan2(p.z, p.x) : pose.face;
    f.mode = modeOf(snap, p, simNow, geo);
    f.speed = Math.min(1, Math.hypot(p.vx, p.vz) / 4.7);
    f.hat = p.hat;
    f.hurt = p.hurt;
    f.glow = p.pod >= 0 && (snap.boats[p.pod]?.state === "locked" || snap.boats[p.pod]?.state === "saved");
    return f;
  };
  return <Runner look={look} seed={seat * 13 + 5} color={SEAT_COLORS[seat % SEAT_COLORS.length]} lowDetail={lowDetail} read={read} />;
});

const gullBody = new THREE.SphereGeometry(0.22, 10, 8);
const gullWing = new THREE.BoxGeometry(0.55, 0.03, 0.2);

/** 🐦 탈락한 사람 = 하늘을 도는 유령 갈매기 (반투명) */
const Gull = memo(function Gull({ seat, shared, geo }: { seat: number; shared: MutableRefObject<SceneShared>; geo: DeckGeo }) {
  const g = useRef<THREE.Group>(null);
  const wl = useRef<THREE.Mesh>(null);
  const wr = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const grp = g.current;
    const snap = shared.current.buf.latest();
    const p = snap?.players[seat];
    if (!grp || !snap || !p) return;
    const simNow = shared.current.buf.simNow(performance.now());
    const on = !inGame(snap, p) && !splashPath(snap, p, simNow, geo);
    grp.visible = on;
    if (!on) return;
    const t = clock.elapsedTime;
    const a = t * (0.35 + (seat % 3) * 0.05) + seat * 1.3;
    const r = geo.radius * (0.45 + (seat % 4) * 0.1);
    grp.position.set(Math.cos(a) * r, 5.2 + (seat % 3) * 0.5 + Math.sin(t * 1.3 + seat) * 0.2, Math.sin(a) * r);
    grp.rotation.y = -a - Math.PI;
    const flap = Math.sin(t * 9 + seat) * 0.6;
    if (wl.current) wl.current.rotation.x = flap;
    if (wr.current) wr.current.rotation.x = -flap;
  });
  return (
    <group ref={g} visible={false}>
      <mesh geometry={gullBody} scale={[0.8, 0.7, 1.4]}>
        <meshStandardMaterial color="#f8fafc" transparent opacity={0.8} />
      </mesh>
      <mesh position={[0, 0.05, 0.32]} scale={0.35} geometry={gullBody}>
        <meshStandardMaterial color={SEAT_COLORS[seat % SEAT_COLORS.length]} transparent opacity={0.9} />
      </mesh>
      <group position={[0.15, 0.05, 0]}>
        <mesh ref={wr} geometry={gullWing} position={[0.27, 0, 0]}>
          <meshStandardMaterial color="#e2e8f0" transparent opacity={0.8} />
        </mesh>
      </group>
      <group position={[-0.15, 0.05, 0]}>
        <mesh ref={wl} geometry={gullWing} position={[-0.27, 0, 0]}>
          <meshStandardMaterial color="#e2e8f0" transparent opacity={0.8} />
        </mesh>
      </group>
    </group>
  );
});

/* ── 기울기 (🌊 큰 파도) ──────────────────────────────────────────── */

/** 배의 기울기 (시각·스냅샷만의 함수 — 무대·연출·1인칭 카메라가 같이 쓴다) */
function tiltAt(snap: Snap, now: number, t: number, out: THREE.Euler) {
  const c = snap.call;
  let k = 0;
  if (c && c.waveAt > 0 && snap.phase === "run" && now >= c.waveAt && now < c.waveAt + WAVE_MS) k = Math.sin(((now - c.waveAt) / WAVE_MS) * Math.PI);
  // 평소에도 살짝 흔들림 (폭풍)
  const sway = 0.012;
  const dir = c?.waveDir ?? 0;
  out.set(Math.sin(t * 0.7) * sway + Math.sin(dir) * k * 0.09, 0, Math.cos(t * 0.55) * sway - Math.cos(dir) * k * 0.09);
}

function Tilt({ shared, children }: { shared: MutableRefObject<SceneShared>; children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const g = ref.current;
    const snap = shared.current.buf.latest();
    if (!g || !snap) return;
    tiltAt(snap, shared.current.buf.simNow(performance.now()), clock.elapsedTime, g.rotation);
  });
  return <group ref={ref}>{children}</group>;
}

/* ── 카메라 + 이름표 ─────────────────────────────────────────────── */

const v3 = new THREE.Vector3();
const eul = new THREE.Euler();
const quat = new THREE.Quaternion();

type RigState = { cx: number; cz: number; init: boolean; eye: number; roll: number; bob: number };

const TOP_FOV = 42;
/** 1인칭 눈높이 (m) · 넘어졌을 때 */
const EYE_Y = 1.42;
const EYE_DOWN = 0.45;

function setFov(camera: THREE.PerspectiveCamera, fov: number) {
  if (Math.abs(camera.fov - fov) < 0.01) return;
  camera.fov = fov;
  camera.updateProjectionMatrix();
}

const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** 👁️ 내 눈 카메라 + 내 손. 배가 기울면 같이 기운다(움직임 줄이기면 위치만) */
function eyeFrame(camera: THREE.PerspectiveCamera, size: { width: number; height: number }, dt: number, t: number, sh: SceneShared, st: RigState, snap: Snap, hands: THREE.Group | null) {
  const now = performance.now();
  const simNow = sh.buf.simNow(now);
  const me = snap.players[sh.mySeat];
  const pose = sh.buf.ahead(sh.mySeat, now);
  if (!pose) return;
  const down = me.move === "down";
  const speed = Math.min(1, Math.hypot(me.vx, me.vz) / 4.7);
  const k = 1 - Math.exp(-dt * 9);
  st.eye += ((down ? EYE_DOWN : EYE_Y) - st.eye) * k;
  st.roll += ((down && !sh.calm ? 0.55 : 0) - st.roll) * k;
  st.bob += dt * (me.hurt ? 7 : 11) * speed;
  const bob = sh.calm || down ? 0 : Math.sin(st.bob) * (me.hurt ? 0.05 : 0.025) * speed;
  const shake = sh.calm ? 0 : sh.shake;
  sh.shake = Math.max(0, sh.shake - dt * 2.5);
  const jx = (Math.sin(now * 0.09) + Math.sin(now * 0.23)) * 0.025 * shake;
  const jy = Math.cos(now * 0.11) * 0.025 * shake;
  const drop = me.pod >= 0 ? boatDrop(snap, me.pod, simNow).y : 0;
  tiltAt(snap, simNow, t, eul);
  camera.position.set(pose.x, drop + st.eye + bob, pose.z).applyEuler(eul);
  quat.setFromEuler(eul);
  // 시뮬 방향각 a(x=cos a, z=sin a)를 보는 카메라는 rotation.y = −a − π/2
  camera.rotation.set(sh.pitch + jy, -sh.yaw - Math.PI / 2 + jx, st.roll, "YXZ");
  if (!sh.calm) camera.quaternion.premultiply(quat);
  setFov(camera, size.width < size.height * 0.9 ? 84 : 70);
  applyCameraKick(camera, sh.calm ? 0 : 0.12, now);
  camera.updateMatrixWorld();
  if (hands) {
    hands.visible = !down;
    hands.position.copy(camera.position);
    hands.quaternion.copy(camera.quaternion);
    poseHands(hands, sh, now, speed, me.hurt, me.healAt >= 0);
  }
}

/** 1인칭 보트 번호표: 보이면 그 자리에, 화면 밖의 열린 보트는 좌우 끝에 화살표와 거리로 */
function eyeBoatLabels(camera: THREE.Camera, size: { width: number; height: number }, sh: SceneShared, snap: Snap, geo: DeckGeo, simNow: number) {
  const me = snap.players[sh.mySeat];
  const edge = { l: 0, r: 0 };
  for (let b = 0; b < sh.boatLabels.length; b++) {
    const el = sh.boatLabels[b];
    const boat = geo.boats[b];
    if (!el || !boat) continue;
    const called = !!snap.call?.open.includes(b) && (snap.phase === "call" || snap.phase === "run");
    if (me.pod === b) {
      el.style.display = "none";
      continue;
    }
    v3.set(boat.cx, 2.1 + boatDrop(snap, b, simNow).y, boat.cz).project(camera);
    const seen = v3.z < 1 && Math.abs(v3.x) < 0.9 && Math.abs(v3.y) < 0.95;
    if (!seen && !called) {
      el.style.display = "none";
      continue;
    }
    el.style.display = "";
    const dist = Math.round(Math.hypot(boat.dx * boat.doorD - me.x, boat.dz * boat.doorD - me.z));
    if (called) el.dataset.dist = `${dist}m`;
    else delete el.dataset.dist;
    if (seen) {
      delete el.dataset.side;
      el.style.transform = `translate(${((v3.x * 0.5 + 0.5) * size.width).toFixed(1)}px, ${((-v3.y * 0.5 + 0.5) * size.height).toFixed(1)}px) translate(-50%, -50%)`;
      continue;
    }
    const side = wrapPi(Math.atan2(boat.cz - me.z, boat.cx - me.x) - sh.yaw) > 0 ? "r" : "l";
    el.dataset.side = side;
    const y = size.height * 0.47 + edge[side]++ * 42;
    el.style.transform = side === "l" ? `translate(8px, ${y.toFixed(0)}px)` : `translate(${size.width - 8}px, ${y.toFixed(0)}px) translate(-100%, 0)`;
  }
}

function rigFrame(camera: THREE.Camera, size: { width: number; height: number }, dtRaw: number, t: number, sh: SceneShared, st: RigState, geo: DeckGeo, hands: THREE.Group | null) {
  const dt = Math.min(dtRaw, 0.05);
  const snap = sh.buf.latest();
  if (!snap) return;
  const now = performance.now();
  const simNow = sh.buf.simNow(now);
  const fp = firstPerson(sh, snap);
  if (fp) {
    st.init = false;
    eyeFrame(camera as THREE.PerspectiveCamera, size, dt, t, sh, st, snap, hands);
  } else {
    if (hands) hands.visible = false;
    topFrame(camera as THREE.PerspectiveCamera, size, dt, now, sh, st, snap, geo);
  }
  placeLabels(camera, size, sh, snap, geo, now, simNow, fp);
}

/** 위에서 내려다보는 카메라 */
function topFrame(camera: THREE.PerspectiveCamera, size: { width: number; height: number }, dt: number, now: number, sh: SceneShared, st: RigState, snap: Snap, geo: DeckGeo) {
  setFov(camera, TOP_FOV);
  const me = snap.players[sh.mySeat];
  let cx = 0;
  let cz = 0;
  if (me && inGame(snap, me) && snap.phase !== "gameOver") {
    const b = sh.buf.ahead(sh.mySeat, now);
    if (b) {
      cx = b.x * 0.18;
      cz = b.z * 0.18;
    }
  }
  const k = st.init ? 1 - Math.exp(-dt * 2.2) : 1;
  st.init = true;
  st.cx += (cx - st.cx) * k;
  st.cz += (cz - st.cz) * k;
  const ext = geo.radius + POD_R * 2 + 0.4;
  const aspect = size.width / Math.max(1, size.height);
  const vfov = (camera.fov * Math.PI) / 180;
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
  const fitFov = Math.min(vfov, hfov);
  const dist = (ext * 1.02) / Math.tan(fitFov / 2);
  const pitch = aspect < 0.8 ? 1.12 : 1.0;
  const shake = sh.shake;
  sh.shake = Math.max(0, shake - dt * 2.5);
  const jx = shake > 0 ? (Math.sin(now * 0.09) + Math.sin(now * 0.23)) * 0.12 * shake : 0;
  const jy = shake > 0 ? Math.cos(now * 0.11) * 0.1 * shake : 0;
  camera.position.set(st.cx + jx, Math.sin(pitch) * dist + jy, st.cz + Math.cos(pitch) * dist);
  camera.lookAt(st.cx + jx * 0.5, -0.4, st.cz + 0.6);
  applyCameraKick(camera, 0.3, now);
}

function placeLabels(camera: THREE.Camera, size: { width: number; height: number }, sh: SceneShared, snap: Snap, geo: DeckGeo, now: number, simNow: number, fp: boolean) {
  for (let seat = 0; seat < sh.labels.length; seat++) {
    const el = sh.labels[seat];
    if (!el) continue;
    const p = snap.players[seat];
    if (!p || (fp && seat === sh.mySeat)) {
      el.style.display = "none";
      continue;
    }
    const splash = splashPath(snap, p, simNow, geo);
    let x = 0;
    let y = 0;
    let z = 0;
    if (!inGame(snap, p) && !splash) {
      // 🐦 유령 갈매기는 이름표 없이 (점수판에 따로 보인다)
      el.style.display = "none";
      continue;
    }
    if (splash) {
      if (splash.u > 1) {
        el.style.display = "none";
        continue;
      }
      x = splash.x;
      y = splash.y;
      z = splash.z;
    } else {
      const b = seat === sh.mySeat ? sh.buf.ahead(seat, now) : sh.buf.body(seat, now);
      if (!b) {
        el.style.display = "none";
        continue;
      }
      x = b.x;
      z = b.z;
      y = p.pod >= 0 ? boatDrop(snap, p.pod, simNow).y : 0;
    }
    v3.set(x, y + 1.95, z).project(camera);
    if (v3.z > 1) {
      el.style.display = "none";
      continue;
    }
    el.style.display = "";
    el.style.transform = `translate(${((v3.x * 0.5 + 0.5) * size.width).toFixed(1)}px, ${((-v3.y * 0.5 + 0.5) * size.height).toFixed(1)}px) translate(-50%, -100%)`;
  }
  if (fp) {
    eyeBoatLabels(camera, size, sh, snap, geo, simNow);
    return;
  }
  for (let b = 0; b < sh.boatLabels.length; b++) {
    const el = sh.boatLabels[b];
    const boat = geo.boats[b];
    if (!el || !boat) continue;
    delete el.dataset.side;
    delete el.dataset.dist;
    const drop = boatDrop(snap, b, simNow);
    v3.set(boat.cx + boat.dx * 0.5, 2.55 + drop.y, boat.cz + boat.dz * 0.5).project(camera);
    if (v3.z > 1) {
      el.style.display = "none";
      continue;
    }
    el.style.display = "";
    el.style.transform = `translate(${((v3.x * 0.5 + 0.5) * size.width).toFixed(1)}px, ${((-v3.y * 0.5 + 0.5) * size.height).toFixed(1)}px) translate(-50%, -50%)`;
  }
}

function CameraRig({ shared, geo, mySeat }: { shared: MutableRefObject<SceneShared>; geo: DeckGeo; mySeat: number }) {
  const st = useRef<RigState>({ cx: 0, cz: 0, init: false, eye: EYE_Y, roll: 0, bob: 0 });
  const hands = useRef<THREE.Group>(null);
  useFrame(({ camera, size, clock }, dtRaw) => rigFrame(camera, size, dtRaw, clock.elapsedTime, shared.current, st.current, geo, hands.current));
  return <FpHands ref={hands} color={SEAT_COLORS[mySeat % SEAT_COLORS.length]} />;
}

function FpsProbe({ onFps }: { onFps?: (fps: number) => void }) {
  const acc = useRef({ frames: 0, time: 0 });
  useFrame((_, dt) => {
    const a = acc.current;
    a.frames += 1;
    a.time += Math.min(dt, 0.5);
    if (a.time >= 2) {
      onFps?.(a.frames / a.time);
      a.frames = 0;
      a.time = 0;
    }
  });
  return null;
}

function StormLights({ high, radius }: { high: boolean; radius: number }) {
  const r = radius + 4;
  return (
    <>
      <hemisphereLight args={["#8aa4d6", "#1e293b", 0.75]} />
      <ambientLight intensity={0.28} />
      {/* 갑판 조명 (따뜻한 노란 등) */}
      <directionalLight
        position={[6, 18, 10]}
        intensity={1.25}
        color="#fff1cf"
        castShadow={high}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-left={-r}
        shadow-camera-right={r}
        shadow-camera-top={r}
        shadow-camera-bottom={-r}
        shadow-camera-near={1}
        shadow-camera-far={60}
        shadow-bias={-0.0008}
      />
      <pointLight position={[0, 6, 0]} intensity={18} distance={22} color="#fde68a" />
      <Lightning />
    </>
  );
}

/**
 * 무대 본체 — 연출(fx)이 바뀔 때마다 보트·캐릭터까지 React가 다시 훑지 않도록 따로 memo.
 * (예전엔 밀치기 불꽃 하나에도 이 전체가 다시 그려졌다)
 */
const World = memo(function World({ shared, names, seatCount, quality, mySeat }: { shared: MutableRefObject<SceneShared>; names: Record<number, string>; seatCount: number; quality: "high" | "low"; mySeat: number }) {
  const high = quality === "high";
  const geo = deckFor(seatCount);
  // VRM 몸: 9명 이상이면 모두 가볍게, 7~8명이면 내 캐릭터만 외곽선·머리카락 흔들림을 켠다
  // (위에서 내려다보는 카메라라 남의 외곽선은 거의 안 보이는데 그리는 횟수는 두 배)
  const lowFor = (seat: number) => !high || seatCount > 8 || (seatCount > 6 && seat !== mySeat);
  return (
    <>
      <fog attach="fog" args={["#0f1b33", 40, 150]} />
      <Sky />
      <StormLights high={high} radius={geo.radius} />
      <Ocean quality={quality} />
      {high && <Rain count={520} radius={geo.radius + 8} />}
      <Tilt shared={shared}>
        <Ship geo={geo} quality={quality} />
        <DanceRing shared={shared} />
        <WaveArrow shared={shared} radius={geo.radius} />
        {geo.boats.map((b) => (
          <Lifeboat key={b.i} geo={geo} b={b.i} shared={shared} />
        ))}
        {Array.from({ length: seatCount }, (_, seat) => (
          <RunnerSlot key={seat} seat={seat} names={names} shared={shared} lowDetail={lowFor(seat)} geo={geo} />
        ))}
      </Tilt>
      {Array.from({ length: seatCount }, (_, seat) => (
        <Gull key={seat} seat={seat} shared={shared} geo={geo} />
      ))}
      <CameraRig shared={shared} geo={geo} mySeat={mySeat} />
    </>
  );
});

function DeckScene({ shared, names, seatCount, quality, fx, onFps, mySeat }: DeckSceneProps) {
  const high = quality === "high";
  return (
    <Canvas onCreated={fastShaders} shadows={high} dpr={high ? [1, 1.75] : [1, 1.5]} gl={{ antialias: high, powerPreference: "high-performance" }} camera={{ fov: TOP_FOV, position: [0, 22, 18], near: 0.1, far: 500 }} style={{ touchAction: "none" }}>
      <World shared={shared} names={names} seatCount={seatCount} quality={quality} mySeat={mySeat} />
      {/* 연출은 같은 기울기를 따로 계산하는 그룹에 (기울기는 시각·스냅샷만의 함수라 본체와 똑같이 움직인다) */}
      <Tilt shared={shared}>
        <FxLayer items={fx} />
      </Tilt>
      <FpsProbe onFps={onFps} />
      <AdaptiveResolution max={high ? 1.75 : 1.5} />
    </Canvas>
  );
}

export default memo(DeckScene);
