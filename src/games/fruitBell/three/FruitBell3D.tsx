"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { fastShaders } from "@/games/shared/three/glSetup";
import { drawShapes, FRUIT_SHAPES, MONKEY_SHAPES } from "../art";
import { CARDS, FRUIT_COLORS, MONKEY, PIP_LAYOUT, PIP_SIZE, SEAT_COLORS, SEAT_SYMBOLS } from "../data";

/**
 * 과일 종 땡! 3D 테이블 (룰북 §11) — 그리기와 클릭만 한다. 규칙 판단은 모두 보드/엔진이 한다.
 *
 * 둥근 나무 탁자 위에 체크무늬 식탁보, 한가운데 놋쇠 종. 자리마다 엎은 더미(카드 뒷면, 높이 = 장 수)와 그 앞 펼친 더미.
 * 내 자리는 늘 화면 앞(+z)이고 다른 자리는 시계 방향으로 둘러앉는다. 모든 카드는 화면 쪽을 향하게 놓아 휴대폰에서도
 * 과일을 바로 셀 수 있다(실제 탁자처럼 뒤집혀 보이지 않게).
 *
 * 연출: 뒤집기(엎은 더미 → 펼친 더미로 공중제비 0.26초), 종 치기(손잡이가 눌리고 종이 흔들림), 쓸어 가기(모든 펼친
 * 더미가 이긴 사람 엎은 더미로 날아감), 잘못 침(빨간 고리 + 카드가 다른 자리로 한 장씩).
 *
 * Lint 규칙(React Compiler): 렌더 중 ref 읽기 금지, 카메라·위치·재질은 effect/useFrame에서만 만진다.
 */

export interface SeatView {
  name: string;
  deck: number;
  /** 펼친 더미 장 수 */
  pile: number;
  /** 펼친 더미 맨 위 (없으면 null) */
  top: number | null;
  /** 맨 위 바로 아래 (뒤집기 연출 중에 보여 줌) */
  under: number | null;
  out: boolean;
  turn: boolean;
  locked: boolean;
  bot: boolean;
}

export interface FlipFx {
  key: string;
  seat: number;
  card: number;
}
export interface SweepFx {
  key: string;
  winner: number;
  /** 자리별 날아갈 장 수 (펼친 더미) */
  piles: number[];
  tops: (number | null)[];
  pot: number;
  /** 5를 만든 자리 (빛나게) */
  glow: number[];
}
export interface WrongFx {
  key: string;
  seat: number;
  to: number[];
}

export interface FruitBell3DProps {
  seats: SeatView[];
  mySeat: number;
  pot: number;
  flip: FlipFx | null;
  sweep: SweepFx | null;
  wrong: WrongFx | null;
  /** 종이 눌린 순간마다 바뀌는 값 (내가 누름 / 누군가 맞게 침) */
  bellKey: string;
  canFlip: boolean;
  quality: "high" | "low";
  onRing: () => void;
  onFlip: () => void;
}

const CW = 1.25;
const CH = 1.875;
const CARD_T = 0.012;
const R_DECK = 4.05;
const R_PILE = 2.35;
const TABLE_R = 6.4;

/* ── 위치 ── */

function seatAngle(seat: number, mySeat: number, n: number): number {
  // 내 자리 = 0 (화면 앞, +z), 나머지는 시계 방향
  return ((seat - mySeat + n) % n) * ((Math.PI * 2) / n);
}
function polar(angle: number, r: number): [number, number] {
  return [Math.sin(angle) * r, Math.cos(angle) * r];
}
function deckTopY(count: number): number {
  return Math.min(0.6, Math.max(1, count) * CARD_T) + 0.002;
}

/* ── 텍스처 (카드별 캐시) ── */

const faceCache = new Map<string, THREE.CanvasTexture>();

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function cardFaceTexture(card: number, px: number): THREE.CanvasTexture {
  const key = `${card}:${px}`;
  const hit = faceCache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = px;
  c.height = Math.round(px * 1.5);
  const g = c.getContext("2d")!;
  const W = c.width;
  const H = c.height;
  const def = CARDS[card];
  const accent = def.fruit === MONKEY ? "#8a5a34" : FRUIT_COLORS[def.fruit];
  g.fillStyle = "#fffaf0";
  roundRect(g, 0, 0, W, H, W * 0.09);
  g.fill();
  g.lineWidth = W * 0.045;
  g.strokeStyle = accent;
  roundRect(g, W * 0.04, W * 0.04, W - W * 0.08, H - W * 0.08, W * 0.07);
  g.stroke();
  if (def.fruit === MONKEY) {
    const s = W * 0.78;
    drawShapes(g, MONKEY_SHAPES, (W - s) / 2, (H - s) / 2 - W * 0.05, s);
    g.fillStyle = "#8a5a34";
    g.font = `900 ${Math.round(W * 0.16)}px system-ui, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("땡!", W / 2, H * 0.86);
  } else {
    const size = W * PIP_SIZE[def.n];
    for (const [fx, fy] of PIP_LAYOUT[def.n]) drawShapes(g, FRUIT_SHAPES[def.fruit], fx * W - size / 2, fy * H - size / 2, size);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  faceCache.set(key, t);
  return t;
}

let backTex: THREE.CanvasTexture | null = null;
function cardBackTexture(): THREE.CanvasTexture {
  if (backTex) return backTex;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 384;
  const g = c.getContext("2d")!;
  g.fillStyle = "#1f7a4d";
  roundRect(g, 0, 0, 256, 384, 22);
  g.fill();
  g.strokeStyle = "#fef3c7";
  g.lineWidth = 10;
  roundRect(g, 14, 14, 228, 356, 16);
  g.stroke();
  // 대각선 무늬
  g.save();
  roundRect(g, 20, 20, 216, 344, 12);
  g.clip();
  g.strokeStyle = "rgba(255,255,255,0.12)";
  g.lineWidth = 8;
  for (let i = -400; i < 400; i += 26) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 384, 384);
    g.stroke();
  }
  g.restore();
  // 가운데 종 그림
  g.fillStyle = "#fbbf24";
  g.beginPath();
  g.moveTo(128, 120);
  g.bezierCurveTo(78, 122, 82, 210, 62, 236);
  g.lineTo(194, 236);
  g.bezierCurveTo(174, 210, 178, 122, 128, 120);
  g.fill();
  g.fillRect(56, 236, 144, 14);
  g.beginPath();
  g.arc(128, 112, 12, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#fef3c7";
  g.font = "900 46px system-ui, sans-serif";
  g.textAlign = "center";
  g.fillText("땡!", 128, 306);
  backTex = new THREE.CanvasTexture(c);
  backTex.colorSpace = THREE.SRGBColorSpace;
  backTex.anisotropy = 8;
  return backTex;
}

function clothTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 1024;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fdf6ec";
  g.fillRect(0, 0, 1024, 1024);
  const sq = 64;
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      if (x % 2 === 0) {
        g.fillStyle = "rgba(214, 69, 65, 0.38)";
        g.fillRect(x * sq, y * sq, sq, sq);
      }
      if (y % 2 === 0) {
        g.fillStyle = "rgba(214, 69, 65, 0.38)";
        g.fillRect(x * sq, y * sq, sq, sq);
      }
    }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function labelTexture(text: string, color: string, sub: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 160;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgba(15, 23, 42, 0.82)";
  roundRect(g, 4, 4, 504, 152, 40);
  g.fill();
  g.strokeStyle = color;
  g.lineWidth = 8;
  roundRect(g, 4, 4, 504, 152, 40);
  g.stroke();
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#ffffff";
  g.font = "800 56px system-ui, sans-serif";
  let t = text;
  while (g.measureText(t).width > 460 && t.length > 2) t = t.slice(0, -2) + "…";
  g.fillText(t, 256, 58);
  g.fillStyle = "#fde68a";
  g.font = "700 40px system-ui, sans-serif";
  g.fillText(sub, 256, 118);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ── 공용 재질·도형 ── */

const CARD_GEO = new THREE.PlaneGeometry(CW, CH).rotateX(-Math.PI / 2);
const EDGE_MAT = new THREE.MeshStandardMaterial({ color: "#f3ead7", roughness: 0.8 });

function Face({ card, quality }: { card: number; quality: "high" | "low" }) {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ map: cardFaceTexture(card, quality === "high" ? 384 : 256), roughness: 0.6 }), [card, quality]);
  useEffect(() => () => mat.dispose(), [mat]);
  return <mesh geometry={CARD_GEO} material={mat} receiveShadow />;
}

function Back() {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ map: cardBackTexture(), roughness: 0.55 }), []);
  useEffect(() => () => mat.dispose(), [mat]);
  return <mesh geometry={CARD_GEO} material={mat} receiveShadow />;
}

/** 카드 더미 몸통 (옆면) + 맨 위 면. */
function Stack({ count, top, quality, onClick, glow }: { count: number; top: "back" | number | null; quality: "high" | "low"; onClick?: (e: ThreeEvent<PointerEvent>) => void; glow?: string }) {
  if (count <= 0) return null;
  const h = deckTopY(count);
  return (
    <group onPointerDown={onClick}>
      <mesh position={[0, h / 2, 0]} material={EDGE_MAT} castShadow={quality === "high"} receiveShadow>
        <boxGeometry args={[CW * 0.985, h, CH * 0.985]} />
      </mesh>
      <group position={[0, h + 0.001, 0]}>{top === "back" ? <Back /> : top !== null ? <Face card={top} quality={quality} /> : null}</group>
      {glow && (
        <mesh position={[0, h + 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[CW + 0.24, CH + 0.24]} />
          <meshBasicMaterial color={glow} transparent opacity={0.55} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

/* ── 종 ── */

function Bell({ bellKey, onRing, pot }: { bellKey: string; onRing: () => void; pot: number }) {
  const dome = useRef<THREE.Group>(null);
  const plunger = useRef<THREE.Mesh>(null);
  const domeMesh = useRef<THREE.Mesh>(null);
  const hit = useRef({ key: bellKey, t: 1 });
  const brass = useMemo(() => new THREE.MeshStandardMaterial({ color: "#e8b93a", metalness: 0.85, roughness: 0.22, emissive: "#ffb300", emissiveIntensity: 0.25 }), []);
  useEffect(() => () => brass.dispose(), [brass]);
  useFrame((_, dt) => {
    const h = hit.current;
    if (h.key !== bellKey) {
      h.key = bellKey;
      h.t = 0;
    }
    h.t = Math.min(1, h.t + dt * 2.2);
    const k = 1 - h.t;
    if (dome.current) {
      dome.current.rotation.z = Math.sin(h.t * 40) * 0.09 * k;
      dome.current.rotation.x = Math.cos(h.t * 34) * 0.05 * k;
      dome.current.scale.setScalar(1 + 0.05 * k);
    }
    // 친 순간 황동이 번쩍 빛났다가 식는다
    const mat = domeMesh.current?.material as THREE.MeshStandardMaterial | undefined;
    if (mat) mat.emissiveIntensity = 0.02 + 1.4 * k * k * k;
    if (plunger.current) plunger.current.position.y = 1.02 - (h.t < 0.12 ? 0.14 : 0.14 * Math.max(0, 1 - (h.t - 0.12) * 5));
  });
  return (
    <group
      onPointerDown={(e) => {
        e.stopPropagation();
        onRing();
      }}
    >
      {/* 나무 받침 */}
      <mesh position={[0, 0.09, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.98, 1.06, 0.18, 48]} />
        <meshStandardMaterial color="#7a4a24" roughness={0.6} />
      </mesh>
      <group ref={dome} position={[0, 0.18, 0]}>
        <mesh ref={domeMesh} material={brass} castShadow>
          <sphereGeometry args={[0.8, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2]} />
        </mesh>
        <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]} material={brass}>
          <ringGeometry args={[0.7, 0.82, 48]} />
        </mesh>
      </group>
      <mesh ref={plunger} position={[0, 1.02, 0]} material={brass} castShadow>
        <cylinderGeometry args={[0.07, 0.07, 0.32, 16]} />
      </mesh>
      <mesh position={[0, 1.2, 0]} material={brass} castShadow>
        <sphereGeometry args={[0.13, 20, 12]} />
      </mesh>
      {/* 넓은 클릭 판 (보이지 않음) */}
      <mesh position={[0, 0.6, 0]} visible={false}>
        <cylinderGeometry args={[1.2, 1.2, 1.4, 16]} />
      </mesh>
      {/* 종 아래 카드 */}
      {pot > 0 && (
        <group position={[1.05, 0, -0.75]} rotation={[0, 0.5, 0]}>
          <Stack count={pot} top="back" quality="low" />
        </group>
      )}
    </group>
  );
}

/* ── 자리 ── */

function SeatLabel({ seat, view, angle }: { seat: number; view: SeatView; angle: number }) {
  const sub = view.out ? "탈락" : `${view.deck + view.pile}장${view.turn ? " · 차례" : ""}${view.locked ? " · ❄" : ""}`;
  const tex = useMemo(() => labelTexture(`${SEAT_SYMBOLS[seat]} ${view.name}${view.bot ? " 🤖" : ""}`, SEAT_COLORS[seat], sub), [seat, view.name, view.bot, sub]);
  useEffect(() => () => tex.dispose(), [tex]);
  // 엎은 더미 바로 위·앞에 띄운다 (옆자리 이름표가 화면 밖으로 나가지 않게)
  const [x, z] = polar(angle, R_DECK);
  return (
    <sprite position={[x, 1.05, z + 0.75]} scale={[2.3, 0.72, 1]} renderOrder={5}>
      <spriteMaterial map={tex} transparent depthWrite={false} />
    </sprite>
  );
}

function TurnRing({ angle }: { angle: number }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const s = 1 + Math.sin(clock.elapsedTime * 5) * 0.06;
    ref.current.scale.set(s, s, s);
  });
  const [x, z] = polar(angle, R_DECK);
  return (
    <mesh ref={ref} position={[x, 0.006, z]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[1.18, 1.36, 48]} />
      <meshBasicMaterial color="#facc15" transparent opacity={0.85} depthWrite={false} />
    </mesh>
  );
}

function WrongFlash({ fx, mySeat, n }: { fx: WrongFx; mySeat: number; n: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const born = useRef<number | null>(null);
  useFrame(({ clock }) => {
    if (born.current === null) born.current = clock.elapsedTime;
    const t = clock.elapsedTime - born.current;
    if (!ref.current) return;
    const m = ref.current.material as THREE.MeshBasicMaterial;
    m.opacity = Math.max(0, 0.85 - t * 0.7);
    ref.current.scale.setScalar(1 + t * 0.6);
  });
  const [x, z] = polar(seatAngle(fx.seat, mySeat, n), R_DECK);
  return (
    <mesh ref={ref} position={[x, 0.01, z]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[1.1, 1.45, 48]} />
      <meshBasicMaterial color="#ef4444" transparent opacity={0.85} depthWrite={false} />
    </mesh>
  );
}

/** 잘못 친 사람 엎은 더미 → 받는 사람 엎은 더미로 카드가 한 장씩 (0.5초, 차례로). */
function GiftCards({ fx, mySeat, n }: { fx: WrongFx; mySeat: number; n: number }) {
  const refs = useRef<(THREE.Group | null)[]>([]);
  const born = useRef<number | null>(null);
  useFrame(({ clock }) => {
    if (born.current === null) born.current = clock.elapsedTime;
    const t = clock.elapsedTime - born.current;
    const [fx0, fz0] = polar(seatAngle(fx.seat, mySeat, n), R_DECK);
    fx.to.forEach((r, i) => {
      const g = refs.current[i];
      if (!g) return;
      const u = Math.max(0, Math.min(1, (t - i * 0.12) / 0.5));
      const [tx, tz] = polar(seatAngle(r, mySeat, n), R_DECK);
      g.visible = u > 0 && u < 1;
      g.position.set(fx0 + (tx - fx0) * u, 0.4 + Math.sin(u * Math.PI) * 1.2, fz0 + (tz - fz0) * u);
      g.rotation.y = u * Math.PI * 2;
    });
  });
  return (
    <>
      {fx.to.map((r, i) => (
        <group
          key={`${fx.key}-${r}`}
          ref={(el) => {
            refs.current[i] = el;
          }}
          visible={false}
        >
          <Back />
        </group>
      ))}
    </>
  );
}

/** 뒤집기: 엎은 더미 위에서 펼친 더미 위로, x축으로 반 바퀴 돌며 날아간다. */
function FlyingFlip({ fx, mySeat, n, from, to, quality, onDone }: { fx: FlipFx; mySeat: number; n: number; from: number; to: number; quality: "high" | "low"; onDone: () => void }) {
  const ref = useRef<THREE.Group>(null);
  const born = useRef<number | null>(null);
  const done = useRef(false);
  useFrame(({ clock }) => {
    if (born.current === null) born.current = clock.elapsedTime;
    const u = Math.min(1, (clock.elapsedTime - born.current) / 0.26);
    const a = seatAngle(fx.seat, mySeat, n);
    const [dx, dz] = polar(a, R_DECK);
    const [px, pz] = polar(a, R_PILE);
    const g = ref.current;
    if (g) {
      const e = 1 - Math.pow(1 - u, 3);
      g.position.set(dx + (px - dx) * e, from + (to - from) * e + Math.sin(u * Math.PI) * 0.9, dz + (pz - dz) * e);
      // 카드 위쪽(−z)이 화면 안쪽: 앞→뒤로 넘기듯 x축 회전 (π → 0)
      g.rotation.x = Math.PI * (1 - e);
    }
    if (u >= 1 && !done.current) {
      done.current = true;
      onDone();
    }
  });
  return (
    <group ref={ref}>
      <Face card={fx.card} quality={quality} />
      <group rotation={[Math.PI, 0, 0]} position={[0, -0.002, 0]}>
        <Back />
      </group>
    </group>
  );
}

/** 쓸어 가기: 자리마다 펼친 더미가 이긴 사람 엎은 더미로 (0.25초 쉬고 0.65초). */
function Sweep({ fx, mySeat, n, quality }: { fx: SweepFx; mySeat: number; n: number; quality: "high" | "low" }) {
  const refs = useRef<(THREE.Group | null)[]>([]);
  const born = useRef<number | null>(null);
  useFrame(({ clock }) => {
    if (born.current === null) born.current = clock.elapsedTime;
    const t = clock.elapsedTime - born.current;
    const u = Math.max(0, Math.min(1, (t - 0.55) / 0.65));
    const e = u * u * (3 - 2 * u);
    const [wx, wz] = polar(seatAngle(fx.winner, mySeat, n), R_DECK);
    fx.piles.forEach((cnt, seat) => {
      const g = refs.current[seat];
      if (!g || cnt === 0) return;
      const [sx, sz] = polar(seatAngle(seat, mySeat, n), R_PILE);
      g.position.set(sx + (wx - sx) * e, Math.sin(u * Math.PI) * 1.4, sz + (wz - sz) * e);
      g.rotation.y = e * Math.PI * 0.5 * (seat % 2 ? 1 : -1);
      g.visible = u < 1;
    });
  });
  return (
    <>
      {fx.piles.map((cnt, seat) =>
        cnt > 0 ? (
          <group
            key={`${fx.key}-${seat}`}
            ref={(el) => {
              refs.current[seat] = el;
            }}
          >
            <Stack count={cnt} top={fx.tops[seat]} quality={quality} glow={fx.glow.includes(seat) ? "#facc15" : undefined} />
          </group>
        ) : null,
      )}
    </>
  );
}

/* ── 카메라 ── */

function CameraRig() {
  const drag = useRef({ az: 0, el: 0.98, want: 0, active: false, x: 0, y: 0 });
  useFrame((frame, dt) => {
    const cam = frame.camera as THREE.PerspectiveCamera;
    const d = drag.current;
    d.az += (d.want - d.az) * Math.min(1, dt * 6);
    if (!d.active) d.want *= Math.pow(0.15, dt); // 손을 떼면 천천히 정면으로
    const aspect = frame.size.width / Math.max(1, frame.size.height);
    const tanHalf = Math.tan(((cam.fov / 2) * Math.PI) / 180);
    // 카드·이름표가 있는 범위에 맞춘다 (식탁 가장자리는 조금 잘려도 된다)
    const extent = R_DECK + CH * 0.5 + 0.35;
    const byHeight = (extent * (0.62 + 0.38 * Math.sin(d.el))) / tanHalf;
    const byWidth = extent / (tanHalf * aspect);
    const dist = Math.max(byHeight, byWidth) * 1.04;
    cam.position.set(Math.sin(d.az) * Math.cos(d.el) * dist, Math.sin(d.el) * dist, Math.cos(d.az) * Math.cos(d.el) * dist);
    cam.lookAt(0, 0, 0.35);
  });
  return (
    <mesh
      position={[0, -0.5, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
      visible={false}
      onPointerDown={(e) => {
        const d = drag.current;
        d.active = true;
        d.x = e.clientX;
        d.y = e.clientY;
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d.active) return;
        d.want = Math.max(-0.6, Math.min(0.6, d.want - ((e.clientX - d.x) / 300) * 0.6));
        d.el = Math.max(0.7, Math.min(1.35, d.el + ((e.clientY - d.y) / 300) * 0.4));
        d.x = e.clientX;
        d.y = e.clientY;
      }}
      onPointerUp={() => {
        drag.current.active = false;
      }}
      onPointerLeave={() => {
        drag.current.active = false;
      }}
    >
      <planeGeometry args={[60, 60]} />
    </mesh>
  );
}

/* ── 장면 ── */

function Table({ quality }: { quality: "high" | "low" }) {
  const cloth = useMemo(() => clothTexture(), []);
  useEffect(() => () => cloth.dispose(), [cloth]);
  const shadows = quality === "high";
  return (
    <group>
      <mesh position={[0, -0.25, 0]} receiveShadow={shadows} castShadow={shadows}>
        <cylinderGeometry args={[TABLE_R + 0.35, TABLE_R + 0.2, 0.5, 72]} />
        <meshStandardMaterial color="#8b5a2b" roughness={0.55} />
      </mesh>
      <mesh position={[0, 0.001, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[TABLE_R - 0.15, 72]} />
        <meshStandardMaterial map={cloth} roughness={0.92} />
      </mesh>
      <mesh position={[0, -6, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[40, 48]} />
        <meshStandardMaterial color="#5c7a3a" roughness={1} />
      </mesh>
    </group>
  );
}

function Scene(props: FruitBell3DProps & { flipping: string | null; setFlipping: (k: string | null) => void }) {
  const { seats, mySeat, pot, flip, sweep, wrong, bellKey, canFlip, quality, onRing, onFlip, flipping, setFlipping } = props;
  const n = seats.length;
  return (
    <>
      <Table quality={quality} />
      <Bell bellKey={bellKey} onRing={onRing} pot={pot} />
      {seats.map((v, seat) => {
        const a = seatAngle(seat, mySeat, n);
        const [dx, dz] = polar(a, R_DECK);
        const [px, pz] = polar(a, R_PILE);
        const animating = flip && flipping === flip.key && flip.seat === seat;
        const shownTop = animating ? v.under : v.top;
        const shownPile = animating ? v.pile - 1 : v.pile;
        const mine = seat === mySeat;
        return (
          <group key={seat}>
            <group position={[dx, 0, dz]}>
              <Stack
                count={v.deck}
                top="back"
                quality={quality}
                onClick={
                  mine && canFlip
                    ? (e) => {
                        e.stopPropagation();
                        onFlip();
                      }
                    : undefined
                }
                glow={mine && canFlip ? "#38bdf8" : undefined}
              />
            </group>
            <group position={[px, 0, pz]}>
              <Stack count={shownPile} top={shownTop} quality={quality} />
            </group>
            {v.turn && !v.out && <TurnRing angle={a} />}
            <SeatLabel seat={seat} view={v} angle={a} />
          </group>
        );
      })}
      {flip && flipping === flip.key && (
        <FlyingFlip
          key={flip.key}
          fx={flip}
          mySeat={mySeat}
          n={n}
          from={deckTopY(seats[flip.seat].deck + 1)}
          to={deckTopY(seats[flip.seat].pile) + 0.004}
          quality={quality}
          onDone={() => setFlipping(null)}
        />
      )}
      {sweep && <Sweep key={sweep.key} fx={sweep} mySeat={mySeat} n={n} quality={quality} />}
      {wrong && (
        <group key={wrong.key}>
          <WrongFlash fx={wrong} mySeat={mySeat} n={n} />
          <GiftCards fx={wrong} mySeat={mySeat} n={n} />
        </group>
      )}
      <CameraRig />
    </>
  );
}

export default function FruitBell3D(props: FruitBell3DProps) {
  const high = props.quality === "high";
  // 뒤집기 연출 중인 flip key — 새 flip이 오면 그 key로 시작, 끝나면 null.
  const flipState = useFlipState(props.flip?.key ?? null);
  return (
    <Canvas
      onCreated={fastShaders}
      shadows={high ? "soft" : false}
      dpr={high ? [1, 2] : [1, 1.5]}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance", toneMappingExposure: 1.05 }}
      camera={{ fov: 40, position: [0, 14, 9], near: 0.1, far: 200 }}
      style={{ touchAction: "none", background: "radial-gradient(ellipse at 50% 35%, #9fd48a 0%, #4f7f37 60%, #2c4a1f 100%)" }}
    >
      <hemisphereLight args={["#fff8e7", "#3f5a2a", 0.85]} />
      <directionalLight
        position={[4, 12, 6]}
        intensity={1.5}
        color="#fff1d6"
        castShadow={high}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-8}
        shadow-camera-right={8}
        shadow-camera-top={8}
        shadow-camera-bottom={-8}
        shadow-camera-near={1}
        shadow-camera-far={40}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      <directionalLight position={[-6, 5, -4]} intensity={0.35} color="#cfe3ff" />
      <Scene {...props} flipping={flipState.value} setFlipping={flipState.set} />
    </Canvas>
  );
}

/** 새 key가 들어오면 그 key를 연출 중으로, `set(null)`로 끝낸다 (렌더 중 비교-후-setState 패턴). */
function useFlipState(key: string | null): { value: string | null; set: (k: string | null) => void } {
  const [state, setState] = useState<{ seen: string | null; value: string | null }>({ seen: key, value: null });
  let cur = state;
  if (key !== state.seen) {
    cur = { seen: key, value: key };
    setState(cur);
  }
  return { value: cur.value, set: (k) => setState((s) => ({ ...s, value: k })) };
}

