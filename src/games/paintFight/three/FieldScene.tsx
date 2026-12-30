"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, type MutableRefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { resolveLook } from "@/games/shared/three/SeatedPerson";
import { roomCharacterOf, useRoomCharacters } from "@/lib/character/roomCharacters";
import { AdaptiveResolution, StudioEnvironment } from "@/games/shared/three/sceneFx";
import { fastShaders } from "@/games/shared/three/glSetup";
import { applyCameraKick } from "@/games/shared/impact";
import { BASE_R, RAIN, SPEED_OWN, TEAM_COLORS, teamOf, type Weapon } from "../data";
import { arenaOf, baseOf, type Arena } from "../arena";
import { ballPos, isOut, rainPos, type Ball } from "../sim";
import { flipOf, flying, tickLocal, type SceneShared } from "../stage";
import PaintFloor from "./PaintFloor";
import Painter, { type PainterFrame } from "./Painter";

/**
 * 물감 총싸움 3D 무대 (룰북 §8): 새하얀 마당이 물감으로 덮인다. 바닥은 PaintFloor, 사람은 Painter,
 * 여기는 벽·날아가는 물감·벽에 튄 얼룩·물방울·먹구름·카메라. 이름표는 DOM(보드)이 그리고 좌표만 옮긴다.
 * 판이 끝나면 카메라가 위로 올라가 마당 전체를 보여 준다.
 */

const C3 = TEAM_COLORS.map((c) => new THREE.Color(c));
const v3 = new THREE.Vector3();
const m4 = new THREE.Matrix4();
const q4 = new THREE.Quaternion();
const s3 = new THREE.Vector3();
const FWD = new THREE.Vector3(0, 0, 1);

function upload(im: THREE.InstancedMesh, n: number) {
  im.count = n;
  if (n === 0) return;
  im.instanceMatrix.clearUpdateRanges();
  im.instanceMatrix.addUpdateRange(0, n * 16);
  im.instanceMatrix.needsUpdate = true;
  if (im.instanceColor) {
    im.instanceColor.clearUpdateRanges();
    im.instanceColor.addUpdateRange(0, n * 3);
    im.instanceColor.needsUpdate = true;
  }
}

/* ── 마당: 벽 · 울타리 · 출발 자리 · 바깥 풍경 ───────────────────────── */

function Blocks({ arena, high }: { arena: Arena; high: boolean }) {
  return (
    <group>
      {arena.boxes.map((b, i) => (
        <group key={i} position={[b.x, 0, b.z]}>
          <mesh position-y={b.h / 2} castShadow={high} receiveShadow={high}>
            <boxGeometry args={[b.w * 2, b.h, b.d * 2]} />
            <meshStandardMaterial color={b.h > 1.2 ? "#e9e2f3" : "#dff0ea"} roughness={0.75} />
          </mesh>
          <mesh position-y={b.h + 0.04} castShadow={high}>
            <boxGeometry args={[b.w * 2 + 0.14, 0.09, b.d * 2 + 0.14]} />
            <meshStandardMaterial color={b.h > 1.2 ? "#b7a4d8" : "#8ed0bb"} roughness={0.6} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function Surround({ arena, high }: { arena: Arena; high: boolean }) {
  const { hw, hl } = arena;
  const towers = useMemo(
    () =>
      Array.from({ length: high ? 26 : 14 }, (_, i) => {
        const a = (i / (high ? 26 : 14)) * Math.PI * 2 + 0.12;
        const r = 34 + ((i * 37) % 11) * 1.7;
        return { x: Math.cos(a) * (r + hw), z: Math.sin(a) * (r + hl * 0.6), w: 4 + ((i * 13) % 5), h: 6 + ((i * 29) % 13), c: ["#f7d9c4", "#cfe3f5", "#e3dbf3", "#d5eedd", "#fbeec2"][i % 5] };
      }),
    [hw, hl, high],
  );
  const flags = useMemo(() => {
    const out: { x: number; z: number; y: number; c: string; r: number }[] = [];
    for (const side of [-1, 1])
      for (let i = 0; i <= 22; i++) {
        const k = i / 22;
        const sag = Math.abs(((k * 4) % 1) - 0.5);
        out.push({ x: side * (hw + 0.45), z: -hl + k * hl * 2, y: 2.05 + sag * 0.6, c: TEAM_COLORS[i % 2], r: Math.PI / 2 });
      }
    return out;
  }, [hw, hl]);
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.06}>
        <circleGeometry args={[130, 48]} />
        <meshStandardMaterial color="#c4dcb4" roughness={1} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.03}>
        <planeGeometry args={[hw * 2 + 5, hl * 2 + 5]} />
        <meshStandardMaterial color="#d9d4c8" roughness={0.95} />
      </mesh>
      {[
        [0, hl + 0.16, hw * 2 + 0.64, 0.32],
        [0, -hl - 0.16, hw * 2 + 0.64, 0.32],
        [hw + 0.16, 0, 0.32, hl * 2],
        [-hw - 0.16, 0, 0.32, hl * 2],
      ].map(([x, z, w, d], i) => (
        <mesh key={i} position={[x, 0.3, z]} castShadow={high} receiveShadow={high}>
          <boxGeometry args={[w, 0.6, d]} />
          <meshStandardMaterial color="#fbfaf6" roughness={0.7} />
        </mesh>
      ))}
      {[-1, 1].flatMap((sx) =>
        [-1, -0.5, 0, 0.5, 1].map((k) => (
          <mesh key={`${sx}${k}`} position={[sx * (hw + 0.45), 1.35, k * hl]}>
            <cylinderGeometry args={[0.05, 0.05, 2.7, 6]} />
            <meshStandardMaterial color="#e7dcc7" />
          </mesh>
        )),
      )}
      {flags.map((f, i) => (
        <mesh key={i} position={[f.x, f.y, f.z]} rotation={[Math.PI, f.r, 0]}>
          <circleGeometry args={[0.24, 3, -Math.PI / 6]} />
          <meshBasicMaterial color={f.c} side={THREE.DoubleSide} />
        </mesh>
      ))}
      {towers.map((t, i) => (
        <group key={i} position={[t.x, 0, t.z]}>
          <mesh position-y={t.h / 2}>
            <boxGeometry args={[t.w, t.h, t.w * 0.7]} />
            <meshStandardMaterial color={t.c} roughness={0.9} />
          </mesh>
          <mesh position-y={t.h + 0.2}>
            <boxGeometry args={[t.w + 0.5, 0.4, t.w * 0.7 + 0.5]} />
            <meshStandardMaterial color="#ffffff" roughness={0.9} />
          </mesh>
        </group>
      ))}
      {[0, 1].map((team) => {
        const b = baseOf(arena, team);
        return (
          <group key={team} position={[b.x, 0.012, b.z]}>
            <mesh rotation-x={-Math.PI / 2}>
              <ringGeometry args={[BASE_R - 0.16, BASE_R + 0.06, 48]} />
              <meshBasicMaterial color="#ffffff" transparent opacity={0.9} depthWrite={false} />
            </mesh>
            {/* 팀 모양 */}
            <mesh rotation={[-Math.PI / 2, 0, team === 1 ? -Math.PI / 2 : 0]} position-y={0.004}>
              <circleGeometry args={[0.8, team === 1 ? 3 : 32]} />
              <meshBasicMaterial color="#ffffff" transparent opacity={0.5} depthWrite={false} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/* ── 날아가는 물감 + 벽 얼룩 + 물방울 ───────────────────────────────── */

const MAX_BALLS = 260;
const MAX_STAIN = 150;
const MAX_DROPS = 420;

function stainTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  const blob = (x: number, y: number, r: number) => {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  };
  blob(64, 52, 30);
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4;
    const r = 26 + ((i * 7) % 5) * 5;
    blob(64 + Math.cos(a) * r, 52 + Math.sin(a) * r * 0.85, 5 + ((i * 5) % 4) * 2.4);
  }
  // 흘러내린 줄
  for (const [x, l] of [[46, 40], [64, 58], [80, 34]]) {
    g.fillRect(x - 4, 52, 8, l);
    blob(x, 52 + l, 5.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Drop {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  at: number;
  life: number;
  s: number;
  team: number;
}
interface FxState {
  live: Map<number, Ball>;
  drops: Drop[];
  stains: number;
  rings: { x: number; z: number; at: number; r: number; team: number }[];
}

function burst(st: FxState, x: number, y: number, z: number, team: number, n: number, pow: number, now: number) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = (0.6 + Math.random() * 2.6) * pow;
    st.drops.push({ x, y: Math.max(0.08, y), z, vx: Math.cos(a) * sp, vy: (1.4 + Math.random() * 3.2) * Math.sqrt(pow), vz: Math.sin(a) * sp, at: now, life: 380 + Math.random() * 380, s: 0.045 + Math.random() * 0.075 * Math.sqrt(pow), team });
  }
  if (st.drops.length > MAX_DROPS) st.drops.splice(0, st.drops.length - MAX_DROPS);
}

/** 벽에 맞은 물감 자국: 맞은 면을 찾아 붙인다 */
function stick(st: FxState, im: THREE.InstancedMesh, a: Arena, b: Ball, team: number) {
  const p = ballPos(b, b.t1);
  let nx = 0;
  let nz = 0;
  let x = p.x;
  let z = p.z;
  const box = a.boxes.find((o) => Math.abs(p.x - o.x) < o.w + 0.2 && Math.abs(p.z - o.z) < o.d + 0.2);
  if (box) {
    const ox = box.w - Math.abs(p.x - box.x);
    const oz = box.d - Math.abs(p.z - box.z);
    // 날아온 쪽 면 가운데 더 가까운 면
    if (ox < oz) {
      nx = Math.sign(p.x - box.x) || 1;
      x = box.x + nx * (box.w + 0.012);
    } else {
      nz = Math.sign(p.z - box.z) || 1;
      z = box.z + nz * (box.d + 0.012);
    }
  } else return;
  const i = st.stains++ % MAX_STAIN;
  const s = 0.5 + (b.id % 5 < 0 ? -(b.id % 5) : b.id % 5) * 0.08;
  q4.setFromUnitVectors(FWD, v3.set(nx, 0, nz));
  m4.compose(v3.set(x + nx * i * 0.00004, Math.min(box.h - 0.22, Math.max(0.3, p.y)), z + nz * i * 0.00004), q4, s3.set(s, s, 1));
  im.setMatrixAt(i, m4);
  im.setColorAt(i, C3[team]);
  im.count = Math.min(MAX_STAIN, st.stains);
  im.instanceMatrix.needsUpdate = true;
  if (im.instanceColor) im.instanceColor.needsUpdate = true;
}

function paintFrame(sh: SceneShared, a: Arena, st: FxState, R: { balls: THREE.InstancedMesh; drops: THREE.InstancedMesh; stains: THREE.InstancedMesh; shadow: THREE.InstancedMesh; rings: THREE.InstancedMesh }, low: boolean) {
  const now = performance.now();
  const snap = sh.buf.latest();
  if (!snap) return;
  let n = 0;
  let sn = 0;
  const alive = new Set<number>();
  for (const { b, t } of flying(sh, now)) {
    if (n >= MAX_BALLS) break;
    alive.add(b.id);
    if (!st.live.has(b.id)) st.live.set(b.id, b);
    const p = ballPos(b, t);
    const dt = (t - b.t0) / 1000;
    v3.set(b.vx, b.vy - 16 * dt, b.vz);
    const sp = v3.length();
    q4.setFromUnitVectors(FWD, v3.normalize());
    const team = teamOf(b.seat);
    const r = b.kind === 2 ? 0.27 : b.kind === 1 ? 0.17 : 0.115;
    const long = b.kind === 2 ? 1 : Math.min(2.4, 1 + sp * 0.055);
    m4.compose(s3.set(p.x, Math.max(0.06, p.y), p.z), q4, v3.set(r, r, r * long));
    R.balls.setMatrixAt(n, m4);
    R.balls.setColorAt(n, C3[team]);
    n++;
    m4.makeScale(r * 1.2, 1, r * 1.2).setPosition(p.x, 0.018, p.z);
    R.shadow.setMatrixAt(sn++, m4);
  }
  upload(R.balls, n);
  upload(R.shadow, sn);
  // 사라진 물감: 다 날아갔으면 닿은 자리에, 일찍 사라졌으면(맞음) 이벤트가 따로 그린다
  for (const [id, b] of st.live) {
    if (alive.has(id)) continue;
    st.live.delete(id);
    const t = b.seat === sh.mySeat ? sh.buf.simLive(now) : sh.buf.simNow(now);
    if (t < b.t1 - 30 || b.kind === 2) continue;
    const p = ballPos(b, b.t1);
    const team = teamOf(b.seat);
    burst(st, p.x, p.y, p.z, team, low ? 2 : b.kind === 1 ? 6 : 4, 0.6, now);
    if (b.end === 1) stick(st, R.stains, a, b, team);
  }
  for (const f of sh.bursts) {
    burst(st, f.x, f.y, f.z, f.team, low ? Math.ceil(f.n / 2) : f.n, f.pow, now);
    if (f.ring) st.rings.push({ x: f.x, z: f.z, at: now, r: f.ring, team: f.team });
  }
  sh.bursts.length = 0;
  // 미끄러지는 사람 옆으로 튀는 물방울
  if (snap.phase === "fight")
    for (const p of snap.players) {
      const mine = p.seat === sh.mySeat;
      if (!(mine ? sh.local.body.slide : p.slide) || isOut(p, snap.t) || Math.random() > (low ? 0.25 : 0.55)) continue;
      const q = mine ? sh.local.body : sh.buf.body(p.seat, now);
      if (q && Math.hypot(p.vx, p.vz) > 2) burst(st, q.x, 0.1, q.z, p.team, 1, 0.75, now);
    }
  let k = 0;
  st.drops = st.drops.filter((d) => now - d.at < d.life);
  for (const d of st.drops) {
    const t = (now - d.at) / 1000;
    const u = 1 - (now - d.at) / d.life;
    const y = d.y + d.vy * t - 8 * t * t;
    const s = d.s * (0.35 + 0.65 * u);
    m4.makeScale(s, y < 0.03 ? s * 0.3 : s, s).setPosition(d.x + d.vx * t, Math.max(0.03, y), d.z + d.vz * t);
    R.drops.setMatrixAt(k, m4);
    R.drops.setColorAt(k++, C3[d.team]);
  }
  upload(R.drops, k);
  st.rings = st.rings.filter((r) => now - r.at < 420);
  let g = 0;
  for (const r of st.rings) {
    if (g >= 12) break;
    const u = (now - r.at) / 420;
    const s = r.r * (0.3 + 0.8 * Math.sqrt(u));
    m4.makeScale(s, Math.max(0.01, 1 - u), s).setPosition(r.x, 0.05, r.z);
    R.rings.setMatrixAt(g, m4);
    R.rings.setColorAt(g++, C3[r.team]);
  }
  upload(R.rings, g);
}

function FlyingPaint({ shared, arena, low }: { shared: MutableRefObject<SceneShared>; arena: Arena; low: boolean }) {
  const balls = useRef<THREE.InstancedMesh>(null);
  const drops = useRef<THREE.InstancedMesh>(null);
  const stains = useRef<THREE.InstancedMesh>(null);
  const shadow = useRef<THREE.InstancedMesh>(null);
  const rings = useRef<THREE.InstancedMesh>(null);
  const st = useRef<FxState>({ live: new Map(), drops: [], stains: 0, rings: [] });
  const tex = useMemo(() => stainTexture(), []);
  useEffect(() => () => tex.dispose(), [tex]);
  useLayoutEffect(() => {
    // 색 버퍼를 미리 만들어 첫 발에 셰이더를 다시 짜지 않게. 새 마당이면 벽 얼룩을 지운다
    for (const r of [balls, drops, stains, rings]) {
      r.current?.setColorAt(0, C3[0]);
      if (r.current) r.current.count = 0;
    }
    if (shadow.current) shadow.current.count = 0;
    st.current.stains = 0;
  }, [arena]);
  useFrame(() => {
    if (balls.current && drops.current && stains.current && shadow.current && rings.current) paintFrame(shared.current, arena, st.current, { balls: balls.current, drops: drops.current, stains: stains.current, shadow: shadow.current, rings: rings.current }, low);
  });
  return (
    <group>
      <instancedMesh ref={balls} args={[undefined, undefined, MAX_BALLS]} frustumCulled={false}>
        <sphereGeometry args={[1, 12, 9]} />
        <meshStandardMaterial roughness={0.12} emissive="#ffffff" emissiveIntensity={0.06} />
      </instancedMesh>
      <instancedMesh ref={shadow} args={[undefined, undefined, MAX_BALLS]} frustumCulled={false}>
        <cylinderGeometry args={[1, 1, 0.004, 10]} />
        <meshBasicMaterial color="#0f172a" transparent opacity={0.28} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={drops} args={[undefined, undefined, MAX_DROPS]} frustumCulled={false}>
        <sphereGeometry args={[1, 7, 5]} />
        <meshStandardMaterial roughness={0.15} />
      </instancedMesh>
      <instancedMesh ref={stains} args={[undefined, undefined, MAX_STAIN]} frustumCulled={false}>
        <planeGeometry args={[1, 1]} />
        <meshStandardMaterial map={tex} transparent alphaTest={0.35} roughness={0.2} polygonOffset polygonOffsetFactor={-2} />
      </instancedMesh>
      <instancedMesh ref={rings} args={[undefined, undefined, 12]} frustumCulled={false}>
        <cylinderGeometry args={[1, 1.06, 0.55, 36, 1, true]} />
        <meshBasicMaterial transparent opacity={0.5} side={THREE.DoubleSide} depthWrite={false} />
      </instancedMesh>
    </group>
  );
}

/* ── 먹구름 ─────────────────────────────────────────────────────────── */

const RAIN_LINES = 46;
const PUFFS: [number, number, number, number][] = [
  [0, 0, 0, 1.15],
  [1.05, -0.08, 0.2, 0.85],
  [-1.1, -0.05, -0.1, 0.9],
  [0.35, 0.1, 0.85, 0.8],
  [-0.4, 0.05, -0.85, 0.85],
  [0.2, 0.5, 0, 0.8],
];

function rainFrame(g: THREE.Group, sh: SceneShared, t: number) {
  const snap = sh.buf.latest();
  const now = performance.now();
  const at = sh.buf.simNow(now);
  g.children.forEach((c, i) => {
    const r = snap?.rains[i];
    c.visible = !!r;
    if (!r) return;
    const p = rainPos(r, at);
    const grow = Math.max(0.05, Math.min(1, (at - r.t0 + 500) / 450)) * Math.max(0.05, Math.min(1, (r.until - at) / 400));
    c.position.set(p.x, 0, p.z);
    const cloud = c.children[0];
    cloud.position.y = 3.7 + Math.sin(t * 1.7) * 0.08;
    cloud.scale.setScalar(grow * 0.8);
    for (const m of cloud.children) ((m as THREE.Mesh).material as THREE.MeshStandardMaterial).color.copy(C3[r.team]).lerp(new THREE.Color("#8b93a7"), 0.35);
    const im = c.children[1] as THREE.InstancedMesh;
    im.visible = at >= r.t0;
    for (let k = 0; k < RAIN_LINES; k++) {
      const a = k * 2.399963;
      const d = Math.sqrt((k + 0.5) / RAIN_LINES) * RAIN.r * 0.95;
      const y = 3.9 - (((t * 7.5 + k * 0.618) % 1) + 0) * 3.9;
      m4.makeScale(0.035, 0.3, 0.035).setPosition(Math.cos(a) * d, y, Math.sin(a) * d);
      im.setMatrixAt(k, m4);
    }
    im.instanceMatrix.needsUpdate = true;
    (im.material as THREE.MeshBasicMaterial).color.copy(C3[r.team]);
    const ring = c.children[2] as THREE.Mesh;
    (ring.material as THREE.MeshBasicMaterial).color.copy(C3[r.team]);
  });
}

function Clouds({ shared }: { shared: MutableRefObject<SceneShared> }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (g.current) rainFrame(g.current, shared.current, clock.elapsedTime);
  });
  return (
    <group ref={g}>
      {[0, 1, 2, 3].map((i) => (
        <group key={i} visible={false}>
          <group>
            {PUFFS.map(([x, y, z, r], k) => (
              <mesh key={k} position={[x, y, z]}>
                <sphereGeometry args={[r, 14, 10]} />
                <meshStandardMaterial roughness={0.9} transparent opacity={0.4} depthWrite={false} />
              </mesh>
            ))}
          </group>
          <instancedMesh args={[undefined, undefined, RAIN_LINES]} frustumCulled={false}>
            <cylinderGeometry args={[1, 1, 1, 5]} />
            <meshBasicMaterial transparent opacity={0.85} />
          </instancedMesh>
          <mesh rotation-x={-Math.PI / 2} position-y={0.03}>
            <ringGeometry args={[RAIN.r - 0.1, RAIN.r, 44]} />
            <meshBasicMaterial transparent opacity={0.85} depthWrite={false} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/* ── 사람 ───────────────────────────────────────────────────────────── */

const PersonSlot = memo(function PersonSlot({ seat, name, weapon, shared, lowDetail, mine }: { seat: number; name: string; weapon: Weapon; shared: MutableRefObject<SceneShared>; lowDetail: boolean; mine: boolean }) {
  const chars = useRoomCharacters((st) => st.byName);
  const look = useMemo(() => resolveLook(seat, ["none"], roomCharacterOf(chars, name)), [seat, chars, name]);
  const frame = useRef<PainterFrame>({ x: 0, z: 0, face: 0, mode: "idle", speed: 0, back: 1, visible: false, fire: false, since: 9, ink: 100, wet: 0, safe: false });
  const read = () => {
    const sh = shared.current;
    const s = sh.buf.latest();
    const p = s?.players[seat];
    const f = frame.current;
    const now = performance.now();
    const own = seat === sh.mySeat && s?.phase !== "gameOver" && s?.phase !== "roundEnd" && !p?.away;
    const pose = own ? sh.local.body : sh.buf.body(seat, now);
    if (!s || !p || !pose || (s.phase === "fight" && isOut(p, s.t))) {
      f.visible = false;
      return f;
    }
    const t = own ? sh.buf.simLive(now) : sh.buf.simNow(now);
    const vx = own ? sh.local.body.vx : p.vx;
    const vz = own ? sh.local.body.vz : p.vz;
    const sp = Math.hypot(vx, vz);
    f.visible = true;
    f.x = pose.x;
    f.z = pose.z;
    f.face = pose.face;
    f.speed = Math.min(1, sp / SPEED_OWN);
    f.back = sp > 0.3 ? (vx * Math.cos(pose.face) + vz * Math.sin(pose.face)) / sp : 1;
    f.fire = s.phase === "fight" && (own ? sh.ctl.fire : p.fire) && p.ink > 1;
    f.since = p.lastFireAt > 0 ? Math.max(0, (t - p.lastFireAt) / 1000) : 9;
    f.ink = p.ink;
    f.wet = s.phase === "fight" ? 1 - p.hp / 100 : 0;
    f.safe = s.phase === "fight" && s.t < p.safeUntil;
    if (s.phase === "gameOver") f.mode = s.ranks?.[seat] === 1 ? "cheer" : "sad";
    else if (s.phase === "roundEnd") {
      const w = s.history[s.history.length - 1]?.winner;
      f.mode = w === p.team ? "cheer" : w === -1 ? "idle" : "sad";
    } else if (own ? sh.local.body.slide : p.slide) f.mode = "slide";
    else if (p.hurtAt > 0 && s.t - p.hurtAt < 220) f.mode = "hit";
    else f.mode = sp > 0.4 ? "run" : "idle";
    return f;
  };
  const team = teamOf(seat);
  return <Painter look={look} seed={seat * 17 + 5} team={team} weapon={weapon} teamColor={TEAM_COLORS[team]} enemyColor={TEAM_COLORS[1 - team]} mine={mine} lowDetail={lowDetail} read={read} />;
});

/* ── 카메라 + 조준 + 이름표 ─────────────────────────────────────────── */

const ray = new THREE.Raycaster();
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hitP = new THREE.Vector3();
const eye = new THREE.Vector3();
const look3 = new THREE.Vector3();
const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const ndc = new THREE.Vector2();
type Rig = { x: number; z: number; mix: number; init: boolean };

function rigFrame(camera: THREE.PerspectiveCamera, size: { width: number; height: number }, dtRaw: number, sh: SceneShared, st: Rig, arena: Arena) {
  const dt = Math.min(dtRaw, 0.05);
  const now = performance.now();
  tickLocal(sh, now);
  const s = sh.buf.latest();
  if (!s) return;
  const flip = flipOf(sh.mySeat);
  const portrait = size.width / Math.max(1, size.height) < 0.9;
  const reveal = s.phase === "roundEnd" || s.phase === "gameOver";
  const b = sh.local.body;
  // 흠뻑 젖어 쉬는 동안은 출발 자리 쪽을 미리 보여 준다
  const me = s.players[sh.mySeat];
  const out = !!me && isOut(me, s.t) && s.phase === "fight";
  const tx = b.x * 0.92;
  const tz = out && me.outUntil - s.t < 1300 ? baseOf(arena, me.team).z : b.z;
  const k = st.init ? 1 - Math.exp(-dt * (out ? 3 : 11)) : 1;
  st.x += (tx - st.x) * k;
  st.z += (tz - st.z) * k;
  st.mix = st.init ? st.mix + ((reveal ? 1 : 0) - st.mix) * (1 - Math.exp(-dt * 2.6)) : 0;
  st.init = true;
  const h = portrait ? 12.5 : 9.2;
  const back = portrait ? 8.2 : 7.4;
  const ahead = portrait ? 2.7 : 2.3;
  sh.shake = Math.max(0, sh.shake - dt * 2.6);
  const j = sh.shake;
  eye.set(st.x + Math.sin(now * 0.09) * 0.12 * j, h + Math.cos(now * 0.11) * 0.1 * j, st.z + flip * back);
  camera.position.copy(eye);
  camera.up.set(0, 1, 0);
  camera.lookAt(st.x, 0.4, st.z - flip * ahead);
  if (st.mix > 0.002) {
    // 결과: 마당 전체를 위에서. 가로 화면이면 긴 쪽을 가로로 눕힌다
    qa.copy(camera.quaternion);
    const aspect = size.width / Math.max(1, size.height);
    const wide = aspect > 1;
    const half = Math.tan((camera.fov * Math.PI) / 360);
    const needV = (wide ? arena.hw : arena.hl) + 1.6;
    const needH = (wide ? arena.hl : arena.hw) + 1.2;
    // 아래쪽에 결과 판이 놓이므로 마당은 그 위에 다 보이게 조금 물러나 위로 올린다
    const panel = Math.min(0.4, 165 / Math.max(1, size.height));
    const H = Math.max(needV / half / (1 - panel), needH / (half * aspect));
    const up = H * half * panel;
    look3.set(wide ? flip * up : 0, H, wide ? 0 : flip * up);
    camera.up.set(wide ? -flip : 0, 0, wide ? 0 : -flip);
    camera.position.copy(look3);
    camera.lookAt(look3.x, 0, look3.z);
    qb.copy(camera.quaternion);
    const e = st.mix * st.mix * (3 - 2 * st.mix);
    camera.quaternion.slerpQuaternions(qa, qb, e);
    camera.position.lerpVectors(eye, look3, e);
  }
  camera.updateMatrixWorld();
  if (sh.pointer) {
    ray.setFromCamera(ndc.set(sh.pointer.x, sh.pointer.y), camera);
    if (ray.ray.intersectPlane(plane, hitP)) sh.aimWorld = { x: hitP.x, z: hitP.z };
  }
  for (let seat = 0; seat < sh.labels.length; seat++) {
    const el = sh.labels[seat];
    if (!el) continue;
    const p = s.players[seat];
    const mine = seat === sh.mySeat;
    // 미끄러지는 상대는 이름표가 숨는다 (몸을 숨기는 셈)
    const hide = !p || (s.phase === "fight" && (isOut(p, s.t) || (p.slide && p.team !== teamOf(sh.mySeat)))) || reveal;
    const q = hide ? null : mine && !p.away ? b : sh.buf.body(seat, now);
    if (!q) {
      el.style.display = "none";
      continue;
    }
    v3.set(q.x, 2.1, q.z).project(camera);
    if (v3.z > 1) {
      el.style.display = "none";
      continue;
    }
    el.style.display = "";
    el.style.transform = `translate(${((v3.x * 0.5 + 0.5) * size.width).toFixed(1)}px, ${((-v3.y * 0.5 + 0.5) * size.height).toFixed(1)}px) translate(-50%, -100%)`;
  }
  applyCameraKick(camera, 0.24, now);
}

function CameraRig({ shared, arena }: { shared: MutableRefObject<SceneShared>; arena: Arena }) {
  const st = useRef<Rig>({ x: 0, z: 0, mix: 0, init: false });
  useFrame(({ camera, size }, dt) => rigFrame(camera as THREE.PerspectiveCamera, size, dt, shared.current, st.current, arena));
  return null;
}

/** 겨눈 자리 표시: 도구가 닿는 가장 먼 곳에서 멈춘다 */
function aimFrame(m: THREE.Mesh, line: THREE.Mesh, sh: SceneShared, range: number) {
  const s = sh.buf.latest();
  const me = s?.players[sh.mySeat];
  const on = !!s && !!me && s.phase === "fight" && !isOut(me, s.t) && !sh.local.body.slide && !me.away;
  m.visible = on;
  line.visible = on;
  if (!on || !me) return;
  const b = sh.local.body;
  const d = Math.max(1.5, Math.min(range, sh.ctl.dist));
  const c = Math.cos(b.face);
  const n = Math.sin(b.face);
  m.position.set(b.x + c * d, 0.06, b.z + n * d);
  line.position.set(b.x + c * (0.7 + (d - 0.9) / 2), 0.05, b.z + n * (0.7 + (d - 0.9) / 2));
  line.rotation.set(-Math.PI / 2, 0, -b.face);
  line.scale.set(Math.max(0.1, d - 1.1), 1, 1);
  const low = me.ink < 12;
  ((m.material as THREE.MeshBasicMaterial).color as THREE.Color).set(low ? "#ef4444" : "#111827");
}

function AimMark({ shared, range }: { shared: MutableRefObject<SceneShared>; range: number }) {
  const m = useRef<THREE.Mesh>(null);
  const line = useRef<THREE.Mesh>(null);
  useFrame(() => {
    if (m.current && line.current) aimFrame(m.current, line.current, shared.current, range);
  });
  return (
    <>
      <mesh ref={m} rotation-x={-Math.PI / 2} visible={false}>
        <ringGeometry args={[0.24, 0.33, 28]} />
        <meshBasicMaterial color="#111827" transparent opacity={0.75} depthWrite={false} />
      </mesh>
      <mesh ref={line} visible={false}>
        <planeGeometry args={[1, 0.05]} />
        <meshBasicMaterial color="#111827" transparent opacity={0.28} depthWrite={false} />
      </mesh>
    </>
  );
}

function PointerTracker({ shared }: { shared: MutableRefObject<SceneShared> }) {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const el = gl.domElement;
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const r = el.getBoundingClientRect();
      shared.current.pointer = { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 };
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerdown", move);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", move);
    };
  }, [gl, shared]);
  return null;
}

function FpsProbe({ onFps }: { onFps?: (fps: number) => void }) {
  const acc = useRef({ n: 0, t: 0 });
  useFrame((_, dt) => {
    const a = acc.current;
    a.n++;
    a.t += Math.min(dt, 0.5);
    if (a.t < 2) return;
    onFps?.(a.n / a.t);
    a.n = a.t = 0;
  });
  return null;
}

export interface FieldSceneProps {
  shared: MutableRefObject<SceneShared>;
  names: Record<number, string>;
  /** 자리마다 도구 (글자로 이어 붙인 값 — 스냅샷마다 새 배열이 되지 않게) */
  weapons: string;
  mySeat: number;
  seatCount: number;
  arenaId: number;
  range: number;
  quality: "high" | "low";
  pattern: boolean;
  onFps?: (fps: number) => void;
}

export default memo(function FieldScene({ shared, names, weapons, mySeat, seatCount, arenaId, range, quality, pattern, onFps }: FieldSceneProps) {
  const high = quality === "high";
  const arena = arenaOf(arenaId, seatCount);
  const tools = weapons.split(",") as Weapon[];
  return (
    <Canvas onCreated={fastShaders} shadows={high} dpr={high ? [1, 1.75] : [1, 1.4]} gl={{ antialias: high, powerPreference: "high-performance", toneMapping: THREE.NeutralToneMapping }} camera={{ fov: 50, position: [0, 9.2, 18], near: 0.2, far: 260 }} style={{ touchAction: "none" }}>
      <CameraRig shared={shared} arena={arena} />
      <PointerTracker shared={shared} />
      <color attach="background" args={["#bfe3f7"]} />
      <fog attach="fog" args={["#cfe9f7", 45, 130]} />
      <hemisphereLight args={["#ffffff", "#cfd8e6", high ? 0.72 : 1.7]} />
      <directionalLight
        position={[-9, 19, 7]}
        intensity={high ? 1.75 : 1.8}
        color="#fff6e6"
        castShadow={high}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-arena.hw - 6}
        shadow-camera-right={arena.hw + 6}
        shadow-camera-top={arena.hl + 5}
        shadow-camera-bottom={-arena.hl - 5}
        shadow-camera-near={1}
        shadow-camera-far={60}
        shadow-bias={-0.0006}
        shadow-normalBias={0.03}
      />
      {high && <StudioEnvironment intensity={0.28} />}
      <PaintFloor arena={arena} shared={shared} pattern={pattern} shadows={high} />
      <Surround arena={arena} high={high} />
      <Blocks arena={arena} high={high} />
      {Array.from({ length: seatCount }, (_, seat) => (
        <PersonSlot key={`${seat}:${tools[seat]}`} seat={seat} name={names[seat] ?? ""} weapon={tools[seat] ?? "gun"} shared={shared} mine={seat === mySeat} lowDetail={!high || (seatCount > 4 && seat !== mySeat)} />
      ))}
      <FlyingPaint shared={shared} arena={arena} low={!high} />
      <Clouds shared={shared} />
      <AimMark shared={shared} range={range} />
      <FpsProbe onFps={onFps} />
      <AdaptiveResolution max={high ? 1.75 : 1.4} />
    </Canvas>
  );
});

