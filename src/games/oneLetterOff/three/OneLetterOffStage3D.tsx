"use client";

import { useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import VrmBody, { setBone, type BodyFace } from "@/games/shared/three/VrmBody";
import type { PersonLook } from "@/games/shared/three/SeatedPerson";
import SpeechBubble from "@/games/shared/three/SpeechBubble";
import { FloatIcon, ImpactRing } from "@/games/shared/three/tablePieces";
import { AdaptiveResolution } from "@/games/shared/three/sceneFx";
import { labelTexture, type BubbleStyle } from "@/games/shared/three/tableKit";
import { solversOf, type GameState, type Seat, type StepEvent } from "../engine";
import { fastShaders } from "@/games/shared/three/glSetup";

/**
 * 한끗 차이 3D — 퀴즈쇼 세트(boardGameRule/한끗차이 §9). 가운데 큰 화이트보드에 문제, 풀이자는
 * 반원으로 서서 각자 작은 화이트보드를 든다. 고민 중엔 보드에 끄적이고, 📣 외치기가 공개되면
 * 그 사람이 단어를 적은 보드를 머리 위로 들고 외친다. 진행자(자동 출제) 또는 출제자는 큰 보드 옆.
 *
 * 숨김 정보: 이 장면은 보는 좌석의 `oneView`와 그 좌석의 칸 표시(`marks`)만 쓴다. 남의 짚기는
 * 보드 전체 스윕 + ✨/💨만, 내 짚기만 돋보기가 정확한 칸으로 간다. 남의 손 보드엔 공개된 외침만 적힌다.
 */

export type TileMark = "none" | "ok" | "changed" | "picked";

export interface Stage3DProps {
  v: GameState;
  me: Seat;
  names: Record<Seat, string>;
  looks: PersonLook[];
  hostLook: PersonLook;
  marks: TileMark[];
  caption: string;
  /** Round end: original letters written over the changed tiles. */
  fix: { pos: number; letter: string }[] | null;
  pickable: (i: number) => boolean;
  onPick: (i: number) => void;
  /** The reveal item on screen right now and how many have been shown (drives who acts). */
  current: { e: StepEvent; idx: number } | null;
  shown: number;
  lowDetail: boolean;
}

export const SEAT_COLORS = ["#f4c152", "#f08a4b", "#7cc4f0", "#9ad78a", "#c79bf2", "#f27aa8"];
const MARKER = "'Nanum Pen Script', 'Gaegu', 'Comic Sans MS', cursive";
const HEAD_Y = 1.62;
const BOARD = new THREE.Vector3(0, 2.0, -2.35);
/** The big board is drawn a bit smaller than life so the people beside it read larger on screen. */
const BOARD_SCALE = 0.86;
const TILE_GAP = 1.08;
const FACE_TO = new THREE.Vector3(0, 0, 7);

const OK: BubbleStyle = { bg: "rgba(220,252,231,0.97)", fg: "#14532d", border: "#22c55e" };
const NG: BubbleStyle = { bg: "rgba(254,226,226,0.97)", fg: "#7f1d1d", border: "#ef4444" };

/* ── layout ───────────────────────────────────────── */

/**
 * Nobody stands in front of the board: solvers line up in two wings that open toward the camera
 * from the board's edges (a quiz-show set seen from the audience), and the host takes the inner
 * left spot right beside the board. Each step outward also comes forward, so nobody hides anyone.
 */
function wingSpot(side: -1 | 1, k: number): THREE.Vector3 {
  return new THREE.Vector3(side * (2.75 + 0.42 * k), 0, -2.05 + 1.05 * k);
}
/**
 * Portrait phones have no room beside the board, so everyone (host at the left end) stands in a row
 * well in front of it and the camera looks down steeply: the row lands under the board on screen.
 */
function rowSpots(n: number): { solvers: THREE.Vector3[]; host: THREE.Vector3 } {
  const count = n + 1;
  const gap = count > 5 ? 0.78 : 0.92;
  const all = Array.from({ length: count }, (_, i) => new THREE.Vector3((i - (count - 1) / 2) * gap, 0, 1.8 + (i % 2) * (count > 5 ? 0.35 : 0)));
  return { host: all[0], solvers: all.slice(1) };
}
function layout(n: number, portrait: boolean): { solvers: THREE.Vector3[]; host: THREE.Vector3 } {
  if (portrait) return rowSpots(n);
  const right = Math.ceil(n / 2);
  const left = n - right;
  // seat order reads left → right on screen: left wing outer → inner, then right wing inner → outer
  const out: THREE.Vector3[] = [];
  for (let k = left; k >= 1; k--) out.push(wingSpot(-1, k));
  for (let k = 0; k < right; k++) out.push(wingSpot(1, k));
  return { solvers: out, host: wingSpot(-1, 0) };
}
const yawTo = (from: THREE.Vector3, to: THREE.Vector3) => Math.atan2(to.x - from.x, to.z - from.z);

/* ── canvas helpers ───────────────────────────────── */

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function makeCanvasTex(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { c, g: c.getContext("2d")!, tex };
}
type Painter = ReturnType<typeof makeCanvasTex>;

interface TileLook {
  ch: string;
  mark: TileMark;
  num: number;
  fixLetter: string | null;
  strike: number;
  write: number;
}
function paintTile(p: Painter, t: TileLook) {
  const { g } = p;
  const W = 256;
  const H = 320;
  g.clearRect(0, 0, W, H);
  const border = t.mark === "picked" ? "#e2a21b" : t.mark === "ok" ? "#3fae74" : t.mark === "changed" ? "#e0564f" : null;
  g.fillStyle = t.mark === "changed" ? "#fff1f0" : t.mark === "ok" ? "#effaf4" : t.mark === "picked" ? "#fff6dc" : "#ffffff";
  roundRect(g, 10, 10, W - 20, H - 20, 26);
  g.fill();
  if (border) {
    g.lineWidth = 10;
    g.strokeStyle = border;
    roundRect(g, 10, 10, W - 20, H - 20, 26);
    g.stroke();
  }
  g.fillStyle = t.fixLetter ? "#a3aab6" : t.mark === "changed" ? "#d23b33" : "#232a36";
  g.font = `220px ${MARKER}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(t.ch, W / 2, H / 2 + 10);
  if (t.strike > 0) {
    g.strokeStyle = "#e0564f";
    g.lineWidth = 14;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(40, 120);
    g.lineTo(40 + (W - 80) * t.strike, 200);
    g.stroke();
  }
  if (t.fixLetter && t.write > 0) {
    g.save();
    g.beginPath();
    g.rect(0, 0, W * t.write, H);
    g.clip();
    g.fillStyle = "#2a5fb8";
    g.font = `150px ${MARKER}`;
    g.fillText(t.fixLetter, W / 2 + 40, 62);
    g.restore();
  }
  g.font = "bold 30px system-ui, sans-serif";
  g.textBaseline = "alphabetic";
  g.fillStyle = t.mark === "ok" ? "#3fae74" : t.mark === "changed" ? "#d23b33" : "#c4cad3";
  g.fillText(t.mark === "ok" ? "✓ 맞음" : t.mark === "changed" ? "✗ 바뀜" : String(t.num), W / 2, H - 26);
  p.tex.needsUpdate = true;
}

interface HandLook {
  word: string;
  ink: string;
  scribble: number;
  write: number;
}
function paintHand(p: Painter, h: HandLook) {
  const { g } = p;
  const W = 512;
  const H = 340;
  g.fillStyle = "#fbfcfd";
  g.fillRect(0, 0, W, H);
  if (h.scribble > 0 && !h.word) {
    // thinking scribbles — crossed-out tries, never a readable word
    g.strokeStyle = "#8a94a6";
    g.lineWidth = 7;
    g.lineCap = "round";
    const lines = Math.min(3, Math.ceil(h.scribble * 3));
    for (let k = 0; k < lines; k++) {
      const y = 80 + k * 80;
      const end = 60 + 360 * Math.min(1, h.scribble * 3 - k);
      g.beginPath();
      for (let x = 60; x < end; x += 18) g.lineTo(x, y + Math.sin(x * 0.11 + k) * 14);
      g.stroke();
    }
  }
  if (h.word && h.write > 0) {
    g.save();
    g.beginPath();
    g.rect(0, 0, W * h.write, H);
    g.clip();
    g.fillStyle = h.ink;
    g.font = `${h.word.length > 4 ? 150 : 200}px ${MARKER}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(h.word, W / 2, H / 2 + 12);
    g.restore();
  }
  p.tex.needsUpdate = true;
}

/* ── big whiteboard ───────────────────────────────── */

function Tile({ ch, i, n, mark, fixLetter, can, onPick }: { ch: string; i: number; n: number; mark: TileMark; fixLetter: string | null; can: boolean; onPick: (i: number) => void }) {
  const [painter] = useState(() => makeCanvasTex(256, 320));
  const mesh = useRef<THREE.Mesh>(null);
  const anim = useRef({ key: "", born: 0, wob: 0, lastMark: mark });
  useFrame(({ clock }, dt) => {
    const a = anim.current;
    const key = `${ch}|${mark}|${fixLetter ?? ""}`;
    const now = clock.elapsedTime;
    if (a.key !== key) {
      if (mark === "changed" && a.lastMark !== "changed") a.wob = 1;
      a.lastMark = mark;
      a.key = key;
      a.born = now;
    }
    const age = now - a.born;
    const strike = fixLetter ? Math.min(1, age / 0.45) : 0;
    const write = fixLetter ? Math.min(1, Math.max(0, (age - 0.45) / 0.65)) : 0;
    // repaint only while something changes (one 256px canvas per tile)
    if (age < 1.3) paintTile(painter, { ch, mark, num: i + 1, fixLetter, strike, write });
    if (mesh.current) {
      a.wob = Math.max(0, a.wob - dt * 1.1);
      mesh.current.rotation.z = Math.sin(now * 18) * 0.08 * a.wob;
      const lift = can ? 0.05 + Math.sin(now * 3 + i) * 0.02 : 0;
      mesh.current.position.z = 0.08 + lift;
    }
  });
  const gap = TILE_GAP;
  return (
    <mesh
      ref={mesh}
      position={[(i - (n - 1) / 2) * gap, -0.1, 0.08]}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        if (!can) return;
        e.stopPropagation();
        onPick(i);
      }}
      onPointerOver={() => {
        if (can) document.body.style.cursor = "pointer";
      }}
      onPointerOut={() => {
        document.body.style.cursor = "";
      }}
    >
      <planeGeometry args={[0.88, 1.1]} />
      <meshBasicMaterial map={painter.tex} transparent toneMapped={false} />
    </mesh>
  );
}

function CaptionSprite({ text }: { text: string }) {
  const tex = useMemo(() => {
    const p = makeCanvasTex(640, 70);
    p.g.fillStyle = "#7f8796";
    p.g.font = "34px 'Gowun Dodum', system-ui, sans-serif";
    p.g.textBaseline = "middle";
    p.g.fillText(text, 6, 37);
    p.tex.needsUpdate = true;
    return p.tex;
  }, [text]);
  return (
    <mesh position={[-0.95, 0.86, 0.075]}>
      <planeGeometry args={[2.6, 0.285]} />
      <meshBasicMaterial map={tex} transparent toneMapped={false} />
    </mesh>
  );
}

/** Uniform sweep across the whole board — someone else's probe, position never shown. */
function Sweep({ k }: { k: string }) {
  const mesh = useRef<THREE.Mesh>(null);
  const born = useRef<{ k: string; at: number }>({ k: "", at: 0 });
  useFrame(({ clock }) => {
    const m = mesh.current;
    if (!m) return;
    if (born.current.k !== k) born.current = { k, at: clock.elapsedTime };
    const t = (clock.elapsedTime - born.current.at) / 0.9;
    m.visible = t < 1;
    m.position.x = -2.6 + 5.2 * Math.min(1, t);
  });
  return (
    <mesh ref={mesh} position={[-2.6, 0, 0.13]}>
      <planeGeometry args={[1, 2]} />
      <meshBasicMaterial color="#ffe08a" transparent opacity={0.7} blending={THREE.AdditiveBlending} depthWrite={false} />
    </mesh>
  );
}

/** My own probe: a magnifier flies from my head to the exact tile (my device only). */
function Magnifier({ from, to, k }: { from: THREE.Vector3; to: THREE.Vector3; k: string }) {
  const g = useRef<THREE.Group>(null);
  const born = useRef<{ k: string; at: number }>({ k: "", at: 0 });
  useFrame(({ clock }) => {
    const grp = g.current;
    if (!grp) return;
    if (born.current.k !== k) born.current = { k, at: clock.elapsedTime };
    const t = Math.min(1, (clock.elapsedTime - born.current.at) / 0.9);
    const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    grp.position.lerpVectors(from, to, e);
    grp.position.y += Math.sin(e * Math.PI) * 0.7;
    grp.rotation.z = e * 0.4;
    grp.visible = clock.elapsedTime - born.current.at < 2.2;
  });
  return (
    <group ref={g}>
      <mesh>
        <torusGeometry args={[0.28, 0.045, 12, 40]} />
        <meshStandardMaterial color="#2b2f38" metalness={0.6} roughness={0.3} />
      </mesh>
      <mesh>
        <circleGeometry args={[0.26, 32]} />
        <meshStandardMaterial color="#bfe3ff" transparent opacity={0.35} roughness={0.05} />
      </mesh>
      <mesh position={[0.28, -0.28, 0]} rotation-z={Math.PI / 4}>
        <cylinderGeometry args={[0.045, 0.055, 0.45, 10]} />
        <meshStandardMaterial color="#8a5a2b" />
      </mesh>
    </group>
  );
}

function BigBoard({ v, marks, caption, fix, pickable, onPick, sweepKey, flashKey }: Pick<Stage3DProps, "v" | "marks" | "caption" | "fix" | "pickable" | "onPick"> & { sweepKey: string | null; flashKey: string | null }) {
  const surface = useRef<THREE.MeshStandardMaterial>(null);
  const flash = useRef<{ k: string | null; at: number }>({ k: null, at: -9 });
  useFrame(({ clock }) => {
    const m = surface.current;
    if (!m) return;
    if (flash.current.k !== flashKey) flash.current = { k: flashKey, at: clock.elapsedTime };
    const t = clock.elapsedTime - flash.current.at;
    const k = flashKey && t < 0.6 ? Math.sin((t / 0.6) * Math.PI) * 0.45 : 0;
    m.color.setRGB(0.965 + (0.88 - 0.965) * k, 0.973 + (0.34 - 0.973) * k, 0.98 + (0.31 - 0.98) * k);
  });
  const word = v.puzzle.shown;
  const n = word.length;
  return (
    <group position={BOARD} scale={BOARD_SCALE}>
      <mesh castShadow>
        <boxGeometry args={[4.9, 2.3, 0.12]} />
        <meshStandardMaterial color="#8b8f98" metalness={0.4} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0, 0.065]}>
        <planeGeometry args={[4.65, 2.05]} />
        <meshStandardMaterial ref={surface} color="#f6f8fa" roughness={0.25} />
      </mesh>
      <mesh position={[0, -1.2, 0.18]}>
        <boxGeometry args={[4.3, 0.07, 0.28]} />
        <meshStandardMaterial color="#8b8f98" />
      </mesh>
      {["#e0564f", "#2a5fb8", "#2b2f38"].map((c, i) => (
        <mesh key={c} position={[-1.6 + i * 0.5, -1.13, 0.2]} rotation-z={Math.PI / 2}>
          <cylinderGeometry args={[0.04, 0.04, 0.38, 12]} />
          <meshStandardMaterial color={c} />
        </mesh>
      ))}
      {[-1.95, 1.95].map((x) => (
        <mesh key={x} position={[x, -1.2, -0.05]}>
          <cylinderGeometry args={[0.045, 0.045, 2.3, 10]} />
          <meshStandardMaterial color="#6c717b" metalness={0.5} />
        </mesh>
      ))}
      <CaptionSprite text={caption} />
      {n > 0 ? (
        [...word].map((ch, i) => (
          <Tile key={`${word}-${i}`} ch={ch} i={i} n={n} mark={marks[i] ?? "none"} fixLetter={fix?.find((f) => f.pos === i)?.letter ?? null} can={pickable(i)} onPick={onPick} />
        ))
      ) : (
        <group position={[0, 0, 0.1]}>
          <FloatIcon icon="✏️" y={0} size={0.6} bob={0.08} />
        </group>
      )}
      {sweepKey && <Sweep k={sweepKey} />}
    </group>
  );
}

/* ── actors ───────────────────────────────────────── */

type Act = "rest" | "hold" | "write" | "raise" | "handUp" | "cheer" | "sad" | "point" | "turnTo";

interface ActorSpec {
  key: string;
  look: PersonLook;
  seed: number;
  name: string;
  color: string;
  at: THREE.Vector3;
  yaw: number;
  act: Act;
  /** What the hand board shows (word written, or scribbles while thinking). null = no hand board. */
  hand: HandLook | null;
  face: BodyFace;
  icon: string | null;
  bubble: { text: string; style: BubbleStyle; key: string } | null;
  ring: string | null;
}

const HOLD_POS = new THREE.Vector3(0, 1.12, 0.36);
const RAISE_POS = new THREE.Vector3(0, 2.18, 0.16);

function poseFor(act: Act, t: number, o: Float32Array) {
  // channels: arms hang down at zero; x<0 forward, left outward +z, right outward −z
  const hold = () => {
    setBone(o, "leftUpperArm", -0.55, 0, -0.32);
    setBone(o, "rightUpperArm", -0.55, 0, 0.32);
    setBone(o, "leftLowerArm", -1.55);
    setBone(o, "rightLowerArm", -1.55);
  };
  switch (act) {
    case "rest":
      setBone(o, "leftUpperArm", 0.05, 0, 0.05);
      setBone(o, "rightUpperArm", 0.05, 0, -0.05);
      setBone(o, "leftLowerArm", -0.25);
      setBone(o, "rightLowerArm", -0.25);
      break;
    case "hold":
      hold();
      break;
    case "write":
      hold();
      setBone(o, "rightUpperArm", -0.75 + Math.sin(t * 9) * 0.05, 0, 0.55 + Math.sin(t * 13) * 0.08);
      setBone(o, "rightLowerArm", -1.75);
      setBone(o, "head", 0.32);
      break;
    case "raise":
    case "cheer": {
      const bounce = act === "cheer" ? Math.sin(t * 7) * 0.12 : 0;
      setBone(o, "leftUpperArm", -2.75 + bounce, 0, -0.18);
      setBone(o, "rightUpperArm", -2.75 + bounce, 0, 0.18);
      setBone(o, "leftLowerArm", -0.35);
      setBone(o, "rightLowerArm", -0.35);
      setBone(o, "head", -0.22);
      break;
    }
    case "handUp":
      hold();
      setBone(o, "rightUpperArm", -2.95, 0, -0.15);
      setBone(o, "rightLowerArm", -0.15);
      break;
    case "sad":
      setBone(o, "leftUpperArm", -0.3, 0, -0.25);
      setBone(o, "rightUpperArm", -0.3, 0, 0.25);
      setBone(o, "leftLowerArm", -1.2);
      setBone(o, "rightLowerArm", -1.2);
      setBone(o, "head", 0.4);
      setBone(o, "spine", 0.12);
      break;
    case "point":
      setBone(o, "leftUpperArm", 0.05, 0, 0.05);
      setBone(o, "leftLowerArm", -0.25);
      setBone(o, "rightUpperArm", -1.45, 0, -0.55);
      setBone(o, "rightLowerArm", -0.1);
      break;
    case "turnTo":
      setBone(o, "leftUpperArm", 0.05, 0, 0.05);
      setBone(o, "rightUpperArm", -0.35, 0, 0.25);
      setBone(o, "leftLowerArm", -0.25);
      setBone(o, "rightLowerArm", -1.6);
      setBone(o, "head", 0.1, -0.35);
      break;
  }
  setBone(o, "spine", (act === "sad" ? 0.12 : 0) + Math.sin(t * 1.3) * 0.015);
}

function HandBoard({ hand, raised }: { hand: HandLook; raised: boolean }) {
  const [painter] = useState(() => makeCanvasTex(512, 340));
  const g = useRef<THREE.Group>(null);
  const st = useRef({ k: 0, key: "", born: 0 });
  useFrame(({ clock }, dt) => {
    const grp = g.current;
    if (!grp) return;
    const s = st.current;
    const key = `${hand.word}|${hand.ink}|${hand.scribble > 0}`;
    if (s.key !== key) {
      s.key = key;
      s.born = clock.elapsedTime;
    }
    const age = clock.elapsedTime - s.born;
    if (age < 1.7) paintHand(painter, { ...hand, write: hand.word ? Math.min(1, age / 0.6) : 0, scribble: hand.scribble > 0 ? Math.min(1, age / 1.6) : 0 });
    s.k += ((raised ? 1 : 0) - s.k) * Math.min(1, dt * 7);
    grp.position.lerpVectors(HOLD_POS, RAISE_POS, s.k);
    grp.rotation.x = -0.38 * (1 - s.k) + 0.08 * s.k;
  });
  return (
    <group ref={g} position={HOLD_POS}>
      <mesh castShadow>
        <boxGeometry args={[0.66, 0.45, 0.025]} />
        <meshStandardMaterial color="#9aa0aa" metalness={0.3} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0, 0.014]}>
        <planeGeometry args={[0.62, 0.41]} />
        <meshBasicMaterial map={painter.tex} toneMapped={false} />
      </mesh>
    </group>
  );
}

function NameTag({ name, color, y }: { name: string; color: string; y: number }) {
  const tex = useMemo(() => labelTexture(name, color), [name, color]);
  return (
    <sprite position={[0, y, 0]} scale={[0.92, 0.23, 1]} renderOrder={6}>
      <spriteMaterial map={tex} transparent depthWrite={false} depthTest={false} />
    </sprite>
  );
}

function Actor({ spec, lowDetail }: { spec: ActorSpec; lowDetail: boolean }) {
  const live = useRef(spec);
  const root = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    live.current = spec;
    const r = root.current;
    if (!r) return;
    r.position.lerp(spec.at, Math.min(1, dt * 4));
    let d = spec.yaw - r.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    r.rotation.y += d * Math.min(1, dt * 5);
  });
  const raised = spec.act === "raise" || spec.act === "cheer";
  const topY = raised && spec.hand ? 2.62 : HEAD_Y + 0.45;
  return (
    <group ref={root} position={spec.at} rotation-y={spec.yaw}>
      <VrmBody
        look={spec.look}
        seed={spec.seed}
        headY={HEAD_Y}
        lowDetail={lowDetail}
        follow={8}
        pose={(o, t) => poseFor(live.current.act, t, o)}
        face={() => live.current.face}
        fallback={
          <mesh position={[0, 0.85, 0]}>
            <capsuleGeometry args={[0.22, 0.95, 6, 14]} />
            <meshStandardMaterial color={spec.color} transparent opacity={0.5} />
          </mesh>
        }
      />
      {spec.hand && <HandBoard hand={spec.hand} raised={raised} />}
      <mesh position={[0, 0.03, 0]} receiveShadow>
        <cylinderGeometry args={[0.5, 0.55, 0.06, 32]} />
        <meshStandardMaterial color="#2b3448" roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.065, 0]} rotation-x={Math.PI / 2}>
        <torusGeometry args={[0.53, 0.025, 8, 48]} />
        <meshBasicMaterial color={spec.ring ?? spec.color} toneMapped={false} />
      </mesh>
      <NameTag name={spec.name} color={spec.color} y={topY} />
      {spec.icon && <FloatIcon key={spec.icon} icon={spec.icon} y={topY + 0.3} size={0.3} />}
      {spec.bubble && <SpeechBubble text={spec.bubble.text} style={spec.bubble.style} y={topY + 0.55} popKey={spec.bubble.key} width={0.9} anchorY={topY} />}
      {spec.ring && spec.ring !== spec.color && (
        <group position={[0, 0.07, 0]}>
          <ImpactRing key={spec.bubble?.key ?? spec.ring} color={spec.ring} size={1.2} dur={0.9} />
        </group>
      )}
    </group>
  );
}

/* ── confetti ─────────────────────────────────────── */

function Confetti({ k }: { k: string }) {
  const count = 120;
  const inst = useRef<THREE.InstancedMesh>(null);
  const st = useRef<{ k: string; at: number; p: Float32Array; v: Float32Array } | null>(null);
  const m4 = useMemo(() => new THREE.Matrix4(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const e = useMemo(() => new THREE.Euler(), []);
  const one = useMemo(() => new THREE.Vector3(1, 1, 1), []);
  const pos = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ clock }, dt) => {
    const im = inst.current;
    if (!im) return;
    if (!st.current || st.current.k !== k) {
      const p = new Float32Array(count * 3);
      const v = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        p[i * 3] = BOARD.x + (Math.random() - 0.5) * 1.5;
        p[i * 3 + 1] = BOARD.y + 1.2;
        p[i * 3 + 2] = BOARD.z + 0.5;
        v[i * 3] = (Math.random() - 0.5) * 5;
        v[i * 3 + 1] = 2.5 + Math.random() * 3.5;
        v[i * 3 + 2] = Math.random() * 3.5;
      }
      st.current = { k, at: clock.elapsedTime, p, v };
      const colors = ["#f4c152", "#e0564f", "#2a5fb8", "#4ccf8f", "#ffffff", "#b784f0"];
      const c = new THREE.Color();
      for (let i = 0; i < count; i++) im.setColorAt(i, c.set(colors[i % colors.length]));
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
    const s = st.current;
    const age = clock.elapsedTime - s.at;
    im.visible = age < 3;
    if (!im.visible) return;
    for (let i = 0; i < count; i++) {
      s.v[i * 3 + 1] -= 6 * dt;
      for (let a = 0; a < 3; a++) {
        s.v[i * 3 + a] *= 0.985;
        s.p[i * 3 + a] += s.v[i * 3 + a] * dt;
      }
      pos.set(s.p[i * 3], Math.max(0.02, s.p[i * 3 + 1]), s.p[i * 3 + 2]);
      q.setFromEuler(e.set(age * (3 + (i % 5)), age * (2 + (i % 7)), 0));
      im.setMatrixAt(i, m4.compose(pos, q, one));
    }
    im.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={inst} args={[undefined, undefined, count]} frustumCulled={false}>
      <planeGeometry args={[0.08, 0.045]} />
      <meshBasicMaterial side={THREE.DoubleSide} toneMapped={false} />
    </instancedMesh>
  );
}

/* ── camera ───────────────────────────────────────── */

/**
 * Frames the board and every actor as tightly as the screen allows: for this aspect ratio, back the
 * camera off along a fixed slightly-high view direction just until all key points fit.
 */
function fitCamera(points: THREE.Vector3[], aspect: number, fov: number) {
  const box = new THREE.Box3().setFromPoints(points);
  const target = new THREE.Vector3((box.min.x + box.max.x) / 2, 1.55, (box.min.z + box.max.z) / 2 - 0.2);
  // phones in portrait look down more so the wings stack under the board instead of beside it
  const dir = new THREE.Vector3(0, aspect < 1 ? 1.05 : 0.24, 1).normalize();
  const cam = new THREE.PerspectiveCamera(fov, aspect, 0.1, 80);
  const v = new THREE.Vector3();
  const fits = (d: number) => {
    cam.position.copy(target).addScaledVector(dir, d);
    cam.lookAt(target);
    cam.updateMatrixWorld();
    return points.every((p) => {
      v.copy(p).project(cam);
      return v.z < 1 && Math.abs(v.x) <= 0.95 && v.y >= -0.97 && v.y <= 0.93;
    });
  };
  let lo = 3;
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
    camera.position.set(fit.pos.x + Math.sin(t * 0.13) * 0.18, fit.pos.y + Math.sin(t * 0.21) * 0.04, fit.pos.z);
    camera.lookAt(fit.target);
  });
  return null;
}

/* ── scene ────────────────────────────────────────── */

const shoutBubble = (e: StepEvent): ActorSpec["bubble"] => (e.word ? { text: `${e.word}!`, style: e.ok ? OK : NG, key: `say-${e.seat}-${e.word}` } : null);

function StageScene(props: Stage3DProps) {
  const { v, me, names, looks, hostLook, current, shown, lowDetail } = props;
  const solvers = solversOf(v);
  const { size } = useThree();
  const portrait = size.width < size.height;
  const { solvers: at, host: HOST_AT } = useMemo(() => layout(solvers.length, portrait), [solvers.length, portrait]);
  // what must stay on screen: the board, and each actor from feet to a raised hand board
  const framePoints = useMemo(() => {
    const hw = 2.45 * BOARD_SCALE;
    const pts = [new THREE.Vector3(-hw, BOARD.y + 1.15 * BOARD_SCALE, BOARD.z), new THREE.Vector3(hw, BOARD.y + 1.15 * BOARD_SCALE, BOARD.z), new THREE.Vector3(-hw, 0.3, BOARD.z), new THREE.Vector3(hw, 0.3, BOARD.z)];
    for (const p of [...at, HOST_AT]) {
      pts.push(new THREE.Vector3(p.x - 0.5, 0, p.z + 0.4), new THREE.Vector3(p.x + 0.5, 0, p.z + 0.4), new THREE.Vector3(p.x - 0.45, 3.55, p.z), new THREE.Vector3(p.x + 0.45, 3.55, p.z));
    }
    return pts;
  }, [at, HOST_AT]);
  const items = v.events.filter((e) => e.kind !== "pass");
  const cur = v.phase === "reveal" ? current : null;
  const revealDone = v.phase === "reveal" && shown >= items.length;
  const record = v.phase === "roundEnd" ? v.history[v.history.length - 1] : null;
  const answer = v.puzzle.answer;
  const ended = v.phase === "ended";
  const winners = ended ? (v.outcome?.winners ?? []) : [];

  const specs: ActorSpec[] = solvers.map((seat, i) => {
    const pos = at[i];
    const color = SEAT_COLORS[seat % SEAT_COLORS.length];
    let act: Act = "hold";
    let hand: HandLook | null = { word: "", ink: "#232a36", scribble: 0, write: 0 };
    let face: BodyFace = {};
    let icon: string | null = null;
    let bubble: ActorSpec["bubble"] = null;
    let ring: string | null = null;

    if (v.phase === "step") {
      if (v.submitted[seat]) {
        icon = "✅";
        const mine = seat === me ? v.choices[me] : null;
        // my own pending shout is written on my board — only on my screen
        if (mine?.kind === "guess") hand = { word: mine.word, ink: "#2a5fb8", scribble: 0, write: 1 };
      } else {
        act = "write";
        icon = "💭";
        hand = { word: "", ink: "#232a36", scribble: 1, write: 0 };
      }
    } else if (v.phase === "reveal") {
      const shownEvents = items.slice(0, shown);
      const mineShown = shownEvents.filter((e) => e.seat === seat);
      const said = mineShown.find((e) => e.kind === "guess");
      if (said?.word) hand = { word: said.ok ? said.word : "", ink: said.ok ? "#2a5fb8" : "#232a36", scribble: said.ok ? 0 : 1, write: 1 };
      if (cur && cur.e.seat === seat) {
        const e = cur.e;
        if (e.kind === "guess") {
          act = "raise";
          hand = { word: e.word ?? "", ink: e.ok ? "#2a5fb8" : "#232a36", scribble: 0, write: 1 };
          bubble = shoutBubble(e);
          face = e.ok ? { happy: 1 } : { surprised: 0.6 };
          ring = e.ok ? "#22c55e" : "#ef4444";
        } else if (e.kind === "probe") {
          act = "handUp";
          icon = e.ok ? "✨" : "💨";
          face = e.ok ? { happy: 0.7 } : {};
        } else if (e.kind === "hint") {
          act = "handUp";
          icon = "👂";
        }
      } else if (said && !said.ok) {
        act = "sad";
        face = { sad: 0.8 };
      } else if (said?.ok) {
        act = revealDone ? "cheer" : "raise";
        face = { happy: 1 };
        bubble = revealDone ? shoutBubble(said) : null;
      }
      if (v.solvedBy.includes(seat) && revealDone) {
        act = "cheer";
        face = { happy: 1 };
        icon = "🎉";
      }
      if (!cur && !said && v.found[seat]) icon = "🔎";
    } else if (record) {
      const won = record.solvers.includes(seat);
      act = won ? "cheer" : "hold";
      face = won ? { happy: 1 } : { surprised: 0.5 };
      hand = won ? { word: answer || record.answer, ink: "#2a5fb8", scribble: 0, write: 1 } : hand;
      icon = won ? "🎉" : null;
      if (won && (record.gains[seat] ?? 0) > 0) bubble = { text: `+${record.gains[seat]}점`, style: OK, key: `gain-${v.round}-${seat}` };
    } else if (ended) {
      const win = winners.includes(seat);
      act = win ? "cheer" : "hold";
      face = win ? { happy: 1 } : {};
      hand = win ? { word: "1등!", ink: "#d29a12", scribble: 0, write: 1 } : hand;
      icon = win ? "🏆" : null;
    } else if (v.phase === "compose") {
      act = "hold";
      icon = "⏳";
    }

    return {
      key: `s${seat}`,
      look: looks[seat],
      seed: seat,
      name: seat === me ? `${names[seat] ?? `${seat + 1}번`} (나)` : (names[seat] ?? `${seat + 1}번`),
      color,
      at: pos,
      yaw: yawTo(pos, FACE_TO),
      act,
      hand,
      face,
      icon,
      bubble,
      ring,
    };
  });

  // the host (auto) or this round's setter stands beside the board
  const setter = v.setter;
  const hinted = cur?.e.kind === "hint" ? cur.e.seat : null;
  const hintSpot = hinted !== null ? at[solvers.indexOf(hinted)] : null;
  const hostYaw = hintSpot ? yawTo(HOST_AT, hintSpot) : yawTo(HOST_AT, FACE_TO);
  let hostAct: Act = "rest";
  let hostIcon: string | null = null;
  if (v.phase === "compose") {
    hostAct = "write";
    hostIcon = "✏️";
  } else if (hinted !== null) {
    hostAct = "turnTo";
    hostIcon = "🤫";
  } else if (v.phase === "roundEnd") hostAct = "point";
  const hostSeat = setter >= 0 ? setter : -1;
  specs.push({
    key: hostSeat >= 0 ? `s${hostSeat}` : "host",
    look: hostSeat >= 0 ? looks[hostSeat] : hostLook,
    seed: hostSeat >= 0 ? hostSeat : 97,
    name: hostSeat >= 0 ? `✏️ ${hostSeat === me ? `${names[hostSeat] ?? ""} (나)` : (names[hostSeat] ?? "출제자")}` : "🧑‍🏫 진행자",
    color: hostSeat >= 0 ? SEAT_COLORS[hostSeat % SEAT_COLORS.length] : "#e0564f",
    at: HOST_AT,
    yaw: v.phase === "compose" ? yawTo(HOST_AT, BOARD) : hostYaw,
    act: hostAct,
    hand: null,
    face: record ? { happy: record.solvers.length ? 0.8 : 0 } : {},
    icon: hostIcon,
    bubble: null,
    ring: null,
  });

  // board staging for the item on screen
  const e = cur?.e ?? null;
  const sweepKey = e && e.kind === "probe" && e.seat !== me ? `sw-${v.stage}-${cur!.idx}` : null;
  const flashKey = e && e.kind === "guess" && !e.ok ? `fl-${v.stage}-${cur!.idx}` : null;
  const myProbe = e && e.kind === "probe" && e.seat === me ? (v.probes[me]?.[v.probes[me].length - 1] ?? null) : null;
  const myIdx = solvers.indexOf(me);
  const magFrom = myIdx >= 0 ? at[myIdx].clone().setY(2.1) : new THREE.Vector3(0, 2, 2);
  const magTo = myProbe !== null ? new THREE.Vector3(BOARD.x + (myProbe - (v.puzzle.shown.length - 1) / 2) * TILE_GAP * BOARD_SCALE, BOARD.y - 0.05 * BOARD_SCALE, BOARD.z + 0.5) : null;
  const solved = record ? record.solvers.length > 0 : false;

  return (
    <>
      <Rig points={framePoints} />
      <hemisphereLight args={["#dde6ff", "#2a2018", 1.5]} />
      <directionalLight position={[2, 9, 7]} intensity={2.1} color="#fff1d6" castShadow={!lowDetail} shadow-mapSize={[1024, 1024]} shadow-camera-left={-7} shadow-camera-right={7} shadow-camera-top={7} shadow-camera-bottom={-3} />
      <pointLight position={[0, 4, -4.5]} intensity={6} distance={14} color="#6aa0ff" />
      {/* studio floor + back wall + marquee bulbs */}
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[11, 64]} />
        <meshStandardMaterial color="#262d3c" roughness={0.85} />
      </mesh>
      <mesh position={[0, 4.4, -3.5]}>
        <planeGeometry args={[22, 9]} />
        <meshStandardMaterial color="#1b2333" />
      </mesh>
      {Array.from({ length: 11 }, (_, i) => (
        <mesh key={i} position={[(i - 5) * 0.95, 4.6, -3.45]}>
          <sphereGeometry args={[0.08, 12, 8]} />
          <meshBasicMaterial color={i % 2 ? "#f4c152" : "#ffffff"} toneMapped={false} />
        </mesh>
      ))}
      <BigBoard v={v} marks={props.marks} caption={props.caption} fix={props.fix} pickable={props.pickable} onPick={props.onPick} sweepKey={sweepKey} flashKey={flashKey} />
      {magTo && cur && <Magnifier from={magFrom} to={magTo} k={`mg-${v.stage}-${cur.idx}`} />}
      {specs.map((s) => (
        <Actor key={s.key} spec={s} lowDetail={lowDetail} />
      ))}
      {solved && <Confetti k={`cf-${v.round}`} />}
    </>
  );
}

export default function OneLetterOffStage3D(props: Stage3DProps) {
  return (
    <Canvas onCreated={fastShaders}
      shadows={!props.lowDetail}
      dpr={props.lowDetail ? [1, 1.5] : [1, 2]}
      gl={{ antialias: !props.lowDetail, powerPreference: "high-performance" }}
      camera={{ fov: 38, position: [0, 3.0, 8.7], near: 0.1, far: 60 }}
      style={{ touchAction: "pan-y" }}
    >
      <color attach="background" args={["#0d121b"]} />
      <fog attach="fog" args={["#0d121b", 13, 26]} />
      <StageScene {...props} />
      <AdaptiveResolution max={props.lowDetail ? 1.5 : 2} />
    </Canvas>
  );
}
