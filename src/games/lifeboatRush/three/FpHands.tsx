"use client";

import { forwardRef } from "react";
import * as THREE from "three";
import { HEAL_MS } from "../data";
import type { SceneShared } from "../stage";

/**
 * 1인칭 내 두 손 (카메라 앞). 버튼을 누른 순간 바로 움직인다 — 맞았는지는 방장 판정을 기다린다.
 * 👊 좌우 번갈아 지르기 · 🤚 두 손 밀기 · 🩹 왼손이 오른팔을 감는다 · 🤕 부상이면 오른팔에 붕대.
 */

const fistGeo = new THREE.SphereGeometry(0.046, 16, 12);
const fingerGeo = new THREE.CapsuleGeometry(0.0125, 0.026, 4, 8);
const sleeveGeo = new THREE.CylinderGeometry(0.036, 0.062, 0.86, 14);
const bandGeo = new THREE.CylinderGeometry(0.043, 0.047, 0.1, 14);

const REST = [
  { x: 0.27, y: -0.23, z: -0.5 },
  { x: -0.27, y: -0.23, z: -0.5 },
];

/** 손 그룹의 자식 = [오른팔, 왼팔]; 오른팔의 셋째 자식 = 붕대 */
export function poseHands(g: THREE.Group, sh: SceneShared, now: number, speed: number, hurt: boolean, healing: boolean) {
  const { kind, at, n } = sh.act;
  const u = now - at;
  for (let i = 0; i < 2; i++) {
    const arm = g.children[i];
    if (!arm) continue;
    const r = REST[i];
    const sway = Math.sin(now * 0.011 + i * Math.PI) * 0.025 * speed;
    let { x, y, z } = r;
    y += sway + (hurt ? -0.03 : 0);
    if (healing) {
      const w = (now / HEAL_MS) * Math.PI * 6;
      x = i === 0 ? 0.1 : 0.06 + Math.cos(w) * 0.09;
      y = i === 0 ? -0.2 : -0.17 + Math.sin(w) * 0.07;
      z = i === 0 ? -0.5 : -0.44;
    } else if (kind === "punch" && u < 260 && n % 2 === i) {
      const k = Math.sin(Math.min(1, u / 260) * Math.PI);
      x += (0.02 * (i === 0 ? 1 : -1) - x) * k;
      y += (-0.07 - y) * k;
      z -= 0.42 * k;
    } else if (kind === "push" && u < 340) {
      const k = Math.sin(Math.min(1, u / 340) * Math.PI);
      x += (0.12 * (i === 0 ? 1 : -1) - x) * k;
      y += (-0.1 - y) * k;
      z -= 0.36 * k;
    }
    arm.position.set(x, y, z);
  }
  const band = g.children[0]?.children[2];
  if (band) band.visible = hurt || healing;
}

const FpHands = forwardRef<THREE.Group, { color: string }>(function FpHands({ color }, ref) {
  return (
    <group ref={ref} visible={false}>
      {[1, -1].map((sgn) => (
        <group key={sgn}>
          <mesh geometry={fistGeo} scale={[1, 0.85, 1.05]}>
            <meshStandardMaterial color="#eebd98" roughness={0.7} />
          </mesh>
          {/* 쥔 손가락 네 개 + 엄지 */}
          {[-1.5, -0.5, 0.5, 1.5].map((f) => (
            <mesh key={f} geometry={fingerGeo} position={[f * 0.021, 0.008, -0.043]}>
              <meshStandardMaterial color="#e3ad86" roughness={0.7} />
            </mesh>
          ))}
          <mesh geometry={fingerGeo} position={[sgn * -0.036, 0.012, -0.016]} rotation={[1.2, 0, sgn * 0.5]}>
            <meshStandardMaterial color="#e8b48e" roughness={0.7} />
          </mesh>
          <mesh geometry={sleeveGeo} position={[sgn * 0.058, -0.16, 0.432]} rotation={[Math.PI / 2 + 0.35, 0, sgn * -0.13]}>
            <meshStandardMaterial color={color} roughness={0.8} />
          </mesh>
          {sgn === 1 && (
            <mesh geometry={bandGeo} position={[0.012, -0.035, 0.09]} rotation={[Math.PI / 2 + 0.35, 0, -0.13]} visible={false}>
              <meshStandardMaterial color="#f8fafc" roughness={0.9} />
            </mesh>
          )}
        </group>
      ))}
    </group>
  );
});

export default FpHands;
