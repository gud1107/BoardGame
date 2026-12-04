"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import VrmBody, { addCrouch, addWalk, BODY_DROP, setBone, type BodyFace } from "@/games/shared/three/VrmBody";
import type { PersonLook } from "@/games/shared/three/SeatedPerson";
import SpeechBubble from "@/games/shared/three/SpeechBubble";
import { FloatIcon, ImpactRing } from "@/games/shared/three/tablePieces";
import { AdaptiveResolution } from "@/games/shared/three/sceneFx";
import { labelTexture, type BubbleStyle } from "@/games/shared/three/tableKit";
import { COL_SHORT, COLS, ROWS, SEAT_COLORS, SEAT_GLYPHS } from "../data";
import { beatClock, proctorOf, subjectOf, suspicionOf, type AidKind, type BeatRecord, type GameState, type PeriodResult, type Seat, type StudentMove, type Watch } from "../engine";
import { resolveLook } from "@/lib/character/avatar";
import { inUniform } from "./uniform";
import { fastShaders } from "@/games/shared/three/glSetup";

/**
 * 제1교시 부정행위 3D — 시험장 교실(boardGameRule/제1교시부정행위). 3분단 × 2줄 책상에 교복 입은 VRM
 * 수험생이 앉고, 감독관(그 교시의 플레이어, 교복 + 감독 명찰)이 교탁·분단 앞·복도·책상 옆을 걸어 다닌다.
 * 카메라는 칠판 위(교탁 쪽)에서 교실을 내려다본다 — 그래서 학생 기준 "왼쪽 분단"은 화면 오른쪽(바닥 글씨로 표시).
 *
 * 숨김 정보: 이 장면은 보는 좌석의 `examView`만 쓴다. 한 순간 동안 보이는 것 = 공개 기록(직전 순간의 감시 위치,
 * 부스럭·화장실·적발·지목·검사)과 제출 여부, 그리고 **내 자리의 내 행동**(v.moves[me]) / 감독관이면 내 선택
 * (v.proctorMove)뿐. 남의 실제 행동(👀📝🧴)은 교시가 끝나 공개된 뒤(review) 기록을 순간별로 다시 재생한다.
 */

export interface Classroom3DProps {
  v: GameState;
  me: Seat;
  names: Record<Seat, string>;
  looks: PersonLook[];
  lowDetail: boolean;
}

const HEAD_Y = 1.42;
/** Seated: how far the body sinks, as a fraction of HEAD_Y (hips onto the chair). */
const SEAT_DROP = 0.27;
const COL_X = [-1.95, 0, 1.95];
const DESK_Z = [-1.0, 0.65];
const CHAIR_DZ = 0.5;
const AISLES = [-2.95, -0.975, 0.975, 2.95];
const LANE_Z = -2.2;
const BACK_LANE_Z = 2.05;
const WALL_X = 3.7;
const BACK_Z = 2.75;
const FRONT_DOOR_Z = -2.45;
const PODIUM = new THREE.Vector3(0, 0, -2.95);

const deskPos = (d: number) => ({ x: COL_X[Math.floor(d / ROWS)], z: DESK_Z[d % ROWS] });
const chairPos = (d: number) => {
  const p = deskPos(d);
  return new THREE.Vector3(p.x, 0, p.z + CHAIR_DZ);
};
const nearestAisle = (x: number) => AISLES.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a));

const NG: BubbleStyle = { bg: "rgba(254,226,226,0.97)", fg: "#7f1d1d", border: "#ef4444" };
const MEH: BubbleStyle = { bg: "rgba(241,245,249,0.97)", fg: "#334155", border: "#94a3b8" };

/* ── acts ─────────────────────────────────────────── */

type StudentAct = "write" | "done" | "peek" | "note" | "eraser" | "handUp" | "rustle" | "caught" | "protest" | "out" | "toilet";
type ProctorAct = "podium" | "stand" | "flash" | "search" | "point" | "hallway";

interface StudentSpec {
  key: string;
  seat: Seat | null;
  desk: number;
  look: PersonLook;
  seed: number;
  color: string;
  name: string;
  act: StudentAct;
  /** restarts the act's timeline when it changes */
  actKey: string;
  /** world direction (x, z) the act aims at — a neighbour for 👀, the 📝 target */
  aim: { x: number; z: number } | null;
  /** 🚻 trip length in seconds (shorter in the replay) */
  tripS: number;
  face: BodyFace;
  icon: string | null;
  ring: string | null;
  card: "yellow" | "red" | null;
  me: boolean;
  out: boolean;
  bagOpen: boolean;
}

interface ProctorSpec {
  seat: Seat;
  look: PersonLook;
  name: string;
  color: string;
  spot: THREE.Vector3;
  yaw: number;
  /** a new key re-routes the walk */
  spotKey: string;
  act: ProctorAct;
  face: BodyFace;
  bubble: { text: string; style: BubbleStyle; key: string } | null;
  icon: string | null;
  beamCol: number | null;
}

/** Arms resting on the desk, sitting (`sit` 1) or standing (0). */
function seatedBase(o: Float32Array, sit: number) {
  setBone(o, "rightUpperLeg", -1.45 * sit);
  setBone(o, "leftUpperLeg", -1.45 * sit);
  setBone(o, "rightLowerLeg", 1.5 * sit);
  setBone(o, "leftLowerLeg", 1.5 * sit);
  o[BODY_DROP] = SEAT_DROP * sit;
  setBone(o, "leftUpperArm", -0.5 * sit, 0, 0.12);
  setBone(o, "rightUpperArm", -0.5 * sit, 0, -0.12);
  setBone(o, "leftLowerArm", -1.3 * sit - 0.2);
  setBone(o, "rightLowerArm", -1.3 * sit - 0.2);
}

/** Head yaw toward a world direction for a student facing −z (figure's left = world −x, Euler y+ turns left). */
function turnToward(aim: { x: number; z: number }) {
  return THREE.MathUtils.clamp(Math.atan2(-aim.x, -aim.z), -1.2, 1.2);
}

function studentPose(o: Float32Array, s: StudentSpec, t: number, age: number, sit: number, walking: number, phase: number) {
  seatedBase(o, sit);
  if (walking > 0) {
    setBone(o, "leftUpperArm", 0.05, 0, 0.06);
    setBone(o, "rightUpperArm", 0.05, 0, -0.06);
    setBone(o, "leftLowerArm", -0.2);
    setBone(o, "rightLowerArm", -0.2);
    addWalk(o, phase, walking);
    return;
  }
  if (sit < 0.6) {
    // standing up / sitting down on a 🚻 trip
    setBone(o, "spine", 0.25 * sit);
    return;
  }
  const breathe = Math.sin(t * 1.4 + s.desk) * 0.015;
  switch (s.act) {
    case "write":
    case "toilet": {
      setBone(o, "spine", 0.14 + breathe);
      setBone(o, "head", 0.42, Math.sin(t * 0.7 + s.desk) * 0.06);
      setBone(o, "rightUpperArm", -0.62 + Math.sin(t * 9 + s.desk) * 0.04, 0, 0.12 + Math.sin(t * 6.5) * 0.06);
      setBone(o, "rightLowerArm", -1.45, Math.sin(t * 11) * 0.18);
      break;
    }
    case "done":
      setBone(o, "spine", 0.04 + breathe);
      setBone(o, "head", 0.08, Math.sin(t * 0.5 + s.desk) * 0.25);
      setBone(o, "leftUpperArm", -0.45, 0, -0.15);
      setBone(o, "rightUpperArm", -0.45, 0, 0.15);
      setBone(o, "leftLowerArm", -1.7);
      setBone(o, "rightLowerArm", -1.7);
      break;
    case "peek": {
      // quick sideways glances, back to the paper in between
      const yaw = s.aim ? turnToward(s.aim) : 0.7;
      const look = Math.max(0, Math.sin(age * 2.1 - 0.4)) ** 0.5;
      setBone(o, "spine", 0.12, yaw * 0.12 * look, -Math.sign(yaw) * 0.07 * look);
      setBone(o, "chest", 0, yaw * 0.2 * look);
      setBone(o, "head", 0.18 * look + 0.4 * (1 - look), yaw * 0.75 * look);
      setBone(o, "rightUpperArm", -0.62, 0, 0.12);
      setBone(o, "rightLowerArm", -1.45, Math.sin(t * 11) * 0.12 * (1 - look));
      break;
    }
    case "note": {
      const yaw = s.aim ? turnToward(s.aim) : -0.8;
      const reach = Math.min(1, age / 0.8) * (0.85 + Math.sin(age * 4) * 0.15);
      const behind = s.aim ? s.aim.z > 0.4 && Math.abs(s.aim.x) < 0.5 : false;
      const ahead = s.aim ? s.aim.z < -0.4 && Math.abs(s.aim.x) < 0.5 : false;
      setBone(o, "head", 0.1, yaw * 0.7);
      setBone(o, "chest", 0, yaw * 0.3 * reach);
      if (behind) {
        setBone(o, "rightUpperArm", 0.55 * reach, 0, -0.35);
        setBone(o, "rightLowerArm", -0.35);
      } else if (ahead) {
        setBone(o, "rightUpperArm", -1.45 * reach - 0.3, 0, 0.05);
        setBone(o, "rightLowerArm", -0.25);
        setBone(o, "spine", 0.25 * reach);
      } else if (yaw < 0) {
        // target on the figure's right: arm out sideways under the desk line
        setBone(o, "rightUpperArm", -0.35, 0, -1.15 * reach);
        setBone(o, "rightLowerArm", -0.3);
      } else {
        setBone(o, "rightUpperArm", -1.1 * reach - 0.3, 0, 0.75 * reach);
        setBone(o, "rightLowerArm", -0.35);
      }
      break;
    }
    case "eraser":
      // hunched over, eraser cupped near the face
      setBone(o, "spine", 0.24 + breathe);
      setBone(o, "head", 0.62, Math.sin(age * 1.3) * 0.08);
      setBone(o, "rightUpperArm", -0.75, 0, 0.35);
      setBone(o, "rightLowerArm", -1.95);
      setBone(o, "leftUpperArm", -0.7, 0, -0.3);
      setBone(o, "leftLowerArm", -1.9);
      break;
    case "handUp":
      setBone(o, "spine", 0.02);
      setBone(o, "head", -0.05);
      setBone(o, "rightUpperArm", -2.95, 0, -0.12);
      setBone(o, "rightLowerArm", -0.15 + Math.sin(age * 5) * 0.08);
      break;
    case "rustle": {
      const k = Math.max(0, 1 - age / 2.8);
      setBone(o, "spine", 0.12, Math.sin(t * 17) * 0.06 * k, Math.sin(t * 23) * 0.07 * k);
      setBone(o, "head", 0.3, Math.sin(t * 8) * 0.35 * k);
      setBone(o, "rightUpperArm", -0.62 + Math.sin(t * 19) * 0.12 * k, 0, 0.12);
      setBone(o, "rightLowerArm", -1.45);
      break;
    }
    case "caught":
      setBone(o, "spine", 0.16);
      setBone(o, "head", 0.5 + Math.sin(age * 1.1) * 0.04);
      setBone(o, "leftUpperArm", -0.15, 0, 0.05);
      setBone(o, "rightUpperArm", -0.15, 0, -0.05);
      setBone(o, "leftLowerArm", -1.05);
      setBone(o, "rightLowerArm", -1.05);
      break;
    case "protest":
      setBone(o, "spine", -0.06);
      setBone(o, "head", -0.12, 0.15 * Math.sin(age * 3));
      setBone(o, "rightUpperArm", -1.5, 0, -0.35 + Math.sin(age * 6) * 0.1);
      setBone(o, "rightLowerArm", -0.6);
      setBone(o, "leftUpperArm", -1.2, 0, 0.35);
      setBone(o, "leftLowerArm", -0.8);
      break;
    case "out":
      setBone(o, "spine", 0.35);
      setBone(o, "head", 0.75);
      setBone(o, "leftUpperArm", -0.95, 0, -0.25);
      setBone(o, "rightUpperArm", -0.95, 0, 0.25);
      setBone(o, "leftLowerArm", -1.8);
      setBone(o, "rightLowerArm", -1.8);
      break;
  }
}

function proctorPose(o: Float32Array, act: ProctorAct, t: number, walking: number, phase: number) {
  // hands clasped behind the back
  setBone(o, "leftUpperArm", 0.3, 0, 0.12);
  setBone(o, "rightUpperArm", 0.3, 0, -0.12);
  setBone(o, "leftLowerArm", -1.0);
  setBone(o, "rightLowerArm", -1.0);
  if (walking > 0.05) {
    if (act === "flash") {
      setBone(o, "rightUpperArm", -0.9, 0, -0.05);
      setBone(o, "rightLowerArm", -0.2);
    }
    addWalk(o, phase, walking);
    return;
  }
  switch (act) {
    case "podium":
      setBone(o, "leftUpperArm", -0.5, 0, 0.2);
      setBone(o, "rightUpperArm", -0.5, 0, -0.2);
      setBone(o, "leftLowerArm", -0.75);
      setBone(o, "rightLowerArm", -0.75);
      setBone(o, "head", 0.22, Math.sin(t * 0.55) * 0.55);
      setBone(o, "spine", 0.08);
      break;
    case "stand":
    case "hallway":
      setBone(o, "head", 0.1, Math.sin(t * 0.45) * 0.45);
      break;
    case "flash":
      setBone(o, "rightUpperArm", -1.3, 0, -0.05 + Math.sin(t * 0.9) * 0.18);
      setBone(o, "rightLowerArm", -0.12);
      setBone(o, "head", 0.32, -Math.sin(t * 0.9) * 0.2);
      break;
    case "search":
      addCrouch(o, 0.75);
      setBone(o, "head", 0.5, Math.sin(t * 2) * 0.15);
      setBone(o, "rightUpperArm", -1.5, 0, -0.1);
      setBone(o, "leftUpperArm", -1.4, 0, 0.15);
      setBone(o, "rightLowerArm", -0.5 + Math.sin(t * 6) * 0.15);
      setBone(o, "leftLowerArm", -0.5);
      break;
    case "point":
      setBone(o, "rightUpperArm", -1.45, 0, -0.15);
      setBone(o, "rightLowerArm", -0.08);
      setBone(o, "head", 0.25);
      setBone(o, "spine", 0.08 + Math.sin(t * 10) * 0.01);
      break;
  }
}

/* ── props ────────────────────────────────────────── */

function Pencil() {
  return (
    <mesh position={[0, -0.07, 0.03]} rotation-x={0.6}>
      <cylinderGeometry args={[0.006, 0.006, 0.15, 6]} />
      <meshStandardMaterial color="#f2c230" />
    </mesh>
  );
}
function NotePaper() {
  return (
    <mesh position={[0, -0.09, 0.03]} rotation-x={0.3}>
      <boxGeometry args={[0.07, 0.05, 0.012]} />
      <meshStandardMaterial color="#fffbe8" emissive="#fff3b0" emissiveIntensity={0.4} />
    </mesh>
  );
}
function Eraser() {
  return (
    <group position={[0, -0.08, 0.03]}>
      <mesh>
        <boxGeometry args={[0.055, 0.028, 0.025]} />
        <meshStandardMaterial color="#f8fafc" />
      </mesh>
      <mesh position={[0.012, 0, 0]}>
        <boxGeometry args={[0.024, 0.03, 0.027]} />
        <meshStandardMaterial color="#2563eb" />
      </mesh>
    </group>
  );
}
function Flashlight() {
  return (
    <group position={[0, -0.08, 0.02]} rotation-x={Math.PI}>
      <mesh>
        <cylinderGeometry args={[0.02, 0.016, 0.16, 10]} />
        <meshStandardMaterial color="#1f2937" metalness={0.6} roughness={0.3} />
      </mesh>
      <mesh position={[0, 0.085, 0]}>
        <cylinderGeometry args={[0.026, 0.02, 0.02, 12]} />
        <meshBasicMaterial color="#fff7c2" toneMapped={false} />
      </mesh>
    </group>
  );
}

function Badge() {
  const tex = useMemo(() => labelTexture("감독관", "#facc15", { bg: "#fde047", fg: "#1f2937" }), []);
  return (
    <mesh position={[0.07, 0.02, 0.13]} rotation-x={-0.1}>
      <planeGeometry args={[0.16, 0.04]} />
      <meshBasicMaterial map={tex} transparent toneMapped={false} />
    </mesh>
  );
}

function NameTag({ text, color, y }: { text: string; color: string; y: number }) {
  const tex = useMemo(() => labelTexture(text, color), [text, color]);
  return (
    <sprite position={[0, y, 0]} scale={[0.86, 0.215, 1]} renderOrder={6}>
      <spriteMaterial map={tex} transparent depthWrite={false} depthTest={false} />
    </sprite>
  );
}

/* ── furniture ────────────────────────────────────── */

function Desk({ desk, color, card, bagOpen, mine }: { desk: number; color: string | null; card: StudentSpec["card"]; bagOpen: boolean; mine: boolean }) {
  const { x, z } = deskPos(desk);
  return (
    <group position={[x, 0, z]}>
      {/* desk */}
      <mesh position={[0, 0.72, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.66, 0.035, 0.46]} />
        <meshStandardMaterial color="#c9a36a" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.6, -0.02]}>
        <boxGeometry args={[0.6, 0.2, 0.36]} />
        <meshStandardMaterial color="#5b6471" metalness={0.3} roughness={0.6} />
      </mesh>
      {[-0.29, 0.29].map((lx) =>
        [-0.19, 0.19].map((lz) => (
          <mesh key={`${lx}${lz}`} position={[lx, 0.35, lz]}>
            <cylinderGeometry args={[0.012, 0.012, 0.7, 6]} />
            <meshStandardMaterial color="#8a919c" metalness={0.5} />
          </mesh>
        )),
      )}
      {/* answer sheet + seat number plate */}
      <mesh position={[0, 0.74, 0.04]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[0.3, 0.38]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.9} />
      </mesh>
      {color && (
        <mesh position={[-0.24, 0.741, -0.17]} rotation-x={-Math.PI / 2}>
          <circleGeometry args={[0.045, 20]} />
          <meshBasicMaterial color={color} toneMapped={false} />
        </mesh>
      )}
      {card && (
        <mesh position={[0.21, 0.745, -0.12]} rotation={[-Math.PI / 2, 0, 0.25]}>
          <planeGeometry args={[0.09, 0.13]} />
          <meshBasicMaterial color={card === "red" ? "#ef4444" : "#facc15"} toneMapped={false} />
        </mesh>
      )}
      {/* chair (seat toward +z, back further +z) */}
      <mesh position={[0, 0.43, CHAIR_DZ]} castShadow receiveShadow>
        <boxGeometry args={[0.4, 0.03, 0.38]} />
        <meshStandardMaterial color="#b98d57" roughness={0.65} />
      </mesh>
      <mesh position={[0, 0.72, CHAIR_DZ + 0.2]}>
        <boxGeometry args={[0.4, 0.26, 0.03]} />
        <meshStandardMaterial color="#b98d57" roughness={0.65} />
      </mesh>
      {[-0.18, 0.18].map((lx) =>
        [-0.16, 0.16].map((lz) => (
          <mesh key={`c${lx}${lz}`} position={[lx, 0.21, CHAIR_DZ + lz]}>
            <cylinderGeometry args={[0.01, 0.01, 0.42, 6]} />
            <meshStandardMaterial color="#8a919c" metalness={0.5} />
          </mesh>
        )),
      )}
      {/* bag hanging on the desk's right side (world +x) */}
      <group position={[0.38, 0.36, 0.05]}>
        <mesh castShadow>
          <boxGeometry args={[0.1, 0.3, 0.26]} />
          <meshStandardMaterial color={bagOpen ? "#1e3a8a" : "#334155"} roughness={0.8} />
        </mesh>
        <mesh position={[0.04, 0.15, 0]} rotation-z={bagOpen ? -1.1 : 0}>
          <boxGeometry args={[0.12, 0.02, 0.26]} />
          <meshStandardMaterial color="#1e293b" />
        </mesh>
      </group>
      {mine && (
        <mesh position={[0, 0.012, CHAIR_DZ - 0.15]} rotation-x={-Math.PI / 2}>
          <ringGeometry args={[0.5, 0.56, 48]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.85} toneMapped={false} />
        </mesh>
      )}
    </group>
  );
}

function useCanvasTex(w: number, h: number) {
  const [p] = useState(() => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return { c, g: c.getContext("2d")!, tex };
  });
  return p;
}

type Painter = { c: HTMLCanvasElement; g: CanvasRenderingContext2D; tex: THREE.CanvasTexture };

function paintBackBoard(p: Painter, title: string, sub: string) {
    const { g, c, tex } = p;
    g.fillStyle = "#1f4d3a";
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = "#a47a45";
    g.lineWidth = 18;
    g.strokeRect(9, 9, c.width - 18, c.height - 18);
    g.fillStyle = "#f8fafc";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = "bold 92px 'Nanum Pen Script', 'Gaegu', sans-serif";
    g.fillText(title, c.width / 2, 120);
    g.fillStyle = "#fde68a";
    g.font = "bold 58px 'Nanum Pen Script', 'Gaegu', sans-serif";
    g.fillText(sub, c.width / 2, 230);
    tex.needsUpdate = true;
}

function paintDial(p: Painter, clock: string) {
    const { g, c, tex } = p;
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.arc(128, 128, 120, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 12;
    g.strokeStyle = "#334155";
    g.stroke();
    const [h, m] = clock.split(":").map(Number);
    const hand = (ang: number, len: number, wdt: number) => {
      g.lineWidth = wdt;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(128, 128);
      g.lineTo(128 + Math.sin(ang) * len, 128 - Math.cos(ang) * len);
      g.stroke();
    };
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(128 + Math.sin(a) * 96, 128 - Math.cos(a) * 96);
      g.lineTo(128 + Math.sin(a) * 108, 128 - Math.cos(a) * 108);
      g.stroke();
    }
    g.strokeStyle = "#0f172a";
    hand((((h % 12) + m / 60) / 12) * Math.PI * 2, 58, 12);
    hand((m / 60) * Math.PI * 2, 88, 7);
    g.fillStyle = "#e11d48";
    g.font = "bold 30px sans-serif";
    g.textAlign = "center";
    g.fillText(clock, 128, 188);
    tex.needsUpdate = true;
}

/** The back board (뒷 게시판) and wall clock — the camera looks from the front, so they face it. */
function BackWall({ title, sub, clock }: { title: string; sub: string; clock: string }) {
  const board = useCanvasTex(1024, 320);
  const dial = useCanvasTex(256, 256);
  useEffect(() => paintBackBoard(board, title, sub), [board, title, sub]);
  useEffect(() => paintDial(dial, clock), [dial, clock]);
  return (
    <group position={[0, 0, BACK_Z]} rotation-y={Math.PI}>
      <mesh position={[0, 1.95, 0]}>
        <planeGeometry args={[9, 3.9]} />
        <meshStandardMaterial color="#e9e3d6" roughness={0.95} />
      </mesh>
      <mesh position={[-0.6, 1.95, 0.02]}>
        <planeGeometry args={[3.6, 1.12]} />
        <meshBasicMaterial map={board.tex} toneMapped={false} />
      </mesh>
      <mesh position={[2.0, 2.15, 0.03]}>
        <circleGeometry args={[0.34, 40]} />
        <meshBasicMaterial map={dial.tex} transparent toneMapped={false} />
      </mesh>
      {/* lockers */}
      {Array.from({ length: 8 }, (_, i) => (
        <mesh key={i} position={[-3.5 + i * 1.0, 0.45, 0.2]}>
          <boxGeometry args={[0.96, 0.9, 0.4]} />
          <meshStandardMaterial color={i % 2 ? "#94a3b8" : "#a3b0c2"} roughness={0.7} />
        </mesh>
      ))}
    </group>
  );
}

function Room() {
  return (
    <>
      <mesh rotation-x={-Math.PI / 2} receiveShadow position={[0, 0, -0.3]}>
        <planeGeometry args={[7.4, 6.6]} />
        <meshStandardMaterial color="#a77b4f" roughness={0.8} />
      </mesh>
      {/* floor boards */}
      {Array.from({ length: 13 }, (_, i) => (
        <mesh key={i} rotation-x={-Math.PI / 2} position={[-3.6 + i * 0.6, 0.002, -0.3]}>
          <planeGeometry args={[0.01, 6.6]} />
          <meshBasicMaterial color="#7d5835" />
        </mesh>
      ))}
      {/* hallway */}
      <mesh rotation-x={-Math.PI / 2} position={[WALL_X + 1.0, 0, -0.3]} receiveShadow>
        <planeGeometry args={[2, 6.6]} />
        <meshStandardMaterial color="#c9ccd1" roughness={0.6} />
      </mesh>
      {/* hallway wall: segments around the two door gaps, a glass strip on top */}
      {[
        [-3.6, FRONT_DOOR_Z - 0.55],
        [FRONT_DOOR_Z + 0.55, BACK_LANE_Z - 0.55],
        [BACK_LANE_Z + 0.55, BACK_Z],
      ].map(([z0, z1]) => (
        <mesh key={z0} position={[WALL_X, 0.6, (z0 + z1) / 2]}>
          <boxGeometry args={[0.1, 1.2, z1 - z0]} />
          <meshStandardMaterial color="#e2ddd2" roughness={0.9} />
        </mesh>
      ))}
      <mesh position={[WALL_X, 1.55, -0.42]}>
        <boxGeometry args={[0.06, 0.7, 6.3]} />
        <meshStandardMaterial color="#cfe8ff" transparent opacity={0.25} roughness={0.1} />
      </mesh>
      {/* window wall */}
      <mesh position={[-WALL_X, 1.95, -0.3]} rotation-y={Math.PI / 2}>
        <planeGeometry args={[6.6, 3.9]} />
        <meshStandardMaterial color="#e9e3d6" roughness={0.95} />
      </mesh>
      {[-2.2, -0.3, 1.6].map((z) => (
        <mesh key={z} position={[-WALL_X + 0.02, 1.7, z]} rotation-y={Math.PI / 2}>
          <planeGeometry args={[1.6, 1.3]} />
          <meshBasicMaterial color="#cde7ff" toneMapped={false} />
        </mesh>
      ))}
      {/* 교탁 */}
      <group position={PODIUM}>
        <mesh position={[0, 0.55, 0]} castShadow>
          <boxGeometry args={[1.1, 1.1, 0.55]} />
          <meshStandardMaterial color="#8a5a32" roughness={0.6} />
        </mesh>
        <mesh position={[0, 1.11, 0]}>
          <boxGeometry args={[1.2, 0.04, 0.62]} />
          <meshStandardMaterial color="#6b4423" />
        </mesh>
        <mesh position={[0.25, 1.14, 0]} rotation-x={-Math.PI / 2}>
          <planeGeometry args={[0.3, 0.4]} />
          <meshStandardMaterial color="#f1f5f9" />
        </mesh>
      </group>
    </>
  );
}

/** Column names on the floor in front of each 분단 (students' left = screen right from this camera). */
function ColumnLabels({ lit }: { lit: number | null }) {
  return (
    <>
      {Array.from({ length: COLS }, (_, c) => (
        <ColumnLabel key={c} c={c} lit={lit === c} />
      ))}
    </>
  );
}
function ColumnLabel({ c, lit }: { c: number; lit: boolean }) {
  const tex = useMemo(() => labelTexture(`${COL_SHORT[c]} 분단`, lit ? "#facc15" : "#64748b", { bg: lit ? "rgba(250,204,21,0.9)" : "rgba(15,23,42,0.6)", fg: lit ? "#1f2937" : "#e2e8f0" }), [c, lit]);
  return (
    <mesh position={[COL_X[c], 0.01, DESK_Z[0] - 0.62]} rotation={[-Math.PI / 2, 0, Math.PI]}>
      <planeGeometry args={[0.9, 0.225]} />
      <meshBasicMaterial map={tex} transparent toneMapped={false} />
    </mesh>
  );
}

/* ── flashlight beam ──────────────────────────────── */

function Beam({ col, fromRef }: { col: number; fromRef: { current: THREE.Vector3 | null } }) {
  const cone = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  const floor = useRef<THREE.MeshBasicMaterial>(null);
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const a = useMemo(() => new THREE.Vector3(), []);
  const b = useMemo(() => new THREE.Vector3(), []);
  const born = useRef<{ col: number; at: number } | null>(null);
  useFrame(({ clock }) => {
    const m = cone.current;
    const src = fromRef.current;
    if (!m || !src) return;
    if (!born.current || born.current.col !== col) born.current = { col, at: clock.elapsedTime };
    const k = Math.min(1, Math.max(0, (clock.elapsedTime - born.current.at - 1.6) / 0.5));
    a.set(src.x + 0.15, 1.2, src.z + 0.35);
    b.set(COL_X[col] + Math.sin(clock.elapsedTime * 0.9) * 0.35, 0.72, (DESK_Z[0] + DESK_Z[1]) / 2 + 0.3);
    const len = a.distanceTo(b);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.scale.set(1, len, 1);
    m.quaternion.setFromUnitVectors(up, a.clone().sub(b).normalize());
    if (mat.current) mat.current.opacity = 0.2 * k;
    if (floor.current) floor.current.opacity = (0.16 + Math.sin(clock.elapsedTime * 3) * 0.04) * k;
  });
  return (
    <>
      <mesh ref={cone} renderOrder={4}>
        <coneGeometry args={[0.75, 1, 24, 1, true]} />
        <meshBasicMaterial ref={mat} color="#fff3a6" transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[COL_X[col], 0.015, (DESK_Z[0] + DESK_Z[1]) / 2 + 0.25]}>
        <planeGeometry args={[1.5, 3.1]} />
        <meshBasicMaterial ref={floor} color="#fde047" transparent opacity={0} depthWrite={false} toneMapped={false} />
      </mesh>
    </>
  );
}

/* ── actors ───────────────────────────────────────── */

/** 🚻 trip: chair → right aisle → back lane → back door → hallway, and back. */
function tripPath(desk: number): THREE.Vector3[] {
  const c = chairPos(desk);
  const aisle = c.x + 0.975;
  return [c, new THREE.Vector3(aisle, 0, c.z), new THREE.Vector3(aisle, 0, BACK_LANE_Z), new THREE.Vector3(WALL_X, 0, BACK_LANE_Z), new THREE.Vector3(WALL_X + 0.9, 0, BACK_LANE_Z)];
}
function along(path: THREE.Vector3[], d: number, out: THREE.Vector3): THREE.Vector3 {
  for (let i = 0; i < path.length - 1; i++) {
    const seg = path[i].distanceTo(path[i + 1]);
    if (d <= seg) return out.copy(path[i]).lerp(path[i + 1], seg > 0 ? d / seg : 0);
    d -= seg;
  }
  return out.copy(path[path.length - 1]);
}
const pathLen = (p: THREE.Vector3[]) => p.reduce((s, q, i) => (i ? s + q.distanceTo(p[i - 1]) : 0), 0);

function Student({ spec, lowDetail }: { spec: StudentSpec; lowDetail: boolean }) {
  const root = useRef<THREE.Group>(null);
  const live = useRef(spec);
  const st = useRef({ key: "", born: 0, age: 0, sit: 1, walking: 0, phase: 0, yaw: Math.PI, away: false });
  const path = useMemo(() => tripPath(spec.desk), [spec.desk]);
  const total = useMemo(() => pathLen(path), [path]);
  const tmp = useMemo(() => new THREE.Vector3(), []);
  const prev = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ clock }, dt) => {
    live.current = spec;
    const s = st.current;
    const r = root.current;
    if (!r) return;
    if (s.key !== spec.actKey) {
      s.key = spec.actKey;
      s.born = clock.elapsedTime;
    }
    s.age = clock.elapsedTime - s.born;
    if (spec.act === "toilet") {
      // stand 0.12 · out 0.38 · away 0.1 · back 0.28 · sit 0.12 of the trip
      const T = spec.tripS;
      const u = s.age / T;
      const walkOut = THREE.MathUtils.clamp((u - 0.12) / 0.38, 0, 1);
      const walkBack = THREE.MathUtils.clamp((u - 0.6) / 0.28, 0, 1);
      const d = u < 0.6 ? walkOut * total : (1 - walkBack) * total;
      prev.copy(r.position);
      along(path, d, tmp);
      r.position.copy(tmp);
      const moving = (u > 0.12 && u < 0.5) || (u > 0.6 && u < 0.88);
      s.walking = moving ? 1 : 0;
      s.phase += dt * (total / (T * 0.33)) * 4.2;
      s.sit = u < 0.12 ? 1 - u / 0.12 : u > 0.88 ? Math.min(1, (u - 0.88) / 0.12) : 0;
      s.away = u > 0.5 && u < 0.6;
      const mv = tmp.clone().sub(prev);
      if (moving && mv.lengthSq() > 1e-7) s.yaw = Math.atan2(mv.x, mv.z);
      else if (s.sit > 0) s.yaw = Math.PI;
    } else {
      r.position.copy(path[0]);
      s.walking = 0;
      s.sit = 1;
      s.away = false;
      s.yaw = Math.PI;
    }
    let dy = s.yaw - r.rotation.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    r.rotation.y += dy * Math.min(1, dt * 9);
    r.visible = !s.away;
  });
  const handR = spec.act === "note" ? <NotePaper /> : spec.act === "eraser" ? <Eraser /> : spec.act === "write" || spec.act === "rustle" || spec.act === "peek" ? <Pencil /> : null;
  // just over the seated head, nudged toward the camera so it never reads as the student one row back
  const tagY = HEAD_Y * (1 - SEAT_DROP) + 0.3;
  return (
    <group ref={root} position={path[0]} rotation-y={Math.PI}>
      <VrmBody
        look={spec.look}
        seed={spec.seed}
        headY={HEAD_Y}
        lowDetail={lowDetail}
        follow={spec.act === "toilet" ? 12 : 7}
        out={spec.out}
        pose={(o, t) => {
          const s = st.current;
          studentPose(o, live.current, t, s.age, s.sit, s.walking, s.phase);
        }}
        face={() => live.current.face}
        handR={handR}
        fallback={
          <mesh position={[0, 0.7, 0]}>
            <capsuleGeometry args={[0.18, 0.6, 6, 12]} />
            <meshStandardMaterial color={spec.color} transparent opacity={0.45} />
          </mesh>
        }
      />
      <group rotation-y={Math.PI} position-z={0.3}>
        <NameTag text={spec.name} color={spec.color} y={tagY} />
        {spec.icon && <FloatIcon key={`${spec.icon}-${spec.actKey}`} icon={spec.icon} y={tagY + 0.24} size={0.2} />}
        {spec.ring && (
          <group position={[0, 0.03, 0]}>
            <ImpactRing key={spec.actKey} color={spec.ring} size={1.0} dur={0.9} />
          </group>
        )}
      </group>
    </group>
  );
}

/** Walk lanes: front lane in front of the desks, aisles between the 분단, the front door to the hallway. */
function route(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  const v = (x: number, z: number) => new THREE.Vector3(x, 0, z);
  if (from.x > WALL_X - 0.2) pts.push(v(WALL_X, FRONT_DOOR_Z), v(2.95, LANE_Z));
  else if (from.z > LANE_Z + 0.3) {
    const a = nearestAisle(from.x);
    pts.push(v(a, from.z), v(a, LANE_Z));
  }
  if (to.x > WALL_X - 0.2) pts.push(v(2.95, LANE_Z), v(WALL_X, FRONT_DOOR_Z), to.clone());
  else if (to.z > LANE_Z + 0.3) {
    const a = nearestAisle(to.x);
    pts.push(v(a, LANE_Z), v(a, to.z), to.clone());
  } else pts.push(to.clone());
  return pts;
}

function Proctor({ spec, lowDetail, posRef }: { spec: ProctorSpec; lowDetail: boolean; posRef: { current: THREE.Vector3 | null } }) {
  const root = useRef<THREE.Group>(null);
  const live = useRef(spec);
  const st = useRef<{ key: string; path: THREE.Vector3[]; walking: number; phase: number }>({ key: "", path: [], walking: 0, phase: 0 });
  useFrame((_, dt) => {
    live.current = spec;
    const r = root.current;
    if (!r) return;
    const s = st.current;
    if (s.key !== spec.spotKey) {
      s.key = spec.spotKey;
      s.path = r.position.distanceTo(spec.spot) > 0.05 ? route(r.position, spec.spot) : [];
    }
    let targetYaw = spec.yaw;
    if (s.path.length) {
      const next = s.path[0];
      const d = next.clone().sub(r.position);
      const step = 1.7 * dt;
      if (d.length() <= step) {
        r.position.copy(next);
        s.path.shift();
      } else r.position.addScaledVector(d.normalize(), step);
      targetYaw = Math.atan2(d.x, d.z);
      s.walking = Math.min(1, s.walking + dt * 5);
      s.phase += dt * 7.5;
    } else s.walking = Math.max(0, s.walking - dt * 5);
    let dy = targetYaw - r.rotation.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    r.rotation.y += dy * Math.min(1, dt * 7);
    if (!posRef.current) posRef.current = new THREE.Vector3();
    posRef.current.copy(r.position);
  });
  return (
    <group ref={root} position={spec.spot} rotation-y={spec.yaw}>
      <VrmBody
        look={spec.look}
        seed={spec.seat}
        headY={HEAD_Y + 0.06}
        lowDetail={lowDetail}
        follow={8}
        pose={(o, t) => proctorPose(o, live.current.act, t, st.current.walking, st.current.phase)}
        face={() => live.current.face}
        back={<Badge />}
        handR={spec.act === "flash" ? <Flashlight /> : null}
        fallback={
          <mesh position={[0, 0.85, 0]}>
            <capsuleGeometry args={[0.2, 0.95, 6, 12]} />
            <meshStandardMaterial color={spec.color} transparent opacity={0.45} />
          </mesh>
        }
      />
      <NameTag text={spec.name} color={spec.color} y={HEAD_Y + 0.5} />
      {spec.icon && <FloatIcon key={spec.icon} icon={spec.icon} y={HEAD_Y + 0.82} size={0.3} />}
      {spec.bubble && <SpeechBubble text={spec.bubble.text} style={spec.bubble.style} y={HEAD_Y + 1.0} popKey={spec.bubble.key} width={0.95} anchorY={HEAD_Y + 0.6} />}
    </group>
  );
}

/* ── camera ───────────────────────────────────────── */

function fitCamera(points: THREE.Vector3[], aspect: number, fov: number) {
  const box = new THREE.Box3().setFromPoints(points);
  const target = new THREE.Vector3((box.min.x + box.max.x) / 2, 0.7, (box.min.z + box.max.z) / 2 + 0.2);
  // from above the blackboard (the front, −z), looking back over the class
  const dir = new THREE.Vector3(0, aspect < 1 ? 1.25 : 0.82, -1).normalize();
  const cam = new THREE.PerspectiveCamera(fov, aspect, 0.1, 80);
  const v = new THREE.Vector3();
  const fits = (d: number) => {
    cam.position.copy(target).addScaledVector(dir, d);
    cam.lookAt(target);
    cam.updateMatrixWorld();
    return points.every((p) => {
      v.copy(p).project(cam);
      return v.z < 1 && Math.abs(v.x) <= 0.97 && v.y >= -0.97 && v.y <= 0.95;
    });
  };
  let lo = 2;
  let hi = 40;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  return { target, pos: target.clone().addScaledVector(dir, hi) };
}

function Rig({ points }: { points: THREE.Vector3[] }) {
  const { camera, size } = useThree();
  const aspect = size.width / Math.max(1, size.height);
  const fov = (camera as THREE.PerspectiveCamera).fov;
  const fit = useMemo(() => fitCamera(points, aspect, fov), [points, aspect, fov]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    camera.position.set(fit.pos.x + Math.sin(t * 0.11) * 0.15, fit.pos.y + Math.sin(t * 0.17) * 0.03, fit.pos.z);
    camera.lookAt(fit.target);
  });
  return null;
}

/* ── scene ────────────────────────────────────────── */

function proctorSpotFor(w: Watch, desks: GameState["desks"]): { spot: THREE.Vector3; yaw: number; act: ProctorAct; beamCol: number | null } {
  switch (w.kind) {
    case "front":
      return { spot: new THREE.Vector3(PODIUM.x, 0, PODIUM.z - 0.5), yaw: 0, act: "podium", beamCol: null };
    case "col":
      return { spot: new THREE.Vector3(COL_X[w.col] + 0.35, 0, LANE_Z), yaw: 0, act: "flash", beamCol: w.col };
    case "hallway":
      return { spot: new THREE.Vector3(WALL_X + 0.75, 0, FRONT_DOOR_Z), yaw: -Math.PI / 2, act: "hallway", beamCol: null };
    case "search": {
      const d = Math.max(0, desks.indexOf(w.target));
      const { x, z } = deskPos(d);
      return { spot: new THREE.Vector3(x + 0.72, 0, z + 0.1), yaw: -Math.PI / 2, act: "search", beamCol: null };
    }
  }
}

function accuseSpot(target: Seat, desks: GameState["desks"]) {
  const d = Math.max(0, desks.indexOf(target));
  const c = chairPos(d);
  return { spot: new THREE.Vector3(c.x + 0.95, 0, c.z - 0.35), yaw: Math.atan2(-0.95, 0.35) };
}

function aimFrom(desks: GameState["desks"], from: Seat, to: Seat | null): { x: number; z: number } | null {
  const a = desks.indexOf(from);
  if (a < 0) return null;
  const pa = deskPos(a);
  if (to === null) {
    // 👀 the neighbour across the aisle (toward the middle 분단)
    const c = Math.floor(a / ROWS);
    return { x: c === 0 ? 1 : c === 2 ? -1 : a % 2 ? 1 : -1, z: 0 };
  }
  const b = desks.indexOf(to);
  if (b < 0) return null;
  const pb = deskPos(b);
  return { x: pb.x - pa.x, z: pb.z - pa.z };
}

/** A move code from the 교시 record ("solve+", "peek-", "stretch+", "eraser+", "cough-", "note>3", "toilet", "out", "+recv"). */
function replayAct(code: string | undefined): { act: StudentAct; icon: string | null; target: Seat | null } {
  if (!code) return { act: "done", icon: null, target: null };
  const recv = code.endsWith("+recv");
  const k = code.replace("+recv", "");
  const ok = k.endsWith("+");
  const base = k.replace(/[+-]$/, "");
  if (base === "solve") return { act: "write", icon: recv ? "📨" : ok ? "✅" : "❌", target: null };
  if (base === "peek" || base === "stretch") return { act: "peek", icon: base === "peek" ? "👀" : "🦒", target: null };
  if (base === "eraser") return { act: "eraser", icon: "🧴", target: null };
  if (base === "cough") return { act: "rustle", icon: "🤧", target: null };
  if (k.startsWith("note>")) return { act: "note", icon: "📝", target: Number(k.slice(5)) };
  if (k === "toilet") return { act: "toilet", icon: "🚻", target: null };
  if (k === "out") return { act: "out", icon: "🟥", target: null };
  return { act: "done", icon: null, target: null };
}

function myMoveAct(m: StudentMove | null, aid: AidKind | null): { act: StudentAct; icon: string; target: Seat | null } | null {
  // a 도구 out before the answer is written: show it right away (my own screen only)
  if (aid === "glance" || aid === "stretch") return { act: "peek", icon: aid === "glance" ? "👀" : "🦒", target: null };
  if (aid === "eraser") return { act: "eraser", icon: "🧴", target: null };
  if (aid === "cough") return { act: "rustle", icon: "🤧", target: null };
  if (!m) return null;
  switch (m.kind) {
    case "solve":
      return { act: "done", icon: "✏️", target: null };
    case "note":
      return { act: "note", icon: "📝", target: m.target };
    case "toilet":
      return { act: "handUp", icon: "🚻", target: null };
  }
}

function ClassroomScene({ v, me, names, looks, lowDetail, replayIdx }: Classroom3DProps & { replayIdx: number }) {
  const proctor = proctorOf(v);
  const subj = subjectOf(v);
  const uniformLooks = useMemo(() => looks.map((l, s) => inUniform(l, s)), [looks]);
  const npcLooks = useMemo(() => Array.from({ length: COLS * ROWS }, (_, d) => inUniform(resolveLook(20 + d), 20 + d)), []);
  const proctorPos = useRef<THREE.Vector3 | null>(null);

  const review: PeriodResult | null = v.phase === "review" ? (v.history[v.history.length - 1] ?? null) : null;
  const replayBeat = review ? replayIdx : -1;
  const rec: BeatRecord | undefined = review ? v.records[replayBeat] : v.phase === "beat" ? v.records[v.records.length - 1] : undefined;
  const recKey = review ? `rp${v.period}-${replayBeat}` : `${v.period}:${v.records.length}`;
  const nameOf = (s: Seat) => names[s] ?? `${s + 1}번`;

  const students: StudentSpec[] = [];
  for (let d = 0; d < v.desks.length; d++) {
    const seat = v.desks[d];
    const tripS = review ? 2.6 : 7.5;
    if (seat === null || seat === undefined) {
      students.push({ key: `npc${d}`, seat: null, desk: d, look: npcLooks[d], seed: 20 + d, color: "#94a3b8", name: "😐 모범생", act: v.phase === "bell" ? "done" : "write", actKey: "npc", aim: null, tripS, face: {}, icon: null, ring: null, card: null, me: false, out: false, bagOpen: false });
      continue;
    }
    const color = SEAT_COLORS[seat];
    let act: StudentAct = v.phase === "beat" ? (v.submitted[seat] ? "done" : "write") : "done";
    let actKey = recKey;
    let aim: StudentSpec["aim"] = null;
    let face: BodyFace = {};
    let icon: string | null = null;
    let ring: string | null = null;
    const caught = rec?.caught.find((c) => c.seat === seat);
    if (review) {
      const row = review.rows.find((r) => r.seat === seat);
      const ra = replayAct(row?.moves[replayBeat]);
      act = ra.act;
      icon = ra.icon;
      aim = ra.act === "note" ? aimFrom(v.desks, seat, ra.target) : ra.act === "peek" ? aimFrom(v.desks, seat, null) : null;
      if (caught) {
        icon = "🚨";
        ring = "#ef4444";
        face = { sad: 0.8, surprised: 0.4 };
      }
    } else if (v.out[seat]) {
      act = "out";
      icon = "🟥";
      face = { sad: 0.9 };
      actKey = "out";
    } else if (rec && caught) {
      act = "caught";
      icon = v.caughtTimes[seat] >= 2 ? "🟥" : "🚨";
      ring = "#ef4444";
      face = { sad: 0.9, surprised: 0.3 };
    } else if (rec?.toilet.includes(seat)) {
      act = "toilet";
      icon = "🚻";
    } else {
      const mine = seat === me && v.phase === "beat" ? myMoveAct(v.moves[me], v.aid[me] ?? null) : null;
      if (mine) {
        act = mine.act;
        icon = mine.icon;
        actKey = `${recKey}-${mine.act}-${mine.target ?? ""}`;
        aim = mine.act === "note" ? aimFrom(v.desks, seat, mine.target) : mine.act === "peek" ? aimFrom(v.desks, seat, null) : null;
      } else if (rec?.accuse && rec.accuse.target === seat && !rec.accuse.ok) {
        act = "protest";
        icon = "😤";
        face = { angry: 0.9 };
      } else if (rec?.signals.some((x) => x.seat === seat)) {
        act = "rustle";
        icon = "🫨";
        face = { surprised: 0.5 };
      } else if (v.phase === "beat" && !v.submitted[seat]) icon = null;
    }
    if (seat === proctor) continue;
    const susp = v.phase === "beat" && !v.out[seat] ? ` ${Math.round(suspicionOf(v, seat) * 100)}%` : "";
    students.push({
      key: `s${seat}`,
      seat,
      desk: d,
      look: uniformLooks[seat],
      seed: seat,
      color,
      name: `${SEAT_GLYPHS[seat]} ${seat === me ? "나" : nameOf(seat)}${susp}`,
      act,
      actKey: `${actKey}-${act}`,
      aim,
      tripS,
      face,
      icon,
      ring,
      card: v.out[seat] ? "red" : v.caughtTimes[seat] > 0 ? "yellow" : null,
      me: seat === me,
      out: !!v.out[seat] && !review,
      bagOpen: !!rec?.search && rec.search.target === seat,
    });
  }

  // the proctor: my own pick (proctor's screen only) → else where the last beat's record put them
  const myPick = me === proctor && v.phase === "beat" ? v.proctorMove : null;
  const watch: Watch = myPick?.watch ?? rec?.watch ?? { kind: "front" };
  let p = proctorSpotFor(watch, v.desks);
  let pAct = v.phase === "bell" ? "podium" : p.act;
  let pFace: BodyFace = {};
  let bubble: ProctorSpec["bubble"] = null;
  let pIcon: string | null = myPick ? "🤫" : null;
  const accuse = myPick ? (myPick.accuse !== null ? { target: myPick.accuse, ok: null as boolean | null } : null) : rec?.accuse ? { target: rec.accuse.target, ok: rec.accuse.ok as boolean | null } : null;
  if (accuse && watch.kind !== "search") {
    const a = accuseSpot(accuse.target, v.desks);
    p = { ...p, spot: a.spot, yaw: a.yaw, beamCol: null };
    pAct = "point";
    if (accuse.ok !== null) {
      bubble = accuse.ok ? { text: `${nameOf(accuse.target)}, 부정행위!`, style: NG, key: `ac-${recKey}` } : { text: "앗… 미안해요", style: MEH, key: `ac-${recKey}` };
      pFace = accuse.ok ? { angry: 0.7 } : { sad: 0.6 };
    } else pIcon = "🚨";
  }
  if (rec?.search && !myPick) {
    pIcon = rec.search.ok ? "🧴" : "💨";
    if (rec.search.ok) bubble = { text: "지우개에 메모가?!", style: NG, key: `se-${recKey}` };
  }
  const other = rec?.caught.find((c) => c.by === "watch" || c.by === "hallway");
  if (!bubble && other && !myPick) bubble = { text: other.by === "hallway" ? `복도에서 다 봤어요, ${nameOf(other.seat)}!` : `거기! ${nameOf(other.seat)}!`, style: NG, key: `cw-${recKey}` };
  if (v.phase === "bell") p = proctorSpotFor({ kind: "front" }, v.desks);
  const pSpec: ProctorSpec = {
    seat: proctor,
    look: uniformLooks[proctor],
    name: `👮 ${proctor === me ? "나" : nameOf(proctor)}`,
    color: SEAT_COLORS[proctor],
    spot: p.spot,
    yaw: p.yaw,
    spotKey: `${p.spot.x.toFixed(2)},${p.spot.z.toFixed(2)}`,
    act: pAct,
    face: pFace,
    bubble,
    icon: pIcon,
    beamCol: v.phase === "bell" ? null : p.beamCol,
  };

  const title = `${v.period + 1}교시 ${subj.name} 영역`;
  const clockBeat = review ? replayBeat : v.beat;
  const sub = review ? `🔁 다시보기 ${replayBeat + 1}/${review.rows[0]?.moves.length ?? subj.beats} · 실제 행동 공개` : v.phase === "bell" ? "🔔 곧 시험 시작 — 휴대폰 제출!" : `${clockBeat + 1}/${subj.beats}순간 · 조용히!`;
  const framePoints = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    for (const x of [-3.0, 3.0]) for (const z of [DESK_Z[0] - 0.4, DESK_Z[1] + CHAIR_DZ + 0.3]) pts.push(new THREE.Vector3(x, 0, z), new THREE.Vector3(x, 1.5, z));
    pts.push(new THREE.Vector3(-1.2, 2.6, BACK_Z), new THREE.Vector3(1.2, 2.6, BACK_Z), new THREE.Vector3(0, 1.9, PODIUM.z), new THREE.Vector3(WALL_X + 0.8, 1.6, FRONT_DOOR_Z));
    return pts;
  }, []);

  return (
    <>
      <Rig points={framePoints} />
      <hemisphereLight args={["#f2f5ff", "#3a2a1c", 1.55]} />
      <directionalLight position={[-6, 8, 2]} intensity={2.0} color="#fff3dc" castShadow={!lowDetail} shadow-mapSize={[1024, 1024]} shadow-camera-left={-6} shadow-camera-right={6} shadow-camera-top={6} shadow-camera-bottom={-6} />
      <pointLight position={[0, 3.4, 0]} intensity={4} distance={10} color="#ffffff" />
      <Room />
      <BackWall title={title} sub={sub} clock={beatClock(v, Math.max(0, clockBeat))} />
      <ColumnLabels lit={pSpec.beamCol} />
      {Array.from({ length: COLS * ROWS }, (_, d) => {
        const seat = v.desks[d];
        const s = students.find((x) => x.desk === d);
        return <Desk key={d} desk={d} color={seat !== null && seat !== undefined ? SEAT_COLORS[seat] : null} card={s?.card ?? null} bagOpen={s?.bagOpen ?? false} mine={seat === me} />;
      })}
      {students.map((s) => (
        <Student key={s.key} spec={s} lowDetail={lowDetail} />
      ))}
      <Proctor spec={pSpec} lowDetail={lowDetail} posRef={proctorPos} />
      {pSpec.beamCol !== null && pAct === "flash" && <Beam col={pSpec.beamCol} fromRef={proctorPos} />}
    </>
  );
}

export default function CheatExamClassroom3D(props: Classroom3DProps) {
  const { v } = props;
  // review: replay the finished 교시 beat by beat (the moves are public from here on)
  const beats = v.phase === "review" ? (v.history[v.history.length - 1]?.rows[0]?.moves.length ?? 0) : 0;
  const [replay, setReplay] = useState({ key: "", idx: 0 });
  const replayKey = `${v.period}:${v.phase}`;
  if (replay.key !== replayKey) setReplay({ key: replayKey, idx: 0 });
  useEffect(() => {
    if (beats <= 0) return;
    const ms = Math.min(3000, 13000 / beats);
    const id = window.setInterval(() => setReplay((r) => ({ ...r, idx: (r.idx + 1) % beats })), ms);
    return () => window.clearInterval(id);
  }, [beats, replayKey]);
  return (
    <Canvas onCreated={fastShaders}
      shadows={!props.lowDetail}
      dpr={props.lowDetail ? [1, 1.5] : [1, 2]}
      gl={{ antialias: !props.lowDetail, powerPreference: "high-performance" }}
      camera={{ fov: 38, position: [0, 6, -7], near: 0.1, far: 60 }}
      style={{ touchAction: "pan-y" }}
    >
      <color attach="background" args={["#0d1520"]} />
      <ClassroomScene {...props} replayIdx={Math.min(replay.idx, Math.max(0, beats - 1))} />
      <AdaptiveResolution max={props.lowDetail ? 1.5 : 2} />
    </Canvas>
  );
}
