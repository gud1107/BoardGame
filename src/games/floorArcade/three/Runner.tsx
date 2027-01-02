"use client";

import { useRef } from "react";
import * as THREE from "three";
import type { PersonLook } from "@/games/shared/three/SeatedPerson";
import VrmBody, { addCrouch, addWalk, setBone, BODY, BODY_DROP } from "@/games/shared/three/VrmBody";

/**
 * 바닥 위의 캐릭터: 프로필 캐릭터(VRM)가 뛰고, 점프하고, 밀치고, 허우적거리며 떨어진다.
 * 매 프레임 `read()`로 위치·상태를 받아 React 다시 그리기 없이 움직인다.
 * VRM은 +Z가 앞 — 시뮬 방향각 a(x=cos a, z=sin a)는 rotation.y = π/2 − a.
 */

export type RunnerMode = "idle" | "run" | "jump" | "stagger" | "fall" | "ice" | "cheer" | "sad";

export interface RunnerFrame {
  x: number;
  y: number;
  z: number;
  face: number;
  mode: RunnerMode;
  speed: number;
  /** 밀친 지 몇 초 */
  shove: number;
  visible: boolean;
  /** 발밑에 칸이 있어 그림자가 진다 */
  ground: boolean;
}

const HEAD_Y = 1.28;
const shadowGeo = new THREE.CircleGeometry(0.4, 24);
const footGeo = new THREE.RingGeometry(0.36, 0.47, 32);
const mineGeo = new THREE.RingGeometry(0.5, 0.56, 36);

export default function Runner({ look, seed, color, mine, lowDetail, read }: { look: PersonLook; seed: number; color: string; mine: boolean; lowDetail: boolean; read: () => RunnerFrame }) {
  const root = useRef<THREE.Group>(null);
  const foot = useRef<THREE.Group>(null);
  const anim = useRef({ phase: 0, mode: "idle" as RunnerMode });

  const pose = (o: Float32Array, t: number, dt: number) => {
    const f = read();
    const a = anim.current;
    a.mode = f.mode;
    const r = root.current;
    const g = foot.current;
    if (r) {
      r.visible = f.visible;
      r.position.set(f.x, f.y, f.z);
      r.rotation.set(0, Math.PI / 2 - f.face, 0);
    }
    if (g) {
      g.visible = f.visible && f.ground;
      g.position.set(f.x, 0.03, f.z);
    }
    setBone(o, "rightUpperArm", 0, 0, -0.22);
    setBone(o, "leftUpperArm", 0, 0, 0.22);
    switch (f.mode) {
      case "run":
        a.phase += dt * (7 + f.speed * 7.5);
        addWalk(o, a.phase, 0.4 + f.speed * 0.75);
        o[BODY.spine] += 0.16 * f.speed;
        break;
      case "jump":
        setBone(o, "rightUpperArm", -1.9, 0, -0.5);
        setBone(o, "leftUpperArm", -1.5, 0, 0.5);
        setBone(o, "rightUpperLeg", -0.95);
        setBone(o, "leftUpperLeg", -0.25);
        setBone(o, "rightLowerLeg", 1.25);
        setBone(o, "leftLowerLeg", 0.75);
        break;
      case "stagger": {
        const w = Math.sin(t * 24);
        setBone(o, "rightUpperArm", -1.2 + w * 0.6, 0, -1.2);
        setBone(o, "leftUpperArm", -1.2 - w * 0.6, 0, 1.2);
        o[BODY.spine] -= 0.3;
        setBone(o, "rightUpperLeg", -0.5);
        setBone(o, "rightLowerLeg", 0.7);
        break;
      }
      case "fall": {
        const w = Math.sin(t * 19);
        setBone(o, "rightUpperArm", -2.6 + w * 0.45, 0, -0.5);
        setBone(o, "leftUpperArm", -2.6 - w * 0.45, 0, 0.5);
        setBone(o, "rightUpperLeg", -0.6 - w * 0.5);
        setBone(o, "leftUpperLeg", -0.6 + w * 0.5);
        setBone(o, "rightLowerLeg", 0.6);
        setBone(o, "leftLowerLeg", 0.6);
        o[BODY.head] -= 0.35;
        break;
      }
      case "ice":
        // 얼음! 한쪽 다리를 살짝 들고 꼼짝 안 하기
        addCrouch(o, 0.2);
        setBone(o, "rightUpperArm", -0.9, 0, -0.9);
        setBone(o, "leftUpperArm", -0.2, 0, 1.15);
        o[BODY.head] += 0.05;
        break;
      case "cheer": {
        const w = Math.sin(t * 9 + seed);
        setBone(o, "rightUpperArm", -2.6 + w * 0.25, 0, -0.5);
        setBone(o, "leftUpperArm", -2.6 - w * 0.25, 0, 0.5);
        setBone(o, "rightLowerArm", -0.5);
        setBone(o, "leftLowerArm", -0.5);
        o[BODY_DROP] -= Math.max(0, w) * 0.06;
        break;
      }
      case "sad":
        o[BODY.head] += 0.42;
        o[BODY.spine] += 0.18;
        break;
      default:
        o[BODY.spine] += Math.sin(t * 2.2 + seed) * 0.03;
        break;
    }
    if (f.shove < 0.34 && f.mode !== "fall") {
      // 두 손으로 확 밀기
      const k = f.shove < 0.09 ? f.shove / 0.09 : 1 - (f.shove - 0.09) / 0.25;
      setBone(o, "rightUpperArm", -1.5 * k, 0, -0.22 * (1 - k));
      setBone(o, "leftUpperArm", -1.5 * k, 0, 0.22 * (1 - k));
      o[BODY.spine] += 0.3 * k;
    }
  };

  const face = () => {
    const m = anim.current.mode;
    if (m === "fall" || m === "stagger") return { surprised: 1 };
    if (m === "cheer") return { happy: 1 };
    if (m === "sad") return { sad: 0.8 };
    if (m === "ice") return { surprised: 0.4 };
    return { happy: 0.3 };
  };

  return (
    <>
      <group ref={foot} visible={false}>
        <mesh geometry={shadowGeo} rotation-x={-Math.PI / 2}>
          <meshBasicMaterial color="#020617" transparent opacity={0.42} depthWrite={false} />
        </mesh>
        <mesh geometry={footGeo} rotation-x={-Math.PI / 2} position-y={0.005}>
          <meshBasicMaterial color={color} transparent opacity={0.95} depthWrite={false} />
        </mesh>
        {mine && (
          <mesh geometry={mineGeo} rotation-x={-Math.PI / 2} position-y={0.008}>
            <meshBasicMaterial color="#ffffff" transparent opacity={0.95} depthWrite={false} />
          </mesh>
        )}
      </group>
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
            <group position={[0, -0.02, -0.01]}>
              {/* 자리 색 모자 — 멀리서도 누가 누군지 */}
              <mesh scale={[1, 0.8, 1]}>
                <sphereGeometry args={[0.115, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
                <meshStandardMaterial color={color} roughness={0.7} emissive={color} emissiveIntensity={0.25} />
              </mesh>
              <mesh position={[0, 0.02, 0.11]} rotation-x={0.12}>
                <boxGeometry args={[0.15, 0.014, 0.1]} />
                <meshStandardMaterial color={color} roughness={0.7} />
              </mesh>
            </group>
          }
          fallback={
            <mesh position={[0, 0.6, 0]} scale={[0.3, 0.62, 0.26]}>
              <sphereGeometry args={[1, 14, 10]} />
              <meshStandardMaterial color={color} roughness={0.6} />
            </mesh>
          }
        />
      </group>
    </>
  );
}
