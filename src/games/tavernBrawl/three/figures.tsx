"use client";

import { createContext, memo, useContext, useMemo, useRef, type MutableRefObject, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { FIGURES, type FigureSpec, type Head, type Weapon } from "./figureSpecs";

export { FIGURES, type FigureSpec };

/**
 * 여관 난투 3D 캐릭터 — 외부 모델 파일 없이 기본 도형(상자·구·원기둥·원뿔·고리)을 조립해 만든다.
 * 유닛마다 몸 형태(kind)와 색·장비만 다르고, 움직임(숨쉬기·공격 동작·맞음 움찔)은 형태별 공통 규칙.
 * 기하·재질은 모듈 캐시로 공유해서 유닛이 14마리여도 GPU 객체 수가 적다.
 *
 * 좌표: 받침 윗면(y=0)에 서고 +z가 정면.
 */

/* ── 공유 기하·재질 ───────────────────────────────────────── */

const GEO = {
  box: new THREE.BoxGeometry(1, 1, 1),
  sphere: new THREE.SphereGeometry(1, 20, 14),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 16),
  /** 위가 좁은 원기둥(튜닉 자락·폼멜 받침) */
  taper: new THREE.CylinderGeometry(0.72, 1, 1, 16),
  cone: new THREE.ConeGeometry(1, 1, 16),
  /** 네모 뿔: 납작하게 눌러 칼끝·창날 마름모로 */
  tip: new THREE.ConeGeometry(1, 1, 4),
  torus: new THREE.TorusGeometry(1, 0.22, 8, 24),
  /** 가는 고리(투구 테·손잡이 감개·마법봉 고리) */
  ring: new THREE.TorusGeometry(1, 0.12, 6, 24),
  /** 활대: 원호 */
  arc: new THREE.TorusGeometry(1, 0.05, 6, 28, Math.PI * 0.9),
  ico: new THREE.IcosahedronGeometry(1, 0),
  oct: new THREE.OctahedronGeometry(1, 0),
  /** 보석: 깎은 면이 보이는 팔면체 */
  gem: new THREE.OctahedronGeometry(1, 0),
};
type GeoKind = keyof typeof GEO;

/**
 * 잔 디테일(리벳·감개·눈 반짝임…) 켜기 — Arena3D가 quality로 정한다.
 * 저사양에선 꺼서 유닛 14마리 × 수십 조각의 그리기 호출을 줄인다.
 */
export const FigureDetail = createContext(true);

const matCache = new Map<string, THREE.Material>();
function mat(color: string, o: { glow?: number; metal?: number; rough?: number; alpha?: number } = {}): THREE.Material {
  const key = `${color}|${o.glow ?? 0}|${o.metal ?? 0}|${o.rough ?? 0.6}|${o.alpha ?? 1}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      emissive: o.glow ? color : "#000000",
      emissiveIntensity: o.glow ?? 0,
      metalness: o.metal ?? 0.05,
      roughness: o.rough ?? 0.6,
      transparent: (o.alpha ?? 1) < 1,
      opacity: o.alpha ?? 1,
      depthWrite: (o.alpha ?? 1) >= 1,
    });
    matCache.set(key, m);
  }
  return m;
}

type V3 = [number, number, number];
function P({ g, c, p = [0, 0, 0], s = [1, 1, 1], r = [0, 0, 0], o }: { g: GeoKind; c: string; p?: V3; s?: V3 | number; r?: V3; o?: Parameters<typeof mat>[1] }) {
  return <mesh geometry={GEO[g]} material={mat(c, o)} position={p} scale={typeof s === "number" ? [s, s, s] : s} rotation={r} />;
}

const EYE = "#111111";
const STEEL = "#dbe3ec";
const STEEL_DARK = "#8a97a8";
const WOOD = "#7c4a1e";
const LEATHER = "#3b2414";
const GOLD = "#f5c542";
const BLADE = { metal: 0.95, rough: 0.14 };
const METAL = { metal: 0.8, rough: 0.3 };

/* ── 움직임 입력 ─────────────────────────────────────────── */

/** Token이 매 프레임 채워 준다. swing: 0 평소, <0 예비 동작(치켜듦), >0 내려치기. hit: 맞은 강도 0~1. */
export interface FigureAct {
  swing: number;
  hit: number;
  /** 걷기 0~1 (아바타 이동) */
  walk?: number;
}

type Part = "root" | "torso" | "head" | "armL" | "armR" | "legL" | "legR" | "wingL" | "wingR" | "tail" | "spin";
/** rig("armR") → 그 부위 그룹에 붙일 ref 콜백. 노드는 Figure의 nodes 맵에 모인다. */
type Rig = (part: Part) => (node: THREE.Group | null) => void;

/* ── 무기 ─────────────────────────────────────────────────── */

/** 가죽 감개 손잡이(고리 3개) */
function Grip({ y, len, r = 0.022, detail }: { y: number; len: number; r?: number; detail: boolean }) {
  return (
    <>
      <P g="cyl" c={LEATHER} p={[0, y, 0]} s={[r, len, r]} o={{ rough: 0.9 }} />
      {detail && [-0.32, 0, 0.32].map((k) => <P key={k} g="ring" c="#1c120a" p={[0, y + k * len, 0]} s={[r * 1.05, r * 1.05, r * 2]} r={[Math.PI / 2, 0, 0]} />)}
    </>
  );
}

/**
 * 칼날 무기: 칼날(가운데 홈) + 마름모 칼끝 + 코등이(양끝 장식) + 감개 손잡이 + 보석 박힌 폼멜.
 * big이면 양손 대검 — 넓은 칼날, 날개꼴 코등이, 긴 손잡이.
 */
function Blade({ big, accent, detail }: { big: boolean; accent: string; detail: boolean }) {
  const L = big ? 0.66 : 0.44;
  const W = big ? 0.085 : 0.056;
  const base = big ? 0.1 : 0.07;
  const grip = big ? 0.19 : 0.12;
  return (
    <group position={[0, -0.04, 0.05]} rotation={[Math.PI / 2, 0, 0]}>
      <P g="box" c={STEEL} p={[0, base + L / 2, 0]} s={[W, L, 0.014]} o={BLADE} />
      <P g="tip" c={STEEL} p={[0, base + L + W * 0.75, 0]} s={[W / 2, W * 1.5, 0.007]} o={BLADE} />
      {/* 홈(풀러) */}
      <P g="box" c={STEEL_DARK} p={[0, base + L * 0.42, 0]} s={[W * 0.26, L * 0.7, 0.016]} o={BLADE} />
      {big && <P g="box" c={accent} p={[0, base + 0.05, 0]} s={[W * 1.15, 0.08, 0.02]} o={METAL} />}
      {/* 코등이 */}
      <P g="box" c={accent} p={[0, base - 0.01, 0]} s={[big ? 0.26 : 0.17, 0.034, 0.045]} o={METAL} />
      {big
        ? [-1, 1].map((sx) => <P key={sx} g="tip" c={accent} p={[sx * 0.15, base + 0.02, 0]} s={[0.022, 0.08, 0.022]} r={[0, 0, -sx * 0.9]} o={METAL} />)
        : [-1, 1].map((sx) => <P key={sx} g="sphere" c={accent} p={[sx * 0.088, base - 0.01, 0]} s={0.022} o={METAL} />)}
      {detail && <P g="gem" c="#ef4444" p={[0, base - 0.01, 0.026]} s={0.017} o={{ glow: 1.2, metal: 0.3, rough: 0.1 }} />}
      <Grip y={base - 0.03 - grip / 2} len={grip} detail={detail} />
      <P g="sphere" c={accent} p={[0, base - 0.05 - grip, 0]} s={big ? 0.04 : 0.032} o={METAL} />
      {detail && <P g="gem" c={accent} p={[0, base - 0.05 - grip - 0.035, 0]} s={0.014} o={{ glow: 0.8 }} />}
    </group>
  );
}

function WeaponMesh({ w, accent }: { w: Weapon; accent: string }) {
  const detail = useContext(FigureDetail);
  switch (w) {
    case "sword":
    case "bigsword":
      return <Blade big={w === "bigsword"} accent={accent} detail={detail} />;
    case "dagger":
      return (
        <group position={[0, -0.04, 0.04]} rotation={[Math.PI / 2, 0, 0]}>
          {/* 휘어진 단검: 칼날 두 마디를 살짝 꺾어 붙이고, 날 한쪽이 독기로 빛난다 */}
          <P g="box" c={STEEL} p={[0, 0.1, 0]} s={[0.04, 0.12, 0.012]} o={BLADE} />
          <P g="box" c={STEEL} p={[0.008, 0.19, 0]} s={[0.034, 0.08, 0.012]} r={[0, 0, -0.18]} o={BLADE} />
          <P g="tip" c={STEEL} p={[0.016, 0.255, 0]} s={[0.017, 0.06, 0.006]} r={[0, 0, -0.25]} o={BLADE} />
          <P g="box" c={accent} p={[-0.02, 0.15, 0]} s={[0.005, 0.2, 0.014]} o={{ glow: 1.4 }} />
          <P g="box" c={accent} p={[0, 0.035, 0]} s={[0.1, 0.02, 0.03]} o={METAL} />
          {[-1, 1].map((sx) => (
            <P key={sx} g="tip" c={accent} p={[sx * 0.055, 0.05, 0]} s={[0.012, 0.04, 0.012]} r={[0, 0, -sx * 0.7]} o={METAL} />
          ))}
          <Grip y={-0.015} len={0.075} r={0.018} detail={detail} />
          <P g="gem" c={accent} p={[0, -0.065, 0]} s={0.018} o={{ glow: 1 }} />
        </group>
      );
    case "hammer":
      return (
        <group position={[0, -0.04, 0.04]} rotation={[Math.PI / 2, 0, 0]}>
          <P g="cyl" c={WOOD} p={[0, 0.17, 0]} s={[0.024, 0.42, 0.024]} />
          {detail && [0.06, 0.3].map((y) => <P key={y} g="ring" c={STEEL_DARK} p={[0, y, 0]} s={[0.027, 0.027, 0.05]} r={[Math.PI / 2, 0, 0]} o={METAL} />)}
          <Grip y={0.0} len={0.1} r={0.026} detail={detail} />
          {/* 머리: 가운데 몸통 + 넓은 타격면 + 뒤쪽 가시 + 위 가시 */}
          <P g="box" c={accent} p={[0, 0.39, 0]} s={[0.12, 0.1, 0.1]} o={METAL} />
          <P g="cyl" c={STEEL} p={[0.09, 0.39, 0]} s={[0.068, 0.07, 0.068]} r={[0, 0, Math.PI / 2]} o={BLADE} />
          <P g="cyl" c={STEEL_DARK} p={[0.13, 0.39, 0]} s={[0.074, 0.016, 0.074]} r={[0, 0, Math.PI / 2]} o={METAL} />
          <P g="tip" c={STEEL} p={[-0.11, 0.39, 0]} s={[0.04, 0.12, 0.03]} r={[0, 0, Math.PI / 2]} o={BLADE} />
          <P g="tip" c={STEEL} p={[0, 0.47, 0]} s={[0.025, 0.08, 0.025]} o={BLADE} />
          {detail && <P g="gem" c="#38bdf8" p={[0, 0.39, 0.052]} s={0.022} o={{ glow: 1.3 }} />}
        </group>
      );
    case "mace":
      return (
        <group position={[0, -0.04, 0.04]} rotation={[Math.PI / 2, 0, 0]}>
          <P g="cyl" c={STEEL_DARK} p={[0, 0.16, 0]} s={[0.02, 0.36, 0.02]} o={METAL} />
          <Grip y={0.0} len={0.1} r={0.024} detail={detail} />
          <P g="sphere" c={accent} p={[0, 0.36, 0]} s={0.065} o={METAL} />
          {[0, 1, 2, 3, 4, 5].map((i) => {
            const a = (i / 6) * Math.PI * 2;
            return <P key={i} g="box" c={STEEL} p={[Math.cos(a) * 0.065, 0.36, Math.sin(a) * 0.065]} s={[0.022, 0.12, 0.05]} r={[0, -a, 0]} o={BLADE} />;
          })}
          <P g="tip" c={STEEL} p={[0, 0.45, 0]} s={[0.02, 0.07, 0.02]} o={BLADE} />
          <P g="sphere" c={accent} p={[0, -0.06, 0]} s={0.026} o={METAL} />
        </group>
      );
    case "staff":
      return (
        <group position={[0, -0.05, 0.03]}>
          <P g="cyl" c={WOOD} p={[0, 0.12, 0]} s={[0.021, 0.72, 0.021]} />
          {detail && [0.3, 0.36].map((y) => <P key={y} g="ring" c={GOLD} p={[0, y, 0]} s={[0.024, 0.024, 0.06]} r={[Math.PI / 2, 0, 0]} o={METAL} />)}
          <Grip y={0.02} len={0.12} r={0.024} detail={detail} />
          <P g="cone" c={GOLD} p={[0, -0.26, 0]} s={[0.022, 0.06, 0.022]} r={[Math.PI, 0, 0]} o={METAL} />
          {/* 머리: 금빛 받침 + 세 갈래 발톱이 빛나는 보주를 쥔다 + 둘레 고리 */}
          <P g="taper" c={GOLD} p={[0, 0.47, 0]} s={[0.04, 0.05, 0.04]} o={METAL} />
          {[0, 1, 2].map((i) => {
            const a = (i / 3) * Math.PI * 2;
            return <P key={i} g="cone" c={GOLD} p={[Math.cos(a) * 0.045, 0.54, Math.sin(a) * 0.045]} s={[0.012, 0.1, 0.012]} r={[Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5]} o={METAL} />;
          })}
          <P g="sphere" c={accent} p={[0, 0.555, 0]} s={0.058} o={{ glow: 1.6, rough: 0.1 }} />
          <P g="sphere" c={accent} p={[0, 0.555, 0]} s={0.085} o={{ glow: 1, alpha: 0.25 }} />
          {detail && <P g="ring" c={accent} p={[0, 0.555, 0]} s={[0.1, 0.1, 0.1]} r={[Math.PI / 2 - 0.4, 0, 0.3]} o={{ glow: 1.4 }} />}
        </group>
      );
    case "shovel":
      return (
        <group position={[0, -0.05, 0.04]}>
          <P g="cyl" c={WOOD} p={[0, 0.1, 0]} s={[0.02, 0.62, 0.02]} />
          <P g="ring" c={WOOD} p={[0, 0.45, 0]} s={[0.05, 0.05, 0.12]} />
          <P g="box" c={STEEL_DARK} p={[0, -0.2, 0.01]} s={[0.03, 0.06, 0.03]} o={METAL} />
          <P g="box" c="#71717a" p={[0, -0.28, 0.02]} s={[0.13, 0.13, 0.016]} o={METAL} />
          <P g="tip" c="#71717a" p={[0, -0.375, 0.02]} s={[0.065, 0.07, 0.008]} r={[Math.PI, 0, 0]} o={METAL} />
          {detail && <P g="box" c="#a1a1aa" p={[0, -0.26, 0.029]} s={[0.012, 0.1, 0.004]} o={METAL} />}
        </group>
      );
    case "wrench":
      return (
        <group position={[0, -0.04, 0.05]} rotation={[Math.PI / 2, 0, 0]}>
          <P g="box" c={STEEL} p={[0, 0.13, 0]} s={[0.04, 0.26, 0.025]} o={METAL} />
          <Grip y={0.04} len={0.09} r={0.026} detail={detail} />
          <P g="box" c={STEEL} p={[0, 0.28, 0]} s={[0.11, 0.05, 0.03]} o={METAL} />
          {[-1, 1].map((sx) => (
            <P key={sx} g="box" c={STEEL} p={[sx * 0.04, 0.33, 0]} s={[0.03, 0.07, 0.03]} o={METAL} />
          ))}
          {detail && <P g="cyl" c={accent} p={[0, 0.2, 0.014]} s={[0.012, 0.006, 0.012]} r={[Math.PI / 2, 0, 0]} o={METAL} />}
        </group>
      );
    case "flask":
      return (
        <group position={[0, -0.07, 0.04]}>
          <P g="sphere" c="#e0f2fe" s={0.075} o={{ alpha: 0.35, rough: 0.05, metal: 0.1 }} />
          <P g="sphere" c="#4ade80" p={[0, -0.012, 0]} s={0.06} o={{ glow: 1.1, alpha: 0.9 }} />
          <P g="cyl" c="#e0f2fe" p={[0, 0.09, 0]} s={[0.022, 0.07, 0.022]} o={{ alpha: 0.45, rough: 0.05 }} />
          <P g="cyl" c="#a16207" p={[0, 0.135, 0]} s={[0.025, 0.03, 0.025]} />
          <P g="ring" c={accent} p={[0, 0.06, 0]} s={[0.026, 0.026, 0.05]} r={[Math.PI / 2, 0, 0]} o={METAL} />
          {detail && [0, 1, 2].map((i) => <P key={i} g="sphere" c="#bbf7d0" p={[Math.sin(i * 2) * 0.02, 0.01 + i * 0.022, 0.03]} s={0.008 + i * 0.002} o={{ glow: 1.5 }} />)}
        </group>
      );
    case "bow":
      return (
        <group position={[0, -0.04, 0.05]}>
          {/* 활대: 원호를 앞(+z)으로 불룩하게, 손이 가운데를 쥔다 */}
          <group position={[0, 0, -0.3]} rotation={[0, -Math.PI / 2, 0]}>
            <mesh geometry={GEO.arc} material={mat(WOOD, { rough: 0.5 })} scale={[0.3, 0.3, 0.3]} rotation={[0, 0, -Math.PI * 0.45]} />
          </group>
          {/* 휘어진 활 끝(리커브) */}
          {[-1, 1].map((sy) => (
            <P key={sy} g="cone" c={accent} p={[0, sy * 0.3, -0.24]} s={[0.012, 0.06, 0.012]} r={[sy > 0 ? 0.6 : Math.PI - 0.6, 0, 0]} o={METAL} />
          ))}
          <P g="cyl" c="#f5f5f4" p={[0, 0, -0.253]} s={[0.003, 0.59, 0.003]} o={{ glow: 0.3 }} />
          <P g="cyl" c={LEATHER} p={[0, 0, 0.0]} s={[0.022, 0.09, 0.022]} />
          {detail && <P g="gem" c={accent} p={[0, 0, 0.02]} s={0.016} o={{ glow: 1 }} />}
          {/* 시위에 건 화살 */}
          <P g="cyl" c="#a16207" p={[0, 0.015, -0.08]} s={[0.006, 0.36, 0.006]} r={[Math.PI / 2, 0, 0]} />
          <P g="tip" c={STEEL} p={[0, 0.015, 0.12]} s={[0.016, 0.05, 0.005]} r={[Math.PI / 2, 0, 0]} o={BLADE} />
          {detail && [-1, 1].map((sx) => <P key={sx} g="box" c={accent} p={[sx * 0.01, 0.015, -0.23]} s={[0.012, 0.004, 0.04]} r={[0, 0, sx * 0.5]} />)}
        </group>
      );
    default:
      return null;
  }
}

/** 둥근 방패: 판 + 금속 테 + 가운데 돌기 + 십자 문장 + 리벳 */
function ShieldMesh({ body, accent, detail }: { body: string; accent: string; detail: boolean }) {
  return (
    <group position={[-0.06, -0.24, 0.08]} rotation={[0, -0.25, 0]}>
      <group rotation={[Math.PI / 2, 0, 0]}>
        <P g="cyl" c={body} s={[0.17, 0.03, 0.17]} o={{ metal: 0.5, rough: 0.45 }} />
        <P g="box" c={accent} p={[0, -0.017, 0]} s={[0.05, 0.006, 0.3]} o={METAL} />
        <P g="box" c={accent} p={[0, -0.017, 0]} s={[0.3, 0.006, 0.05]} o={METAL} />
        <P g="sphere" c={STEEL} p={[0, -0.02, 0]} s={[0.05, 0.03, 0.05]} o={BLADE} />
      </group>
      <P g="ring" c={accent} s={[0.172, 0.172, 0.25]} o={METAL} />
      {detail &&
        [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          return <P key={i} g="sphere" c={STEEL} p={[Math.cos(a) * 0.14, Math.sin(a) * 0.14, 0.018]} s={0.011} o={METAL} />;
        })}
    </group>
  );
}

/* ── 사람형 ───────────────────────────────────────────────── */

function HeadGear({ head, skin, body, accent, glowEyes, detail }: { head: Head; skin: string; body: string; accent: string; glowEyes?: string; detail: boolean }) {
  const eyes = (c: string, glow = 0) => (
    <>
      <P g="sphere" c={c} p={[-0.058, 0.02, 0.148]} s={[0.024, 0.03, 0.02]} o={{ glow }} />
      <P g="sphere" c={c} p={[0.058, 0.02, 0.148]} s={[0.024, 0.03, 0.02]} o={{ glow }} />
      {detail && !glow && (
        <>
          <P g="sphere" c="#ffffff" p={[-0.052, 0.03, 0.164]} s={0.007} o={{ glow: 0.6 }} />
          <P g="sphere" c="#ffffff" p={[0.064, 0.03, 0.164]} s={0.007} o={{ glow: 0.6 }} />
        </>
      )}
    </>
  );
  const e = glowEyes ? eyes(glowEyes, 2) : eyes(EYE);
  const face = (
    <>
      <P g="sphere" c={skin} s={0.16} />
      {e}
      {detail && <P g="sphere" c={skin} p={[0, -0.025, 0.158]} s={[0.018, 0.022, 0.018]} />}
    </>
  );
  const helmShell = (
    <>
      <P g="sphere" c={body} p={[0, 0.035, 0]} s={[0.178, 0.155, 0.18]} o={{ metal: 0.75, rough: 0.28 }} />
      <P g="ring" c={accent} p={[0, 0.0, 0]} s={[0.175, 0.175, 0.3]} r={[Math.PI / 2, 0, 0]} o={METAL} />
    </>
  );
  switch (head) {
    case "helm":
      return (
        <>
          {face}
          {helmShell}
          {/* 콧대 가리개 + 볼 가리개 + 정수리 능선 */}
          <P g="box" c={body} p={[0, 0.0, 0.165]} s={[0.032, 0.11, 0.03]} o={{ metal: 0.75, rough: 0.28 }} />
          {[-1, 1].map((sx) => (
            <P key={sx} g="box" c={body} p={[sx * 0.12, -0.06, 0.08]} s={[0.04, 0.1, 0.1]} r={[0, sx * 0.35, 0]} o={{ metal: 0.75, rough: 0.28 }} />
          ))}
          <P g="box" c={accent} p={[0, 0.17, -0.01]} s={[0.025, 0.04, 0.24]} o={METAL} />
          {detail && [-1, 1].map((sx) => <P key={sx} g="sphere" c={STEEL} p={[sx * 0.165, 0.01, 0.05]} s={0.012} o={METAL} />)}
        </>
      );
    case "plume":
      return (
        <>
          {face}
          {helmShell}
          <P g="box" c={body} p={[0, 0.0, 0.165]} s={[0.03, 0.1, 0.03]} o={{ metal: 0.75, rough: 0.28 }} />
          <P g="cyl" c={accent} p={[0, 0.19, -0.02]} s={[0.02, 0.05, 0.02]} o={METAL} />
          {[-0.35, 0, 0.35].map((k, i) => (
            <P key={i} g="cone" c={i === 1 ? accent : "#f8fafc"} p={[k * 0.06, 0.29, -0.07 - Math.abs(k) * 0.03]} s={[0.035, 0.24 - Math.abs(k) * 0.05, 0.09]} r={[-0.55, 0, -k * 0.5]} o={{ rough: 0.9 }} />
          ))}
        </>
      );
    case "hood":
      return (
        <>
          <P g="sphere" c={skin} s={0.15} />
          {e}
          {/* 두건: 머리 감싸는 천 + 얼굴 테두리 + 뒤로 늘어진 끝 + 어깨 깃 */}
          <P g="sphere" c={body} p={[0, 0.03, -0.03]} s={[0.19, 0.195, 0.19]} />
          <P g="ring" c={body} p={[0, 0.0, 0.1]} s={[0.15, 0.16, 0.4]} o={{ rough: 0.9 }} />
          <P g="cone" c={body} p={[0, 0.14, -0.14]} s={[0.1, 0.22, 0.1]} r={[-1.1, 0, 0]} />
          <P g="taper" c={body} p={[0, -0.15, -0.01]} s={[0.17, 0.1, 0.17]} />
          {detail && <P g="ring" c={accent} p={[0, -0.12, 0.13]} s={[0.03, 0.03, 0.05]} o={METAL} />}
          {/* 그늘진 얼굴 윗부분 */}
          <P g="sphere" c="#000000" p={[0, 0.09, 0.085]} s={[0.13, 0.05, 0.06]} o={{ alpha: 0.35 }} />
        </>
      );
    case "crown":
      return (
        <>
          {face}
          <P g="sphere" c="#b45309" p={[0, 0.06, -0.025]} s={[0.165, 0.12, 0.165]} />
          <P g="cyl" c={GOLD} p={[0, 0.15, 0]} s={[0.135, 0.06, 0.135]} o={{ metal: 0.95, rough: 0.18, glow: 0.15 }} />
          <P g="ring" c={GOLD} p={[0, 0.12, 0]} s={[0.138, 0.138, 0.25]} r={[Math.PI / 2, 0, 0]} o={{ metal: 0.95, rough: 0.18 }} />
          {[0, 1, 2, 3, 4, 5, 6].map((i) => {
            const a = (i / 7) * Math.PI * 2 + Math.PI / 2;
            return <P key={i} g="tip" c={GOLD} p={[Math.cos(a) * 0.12, 0.215, Math.sin(a) * 0.12]} s={[0.026, 0.08, 0.026]} r={[0, -a, 0]} o={{ metal: 0.95, rough: 0.18 }} />;
          })}
          <P g="gem" c="#ef4444" p={[0, 0.15, 0.137]} s={0.026} o={{ glow: 1.3, rough: 0.1 }} />
          {detail && [-1, 1].map((sx) => <P key={sx} g="gem" c="#38bdf8" p={[sx * 0.095, 0.15, 0.1]} s={0.016} o={{ glow: 1.2, rough: 0.1 }} />)}
        </>
      );
    case "wizard":
      return (
        <>
          {face}
          {detail && <P g="cone" c="#e7e5e4" p={[0, -0.12, 0.12]} s={[0.07, 0.16, 0.05]} r={[Math.PI - 0.2, 0, 0]} />}
          <P g="cyl" c={body} p={[0, 0.1, 0]} s={[0.27, 0.018, 0.27]} />
          <P g="ring" c={body} p={[0, 0.1, 0]} s={[0.27, 0.27, 0.12]} r={[Math.PI / 2, 0, 0]} />
          <P g="cone" c={body} p={[0, 0.27, -0.01]} s={[0.14, 0.32, 0.14]} r={[-0.12, 0, 0.06]} />
          {/* 꺾인 모자 끝 */}
          <P g="cone" c={body} p={[0.03, 0.47, -0.07]} s={[0.055, 0.16, 0.055]} r={[-0.9, 0, 0.5]} />
          <P g="cyl" c={accent} p={[0, 0.13, 0]} s={[0.142, 0.035, 0.142]} o={{ metal: 0.4 }} />
          <P g="gem" c={accent} p={[0, 0.135, 0.14]} s={0.028} o={{ glow: 1.4 }} />
          {detail && [0, 1].map((i) => <P key={i} g="oct" c={accent} p={[-0.05 + i * 0.1, 0.25 + i * 0.07, 0.1 - i * 0.02]} s={0.014} o={{ glow: 2 }} />)}
        </>
      );
    case "hair":
      return (
        <>
          <P g="sphere" c={skin} s={0.165} />
          {e}
          {detail && <P g="sphere" c={skin} p={[0, -0.025, 0.162]} s={[0.018, 0.022, 0.018]} />}
          {/* 머리카락: 정수리 + 앞머리 세 갈래 + 옆머리 + 뒷머리 묶음 */}
          <P g="sphere" c="#7c2d12" p={[0, 0.06, -0.025]} s={[0.178, 0.135, 0.178]} />
          {[-1, 0, 1].map((k) => (
            <P key={k} g="cone" c="#7c2d12" p={[k * 0.06, 0.08, 0.13]} s={[0.045, 0.1, 0.04]} r={[2.6, 0, k * 0.4]} />
          ))}
          {[-1, 1].map((sx) => (
            <P key={sx} g="sphere" c="#7c2d12" p={[sx * 0.15, -0.01, -0.01]} s={[0.04, 0.1, 0.07]} />
          ))}
          <P g="sphere" c="#7c2d12" p={[0, 0.02, -0.19]} s={[0.05, 0.05, 0.05]} />
          <P g="cone" c="#7c2d12" p={[0, -0.07, -0.21]} s={[0.04, 0.14, 0.04]} r={[Math.PI - 0.3, 0, 0]} />
          <P g="ring" c={accent} p={[0, 0.02, -0.17]} s={[0.035, 0.035, 0.06]} o={{ glow: 0.2 }} />
        </>
      );
    case "skull":
      return (
        <>
          <P g="sphere" c={skin} s={[0.15, 0.15, 0.15]} />
          <P g="sphere" c="#1c1917" p={[-0.055, 0.02, 0.118]} s={0.042} />
          <P g="sphere" c="#1c1917" p={[0.055, 0.02, 0.118]} s={0.042} />
          {glowEyes && (
            <>
              <P g="sphere" c={glowEyes} p={[-0.055, 0.02, 0.135]} s={0.02} o={{ glow: 2.5 }} />
              <P g="sphere" c={glowEyes} p={[0.055, 0.02, 0.135]} s={0.02} o={{ glow: 2.5 }} />
            </>
          )}
          <P g="tip" c="#1c1917" p={[0, -0.04, 0.142]} s={[0.018, 0.03, 0.01]} r={[Math.PI, 0, 0]} />
          <P g="box" c={skin} p={[0, -0.12, 0.05]} s={[0.12, 0.06, 0.1]} />
          {detail && [-2, -1, 0, 1, 2].map((k) => <P key={k} g="box" c="#e7e5e4" p={[k * 0.02, -0.095, 0.1]} s={[0.014, 0.02, 0.01]} />)}
          {detail && <P g="box" c="#78716c" p={[0.05, 0.1, 0.1]} s={[0.006, 0.06, 0.006]} r={[0.3, 0, 0.5]} />}
        </>
      );
    case "horns":
      return (
        <>
          {face}
          <P g="box" c={skin} p={[0, 0.06, 0.13]} s={[0.17, 0.025, 0.05]} r={[0.15, 0, 0]} />
          {[-1, 1].map((sx) => (
            <group key={sx} position={[sx * 0.1, 0.12, 0]} rotation={[0, 0, -sx * 0.55]}>
              <P g="cyl" c={accent} p={[0, 0.04, 0]} s={[0.036, 0.09, 0.036]} />
              {detail && <P g="ring" c="#57534e" p={[0, 0.02, 0]} s={[0.037, 0.037, 0.08]} r={[Math.PI / 2, 0, 0]} />}
              <P g="cone" c={accent} p={[sx * 0.025, 0.14, -0.02]} s={[0.032, 0.13, 0.032]} r={[-0.4, 0, -sx * 0.5]} />
            </group>
          ))}
        </>
      );
    case "visor":
      return (
        <>
          <P g="box" c={body} s={[0.3, 0.3, 0.3]} o={{ metal: 0.85, rough: 0.3 }} />
          <P g="box" c={body} p={[0, 0.02, 0.15]} s={[0.24, 0.2, 0.04]} r={[0.12, 0, 0]} o={{ metal: 0.85, rough: 0.3 }} />
          <P g="box" c={glowEyes ?? "#111"} p={[0, 0.04, 0.173]} s={[0.22, 0.035, 0.01]} o={{ glow: glowEyes ? 2.5 : 0 }} />
          {detail && [-1, 0, 1].map((k) => <P key={k} g="box" c="#0a0a0a" p={[k * 0.05, -0.06, 0.172]} s={[0.012, 0.06, 0.01]} />)}
          <P g="box" c={accent} p={[0, 0.17, 0]} s={[0.04, 0.05, 0.3]} o={METAL} />
          {[-1, 1].map((sx) => (
            <group key={sx} position={[sx * 0.15, 0.13, 0]} rotation={[0, 0, -sx * 0.6]}>
              <P g="cyl" c={accent} p={[0, 0.03, 0]} s={[0.04, 0.07, 0.04]} />
              <P g="cone" c={accent} p={[sx * 0.02, 0.13, 0]} s={[0.036, 0.14, 0.036]} r={[0, 0, -sx * 0.45]} />
            </group>
          ))}
        </>
      );
    default:
      return face;
  }
}

function Human({ s, rig }: { s: Extract<FigureSpec, { kind: "human" }>; rig: Rig }) {
  const detail = useContext(FigureDetail);
  const armored = s.head === "helm" || s.head === "plume" || s.head === "visor" || s.head === "crown";
  const metal = armored ? { metal: 0.7, rough: 0.3 } : undefined;
  const mounted = !!s.mount;
  const lift = mounted ? 0.34 : 0;
  const shield = s.weapon === "shield" || s.weapon === "swordShield";
  const right: Weapon = s.weapon === "shield" ? "mace" : s.weapon === "swordShield" ? "sword" : s.weapon;
  const pants = s.accent === "#facc15" ? "#57534e" : "#44403c";
  const boot = armored ? s.body : LEATHER;
  const glove = armored ? s.body : LEATHER;
  const leg = (part: "legL" | "legR", x: number) => (
    <group ref={rig(part)} position={[x, 0.36, 0]}>
      <P g="box" c={armored ? s.body : pants} p={[0, -0.12, 0]} s={[0.12, 0.25, 0.13]} o={metal} />
      {armored && <P g="sphere" c={s.accent} p={[0, -0.2, 0.06]} s={[0.05, 0.04, 0.03]} o={METAL} />}
      <P g="box" c={boot} p={[0, -0.29, 0.02]} s={[0.13, 0.14, 0.17]} o={armored ? metal : { rough: 0.8 }} />
      <P g="box" c={armored ? s.accent : "#57341c"} p={[0, -0.225, 0.0]} s={[0.135, 0.025, 0.14]} o={armored ? METAL : undefined} />
    </group>
  );
  const arm = (side: -1 | 1) => (
    <group ref={rig(side < 0 ? "armL" : "armR")} position={[side * 0.25, 0.38, 0]}>
      {/* 어깨: 갑옷이면 견갑, 아니면 소매 주름 */}
      {armored ? (
        <>
          <P g="sphere" c={s.body} p={[side * 0.012, 0.01, 0]} s={[0.082, 0.06, 0.095]} o={metal} />
          <P g="ring" c={s.accent} p={[side * 0.012, -0.01, 0]} s={[0.078, 0.09, 0.18]} r={[Math.PI / 2, 0, 0]} o={METAL} />
        </>
      ) : (
        <P g="sphere" c={s.body} p={[0, -0.01, 0]} s={[0.065, 0.06, 0.07]} />
      )}
      <P g="box" c={s.body} p={[0, -0.1, 0]} s={[0.1, 0.2, 0.11]} o={metal} />
      <P g="box" c={armored ? s.body : s.skin} p={[0, -0.26, 0]} s={[0.088, 0.14, 0.096]} o={metal} />
      <P g="box" c={s.accent} p={[0, -0.27, 0]} s={[0.096, 0.05, 0.104]} o={armored ? METAL : { rough: 0.7 }} />
      <P g="sphere" c={glove} p={[0, -0.35, 0]} s={0.055} o={armored ? metal : { rough: 0.8 }} />
      {side < 0 && shield && <ShieldMesh body={s.body} accent={s.accent} detail={detail} />}
      {side > 0 && (
        <group position={[0, -0.35, 0]}>
          <WeaponMesh w={right} accent={s.accent} />
        </group>
      )}
    </group>
  );
  return (
    <group>
      {mounted && (
        <group>
          <P g="sphere" c={s.mount!} p={[0, 0.36, 0]} s={[0.2, 0.2, 0.4]} />
          {[-1, 1].flatMap((sx) =>
            [-1, 1].map((sz) => (
              <group key={`${sx}${sz}`}>
                <P g="cyl" c={s.mount!} p={[sx * 0.11, 0.15, sz * 0.24]} s={[0.04, 0.3, 0.04]} />
                <P g="cyl" c="#292524" p={[sx * 0.11, 0.015, sz * 0.24]} s={[0.046, 0.03, 0.046]} />
              </group>
            )),
          )}
          <group position={[0, 0.5, 0.34]} rotation={[0.6, 0, 0]}>
            <P g="cyl" c={s.mount!} p={[0, 0.08, 0]} s={[0.07, 0.24, 0.08]} />
            <P g="box" c={s.mount!} p={[0, 0.2, 0.06]} s={[0.11, 0.11, 0.22]} />
            <P g="box" c="#e5e7eb" p={[0, 0.27, -0.04]} s={[0.03, 0.12, 0.12]} />
            {/* 마면갑 + 고삐 */}
            <P g="box" c={s.accent} p={[0, 0.235, 0.1]} s={[0.115, 0.05, 0.14]} o={METAL} />
            {detail && <P g="ring" c={LEATHER} p={[0, 0.17, 0.14]} s={[0.065, 0.065, 0.1]} r={[0, Math.PI / 2, 0]} />}
          </group>
          <P g="cone" c="#e5e7eb" p={[0, 0.4, -0.42]} s={[0.05, 0.25, 0.05]} r={[-2.3, 0, 0]} />
          {/* 안장 + 마갑 천 */}
          <P g="box" c={LEATHER} p={[0, 0.56, 0]} s={[0.24, 0.05, 0.26]} />
          <P g="box" c={s.accent} p={[0, 0.44, 0]} s={[0.42, 0.18, 0.34]} />
          {detail && [-1, 1].map((sx) => <P key={sx} g="box" c={GOLD} p={[sx * 0.212, 0.38, 0]} s={[0.005, 0.03, 0.34]} o={METAL} />)}
        </group>
      )}
      <group position={[0, lift, 0]}>
        {!mounted && !s.robe && (
          <>
            {leg("legL", -0.09)}
            {leg("legR", 0.09)}
          </>
        )}
        {s.robe && (
          <>
            <P g="cone" c={s.body} p={[0, 0.3, 0]} s={[0.26, 0.62, 0.26]} />
            <P g="ring" c={s.accent} p={[0, 0.03, 0]} s={[0.245, 0.245, 0.25]} r={[Math.PI / 2, 0, 0]} o={{ metal: 0.5, rough: 0.4 }} />
            <P g="box" c={s.accent} p={[0, 0.2, 0.15]} s={[0.06, 0.34, 0.02]} r={[-0.38, 0, 0]} o={{ metal: 0.3 }} />
          </>
        )}
        <group ref={rig("torso")} position={[0, mounted ? 0.5 : 0.36, 0]}>
          {mounted && (
            <>
              <P g="box" c="#44403c" p={[-0.13, -0.05, 0.05]} s={[0.08, 0.2, 0.1]} r={[0, 0, 0.5]} />
              <P g="box" c="#44403c" p={[0.13, -0.05, 0.05]} s={[0.08, 0.2, 0.1]} r={[0, 0, -0.5]} />
            </>
          )}
          {/* 허리(좁게) + 가슴(넓게) → 역삼각형 실루엣 */}
          <P g="box" c={s.body} p={[0, 0.1, 0]} s={[0.32, 0.16, 0.22]} o={metal} />
          <P g="box" c={s.body} p={[0, 0.29, 0]} s={[0.4, 0.26, 0.25]} o={metal} />
          {/* 튜닉 자락(로브·기마가 아니면) */}
          {!s.robe && !mounted && <P g="taper" c={s.body} p={[0, -0.02, 0]} s={[0.2, 0.12, 0.15]} o={metal} />}
          {/* 벨트 + 버클 + 허리 주머니 */}
          <P g="box" c={LEATHER} p={[0, 0.035, 0]} s={[0.34, 0.05, 0.24]} />
          <P g="box" c={GOLD} p={[0, 0.035, 0.122]} s={[0.06, 0.045, 0.01]} o={METAL} />
          {detail && <P g="box" c={LEATHER} p={[0.12, -0.02, 0.1]} s={[0.07, 0.08, 0.04]} />}
          {armored ? (
            <>
              {/* 흉갑 판 + 가운데 문장 줄 */}
              <P g="box" c={s.body} p={[0, 0.29, 0.127]} s={[0.32, 0.22, 0.012]} o={{ metal: 0.85, rough: 0.22 }} />
              <P g="box" c={s.accent} p={[0, 0.28, 0.135]} s={[0.06, 0.2, 0.008]} o={METAL} />
              <P g="box" c={s.accent} p={[0, 0.32, 0.136]} s={[0.16, 0.035, 0.008]} o={METAL} />
              {detail && [-1, 1].flatMap((sx) => [0.2, 0.38].map((y) => <P key={`${sx}${y}`} g="sphere" c={STEEL} p={[sx * 0.14, y, 0.136]} s={0.01} o={METAL} />))}
            </>
          ) : (
            <>
              {/* V자 옷깃 + 가슴 끈 */}
              <P g="tip" c={s.accent} p={[0, 0.38, 0.125]} s={[0.07, 0.1, 0.004]} r={[0, 0, Math.PI]} />
              <P g="box" c={s.accent} p={[0, 0.24, 0.127]} s={[0.04, 0.2, 0.006]} />
              {detail && s.weapon === "bow" && <P g="box" c={LEATHER} p={[0, 0.27, 0.13]} s={[0.04, 0.46, 0.01]} r={[0, 0, 0.75]} />}
            </>
          )}
          <P g="cyl" c={s.skin} p={[0, 0.45, 0]} s={[0.055, 0.06, 0.055]} />
          {s.cape && (
            <>
              <P g="box" c={s.cape} p={[0, 0.25, -0.145]} s={[0.4, 0.34, 0.025]} r={[0.08, 0, 0]} />
              <P g="box" c={s.cape} p={[0, -0.02, -0.18]} s={[0.44, 0.3, 0.025]} r={[0.2, 0, 0]} />
              <P g="box" c={s.accent} p={[0, -0.16, -0.21]} s={[0.44, 0.025, 0.028]} r={[0.2, 0, 0]} />
              {[-1, 1].map((sx) => (
                <P key={sx} g="sphere" c={GOLD} p={[sx * 0.15, 0.4, 0.1]} s={0.026} o={METAL} />
              ))}
            </>
          )}
          {s.weapon === "bow" && detail && (
            // 등에 멘 화살통
            <group position={[0.1, 0.3, -0.16]} rotation={[0.2, 0, -0.35]}>
              <P g="cyl" c={LEATHER} s={[0.05, 0.3, 0.05]} />
              {[-1, 0, 1].map((k) => (
                <P key={k} g="box" c={s.accent} p={[k * 0.02, 0.18, 0]} s={[0.012, 0.06, 0.03]} />
              ))}
            </group>
          )}
          {s.wings &&
            [-1, 1].map((sx) => (
              <group key={sx} ref={sx < 0 ? rig("wingL") : rig("wingR")} position={[sx * 0.08, 0.32, -0.14]}>
                <P g="sphere" c={s.wings!} p={[sx * 0.2, 0.1, 0]} s={[0.2, 0.27, 0.015]} r={[0, 0, sx * -0.5]} o={{ alpha: 0.55, glow: 0.7 }} />
                <P g="sphere" c={s.wings!} p={[sx * 0.15, -0.1, 0]} s={[0.11, 0.15, 0.015]} r={[0, 0, sx * 0.4]} o={{ alpha: 0.5, glow: 0.7 }} />
                {detail && <P g="cyl" c="#ffffff" p={[sx * 0.18, 0.08, 0.01]} s={[0.004, 0.42, 0.004]} r={[0, 0, sx * -0.5]} o={{ glow: 1.2, alpha: 0.7 }} />}
              </group>
            ))}
          <group ref={rig("head")} position={[0, 0.6, 0]}>
            <HeadGear head={s.head} skin={s.skin} body={s.body} accent={s.accent} glowEyes={s.glowEyes} detail={detail} />
          </group>
          {arm(-1)}
          {arm(1)}
        </group>
      </group>
    </group>
  );
}

/* ── 네발짐승 ─────────────────────────────────────────────── */

function Beast({ s, rig }: { s: Extract<FigureSpec, { kind: "beast" }>; rig: Rig }) {
  const legH = s.long ? 0.14 : 0.24;
  const bodyY = legH + 0.2;
  return (
    <group>
      <group ref={rig("torso")} position={[0, bodyY, 0]}>
        <P g="sphere" c={s.fur} s={[0.3, 0.24, s.long ? 0.42 : 0.4]} />
        <P g="sphere" c={s.belly} p={[0, -0.08, 0.04]} s={[0.22, 0.15, 0.3]} />
        {s.shell && (
          <>
            <P g="sphere" c={s.shell} p={[0, 0.1, 0]} s={[0.36, 0.26, 0.44]} o={{ rough: 0.8 }} />
            {[-0.18, 0, 0.18].map((z) => (
              <P key={z} g="sphere" c="#365314" p={[0, 0.3, z]} s={[0.1, 0.05, 0.1]} />
            ))}
          </>
        )}
        <group ref={rig("head")} position={[0, 0.14, 0.36]}>
          <P g="sphere" c={s.fur} s={0.19} />
          {!s.trunk && <P g="box" c={s.belly} p={[0, -0.05, 0.15]} s={[0.12, 0.09, 0.12]} />}
          <P g="sphere" c={EYE} p={[-0.08, 0.05, 0.15]} s={0.03} />
          <P g="sphere" c={EYE} p={[0.08, 0.05, 0.15]} s={0.03} />
          <P g="sphere" c="#ffffff" p={[-0.072, 0.062, 0.172]} s={0.009} o={{ glow: 0.6 }} />
          <P g="sphere" c="#ffffff" p={[0.088, 0.062, 0.172]} s={0.009} o={{ glow: 0.6 }} />
          <P g="sphere" c="#1c1917" p={[0, -0.03, 0.22]} s={0.025} />
          {s.ears === "pointy" &&
            [-1, 1].map((sx) => <P key={sx} g="cone" c={s.fur} p={[sx * 0.1, 0.18, 0]} s={[0.06, 0.14, 0.04]} r={[0, 0, -sx * 0.2]} />)}
          {s.ears === "long" &&
            [-1, 1].map((sx) => <P key={sx} g="sphere" c={s.fur} p={[sx * 0.07, 0.27, -0.02]} s={[0.05, 0.18, 0.03]} r={[0, 0, -sx * 0.15]} />)}
          {s.ears === "round" && [-1, 1].map((sx) => <P key={sx} g="sphere" c={s.fur} p={[sx * 0.14, 0.15, -0.02]} s={[0.07, 0.07, 0.03]} />)}
          {s.antlers &&
            [-1, 1].map((sx) => (
              <group key={sx} position={[sx * 0.09, 0.16, -0.02]} rotation={[0, 0, -sx * 0.4]}>
                <P g="cyl" c="#d6c7a1" p={[0, 0.12, 0]} s={[0.018, 0.25, 0.018]} />
                <P g="cyl" c="#d6c7a1" p={[sx * 0.05, 0.18, 0]} s={[0.014, 0.12, 0.014]} r={[0, 0, -sx * 0.8]} />
                <P g="cyl" c="#d6c7a1" p={[-sx * 0.04, 0.2, 0]} s={[0.014, 0.1, 0.014]} r={[0, 0, sx * 0.7]} />
              </group>
            ))}
          {s.horn && <P g="cone" c="#fde68a" p={[0, 0.2, 0.1]} s={[0.03, 0.22, 0.03]} r={[0.6, 0, 0]} o={{ glow: 0.8, metal: 0.5 }} />}
          {s.tusks &&
            [-1, 1].map((sx) => <P key={sx} g="cone" c="#fffbeb" p={[sx * 0.09, -0.12, 0.16]} s={[0.025, 0.22, 0.025]} r={[2.2, 0, -sx * 0.25]} />)}
          {s.trunk && <P g="cyl" c={s.fur} p={[0, -0.15, 0.17]} s={[0.04, 0.26, 0.04]} r={[0.35, 0, 0]} />}
        </group>
        <group ref={rig("tail")} position={[0, 0.06, -0.38]}>
          {s.tail === "bushy" && <P g="sphere" c={s.fur} p={[0, 0.08, -0.1]} s={[0.07, 0.07, 0.17]} r={[0.6, 0, 0]} />}
          {s.tail === "short" && <P g="sphere" c={s.belly} p={[0, 0.03, -0.02]} s={0.06} />}
        </group>
      </group>
      {[-1, 1].map((sx) => (
        <group key={`f${sx}`} ref={sx < 0 ? rig("legL") : undefined} position={[sx * 0.15, legH, 0.2]}>
          <P g="cyl" c={s.fur} p={[0, -legH / 2, 0]} s={[0.055, legH, 0.055]} />
        </group>
      ))}
      {[-1, 1].map((sx) => (
        <group key={`b${sx}`} ref={sx < 0 ? rig("legR") : undefined} position={[sx * 0.15, legH, -0.2]}>
          <P g="cyl" c={s.fur} p={[0, -legH / 2, 0]} s={[0.055, legH, 0.055]} />
        </group>
      ))}
    </group>
  );
}

/* ── 기계 ─────────────────────────────────────────────────── */

function Robot({ s, rig }: { s: Extract<FigureSpec, { kind: "robot" }>; rig: Rig }) {
  const m = { metal: 0.85, rough: 0.3 };
  if (s.form === "mouse") {
    return (
      <group>
        <group ref={rig("torso")} position={[0, 0.2, 0]}>
          <P g="sphere" c={s.metal} s={[0.22, 0.17, 0.3]} o={m} />
          <group ref={rig("head")} position={[0, 0.02, 0.25]}>
            <P g="cone" c={s.metal} s={[0.12, 0.22, 0.12]} r={[Math.PI / 2, 0, 0]} o={m} />
            <P g="sphere" c={s.eye} p={[-0.06, 0.06, 0.03]} s={0.03} o={{ glow: 2 }} />
            <P g="sphere" c={s.eye} p={[0.06, 0.06, 0.03]} s={0.03} o={{ glow: 2 }} />
            {[-1, 1].map((sx) => (
              <P key={sx} g="cyl" c={s.accent} p={[sx * 0.1, 0.12, -0.04]} s={[0.07, 0.01, 0.07]} r={[Math.PI / 2, 0, 0]} o={m} />
            ))}
          </group>
          <group ref={rig("spin")} position={[0, 0.2, -0.05]}>
            <P g="cyl" c={s.accent} p={[0, -0.04, 0]} s={[0.02, 0.1, 0.02]} o={m} />
            <P g="torus" c={s.accent} p={[0.07, 0.03, 0]} s={0.05} r={[0, Math.PI / 2, 0]} o={m} />
            <P g="torus" c={s.accent} p={[-0.07, 0.03, 0]} s={0.05} r={[0, Math.PI / 2, 0]} o={m} />
          </group>
          <group ref={rig("tail")} position={[0, 0, -0.3]}>
            <P g="cyl" c={s.accent} p={[0, 0.05, -0.1]} s={[0.012, 0.25, 0.012]} r={[1.2, 0, 0]} />
          </group>
        </group>
        {[-1, 1].flatMap((sx) => [-1, 1].map((sz) => <P key={`${sx}${sz}`} g="cyl" c="#1f2937" p={[sx * 0.17, 0.05, sz * 0.15]} s={[0.05, 0.03, 0.05]} r={[0, 0, Math.PI / 2]} />))}
      </group>
    );
  }
  if (s.form === "tank") {
    return (
      <group>
        <group ref={rig("torso")} position={[0, 0.15, 0]}>
          <P g="box" c={s.metal} p={[0, 0.08, 0]} s={[0.5, 0.18, 0.62]} o={m} />
          {[-1, 1].map((sx) => (
            <P key={sx} g="box" c="#1f2937" p={[sx * 0.29, 0, 0]} s={[0.1, 0.16, 0.66]} />
          ))}
          <group ref={rig("head")} position={[0, 0.25, -0.02]}>
            <P g="cyl" c={s.accent} s={[0.18, 0.14, 0.18]} o={m} />
            <P g="cyl" c={s.metal} p={[0, 0.02, 0.28]} s={[0.04, 0.4, 0.04]} r={[Math.PI / 2, 0, 0]} o={m} />
            <P g="cyl" c="#292524" p={[-0.08, 0.2, -0.06]} s={[0.04, 0.25, 0.04]} />
            <P g="box" c={s.eye} p={[0, 0.03, 0.17]} s={[0.15, 0.03, 0.02]} o={{ glow: 2 }} />
          </group>
          <group ref={rig("spin")} position={[-0.08, 0.6, -0.08]}>
            <P g="sphere" c="#a8a29e" s={0.06} o={{ alpha: 0.6 }} />
            <P g="sphere" c="#d6d3d1" p={[0.04, 0.1, 0]} s={0.045} o={{ alpha: 0.5 }} />
          </group>
        </group>
      </group>
    );
  }
  const big = s.form === "golem" || s.form === "titan";
  const tw = big ? 0.48 : 0.36;
  return (
    <group>
      {[-1, 1].map((sx) => (
        <group key={sx} ref={sx < 0 ? rig("legL") : rig("legR")} position={[sx * 0.11, 0.36, 0]}>
          <P g="box" c={s.accent} p={[0, -0.18, 0]} s={[0.14, 0.36, 0.16]} o={m} />
        </group>
      ))}
      <group ref={rig("torso")} position={[0, 0.36, 0]}>
        <P g="box" c={s.metal} p={[0, 0.22, 0]} s={[tw, 0.42, 0.28]} o={m} />
        <P g="sphere" c={s.eye} p={[0, 0.24, 0.14]} s={big ? 0.07 : 0.05} o={{ glow: 2 }} />
        {s.form === "titan" &&
          [-1, 1].map((sx) => <P key={sx} g="sphere" c={s.accent} p={[sx * 0.3, 0.42, 0]} s={[0.13, 0.1, 0.15]} o={m} />)}
        <group ref={rig("head")} position={[0, 0.55, 0]}>
          {s.form === "golem" ? (
            <>
              <P g="box" c={s.metal} s={[0.24, 0.18, 0.22]} o={{ rough: 0.9 }} />
              <P g="sphere" c={s.eye} p={[0, 0.01, 0.11]} s={0.045} o={{ glow: 2.5 }} />
            </>
          ) : (
            <>
              <P g="box" c={s.metal} s={[0.26, 0.2, 0.22]} o={m} />
              <P g="box" c={s.eye} p={[0, 0.01, 0.112]} s={[0.18, 0.05, 0.01]} o={{ glow: 2.5 }} />
              <P g="cyl" c={s.accent} p={[0, 0.16, 0]} s={[0.01, 0.12, 0.01]} />
              <P g="sphere" c={s.eye} p={[0, 0.23, 0]} s={0.025} o={{ glow: 2 }} />
            </>
          )}
        </group>
        {[-1, 1].map((sx) => (
          <group key={sx} ref={sx < 0 ? rig("armL") : rig("armR")} position={[sx * (tw / 2 + 0.06), 0.38, 0]}>
            <P g="box" c={s.accent} p={[0, -0.16, 0]} s={[0.1, 0.32, 0.1]} o={m} />
            <P g={big ? "box" : "sphere"} c={s.metal} p={[0, -0.36, 0]} s={big ? [0.16, 0.14, 0.16] : 0.06} o={m} />
            {sx > 0 && s.form === "bot" && (
              <group position={[0, -0.36, 0]}>
                <WeaponMesh w="wrench" accent={s.accent} />
              </group>
            )}
            {sx > 0 && s.form === "smith" && (
              <group position={[0, -0.36, 0]}>
                <WeaponMesh w="hammer" accent="#57534e" />
              </group>
            )}
          </group>
        ))}
      </group>
    </group>
  );
}

/* ── 원소 ─────────────────────────────────────────────────── */

function Elemental({ s, rig }: { s: Extract<FigureSpec, { kind: "elemental" }>; rig: Rig }) {
  const eyes = (y: number, z: number, c = "#1c1917", g = 0) => (
    <>
      <P g="sphere" c={c} p={[-0.06, y, z]} s={0.03} o={{ glow: g }} />
      <P g="sphere" c={c} p={[0.06, y, z]} s={0.03} o={{ glow: g }} />
    </>
  );
  switch (s.form) {
    case "flame":
      return (
        <group ref={rig("torso")} position={[0, 0.05, 0]}>
          <P g="cone" c={s.color} p={[0, 0.3, 0]} s={[0.22, 0.6, 0.22]} o={{ glow: 1.2 }} />
          <P g="cone" c={s.core} p={[0, 0.25, 0.05]} s={[0.13, 0.4, 0.13]} o={{ glow: 1.5 }} />
          <group ref={rig("head")}>{eyes(0.25, 0.17)}</group>
          <group ref={rig("spin")}>
            {[0, 1, 2].map((i) => (
              <P key={i} g="cone" c={s.color} p={[Math.cos(i * 2.1) * 0.18, 0.5 + i * 0.05, Math.sin(i * 2.1) * 0.18]} s={[0.05, 0.16, 0.05]} o={{ glow: 1.5 }} />
            ))}
          </group>
        </group>
      );
    case "drop":
      return (
        <group ref={rig("torso")} position={[0, 0.05, 0]}>
          <P g="sphere" c={s.color} p={[0, 0.25, 0]} s={0.25} o={{ alpha: 0.75, glow: 0.3, rough: 0.1 }} />
          <P g="cone" c={s.color} p={[0, 0.58, 0]} s={[0.17, 0.32, 0.17]} o={{ alpha: 0.75, glow: 0.3, rough: 0.1 }} />
          <P g="sphere" c={s.core} p={[-0.08, 0.36, 0.14]} s={0.05} o={{ glow: 1 }} />
          <group ref={rig("head")}>{eyes(0.26, 0.23)}</group>
        </group>
      );
    case "tornado":
      return (
        <group ref={rig("torso")}>
          <group ref={rig("spin")}>
            {[0, 1, 2, 3, 4].map((i) => (
              <P key={i} g="torus" c={i % 2 ? s.color : s.core} p={[Math.sin(i) * 0.03, 0.12 + i * 0.16, 0]} s={[0.08 + i * 0.06, 0.08 + i * 0.06, 0.12]} r={[Math.PI / 2, 0, 0]} o={{ glow: 0.5, alpha: 0.85 }} />
            ))}
          </group>
          <group ref={rig("head")} position={[0, 0.55, 0.25]}>
            {eyes(0, 0, "#0e7490", 1)}
          </group>
        </group>
      );
    case "lava":
      return (
        <group>
          {[-1, 1].map((sx) => (
            <group key={sx} ref={sx < 0 ? rig("legL") : rig("legR")} position={[sx * 0.13, 0.3, 0]}>
              <P g="ico" c={s.color} p={[0, -0.15, 0]} s={[0.12, 0.17, 0.12]} o={{ rough: 0.95 }} />
            </group>
          ))}
          <group ref={rig("torso")} position={[0, 0.3, 0]}>
            <P g="ico" c={s.color} p={[0, 0.26, 0]} s={[0.3, 0.3, 0.24]} o={{ rough: 0.95 }} />
            <P g="box" c={s.core} p={[0, 0.26, 0.2]} s={[0.04, 0.32, 0.04]} r={[0, 0, 0.4]} o={{ glow: 2.5 }} />
            <P g="box" c={s.core} p={[0.08, 0.18, 0.19]} s={[0.03, 0.18, 0.03]} r={[0, 0, -0.6]} o={{ glow: 2.5 }} />
            <group ref={rig("head")} position={[0, 0.62, 0]}>
              <P g="ico" c={s.color} s={0.15} o={{ rough: 0.95 }} />
              {eyes(0.02, 0.12, s.core, 3)}
            </group>
            {[-1, 1].map((sx) => (
              <group key={sx} ref={sx < 0 ? rig("armL") : rig("armR")} position={[sx * 0.34, 0.38, 0]}>
                <P g="ico" c={s.color} p={[0, -0.2, 0]} s={[0.12, 0.2, 0.12]} o={{ rough: 0.95 }} />
                <P g="ico" c={s.core} p={[0, -0.42, 0]} s={0.09} o={{ glow: 2 }} />
              </group>
            ))}
          </group>
        </group>
      );
    case "storm":
      return (
        <group ref={rig("torso")} position={[0, 0.2, 0]}>
          {[
            [0, 0.45, 0, 0.24],
            [-0.2, 0.4, 0, 0.17],
            [0.2, 0.42, 0, 0.18],
            [0, 0.58, -0.05, 0.16],
          ].map(([x, y, z, r], i) => (
            <P key={i} g="sphere" c={s.color} p={[x, y, z]} s={r} o={{ rough: 0.9 }} />
          ))}
          <group ref={rig("head")} position={[0, 0.45, 0.22]}>
            {eyes(0, 0, s.core, 2.5)}
          </group>
          <group ref={rig("spin")}>
            <P g="box" c={s.core} p={[0.02, 0.15, 0.05]} s={[0.04, 0.22, 0.02]} r={[0, 0, 0.5]} o={{ glow: 3 }} />
            <P g="box" c={s.core} p={[-0.03, -0.02, 0.05]} s={[0.04, 0.2, 0.02]} r={[0, 0, -0.5]} o={{ glow: 3 }} />
          </group>
        </group>
      );
    default:
      return (
        <group ref={rig("torso")} position={[0, 0.55, 0]}>
          <group ref={rig("spin")}>
            <P g="ico" c={s.color} s={0.26} o={{ glow: 1.6, metal: 0.3, rough: 0.2 }} />
            <P g="torus" c={s.core} s={[0.38, 0.38, 0.08]} r={[1.2, 0, 0]} o={{ glow: 2 }} />
            <P g="torus" c={s.color} s={[0.45, 0.45, 0.06]} r={[0.3, 1, 0]} o={{ glow: 1.5 }} />
          </group>
          <group ref={rig("head")} position={[0, 0.02, 0.24]}>
            {eyes(0, 0, "#78350f")}
          </group>
        </group>
      );
  }
}

/* ── 망령 ─────────────────────────────────────────────────── */

function Wraith({ s, rig }: { s: Extract<FigureSpec, { kind: "wraith" }>; rig: Rig }) {
  return (
    <group ref={rig("torso")} position={[0, 0.12, 0]}>
      <P g="cone" c={s.cloak} p={[0, 0.32, 0]} s={[0.28, 0.66, 0.28]} r={[Math.PI, 0, 0]} o={{ alpha: 0.85 }} />
      <P g="sphere" c={s.eye} p={[0, 0.08, 0]} s={[0.22, 0.1, 0.22]} o={{ glow: 1, alpha: 0.35 }} />
      <group ref={rig("head")} position={[0, 0.7, 0]}>
        <P g="sphere" c={s.cloak} s={0.18} o={{ alpha: 0.9 }} />
        <P g="sphere" c="#020617" p={[0, -0.01, 0.07]} s={[0.13, 0.13, 0.12]} />
        <P g="sphere" c={s.eye} p={[-0.05, 0, 0.17]} s={0.03} o={{ glow: 3 }} />
        <P g="sphere" c={s.eye} p={[0.05, 0, 0.17]} s={0.03} o={{ glow: 3 }} />
      </group>
      {[-1, 1].map((sx) => (
        <group key={sx} ref={sx < 0 ? rig("armL") : rig("armR")} position={[sx * 0.2, 0.5, 0.02]}>
          <P g="cone" c={s.cloak} p={[0, -0.14, 0.05]} s={[0.06, 0.3, 0.06]} r={[Math.PI - 0.3, 0, 0]} o={{ alpha: 0.85 }} />
        </group>
      ))}
    </group>
  );
}

/* ── 새 ───────────────────────────────────────────────────── */

function Bird({ s, rig }: { s: Extract<FigureSpec, { kind: "bird" }>; rig: Rig }) {
  return (
    <group>
      {[-1, 1].map((sx) => (
        <P key={sx} g="cyl" c={s.beak} p={[sx * 0.06, 0.08, 0]} s={[0.015, 0.16, 0.015]} />
      ))}
      <group ref={rig("torso")} position={[0, 0.3, 0]}>
        <P g="sphere" c={s.color} s={[0.17, 0.18, 0.24]} r={[-0.3, 0, 0]} />
        <group ref={rig("head")} position={[0, 0.2, 0.12]}>
          <P g="sphere" c={s.color} s={0.12} />
          <P g="cone" c={s.beak} p={[0, -0.01, 0.15]} s={[0.04, 0.12, 0.04]} r={[Math.PI / 2, 0, 0]} />
          <P g="sphere" c="#ef4444" p={[-0.06, 0.03, 0.08]} s={0.022} o={{ glow: 2 }} />
          <P g="sphere" c="#ef4444" p={[0.06, 0.03, 0.08]} s={0.022} o={{ glow: 2 }} />
        </group>
        {[-1, 1].map((sx) => (
          <group key={sx} ref={sx < 0 ? rig("wingL") : rig("wingR")} position={[sx * 0.14, 0.05, 0]}>
            <P g="box" c={s.color} p={[sx * 0.15, 0, -0.03]} s={[0.3, 0.025, 0.2]} />
          </group>
        ))}
        <P g="box" c={s.color} p={[0, -0.05, -0.25]} s={[0.12, 0.02, 0.18]} r={[0.4, 0, 0]} />
      </group>
    </group>
  );
}


/* ── 작은 생물·식물 ─────────────────────────────────────── */

function Critter({ s, rig }: { s: Extract<FigureSpec, { kind: "critter" }>; rig: Rig }) {
  const eyes = (y: number, z: number, x = 0.06, c = EYE, glow = 0) => (
    <>
      <P g="sphere" c={c} p={[-x, y, z]} s={0.028} o={{ glow }} />
      <P g="sphere" c={c} p={[x, y, z]} s={0.028} o={{ glow }} />
    </>
  );
  switch (s.form) {
    case "crab":
      return (
        <group ref={rig("torso")} position={[0, 0.16, 0]}>
          <P g="sphere" c={s.color} s={[0.3, 0.13, 0.22]} o={{ rough: 0.4 }} />
          <group ref={rig("head")}>
            {[-1, 1].map((sx) => (
              <group key={sx}>
                <P g="cyl" c={s.color} p={[sx * 0.07, 0.15, 0.12]} s={[0.012, 0.12, 0.012]} />
                <P g="sphere" c={EYE} p={[sx * 0.07, 0.22, 0.12]} s={0.03} />
              </group>
            ))}
          </group>
          {[-1, 1].map((sx) => (
            <group key={sx} ref={sx < 0 ? rig("armL") : rig("armR")} position={[sx * 0.26, 0.04, 0.12]}>
              <P g="sphere" c={s.color} p={[sx * 0.06, 0.06, 0.08]} s={[0.1, 0.07, 0.08]} />
              <P g="cone" c={s.accent} p={[sx * 0.06, 0.1, 0.17]} s={[0.04, 0.1, 0.03]} r={[1.3, 0, 0]} />
            </group>
          ))}
          {[-1, 1].flatMap((sx) => [-0.08, 0, 0.08].map((z) => <P key={`${sx}${z}`} g="cyl" c={s.color} p={[sx * 0.27, -0.08, z]} s={[0.014, 0.16, 0.014]} r={[0, 0, sx * 0.7]} />))}
        </group>
      );
    case "fish":
    case "shark": {
      const shark = s.form === "shark";
      return (
        <group ref={rig("torso")} position={[0, 0.38, 0]}>
          <P g="sphere" c={s.color} s={shark ? [0.17, 0.2, 0.45] : [0.12, 0.16, 0.24]} />
          <P g="sphere" c={s.accent} p={[0, -0.06, 0.03]} s={shark ? [0.13, 0.12, 0.38] : [0.09, 0.1, 0.18]} />
          <group ref={rig("head")} position={[0, 0, shark ? 0.3 : 0.15]}>
            {eyes(0.05, 0.08, shark ? 0.1 : 0.07)}
            {shark && <P g="box" c="#fafafa" p={[0, -0.07, 0.1]} s={[0.12, 0.02, 0.04]} />}
          </group>
          {shark && <P g="cone" c={s.color} p={[0, 0.25, -0.02]} s={[0.04, 0.2, 0.14]} r={[-0.3, 0, 0]} />}
          <group ref={rig("tail")} position={[0, 0, shark ? -0.42 : -0.22]}>
            <P g="cone" c={s.color} p={[0, 0, -0.06]} s={[0.03, 0.18, 0.2]} r={[Math.PI / 2, 0, 0]} />
          </group>
          {[-1, 1].map((sx) => (
            <group key={sx} ref={sx < 0 ? rig("wingL") : rig("wingR")} position={[sx * (shark ? 0.15 : 0.1), -0.06, 0.05]}>
              <P g="cone" c={s.accent} p={[sx * 0.06, 0, 0]} s={[0.05, 0.12, 0.02]} r={[0, 0, sx * -1.2]} />
            </group>
          ))}
        </group>
      );
    }
    case "octopus": {
      const big = (s.size ?? 1) > 1.1;
      return (
        <group ref={rig("torso")} position={[0, 0.12, 0]}>
          <group ref={rig("head")} position={[0, 0.4, 0]}>
            <P g="sphere" c={s.color} s={[0.24, 0.28, 0.24]} o={{ rough: 0.35 }} />
            {eyes(-0.02, 0.21, 0.08, big ? "#fde047" : EYE, big ? 2 : 0)}
          </group>
          <group ref={rig("spin")}>
            {Array.from({ length: 6 }, (_, i) => {
              const a = (i / 6) * Math.PI * 2;
              return <P key={i} g="cone" c={s.color} p={[Math.cos(a) * 0.17, 0.08, Math.sin(a) * 0.17]} s={[0.05, 0.36, 0.05]} r={[Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9]} />;
            })}
          </group>
        </group>
      );
    }
    case "eel":
      return (
        <group ref={rig("torso")}>
          <group ref={rig("spin")}>
            {Array.from({ length: 6 }, (_, i) => (
              <P key={i} g="sphere" c={i % 2 ? s.color : s.accent} p={[Math.sin(i * 1.1) * 0.12, 0.12 + i * 0.1, Math.cos(i * 1.1) * 0.08]} s={0.09 - i * 0.004} o={{ glow: 0.3 }} />
            ))}
          </group>
          <group ref={rig("head")} position={[0, 0.72, 0.05]}>
            <P g="sphere" c={s.color} s={[0.1, 0.09, 0.13]} o={{ glow: 0.3 }} />
            {eyes(0.03, 0.1, 0.05, "#fde047", 2)}
          </group>
        </group>
      );
    case "sprout":
      return (
        <group ref={rig("torso")}>
          <P g="cyl" c="#78350f" p={[0, 0.06, 0]} s={[0.14, 0.12, 0.14]} />
          <P g="cyl" c={s.color} p={[0, 0.25, 0]} s={[0.025, 0.3, 0.025]} />
          <group ref={rig("head")} position={[0, 0.42, 0]}>
            <P g="sphere" c={s.accent} p={[-0.1, 0, 0]} s={[0.12, 0.04, 0.07]} r={[0, 0, 0.4]} />
            <P g="sphere" c={s.accent} p={[0.1, 0.02, 0]} s={[0.12, 0.04, 0.07]} r={[0, 0, -0.4]} />
            {eyes(-0.12, 0.08, 0.04)}
          </group>
        </group>
      );
    case "mushroom":
      return (
        <group ref={rig("torso")}>
          <P g="cyl" c="#fef3c7" p={[0, 0.18, 0]} s={[0.1, 0.36, 0.1]} />
          <group ref={rig("head")} position={[0, 0.4, 0]}>
            <P g="sphere" c={s.color} s={[0.28, 0.17, 0.28]} />
            {[0, 1, 2, 3, 4].map((i) => (
              <P key={i} g="sphere" c="#fafafa" p={[Math.cos(i * 1.3) * 0.17, 0.11, Math.sin(i * 1.3) * 0.17]} s={0.035} />
            ))}
          </group>
          {eyes(0.22, 0.1, 0.04)}
        </group>
      );
    case "tree": {
      const big = (s.size ?? 1) > 1.2;
      return (
        <group>
          {[-1, 1].map((sx) => (
            <group key={sx} ref={sx < 0 ? rig("legL") : rig("legR")} position={[sx * 0.1, 0.18, 0]}>
              <P g="cyl" c="#5b3a1a" p={[0, -0.09, 0]} s={[0.06, 0.2, 0.06]} r={[0, 0, sx * 0.3]} />
            </group>
          ))}
          <group ref={rig("torso")} position={[0, 0.18, 0]}>
            <P g="cyl" c="#6b4423" p={[0, 0.25, 0]} s={[0.14, 0.5, 0.14]} o={{ rough: 1 }} />
            {eyes(0.32, 0.13, 0.05, big ? "#bef264" : "#fde047", 2)}
            <group ref={rig("head")} position={[0, 0.62, 0]}>
              <P g="sphere" c={s.color} s={0.3} o={{ glow: big ? 0.25 : 0 }} />
              <P g="sphere" c={s.accent} p={[-0.2, -0.05, 0.05]} s={0.18} o={{ glow: big ? 0.25 : 0 }} />
              <P g="sphere" c={s.accent} p={[0.2, -0.03, 0]} s={0.18} o={{ glow: big ? 0.25 : 0 }} />
            </group>
            {[-1, 1].map((sx) => (
              <group key={sx} ref={sx < 0 ? rig("armL") : rig("armR")} position={[sx * 0.14, 0.38, 0]}>
                <P g="cyl" c="#6b4423" p={[sx * 0.1, -0.05, 0]} s={[0.035, 0.25, 0.035]} r={[0, 0, sx * 1.1]} />
              </group>
            ))}
          </group>
        </group>
      );
    }
    case "butterfly":
      return (
        <group ref={rig("torso")} position={[0, 0.45, 0]}>
          <P g="sphere" c="#3f3f46" s={[0.04, 0.16, 0.04]} />
          <group ref={rig("head")} position={[0, 0.16, 0]}>
            <P g="sphere" c={s.accent} s={0.07} />
            {eyes(0.01, 0.06, 0.03)}
          </group>
          {[-1, 1].map((sx) => (
            <group key={sx} ref={sx < 0 ? rig("wingL") : rig("wingR")}>
              <P g="sphere" c={s.color} p={[sx * 0.16, 0.06, 0]} s={[0.15, 0.13, 0.015]} o={{ glow: 0.5, alpha: 0.85 }} />
              <P g="sphere" c={s.accent} p={[sx * 0.12, -0.1, 0]} s={[0.09, 0.08, 0.015]} o={{ glow: 0.5, alpha: 0.85 }} />
            </group>
          ))}
        </group>
      );
    default:
      // moon
      return (
        <group ref={rig("torso")} position={[0, 0.55, 0]}>
          <group ref={rig("spin")}>
            <mesh geometry={GEO.torus} material={mat(s.color, { glow: 1.6 })} scale={[0.28, 0.28, 0.5]} rotation={[0, 0, 0.6]} />
          </group>
          <group ref={rig("head")} position={[0.12, 0.02, 0.12]}>
            {eyes(0, 0, 0.04, "#1e3a8a")}
          </group>
          {[0, 1, 2].map((i) => (
            <P key={i} g="oct" c={s.accent} p={[Math.cos(i * 2.1) * 0.38, Math.sin(i * 2.1) * 0.2, 0]} s={0.03} o={{ glow: 2 }} />
          ))}
        </group>
      );
  }
}

/* ── 용 ───────────────────────────────────────────────────── */

function Dragon({ s, rig }: { s: Extract<FigureSpec, { kind: "dragon" }>; rig: Rig }) {
  const low = s.form === "lizard";
  const legH = low ? 0.1 : 0.2;
  const by = legH + 0.2;
  const wingSpan = s.form === "bat" ? 0.62 : s.form === "whelp" ? 0.3 : s.form === "lizard" ? 0 : 0.5;
  return (
    <group>
      {s.form === "whelp" && <P g="sphere" c="#f5f5f4" p={[0, 0.1, 0]} s={[0.26, 0.14, 0.26]} />}
      <group ref={rig("torso")} position={[0, by, 0]}>
        <P g="sphere" c={s.skin} s={[0.24, 0.22, low ? 0.42 : 0.32]} o={{ rough: 0.45, metal: 0.2 }} />
        <P g="sphere" c={s.belly} p={[0, -0.07, 0.07]} s={[0.17, 0.15, 0.24]} />
        {s.form === "wyrm" && [-0.15, 0, 0.15].map((z) => <P key={z} g="cone" c={s.belly} p={[0, 0.22, z]} s={[0.05, 0.1, 0.05]} />)}
        <group ref={rig("head")} position={[0, low ? 0.08 : 0.24, low ? 0.4 : 0.3]}>
          {!low && <P g="cyl" c={s.skin} p={[0, -0.08, -0.06]} s={[0.08, 0.22, 0.08]} r={[0.6, 0, 0]} />}
          <P g="box" c={s.skin} p={[0, 0.04, 0.04]} s={[0.2, 0.17, 0.2]} o={{ rough: 0.45, metal: 0.2 }} />
          <P g="box" c={s.skin} p={[0, 0.0, 0.17]} s={[0.15, 0.1, 0.16]} />
          <P g="box" c={s.belly} p={[0, -0.05, 0.17]} s={[0.13, 0.03, 0.15]} />
          <P g="sphere" c="#fde047" p={[-0.08, 0.08, 0.12]} s={0.03} o={{ glow: 2 }} />
          <P g="sphere" c="#fde047" p={[0.08, 0.08, 0.12]} s={0.03} o={{ glow: 2 }} />
          {s.form !== "whelp" &&
            [-1, 1].map((sx) => (
              <P key={sx} g="cone" c={s.form === "elder" ? "#fde68a" : "#e7e5e4"} p={[sx * 0.07, 0.17, -0.06]} s={[0.03, s.form === "elder" ? 0.22 : 0.13, 0.03]} r={[-0.6, 0, -sx * 0.25]} />
            ))}
          {(s.form === "drake" || s.form === "lizard") && <P g="sphere" c="#fb923c" p={[0, -0.02, 0.28]} s={0.05} o={{ glow: 3 }} />}
        </group>
        {wingSpan > 0 &&
          [-1, 1].map((sx) => (
            <group key={sx} ref={sx < 0 ? rig("wingL") : rig("wingR")} position={[sx * 0.14, 0.14, -0.02]}>
              <P g="cone" c={s.wing} p={[sx * wingSpan * 0.5, 0.06, -0.06]} s={[wingSpan * 0.5, 0.02, 0.26]} r={[0, 0, sx * -Math.PI / 2]} o={{ alpha: s.form === "bat" ? 0.9 : 1 }} />
              <P g="cyl" c={s.skin} p={[sx * wingSpan * 0.5, 0.08, 0.04]} s={[0.018, wingSpan, 0.018]} r={[0, 0, Math.PI / 2]} />
            </group>
          ))}
        <group ref={rig("tail")} position={[0, -0.02, low ? -0.38 : -0.28]}>
          <P g="cone" c={s.skin} p={[0, 0, -0.15]} s={[0.08, 0.36, 0.08]} r={[-Math.PI / 2 - 0.25, 0, 0]} />
          {s.form === "lizard" && <P g="cone" c="#fb923c" p={[0, 0.12, -0.32]} s={[0.06, 0.16, 0.06]} o={{ glow: 2.5 }} />}
        </group>
      </group>
      {[-1, 1].flatMap((sx) =>
        [-1, 1].map((sz) => (
          <group key={`${sx}${sz}`} ref={sz > 0 ? (sx < 0 ? rig("legL") : undefined) : sx < 0 ? rig("legR") : undefined} position={[sx * 0.14, legH, sz * (low ? 0.22 : 0.15)]}>
            <P g="cyl" c={s.skin} p={[0, -legH / 2, 0]} s={[0.05, legH, 0.05]} />
          </group>
        )),
      )}
    </group>
  );
}

/* ── 공개 컴포넌트 ───────────────────────────────────────── */

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return (Math.abs(h) % 1000) / 1000;
}

function FigureImpl({ defId, uid, golden, actRef, spec: specOverride }: { defId: string; uid: string; golden: boolean; actRef: MutableRefObject<FigureAct>; spec?: FigureSpec }) {
  const spec = specOverride ?? FIGURES[defId] ?? FIGURES.n_kid;
  const nodes = useRef<Partial<Record<Part, THREE.Group | null>>>({});
  const rig = useMemo<Rig>(() => (part) => (node) => void (nodes.current[part] = node), []);
  const phase = hash(uid) * 10;
  const sparkle = useRef<THREE.Group>(null);
  const size = Math.min(1.2, "size" in spec && spec.size ? spec.size : 1) * (golden ? 1.12 : 1);
  const kind = spec.kind;

  useFrame(() => {
    const t = performance.now() / 1000 + phase;
    const { swing, hit } = actRef.current;
    const walking = actRef.current.walk ?? 0;
    const up = Math.max(0, -swing);
    const down = Math.max(0, swing);
    const breathe = Math.sin(t * 2.2);
    const root = nodes.current.root;
    if (root) {
      const float = kind === "wraith" || kind === "elemental" ? 0.06 + Math.sin(t * 1.8) * 0.05 : 0;
      root.position.y = float + (kind === "human" || kind === "robot" ? 0 : Math.abs(breathe) * 0.01);
      root.rotation.x = -hit * 0.45 + (kind === "beast" || kind === "dragon" ? down * 0.25 - up * 0.2 : 0);
      root.rotation.z = hit * 0.18 * Math.sin(t * 30);
    }
    const torso = nodes.current.torso;
    if (torso) {
      torso.scale.y = 1 + breathe * 0.02;
      if (kind === "human" || kind === "robot") torso.rotation.x = down * 0.3 - up * 0.15;
      if (kind === "elemental") torso.scale.setScalar(1 + down * 0.25 + breathe * 0.03);
    }
    const head = nodes.current.head;
    if (head) {
      head.rotation.y = Math.sin(t * 0.7) * 0.25;
      head.rotation.x = (kind === "beast" || kind === "dragon" || kind === "bird" ? down * 0.5 - up * 0.4 : 0) + Math.sin(t * 1.3) * 0.05;
      if (kind === "beast" || kind === "dragon") head.position.z = (head.userData.z0 ??= head.position.z) + down * 0.12;
    }
    // 무기 팔: 예비 동작에서 높이 치켜들고, 내려치기에서 앞으로 휘두름
    const armR = nodes.current.armR;
    if (armR) armR.rotation.x = -0.1 - up * 2.6 + down * 1.3 + Math.sin(t * 2) * 0.05;
    const armL = nodes.current.armL;
    if (armL) armL.rotation.x = -0.15 - up * 0.6 - down * 0.5 + Math.sin(t * 2 + 1) * 0.05;
    const walk = Math.sin(t * (walking > 0.05 ? 13 : 9)) * Math.max(Math.abs(swing) > 0.05 ? 0.4 : 0, walking * 0.7);
    if (root && walking > 0.05) root.position.y += Math.abs(Math.sin(t * 13)) * 0.05 * walking;
    if (walking > 0.05) {
      const swingArm = Math.sin(t * 13) * 0.6 * walking;
      if (nodes.current.armL) nodes.current.armL.rotation.x += swingArm;
      if (nodes.current.armR && Math.abs(swing) < 0.05) nodes.current.armR.rotation.x -= swingArm;
    }
    if (nodes.current.legL) nodes.current.legL.rotation.x = walk;
    if (nodes.current.legR) nodes.current.legR.rotation.x = -walk;
    const flap = Math.sin(t * (Math.abs(swing) > 0.05 ? 18 : 4)) * (Math.abs(swing) > 0.05 ? 0.7 : 0.18);
    if (nodes.current.wingL) nodes.current.wingL.rotation.z = 0.25 + flap;
    if (nodes.current.wingR) nodes.current.wingR.rotation.z = -0.25 - flap;
    if (nodes.current.tail) nodes.current.tail.rotation.y = Math.sin(t * 3) * 0.35;
    if (nodes.current.spin) nodes.current.spin.rotation.y = t * (2 + down * 10);
    if (sparkle.current) sparkle.current.rotation.y = t * 1.5;
  });

  let body: ReactNode;
  if (spec.kind === "human") body = <Human s={spec} rig={rig} />;
  else if (spec.kind === "beast") body = <Beast s={spec} rig={rig} />;
  else if (spec.kind === "robot") body = <Robot s={spec} rig={rig} />;
  else if (spec.kind === "elemental") body = <Elemental s={spec} rig={rig} />;
  else if (spec.kind === "wraith") body = <Wraith s={spec} rig={rig} />;
  else if (spec.kind === "bird") body = <Bird s={spec} rig={rig} />;
  else if (spec.kind === "critter") body = <Critter s={spec} rig={rig} />;
  else body = <Dragon s={spec} rig={rig} />;

  return (
    <group scale={size}>
      <group ref={rig("root")}>{body}</group>
      {golden && (
        <group ref={sparkle} position={[0, 0.6, 0]}>
          {[0, 1, 2, 3, 4].map((i) => (
            <P key={i} g="oct" c="#fde047" p={[Math.cos((i / 5) * Math.PI * 2) * 0.42, Math.sin(i * 1.7) * 0.25, Math.sin((i / 5) * Math.PI * 2) * 0.42]} s={0.035} o={{ glow: 2.5 }} />
          ))}
        </group>
      )}
    </group>
  );
}

/** 캐릭터 조립 트리는 크다 — 프롭(종류·uid·황금·스펙)이 그대로면 다시 그리지 않는다 */
const Figure = memo(FigureImpl);
export default Figure;
