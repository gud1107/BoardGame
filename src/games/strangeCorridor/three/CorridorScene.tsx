"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { AdaptiveResolution, PostFx, StudioEnvironment } from "@/games/shared/three/sceneFx";
import { resolveLook } from "@/games/shared/three/SeatedPerson";
import VrmBody, { addCrouch, addWalk, setBone, BODY } from "@/games/shared/three/VrmBody";
import { useMyCharacter } from "@/lib/character/myCharacter";
import { emojiTexture, FONTS, paintedTexture } from "@/games/shared/three/tableKit";
import { getStrangeCorridorSound } from "../strangeCorridorSound";
import { CLASSIC_HALL, CORRIDOR_H, floorOf, KIND_LABEL, THEME_INFO, type CorridorTheme, type EscapeMove, type Hall, type ShownProp } from "../engine";
import {
  brushedTexture,
  ceilingTexture,
  clockTexture,
  exitSignTexture,
  FLOOR_TILE_M,
  floorSignTexture,
  floorTexture,
  louverTexture,
  nightCityTexture,
  paintingTexture,
  plateTexture,
  posterTexture,
  stainTexture,
  vendingTexture,
  wainscotTexture,
  WALL_TILE_M,
  wallTexture,
  woodTexture,
} from "./corridorTextures";
import { fastShaders } from "@/games/shared/three/glSetup";

/**
 * 이상한 복도 3D (rulebook §7). A night corridor inside one of four real-world
 * buildings (office / hospital ward / school / hotel — picked from the seed):
 * textured floors, painted walls, T-bar ceilings, recessed lights, framed doors
 * with number plates, an elevator lobby behind you and a city outside the end
 * window. The player walks it like 변신 숨바꼭질: the look follows the input with
 * an exponential ease, the camera pivot trails the body, Space jumps, right-click
 * locks the mouse (left-click then picks whatever the crosshair is on), the wheel
 * zooms, tapping the floor walks there, R turns around. 👁️ switches to
 * first-person eyes. Every prop is tappable — a missing prop leaves an
 * invisible hit box where it used to be. Lint: per-frame camera / light
 * mutation lives in plain functions outside components.
 *
 * World: x across (left wall −W/2), y up, z = −distance down the hall.
 */

export interface CorridorSceneProps {
  props: ShownProp[];
  selectedId: string | null;
  /** Revealed answer (prop id) to outline in red, or null. */
  revealId: string | null;
  /** Changes when a new walk starts — the player goes back to the entrance. */
  resetKey: string;
  /** 0..1 how deep into the game — the hall gets darker and flickers more. */
  dread: number;
  lowDetail: boolean;
  onPick: ((id: string) => void) | null;
  /** Viewer's seat — picks the default look when no profile character is set. */
  seat: number;
  /** Which building this game's corridor is in. */
  theme: CorridorTheme;
  /** Floor plan (classic 14×3.2 m; 탈출 모드 is bigger). */
  hall?: Hall;
  /** 🏃 탈출 모드: the doors you can walk through, and what happens when you do. */
  escape?: EscapeSceneProps;
}

export interface EscapeSceneProps {
  /** Moves open now (a closed doorway is drawn shut). */
  open: EscapeMove[];
  /** Walked through a doorway. Fires once per corridor (resetKey re-arms it). */
  onExit: (m: EscapeMove) => void;
  /** Exit sign number, or null in a 기준 복도. */
  sign: number | null;
  /** Labels over the end-wall doors. */
  upLabel: string;
  downLabel: string;
  /** Basement: lights low, a torch in your hand. */
  dark: boolean;
  /** The floor sign by the entrance (e.g. "B1"). */
  floorLabel: string;
}
const START_Z = 0.6;
const BODY_R = 0.28;
const WALK_SPEED = 1.9;
const RUN_SPEED = 3.4;
const JUMP_V = 4.4;
const GRAVITY = 14;
/** The wall behind the entrance (an elevator lobby so the 3rd-person camera fits behind you). */
const BACK_Z = 2.8;
/** Head-bone height of the player's VRM. */
const HEAD_Y = 1.42;
const EYE_Y = HEAD_Y + 0.14;
const CAM_DIST = 2.5;
const CAM_SHOULDER = 0.48;
const CAM_PAD = 0.14;
const LOOK_X = 0.0032;
const LOOK_Y = 0.0026;
/** How fast A/D (or the stick pushed sideways) swings the view toward where you're stepping, rad/s. */
const STRAFE_TURN = 1.5;
/** Touch motion (s): the arm reaches out, the pick lands at REACH_HIT, then the arm comes back. */
const REACH_HIT = 0.36;
const REACH_HOLD = 0.62;
const REACH_END = 0.95;
/** Shoulder height of the player's VRM (where the reaching arm starts). */
const SHOULDER_Y = 1.3;

export type CorridorCam = "third" | "first";
const CAM_KEY = "strange-corridor:cam";

/* ── per-building look ─────────────────────────────────────────────── */

interface ThemeLook {
  /** Colour of the fluorescent / LED light. */
  light: string;
  lightPower: number;
  fog: string;
  ambient: string;
  floorRough: number;
  /** Baseboard / skirting colour. */
  skirting: string;
  casing: string;
  casingMetal: number;
  handle: string;
  plate: "metal" | "brass" | "school" | "white";
  /** Height of the lower-wall finish (0 = none). */
  wainscot: number;
}

const LOOKS: Record<CorridorTheme, ThemeLook> = {
  office: { light: "#eef3ff", lightPower: 1, fog: "#06070a", ambient: "#dbe4f5", floorRough: 0.95, skirting: "#5b6068", casing: "#8b9097", casingMetal: 0.55, handle: "#c4c8cc", plate: "metal", wainscot: 0 },
  hospital: { light: "#f2fbff", lightPower: 1.08, fog: "#050807", ambient: "#dff5ee", floorRough: 0.22, skirting: "#7aa293", casing: "#e2e8e5", casingMetal: 0.1, handle: "#c9cdd1", plate: "white", wainscot: 0.2 },
  school: { light: "#f3ffe6", lightPower: 0.95, fog: "#070806", ambient: "#eef7d8", floorRough: 0.3, skirting: "#3b2a1c", casing: "#5a3a22", casingMetal: 0, handle: "#b8bcc0", plate: "school", wainscot: 1.0 },
  hotel: { light: "#ffd39a", lightPower: 0.82, fog: "#0a0604", ambient: "#ffe2bd", floorRough: 0.98, skirting: "#24160d", casing: "#2b1b12", casingMetal: 0, handle: "#caa255", plate: "brass", wainscot: 0.9 },
};

/** Layout default colours — an untouched prop takes the building's own finish instead. */
const LAMP_DEFAULT = "#f0fdf4";
const CLOCK_DEFAULT = "#e7e5e4";
const WINDOW_DEFAULT = "#1e293b";

/** Where a prop sits and which way it faces. */
function placement(p: ShownProp, hall: Hall): { pos: [number, number, number]; rotY: number; rotX: number } {
  const W2 = hall.w / 2;
  const z = -p.z;
  if (p.side === "L") return { pos: [-W2 + 0.04, p.y, z], rotY: Math.PI / 2, rotX: 0 };
  if (p.side === "R") return { pos: [W2 - 0.04, p.y, z], rotY: -Math.PI / 2, rotX: 0 };
  if (p.side === "E") return { pos: [p.kind === "figure" ? 0.4 : 0, p.y, p.kind === "figure" ? z : -hall.len + 0.04], rotY: 0, rotX: 0 };
  if (p.side === "C") return { pos: [0, p.y, z], rotY: 0, rotX: Math.PI / 2 };
  return { pos: [0.3, 0.006, z], rotY: 0, rotX: -Math.PI / 2 };
}

function Pic({ icon, w, h, z = 0.03 }: { icon: string; w: number; h: number; z?: number }) {
  if (!icon) return null;
  const s = Math.min(w, h);
  return (
    <mesh position={[0, 0, z]}>
      <planeGeometry args={[s, s]} />
      <meshBasicMaterial map={emojiTexture(icon)} transparent toneMapped={false} />
    </mesh>
  );
}

/** Plain painted text (wall signs). */
function textTexture(text: string, fg: string, bg = "") {
  return paintedTexture(`corridor-text:${text}:${fg}:${bg}`, 256, 64, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    if (bg) {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.fillStyle = fg;
    ctx.font = `800 40px ${FONTS.text}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, w / 2, h / 2 + 2, w - 12);
  });
}

/** A thin box — the building block of frames, rails and trims. */
function Slab({ size, pos, color, rough = 0.6, metal = 0, map, rot }: { size: [number, number, number]; pos: [number, number, number]; color: string; rough?: number; metal?: number; map?: THREE.Texture; rot?: [number, number, number] }) {
  return (
    <mesh position={pos} rotation={rot}>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={rough} metalness={metal} map={map} />
    </mesh>
  );
}

/* ── props ─────────────────────────────────────────────────────────── */

function Door({ p, theme }: { p: ShownProp; theme: CorridorTheme }) {
  const L = LOOKS[theme];
  const c = p.color;
  const w = p.w;
  const h = p.h;
  const wood = theme !== "hospital" ? woodTexture() : undefined;
  const post = 0.07;
  const metal = { color: L.handle, metalness: 0.85, roughness: 0.28 };
  return (
    <group>
      {/* casing */}
      <Slab size={[post, h + post, 0.06]} pos={[-w / 2 - post / 2 + 0.02, post / 2, 0.03]} color={L.casing} metal={L.casingMetal} rough={0.45} />
      <Slab size={[post, h + post, 0.06]} pos={[w / 2 + post / 2 - 0.02, post / 2, 0.03]} color={L.casing} metal={L.casingMetal} rough={0.45} />
      <Slab size={[w + post * 2 - 0.04, post, 0.06]} pos={[0, h / 2 + post / 2, 0.03]} color={L.casing} metal={L.casingMetal} rough={0.45} />
      {/* leaf */}
      <mesh position={[0, -0.01, 0.025]}>
        <boxGeometry args={[w - 0.04, h - 0.02, 0.045]} />
        <meshStandardMaterial color={c} roughness={theme === "hospital" ? 0.42 : 0.55} map={wood} />
      </mesh>
      {theme === "office" && <Glass w={0.14} h={0.95} pos={[-0.26, 0.2, 0.05]} frame={L.casing} />}
      {theme === "hospital" && (
        <>
          <Glass w={0.36} h={0.5} pos={[0, 0.38, 0.05]} frame="#cbd5d1" wired />
          <mesh position={[0, -h / 2 + 0.16, 0.049]}>
            <planeGeometry args={[w - 0.1, 0.26]} />
            <meshStandardMaterial map={brushedTexture()} metalness={0.8} roughness={0.35} />
          </mesh>
        </>
      )}
      {theme === "school" &&
        [0, 1].map((r) =>
          [0, 1, 2].map((k) => <Glass key={`${r}-${k}`} w={0.25} h={0.3} pos={[-0.29 + k * 0.29, 0.62 - r * 0.34, 0.05]} frame={L.casing} />),
        )}
      {theme === "hotel" && (
        <>
          {[0.42, -0.42].map((y) => (
            <group key={y} position={[0, y, 0.05]}>
              <Slab size={[w - 0.28, 0.7, 0.012]} pos={[0, 0, 0]} color={c} rough={0.5} map={wood} />
              <Slab size={[w - 0.22, 0.03, 0.02]} pos={[0, 0.37, 0]} color="#1a0f08" />
              <Slab size={[w - 0.22, 0.03, 0.02]} pos={[0, -0.37, 0]} color="#1a0f08" />
            </group>
          ))}
          <mesh position={[0, 0.5, 0.05]} rotation-x={Math.PI / 2}>
            <cylinderGeometry args={[0.012, 0.012, 0.01, 12]} />
            <meshStandardMaterial {...metal} />
          </mesh>
          {/* card lock */}
          <Slab size={[0.07, 0.16, 0.025]} pos={[0.36, 0.1, 0.06]} color="#1f2937" rough={0.3} />
          <mesh position={[0.36, 0.15, 0.074]}>
            <circleGeometry args={[0.006, 8]} />
            <meshBasicMaterial color="#22c55e" toneMapped={false} />
          </mesh>
        </>
      )}
      {/* lever handle */}
      <mesh position={[0.37, -0.05, 0.06]} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[0.028, 0.028, 0.02, 16]} />
        <meshStandardMaterial {...metal} />
      </mesh>
      <mesh position={[0.31, -0.05, 0.1]} rotation-z={Math.PI / 2}>
        <capsuleGeometry args={[0.012, 0.12, 4, 8]} />
        <meshStandardMaterial {...metal} />
      </mesh>
      {/* number plate */}
      {p.label && (
        <mesh position={[0, theme === "hotel" ? 0.02 : 0.78, 0.052]}>
          <planeGeometry args={[0.3, 0.11]} />
          <meshStandardMaterial map={plateTexture(p.label, L.plate)} roughness={0.35} metalness={L.plate === "brass" ? 0.6 : 0.2} />
        </mesh>
      )}
      {/* school: a class sign sticking out over the door, readable from down the hall */}
      {theme === "school" && p.label && (
        <group position={[0, h / 2 + 0.2, 0.2]} rotation-y={Math.PI / 2}>
          <mesh>
            <boxGeometry args={[0.36, 0.13, 0.015]} />
            <meshStandardMaterial color="#f8fafc" />
          </mesh>
          {[0.0081, -0.0081].map((z) => (
            <mesh key={z} position={[0, 0, z]} rotation-y={z < 0 ? Math.PI : 0}>
              <planeGeometry args={[0.35, 0.12]} />
              <meshBasicMaterial map={plateTexture(p.label!, "school")} toneMapped={false} />
            </mesh>
          ))}
          <Slab size={[0.02, 0.02, 0.2]} pos={[0, 0.07, 0]} color="#64748b" rot={[0, Math.PI / 2, 0]} />
        </group>
      )}
    </group>
  );
}

function Glass({ w, h, pos, frame, wired }: { w: number; h: number; pos: [number, number, number]; frame: string; wired?: boolean }) {
  return (
    <group position={pos}>
      <Slab size={[w + 0.04, h + 0.04, 0.012]} pos={[0, 0, -0.004]} color={frame} rough={0.5} />
      <mesh position={[0, 0, 0.004]}>
        <planeGeometry args={[w, h]} />
        <meshStandardMaterial color="#0a1216" roughness={0.04} metalness={0.6} map={wired ? wiredGlass() : undefined} />
      </mesh>
    </group>
  );
}

function wiredGlass() {
  return paintedTexture("corridor-wired-glass", 64, 64, (ctx, w, h) => {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(110,120,130,0.9)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= w; i += 12) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, h);
      ctx.moveTo(0, i);
      ctx.lineTo(w, i);
      ctx.stroke();
    }
  });
}

function Painting({ p }: { p: ShownProp }) {
  const gold = p.color === "#a16207";
  const fw = 0.07;
  const mat = { color: gold ? "#b48a3a" : p.color, roughness: gold ? 0.32 : 0.5, metalness: gold ? 0.75 : 0.1 };
  return (
    <group>
      {[
        [0, p.h / 2 - fw / 2, p.w, fw],
        [0, -p.h / 2 + fw / 2, p.w, fw],
        [-p.w / 2 + fw / 2, 0, fw, p.h],
        [p.w / 2 - fw / 2, 0, fw, p.h],
      ].map(([x, y, w, h], i) => (
        <mesh key={i} position={[x, y, 0.035]}>
          <boxGeometry args={[w, h, 0.05]} />
          <meshStandardMaterial {...mat} />
        </mesh>
      ))}
      <mesh position={[0, 0, 0.015]}>
        <planeGeometry args={[p.w - fw, p.h - fw]} />
        <meshStandardMaterial color="#efe9dc" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0, 0.02]}>
        <planeGeometry args={[p.w - fw - 0.1, p.h - fw - 0.08]} />
        <meshStandardMaterial map={paintingTexture(p.icon)} roughness={0.45} />
      </mesh>
    </group>
  );
}

function Clock({ p }: { p: ShownProp }) {
  const r = p.w / 2;
  const rim = p.color === CLOCK_DEFAULT ? "#2a2a2c" : p.color;
  return (
    <group>
      <mesh position={[0, 0, 0.025]} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[r, r, 0.05, 40]} />
        <meshStandardMaterial color={rim} roughness={0.35} />
      </mesh>
      <mesh position={[0, 0, 0.0505]}>
        <circleGeometry args={[r - 0.025, 40]} />
        <meshStandardMaterial map={clockTexture(p.icon)} roughness={0.6} />
      </mesh>
      <mesh position={[0, 0, 0.055]}>
        <circleGeometry args={[r - 0.02, 40]} />
        <meshStandardMaterial color="#ffffff" transparent opacity={0.12} roughness={0.03} metalness={0.2} depthWrite={false} />
      </mesh>
    </group>
  );
}

function Extinguisher({ p }: { p: ShownProp }) {
  const c = p.color;
  return (
    <group position={[0, 0, 0.12]}>
      <mesh position={[0, -0.06, 0]}>
        <cylinderGeometry args={[0.085, 0.085, 0.46, 24]} />
        <meshStandardMaterial color={c} roughness={0.28} metalness={0.15} />
      </mesh>
      <mesh position={[0, 0.17, 0]} scale={[1, 0.55, 1]}>
        <sphereGeometry args={[0.085, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color={c} roughness={0.28} metalness={0.15} />
      </mesh>
      {/* label band */}
      <mesh position={[0, -0.04, 0]}>
        <cylinderGeometry args={[0.0865, 0.0865, 0.16, 24, 1, true, -0.9, 1.8]} />
        <meshStandardMaterial color="#f5f5f4" roughness={0.6} />
      </mesh>
      <Slab size={[0.05, 0.07, 0.05]} pos={[0, 0.24, 0]} color="#1c1c1c" rough={0.4} metal={0.5} />
      <Slab size={[0.16, 0.02, 0.03]} pos={[0.04, 0.29, 0]} color="#2b2b2b" rough={0.4} metal={0.6} rot={[0, 0, -0.15]} />
      <mesh position={[-0.035, 0.23, 0.03]} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[0.02, 0.02, 0.012, 14]} />
        <meshStandardMaterial color="#e5e5e5" metalness={0.6} roughness={0.3} />
      </mesh>
      {/* hose */}
      <mesh position={[0.07, 0.03, 0.04]} rotation-z={0.15}>
        <torusGeometry args={[0.16, 0.011, 6, 18, Math.PI * 0.9]} />
        <meshStandardMaterial color="#111" roughness={0.7} />
      </mesh>
      {/* floor stand */}
      <mesh position={[0, -0.34, 0]}>
        <cylinderGeometry args={[0.12, 0.13, 0.05, 20]} />
        <meshStandardMaterial color="#3f3f46" roughness={0.6} metalness={0.4} />
      </mesh>
      {/* 소화기 sign on the wall */}
      <group position={[0, 0.62, -0.115]}>
        <mesh>
          <planeGeometry args={[0.36, 0.1]} />
          <meshBasicMaterial map={textTexture("소화기", "#ffffff", "#c81e1e")} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

const LEAVES = Array.from({ length: 11 }, (_, i) => {
  const a = (i / 11) * Math.PI * 2 + (i % 3) * 0.4;
  return { a, tilt: 0.12 + ((i * 37) % 10) / 40, len: 0.32 + ((i * 53) % 10) / 40 };
});

function Plant({ p }: { p: ShownProp }) {
  return (
    <group position={[0, 0, 0.3]}>
      <mesh position={[0, -0.24, 0]}>
        <cylinderGeometry args={[0.19, 0.14, 0.42, 28]} />
        <meshStandardMaterial color="#e8e2d6" roughness={0.35} />
      </mesh>
      <mesh position={[0, -0.03, 0]} rotation-x={Math.PI / 2}>
        <torusGeometry args={[0.185, 0.012, 8, 28]} />
        <meshStandardMaterial color="#d6cfc1" roughness={0.35} />
      </mesh>
      <mesh position={[0, -0.04, 0]} rotation-x={-Math.PI / 2}>
        <circleGeometry args={[0.18, 24]} />
        <meshStandardMaterial color="#2b1d12" roughness={1} />
      </mesh>
      {LEAVES.map((l, i) => (
        <group key={i} position={[0, -0.04, 0]} rotation={[Math.sin(l.a) * l.tilt, 0, Math.cos(l.a) * l.tilt]}>
          <mesh position={[0, l.len, 0]} rotation-y={l.a} scale={[0.055, l.len, 0.012]}>
            <sphereGeometry args={[1, 10, 8]} />
            <meshStandardMaterial color={p.color} roughness={0.55} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function Vending({ p }: { p: ShownProp }) {
  const w = p.w;
  const h = p.h;
  return (
    <group position={[0, 0, 0.35]}>
      <mesh>
        <boxGeometry args={[w, h, 0.7]} />
        <meshStandardMaterial color={p.color} roughness={0.3} metalness={0.35} />
      </mesh>
      {/* lit product window */}
      <mesh position={[-0.1, 0.22, 0.351]}>
        <planeGeometry args={[0.6, 1.08]} />
        <meshBasicMaterial map={vendingTexture()} color="#e6eef3" toneMapped={false} />
      </mesh>
      <mesh position={[-0.1, 0.22, 0.356]}>
        <planeGeometry args={[0.62, 1.1]} />
        <meshStandardMaterial color="#ffffff" transparent opacity={0.1} roughness={0.02} metalness={0.3} depthWrite={false} />
      </mesh>
      {/* header band */}
      <mesh position={[0, h / 2 - 0.11, 0.352]}>
        <planeGeometry args={[w - 0.06, 0.16]} />
        <meshBasicMaterial color="#f8fafc" toneMapped={false} />
      </mesh>
      <group position={[-0.25, h / 2 - 0.11, 0.354]}>
        <Pic icon={p.icon} w={0.14} h={0.14} z={0} />
      </group>
      <mesh position={[0.08, h / 2 - 0.11, 0.354]}>
        <planeGeometry args={[0.44, 0.11]} />
        <meshBasicMaterial map={textTexture("COLD DRINKS", "#0f172a")} transparent toneMapped={false} />
      </mesh>
      {/* control column */}
      <mesh position={[0.32, 0.22, 0.352]}>
        <planeGeometry args={[0.18, 1.08]} />
        <meshStandardMaterial color="#1f2937" roughness={0.4} />
      </mesh>
      {Array.from({ length: 6 }, (_, i) => (
        <mesh key={i} position={[0.32, 0.6 - i * 0.07, 0.356]}>
          <planeGeometry args={[0.1, 0.04]} />
          <meshBasicMaterial color={i === 2 ? "#22c55e" : "#e2e8f0"} toneMapped={false} />
        </mesh>
      ))}
      <mesh position={[0.32, 0.05, 0.356]}>
        <planeGeometry args={[0.1, 0.06]} />
        <meshBasicMaterial color="#ef4444" toneMapped={false} />
      </mesh>
      <Slab size={[0.02, 0.07, 0.01]} pos={[0.32, -0.08, 0.356]} color="#9ca3af" metal={0.8} rough={0.3} />
      {/* dispensing bay */}
      <mesh position={[-0.05, -0.68, 0.352]}>
        <planeGeometry args={[0.62, 0.2]} />
        <meshStandardMaterial color="#09090b" roughness={0.8} />
      </mesh>
      <Slab size={[0.64, 0.03, 0.04]} pos={[-0.05, -0.57, 0.35]} color="#111827" rough={0.4} />
      <Slab size={[w + 0.02, 0.08, 0.72]} pos={[0, -h / 2 + 0.04, 0]} color="#111827" rough={0.6} />
    </group>
  );
}

function Bench({ p }: { p: ShownProp }) {
  const wood = woodTexture();
  return (
    <group position={[0, 0, 0.3]}>
      {[-0.13, 0, 0.13].map((z) => (
        <mesh key={z} position={[0, 0.2, z]}>
          <boxGeometry args={[p.w, 0.035, 0.11]} />
          <meshStandardMaterial color={p.color} map={wood} roughness={0.55} />
        </mesh>
      ))}
      {[-p.w / 2 + 0.14, p.w / 2 - 0.14].map((x) => (
        <group key={x} position={[x, 0, 0]}>
          <Slab size={[0.04, 0.43, 0.04]} pos={[0, -0.03, 0.15]} color="#2f3237" metal={0.7} rough={0.35} />
          <Slab size={[0.04, 0.43, 0.04]} pos={[0, -0.03, -0.15]} color="#2f3237" metal={0.7} rough={0.35} />
          <Slab size={[0.04, 0.04, 0.38]} pos={[0, 0.17, 0]} color="#2f3237" metal={0.7} rough={0.35} />
        </group>
      ))}
    </group>
  );
}

function Cctv({ p }: { p: ShownProp }) {
  // world-aligned frame (undo the ceiling placement's x-rotation); the ceiling is at +0.25
  return (
    <group rotation-x={-Math.PI / 2}>
      <mesh position={[0, 0.235, 0]}>
        <cylinderGeometry args={[0.07, 0.07, 0.03, 20]} />
        <meshStandardMaterial color="#e5e7eb" roughness={0.4} />
      </mesh>
      <mesh position={[0, 0.15, 0]}>
        <cylinderGeometry args={[0.018, 0.018, 0.16, 10]} />
        <meshStandardMaterial color="#d1d5db" metalness={0.5} roughness={0.35} />
      </mesh>
      <group position={[0, 0.06, 0.02]} rotation-x={-0.35}>
        <mesh rotation-x={Math.PI / 2}>
          <cylinderGeometry args={[0.055, 0.06, 0.26, 20]} />
          <meshStandardMaterial color={p.color} roughness={0.35} metalness={0.2} />
        </mesh>
        <Slab size={[0.15, 0.015, 0.3]} pos={[0, 0.065, 0.02]} color={p.color} rough={0.35} />
        <mesh position={[0, 0, 0.131]}>
          <circleGeometry args={[0.04, 20]} />
          <meshStandardMaterial color="#020617" roughness={0.05} metalness={0.8} />
        </mesh>
        <mesh position={[0.035, -0.035, 0.132]}>
          <sphereGeometry args={[0.007, 8, 6]} />
          <meshBasicMaterial color="#ef4444" toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

function Lamp({ p, theme }: { p: ShownProp; theme: CorridorTheme }) {
  const c = p.color === LAMP_DEFAULT ? LOOKS[theme].light : p.color;
  // local frame: x across, y along the hall, +z points down into the hall
  if (theme === "school") {
    return (
      <group>
        <Slab size={[p.w + 0.05, 0.14, 0.06]} pos={[0, 0, 0.03]} color="#f1f5f9" rough={0.5} />
        {[-0.035, 0.035].map((y) => (
          <mesh key={y} position={[0, y, 0.075]} rotation-z={Math.PI / 2}>
            <cylinderGeometry args={[0.016, 0.016, p.w - 0.08, 10]} />
            <meshStandardMaterial color={c} emissive={c} emissiveIntensity={2.4} toneMapped={false} />
          </mesh>
        ))}
      </group>
    );
  }
  if (theme === "hotel") {
    return (
      <group>
        {[-0.3, 0.3].map((x) => (
          <group key={x} position={[x, 0, 0]}>
            <mesh position={[0, 0, 0.012]} rotation-x={Math.PI / 2}>
              <cylinderGeometry args={[0.13, 0.13, 0.025, 28]} />
              <meshStandardMaterial color="#b08a45" metalness={0.8} roughness={0.3} />
            </mesh>
            <mesh position={[0, 0, 0.026]} scale={[1, 1, 0.45]}>
              <sphereGeometry args={[0.11, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
              <meshStandardMaterial color={c} emissive={c} emissiveIntensity={1.8} toneMapped={false} />
            </mesh>
          </group>
        ))}
      </group>
    );
  }
  // office / hospital: recessed troffer with a louvred diffuser
  return (
    <group>
      <Slab size={[p.w + 0.06, 0.36, 0.02]} pos={[0, 0, 0.004]} color="#d4d6d8" metal={0.4} rough={0.4} />
      <mesh position={[0, 0, 0.016]}>
        <planeGeometry args={[p.w - 0.02, 0.28]} />
        <meshStandardMaterial color={c} emissive={c} emissiveIntensity={1.9} emissiveMap={louverTexture()} map={louverTexture()} toneMapped={false} />
      </mesh>
    </group>
  );
}

function ExitSign({ p }: { p: ShownProp }) {
  return (
    <group>
      <Slab size={[p.w + 0.04, p.h + 0.04, 0.07]} pos={[0, 0, 0.035]} color="#e5e7eb" rough={0.5} />
      <mesh position={[0, 0, 0.071]}>
        <planeGeometry args={[p.w, p.h]} />
        <meshBasicMaterial map={exitSignTexture(p.label ?? "비상구", p.color)} toneMapped={false} />
      </mesh>
      <pointLight position={[0, -0.1, 0.4]} color={p.color} intensity={0.9} distance={3.2} decay={1.6} />
    </group>
  );
}

function Window({ p }: { p: ShownProp }) {
  const tint = p.color === WINDOW_DEFAULT ? "#c3ccd9" : p.color;
  const f = "#c8ccd0";
  return (
    <group>
      <Slab size={[p.w + 0.12, 0.06, 0.06]} pos={[0, p.h / 2 + 0.03, 0.03]} color={f} metal={0.6} rough={0.35} />
      <Slab size={[p.w + 0.24, 0.05, 0.18]} pos={[0, -p.h / 2 - 0.025, 0.09]} color="#e7e5e4" rough={0.5} />
      <Slab size={[0.06, p.h, 0.06]} pos={[-p.w / 2 - 0.03, 0, 0.03]} color={f} metal={0.6} rough={0.35} />
      <Slab size={[0.06, p.h, 0.06]} pos={[p.w / 2 + 0.03, 0, 0.03]} color={f} metal={0.6} rough={0.35} />
      <Slab size={[0.04, p.h, 0.05]} pos={[0, 0, 0.035]} color={f} metal={0.6} rough={0.35} />
      <mesh position={[0, 0, 0.012]}>
        <planeGeometry args={[p.w, p.h]} />
        <meshBasicMaterial map={nightCityTexture()} color={tint} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0, 0.02]}>
        <planeGeometry args={[p.w, p.h]} />
        <meshStandardMaterial color="#ffffff" transparent opacity={0.1} roughness={0.02} metalness={0.4} depthWrite={false} />
      </mesh>
      {p.icon !== "🌙" && <Pic icon={p.icon} w={0.5} h={0.5} z={0.025} />}
    </group>
  );
}

function Figure({ p }: { p: ShownProp }) {
  const m = <meshStandardMaterial color={p.color} roughness={1} />;
  return (
    <group position={[0, -0.9, 0]}>
      {[-0.1, 0.1].map((x) => (
        <mesh key={x} position={[x, 0.42, 0]}>
          <capsuleGeometry args={[0.075, 0.7, 4, 10]} />
          {m}
        </mesh>
      ))}
      <mesh position={[0, 1.15, 0]} scale={[1, 1, 0.7]}>
        <capsuleGeometry args={[0.2, 0.45, 6, 12]} />
        {m}
      </mesh>
      {[-0.27, 0.27].map((x) => (
        <mesh key={x} position={[x, 1.02, 0]} rotation-z={x > 0 ? 0.08 : -0.08}>
          <capsuleGeometry args={[0.055, 0.62, 4, 8]} />
          {m}
        </mesh>
      ))}
      <mesh position={[0, 1.66, 0]} scale={[0.9, 1.1, 0.95]}>
        <sphereGeometry args={[0.13, 16, 12]} />
        {m}
      </mesh>
      {[-0.045, 0.045].map((x) => (
        <mesh key={x} position={[x, 1.68, 0.115]}>
          <sphereGeometry args={[0.016, 8, 6]} />
          <meshBasicMaterial color="#ff3b3b" toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

function Stain({ p }: { p: ShownProp }) {
  const tex = stainTexture(p.icon, p.color);
  if (p.kind === "footprints") {
    return (
      <group>
        {[-0.45, 0, 0.45].map((y, i) => (
          <mesh key={y} position={[i % 2 ? 0.08 : -0.08, y, 0.004]}>
            <planeGeometry args={[0.42, 0.42]} />
            <meshStandardMaterial map={tex} transparent opacity={0.85} roughness={0.9} depthWrite={false} polygonOffset polygonOffsetFactor={-2} />
          </mesh>
        ))}
      </group>
    );
  }
  return (
    <mesh position={[0, 0, 0.012]}>
      <planeGeometry args={[p.w, p.w]} />
      <meshStandardMaterial map={tex} transparent opacity={0.9} roughness={0.4} depthWrite={false} polygonOffset polygonOffsetFactor={-2} />
    </mesh>
  );
}

/** The prop's body, built for the building it's in. */
function Body({ p, theme }: { p: ShownProp; theme: CorridorTheme }) {
  switch (p.kind) {
    case "door":
      return <Door p={p} theme={theme} />;
    case "painting":
      return <Painting p={p} />;
    case "poster":
      return (
        <mesh position={[0, 0, 0.012]}>
          <planeGeometry args={[p.w, p.h]} />
          <meshStandardMaterial map={posterTexture(p.icon, p.label ?? "")} color={p.color} roughness={0.85} />
        </mesh>
      );
    case "clock":
      return <Clock p={p} />;
    case "extinguisher":
      return <Extinguisher p={p} />;
    case "plant":
      return <Plant p={p} />;
    case "vending":
      return <Vending p={p} />;
    case "bench":
      return <Bench p={p} />;
    case "cctv":
      return <Cctv p={p} />;
    case "lamp":
      return <Lamp p={p} theme={theme} />;
    case "exitSign":
      return <ExitSign p={p} />;
    case "window":
      return <Window p={p} />;
    case "figure":
      return <Figure p={p} />;
    default:
      return <Stain p={p} />;
  }
}

/** Generous invisible hit box (also stands in for a missing prop). */
function HitBox({ p }: { p: ShownProp }) {
  const d = p.kind === "vending" ? 0.8 : p.kind === "plant" || p.kind === "bench" ? 0.6 : 0.25;
  const pad = 0.12;
  return (
    <mesh position={[0, 0, d / 2]} userData={{ pickId: p.id }}>
      <boxGeometry args={[Math.max(0.4, p.w + pad), Math.max(0.4, p.h + pad), d]} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} />
    </mesh>
  );
}

/** Decorations (outlines, badges) never stand between the crosshair and the thing it's on. */
const noRaycast = () => null;

function Outline({ p, color, pulse }: { p: ShownProp; color: string; pulse: boolean }) {
  const ref = useRef<THREE.LineBasicMaterial>(null);
  useFrame(({ clock }) => {
    if (ref.current && pulse) ref.current.opacity = 0.55 + Math.sin(clock.elapsedTime * 8) * 0.45;
  });
  const geo = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(p.w * p.scale + 0.16, p.h * p.scale + 0.16, 0.3)), [p.w, p.h, p.scale]);
  return (
    <lineSegments geometry={geo} position={[0, 0, 0.15]} raycast={noRaycast}>
      <lineBasicMaterial ref={ref} color={color} transparent toneMapped={false} />
    </lineSegments>
  );
}

let checkTex: THREE.CanvasTexture | null = null;
/** A marker-drawn ✔ in a disc — what the hand leaves on the spot you picked. */
function checkTexture() {
  if (checkTex) return checkTex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.beginPath();
  g.arc(64, 64, 56, 0, Math.PI * 2);
  g.fillStyle = "#0c4a6e";
  g.fill();
  g.lineWidth = 8;
  g.strokeStyle = "#ffffff";
  g.stroke();
  g.lineCap = "round";
  g.lineJoin = "round";
  g.beginPath();
  g.moveTo(34, 66);
  g.lineTo(56, 88);
  g.lineTo(96, 40);
  g.lineWidth = 15;
  g.strokeStyle = "#38bdf8";
  g.stroke();
  checkTex = new THREE.CanvasTexture(c);
  checkTex.colorSpace = THREE.SRGBColorSpace;
  return checkTex;
}

/** Pops in over the picked prop (once the hand has tapped), then bobs so it reads from down the hall. */
function CheckBadge({ p }: { p: ShownProp }) {
  const ref = useRef<THREE.Sprite>(null);
  const born = useRef<number | null>(null);
  const top = (p.h * p.scale) / 2 + 0.24;
  useFrame(({ clock }) => {
    const sp = ref.current;
    if (!sp) return;
    if (born.current === null) born.current = clock.elapsedTime;
    const t = clock.elapsedTime - born.current;
    const k = t < 0.25 ? 0 : t < 0.42 ? ((t - 0.25) / 0.17) * 1.25 : t < 0.6 ? 1.25 - ((t - 0.42) / 0.18) * 0.25 : 1;
    const sc = 0.34 * k;
    sp.scale.set(sc, sc, sc);
    sp.position.y = top + Math.sin(clock.elapsedTime * 3) * 0.025;
  });
  return (
    <sprite ref={ref} position={[0, top, 0.22]} scale={0.001} renderOrder={10} raycast={noRaycast}>
      <spriteMaterial map={checkTexture()} transparent depthTest={false} toneMapped={false} />
    </sprite>
  );
}

function PropNode({ p, theme, hall, selected, revealed, aimed, onPick }: { p: ShownProp; theme: CorridorTheme; hall: Hall; selected: boolean; revealed: boolean; aimed: boolean; onPick: ((id: string, at: THREE.Vector3) => void) | null }) {
  const { pos, rotY, rotX } = placement(p, hall);
  const click = (e: ThreeEvent<MouseEvent>) => {
    // a mouse picks with the crosshair (see the stage's pointer-up); a finger may still tap the thing itself
    if ((e.nativeEvent as PointerEvent).pointerType === "mouse") return;
    e.stopPropagation();
    if (!onPick || e.delta > 8) return; // a drag to look around, not a tap
    onPick(p.id, e.point);
  };
  return (
    <group position={pos} rotation={[rotX, rotY, 0]}>
      <group rotation-z={p.tilt} scale={p.scale}>
        {!p.hidden && <Body p={p} theme={theme} />}
        {revealed && p.hidden && (
          // the ghost of what's gone
          <mesh position={[0, 0, 0.05]}>
            <planeGeometry args={[p.w, p.h]} />
            <meshBasicMaterial color="#f43f5e" transparent opacity={0.18} depthWrite={false} />
          </mesh>
        )}
      </group>
      <group onClick={click}>
        <HitBox p={p} />
      </group>
      {aimed && !selected && !revealed && <Outline p={p} color="#fde047" pulse />}
      {selected && <Outline p={p} color="#38bdf8" pulse={false} />}
      {selected && !revealed && <CheckBadge p={p} />}
      {revealed && <Outline p={p} color="#f43f5e" pulse />}
    </group>
  );
}

/* ── the building shell ────────────────────────────────────────────── */

/** Stretches of wall (z0 < z1, world −z) on one side that are free of doors and floor props. */
function freeRuns(props: ShownProp[], side: "L" | "R", len: number): [number, number][] {
  const cuts = props
    .filter((p) => p.side === side && (p.kind === "door" || p.kind === "vending" || p.kind === "bench" || p.kind === "plant"))
    .map((p) => [p.z - p.w / 2 - 0.12, p.z + p.w / 2 + 0.12] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  let at = -BACK_Z + 0.1;
  for (const [a, b] of cuts) {
    if (a - at > 0.3) out.push([at, a]);
    at = Math.max(at, b);
  }
  if (len - 0.1 - at > 0.3) out.push([at, len - 0.1]);
  return out;
}

function Shell({ theme, props, high, onFloor, hall, escape }: { theme: CorridorTheme; props: ShownProp[]; high: boolean; onFloor: (e: ThreeEvent<MouseEvent>) => void; hall: Hall; escape?: EscapeSceneProps }) {
  const L = LOOKS[theme];
  const CORRIDOR_LEN = hall.len;
  const CORRIDOR_W = hall.w;
  const W2 = hall.w / 2;
  const len = CORRIDOR_LEN + BACK_Z;
  const cz = -len / 2 + BACK_Z;
  const ft = FLOOR_TILE_M[theme];
  const floorMap = floorTexture(theme, [CORRIDOR_W / ft, len / ft]);
  const wallMap = wallTexture(theme, [len / WALL_TILE_M, CORRIDOR_H / WALL_TILE_M]);
  const endMap = wallTexture(theme, [CORRIDOR_W / WALL_TILE_M, CORRIDOR_H / WALL_TILE_M]);
  const ceilMap = ceilingTexture(theme, [CORRIDOR_W / 1.2, len / 1.2]);
  const wains = L.wainscot > 0 ? wainscotTexture(theme, [len, 1]) : null;
  const endWains = L.wainscot > 0 ? wainscotTexture(theme, [CORRIDOR_W, 1]) : null;
  const runs = useMemo(() => (theme === "hospital" ? { L: freeRuns(props, "L", CORRIDOR_LEN), R: freeRuns(props, "R", CORRIDOR_LEN) } : null), [theme, props, CORRIDOR_LEN]);
  const floorNo = escape ? escape.floorLabel : `${floorOf(props)}F`;
  const bump = high ? 1 : 0;
  return (
    <group>
      {/* floor (tap to walk there) */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, cz]} onClick={onFloor}>
        <planeGeometry args={[CORRIDOR_W, len]} />
        <meshStandardMaterial map={floorMap} bumpMap={high ? floorMap : null} bumpScale={0.9 * bump} roughness={L.floorRough} metalness={0.02} />
      </mesh>
      {/* ceiling */}
      <mesh rotation-x={Math.PI / 2} position={[0, CORRIDOR_H, cz]}>
        <planeGeometry args={[CORRIDOR_W, len]} />
        <meshStandardMaterial map={ceilMap} bumpMap={high ? ceilMap : null} bumpScale={0.8 * bump} roughness={0.95} />
      </mesh>
      {theme === "hotel" &&
        [-1, 1].map((s) => <Slab key={s} size={[0.09, 0.09, len]} pos={[s * (W2 - 0.045), CORRIDOR_H - 0.045, cz]} color="#f3efe6" rough={0.6} />)}
      {/* side walls */}
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh rotation-y={(-s * Math.PI) / 2} position={[s * W2, CORRIDOR_H / 2, cz]}>
            <planeGeometry args={[len, CORRIDOR_H]} />
            <meshStandardMaterial map={wallMap} bumpMap={high ? wallMap : null} bumpScale={0.4 * bump} roughness={theme === "hotel" ? 0.8 : 0.88} />
          </mesh>
          {wains && (
            <mesh rotation-y={(-s * Math.PI) / 2} position={[s * (W2 - 0.006), theme === "hospital" ? 0.95 : L.wainscot / 2, cz]}>
              <planeGeometry args={[len, theme === "hospital" ? 0.2 : L.wainscot]} />
              <meshStandardMaterial map={wains} roughness={theme === "hospital" ? 0.45 : 0.55} />
            </mesh>
          )}
          {(theme === "school" || theme === "hotel") && <Slab size={[0.035, 0.05, len]} pos={[s * (W2 - 0.018), L.wainscot, cz]} color={theme === "school" ? "#5a3a22" : "#2b1b12"} rough={0.5} />}
          <Slab size={[0.02, 0.1, len]} pos={[s * (W2 - 0.01), 0.05, cz]} color={L.skirting} rough={0.55} />
        </group>
      ))}
      {/* hospital handrails, broken at doors and floor props */}
      {runs &&
        (["L", "R"] as const).flatMap((side) =>
          runs[side].map(([a, b]) => {
            const s = side === "L" ? -1 : 1;
            const mid = -(a + b) / 2;
            return (
              <group key={`${side}${a}`} position={[s * (W2 - 0.07), 0.88, mid]}>
                <mesh rotation-x={Math.PI / 2}>
                  <cylinderGeometry args={[0.022, 0.022, b - a, 12]} />
                  <meshStandardMaterial color="#f1f5f4" roughness={0.3} />
                </mesh>
                {[-(b - a) / 2 + 0.1, (b - a) / 2 - 0.1].map((z) => (
                  <Slab key={z} size={[0.07, 0.02, 0.02]} pos={[s * 0.035, -0.02, z]} color="#9ca3af" metal={0.6} rough={0.35} />
                ))}
              </group>
            );
          }),
        )}
      {escape && (
        <>
          <group position={[0, 0, -CORRIDOR_LEN]}>
            <DoorWall theme={theme} width={CORRIDOR_W} holes={escapeGates(hall).filter((g) => g.end)} escape={escape} />
          </group>
          <group position={[0, 0, BACK_Z]} rotation-y={Math.PI}>
            <DoorWall theme={theme} width={CORRIDOR_W} holes={escapeGates(hall).filter((g) => !g.end)} escape={escape} />
            <mesh position={[-1.35, 1.65, 0.01]}>
              <planeGeometry args={[0.42, 0.21]} />
              <meshStandardMaterial map={floorSignTexture(floorNo, THEME_INFO[theme].name)} roughness={0.4} />
            </mesh>
          </group>
          <ExitNumberSign sign={escape.sign} x={-W2 + 1.05} />
        </>
      )}
      {/* end wall */}
      {!escape && (
      <mesh position={[0, CORRIDOR_H / 2, -CORRIDOR_LEN]}>
        <planeGeometry args={[CORRIDOR_W, CORRIDOR_H]} />
        <meshStandardMaterial map={endMap} roughness={0.88} />
      </mesh>
      )}
      {endWains && !escape && (
        <mesh position={[0, theme === "hospital" ? 0.95 : L.wainscot / 2, -CORRIDOR_LEN + 0.006]}>
          <planeGeometry args={[CORRIDOR_W, theme === "hospital" ? 0.2 : L.wainscot]} />
          <meshStandardMaterial map={endWains} roughness={0.5} />
        </mesh>
      )}
      {!escape && (
        <>
          <Slab size={[CORRIDOR_W, 0.1, 0.02]} pos={[0, 0.05, -CORRIDOR_LEN + 0.01]} color={L.skirting} rough={0.55} />
          {/* behind the entrance: the elevator lobby (or the school notice board) */}
          <mesh position={[0, CORRIDOR_H / 2, BACK_Z]} rotation-y={Math.PI}>
            <planeGeometry args={[CORRIDOR_W, CORRIDOR_H]} />
            <meshStandardMaterial map={endMap} roughness={0.88} />
          </mesh>
          <group position={[0, 0, BACK_Z - 0.01]} rotation-y={Math.PI}>
            {theme === "school" ? <NoticeBoard /> : <Elevator theme={theme} />}
            <mesh position={[theme === "school" ? 1.12 : -1.1, 1.65, 0.01]}>
              <planeGeometry args={[0.42, 0.21]} />
              <meshStandardMaterial map={floorSignTexture(floorNo, THEME_INFO[theme].name)} roughness={0.4} />
            </mesh>
            <Slab size={[CORRIDOR_W, 0.1, 0.02]} pos={[0, 0.05, 0.01]} color={L.skirting} rough={0.55} />
          </group>
        </>
      )}
      {/* ceiling services between the lamps: smoke detectors, sprinkler heads, a return grille */}
      {theme !== "hotel" &&
        [3.2, 6.6, 10].map((z, i) => (
          <group key={z} position={[i === 1 ? -0.8 : 0.8, CORRIDOR_H, -z]}>
            <mesh position={[0, -0.015, 0]}>
              <cylinderGeometry args={[0.065, 0.07, 0.03, 20]} />
              <meshStandardMaterial color="#f5f5f4" roughness={0.5} />
            </mesh>
            <mesh position={[i === 1 ? 0.5 : -0.5, -0.02, 0.6]}>
              <cylinderGeometry args={[0.02, 0.03, 0.04, 10]} />
              <meshStandardMaterial color="#d4d4d8" metalness={0.8} roughness={0.3} />
            </mesh>
          </group>
        ))}
      {theme !== "hotel" && (
        <mesh position={[0, CORRIDOR_H - 0.004, -7.8]} rotation-x={Math.PI / 2}>
          <planeGeometry args={[0.6, 0.6]} />
          <meshStandardMaterial map={louverTexture()} color="#cfd3d6" roughness={0.6} />
        </mesh>
      )}
    </group>
  );
}

/* ── 탈출 모드 doorways ───────────────────────────────────────────── */

/** A doorway in the end wall (forward / stairs) or the back wall (back), in hall x. */
interface Gate {
  move: EscapeMove;
  x0: number;
  x1: number;
  /** true = end wall (−len), false = back wall (+BACK_Z). */
  end: boolean;
}
const DOOR_H = 2.25;
/** How far past the wall you can walk into a doorway; crossing GATE_FIRE fires the move. */
const GATE_DEPTH = 1.5;
const GATE_FIRE = 0.7;

function escapeGates(hall: Hall): Gate[] {
  const W2 = hall.w / 2;
  return [
    { move: "up", x0: -W2 + 0.15, x1: -W2 + 1.3, end: true },
    { move: "forward", x0: -0.62, x1: 0.62, end: true },
    { move: "down", x0: W2 - 1.3, x1: W2 - 0.15, end: true },
    { move: "back", x0: -0.7, x1: 0.7, end: false },
  ];
}

const GATE_STYLE: Record<EscapeMove, { bg: string; fg: string; glow: string }> = {
  forward: { bg: "#065f46", fg: "#ecfdf5", glow: "#34d399" },
  up: { bg: "#075985", fg: "#f0f9ff", glow: "#38bdf8" },
  down: { bg: "#881337", fg: "#fff1f2", glow: "#fb7185" },
  back: { bg: "#92400e", fg: "#fffbeb", glow: "#fbbf24" },
};

function gateLabel(g: Gate, e: EscapeSceneProps, open: boolean): string {
  if (!open) return g.move === "back" ? "🔒 기준 복도" : "🚧 막힘";
  if (g.move === "forward") return "▶ 다음 복도";
  if (g.move === "back") return "◀ 되돌아가기";
  return g.move === "up" ? e.upLabel : e.downLabel;
}

/** A wall with doorways cut out: full-height panels between, a lintel over each, the stairs / vestibule behind. */
function DoorWall({ theme, width, holes, escape }: { theme: CorridorTheme; width: number; holes: Gate[]; escape: EscapeSceneProps }) {
  const L = LOOKS[theme];
  const W2 = width / 2;
  // the back wall is turned around, so its local x runs the other way
  const sorted = holes.map((h) => (h.end ? h : { ...h, x0: -h.x1, x1: -h.x0 })).sort((a, b) => a.x0 - b.x0);
  const segs: [number, number][] = [];
  let at = -W2;
  for (const h of sorted) {
    if (h.x0 > at + 0.01) segs.push([at, h.x0]);
    at = h.x1;
  }
  if (W2 > at + 0.01) segs.push([at, W2]);
  const panel = (a: number, b: number, y0: number, y1: number, key: string) => (
    <mesh key={key} position={[(a + b) / 2, (y0 + y1) / 2, 0]}>
      <planeGeometry args={[b - a, y1 - y0]} />
      <meshStandardMaterial map={wallTexture(theme, [(b - a) / WALL_TILE_M, (y1 - y0) / WALL_TILE_M])} roughness={0.88} />
    </mesh>
  );
  return (
    <group>
      {segs.map(([a, b]) => (
        <group key={`s${a}`}>
          {panel(a, b, 0, CORRIDOR_H, `p${a}`)}
          <Slab size={[b - a, 0.1, 0.02]} pos={[(a + b) / 2, 0.05, 0.01]} color={L.skirting} rough={0.55} />
        </group>
      ))}
      {sorted.map((h) => {
        const open = escape.open.includes(h.move);
        const w = h.x1 - h.x0;
        const cx = (h.x0 + h.x1) / 2;
        const st = GATE_STYLE[h.move];
        return (
          <group key={h.move}>
            {panel(h.x0, h.x1, DOOR_H, CORRIDOR_H, `l${h.move}`)}
            {/* casing */}
            <Slab size={[0.07, DOOR_H, 0.08]} pos={[h.x0 - 0.02, DOOR_H / 2, 0.02]} color={L.casing} metal={L.casingMetal} rough={0.45} />
            <Slab size={[0.07, DOOR_H, 0.08]} pos={[h.x1 + 0.02, DOOR_H / 2, 0.02]} color={L.casing} metal={L.casingMetal} rough={0.45} />
            <Slab size={[w + 0.11, 0.07, 0.08]} pos={[cx, DOOR_H + 0.02, 0.02]} color={L.casing} metal={L.casingMetal} rough={0.45} />
            {/* the sign over the door */}
            <mesh position={[cx, DOOR_H + 0.3, 0.03]}>
              <planeGeometry args={[Math.min(1.3, w + 0.16), 0.34]} />
              {/* lit signs cut through the fog, so you can read your options from the entrance */}
              <meshBasicMaterial map={textTexture(gateLabel(h, escape, open), open ? st.fg : "#d4d4d8", open ? st.bg : "#3f3f46")} toneMapped={false} fog={!open} />
            </mesh>
            {open ? (
              <group position={[cx, 0, 0]}>
                <Stairwell move={h.move} w={w} glow={st.glow} theme={theme} />
                {/* what the crosshair finds when it's on this doorway */}
                <mesh position={[0, DOOR_H / 2 + 0.2, 0.06]} userData={{ gateMove: h.move }}>
                  <boxGeometry args={[w + 0.1, DOOR_H + 0.7, 0.1]} />
                  <meshBasicMaterial transparent opacity={0} depthWrite={false} />
                </mesh>
              </group>
            ) : (
              <Slab size={[w, DOOR_H, 0.05]} pos={[cx, DOOR_H / 2, -0.03]} color="#52525b" metal={0.6} rough={0.5} />
            )}
          </group>
        );
      })}
    </group>
  );
}

/** What's behind an open doorway (local −z): stairs up, stairs down, or a short vestibule with the next door. */
function Stairwell({ move, w, glow, theme }: { move: EscapeMove; w: number; glow: string; theme: CorridorTheme }) {
  const D = GATE_DEPTH + 0.4;
  const wall = theme === "hotel" ? "#3b2a20" : theme === "hospital" ? "#c9d4cf" : "#6b6f73";
  const step = "#8a8f94";
  const box = (size: [number, number, number], pos: [number, number, number], color: string, key?: string) => (
    <mesh key={key} position={pos}>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={0.85} />
    </mesh>
  );
  const steps: ReactNode[] = [];
  if (move === "up") for (let i = 0; i < 8; i++) steps.push(box([w, 0.18 * (i + 1), 0.3], [0, (0.18 * (i + 1)) / 2, -0.55 - i * 0.3], step, `u${i}`));
  if (move === "down") for (let i = 0; i < 8; i++) steps.push(box([w, 0.12, 0.3], [0, -0.06 - 0.18 * i, -0.65 - i * 0.3], step, `d${i}`));
  return (
    <group>
      {/* floor of the landing, side walls, ceiling, back */}
      {box([w, 0.04, move === "down" ? 0.5 : D], [0, -0.02, move === "down" ? -0.25 : -D / 2], "#4b5056")}
      {box([0.05, CORRIDOR_H + 2, D + 2.4], [-w / 2 - 0.025, CORRIDOR_H / 2 - 1, -D / 2 - 1.2], wall)}
      {box([0.05, CORRIDOR_H + 2, D + 2.4], [w / 2 + 0.025, CORRIDOR_H / 2 - 1, -D / 2 - 1.2], wall)}
      {box([w, 0.05, D + 2.4], [0, CORRIDOR_H + (move === "up" ? 1 : 0), -D / 2 - 1.2], "#2a2d31")}
      {box([w, CORRIDOR_H + 3, 0.05], [0, CORRIDOR_H / 2 - 1, -D - 2.4], "#1f2226")}
      {steps}
      {move === "forward" || move === "back" ? (
        // the next door, ajar, with light behind it
        <group position={[0, 0, -D + 0.05]}>
          {box([w * 0.9, 2.05, 0.05], [0, 1.03, 0], "#2f3237")}
          <mesh position={[0, 1.03, 0.03]}>
            <planeGeometry args={[w * 0.18, 2]} />
            <meshBasicMaterial color={glow} toneMapped={false} transparent opacity={0.75} fog={false} />
          </mesh>
        </group>
      ) : (
        <mesh position={[0, move === "up" ? 2.4 : 0.4, -1.8]}>
          <planeGeometry args={[w * 0.7, 0.04]} />
          <meshBasicMaterial color={glow} toneMapped={false} fog={false} />
        </mesh>
      )}
      {/* a soft glow on the threshold so the doorway reads from down the hall */}
      <mesh position={[0, 0.012, 0.15]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[w, 0.08]} />
        <meshBasicMaterial color={glow} toneMapped={false} transparent opacity={0.8} fog={false} />
      </mesh>
    </group>
  );
}

/** The yellow sign hanging near the entrance: 출구 N (or 기준 복도). Not part of the corridor — never an anomaly. */
function ExitNumberSign({ sign, x }: { sign: number | null; x: number }) {
  const text = sign === null ? "기준 복도" : `출구 ${sign}`;
  return (
    <group position={[x, 2.5, -1.4]}>
      {[-0.42, 0.42].map((dx) => (
        <Slab key={dx} size={[0.015, 0.36, 0.015]} pos={[dx, 0.36, 0]} color="#27272a" metal={0.7} rough={0.4} />
      ))}
      <Slab size={[1.24, 0.38, 0.05]} pos={[0, 0, -0.03]} color="#18181b" />
      <mesh position={[0, 0, 0]}>
        <planeGeometry args={[1.18, 0.33]} />
        <meshBasicMaterial map={textTexture(text, "#111111", sign === null ? "#e5e7eb" : "#facc15")} toneMapped={false} />
      </mesh>
    </group>
  );
}

function Elevator({ theme }: { theme: CorridorTheme }) {
  const steel = brushedTexture();
  const frame = theme === "hotel" ? "#a8843f" : "#9aa0a6";
  return (
    <group position={[0.2, 0, 0]}>
      <Slab size={[1.3, 2.3, 0.06]} pos={[0, 1.15, 0.03]} color={frame} metal={0.8} rough={0.3} />
      {[-0.27, 0.27].map((x) => (
        <mesh key={x} position={[x, 1.08, 0.065]}>
          <planeGeometry args={[0.53, 2.12]} />
          <meshStandardMaterial map={steel} metalness={0.85} roughness={0.28} />
        </mesh>
      ))}
      <Slab size={[0.006, 2.12, 0.01]} pos={[0, 1.08, 0.07]} color="#3f3f46" />
      {/* call buttons + floor display */}
      <Slab size={[0.1, 0.22, 0.02]} pos={[0.85, 1.1, 0.01]} color={frame} metal={0.8} rough={0.3} />
      {[1.15, 1.05].map((y) => (
        <mesh key={y} position={[0.85, y, 0.022]}>
          <circleGeometry args={[0.022, 16]} />
          <meshBasicMaterial color={y > 1.1 ? "#fde68a" : "#e5e7eb"} toneMapped={false} />
        </mesh>
      ))}
      <mesh position={[0, 2.42, 0.01]}>
        <planeGeometry args={[0.36, 0.1]} />
        <meshBasicMaterial map={textTexture("▼ 1", "#f87171", "#0b0b0c")} toneMapped={false} />
      </mesh>
    </group>
  );
}

function NoticeBoard() {
  const papers = [
    [-0.45, 1.55, "#fef3c7", -0.04],
    [-0.05, 1.62, "#e0f2fe", 0.03],
    [0.38, 1.5, "#fce7f3", -0.02],
    [-0.3, 1.18, "#ecfccb", 0.05],
    [0.15, 1.2, "#ffffff", -0.03],
  ] as const;
  return (
    <group position={[-0.25, 0, 0]}>
      <Slab size={[1.5, 1.0, 0.03]} pos={[0, 1.4, 0.015]} color="#a16b3d" rough={0.9} />
      <Slab size={[1.4, 0.9, 0.01]} pos={[0, 1.4, 0.032]} color="#b98a5c" rough={1} />
      {papers.map(([x, y, c, r], i) => (
        <mesh key={i} position={[x, y, 0.04 + i * 0.001]} rotation-z={r}>
          <planeGeometry args={[0.3, 0.36]} />
          <meshStandardMaterial color={c} roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
}

/* ── lights ────────────────────────────────────────────────────────── */

/** One point light under each ceiling fixture; colour / presence follow the (possibly altered) lamp. */
function Lights({ lamps, dread, theme, dim = 1 }: { lamps: ShownProp[]; dread: number; theme: CorridorTheme; dim?: number }) {
  const refs = useRef<(THREE.PointLight | null)[]>([]);
  const flickerIdx = lamps.length > 0 ? Math.floor(lamps.length / 2) : -1;
  const L = LOOKS[theme];
  const dark = useRef({ on: false, at: -9 });
  useFrame(({ clock }) => {
    const off = flickerFrame(refs.current, flickerIdx, clock.elapsedTime, dread, L.lightPower * dim);
    const d = dark.current;
    // the lamp buzzes as it cuts out (not on every blink of a long flicker)
    if (off && !d.on && clock.elapsedTime - d.at > 0.7) {
      d.at = clock.elapsedTime;
      getStrangeCorridorSound().play("flicker");
    }
    d.on = off;
  });
  return (
    <group>
      {lamps.map((l, i) =>
        l.hidden ? null : (
          <pointLight
            key={l.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            position={[0, CORRIDOR_H - 0.35, -l.z]}
            color={l.color === LAMP_DEFAULT ? L.light : l.color}
            intensity={2.4}
            distance={7.5}
            decay={1.4}
          />
        ),
      )}
    </group>
  );
}

/** Sets the lamp intensities; returns true while the flickering lamp is cut out. */
function flickerFrame(lights: (THREE.PointLight | null)[], idx: number, t: number, dread: number, power: number) {
  const base = (2.7 - dread * 1.1) * power;
  let off = false;
  lights.forEach((l, i) => {
    if (!l) return;
    let k = 1;
    if (i === idx && dread > 0.25) {
      const n = Math.sin(t * 31) * Math.sin(t * 7.7) + Math.sin(t * 2.1);
      k = n > 1.2 - dread * 0.8 ? 0.15 : 1;
      off = k < 1;
    }
    l.intensity = base * k;
  });
  return off;
}

/** 🔦 Basement: a torch in your hand, pointing where you look. */
function Torch() {
  const light = useRef<THREE.SpotLight>(null);
  const scene = useThree((st) => st.scene);
  useEffect(() => {
    const l = light.current;
    if (!l) return;
    scene.add(l.target);
    return () => {
      scene.remove(l.target);
    };
  }, [scene]);
  useFrame(({ camera }) => aimTorch(light.current, camera));
  return <spotLight ref={light} angle={0.52} penumbra={0.55} distance={18} decay={1.1} intensity={14} color="#fff1cf" />;
}

const vTorch = new THREE.Vector3();
function aimTorch(l: THREE.SpotLight | null, camera: THREE.Camera) {
  if (!l) return;
  camera.getWorldDirection(vTorch);
  l.position.copy(camera.position).addScaledVector(vTorch, 0.3);
  l.position.y -= 0.15;
  l.target.position.copy(camera.position).addScaledVector(vTorch, 5);
  l.target.updateMatrixWorld();
}

/* ── walking (변신 숨바꼭질-style controls) ────────────────────────── */

/** Player body + camera state. Inputs write the targets; rigFrame eases toward them. */
interface Walker {
  x: number;
  z: number;
  y: number;
  vy: number;
  grounded: boolean;
  /** Eased look angles (yaw 0 looks down −z, + turns left; pitch + looks up) and their targets. */
  yaw: number;
  pitch: number;
  tYaw: number;
  tPitch: number;
  /** Seconds (scene clock) until which the look eases slowly (after a 180° turn). */
  slowUntil: number;
  /** Stick input (−1..1; z forward). */
  sx: number;
  sz: number;
  keys: Set<string>;
  run: boolean;
  jump: boolean;
  turn: boolean;
  /** Tapped floor point to walk to. */
  moveTo: [number, number] | null;
  bobT: number;
  /** Body state the VRM reads: moving / hurrying / airborne, facing (rotation.y), stride phase. */
  moving: boolean;
  hurry: boolean;
  air: boolean;
  face: number;
  phase: number;
  /** Camera pivot trailing the body. */
  px: number;
  py: number;
  pz: number;
  /** Current (wall-shortened) camera distance and the wheel zoom factor. */
  dist: number;
  zoom: number;
  fov: number;
  /** Sounds rigFrame asks for this frame (name, arg) — CameraRig plays them. */
  sfx: [string, number][];
  /** Footfall counter (stride phase / π) and whether the last frame walked into something. */
  foot: number;
  blocked: boolean;
  /** Mouse locked — then the mouse owns the view and A/D strafe straight. */
  locked: boolean;
  /** The touch motion in progress: what you reached for and where (t0 = scene clock, −1 = starts next frame). */
  reach: { id: string; x: number; y: number; z: number; t0: number; hit: boolean } | null;
  /** 0..1 how far the arm is out (the VRM pose and the first-person lean read it). */
  reachK: number;
  /** A prop id whose touch just landed — CameraRig hands it to onPick. */
  commit: string | null;
  /** Floor plan, and the open doorways (탈출 모드; empty in classic). */
  hall: Hall;
  gates: Gate[];
  /** A doorway just walked through (CameraRig hands it to onExit), and whether this corridor is done. */
  exit: EscapeMove | null;
  exited: boolean;
}

interface Blocker {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** Floor-standing props you can't walk through (wall props are flat enough to brush past). */
function blockersOf(props: ShownProp[], hall: Hall): Blocker[] {
  const W2 = hall.w / 2;
  const out: Blocker[] = [];
  for (const p of props) {
    if (p.hidden) continue;
    const depth = p.kind === "vending" ? 0.75 : p.kind === "plant" ? 0.62 : p.kind === "bench" ? 0.52 : p.kind === "figure" ? 0 : -1;
    if (depth < 0) continue;
    const half = (p.kind === "figure" ? 0.25 : p.w / 2) * p.scale;
    const z = -p.z;
    if (p.kind === "figure") {
      const x = 0.4;
      out.push({ x0: x - half, x1: x + half, z0: z - half, z1: z + half });
    } else if (p.side === "L") out.push({ x0: -W2, x1: -W2 + depth, z0: z - half, z1: z + half });
    else if (p.side === "R") out.push({ x0: W2 - depth, x1: W2, z0: z - half, z1: z + half });
  }
  return out;
}

/** The open doorway whose opening a body at x fits through (with a little give at the jambs). */
function gateFor(gates: Gate[], end: boolean, x: number): Gate | null {
  const give = BODY_R * 0.7;
  return gates.find((g) => g.end === end && x >= g.x0 + give && x <= g.x1 - give) ?? null;
}

/**
 * Walls, doorways and floor props. Past the end / back wall you can only be inside an open doorway
 * (x held between its jambs); walking GATE_FIRE in fires the move (once per corridor).
 */
function collide(x: number, z: number, ox: number, oz: number, blocks: Blocker[], w: Walker): [number, number] {
  const W2 = w.hall.w / 2;
  const endWall = -w.hall.len;
  x = Math.max(-W2 + BODY_R, Math.min(W2 - BODY_R, x));
  const endStop = endWall + BODY_R + 0.2;
  const backStop = BACK_Z - BODY_R - 0.05;
  if (z < endStop || z > backStop) {
    const end = z < endStop;
    // already in a doorway: keep to it; otherwise only an opening you fit through lets you in
    const inside = end ? oz < endWall + BODY_R : oz > BACK_Z - BODY_R;
    const g = inside ? (w.gates.find((q) => q.end === end && ox >= q.x0 - 0.01 && ox <= q.x1 + 0.01) ?? null) : gateFor(w.gates, end, x);
    if (!g) z = end ? endStop : backStop;
    else {
      const deep = end ? z < endWall + BODY_R : z > BACK_Z - BODY_R;
      if (deep) x = Math.max(g.x0 + BODY_R * 0.6, Math.min(g.x1 - BODY_R * 0.6, x));
      z = end ? Math.max(endWall - GATE_DEPTH, z) : Math.min(BACK_Z + GATE_DEPTH, z);
      if (!w.exited && (end ? z < endWall - GATE_FIRE : z > BACK_Z + GATE_FIRE)) {
        w.exited = true;
        w.exit = g.move;
      }
    }
  }
  for (const b of blocks) {
    const cx = Math.max(b.x0, Math.min(b.x1, x));
    const cz = Math.max(b.z0, Math.min(b.z1, z));
    const dx = x - cx;
    const dz = z - cz;
    const d = Math.hypot(dx, dz);
    if (d >= BODY_R) continue;
    if (d < 1e-4) {
      // centre inside the box: shove out across the hall
      x = b.x0 <= -W2 + 0.01 ? b.x1 + BODY_R : b.x1 >= W2 - 0.01 ? b.x0 - BODY_R : x;
      continue;
    }
    x = cx + (dx / d) * BODY_R;
    z = cz + (dz / d) * BODY_R;
  }
  return [x, z];
}

const KEY_FWD = ["KeyW", "ArrowUp"];
const KEY_BACK = ["KeyS", "ArrowDown"];
const KEY_LEFT = ["KeyA", "ArrowLeft"];
const KEY_RIGHT = ["KeyD", "ArrowRight"];

function axis(keys: Set<string>, plus: string[], minus: string[]) {
  return (plus.some((k) => keys.has(k)) ? 1 : 0) - (minus.some((k) => keys.has(k)) ? 1 : 0);
}

function CameraRig({ walker, blocks, mode, body, onPick, onExit }: { walker: RefObject<Walker>; blocks: Blocker[]; mode: CorridorCam; body: RefObject<THREE.Group | null>; onPick: RefObject<((id: string) => void) | null>; onExit: RefObject<((m: EscapeMove) => void) | null> }) {
  useFrame(({ camera, clock, size }, dt) => {
    const w = walker.current;
    rigFrame(camera as THREE.PerspectiveCamera, w, blocks, mode, body.current, Math.min(dt, 0.1), clock.elapsedTime, size.width / Math.max(1, size.height));
    playQueued(w);
    landTouch(w, onPick.current);
    fireExit(w, onExit.current);
  });
  return null;
}

/** Walked through a doorway: hand the move over (once). */
function fireExit(w: Walker, onExit: ((m: EscapeMove) => void) | null) {
  if (!w.exit) return;
  const m = w.exit;
  w.exit = null;
  onExit?.(m);
}

/** The hand got there: hand the pick over (onPick is null if answering closed mid-reach). */
function landTouch(w: Walker, onPick: ((id: string) => void) | null) {
  if (!w.commit) return;
  const id = w.commit;
  w.commit = null;
  onPick?.(id);
}

function playQueued(w: Walker) {
  if (w.sfx.length === 0) return;
  const snd = getStrangeCorridorSound();
  for (const [name, arg] of w.sfx) snd.play(name, arg);
  w.sfx.length = 0;
}

function wrapAngle(a: number) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** How far a ray from `o` along `d` can go before leaving the (padded) inside of the hall. */
function roomExit(o: THREE.Vector3, d: THREE.Vector3, max: number, hall: Hall) {
  const W2 = hall.w / 2;
  let t = max;
  const slab = (p: number, v: number, lo: number, hi: number) => {
    if (v > 1e-6) t = Math.min(t, (hi - p) / v);
    else if (v < -1e-6) t = Math.min(t, (lo - p) / v);
  };
  slab(o.x, d.x, -W2 + CAM_PAD, W2 - CAM_PAD);
  slab(o.y, d.y, 0.25, CORRIDOR_H - CAM_PAD);
  // a body in a doorway may stand past the wall line: let the camera follow it in
  slab(o.z, d.z, Math.min(-hall.len + CAM_PAD, o.z - 0.01), Math.max(BACK_Z - CAM_PAD, o.z + 0.01));
  return Math.max(0, t);
}

const vFwd = new THREE.Vector3();
const vOrigin = new THREE.Vector3();
const vBack = new THREE.Vector3();

function rigFrame(camera: THREE.PerspectiveCamera, w: Walker, blocks: Blocker[], mode: CorridorCam, body: THREE.Group | null, dt: number, now: number, aspect: number) {
  // look: inputs set the target, the view eases after it (slower right after a turn-around)
  if (w.turn) {
    w.turn = false;
    w.tYaw += Math.PI;
    w.slowUntil = now + 0.45;
    w.sfx.push(["turn", 0]);
  }
  const kLook = 1 - Math.exp(-dt * (now < w.slowUntil ? 11 : 26));
  w.yaw += wrapAngle(w.tYaw - w.yaw) * kLook;
  w.pitch += (w.tPitch - w.pitch) * kLook;

  const f = axis(w.keys, KEY_FWD, KEY_BACK) + w.sz;
  const s = axis(w.keys, KEY_RIGHT, KEY_LEFT) + w.sx;
  // stepping sideways swings the view that way (변신 숨바꼭질 feel) — unless the mouse is steering
  if (!w.locked && Math.abs(s) > 0.15) {
    const turn = Math.max(-1, Math.min(1, s)) * STRAFE_TURN * dt;
    w.tYaw -= turn;
    w.yaw -= turn; // swing together with the target, so the ease doesn't lag behind the walk
  }
  const sin = Math.sin(w.yaw);
  const cos = Math.cos(w.yaw);
  let mx = -sin * f + cos * s;
  let mz = -cos * f - sin * s;
  let run = w.run || w.keys.has("ShiftLeft") || w.keys.has("ShiftRight");
  if (Math.hypot(f, s) > 0.05) w.moveTo = null;
  else if (w.moveTo) {
    const dx = w.moveTo[0] - w.x;
    const dz = w.moveTo[1] - w.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.3) w.moveTo = null;
    else {
      mx = dx / d;
      mz = dz / d;
      run = d > 6;
    }
  }
  const l = Math.hypot(mx, mz);
  if (l > 1) {
    mx /= l;
    mz /= l;
  }
  const want = l > 0.05;
  if (!want) w.blocked = false;
  let moving = false;
  if (want) {
    const sp = (run ? RUN_SPEED : WALK_SPEED) * dt;
    const ox = w.x;
    const oz = w.z;
    [w.x, w.z] = collide(w.x + mx * sp, w.z + mz * sp, ox, oz, blocks, w);
    const moved = Math.hypot(w.x - ox, w.z - oz);
    moving = moved > sp * 0.2;
    if (!moving && !w.blocked && w.grounded) w.sfx.push(["bump", 0]);
    w.blocked = !moving;
    if (w.moveTo && !moving) w.moveTo = null; // walked into something
    if (moving) {
      w.bobT += dt * (run ? 11 : 8);
      w.phase += dt * (run ? 13 : 7.5);
      const foot = Math.floor(w.phase / Math.PI);
      if (foot !== w.foot) {
        w.foot = foot;
        if (w.grounded) w.sfx.push(["step", run ? 1 : 0]);
      }
      // the body turns toward where it walks (VRM faces +z → rotation.y = atan2(x, z))
      w.face += wrapAngle(Math.atan2(w.x - ox, w.z - oz) - w.face) * (1 - Math.exp(-dt * 13));
    }
  }
  reachFrame(w, now, dt);
  // jump
  if (w.jump && w.grounded) {
    w.vy = JUMP_V;
    w.grounded = false;
    w.sfx.push(["jump", 0]);
  }
  w.jump = false;
  if (!w.grounded) {
    w.vy -= GRAVITY * dt;
    w.y += w.vy * dt;
    if (w.y + 1.78 > CORRIDOR_H - 0.05) {
      w.y = CORRIDOR_H - 0.05 - 1.78;
      w.vy = Math.min(0, w.vy);
    }
    if (w.y <= 0) {
      w.y = 0;
      w.vy = 0;
      w.grounded = true;
      w.sfx.push(["land", 0]);
    }
  }
  w.moving = moving;
  w.hurry = moving && run;
  w.air = !w.grounded;

  if (body) {
    body.position.set(w.x, w.y, w.z);
    body.rotation.y = w.face;
  }
  // pivot trails the body: fast across the floor, slower in height (jumps don't jolt the view)
  const kh = 1 - Math.exp(-dt * 20);
  const kv = 1 - Math.exp(-dt * 9);
  w.px += (w.x - w.px) * kh;
  w.pz += (w.z - w.pz) * kh;
  w.py += (w.y + EYE_Y - w.py) * kv;

  // field of view: a fixed horizontal width (~82°) whatever the screen shape
  const hfov = mode === "first" ? 86 : 82;
  const vfov = Math.min(78, Math.max(42, (2 * Math.atan(Math.tan((hfov * Math.PI) / 360) / aspect) * 180) / Math.PI));
  w.fov += (vfov - w.fov) * (1 - Math.exp(-dt * 12));
  if (Math.abs(camera.fov - w.fov) > 0.01) {
    camera.fov = w.fov;
    camera.updateProjectionMatrix();
  }

  if (mode === "first") {
    if (body) body.visible = false;
    const bob = moving && w.grounded ? Math.sin(w.bobT) * 0.018 : 0;
    camera.position.set(w.x, w.py + 0.06 + bob, w.z);
    // reaching for something: lean in toward it and dip the head a touch
    if (w.reach && w.reachK > 0) {
      vBack.set(w.reach.x - w.x, w.reach.y - camera.position.y, w.reach.z - w.z);
      const d = vBack.length();
      if (d > 1e-3) camera.position.addScaledVector(vBack, (Math.min(0.16, d * 0.25) * w.reachK) / d);
    }
    camera.rotation.set(w.pitch - w.reachK * 0.05, w.yaw, 0, "YXZ");
    return;
  }
  // over the right shoulder: pull in at once when a wall / the ceiling is in the way, ease back out
  const cp = Math.cos(w.pitch);
  vFwd.set(-sin * cp, Math.sin(w.pitch), -cos * cp);
  vOrigin.set(w.px + cos * CAM_SHOULDER, w.py, w.pz - sin * CAM_SHOULDER);
  vOrigin.x = Math.max(-w.hall.w / 2 + CAM_PAD, Math.min(w.hall.w / 2 - CAM_PAD, vOrigin.x));
  vOrigin.y = Math.min(CORRIDOR_H - CAM_PAD, vOrigin.y);
  vBack.copy(vFwd).negate();
  const free = Math.max(0, roomExit(vOrigin, vBack, CAM_DIST * w.zoom, w.hall) - 0.05);
  if (free < w.dist) w.dist = free;
  else w.dist += (free - w.dist) * (1 - Math.exp(-dt * 3.2));
  if (body) body.visible = w.dist > 0.55;
  camera.position.copy(vOrigin).addScaledVector(vFwd, -w.dist);
  camera.rotation.set(w.pitch, w.yaw, 0, "YXZ");
}

/** Arm-out amount (0..1) at `t` seconds into the touch motion. */
function reachCurve(t: number) {
  if (t <= 0) return 0;
  if (t < REACH_HIT) {
    const u = t / REACH_HIT;
    return u * u * (3 - 2 * u);
  }
  if (t < REACH_HOLD) return 1;
  if (t < REACH_END) {
    const u = (t - REACH_HOLD) / (REACH_END - REACH_HOLD);
    return 1 - u * u * (3 - 2 * u);
  }
  return 0;
}

/** Runs the touch motion: the body turns to the spot, the arm goes out, and the pick lands when the hand gets there. */
function reachFrame(w: Walker, now: number, dt: number) {
  const r = w.reach;
  if (!r) {
    w.reachK = 0;
    return;
  }
  if (r.t0 < 0) r.t0 = now;
  const t = now - r.t0;
  w.reachK = reachCurve(t);
  // face what you're touching (VRM faces +z → rotation.y = atan2(x, z))
  if (t < REACH_HOLD) w.face += wrapAngle(Math.atan2(r.x - w.x, r.z - w.z) - w.face) * (1 - Math.exp(-dt * 16));
  if (!r.hit && t >= REACH_HIT) {
    r.hit = true;
    w.commit = r.id;
  }
  if (t >= REACH_END) {
    w.reach = null;
    w.reachK = 0;
  }
}

function freshWalker(keys: Set<string>, zoom = 1, hall: Hall = CLASSIC_HALL, gates: Gate[] = []): Walker {
  return {
    x: 0,
    z: START_Z,
    y: 0,
    vy: 0,
    grounded: true,
    yaw: 0,
    pitch: -0.06,
    tYaw: 0,
    tPitch: -0.06,
    slowUntil: 0,
    sx: 0,
    sz: 0,
    keys,
    run: false,
    jump: false,
    turn: false,
    moveTo: null,
    bobT: 0,
    moving: false,
    hurry: false,
    air: false,
    face: Math.PI,
    phase: 0,
    px: 0,
    py: EYE_Y,
    pz: START_Z,
    dist: CAM_DIST * zoom,
    zoom,
    fov: 62,
    sfx: [],
    foot: 0,
    blocked: false,
    locked: false,
    reach: null,
    reachK: 0,
    commit: null,
    hall,
    gates,
    exit: null,
    exited: false,
  };
}

/** The player's own profile VRM. Position / facing are written by rigFrame; this only poses the bones. */
function Player({ walker, body, seat, lowDetail }: { walker: RefObject<Walker>; body: RefObject<THREE.Group | null>; seat: number; lowDetail: boolean }) {
  const character = useMyCharacter((st) => st.character);
  const look = useMemo(() => resolveLook(Math.max(0, seat), ["none"], character ?? undefined), [seat, character]);
  const pose = (o: Float32Array, t: number) => {
    const w = walker.current;
    setBone(o, "rightUpperArm", 0, 0, -0.12);
    setBone(o, "leftUpperArm", 0, 0, 0.12);
    if (w.air) {
      addCrouch(o, 0.45);
      setBone(o, "rightUpperArm", -0.5, 0, -0.5);
      setBone(o, "leftUpperArm", -0.5, 0, 0.5);
    } else if (w.moving) {
      addWalk(o, w.phase, w.hurry ? 1 : 0.8);
      if (w.hurry) o[BODY.spine] += 0.1;
    } else {
      o[BODY.spine] += Math.sin(t * 1.7) * 0.025;
    }
    const r = w.reach;
    if (r && w.reachK > 0) {
      // the right arm swings forward-up to point at / touch the spot (−π/2 = straight ahead)
      const k = w.reachK;
      const flat = Math.hypot(r.x - w.x, r.z - w.z);
      const elev = Math.atan2(r.y - (w.y + SHOULDER_Y), Math.max(0.2, flat));
      const armX = Math.max(-2.9, Math.min(-0.35, -Math.PI / 2 - elev));
      setBone(o, "rightUpperArm", -0.05 + (armX + 0.05) * k, 0, -0.12 + 0.1 * k);
      setBone(o, "rightLowerArm", -0.25 * k, 0, 0);
      o[BODY.spine] += 0.06 * k * (flat < 1.2 ? 2 : 1); // lean in when it's close
      o[BODY.head] += Math.max(-0.4, Math.min(0.4, -elev * 0.6)) * k;
      return;
    }
    // the head turns a little toward where the camera looks
    const turn = wrapAngle(w.yaw + Math.PI - w.face);
    o[BODY.head + 1] += Math.max(-0.6, Math.min(0.6, turn * 0.5));
    o[BODY.head] += Math.max(-0.3, Math.min(0.3, -w.pitch * 0.5));
  };
  return (
    <group ref={body} position={[0, 0, START_Z]} rotation-y={Math.PI} userData={{ player: true }}>
      <VrmBody
        look={look}
        seed={Math.max(0, seat) * 17 + 3}
        headY={HEAD_Y}
        pose={pose}
        face={() => ({ surprised: 0.15 })}
        lowDetail={lowDetail}
        follow={16}
        fallback={
          <mesh position={[0, 0.8, 0]} scale={[0.3, 0.8, 0.25]}>
            <sphereGeometry args={[1, 14, 10]} />
            <meshBasicMaterial color="#0c0a09" transparent opacity={0.5} />
          </mesh>
        }
      />
    </group>
  );
}

/** While the mouse is locked, a left click picks whatever the crosshair (screen centre) is on. */
/** What the crosshair is on: a prop (classic: pick it) or an open doorway (탈출 모드: go through it). */
export type Aim = { kind: "prop"; id: string; at: THREE.Vector3 } | { kind: "gate"; move: EscapeMove; at: THREE.Vector3 };
const AIM_RANGE = 30;
const aimKey = (a: Aim | null) => (!a ? "" : a.kind === "prop" ? `p:${a.id}` : `g:${a.move}`);

/**
 * Casts the screen-centre ray. `pickRef` answers on demand (a click); every ~80 ms it also
 * reports what's under the crosshair through `onAim`, only when that changes.
 */
function CenterPicker({ pickRef, onAim, props, gates }: { pickRef: RefObject<(() => Aim | null) | null>; onAim: RefObject<((a: Aim | null) => void) | null>; props: boolean; gates: boolean }) {
  const get = useThree((s) => s.get);
  const last = useRef({ key: "", t: 0 });
  useEffect(() => {
    const ray = new THREE.Raycaster();
    ray.far = AIM_RANGE;
    const centre = new THREE.Vector2(0, 0);
    pickRef.current = () => {
      if (!props && !gates) return null;
      const { camera, scene } = get();
      ray.setFromCamera(centre, camera);
      for (const hit of ray.intersectObjects(scene.children, true)) {
        let o: THREE.Object3D | null = hit.object;
        let player = false;
        while (o) {
          if (props && o.userData?.pickId) return { kind: "prop", id: String(o.userData.pickId), at: hit.point.clone() };
          if (gates && o.userData?.gateMove) return { kind: "gate", move: o.userData.gateMove as EscapeMove, at: hit.point.clone() };
          if (o.userData?.player) player = true;
          o = o.parent;
        }
        if (!player && hit.object.visible && !(hit.object.userData?.pickId || hit.object.userData?.gateMove)) return null; // a wall / the floor is in front
      }
      return null;
    };
    return () => {
      pickRef.current = null;
    };
  }, [get, pickRef, props, gates]);
  useFrame(({ clock }) => reportAim(last.current, clock.elapsedTime, pickRef.current, onAim.current));
  return null;
}

function reportAim(last: { key: string; t: number }, now: number, pick: (() => Aim | null) | null, onAim: ((a: Aim | null) => void) | null) {
  if (now - last.t < 0.08 || !pick || !onAim) return;
  last.t = now;
  const a = pick();
  const key = aimKey(a);
  if (key === last.key) return;
  last.key = key;
  onAim(a);
}

function readCam(): CorridorCam {
  try {
    return localStorage.getItem(CAM_KEY) === "first" ? "first" : "third";
  } catch {
    return "third";
  }
}

const STICK_R = 44;

/** Bottom-left thumb stick. Pushed to the rim = hurry. */
function Stick({ onMove }: { onMove: (v: { x: number; z: number } | null) => void }) {
  const base = useRef<{ x: number; y: number; id: number } | null>(null);
  const [knob, setKnob] = useState<{ dx: number; dy: number } | null>(null);
  const end = () => {
    base.current = null;
    setKnob(null);
    onMove(null);
  };
  const clampTo = (cx: number, cy: number, b: { x: number; y: number }) => {
    let dx = cx - b.x;
    let dy = cy - b.y;
    const l = Math.hypot(dx, dy);
    if (l > STICK_R) {
      dx = (dx / l) * STICK_R;
      dy = (dy / l) * STICK_R;
    }
    return { dx, dy, l };
  };
  return (
    <div
      className="absolute bottom-3 left-3 z-20 touch-none select-none"
      style={{ width: STICK_R * 2 + 16, height: STICK_R * 2 + 16 }}
      aria-label="이동 조이스틱"
      onPointerDown={(e) => {
        e.stopPropagation();
        if (base.current) return;
        const r = e.currentTarget.getBoundingClientRect();
        const b = { x: r.left + r.width / 2, y: r.top + r.height / 2, id: e.pointerId };
        base.current = b;
        e.currentTarget.setPointerCapture(e.pointerId);
        const { dx, dy } = clampTo(e.clientX, e.clientY, b);
        setKnob({ dx, dy });
        onMove({ x: dx / STICK_R, z: -dy / STICK_R });
      }}
      onPointerMove={(e) => {
        e.stopPropagation();
        const b = base.current;
        if (!b || b.id !== e.pointerId) return;
        const { dx, dy, l } = clampTo(e.clientX, e.clientY, b);
        setKnob({ dx, dy });
        onMove(l < 5 ? { x: 0, z: 0 } : { x: dx / STICK_R, z: -dy / STICK_R });
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        if (base.current?.id === e.pointerId) end();
      }}
      onPointerCancel={end}
    >
      <div className="pointer-events-none absolute inset-2 rounded-full border-2 border-white/25 bg-black/35" />
      <div
        className="pointer-events-none absolute flex h-12 w-12 items-center justify-center rounded-full border-2 border-white/60 bg-white/20 text-[10px] font-bold text-white/80"
        style={{ left: STICK_R + 8 - 24 + (knob?.dx ?? 0), top: STICK_R + 8 - 24 + (knob?.dy ?? 0) }}
      >
        {knob ? "" : "이동"}
      </div>
    </div>
  );
}

const MOVE_KEYS = new Set([...KEY_FWD, ...KEY_BACK, ...KEY_LEFT, ...KEY_RIGHT, "ShiftLeft", "ShiftRight"]);

const GATE_AIM: Record<EscapeMove, { color: string; verb: string }> = {
  back: { color: "#fbbf24", verb: "되돌아가기" },
  forward: { color: "#34d399", verb: "다음 복도로" },
  up: { color: "#38bdf8", verb: "계단 위로" },
  down: { color: "#fb7185", verb: "계단 아래로" },
};

/** The FPS-style crosshair in the middle of the view; it opens up and names what it's on. */
function Crosshair({ aim, label, sub, color, touch, onAct, actLabel }: { aim: boolean; label: string; sub: string; color: string; touch: boolean; onAct: () => void; actLabel: string }) {
  return (
    <>
      <div className="pointer-events-none absolute top-1/2 left-1/2 z-20 -translate-x-1/2 -translate-y-1/2" aria-hidden>
        <div className="relative transition-all duration-150" style={{ width: aim ? 34 : 22, height: aim ? 34 : 22 }}>
          {/* four ticks */}
          {[0, 90, 180, 270].map((r) => (
            <span key={r} className="absolute top-1/2 left-1/2 block h-[2px] origin-left rounded-full shadow-[0_0_2px_rgba(0,0,0,.9)]" style={{ width: aim ? 7 : 6, background: aim ? color : "rgba(255,255,255,.9)", transform: `rotate(${r}deg) translateX(${aim ? 10 : 5}px)` }} />
          ))}
          <span className="absolute top-1/2 left-1/2 block h-[5px] w-[5px] -translate-x-1/2 -translate-y-1/2 rounded-full shadow-[0_0_2px_rgba(0,0,0,.9)]" style={{ background: aim ? color : "rgba(255,255,255,.95)" }} />
          {aim && <span className="absolute inset-0 rounded-full border-2" style={{ borderColor: color, boxShadow: `0 0 10px ${color}88` }} />}
        </div>
      </div>
      {aim && (
        <div className="pointer-events-none absolute top-[calc(50%+26px)] left-1/2 z-20 -translate-x-1/2 text-center" role="status" aria-live="polite">
          <div className="rounded-xl border bg-black/75 px-3 py-1 text-sm font-black whitespace-nowrap text-white shadow-lg backdrop-blur-sm" style={{ borderColor: color }}>
            {label}
          </div>
          {!touch && <div className="mt-1 text-[11px] font-bold whitespace-nowrap text-white/85 [text-shadow:0_1px_2px_#000]">{sub}</div>}
        </div>
      )}
      {aim && touch && (
        <button
          type="button"
          className="absolute right-3 bottom-32 z-20 flex h-16 w-16 touch-none flex-col items-center justify-center rounded-full border-2 text-[11px] font-black text-white select-none active:scale-95"
          style={{ borderColor: color, background: `${color}55` }}
          onPointerDown={(e) => {
            e.stopPropagation();
            onAct();
          }}
          aria-label={actLabel}
        >
          <span className="text-lg leading-none">🎯</span>
          {actLabel}
        </button>
      )}
    </>
  );
}

function isTyping(t: EventTarget | null) {
  return t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
}

export default function CorridorScene(p: CorridorSceneProps) {
  const walker = useRef<Walker>(freshWalker(new Set()));
  const actKey = useRef<(() => void) | null>(null);
  const drag = useRef<{ x: number; y: number; id: number; moved: boolean; touch: boolean } | null>(null);
  const body = useRef<THREE.Group>(null);
  const stage = useRef<HTMLDivElement>(null);
  const pickAtCentre = useRef<(() => Aim | null) | null>(null);
  const [aim, setAim] = useState<Aim | null>(null);
  const onAimRef = useRef<((a: Aim | null) => void) | null>(setAim);
  /** The mouse just picked with the crosshair: the floor under it mustn't also start a walk. */
  const floorBlockUntil = useRef(0);
  const onPickRef = useRef(p.onPick);
  const onExitRef = useRef<((m: EscapeMove) => void) | null>(p.escape?.onExit ?? null);
  const hall = p.hall ?? CLASSIC_HALL;
  const dark = !!p.escape?.dark;
  const openKey = p.escape ? p.escape.open.join(",") : "";
  const [cam, setCam] = useState<CorridorCam>(readCam);
  const [locked, setLocked] = useState(false);
  const [touch] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches);
  const lamps = p.props.filter((x) => x.kind === "lamp");
  const blocks = useMemo(() => blockersOf(p.props, hall), [p.props, hall]);
  // touching a prop: the character reaches for it first; the pick lands when the hand gets there (rigFrame → CameraRig)
  const reachFor = (id: string, at: THREE.Vector3) => {
    const w = walker.current;
    if (w.reach && !w.reach.hit) w.reach = { ...w.reach, id, x: at.x, y: at.y, z: at.z }; // changed your mind mid-reach
    else w.reach = { id, x: at.x, y: at.y, z: at.z, t0: -1, hit: false };
    getStrangeCorridorSound().play("reach");
  };
  const canAimProps = !!p.onPick;
  const canAimGates = !!p.escape && p.escape.open.length > 0;
  const aimed = aim && ((aim.kind === "prop" && canAimProps) || (aim.kind === "gate" && canAimGates && !!p.escape?.open.includes(aim.move))) ? aim : null;
  const aimedId = aimed?.kind === "prop" ? aimed.id : null;
  /** Click / E / 🎯: act on whatever the crosshair is on right now. */
  const actOnAim = () => {
    const hit = pickAtCentre.current?.();
    if (!hit) return false;
    if (hit.kind === "prop" && onPickRef.current) {
      reachFor(hit.id, hit.at);
      return true;
    }
    if (hit.kind === "gate" && onExitRef.current && p.escape?.open.includes(hit.move) && !walker.current.exited) {
      walker.current.exited = true;
      onExitRef.current(hit.move);
      return true;
    }
    return false;
  };
  const nodes: ReactNode[] = p.props.map((x) => <PropNode key={x.id} p={x} theme={p.theme} hall={hall} selected={x.id === p.selectedId} revealed={x.id === p.revealId} aimed={x.id === aimedId} onPick={p.onPick ? reachFor : null} />);
  const aimProp = aimedId ? p.props.find((x) => x.id === aimedId) : null;
  const picked = !!aimedId && aimedId === p.selectedId;
  const aimText = aimed?.kind === "gate" ? (aimed.move === "up" ? p.escape!.upLabel : aimed.move === "down" ? p.escape!.downLabel : aimed.move === "forward" ? "▶ 다음 복도" : "◀ 되돌아가기") : aimProp ? `${aimProp.icon && aimProp.kind !== "poster" ? `${aimProp.icon} ` : ""}${aimProp.kind === "door" ? `${aimProp.label}호 문` : KIND_LABEL[aimProp.kind]}${aimProp.hidden ? " (있던 자리)" : ""}` : "";
  const aimSub = aimed?.kind === "gate" ? `클릭 · E — ${GATE_AIM[aimed.move].verb}` : picked ? "✔ 지목함 · 아래에서 확정하세요" : "클릭 · E — 지목하기";
  const aimColor = aimed?.kind === "gate" ? GATE_AIM[aimed.move].color : picked ? "#38bdf8" : "#fde047";
  const showCrosshair = canAimProps || canAimGates;
  const high = !p.lowDetail;
  const L = LOOKS[p.theme];

  useEffect(() => {
    onPickRef.current = p.onPick;
    onExitRef.current = p.escape?.onExit ?? null;
    onAimRef.current = setAim;
  }, [p.onPick, p.escape?.onExit]);

  // back to the entrance for every new corridor (the zoom stays)
  const hallLen = hall.len;
  const hallW = hall.w;
  useEffect(() => {
    const old = walker.current;
    const h = { len: hallLen, w: hallW };
    const open = openKey ? openKey.split(",") : [];
    walker.current = freshWalker(old.keys, old.zoom, h, escapeGates(h).filter((g) => open.includes(g.move)));
    walker.current.locked = old.locked;
  }, [p.resetKey, openKey, hallLen, hallW]);

  useEffect(() => {
    const k = walker.current.keys;
    const down = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) walker.current.jump = true;
        return;
      }
      if (e.code === "KeyR" && !e.repeat) {
        walker.current.turn = true;
        return;
      }
      if ((e.code === "KeyE" || e.code === "KeyF") && !e.repeat) {
        actKey.current?.();
        return;
      }
      if (!MOVE_KEYS.has(e.code)) return;
      if (e.code.startsWith("Arrow")) e.preventDefault();
      k.add(e.code);
    };
    const up = (e: KeyboardEvent) => k.delete(e.code);
    const blur = () => k.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      k.clear();
    };
  }, []);

  // right-click mouse lock (ESC releases), wheel zoom
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    let was = false;
    const onLock = () => {
      const now = document.pointerLockElement === el;
      if (now !== was) getStrangeCorridorSound().play(now ? "lock" : "unlock");
      was = now;
      walker.current.locked = now;
      setLocked(now);
    };
    let zoomAt = 0;
    const onMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== el) return;
      const w = walker.current;
      w.tYaw -= e.movementX * LOOK_X;
      w.tPitch = Math.max(-1.1, Math.min(0.6, w.tPitch - e.movementY * LOOK_Y));
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const w = walker.current;
      const z = Math.max(0.6, Math.min(1.5, w.zoom * (e.deltaY > 0 ? 1.07 : 0.93)));
      if (z !== w.zoom && performance.now() - zoomAt > 70) {
        zoomAt = performance.now();
        getStrangeCorridorSound().play("zoom", e.deltaY > 0 ? 1 : 0);
      }
      w.zoom = z;
    };
    const noMenu = (e: Event) => e.preventDefault();
    document.addEventListener("pointerlockchange", onLock);
    document.addEventListener("mousemove", onMove);
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("contextmenu", noMenu);
    return () => {
      document.removeEventListener("pointerlockchange", onLock);
      document.removeEventListener("mousemove", onMove);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("contextmenu", noMenu);
      if (document.pointerLockElement === el) document.exitPointerLock?.();
    };
  }, []);

  useEffect(() => {
    actKey.current = () => {
      actOnAim();
    };
  });

  const onFloor = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 8 || document.pointerLockElement || performance.now() < floorBlockUntil.current) return;
    e.stopPropagation();
    walker.current.moveTo = [e.point.x, e.point.z];
    getStrangeCorridorSound().play("moveTo");
  };

  return (
    <div
      ref={stage}
      className="relative h-full w-full"
      style={{ touchAction: "none" }}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse" && e.button === 2) {
          if (!locked) stage.current?.requestPointerLock?.();
          return;
        }
        if (locked && e.pointerType === "mouse" && e.button === 0) {
          actOnAim();
          return;
        }
        if (drag.current) return;
        drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, touch: e.pointerType === "touch" };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (!d.moved && Math.hypot(dx, dy) < 6) return;
        d.moved = true;
        const w = walker.current;
        w.tYaw -= dx * LOOK_X * (d.touch ? 1.5 : 1.1);
        w.tPitch = Math.max(-1.1, Math.min(0.6, w.tPitch - dy * LOOK_Y * (d.touch ? 1.3 : 1.1)));
        d.x = e.clientX;
        d.y = e.clientY;
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        if (d?.id !== e.pointerId) return;
        drag.current = null;
        // a mouse click (not a drag) acts on what the crosshair is on — wherever the pointer is
        if (!d.moved && e.pointerType === "mouse" && e.button === 0 && actOnAim()) floorBlockUntil.current = performance.now() + 250;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onPointerLeave={(e) => {
        if (drag.current?.id === e.pointerId) drag.current = null;
      }}
    >
      <div className="h-full w-full" style={{ cursor: showCrosshair || locked ? "none" : "default" }}>
      <Canvas onCreated={fastShaders} dpr={high ? [1, 1.75] : 1} gl={{ antialias: high, powerPreference: "high-performance" }} camera={{ fov: 62, position: [0, 1.6, START_Z], near: 0.05, far: 40 }}>
        <color attach="background" args={[L.fog]} />
        <fog attach="fog" args={dark ? [L.fog, 2.5, 12] : [L.fog, 7, Math.max(19, hall.len + 4) - p.dread * 4]} />
        <AdaptiveResolution max={1.75} />
        <CameraRig walker={walker} blocks={blocks} mode={cam} body={body} onPick={onPickRef} onExit={onExitRef} />
        <CenterPicker pickRef={pickAtCentre} onAim={onAimRef} props={canAimProps} gates={canAimGates} />
        <Player walker={walker} body={body} seat={p.seat} lowDetail={p.lowDetail} />
        <StudioEnvironment intensity={(0.12 - p.dread * 0.05) * (dark ? 0.3 : 1)} />
        <ambientLight intensity={(0.16 - p.dread * 0.06) * (dark ? 0.35 : 1)} color={L.ambient} />
        <hemisphereLight args={[L.ambient, "#1c1917", dark ? 0.05 : 0.14]} />
        <Lights lamps={lamps} dread={dark ? Math.max(0.6, p.dread) : p.dread} theme={p.theme} dim={dark ? 0.3 : 1} />
        {dark && <Torch />}
        <Shell theme={p.theme} props={p.props} high={high} onFloor={onFloor} hall={hall} escape={p.escape} />
        {nodes}
        {high && <PostFx bloom={0.45} ao />}
      </Canvas>
      </div>
      {(showCrosshair || locked) && (
        <Crosshair
          aim={!!aimed}
          label={aimText}
          sub={aimSub}
          color={aimColor}
          touch={touch}
          actLabel={aimed?.kind === "gate" ? "이동" : "지목"}
          onAct={() => {
            actOnAim();
          }}
        />
      )}
      <button
        type="button"
        className="absolute top-10 left-2 z-20 rounded-full border border-white/20 bg-black/55 px-2.5 py-1 text-[11px] font-bold text-white/85 hover:bg-black/70"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          const next: CorridorCam = cam === "third" ? "first" : "third";
          getStrangeCorridorSound().play("cam");
          setCam(next);
          try {
            localStorage.setItem(CAM_KEY, next);
          } catch {
            /* private mode */
          }
          e.currentTarget.blur();
        }}
        aria-label="시점 바꾸기"
      >
        {cam === "third" ? "👤 3인칭" : "👁️ 1인칭"}
      </button>
      <span className="pointer-events-none absolute top-[4.6rem] left-2 z-20 rounded-full bg-black/45 px-2 py-0.5 text-[10px] font-bold text-white/70">
        {THEME_INFO[p.theme].icon} {THEME_INFO[p.theme].name} {p.escape ? p.escape.floorLabel : `${floorOf(p.props)}층`}
      </span>
      {touch && (
        <button
          type="button"
          className="absolute right-3 bottom-16 z-20 flex h-14 w-14 touch-none items-center justify-center rounded-full border-2 border-white/40 bg-white/15 text-[11px] font-bold text-white/90 select-none active:bg-white/30"
          onPointerDown={(e) => {
            e.stopPropagation();
            walker.current.jump = true;
          }}
          aria-label="점프"
        >
          점프
        </button>
      )}
      <Stick
        onMove={(v) => {
          walker.current.sx = v?.x ?? 0;
          walker.current.sz = v?.z ?? 0;
          walker.current.run = !!v && Math.hypot(v.x, v.z) > 0.92;
          if (v) walker.current.moveTo = null;
        }}
      />
    </div>
  );
}
