"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { DISH_INFO, ING_INFO, SEAT_COLORS } from "../data";
import type { GameEvent } from "../sim";

/**
 * 3D 연출 (룰북 §11): 🔪 손질 조각 · 🍲 넣기 김 · ✓ 다 익음 고리 · ⬛ 탐 연기 · 🔥 불 폭발 · 🧯 소화 흰 가루 ·
 * 🍽️ 담기 반짝 · 💰 서빙 금빛 폭죽 · 😠 화남 빨간 고리 · 🧽 설거지 거품 · 🎯 골인 · 🙌 받기 · 🥚 깨짐 · 🐈 쫓아냄.
 * 각 연출은 시작 시각(`at`, performance.now ms)부터 스스로 움직이고 수명이 끝나면 숨는다.
 */

export interface FxItem {
  ev: GameEvent;
  at: number;
}

const ringGeo = new THREE.RingGeometry(0.85, 1, 48);
const sparkGeo = new THREE.OctahedronGeometry(0.08, 0);
const dropGeo = new THREE.SphereGeometry(0.07, 6, 4);
const puffGeo = new THREE.SphereGeometry(0.16, 8, 6);
const chipGeo = new THREE.BoxGeometry(0.08, 0.03, 0.08);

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
      <meshBasicMaterial ref={mat} color={color} transparent depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
    </mesh>
  );
}

function Burst({ at, x, z, y = 0.3, colors, n, power, geo = sparkGeo, life = 700, gravity = 7, grow = false }: { at: number; x: number; z: number; y?: number; colors: string[]; n: number; power: number; geo?: THREE.BufferGeometry; life?: number; gravity?: number; grow?: boolean }) {
  const group = useRef<THREE.Group>(null);
  const dirs = useMemo(
    () =>
      Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2 + Math.sin(at * 0.013 + i * 7.1) * 0.5;
        const up = 0.7 + Math.abs(Math.sin(at * 0.37 + i * 3.3)) * 1.3;
        const sp = (0.5 + Math.abs(Math.cos(at * 0.11 + i)) * 0.9) * power;
        return { v: new THREE.Vector3(Math.cos(a) * sp, up * power, Math.sin(a) * sp), spin: (i % 3) - 1 };
      }),
    [at, n, power],
  );
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const u = (performance.now() - at) / 1000;
    if (u * 1000 > life || u < 0) {
      g.visible = false;
      return;
    }
    g.visible = true;
    const k = (u * 1000) / life;
    g.children.forEach((c, i) => {
      const d = dirs[i];
      c.position.set(d.v.x * u * 2.2, d.v.y * u * 2.2 - gravity * u * u, d.v.z * u * 2.2);
      c.rotation.set(u * 9 * d.spin, u * 7, 0);
      c.scale.setScalar(grow ? 0.4 + k * 1.6 : Math.max(0.01, 1 - k));
    });
  });
  return (
    <group ref={group} position={[x, y, z]}>
      {dirs.map((_, i) => (
        <mesh key={i} geometry={geo}>
          <meshBasicMaterial color={i % 4 === 0 ? "#ffffff" : colors[i % colors.length]} toneMapped={false} transparent={grow} opacity={grow ? 0.7 : 1} depthWrite={!grow} />
        </mesh>
      ))}
    </group>
  );
}

export function FxLayer({ items }: { items: FxItem[] }) {
  return (
    <>
      {items.map((it) => {
        const { ev, at } = it;
        const key = ev.id;
        switch (ev.k) {
          case "chopped":
            return <Burst key={key} at={at} x={ev.x} z={ev.z} y={1.0} colors={[ING_INFO[ev.ing].color, "#ffffff"]} n={10} power={0.45} geo={chipGeo} life={520} gravity={6} />;
          case "insert":
            return ev.start ? <Burst key={key} at={at} x={ev.x} z={ev.z} y={1.1} colors={["#e2e8f0", "#f8fafc"]} n={6} power={0.25} geo={puffGeo} life={700} gravity={-1.5} grow /> : <Ring key={key} at={at} x={ev.x} z={ev.z} y={1.0} color="#fde68a" radius={0.6} life={360} />;
          case "cookDone":
            return <Ring key={key} at={at} x={ev.x} z={ev.z} y={1.0} color="#34d399" radius={0.9} life={520} />;
          case "burnt":
            return <Burst key={key} at={at} x={ev.x} z={ev.z} y={1.1} colors={["#1f2937", "#374151", "#4b5563"]} n={8} power={0.3} geo={puffGeo} life={1200} gravity={-1.2} grow />;
          case "fire":
            return (
              <group key={key}>
                <Ring at={at} x={ev.x} z={ev.z} y={0.98} color="#f97316" radius={1.6} life={520} />
                <Burst at={at} x={ev.x} z={ev.z} y={1.1} colors={["#f97316", "#facc15", "#ef4444"]} n={18} power={1.1} life={700} />
              </group>
            );
          case "out":
            return <Burst key={key} at={at} x={ev.x} z={ev.z} y={1.0} colors={["#f8fafc", "#e2e8f0", "#cbd5e1"]} n={14} power={0.5} geo={puffGeo} life={1000} gravity={-0.6} grow />;
          case "plate":
            return ev.dish === "burnt" ? null : <Burst key={key} at={at} x={ev.x} z={ev.z} y={1.05} colors={[DISH_INFO[ev.dish].color, "#fde68a"]} n={8} power={0.4} geo={dropGeo} life={480} gravity={4} />;
          case "serve":
            return (
              <group key={key}>
                <Ring at={at} x={ev.x} z={ev.z} y={0.8} color="#fbbf24" radius={1.4} life={500} />
                <Burst at={at} x={ev.x} z={ev.z} y={1.0} colors={["#fbbf24", "#fde68a", DISH_INFO[ev.dish].color]} n={ev.tip > 0 ? 18 : 10} power={0.9} life={800} />
              </group>
            );
          case "angry":
            return (
              <group key={key}>
                <Ring at={at} x={ev.x} z={ev.z} y={0.8} color="#ef4444" radius={1.6} life={600} />
                <Burst at={at} x={ev.x} z={ev.z} y={1.3} colors={["#ef4444", "#7f1d1d"]} n={8} power={0.5} geo={dropGeo} life={600} />
              </group>
            );
          case "washed":
            return <Burst key={key} at={at} x={ev.x} z={ev.z} y={1.0} colors={["#bae6fd", "#e0f2fe", "#ffffff"]} n={10} power={0.35} geo={dropGeo} life={700} gravity={-0.8} grow />;
          case "throw":
            return null;
          case "catch":
            return <Ring key={key} at={at} x={ev.x} z={ev.z} color={SEAT_COLORS[ev.s % 6]} radius={1.0} life={420} />;
          case "goal":
            return (
              <group key={key}>
                <Ring at={at} x={ev.x} z={ev.z} y={1.0} color="#fbbf24" radius={1.2} life={480} />
                <Burst at={at} x={ev.x} z={ev.z} y={1.1} colors={["#fbbf24", "#fde68a"]} n={14} power={0.9} life={700} />
              </group>
            );
          case "eggBreak":
            return (
              <group key={key}>
                <Burst at={at} x={ev.x} z={ev.z} y={0.15} colors={["#fef9c3", "#facc15", "#ffffff"]} n={14} power={0.7} geo={dropGeo} life={600} />
                <Ring at={at} x={ev.x} z={ev.z} color="#facc15" radius={0.9} life={420} />
              </group>
            );
          case "catDrop":
            return <Burst key={key} at={at} x={ev.x} z={ev.z} y={0.5} colors={["#fb923c", "#fde68a"]} n={10} power={0.7} life={500} />;
          default:
            return null;
        }
      })}
    </>
  );
}
