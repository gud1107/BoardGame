"use client";

import { useMemo, useRef, type ReactNode } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { BlobShadow } from "@/games/shared/three/sceneFx";
import { resolveLook } from "@/games/shared/three/SeatedPerson";
import VrmBody, { BODY, addCrouch, setBone, type BodyFace } from "@/games/shared/three/VrmBody";
import { roomCharacterOf, useRoomCharacters } from "@/lib/character/roomCharacters";
import { CLASSES, type ClassId } from "../content";
import { nowS, type AnchorHub, type StageFx } from "./stageFx";

/**
 * 영웅 = 플레이어가 고른 프로필 캐릭터(VRM) + 직업 장비(검·방패 / 쌍검 / 지팡이·고깔 / 메이스·후광)와 직업색 망토.
 * 이번 방의 🔦 횃불잡이는 왼손에 원정대 횃불을 든다 — 불꽃 크기가 곧 남은 횃불.
 */

export const HERO_HEAD = 1.32;
type V3 = [number, number, number];

const std = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...extra });
const M = {
  steel: std("#dfe7f0", { metalness: 0.85, roughness: 0.25, emissive: "#7d8ea0", emissiveIntensity: 0.18 }),
  gold: std("#e8b944", { metalness: 0.7, roughness: 0.3, emissive: "#6a4a00", emissiveIntensity: 0.35 }),
  wood: std("#5b3a1f", { roughness: 0.9 }),
  shield: std("#2f63b8", { metalness: 0.3, roughness: 0.45 }),
  pink: std("#f9a8d4", { metalness: 0.5, roughness: 0.3, emissive: "#a83274", emissiveIntensity: 0.4 }),
  orb: std("#ffb054", { emissive: "#ff7a1a", emissiveIntensity: 2.2 }),
  light: std("#fff6c8", { emissive: "#ffe27a", emissiveIntensity: 1.6 }),
  hat: std("#7a2f12", { roughness: 0.9 }),
  flameOut: new THREE.MeshBasicMaterial({ color: "#ff5a10", transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false }),
  flameMid: new THREE.MeshBasicMaterial({ color: "#ff9d1f", transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }),
  flameIn: new THREE.MeshBasicMaterial({ color: "#fff3b0", transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false }),
};
const CAPES: Record<ClassId, THREE.MeshStandardMaterial> = {
  knight: std("#2a5db0", { side: THREE.DoubleSide, roughness: 0.9 }),
  blade: std("#a8326f", { side: THREE.DoubleSide, roughness: 0.9 }),
  mage: std("#b0521a", { side: THREE.DoubleSide, roughness: 0.9 }),
  cleric: std("#e9edd8", { side: THREE.DoubleSide, roughness: 0.9 }),
};
const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 14),
  cone: new THREE.ConeGeometry(1, 1, 18),
  ball: new THREE.SphereGeometry(1, 16, 12),
  ico: new THREE.IcosahedronGeometry(1, 0),
  torus: new THREE.TorusGeometry(1, 0.1, 8, 32),
  // 아래가 둥글고 위로 뾰족한 불꽃 혀
  flame: new THREE.LatheGeometry([[0, 0], [0.55, 0.08], [0.92, 0.32], [1, 0.6], [0.8, 1.05], [0.45, 1.6], [0.16, 2.15], [0, 2.5]].map(([x, y]) => new THREE.Vector2(x, y)), 12),
  ring: new THREE.RingGeometry(0.4, 0.5, 40),
  aim: new THREE.RingGeometry(0.56, 0.66, 40),
  cape: (() => {
    const g = new THREE.PlaneGeometry(0.5, 0.92, 6, 8);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const k = (0.46 - y) / 0.92; // 위 0 → 아래 1
      const x = pos.getX(i) * (0.62 + k * 0.62);
      pos.setXYZ(i, x, y - 0.4, -0.13 - k * 0.12 + Math.abs(x) * 0.16 + Math.cos(x * 22) * 0.012 * k);
    }
    g.computeVertexNormals();
    return g;
  })(),
  hit: new THREE.CylinderGeometry(0.42, 0.42, 1.7, 10),
  body: new THREE.CapsuleGeometry(0.2, 0.85, 4, 10),
};

function P({ g, m, at = [0, 0, 0], s = 1, r = [0, 0, 0] }: { g: keyof typeof G; m: THREE.Material; at?: V3; s?: number | V3; r?: V3 }) {
  return <mesh geometry={G[g]} material={m} position={at} scale={s} rotation={r} />;
}

/** 무기(손잡이가 원점, +y로 뻗음). 진열대에서도 그대로 쓴다. */
export function Weapon({ cls }: { cls: ClassId }) {
  switch (cls) {
    case "knight":
      return (
        <group>
          <P g="cyl" m={M.wood} s={[0.018, 0.18, 0.018]} />
          <P g="box" m={M.gold} at={[0, 0.1, 0]} s={[0.2, 0.03, 0.045]} />
          <P g="box" m={M.steel} at={[0, 0.48, 0]} s={[0.065, 0.74, 0.014]} />
          <P g="cone" m={M.steel} at={[0, 0.89, 0]} s={[0.033, 0.09, 0.008]} />
        </group>
      );
    case "blade":
      return (
        <group>
          <P g="cyl" m={M.wood} s={[0.016, 0.14, 0.016]} />
          <P g="box" m={M.gold} at={[0, 0.08, 0]} s={[0.11, 0.022, 0.035]} />
          <P g="box" m={M.pink} at={[0, 0.33, 0]} s={[0.042, 0.48, 0.012]} />
          <P g="cone" m={M.pink} at={[0, 0.61, 0]} s={[0.022, 0.09, 0.007]} />
        </group>
      );
    case "mage":
      return (
        <group>
          <P g="cyl" m={M.wood} at={[0, 0.12, 0]} s={[0.02, 1.25, 0.02]} />
          <P g="torus" m={M.gold} at={[0, 0.83, 0]} s={0.1} />
          <P g="ico" m={M.orb} at={[0, 0.83, 0]} s={0.075} />
        </group>
      );
    case "cleric":
      return (
        <group>
          <P g="cyl" m={M.gold} at={[0, 0.16, 0]} s={[0.018, 0.62, 0.018]} />
          <P g="ball" m={M.light} at={[0, 0.52, 0]} s={0.075} />
          <P g="box" m={M.gold} at={[0, 0.66, 0]} s={[0.03, 0.16, 0.03]} />
          <P g="box" m={M.gold} at={[0, 0.68, 0]} s={[0.12, 0.03, 0.03]} />
        </group>
      );
  }
}
export function Shield() {
  return (
    <group>
      <P g="cyl" m={M.shield} s={[0.25, 0.035, 0.29]} r={[Math.PI / 2, 0, 0]} />
      <P g="torus" m={M.gold} at={[0, 0, 0.012]} s={[0.245, 0.285, 0.22]} />
      <P g="ball" m={M.gold} at={[0, 0, 0.03]} s={[0.07, 0.07, 0.035]} />
    </group>
  );
}

/** 타오르는 불꽃. `size` 0 = 꺼짐. 매 프레임 `size()`를 읽는다. */
export function Flame({ size, at = [0, 0, 0] }: { size: () => number; at?: V3 }) {
  const ref = useRef<THREE.Group>(null);
  const seed = useMemo(() => at[0] * 3.1 + at[2] * 7.7, [at]);
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const t = nowS() + seed;
    const k = size();
    g.visible = k > 0.02;
    const f = 1 + Math.sin(t * 13) * 0.1 + Math.sin(t * 23.7) * 0.07;
    g.scale.set(k * (1.05 - (f - 1) * 0.6), k * f, k * (1.05 - (f - 1) * 0.6));
    g.rotation.z = Math.sin(t * 5.3) * 0.08;
    // 옆 혀들은 서로 다른 박자로 날름거린다
    g.children.forEach((c, i) => {
      if (i < 3) return;
      const w = 0.7 + Math.sin(t * (7 + i) + i * 2.1) * 0.3;
      c.scale.y = 0.055 * w;
      c.rotation.z = (i === 3 ? 0.3 : i === 4 ? -0.32 : 0) + Math.sin(t * 6 + i) * 0.1;
    });
  });
  return (
    <group ref={ref} position={at}>
      <mesh geometry={G.flame} material={M.flameOut} scale={[0.075, 0.1, 0.075]} renderOrder={1} />
      <mesh geometry={G.flame} material={M.flameMid} scale={[0.054, 0.072, 0.054]} renderOrder={2} />
      <mesh geometry={G.flame} material={M.flameIn} scale={[0.032, 0.042, 0.032]} renderOrder={3} />
      <mesh geometry={G.flame} material={M.flameMid} position={[-0.035, 0.01, 0.01]} scale={[0.036, 0.055, 0.036]} renderOrder={2} />
      <mesh geometry={G.flame} material={M.flameMid} position={[0.036, 0.01, -0.01]} scale={[0.036, 0.055, 0.036]} renderOrder={2} />
    </group>
  );
}

export type HeroMood = "ready" | "walk" | "rest" | "relax" | "cheer" | "defeat";

export interface HeroProps {
  seat: number;
  name: string;
  cls: ClassId;
  color: string;
  at: V3;
  yaw: number;
  mood: HeroMood;
  down: boolean;
  low: boolean;
  /** 0..1, 횃불잡이만. */
  torch: number | null;
  shielded: boolean;
  me: boolean;
  targetable: boolean;
  onClick?: () => void;
  fx: StageFx;
  hub: AnchorHub;
  lowDetail: boolean;
}

const ease = (u: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, u)), 3);

export default function Hero(props: HeroProps) {
  const { seat, name, cls, color, at, yaw, torch, targetable, onClick, fx, hub, lowDetail, me, shielded, down } = props;
  const ref = `h${seat}`;
  const profile = useRoomCharacters((s) => roomCharacterOf(s.byName, name));
  const look = useMemo(() => resolveLook(seat, ["none"], profile), [seat, profile]);
  const root = useRef<THREE.Group>(null);
  const aim = useRef<THREE.Mesh>(null);
  const bubble = useRef<THREE.Mesh>(null);
  const mode = useRef<"idle" | "swing" | "cast" | "hurt" | "down" | "cheer" | "rest" | "sad">("idle");
  const seed = seat * 1.9 + 0.4;

  useFrame((_, raw) => {
    const g = root.current;
    if (!g) return;
    const dt = Math.min(raw, 0.05);
    const t = nowS();
    // 근접 공격은 노린 적 쪽으로 뛰어들었다가 돌아온다
    const sw = fx.since(ref, "swing");
    const k = sw < 0.62 ? Math.sin((sw / 0.62) * Math.PI) : 0;
    const to = k > 0 ? fx.aimOf(ref) : undefined;
    const hu = fx.since(ref, "hurt");
    const hit = hu < 0.35 ? 1 - hu / 0.35 : 0;
    const tx = at[0] + (to ? (to.x - at[0]) * 0.5 * k : 0) + Math.sin(hu * 55) * hit * 0.05;
    const tz = at[2] + (to ? (to.z + 1.2 - at[2]) * 0.62 * k : -k * 0.7) + hit * 0.18;
    g.position.set(tx, at[1], tz);
    let d = yaw - g.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    g.rotation.y += d * (1 - Math.exp(-8 * dt));
    if (aim.current) {
      const m = aim.current.material as THREE.MeshBasicMaterial;
      m.opacity = targetable ? 0.65 + Math.sin(t * 6) * 0.3 : 0;
    }
    if (bubble.current) {
      const gu = fx.since(ref, "guard");
      const flash = gu < 0.5 ? 1 - gu / 0.5 : 0;
      const m = bubble.current.material as THREE.MeshBasicMaterial;
      m.opacity = (shielded && !down ? 0.1 + Math.sin(t * 2.4 + seed) * 0.025 : 0) + flash * 0.35;
      bubble.current.visible = m.opacity > 0.01;
      bubble.current.scale.setScalar(1 + flash * 0.12);
    }
    fx.place(ref, g.position.x, at[1] + 0.95, g.position.z);
    hub.anchor(`n${seat}`, g.position.x, at[1] + (down ? 1.25 : 1.78), g.position.z);
  });

  const pose = (o: Float32Array, t: number) => {
    const m = props.mood;
    const breath = Math.sin(t * 2 + seed) * 0.02;
    const sw = fx.since(ref, "swing");
    const ca = fx.since(ref, "cast");
    const gu = fx.since(ref, "guard");
    const hu = fx.since(ref, "hurt");
    const ch = fx.since(ref, "cheer");
    const melee = cls === "knight" || cls === "blade";
    // 기본: 무기를 앞으로 세우고 살짝 낮춘 자세
    setBone(o, "rightUpperArm", -0.35, 0, -0.16);
    setBone(o, "rightLowerArm", -1.15);
    setBone(o, "leftUpperArm", torch !== null ? -0.75 : -0.35, 0, 0.18);
    setBone(o, "leftLowerArm", torch !== null ? -1.45 : -1.1);
    o[BODY.spine] += breath;
    mode.current = "idle";
    if (down) {
      mode.current = "down";
      addCrouch(o, 0.92);
      o[BODY.spine] += 0.6;
      o[BODY.head] += 0.5;
      return;
    }
    if (m === "defeat") {
      mode.current = "sad";
      addCrouch(o, 0.85);
      o[BODY.spine] += 0.4;
      o[BODY.head] += 0.45;
      return;
    }
    if (m === "rest") {
      // 모닥불 앞에 쪼그려 앉아 손을 쬔다
      mode.current = "rest";
      addCrouch(o, 0.95);
      setBone(o, "rightUpperArm", -1.25 + Math.sin(t * 1.3 + seed) * 0.05, 0, 0.1);
      setBone(o, "leftUpperArm", -1.25 - Math.sin(t * 1.3 + seed) * 0.05, 0, -0.1);
      setBone(o, "rightLowerArm", -0.3);
      setBone(o, "leftLowerArm", -0.3);
      o[BODY.head] += Math.sin(t * 0.7 + seed) * 0.08;
      return;
    }
    if (m === "cheer" || ch < 1.6) {
      mode.current = "cheer";
      setBone(o, "rightUpperArm", -2.75 + Math.sin(t * 7 + seed) * 0.12, 0, -0.2);
      setBone(o, "rightLowerArm", -0.25);
      o[BODY.head] -= 0.12;
      return;
    }
    if (m === "ready") {
      addCrouch(o, 0.12);
      setBone(o, "rightUpperArm", -0.45, 0, -0.16);
      setBone(o, "rightLowerArm", -1.15);
      setBone(o, "leftUpperArm", torch !== null ? -0.8 : -0.5, 0, 0.18);
      setBone(o, "leftLowerArm", torch !== null ? -1.45 : -1.1);
    } else {
      o[BODY.head + 1] += Math.sin(t * 0.6 + seed) * 0.25;
    }
    if (sw < 0.62) {
      mode.current = "swing";
      const up = ease(sw / 0.16);
      const cut = ease((sw - 0.2) / 0.12);
      setBone(o, "rightUpperArm", -0.45 - 2.2 * up * (1 - cut) - 0.35 * cut, 0, -0.2 + 0.45 * cut);
      setBone(o, "rightLowerArm", -1.15 + 0.85 * cut);
      if (cls === "blade" && torch === null) {
        setBone(o, "leftUpperArm", -0.4 - 1.6 * ease((sw - 0.1) / 0.14) * (1 - ease((sw - 0.32) / 0.12)), 0, 0.3);
        setBone(o, "leftLowerArm", -0.5);
      }
      o[BODY.spine] += 0.34 * cut - 0.12 * up * (1 - cut);
      setBone(o, "rightUpperLeg", -0.7);
      setBone(o, "rightLowerLeg", 0.8);
      setBone(o, "leftUpperLeg", 0.45);
    } else if (ca < 0.75) {
      mode.current = "cast";
      const k = ease(ca / 0.14) * (1 - ease((ca - 0.5) / 0.25));
      setBone(o, "rightUpperArm", -0.45 - (melee ? 1.9 : 1.55) * k, 0, -0.18);
      setBone(o, "rightLowerArm", -1.15 + 0.8 * k);
      o[BODY.head] -= 0.15 * k;
      o[BODY.spine] -= 0.08 * k;
    } else if (gu < 0.55) {
      const k = 1 - ease((gu - 0.3) / 0.25);
      addCrouch(o, 0.28 * k);
      setBone(o, "leftUpperArm", -1.15 * k - 0.4 * (1 - k), 0, -0.2 * k);
      setBone(o, "leftLowerArm", -1.35);
    }
    if (hu < 0.35) {
      mode.current = "hurt";
      const k = 1 - hu / 0.35;
      o[BODY.spine] -= 0.4 * k;
      o[BODY.head] -= 0.3 * k;
    }
  };
  const face = (t: number): BodyFace => {
    switch (mode.current) {
      case "swing":
        return { angry: 0.8 };
      case "cast":
        return { angry: 0.35 };
      case "hurt":
        return { surprised: 0.7, sad: 0.4 };
      case "down":
        return { sad: 0.8, shut: true };
      case "sad":
        return { sad: 0.9 };
      case "cheer":
        return { happy: 0.95 };
      case "rest":
        return { happy: 0.35 + Math.sin(t * 0.8) * 0.1 };
      default:
        return props.low ? { sad: 0.45 } : props.mood === "ready" ? { angry: 0.2 } : { happy: 0.15 };
    }
  };

  const torchLit = () => (torch === null || torch <= 0 ? 0 : 0.75 + torch * 0.95);
  const held = (node: ReactNode, tilt = 0) => <group rotation={[Math.PI / 2 - tilt, 0, 0]} position={[0, -0.075, 0.015]}>{node}</group>;
  const leftHand =
    torch !== null ? (
      held(
        <group>
          <P g="cyl" m={M.wood} at={[0, 0.12, 0]} s={[0.022, 0.46, 0.022]} />
          <P g="cyl" m={M.gold} at={[0, 0.35, 0]} s={[0.042, 0.07, 0.042]} />
          <Flame size={torchLit} at={[0, 0.38, 0]} />
        </group>,
        0.25,
      )
    ) : cls === "blade" ? (
      held(<Weapon cls="blade" />, 0.2)
    ) : cls === "knight" ? (
      <group position={[0.03, 0.02, 0.09]} rotation={[-Math.PI / 2 + 0.25, 0, Math.PI]}>
        <Shield />
      </group>
    ) : undefined;
  const hat =
    cls === "mage" ? (
      <group position={[0, 0.0, -0.015]} rotation={[-0.12, 0, 0]}>
        <P g="cyl" m={M.hat} s={[0.21, 0.014, 0.21]} />
        <P g="cone" m={M.hat} at={[0, 0.17, -0.01]} s={[0.125, 0.34, 0.125]} />
        <P g="cyl" m={M.gold} at={[0, 0.025, 0]} s={[0.122, 0.03, 0.122]} />
      </group>
    ) : cls === "cleric" ? (
      <P g="torus" m={M.light} at={[0, 0.13, 0]} s={[0.12, 0.12, 0.12]} r={[Math.PI / 2, 0, 0]} />
    ) : cls === "knight" ? (
      <group position={[0, -0.045, 0]}>
        <P g="torus" m={M.steel} s={[0.112, 0.125, 0.2]} r={[Math.PI / 2, 0, 0]} />
        <P g="box" m={CAPES.knight} at={[0, 0.1, -0.04]} s={[0.018, 0.09, 0.17]} />
      </group>
    ) : undefined;

  const click = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onClick?.();
  };
  return (
    <group ref={root} position={at} rotation-y={yaw}>
      <BlobShadow radius={0.5} />
      <mesh geometry={G.ring} rotation-x={-Math.PI / 2} position-y={0.02}>
        <meshBasicMaterial color={color} transparent opacity={me ? 0.95 : 0.55} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh ref={aim} geometry={G.aim} rotation-x={-Math.PI / 2} position-y={0.025}>
        <meshBasicMaterial color="#a3ff5c" transparent opacity={0} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh ref={bubble} position-y={0.85} visible={false}>
        <sphereGeometry args={[0.72, 20, 14]} />
        <meshBasicMaterial color="#7cc8ff" transparent opacity={0} depthWrite={false} toneMapped={false} />
      </mesh>
      <VrmBody
        look={look}
        seed={seat + 1}
        headY={HERO_HEAD}
        lowDetail={lowDetail}
        follow={18}
        pose={pose}
        face={face}
        out={down}
        head={hat}
        back={
          <group>
            <P g="cape" m={CAPES[cls]} at={[0, 0.04, 0]} />
            {cls === "knight" && torch !== null && (
              <group position={[0, -0.12, -0.27]} rotation={[0, Math.PI, 0]}>
                <Shield />
              </group>
            )}
          </group>
        }
        handR={held(<Weapon cls={cls} />, 0.2)}
        attach={leftHand ? { leftHand } : undefined}
        fallback={
          <mesh geometry={G.body} position-y={0.75}>
            <meshStandardMaterial color={CLASSES[cls].color} transparent opacity={0.35} depthWrite={false} />
          </mesh>
        }
      />
      {onClick && (
        <mesh geometry={G.hit} position-y={0.85} onClick={click} onPointerOver={() => (document.body.style.cursor = targetable ? "pointer" : "help")} onPointerOut={() => (document.body.style.cursor = "")}>
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}
