"use client";

import { useEffect, useMemo, useRef, type MutableRefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { fastShaders } from "@/games/shared/three/glSetup";
import { MAX_PLAYERS, SEAT_COLORS, SEAT_SYMBOLS, TUNES, TUNE_INFO } from "../data";
import { stepLocal, syncLocal, type LocalBody } from "../localBody";
import { EXITS, HALF_D, HALF_W, JARS, PROPS, collide, type Prop } from "../map";
import type { Snap, SnapBuffer } from "../net";
import { dollAt, isFrozen, planFor, planTime, spanAt, type Act } from "../plan";
import { gagMs } from "../sim";
import { poseOf } from "./dollPose";
import { emojiTexture, faceTexture, floorTexture, labelTexture, wallTexture } from "./textures";

/**
 * 장난감 가게 "똑딱상회" 3D. 인형(태엽 인형 최대 48 + 사람 6)은 부위별 InstancedMesh라
 * 몇 개를 그려도 그리기 호출이 늘지 않는다. 시계공 화면에는 누가 사람인지 어떤 표시도 넣지 않는다.
 */

export interface SceneShared {
  buf: SnapBuffer;
  local: LocalBody;
  mySeat: number;
  calm: boolean;
}
type Shared = MutableRefObject<SceneShared>;

const COATS = ["#d9584a", "#3d8fb8", "#e0a52e", "#6aa364"].map((c) => new THREE.Color(c));
const WHITE = new THREE.Color("#ffffff");
const m = new THREE.Matrix4();
const root = new THREE.Matrix4();
const part = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const v = new THREE.Vector3();
const one = new THREE.Vector3(1, 1, 1);
const sc = new THREE.Vector3();
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

function geometries() {
  const at = (g: THREE.BufferGeometry, x: number, y: number, z: number) => g.translate(x, y, z);
  const key = mergeGeometries([
    at(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 8).rotateX(Math.PI / 2), 0, 0, 0.1),
    at(new THREE.TorusGeometry(0.085, 0.03, 6, 14), 0.1, 0, 0.23),
    at(new THREE.TorusGeometry(0.085, 0.03, 6, 14), -0.1, 0, 0.23),
  ]);
  return {
    body: at(new THREE.CapsuleGeometry(0.27, 0.26, 6, 16), 0, 0.66, 0),
    ruffle: at(new THREE.TorusGeometry(0.2, 0.065, 8, 18).rotateX(Math.PI / 2), 0, 0.98, 0),
    head: at(new THREE.SphereGeometry(0.265, 20, 16), 0, 1.21, 0),
    face: at(new THREE.SphereGeometry(0.271, 16, 12, Math.PI / 2 - 0.8, 1.6, 0.85, 1.35).rotateY(Math.PI), 0, 1.21, 0),
    cap: mergeGeometries([at(new THREE.SphereGeometry(0.285, 18, 10, 0, Math.PI * 2, 0, 1.15), 0, 1.24, 0), at(new THREE.SphereGeometry(0.085, 10, 8), 0, 1.55, 0)]),
    arm: at(new THREE.CapsuleGeometry(0.065, 0.26, 4, 8), 0, -0.17, 0),
    leg: at(new THREE.CapsuleGeometry(0.085, 0.2, 4, 8), 0, -0.17, 0),
    key,
  };
}
type Parts = Record<keyof ReturnType<typeof geometries>, THREE.InstancedMesh | null>;

/* ── 한 프레임: 인형 전부 ── */

function put(mesh: THREE.InstancedMesh | null, i: number, x: number, y: number, z: number, rx: number, ry: number, rz: number) {
  if (!mesh) return;
  part.compose(v.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one);
  mesh.setMatrixAt(i, m.multiplyMatrices(root, part));
}

function drawDoll(parts: Parts, i: number, x: number, z: number, yaw: number, act: Act, since: number, clock: number, dir: 1 | -1) {
  const o = poseOf(act, since, clock, i, dir);
  e.set(-o.pitch, yaw + o.spin, o.roll, "YXZ");
  root.compose(v.set(x, o.y, z), q.setFromEuler(e), sc.set(1 / Math.sqrt(o.squash), o.squash, 1 / Math.sqrt(o.squash)));
  e.order = "XYZ";
  for (const k of ["body", "ruffle", "head", "face", "cap"] as const) parts[k]?.setMatrixAt(i, root);
  put(parts.arm, i * 2, -0.29, 0.86, 0, o.aLx, 0, -o.aLz);
  put(parts.arm, i * 2 + 1, 0.29, 0.86, 0, o.aRx, 0, o.aRz);
  put(parts.leg, i * 2, -0.13, 0.4, 0, o.lL, 0, 0);
  put(parts.leg, i * 2 + 1, 0.13, 0.4, 0, o.lR, 0, 0);
  put(parts.key, i, 0, 0.72, 0.26, 0, 0, (clock / 1000) * 1.6 * o.key + i);
}

function hideDoll(parts: Parts, i: number) {
  for (const k of ["body", "ruffle", "head", "face", "cap", "key"] as const) parts[k]?.setMatrixAt(i, HIDDEN);
  for (const k of ["arm", "leg"] as const) {
    parts[k]?.setMatrixAt(i * 2, HIDDEN);
    parts[k]?.setMatrixAt(i * 2 + 1, HIDDEN);
  }
}

/** 플레이어 인형이 화면에서 하는 몸짓 */
export function shownAct(s: Snap, seat: number, sh: SceneShared, t: number): { act: Act; since: number } {
  const p = s.players[seat];
  const pt = planTime(t, s.bells);
  const { span } = spanAt(planFor(s.rs, s.options.crowd), pt);
  if (p.gagAt >= 0 && t < p.gagAt + gagMs(p) + 150) return { act: p.burst ? "burst" : p.gag, since: Math.max(0, t - p.gagAt) };
  const mine = seat === sh.mySeat;
  const mode = mine ? sh.local.mode : p.mode;
  // 종이 울린 동안 가만히 있으면 태엽 인형처럼 걷던 자세 그대로 굳어 보인다
  if (mode === 0) return isFrozen(t, s.bells) && span.tune === "march" ? { act: "march", since: 0 } : { act: "idle", since: 0 };
  if (mode === 1) return { act: "march", since: 0 };
  if (mode === 2) return { act: "run", since: 0 };
  return span.tune === "march" ? { act: "idle", since: 0 } : { act: span.tune, since: Math.max(0, pt - span.from - 200 - seat * 90) };
}

const LOOK_KEY = { v: "" };
function crowdFrame(parts: Parts, ring: THREE.Mesh | null, tags: (THREE.Sprite | null)[], sh: SceneShared, dt: number, eye: THREE.Vector3) {
  const s = sh.buf.latest();
  if (!s || !parts.body) return;
  const now = performance.now();
  syncLocal(sh.local, s, sh.mySeat);
  stepLocal(sh.local, s, sh.buf, sh.mySeat, dt, now);
  const t = sh.buf.time(now);
  const pt = planTime(t, s.bells);
  const plan = planFor(s.rs, s.options.crowd);
  const n = plan.dolls.length;
  const iAmKeeper = sh.mySeat === s.keeper.seat;
  const reveal = !iAmKeeper || s.phase !== "play";
  let tx = 0;
  let tz = 0;
  for (let i = 0; i < n; i++) {
    const d = dollAt(plan, i, pt, s.extras);
    drawDoll(parts, i, d.x, d.z, d.yaw, d.act, d.since, pt, plan.dolls[i].spin);
    if (sh.local.target === `n${i}`) {
      tx = d.x;
      tz = d.z;
    }
  }
  for (let seat = 0; seat < MAX_PLAYERS; seat++) {
    const p = s.players[seat];
    const tag = tags[seat];
    if (!p || seat === s.keeper.seat || p.st !== "play") {
      hideDoll(parts, n + seat);
      if (tag) tag.visible = false;
      continue;
    }
    const at = seat === sh.mySeat && s.phase === "play" ? sh.local : (sh.buf.body(seat, now) ?? p);
    const a = shownAct(s, seat, sh, t);
    drawDoll(parts, n + seat, at.x, at.z, at.yaw, a.act, a.since, pt, seat % 2 ? 1 : -1);
    if (tag) {
      tag.visible = reveal;
      tag.position.set(at.x, 2.05, at.z);
      // 카메라 바로 앞의 이름표가 화면을 가리지 않게, 가까울수록 작게
      const k = Math.min(1, Math.max(0.3, tag.position.distanceTo(eye) / 7));
      tag.scale.set(1.5 * k, 0.375 * k, 1);
    }
    if (sh.local.target === `p${seat}`) {
      tx = at.x;
      tz = at.z;
    }
  }
  for (let i = n + MAX_PLAYERS; i < parts.body.count; i++) hideDoll(parts, i);
  // 옷 색: 사람도 태엽 인형과 같은 네 가지 옷 중 하나 (라운드마다 바뀐다)
  const key = `${s.rs}:${n}:${parts.body.uuid}`;
  if (LOOK_KEY.v !== key) {
    LOOK_KEY.v = key;
    for (let i = 0; i < parts.body.count; i++) {
      const look = i < n ? plan.dolls[i].look : (s.rs + i * 3) % 4;
      parts.body.setColorAt(i, COATS[look]);
      parts.cap?.setColorAt(i, COATS[(look + 1) % 4]);
      parts.arm?.setColorAt(i * 2, COATS[look]);
      parts.arm?.setColorAt(i * 2 + 1, COATS[look]);
    }
    for (const k of ["body", "cap", "arm"] as const) {
      const c = parts[k]?.instanceColor;
      if (c) c.needsUpdate = true;
    }
  }
  for (const k of Object.keys(parts) as (keyof Parts)[]) {
    const mesh = parts[k];
    if (mesh) mesh.instanceMatrix.needsUpdate = true;
  }
  if (ring) {
    ring.visible = iAmKeeper && sh.local.target !== null && s.phase === "play";
    ring.position.set(tx, 0.04, tz);
    ring.scale.setScalar(1 + Math.sin(now / 130) * 0.06);
  }
}

function Crowd({ shared, names, high }: { shared: Shared; names: Record<number, string>; high: boolean }) {
  const geo = useMemo(() => geometries(), []);
  const face = useMemo(() => faceTexture(), []);
  const parts = useRef<Parts>({ body: null, ruffle: null, head: null, face: null, cap: null, arm: null, leg: null, key: null });
  const ring = useRef<THREE.Mesh>(null);
  const tagRefs = useRef<(THREE.Sprite | null)[]>([]);
  const tags = useMemo(() => Array.from({ length: MAX_PLAYERS }, (_, i) => labelTexture(`${SEAT_SYMBOLS[i]} ${(names[i] ?? "").replace(/^🤖\s*|\[Lv\.\d+\]\s*/g, "").slice(0, 8)}`, SEAT_COLORS[i])), [names]);
  useEffect(() => () => tags.forEach((x) => x.dispose()), [tags]);
  useEffect(() => () => {
    Object.values(geo).forEach((g) => g.dispose());
    face.dispose();
  }, [geo, face]);
  useFrame(({ camera }, dt) => crowdFrame(parts.current, ring.current, tagRefs.current, shared.current, Math.min(0.05, dt), camera.position));
  const N = 48 + MAX_PLAYERS;
  const mesh = (k: keyof Parts, count: number, mat: React.ReactNode) => (
    <instancedMesh key={k} ref={(o) => { parts.current[k] = o; }} args={[geo[k], undefined, count]} frustumCulled={false} castShadow={high && k !== "face"} receiveShadow={high}>
      {mat}
    </instancedMesh>
  );
  return (
    <>
      {mesh("body", N, <meshStandardMaterial color={WHITE} roughness={0.38} metalness={0.35} />)}
      {mesh("ruffle", N, <meshStandardMaterial color="#f7ead0" roughness={0.9} />)}
      {mesh("head", N, <meshStandardMaterial color="#f3d6b5" roughness={0.55} />)}
      {mesh("face", N, <meshStandardMaterial map={face} transparent roughness={0.6} depthWrite={false} />)}
      {mesh("cap", N, <meshStandardMaterial color={WHITE} roughness={0.8} />)}
      {mesh("arm", N * 2, <meshStandardMaterial color={WHITE} roughness={0.4} metalness={0.3} />)}
      {mesh("leg", N * 2, <meshStandardMaterial color="#4a3a33" roughness={0.6} />)}
      {mesh("key", N, <meshStandardMaterial color="#e2b64c" roughness={0.3} metalness={0.8} />)}
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[0.46, 0.6, 32]} />
        <meshBasicMaterial color="#ffd84d" transparent opacity={0.9} depthWrite={false} />
      </mesh>
      {tags.map((tex, i) => (
        <sprite key={i} ref={(o) => { tagRefs.current[i] = o; }} scale={[1.5, 0.375, 1]} visible={false}>
          <spriteMaterial map={tex} transparent depthTest={false} />
        </sprite>
      ))}
    </>
  );
}

/* ── 시계공 ── */

function keeperFrame(g: THREE.Group | null, legs: (THREE.Mesh | null)[], arm: THREE.Group | null, stars: THREE.Group | null, sh: SceneShared, mem: { x: number; z: number; f: number }) {
  const s = sh.buf.latest();
  if (!g || !s) return;
  const now = performance.now();
  const seat = s.keeper.seat;
  const at = seat === sh.mySeat && s.phase === "play" ? sh.local : (sh.buf.body(seat, now) ?? s.players[seat]);
  const moved = Math.hypot(at.x - mem.x, at.z - mem.z);
  mem.x = at.x;
  mem.z = at.z;
  if (moved < 1) mem.f += moved * 3.2;
  const dizzy = s.t < s.keeper.dizzyUntil;
  g.position.set(at.x, 0, at.z);
  g.rotation.set(0, at.yaw, dizzy ? Math.sin(now / 90) * 0.12 : 0);
  legs.forEach((l, i) => {
    if (l) l.rotation.x = Math.sin(mem.f + i * Math.PI) * 0.5 * Math.min(1, moved * 40);
  });
  if (arm) arm.rotation.x = s.t < s.keeper.coolUntil ? 1.5 : 0.5 + Math.sin(mem.f) * 0.15;
  if (stars) {
    stars.visible = dizzy;
    stars.rotation.y = now / 160;
  }
}

function Keeper({ shared }: { shared: Shared }) {
  const g = useRef<THREE.Group>(null);
  const legs = useRef<(THREE.Mesh | null)[]>([]);
  const arm = useRef<THREE.Group>(null);
  const stars = useRef<THREE.Group>(null);
  const mem = useRef({ x: 0, z: 0, f: 0 });
  useFrame(() => keeperFrame(g.current, legs.current, arm.current, stars.current, shared.current, mem.current));
  return (
    <group ref={g}>
      {[-0.17, 0.17].map((x, i) => (
        <mesh key={x} ref={(o) => { legs.current[i] = o; }} position={[x, 0.75, 0]} castShadow>
          <boxGeometry args={[0.2, 1.5, 0.24]} />
          <meshStandardMaterial color="#2b3140" roughness={0.9} />
        </mesh>
      ))}
      <mesh position={[0, 1.5, 0]} castShadow>
        <cylinderGeometry args={[0.32, 0.5, 1.2, 14]} />
        <meshStandardMaterial color="#3f6b52" roughness={0.85} />
      </mesh>
      {/* 가죽 앞치마 */}
      <mesh position={[0, 1.38, -0.33]} rotation={[0.13, 0, 0]}>
        <boxGeometry args={[0.52, 0.9, 0.06]} />
        <meshStandardMaterial color="#8a5a34" roughness={0.9} />
      </mesh>
      <mesh position={[0, 2.38, 0]} castShadow>
        <sphereGeometry args={[0.3, 20, 16]} />
        <meshStandardMaterial color="#e6b996" roughness={0.7} />
      </mesh>
      {/* 뽀글 흰머리 */}
      {[[-0.26, 2.44, 0.08], [0.26, 2.44, 0.08], [-0.14, 2.62, 0.12], [0.14, 2.62, 0.12], [0, 2.48, 0.25]].map((p, i) => (
        <mesh key={i} position={p as [number, number, number]}>
          <sphereGeometry args={[0.15, 10, 8]} />
          <meshStandardMaterial color="#f1f1ee" roughness={1} />
        </mesh>
      ))}
      {/* 짝짝이 돋보기 안경 */}
      {[[-0.12, 0.1], [0.12, 0.075]].map(([x, r]) => (
        <group key={x} position={[x, 2.42, -0.28]}>
          <mesh>
            <torusGeometry args={[r, 0.018, 8, 20]} />
            <meshStandardMaterial color="#d6a33a" metalness={0.8} roughness={0.3} />
          </mesh>
          <mesh position={[0, 0, -0.01]}>
            <sphereGeometry args={[r * 0.45, 10, 8]} />
            <meshStandardMaterial color="#20303a" />
          </mesh>
        </group>
      ))}
      <mesh position={[-0.42, 1.55, 0]} rotation={[0, 0, -0.2]} castShadow>
        <capsuleGeometry args={[0.09, 0.8, 4, 8]} />
        <meshStandardMaterial color="#3f6b52" roughness={0.85} />
      </mesh>
      {/* 큰 태엽 열쇠를 든 오른팔 */}
      <group ref={arm} position={[0.42, 1.95, 0]}>
        <mesh position={[0, -0.4, 0]} castShadow>
          <capsuleGeometry args={[0.09, 0.7, 4, 8]} />
          <meshStandardMaterial color="#3f6b52" roughness={0.85} />
        </mesh>
        <group position={[0, -0.9, -0.1]} rotation={[-0.4, 0, 0]}>
          <mesh>
            <cylinderGeometry args={[0.04, 0.04, 0.7, 10]} />
            <meshStandardMaterial color="#e2b64c" metalness={0.8} roughness={0.25} />
          </mesh>
          {[-0.13, 0.13].map((x) => (
            <mesh key={x} position={[x, -0.42, 0]}>
              <torusGeometry args={[0.12, 0.035, 8, 18]} />
              <meshStandardMaterial color="#e2b64c" metalness={0.8} roughness={0.25} />
            </mesh>
          ))}
        </group>
      </group>
      <group ref={stars} position={[0, 2.85, 0]} visible={false}>
        {[0, 1, 2, 3].map((i) => (
          <mesh key={i} position={[Math.cos((i * Math.PI) / 2) * 0.4, 0, Math.sin((i * Math.PI) / 2) * 0.4]}>
            <octahedronGeometry args={[0.08]} />
            <meshBasicMaterial color="#ffe066" />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/* ── 카메라 ── */

const look = new THREE.Vector3();
const want = new THREE.Vector3();

function blocked(x: number, y: number, z: number): boolean {
  return PROPS.some((o) => y < o.h + 0.2 && (o.r !== undefined ? Math.hypot(x - o.x, z - o.z) < o.r + 0.2 : Math.abs(x - o.x) < (o.hw ?? 0) + 0.2 && Math.abs(z - o.z) < (o.hd ?? 0) + 0.2));
}

function camFrame(cam: THREE.Camera, sh: SceneShared, dt: number, mem: { shake: number }) {
  const s = sh.buf.latest();
  if (!s) return;
  const b = sh.local;
  const me = s.players[sh.mySeat];
  if (!me) return;
  let x = b.x;
  let z = b.z;
  let h = sh.mySeat === s.keeper.seat ? 2.1 : 1.35;
  if (s.phase !== "play" || me.st !== "play") {
    // 관전: 남은 인형 뒤에서, 아무도 없으면 시계공
    const list = s.players.filter((p) => p.seat !== s.keeper.seat && p.st === "play").map((p) => p.seat);
    if (!list.includes(b.spectate)) b.spectate = list[0] ?? s.keeper.seat;
    const at = sh.buf.body(b.spectate, performance.now()) ?? s.players[b.spectate];
    x = at.x;
    z = at.z;
    h = 1.6;
  }
  const max = sh.mySeat === s.keeper.seat && s.phase === "play" ? 5 : 4.8;
  // 시계공은 키가 커서 앞의 인형을 가린다: 오른쪽 어깨 너머로 본다
  if (sh.mySeat === s.keeper.seat && s.phase === "play") {
    const side = { x: x + Math.cos(b.camYaw) * 0.95, z: z - Math.sin(b.camYaw) * 0.95 };
    collide(side, 0.3);
    x = side.x;
    z = side.z;
  }
  // 세로로 긴 폰에서는 더 넓게 본다
  const pc = cam as THREE.PerspectiveCamera;
  const fov = pc.aspect < 1 ? 74 : 58;
  if (pc.fov !== fov) {
    pc.fov = fov;
    pc.updateProjectionMatrix();
  }
  look.set(x, h, z);
  let d = 0.6;
  const cp = Math.cos(b.camPitch);
  for (let k = 0.8; k <= max; k += 0.2) {
    const cx = x + Math.sin(b.camYaw) * cp * k;
    const cz = z + Math.cos(b.camYaw) * cp * k;
    const cy = h + Math.sin(b.camPitch) * k;
    if (Math.abs(cx) > HALF_W - 0.25 || Math.abs(cz) > HALF_D - 0.25 || cy < 0.2 || blocked(cx, cy, cz)) break;
    d = k;
  }
  want.set(x + Math.sin(b.camYaw) * cp * d, h + Math.sin(b.camPitch) * d, z + Math.cos(b.camYaw) * cp * d);
  if (cam.position.distanceTo(want) > 8) cam.position.copy(want);
  else cam.position.lerp(want, 1 - Math.exp(-dt * 16));
  if (s.t < s.keeper.dizzyUntil && sh.mySeat === s.keeper.seat && !sh.calm) mem.shake = 0.07;
  else mem.shake *= 0.86;
  look.x += Math.sin(performance.now() / 55) * mem.shake;
  cam.lookAt(look);
}

function CameraRig({ shared }: { shared: Shared }) {
  const cam = useThree((st) => st.camera);
  const mem = useRef({ shake: 0 });
  useFrame((_, dt) => camFrame(cam, shared.current, Math.min(0.05, dt), mem.current));
  return null;
}

/* ── 단지 · 출구 · 나사 ── */

const NUTS = 60;
function thingsFrame(glow: (THREE.Group | null)[], lids: (THREE.Mesh | null)[], doors: (THREE.Group | null)[], nuts: THREE.InstancedMesh | null, sign: THREE.Sprite | null, icons: THREE.Texture[], crank: THREE.Group | null, sh: SceneShared, dt: number) {
  const s = sh.buf.latest();
  if (!s) return;
  const now = performance.now();
  const t = sh.buf.time(now);
  const keeper = sh.mySeat === s.keeper.seat;
  JARS.forEach((_, i) => {
    const g = glow[i];
    if (g) {
      g.visible = !keeper && s.jars.includes(i);
      g.rotation.y = now / 900;
      g.position.y = 1.75 + Math.sin(now / 400 + i) * 0.1;
    }
    const lid = lids[i];
    if (lid) {
      const open = s.opened.some((o) => o.j === i && t - o.at < 6000);
      lid.position.y += ((open ? 1.28 : 0.98) - lid.position.y) * Math.min(1, dt * 8);
      lid.rotation.z += ((open ? 0.7 : 0) - lid.rotation.z) * Math.min(1, dt * 8);
    }
  });
  doors.forEach((d) => {
    if (d) d.visible = s.doors;
  });
  const pt = planTime(t, s.bells);
  const { span } = spanAt(planFor(s.rs, s.options.crowd), pt);
  if (sign) {
    const map = icons[TUNES.indexOf(span.tune)];
    if (sign.material.map !== map) {
      sign.material.map = map;
      sign.material.needsUpdate = true;
    }
  }
  if (crank) crank.rotation.y = pt / 900;
  if (nuts) {
    for (let i = 0; i < NUTS; i++) {
      const n = s.nuts[s.nuts.length - 1 - i];
      if (!n) nuts.setMatrixAt(i, HIDDEN);
      else nuts.setMatrixAt(i, m.compose(v.set(n.x, 0.06, n.z), q.setFromEuler(e.set(Math.PI / 2, 0, n.id)), one));
    }
    nuts.instanceMatrix.needsUpdate = true;
  }
}

function Things({ shared }: { shared: Shared }) {
  const glow = useRef<(THREE.Group | null)[]>([]);
  const lids = useRef<(THREE.Mesh | null)[]>([]);
  const doors = useRef<(THREE.Group | null)[]>([]);
  const nuts = useRef<THREE.InstancedMesh>(null);
  const sign = useRef<THREE.Sprite>(null);
  const crank = useRef<THREE.Group>(null);
  const icons = useMemo(() => TUNES.map((k) => emojiTexture(TUNE_INFO[k].icon)), []);
  useEffect(() => () => icons.forEach((x) => x.dispose()), [icons]);
  useFrame((_, dt) => thingsFrame(glow.current, lids.current, doors.current, nuts.current, sign.current, icons, crank.current, shared.current, Math.min(0.05, dt)));
  return (
    <>
      {JARS.map((p, i) => (
        <group key={i} position={[p.x, 0, p.z]}>
          <mesh position={[0, 0.2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.42, 0.48, 0.4, 12]} />
            <meshStandardMaterial color="#7a4f2c" roughness={0.85} />
          </mesh>
          <mesh position={[0, 0.68, 0]}>
            <cylinderGeometry args={[0.28, 0.25, 0.56, 16]} />
            <meshStandardMaterial color="#cfeaf2" transparent opacity={0.35} roughness={0.1} depthWrite={false} />
          </mesh>
          {[[-0.08, 0.5, 0.05, "#f59e0b"], [0.1, 0.52, -0.04, "#f472b6"], [0, 0.62, 0.08, "#38bdf8"], [-0.02, 0.72, -0.06, "#a3e635"]].map(([x, y, z, c]) => (
            <mesh key={String(c)} position={[x as number, y as number, z as number]}>
              <octahedronGeometry args={[0.09]} />
              <meshStandardMaterial color={c as string} roughness={0.4} />
            </mesh>
          ))}
          <mesh ref={(o) => { lids.current[i] = o; }} position={[0, 0.98, 0]}>
            <cylinderGeometry args={[0.3, 0.3, 0.07, 16]} />
            <meshStandardMaterial color="#d6a33a" metalness={0.6} roughness={0.35} />
          </mesh>
          {/* 별사탕이 든 단지 (인형 눈에만 보인다) */}
          <group ref={(o) => { glow.current[i] = o; }} position={[0, 1.75, 0]} visible={false}>
            <mesh>
              <octahedronGeometry args={[0.24]} />
              <meshBasicMaterial color="#ffe14d" />
            </mesh>
            <mesh position={[0, -1.7, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[2.25, 2.4, 40]} />
              <meshBasicMaterial color="#ffe14d" transparent opacity={0.45} depthWrite={false} />
            </mesh>
            <mesh position={[0, 1.6, 0]}>
              <cylinderGeometry args={[0.05, 0.16, 3, 8, 1, true]} />
              <meshBasicMaterial color="#ffe98a" transparent opacity={0.35} depthWrite={false} side={THREE.DoubleSide} />
            </mesh>
          </group>
        </group>
      ))}
      {EXITS.map((p, i) => {
        const side = Math.sign(p.x);
        return (
          <group key={i} position={[side * (HALF_W - 0.04), 0, p.z]} rotation={[0, (-side * Math.PI) / 2, 0]}>
            <mesh position={[0, 0.85, 0]}>
              <boxGeometry args={[1.7, 1.7, 0.1]} />
              <meshStandardMaterial color="#6b4426" roughness={0.8} />
            </mesh>
            <mesh position={[0, 0.8, 0.06]}>
              <boxGeometry args={[1.25, 1.35, 0.06]} />
              <meshStandardMaterial color="#26211f" roughness={0.9} />
            </mesh>
            <group ref={(o) => { doors.current[i] = o; }} visible={false}>
              <mesh position={[0, 0.8, 0.1]}>
                <planeGeometry args={[1.25, 1.35]} />
                <meshBasicMaterial color="#9be7ff" />
              </mesh>
              <mesh position={[0, 0.03, 1.1]} rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[1.8, 2.4]} />
                <meshBasicMaterial color="#9be7ff" transparent opacity={0.35} depthWrite={false} />
              </mesh>
            </group>
          </group>
        );
      })}
      <instancedMesh ref={nuts} args={[undefined, undefined, NUTS]} frustumCulled={false}>
        <torusGeometry args={[0.12, 0.05, 6, 6]} />
        <meshStandardMaterial color="#b9c2c9" metalness={0.85} roughness={0.3} />
      </instancedMesh>
      <group ref={crank} position={[0, 1.5, 0]}>
        <mesh position={[0, 0.06, 0]}>
          <cylinderGeometry args={[1.35, 1.35, 0.12, 24]} />
          <meshStandardMaterial color="#e2b64c" metalness={0.7} roughness={0.35} />
        </mesh>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <mesh key={i} position={[Math.cos((i * Math.PI) / 3) * 1.05, 0.34, Math.sin((i * Math.PI) / 3) * 1.05]}>
            <coneGeometry args={[0.12, 0.45, 8]} />
            <meshStandardMaterial color={i % 2 ? "#f3d6b5" : "#c9443a"} roughness={0.5} />
          </mesh>
        ))}
      </group>
      <sprite ref={sign} position={[0, 2.5, 0]} scale={[0.95, 0.95, 1]}>
        <spriteMaterial map={icons[0]} transparent />
      </sprite>
    </>
  );
}

/* ── 가게 ── */

function PropMesh({ p }: { p: Prop }) {
  const mat = <meshStandardMaterial color={p.color} roughness={0.6} />;
  const w = (p.hw ?? 1) * 2;
  const d = (p.hd ?? 1) * 2;
  if (p.kind === "musicbox")
    return (
      <mesh position={[0, p.h / 2, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[1.8, 1.9, p.h, 24]} />
        {mat}
      </mesh>
    );
  if (p.kind === "ball" || p.kind === "yarn")
    return (
      <group position={[0, p.r ?? 1, 0]}>
        <mesh castShadow>
          <sphereGeometry args={[p.r, 24, 18]} />
          {mat}
        </mesh>
        {[0, 1.05, 2.1].map((a) => (
          <mesh key={a} rotation={[p.kind === "yarn" ? 0.6 : 0, a, p.kind === "yarn" ? a : 0]}>
            <torusGeometry args={[(p.r ?? 1) * 1.005, p.kind === "yarn" ? 0.05 : 0.07, 6, 36]} />
            <meshStandardMaterial color={p.kind === "yarn" ? "#f0a7c4" : "#fff4d6"} roughness={0.8} />
          </mesh>
        ))}
      </group>
    );
  if (p.kind === "drum")
    return (
      <group>
        <mesh position={[0, p.h / 2, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[p.r, p.r, p.h, 24]} />
          {mat}
        </mesh>
        {[0.08, p.h - 0.04].map((y) => (
          <mesh key={y} position={[0, y, 0]}>
            <cylinderGeometry args={[(p.r ?? 1) + 0.05, (p.r ?? 1) + 0.05, 0.14, 24]} />
            <meshStandardMaterial color="#f4e3bd" roughness={0.8} />
          </mesh>
        ))}
      </group>
    );
  if (p.kind === "blocks")
    return (
      <group>
        {[[-w / 4, 0.6, "#e2574c"], [w / 4, 0.6, "#f2b134"], [0, 1.8, "#3f8fd6"]].map(([x, y, c], i) => (
          <mesh key={i} position={[x as number, y as number, 0]} rotation={[0, i === 2 ? 0.25 : 0, 0]} castShadow receiveShadow>
            <boxGeometry args={[w / 2 - 0.05, 1.18, Math.min(d, 1.8)]} />
            <meshStandardMaterial color={c as string} roughness={0.55} />
          </mesh>
        ))}
      </group>
    );
  if (p.kind === "train")
    return (
      <group>
        {[-2, 0, 2].map((x, i) => (
          <group key={x} position={[x, 0, 0]}>
            <mesh position={[0, 0.72, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.7, i === 0 ? 1.3 : 0.9, 1.2]} />
              <meshStandardMaterial color={["#2f7d5b", "#d9584a", "#3d8fb8"][i]} roughness={0.5} />
            </mesh>
            {[-0.5, 0.5].map((wx) => (
              <mesh key={wx} position={[wx, 0.25, 0]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.25, 0.25, 1.4, 14]} />
                <meshStandardMaterial color="#2c2a2a" roughness={0.7} />
              </mesh>
            ))}
          </group>
        ))}
        <mesh position={[-2.4, 1.6, 0]}>
          <cylinderGeometry args={[0.24, 0.16, 0.6, 12]} />
          <meshStandardMaterial color="#e2b64c" metalness={0.6} roughness={0.4} />
        </mesh>
      </group>
    );
  if (p.kind === "books")
    return (
      <group>
        {[["#6d4bb3", 0.2], ["#c98f2d", 0.6], ["#2f7d8b", 1]].map(([c, y], i) => (
          <mesh key={i} position={[i * 0.12 - 0.12, y as number, 0]} rotation={[0, (i - 1) * 0.07, 0]} castShadow receiveShadow>
            <boxGeometry args={[w - 0.3, 0.38, d - 0.1]} />
            <meshStandardMaterial color={c as string} roughness={0.8} />
          </mesh>
        ))}
      </group>
    );
  // 인형의 집
  return (
    <group>
      <mesh position={[0, 1, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, 2, d]} />
        {mat}
      </mesh>
      <mesh position={[0, 2.5, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
        <coneGeometry args={[w * 0.68, 1.1, 4]} />
        <meshStandardMaterial color="#7b4a8e" roughness={0.7} />
      </mesh>
      {[-1.1, 1.1].map((x) => (
        <mesh key={x} position={[x, 1.2, d / 2 + 0.01]}>
          <planeGeometry args={[0.7, 0.8]} />
          <meshBasicMaterial color="#ffd98a" />
        </mesh>
      ))}
      <mesh position={[0, 0.6, d / 2 + 0.01]}>
        <planeGeometry args={[0.7, 1.2]} />
        <meshStandardMaterial color="#6b4426" />
      </mesh>
    </group>
  );
}

const WALL_H = 6;
function Shop({ high }: { high: boolean }) {
  const floor = useMemo(() => floorTexture(), []);
  const wall = useMemo(() => wallTexture(), []);
  useEffect(() => () => {
    floor.dispose();
    wall.dispose();
  }, [floor, wall]);
  const walls: [number, number, number, number][] = [
    [0, -HALF_D, HALF_W * 2, 0],
    [0, HALF_D, HALF_W * 2, Math.PI],
    [-HALF_W, 0, HALF_D * 2, Math.PI / 2],
    [HALF_W, 0, HALF_D * 2, -Math.PI / 2],
  ];
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[HALF_W * 2, HALF_D * 2]} />
        <meshStandardMaterial map={floor} roughness={0.75} />
      </mesh>
      <mesh position={[0, 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <ringGeometry args={[1.8, 4.4, 48]} />
        <meshStandardMaterial color="#7d3340" roughness={1} />
      </mesh>
      {walls.map(([x, z, w, r], i) => (
        <group key={i} position={[x, 0, z]} rotation={[0, r, 0]}>
          <mesh position={[0, WALL_H / 2, 0]}>
            <planeGeometry args={[w, WALL_H]} />
            <meshStandardMaterial map={wall} roughness={0.95} />
          </mesh>
          <mesh position={[0, 0.3, 0.05]}>
            <boxGeometry args={[w, 0.6, 0.1]} />
            <meshStandardMaterial color="#5b3a22" roughness={0.8} />
          </mesh>
          {/* 높은 선반과 상자들 */}
          <mesh position={[0, 3.4, 0.35]}>
            <boxGeometry args={[w * 0.8, 0.14, 0.7]} />
            <meshStandardMaterial color="#6b4426" roughness={0.8} />
          </mesh>
          {Array.from({ length: Math.floor(w / 3.2) }, (_, k) => (
            <mesh key={k} position={[-w * 0.36 + k * 2.6, 3.47 + 0.35 + (k % 3) * 0.12, 0.35]}>
              <boxGeometry args={[0.9 + (k % 2) * 0.4, 0.7 + (k % 3) * 0.24, 0.5]} />
              <meshStandardMaterial color={["#d9584a", "#3d8fb8", "#e0a52e", "#6aa364", "#b06fb8"][(k + i) % 5]} roughness={0.7} />
            </mesh>
          ))}
        </group>
      ))}
      {/* 달이 보이는 창 */}
      <group position={[-5, 4.9, -HALF_D + 0.08]}>
        <mesh>
          <planeGeometry args={[3.2, 1.7]} />
          <meshBasicMaterial color="#14284a" />
        </mesh>
        <mesh position={[0.8, 0.2, 0.01]}>
          <circleGeometry args={[0.42, 24]} />
          <meshBasicMaterial color="#fff2c4" />
        </mesh>
      </group>
      {PROPS.map((p, i) => (
        <group key={i} position={[p.x, 0, p.z]}>
          <PropMesh p={p} />
        </group>
      ))}
      <hemisphereLight args={["#ffe7c0", "#4a3a4a", 1.15]} />
      <directionalLight position={[7, 13, 6]} intensity={1.7} color="#ffe2b0" castShadow={high} shadow-mapSize={[2048, 2048]} shadow-camera-left={-17} shadow-camera-right={17} shadow-camera-top={14} shadow-camera-bottom={-14} shadow-camera-far={34} shadow-bias={-0.0006} />
      <pointLight position={[0, 4, 0]} intensity={26} distance={13} color="#ffc56b" />
    </>
  );
}

export default function ShopScene({ shared, names, quality }: { shared: Shared; names: Record<number, string>; quality: "high" | "low" }) {
  const high = quality === "high";
  return (
    <Canvas onCreated={fastShaders} shadows={high} dpr={high ? [1, 1.75] : [0.75, 1.1]} gl={{ antialias: true, powerPreference: "high-performance" }} camera={{ fov: 58, near: 0.1, far: 60, position: [0, 6, 10] }} style={{ touchAction: "none", background: "#1b2430" }}>
      <color attach="background" args={["#1b2430"]} />
      <Shop high={high} />
      <Things shared={shared} />
      <Crowd shared={shared} names={names} high={high} />
      <Keeper shared={shared} />
      <CameraRig shared={shared} />
    </Canvas>
  );
}
