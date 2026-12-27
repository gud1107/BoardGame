"use client";

import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { BlobShadow } from "@/games/shared/three/sceneFx";
import { emojiTexture, paintedTexture } from "@/games/shared/three/tableKit";
import { CLASSES, CLASS_IDS, RELICS, ROOMS, type ClassId, type RelicId, type RoomKind } from "../content";
import { Flame, Shield, Weapon } from "./Hero";
import { Monster, TreasureChest } from "./Monsters";
import { nowS, type AnchorHub, type StageFx } from "./stageFx";

/** 던전의 방들: 돌벽·바닥(층마다 이끼/버섯/용암 장식)과 단계별 세트(문 · 모닥불 · 상인 · 사건 · 유물 · 영웅 고르기). */

type V3 = [number, number, number];
const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 18),
  cone: new THREE.ConeGeometry(1, 1, 16),
  ball: new THREE.SphereGeometry(1, 18, 12),
  dome: new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2),
  ico: new THREE.IcosahedronGeometry(1, 0),
  plane: new THREE.PlaneGeometry(1, 1),
  arch: new THREE.TorusGeometry(1, 0.16, 6, 20, Math.PI),
  halfDisc: new THREE.CircleGeometry(1, 24, 0, Math.PI),
  torus: new THREE.TorusGeometry(1, 0.12, 8, 32),
  disc: new THREE.CircleGeometry(1, 32),
  ring: new THREE.RingGeometry(0.88, 1, 40),
};

function brickTexture(): THREE.Texture {
  const t = paintedTexture("te-brick", 512, 512, (c, w, h) => {
    c.fillStyle = "#6f6a66";
    c.fillRect(0, 0, w, h);
    let n = 7;
    const r = () => (n = (n * 16807) % 2147483647) / 2147483647;
    for (let y = 0; y < 8; y++)
      for (let x = -1; x < 5; x++) {
        const bx = x * 128 + (y % 2 ? 64 : 0);
        const g = 122 + r() * 46;
        c.fillStyle = `rgb(${g},${g - 5},${g - 10})`;
        c.beginPath();
        c.roundRect(bx + 4, y * 64 + 4, 120, 56, 9);
        c.fill();
        c.fillStyle = "rgba(255,255,255,0.09)";
        c.fillRect(bx + 10, y * 64 + 7, 104, 5);
        c.fillStyle = "rgba(0,0,0,0.16)";
        c.fillRect(bx + 10, y * 64 + 51, 108, 6);
        for (let i = 0; i < 12; i++) {
          c.fillStyle = `rgba(0,0,0,${r() * 0.14})`;
          c.fillRect(bx + 6 + r() * 112, y * 64 + 6 + r() * 50, 2 + r() * 7, 2);
        }
      }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function slabTexture(): THREE.Texture {
  const t = paintedTexture("te-slab", 512, 512, (c, w, h) => {
    c.fillStyle = "#4d4946";
    c.fillRect(0, 0, w, h);
    let n = 23;
    const r = () => (n = (n * 16807) % 2147483647) / 2147483647;
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        const g = 112 + r() * 42;
        c.fillStyle = `rgb(${g},${g - 4},${g - 8})`;
        c.beginPath();
        c.roundRect(x * 128 + 4, y * 128 + 4, 120, 120, 12);
        c.fill();
        c.strokeStyle = "rgba(0,0,0,0.22)";
        c.lineWidth = 2;
        if (r() > 0.5) {
          c.beginPath();
          c.moveTo(x * 128 + 14 + r() * 90, y * 128 + 8);
          c.lineTo(x * 128 + 14 + r() * 90, y * 128 + 62);
          c.lineTo(x * 128 + 14 + r() * 90, y * 128 + 118);
          c.stroke();
        }
        for (let i = 0; i < 22; i++) {
          c.fillStyle = `rgba(0,0,0,${r() * 0.12})`;
          c.fillRect(x * 128 + 8 + r() * 108, y * 128 + 8 + r() * 108, 3, 3);
        }
      }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function doorTexture(): THREE.Texture {
  return paintedTexture("te-door", 256, 384, (c, w, h) => {
    for (let i = 0; i < 5; i++) {
      c.fillStyle = ["#7a4b26", "#6c4120", "#815130", "#6f4422", "#784a28"][i];
      c.fillRect((i * w) / 5, 0, w / 5, h);
      c.fillStyle = "rgba(0,0,0,0.4)";
      c.fillRect((i * w) / 5, 0, 3, h);
      c.strokeStyle = "rgba(40,20,8,0.35)";
      for (let k = 0; k < 4; k++) {
        c.beginPath();
        c.moveTo((i * w) / 5 + 10 + k * 9, 0);
        c.bezierCurveTo((i * w) / 5 + 4 + k * 10, h * 0.3, (i * w) / 5 + 18 + k * 8, h * 0.6, (i * w) / 5 + 9 + k * 9, h);
        c.stroke();
      }
    }
    for (const y of [54, h - 86]) {
      c.fillStyle = "#33302f";
      c.fillRect(0, y, w, 32);
      c.fillStyle = "#8d8884";
      for (let i = 0; i < 6; i++) {
        c.beginPath();
        c.arc(22 + i * 42, y + 16, 6, 0, 7);
        c.fill();
      }
    }
  });
}

/** 층(BIOMES 인덱스)별 색. */
export const PALETTE = [
  { wall: "#8fa48c", floor: "#8b9a84", fog: "#0c1a12", accent: "#7dff9a", sky: "#a8d8b0" },
  { wall: "#8a80b0", floor: "#7f789c", fog: "#120e26", accent: "#c07aff", sky: "#b3a6e8" },
  { wall: "#a07a6c", floor: "#8a6c62", fog: "#210b06", accent: "#ff7a2a", sky: "#e8b098" },
];

function useMats(biome: number) {
  const mats = useMemo(() => {
    const p = PALETTE[biome] ?? PALETTE[0];
    const brick = brickTexture().clone();
    brick.repeat.set(4, 1.7);
    const slab = slabTexture().clone();
    slab.repeat.set(4, 4);
    return {
      p,
      brick,
      slab,
      wall: new THREE.MeshStandardMaterial({ map: brick, color: p.wall, roughness: 0.95 }),
      floor: new THREE.MeshStandardMaterial({ map: slab, color: p.floor, roughness: 0.9 }),
      stone: new THREE.MeshStandardMaterial({ color: p.wall, roughness: 0.9 }),
      glow: new THREE.MeshStandardMaterial({ color: p.accent, emissive: p.accent, emissiveIntensity: 1.4 }),
    };
  }, [biome]);
  useEffect(
    () => () => {
      for (const m of [mats.wall, mats.floor, mats.stone, mats.glow]) m.dispose();
      mats.brick.dispose();
      mats.slab.dispose();
    },
    [mats],
  );
  return mats;
}

const iron = new THREE.MeshStandardMaterial({ color: "#3a3634", metalness: 0.6, roughness: 0.5 });
const wood = new THREE.MeshStandardMaterial({ color: "#6b4424", roughness: 0.9 });
const plank = new THREE.MeshStandardMaterial({ color: "#8a5c34", roughness: 0.85 });
const gold = new THREE.MeshStandardMaterial({ color: "#e8b944", metalness: 0.7, roughness: 0.3, emissive: "#5a3f00", emissiveIntensity: 0.4 });
const stalk = new THREE.MeshStandardMaterial({ color: "#d9cdb4", roughness: 0.8 });
const moss = new THREE.MeshStandardMaterial({ color: "#5f9a4a", roughness: 1 });
const lavaRock = new THREE.MeshStandardMaterial({ color: "#3a2824", roughness: 0.95 });
const lit = () => 1.5;

function WallTorch({ at }: { at: V3 }) {
  return (
    <group position={at}>
      <mesh geometry={G.cyl} material={iron} position={[0, -0.1, 0.12]} scale={[0.035, 0.42, 0.035]} rotation-x={0.35} />
      <mesh geometry={G.cyl} material={iron} position={[0, 0.1, 0.19]} scale={[0.08, 0.09, 0.08]} />
      <Flame size={lit} at={[0, 0.14, 0.19]} />
    </group>
  );
}

/** 바닥·벽·기둥과 층 장식. `wallZ`: 뒷벽까지의 거리. */
export function RoomShell({ biome, wallZ }: { biome: number; wallZ: number }) {
  const m = useMats(biome);
  const props = useMemo(() => {
    const out: { x: number; z: number; s: number; r: number }[] = [];
    let n = 11 + biome * 97;
    const r = () => (n = (n * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 12; i++) {
      const side = i % 2 ? 1 : -1;
      out.push({ x: side * (4.3 + r() * 1.5), z: wallZ + 0.6 + r() * 7, s: 0.5 + r() * 0.8, r: r() * 6 });
    }
    return out;
  }, [biome, wallZ]);
  return (
    <group>
      <mesh geometry={G.plane} material={m.floor} rotation-x={-Math.PI / 2} scale={[18, 18, 1]} />
      <mesh geometry={G.plane} material={m.wall} position={[0, 3, wallZ]} scale={[18, 6, 1]} />
      {[-1, 1].map((k) => (
        <mesh key={k} geometry={G.plane} material={m.wall} position={[k * 6.3, 3, wallZ + 7]} rotation-y={-k * Math.PI * 0.5} scale={[16, 6, 1]} />
      ))}
      {[-4.6, 4.6].map((x) => (
        <group key={x} position={[x, 0, wallZ + 0.35]}>
          <mesh geometry={G.box} material={m.stone} position-y={0.2} scale={[1, 0.4, 0.8]} />
          <mesh geometry={G.cyl} material={m.stone} position-y={2.6} scale={[0.34, 5, 0.34]} />
          <WallTorch at={[0, 2.1, 0.34]} />
        </group>
      ))}
      {props.map((o, i) => (
        <group key={i} position={[o.x, 0, o.z]} rotation-y={o.r} scale={o.s}>
          {biome === 0 &&
            (i % 3 === 0 ? (
              <mesh geometry={G.ico} material={m.stone} position-y={0.18} scale={[0.4, 0.3, 0.34]} />
            ) : (
              <>
                <mesh geometry={G.dome} material={moss} scale={[0.5, 0.18, 0.42]} />
                {[-0.2, 0, 0.18].map((x) => (
                  <mesh key={x} geometry={G.cone} material={moss} position={[x, 0.22, 0.05]} scale={[0.05, 0.42, 0.05]} rotation-z={-x * 1.3} />
                ))}
              </>
            ))}
          {biome === 1 && (
            <>
              <mesh geometry={G.cyl} material={stalk} position-y={0.3} scale={[0.09, 0.6, 0.09]} />
              <mesh geometry={G.dome} material={m.glow} position-y={0.56} scale={[0.34, 0.26, 0.34]} />
              <mesh geometry={G.cyl} material={stalk} position={[0.3, 0.14, 0.12]} scale={[0.05, 0.3, 0.05]} />
              <mesh geometry={G.dome} material={m.glow} position={[0.3, 0.27, 0.12]} scale={[0.17, 0.13, 0.17]} />
            </>
          )}
          {biome === 2 && (
            <>
              <mesh geometry={G.disc} material={m.glow} rotation-x={-Math.PI / 2} position-y={0.015} scale={[0.62, 0.4, 1]} />
              <mesh geometry={G.ico} material={lavaRock} position={[0.3, 0.2, -0.2]} scale={[0.36, 0.45, 0.32]} />
              <mesh geometry={G.ico} material={lavaRock} position={[-0.35, 0.1, 0.15]} scale={0.22} />
            </>
          )}
        </group>
      ))}
    </group>
  );
}

/** 누를 수 있는 물건: 마우스를 올리면 살짝 떠오르고, 고를 수 있으면 손가락 커서. */
function Press({ at, hit, hitAt, onClick, children }: { at: V3; hit: V3; hitAt: V3; onClick?: () => void; children: ReactNode }) {
  const g = useRef<THREE.Group>(null);
  const hover = useRef(false);
  useFrame((_, dt) => {
    const o = g.current;
    if (!o) return;
    const want = hover.current && onClick ? 1.06 : 1;
    o.scale.setScalar(o.scale.x + (want - o.scale.x) * (1 - Math.exp(-12 * Math.min(dt, 0.05))));
  });
  const over = () => {
    hover.current = true;
    if (onClick) document.body.style.cursor = "pointer";
  };
  const out = () => {
    hover.current = false;
    document.body.style.cursor = "";
  };
  useEffect(() => () => void (document.body.style.cursor = ""), []);
  return (
    <group position={at}>
      <group ref={g}>{children}</group>
      <mesh
        geometry={G.box}
        position={hitAt}
        scale={hit}
        onPointerOver={over}
        onPointerOut={out}
        onClick={(e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          onClick?.();
        }}
      >
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  );
}

/** 방 종류별 문빛 — 색만으로 구분하지 않게 표지판 그림과 아래 이름표가 함께 있다. */
export const ROOM_GLOW: Record<RoomKind, string> = {
  combat: "#ff8a5a", elite: "#ff3a5a", event: "#a78bfa", treasure: "#ffd24a", campfire: "#ffa03a", shop: "#5ad1ff", guardian: "#ff4a3a", boss: "#9a5aff",
};

function Door({ kind, open, chosen, onClick, at }: { kind: RoomKind; open: boolean; chosen: boolean; onClick?: () => void; at: V3 }) {
  const leaf = useRef<THREE.Group>(null);
  const light = useRef<THREE.MeshBasicMaterial>(null);
  const map = useMemo(() => doorTexture(), []);
  const big = kind === "guardian" || kind === "boss";
  useFrame((_, dt) => {
    if (leaf.current) leaf.current.rotation.y += ((open ? -1.75 : 0) - leaf.current.rotation.y) * (1 - Math.exp(-6 * Math.min(dt, 0.05)));
    if (light.current) light.current.opacity = 0.55 + Math.sin(nowS() * 3 + at[0]) * 0.15 + (chosen ? 0.3 : 0);
  });
  const w = big ? 1.75 : 1.35;
  return (
    <Press at={at} hit={[w + 0.5, 3.1, 0.7]} hitAt={[0, 1.55, 0.3]} onClick={onClick}>
      <mesh geometry={G.plane} position={[0, 1.02, 0.03]} scale={[w, 2.04, 1]}>
        <meshBasicMaterial color={ROOM_GLOW[kind]} toneMapped={false} />
      </mesh>
      <mesh geometry={G.halfDisc} position={[0, 2.03, 0.035]} scale={[w / 2, w / 2.4, 1]}>
        <meshStandardMaterial color="#1a1412" />
      </mesh>
      {[-1, 1].map((k) => (
        <mesh key={k} geometry={G.box} position={[k * (w / 2 + 0.12), 1.02, 0.15]} scale={[0.26, 2.04, 0.36]}>
          <meshStandardMaterial color="#a39a8e" roughness={0.9} />
        </mesh>
      ))}
      <mesh geometry={G.arch} position={[0, 2.04, 0.15]} scale={[w / 2 + 0.1, w / 2.4 + 0.1, 1]}>
        <meshStandardMaterial color="#b3a99b" roughness={0.9} />
      </mesh>
      <group ref={leaf} position={[-w / 2, 0, 0.14]}>
        <mesh geometry={G.box} position={[w / 2, 1.02, 0]} scale={[w, 2.04, 0.09]}>
          <meshStandardMaterial map={map} roughness={0.8} />
        </mesh>
        <mesh geometry={G.torus} position={[w * 0.84, 1.0, 0.08]} scale={0.08} material={gold} />
      </group>
      {/* 문 위 표지판 */}
      <group position={[0, 2.42, 0.42]}>
        <mesh geometry={G.cyl} rotation-x={Math.PI / 2} scale={[0.4, 0.07, 0.4]} material={plank} />
        <mesh geometry={G.torus} position-z={0.03} scale={0.39} material={chosen ? gold : iron} />
        <mesh geometry={G.plane} position-z={0.06} scale={0.56}>
          <meshBasicMaterial map={emojiTexture(kind === "guardian" ? "👹" : ROOMS[kind].emoji)} transparent depthWrite={false} toneMapped={false} />
        </mesh>
      </group>
      <mesh geometry={G.plane} rotation-x={-Math.PI / 2} position={[0, 0.02, 0.75]} scale={[w * 1.05, 1.1, 1]}>
        <meshBasicMaterial ref={light} color={ROOM_GLOW[kind]} map={floorGlow()} transparent depthWrite={false} toneMapped={false} blending={THREE.AdditiveBlending} />
      </mesh>
    </Press>
  );
}
const floorGlow = () =>
  paintedTexture("te-floorglow", 64, 64, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "rgba(255,255,255,0.9)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  });

export const doorX = (i: number, n: number) => (i - (n - 1) / 2) * 2.3;

export function DoorSet({ doors, open, votes, me, onVote, hub, z, chest }: { doors: RoomKind[]; open: number | null; votes: (number | null)[]; me: number; onVote?: (i: number) => void; hub: AnchorHub; z: number; chest: boolean }) {
  useEffect(() => {
    doors.forEach((_, i) => hub.anchor(`d${i}`, doorX(i, doors.length), 2.95, z + 0.4));
  }, [doors, hub, z]);
  return (
    <group>
      {doors.map((k, i) => (
        <Door key={`${i}${k}`} kind={k} at={[doorX(i, doors.length), 0, z]} open={open === i} chosen={votes[me] === i} onClick={onVote && votes[me] === null ? () => onVote(i) : undefined} />
      ))}
      {chest && <TreasureChest at={[doorX(doors.length - 1, doors.length) + 1.1, 0, z + 2.4]} scale={0.65} />}
    </group>
  );
}

export function CampSet() {
  const big = () => 4.2;
  return (
    <group>
      {[0, 1, 2, 3, 4].map((i) => (
        <mesh key={i} geometry={G.cyl} material={wood} position={[Math.sin(i * 1.257) * 0.16, 0.12, Math.cos(i * 1.257) * 0.16]} rotation={[Math.cos(i * 1.257) * -1.05, 0, Math.sin(i * 1.257) * 1.05]} scale={[0.065, 0.72, 0.065]} />
      ))}
      {Array.from({ length: 9 }, (_, i) => (
        <mesh key={i} geometry={G.ico} material={lavaRock} position={[Math.sin(i * 0.698) * 0.52, 0.06, Math.cos(i * 0.698) * 0.52]} scale={0.12} />
      ))}
      <Flame size={big} at={[0, 0.1, 0]} />
      <group position={[-2.6, 0, -1.9]} rotation-y={0.5}>
        <mesh geometry={G.cone} position-y={0.75} scale={[1.05, 1.5, 1.05]}>
          <meshStandardMaterial color="#8a7a4e" roughness={1} />
        </mesh>
        <mesh geometry={G.cone} position={[0, 0.5, 0.45]} scale={[0.4, 1.0, 0.7]}>
          <meshStandardMaterial color="#2c2418" />
        </mesh>
      </group>
      <group position={[2.6, 0, -1.6]}>
        {[0, 1, 2].map((i) => (
          <mesh key={i} geometry={G.cyl} material={wood} position={[0, 0.14 + (i === 2 ? 0.22 : 0), i === 2 ? 0 : (i - 0.5) * 0.3]} rotation-z={Math.PI / 2} scale={[0.13, 0.9, 0.13]} />
        ))}
      </group>
    </group>
  );
}

export function ShopSet() {
  const head = useRef<THREE.Group>(null);
  useFrame(() => {
    if (head.current) {
      head.current.rotation.y = Math.sin(nowS() * 0.8) * 0.35;
      head.current.position.y = 1.55 + Math.sin(nowS() * 1.8) * 0.02;
    }
  });
  const wares = ["🧪", "🃏", "🩹", "🔥", "🗺️"];
  return (
    <group position={[0, 0, -1.7]}>
      <BlobShadow radius={1.9} />
      <mesh geometry={G.box} material={plank} position={[0, 0.45, 0.35]} scale={[3.2, 0.9, 0.7]} />
      <mesh geometry={G.box} material={wood} position={[0, 0.93, 0.35]} scale={[3.4, 0.08, 0.85]} />
      {[-1.6, 1.6].map((x) => (
        <mesh key={x} geometry={G.cyl} material={wood} position={[x, 1.35, 0.1]} scale={[0.055, 2.7, 0.055]} />
      ))}
      {Array.from({ length: 8 }, (_, i) => (
        <mesh key={i} geometry={G.box} position={[-1.575 + i * 0.45, 2.62, 0.4]} rotation-x={0.38} scale={[0.45, 0.05, 1.25]}>
          <meshStandardMaterial color={i % 2 ? "#f2e3c2" : "#c0392b"} roughness={0.9} />
        </mesh>
      ))}
      {/* 두건 쓴 상인 */}
      <mesh geometry={G.cone} position={[0, 0.95, -0.35]} scale={[0.72, 1.9, 0.5]}>
        <meshStandardMaterial color="#3d5a52" roughness={0.95} />
      </mesh>
      <group ref={head} position={[0, 1.55, -0.3]}>
        <mesh geometry={G.ball} scale={[0.33, 0.35, 0.33]}>
          <meshStandardMaterial color="#3d5a52" roughness={0.95} />
        </mesh>
        <mesh geometry={G.ball} position={[0, -0.02, 0.12]} scale={[0.24, 0.25, 0.24]}>
          <meshStandardMaterial color="#17120f" />
        </mesh>
        {[-0.08, 0.08].map((x) => (
          <mesh key={x} geometry={G.ball} position={[x, 0.02, 0.35]} scale={0.04}>
            <meshBasicMaterial color="#ffe28a" toneMapped={false} />
          </mesh>
        ))}
      </group>
      {wares.map((e, i) => (
        <sprite key={e} position={[-1.2 + i * 0.6, 1.2, 0.45]} scale={0.42}>
          <spriteMaterial map={emojiTexture(e)} transparent depthWrite={false} />
        </sprite>
      ))}
      <group position={[1.35, 2.05, 0.8]}>
        <mesh geometry={G.box} material={iron} scale={[0.17, 0.24, 0.17]} />
        <Flame size={() => 1.1} at={[0, -0.05, 0.1]} />
      </group>
    </group>
  );
}

function Water() {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => {
    if (ref.current) ref.current.position.y = 0.44 + Math.sin(nowS() * 1.7) * 0.015;
  });
  return (
    <mesh ref={ref} geometry={G.disc} rotation-x={-Math.PI / 2} scale={0.95}>
      <meshStandardMaterial color="#49c4ff" emissive="#1a7fd0" emissiveIntensity={0.9} roughness={0.1} />
    </mesh>
  );
}

/** 사건마다 다른 무대 소품. 결과(미믹 여부 등)는 그리지 않는다. */
export function EventSet({ id, fx, hub }: { id: string; fx: StageFx; hub: AnchorHub }) {
  const at: V3 = [0, 0, -1.5];
  switch (id) {
    case "altar":
      return (
        <group position={at}>
          <mesh geometry={G.box} position-y={0.2} scale={[2.2, 0.4, 1.4]}><meshStandardMaterial color="#6f6a72" roughness={0.9} /></mesh>
          <mesh geometry={G.box} position-y={0.75} scale={[1.4, 0.7, 0.8]}><meshStandardMaterial color="#8a848e" roughness={0.9} /></mesh>
          <mesh geometry={G.ico} position-y={1.6} scale={0.26}><meshStandardMaterial color="#ff4a5e" emissive="#ff2a44" emissiveIntensity={1.6} /></mesh>
          {[-0.95, 0.95].map((x) => <Flame key={x} size={() => 1.3} at={[x, 0.42, 0.4]} />)}
        </group>
      );
    case "camp":
      return (
        <group position={[0, 0, -1.2]}>
          <CampSet />
        </group>
      );
    case "ghost":
      return <Monster refKey="xghost" id="wraith" x={0} z={-1.4} fx={fx} hub={hub} prop />;
    case "gambler":
      return (
        <group>
          <Monster refKey="xgob" id="goblin" x={0} z={-1.5} fx={fx} hub={hub} prop />
          {[-0.7, 0.75].map((x, i) => (
            <mesh key={x} geometry={G.box} position={[x, 0.17, -0.7]} rotation-y={0.5 + i} scale={0.32}><meshStandardMaterial color="#f6f0e2" /></mesh>
          ))}
        </group>
      );
    case "spring":
      return (
        <group position={at}>
          <mesh geometry={G.cyl} position-y={0.22} scale={[1.2, 0.44, 1.2]}><meshStandardMaterial color="#7e8aa0" roughness={0.85} /></mesh>
          <mesh geometry={G.torus} rotation-x={Math.PI / 2} position-y={0.46} scale={1.08}><meshStandardMaterial color="#a3aec2" roughness={0.8} /></mesh>
          <Water />
          <mesh geometry={G.cone} position-y={0.85} scale={[0.16, 0.9, 0.16]}><meshStandardMaterial color="#aee6ff" emissive="#49b4ff" emissiveIntensity={0.8} transparent opacity={0.7} /></mesh>
        </group>
      );
    case "web":
      return (
        <group position={[0, 1.5, -1.6]}>
          {[0, 1, 2, 3].map((i) => (
            <mesh key={i} geometry={G.box} rotation-z={(i * Math.PI) / 4} scale={[4.2, 0.022, 0.02]}><meshBasicMaterial color="#e8e8f0" /></mesh>
          ))}
          {[0.5, 0.95, 1.4].map((r) => (
            <mesh key={r} rotation-z={Math.PI / 8} scale={r}>
              <torusGeometry args={[1, 0.012 / r, 4, 8]} />
              <meshBasicMaterial color="#e8e8f0" />
            </mesh>
          ))}
          <mesh geometry={G.ico} position={[0.45, 0.2, 0.05]} scale={0.13} material={gold} />
        </group>
      );
    case "lost":
      return (
        <group position={at}>
          <BlobShadow radius={0.6} />
          <mesh geometry={G.cone} position-y={0.6} scale={[0.46, 1.2, 0.42]}><meshStandardMaterial color="#7a6a3e" roughness={0.95} /></mesh>
          <mesh geometry={G.ball} position-y={1.22} scale={0.23}><meshStandardMaterial color="#f0cfae" /></mesh>
          <mesh geometry={G.dome} position-y={1.26} rotation-x={-0.25} scale={[0.26, 0.24, 0.26]}><meshStandardMaterial color="#5a4a28" /></mesh>
          {[-0.08, 0.08].map((x) => <mesh key={x} geometry={G.ball} position={[x, 1.23, 0.21]} scale={0.028}><meshBasicMaterial color="#201510" /></mesh>)}
          <mesh geometry={G.box} material={wood} position={[-0.42, 0.55, 0.1]} scale={[0.36, 0.44, 0.24]} />
          <mesh geometry={G.cyl} material={wood} position={[0.45, 0.5, 0.25]} rotation-z={-0.3} scale={[0.03, 0.6, 0.03]} />
        </group>
      );
    case "brazier":
      return (
        <group position={at}>
          {[0, 2.09, 4.19].map((a) => <mesh key={a} geometry={G.cyl} material={iron} position={[Math.sin(a) * 0.35, 0.4, Math.cos(a) * 0.35]} rotation={[Math.cos(a) * -0.25, 0, Math.sin(a) * 0.25]} scale={[0.04, 0.9, 0.04]} />)}
          <mesh geometry={G.dome} material={iron} position-y={1.15} rotation-x={Math.PI} scale={[0.62, 0.4, 0.62]} />
          <Flame size={() => 2.6} at={[0, 1.0, 0]} />
        </group>
      );
    default:
      return (
        <group position={at} scale={1.25}>
          <BlobShadow radius={0.85} />
          <mesh geometry={G.box} material={plank} position-y={0.3} scale={[1.1, 0.56, 0.72]} />
          <mesh geometry={G.box} material={wood} position-y={0.7} scale={[1.14, 0.26, 0.76]} />
          {[-0.4, 0.4].map((x) => <mesh key={x} geometry={G.box} material={gold} position={[x, 0.42, 0]} scale={[0.09, 0.84, 0.79]} />)}
          <mesh geometry={G.box} material={gold} position={[0, 0.56, 0.39]} scale={[0.18, 0.2, 0.06]} />
        </group>
      );
  }
}

const relicX = (i: number, n: number) => (i - (n - 1) / 2) * 1.75;

function Floating({ children, y, spin = false, seed = 0 }: { children: ReactNode; y: number; spin?: boolean; seed?: number }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!ref.current) return;
    ref.current.position.y = y + Math.sin(nowS() * 1.9 + seed) * 0.06;
    if (spin) ref.current.rotation.y = nowS() * 0.7 + seed;
  });
  return <group ref={ref}>{children}</group>;
}

function Plinth({ glow, lit: on }: { glow: string; lit: boolean }) {
  return (
    <>
      <mesh geometry={G.cyl} position-y={0.1} scale={[0.56, 0.2, 0.56]}><meshStandardMaterial color="#8d867d" roughness={0.9} /></mesh>
      <mesh geometry={G.cyl} position-y={0.24} scale={[0.48, 0.1, 0.48]}><meshStandardMaterial color="#a69e93" roughness={0.85} /></mesh>
      <mesh geometry={G.ring} rotation-x={-Math.PI / 2} position-y={0.295} scale={0.46}><meshBasicMaterial color={on ? "#ffe28a" : glow} toneMapped={false} /></mesh>
    </>
  );
}

export function RelicSet({ relics, votes, me, onVote, hub }: { relics: RelicId[]; votes: (number | null)[]; me: number; onVote?: (i: number) => void; hub: AnchorHub }) {
  useEffect(() => {
    relics.forEach((_, i) => hub.anchor(`r${i}`, relicX(i, relics.length), 0.05, 1.7));
  }, [relics, hub]);
  return (
    <group>
      {relics.map((r, i) => (
        <Press key={r} at={[relicX(i, relics.length), 0, 1.0]} hit={[1.4, 1.7, 1.1]} hitAt={[0, 0.85, 0]} onClick={onVote && votes[me] === null ? () => onVote(i) : undefined}>
          <Plinth glow="#ffb84a" lit={votes[me] === i} />
          <mesh geometry={G.cyl} position-y={0.5} scale={[0.24, 0.45, 0.24]}><meshStandardMaterial color="#a69e93" roughness={0.85} /></mesh>
          <Floating y={1.12} seed={i * 2}>
            <sprite scale={0.62}><spriteMaterial map={emojiTexture(RELICS[r].emoji)} transparent depthWrite={false} /></sprite>
          </Floating>
        </Press>
      ))}
    </group>
  );
}

export const pickX = (i: number) => (i - 1.5) * 1.35;

/** 영웅 고르기: 아직 비어 있는 자리엔 직업 무기가 떠 있고, 고르면 그 플레이어의 캐릭터가 올라선다(Hero가 그린다). */
export function PickSet({ owners, canPick, onPick, hub }: { owners: Partial<Record<ClassId, number>>; canPick: boolean; onPick: (c: ClassId) => void; hub: AnchorHub }) {
  useEffect(() => {
    CLASS_IDS.forEach((_, i) => hub.anchor(`p${i}`, pickX(i), 0, 0.75));
  }, [hub]);
  return (
    <group>
      {CLASS_IDS.map((c, i) => (
        <Press key={c} at={[pickX(i), 0, 0]} hit={[1.2, 2.1, 1.1]} hitAt={[0, 1.05, 0]} onClick={canPick && owners[c] === undefined ? () => onPick(c) : undefined}>
          <Plinth glow={CLASSES[c].color} lit={owners[c] !== undefined} />
          {owners[c] === undefined && (
            <Floating y={0.85} spin seed={i * 1.4}>
              <group scale={c === "mage" ? 0.95 : 1.15}>
                <Weapon cls={c} />
                {c === "knight" && <group position={[0, 0.22, -0.07]}><Shield /></group>}
                {c === "blade" && <group position={[0, 0.05, -0.04]} rotation-z={0.7}><Weapon cls="blade" /></group>}
              </group>
            </Floating>
          )}
        </Press>
      ))}
    </group>
  );
}

/** 원정 끝: 성공이면 쏟아지는 아침 빛, 실패면 꺼져 가는 불씨 하나. */
export function EndSet({ won }: { won: boolean }) {
  if (!won) return <Flame size={() => 0.7} at={[0, 0.02, 1.3]} />;
  return (
    <group position={[0, 0, -2.4]}>
      <mesh geometry={G.disc} position={[0, 2.2, 0]} scale={1.7}><meshBasicMaterial color="#ffe9a8" toneMapped={false} /></mesh>
      {[-0.75, -0.4, 0, 0.4, 0.75].map((a) => (
        <mesh key={a} geometry={G.plane} position={[Math.sin(a) * 2.6, 2.2 - Math.cos(a) * 1.0, 0.3]} rotation-z={a} scale={[0.6, 4.6, 1]}>
          <meshBasicMaterial color="#ffe28a" transparent opacity={0.13} depthWrite={false} toneMapped={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  );
}
