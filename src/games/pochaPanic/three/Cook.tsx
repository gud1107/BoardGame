"use client";

import { useRef } from "react";
import * as THREE from "three";
import type { PersonLook } from "@/games/shared/three/SeatedPerson";
import VrmBody, { addCrouch, addWalk, setBone, BODY, BODY_DROP } from "@/games/shared/three/VrmBody";

/**
 * 포장마차 알바 캐릭터 (룰북 §11). 프로필 캐릭터(VRM)가 머리띠 + 앞치마를 두르고 뛴다.
 * 빈손 달리기 · 들고 걷기(두 팔 앞) · 🔪 칼질(오른팔 위아래) · 🧽 설거지(두 팔 문지르기) · 🧯 분사(두 팔 앞 흔들기) ·
 * 🎯 던지기 · 💨 돌진 · 휘청 · 환호 · 풀죽음을 뼈 회전으로 만든다.
 * 매 프레임 `read()`로 위치·상태를 받아 React 다시 그리기 없이 움직인다.
 * VRM은 +Z가 앞 — 시뮬 방향각 a(x=cos a, z=sin a)는 rotation.y = π/2 − a.
 */

export type CookMode = "idle" | "run" | "carry" | "chop" | "wash" | "spray" | "throw" | "dash" | "stagger" | "cheer" | "sad";

export interface CookFrame {
  x: number;
  z: number;
  face: number;
  mode: CookMode;
  speed: number;
  visible: boolean;
  /** 역할 빨리 하는 사람은 칼질이 빠르다 */
  fast: boolean;
}

export const HEAD_Y = 1.3;

const footGeo = new THREE.RingGeometry(0.34, 0.46, 32);
const shadowGeo = new THREE.CircleGeometry(0.42, 24);
const bandGeo = new THREE.TorusGeometry(0.15, 0.025, 8, 28);
const knotGeo = new THREE.SphereGeometry(0.04, 8, 6);
const apronGeo = new THREE.PlaneGeometry(0.34, 0.5);
const knifeGeo = new THREE.BoxGeometry(0.03, 0.02, 0.22);

export default function Cook({ look, seed, color, lowDetail, read }: { look: PersonLook; seed: number; color: string; lowDetail: boolean; read: () => CookFrame }) {
  const root = useRef<THREE.Group>(null);
  const foot = useRef<THREE.Group>(null);
  const knife = useRef<THREE.Mesh>(null);
  const anim = useRef({ phase: 0, modeAt: 0, mode: "idle" as CookMode });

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
      r.visible = f.visible;
      r.position.set(f.x, 0, f.z);
      r.rotation.y = Math.PI / 2 - f.face;
    }
    if (g) {
      g.visible = f.visible;
      g.position.set(f.x, 0.012, f.z);
    }
    if (knife.current) knife.current.visible = f.mode === "chop";
    setBone(o, "rightUpperArm", 0, 0, -0.18);
    setBone(o, "leftUpperArm", 0, 0, 0.18);
    switch (f.mode) {
      case "run": {
        a.phase += dt * (7 + f.speed * 7);
        addWalk(o, a.phase, 0.4 + f.speed * 0.6);
        o[BODY.spine] += 0.14 * f.speed;
        break;
      }
      case "carry": {
        if (f.speed > 0.08) {
          a.phase += dt * (6 + f.speed * 6);
          addWalk(o, a.phase, 0.3 + f.speed * 0.5);
        }
        setBone(o, "rightUpperArm", -1.2, 0, -0.3);
        setBone(o, "leftUpperArm", -1.2, 0, 0.3);
        setBone(o, "rightLowerArm", -0.45);
        setBone(o, "leftLowerArm", -0.45);
        o[BODY.spine] -= 0.04;
        break;
      }
      case "chop": {
        // 왼손은 재료를 누르고 오른팔은 탁탁 위아래
        const w = Math.sin((t - a.modeAt) * (f.fast ? 26 : 17));
        setBone(o, "leftUpperArm", -0.9, 0, 0.45);
        setBone(o, "leftLowerArm", -0.7);
        setBone(o, "rightUpperArm", -0.75 - Math.max(0, w) * 0.55, 0, -0.35);
        setBone(o, "rightLowerArm", -0.9 + Math.max(0, w) * 0.4);
        o[BODY.spine] += 0.22;
        o[BODY.head] += 0.25;
        break;
      }
      case "wash": {
        const w = Math.sin((t - a.modeAt) * 11);
        setBone(o, "rightUpperArm", -0.85 + w * 0.15, w * 0.3, -0.35);
        setBone(o, "leftUpperArm", -0.85 - w * 0.15, w * 0.3, 0.35);
        setBone(o, "rightLowerArm", -0.8);
        setBone(o, "leftLowerArm", -0.8);
        o[BODY.spine] += 0.3;
        o[BODY.head] += 0.2;
        break;
      }
      case "spray": {
        const w = Math.sin((t - a.modeAt) * 14);
        setBone(o, "rightUpperArm", -1.35, w * 0.25, -0.15);
        setBone(o, "leftUpperArm", -1.35, w * 0.25, 0.15);
        setBone(o, "rightLowerArm", -0.2);
        setBone(o, "leftLowerArm", -0.2);
        addCrouch(o, 0.1);
        o[BODY.spine] += 0.1;
        break;
      }
      case "throw": {
        const k = Math.min(1, (t - a.modeAt) * 6);
        setBone(o, "rightUpperArm", -2.4 + k * 1.7, 0, -0.25);
        o[BODY.spine] += -0.2 + k * 0.4;
        break;
      }
      case "dash":
        o[BODY.spine] += 0.55;
        setBone(o, "rightUpperArm", 0.9, 0, -0.3);
        setBone(o, "leftUpperArm", 0.9, 0, 0.3);
        setBone(o, "rightUpperLeg", -0.9);
        setBone(o, "leftUpperLeg", 0.5);
        setBone(o, "rightLowerLeg", 0.8);
        break;
      case "stagger": {
        const w = Math.sin(t * 22);
        setBone(o, "rightUpperArm", -1.3 + w * 0.6, 0, -1.2);
        setBone(o, "leftUpperArm", -1.3 - w * 0.6, 0, 1.2);
        o[BODY.spine] -= 0.25;
        o[BODY.spine + 2] += w * 0.25;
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
        addCrouch(o, 0.12);
        break;
      default:
        o[BODY.spine] += Math.sin(t * 2 + seed) * 0.03;
        break;
    }
  };

  const face = () => {
    const m = anim.current.mode;
    if (m === "stagger") return { surprised: 1 };
    if (m === "cheer") return { happy: 1 };
    if (m === "sad") return { sad: 0.8 };
    if (m === "chop" || m === "spray") return { angry: 0.35 };
    if (m === "dash" || m === "throw") return { angry: 0.4 };
    return { happy: 0.35 };
  };

  return (
    <>
      <group ref={foot} visible={false}>
        <mesh geometry={shadowGeo} rotation-x={-Math.PI / 2}>
          <meshBasicMaterial color="#05070c" transparent opacity={0.32} depthWrite={false} />
        </mesh>
        <mesh geometry={footGeo} rotation-x={-Math.PI / 2} position-y={0.004}>
          <meshBasicMaterial color={color} transparent opacity={0.9} depthWrite={false} />
        </mesh>
      </group>
      <group ref={root} visible={false}>
        {/* 앞치마 (몸 앞) + 칼 */}
        <mesh geometry={apronGeo} position={[0, 0.72, 0.17]}>
          <meshStandardMaterial color={color} roughness={0.8} side={THREE.DoubleSide} />
        </mesh>
        <mesh ref={knife} geometry={knifeGeo} position={[-0.22, 0.88, 0.42]} visible={false}>
          <meshStandardMaterial color="#e5e7eb" metalness={0.8} roughness={0.25} />
        </mesh>
        <VrmBody
          look={look}
          seed={seed}
          headY={HEAD_Y}
          pose={pose}
          face={face}
          lowDetail={lowDetail}
          follow={18}
          head={
            <group position={[0, 0.02, 0]}>
              <mesh geometry={bandGeo} rotation-x={Math.PI / 2} scale={[1.05, 1.15, 1]}>
                <meshStandardMaterial color="#f8fafc" roughness={0.7} />
              </mesh>
              <mesh geometry={knotGeo} position={[0, 0, -0.17]}>
                <meshStandardMaterial color={color} roughness={0.6} />
              </mesh>
            </group>
          }
          fallback={
            <mesh position={[0, 0.6, 0]} scale={[0.35, 0.65, 0.3]}>
              <sphereGeometry args={[1, 14, 10]} />
              <meshBasicMaterial color={color} transparent opacity={0.45} />
            </mesh>
          }
        />
      </group>
    </>
  );
}
