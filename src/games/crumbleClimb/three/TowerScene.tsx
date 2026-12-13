"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { resolveLook } from "@/games/shared/three/SeatedPerson";
import { roomCharacterOf, useRoomCharacters } from "@/lib/character/roomCharacters";
import { AdaptiveResolution } from "@/games/shared/three/sceneFx";
import { BASE_R, COLLAPSE_WARN_H, CRUMBLE_MS, ITEM_INFO, LANE_MAX, PILLAR_R, ROCK_R, ROCK_WARN_MS, SEAT_COLORS, SHAKE_MS, WIND_MS } from "../data";
import { buildTower, platPos, type Platform } from "../tower";
import { groundBelow, predictLanding } from "../guide";
import { followSeat, type SceneShared } from "../view";
import type { MatchState, PlayerState } from "../sim";
import { FxLayer, type FxItem } from "./Fx";
import Climber, { type ClimberFrame, type ClimberMode } from "./Climber";
import { fastShaders } from "@/games/shared/three/glSetup";
import { applyCameraKick } from "@/games/shared/impact";

/**
 * 무너지는 탑 오르기 3D 무대 (룰북 §11): 노을 하늘 구름 바다 위에 솟은 돌기둥 탑. 둘레를 나선으로 도는
 * 발판(돌·금 간·트램펄린·움직이는·왕관), 아래에서 올라오는 붕괴 먼지와 붉은 경고 띠, 낙석 경고 원,
 * 돌풍 줄기, 아이템, VRM 캐릭터, 연출, 따라 도는 카메라.
 *
 * 카메라는 따라가는 사람(나, 끝났으면 선두)의 기둥 둘레 각도로 돌아가며 늘 기둥 바깥에서 그 사람을
 * 본다 — 그래서 화면의 ←→는 "탑 둘레", ↑↓는 "기둥 쪽/바깥쪽"이다. 보드는 `camAngle`로 입력 방향을 바꾼다.
 * 이름표는 DOM(보드)이 그리고 여기서는 매 프레임 화면 좌표만 계산해 옮긴다.
 */

export interface TowerSceneProps {
  shared: MutableRefObject<SceneShared>;
  names: Record<number, string>;
  seatCount: number;
  quality: "high" | "low";
  fx: FxItem[];
  onFps?: (fps: number) => void;
}

/* ── 하늘·구름 ─────────────────────────────────────────────────────── */

function skyTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 4;
  c.height = 256;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, "#1e1b4b");
  grad.addColorStop(0.35, "#5b3a8a");
  grad.addColorStop(0.55, "#d9677a");
  grad.addColorStop(0.68, "#f5a35c");
  grad.addColorStop(0.8, "#fde3b0");
  grad.addColorStop(1, "#f2d7c4");
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function Sky() {
  const tex = useMemo(() => skyTexture(), []);
  useEffect(() => () => tex.dispose(), [tex]);
  const group = useRef<THREE.Group>(null);
  // 하늘은 카메라 높이를 따라간다 (탑을 올라도 노을이 늘 같은 자리)
  useFrame(({ camera }) => {
    if (group.current) group.current.position.y = camera.position.y * 0.85;
  });
  return (
    <group ref={group}>
      <mesh>
        <sphereGeometry args={[150, 24, 16]} />
        <meshBasicMaterial map={tex} side={THREE.BackSide} fog={false} depthWrite={false} />
      </mesh>
      <mesh position={[70, 8, -90]}>
        <sphereGeometry args={[9, 24, 16]} />
        <meshBasicMaterial color="#fff1c7" fog={false} />
      </mesh>
      <mesh position={[70, 8, -90.5]}>
        <sphereGeometry args={[15, 24, 16]} />
        <meshBasicMaterial color="#ffd59a" transparent opacity={0.18} fog={false} depthWrite={false} />
      </mesh>
    </group>
  );
}

function CloudSea({ quality }: { quality: "high" | "low" }) {
  const puffs = useMemo(() => {
    const n = quality === "high" ? 70 : 30;
    return Array.from({ length: n }, (_, i) => {
      const a = i * 2.399963;
      const r = 12 + ((i * 37) % 60);
      return { x: Math.cos(a) * r, z: Math.sin(a) * r, s: 4 + ((i * 7) % 6), y: -9 - ((i * 13) % 4) };
    });
  }, [quality]);
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position-y={-11}>
        <circleGeometry args={[140, 32]} />
        <meshBasicMaterial color="#f3d9c9" />
      </mesh>
      {puffs.map((p, i) => (
        <mesh key={i} position={[p.x, p.y, p.z]} scale={[p.s, p.s * 0.45, p.s]}>
          <sphereGeometry args={[1, 10, 8]} />
          <meshStandardMaterial color="#fff4ea" roughness={1} />
        </mesh>
      ))}
    </group>
  );
}

/* ── 기둥 ───────────────────────────────────────────────────────────── */

/** 다듬은 석재 벽: 줄눈 + 돌마다 다른 톤 + 모서리 음영 + 잔 얼룩 (기둥·바닥 울타리 공용) */
function brickTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#4a3f35";
  g.fillRect(0, 0, 512, 256);
  let seed = 11;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const rowH = 32;
  for (let row = 0; row < 8; row++) {
    const off = row % 2 ? 36 : 0;
    for (let col = -1; col < 8; col++) {
      const w = 72;
      const x = col * w + off;
      const y = row * rowH;
      const tone = 128 + Math.floor(rnd() * 42);
      const warm = Math.floor(rnd() * 14);
      g.fillStyle = `rgb(${tone + 18 + warm},${tone + 6},${tone - 12})`;
      g.fillRect(x + 2, y + 2, w - 4, rowH - 4);
      // 윗변 하이라이트 · 아랫변 그늘 → 돌이 살짝 튀어나와 보인다
      g.fillStyle = "rgba(255,240,220,0.16)";
      g.fillRect(x + 2, y + 2, w - 4, 3);
      g.fillStyle = "rgba(20,10,0,0.22)";
      g.fillRect(x + 2, y + rowH - 6, w - 4, 4);
      for (let k = 0; k < 10; k++) {
        g.fillStyle = `rgba(${rnd() < 0.5 ? "30,20,10" : "255,245,230"},${0.05 + rnd() * 0.07})`;
        g.fillRect(x + 4 + rnd() * (w - 12), y + 4 + rnd() * (rowH - 10), 2 + rnd() * 6, 2 + rnd() * 4);
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

const STONE_TRIM = "#6f6152";

/** 아치 창: 돌 테두리 + 따뜻한 불빛 + 가운데 창살 */
function windowTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 96;
  const g = c.getContext("2d")!;
  const arch = (inset: number) => {
    g.beginPath();
    g.moveTo(inset, 96 - inset);
    g.lineTo(inset, 32);
    g.arc(32, 32, 32 - inset, Math.PI, 0);
    g.lineTo(64 - inset, 96 - inset);
    g.closePath();
  };
  g.fillStyle = "#6f6152";
  arch(0);
  g.fill();
  const grad = g.createLinearGradient(0, 10, 0, 90);
  grad.addColorStop(0, "#ffe7a8");
  grad.addColorStop(1, "#f59e42");
  g.fillStyle = grad;
  arch(8);
  g.fill();
  g.fillStyle = "#3b2f27";
  g.fillRect(30, 12, 4, 80);
  g.fillRect(8, 52, 48, 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 횃불 하나: 쇠 받침 + 흔들리는 불꽃 + 은은한 빛무리 */
function Torch({ a, y, flames }: { a: number; y: number; flames: (THREE.Object3D | null)[] }) {
  const r = PILLAR_R + 0.02;
  return (
    <group position={[Math.cos(a) * r, y, Math.sin(a) * r]} rotation-y={-a}>
      <mesh position={[0.12, -0.05, 0]}>
        <boxGeometry args={[0.24, 0.06, 0.06]} />
        <meshStandardMaterial color="#2b2522" metalness={0.6} roughness={0.5} />
      </mesh>
      <mesh position={[0.24, 0.04, 0]}>
        <cylinderGeometry args={[0.09, 0.05, 0.16, 8]} />
        <meshStandardMaterial color="#2b2522" metalness={0.6} roughness={0.5} />
      </mesh>
      <mesh ref={(m) => void flames.push(m)} position={[0.24, 0.24, 0]}>
        <coneGeometry args={[0.08, 0.3, 8]} />
        <meshBasicMaterial color="#ffb347" />
      </mesh>
      <mesh position={[0.24, 0.24, 0]}>
        <sphereGeometry args={[0.28, 10, 8]} />
        <meshBasicMaterial color="#ff9a3c" transparent opacity={0.16} depthWrite={false} />
      </mesh>
    </group>
  );
}

function Pillar({ top, quality }: { top: number; quality: "high" | "low" }) {
  const tex = useMemo(() => {
    const t = brickTexture();
    t.repeat.set(6, Math.round((top + 14) / 2.4));
    return t;
  }, [top]);
  const winTex = useMemo(() => windowTexture(), []);
  useEffect(
    () => () => {
      tex.dispose();
      winTex.dispose();
    },
    [tex, winTex],
  );
  const H = top + 14;
  // 4m마다 돌 띠(층 구분) · 그 사이 불 켜진 아치 창 · 횃불
  const bands = useMemo(() => {
    const out: number[] = [];
    for (let y = 4; y < top; y += 4) out.push(y);
    return out;
  }, [top]);
  const windows = useMemo(() => {
    const out: { a: number; y: number }[] = [];
    for (let y = 2.4, k = 0; y < top; y += 4, k++) for (let j = 0; j < 3; j++) out.push({ a: k * 0.9 + (j / 3) * Math.PI * 2, y });
    return out;
  }, [top]);
  const torches = useMemo(() => {
    const out: { a: number; y: number }[] = [];
    for (let y = 1.6, k = 0; y < top; y += quality === "high" ? 2.7 : 4.2, k++) out.push({ a: k * 2.1 + 0.6, y });
    return out;
  }, [top, quality]);
  const flames = useRef<(THREE.Object3D | null)[]>([]);
  flames.current = [];
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    flames.current.forEach((f, i) => {
      if (!f) return;
      const k = 0.85 + 0.2 * Math.sin(t * 11 + i * 1.7) + 0.1 * Math.sin(t * 23 + i);
      f.scale.set(1, k, 1);
    });
  });
  return (
    <group>
      <mesh position-y={top - H / 2 + 2.5} castShadow receiveShadow>
        <cylinderGeometry args={[PILLAR_R, PILLAR_R * 1.06, H, 40, 1]} />
        <meshStandardMaterial map={tex} roughness={0.92} />
      </mesh>
      {/* 층 띠: 살짝 튀어나온 다듬은 돌 + 아래 그늘선 */}
      {bands.map((y) => (
        <group key={y} position-y={y}>
          <mesh>
            <cylinderGeometry args={[PILLAR_R + 0.13, PILLAR_R + 0.13, 0.22, 40]} />
            <meshStandardMaterial color={STONE_TRIM} roughness={0.8} />
          </mesh>
          <mesh position-y={-0.16}>
            <cylinderGeometry args={[PILLAR_R + 0.06, PILLAR_R + 0.13, 0.1, 40]} />
            <meshStandardMaterial color="#4a3f35" roughness={0.9} />
          </mesh>
        </group>
      ))}
      {/* 아치 창: 안쪽에 따뜻한 불빛 */}
      {windows.map((w, i) => (
        <mesh key={i} position={[Math.cos(w.a) * (PILLAR_R + 0.015), w.y, Math.sin(w.a) * (PILLAR_R + 0.015)]} rotation-y={Math.PI / 2 - w.a}>
          <planeGeometry args={[0.6, 0.9]} />
          <meshBasicMaterial map={winTex} transparent depthWrite={false} />
        </mesh>
      ))}
      {torches.map((t, i) => (
        <Torch key={i} a={t.a} y={t.y} flames={flames.current} />
      ))}
      {/* 꼭대기: 처마 띠 + 기와 지붕 + 금 첨탑 */}
      <mesh position-y={top + 1.4}>
        <cylinderGeometry args={[PILLAR_R + 0.35, PILLAR_R + 0.2, 0.35, 40]} />
        <meshStandardMaterial color={STONE_TRIM} roughness={0.8} />
      </mesh>
      <mesh position-y={top + 2.9} castShadow>
        <coneGeometry args={[PILLAR_R * 1.55, 2.8, 16]} />
        <meshStandardMaterial color="#7f1d1d" roughness={0.6} flatShading />
      </mesh>
      <mesh position-y={top + 4.55}>
        <sphereGeometry args={[0.22, 12, 10]} />
        <meshStandardMaterial color="#facc15" metalness={0.8} roughness={0.25} emissive="#a16207" emissiveIntensity={0.4} />
      </mesh>
    </group>
  );
}

/** 바닥 원판 가장자리의 낮은 성벽 (시뮬: 바닥이 무너지기 전까지 밖으로 못 나가는 울타리) */
function BaseWall() {
  const n = 36;
  const merlons = useMemo(() => Array.from({ length: n }, (_, i) => (i / n) * Math.PI * 2), []);
  const R = BASE_R + 0.12;
  return (
    <group>
      <mesh position-y={0.22}>
        <cylinderGeometry args={[R, R, 0.44, 64, 1, true]} />
        <meshStandardMaterial color="#8a7a68" roughness={0.9} side={THREE.DoubleSide} />
      </mesh>
      <mesh position-y={0.46} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[R - 0.16, R + 0.16, 64]} />
        <meshStandardMaterial color={STONE_TRIM} roughness={0.85} side={THREE.DoubleSide} />
      </mesh>
      {merlons.map((a, i) => (
        <mesh key={i} position={[Math.cos(a) * R, 0.66, Math.sin(a) * R]} rotation-y={-a}>
          <boxGeometry args={[0.3, 0.4, 0.9]} />
          <meshStandardMaterial color="#7d6e5e" roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
}

/* ── 발판 ───────────────────────────────────────────────────────────── */

const PLAT_H = 0.42;
const COL = {
  stone: new THREE.Color("#b9ab98"),
  crumbly: new THREE.Color("#a0754d"),
  bouncy: new THREE.Color("#3fbf6a"),
  moving: new THREE.Color("#7aa6d6"),
  crown: new THREE.Color("#f4c542"),
  base: new THREE.Color("#a99882"),
  ice: new THREE.Color("#cdefff"),
  warn: new THREE.Color("#e2553f"),
};

function crackTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.strokeStyle = "rgba(45,25,10,0.85)";
  g.lineWidth = 4;
  g.lineCap = "round";
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let b = 0; b < 6; b++) {
    let x = 64;
    let y = 64;
    let a = (b / 6) * Math.PI * 2 + rnd();
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 4; k++) {
      x += Math.cos(a) * 14;
      y += Math.sin(a) * 14;
      a += (rnd() - 0.5) * 1.1;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function chevronTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.strokeStyle = "rgba(255,255,255,0.9)";
  g.lineWidth = 10;
  g.lineCap = "round";
  g.lineJoin = "round";
  for (const dx of [-26, 26]) {
    const s = Math.sign(dx);
    g.beginPath();
    g.moveTo(64 + dx - s * 10, 40);
    g.lineTo(64 + dx + s * 10, 64);
    g.lineTo(64 + dx - s * 10, 88);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface PlatRefs {
  group: THREE.Group | null;
  /** 윗면 (밟는 곳 — 밝게) */
  mat: THREE.MeshStandardMaterial | null;
  /** 옆면 (어둡게 — 윗면과 대비돼 모서리가 또렷하다) */
  side: THREE.MeshStandardMaterial | null;
  shownAt: number;
  wasSolid: boolean;
}

const SIDE_SHADE = 0.6;
const RIM_COLOR: Record<string, string> = { stone: "#fff6e3", crumbly: "#ffd3a1", bouncy: "#ecfccb", moving: "#dbeafe", crown: "#fff7d6", base: "#fff6e3" };

/** 기둥에서 발판 밑으로 뻗은 돌 받침 (가로보 + 빗대) — 발판이 공중 어디쯤 떠 있는지 깊이를 읽게 해 준다 */
function Strut({ p }: { p: Platform }) {
  const parts = useMemo(() => {
    const ca = Math.cos(p.ang);
    const sa = Math.sin(p.ang);
    const inner = p.rad - PILLAR_R; // 발판 중심 → 기둥 표면 거리 (기둥 쪽 = −방향)
    const seg = (ax: number, ay: number, bx: number, by: number) => {
      // 발판 중심 기준 지름 방향 좌표(x: 바깥 +) → 로컬 3D
      const a = new THREE.Vector3(ca * ax, ay, sa * ax);
      const b = new THREE.Vector3(ca * bx, by, sa * bx);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const len = a.distanceTo(b);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      return { mid, len, q };
    };
    // 빗대까지 달면 위쪽 발판 밑면이 너무 어수선해서 가로보 하나만
    return seg(-inner, -PLAT_H - 0.06, -p.r * 0.2, -PLAT_H - 0.06);
  }, [p]);
  return (
    <mesh position={parts.mid} quaternion={parts.q} castShadow>
      <boxGeometry args={[0.2, parts.len, 0.16]} />
      <meshStandardMaterial color="#6b5b4b" roughness={0.9} />
    </mesh>
  );
}

function PlatformMesh({ p, bind, crackTex, chevTex, struts }: { p: Platform; bind: (i: number, r: Partial<PlatRefs>) => void; crackTex: THREE.Texture; chevTex: THREE.Texture; struts: boolean }) {
  const color = COL[p.kind === "base" ? "base" : p.kind];
  const r = p.r;
  const mats = useMemo(() => {
    const crown = p.kind === "crown";
    const top = new THREE.MeshStandardMaterial({ color, roughness: crown ? 0.35 : 0.8, metalness: crown ? 0.5 : 0 });
    const side = new THREE.MeshStandardMaterial({ color: color.clone().multiplyScalar(SIDE_SHADE), roughness: crown ? 0.4 : 0.95, metalness: crown ? 0.5 : 0 });
    return { top, side };
  }, [p.kind, color]);
  useEffect(() => {
    bind(p.i, { mat: mats.top, side: mats.side });
    return () => {
      mats.top.dispose();
      mats.side.dispose();
    };
  }, [mats, bind, p.i]);
  const rim = RIM_COLOR[p.kind] ?? "#fff6e3";
  return (
    <group ref={(g) => bind(p.i, { group: g })}>
      {p.kind === "base" ? (
        <>
          <mesh position-y={-0.5} receiveShadow castShadow material={[mats.side, mats.top, mats.side]}>
            <cylinderGeometry args={[BASE_R, BASE_R * 0.92, 1, 64]} />
          </mesh>
          <mesh rotation-x={-Math.PI / 2} position-y={0.008}>
            <ringGeometry args={[PILLAR_R + 0.05, PILLAR_R + 0.35, 48]} />
            <meshBasicMaterial color="#5e5145" transparent opacity={0.5} depthWrite={false} />
          </mesh>
          <BaseWall />
        </>
      ) : (
        <>
          <mesh position-y={-PLAT_H / 2} receiveShadow castShadow material={[mats.side, mats.top, mats.side]}>
            <cylinderGeometry args={[r, r * (p.kind === "crown" ? 0.7 : 0.82), PLAT_H, p.kind === "crumbly" ? 9 : 32]} />
          </mesh>
          {/* 밝은 테두리: 어디까지 밟을 수 있나 한눈에 */}
          <mesh rotation-x={-Math.PI / 2} position-y={0.01}>
            {/* 금 간 발판은 9각 — 고리 꼭짓점을 원기둥 꼭짓점에 맞춘다 (thetaStart −π/2) */}
            <ringGeometry args={p.kind === "crumbly" ? [r - 0.1, r, 9, 1, -Math.PI / 2] : [r - 0.1, r, 40]} />
            <meshBasicMaterial color={rim} transparent opacity={0.75} depthWrite={false} />
          </mesh>
          {struts && p.kind !== "moving" && <Strut p={p} />}
        </>
      )}
      {p.kind === "crumbly" && (
        <mesh rotation-x={-Math.PI / 2} position-y={0.012}>
          <planeGeometry args={[r * 1.8, r * 1.8]} />
          <meshBasicMaterial map={crackTex} transparent depthWrite={false} />
        </mesh>
      )}
      {p.kind === "bouncy" && (
        <>
          <mesh rotation-x={-Math.PI / 2} position-y={0.015}>
            <ringGeometry args={[r * 0.45, r * 0.62, 24]} />
            <meshBasicMaterial color="#ecfccb" />
          </mesh>
          <mesh position-y={-PLAT_H - 0.18} rotation-x={Math.PI / 2}>
            <torusGeometry args={[r * 0.45, 0.05, 6, 20]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.6} roughness={0.3} />
          </mesh>
          <mesh position-y={-PLAT_H - 0.36} rotation-x={Math.PI / 2}>
            <torusGeometry args={[r * 0.45, 0.05, 6, 20]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.6} roughness={0.3} />
          </mesh>
        </>
      )}
      {p.kind === "moving" && (
        <mesh rotation-x={-Math.PI / 2} rotation-z={p.ang + Math.PI / 2} position-y={0.012}>
          <planeGeometry args={[r * 1.4, r * 1.4]} />
          <meshBasicMaterial map={chevTex} transparent depthWrite={false} />
        </mesh>
      )}
      {p.kind === "crown" && (
        <group position-y={0.02}>
          <mesh rotation-x={-Math.PI / 2}>
            <ringGeometry args={[r * 0.7, r * 0.85, 32]} />
            <meshBasicMaterial color="#fff7d6" />
          </mesh>
          {/* 왕관 */}
          <group position-y={2.1}>
            <mesh>
              <cylinderGeometry args={[0.45, 0.4, 0.3, 10, 1, true]} />
              <meshStandardMaterial color="#facc15" metalness={0.8} roughness={0.25} side={THREE.DoubleSide} emissive="#a16207" emissiveIntensity={0.4} />
            </mesh>
            {[0, 1, 2, 3, 4].map((k) => (
              <mesh key={k} position={[Math.cos((k / 5) * Math.PI * 2) * 0.42, 0.28, Math.sin((k / 5) * Math.PI * 2) * 0.42]}>
                <coneGeometry args={[0.08, 0.28, 5]} />
                <meshStandardMaterial color="#facc15" metalness={0.8} roughness={0.25} emissive="#a16207" emissiveIntensity={0.4} />
              </mesh>
            ))}
          </group>
          {/* 깃대 */}
          <mesh position={[r * 0.85, 1.1, 0]}>
            <cylinderGeometry args={[0.03, 0.03, 2.2, 6]} />
            <meshStandardMaterial color="#e5e7eb" />
          </mesh>
          <mesh position={[r * 0.85 + 0.3, 1.95, 0]}>
            <planeGeometry args={[0.6, 0.36]} />
            <meshStandardMaterial color="#dc2626" side={THREE.DoubleSide} />
          </mesh>
        </group>
      )}
    </group>
  );
}

function Platforms({ shared, seed, quality }: { shared: MutableRefObject<SceneShared>; seed: number; quality: "high" | "low" }) {
  const tower = useMemo(() => buildTower(seed), [seed]);
  const refs = useRef<PlatRefs[]>([]);
  const crackTex = useMemo(() => crackTexture(), []);
  const chevTex = useMemo(() => chevronTexture(), []);
  useEffect(
    () => () => {
      crackTex.dispose();
      chevTex.dispose();
    },
    [crackTex, chevTex],
  );
  const bind = useCallback((i: number, r: Partial<PlatRefs>) => {
    const cur = refs.current[i] ?? { group: null, mat: null, side: null, shownAt: 0, wasSolid: true };
    refs.current[i] = { ...cur, ...r };
  }, []);
  const tmp = useMemo(() => new THREE.Color(), []);
  useFrame(({ camera }) => {
    const snap = shared.current.buf.latest();
    if (!snap || snap.towerSeed !== seed) return;
    const now = shared.current.buf.simNow(performance.now());
    const wall = performance.now();
    const camY = camera.position.y;
    for (const p of tower.platforms) {
      const r = refs.current[p.i];
      if (!r?.group) continue;
      const g = r.group;
      // 화면 밖(카메라 높이에서 한참 위·아래) 발판은 그리지 않는다
      if (p.kind !== "crown" && p.kind !== "base" && Math.abs(p.y - camY) > 24) {
        g.visible = false;
        continue;
      }
      const br = snap.broke[p.i] ?? 0;
      const gone = (snap.gone[p.i] ?? 0) !== 0;
      const solidNow = br === 0 && !gone;
      if (solidNow && !r.wasSolid) r.shownAt = wall;
      r.wasSolid = solidNow;
      const c = platPos(p, now);
      let y = p.y;
      let rx = 0;
      let rz = 0;
      let sc = 1;
      if (!solidNow) {
        const u = (now - br) / 1000;
        if (u > 1.6 || u < 0) {
          g.visible = false;
          continue;
        }
        y -= 0.5 * 14 * u * u;
        rx = u * 1.6 * (p.i % 2 ? 1 : -1);
        rz = u * 0.9;
      } else {
        const ca = snap.crumbleAt[p.i] ?? 0;
        const warnBand = p.kind !== "crown" && p.y < snap.collapseY + COLLAPSE_WARN_H;
        if (ca > 0) {
          const left = Math.max(0, (ca - now) / Math.max(CRUMBLE_MS, SHAKE_MS));
          const amp = 0.03 + (1 - left) * 0.08;
          rx = Math.sin(now * 0.06 + p.i) * amp;
          rz = Math.cos(now * 0.055 + p.i * 1.3) * amp;
        } else if (warnBand) {
          rx = Math.sin(now * 0.05 + p.i) * 0.035;
          rz = Math.cos(now * 0.047 + p.i) * 0.035;
        }
        const pop = (wall - r.shownAt) / 280;
        if (pop >= 0 && pop < 1) sc = 0.4 + 0.6 * (1 - (1 - pop) * (1 - pop));
      }
      g.visible = true;
      g.position.set(c.x, y, c.z);
      g.rotation.set(rx, 0, rz);
      g.scale.setScalar(sc);
      const m = r.mat;
      if (m) {
        const base = COL[p.kind === "base" ? "base" : p.kind];
        tmp.copy(base);
        if ((snap.icyUntil[p.i] ?? 0) > now) tmp.lerp(COL.ice, 0.75);
        if (solidNow && p.kind !== "crown" && p.y < snap.collapseY + COLLAPSE_WARN_H) tmp.lerp(COL.warn, 0.45 + 0.25 * Math.sin(now * 0.012));
        if ((snap.crumbleAt[p.i] ?? 0) > 0) tmp.lerp(COL.warn, 0.3);
        m.color.copy(tmp);
        m.emissive.set((snap.icyUntil[p.i] ?? 0) > now ? "#7dd3fc" : "#000000");
        m.emissiveIntensity = 0.25;
        if (r.side) r.side.color.copy(tmp).multiplyScalar(SIDE_SHADE);
      }
    }
  });
  return (
    <group>
      {tower.platforms.map((p) => (
        <PlatformMesh key={`${seed}-${p.i}`} p={p} bind={bind} crackTex={crackTex} chevTex={chevTex} struts={quality === "high"} />
      ))}
    </group>
  );
}

/* ── 붕괴선 ────────────────────────────────────────────────────────── */

function Collapse({ shared, quality }: { shared: MutableRefObject<SceneShared>; quality: "high" | "low" }) {
  const group = useRef<THREE.Group>(null);
  const band = useRef<THREE.Mesh>(null);
  const dust = useRef<THREE.Points>(null);
  const geo = useMemo(() => {
    const n = quality === "high" ? 500 : 200;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = i * 2.399963;
      const r = PILLAR_R + ((i * 0.618034) % 1) * (BASE_R + 1);
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = ((i * 0.754877) % 1) * 2.6 - 0.6;
      pos[i * 3 + 2] = Math.sin(a) * r;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    return g;
  }, [quality]);
  useEffect(() => () => geo.dispose(), [geo]);
  useFrame(({ clock }) => {
    const snap = shared.current.buf.latest();
    const g = group.current;
    if (!snap || !g) return;
    const y = snap.collapseY;
    g.position.y = y;
    const t = clock.elapsedTime;
    if (band.current) {
      band.current.position.y = COLLAPSE_WARN_H;
      ((band.current.material as THREE.MeshBasicMaterial).opacity = 0.22 + 0.12 * Math.sin(t * 5));
    }
    if (dust.current) dust.current.rotation.y = t * 0.15;
  });
  return (
    <group ref={group}>
      {/* 무너지는 먼지 구름 (아래는 짙게) */}
      <mesh position-y={-0.2}>
        <cylinderGeometry args={[BASE_R + 3.5, BASE_R + 3.5, 0.4, 48, 1]} />
        <meshBasicMaterial color="#4a3b30" transparent opacity={0.78} depthWrite={false} />
      </mesh>
      <mesh position-y={-3}>
        <cylinderGeometry args={[BASE_R + 3.5, BASE_R + 3.5, 5.6, 48, 1, true]} />
        <meshBasicMaterial color="#3a2e26" transparent opacity={0.55} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <points ref={dust} geometry={geo}>
        <pointsMaterial color="#8b7560" size={0.28} sizeAttenuation transparent opacity={0.8} depthWrite={false} />
      </points>
      {/* 경고 띠: 이 높이보다 낮은 발판은 곧 삼켜진다 */}
      <mesh ref={band} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[PILLAR_R + 0.1, LANE_MAX + 2, 64]} />
        <meshBasicMaterial color="#ef4444" transparent opacity={0.25} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
    </group>
  );
}

/* ── 낙석·돌풍 ──────────────────────────────────────────────────────── */

function Rocks({ shared }: { shared: MutableRefObject<SceneShared> }) {
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    const g = group.current;
    const snap = shared.current.buf.latest();
    if (!g || !snap) return;
    const now = shared.current.buf.simNow(performance.now());
    g.children.forEach((c, i) => {
      const r = snap.rocks[i];
      if (!r) {
        c.visible = false;
        return;
      }
      c.visible = true;
      const u = Math.max(0, Math.min(1, 1 - (r.at - now) / ROCK_WARN_MS));
      c.position.set(r.x, r.y, r.z);
      // [0] 바깥 고리 · [1] 차오르는 위험 원(떨어질 때가 되면 꽉 참) · [2] 십자선 · [3] 돌 · [4] 돌 그림자
      const ring = c.children[0] as THREE.Mesh;
      const fill = c.children[1] as THREE.Mesh;
      const cross = c.children[2] as THREE.Mesh;
      const rock = c.children[3] as THREE.Mesh;
      const shadow = c.children[4] as THREE.Mesh;
      const blink = Math.abs(Math.sin(now * (0.012 + u * 0.02)));
      ((ring.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.4 * blink);
      fill.scale.setScalar(Math.max(0.02, u));
      ((fill.material as THREE.MeshBasicMaterial).opacity = 0.22 + 0.2 * u);
      cross.rotation.z = now * 0.002;
      rock.position.y = 9 * (1 - u * u) + 0.4;
      rock.rotation.set(now * 0.004, now * 0.003, 0);
      shadow.scale.setScalar(0.4 + u * 0.6);
      ((shadow.material as THREE.MeshBasicMaterial).opacity = 0.15 + 0.35 * u);
    });
  });
  return (
    <group ref={group}>
      {Array.from({ length: 9 }, (_, i) => (
        <group key={i} visible={false}>
          <mesh rotation-x={-Math.PI / 2} position-y={0.04}>
            <ringGeometry args={[ROCK_R * 0.86, ROCK_R, 40]} />
            <meshBasicMaterial color="#ef4444" transparent depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
          <mesh rotation-x={-Math.PI / 2} position-y={0.035}>
            <circleGeometry args={[ROCK_R * 0.86, 40]} />
            <meshBasicMaterial color="#ef4444" transparent depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
          <mesh rotation-x={-Math.PI / 2} position-y={0.045}>
            <ringGeometry args={[ROCK_R * 0.18, ROCK_R * 0.3, 4, 1, Math.PI / 4]} />
            <meshBasicMaterial color="#fff1f2" transparent opacity={0.9} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
          <mesh castShadow>
            <icosahedronGeometry args={[0.5, 1]} />
            <meshStandardMaterial color="#6b625a" roughness={1} flatShading />
          </mesh>
          <mesh rotation-x={-Math.PI / 2} position-y={0.03}>
            <circleGeometry args={[0.55, 24]} />
            <meshBasicMaterial color="#1c1917" transparent depthWrite={false} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function WindStreaks({ shared }: { shared: MutableRefObject<SceneShared> }) {
  const group = useRef<THREE.Group>(null);
  const streaks = useMemo(() => Array.from({ length: 34 }, (_, i) => ({ a: i * 2.399963, r: PILLAR_R + 1.2 + ((i * 0.618) % 1) * 6, h: ((i * 0.754877) % 1) * 5 })), []);
  useFrame(({ clock }) => {
    const g = group.current;
    const snap = shared.current.buf.latest();
    if (!g || !snap) return;
    const w = snap.wind;
    const now = shared.current.buf.simNow(performance.now());
    if (!w || now > w.until) {
      g.visible = false;
      return;
    }
    g.visible = true;
    const active = now >= w.at;
    const t = clock.elapsedTime;
    g.children.forEach((c, i) => {
      const s = streaks[i];
      const a = s.a + t * (active ? 2.2 : 0.8);
      const r = s.r + (active ? ((t * 2 + i) % 3) : 0);
      c.position.set(Math.cos(a) * r, w.minY + s.h, Math.sin(a) * r);
      c.rotation.y = -a;
      ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = active ? 0.55 * (1 - (now - w.at) / WIND_MS) + 0.15 : 0.18;
    });
  });
  return (
    <group ref={group} visible={false}>
      {streaks.map((_, i) => (
        <mesh key={i}>
          <boxGeometry args={[0.03, 0.03, 1.6]} />
          <meshBasicMaterial color="#f8fafc" transparent depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

/* ── 아이템 ─────────────────────────────────────────────────────────── */

const emojiCache = new Map<string, THREE.Texture>();
function emojiTexture(emoji: string): THREE.Texture {
  const hit = emojiCache.get(emoji);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.font = "96px 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(emoji, 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  emojiCache.set(emoji, t);
  return t;
}

function Items({ shared, seed }: { shared: MutableRefObject<SceneShared>; seed: number }) {
  const tower = useMemo(() => buildTower(seed), [seed]);
  const group = useRef<THREE.Group>(null);
  const textures = useMemo(() => Object.fromEntries(Object.entries(ITEM_INFO).map(([k, v]) => [k, emojiTexture(v.emoji)])), []);
  useFrame(({ clock }) => {
    const g = group.current;
    const snap = shared.current.buf.latest();
    if (!g || !snap || snap.towerSeed !== seed) return;
    const now = shared.current.buf.simNow(performance.now());
    const t = clock.elapsedTime;
    g.children.forEach((c, i) => {
      const it = snap.items[i];
      const pl = it ? tower.platforms[it.plat] : null;
      if (!it || !pl) {
        c.visible = false;
        return;
      }
      c.visible = true;
      const pos = platPos(pl, now);
      c.position.set(pos.x, pl.y, pos.z);
      const sprite = c.children[0] as THREE.Sprite;
      const ring = c.children[1] as THREE.Mesh;
      sprite.position.y = 0.75 + Math.sin(t * 3 + i) * 0.1;
      const mat = sprite.material as THREE.SpriteMaterial;
      const tex = textures[it.kind];
      if (mat.map !== tex) {
        mat.map = tex;
        mat.needsUpdate = true;
      }
      mat.opacity = it.until - snap.t < 3000 ? 0.45 + 0.55 * Math.abs(Math.sin(t * 8)) : 1;
      ring.rotation.z = t * 1.5;
      (ring.material as THREE.MeshBasicMaterial).color.set(ITEM_INFO[it.kind].color);
    });
  });
  return (
    <group ref={group}>
      {[0, 1, 2, 3].map((i) => (
        <group key={i} visible={false}>
          <sprite scale={[0.8, 0.8, 0.8]}>
            <spriteMaterial transparent depthWrite={false} />
          </sprite>
          <mesh rotation-x={-Math.PI / 2} position-y={0.03}>
            <ringGeometry args={[0.4, 0.52, 6]} />
            <meshBasicMaterial transparent opacity={0.85} side={THREE.DoubleSide} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/* ── 착지 안내 ─────────────────────────────────────────────────────── */

const ARC_MAX = 48;
const LAND_OK = new THREE.Color("#4ade80");
const LAND_CRUMBLY = new THREE.Color("#fb923c");
const LAND_BOUNCY = new THREE.Color("#a3e635");
const LAND_SAME = new THREE.Color("#f8fafc");
const arcDummy = new THREE.Object3D();

/**
 * "밟으려는 곳이 어디인지" 보여 준다 (룰북 §9):
 * ① 낙하 그림자 — 공중에 뜬 사람 바로 아래 발판 윗면에 그림자 + 내 몸에서 내려오는 점선 기둥.
 * ② 착지 예측 — 내가 달리는 중이면 "지금 뛰면" 그리는 포물선과 내려앉을 자리, 공중이면 "이대로 가면" 내려앉을 자리.
 *    내려앉을 발판은 테두리가 초록(금 간 발판 = 주황, 트램펄린 = 연두)으로 빛나고, 아무 데도 못 내리면 빨간 ✕.
 * 계산은 `guide.ts`(시뮬과 같은 착지 판정), 그리기만 여기서.
 */
function LandingGuide({ shared }: { shared: MutableRefObject<SceneShared> }) {
  const shadows = useRef<(THREE.Mesh | null)[]>([]);
  const beam = useRef<THREE.Mesh>(null);
  const arc = useRef<THREE.InstancedMesh>(null);
  const target = useRef<THREE.Group>(null);
  const miss = useRef<THREE.Group>(null);
  const rim = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const sh = shared.current;
    const snap = sh.buf.latest();
    const hideAll = () => {
      shadows.current.forEach((m) => m && (m.visible = false));
      if (beam.current) beam.current.visible = false;
      if (arc.current) arc.current.visible = false;
      if (target.current) target.current.visible = false;
      if (miss.current) miss.current.visible = false;
      if (rim.current) rim.current.visible = false;
    };
    if (!snap || snap.phase !== "climb") return hideAll();
    const wall = performance.now();
    const tNow = sh.buf.simNow(wall);
    const tower = buildTower(snap.towerSeed);
    const pulse = 0.5 + 0.5 * Math.sin(clock.elapsedTime * 7);
    // ① 모든 공중에 뜬 사람의 낙하 그림자
    snap.players.forEach((p, seat) => {
      const m = shadows.current[seat];
      if (!m) return;
      const pose = seat === sh.mySeat ? sh.buf.ahead(seat, wall) : sh.buf.body(seat, wall);
      if (!pose || p.status !== "climb" || p.on >= 0) {
        m.visible = false;
        return;
      }
      const below = groundBelow(snap, tower, pose.x, pose.z, pose.y, tNow);
      if (below < 0) {
        m.visible = false;
        return;
      }
      const py = tower.platforms[below].y;
      const h = pose.y - py;
      m.visible = true;
      m.position.set(pose.x, py + 0.03, pose.z);
      m.scale.setScalar(Math.max(0.55, 1 - h * 0.08));
      (m.material as THREE.MeshBasicMaterial).opacity = Math.max(0.25, 0.6 - h * 0.05);
      if (seat === sh.mySeat && beam.current) {
        const b = beam.current;
        b.visible = h > 0.35;
        b.position.set(pose.x, py + h / 2, pose.z);
        b.scale.set(1, Math.max(0.01, h), 1);
      }
    });
    const me = snap.players[sh.mySeat];
    if (!me || me.status !== "climb") return hideAll();
    if (me.on >= 0 && beam.current) beam.current.visible = false;
    // ② 착지 예측
    const grounded = me.on >= 0;
    const speed = Math.hypot(me.vx, me.vz);
    const pose = sh.buf.ahead(sh.mySeat, wall);
    if (!pose || (grounded && speed < 1.2)) {
      if (arc.current) arc.current.visible = false;
      if (target.current) target.current.visible = false;
      if (miss.current) miss.current.visible = false;
      if (rim.current) rim.current.visible = false;
      return;
    }
    const start = grounded ? { x: pose.x, y: pose.y, z: pose.z, vx: me.vx, vy: 0, vz: me.vz } : { x: me.x, y: me.y, z: me.z, vx: me.vx, vy: me.vy, vz: me.vz };
    const land = predictLanding(snap, tower, start, grounded ? tNow : snap.t, grounded);
    const same = grounded && land.plat === me.on;
    // 포물선 점: 달리는 중(뛰기 전)엔 옅게, 공중에선 또렷하게
    const a = arc.current;
    if (a) {
      const n = Math.min(ARC_MAX, land.pts.length);
      a.visible = n > 1 && !same;
      for (let i = 0; i < n; i++) {
        const q = land.pts[i];
        arcDummy.position.set(q.x, q.y + 0.12, q.z);
        arcDummy.scale.setScalar(1 - (i / n) * 0.4);
        arcDummy.updateMatrix();
        a.setMatrixAt(i, arcDummy.matrix);
      }
      a.count = n;
      a.instanceMatrix.needsUpdate = true;
      (a.material as THREE.MeshBasicMaterial).opacity = grounded ? 0.45 : 0.75;
    }
    const tg = target.current;
    const ms = miss.current;
    const rm = rim.current;
    if (land.plat >= 0) {
      const pl = tower.platforms[land.plat];
      const col = same ? LAND_SAME : pl.kind === "crumbly" ? LAND_CRUMBLY : pl.kind === "bouncy" ? LAND_BOUNCY : LAND_OK;
      if (ms) ms.visible = false;
      if (tg) {
        tg.visible = !same;
        tg.position.set(land.x, land.y + 0.04, land.z);
        tg.scale.setScalar(0.9 + pulse * 0.15);
        tg.children.forEach((c) => (((c as THREE.Mesh).material as THREE.MeshBasicMaterial).color.copy(col)));
      }
      if (rm) {
        rm.visible = !same && pl.kind !== "base";
        const c = platPos(pl, tNow);
        rm.position.set(c.x, pl.y + 0.03, c.z);
        rm.scale.setScalar(pl.r);
        const mat = rm.material as THREE.MeshBasicMaterial;
        mat.color.copy(col);
        mat.opacity = 0.55 + 0.45 * pulse;
      }
    } else {
      if (tg) tg.visible = false;
      if (rm) rm.visible = false;
      if (ms) {
        ms.visible = true;
        const end = land.pts[Math.min(land.pts.length - 1, ARC_MAX - 1)];
        ms.position.set(end.x, Math.max(end.y, snap.collapseY) + 0.5, end.z);
        ms.rotation.y = clock.elapsedTime * 2;
      }
    }
  });
  return (
    <group>
      {Array.from({ length: 6 }, (_, i) => (
        <mesh key={i} ref={(m) => void (shadows.current[i] = m)} rotation-x={-Math.PI / 2} visible={false} renderOrder={2}>
          <circleGeometry args={[0.42, 24]} />
          <meshBasicMaterial color="#0b0f1a" transparent opacity={0.5} depthWrite={false} />
        </mesh>
      ))}
      {/* 내 몸 → 낙하 그림자 세로 안내선 */}
      <mesh ref={beam} visible={false}>
        <cylinderGeometry args={[0.025, 0.025, 1, 6]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.45} depthWrite={false} />
      </mesh>
      <instancedMesh ref={arc} args={[undefined, undefined, ARC_MAX]} visible={false} frustumCulled={false}>
        <sphereGeometry args={[0.06, 8, 6]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.6} depthWrite={false} />
      </instancedMesh>
      {/* 착지 표적: 고리 + 가운데 점 */}
      <group ref={target} visible={false} renderOrder={3}>
        <mesh rotation-x={-Math.PI / 2}>
          <ringGeometry args={[0.4, 0.55, 32]} />
          <meshBasicMaterial transparent opacity={0.95} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
        <mesh rotation-x={-Math.PI / 2}>
          <circleGeometry args={[0.12, 16]} />
          <meshBasicMaterial transparent opacity={0.95} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      </group>
      {/* 착지할 발판 테두리 강조 (scale = 발판 반지름) */}
      <mesh ref={rim} rotation-x={-Math.PI / 2} visible={false}>
        <ringGeometry args={[0.9, 1.04, 48]} />
        <meshBasicMaterial transparent depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      {/* 못 내림: 빨간 ✕ */}
      <group ref={miss} visible={false}>
        {[Math.PI / 4, -Math.PI / 4].map((r) => (
          <mesh key={r} rotation-z={r}>
            <boxGeometry args={[0.7, 0.12, 0.12]} />
            <meshBasicMaterial color="#ef4444" transparent opacity={0.9} depthWrite={false} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/* ── 캐릭터 ─────────────────────────────────────────────────────────── */

export function modeOf(snap: MatchState, p: PlayerState, shovedAt: number, now: number): ClimberMode {
  if (snap.phase === "gameOver") return snap.ranks?.[p.seat] === 1 ? "cheer" : "sad";
  if (p.status === "done") return "cheer";
  if (p.status === "out") return "fall";
  if (snap.t < p.staggerUntil) return "stagger";
  if (now - shovedAt < 260) return "shove";
  if (p.on < 0) {
    if (p.vy > 6.5) return "bounce";
    return p.vy < -5 ? "fall" : "jump";
  }
  return Math.hypot(p.vx, p.vz) > 0.7 ? "run" : "idle";
}

function ClimberSlot({ seat, names, shared, lowDetail }: { seat: number; names: Record<number, string>; shared: MutableRefObject<SceneShared>; lowDetail: boolean }) {
  const chars = useRoomCharacters((st) => st.byName);
  const name = names[seat] ?? "";
  const look = useMemo(() => resolveLook(seat, ["none"], roomCharacterOf(chars, name)), [seat, chars, name]);
  const frame = useRef<ClimberFrame>({ x: 0, y: 0, z: 0, face: 0, mode: "idle", speed: 0, visible: false, shield: false, boots: false, feather: false, fear: 0 });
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
    const pose = seat === sh.mySeat ? sh.buf.ahead(seat, now) : sh.buf.body(seat, now);
    if (!pose) {
      f.visible = false;
      return f;
    }
    // 휩쓸린 사람은 먼지 속으로 잠깐 떨어지다 사라진다
    const outFor = p.status === "out" ? snap.t - p.doneAt : 0;
    f.visible = (p.status !== "out" || outFor < 900) && snap.phase !== "gameOver" ? true : snap.phase === "gameOver";
    if (snap.phase === "gameOver") {
      // 끝나면 모두 왕관 발판 위로
      const tower = buildTower(snap.towerSeed);
      const crown = tower.platforms[tower.crown];
      const c = platPos(crown, 0);
      const order = snap.ranks ?? [];
      const a = crown.ang + (order[seat] ?? seat) * 1.0;
      f.x = c.x + Math.cos(a) * 0.95;
      f.z = c.z + Math.sin(a) * 0.95;
      f.y = crown.y;
      f.face = Math.atan2(-f.z, -f.x) + Math.PI;
    } else {
      f.x = pose.x;
      f.y = pose.y - (p.status === "out" ? (outFor / 1000) * 3 : 0);
      f.z = pose.z;
      f.face = pose.face;
    }
    f.mode = modeOf(snap, p, sh.shoveAt[seat] ?? -1e9, now);
    f.speed = Math.min(1, Math.hypot(p.vx, p.vz) / 5.2);
    f.shield = p.status === "climb" && snap.t < p.shieldUntil;
    f.boots = p.status === "climb" && snap.t < p.bootsUntil;
    f.feather = p.status === "climb" && p.feather;
    const gap = p.y - snap.collapseY;
    f.fear = p.status === "climb" && snap.phase === "climb" && gap < 3 ? Math.min(1, (3 - gap) / 2.5) : 0;
    return f;
  };
  return <Climber look={look} seed={seat * 13 + 3} color={SEAT_COLORS[seat % 6]} lowDetail={lowDetail} read={read} />;
}

/* ── 카메라 + 이름표 + 해 ────────────────────────────────────────── */

const v3 = new THREE.Vector3();

type RigState = { ang: number; y: number; init: boolean };

function wrap(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** 카메라 따라 돌기 + 이름표 옮기기 (매 프레임). 공유 객체·DOM을 고치므로 컴포넌트 밖 함수로 둔다. */
function rigFrame(camera: THREE.Camera, size: { width: number; height: number }, dtRaw: number, sh: SceneShared, st: RigState, sun: THREE.DirectionalLight | null) {
  const dt = Math.min(dtRaw, 0.05);
  const snap = sh.buf.latest();
  if (!snap) return;
  const now = performance.now();
  const seat = followSeat(snap, sh.mySeat);
  sh.follow = seat;
  let tx = 0;
  let ty = 0;
  let tz = 0;
  if (snap.phase === "gameOver") {
    const tower = buildTower(snap.towerSeed);
    const crown = tower.platforms[tower.crown];
    const c = platPos(crown, 0);
    tx = c.x;
    tz = c.z;
    ty = crown.y;
  } else {
    const b = seat === sh.mySeat ? sh.buf.ahead(seat, now) : sh.buf.body(seat, now);
    if (b) {
      tx = b.x;
      ty = b.y;
      tz = b.z;
    }
  }
  const wantAng = Math.atan2(tz, tx);
  const wantY = snap.phase === "countdown" ? Math.max(0, ty) : ty;
  if (!st.init) {
    st.ang = wantAng;
    st.y = wantY;
    st.init = true;
  }
  const ka = 1 - Math.exp(-dt * (snap.phase === "gameOver" ? 0.6 : 3.2));
  const ky = 1 - Math.exp(-dt * 3.5);
  st.ang = wrap(st.ang + wrap(wantAng - st.ang) * ka);
  if (snap.phase === "gameOver") st.ang = wrap(st.ang + dt * 0.25);
  st.y += (wantY - st.y) * ky;
  sh.camAngle = st.ang;
  const aspect = size.width / Math.max(1, size.height);
  // 탑이 넓어진 만큼 뒤로 · 조금 위에서 내려다봐 발판 윗면(밟는 곳)이 보이게
  const R = aspect < 0.8 ? 20 : 16.5;
  const lift = aspect < 0.8 ? 5.4 : 4.4;
  const v = sh.shake;
  sh.shake = Math.max(0, v - dt * 2.5);
  const jx = v > 0 ? (Math.sin(now * 0.09) + Math.sin(now * 0.23)) * 0.12 * v : 0;
  const jy = v > 0 ? Math.cos(now * 0.11) * 0.1 * v : 0;
  const ca = Math.cos(st.ang);
  const sa = Math.sin(st.ang);
  camera.position.set(ca * R - sa * jx, st.y + lift + jy, sa * R + ca * jx);
  camera.lookAt(ca * 3.4, st.y + 1.1, sa * 3.4);
  applyCameraKick(camera, 0.28, now);
  if (sun) {
    sun.position.set(ca * 8 + 6, st.y + 18, sa * 8 - 5);
    sun.target.position.set(ca * 5, st.y, sa * 5);
    sun.target.updateMatrixWorld();
  }
  for (let s = 0; s < sh.labels.length; s++) {
    const el = sh.labels[s];
    if (!el) continue;
    const p = snap.players[s];
    if (!p || (p.status === "out" && snap.phase !== "gameOver") || snap.phase === "gameOver") {
      el.style.display = "none";
      continue;
    }
    const b = s === sh.mySeat ? sh.buf.ahead(s, now) : sh.buf.body(s, now);
    if (!b) {
      el.style.display = "none";
      continue;
    }
    v3.set(b.x, b.y + 1.9, b.z).project(camera);
    if (v3.z > 1 || Math.abs(v3.x) > 1.2 || Math.abs(v3.y) > 1.2) {
      el.style.display = "none";
      continue;
    }
    // 기둥 뒤(카메라 반대편)는 흐리게
    const behind = Math.abs(wrap(Math.atan2(b.z, b.x) - st.ang)) > 1.75;
    el.style.display = "";
    el.style.opacity = behind ? "0.35" : "1";
    const x = (v3.x * 0.5 + 0.5) * size.width;
    const y = (-v3.y * 0.5 + 0.5) * size.height;
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
  }
}

function CameraRig({ shared }: { shared: MutableRefObject<SceneShared> }) {
  const st = useRef<RigState>({ ang: 0, y: 0, init: false });
  const sun = useRef<THREE.DirectionalLight>(null);
  const { scene } = useThree();
  useEffect(() => {
    const l = sun.current;
    if (l) scene.add(l.target);
    return () => {
      if (l) scene.remove(l.target);
    };
  }, [scene]);
  useFrame(({ camera, size }, dtRaw) => rigFrame(camera, size, dtRaw, shared.current, st.current, sun.current));
  return (
    <directionalLight
      ref={sun}
      intensity={1.5}
      color="#ffe2c2"
      castShadow
      shadow-mapSize-width={1024}
      shadow-mapSize-height={1024}
      shadow-camera-left={-14}
      shadow-camera-right={14}
      shadow-camera-top={14}
      shadow-camera-bottom={-14}
      shadow-camera-near={1}
      shadow-camera-far={50}
      shadow-bias={-0.0008}
    />
  );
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

/** 라운드가 바뀌면(탑 씨앗이 바뀌면) 발판을 새로 짓는다 */
function TowerLayer({ shared, quality }: { shared: MutableRefObject<SceneShared>; quality: "high" | "low" }) {
  const [seed, setSeed] = useState(() => shared.current.buf.latest()?.towerSeed ?? 0);
  useFrame(() => {
    const s = shared.current.buf.latest()?.towerSeed ?? 0;
    if (s !== seed) setSeed(s);
  });
  const top = buildTower(seed).top;
  return (
    <group key={seed}>
      <Pillar top={top} quality={quality} />
      <Platforms shared={shared} seed={seed} quality={quality} />
      <Items shared={shared} seed={seed} />
      <Collapse shared={shared} quality={quality} />
    </group>
  );
}

export default function TowerScene({ shared, names, seatCount, quality, fx, onFps }: TowerSceneProps) {
  const high = quality === "high";
  return (
    <Canvas onCreated={fastShaders} shadows={high} dpr={high ? [1, 1.75] : [1, 1.5]} gl={{ antialias: high, powerPreference: "high-performance" }} camera={{ fov: 52, position: [0, 4, 12], near: 0.1, far: 400 }} style={{ touchAction: "none" }}>
      <fog attach="fog" args={["#f0c3a6", 38, 140]} />
      <Sky />
      <CloudSea quality={quality} />
      <hemisphereLight args={["#ffe9d6", "#5b4a6b", 0.8]} />
      <ambientLight intensity={0.3} color="#ffe8d6" />
      <TowerLayer shared={shared} quality={quality} />
      <Rocks shared={shared} />
      <WindStreaks shared={shared} />
      <LandingGuide shared={shared} />
      {Array.from({ length: seatCount }, (_, seat) => (
        <ClimberSlot key={seat} seat={seat} names={names} shared={shared} lowDetail={!high} />
      ))}
      <FxLayer items={fx} />
      <CameraRig shared={shared} />
      <FpsProbe onFps={onFps} />
      <AdaptiveResolution max={high ? 1.75 : 1.5} />
    </Canvas>
  );
}
