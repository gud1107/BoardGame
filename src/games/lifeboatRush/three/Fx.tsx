"use client";

import { memo, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

/**
 * 3D 연출 (룰북 §11). 보드가 스냅샷 이벤트를 위치가 정해진 연출 조각(FxItem)으로 바꿔 넘긴다:
 * 🤚 밀치기 타격 불꽃, 보트 밖으로 밀려남, 🔒 잠김 초록 빛기둥, 문 열림 고리, 🕳️ 구멍 물보라,
 * 🌊 파도 물결, 풍덩 물기둥, 살아남은 보트 금빛 폭죽, 몸 부딪힘.
 * 각 연출은 시작 시각(`at`, performance.now ms)부터 스스로 움직이고 수명이 끝나면 숨는다.
 */

export type FxKind = "shove" | "kick" | "lock" | "door" | "leak" | "splash" | "saved" | "bump" | "enter" | "wave";

export interface FxItem {
  id: number;
  at: number;
  kind: FxKind;
  x: number;
  z: number;
  y?: number;
  color?: string;
  /** 방향 (파도) */
  dir?: number;
}

const ringGeo = new THREE.RingGeometry(0.85, 1, 48);
const sparkGeo = new THREE.OctahedronGeometry(0.08, 0);
const dropGeo = new THREE.SphereGeometry(0.08, 6, 4);

function Ring({ at, x, z, y = 0.05, color, radius, life = 520 }: { at: number; x: number; z: number; y?: number; color: string; radius: number; life?: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(() => {
    const m = ref.current;
    if (!m || !mat.current) return;
    const u = (performance.now() - at) / life;
    if (u >= 1 || u < 0) {
      m.visible = false;
      return;
    }
    m.visible = true;
    const e = 1 - (1 - u) * (1 - u);
    m.scale.set(radius * (0.15 + e * 0.85), radius * (0.15 + e * 0.85), 1);
    mat.current.opacity = (1 - u) * 0.85;
  });
  return (
    <mesh ref={ref} geometry={ringGeo} position={[x, y, z]} rotation-x={-Math.PI / 2}>
      <meshBasicMaterial ref={mat} color={color} transparent depthWrite={false} side={THREE.DoubleSide} />
    </mesh>
  );
}

/** 튀는 조각 (불꽃·물방울) — 포물선으로 날아가며 작아진다 */
function Burst({ at, x, z, y = 0.3, color, n, power, geo = sparkGeo, life = 700, gravity = 7, glow = false, up = 1 }: { at: number; x: number; z: number; y?: number; color: string; n: number; power: number; geo?: THREE.BufferGeometry; life?: number; gravity?: number; glow?: boolean; up?: number }) {
  const group = useRef<THREE.Group>(null);
  const dirs = useMemo(
    () =>
      Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2 + Math.sin(at * 0.013 + i * 7.1) * 0.5;
        const vy = (0.7 + Math.abs(Math.sin(at * 0.37 + i * 3.3)) * 1.3) * up;
        const sp = (0.5 + Math.abs(Math.cos(at * 0.11 + i)) * 0.9) * power;
        return { v: new THREE.Vector3(Math.cos(a) * sp, vy * power, Math.sin(a) * sp), spin: (i % 3) - 1 };
      }),
    [at, n, power, up],
  );
  // 조각마다 재질을 새로 만들지 않고 연출 하나에 두 개(흰색·본색)만
  const mats = useMemo(() => {
    const make = (c: string) => (glow ? new THREE.MeshBasicMaterial({ color: c, toneMapped: false }) : new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0.2 }));
    return [make("#ffffff"), make(color)];
  }, [glow, color]);
  useEffect(() => () => mats.forEach((m) => m.dispose()), [mats]);
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const u = (performance.now() - at) / 1000;
    if (u * 1000 > life || u < 0) {
      g.visible = false;
      return;
    }
    g.visible = true;
    g.children.forEach((c, i) => {
      const d = dirs[i];
      c.position.set(d.v.x * u * 2.2, d.v.y * u * 2.2 - gravity * u * u, d.v.z * u * 2.2);
      c.rotation.set(u * 9 * d.spin, u * 7, 0);
      c.scale.setScalar(Math.max(0.01, 1 - (u * 1000) / life));
    });
  });
  return (
    <group ref={group} position={[x, y, z]}>
      {dirs.map((_, i) => (
        <mesh key={i} geometry={geo} material={mats[i % 3 === 0 ? 0 : 1]} />
      ))}
    </group>
  );
}

/** 위로 솟는 빛기둥 */
function Pillar({ at, x, z, y = 0, color, life = 800, radius = 0.9, height = 5 }: { at: number; x: number; z: number; y?: number; color: string; life?: number; radius?: number; height?: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(() => {
    const m = ref.current;
    if (!m || !mat.current) return;
    const u = (performance.now() - at) / life;
    if (u >= 1 || u < 0) {
      m.visible = false;
      return;
    }
    m.visible = true;
    m.scale.set(1 - u * 0.5, 0.3 + u * 1.1, 1 - u * 0.5);
    mat.current.opacity = (1 - u) * 0.5;
  });
  return (
    <mesh ref={ref} position={[x, y + height / 2, z]}>
      <cylinderGeometry args={[radius, radius, height, 20, 1, true]} />
      <meshBasicMaterial ref={mat} color={color} transparent depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
    </mesh>
  );
}

/** 물기둥 (풍덩) — 위로 솟았다 퍼지는 하얀 물보라 */
function Splash({ at, x, z, y }: { at: number; x: number; z: number; y: number }) {
  return (
    <group>
      <Burst at={at} x={x} z={z} y={y} color="#bae6fd" n={22} power={1.3} geo={dropGeo} life={1100} gravity={9} up={1.8} />
      <Ring at={at} x={x} z={z} y={y + 0.02} color="#e0f2fe" radius={2.4} life={900} />
      <Ring at={at + 180} x={x} z={z} y={y + 0.02} color="#ffffff" radius={1.5} life={700} />
    </group>
  );
}

export const FxLayer = memo(function FxLayer({ items }: { items: FxItem[] }) {
  return (
    <>
      {items.map((it) => {
        const { at, x, z } = it;
        const key = it.id;
        const y = it.y ?? 0;
        switch (it.kind) {
          case "shove":
            return <Burst key={key} at={at} x={x} z={z} y={y + 0.9} color={it.color ?? "#fde68a"} n={10} power={0.8} glow life={450} />;
          case "kick":
            return (
              <group key={key}>
                <Burst at={at} x={x} z={z} y={y + 0.6} color="#fb7185" n={12} power={1} glow life={550} />
                <Ring at={at} x={x} z={z} y={y + 0.05} color="#fb7185" radius={1.4} life={450} />
              </group>
            );
          case "lock":
            return (
              <group key={key}>
                <Pillar at={at} x={x} z={z} y={y} color="#4ade80" radius={1.5} />
                <Ring at={at} x={x} z={z} y={y + 0.06} color="#86efac" radius={2.2} life={600} />
                <Burst at={at} x={x} z={z} y={y + 1.2} color="#4ade80" n={14} power={0.9} glow />
              </group>
            );
          case "door":
            return <Ring key={key} at={at} x={x} z={z} y={y + 0.06} color={it.color ?? "#fde047"} radius={1.2} life={700} />;
          case "enter":
            return <Ring key={key} at={at} x={x} z={z} y={y + 0.05} color={it.color ?? "#e2e8f0"} radius={0.9} life={380} />;
          case "leak":
            return (
              <group key={key}>
                <Burst at={at} x={x} z={z} y={y + 0.2} color="#38bdf8" n={20} power={1.1} geo={dropGeo} life={900} up={1.6} />
                <Ring at={at} x={x} z={z} y={y + 0.06} color="#0ea5e9" radius={2} life={700} />
              </group>
            );
          case "splash":
            return <Splash key={key} at={at} x={x} z={z} y={y} />;
          case "saved":
            return (
              <group key={key}>
                <Pillar at={at} x={x} z={z} y={y} color="#fbbf24" radius={1.6} life={1100} height={7} />
                <Burst at={at} x={x} z={z} y={y + 1.6} color="#fbbf24" n={20} power={1.2} glow life={1000} />
              </group>
            );
          case "bump":
            return <Burst key={key} at={at} x={x} z={z} y={y + 0.8} color="#e2e8f0" n={6} power={0.5} geo={dropGeo} life={380} />;
          case "wave":
            return (
              <group key={key}>
                <Ring at={at} x={x} z={z} y={y + 0.1} color="#7dd3fc" radius={9} life={1300} />
                <Ring at={at + 250} x={x} z={z} y={y + 0.1} color="#e0f2fe" radius={7} life={1100} />
              </group>
            );
          default:
            return null;
        }
      })}
    </>
  );
});
