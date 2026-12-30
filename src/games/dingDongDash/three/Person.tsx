"use client";

import { memo, useRef } from "react";
import * as THREE from "three";
import type { PersonLook } from "@/games/shared/three/SeatedPerson";
import VrmBody, { addCrouch, addWalk, setBone, BODY, BODY_DROP } from "@/games/shared/three/VrmBody";

/**
 * 벨튀 대작전 사람: 프로필 캐릭터(VRM)가 살금살금 걷고, 전력질주하고, 덮치고, 미끄러지고, 손 들고 벌선다.
 * 집주인이 되면 그 집 주인 차림(빗자루·머리띠·밀짚모자·검은 띠)을 걸친다. 시뮬 방향각 a는 rotation.y = π/2 − a.
 */
export type Mode = "idle" | "sneak" | "run" | "lunge" | "rec" | "slip" | "shame" | "hide" | "shock" | "yell" | "shoes" | "cheer" | "sad";

export interface PersonFrame {
  x: number;
  z: number;
  y: number;
  face: number;
  mode: Mode;
  speed: number;
  sprint: boolean;
  visible: boolean;
  /** 투명 망토 (우리 편에게만 아지랑이로 보인다) */
  ghost: boolean;
  slow: boolean;
  safe: boolean;
  size: number;
  /** 시간이 멈췄나 */
  frozen: boolean;
}

const shadowGeo = new THREE.CircleGeometry(0.44, 24);
const ringGeo = new THREE.RingGeometry(0.48, 0.6, 32);

function OwnerHat({ place }: { place: number }) {
  if (place === 0)
    return (
      <group position={[0, -0.03, -0.01]}>
        <mesh scale={[1, 0.9, 1.02]}>
          <sphereGeometry args={[0.125, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55]} />
          <meshStandardMaterial color="#b9b4c4" roughness={0.9} />
        </mesh>
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <mesh key={i} position={[Math.cos(i * 0.9) * 0.09, 0.07 + (i % 2) * 0.03, Math.sin(i * 0.9) * 0.09 - 0.01]}>
            <sphereGeometry args={[0.048, 10, 8]} />
            <meshStandardMaterial color="#c9c4d2" roughness={0.9} />
          </mesh>
        ))}
        <mesh position={[0, 0.015, 0]} rotation-x={Math.PI / 2}>
          <torusGeometry args={[0.122, 0.014, 8, 26]} />
          <meshStandardMaterial color="#f472b6" roughness={0.6} />
        </mesh>
      </group>
    );
  if (place === 2)
    return (
      <group position={[0, 0.005, -0.01]}>
        <mesh>
          <cylinderGeometry args={[0.09, 0.12, 0.1, 18]} />
          <meshStandardMaterial color="#e6c26a" roughness={0.85} />
        </mesh>
        <mesh position-y={-0.05}>
          <cylinderGeometry args={[0.23, 0.24, 0.015, 26]} />
          <meshStandardMaterial color="#d9b257" roughness={0.85} />
        </mesh>
        <mesh position-y={-0.03}>
          <cylinderGeometry args={[0.121, 0.123, 0.03, 18]} />
          <meshStandardMaterial color="#7c2d12" roughness={0.7} />
        </mesh>
      </group>
    );
  return (
    <group position={[0, -0.035, 0]}>
      <mesh rotation-x={Math.PI / 2 - 0.12}>
        <torusGeometry args={[0.112, 0.018, 8, 28]} />
        <meshStandardMaterial color={place === 1 ? "#ef4444" : "#f8fafc"} roughness={0.6} />
      </mesh>
      {place === 3 && (
        <mesh position={[0, 0.012, 0.128]}>
          <circleGeometry args={[0.018, 16]} />
          <meshBasicMaterial color="#dc2626" />
        </mesh>
      )}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.03, -0.05, -0.13]} rotation-z={s * 0.3}>
          <boxGeometry args={[0.025, 0.12, 0.006]} />
          <meshStandardMaterial color={place === 1 ? "#ef4444" : "#f8fafc"} roughness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

function OwnerHand({ place }: { place: number }) {
  if (place === 0)
    return (
      <group position={[0, -0.07, 0]} rotation-x={Math.PI / 2 - 0.35}>
        <mesh position-y={0.28}>
          <cylinderGeometry args={[0.016, 0.016, 1.1, 8]} />
          <meshStandardMaterial color="#a16207" roughness={0.8} />
        </mesh>
        <mesh position-y={0.93}>
          <coneGeometry args={[0.15, 0.32, 10]} />
          <meshStandardMaterial color="#e0b34a" roughness={0.95} flatShading />
        </mesh>
      </group>
    );
  if (place === 1)
    return (
      <group position={[0, -0.08, 0]} rotation-z={Math.PI / 2}>
        <mesh rotation-x={Math.PI / 2}>
          <cylinderGeometry args={[0.018, 0.018, 0.3, 8]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.6} roughness={0.3} />
        </mesh>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[0, 0, s * 0.14]} rotation-x={Math.PI / 2}>
            <cylinderGeometry args={[0.07, 0.07, 0.08, 14]} />
            <meshStandardMaterial color="#1f2937" roughness={0.5} />
          </mesh>
        ))}
      </group>
    );
  if (place === 3)
    return (
      <mesh position={[0, -0.07, 0.3]} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[0.02, 0.024, 0.95, 10]} />
        <meshStandardMaterial color="#e7c98a" roughness={0.6} />
      </mesh>
    );
  return (
    <mesh position={[0, -0.08, 0]} rotation-x={Math.PI / 2}>
      <torusGeometry args={[0.09, 0.012, 8, 20]} />
      <meshStandardMaterial color="#dc2626" roughness={0.6} />
    </mesh>
  );
}

export default memo(function Person({ look, seed, color, symbol, mine, owner, lowDetail, read }: { look: PersonLook; seed: number; color: string; symbol: number; mine: boolean; /** 집주인이면 장소 번호, 아니면 −1 */ owner: number; lowDetail: boolean; read: () => PersonFrame }) {
  const root = useRef<THREE.Group>(null);
  const tilt = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const haze = useRef<THREE.Mesh>(null);
  const foot = useRef<THREE.Group>(null);
  const halo = useRef<THREE.Mesh>(null);
  const anim = useRef({ phase: 0, dive: 0, fall: 0, mode: "idle" as Mode, t: 0 });

  const pose = (o: Float32Array, time: number, dt: number) => {
    const f = read();
    const a = anim.current;
    a.mode = f.mode;
    if (!f.frozen) a.t = time;
    const t = a.t;
    const ease = 1 - Math.exp(-dt * 15);
    a.dive += ((f.mode === "lunge" ? 1 : f.mode === "rec" ? 0.55 : 0) - a.dive) * ease;
    a.fall += ((f.mode === "slip" ? 1 : 0) - a.fall) * ease;
    if (root.current) {
      root.current.visible = f.visible;
      root.current.position.set(f.x, f.y, f.z);
      root.current.rotation.y = Math.PI / 2 - f.face;
      root.current.scale.setScalar(f.size);
    }
    if (body.current) body.current.visible = !f.ghost;
    if (haze.current) {
      haze.current.visible = f.ghost;
      haze.current.scale.set(0.36 + Math.sin(t * 9) * 0.03, 0.8, 0.36 + Math.cos(t * 8) * 0.03);
    }
    if (tilt.current) {
      // 덮치기는 앞으로 쭉, 미끄러지면 뒤로 벌러덩
      tilt.current.rotation.x = a.dive * 1.15 - a.fall * 1.35;
      tilt.current.position.set(0, a.dive * 0.18 + a.fall * 0.12, -a.dive * 0.5 + a.fall * 0.55);
    }
    if (foot.current) {
      foot.current.visible = f.visible;
      foot.current.position.set(f.x, 0.025, f.z);
      foot.current.scale.setScalar(f.size * (1 + a.dive * 0.4));
    }
    if (halo.current) halo.current.visible = f.visible && f.safe;

    if (f.mode === "lunge" || f.mode === "rec") {
      setBone(o, "rightUpperArm", -2.7, 0, -0.2);
      setBone(o, "leftUpperArm", -2.7, 0, 0.2);
      setBone(o, "head", -0.6);
      setBone(o, "rightUpperLeg", 0.25);
      setBone(o, "leftUpperLeg", 0.05);
      setBone(o, "leftLowerLeg", 0.5);
      return;
    }
    if (f.mode === "slip") {
      const w = Math.sin(time * 18 + seed);
      setBone(o, "rightUpperArm", -1.9 + w * 0.5, 0, -0.9);
      setBone(o, "leftUpperArm", -1.9 - w * 0.5, 0, 0.9);
      setBone(o, "rightUpperLeg", -1.1 + w * 0.3);
      setBone(o, "leftUpperLeg", -0.8 - w * 0.3);
      setBone(o, "rightLowerLeg", 0.4);
      setBone(o, "leftLowerLeg", 0.6);
      return;
    }
    if (f.mode === "shame") {
      // 무릎 꿇고 손 들기
      setBone(o, "rightUpperLeg", -0.25);
      setBone(o, "leftUpperLeg", -0.25);
      setBone(o, "rightLowerLeg", 1.9);
      setBone(o, "leftLowerLeg", 1.9);
      o[BODY_DROP] += 0.33;
      const w = Math.sin(t * 5 + seed) * 0.05;
      setBone(o, "rightUpperArm", -2.95 + w, 0, -0.12);
      setBone(o, "leftUpperArm", -2.95 - w, 0, 0.12);
      o[BODY.head] += 0.35;
      return;
    }
    if (f.mode === "hide") {
      addCrouch(o, 0.8);
      o[BODY.head] += Math.sin(t * 2 + seed) * 0.15;
      o[BODY.head + 1] += Math.sin(t * 1.3 + seed) * 0.5;
      return;
    }
    if (f.mode === "shock") {
      setBone(o, "rightUpperArm", -1.9, 0, -0.85);
      setBone(o, "leftUpperArm", -1.9, 0, 0.85);
      setBone(o, "rightLowerArm", -0.7);
      setBone(o, "leftLowerArm", -0.7);
      setBone(o, "rightUpperLeg", -0.75);
      setBone(o, "rightLowerLeg", 1);
      o[BODY.spine] -= 0.2;
      return;
    }
    if (f.mode === "yell") {
      const w = Math.sin(t * 16) * 0.05;
      setBone(o, "rightUpperArm", -1.62 + w, 0, -0.08);
      setBone(o, "leftUpperArm", -0.3, 0, 0.75);
      setBone(o, "leftLowerArm", -1.5, 0, 0);
      o[BODY.spine] += 0.18;
      o[BODY.head] -= 0.12;
      return;
    }
    if (f.mode === "shoes") {
      addCrouch(o, 0.75);
      setBone(o, "rightUpperArm", -1.1 + Math.sin(t * 22) * 0.15, 0, 0.1);
      return;
    }
    if (f.mode === "cheer") {
      const w = Math.sin(t * 9 + seed);
      setBone(o, "rightUpperArm", -2.6 + w * 0.25, 0, -0.5);
      setBone(o, "leftUpperArm", -2.6 - w * 0.25, 0, 0.5);
      o[BODY_DROP] -= Math.max(0, w) * 0.07;
      return;
    }
    if (f.mode === "sad") {
      o[BODY.head] += 0.45;
      o[BODY.spine] += 0.2;
      return;
    }
    if (f.speed > 0.06) {
      const sneak = f.mode === "sneak";
      a.phase += dt * (sneak ? 6 : 8.5 + f.speed * 6);
      addWalk(o, a.phase, sneak ? 0.7 : 0.7 + f.speed * 0.35, sneak ? "sneak" : "run");
      o[BODY.spine] += sneak ? 0.3 : 0.12 + (f.sprint ? 0.2 : 0);
      if (sneak) {
        setBone(o, "rightUpperArm", -0.9, 0, -0.25);
        setBone(o, "leftUpperArm", -0.9, 0, 0.25);
        setBone(o, "rightLowerArm", -1.3);
        setBone(o, "leftLowerArm", -1.3);
      }
    } else {
      o[BODY.spine] += Math.sin(t * (f.slow ? 5 : 2) + seed) * (f.slow ? 0.08 : 0.03);
      if (f.slow) o[BODY.spine] += 0.25;
    }
  };

  const face = () => {
    const m = anim.current.mode;
    if (owner >= 0) return m === "slip" ? { surprised: 0.9 } : m === "cheer" ? { happy: 1 } : { angry: 1 };
    if (m === "shock") return { surprised: 1 };
    if (m === "shame" || m === "sad") return { sad: 0.9 };
    if (m === "run") return { surprised: 0.35, happy: 0.35 };
    return { happy: 0.7 };
  };

  return (
    <>
      <group ref={foot} visible={false}>
        <mesh geometry={shadowGeo} rotation-x={-Math.PI / 2}>
          <meshBasicMaterial color="#1b1220" transparent opacity={0.34} depthWrite={false} />
        </mesh>
        <mesh geometry={ringGeo} rotation-x={-Math.PI / 2} position-y={0.004}>
          <meshBasicMaterial color={owner >= 0 ? "#ef4444" : mine ? "#ffffff" : color} transparent opacity={0.95} depthWrite={false} />
        </mesh>
        <mesh ref={halo} position-y={0.75} visible={false}>
          <sphereGeometry args={[0.85, 20, 14]} />
          <meshBasicMaterial color="#86efac" transparent opacity={0.25} depthWrite={false} />
        </mesh>
      </group>
      <group ref={root} visible={false}>
        <mesh ref={haze} position-y={0.8} visible={false}>
          <sphereGeometry args={[1, 18, 14]} />
          <meshBasicMaterial color="#c4b5fd" transparent opacity={0.3} depthWrite={false} />
        </mesh>
        <group ref={body}>
          <group ref={tilt}>
            <VrmBody
              look={look}
              seed={seed}
              headY={1.36}
              pose={pose}
              face={face}
              lowDetail={lowDetail}
              follow={20}
              head={
                owner >= 0 ? (
                  <OwnerHat place={owner} />
                ) : (
                  <group position={[0, -0.02, -0.01]}>
                    <mesh scale={[1, 0.78, 1]}>
                      <sphereGeometry args={[0.116, 16, 9, 0, Math.PI * 2, 0, Math.PI / 2]} />
                      <meshStandardMaterial color={color} roughness={0.55} />
                    </mesh>
                    {/* 챙을 뒤로 돌려 쓴 모자 */}
                    <mesh position={[0, 0.012, -0.115]} rotation-x={-0.15}>
                      <boxGeometry args={[0.15, 0.014, 0.1]} />
                      <meshStandardMaterial color={color} roughness={0.55} />
                    </mesh>
                    <mesh position={[0, 0.06, 0.104]} rotation-x={-0.45} rotation-z={symbol === 1 ? Math.PI / 2 : symbol === 2 ? Math.PI / 4 : 0}>
                      <circleGeometry args={[0.032, symbol === 1 ? 3 : symbol === 2 || symbol === 4 ? 4 : symbol === 3 ? 5 : symbol === 5 ? 6 : 18]} />
                      <meshBasicMaterial color="#ffffff" />
                    </mesh>
                  </group>
                )
              }
              back={
                owner >= 0 ? null : (
                  <group position={[0, -0.05, -0.15]}>
                    <mesh>
                      <boxGeometry args={[0.24, 0.29, 0.12]} />
                      <meshStandardMaterial color={color} roughness={0.7} />
                    </mesh>
                    <mesh position={[0, -0.05, -0.07]}>
                      <boxGeometry args={[0.17, 0.12, 0.04]} />
                      <meshStandardMaterial color="#ffffff" roughness={0.7} />
                    </mesh>
                  </group>
                )
              }
              handR={owner >= 0 ? <OwnerHand place={owner} /> : null}
              attach={
                owner === 3
                  ? {
                      hips: (
                        <group position-y={0.09}>
                          <mesh rotation-x={Math.PI / 2} scale={[1.12, 0.9, 1]}>
                            <torusGeometry args={[0.135, 0.022, 8, 28]} />
                            <meshStandardMaterial color="#111827" roughness={0.6} />
                          </mesh>
                          <mesh position={[0.03, -0.09, 0.13]} rotation-z={0.2}>
                            <boxGeometry args={[0.03, 0.17, 0.01]} />
                            <meshStandardMaterial color="#111827" roughness={0.6} />
                          </mesh>
                        </group>
                      ),
                    }
                  : undefined
              }
              fallback={
                <mesh position={[0, 0.65, 0]} scale={[0.35, 0.68, 0.3]}>
                  <sphereGeometry args={[1, 14, 10]} />
                  <meshBasicMaterial color={color} transparent opacity={0.5} />
                </mesh>
              }
            />
          </group>
        </group>
      </group>
    </>
  );
});
