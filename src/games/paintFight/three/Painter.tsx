"use client";

import { memo, useRef } from "react";
import * as THREE from "three";
import type { PersonLook } from "@/games/shared/three/SeatedPerson";
import VrmBody, { addWalk, setBone, BODY, BODY_DROP } from "@/games/shared/three/VrmBody";
import type { Weapon } from "../data";

/**
 * 물감 총싸움 캐릭터: 프로필 캐릭터(VRM)가 팀 색 모자를 쓰고 물감통을 멘 채 뛰고, 겨누고, 엎드려 미끄러진다.
 * 도구는 손이 아니라 몸 앞에 붙이고 팔을 그쪽으로 뻗는다 — 겨눈 방향과 총구가 어긋나지 않게.
 * VRM은 +Z가 앞 — 시뮬 방향각 a는 rotation.y = π/2 − a.
 */
export type PainterMode = "idle" | "run" | "slide" | "hit" | "cheer" | "sad";

export interface PainterFrame {
  x: number;
  z: number;
  face: number;
  mode: PainterMode;
  speed: number;
  /** 몸 앞(겨눈 쪽) 대비 달리는 방향이 뒤쪽이면 −1 */
  back: number;
  visible: boolean;
  fire: boolean;
  /** 마지막으로 쏜 뒤 지난 시간 (초) */
  since: number;
  ink: number;
  /** 0..1 맞아서 젖은 정도 */
  wet: number;
  safe: boolean;
}

const shadowGeo = new THREE.CircleGeometry(0.42, 24);
const ringGeo = new THREE.RingGeometry(0.46, 0.57, 32);

function Tool({ weapon, color, drum }: { weapon: Weapon; color: string; drum: React.RefObject<THREE.Group | null> }) {
  if (weapon === "gun")
    return (
      <group>
        <mesh position={[0, 0, 0.1]}>
          <boxGeometry args={[0.1, 0.13, 0.42]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.4} />
        </mesh>
        <mesh position={[0, 0.02, 0.4]} rotation-x={Math.PI / 2}>
          <cylinderGeometry args={[0.035, 0.05, 0.22, 12]} />
          <meshStandardMaterial color="#334155" roughness={0.4} />
        </mesh>
        <mesh position={[0, 0.15, 0.06]}>
          <sphereGeometry args={[0.1, 14, 10]} />
          <meshStandardMaterial color={color} roughness={0.15} transparent opacity={0.9} />
        </mesh>
        <mesh position={[0, -0.12, -0.02]} rotation-x={0.25}>
          <boxGeometry args={[0.06, 0.16, 0.07]} />
          <meshStandardMaterial color="#334155" roughness={0.6} />
        </mesh>
      </group>
    );
  if (weapon === "roller")
    return (
      <group>
        {/* 자루: 손에서 바닥 앞까지 */}
        <mesh position={[0, -0.36, 0.32]} rotation-x={-0.72}>
          <cylinderGeometry args={[0.022, 0.022, 1.02, 8]} />
          <meshStandardMaterial color="#e2e8f0" metalness={0.4} roughness={0.35} />
        </mesh>
        <group ref={drum} position={[0.14, -0.78, 0.64]}>
          <mesh rotation-z={Math.PI / 2}>
            <cylinderGeometry args={[0.15, 0.15, 1.8, 18]} />
            <meshStandardMaterial color={color} roughness={0.25} />
          </mesh>
          {[-0.91, 0.91].map((x) => (
            <mesh key={x} position={[x, 0, 0]} rotation-z={Math.PI / 2}>
              <cylinderGeometry args={[0.08, 0.08, 0.04, 6]} />
              <meshStandardMaterial color="#334155" />
            </mesh>
          ))}
          <mesh position={[0, 0.15, 0]}>
            <boxGeometry args={[1.7, 0.015, 0.04]} />
            <meshStandardMaterial color="#ffffff" roughness={0.3} />
          </mesh>
        </group>
      </group>
    );
  return (
    <group>
      <mesh>
        <cylinderGeometry args={[0.21, 0.15, 0.27, 18, 1, true]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.45} side={THREE.DoubleSide} />
      </mesh>
      <mesh position-y={0.07} rotation-x={-Math.PI / 2}>
        <circleGeometry args={[0.185, 18]} />
        <meshStandardMaterial color={color} roughness={0.12} />
      </mesh>
      <mesh position-y={0.12} rotation-x={Math.PI / 2}>
        <torusGeometry args={[0.21, 0.018, 8, 24]} />
        <meshStandardMaterial color={color} roughness={0.4} />
      </mesh>
    </group>
  );
}

export default memo(function Painter({ look, seed, team, weapon, teamColor, enemyColor, mine, lowDetail, read }: { look: PersonLook; seed: number; team: number; weapon: Weapon; teamColor: string; enemyColor: string; mine: boolean; lowDetail: boolean; read: () => PainterFrame }) {
  const root = useRef<THREE.Group>(null);
  const tilt = useRef<THREE.Group>(null);
  const foot = useRef<THREE.Group>(null);
  const tool = useRef<THREE.Group>(null);
  const drum = useRef<THREE.Group>(null);
  const ink = useRef<THREE.Mesh>(null);
  const stain = useRef<THREE.Group>(null);
  const halo = useRef<THREE.Mesh>(null);
  const anim = useRef({ phase: 0, slide: 0, mode: "idle" as PainterMode });

  const pose = (o: Float32Array, t: number, dt: number) => {
    const f = read();
    const a = anim.current;
    a.mode = f.mode;
    a.slide += ((f.mode === "slide" ? 1 : 0) - a.slide) * (1 - Math.exp(-dt * 16));
    const k = a.slide;
    if (root.current) {
      root.current.visible = f.visible;
      root.current.position.set(f.x, 0, f.z);
      root.current.rotation.y = Math.PI / 2 - f.face;
    }
    if (tilt.current) {
      // 배를 깔고 앞으로: 발목을 축으로 눕힌 뒤 몸 가운데가 제자리에 오게 당긴다
      tilt.current.rotation.x = k * 1.42;
      tilt.current.position.set(0, k * 0.2, -k * 0.72);
      tilt.current.rotation.z = k * Math.sin(t * 9 + seed) * 0.06;
    }
    if (foot.current) {
      foot.current.visible = f.visible;
      foot.current.position.set(f.x, 0.02, f.z);
      foot.current.scale.setScalar(1 + k * 0.35);
    }
    if (halo.current) halo.current.visible = f.visible && f.safe;
    if (ink.current) {
      const v = Math.max(0.02, f.ink / 100);
      ink.current.scale.y = v;
      ink.current.position.y = -0.13 + v * 0.13;
    }
    if (stain.current) stain.current.children.forEach((c, i) => (c.visible = f.wet > (i + 0.5) / 4));
    const kick = f.fire || f.since < 0.12 ? Math.max(0, 1 - f.since / 0.12) : 0;
    if (tool.current) {
      const g = tool.current;
      g.visible = k < 0.5;
      const swing = weapon === "bucket" ? Math.max(0, 1 - f.since / 0.3) : 0;
      if (weapon === "bucket") {
        g.position.set(0, 0.98 + Math.sin(swing * Math.PI) * 0.18, 0.34 + swing * 0.16);
        g.rotation.x = swing * 1.35;
      } else if (weapon === "roller") {
        const up = !f.fire && f.speed > 0.2 ? 0.12 : 0;
        g.position.set(-0.14, 0.93 + up, 0.26);
        g.rotation.x = -up * 1.2 - (f.fire && f.since < 0.16 ? 0.5 * Math.sin((f.since / 0.16) * Math.PI) : 0);
        if (drum.current) drum.current.rotation.x += f.fire ? f.speed * 34 * dt : 0;
      } else g.position.set(-0.17, 1.02, 0.3 - kick * 0.05);
    }

    if (f.mode === "slide") {
      // 슈퍼맨처럼 팔을 앞으로
      setBone(o, "rightUpperArm", -2.85, 0, -0.18);
      setBone(o, "leftUpperArm", -2.85, 0, 0.18);
      setBone(o, "head", -0.75);
      setBone(o, "neck", -0.4);
      const w = Math.sin(t * 13 + seed) * 0.22;
      setBone(o, "rightUpperLeg", 0.1 + w);
      setBone(o, "leftUpperLeg", 0.1 - w);
      setBone(o, "rightLowerLeg", 0.35);
      setBone(o, "leftLowerLeg", 0.35);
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
    if (f.speed > 0.08) {
      a.phase += dt * (7 + f.speed * 6) * (f.back < -0.3 ? -1 : 1);
      addWalk(o, a.phase, 0.4 + f.speed * 0.6);
      o[BODY.spine] += 0.12 * f.speed * f.back;
    } else o[BODY.spine] += Math.sin(t * 2 + seed) * 0.03;
    if (weapon === "gun") {
      setBone(o, "rightUpperArm", -1.12 + kick * 0.08, 0, 0.1);
      setBone(o, "rightLowerArm", -0.55);
      setBone(o, "leftUpperArm", -1.22, 0, -0.34);
      setBone(o, "leftLowerArm", -0.42);
    } else if (weapon === "roller") {
      setBone(o, "rightUpperArm", -0.92, 0, 0.12);
      setBone(o, "rightLowerArm", -0.7);
      setBone(o, "leftUpperArm", -1.0, 0, -0.42);
      setBone(o, "leftLowerArm", -0.55);
      o[BODY.spine] += 0.16;
    } else {
      const s = Math.max(0, 1 - f.since / 0.3);
      setBone(o, "rightUpperArm", -1.05 - Math.sin(s * Math.PI) * 0.7, 0, 0.02);
      setBone(o, "rightLowerArm", -0.6 + s * 0.4);
      setBone(o, "leftUpperArm", -1.05 - Math.sin(s * Math.PI) * 0.7, 0, -0.02);
      setBone(o, "leftLowerArm", -0.6 + s * 0.4);
      o[BODY.spine] += s * 0.25;
    }
    if (f.mode === "hit") {
      o[BODY.spine] -= 0.3;
      o[BODY.head] -= 0.25;
    }
  };

  const face = () => {
    const m = anim.current.mode;
    if (m === "hit") return { surprised: 0.9 };
    if (m === "cheer") return { happy: 1 };
    if (m === "slide") return { happy: 0.95 };
    if (m === "sad") return { sad: 0.8 };
    return { happy: 0.35, angry: 0.2 };
  };

  return (
    <>
      <group ref={foot} visible={false}>
        <mesh geometry={shadowGeo} rotation-x={-Math.PI / 2}>
          <meshBasicMaterial color="#1e293b" transparent opacity={0.28} depthWrite={false} />
        </mesh>
        <mesh geometry={ringGeo} rotation-x={-Math.PI / 2} position-y={0.004}>
          <meshBasicMaterial color={mine ? "#ffffff" : teamColor} transparent opacity={0.95} depthWrite={false} />
        </mesh>
        <mesh ref={halo} position-y={0.75} visible={false}>
          <sphereGeometry args={[0.85, 20, 14]} />
          <meshBasicMaterial color={teamColor} transparent opacity={0.22} depthWrite={false} />
        </mesh>
      </group>
      <group ref={root} visible={false}>
        <group ref={tilt}>
          <VrmBody
            look={look}
            seed={seed}
            headY={1.36}
            pose={pose}
            face={face}
            lowDetail={lowDetail}
            follow={22}
            head={
              <group position={[0, -0.02, -0.01]}>
                <mesh scale={[1, 0.78, 1]}>
                  <sphereGeometry args={[0.116, 16, 9, 0, Math.PI * 2, 0, Math.PI / 2]} />
                  <meshStandardMaterial color={teamColor} roughness={0.55} />
                </mesh>
                <mesh position={[0, 0.012, 0.115]} rotation-x={0.15}>
                  <boxGeometry args={[0.15, 0.014, 0.1]} />
                  <meshStandardMaterial color={teamColor} roughness={0.55} />
                </mesh>
                {/* 팀 모양: ● 또는 ▲ — 색만으로 가르지 않게 */}
                <mesh position={[0, 0.06, 0.108]} rotation-x={-0.45} rotation-z={team === 1 ? Math.PI / 2 : 0}>
                  <circleGeometry args={[0.034, team === 1 ? 3 : 18]} />
                  <meshBasicMaterial color="#ffffff" />
                </mesh>
              </group>
            }
            back={
              <group position={[0, 0.02, -0.15]}>
                <mesh>
                  <cylinderGeometry args={[0.095, 0.095, 0.3, 14, 1, true]} />
                  <meshStandardMaterial color="#ffffff" transparent opacity={0.35} roughness={0.1} side={THREE.DoubleSide} depthWrite={false} />
                </mesh>
                <mesh ref={ink}>
                  <cylinderGeometry args={[0.083, 0.083, 0.26, 14]} />
                  <meshStandardMaterial color={teamColor} roughness={0.2} emissive={teamColor} emissiveIntensity={0.25} />
                </mesh>
                {[-0.155, 0.155].map((y) => (
                  <mesh key={y} position-y={y}>
                    <cylinderGeometry args={[0.1, 0.1, 0.03, 14]} />
                    <meshStandardMaterial color="#334155" roughness={0.5} />
                  </mesh>
                ))}
              </group>
            }
            fallback={
              <mesh position={[0, 0.65, 0]} scale={[0.35, 0.68, 0.3]}>
                <sphereGeometry args={[1, 14, 10]} />
                <meshBasicMaterial color={teamColor} transparent opacity={0.5} />
              </mesh>
            }
          />
          {/* 맞을수록 상대 색이 몸에 묻는다 */}
          <group ref={stain}>
            {[
              [0.05, 0.95, 0.14, 0.1],
              [-0.13, 0.75, 0.1, 0.12],
              [0.14, 0.6, 0.09, 0.11],
              [0, 1.12, 0.12, 0.09],
            ].map(([x, y, z, r], i) => (
              <mesh key={i} position={[x, y, z]} scale={[1, 1.15, 0.45]} visible={false}>
                <sphereGeometry args={[r, 12, 8]} />
                <meshStandardMaterial color={enemyColor} roughness={0.15} />
              </mesh>
            ))}
          </group>
          <group ref={tool}>
            <Tool weapon={weapon} color={teamColor} drum={drum} />
          </group>
        </group>
      </group>
    </>
  );
});
