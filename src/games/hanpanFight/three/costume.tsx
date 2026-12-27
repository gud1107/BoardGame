"use client";

import type { ReactNode } from "react";
import * as THREE from "three";
import type { VRMHumanBoneName } from "@pixiv/three-vrm";
import { defaultLook, type PersonLook } from "@/lib/character/avatar";
import { paintedTexture } from "@/games/shared/three/tableKit";

/**
 * 한판 붙자! 선수 여섯의 차림새 (룰북 §10).
 *
 * 몸은 허브의 VRM 모델을 빌려 옷을 물들이고, 무술이 한눈에 읽히는 소품(띠·샅바·글러브·부적·탈·목검)을
 * 뼈에 붙인다. 소품은 뼈 기준(T포즈 · +z 앞 · 왼팔이 +x) 미터 단위. 프로필 캐릭터로 바꿔도 소품은 그대로 남아
 * 누가 어느 선수인지 헷갈리지 않는다.
 */

export type Wear = Partial<Record<VRMHumanBoneName, ReactNode>>;

const base = (g: "f" | "m"): PersonLook => ({ ...defaultLook(g === "f" ? 0 : 1), glasses: false, mark: "none", hat: "none" });

/** 선수의 기본 모습 (FIGHTERS 순서) */
export const FIGHTER_LOOKS: readonly PersonLook[] = [
  // 한결: 흰 도복
  { ...base("m"), model: "vroid-hair-m", skin: "#f6d9c4", hair: "#14100e", hairDye: true, outfitDye: true, coat: "#fbfbff", iris: "#4a3226", eyes: "sharp", face: "oval", lip: "#c27a6e", build: "standard", kit: { pants: "#f4f6fb", shoes: "#f0f2f8" } },
  // 마루: 볕에 그을린 피부, 붉은 웃옷
  { ...base("m"), model: "ps-male", skin: "#d9a57c", hair: "#1a120d", hairDye: true, outfitDye: true, coat: "#7f1d1d", iris: "#3a2418", eyes: "sharp", face: "square", lip: "#a8685a", build: "broad", kit: { pants: "#e7e0cf", shoes: "#c98f66" } },
  // 번개: 주황 머리, 노란 웃옷과 검은 반바지
  { ...base("m"), model: "ps-male", hairFrom: "vroid-fumiriya", skin: "#f2cfb5", hair: "#c2560c", hairDye: true, outfitDye: true, coat: "#fbbf24", iris: "#d0a040", eyes: "fox", face: "vline", mark: "bandage", lip: "#c27a6e", build: "slim", kit: { pants: "#18181b", shoes: "#f8fafc" } },
  // 아라: 보랏빛 차림
  { ...base("f"), model: "vroid-e", hairFrom: "vroid-shino", skin: "#fbe4d5", hair: "#241a38", hairDye: true, outfitDye: true, coat: "#a78bfa", iris: "#9070d0", eyes: "fox", face: "vline", shadow: "#9474c4", shadowStyle: "gradient", liner: "wing", lip: "#c94a62", kit: { pants: "#5b3fa8", shoes: "#3b2a63" } },
  // 덩실: 초록 저고리 + 탈 (얼굴은 거의 안 보인다)
  { ...base("m"), model: "vroid-hair-m", skin: "#f4d6c0", hair: "#15110f", hairDye: true, outfitDye: true, coat: "#10b981", iris: "#4a3226", eyes: "round", face: "round", lip: "#c27a6e", kit: { pants: "#f6f1e4", shoes: "#1f2937" } },
  // 서린: 은발에 검은 긴 옷
  { ...base("f"), model: "vroid-d-darkness", skin: "#fbe4d5", hair: "#d9d6de", iris: "#8a929e", eyes: "sharp", face: "oval", shadow: "#4a3e48", shadowStyle: "soft", liner: "wing", lip: "#c94a62" },
];

/** 같은 선수끼리 붙을 때 오른쪽이 입는 옷 */
export const FIGHTER_ALTS: readonly PersonLook[] = (
  [
    { coat: "#1e3a8a", hair: "#7a4a24", kit: { pants: "#1e293b", shoes: "#0f172a" } },
    { coat: "#1d4ed8", hair: "#6b4a2f", kit: { pants: "#cbd5e1", shoes: "#64748b" } },
    { coat: "#0ea5e9", hair: "#f0d48a", kit: { pants: "#f8fafc", shoes: "#0f172a" } },
    { coat: "#fb7185", hair: "#5a2036", kit: { pants: "#9f1239", shoes: "#4c0519" } },
    { coat: "#f97316", hair: "#5b3a1f", kit: { pants: "#292524", shoes: "#f5f5f4" } },
    { coat: "#eef2f7", outfitDye: true, hair: "#9f2f3a", hairDye: true, kit: { pants: "#cbd5e1", shoes: "#475569" } },
  ] as Partial<PersonLook>[]
).map((alt, i) => ({ ...FIGHTER_LOOKS[i], ...alt }));

/* ── 재료 (한 번만 만들어 모두가 나눠 쓴다) ─────────────────────────── */

const mat = (color: string, roughness = 0.75, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });
const M = {
  black: mat("#14141a", 0.6),
  white: mat("#f8fafc", 0.85, { side: THREE.DoubleSide }),
  blue: mat("#2563eb", 0.7),
  red: mat("#dc2626", 0.42),
  redDeep: mat("#991b1b", 0.5),
  gold: mat("#e2b33c", 0.35, { metalness: 0.7 }),
  wood: mat("#a8703a", 0.55),
  woodDark: mat("#5b3517", 0.6),
  cloth: mat("#e8e2d4", 0.9, { side: THREE.DoubleSide }),
  gat: mat("#121217", 0.55, { transparent: true, opacity: 0.86, side: THREE.DoubleSide }),
  gatSolid: mat("#121217", 0.5),
  paper: mat("#fde68a", 0.8, { side: THREE.DoubleSide }),
  jade: mat("#34d399", 0.3, { metalness: 0.1 }),
};

const G = {
  belt: new THREE.CylinderGeometry(0.132, 0.137, 0.045, 26, 1, true),
  beltTail: new THREE.BoxGeometry(0.03, 0.19, 0.008),
  knot: new THREE.SphereGeometry(0.026, 10, 8),
  thigh: new THREE.TorusGeometry(0.093, 0.016, 8, 22),
  sash: new THREE.TorusGeometry(0.137, 0.021, 8, 28),
  glove: new THREE.SphereGeometry(0.083, 18, 14),
  thumb: new THREE.CapsuleGeometry(0.026, 0.04, 4, 10),
  cuff: new THREE.CylinderGeometry(0.052, 0.047, 0.07, 18),
  band: new THREE.TorusGeometry(0.093, 0.011, 8, 28),
  cuffWide: new THREE.CylinderGeometry(0.062, 0.05, 0.2, 14, 1, true),
  blade: new THREE.BoxGeometry(0.03, 0.016, 0.76),
  hilt: new THREE.CylinderGeometry(0.0155, 0.0155, 0.25, 10),
  guard: new THREE.CylinderGeometry(0.044, 0.044, 0.011, 18),
  brim: new THREE.RingGeometry(0.085, 0.245, 40),
  crown: new THREE.CylinderGeometry(0.072, 0.09, 0.125, 24, 1, true),
  crownTop: new THREE.CircleGeometry(0.072, 24),
  talisman: new THREE.PlaneGeometry(0.075, 0.17),
};

/** 부적: 노란 종이에 붉은 글자 */
export const talismanTexture = () =>
  paintedTexture("hanpan-talisman", 96, 208, (c, w, h) => {
    c.fillStyle = "#fcd34d";
    c.fillRect(0, 0, w, h);
    c.strokeStyle = "#b91c1c";
    c.lineWidth = 5;
    c.strokeRect(8, 8, w - 16, h - 16);
    c.lineWidth = 7;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(w / 2, 26);
    c.lineTo(w / 2, h - 28);
    for (let i = 0; i < 5; i++) {
      const y = 44 + i * 28;
      c.moveTo(26 + (i % 2) * 6, y);
      c.quadraticCurveTo(w / 2, y + (i % 2 ? -12 : 12), w - 26 - (i % 2) * 6, y);
    }
    c.stroke();
    c.fillStyle = "#b91c1c";
    c.beginPath();
    c.arc(w / 2, 34, 11, 0, Math.PI * 2);
    c.fill();
  });

/** 하회탈을 닮은 웃는 탈 (직접 그림) */
const maskTexture = () =>
  paintedTexture("hanpan-mask", 256, 256, (c, w, h) => {
    c.fillStyle = "#c97b3f";
    c.fillRect(0, 0, w, h);
    const g = c.createRadialGradient(w / 2, h * 0.5, 20, w / 2, h * 0.5, 130);
    g.addColorStop(0, "rgba(255,214,160,0.75)");
    g.addColorStop(1, "rgba(120,53,15,0.35)");
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.lineCap = "round";
    // 눈썹 · 웃는 눈
    c.strokeStyle = "#2a1408";
    for (const s of [-1, 1]) {
      c.lineWidth = 13;
      c.beginPath();
      c.moveTo(w / 2 + s * 22, 84);
      c.quadraticCurveTo(w / 2 + s * 56, 58, w / 2 + s * 88, 90);
      c.stroke();
      c.lineWidth = 10;
      c.beginPath();
      c.moveTo(w / 2 + s * 24, 118);
      c.quadraticCurveTo(w / 2 + s * 54, 96, w / 2 + s * 82, 122);
      c.stroke();
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(w / 2 + s * 88, 132);
      c.quadraticCurveTo(w / 2 + s * 98, 150, w / 2 + s * 84, 172);
      c.stroke();
    }
    // 볼 연지 · 이마 점
    c.fillStyle = "#c0261c";
    for (const s of [-1, 1]) {
      c.beginPath();
      c.arc(w / 2 + s * 66, 152, 15, 0, Math.PI * 2);
      c.fill();
    }
    c.beginPath();
    c.arc(w / 2, 52, 10, 0, Math.PI * 2);
    c.fill();
    // 코
    c.strokeStyle = "#7c3a12";
    c.lineWidth = 6;
    c.beginPath();
    c.moveTo(w / 2 - 6, 104);
    c.lineTo(w / 2 - 17, 150);
    c.quadraticCurveTo(w / 2, 164, w / 2 + 17, 150);
    c.stroke();
    // 활짝 웃는 입
    c.fillStyle = "#2a1408";
    c.beginPath();
    c.moveTo(w / 2 - 54, 178);
    c.quadraticCurveTo(w / 2, 196, w / 2 + 54, 178);
    c.quadraticCurveTo(w / 2 + 34, 226, w / 2, 228);
    c.quadraticCurveTo(w / 2 - 34, 226, w / 2 - 54, 178);
    c.fill();
    c.fillStyle = "#f8f1e2";
    for (let i = -2; i <= 2; i++) c.fillRect(w / 2 + i * 15 - 6, 188 - Math.abs(i) * 2, 12, 9);
  });

/** 앞쪽 반만 있는 타원 껍질 (얼굴을 덮는 탈) */
const maskGeo = (() => {
  const g = new THREE.SphereGeometry(1, 28, 20, 0, Math.PI, 0.16 * Math.PI, 0.72 * Math.PI);
  return g;
})();

/* ── 소품 ───────────────────────────────────────────────────────────── */

/** r = 옷 두께만큼 키우는 배율 */
function Belt({ m, y = 0.0, tail = true, r = 1 }: { m: THREE.Material; y?: number; tail?: boolean; r?: number }) {
  return (
    <group position-y={y} scale={[r, 1, r]}>
      <mesh geometry={G.belt} material={m} scale={[1.13, 1, 0.98]} />
      {tail && (
        <>
          <mesh geometry={G.knot} material={m} position={[0, 0, 0.136]} scale={[1.3, 0.9, 0.7]} />
          <mesh geometry={G.beltTail} material={m} position={[0.032, -0.1, 0.139]} rotation-z={0.24} />
          <mesh geometry={G.beltTail} material={m} position={[-0.032, -0.095, 0.141]} rotation-z={-0.28} />
        </>
      )}
    </group>
  );
}

function HeadBand({ m }: { m: THREE.Material }) {
  // head 칸의 원점은 정수리 — 이마 높이로 내린다
  return (
    <group position={[0, -0.018, 0.004]} rotation-x={-0.12} scale={[1.16, 1.05, 1.13]}>
      <mesh geometry={G.band} material={m} rotation-x={Math.PI / 2} scale={[1.02, 1.12, 1.7]} />
    </group>
  );
}

function BoxingGlove({ side }: { side: 1 | -1 }) {
  return (
    <group position={[side * 0.065, 0, 0.004]}>
      <mesh geometry={G.glove} material={M.red} scale={[1.18, 0.92, 1]} />
      <mesh geometry={G.thumb} material={M.redDeep} position={[side * -0.012, 0.0, 0.078]} rotation={[0, side * 0.5, Math.PI / 2]} />
      <mesh geometry={G.cuff} material={M.white} position={[side * -0.105, 0, 0]} rotation-z={Math.PI / 2} />
    </group>
  );
}

/** 샅바: 허리와 허벅지를 두른 굵은 띠 */
function Satba() {
  return (
    <group position-y={-0.035}>
      <mesh geometry={G.sash} material={M.blue} rotation-x={Math.PI / 2} scale={[1.16, 1, 1.5]} />
      <mesh geometry={G.knot} material={M.blue} position={[-0.09, -0.02, 0.115]} scale={1.45} />
    </group>
  );
}

function Mask() {
  return (
    <group position={[0, -0.092, 0.03]}>
      <mesh geometry={maskGeo} scale={[0.108, 0.142, 0.128]}>
        <meshStandardMaterial map={maskTexture()} roughness={0.6} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

/** 한삼의 손목 부분 (길게 늘어지는 자락은 ribbon.ts가 흔든다) */
function LongSleeve({ side }: { side: 1 | -1 }) {
  return <mesh geometry={G.cuffWide} material={M.white} position={[side * 0.02, 0, 0]} rotation-z={Math.PI / 2} />;
}

/** 갓 */
function Gat() {
  return (
    <group position={[0, 0.0, 0.0]} rotation-x={0.08}>
      <mesh geometry={G.brim} material={M.gat} rotation-x={-Math.PI / 2} />
      <mesh geometry={G.crown} material={M.gatSolid} position-y={0.062} />
      <mesh geometry={G.crownTop} material={M.gatSolid} position-y={0.124} rotation-x={-Math.PI / 2} />
    </group>
  );
}

/** 목검: 손잡이가 주먹 안, 날이 엄지 쪽(+z)으로 */
function WoodSword({ side }: { side: 1 | -1 }) {
  return (
    <group name={side > 0 ? "swordL" : "swordR"} position={[side * 0.075, -0.018, 0]}>
      <mesh geometry={G.hilt} material={M.woodDark} rotation-x={Math.PI / 2} position-z={-0.005} />
      <mesh geometry={G.guard} material={M.gold} rotation-x={Math.PI / 2} position-z={0.125} />
      <mesh geometry={G.blade} material={M.wood} position-z={0.51} />
    </group>
  );
}

function Talisman({ position, rotation }: { position: [number, number, number]; rotation?: [number, number, number] }) {
  return (
    <mesh geometry={G.talisman} position={position} rotation={rotation}>
      <meshStandardMaterial map={talismanTexture()} roughness={0.8} side={THREE.DoubleSide} />
    </mesh>
  );
}

/** 나풀거리는 띠: 매달 뼈 · 뼈 기준 자리 · 마디 수 · 마디 길이 · 너비(처음, 끝) */
export interface Streamer {
  bone: VRMHumanBoneName;
  at: [number, number, number];
  n: number;
  seg: number;
  w: [number, number];
  color: string;
}

/** 선수의 소품 (FIGHTERS 순서). head = 머리 칸(정수리 원점) */
export const FIGHTER_WEAR: readonly { attach: Wear; head?: ReactNode; streamers?: Streamer[] }[] = [
  { attach: { spine: <Belt m={M.black} y={-0.015} r={1.32} /> }, head: <HeadBand m={M.blue} />, streamers: [{ bone: "head", at: [0.02, 0.1, -0.13], n: 7, seg: 0.058, w: [0.034, 0.03], color: "#2563eb" }, { bone: "head", at: [-0.02, 0.1, -0.13], n: 6, seg: 0.055, w: [0.034, 0.03], color: "#1d4ed8" }] },
  {
    attach: {
      hips: <Satba />,
      rightUpperLeg: <mesh geometry={G.thigh} material={M.blue} position-y={-0.1} rotation={[Math.PI / 2, 0.12, 0]} scale={[1, 1, 1.5]} />,
    },
    head: <HeadBand m={M.white} />,
  },
  { attach: { leftHand: <BoxingGlove side={1} />, rightHand: <BoxingGlove side={-1} />, spine: <Belt m={M.red} y={-0.03} tail={false} r={1.17} /> } },
  {
    attach: {
      hips: (
        <>
          <Talisman position={[0.1, -0.13, 0.1]} rotation={[-0.15, 0.6, 0.06]} />
          <Talisman position={[-0.09, -0.13, 0.11]} rotation={[-0.15, -0.5, -0.05]} />
          <mesh geometry={G.knot} material={M.jade} position={[0.02, -0.02, 0.135]} />
        </>
      ),
      rightHand: <Talisman position={[-0.12, 0.02, 0.06]} rotation={[0, Math.PI / 2, 0.1]} />,
      leftHand: <Talisman position={[0.12, 0.02, 0.06]} rotation={[0, Math.PI / 2, -0.1]} />,
    },
  },
  { attach: { leftHand: <LongSleeve side={1} />, rightHand: <LongSleeve side={-1} />, spine: <Belt m={M.redDeep} y={-0.015} r={1.32} /> }, head: <Mask />, streamers: [{ bone: "leftHand", at: [0.09, 0, 0], n: 8, seg: 0.085, w: [0.12, 0.19], color: "#f8fafc" }, { bone: "rightHand", at: [-0.09, 0, 0], n: 8, seg: 0.085, w: [0.12, 0.19], color: "#eef2f7" }] },
  { attach: { leftHand: <WoodSword side={1} />, rightHand: <WoodSword side={-1} />, spine: <Belt m={M.redDeep} y={0.0} tail={false} /> }, head: <Gat />, streamers: [{ bone: "hips", at: [0.09, 0.06, 0.12], n: 7, seg: 0.075, w: [0.045, 0.055], color: "#b91c1c" }] },
];
