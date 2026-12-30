"use client";

import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { applyCameraKick } from "@/games/shared/impact";
import { fastShaders } from "@/games/shared/three/glSetup";
import { CARRY_Y, CHUTE_X, CHUTE_Z, GUARD_H, HALF_D, HALF_W, HOME_X, HOME_Z, KIND, OPEN_R, PARTS, PRONG, RAIL_Y, type KindId } from "../data";
import { topAt } from "../engine";
import type { ClawView, ReplayEvent } from "../replay";
import { newMemo, stageFrame, type StageProps } from "../stage";
import { emojiTexture, glassTexture, glowTexture, matTexture, neighbourTexture, roomTexture, signTexture, stripeTexture, wallTexture } from "./art";
import { plushGeo, plushMats } from "./plush";

/**
 * 인형뽑기 한판 3D stage (rulebook §6): the machine, its plushes, the claw and
 * the "뽑았다!" show. Display only — `stageFrame` (../stage.ts) does the
 * stepping, this file draws what it returns.
 */

export interface ClawSceneProps extends StageProps {
  high: boolean;
}

const BASE = -3.4;
const TOP = 12.2;
const FRAME = "#ff6fa3";
const TOYS_L = ["#ffe08a", "#ff9ab8", "#ffffff", "#b79cff"];
const TOYS_R = ["#9be7c4", "#fff1d6", "#8fb8ff", "#ffc36b"];

/* ── machine ───────────────────────────────────────────────────────── */

function Machine({ high, side }: { high: boolean; side: boolean }) {
  const t = useMemo(() => ({ wall: wallTexture(), mat: matTexture(), stripe: stripeTexture(), sign: signTexture(), room: roomTexture(), glass: glassTexture(), left: neighbourTexture("#2f5fc4", "#57c4f5", TOYS_L), right: neighbourTexture("#b8327c", "#ff9ccb", TOYS_R) }), []);
  useEffect(() => () => Object.values(t).forEach((x) => x.dispose()), [t]);
  const bulbs = useRef<THREE.InstancedMesh>(null);
  const spots = useMemo(() => {
    const out: [number, number, number][] = [];
    for (let i = 0; i <= 10; i++) out.push([-HALF_W - 0.1 + (i * (HALF_W * 2 + 0.2)) / 10, TOP + 0.12, HALF_D + 0.5]);
    for (let i = 1; i < 12; i++) for (const s of [-1, 1]) out.push([s * (HALF_W + 0.35), (i * TOP) / 12, HALF_D + 0.42]);
    return out;
  }, []);
  useEffect(() => {
    const m = bulbs.current;
    if (!m) return;
    const mat = new THREE.Matrix4();
    spots.forEach((p, i) => m.setMatrixAt(i, mat.makeTranslation(...p)));
    m.instanceMatrix.needsUpdate = true;
  }, [spots]);
  const last = useRef(-1);
  useFrame(() => {
    const step = Math.floor(performance.now() / 220);
    const m = bulbs.current;
    if (!m || step === last.current) return;
    last.current = step;
    chase(m, spots.length, step);
  });
  const mid = (CHUTE_X + HALF_W) / 2;
  return (
    <group>
      {/* mat: everything but the chute corner */}
      <mesh rotation-x={-Math.PI / 2} position={[mid, 0, 0]} receiveShadow>
        <planeGeometry args={[HALF_W - CHUTE_X, HALF_D * 2]} />
        <meshStandardMaterial map={t.mat} roughness={0.95} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[(CHUTE_X - HALF_W) / 2, 0, (CHUTE_Z - HALF_D) / 2]} receiveShadow>
        <planeGeometry args={[CHUTE_X + HALF_W, CHUTE_Z + HALF_D]} />
        <meshStandardMaterial map={t.mat} roughness={0.95} />
      </mesh>
      {/* back and side walls */}
      <mesh position={[0, TOP / 2, -HALF_D - 0.02]} receiveShadow>
        <planeGeometry args={[HALF_W * 2, TOP]} />
        <meshStandardMaterial map={t.wall} roughness={0.7} emissive="#ffffff" emissiveMap={t.wall} emissiveIntensity={0.22} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (HALF_W + 0.02), TOP / 2, 0]} rotation-y={(-s * Math.PI) / 2}>
          <planeGeometry args={[HALF_D * 2, TOP]} />
          <meshBasicMaterial map={t.glass} color="#cfe6ff" transparent opacity={0.5} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      ))}
      <mesh position={[0, TOP / 2, HALF_D + 0.12]} renderOrder={6}>
        <planeGeometry args={[HALF_W * 2, TOP]} />
        <meshBasicMaterial map={t.glass} transparent opacity={0.75} depthWrite={false} />
      </mesh>
      {/* posts, sill and roof */}
      {[-1, 1].flatMap((sx) =>
        [-1, 1].map((sz) => (
          <mesh key={`${sx}${sz}`} position={[sx * (HALF_W + 0.28), (TOP + BASE) / 2, sz * (HALF_D + 0.2)]} castShadow={sz > 0}>
            <boxGeometry args={[0.5, TOP - BASE, 0.5]} />
            <meshStandardMaterial color={FRAME} roughness={0.3} metalness={0.15} />
          </mesh>
        )),
      )}
      <mesh position={[0, TOP + 0.35, 0]}>
        <boxGeometry args={[HALF_W * 2 + 1.2, 0.7, HALF_D * 2 + 1]} />
        <meshStandardMaterial color={FRAME} roughness={0.3} metalness={0.15} />
      </mesh>
      <mesh position={[0, TOP + 1.55, HALF_D + 0.1]}>
        <boxGeometry args={[HALF_W * 2 + 1.2, 1.9, 0.5]} />
        <meshStandardMaterial map={t.sign} emissive="#ffffff" emissiveMap={t.sign} emissiveIntensity={0.7} roughness={0.5} />
      </mesh>
      {/* body below the box, with the chute mouth left open */}
      <mesh position={[mid + 0.05, BASE / 2 - 0.05, HALF_D + 0.1]} receiveShadow>
        <boxGeometry args={[HALF_W - CHUTE_X + 0.1, -BASE, 0.4]} />
        <meshStandardMaterial color="#7b4fe0" roughness={0.35} metalness={0.1} />
      </mesh>
      <mesh position={[(CHUTE_X - HALF_W) / 2, -0.3, HALF_D + 0.1]}>
        <boxGeometry args={[CHUTE_X + HALF_W, 0.6, 0.4]} />
        <meshStandardMaterial map={t.stripe} roughness={0.5} />
      </mesh>
      <mesh position={[(CHUTE_X - HALF_W) / 2, -2, HALF_D - 0.02]}>
        <planeGeometry args={[CHUTE_X + HALF_W - 0.3, 2.6]} />
        <meshStandardMaterial color="#2a1246" roughness={0.8} emissive="#ff4f9a" emissiveIntensity={0.25} />
      </mesh>
      {/* chute: well and the two panes around it */}
      <mesh position={[(CHUTE_X - HALF_W) / 2, -1.7, (CHUTE_Z + HALF_D) / 2]}>
        <boxGeometry args={[CHUTE_X + HALF_W, 3.3, HALF_D - CHUTE_Z]} />
        <meshStandardMaterial color="#3a1a5e" roughness={0.9} side={THREE.BackSide} emissive="#ff4f9a" emissiveIntensity={0.18} />
      </mesh>
      {[
        { p: [CHUTE_X, GUARD_H / 2, (CHUTE_Z + HALF_D) / 2] as const, w: HALF_D - CHUTE_Z, ry: Math.PI / 2 },
        { p: [(CHUTE_X - HALF_W) / 2, GUARD_H / 2, CHUTE_Z] as const, w: CHUTE_X + HALF_W, ry: 0 },
      ].map((g, i) => (
        <group key={i} position={[...g.p]} rotation-y={g.ry}>
          <mesh renderOrder={3}>
            <boxGeometry args={[g.w, GUARD_H, 0.08]} />
            <meshStandardMaterial color="#bfe9ff" transparent opacity={0.26} roughness={0.08} depthWrite={false} />
          </mesh>
          <mesh position={[0, GUARD_H / 2, 0]} castShadow={high}>
            <boxGeometry args={[g.w + 0.08, 0.14, 0.16]} />
            <meshStandardMaterial map={t.stripe} roughness={0.5} />
          </mesh>
        </group>
      ))}
      <instancedMesh ref={bulbs} args={[undefined, undefined, spots.length]} frustumCulled={false}>
        <sphereGeometry args={[0.13, 10, 8]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      {/* the arcade around it */}
      <mesh position={[0, 6, -26]}>
        <planeGeometry args={[110, 52]} />
        <meshBasicMaterial map={t.room} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, BASE, 0]}>
        <planeGeometry args={[110, 70]} />
        <meshStandardMaterial color="#1a0d30" roughness={0.35} metalness={0.3} />
      </mesh>
      {[-1, 1].map((s) => (
        // the right-hand one would stand between the side camera and the box
        <group key={s} visible={s < 0 || !side} position={[s * 15, 0, -5]} rotation-y={-s * 0.25}>
          <mesh position={[0, 4, 0]}>
            <boxGeometry args={[9, 15, 7]} />
            <meshStandardMaterial color={s < 0 ? "#254a8f" : "#8f2560"} roughness={0.5} />
          </mesh>
          <mesh position={[0, 4, 3.55]}>
            <planeGeometry args={[9, 15]} />
            <meshBasicMaterial map={s < 0 ? t.left : t.right} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

const BULB = [new THREE.Color("#fff2b0"), new THREE.Color("#ff9ac4"), new THREE.Color("#8a4a63")];
function chase(m: THREE.InstancedMesh, n: number, step: number) {
  for (let i = 0; i < n; i++) m.setColorAt(i, BULB[(i + step) % 3]);
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
}

/* ── claw ──────────────────────────────────────────────────────────── */

interface ClawParts {
  bridge: THREE.Group;
  trolley: THREE.Group;
  cable: THREE.Mesh;
  hand: THREE.Group;
  prongs: THREE.Group[];
  glow: THREE.MeshStandardMaterial;
}

/** One finger: shoulder → elbow → tip, bent by `prong` radius. */
function buildClaw(): { root: THREE.Group; parts: ClawParts } {
  const chrome = new THREE.MeshStandardMaterial({ color: "#eef3fa", metalness: 0.92, roughness: 0.2 });
  const dark = new THREE.MeshStandardMaterial({ color: "#454b60", metalness: 0.7, roughness: 0.4 });
  const glow = new THREE.MeshStandardMaterial({ color: "#ff5c8d", roughness: 0.35, metalness: 0.2, emissive: "#ff2f6d", emissiveIntensity: 0.25 });
  const rubber = new THREE.MeshStandardMaterial({ color: "#ff5c8d", roughness: 0.7 });
  const add = (g: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    g.add(m);
    return m;
  };
  const root = new THREE.Group();
  for (const s of [-1, 1]) add(root, new THREE.BoxGeometry(HALF_W * 2, 0.22, 0.24), dark, 0, RAIL_Y + 0.35, s * (HALF_D - 0.25)).castShadow = false;
  const bridge = new THREE.Group();
  root.add(bridge);
  for (const s of [-0.35, 0.35]) add(bridge, new THREE.BoxGeometry(0.18, 0.18, HALF_D * 2 - 0.4), chrome, s, RAIL_Y + 0.15, 0).castShadow = false;
  const trolley = new THREE.Group();
  root.add(trolley);
  add(trolley, new THREE.BoxGeometry(1.3, 0.5, 1.1), glow, 0, RAIL_Y, 0);
  add(trolley, new THREE.CylinderGeometry(0.3, 0.3, 0.9, 16).rotateZ(Math.PI / 2), dark, 0, RAIL_Y - 0.3, 0);
  const cable = add(root, new THREE.CylinderGeometry(0.055, 0.055, 1, 8).translate(0, -0.5, 0), dark);
  const hand = new THREE.Group();
  root.add(hand);
  add(hand, new THREE.CylinderGeometry(0.24, 0.42, 0.55, 20), chrome, 0, 0.42, 0);
  add(hand, new THREE.SphereGeometry(0.46, 22, 14, 0, Math.PI * 2, 0, Math.PI / 2), glow, 0, 0.02, 0);
  add(hand, new THREE.CylinderGeometry(0.5, 0.44, 0.16, 22), chrome, 0, -0.04, 0);
  const prongs: THREE.Group[] = [];
  for (let i = 0; i < 3; i++) {
    const arm = new THREE.Group();
    arm.rotation.y = i === 0 ? 0 : i === 1 ? (Math.PI * 2) / 3 : (-Math.PI * 2) / 3;
    const upper = new THREE.Group();
    upper.position.set(0, -0.08, 0.36);
    const lower = new THREE.Group();
    add(upper, new THREE.SphereGeometry(0.13, 12, 10), dark);
    add(upper, new THREE.CapsuleGeometry(0.095, 1, 4, 10).translate(0, -0.5, 0), chrome);
    lower.position.y = -1.02;
    upper.add(lower);
    add(lower, new THREE.SphereGeometry(0.12, 12, 10), dark);
    add(lower, new THREE.CapsuleGeometry(0.085, 0.95, 4, 10).translate(0, -0.48, 0), chrome);
    add(lower, new THREE.SphereGeometry(0.14, 12, 10).scale(1, 1.2, 0.8), rubber, 0, -1.0, 0);
    arm.add(upper);
    hand.add(arm);
    prongs.push(upper);
  }
  return { root, parts: { bridge, trolley, cable, hand, prongs, glow } };
}

/** Bend a finger so its tip sits `r` from the middle, PRONG below the palm. */
function bend(upper: THREE.Group, r: number) {
  const dz = r - 0.36;
  const dy = PRONG - 0.12;
  const a = 1.02;
  const b = 1.0;
  const d = Math.min(a + b - 0.01, Math.hypot(dz, dy));
  const base = Math.atan2(dz, dy);
  const open = Math.acos(Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d))));
  const knee = Math.PI - Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - d * d) / (2 * a * b))));
  upper.rotation.x = -(base + open);
  upper.children[2].rotation.x = knee;
}

function poseClaw(c: ClawParts, v: ClawView, now: number) {
  c.bridge.position.x = v.tx;
  c.trolley.position.set(v.tx, 0, v.tz);
  const len = RAIL_Y - 0.3 - (v.cy + 0.65);
  const sx = v.hx - v.tx;
  const sz = v.hz - v.tz;
  const L = Math.hypot(sx, sz, len) || 1;
  c.cable.position.set(v.tx, RAIL_Y - 0.3, v.tz);
  c.cable.scale.y = L;
  c.cable.rotation.set(-Math.atan2(sz, len), 0, Math.atan2(sx, len));
  // squeezing shivers a little as the grip runs out
  const worry = v.held > 0 && v.grip < 0.3 && v.stage !== "close" ? (0.3 - v.grip) * 0.16 : 0;
  c.hand.position.set(v.hx + Math.sin(now / 21) * worry, v.cy, v.hz + Math.cos(now / 17) * worry);
  c.hand.rotation.set(-sz * 0.16, 0, sx * 0.16);
  const loose = v.held > 0 && v.stage !== "close" ? (1 - v.grip) * 0.3 : 0;
  for (const p of c.prongs) bend(p, Math.min(OPEN_R, v.prong + loose));
  c.glow.emissiveIntensity = v.strong && v.running ? 1.1 + Math.sin(now / 90) * 0.4 : 0.25;
  c.glow.emissive.set(v.strong && v.running ? "#ff5a00" : "#ff2f6d");
}

/* ── plushes ───────────────────────────────────────────────────────── */

const X = new THREE.Vector3();
const Y = new THREE.Vector3();
const Z = new THREE.Vector3();
const M = new THREE.Matrix4();
const HEAD_REST = Math.hypot(PARTS[1].y - PARTS[0].y, PARTS[1].z - PARTS[0].z);

function posePlush(g: THREE.Object3D, kind: KindId, p: ArrayLike<number>) {
  const s = KIND[kind].scale;
  Y.set(p[3] - p[0], p[4] - p[1], p[5] - p[2]);
  const tall = Y.length() / (HEAD_REST * s);
  Y.normalize();
  X.set(p[9] - p[6], p[10] - p[7], p[11] - p[8]);
  X.addScaledVector(Y, -X.dot(Y)).normalize();
  Z.crossVectors(X, Y);
  // the head ball sits a hair in front of the body: lean the frame back by that much
  M.makeBasis(X, Y, Z);
  g.quaternion.setFromRotationMatrix(M);
  g.position.set(p[0], p[1], p[2]);
  const squash = Math.max(0.78, Math.min(1.16, tall));
  const wide = 1 / Math.sqrt(squash);
  g.scale.set(s * wide, s * squash, s * wide);
}

class PlushPool {
  private items = new Map<number, { g: THREE.Group; kind: KindId; heart: THREE.Sprite; seen: number }>();
  private stamp = 0;
  constructor(
    private readonly root: THREE.Group,
    private readonly high: boolean,
    private readonly heartMat: THREE.SpriteMaterial,
  ) {}
  begin() {
    this.stamp++;
  }
  draw(id: number, kind: KindId, p: ArrayLike<number>, wish: boolean, now: number) {
    let it = this.items.get(id);
    if (!it) {
      const g = makePlush(kind, this.high);
      const heart = new THREE.Sprite(this.heartMat);
      heart.renderOrder = 5;
      this.root.add(g, heart);
      it = { g, kind, heart, seen: 0 };
      this.items.set(id, it);
    }
    it.seen = this.stamp;
    posePlush(it.g, kind, p);
    it.heart.visible = wish;
    if (wish) {
      const top = Math.max(p[1], p[4]) + KIND[kind].scale * 1.05;
      it.heart.position.set((p[0] + p[3]) / 2, top + Math.sin(now / 300 + id) * 0.08, (p[2] + p[5]) / 2);
      it.heart.scale.setScalar(0.62);
    }
  }
  end() {
    for (const [id, it] of this.items) {
      if (it.seen === this.stamp) continue;
      this.root.remove(it.g, it.heart);
      this.items.delete(id);
    }
  }
  clear() {
    for (const it of this.items.values()) this.root.remove(it.g, it.heart);
    this.items.clear();
  }
}

function makePlush(kind: KindId, high: boolean): THREE.Group {
  const geo = plushGeo(kind, high);
  const mats = plushMats(high);
  const g = new THREE.Group();
  const fur = new THREE.Mesh(geo.fur, mats.fur);
  const gloss = new THREE.Mesh(geo.gloss, kind === "goldpig" ? mats.gold : mats.gloss);
  fur.castShadow = fur.receiveShadow = true;
  gloss.castShadow = kind === "goldpig";
  g.add(fur, gloss);
  return g;
}

/* ── "뽑았다!" show and bits flying around ──────────────────────────── */

interface Show {
  g: THREE.Group;
  born: number;
}
const SHOW_MS = 1700;
const BITS = 90;
const BIT_COLORS = ["#ff5c8d", "#ffd34d", "#5fd6ff", "#8ddb63", "#b78bff", "#ffffff"].map((c) => new THREE.Color(c));

class Confetti {
  readonly mesh: THREE.InstancedMesh;
  private readonly p = Array.from({ length: BITS }, () => ({ x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, r: 0, vr: 0, life: 0, s: 1 }));
  private next = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  constructor() {
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.2, 0.28), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), BITS);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    for (let i = 0; i < BITS; i++) this.mesh.setColorAt(i, BIT_COLORS[i % BIT_COLORS.length]);
    this.mesh.visible = false;
  }
  burst(x: number, y: number, z: number, n: number, speed: number) {
    for (let i = 0; i < n; i++) {
      const b = this.p[this.next++ % BITS];
      const a = Math.random() * Math.PI * 2;
      const u = 0.35 + Math.random() * 0.65;
      Object.assign(b, { x, y, z, vx: Math.cos(a) * speed * u, vz: Math.sin(a) * speed * u * 0.6, vy: speed * (0.5 + Math.random() * 0.8), r: Math.random() * 6, vr: (Math.random() - 0.5) * 14, life: 1.5 + Math.random() * 0.6, s: 0.7 + Math.random() * 0.7 });
    }
  }
  step(dt: number) {
    let any = false;
    for (let i = 0; i < BITS; i++) {
      const b = this.p[i];
      if (b.life > 0) {
        any = true;
        b.life -= dt;
        b.vy -= 9 * dt;
        b.vx *= 1 - dt * 1.4;
        b.vz *= 1 - dt * 1.4;
        b.vy = Math.max(b.vy, -3.4);
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        b.r += b.vr * dt;
      }
      const s = b.life > 0 ? b.s * Math.min(1, b.life * 3) : 0;
      this.q.setFromEuler(this.e.set(b.r, b.r * 0.7, b.r * 0.4));
      this.mesh.setMatrixAt(i, this.m.compose(new THREE.Vector3(b.x, b.y, b.z), this.q, new THREE.Vector3(s, s, s)));
    }
    this.mesh.visible = any;
    this.mesh.instanceMatrix.needsUpdate = any;
  }
  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

/** Everything that moves, owned by one object so React never touches it. */
class World {
  readonly root = new THREE.Group();
  private readonly claw = buildClaw();
  private readonly plushRoot = new THREE.Group();
  private readonly pool: PlushPool;
  private readonly confetti = new Confetti();
  private readonly ring: THREE.Mesh;
  private readonly beam: THREE.Mesh;
  private readonly spark: THREE.Sprite;
  private readonly mark: THREE.Sprite;
  private shows: Show[] = [];
  private sparkAt = -1e9;
  private markAt = -1e9;
  private readonly memo = newMemo();
  /** 0..1: how much the camera leans in. */
  focus = 0;
  view: ClawView | null = null;
  private readonly own: { dispose(): void }[] = [];

  constructor(
    private readonly high: boolean,
    private readonly camera: THREE.Camera,
  ) {
    const heart = emojiTexture("💗");
    const bang = emojiTexture("💦");
    const glow = glowTexture();
    const heartMat = new THREE.SpriteMaterial({ map: heart, depthWrite: false, depthTest: false });
    this.pool = new PlushPool(this.plushRoot, high, heartMat);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.8, 36).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#fff27a", transparent: true, opacity: 0.85, depthTest: false, depthWrite: false, toneMapped: false }));
    this.ring.renderOrder = 4;
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 6).translate(0, -0.5, 0), new THREE.MeshBasicMaterial({ color: "#fff27a", transparent: true, opacity: 0.38, depthWrite: false, toneMapped: false }));
    this.spark = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: "#fff2a0", transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.mark = new THREE.Sprite(new THREE.SpriteMaterial({ map: bang, transparent: true, depthWrite: false, depthTest: false }));
    this.spark.visible = this.mark.visible = false;
    this.root.add(this.claw.root, this.plushRoot, this.confetti.mesh, this.ring, this.beam, this.spark, this.mark);
    this.own.push(heart, bang, glow, heartMat, this.confetti);
  }

  dispose() {
    this.pool.clear();
    for (const o of this.own) o.dispose();
    this.claw.root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
  }

  private onEvent(e: ReplayEvent, p: ClawSceneProps, now: number) {
    if (e.kind === "collect") {
      const kind = p.state.pile.find((d) => d.id === e.id)?.kind ?? p.state.last?.before.find((d) => d.id === e.id)?.kind ?? p.state.last?.refill.find((d) => d.id === e.id)?.kind;
      if (kind) {
        const g = makePlush(kind, this.high);
        g.traverse((o) => {
          o.castShadow = o.receiveShadow = false;
        });
        this.root.add(g);
        this.shows.push({ g, born: now + this.shows.length * 250 });
        const gold = kind === "goldpig";
        this.confetti.burst(HOME_X, 1.5, HOME_Z + 1, gold ? BITS : 46, gold ? 9 : 6.5);
      }
    } else if (e.kind === "squeeze" && e.grade !== "miss") {
      this.sparkAt = now;
      this.spark.scale.setScalar(e.grade === "perfect" ? 1 : 0.6);
      if (e.grade === "perfect" && this.view) this.confetti.burst(this.view.hx, this.view.cy - 1, this.view.hz, 14, 4);
    } else if (e.kind === "slip") {
      this.markAt = now;
      if (this.view) this.mark.position.set(this.view.hx + 0.9, this.view.cy + 0.6, this.view.hz);
    }
    p.onEvent(e);
  }

  frame(p: ClawSceneProps, dtRaw: number) {
    const now = performance.now();
    const dt = Math.min(dtRaw, 0.05);
    const v = stageFrame({ ...p, onEvent: (e) => this.onEvent(e, p, now) }, this.memo, now);
    this.view = v;
    poseClaw(this.claw.parts, v, now);
    const wish = p.viewer >= 0 ? p.state.wishes[p.viewer] : null;
    this.pool.begin();
    p.player.eachPlush((id, kind, q) => this.pool.draw(id, kind, q, kind === wish, now));
    this.pool.end();
    this.confetti.step(dt);

    // 🔦 landing light: only while somebody is choosing the spot
    const lit = p.state.options.light && v.stage === "aim" && !v.busy;
    this.ring.visible = this.beam.visible = lit;
    if (lit) {
      const top = topAt(p.state.pile, v.hx, v.hz);
      this.ring.position.set(v.hx, top + 0.05, v.hz);
      this.ring.scale.setScalar(1 + Math.sin(now / 160) * 0.06);
      this.beam.position.set(v.hx, v.cy - PRONG * 0.6, v.hz);
      this.beam.scale.y = Math.max(0.1, v.cy - PRONG * 0.6 - top);
    }
    const sp = (now - this.sparkAt) / 420;
    this.spark.visible = sp < 1;
    if (sp < 1) {
      this.spark.position.set(v.hx, v.cy - 1, v.hz);
      this.spark.scale.setScalar(2 + sp * 5);
      this.spark.material.opacity = 1 - sp;
    }
    const mk = (now - this.markAt) / 900;
    this.mark.visible = mk < 1;
    if (mk < 1) {
      this.mark.scale.setScalar(1.1 + mk * 0.5);
      this.mark.material.opacity = 1 - mk * mk;
    }
    // caught plushes pop up in front of the glass
    this.shows = this.shows.filter((s) => {
      const k = (now - s.born) / SHOW_MS;
      if (k >= 1) {
        this.root.remove(s.g);
        return false;
      }
      s.g.visible = k >= 0;
      if (k < 0) return true;
      const cam = this.camera as THREE.PerspectiveCamera;
      const dir = X.set(0, 0, -1).applyQuaternion(cam.quaternion);
      const pop = k < 0.18 ? easeBack(k / 0.18) : k > 0.86 ? 1 - (k - 0.86) / 0.14 : 1;
      s.g.position.copy(cam.position).addScaledVector(dir, 9);
      s.g.position.y -= 0.35 * pop;
      s.g.quaternion.copy(cam.quaternion);
      s.g.rotateY(Math.sin(k * 7) * 0.55);
      s.g.rotateZ(Math.sin(k * 16) * 0.07);
      s.g.scale.setScalar(Math.max(0.001, 1.25 * pop));
      return true;
    });
    const want = v.running && v.stage !== "settle" ? 1 : 0;
    this.focus += (want - this.focus) * Math.min(1, dt * 2.2);
  }
}
const easeBack = (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;

function Actors(props: ClawSceneProps) {
  const camera = useThree((s) => s.camera);
  const scene = useThree((s) => s.scene);
  const high = props.high;
  const world = useMemo(() => new World(high, camera), [high, camera]);
  useEffect(() => {
    scene.add(world.root);
    return () => {
      scene.remove(world.root);
      world.dispose();
    };
  }, [scene, world]);
  const rig = useRef<Rig>({ x: 0, y: 7, z: 24, lx: 0, ly: 4.6, lz: 0, init: false });
  useFrame(({ size }, dt) => {
    world.frame(props, dt);
    moveCamera(camera as THREE.PerspectiveCamera, size, props.view, world, rig.current, dt);
  });
  return null;
}

/* ── camera ────────────────────────────────────────────────────────── */

interface Rig {
  x: number;
  y: number;
  z: number;
  lx: number;
  ly: number;
  lz: number;
  init: boolean;
}

function moveCamera(cam: THREE.PerspectiveCamera, size: { width: number; height: number }, view: "front" | "side", w: World, r: Rig, dtRaw: number) {
  const aspect = size.width / Math.max(1, size.height);
  const fov = 34;
  const half = Math.tan((fov * Math.PI) / 360);
  const f = w.focus;
  const v = w.view;
  // fit the box: height from the chute lip to the rail, and the full width
  const tall = 12.6 - f * 1.3;
  const wide = (view === "front" ? HALF_W * 2 : HALF_D * 2 + 1) + 0.9 - f * 0.8;
  const dist = Math.max(tall / 2 / half, wide / 2 / (half * aspect));
  const cy = 5.15 - f * 0.2;
  const hx = v ? v.hx : 0;
  const hz = v ? v.hz : 0;
  const lean = 0.12 + f * 0.16;
  const want =
    view === "front"
      ? { x: hx * lean, y: cy + dist * 0.17, z: HALF_D + dist * 0.985, lx: hx * lean * 0.9, ly: cy - 0.35, lz: 0 }
      : { x: HALF_W + dist * 0.985, y: cy + dist * 0.17, z: hz * lean, lx: 0, ly: cy - 0.35, lz: hz * lean * 0.9 };
  const k = r.init ? 1 - Math.exp(-Math.min(dtRaw, 0.05) * 6) : 1;
  r.init = true;
  r.x += (want.x - r.x) * k;
  r.y += (want.y - r.y) * k;
  r.z += (want.z - r.z) * k;
  r.lx += (want.lx - r.lx) * k;
  r.ly += (want.ly - r.ly) * k;
  r.lz += (want.lz - r.lz) * k;
  cam.position.set(r.x, r.y, r.z);
  cam.lookAt(r.lx, r.ly, r.lz);
  if (Math.abs(cam.fov - fov) > 0.05) {
    cam.fov = fov;
    cam.updateProjectionMatrix();
  }
  applyCameraKick(cam, 0.12);
}

/** Soft studio reflections for the chrome claw, the eyes and the gold. */
function StudioLight() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const pm = new THREE.PMREMGenerator(gl);
    const tex = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    setEnv(scene, tex);
    return () => {
      setEnv(scene, null);
      tex.dispose();
    };
  }, [gl, scene]);
  return null;
}
function setEnv(scene: THREE.Scene, tex: THREE.Texture | null) {
  scene.environment = tex;
  scene.environmentIntensity = 0.38;
}

export default function ClawScene(props: ClawSceneProps) {
  const high = props.high;
  return (
    <Canvas onCreated={fastShaders} shadows={high ? "percentage" : false} dpr={high ? [1, 1.75] : [1, 1.4]} gl={{ antialias: true, powerPreference: "high-performance" }} camera={{ fov: 34, position: [0, 8, 26], near: 0.5, far: 120 }} style={{ touchAction: "none" }}>
      <color attach="background" args={["#170b2c"]} />
      <StudioLight />
      <hemisphereLight args={["#fff2fb", "#8b5aa8", high ? 0.85 : 1.5]} />
      <directionalLight
        position={[3.5, 15, 8]}
        intensity={high ? 2.1 : 1.6}
        color="#fff3df"
        castShadow={high}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={8}
        shadow-camera-bottom={-7}
        shadow-camera-near={2}
        shadow-camera-far={28}
        shadow-bias={-0.0006}
        shadow-normalBias={0.03}
      />
      <pointLight position={[-4, CARRY_Y, 2]} intensity={26} distance={14} color="#ff9ad0" />
      <pointLight position={[4, CARRY_Y, -2]} intensity={26} distance={14} color="#8fd4ff" />
      <Machine high={high} side={props.view === "side"} />
      <Actors {...props} />
    </Canvas>
  );
}
