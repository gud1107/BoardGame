"use client";

import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { resolveLook } from "@/games/shared/three/SeatedPerson";
import { roomCharacterOf, useRoomCharacters } from "@/lib/character/roomCharacters";
import { AdaptiveResolution } from "@/games/shared/three/sceneFx";
import { fastShaders } from "@/games/shared/three/glSetup";
import { applyCameraKick } from "@/games/shared/impact";
import { COOKER_INFO, DISH_INFO, ING_INFO, SEAT_COLORS, ingEmoji, type CookerKind, type IngKind } from "../data";
import type { Layout, Slot } from "../arena";
import type { SnapBuffer } from "../net";
import { cookerView, interactTarget, itemOf, layoutOf, type Item, type ItemKind, type MatchState, type PlayerState } from "../sim";
import { FxLayer, type FxItem } from "./Fx";
import Cook, { type CookFrame, type CookMode } from "./Cook";

/**
 * 포장마차 대소동 3D 가게 (룰북 §11): 주황 천막 차양 + 전구 줄, 타일 주방 바닥 / 아스팔트 거리, 스테인리스 조리대,
 * 재료 상자(이모지 라벨), 조리 기구 5종(솥·철판·팬·그릴·냄비 — 김·숯불·불꽃·연기), 진행 고리, 도마·개수대·접시 선반·
 * 아이스박스·소화기 걸이·쓰레기통, 빨간 플라스틱 의자 테이블 + 저폴리 손님(주문 말풍선), 길고양이, 소나기,
 * 내가 집을 칸 하얀 테두리, VRM 알바(머리띠·앞치마), 연출, 따라가는 카메라.
 * 이름표는 DOM(보드)이 그리고 여기서는 매 프레임 화면 좌표만 옮긴다.
 */

export interface SceneShared {
  buf: SnapBuffer;
  mySeat: number;
  shake: number;
  labels: (HTMLDivElement | null)[];
}

export interface PochaSceneProps {
  shared: MutableRefObject<SceneShared>;
  names: Record<number, string>;
  seatCount: number;
  quality: "high" | "low";
  fx: FxItem[];
  onFps?: (fps: number) => void;
}

const TOP_Y = 0.9;

/* ── 텍스처 ───────────────────────────────────────────────────────── */

function tileTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) {
      g.fillStyle = (x + y) % 2 ? "#cfd6dc" : "#e6ebef";
      g.fillRect(x * 64, y * 64, 64, 64);
    }
  g.strokeStyle = "rgba(90,100,110,0.45)";
  g.lineWidth = 3;
  for (let k = 0; k <= 256; k += 64) {
    g.beginPath();
    g.moveTo(k, 0);
    g.lineTo(k, 256);
    g.moveTo(0, k);
    g.lineTo(256, k);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function asphaltTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#2b2d33";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 420; i++) {
    g.fillStyle = i % 3 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.18)";
    g.fillRect((i * 53) % 256, (i * 151) % 256, 2 + (i % 3), 2 + (i % 2));
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function tarpTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 64;
  const g = c.getContext("2d")!;
  for (let k = 0; k < 8; k++) {
    g.fillStyle = k % 2 ? "#f97316" : "#ea580c";
    g.fillRect(k * 16, 0, 16, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const texCache = new Map<string, THREE.Texture>();
/** 이모지·글자 텍스처 (배경 동그라미/둥근 사각 선택) */
function textTexture(text: string, bg: string | null, w = 128, h = 128, font = 84, fg = "#ffffff"): THREE.Texture {
  const key = `${text}|${bg}|${w}|${h}|${font}|${fg}`;
  const hit = texCache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  if (bg) {
    g.fillStyle = bg;
    g.beginPath();
    g.roundRect(4, 4, w - 8, h - 8, Math.min(w, h) * 0.3);
    g.fill();
    g.strokeStyle = "rgba(255,255,255,0.9)";
    g.lineWidth = 5;
    g.stroke();
  }
  g.fillStyle = fg;
  g.font = `900 ${font}px 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, w / 2, h / 2 + font * 0.06);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (texCache.size > 400) texCache.clear();
  texCache.set(key, t);
  return t;
}

/** 진행 고리 텍스처 (12칸으로 끊어 캐시) */
function ringTexture(frac: number, color: string, center: string): THREE.Texture {
  const q = Math.round(Math.max(0, Math.min(1, frac)) * 12);
  const key = `ring|${q}|${color}|${center}`;
  const hit = texCache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgba(15,23,42,0.82)";
  g.beginPath();
  g.arc(64, 64, 58, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = "rgba(255,255,255,0.25)";
  g.lineWidth = 12;
  g.beginPath();
  g.arc(64, 64, 46, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = color;
  g.lineCap = "round";
  g.beginPath();
  g.arc(64, 64, 46, -Math.PI / 2, -Math.PI / 2 + (q / 12) * Math.PI * 2);
  g.stroke();
  g.fillStyle = "#fff";
  g.font = "900 54px 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(center, 64, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(key, t);
  return t;
}

/* ── 가게 ───────────────────────────────────────────────────────────── */

const STEEL = "#aeb7c2";
const STEEL_DARK = "#7b8591";

function Shop({ L, high }: { L: Layout; high: boolean }) {
  const { W, H, passZ1 } = L;
  const tile = useMemo(() => {
    const t = tileTexture();
    t.repeat.set(W / 2, (H / 2 + passZ1) / 2);
    return t;
  }, [W, H, passZ1]);
  const asphalt = useMemo(() => {
    const t = asphaltTexture();
    t.repeat.set(W / 3, (H / 2 - passZ1) / 3);
    return t;
  }, [W, H, passZ1]);
  const tarp = useMemo(() => {
    const t = tarpTexture();
    t.repeat.set(W / 2, 1);
    return t;
  }, [W]);
  useEffect(
    () => () => {
      tile.dispose();
      asphalt.dispose();
      tarp.dispose();
    },
    [tile, asphalt, tarp],
  );
  const kitchenD = H / 2 + passZ1;
  const streetD = H / 2 - passZ1;
  const sign = useMemo(() => textTexture("🏮 포장마차 🏮", "#b91c1c", 512, 128, 64, "#fef3c7"), []);
  // 전구 줄: 배식대 위 늘어진 줄
  const bulbs = useMemo(() => {
    const n = Math.round(W / 1.1);
    return Array.from({ length: n }, (_, i) => {
      const u = i / (n - 1);
      const seg = (u * 3) % 1;
      return { x: -W / 2 + u * W, y: 2.55 - Math.sin(seg * Math.PI) * 0.28, c: ["#fde68a", "#fca5a5", "#fdba74", "#a7f3d0"][i % 4] };
    });
  }, [W]);
  return (
    <group>
      {/* 주방 바닥 (타일) */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, -H / 2 + kitchenD / 2]} receiveShadow>
        <planeGeometry args={[W, kitchenD]} />
        <meshStandardMaterial map={tile} roughness={0.55} />
      </mesh>
      {/* 거리 (아스팔트) */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, passZ1 + streetD / 2]} receiveShadow>
        <planeGeometry args={[W, streetD]} />
        <meshStandardMaterial map={asphalt} roughness={0.95} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.03}>
        <planeGeometry args={[W + 40, H + 40]} />
        <meshStandardMaterial color="#14161c" roughness={1} />
      </mesh>
      {/* 거리 끝 연석 */}
      <mesh position={[0, 0.08, H / 2 + 0.12]}>
        <boxGeometry args={[W + 0.4, 0.16, 0.24]} />
        <meshStandardMaterial color="#9ca3af" roughness={0.9} />
      </mesh>
      {/* 뒷벽 (천막 천) + 간판 */}
      <mesh position={[0, 1.6, -H / 2 - 0.08]}>
        <boxGeometry args={[W + 0.4, 3.2, 0.16]} />
        <meshStandardMaterial color="#3b2a22" roughness={0.95} />
      </mesh>
      <mesh position={[0, 2.55, -H / 2 + 0.01]}>
        <planeGeometry args={[Math.min(6, W * 0.35), 1.1]} />
        <meshBasicMaterial map={sign} transparent toneMapped={false} />
      </mesh>
      {/* 옆벽: 낮은 천막 (카메라가 안을 보게) */}
      {[-1, 1].map((sx) => (
        <mesh key={sx} position={[sx * (W / 2 + 0.08), 0.6, -H / 2 + kitchenD / 2]}>
          <boxGeometry args={[0.16, 1.2, kitchenD]} />
          <meshStandardMaterial color="#c2410c" roughness={0.9} />
        </mesh>
      ))}
      {/* 차양 (윗벽 위로 기울어진 주황 줄무늬 천) */}
      <mesh position={[0, 2.75, -H / 2 + 0.55]} rotation-x={-0.55}>
        <planeGeometry args={[W + 0.4, 1.4]} />
        <meshStandardMaterial map={tarp} roughness={0.85} side={THREE.DoubleSide} />
      </mesh>
      {/* 기둥 4개 */}
      {[
        [-W / 2, -H / 2],
        [W / 2, -H / 2],
        [-W / 2, passZ1],
        [W / 2, passZ1],
      ].map(([x, z], i) => (
        <mesh key={i} position={[x, 1.35, z]} castShadow={high}>
          <cylinderGeometry args={[0.06, 0.06, 2.7, 8]} />
          <meshStandardMaterial color="#64748b" metalness={0.6} roughness={0.4} />
        </mesh>
      ))}
      {/* 전구 줄 */}
      <mesh position={[0, 2.6, passZ1]} rotation-z={Math.PI / 2}>
        <cylinderGeometry args={[0.012, 0.012, W, 4]} />
        <meshBasicMaterial color="#1f2937" />
      </mesh>
      {bulbs.map((b, i) => (
        <mesh key={i} position={[b.x, b.y, passZ1]}>
          <sphereGeometry args={[0.08, 8, 6]} />
          <meshBasicMaterial color={b.c} toneMapped={false} />
        </mesh>
      ))}
      {/* 조리대 판 */}
      {L.strips.map((s, i) => {
        const w = s.r.x1 - s.r.x0;
        const d = s.r.z1 - s.r.z0;
        const pass = s.kind === "pass";
        return (
          <group key={i} position={[(s.r.x0 + s.r.x1) / 2, 0, (s.r.z0 + s.r.z1) / 2]}>
            <mesh position-y={TOP_Y / 2 - 0.03} castShadow={high} receiveShadow>
              <boxGeometry args={[w, TOP_Y - 0.06, d]} />
              <meshStandardMaterial color={pass ? "#7c4a24" : STEEL_DARK} roughness={pass ? 0.8 : 0.45} metalness={pass ? 0 : 0.35} />
            </mesh>
            <mesh position-y={TOP_Y - 0.03}>
              <boxGeometry args={[w + 0.04, 0.06, d + 0.04]} />
              <meshStandardMaterial color={pass ? "#a16207" : STEEL} roughness={pass ? 0.6 : 0.25} metalness={pass ? 0 : 0.6} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/* ── 칸 (기구·상자·도마 등) ──────────────────────────────────────── */

const potGeo = new THREE.CylinderGeometry(0.3, 0.27, 0.32, 18);
const brothGeo = new THREE.CircleGeometry(0.27, 18);
const noodleGeo = new THREE.CylinderGeometry(0.27, 0.25, 0.26, 18);
const panGeo = new THREE.CylinderGeometry(0.3, 0.26, 0.06, 20);
const handleGeo = new THREE.BoxGeometry(0.34, 0.03, 0.05);
const burnerGeo = new THREE.TorusGeometry(0.2, 0.025, 6, 20);
const flameGeo = new THREE.ConeGeometry(0.06, 0.16, 6);
const fireGeo = new THREE.ConeGeometry(0.2, 0.7, 7);
const steamGeo = new THREE.SphereGeometry(0.09, 7, 5);
const plateGeo = new THREE.CylinderGeometry(0.22, 0.16, 0.05, 18);

function CookerBody({ kind }: { kind: CookerKind }) {
  switch (kind) {
    case "pot":
      return (
        <group position-y={0.16}>
          <mesh geometry={potGeo} castShadow>
            <meshStandardMaterial color="#cbd5e1" metalness={0.7} roughness={0.25} />
          </mesh>
          <mesh geometry={brothGeo} rotation-x={-Math.PI / 2} position-y={0.14}>
            <meshStandardMaterial color="#b45309" roughness={0.3} />
          </mesh>
        </group>
      );
    case "noodlePot":
      return (
        <group position-y={0.14}>
          <mesh geometry={noodleGeo} castShadow>
            <meshStandardMaterial color="#d6a73a" metalness={0.6} roughness={0.3} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} geometry={handleGeo} position={[s * 0.32, 0.08, 0]} scale={[0.4, 1, 1]}>
              <meshStandardMaterial color="#a16207" metalness={0.5} roughness={0.4} />
            </mesh>
          ))}
          <mesh geometry={brothGeo} rotation-x={-Math.PI / 2} position-y={0.11} scale={0.95}>
            <meshStandardMaterial color="#ea580c" roughness={0.3} />
          </mesh>
        </group>
      );
    case "pan":
      return (
        <group position-y={0.05}>
          <mesh geometry={panGeo} castShadow>
            <meshStandardMaterial color="#1f2937" metalness={0.5} roughness={0.4} />
          </mesh>
          <mesh geometry={handleGeo} position={[0.42, 0.02, 0]}>
            <meshStandardMaterial color="#111827" roughness={0.6} />
          </mesh>
        </group>
      );
    case "grill":
      return (
        <group>
          <mesh position-y={0.07} castShadow>
            <boxGeometry args={[0.8, 0.14, 0.6]} />
            <meshStandardMaterial color="#1f2937" roughness={0.7} />
          </mesh>
          {[-0.24, -0.12, 0, 0.12, 0.24].map((x) => (
            <mesh key={x} position={[x, 0.15, 0]}>
              <boxGeometry args={[0.02, 0.02, 0.56]} />
              <meshStandardMaterial color="#9ca3af" metalness={0.7} roughness={0.3} />
            </mesh>
          ))}
        </group>
      );
    case "plate":
    default:
      return (
        <group>
          <mesh position-y={0.04} castShadow>
            <boxGeometry args={[0.92, 0.06, 0.66]} />
            <meshStandardMaterial color="#27272a" metalness={0.5} roughness={0.35} />
          </mesh>
        </group>
      );
  }
}

const CS_COLOR = { idle: "#94a3b8", cooking: "#fbbf24", done: "#34d399", burnt: "#ef4444", fire: "#f97316" } as const;

function SlotView({ slot, shared, high }: { slot: Slot; shared: MutableRefObject<SceneShared>; high: boolean }) {
  const ring = useRef<THREE.SpriteMaterial>(null);
  const ringSp = useRef<THREE.Sprite>(null);
  const tag = useRef<THREE.SpriteMaterial>(null);
  const tagSp = useRef<THREE.Sprite>(null);
  const fire = useRef<THREE.Group>(null);
  const steam = useRef<THREE.Group>(null);
  const flames = useRef<THREE.Group>(null);
  const glow = useRef<THREE.MeshBasicMaterial>(null);
  const stack = useRef<THREE.Group>(null);
  const cache = useRef({ ring: "", tag: "" });

  useFrame(({ clock, camera, size }) => {
    const snap = shared.current.buf.latest();
    if (!snap) return;
    const st = snap.slots[slot.id];
    // 고리·내용물 표시는 화면에서 최소 크기(고리 ≈ 38px, 글자 띠 ≈ 22px)를 지킨다 — 멀리서 보는 휴대폰에서도 '곧 탐' 깜빡임이 보이게
    if (ringSp.current?.visible || tagSp.current?.visible) {
      const fov = ((camera as THREE.PerspectiveCamera).fov ?? 42) * (Math.PI / 180);
      const dist = Math.max(1, Math.hypot(camera.position.x - slot.x, camera.position.y - TOP_Y - 1, camera.position.z - slot.z));
      const pxPerUnit = size.height / (2 * Math.tan(fov / 2) * dist);
      const rs = Math.max(0.55, 38 / pxPerUnit);
      if (ringSp.current) {
        ringSp.current.scale.set(rs, rs, 1);
        ringSp.current.position.y = 0.75 + rs * 0.5;
      }
      const ty = Math.max(0.28, 22 / pxPerUnit);
      if (tagSp.current) tagSp.current.scale.set(ty * 2.7, ty, 1);
    }
    if (!st) return;
    const time = clock.elapsedTime;
    const gasLow = !!snap.incident && snap.incident.k === "gas" && snap.t < snap.incident.until;
    let ringKey = "";
    let tagKey = "";
    if (slot.kind === "cooker" && slot.cooker) {
      const v = cookerView(snap, slot.id);
      const info = COOKER_INFO[slot.cooker];
      if (v.cs !== "idle") ringKey = `${v.cs}|${Math.round(v.frac * 12)}|${v.cs === "done" && v.frac > 0.6 ? Math.floor(time * 4) % 2 : 0}`;
      if (v.contents.length && (v.cs === "idle" || v.cs === "cooking")) {
        const need = DISH_INFO[info.dish].needs.length;
        tagKey = v.cs === "idle" ? `${v.contents.map((c) => ingEmoji(c.ing, c.cut)).join("")}${"·".repeat(Math.max(0, need - v.contents.length))}` : "";
      }
      if (ring.current && ringSp.current) {
        ringSp.current.visible = ringKey !== "";
        if (ringKey !== cache.current.ring && ringKey) {
          const blink = ringKey.endsWith("|1");
          const center = v.cs === "cooking" ? DISH_INFO[info.dish].emoji : v.cs === "done" ? "✓" : v.cs === "burnt" ? (info.fire ? "⚠️" : "💦") : "🔥";
          ring.current.map = ringTexture(v.cs === "done" ? 1 - v.frac : v.frac, blink ? "#ef4444" : CS_COLOR[v.cs], center);
          ring.current.needsUpdate = true;
        }
        cache.current.ring = ringKey;
      }
      // 불 · 김 · 숯불 · 가스 불꽃
      if (fire.current) {
        fire.current.visible = v.cs === "fire";
        if (v.cs === "fire")
          fire.current.children.forEach((c, i) => {
            const s = 0.8 + Math.abs(Math.sin(time * (9 + i * 2.3) + i)) * 0.6;
            c.scale.set(1, s, 1);
            c.rotation.y = time * (2 + i);
          });
      }
      if (steam.current) {
        const on = v.cs === "cooking" || v.cs === "done" || v.cs === "burnt";
        steam.current.visible = on;
        if (on)
          steam.current.children.forEach((c, i) => {
            const u = (time * 0.6 + i / 3) % 1;
            c.position.set(Math.sin(i * 2.1 + time) * 0.08, 0.35 + u * 0.7, Math.cos(i * 1.7) * 0.06);
            c.scale.setScalar(0.6 + u * 1.2);
            const m = (c as THREE.Mesh).material as THREE.MeshBasicMaterial;
            m.opacity = (1 - u) * (v.cs === "burnt" ? 0.75 : 0.45);
            m.color.set(v.cs === "burnt" ? "#334155" : "#f1f5f9");
          });
      }
      if (flames.current) {
        const on = info.fire && (v.cs === "cooking" || v.cs === "done");
        flames.current.visible = on;
        if (on) flames.current.scale.setScalar((gasLow ? 0.5 : 1) * (0.9 + Math.sin(time * 18) * 0.1));
      }
      if (glow.current) glow.current.color.set(v.cs === "cooking" || v.cs === "done" ? (Math.sin(time * 6) > 0 ? "#f97316" : "#ea580c") : "#3f3f46");
    } else if (slot.kind === "board" || slot.kind === "sink") {
      // 손질·설거지 진행
      const frac = slot.kind === "board" ? st.prog / 1600 : st.prog / 1800;
      if (st.prog > 0) ringKey = `p|${Math.round(frac * 12)}`;
      if (slot.kind === "sink" && st.dirty > 0) tagKey = `🍽️×${st.dirty}`;
      if (ring.current && ringSp.current) {
        ringSp.current.visible = ringKey !== "";
        if (ringKey !== cache.current.ring && ringKey) {
          ring.current.map = ringTexture(frac, slot.kind === "board" ? "#fbbf24" : "#38bdf8", slot.kind === "board" ? "🔪" : "🧽");
          ring.current.needsUpdate = true;
        }
        cache.current.ring = ringKey;
      }
    } else if (slot.kind === "crate" || slot.kind === "ice") {
      tagKey = st.soldOut ? "❌" : "";
    }
    if (stack.current) {
      const n = slot.kind === "rack" ? st.clean : slot.kind === "sink" ? st.dirty : 0;
      stack.current.children.forEach((c, i) => {
        c.visible = i < n;
      });
    }
    if (tag.current && tagSp.current) {
      tagSp.current.visible = tagKey !== "";
      if (tagKey !== cache.current.tag && tagKey) {
        tag.current.map = textTexture(tagKey, tagKey === "❌" ? "#b91c1c" : "rgba(15,23,42,0.8)", 256, 96, 56);
        tag.current.needsUpdate = true;
      }
      cache.current.tag = tagKey;
    }
  });

  const crateLabel = useMemo(() => (slot.ing ? textTexture(ING_INFO[slot.ing].emoji, null, 128, 128, 96) : null), [slot.ing]);
  const cookerLabel = useMemo(() => (slot.cooker ? textTexture(COOKER_INFO[slot.cooker].emoji, "rgba(15,23,42,0.75)", 128, 128, 80) : null), [slot.cooker]);

  return (
    <group position={[slot.x, TOP_Y, slot.z]}>
      {slot.kind === "crate" && (
        <>
          <mesh position-y={0.14} castShadow={high}>
            <boxGeometry args={[0.8, 0.28, 0.62]} />
            <meshStandardMaterial color="#b7793f" roughness={0.85} />
          </mesh>
          <mesh position-y={0.29} rotation-x={-Math.PI / 2}>
            <planeGeometry args={[0.5, 0.5]} />
            <meshBasicMaterial map={crateLabel} transparent depthWrite={false} toneMapped={false} />
          </mesh>
        </>
      )}
      {slot.kind === "ice" && (
        <>
          <mesh position-y={0.2} castShadow={high}>
            <boxGeometry args={[0.66, 0.4, 0.62]} />
            <meshStandardMaterial color="#38bdf8" roughness={0.5} />
          </mesh>
          <mesh position-y={0.41}>
            <boxGeometry args={[0.7, 0.04, 0.66]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.4} />
          </mesh>
          <mesh position-y={0.44} rotation-x={-Math.PI / 2}>
            <planeGeometry args={[0.45, 0.45]} />
            <meshBasicMaterial map={crateLabel} transparent depthWrite={false} toneMapped={false} />
          </mesh>
        </>
      )}
      {slot.kind === "board" && (
        <mesh position-y={0.03} castShadow={high}>
          <boxGeometry args={[0.8, 0.06, 0.55]} />
          <meshStandardMaterial color="#d8b07a" roughness={0.8} />
        </mesh>
      )}
      {slot.kind === "cooker" && slot.cooker && (
        <>
          {COOKER_INFO[slot.cooker].fire && (
            <>
              <mesh geometry={burnerGeo} rotation-x={-Math.PI / 2} position-y={0.01}>
                <meshBasicMaterial ref={glow} color="#3f3f46" toneMapped={false} />
              </mesh>
              <group ref={flames} position-y={0.02} visible={false}>
                {Array.from({ length: 8 }, (_, i) => (
                  <mesh key={i} geometry={flameGeo} position={[Math.cos((i / 8) * Math.PI * 2) * 0.2, 0.05, Math.sin((i / 8) * Math.PI * 2) * 0.2]}>
                    <meshBasicMaterial color="#60a5fa" transparent opacity={0.85} toneMapped={false} />
                  </mesh>
                ))}
              </group>
            </>
          )}
          <CookerBody kind={slot.cooker} />
          <group ref={steam} visible={false}>
            {[0, 1, 2].map((i) => (
              <mesh key={i} geometry={steamGeo}>
                <meshBasicMaterial color="#f1f5f9" transparent opacity={0.4} depthWrite={false} />
              </mesh>
            ))}
          </group>
          <group ref={fire} visible={false}>
            {[0, 1, 2, 3].map((i) => (
              <mesh key={i} geometry={fireGeo} position={[Math.cos(i * 1.7) * 0.15, 0.4, Math.sin(i * 1.7) * 0.12]} scale={[1 - i * 0.12, 1, 1 - i * 0.12]}>
                <meshBasicMaterial color={i % 2 ? "#facc15" : "#f97316"} transparent opacity={0.85} toneMapped={false} />
              </mesh>
            ))}
          </group>
          <sprite position={[0, -0.3, 0.48]} scale={[0.3, 0.3, 1]}>
            <spriteMaterial map={cookerLabel} transparent depthWrite={false} />
          </sprite>
        </>
      )}
      {slot.kind === "sink" && (
        <>
          <mesh position-y={0.02}>
            <boxGeometry args={[0.7, 0.04, 0.8]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.7} roughness={0.2} />
          </mesh>
          <mesh position-y={0.025} rotation-x={-Math.PI / 2}>
            <planeGeometry args={[0.6, 0.7]} />
            <meshStandardMaterial color="#7dd3fc" roughness={0.1} transparent opacity={0.8} />
          </mesh>
          <mesh position={[-0.33, 0.25, 0]}>
            <cylinderGeometry args={[0.025, 0.025, 0.5, 6]} />
            <meshStandardMaterial color={STEEL} metalness={0.8} roughness={0.2} />
          </mesh>
        </>
      )}
      {(slot.kind === "rack" || slot.kind === "sink") && (
        <group ref={stack} position={[0.05, 0.05, 0]}>
          {Array.from({ length: 8 }, (_, i) => (
            <mesh key={i} geometry={plateGeo} position-y={i * 0.05} visible={false}>
              <meshStandardMaterial color={slot.kind === "rack" ? "#f8fafc" : "#a8a29e"} roughness={0.35} />
            </mesh>
          ))}
        </group>
      )}
      {slot.kind === "trash" && (
        <mesh position-y={0.25} castShadow={high}>
          <cylinderGeometry args={[0.28, 0.24, 0.5, 14]} />
          <meshStandardMaterial color="#166534" roughness={0.7} />
        </mesh>
      )}
      {slot.kind === "hook" && (
        <mesh position-y={0.01} rotation-x={-Math.PI / 2}>
          <ringGeometry args={[0.22, 0.28, 24]} />
          <meshBasicMaterial color="#ef4444" toneMapped={false} />
        </mesh>
      )}
      {slot.pass && (
        <mesh position-y={0.005} rotation-x={-Math.PI / 2}>
          <ringGeometry args={[0.26, 0.3, 4, 1, Math.PI / 4]} />
          <meshBasicMaterial color="#fde68a" transparent opacity={0.6} toneMapped={false} />
        </mesh>
      )}
      <sprite ref={ringSp} position-y={1.0} scale={[0.55, 0.55, 1]} visible={false} renderOrder={5}>
        <spriteMaterial ref={ring} transparent depthTest={false} depthWrite={false} />
      </sprite>
      <sprite ref={tagSp} position-y={0.62} scale={[0.75, 0.28, 1]} visible={false} renderOrder={5}>
        <spriteMaterial ref={tag} transparent depthTest={false} depthWrite={false} />
      </sprite>
    </group>
  );
}

/* ── 물건 ───────────────────────────────────────────────────────────── */

const shadowGeo = new THREE.CircleGeometry(0.22, 16);
const ingGeo: Record<IngKind, THREE.BufferGeometry> = {
  tteok: new THREE.CylinderGeometry(0.06, 0.06, 0.32, 8),
  eomuk: new THREE.BoxGeometry(0.3, 0.05, 0.18),
  pa: new THREE.CylinderGeometry(0.035, 0.035, 0.4, 6),
  egg: new THREE.SphereGeometry(0.1, 12, 8),
  chicken: new THREE.CylinderGeometry(0.06, 0.06, 0.34, 8),
  noodle: new THREE.BoxGeometry(0.24, 0.08, 0.24),
  cider: new THREE.CylinderGeometry(0.06, 0.06, 0.26, 10),
};
const cutGeo = new THREE.BoxGeometry(0.06, 0.04, 0.06);
const foodGeo = new THREE.SphereGeometry(0.15, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
const extGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.42, 12);
const lumpGeo = new THREE.DodecahedronGeometry(0.12, 0);

function ItemMesh({ id, kind, shared }: { id: number; kind: ItemKind; shared: MutableRefObject<SceneShared> }) {
  const g = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const shadow = useRef<THREE.Mesh>(null);
  const whole = useRef<THREE.Mesh>(null);
  const cut = useRef<THREE.Group>(null);
  const food = useRef<THREE.Mesh>(null);
  const foodMat = useRef<THREE.MeshStandardMaterial>(null);
  const label = useRef<THREE.SpriteMaterial>(null);
  const labelSp = useRef<THREE.Sprite>(null);
  const cache = useRef("");
  useFrame(({ clock }) => {
    const sh = shared.current;
    const snap = sh.buf.latest();
    const grp = g.current;
    if (!snap || !grp || !body.current) return;
    const b = itemOf(snap, id);
    if (!b || b.where === "gone") {
      grp.visible = false;
      return;
    }
    // 고양이가 문 건 고양이 입에
    let q = sh.buf.item(b, performance.now(), sh.mySeat);
    if (b.where === "cat") {
      const c = sh.buf.cat(performance.now());
      if (c) q = { x: c.x + Math.cos(c.face) * 0.35, z: c.z + Math.sin(c.face) * 0.35, y: 0.32 };
    }
    // 칸 위 접시는 기구 위로 살짝
    grp.visible = true;
    grp.position.set(q.x, 0, q.z);
    const time = clock.elapsedTime;
    body.current.position.y = q.y + 0.04;
    if (b.where === "air") body.current.rotation.set(time * 8, time * 5, 0);
    else if (b.where === "held") {
      const p = snap.players[b.holder];
      body.current.rotation.set(0, Math.PI / 2 - (p?.face ?? 0), 0);
    } else body.current.rotation.set(0, (id * 0.7) % 1.2, 0);
    if (shadow.current) {
      shadow.current.visible = b.where === "air" || b.where === "floor";
      shadow.current.scale.setScalar(b.where === "air" ? 0.6 + 0.4 * (1 - Math.min(1, q.y / 3)) : 1);
    }
    if (whole.current) whole.current.visible = !b.cut;
    if (cut.current) cut.current.visible = b.cut;
    const key = b.kind === "plate" ? `p|${b.food ?? ""}` : `${b.kind}|${b.cut ? 1 : 0}`;
    if (key !== cache.current) {
      cache.current = key;
      if (food.current && foodMat.current) {
        food.current.visible = b.kind === "plate" && b.food !== null;
        if (b.food) foodMat.current.color.set(b.food === "burnt" ? "#111827" : DISH_INFO[b.food].color);
      }
      const em = b.kind === "plate" ? (b.food === null ? "" : b.food === "burnt" ? "⬛" : DISH_INFO[b.food].emoji) : b.kind === "ext" ? "" : b.kind === "trash" ? "" : ingEmoji(b.kind, b.cut).replace("🔪", "");
      if (label.current && labelSp.current) {
        labelSp.current.visible = em !== "";
        if (em) {
          label.current.map = textTexture(b.kind !== "plate" && b.cut ? `✂${em}` : em, null, 128, 128, 88);
          label.current.needsUpdate = true;
        }
      }
    }
  });
  const isIng = kind !== "plate" && kind !== "ext" && kind !== "trash";
  return (
    <group ref={g} visible={false}>
      <mesh ref={shadow} geometry={shadowGeo} rotation-x={-Math.PI / 2} position-y={0.01}>
        <meshBasicMaterial color="#05070c" transparent opacity={0.32} depthWrite={false} />
      </mesh>
      <group ref={body}>
        {kind === "plate" && (
          <>
            <mesh geometry={plateGeo} castShadow>
              <meshStandardMaterial color="#f8fafc" roughness={0.3} />
            </mesh>
            <mesh ref={food} geometry={foodGeo} position-y={0.02} visible={false}>
              <meshStandardMaterial ref={foodMat} color="#dc2626" roughness={0.45} />
            </mesh>
          </>
        )}
        {kind === "ext" && (
          <>
            <mesh geometry={extGeo} position-y={0.18} castShadow>
              <meshStandardMaterial color="#dc2626" roughness={0.4} />
            </mesh>
            <mesh position={[0, 0.42, 0.04]}>
              <boxGeometry args={[0.05, 0.06, 0.14]} />
              <meshStandardMaterial color="#111827" />
            </mesh>
          </>
        )}
        {kind === "trash" && (
          <mesh geometry={lumpGeo} position-y={0.08}>
            <meshStandardMaterial color="#111827" roughness={0.9} />
          </mesh>
        )}
        {isIng && (
          <>
            <mesh ref={whole} geometry={ingGeo[kind as IngKind]} position-y={0.08} rotation-z={kind === "tteok" || kind === "chicken" || kind === "pa" ? Math.PI / 2 : 0} castShadow>
              <meshStandardMaterial color={ING_INFO[kind as IngKind].color} roughness={0.55} />
            </mesh>
            <group ref={cut} visible={false}>
              {[0, 1, 2, 3, 4].map((i) => (
                <mesh key={i} geometry={cutGeo} position={[Math.cos(i * 1.3) * 0.1, 0.04, Math.sin(i * 1.3) * 0.08]}>
                  <meshStandardMaterial color={ING_INFO[kind as IngKind].color} roughness={0.6} />
                </mesh>
              ))}
            </group>
          </>
        )}
        <sprite ref={labelSp} position-y={0.42} scale={[0.36, 0.36, 1]} visible={false} renderOrder={4}>
          <spriteMaterial ref={label} transparent depthWrite={false} />
        </sprite>
      </group>
    </group>
  );
}

function Items({ shared }: { shared: MutableRefObject<SceneShared> }) {
  const [list, setList] = useState<{ id: number; kind: ItemKind }[]>([]);
  const sigRef = useRef("");
  useFrame(() => {
    const snap = shared.current.buf.latest();
    if (!snap) return;
    const live = snap.items.filter((b) => b.where !== "gone");
    const sig = live.map((b) => b.id).join(",");
    if (sig !== sigRef.current) {
      sigRef.current = sig;
      setList(live.map((b) => ({ id: b.id, kind: b.kind })));
    }
  });
  return (
    <group>
      {list.map((b) => (
        <ItemMesh key={b.id} id={b.id} kind={b.kind} shared={shared} />
      ))}
    </group>
  );
}

/* ── 테이블 · 손님 ─────────────────────────────────────────────────── */

const SHIRTS = ["#2563eb", "#16a34a", "#9333ea", "#0891b2", "#be123c", "#ca8a04", "#4b5563", "#c2410c"];
const SKINS = ["#f5d0b0", "#e8b98f", "#c68b5e", "#f1c9a5"];
const HAIRS = ["#1f2937", "#3f2a1e", "#78350f", "#111827", "#6b7280"];
const stoolGeo = new THREE.CylinderGeometry(0.17, 0.2, 0.42, 10);
const torsoGeo = new THREE.CylinderGeometry(0.16, 0.2, 0.5, 10);
const headGeo = new THREE.SphereGeometry(0.15, 14, 10);
const hairGeo = new THREE.SphereGeometry(0.155, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
const armGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.38, 6);

function Guest({ x, z, face, seed, idx, shared, table }: { x: number; z: number; face: number; seed: number; idx: number; shared: MutableRefObject<SceneShared>; table: number }) {
  const g = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Mesh>(null);
  const armR = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const snap = shared.current.buf.latest();
    const grp = g.current;
    if (!snap || !grp) return;
    const t = snap.tables[table];
    const need = t && (t.state === "wait" || t.state === "eat") ? (t.group ? Math.min(3, t.dishes.length + 1) : 1) : 0;
    const show = idx < need;
    grp.visible = show;
    if (!show) return;
    const time = clock.elapsedTime + seed;
    const frac = t.state === "wait" ? Math.max(0, (t.deadline - snap.t) / t.patienceMs) : 1;
    if (head.current) {
      if (t.state === "eat") head.current.rotation.set(0.25 + Math.sin(time * 8) * 0.12, 0, 0);
      else if (frac < 0.25) head.current.rotation.set(0, Math.sin(time * 10) * 0.35, 0);
      else head.current.rotation.set(Math.sin(time * 1.5) * 0.05, Math.sin(time * 0.7) * 0.2, 0);
    }
    if (armL.current && armR.current) {
      if (t.state === "eat") {
        armR.current.rotation.x = -1.2 + Math.sin(time * 8) * 0.4;
        armL.current.rotation.x = -0.9;
      } else if (frac < 0.25) {
        armR.current.rotation.x = -2.6 + Math.sin(time * 12) * 0.3;
        armL.current.rotation.x = -0.4;
      } else {
        armR.current.rotation.x = -0.4;
        armL.current.rotation.x = -0.4;
      }
    }
  });
  const shirt = SHIRTS[seed % SHIRTS.length];
  const skin = SKINS[seed % SKINS.length];
  const hair = HAIRS[(seed >> 1) % HAIRS.length];
  return (
    <group ref={g} position={[x, 0, z]} rotation-y={face} visible={false}>
      <mesh geometry={torsoGeo} position-y={0.72} castShadow>
        <meshStandardMaterial color={shirt} roughness={0.8} />
      </mesh>
      <mesh ref={armL} geometry={armGeo} position={[-0.21, 0.92, 0]} rotation-x={-0.4}>
        <meshStandardMaterial color={shirt} roughness={0.8} />
      </mesh>
      <mesh ref={armR} geometry={armGeo} position={[0.21, 0.92, 0]} rotation-x={-0.4}>
        <meshStandardMaterial color={shirt} roughness={0.8} />
      </mesh>
      <group ref={head} position-y={1.12}>
        <mesh geometry={headGeo}>
          <meshStandardMaterial color={skin} roughness={0.7} />
        </mesh>
        <mesh geometry={hairGeo} position-y={0.02} rotation-x={-0.25}>
          <meshStandardMaterial color={hair} roughness={0.9} />
        </mesh>
      </group>
    </group>
  );
}

function TableView({ k, L, shared, high }: { k: number; L: Layout; shared: MutableRefObject<SceneShared>; high: boolean }) {
  const T = L.tables[k];
  const bubble = useRef<THREE.SpriteMaterial>(null);
  const bubbleSp = useRef<THREE.Sprite>(null);
  const ring = useRef<THREE.MeshBasicMaterial>(null);
  const ringMesh = useRef<THREE.Mesh>(null);
  const dishes = useRef<THREE.Group>(null);
  const cache = useRef("");
  const seats = useMemo(
    () => [
      { x: T.x - 0.95, z: T.z, face: Math.PI / 2 },
      { x: T.x + 0.95, z: T.z, face: -Math.PI / 2 },
      { x: T.x, z: T.z + 0.75, face: Math.PI },
    ],
    [T.x, T.z],
  );
  useFrame(({ clock }) => {
    const snap = shared.current.buf.latest();
    if (!snap) return;
    const t = snap.tables[k];
    if (!t) return;
    const time = clock.elapsedTime;
    let key = "";
    if (t.state === "wait") {
      const frac = Math.max(0, (t.deadline - snap.t) / t.patienceMs);
      const face = frac > 0.5 ? "😊" : frac > 0.25 ? "😐" : "😠";
      key = `${k + 1} ${face} ${t.dishes.map((d, i) => (t.served[i] ? "✓" : DISH_INFO[d].emoji)).join("")}|${frac < 0.25 ? "r" : frac < 0.5 ? "y" : "g"}`;
      if (ringMesh.current && ring.current) {
        ringMesh.current.visible = true;
        ring.current.color.set(frac > 0.5 ? "#34d399" : frac > 0.25 ? "#fbbf24" : Math.sin(time * 10) > 0 ? "#ef4444" : "#7f1d1d");
        ringMesh.current.scale.setScalar(0.9 + frac * 0.25);
      }
    } else {
      if (ringMesh.current) ringMesh.current.visible = false;
      if (t.state === "eat") key = `${k + 1} 😋|g`;
    }
    if (bubble.current && bubbleSp.current) {
      bubbleSp.current.visible = key !== "";
      if (key && key !== cache.current) {
        const [txt, tone] = key.split("|");
        bubble.current.map = textTexture(txt, tone === "r" ? "rgba(185,28,28,0.92)" : tone === "y" ? "rgba(161,98,7,0.92)" : "rgba(15,23,42,0.85)", 384, 128, 60);
        bubble.current.needsUpdate = true;
      }
      bubbleSp.current.position.y = 2.0 + (t.state === "wait" ? Math.sin(time * 3 + k) * 0.05 : 0);
      cache.current = key;
    }
    if (dishes.current) {
      dishes.current.children.forEach((c, i) => {
        const on = (t.state === "eat" || t.state === "wait") && i < t.dishes.length && t.served[i];
        c.visible = on;
        if (on) {
          const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial;
          m.color.set(DISH_INFO[t.dishes[i]].color);
        }
      });
    }
  });
  return (
    <group>
      <group position={[T.x, 0, T.z]}>
        <mesh position-y={0.68} castShadow={high} receiveShadow>
          <boxGeometry args={[1.3, 0.05, 0.9]} />
          <meshStandardMaterial color="#b91c1c" roughness={0.5} />
        </mesh>
        {[-1, 1].map((sx) =>
          [-1, 1].map((sz) => (
            <mesh key={`${sx}${sz}`} position={[sx * 0.55, 0.33, sz * 0.36]}>
              <cylinderGeometry args={[0.025, 0.025, 0.66, 6]} />
              <meshStandardMaterial color="#9ca3af" metalness={0.6} roughness={0.4} />
            </mesh>
          )),
        )}
        <mesh ref={ringMesh} rotation-x={-Math.PI / 2} position-y={0.02} visible={false}>
          <ringGeometry args={[1.55, 1.7, 40]} />
          <meshBasicMaterial ref={ring} color="#34d399" transparent opacity={0.7} toneMapped={false} depthWrite={false} />
        </mesh>
        <group ref={dishes} position-y={0.72}>
          {[0, 1].map((i) => (
            <mesh key={i} geometry={foodGeo} position={[i === 0 ? -0.25 : 0.25, 0, 0]} visible={false}>
              <meshStandardMaterial color="#dc2626" roughness={0.45} />
            </mesh>
          ))}
        </group>
        <sprite ref={bubbleSp} position-y={2.0} scale={[1.5, 0.5, 1]} visible={false} renderOrder={6}>
          <spriteMaterial ref={bubble} transparent depthTest={false} depthWrite={false} />
        </sprite>
      </group>
      {seats.map((s, i) => (
        <group key={i}>
          <mesh geometry={stoolGeo} position={[s.x, 0.21, s.z]} castShadow={high}>
            <meshStandardMaterial color="#dc2626" roughness={0.55} />
          </mesh>
          <Guest x={s.x} z={s.z} face={s.face} seed={k * 7 + i * 3} idx={i} shared={shared} table={k} />
        </group>
      ))}
    </group>
  );
}

/* ── 고양이 · 비 · 대상 표시 ──────────────────────────────────────── */

function CatView({ shared }: { shared: MutableRefObject<SceneShared> }) {
  const g = useRef<THREE.Group>(null);
  const tail = useRef<THREE.Mesh>(null);
  const legs = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const sh = shared.current;
    const grp = g.current;
    if (!grp) return;
    const c = sh.buf.cat(performance.now());
    grp.visible = !!c;
    if (!c) return;
    const time = clock.elapsedTime;
    grp.position.set(c.x, 0, c.z);
    grp.rotation.y = Math.PI / 2 - c.face;
    if (tail.current) tail.current.rotation.x = -0.8 + Math.sin(time * 6) * 0.3;
    if (legs.current) legs.current.children.forEach((l, i) => (l.rotation.x = Math.sin(time * 16 + (i % 2) * Math.PI) * 0.6));
  });
  return (
    <group ref={g} visible={false}>
      <mesh position-y={0.22} castShadow>
        <boxGeometry args={[0.22, 0.2, 0.48]} />
        <meshStandardMaterial color="#fb923c" roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.36, 0.28]}>
        <sphereGeometry args={[0.13, 12, 8]} />
        <meshStandardMaterial color="#fb923c" roughness={0.8} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.07, 0.49, 0.28]}>
          <coneGeometry args={[0.04, 0.09, 4]} />
          <meshStandardMaterial color="#ea580c" />
        </mesh>
      ))}
      <mesh ref={tail} position={[0, 0.3, -0.26]}>
        <cylinderGeometry args={[0.025, 0.03, 0.32, 6]} />
        <meshStandardMaterial color="#ea580c" />
      </mesh>
      <group ref={legs}>
        {[
          [-0.07, 0.15],
          [0.07, 0.15],
          [-0.07, -0.15],
          [0.07, -0.15],
        ].map(([x, z], i) => (
          <mesh key={i} position={[x, 0.08, z]}>
            <boxGeometry args={[0.05, 0.16, 0.05]} />
            <meshStandardMaterial color="#fdba74" />
          </mesh>
        ))}
      </group>
    </group>
  );
}

function Rain({ shared, L }: { shared: MutableRefObject<SceneShared>; L: Layout }) {
  const N = 260;
  const mesh = useRef<THREE.InstancedMesh>(null);
  const seeds = useMemo(() => Array.from({ length: N }, (_, i) => ({ x: ((i * 137.5) % 1000) / 1000, z: ((i * 71.3) % 1000) / 1000, o: ((i * 31.7) % 1000) / 1000 })), []);
  const m4 = useMemo(() => new THREE.Matrix4(), []);
  useFrame(({ clock }) => {
    const snap = shared.current.buf.latest();
    const im = mesh.current;
    if (!snap || !im) return;
    const on = !!snap.incident && snap.incident.k === "rain" && snap.t < snap.incident.until;
    im.visible = on;
    if (!on) return;
    const time = clock.elapsedTime;
    const z0 = L.passZ1 - 1;
    const d = L.H / 2 - z0 + 1;
    seeds.forEach((s, i) => {
      const y = 4 - ((time * 9 + s.o * 4) % 4);
      m4.makeTranslation(-L.W / 2 + s.x * L.W, y, z0 + s.z * d);
      im.setMatrixAt(i, m4);
    });
    im.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, N]} visible={false} frustumCulled={false}>
      <boxGeometry args={[0.015, 0.4, 0.015]} />
      <meshBasicMaterial color="#bae6fd" transparent opacity={0.55} depthWrite={false} />
    </instancedMesh>
  );
}

const outlineGeo = new THREE.RingGeometry(0.5, 0.56, 4, 1, Math.PI / 4);

/** 내가 지금 Space를 누르면 상대할 칸/물건 — 하얀 네모 테두리 */
function TargetMark({ shared, L }: { shared: MutableRefObject<SceneShared>; L: Layout }) {
  const ref = useRef<THREE.Mesh>(null);
  const last = useRef(0);
  const pos = useRef<{ x: number; y: number; z: number } | null>(null);
  useFrame(({ clock }) => {
    const m = ref.current;
    if (!m) return;
    const sh = shared.current;
    const snap = sh.buf.latest();
    const now = performance.now();
    if (snap && now - last.current > 90) {
      last.current = now;
      pos.current = null;
      const me = snap.players[sh.mySeat];
      if (me && snap.phase === "work") {
        const { target } = interactTarget(snap, me);
        if (target?.type === "slot") {
          const s = L.slots[target.slot];
          pos.current = { x: s.x, y: TOP_Y + 0.02, z: s.z };
        } else if (target?.type === "floor") {
          const it = itemOf(snap, target.item);
          if (it) pos.current = { x: it.x, y: 0.03, z: it.z };
        }
      }
    }
    const p = pos.current;
    m.visible = !!p;
    if (!p) return;
    m.position.set(p.x, p.y, p.z);
    m.scale.setScalar(1 + Math.sin(clock.elapsedTime * 7) * 0.06);
  });
  return (
    <mesh ref={ref} geometry={outlineGeo} rotation-x={-Math.PI / 2} visible={false} renderOrder={3}>
      <meshBasicMaterial color="#ffffff" transparent opacity={0.95} toneMapped={false} depthWrite={false} />
    </mesh>
  );
}

/* ── 알바 ─────────────────────────────────────────────────────────── */

export function modeOf(snap: MatchState, p: PlayerState): CookMode {
  if (snap.phase === "gameOver") return snap.stars >= 1 ? "cheer" : "sad";
  if (p.move === "dash") return "dash";
  if (p.act === "chop") return "chop";
  if (p.act === "wash") return "wash";
  if (p.act === "spray") return "spray";
  if (p.hold >= 0) return "carry";
  return Math.hypot(p.vx, p.vz) > 0.6 ? "run" : "idle";
}

function CookSlot({ seat, names, shared, lowDetail }: { seat: number; names: Record<number, string>; shared: MutableRefObject<SceneShared>; lowDetail: boolean }) {
  const chars = useRoomCharacters((st) => st.byName);
  const name = names[seat] ?? "";
  const look = useMemo(() => resolveLook(seat, ["none"], roomCharacterOf(chars, name)), [seat, chars, name]);
  const frame = useRef<CookFrame>({ x: 0, z: 0, face: 0, mode: "idle", speed: 0, visible: false, fast: false });
  const until = useRef({ throw: 0, stagger: 0, lastThrow: 0, lastBump: 0 });
  const read = () => {
    const sh = shared.current;
    const snap = sh.buf.latest();
    const p = snap?.players[seat];
    const f = frame.current;
    if (!snap || !p) {
      f.visible = false;
      return f;
    }
    const now = performance.now();
    const pose = seat === sh.mySeat ? sh.buf.ahead(seat, now) : sh.buf.body(seat, now);
    if (!pose) {
      f.visible = false;
      return f;
    }
    f.visible = true;
    f.x = pose.x;
    f.z = pose.z;
    f.face = pose.face;
    let mode = modeOf(snap, p);
    const u = until.current;
    for (const e of snap.events) {
      if (e.k === "throw" && e.s === seat && e.id > u.lastThrow) {
        u.lastThrow = e.id;
        u.throw = now + 380;
      } else if (e.k === "bump" && e.b === seat && e.p > 3.5 && e.id > u.lastBump) {
        u.lastBump = e.id;
        u.stagger = now + 320;
      }
    }
    if (now < u.stagger && mode !== "dash") mode = "stagger";
    else if (now < u.throw) mode = "throw";
    f.mode = mode;
    f.speed = Math.min(1, Math.hypot(p.vx, p.vz) / 5);
    f.fast = p.role === "knife";
    return f;
  };
  return <Cook look={look} seed={seat * 13 + 5} color={SEAT_COLORS[seat % 6]} lowDetail={lowDetail} read={read} />;
}

/* ── 카메라 + 이름표 ─────────────────────────────────────────────── */

const v3 = new THREE.Vector3();
type RigState = { cx: number; cz: number; ext: number; init: boolean };

/** 카메라: 나 65% + 모두 35% 쪽. 접시를 들면 주문 테이블도 화면에. 시작·끝은 가게 전체. */
function rigFrame(camera: THREE.Camera, size: { width: number; height: number }, dtRaw: number, sh: SceneShared, st: RigState) {
  const dt = Math.min(dtRaw, 0.05);
  const snap = sh.buf.latest();
  if (!snap) return;
  const L = layoutOf(snap);
  const now = performance.now();
  const meP = sh.buf.ahead(sh.mySeat, now);
  let px = 0;
  let pz = 0;
  let pn = 0;
  for (const p of snap.players) {
    const b = sh.buf.body(p.seat, now);
    if (!b) continue;
    px += b.x;
    pz += b.z;
    pn++;
  }
  const gx = pn ? px / pn : 0;
  const gz = pn ? pz / pn : 0;
  let cx = meP ? meP.x * 0.65 + gx * 0.35 : gx;
  let cz = meP ? meP.z * 0.65 + gz * 0.35 : gz;
  let ext = 7;
  if (meP) {
    ext = Math.max(ext, Math.hypot(meP.x - cx, meP.z - cz) + 4);
    const me = snap.players[sh.mySeat];
    const hb: Item | undefined = me && me.hold >= 0 ? itemOf(snap, me.hold) : undefined;
    if (hb && ((hb.kind === "plate" && hb.food && hb.food !== "burnt") || hb.kind === "cider")) {
      const want = snap.tables.findIndex((t) => t.state === "wait" && t.dishes.some((d, i) => !t.served[i] && (hb.kind === "cider" ? d === "cider" : d === hb.food)));
      const T = L.tables[want];
      if (T) {
        cx = cx * 0.75 + T.x * 0.25;
        cz = cz * 0.75 + T.z * 0.25;
        ext = Math.max(ext, Math.min(L.W * 0.55, Math.hypot(T.x - cx, T.z - cz) * 0.8 + 1.5));
      }
    }
  }
  ext = Math.min(ext, L.W * 0.56);
  const aspect = size.width / Math.max(1, size.height);
  const persp = camera as THREE.PerspectiveCamera;
  const vfov = (persp.fov * Math.PI) / 180;
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
  const fitFov = Math.min(vfov, hfov);
  const pitch = aspect < 0.8 ? 1.2 : 1.1;
  // 앞뒤(z)로는 뒷벽 조리대부터 거리 테이블까지 늘 다 보이게: 가게 가운데에 묶고, 그 길이가 들어갈 만큼 물러난다
  const zTop = -L.H / 2;
  const zBot = (L.tables[0]?.z ?? L.H / 2) + 1.4;
  const midZ = (zTop + zBot) / 2;
  cz = midZ + (cz - midZ) * 0.15;
  const spanHalf = (zBot - zTop) / 2;
  ext = Math.max(ext, (spanHalf * Math.sin(pitch) * Math.tan(fitFov / 2)) / (1.05 * Math.tan(vfov / 2)));
  if (snap.phase === "gameOver" || snap.phase === "countdown") {
    cx = 0;
    cz = midZ;
    ext = Math.max(ext, L.W * 0.52);
  }
  const k = st.init ? 1 - Math.exp(-dt * 2.4) : 1;
  st.init = true;
  st.cx += (cx - st.cx) * k;
  st.cz += (cz - st.cz) * k;
  st.ext += (ext - st.ext) * k;
  const dist = (st.ext * 1.05) / Math.tan(fitFov / 2);
  const shake = sh.shake;
  sh.shake = Math.max(0, shake - dt * 2.5);
  const jx = shake > 0 ? (Math.sin(now * 0.09) + Math.sin(now * 0.23)) * 0.12 * shake : 0;
  const jy = shake > 0 ? Math.cos(now * 0.11) * 0.1 * shake : 0;
  camera.position.set(st.cx + jx, Math.sin(pitch) * dist + jy, st.cz + Math.cos(pitch) * dist);
  camera.lookAt(st.cx + jx * 0.5, 0, st.cz);
  applyCameraKick(camera, 0.3, now);
  for (let seat = 0; seat < sh.labels.length; seat++) {
    const el = sh.labels[seat];
    if (!el) continue;
    const b = seat === sh.mySeat ? sh.buf.ahead(seat, now) : sh.buf.body(seat, now);
    if (!b) {
      el.style.display = "none";
      continue;
    }
    v3.set(b.x, 1.95, b.z).project(camera);
    if (v3.z > 1 || Math.abs(v3.x) > 1.1 || Math.abs(v3.y) > 1.1) {
      el.style.display = "none";
      continue;
    }
    el.style.display = "";
    const x = (v3.x * 0.5 + 0.5) * size.width;
    const y = (-v3.y * 0.5 + 0.5) * size.height;
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
  }
}

function CameraRig({ shared, W }: { shared: MutableRefObject<SceneShared>; W: number }) {
  const st = useRef<RigState>({ cx: 0, cz: 0, ext: W / 2, init: false });
  useFrame(({ camera, size }, dtRaw) => rigFrame(camera, size, dtRaw, shared.current, st.current));
  return null;
}

/** 밤 포장마차 조명. 📺 촬영이면 플래시가 번쩍, 🔥 불이 나면 주황빛 */
function Lights({ shared, L, high }: { shared: MutableRefObject<SceneShared>; L: Layout; high: boolean }) {
  const dir = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  useFrame(({ clock }) => {
    const snap = shared.current.buf.latest();
    const tv = !!snap?.incident && snap.incident.k === "tv" && snap.t < snap.incident.until;
    const fire = !!snap?.slots.some((s) => s.cs === "fire");
    const flash = tv && Math.sin(clock.elapsedTime * 5.3) > 0.93 ? 1.6 : 0;
    if (dir.current) {
      dir.current.intensity += (1.15 + flash - dir.current.intensity) * 0.3;
      dir.current.color.set(fire && Math.sin(clock.elapsedTime * 9) > 0 ? "#fdba74" : "#ffedd5");
    }
    if (hemi.current) hemi.current.intensity += ((fire ? 0.85 : 0.75) - hemi.current.intensity) * 0.15;
  });
  const r = Math.max(L.W, L.H) / 2 + 3;
  return (
    <>
      <hemisphereLight ref={hemi} args={["#ffe4c4", "#1e293b", 0.75]} />
      <ambientLight intensity={0.28} color="#fde68a" />
      <directionalLight
        ref={dir}
        position={[5, 20, 9]}
        intensity={1.15}
        color="#ffedd5"
        castShadow={high}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-left={-r}
        shadow-camera-right={r}
        shadow-camera-top={r}
        shadow-camera-bottom={-r}
        shadow-camera-near={1}
        shadow-camera-far={70}
        shadow-bias={-0.0008}
      />
    </>
  );
}

function FpsProbe({ onFps }: { onFps?: (fps: number) => void }) {
  const acc = useRef({ frames: 0, time: 0 });
  useFrame((_, dt) => {
    const a = acc.current;
    a.frames += 1;
    a.time += Math.min(dt, 0.5);
    if (a.time >= 2) {
      onFps?.(a.frames / a.time);
      a.frames = 0;
      a.time = 0;
    }
  });
  return null;
}

export default function PochaScene({ shared, names, seatCount, quality, fx, onFps }: PochaSceneProps) {
  const high = quality === "high";
  const L = layoutOf({ seatCount });
  return (
    <Canvas onCreated={fastShaders} shadows={high} dpr={high ? [1, 1.75] : [1, 1.5]} gl={{ antialias: high, powerPreference: "high-performance" }} camera={{ fov: 42, position: [0, 18, 16], near: 0.1, far: 300 }} style={{ touchAction: "none" }}>
      <color attach="background" args={["#0f1222"]} />
      <fog attach="fog" args={["#0f1222", 34, 80]} />
      <Lights shared={shared} L={L} high={high} />
      <Shop L={L} high={high} />
      {L.slots.map((s) => (
        <SlotView key={s.id} slot={s} shared={shared} high={high} />
      ))}
      {L.tables.map((_, k) => (
        <TableView key={k} k={k} L={L} shared={shared} high={high} />
      ))}
      <Items shared={shared} />
      <CatView shared={shared} />
      <Rain shared={shared} L={L} />
      <TargetMark shared={shared} L={L} />
      {Array.from({ length: seatCount }, (_, seat) => (
        <CookSlot key={seat} seat={seat} names={names} shared={shared} lowDetail={!high} />
      ))}
      <FxLayer items={fx} />
      <CameraRig shared={shared} W={L.W} />
      <FpsProbe onFps={onFps} />
      <AdaptiveResolution max={high ? 1.75 : 1.5} />
    </Canvas>
  );
}
