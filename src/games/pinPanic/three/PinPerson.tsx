"use client";

import { useRef } from "react";
import * as THREE from "three";
import type { PersonLook } from "@/games/shared/three/SeatedPerson";
import VrmBody, { addCrouch, addWalk, setBone, BODY, BODY_DROP } from "@/games/shared/three/VrmBody";

/**
 * 볼링핀 옷을 입은 캐릭터 (룰북 §10). 프로필 캐릭터(VRM) 머리에 하얀 핀 모자(빨간 띠 두 줄)를 씌우고,
 * 달리기·점프(두 팔 번쩍)·대시(앞으로 숙여 미끄러짐)·휘청·공에 맞아 데굴데굴·환호를 뼈 회전으로 만든다.
 *
 * 매 프레임 `read()`로 위치·상태를 받아 React 다시 그리기 없이 움직인다.
 * VRM은 +Z가 앞 — 시뮬 방향각 a(x=cos a, z=sin a)는 rotation.y = π/2 − a.
 */

export type PinMode = "idle" | "run" | "jump" | "dash" | "stagger" | "down" | "cheer" | "sad";

export interface PinFrame {
  x: number;
  y: number;
  z: number;
  face: number;
  mode: PinMode;
  /** 달리는 빠르기 0~1 */
  speed: number;
  visible: boolean;
  /** 🛡️ 방패 */
  shield: boolean;
  /** 쓰러짐 0(서 있음)~1(누움) + 데굴데굴 굴러가는 각 */
  down: number;
  spin: number;
  /** 1인칭으로 보고 있는 내 몸 — 몸은 숨기고 발밑 고리만 */
  hidden: boolean;
}

export const HEAD_Y = 1.12;

const footGeo = new THREE.RingGeometry(0.3, 0.4, 32);
const shadowGeo = new THREE.CircleGeometry(0.36, 24);
const bubbleGeo = new THREE.SphereGeometry(0.72, 20, 14);

export default function PinPerson({ look, seed, color, lowDetail, read }: { look: PersonLook; seed: number; color: string; lowDetail: boolean; read: () => PinFrame }) {
  const root = useRef<THREE.Group>(null);
  const foot = useRef<THREE.Group>(null);
  const bubble = useRef<THREE.Mesh>(null);
  const anim = useRef({ phase: 0, modeAt: 0, mode: "idle" as PinMode });

  const pose = (o: Float32Array, t: number, dt: number) => {
    const f = read();
    const a = anim.current;
    if (f.mode !== a.mode) {
      a.mode = f.mode;
      a.modeAt = t;
    }
    const r = root.current;
    const g = foot.current;
    if (r) {
      r.visible = f.visible && !f.hidden;
      r.rotation.order = "YXZ";
      r.position.set(f.x, f.y + f.down * 0.25, f.z);
      r.rotation.y = Math.PI / 2 - f.face;
      // 맞으면 뒤로 넘어지며 데굴데굴
      r.rotation.x = -f.down * (Math.PI / 2);
      r.rotation.z = f.spin;
    }
    if (g) {
      g.visible = f.visible && f.mode !== "down";
      g.position.set(f.x, 0.012, f.z);
    }
    if (bubble.current) {
      bubble.current.visible = f.visible && f.shield && !f.hidden;
      bubble.current.position.set(f.x, f.y + 0.68, f.z);
      bubble.current.scale.setScalar(1 + Math.sin(t * 5) * 0.03);
    }
    setBone(o, "rightUpperArm", 0, 0, -1.15);
    setBone(o, "leftUpperArm", 0, 0, 1.15);
    switch (f.mode) {
      case "run": {
        a.phase += dt * (7 + f.speed * 7);
        addWalk(o, a.phase, 0.4 + f.speed * 0.6);
        o[BODY.spine] += 0.1 * f.speed;
        break;
      }
      case "jump":
        setBone(o, "rightUpperArm", -2.7, 0, -0.3);
        setBone(o, "leftUpperArm", -2.7, 0, 0.3);
        setBone(o, "rightUpperLeg", -0.9);
        setBone(o, "leftUpperLeg", -0.9);
        setBone(o, "rightLowerLeg", 1.4);
        setBone(o, "leftLowerLeg", 1.4);
        break;
      case "dash":
        addCrouch(o, 0.35);
        o[BODY.spine] += 0.55;
        setBone(o, "rightUpperArm", 0.6, 0, -0.6);
        setBone(o, "leftUpperArm", 0.6, 0, 0.6);
        break;
      case "stagger": {
        const w = Math.sin(t * 24);
        setBone(o, "rightUpperArm", -1.2 + w * 0.6, 0, -1.2);
        setBone(o, "leftUpperArm", -1.2 - w * 0.6, 0, 1.2);
        o[BODY.spine] -= 0.25;
        o[BODY.spine + 2] += w * 0.2;
        break;
      }
      case "down": {
        const w = Math.sin(t * 16);
        setBone(o, "rightUpperArm", -2.6 + w * 0.4, 0, -0.5);
        setBone(o, "leftUpperArm", -2.6 - w * 0.4, 0, 0.5);
        setBone(o, "rightUpperLeg", -0.4 - w * 0.3);
        setBone(o, "leftUpperLeg", -0.4 + w * 0.3);
        break;
      }
      case "cheer": {
        const w = Math.sin(t * 9);
        setBone(o, "rightUpperArm", -2.6 + w * 0.25, 0, -0.5);
        setBone(o, "leftUpperArm", -2.6 - w * 0.25, 0, 0.5);
        setBone(o, "rightLowerArm", -0.5);
        setBone(o, "leftLowerArm", -0.5);
        o[BODY_DROP] -= Math.max(0, Math.sin(t * 9)) * 0.06;
        break;
      }
      case "sad":
        o[BODY.head] += 0.45;
        o[BODY.spine] += 0.2;
        setBone(o, "rightUpperArm", 0, 0, -1.3);
        setBone(o, "leftUpperArm", 0, 0, 1.3);
        break;
      default:
        // 핀처럼 차렷 — 숨쉬듯 살짝 흔들
        o[BODY.spine + 2] += Math.sin(t * 2 + seed) * 0.03;
        break;
    }
  };

  const face = () => {
    const m = anim.current.mode;
    if (m === "down" || m === "stagger") return { surprised: 1 };
    if (m === "cheer") return { happy: 1 };
    if (m === "sad") return { sad: 0.8 };
    if (m === "dash") return { angry: 0.6 };
    return { happy: 0.25 };
  };

  return (
    <>
      <group ref={foot} visible={false}>
        <mesh geometry={shadowGeo} rotation-x={-Math.PI / 2}>
          <meshBasicMaterial color="#1a0f05" transparent opacity={0.3} depthWrite={false} />
        </mesh>
        <mesh geometry={footGeo} rotation-x={-Math.PI / 2} position-y={0.004}>
          <meshBasicMaterial color={color} transparent opacity={0.92} depthWrite={false} />
        </mesh>
      </group>
      <mesh ref={bubble} geometry={bubbleGeo} visible={false}>
        <meshStandardMaterial color="#7dd3fc" transparent opacity={0.22} emissive="#38bdf8" emissiveIntensity={0.5} depthWrite={false} />
      </mesh>
      <group ref={root} visible={false}>
        <VrmBody
          look={look}
          seed={seed}
          headY={HEAD_Y}
          pose={pose}
          face={face}
          lowDetail={lowDetail}
          follow={18}
          head={
            <group position={[0, -0.01, -0.01]}>
              {/* 볼링핀 모자: 하얀 핀 머리 + 빨간 띠 두 줄 + 자리 색 꼭지 */}
              <mesh position={[0, 0.06, 0]} scale={[1, 1.45, 1]}>
                <sphereGeometry args={[0.105, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62]} />
                <meshStandardMaterial color="#fbfaf6" roughness={0.35} />
              </mesh>
              {[0.0, 0.045].map((y) => (
                <mesh key={y} position={[0, y, 0]} rotation-x={Math.PI / 2}>
                  <torusGeometry args={[0.104 - y * 0.35, 0.011, 6, 24]} />
                  <meshStandardMaterial color="#dc2626" roughness={0.4} />
                </mesh>
              ))}
              <mesh position={[0, 0.2, 0]}>
                <sphereGeometry args={[0.03, 10, 8]} />
                <meshStandardMaterial color={color} roughness={0.6} />
              </mesh>
            </group>
          }
          fallback={
            <mesh position={[0, 0.6, 0]} scale={[0.3, 0.62, 0.3]}>
              <sphereGeometry args={[1, 14, 10]} />
              <meshBasicMaterial color={color} transparent opacity={0.45} />
            </mesh>
          }
        />
      </group>
    </>
  );
}
