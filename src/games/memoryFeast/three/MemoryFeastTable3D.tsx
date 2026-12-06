"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import TableScene, { type TableSeat, type TableTheme } from "@/games/shared/three/TableScene";
import { Clickable, GlowDisc, HitBox } from "@/games/shared/three/tablePieces";
import { IndoorRoom } from "@/games/shared/three/environments";
import { paintedTexture, FONTS } from "@/games/shared/three/tableKit";
import type { PersonMood } from "@/games/shared/three/SeatedPerson";

/**
 * 기억의 만찬 3D (설계: docs/reports/2026-12-06-2d-to-3d-design.md §3) — 가면 무도회 연회 테이블.
 * 두 사람이 마주 앉고 가운데에 접시 격자. 총합을 모르는 접시는 연기빛 유리 덮개(클로슈) 아래에 있고,
 * 덮개 아래에는 **내가 넣은 금화만** 보인다(상대 몫은 아예 그리지 않음 — 빈 접시와 상대가 넣은 접시를 구분하지 않는 2D 규칙과 같다).
 * 총합을 알게 된 접시는 덮개가 걷히고 금화(내 몫)·은화(상대 몫)가 함께 보인다. 가져간 접시는 가져간 사람 색으로 물든다.
 * 숫자는 접시 위 이름표로 띄운다 — 원근 때문에 숫자가 작아지지 않게.
 *
 * 좌표: 내 자리는 +z. 접시 격자는 2D와 같은 순서(왼쪽 위 = 1번 → 오른쪽 아래)로 놓인다.
 */

export interface FeastPlate3D {
  /** 총합을 아는가 */
  known: boolean;
  total: number;
  mine: number;
  /** 가져간 사람의 자리 (0 = p1, 1 = p2) */
  claimedBy: number | null;
}

export interface MemoryFeastTable3DProps {
  viewerSeat: number;
  names: [string, string];
  plates: FeastPlate3D[];
  /** 고를 수 있는가 (내 배치 차례 / 내 맞히기 차례) */
  selectable: boolean;
  selected: number[];
  /** 상대가 방금 놓은 곳 (+N) */
  flash: { plate: number; amount: number; key: number } | null;
  activeSeat: number | null;
  scores: [number, number];
  penalties: [number, number];
  onPlate: (index: number) => void;
  lowDetail: boolean;
}

const SEAT_COLORS = ["#f43f5e", "#38bdf8"];

const THEME: TableTheme = {
  background: "#0b0710",
  fog: [9, 24],
  ambient: ["#ffe4c4", 0.32],
  hemi: ["#ffd9b8", "#150a14", 0.42],
  fills: [["#c084fc", 0.32, -6, 5, -6]],
  lamp: { color: "#ffe2b0", intensity: 26, height: 3.1 },
  table: { top: "#3b0d1e", rim: "#2a1208", felt: "#4a1228", inlay: "#d4a52c", base: "#1f0f08" },
  chair: "throne",
  chairColor: "#4c1d2b",
  seatColors: SEAT_COLORS,
  hats: ["none", "none"],
};

/** Grid spacing for n plates on a 2-seat table (radius ≈ 1.18). */
function layout(n: number): { cols: number; pitch: number; r: number } {
  const cols = n <= 12 ? 4 : n <= 16 ? 4 : 5;
  const rows = Math.ceil(n / cols);
  const span = 1.62;
  const pitch = Math.min(span / Math.max(cols, rows), 0.42);
  return { cols, pitch, r: pitch * 0.4 };
}

/** The tag over a plate: big "7" / "3+?" / "?" with the plate number in the corner. */
function tagTexture(index: number, text: string, tone: "known" | "mine" | "none" | "flash" | "claimed", color: string): THREE.Texture {
  return paintedTexture(`feast-tag:${index}:${text}:${tone}:${color}`, 192, 112, (ctx, w, h) => {
    const bg = tone === "flash" ? "rgba(225,29,72,0.95)" : tone === "known" ? "rgba(6,78,59,0.9)" : tone === "mine" ? "rgba(12,74,110,0.9)" : tone === "claimed" ? "rgba(24,24,27,0.82)" : "rgba(24,24,27,0.72)";
    ctx.beginPath();
    ctx.roundRect(6, 10, w - 12, h - 20, 26);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = tone === "claimed" ? color : tone === "known" ? "#6ee7b7" : tone === "mine" ? "#7dd3fc" : tone === "flash" ? "#fecdd3" : "rgba(255,255,255,0.25)";
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.font = `700 22px ${FONTS.text}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(String(index + 1), 18, 16);
    ctx.fillStyle = tone === "none" ? "rgba(255,255,255,0.55)" : "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    let size = 58;
    for (; size > 30; size -= 4) {
      ctx.font = `900 ${size}px ${FONTS.text}`;
      if (ctx.measureText(text).width < w - 56) break;
    }
    ctx.fillText(text, w / 2 + 8, h / 2 + 3);
  });
}

const plateGeo = new THREE.CylinderGeometry(1, 0.78, 0.06, 40);
const plateWellGeo = new THREE.CircleGeometry(0.72, 40);
const rimGeo = new THREE.TorusGeometry(0.93, 0.05, 8, 40);
const domeGeo = new THREE.SphereGeometry(0.86, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2);
const knobGeo = new THREE.SphereGeometry(0.12, 16, 10);
const coinGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.05, 18);
const porcelain = new THREE.MeshPhysicalMaterial({ color: "#f8f5ee", roughness: 0.25, clearcoat: 0.6 });
const gilt = new THREE.MeshStandardMaterial({ color: "#d4a52c", metalness: 0.9, roughness: 0.3 });
const gold = new THREE.MeshStandardMaterial({ color: "#f2c14e", metalness: 0.9, roughness: 0.28 });
const silver = new THREE.MeshStandardMaterial({ color: "#d4d8e0", metalness: 0.92, roughness: 0.22 });

/** Coins piled on the plate in up to 3 short columns (the tag carries the exact number). */
function Pile({ count, mat, side }: { count: number; mat: THREE.Material; side: number }) {
  const shown = Math.min(count, 18);
  return (
    <group position={[side * 0.3, 0.06, 0]}>
      {Array.from({ length: shown }, (_, i) => {
        const col = i % 3;
        const row = Math.floor(i / 3);
        const a = (col / 3) * Math.PI * 2 + 0.4;
        return <mesh key={i} geometry={coinGeo} material={mat} position={[Math.cos(a) * 0.2, 0.025 + row * 0.05, Math.sin(a) * 0.2]} castShadow />;
      })}
    </group>
  );
}

function Dome({ lifted }: { lifted: number }) {
  const g = useRef<THREE.Group>(null);
  const cur = useRef(lifted);
  useFrame((_, dt) => {
    cur.current += (lifted - cur.current) * Math.min(1, dt * 7);
    if (g.current) {
      g.current.position.y = 0.05 + cur.current * 0.9;
      g.current.rotation.z = cur.current * 0.35;
    }
  });
  return (
    <group ref={g}>
      <mesh geometry={domeGeo} castShadow>
        <meshPhysicalMaterial color="#9aa3b5" metalness={0.15} roughness={0.08} transmission={0} transparent opacity={0.42} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={rimGeo} rotation-x={Math.PI / 2} scale={0.92} material={silver} />
      <mesh geometry={knobGeo} position-y={0.88} material={silver} />
    </group>
  );
}

function Plate({ index, p, x, z, r, selected, flash, selectable, onPick, names }: { index: number; p: FeastPlate3D; x: number; z: number; r: number; selected: boolean; flash: { amount: number } | null; selectable: boolean; onPick: () => void; names: [string, string] }) {
  const claimed = p.claimedBy !== null;
  const ownerColor = claimed ? SEAT_COLORS[p.claimedBy!] : "#ffffff";
  const tone = flash ? "flash" : claimed ? "claimed" : p.known ? "known" : p.mine > 0 ? "mine" : "none";
  const text = flash ? `+${flash.amount}` : claimed ? `${p.total}` : p.known ? `${p.total}` : p.mine > 0 ? `${p.mine}+?` : "?";
  const tag = tagTexture(index, text, tone, ownerColor);
  const covered = !p.known && !claimed;
  return (
    <group position={[x, 0, z]}>
      <Clickable onClick={selectable && !claimed ? onPick : null} lift={0.03}>
        <group scale={r}>
          <mesh geometry={plateGeo} material={porcelain} position-y={0.03} castShadow receiveShadow />
          <mesh geometry={rimGeo} rotation-x={Math.PI / 2} position-y={0.062} material={gilt} />
          <mesh geometry={plateWellGeo} rotation-x={-Math.PI / 2} position-y={0.0615}>
            <meshStandardMaterial color={claimed ? ownerColor : "#efe9dc"} roughness={0.4} transparent opacity={claimed ? 0.55 : 1} />
          </mesh>
          {/* my coins are always mine to see; the other side's only once the total is known */}
          <Pile count={p.mine} mat={gold} side={covered ? 0 : -1} />
          {!covered && <Pile count={Math.max(0, p.total - p.mine)} mat={silver} side={1} />}
          {covered && <Dome lifted={flash ? 0.35 : 0} />}
          {!covered && !claimed && <Dome lifted={1.4} />}
        </group>
        {selected && <GlowDisc color="#fbbf24" r={r * 1.35} opacity={0.6} />}
        {flash && <GlowDisc color="#f43f5e" r={r * 1.45} opacity={0.55} />}
        {selectable && !claimed && <HitBox size={[r * 2.4, r * 1.6, r * 2.4]} />}
      </Clickable>
      <sprite position={[0, r * 1.15 + (selected ? 0.05 : 0), 0]} scale={[r * 1.8, r * 1.05, 1]} renderOrder={5}>
        <spriteMaterial map={tag} transparent depthWrite={false} depthTest={false} />
      </sprite>
      {claimed && (
        <sprite position={[0, r * 0.25, r * 1.05]} scale={[r * 1.9, r * 0.5, 1]} renderOrder={4}>
          <spriteMaterial map={ownerTag(names[p.claimedBy!], ownerColor)} transparent depthWrite={false} depthTest={false} />
        </sprite>
      )}
    </group>
  );
}

function ownerTag(name: string, color: string): THREE.Texture {
  return paintedTexture(`feast-owner:${name}:${color}`, 256, 64, (ctx, w, h) => {
    ctx.beginPath();
    ctx.roundRect(4, 6, w - 8, h - 12, 22);
    ctx.fillStyle = "rgba(0,0,0,0.7)";
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.font = `800 30px ${FONTS.text}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const shown = [...name].length > 8 ? `${[...name].slice(0, 7).join("")}…` : name;
    ctx.fillText(shown, w / 2, h / 2 + 1);
  });
}

function Feast(props: MemoryFeastTable3DProps) {
  const { plates, selected, flash, selectable, onPlate, names } = props;
  const { cols, pitch, r } = layout(plates.length);
  const rows = Math.ceil(plates.length / cols);
  return (
    <group position={[0, 0.002, 0]}>
      {/* a long runner cloth under the plates */}
      <mesh rotation-x={-Math.PI / 2} position-y={0.001} receiveShadow>
        <planeGeometry args={[cols * pitch + 0.12, rows * pitch + 0.12]} />
        <meshStandardMaterial color="#f5efe0" roughness={0.9} />
      </mesh>
      {plates.map((p, i) => {
        const c = i % cols;
        const row = Math.floor(i / cols);
        const x = (c - (cols - 1) / 2) * pitch;
        const z = (row - (rows - 1) / 2) * pitch;
        return (
          <Plate
            key={i}
            index={i}
            p={p}
            x={x}
            z={z}
            r={r}
            names={names}
            selected={selected.includes(i)}
            flash={flash && flash.plate === i ? flash : null}
            selectable={selectable}
            onPick={() => onPlate(i)}
          />
        );
      })}
    </group>
  );
}

export default function MemoryFeastTable3D(props: MemoryFeastTable3DProps) {
  const { viewerSeat, names, activeSeat, scores, penalties, flash } = props;
  const seats: TableSeat[] = useMemo(
    () =>
      [0, 1].map((seat) => {
        let mood: PersonMood = activeSeat === seat ? "think" : "rest";
        if (flash && seat !== viewerSeat) mood = "smug";
        return {
          seat,
          name: names[seat],
          sub: `점수 ${scores[seat]} · 벌점 ${penalties[seat]}`,
          mood,
          lookSeat: activeSeat === seat ? "center" : seat === viewerSeat ? "center" : viewerSeat,
          active: activeSeat === seat,
          color: SEAT_COLORS[seat],
        } satisfies TableSeat;
      }),
    [names, scores, penalties, activeSeat, viewerSeat, flash],
  );
  return (
    <TableScene
      seatCount={2}
      viewerSeat={viewerSeat}
      seats={seats}
      theme={THEME}
      environment={
        <IndoorRoom
          lowDetail={props.lowDetail}
          wall="#2a1020"
          floor={{ kind: "planks", a: "#2b160e", b: "#6b3d24" }}
          rug="#4a0d22"
          trim="#c9a13a"
          windows={{ color: "#33407a", count: 3 }}
          frames={["#7c2d12", "#312e81", "#14532d"]}
        />
      }
      center={<Feast {...props} />}
      overview={false}
      lowDetail={props.lowDetail}
    />
  );
}
