"use client";

import { useEffect, useMemo, useRef, type MutableRefObject, type ReactNode } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { fastShaders } from "@/games/shared/three/glSetup";
import { AdaptiveResolution, PostFx, StudioEnvironment } from "@/games/shared/three/sceneFx";
import { DOOR_KEY_LABEL, pressHandlers, type DoorControls, type DoorKey, type LiftDir } from "../DoorPanel";
import { FLOORS, type Night, type Passenger } from "../engine";
import PassengerFigure, { type FigureHead, type FigureMode } from "./PassengerFigure";

/**
 * 공포의 엘리베이터 3D: you stand inside the car, the doors open on an apartment corridor at night
 * (photo textures: Poly Haven CC0 — worn tiles, stained plaster), and each passenger walks up from
 * the far end. Flush ceiling lights buzz and flicker, the unit doors have number plates and keypads,
 * rain runs down the window at the end on rainy nights, a blackout leaves only the car's own light,
 * the red emergency lamp and your flashlight. The cosmetic hall scares (steps, eyes, a door
 * opening a crack, a bloody hand, dripping blood, the lights dying) are staged here too.
 *
 * World: x across, y up, the doors at z = 0, the hall toward −z, the car (and camera) at +z.
 */

export type AmbientEvent = "whisper" | "knock" | "creak" | "buzz" | "steps" | "breath" | "drip";

type Drawable = Pick<Passenger, "id" | "look" | "body" | "badge">;

export interface ElevatorScene3DProps {
  night: Pick<Night, "rain" | "dark" | "seconds">;
  /** the passenger at the doors (null between passengers) */
  p: Drawable | null;
  /** changes per passenger (stage:index) */
  pKey: string;
  /** the one after — loaded and dressed out of sight so it can walk out the moment the doors open */
  next?: Drawable | null;
  nextKey?: string;
  doorOpen: boolean;
  flash: boolean;
  mode: FigureMode;
  floorLabel: string;
  floorDir?: LiftDir;
  /** the floor button lit on the wall panel (a passenger on board) */
  litFloor?: string | null;
  /** ◀▶ / ▶◀ on the wall panel */
  doors?: DoorControls;
  event?: { kind: AmbientEvent; key: number } | null;
  /** a picture of the passenger's head and shoulders, as close as it came */
  onSnapshot?: (key: string, dataUrl: string) => void;
  lowDetail?: boolean;
  children?: ReactNode;
}

const CW = 2.4; // corridor width
const CH = 2.55; // corridor height
const CL = 24; // corridor length
const CAR_W = 1.7;
const CAR_D = 2.6;
const CAR_H = 2.35;
const OPEN_W = 0.96;
const OPEN_H = 2.1;
const CAM: [number, number, number] = [0, 1.56, 2.2];
const LOOK: [number, number, number] = [0, 1.32, -8];
const FOV = 54;
const LAMP_Z = [-1.6, -5.4, -9.2, -13, -16.8, -20.6];
const UNIT_DOORS: { side: -1 | 1; z: number; no: string }[] = [
  { side: -1, z: -3.4, no: "1201" },
  { side: 1, z: -4.6, no: "1202" },
  { side: -1, z: -9.8, no: "1203" },
  { side: 1, z: -11.2, no: "1204" },
  { side: -1, z: -16.2, no: "1205" },
  { side: 1, z: -17.6, no: "1206" },
];

// ───────────────────────── textures ─────────────────────────

const texCache = new Map<string, THREE.Texture>();
function photo(name: string, rx: number, ry: number, srgb: boolean): THREE.Texture {
  const key = `${name}|${rx}|${ry}`;
  let t = texCache.get(key);
  if (!t) {
    t = new THREE.TextureLoader().load(`/textures/horror-elevator/${name}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    texCache.set(key, t);
  }
  return t;
}

function canvasTex(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  let t = texCache.get(key) as THREE.CanvasTexture | undefined;
  if (!t) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    draw(c.getContext("2d")!);
    t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    texCache.set(key, t);
  }
  return t;
}

/** brushed stainless: fine vertical streaks */
function brushed() {
  return canvasTex("brushed", 256, 512, (g) => {
    g.fillStyle = "#9da3a8";
    g.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 1400; i++) {
      g.strokeStyle = `rgba(${Math.random() < 0.5 ? "255,255,255" : "30,34,38"},${Math.random() * 0.1})`;
      g.lineWidth = 0.5 + Math.random();
      const x = Math.random() * 256;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x + (Math.random() - 0.5) * 2, 512);
      g.stroke();
    }
    // fingerprints and grime low on the panels
    for (let i = 0; i < 30; i++) {
      g.fillStyle = `rgba(40,36,30,${Math.random() * 0.06})`;
      g.beginPath();
      g.ellipse(Math.random() * 256, 300 + Math.random() * 200, 6 + Math.random() * 14, 8 + Math.random() * 16, 0, 0, Math.PI * 2);
      g.fill();
    }
  });
}

function plateTex(no: string) {
  return canvasTex(`plate-${no}`, 128, 48, (g) => {
    g.fillStyle = "#c9b98a";
    g.fillRect(0, 0, 128, 48);
    g.strokeStyle = "#7a6a40";
    g.lineWidth = 3;
    g.strokeRect(2, 2, 124, 44);
    g.fillStyle = "#1b1a17";
    g.font = "bold 30px sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(no, 64, 26);
  });
}

function exitTex() {
  return canvasTex("exit", 256, 96, (g) => {
    g.fillStyle = "#0b7a3a";
    g.fillRect(0, 0, 256, 96);
    g.fillStyle = "#e9fff2";
    g.font = "bold 44px sans-serif";
    g.textBaseline = "middle";
    g.fillText("비상구", 96, 50);
    // running figure
    g.beginPath();
    g.arc(46, 22, 9, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 8;
    g.strokeStyle = "#e9fff2";
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(44, 34);
    g.lineTo(38, 58);
    g.lineTo(52, 80);
    g.moveTo(38, 58);
    g.lineTo(22, 78);
    g.moveTo(44, 40);
    g.lineTo(62, 50);
    g.moveTo(42, 40);
    g.lineTo(26, 48);
    g.stroke();
  });
}

function rainTex() {
  const t = canvasTex("rain", 256, 512, (g) => {
    g.fillStyle = "#0b1420";
    g.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 40; i++) {
      // far city lights blurred by the wet glass
      const x = Math.random() * 256, y = 300 + Math.random() * 212;
      const r = g.createRadialGradient(x, y, 0, x, y, 10 + Math.random() * 16);
      r.addColorStop(0, `rgba(${200 + Math.random() * 55},${150 + Math.random() * 80},${90 + Math.random() * 60},.55)`);
      r.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = r;
      g.fillRect(x - 30, y - 30, 60, 60);
    }
    for (let i = 0; i < 260; i++) {
      const x = Math.random() * 256, y = Math.random() * 512, l = 8 + Math.random() * 40;
      g.strokeStyle = `rgba(190,210,230,${0.12 + Math.random() * 0.3})`;
      g.lineWidth = 0.6 + Math.random() * 1.2;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (Math.random() - 0.5) * 3, y + l);
      g.stroke();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function silhouetteTex() {
  return canvasTex("silhouette", 128, 256, (g) => {
    g.fillStyle = "#000";
    g.beginPath();
    g.ellipse(64, 30, 17, 21, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(40, 54);
    g.quadraticCurveTo(64, 46, 88, 54);
    g.lineTo(96, 150);
    g.lineTo(84, 152);
    g.lineTo(80, 250);
    g.lineTo(66, 250);
    g.lineTo(64, 160);
    g.lineTo(60, 250);
    g.lineTo(46, 250);
    g.lineTo(44, 152);
    g.lineTo(32, 150);
    g.closePath();
    g.fill();
  });
}

function handTex() {
  return canvasTex("hand", 128, 160, (g) => {
    g.fillStyle = "rgba(110,6,6,.92)";
    g.beginPath();
    g.ellipse(64, 104, 30, 34, 0, 0, Math.PI * 2);
    g.fill();
    for (const [x, y, r] of [
      [36, 58, -0.35],
      [52, 44, -0.1],
      [70, 42, 0.08],
      [88, 52, 0.3],
    ] as const) {
      g.save();
      g.translate(x, y);
      g.rotate(r);
      g.beginPath();
      g.ellipse(0, 0, 7.5, 24, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    g.save();
    g.translate(30, 104);
    g.rotate(-0.9);
    g.beginPath();
    g.ellipse(0, 0, 8, 20, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
    g.strokeStyle = "rgba(110,6,6,.85)";
    for (const x of [52, 70, 84]) {
      g.lineWidth = 3 + Math.random() * 3;
      g.beginPath();
      g.moveTo(x, 130);
      g.lineTo(x + 1, 150 + Math.random() * 10);
      g.stroke();
    }
  });
}

function ledTex(label: string, dir: LiftDir) {
  return canvasTex(`led-${label}-${dir}`, 128, 64, (g) => {
    g.fillStyle = "#050404";
    g.fillRect(0, 0, 128, 64);
    g.fillStyle = "#ff3b1f";
    g.shadowColor = "#ff2a10";
    g.shadowBlur = 8;
    g.font = "bold 40px monospace";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(label, dir ? 80 : 64, 34);
    if (!dir) return;
    const [tip, base] = dir === "up" ? [20, 42] : [44, 22];
    g.beginPath();
    g.moveTo(14, base);
    g.lineTo(27, tip);
    g.lineTo(40, base);
    g.closePath();
    g.fill();
  });
}

/** a round floor button, its number backlit when the floor is called */
function floorKeyTex(label: string, lit: boolean) {
  return canvasTex(`fkey-${label}-${lit}`, 64, 64, (g) => {
    g.fillStyle = lit ? "#ffcf70" : "#33373c";
    g.fillRect(0, 0, 64, 64);
    g.strokeStyle = lit ? "#fff3d0" : "#7d848b";
    g.lineWidth = 5;
    g.beginPath();
    g.arc(32, 32, 28, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = lit ? "#3b2400" : "#c3c9cf";
    g.font = "bold 28px sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(label, 32, 34);
  });
}

/** a door button: arrows + 열림 / 닫힘, dimly backlit, bright once pressed */
function doorKeyTex(k: DoorKey, lit: boolean) {
  return canvasTex(`dkey-${k}-${lit}`, 256, 128, (g) => {
    const c = k === "open" ? "#6ee7b7" : "#fda4af";
    g.fillStyle = lit ? c : "#1f2327";
    g.fillRect(0, 0, 256, 128);
    g.strokeStyle = lit ? "#ffffff" : c;
    g.lineWidth = 7;
    g.strokeRect(5, 5, 246, 118);
    g.fillStyle = lit ? "#0b0d10" : c;
    const tri = (x: number, w: number) => {
      g.beginPath();
      g.moveTo(x, 34);
      g.lineTo(x, 94);
      g.lineTo(x + w, 64);
      g.closePath();
      g.fill();
    };
    g.fillRect(62, 26, 8, 76);
    if (k === "open") {
      tri(54, -34);
      tri(78, 34);
    } else {
      tri(20, 34);
      tri(112, -34);
    }
    g.font = "bold 54px sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(DOOR_KEY_LABEL[k], 184, 67);
  });
}

// ───────────────────────── light state ─────────────────────────

/** Mutable per-frame lighting, shared by the hall and the lightning. */
interface LightState {
  /** 0..1 lightning flash */
  lightning: number;
}
type Ev = { kind: AmbientEvent; key: number; t0: number } | null;
type EvRef = MutableRefObject<Ev>;
type NumRef = MutableRefObject<number>;

function hash(n: number) {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
}

/** the hall lamps' buzz: a steady hum, the odd stutter, one lamp that never quite works */
function lampLevel(i: number, t: number, dark: boolean): number {
  if (dark) {
    // power cut: everything off but a far lamp that sparks now and then
    if (i !== 3) return 0;
    const k = Math.floor(t * 9);
    return hash(k * 1.7) > 0.93 ? 0.7 : 0;
  }
  if (i === 4) {
    const k = Math.floor(t * 11);
    return hash(k + 0.3) > 0.55 ? 0.9 : hash(k * 3.1) > 0.7 ? 0.25 : 0.05;
  }
  const slot = Math.floor(t * 4 + i * 7.3);
  if (hash(slot * 0.71 + i) > 0.985) return hash(Math.floor(t * 30)) > 0.5 ? 0.15 : 1;
  return 0.94 + Math.sin(t * 50 + i) * 0.02;
}

// ───────────────────────── geometry pieces ─────────────────────────

interface HallLive {
  lampMats: THREE.MeshStandardMaterial[];
  pls: (THREE.PointLight | null)[];
  win: THREE.MeshBasicMaterial | null;
  rain: THREE.Texture | null;
  emergency: THREE.PointLight | null;
}

/** a lamp-out hall scare never lasts longer than this (user: a full blackout ~1 s is plenty) */
const BUZZ_S = 0.9;

function tickHall(h: HallLive, t: number, dark: boolean, blink: number, ev: Ev, lightning: number) {
  const now = performance.now() / 1000;
  const out = now < blink || (ev?.kind === "buzz" && now - ev.t0 < BUZZ_S && hash(Math.floor(now * 14)) > 0.3);
  for (let i = 0; i < LAMP_Z.length; i++) {
    const lv = out ? 0 : lampLevel(i, t, dark);
    h.lampMats[i].emissiveIntensity = 0.05 + lv * 2.4;
    const pl = h.pls[i];
    if (pl) pl.intensity = lv * 5.2;
  }
  if (h.rain) h.rain.offset.y = (t * 0.35) % 1;
  if (h.win) h.win.color.setScalar(0.55 + lightning * 1.4);
  if (h.emergency) h.emergency.intensity = dark ? 0.9 + Math.sin(t * 2.2) * 0.25 : 0.25;
}

function Hall({ night, lightsRef, blinkRef, evRef }: { night: ElevatorScene3DProps["night"]; lightsRef: MutableRefObject<LightState>; blinkRef: NumRef; evRef: EvRef }) {
  const floorMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: photo("worn_tile_floor_diff", CW / 1.6, CL / 1.6, true),
        normalMap: photo("worn_tile_floor_nor_gl", CW / 1.6, CL / 1.6, false),
        roughnessMap: photo("worn_tile_floor_rough", CW / 1.6, CL / 1.6, false),
        roughness: 0.85,
        color: "#b9b4aa",
      }),
    [],
  );
  const wallMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: photo("worn_plaster_wall_diff", CL / 3, CH / 3, true),
        normalMap: photo("worn_plaster_wall_nor_gl", CL / 3, CH / 3, false),
        roughnessMap: photo("worn_plaster_wall_rough", CL / 3, CH / 3, false),
        color: "#c9c3b4",
      }),
    [],
  );
  const endWallMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: photo("worn_plaster_wall_diff", CW / 3, CH / 3, true),
        normalMap: photo("worn_plaster_wall_nor_gl", CW / 3, CH / 3, false),
        color: "#c9c3b4",
      }),
    [],
  );
  const ceilMat = useMemo(() => new THREE.MeshStandardMaterial({ map: photo("beige_wall_001_diff", CW / 2, CL / 2, true), roughnessMap: photo("beige_wall_001_rough", CW / 2, CL / 2, false), color: "#a9a59c" }), []);
  const wainscot = useMemo(() => new THREE.MeshStandardMaterial({ color: "#3b3f3a", roughness: 0.55, metalness: 0.05 }), []);
  const lampMats = useMemo(() => LAMP_Z.map(() => new THREE.MeshStandardMaterial({ color: "#222", emissive: "#e6f0ff", emissiveIntensity: 2.2, toneMapped: true })), []);
  const pls = useRef<(THREE.PointLight | null)[]>([]);
  const winMat = useRef<THREE.MeshBasicMaterial>(null);
  const rain = useMemo(() => (night.rain ? rainTex() : null), [night.rain]);
  const emergency = useRef<THREE.PointLight>(null);

  useFrame(({ clock }) => {
    tickHall({ lampMats, pls: pls.current, win: winMat.current, rain, emergency: emergency.current }, clock.elapsedTime, night.dark, blinkRef.current, evRef.current, lightsRef.current.lightning);
  });

  return (
    <group>
      {/* floor, ceiling, walls */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, -CL / 2]} material={floorMat}>
        <planeGeometry args={[CW, CL]} />
      </mesh>
      <mesh rotation-x={Math.PI / 2} position={[0, CH, -CL / 2]} material={ceilMat}>
        <planeGeometry args={[CW, CL]} />
      </mesh>
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[(s * CW) / 2, CH / 2, -CL / 2]} rotation-y={-s * (Math.PI / 2)} material={wallMat}>
            <planeGeometry args={[CL, CH]} />
          </mesh>
          {/* painted dado + skirting */}
          <mesh position={[(s * CW) / 2 - s * 0.006, 0.45, -CL / 2]} rotation-y={-s * (Math.PI / 2)} material={wainscot}>
            <planeGeometry args={[CL, 0.9]} />
          </mesh>
          <mesh position={[(s * CW) / 2 - s * 0.012, 0.905, -CL / 2]}>
            <boxGeometry args={[0.025, 0.03, CL]} />
            <meshStandardMaterial color="#2a2c28" roughness={0.4} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, CH / 2, -CL]} material={endWallMat}>
        <planeGeometry args={[CW, CH]} />
      </mesh>
      {/* the window at the far end */}
      <group position={[0, 1.45, -CL + 0.02]}>
        <mesh>
          <planeGeometry args={[1.1, 1.0]} />
          <meshBasicMaterial ref={winMat} map={rain ?? undefined} color={rain ? "#8aa0b4" : "#0a0f16"} toneMapped={false} />
        </mesh>
        {[-0.56, 0.56].map((x) => (
          <mesh key={x} position={[x, 0, 0.02]}>
            <boxGeometry args={[0.05, 1.06, 0.05]} />
            <meshStandardMaterial color="#5b5d58" metalness={0.4} roughness={0.5} />
          </mesh>
        ))}
        {[-0.51, 0, 0.51].map((y) => (
          <mesh key={y} position={[0, y, 0.02]}>
            <boxGeometry args={[1.16, 0.05, 0.05]} />
            <meshStandardMaterial color="#5b5d58" metalness={0.4} roughness={0.5} />
          </mesh>
        ))}
      </group>
      {/* exit sign over the stair door on the right near the end */}
      <group position={[CW / 2 - 0.01, 2.2, -21.6]} rotation-y={-Math.PI / 2}>
        <mesh>
          <planeGeometry args={[0.42, 0.16]} />
          <meshBasicMaterial map={exitTex()} toneMapped={false} />
        </mesh>
        <pointLight color="#3dff8a" intensity={0.35} distance={3} decay={2} position={[0, -0.1, 0.2]} />
      </group>
      <mesh position={[CW / 2 - 0.02, 1.0, -21.6]} rotation-y={-Math.PI / 2}>
        <planeGeometry args={[0.9, 2.0]} />
        <meshStandardMaterial color="#4d5a52" roughness={0.6} metalness={0.3} />
      </mesh>
      {/* emergency lamp */}
      <group position={[-CW / 2 + 0.05, 2.25, -12]}>
        <mesh>
          <boxGeometry args={[0.06, 0.1, 0.22]} />
          <meshStandardMaterial color="#300" emissive="#ff2a1a" emissiveIntensity={night.dark ? 3 : 1} />
        </mesh>
        <pointLight ref={emergency} color="#ff3020" distance={7} decay={2} />
      </group>
      {/* flush ceiling lamps */}
      {LAMP_Z.map((z, i) => (
        <group key={z} position={[0, CH - 0.005, z]}>
          <mesh rotation-x={Math.PI / 2} material={lampMats[i]}>
            <planeGeometry args={[0.46, 0.46]} />
          </mesh>
          <mesh position={[0, 0.004, 0]}>
            <boxGeometry args={[0.52, 0.006, 0.52]} />
            <meshStandardMaterial color="#d8d6d0" roughness={0.6} />
          </mesh>
          {i < 5 && (
            <pointLight
              ref={(l) => {
                pls.current[i] = l;
              }}
              position={[0, -0.25, 0]}
              color="#dfe8ff"
              distance={7.5}
              decay={1.7}
            />
          )}
        </group>
      ))}
      {UNIT_DOORS.map((d) => (
        <UnitDoor key={d.no} {...d} evRef={d.no === "1204" ? evRef : null} />
      ))}
      <HallEvents evRef={evRef} />
    </group>
  );
}

function tickDoor(leaf: THREE.Group, eyes: THREE.Group | null, side: number, ev: Ev) {
  const now = performance.now() / 1000;
  const creak = ev?.kind === "creak" ? ev.t0 : null;
  const k = creak === null ? 0 : Math.max(0, Math.min(1, (now - creak) / 0.9)) * (now - creak < 2.2 ? 1 : Math.max(0, 1 - (now - creak - 2.2) * 2));
  leaf.rotation.y = -side * k * 0.45;
  if (eyes) eyes.visible = k > 0.5;
}

function UnitDoor({ side, z, no, evRef }: { side: -1 | 1; z: number; no: string; evRef: EvRef | null }) {
  const leaf = useRef<THREE.Group>(null);
  const eyes = useRef<THREE.Group>(null);
  useFrame(() => {
    if (leaf.current && evRef) tickDoor(leaf.current, eyes.current, side, evRef.current);
  });
  const x = side * (CW / 2);
  return (
    <group position={[x, 0, z]} rotation-y={-side * (Math.PI / 2)}>
      {/* frame */}
      <mesh position={[0, 1.07, 0.02]}>
        <boxGeometry args={[1.04, 2.14, 0.04]} />
        <meshStandardMaterial color="#2c2a27" roughness={0.45} metalness={0.4} />
      </mesh>
      {/* dark doorway behind the leaf */}
      <mesh position={[0, 1.02, 0.035]}>
        <planeGeometry args={[0.92, 2.04]} />
        <meshBasicMaterial color="#000" />
      </mesh>
      <group ref={eyes} position={[0.25, 1.52, 0.02]} visible={false}>
        {[-0.03, 0.03].map((ex) => (
          <mesh key={ex} position={[ex, 0, 0]}>
            <sphereGeometry args={[0.008, 8, 6]} />
            <meshBasicMaterial color="#f8fafc" toneMapped={false} />
          </mesh>
        ))}
      </group>
      {/* the leaf, hinged at its left edge */}
      <group ref={leaf} position={[-0.46, 0, 0.05]}>
        <mesh position={[0.46, 1.02, 0]}>
          <boxGeometry args={[0.92, 2.04, 0.045]} />
          <meshStandardMaterial color="#5a4b40" roughness={0.5} metalness={0.35} />
        </mesh>
        {/* keypad lock + handle */}
        <mesh position={[0.82, 1.15, 0.035]}>
          <boxGeometry args={[0.07, 0.17, 0.025]} />
          <meshStandardMaterial color="#111" roughness={0.3} metalness={0.5} />
        </mesh>
        <mesh position={[0.82, 1.17, 0.05]}>
          <planeGeometry args={[0.04, 0.06]} />
          <meshBasicMaterial color="#244a6a" toneMapped={false} />
        </mesh>
        <mesh position={[0.8, 0.98, 0.05]} rotation-z={Math.PI / 2}>
          <cylinderGeometry args={[0.012, 0.012, 0.12, 10]} />
          <meshStandardMaterial color="#c8c8c4" metalness={0.9} roughness={0.25} />
        </mesh>
      </group>
      <mesh position={[0, 2.26, 0.03]}>
        <planeGeometry args={[0.22, 0.08]} />
        <meshStandardMaterial map={plateTex(no)} roughness={0.35} metalness={0.4} />
      </mesh>
    </group>
  );
}

interface EvParts {
  walker: THREE.Mesh | null;
  glint: THREE.Group | null;
  drop: THREE.Mesh | null;
  pool: THREE.Mesh | null;
  hand: THREE.Mesh | null;
}

function tickEvents(e: EvParts, ev: Ev) {
  const now = performance.now() / 1000;
  const k = ev ? now - ev.t0 : 99;
  const kind = ev?.kind;
  if (e.walker) {
    e.walker.visible = kind === "steps" && k < 2.4;
    e.walker.position.x = -1.5 + (k / 2.4) * 3;
    e.walker.position.y = 0.87 + Math.abs(Math.sin(k * 7)) * 0.02;
  }
  if (e.glint) e.glint.visible = kind === "whisper" && k < 2.2 && Math.floor(k * 3) !== 4;
  if (e.drop && e.pool) {
    const on = kind === "drip" && k < 2.5;
    e.drop.visible = on && k < 0.62;
    e.drop.position.y = CH - 0.05 - 0.5 * 9.8 * k * k;
    e.pool.visible = on && k > 0.6;
    e.pool.scale.setScalar(Math.max(0.01, Math.min(1, (k - 0.6) * 3)));
  }
  if (e.hand) {
    const on = kind === "knock" && k < 2.5;
    e.hand.visible = on;
    (e.hand.material as THREE.MeshBasicMaterial).opacity = on ? Math.min(1, k * 8) * (k > 2 ? (2.5 - k) * 2 : 1) : 0;
  }
}

function HallEvents({ evRef }: { evRef: EvRef }) {
  const walker = useRef<THREE.Mesh>(null);
  const glint = useRef<THREE.Group>(null);
  const drop = useRef<THREE.Mesh>(null);
  const pool = useRef<THREE.Mesh>(null);
  const hand = useRef<THREE.Mesh>(null);
  useFrame(() => tickEvents({ walker: walker.current, glint: glint.current, drop: drop.current, pool: pool.current, hand: hand.current }, evRef.current));
  return (
    <group>
      <mesh ref={walker} position={[0, 0.87, -21]} visible={false}>
        <planeGeometry args={[0.6, 1.75]} />
        <meshBasicMaterial map={silhouetteTex()} transparent alphaTest={0.2} color="#000" fog={false} />
      </mesh>
      <group ref={glint} position={[0.85, 1.5, -20]} visible={false}>
        {[-0.035, 0.035].map((x) => (
          <mesh key={x} position={[x, 0, 0]}>
            <sphereGeometry args={[0.012, 8, 6]} />
            <meshBasicMaterial color="#ff4040" toneMapped={false} fog={false} />
          </mesh>
        ))}
      </group>
      <mesh ref={drop} position={[0.55, CH, -2.6]} visible={false}>
        <sphereGeometry args={[0.018, 8, 6]} />
        <meshStandardMaterial color="#5a0303" roughness={0.1} />
      </mesh>
      <mesh ref={pool} position={[0.55, 0.004, -2.6]} rotation-x={-Math.PI / 2} visible={false}>
        <circleGeometry args={[0.12, 20]} />
        <meshStandardMaterial color="#3a0202" roughness={0.08} />
      </mesh>
      <mesh ref={hand} position={[CW / 2 - 0.01, 1.45, -1.0]} rotation-y={-Math.PI / 2} visible={false}>
        <planeGeometry args={[0.2, 0.25]} />
        <meshBasicMaterial map={handTex()} transparent depthWrite={false} />
      </mesh>
    </group>
  );
}

interface CarLive {
  left: THREE.Mesh | null;
  right: THREE.Mesh | null;
  light: THREE.PointLight | null;
  panel: THREE.MeshStandardMaterial | null;
  open: NumRef;
}

function tickCar(c: CarLive, doorOpen: boolean, t: number, dt: number, blink: number) {
  const want = doorOpen ? 1 : 0;
  // open in ~0.2 s, slam in ~0.15 s: a last-moment ▶◀ really does beat whoever is at the threshold
  const speed = doorOpen ? 5 : 6.5;
  c.open.current += Math.sign(want - c.open.current) * Math.min(Math.abs(want - c.open.current), dt * speed);
  const k = c.open.current;
  const e = k * k * (3 - 2 * k);
  const panelW = OPEN_W / 2;
  if (c.left) c.left.position.x = -panelW / 2 - e * panelW;
  if (c.right) c.right.position.x = panelW / 2 + e * panelW;
  const out = performance.now() / 1000 < blink;
  const flick = hash(Math.floor(t * 6 + 3)) > 0.982 ? 0.35 : 1;
  // a blink dims the car but never blacks the whole picture out
  if (c.light) c.light.intensity = out ? 0.2 : 0.7 * flick;
  if (c.panel) c.panel.emissiveIntensity = out ? 0.25 : 1.1 * flick;
}

/** the wall panel beside the doors (world units; the front wall is at z = 0) */
const PANEL_X = OPEN_W / 2 + (CAR_W - OPEN_W) / 4;
const PANEL_Z = 0.035;
const DOOR_KEYS: { k: DoorKey; y: number }[] = [
  { k: "open", y: 1.19 },
  { k: "close", y: 1.03 },
];
const DOOR_KEY_W = 0.27;
const DOOR_KEY_H = 0.135;
const FLOOR_KEY_ROWS: string[][] = [["10", "11", "12"], ["7", "8", "9"], ["4", "5", "6"], ["1", "2", "3"], ["B1"]];

function WallPanel({ litFloor, lit }: { litFloor: string | null; lit: DoorKey | null }) {
  return (
    <group position={[PANEL_X, 0, PANEL_Z]}>
      <mesh position={[0, 1.315, 0]}>
        <boxGeometry args={[0.32, 0.78, 0.012]} />
        <meshStandardMaterial color="#24272a" metalness={0.6} roughness={0.35} />
      </mesh>
      {FLOOR_KEY_ROWS.map((row, r) =>
        row.filter((f) => (FLOORS as readonly string[]).includes(f)).map((f, c) => (
          <mesh key={f} position={[(c - (row.length - 1) / 2) * 0.092, 1.655 - r * 0.08, 0.009]}>
            <circleGeometry args={[0.034, 24]} />
            <meshBasicMaterial map={floorKeyTex(f, f === litFloor)} toneMapped={false} />
          </mesh>
        )),
      )}
      {DOOR_KEYS.map(({ k, y }) => (
        <group key={k} position={[0, y, lit === k ? 0.002 : 0.012]} scale={lit === k ? 0.95 : 1}>
          <mesh>
            <boxGeometry args={[DOOR_KEY_W, DOOR_KEY_H, 0.016]} />
            <meshStandardMaterial color="#6f757b" metalness={0.8} roughness={0.3} />
          </mesh>
          <mesh position={[0, 0, 0.0085]}>
            <planeGeometry args={[DOOR_KEY_W - 0.012, DOOR_KEY_H - 0.012]} />
            <meshBasicMaterial map={doorKeyTex(k, lit === k)} toneMapped={false} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/**
 * Where the wall's door buttons land in the picture, in % (fixed camera, fixed 6:5 frame). Real DOM
 * hit areas over the canvas instead of raycasting: the fullscreen mode scales the page with CSS
 * zoom, which throws canvas pointer coordinates off.
 */
const DOOR_KEY_BOXES = (() => {
  const cam = new THREE.PerspectiveCamera(FOV, 6 / 5, 0.05, 60);
  cam.position.set(...CAM);
  cam.lookAt(...LOOK);
  cam.updateMatrixWorld();
  return DOOR_KEYS.map(({ k, y }) => {
    const a = new THREE.Vector3(PANEL_X - 0.16, y + 0.08, PANEL_Z).project(cam);
    const b = new THREE.Vector3(PANEL_X + 0.16, y - 0.08, PANEL_Z).project(cam);
    const pct = (n: number) => `${(n * 50).toFixed(2)}%`;
    return { k, box: { left: pct(a.x + 1), top: pct(1 - a.y), width: pct(b.x - a.x), height: pct(a.y - b.y) } };
  });
})();

function Car({ doorOpen, floorLabel, floorDir, litFloor, lit, blinkRef }: { doorOpen: boolean; floorLabel: string; floorDir: LiftDir; litFloor: string | null; lit: DoorKey | null; blinkRef: NumRef }) {
  const steel = useMemo(() => {
    const t = brushed();
    return new THREE.MeshStandardMaterial({ map: t, metalness: 0.5, roughness: 0.5, color: "#5a5e62" });
  }, []);
  const doorSteel = useMemo(() => new THREE.MeshStandardMaterial({ map: brushed(), metalness: 0.95, roughness: 0.26, color: "#d2d6da" }), []);
  const left = useRef<THREE.Mesh>(null);
  const right = useRef<THREE.Mesh>(null);
  const open = useRef(0);
  const carLight = useRef<THREE.PointLight>(null);
  const carPanel = useRef<THREE.MeshStandardMaterial>(null);
  useFrame(({ clock }, dt) => tickCar({ left: left.current, right: right.current, light: carLight.current, panel: carPanel.current, open }, doorOpen, clock.elapsedTime, dt, blinkRef.current));
  const sideW = (CAR_W - OPEN_W) / 2;
  return (
    <group>
      {/* car floor */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.001, CAR_D / 2]}>
        <planeGeometry args={[CAR_W, CAR_D]} />
        <meshStandardMaterial color="#2a2826" roughness={0.75} map={photo("worn_tile_floor_diff", 1.2, 1.8, true)} />
      </mesh>
      {/* threshold */}
      <mesh position={[0, 0.006, 0.02]}>
        <boxGeometry args={[OPEN_W + 0.1, 0.012, 0.1]} />
        <meshStandardMaterial color="#8d8f90" metalness={0.9} roughness={0.35} />
      </mesh>
      {/* side walls */}
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[(s * CAR_W) / 2, CAR_H / 2, CAR_D / 2]} rotation-y={-s * (Math.PI / 2)} material={steel}>
            <planeGeometry args={[CAR_D, CAR_H]} />
          </mesh>
          {/* handrail */}
          <mesh position={[s * (CAR_W / 2 - 0.05), 0.92, CAR_D / 2 + 0.2]} rotation-x={Math.PI / 2}>
            <cylinderGeometry args={[0.018, 0.018, CAR_D - 0.6, 12]} />
            <meshStandardMaterial color="#8a8e92" metalness={0.8} roughness={0.35} />
          </mesh>
          {/* front wall panels beside the opening */}
          <mesh position={[s * (OPEN_W / 2 + sideW / 2), CAR_H / 2, 0]} material={steel}>
            <boxGeometry args={[sideW, CAR_H, 0.06]} />
          </mesh>
        </group>
      ))}
      {/* header above the opening + floor indicator */}
      <mesh position={[0, OPEN_H + (CAR_H - OPEN_H) / 2, 0]} material={steel}>
        <boxGeometry args={[OPEN_W, CAR_H - OPEN_H, 0.06]} />
      </mesh>
      <mesh position={[0, OPEN_H + 0.12, 0.035]}>
        <planeGeometry args={[0.22, 0.11]} />
        <meshBasicMaterial map={ledTex(floorLabel, floorDir)} toneMapped={false} />
      </mesh>
      <WallPanel litFloor={litFloor} lit={lit} />
      {/* the doors (just outside the front wall, they slide behind it) */}
      <mesh ref={left} position={[-OPEN_W / 4, OPEN_H / 2, -0.045]} material={doorSteel}>
        <boxGeometry args={[OPEN_W / 2 + 0.01, OPEN_H, 0.03]} />
      </mesh>
      <mesh ref={right} position={[OPEN_W / 4, OPEN_H / 2, -0.045]} material={doorSteel}>
        <boxGeometry args={[OPEN_W / 2 + 0.01, OPEN_H, 0.03]} />
      </mesh>
      {/* landing wall around the car opening, seen through the gap at the edges */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (OPEN_W / 2 + 0.35), CH / 2, -0.075]}>
          <boxGeometry args={[0.7, CH, 0.02]} />
          <meshStandardMaterial color="#5c5a55" roughness={0.7} />
        </mesh>
      ))}
      {/* ceiling + light */}
      <mesh rotation-x={Math.PI / 2} position={[0, CAR_H, CAR_D / 2]}>
        <planeGeometry args={[CAR_W, CAR_D]} />
        <meshStandardMaterial color="#26282a" metalness={0.5} roughness={0.5} />
      </mesh>
      <mesh rotation-x={Math.PI / 2} position={[0, CAR_H - 0.005, 1.2]}>
        <planeGeometry args={[1.0, 0.5]} />
        <meshStandardMaterial ref={carPanel} color="#111" emissive="#fff4e2" emissiveIntensity={1.6} />
      </mesh>
      <pointLight ref={carLight} position={[0, CAR_H - 0.3, 1.1]} color="#fff1dc" distance={5} decay={1.6} />
    </group>
  );
}

// ───────────────────────── camera, flashlight, snapshots ─────────────────────────

function tickRig(camera: THREE.Camera, spot: THREE.SpotLight | null, target: THREE.Object3D, scene: THREE.Scene, t: number, flash: boolean, doorOpen: boolean, dark: boolean, head: FigureHead, look: THREE.Vector3, aim: THREE.Vector3, tmp: THREE.Vector3) {
  // the operator's breathing / unease
  camera.position.set(CAM[0] + Math.sin(t * 0.37) * 0.012, CAM[1] + Math.sin(t * 0.9) * 0.006, CAM[2]);
  camera.lookAt(look.x + Math.sin(t * 0.23) * 0.05, look.y, look.z);
  if (!target.parent) scene.add(target);
  const want = head.pos.z < -0.2 ? head.pos : aim;
  tmp.copy(want).setY(Math.min(want.y, 1.6) - 0.25);
  target.position.lerp(tmp, 0.15);
  if (spot) {
    // held out at the doors (inside the car the cone would just flare on the panels)
    spot.position.set(0.12, 1.42, 0.35);
    spot.target = target;
    spot.intensity = flash && doorOpen ? (dark ? 22 : 13) * (0.94 + Math.sin(t * 40) * 0.02) : 0;
  }
}

function Rig({ flash, doorOpen, headRef, dark }: { flash: boolean; doorOpen: boolean; headRef: MutableRefObject<FigureHead>; dark: boolean }) {
  const spot = useRef<THREE.SpotLight>(null);
  const target = useMemo(() => new THREE.Object3D(), []);
  const look = useMemo(() => new THREE.Vector3(...LOOK), []);
  const aim = useMemo(() => new THREE.Vector3(0, 1.2, -6), []);
  const tmp = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ clock, scene, camera }) => tickRig(camera, spot.current, target, scene, clock.elapsedTime, flash, doorOpen, dark, headRef.current, look, aim, tmp));
  return <spotLight ref={spot} angle={0.3} penumbra={0.6} distance={30} decay={1.1} color="#fff6e0" />;
}

interface ShotState {
  key: string;
  size: number;
  tries: number;
}

function trySnapshot(b: ShotState, pKey: string, head: FigureHead, camera: THREE.Camera, el: HTMLCanvasElement, v: THREE.Vector3, w: THREE.Vector3, onSnapshot: (k: string, url: string) => void) {
  if (b.key !== pKey) {
    b.key = pKey;
    b.size = 0;
    b.tries = 0;
  }
  // shoot when it has come up to the doors, or right after the call
  if (!head.pose || b.tries > 3) return;
  v.copy(head.pos).project(camera);
  w.copy(head.pos).setY(head.pos.y - 0.55).project(camera);
  const px = ((v.x + 1) / 2) * el.width;
  const py = ((1 - v.y) / 2) * el.height;
  const span = Math.abs((w.y - v.y) / 2) * el.height * 2.1;
  if (span < b.size * 1.15 || span < 24) return;
  b.size = span;
  b.tries++;
  const c = document.createElement("canvas");
  c.width = c.height = 160;
  const ctx = c.getContext("2d");
  if (!ctx) return;
  try {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 160, 160);
    ctx.drawImage(el, px - span / 2, py - span * 0.32, span, span, 0, 0, 160, 160);
    onSnapshot(pKey, c.toDataURL("image/jpeg", 0.82));
  } catch {
    // a lost context: no picture this time
  }
}

function Snapshotter({ headRef, pKey, onSnapshot }: { headRef: MutableRefObject<FigureHead>; pKey: string; onSnapshot?: (k: string, url: string) => void }) {
  const best = useRef<ShotState>({ key: "", size: 0, tries: 0 });
  const v = useMemo(() => new THREE.Vector3(), []);
  const w = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ gl, camera }) => {
    if (onSnapshot && pKey) trySnapshot(best.current, pKey, headRef.current, camera, gl.domElement, v, w, onSnapshot);
  });
  return null;
}

function Lightning({ lightsRef, on }: { lightsRef: MutableRefObject<LightState>; on: boolean }) {
  const dir = useRef<THREE.DirectionalLight>(null);
  const next = useRef(0);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const L = lightsRef.current;
    if (!on) {
      L.lightning = 0;
      if (dir.current) dir.current.intensity = 0;
      return;
    }
    if (t > next.current) next.current = t + 6 + Math.random() * 9;
    const k = next.current - t;
    // two quick flashes just before each scheduled time
    const f = k < 0.1 ? 1 : k > 0.18 && k < 0.24 ? 0.6 : 0;
    L.lightning += (f - L.lightning) * 0.6;
    // a cold flicker at the far window, not a white-out of the whole hall
    if (dir.current) dir.current.intensity = L.lightning * 1.1;
  });
  return <directionalLight ref={dir} position={[0, 2, -30]} color="#c8d8ff" />;
}

function SceneContents(props: ElevatorScene3DProps) {
  const { night, flash, floorLabel, onSnapshot, p, pKey, mode } = props;
  const lightsRef = useRef<LightState>({ lightning: 0 });
  const blinkRef = useRef(0);
  const headRef = useRef<FigureHead>({ pos: new THREE.Vector3(0, 1.5, -12), pose: false });
  const evRef = useRef<Ev>(null);
  const evKey = props.event?.key ?? 0;
  const evKind = props.event?.kind ?? null;
  useEffect(() => {
    evRef.current = evKind ? { kind: evKind, key: evKey, t0: performance.now() / 1000 } : null;
  }, [evKey, evKind]);

  const fogColor = night.dark ? "#020203" : "#07080a";
  return (
    <>
      <color attach="background" args={[fogColor]} />
      <fogExp2 attach="fog" args={[fogColor, night.dark ? 0.085 : 0.062]} />
      <StudioEnvironment intensity={night.dark ? 0.03 : 0.07} />
      <ambientLight intensity={night.dark ? 0.015 : 0.05} color="#9fb0c8" />
      <hemisphereLight args={["#8090a8", "#1a1612", night.dark ? 0.02 : 0.08]} />
      <Hall night={night} lightsRef={lightsRef} blinkRef={blinkRef} evRef={evRef} />
      <Car doorOpen={props.doorOpen} floorLabel={floorLabel} floorDir={props.floorDir ?? null} litFloor={props.litFloor ?? null} lit={props.doors?.lit ?? null} blinkRef={blinkRef} />
      <Lightning lightsRef={lightsRef} on={night.rain} />
      <Rig flash={flash} doorOpen={props.doorOpen} headRef={headRef} dark={night.dark} />
      {p && <PassengerFigure key={pKey} p={p} seconds={night.seconds} mode={mode} blinkRef={blinkRef} headRef={headRef} />}
      {props.next && props.nextKey && props.nextKey !== pKey && <PassengerFigure key={props.nextKey} p={props.next} seconds={night.seconds} mode="walk" blinkRef={blinkRef} hidden />}
      <Snapshotter headRef={headRef} pKey={p ? pKey : ""} onSnapshot={onSnapshot} />
      {!props.lowDetail && <PostFx bloom={0.42} ao={false} />}
    </>
  );
}

const GRAIN =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .5  0 0 0 0 .5  0 0 0 0 .5  0 0 0 .55 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")";

export default function ElevatorScene3D(props: ElevatorScene3DProps) {
  const low = !!props.lowDetail;
  return (
    <div className="relative w-full select-none overflow-hidden bg-black" style={{ aspectRatio: "6 / 5" }} role="img" aria-label="엘리베이터 안에서 본 복도">
      <Canvas
        onCreated={fastShaders}
        dpr={low ? 1 : [1, 1.6]}
        gl={{ antialias: !low, powerPreference: "high-performance", preserveDrawingBuffer: true }}
        camera={{ fov: FOV, position: CAM, near: 0.05, far: 60 }}
      >
        <AdaptiveResolution max={1.6} />
        <SceneContents {...props} />
      </Canvas>
      {/* film grain + breath on the glass */}
      <div className="pointer-events-none absolute inset-0 opacity-[0.16] mix-blend-overlay" style={{ backgroundImage: GRAIN }} />
      {props.event?.kind === "breath" && (
        <div key={props.event.key} className="he3-breath pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse 45% 32% at 50% 62%, rgba(200,210,220,.3), rgba(200,210,220,.1) 55%, transparent 75%)" }} />
      )}
      <style>{`@keyframes he3-breath { 0% { opacity: 0 } 20% { opacity: 1 } 70% { opacity: .8 } 100% { opacity: 0 } } .he3-breath { animation: he3-breath 1.6s ease-out forwards; }`}</style>
      {/* the wall's ◀▶ / ▶◀ buttons (the labelled, focusable pair is on the panel below) */}
      {props.doors &&
        DOOR_KEY_BOXES.map(({ k, box }) => (
          <button
            key={k}
            type="button"
            aria-hidden
            tabIndex={-1}
            data-wall-key={k}
            disabled={k === "open" ? !props.doors!.canOpen : !props.doors!.canClose}
            {...pressHandlers(() => props.doors!.onPress(k))}
            className="absolute z-10 cursor-pointer touch-manipulation select-none rounded-md border-0 bg-transparent p-0 enabled:hover:bg-white/15 enabled:hover:ring-2 enabled:hover:ring-white/60 disabled:cursor-default"
            style={box}
          />
        ))}
      {props.children}
    </div>
  );
}
