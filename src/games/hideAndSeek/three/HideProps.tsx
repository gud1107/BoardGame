"use client";

import { createContext, useContext, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { PropKind } from "../house";

/**
 * 한밤의 숨바꼭질 전용 숨을 곳 가구 — 사람이 "안·뒤"에 들어가 실제로 가려지는 모양.
 * 옷장·신발장·팬트리·싱크대는 문, 상자·트렁크·장난감 상자·빨래 바구니는 뚜껑, 식탁·피아노·침대·화장대는
 * 바닥까지 내려오는 천, 커튼·샤워 커튼·흰 천·이불·방수포는 몸을 덮는다.
 *
 * - `open` (0~1): 뒤질 때·들켰을 때 문이 열리고 뚜껑이 들리고 천이 걷힌다 (`PropRig`가 프레임마다 정한다).
 * - `ghost`: 내가 그 안에 숨어 있으면 나에게만 반투명 — 내 모습이 가구 안에 보인다.
 * 원점 = 가구 바닥 가운데, +z = 방 쪽 앞. (공용 `Props.tsx`는 다른 게임들이 그대로 쓴다.)
 */

type V3 = [number, number, number];

interface PropState {
  ghost: boolean;
  /** 열린 정도 0~1 — PropRig가 매 프레임 바꾼다 */
  openRef: RefObject<number>;
}

const Ctx = createContext<PropState>({ ghost: false, openRef: { current: 0 } });

function Mat({ c, r = 0.75, m = 0, glow }: { c: string; r?: number; m?: number; glow?: string }) {
  const { ghost } = useContext(Ctx);
  return <meshStandardMaterial color={c} roughness={r} metalness={m} emissive={glow ?? "#000000"} emissiveIntensity={glow ? 0.6 : 0} transparent={ghost} opacity={ghost ? 0.26 : 1} depthWrite={!ghost} />;
}

function Box({ p, s, c, r, m, rot }: { p: V3; s: V3; c: string; r?: number; m?: number; rot?: V3 }) {
  return (
    <mesh position={p} rotation={rot}>
      <boxGeometry args={s} />
      <Mat c={c} r={r} m={m} />
    </mesh>
  );
}

function Cyl({ p, rt, rb, h, c, rot, seg = 16, open = false, r }: { p: V3; rt: number; rb: number; h: number; c: string; rot?: V3; seg?: number; open?: boolean; r?: number }) {
  return (
    <mesh position={p} rotation={rot}>
      <cylinderGeometry args={[rt, rb, h, seg, 1, open]} />
      <Mat c={c} r={r} />
    </mesh>
  );
}

function Blob({ p, s, c, r = 0.95 }: { p: V3; s: V3; c: string; r?: number }) {
  return (
    <mesh position={p} scale={s}>
      <sphereGeometry args={[1, 16, 12]} />
      <Mat c={c} r={r} />
    </mesh>
  );
}

/** 열림에 따라 `pivot`을 축으로 돈다 (문·뚜껑·천 들추기) */
function Hinge({ pivot, axis, angle, children }: { pivot: V3; axis: "x" | "y" | "z"; angle: number; children: ReactNode }) {
  const { openRef } = useContext(Ctx);
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    if (ref.current) ref.current.rotation[axis] = angle * openRef.current;
  });
  return (
    <group position={pivot}>
      <group ref={ref}>
        <group position={[-pivot[0], -pivot[1], -pivot[2]]}>{children}</group>
      </group>
    </group>
  );
}

/** 열림에 따라 `by`만큼 밀린다 (소파·화분 빼기, 코트 헤치기) */
function Slide({ by, children }: { by: V3; children: ReactNode }) {
  const { openRef } = useContext(Ctx);
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    if (ref.current) ref.current.position.set(by[0] * openRef.current, by[1] * openRef.current, by[2] * openRef.current);
  });
  return <group ref={ref}>{children}</group>;
}

/** 열림에 따라 `origin` 쪽으로 x를 오므린다 (커튼 걷기) */
function Bunch({ origin, min = 0.22, children }: { origin: number; min?: number; children: ReactNode }) {
  const { openRef } = useContext(Ctx);
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    if (ref.current) ref.current.scale.x = 1 - (1 - min) * openRef.current;
  });
  return (
    <group position={[origin, 0, 0]}>
      <group ref={ref}>
        <group position={[-origin, 0, 0]}>{children}</group>
      </group>
    </group>
  );
}

/** 문 달린 장 (옆·뒤·위·아래 판 + 앞문) — 안이 비어 있어 문이 열리면 숨은 사람이 보인다 */
function Cabinet({ w, h, d, c, door, y0 = 0, doors = 2 }: { w: number; h: number; d: number; c: string; door: string; y0?: number; doors?: 1 | 2 }) {
  const t = 0.04;
  const cy = y0 + h / 2;
  // 두 문짝은 가운데서 살짝 겹친다 (틈으로 안이 비치지 않게)
  const leaf = doors === 2 ? w / 2 + 0.01 : w - 0.02;
  return (
    <group>
      <Box p={[0, cy, -d / 2 + t / 2]} s={[w, h, t]} c={c} />
      <Box p={[-w / 2 + t / 2, cy, 0]} s={[t, h, d]} c={c} />
      <Box p={[w / 2 - t / 2, cy, 0]} s={[t, h, d]} c={c} />
      <Box p={[0, y0 + h - t / 2, 0]} s={[w, t, d]} c={c} />
      <Box p={[0, y0 + t / 2, 0]} s={[w, t, d]} c={c} />
      <Hinge pivot={[-w / 2, 0, d / 2]} axis="y" angle={-1.9}>
        <Box p={[-w / 2 + leaf / 2, cy, d / 2 - 0.015]} s={[leaf, h - 0.04, 0.03]} c={door} />
        <Box p={[-w / 2 + leaf - 0.07, cy, d / 2 + 0.02]} s={[0.03, 0.14, 0.03]} c="#d4af37" m={0.7} r={0.3} />
      </Hinge>
      {doors === 2 && (
        <Hinge pivot={[w / 2, 0, d / 2]} axis="y" angle={1.9}>
          <Box p={[w / 2 - leaf / 2, cy, d / 2 + 0.012]} s={[leaf, h - 0.04, 0.03]} c={door} />
          <Box p={[w / 2 - leaf + 0.07, cy, d / 2 + 0.02]} s={[0.03, 0.14, 0.03]} c="#d4af37" m={0.7} r={0.3} />
        </Hinge>
      )}
    </group>
  );
}

/** 바닥까지 내려오는 천 (식탁보·피아노 덮개·침대 스커트·화장대 천) — 앞자락이 들린다 */
function Drape({ w, d, top, c, hem }: { w: number; d: number; top: number; c: string; hem?: string }) {
  const t = 0.025;
  const h = top - 0.03;
  const cy = 0.03 + h / 2;
  return (
    <group>
      <Box p={[0, cy, -d / 2]} s={[w, h, t]} c={c} r={0.95} />
      <Box p={[-w / 2, cy, 0]} s={[t, h, d]} c={c} r={0.95} />
      <Box p={[w / 2, cy, 0]} s={[t, h, d]} c={c} r={0.95} />
      <Hinge pivot={[0, top, d / 2]} axis="x" angle={-1.35}>
        <Box p={[0, cy, d / 2]} s={[w, h, t]} c={c} r={0.95} />
        {hem && <Box p={[0, 0.06, d / 2 + 0.015]} s={[w, 0.05, 0.01]} c={hem} r={0.9} />}
      </Hinge>
    </group>
  );
}

function Shoe({ p, c }: { p: V3; c: string }) {
  return <Box p={p} s={[0.12, 0.08, 0.26]} c={c} />;
}

export default function HideProp({ kind }: { kind: PropKind }) {
  switch (kind) {
    case "shelf":
      // 벽에서 띄워 둔 큰 공구 선반 — 뒤판이 막혀 있어 뒤에 웅크리면 안 보인다
      return (
        <Slide by={[0.25, 0, 0.35]}>
          <Box p={[0, 1.05, -0.2]} s={[1.4, 2.1, 0.08]} c="#5a3d22" />
          <Box p={[-0.68, 1.05, 0]} s={[0.05, 2.1, 0.5]} c="#6b4a2b" />
          <Box p={[0.68, 1.05, 0]} s={[0.05, 2.1, 0.5]} c="#6b4a2b" />
          {[0.08, 0.6, 1.15, 1.7, 2.08].map((y) => (
            <Box key={y} p={[0, y, 0.02]} s={[1.36, 0.05, 0.46]} c="#8a6a45" />
          ))}
          <Box p={[-0.35, 1.32, 0.05]} s={[0.38, 0.3, 0.32]} c="#c0392b" m={0.4} />
          <Box p={[0.3, 0.78, 0.05]} s={[0.48, 0.3, 0.32]} c="#2e86c1" m={0.3} />
          <Box p={[0.25, 1.85, 0.05]} s={[0.5, 0.25, 0.3]} c="#7f8c8d" m={0.5} />
          <Cyl p={[-0.4, 0.3, 0.05]} rt={0.12} rb={0.12} h={0.38} c="#27ae60" />
          <Box p={[0.35, 0.28, 0.05]} s={[0.4, 0.32, 0.36]} c="#b9874f" r={0.9} />
        </Slide>
      );
    case "bike":
      // 방수포를 덮어 둔 짐 더미 + 앞에 세운 자전거
      return (
        <group>
          <group position={[0, 0, 0.42]}>
            <Cyl p={[-0.5, 0.36, 0]} rt={0.34} rb={0.34} h={0.05} c="#1c1c1c" rot={[Math.PI / 2, 0, 0]} />
            <Cyl p={[0.5, 0.36, 0]} rt={0.34} rb={0.34} h={0.05} c="#1c1c1c" rot={[Math.PI / 2, 0, 0]} />
            <Box p={[0, 0.6, 0]} s={[0.95, 0.05, 0.05]} c="#e74c3c" m={0.5} />
            <Box p={[-0.1, 0.45, 0]} s={[0.05, 0.4, 0.05]} c="#e74c3c" m={0.5} rot={[0, 0, 0.5]} />
            <Box p={[-0.28, 0.82, 0]} s={[0.24, 0.06, 0.12]} c="#333" />
            <Box p={[0.42, 0.92, 0]} s={[0.05, 0.05, 0.5]} c="#999" m={0.6} />
          </group>
          <Hinge pivot={[0, 0, -0.85]} axis="x" angle={-1.15}>
            <Blob p={[0, 0, -0.28]} s={[0.72, 1.12, 0.6]} c="#3d5a6c" r={0.85} />
            <Box p={[0, 0.03, -0.28]} s={[1.4, 0.06, 1.15]} c="#34495e" r={0.9} />
          </Hinge>
        </group>
      );
    case "boxes":
      // 사람이 쏙 들어가는 큰 이삿짐 상자 + 옆 작은 상자들
      return (
        <group>
          <Box p={[0, 0.5, -0.47]} s={[0.94, 1.0, 0.04]} c="#b9874f" r={0.9} />
          <Box p={[0, 0.5, 0.47]} s={[0.94, 1.0, 0.04]} c="#c99a5f" r={0.9} />
          <Box p={[-0.47, 0.5, 0]} s={[0.04, 1.0, 0.98]} c="#b0824a" r={0.9} />
          <Box p={[0.47, 0.5, 0]} s={[0.04, 1.0, 0.98]} c="#b0824a" r={0.9} />
          <Box p={[0, 0.5, 0.49]} s={[0.94, 0.08, 0.01]} c="#e8d5a8" r={0.8} />
          <Hinge pivot={[-0.47, 1.0, 0]} axis="z" angle={2.3}>
            <Box p={[-0.235, 1.0, 0]} s={[0.47, 0.03, 0.96]} c="#c99a5f" r={0.9} />
          </Hinge>
          <Hinge pivot={[0.47, 1.0, 0]} axis="z" angle={-2.3}>
            <Box p={[0.235, 1.0, 0]} s={[0.47, 0.03, 0.96]} c="#b9874f" r={0.9} />
          </Hinge>
          <Box p={[-0.66, 0.2, 0.25]} s={[0.3, 0.4, 0.4]} c="#a97a45" r={0.9} />
          <Box p={[0.64, 0.25, -0.2]} s={[0.3, 0.5, 0.45]} c="#b0824a" r={0.9} />
          <Box p={[0.64, 0.62, -0.2]} s={[0.26, 0.24, 0.3]} c="#c99a5f" r={0.9} />
        </group>
      );
    case "shoecab":
      return (
        <group>
          <Cabinet w={1.0} h={1.9} d={0.7} c="#cdb48e" door="#d8c3a0" />
          <Shoe p={[-0.25, 0.09, 0.1]} c="#2c3e50" />
          <Shoe p={[0.3, 0.06, 0.48]} c="#e74c3c" />
          <Shoe p={[0.45, 0.06, 0.52]} c="#e74c3c" />
        </group>
      );
    case "coats":
      // 벽 고리에 긴 코트를 빽빽이 — 뒤에 서면 발끝만 살짝
      return (
        <group>
          <Box p={[0, 1.85, -0.32]} s={[1.2, 0.08, 0.06]} c="#5d4037" />
          <Slide by={[-0.32, 0, 0.05]}>
            <Box p={[-0.38, 1.12, 0.1]} s={[0.44, 1.46, 0.24]} c="#34495e" r={0.95} />
            <Box p={[-0.38, 1.82, 0.0]} s={[0.2, 0.1, 0.3]} c="#2c3e50" r={0.9} />
          </Slide>
          <Box p={[0, 1.1, 0.16]} s={[0.46, 1.5, 0.22]} c="#a0522d" r={0.95} />
          <Slide by={[0.32, 0, 0.05]}>
            <Box p={[0.38, 1.12, 0.1]} s={[0.44, 1.46, 0.26]} c="#8e44ad" r={0.95} />
            <Blob p={[0.45, 1.6, 0.25]} s={[0.12, 0.1, 0.06]} c="#f5cba7" />
          </Slide>
          <Box p={[-0.15, 1.88, 0.2]} s={[0.3, 0.12, 0.2]} c="#c0392b" r={0.9} />
        </group>
      );
    case "sofa":
      // 등받이가 높은 소파 — 뒤에 웅크리면 앞에선 안 보인다. 뒤지면 소파를 앞으로 확 뺀다
      return (
        <Slide by={[0, 0, 0.55]}>
          <Box p={[0, 0.24, 0.05]} s={[2.0, 0.48, 0.8]} c="#b03a2e" r={0.9} />
          <Box p={[0, 0.58, -0.33]} s={[2.0, 1.1, 0.26]} c="#a93226" r={0.9} />
          <Box p={[-0.92, 0.55, 0]} s={[0.18, 0.5, 0.9]} c="#a93226" r={0.9} />
          <Box p={[0.92, 0.55, 0]} s={[0.18, 0.5, 0.9]} c="#a93226" r={0.9} />
          <Box p={[-0.4, 0.62, -0.1]} s={[0.42, 0.34, 0.14]} c="#f5cba7" r={0.9} />
          <Box p={[0.45, 0.6, -0.12]} s={[0.4, 0.3, 0.14]} c="#7fb3d5" r={0.9} />
          <Box p={[0, 1.08, -0.4]} s={[1.9, 0.12, 0.12]} c="#922b21" r={0.9} />
        </Slide>
      );
    case "curtain":
      // 바닥까지 내려오는 두꺼운 커튼 — 뒤지면 양쪽으로 걷힌다
      return (
        <group>
          <Box p={[0, 1.3, -0.36]} s={[1.2, 1.4, 0.05]} c="#1b2a49" />
          <mesh position={[0, 1.3, -0.33]}>
            <planeGeometry args={[1.05, 1.25]} />
            <meshBasicMaterial color="#5b6fa8" toneMapped={false} transparent opacity={0.85} />
          </mesh>
          <Box p={[0, 2.12, 0]} s={[1.7, 0.05, 0.05]} c="#6d4c41" />
          <Bunch origin={-0.8}>
            {[-0.66, -0.4, -0.14].map((x, i) => (
              <Box key={x} p={[x, 1.08, 0.02 + (i % 2) * 0.045]} s={[0.3, 2.04, 0.06]} c={i % 2 ? "#1e8449" : "#239b56"} r={0.95} />
            ))}
          </Bunch>
          <Bunch origin={0.8}>
            {[0.12, 0.38, 0.64].map((x, i) => (
              <Box key={x} p={[x, 1.08, 0.02 + ((i + 1) % 2) * 0.045]} s={[0.3, 2.04, 0.06]} c={i % 2 ? "#239b56" : "#1e8449"} r={0.95} />
            ))}
          </Bunch>
        </group>
      );
    case "piano":
      // 천을 씌워 둔 그랜드 피아노 — 천이 바닥까지 내려와 밑에 들어가면 안 보인다
      return (
        <group>
          <Box p={[0, 1.0, 0]} s={[1.26, 0.07, 1.26]} c="#3a1f2e" r={0.95} />
          <Box p={[0.1, 1.06, 0.15]} s={[0.42, 0.02, 0.3]} c="#f5f5f5" r={0.6} />
          <Drape w={1.24} d={1.24} top={1.0} c="#4a2b3c" hem="#c9a227" />
          <Box p={[0, 0.98, 0.64]} s={[1.0, 0.04, 0.02]} c="#f2f2f2" r={0.3} />
        </group>
      );
    case "tub":
      // 욕조 + 사방을 두른 샤워 커튼 (뒤는 벽)
      return (
        <group>
          <Box p={[0, 0.06, 0]} s={[1.7, 0.12, 0.85]} c="#f4f6f7" r={0.2} />
          <Box p={[0, 0.32, 0.39]} s={[1.7, 0.6, 0.08]} c="#fdfefe" r={0.2} />
          <Box p={[0, 0.32, -0.39]} s={[1.7, 0.6, 0.08]} c="#fdfefe" r={0.2} />
          <Box p={[-0.81, 0.32, 0]} s={[0.08, 0.6, 0.85]} c="#fdfefe" r={0.2} />
          <Box p={[0.81, 0.32, 0]} s={[0.08, 0.6, 0.85]} c="#fdfefe" r={0.2} />
          <Box p={[0, 2.1, 0.45]} s={[1.8, 0.04, 0.04]} c="#bdc3c7" m={0.8} />
          <Box p={[-0.88, 2.1, 0]} s={[0.04, 0.04, 0.9]} c="#bdc3c7" m={0.8} />
          <Box p={[0.88, 2.1, 0]} s={[0.04, 0.04, 0.9]} c="#bdc3c7" m={0.8} />
          <Box p={[-0.87, 1.34, 0]} s={[0.03, 1.5, 0.88]} c="#f7dc6f" r={0.95} />
          <Box p={[0.87, 1.34, 0]} s={[0.03, 1.5, 0.88]} c="#f7dc6f" r={0.95} />
          <Bunch origin={-0.88} min={0.18}>
            {[-0.7, -0.35, 0, 0.35, 0.7].map((x, i) => (
              <Box key={x} p={[x, 1.34, 0.45 + (i % 2) * 0.04]} s={[0.38, 1.5, 0.03]} c={i % 2 ? "#f9e79f" : "#f7dc6f"} r={0.95} />
            ))}
          </Bunch>
        </group>
      );
    case "washer":
      // 세탁기 + 이불 빨래를 넌 건조대 — 건조대 뒤에 웅크린다
      return (
        <group>
          <Box p={[-0.42, 0.43, 0]} s={[0.66, 0.86, 0.66]} c="#ecf0f1" r={0.3} />
          <Cyl p={[-0.42, 0.48, 0.34]} rt={0.2} rb={0.2} h={0.03} c="#85c1e9" rot={[Math.PI / 2, 0, 0]} r={0.15} />
          <Box p={[-0.42, 0.8, 0.34]} s={[0.5, 0.06, 0.02]} c="#5d6d7e" />
          <Box p={[0.5, 1.55, -0.1]} s={[0.92, 0.03, 0.03]} c="#bdc3c7" m={0.7} />
          <Box p={[0.08, 0.78, -0.1]} s={[0.03, 1.56, 0.03]} c="#bdc3c7" m={0.7} rot={[0.12, 0, 0]} />
          <Box p={[0.92, 0.78, -0.1]} s={[0.03, 1.56, 0.03]} c="#bdc3c7" m={0.7} rot={[0.12, 0, 0]} />
          <Hinge pivot={[0.5, 1.55, 0.12]} axis="x" angle={-1.25}>
            <Box p={[0.5, 0.81, 0.12]} s={[0.84, 1.48, 0.03]} c="#f5b7b1" r={0.95} />
            <Box p={[0.5, 0.14, 0.135]} s={[0.84, 0.06, 0.01]} c="#ec7063" r={0.95} />
          </Hinge>
          <Box p={[0.5, 1.1, -0.36]} s={[0.84, 0.9, 0.03]} c="#d6eaf8" r={0.95} />
        </group>
      );
    case "table":
      // 바닥까지 늘어진 식탁보 — 밑에 들어가면 안 보인다
      return (
        <group>
          <Box p={[0, 0.77, 0]} s={[1.64, 0.04, 0.99]} c="#fdf2e9" r={0.9} />
          <Drape w={1.64} d={0.99} top={0.77} c="#f4d6c6" hem="#c0392b" />
          <Cyl p={[-0.4, 0.82, 0.1]} rt={0.16} rb={0.13} h={0.05} c="#ffffff" r={0.3} />
          <Cyl p={[0.4, 0.82, -0.1]} rt={0.16} rb={0.13} h={0.05} c="#ffffff" r={0.3} />
          <Cyl p={[0, 0.9, 0]} rt={0.05} rb={0.07} h={0.2} c="#a9cce3" r={0.2} />
        </group>
      );
    case "pantry":
      return (
        <group>
          <Cabinet w={1.0} h={2.0} d={0.7} c="#c8a97e" door="#e0c9a6" />
          <Cyl p={[-0.25, 2.1, 0]} rt={0.09} rb={0.09} h={0.2} c="#e67e22" />
          <Cyl p={[0.05, 2.08, 0.05]} rt={0.08} rb={0.08} h={0.16} c="#27ae60" />
          <Cyl p={[0.3, 2.1, -0.05]} rt={0.09} rb={0.09} h={0.2} c="#c0392b" />
        </group>
      );
    case "sink":
      // 싱크대 하부장 — 문을 닫으면 웅크린 사람이 쏙
      return (
        <group>
          <Cabinet w={1.6} h={0.86} d={0.62} c="#d5dbdb" door="#eaeded" />
          <Box p={[0, 0.89, 0]} s={[1.66, 0.06, 0.68]} c="#7f8c8d" r={0.4} m={0.2} />
          <Box p={[0.25, 0.93, 0]} s={[0.6, 0.03, 0.4]} c="#aab7b8" r={0.2} m={0.6} />
          <Box p={[0.25, 1.1, -0.25]} s={[0.04, 0.3, 0.04]} c="#bdc3c7" m={0.8} />
          <Box p={[0.25, 1.24, -0.16]} s={[0.04, 0.04, 0.2]} c="#bdc3c7" m={0.8} />
          <Cyl p={[-0.5, 0.98, 0.05]} rt={0.1} rb={0.1} h={0.12} c="#e74c3c" />
        </group>
      );
    case "hamper":
      // 사람이 들어갈 만큼 큰 빨래 바구니 + 뚜껑, 위로 삐져나온 옷
      return (
        <group>
          <Cyl p={[0, 0.43, 0]} rt={0.5} rb={0.44} h={0.86} c="#c8a165" open seg={18} r={0.95} />
          <Cyl p={[0, 0.02, 0]} rt={0.44} rb={0.44} h={0.04} c="#a0804e" />
          {[0.2, 0.45, 0.7].map((y) => (
            <Cyl key={y} p={[0, y, 0]} rt={0.47 + y * 0.03} rb={0.47 + y * 0.03} h={0.03} c="#9c7a46" open seg={18} />
          ))}
          <Hinge pivot={[0, 0.88, -0.5]} axis="x" angle={-1.7}>
            <Cyl p={[0, 0.89, 0]} rt={0.52} rb={0.52} h={0.05} c="#b8935a" seg={18} />
            <Blob p={[0.15, 0.95, 0.1]} s={[0.22, 0.07, 0.16]} c="#5dade2" />
            <Box p={[-0.3, 0.88, 0.42]} s={[0.14, 0.03, 0.3]} c="#f1948a" rot={[0.9, 0, 0.2]} />
          </Hinge>
        </group>
      );
    case "plant":
      // 잎이 무성한 큰 화분 셋 — 뒤에 웅크린다
      return (
        <Slide by={[0.55, 0, 0.3]}>
          {(
            [
              [-0.42, 0.12, 1.0],
              [0.05, 0.18, 1.2],
              [0.46, 0.08, 0.95],
            ] as const
          ).map(([x, z, k]) => (
            <group key={x} position={[x, 0, z]}>
              <Cyl p={[0, 0.22, 0]} rt={0.22} rb={0.16} h={0.44} c="#a04000" />
              <Blob p={[0, 0.95 * k, 0]} s={[0.36, 0.55 * k, 0.32]} c="#1e8449" />
              <Blob p={[0.12, 1.4 * k, -0.05]} s={[0.28, 0.38 * k, 0.26]} c="#239b56" />
              <Blob p={[-0.15, 1.25 * k, 0.08]} s={[0.24, 0.32 * k, 0.22]} c="#1d8348" />
            </group>
          ))}
        </Slide>
      );
    case "wardrobe":
      return (
        <group>
          <Cabinet w={1.3} h={2.1} d={0.7} c="#6e4b33" door="#8b5e3c" />
          <Box p={[0, 2.16, 0]} s={[1.4, 0.1, 0.78]} c="#5b3a26" />
          <Box p={[0, 1.95, 0]} s={[1.2, 0.03, 0.03]} c="#bdc3c7" m={0.7} />
        </group>
      );
    case "bed":
      // 바닥까지 내려오는 침대 스커트 — 밑에 엎드리면 안 보인다
      return (
        <group>
          <Box p={[0, 0.53, 0]} s={[1.5, 0.16, 2.1]} c="#f8f9f9" r={0.9} />
          <Box p={[0, 0.63, 0.25]} s={[1.52, 0.06, 1.5]} c="#7d3c98" r={0.95} />
          <Box p={[0, 0.65, -0.75]} s={[1.1, 0.12, 0.4]} c="#fdfefe" r={0.9} />
          <Box p={[0, 0.85, -1.03]} s={[1.6, 1.1, 0.08]} c="#5b3a26" />
          <Drape w={1.5} d={2.1} top={0.46} c="#a569bd" />
        </group>
      );
    case "vanity":
      // 치마처럼 천을 두른 화장대 + 거울
      return (
        <group>
          <Box p={[0, 0.76, 0]} s={[1.14, 0.05, 0.72]} c="#f5eef8" r={0.6} />
          <Drape w={1.12} d={0.7} top={0.75} c="#f5b7b1" hem="#c39bd3" />
          <Box p={[0, 1.3, -0.32]} s={[0.8, 1.0, 0.05]} c="#d7bde2" />
          <mesh position={[0, 1.3, -0.29]}>
            <planeGeometry args={[0.66, 0.86]} />
            <meshStandardMaterial color="#d6eaf8" roughness={0.05} metalness={0.9} />
          </mesh>
          <Cyl p={[-0.3, 0.84, 0.1]} rt={0.04} rb={0.05} h={0.12} c="#e91e63" />
        </group>
      );
    case "toybox":
      // 큰 장난감 상자 + 뚜껑 (뚜껑 위 곰 인형)
      return (
        <group>
          <Box p={[0, 0.37, -0.38]} s={[1.1, 0.74, 0.04]} c="#e74c3c" />
          <Box p={[0, 0.37, 0.38]} s={[1.1, 0.74, 0.04]} c="#e74c3c" />
          <Box p={[-0.53, 0.37, 0]} s={[0.04, 0.74, 0.8]} c="#c0392b" />
          <Box p={[0.53, 0.37, 0]} s={[0.04, 0.74, 0.8]} c="#c0392b" />
          <Box p={[0, 0.03, 0]} s={[1.1, 0.06, 0.8]} c="#922b21" />
          <Box p={[0, 0.4, 0.405]} s={[0.9, 0.1, 0.01]} c="#f4d03f" />
          <Hinge pivot={[0, 0.76, -0.4]} axis="x" angle={-1.75}>
            <Box p={[0, 0.77, 0]} s={[1.16, 0.06, 0.84]} c="#f1c40f" />
            <Blob p={[0.3, 0.9, 0.05]} s={[0.13, 0.12, 0.11]} c="#a0522d" />
            <Blob p={[0.3, 1.04, 0.05]} s={[0.1, 0.1, 0.09]} c="#a0522d" />
          </Hinge>
        </group>
      );
    case "tent":
      // 문을 닫은 인디언 텐트
      return (
        <group>
          <mesh position={[0, 0.95, 0]}>
            <coneGeometry args={[0.8, 1.9, 8, 1, true]} />
            <Mat c="#f0e2c4" r={0.95} />
          </mesh>
          <mesh position={[0, 0.5, 0]}>
            <cylinderGeometry args={[0.6, 0.62, 0.08, 8, 1, true]} />
            <Mat c="#e67e22" r={0.95} />
          </mesh>
          {[0, 1.6, 3.2, 4.8].map((a) => (
            <Box key={a} p={[Math.sin(a) * 0.1, 2.0, Math.cos(a) * 0.1]} s={[0.04, 0.45, 0.04]} c="#8d6e63" rot={[Math.cos(a) * 0.3, 0, -Math.sin(a) * 0.3]} />
          ))}
          <Hinge pivot={[-0.32, 0, 0.72]} axis="y" angle={-1.4}>
            <mesh position={[0, 0.62, 0.74]}>
              <planeGeometry args={[0.66, 1.2]} />
              <meshStandardMaterial color="#d35400" roughness={0.95} side={THREE.DoubleSide} />
            </mesh>
          </Hinge>
        </group>
      );
    case "bunk":
      // 이층 침대 — 위층 이불이 늘 불룩해서 그 속에 엎드려도 티가 안 난다
      return (
        <group>
          {[-0.47, 0.47].flatMap((x) => [-0.97, 0.97].map((z) => <Box key={`${x}${z}`} p={[x, 0.85, z]} s={[0.07, 1.7, 0.07]} c="#d0a46a" />))}
          <Box p={[0, 0.3, 0]} s={[0.9, 0.14, 1.9]} c="#5dade2" r={0.9} />
          <Box p={[0, 1.15, 0]} s={[0.96, 0.08, 1.96]} c="#d0a46a" />
          <Box p={[0, 1.22, 0]} s={[0.88, 0.08, 1.88]} c="#fdfefe" r={0.9} />
          <Box p={[-0.47, 1.4, 0]} s={[0.04, 0.22, 1.9]} c="#d0a46a" />
          <Box p={[0.47, 1.4, 0.35]} s={[0.04, 0.22, 1.2]} c="#d0a46a" />
          {[0.35, 0.65, 0.95].map((y) => (
            <Box key={y} p={[0.5, y, -0.6]} s={[0.04, 0.04, 0.35]} c="#d0a46a" />
          ))}
          <Hinge pivot={[0, 1.3, -0.92]} axis="x" angle={-2.3}>
            <Box p={[0, 1.44, 0]} s={[0.84, 0.36, 1.82]} c="#f39c12" r={0.95} />
            <Blob p={[0, 1.6, 0.1]} s={[0.4, 0.07, 0.8]} c="#f5b041" />
          </Hinge>
        </group>
      );
    case "desk":
      // 앞판이 막힌 책상 — 밑에 웅크리면 안 보인다 (앞판이 앞으로 젖혀진다)
      return (
        <group>
          <Box p={[0, 0.76, 0]} s={[1.4, 0.05, 0.72]} c="#7b4a2e" />
          <Box p={[-0.68, 0.38, 0]} s={[0.04, 0.76, 0.7]} c="#6e4b33" />
          <Box p={[0.68, 0.38, 0]} s={[0.04, 0.76, 0.7]} c="#6e4b33" />
          <Hinge pivot={[0, 0.06, 0.34]} axis="x" angle={1.35}>
            <Box p={[0, 0.41, 0.34]} s={[1.32, 0.7, 0.03]} c="#5b3a26" />
          </Hinge>
          <Box p={[0.45, 0.83, -0.15]} s={[0.3, 0.1, 0.22]} c="#2980b9" />
          <Cyl p={[-0.45, 0.95, -0.15]} rt={0.05} rb={0.1} h={0.35} c="#f1c40f" />
          <Box p={[0, 0.5, 0.72]} s={[0.45, 0.05, 0.42]} c="#4a2b1a" />
          <Box p={[0, 0.78, 0.92]} s={[0.45, 0.55, 0.05]} c="#4a2b1a" />
        </group>
      );
    case "bookcase":
      // 벽에서 열리는 책장 — 뒤에 비밀 공간
      return (
        <group>
          <Box p={[0, 1.15, -0.5]} s={[1.2, 2.3, 0.04]} c="#1a120c" />
          <Hinge pivot={[0.65, 0, 0.22]} axis="y" angle={1.15}>
            <Box p={[0, 1.1, -0.2]} s={[1.3, 2.2, 0.05]} c="#4e342e" />
            <Box p={[-0.63, 1.1, 0]} s={[0.05, 2.2, 0.45]} c="#5d4037" />
            <Box p={[0.63, 1.1, 0]} s={[0.05, 2.2, 0.45]} c="#5d4037" />
            {[0.05, 0.6, 1.15, 1.7, 2.18].map((y) => (
              <Box key={y} p={[0, y, 0]} s={[1.28, 0.05, 0.44]} c="#5d4037" />
            ))}
            {[0.33, 0.88, 1.43, 1.98].map((y, row) => (
              <group key={y}>
                {[-0.45, -0.28, -0.1, 0.1, 0.3, 0.46].map((x, i) => (
                  <Box key={x} p={[x, y - 0.02, 0.02]} s={[0.14, 0.44 - ((i + row) % 3) * 0.05, 0.32]} c={["#c0392b", "#2471a3", "#d4ac0d", "#1e8449", "#7d3c98", "#ba4a00"][(i + row) % 6]} />
                ))}
              </group>
            ))}
          </Hinge>
        </group>
      );
    case "trunk":
      return (
        <group>
          <Box p={[0, 0.33, -0.36]} s={[1.2, 0.66, 0.04]} c="#6e2c00" />
          <Box p={[0, 0.33, 0.36]} s={[1.2, 0.66, 0.04]} c="#784212" />
          <Box p={[-0.58, 0.33, 0]} s={[0.04, 0.66, 0.76]} c="#6e2c00" />
          <Box p={[0.58, 0.33, 0]} s={[0.04, 0.66, 0.76]} c="#6e2c00" />
          <Box p={[0, 0.03, 0]} s={[1.2, 0.06, 0.76]} c="#4a2300" />
          {[-0.35, 0.35].map((x) => (
            <Box key={x} p={[x, 0.33, 0.385]} s={[0.07, 0.66, 0.01]} c="#b7950b" m={0.6} />
          ))}
          <Hinge pivot={[0, 0.66, -0.38]} axis="x" angle={-1.6}>
            <mesh position={[0, 0.66, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.38, 0.38, 1.22, 16, 1, false, 0, Math.PI]} />
              <Mat c="#873600" r={0.8} />
            </mesh>
            <Box p={[0, 0.66, 0.39]} s={[0.12, 0.12, 0.03]} c="#d4ac0d" m={0.7} />
          </Hinge>
        </group>
      );
    case "mannequin":
      // 흰 천을 뒤집어쓴 마네킹들 — 그중 하나에 사람이 들어가 서 있어도 똑같아 보인다
      return (
        <group>
          {(
            [
              [-0.55, -0.15, 1.0],
              [0.55, -0.1, 0.96],
              [0.18, -0.38, 1.04],
            ] as const
          ).map(([x, z, k]) => (
            <Sheet key={x} p={[x, 0, z]} k={k} />
          ))}
          <Slide by={[0.25, 1.15, 0.35]}>
            <Sheet p={[0, 0, 0.12]} k={1.02} />
          </Slide>
        </group>
      );
  }
}

function Sheet({ p, k }: { p: V3; k: number }) {
  return (
    <group position={p} scale={[1, k, 1]}>
      <mesh position={[0, 0.69, 0]}>
        <cylinderGeometry args={[0.28, 0.42, 1.38, 14, 1, true]} />
        <Mat c="#e8e4da" r={0.95} />
      </mesh>
      <Blob p={[0, 1.55, 0]} s={[0.23, 0.24, 0.23]} c="#efebe2" />
      <Blob p={[0, 1.35, 0]} s={[0.32, 0.13, 0.29]} c="#e8e4da" />
    </group>
  );
}

export interface PropOpenAbs {
  /** Date.now() ms */
  from: number;
  until: number;
  level: number;
  rattle?: boolean;
}

/**
 * 가구 하나의 열림·덜컹거림·반투명을 정한다. `opens`는 절대 시각(ms) — 지금 걸리는 것 중 가장 큰 열림을 향해
 * 부드럽게 열리고 닫힌다.
 */
export function PropRig({ opens, ghost, children }: { opens: PropOpenAbs[]; ghost: boolean; children: ReactNode }) {
  const openRef = useRef(0);
  const ctx = useMemo<PropState>(() => ({ ghost, openRef }), [ghost]);
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }, dt) => {
    const now = Date.now();
    let want = 0;
    let rattle = false;
    for (const o of opens) {
      if (now < o.from || now > o.until) continue;
      want = Math.max(want, o.level);
      if (o.rattle) rattle = true;
    }
    openRef.current += (want - openRef.current) * (1 - Math.exp(-Math.min(dt, 0.05) * (want > openRef.current ? 9 : 6)));
    const g = ref.current;
    if (!g) return;
    const t = clock.elapsedTime;
    g.rotation.z = rattle ? Math.sin(t * 38) * 0.025 : 0;
    g.position.y = rattle ? Math.abs(Math.sin(t * 24)) * 0.035 : 0;
  });
  return (
    <Ctx.Provider value={ctx}>
      <group ref={ref}>{children}</group>
    </Ctx.Provider>
  );
}
