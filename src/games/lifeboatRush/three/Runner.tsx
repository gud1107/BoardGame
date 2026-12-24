"use client";

import { useRef } from "react";
import * as THREE from "three";
import type { PersonLook } from "@/games/shared/three/SeatedPerson";
import VrmBody, { addCrouch, addWalk, setBone, BODY, BODY_DROP } from "@/games/shared/three/VrmBody";

/**
 * 갑판 위 캐릭터 (룰북 §11). 프로필 캐릭터(VRM)가 뛰고, 🎶 댄스 원에서 들썩이고, 🤚 밀치기(두 팔 쭉),
 * 휘청, 보트 안에서 몸을 낮춰 버티기, 살아남으면 환호, 못 타면 풀죽음, 탈락하면 난간 너머 바다로 풍덩.
 * 🎩 모자 규칙 라운드엔 머리 위에 ○(주황 원통)·△(하늘 원뿔) 모자 — 색과 모양이 둘 다 다르다.
 *
 * 매 프레임 `read()`로 위치·상태를 받아 React 다시 그리기 없이 움직인다.
 * VRM은 +Z가 앞 — 시뮬 방향각 a(x=cos a, z=sin a)는 rotation.y = π/2 − a.
 */

export type RunnerMode = "idle" | "run" | "dance" | "push" | "stagger" | "brace" | "cheer" | "sad" | "splash";

export interface RunnerFrame {
  x: number;
  y: number;
  z: number;
  face: number;
  mode: RunnerMode;
  /** 달리는 빠르기 0~1 */
  speed: number;
  visible: boolean;
  /** 🎩 모자 (-1 없음 · 0 ○ · 1 △) */
  hat: number;
  /** 발밑 고리 강조 (내 보트가 잠김 등) */
  glow: boolean;
}

export const HEAD_Y = 1.3;

const footGeo = new THREE.RingGeometry(0.33, 0.44, 32);
const shadowGeo = new THREE.CircleGeometry(0.4, 24);
const glowGeo = new THREE.RingGeometry(0.5, 0.6, 32);
const hatCyl = new THREE.CylinderGeometry(0.14, 0.15, 0.16, 18);
const hatBrim = new THREE.CylinderGeometry(0.22, 0.22, 0.025, 20);
const hatCone = new THREE.ConeGeometry(0.17, 0.3, 4);

export default function Runner({ look, seed, color, lowDetail, read }: { look: PersonLook; seed: number; color: string; lowDetail: boolean; read: () => RunnerFrame }) {
  const root = useRef<THREE.Group>(null);
  const foot = useRef<THREE.Group>(null);
  const glow = useRef<THREE.Mesh>(null);
  const hat0 = useRef<THREE.Group>(null);
  const hat1 = useRef<THREE.Group>(null);
  const anim = useRef({ phase: 0, modeAt: 0, mode: "idle" as RunnerMode });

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
      r.position.set(f.x, f.y, f.z);
      r.rotation.y = Math.PI / 2 - f.face;
    }
    if (g) {
      g.visible = f.visible && f.mode !== "splash" && Math.abs(f.y) < 0.4;
      g.position.set(f.x, f.y + 0.012, f.z);
    }
    if (glow.current) {
      glow.current.visible = f.glow;
      (glow.current.material as THREE.MeshBasicMaterial).opacity = 0.5 + 0.4 * Math.abs(Math.sin(t * 6));
    }
    if (hat0.current) hat0.current.visible = f.hat === 0;
    if (hat1.current) hat1.current.visible = f.hat === 1;
    setBone(o, "rightUpperArm", 0, 0, -0.18);
    setBone(o, "leftUpperArm", 0, 0, 0.18);
    switch (f.mode) {
      case "run": {
        a.phase += dt * (7 + f.speed * 7);
        addWalk(o, a.phase, 0.4 + f.speed * 0.6);
        o[BODY.spine] += 0.16 * f.speed;
        break;
      }
      case "dance": {
        // 쿵짝짝 3박에 맞춰 들썩 + 팔 흔들기
        const beat = t * Math.PI * 2;
        const w = Math.sin(beat + seed);
        o[BODY_DROP] -= Math.max(0, Math.sin(beat * 1.5 + seed)) * 0.05;
        setBone(o, "rightUpperArm", -1.6 + w * 0.5, 0, -0.9);
        setBone(o, "leftUpperArm", -1.6 - w * 0.5, 0, 0.9);
        setBone(o, "rightLowerArm", -0.9);
        setBone(o, "leftLowerArm", -0.9);
        o[BODY.spine + 2] += w * 0.12;
        o[BODY.head + 2] -= w * 0.15;
        if (f.speed > 0.15) {
          a.phase += dt * 8;
          addWalk(o, a.phase, 0.3);
        }
        break;
      }
      case "push": {
        const k = Math.min(1, (t - a.modeAt) * 9);
        setBone(o, "rightUpperArm", -1.5 * k, 0, -0.15);
        setBone(o, "leftUpperArm", -1.5 * k, 0, 0.15);
        setBone(o, "rightLowerArm", -0.2 * (1 - k));
        setBone(o, "leftLowerArm", -0.2 * (1 - k));
        o[BODY.spine] += 0.35 * k;
        setBone(o, "rightUpperLeg", -0.6 * k);
        setBone(o, "leftUpperLeg", 0.3 * k);
        setBone(o, "rightLowerLeg", 0.5 * k);
        break;
      }
      case "stagger": {
        const w = Math.sin(t * 22);
        setBone(o, "rightUpperArm", -1.3 + w * 0.6, 0, -1.2);
        setBone(o, "leftUpperArm", -1.3 - w * 0.6, 0, 1.2);
        o[BODY.spine] -= 0.25;
        o[BODY.spine + 2] += w * 0.25;
        setBone(o, "rightUpperLeg", -0.5);
        setBone(o, "rightLowerLeg", 0.7);
        break;
      }
      case "brace":
        // 보트 안: 몸을 낮추고 뱃전을 붙잡는다
        addCrouch(o, 0.22);
        setBone(o, "rightUpperArm", -0.7, 0, -0.6);
        setBone(o, "leftUpperArm", -0.7, 0, 0.6);
        setBone(o, "rightLowerArm", -0.6);
        setBone(o, "leftLowerArm", -0.6);
        o[BODY.spine] += 0.15 + Math.sin(t * 3 + seed) * 0.03;
        break;
      case "cheer": {
        const w = Math.sin(t * 9 + seed);
        setBone(o, "rightUpperArm", -2.6 + w * 0.25, 0, -0.5);
        setBone(o, "leftUpperArm", -2.6 - w * 0.25, 0, 0.5);
        setBone(o, "rightLowerArm", -0.5);
        setBone(o, "leftLowerArm", -0.5);
        o[BODY_DROP] -= Math.max(0, Math.sin(t * 9 + seed)) * 0.06;
        break;
      }
      case "sad":
        o[BODY.head] += 0.45;
        o[BODY.spine] += 0.2;
        addCrouch(o, 0.12);
        break;
      case "splash": {
        const w = Math.sin(t * 18);
        setBone(o, "rightUpperArm", -2.8 + w * 0.3, 0, -0.6);
        setBone(o, "leftUpperArm", -2.8 - w * 0.3, 0, 0.6);
        setBone(o, "rightUpperLeg", -0.6 - w * 0.4);
        setBone(o, "leftUpperLeg", -0.6 + w * 0.4);
        o[BODY.head] -= 0.35;
        break;
      }
      default:
        o[BODY.spine] += Math.sin(t * 2 + seed) * 0.03;
        break;
    }
  };

  const face = () => {
    const m = anim.current.mode;
    if (m === "splash" || m === "stagger") return { surprised: 1 };
    if (m === "cheer" || m === "dance") return { happy: 1 };
    if (m === "sad") return { sad: 0.8 };
    if (m === "push") return { angry: 0.7 };
    if (m === "brace") return { surprised: 0.3 };
    return { happy: 0.3 };
  };

  return (
    <>
      <group ref={foot} visible={false}>
        <mesh geometry={shadowGeo} rotation-x={-Math.PI / 2}>
          <meshBasicMaterial color="#020617" transparent opacity={0.3} depthWrite={false} />
        </mesh>
        <mesh geometry={footGeo} rotation-x={-Math.PI / 2} position-y={0.004}>
          <meshBasicMaterial color={color} transparent opacity={0.9} depthWrite={false} />
        </mesh>
        <mesh ref={glow} geometry={glowGeo} rotation-x={-Math.PI / 2} position-y={0.008} visible={false}>
          <meshBasicMaterial color="#4ade80" transparent opacity={0.8} depthWrite={false} toneMapped={false} />
        </mesh>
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
            <group position={[0, 0.12, -0.01]}>
              <group ref={hat0} visible={false}>
                <mesh geometry={hatCyl} position-y={0.08}>
                  <meshStandardMaterial color="#fb923c" roughness={0.6} />
                </mesh>
                <mesh geometry={hatBrim}>
                  <meshStandardMaterial color="#c2410c" roughness={0.6} />
                </mesh>
              </group>
              <group ref={hat1} visible={false}>
                <mesh geometry={hatCone} position-y={0.15} rotation-y={Math.PI / 4}>
                  <meshStandardMaterial color="#38bdf8" roughness={0.5} />
                </mesh>
              </group>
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
