"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, type MutableRefObject } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { resolveLook } from "@/games/shared/three/SeatedPerson";
import { roomCharacterOf, useRoomCharacters } from "@/lib/character/roomCharacters";
import { AdaptiveResolution, StudioEnvironment } from "@/games/shared/three/sceneFx";
import { fastShaders } from "@/games/shared/three/glSetup";
import { applyCameraKick, reducedMotion } from "@/games/shared/impact";
import { HIDE_INFO, HIDE_R, PLACES, RUN, SEAT_COLORS, SLICK, hideCap } from "../data";
import { DOOR, HL, HW, TARGET, arenaOf, blocked, onFence } from "../map";
import { canHide, has, isCloaked, openFor, placeOf } from "../sim";
import { danger, focusSeat, inBody, poseOf, seenBy, type Burst, type SceneShared } from "../stage";
import type { Snap } from "../net";
import Person, { type PersonFrame } from "./Person";
import { buildWorld, seeThrough, sight, signTexture } from "./world";

/**
 * 벨튀 대작전 3D 무대: 해 질 녘 골목. 카메라는 장면마다 다르다 —
 *   도착: 하늘에서 집 앞으로 내려온다 · 벨: 문 쪽을 올려다본다(집주인은 인터폰 화면) ·
 *   문 벌컥과 멈춤: 문 앞에서 천천히 도는 정지 화면 · 추격: 뒤쫓는 카메라, 가까워질수록 바짝 당긴다 · 결과: 벌서는 자리.
 */

const v3 = new THREE.Vector3();
const m4 = new THREE.Matrix4();
const q4 = new THREE.Quaternion();
const e3 = new THREE.Euler();
const s3 = new THREE.Vector3();
const col = new THREE.Color();

const useWorld = (place: number) => {
  const w = useMemo(() => buildWorld(place), [place]);
  useEffect(() => () => w.dispose(), [w]);
  return w;
};

function Town({ place, high }: { place: number; high: boolean }) {
  const w = useWorld(place);
  const solid = useMemo(() => seeThrough(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })), []);
  const lit = useMemo(() => seeThrough(new THREE.MeshBasicMaterial({ vertexColors: true })), []);
  useEffect(
    () => () => {
      solid.dispose();
      lit.dispose();
    },
    [solid, lit],
  );
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.08}>
        <circleGeometry args={[150, 40]} />
        <meshStandardMaterial color="#6f6470" roughness={1} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} receiveShadow={high}>
        <planeGeometry args={[HW * 2, HL * 2]} />
        <meshStandardMaterial map={w.ground} roughness={0.95} />
      </mesh>
      <mesh geometry={w.solid} material={solid} castShadow={high} receiveShadow={high} />
      <mesh geometry={w.lit} material={lit} />
      {w.lamps.map((l, i) => (
        <mesh key={i} rotation-x={-Math.PI / 2} position={[l.x, 0.02, l.z + 0.7]}>
          <circleGeometry args={[2.6, 56]} />
          <meshBasicMaterial color="#ffd98a" transparent opacity={0.16} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
      ))}
    </group>
  );
}

/* ── 벨 누를 집: 문 · 창문 불빛 · 벨 ─────────────────────────────────── */

function Target({ shared, place }: { shared: MutableRefObject<SceneShared>; place: number }) {
  const door = useRef<THREE.Group>(null);
  const panes = useRef<THREE.MeshBasicMaterial>(null);
  const glow = useRef<THREE.Mesh>(null);
  const bell = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  const sign = useMemo(() => signTexture(["할머니네", "행복원룸", "개조심", "호랑이 태권도"][place], ["#7c4a21", "#1e3a5f", "#7f1d1d", "#111827"][place], ["#ffe8b0", "#e0f2fe", "#ffffff", "#facc15"][place]), [place]);
  useEffect(() => () => sign.dispose(), [sign]);
  useFrame(({ clock }) => {
    const s = shared.current.buf.latest();
    if (!s) return;
    const t = clock.elapsedTime;
    const open = s.phase === "shout" || s.phase === "reveal" || s.phase === "chase" || s.phase === "result" || s.phase === "gameOver";
    const tell = s.phase === "ring" && s.tellUntil > 0;
    if (door.current) {
      const to = open ? -2.1 : tell ? Math.sin(t * 60) * 0.05 - 0.04 : 0;
      door.current.rotation.y += (to - door.current.rotation.y) * (open ? 0.35 : 0.6);
    }
    const on = open || tell;
    panes.current?.color.set(on ? "#fff3c0" : s.phase === "ring" && s.rangAt > 0 ? (Math.sin(t * 5) > 0.3 ? "#caa861" : "#8a7550") : "#59617f");
    if (glow.current) (glow.current.material as THREE.MeshBasicMaterial).opacity += ((on ? 0.5 : 0) - (glow.current.material as THREE.MeshBasicMaterial).opacity) * 0.3;
    if (bell.current) bell.current.scale.setScalar(s.phase === "ring" ? 1 + Math.sin(t * 7) * 0.16 : 1);
    if (ring.current) ring.current.visible = s.phase === "ring" || s.phase === "picked";
  });
  const f = DOOR.z;
  return (
    <group>
      <mesh position={[0, 1.15, f - 0.1]}>
        <planeGeometry args={[1.26, 2.3]} />
        <meshBasicMaterial color="#ffdf9a" />
      </mesh>
      <group ref={door} position={[-0.62, 0, f + 0.03]}>
        <mesh position={[0.62, 1.14, 0]}>
          <boxGeometry args={[1.22, 2.26, 0.09]} />
          <meshStandardMaterial color={["#3f7a5a", "#64748b", "#8a4b2a", "#1f2937"][place]} roughness={0.6} />
        </mesh>
        <mesh position={[1.08, 1.08, 0.09]}>
          <sphereGeometry args={[0.055, 12, 10]} />
          <meshStandardMaterial color="#f5d27a" metalness={0.7} roughness={0.25} />
        </mesh>
      </group>
      <mesh ref={glow} rotation-x={-Math.PI / 2} position={[0, 0.13, f + 2]}>
        <circleGeometry args={[2.6, 56]} />
        <meshBasicMaterial color="#ffdf9a" transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
      {[-2.7, 2.7].map((x) => (
        <group key={x} position={[x, 1.55, f + 0.03]}>
          <mesh>
            <boxGeometry args={[1.5, 1.1, 0.06]} />
            <meshStandardMaterial color="#5a3f30" />
          </mesh>
          <mesh position-z={0.04}>
            <planeGeometry args={[1.32, 0.92]} />
            {x < 0 ? <meshBasicMaterial ref={panes} color="#59617f" /> : <meshBasicMaterial color="#59617f" />}
          </mesh>
          <mesh position-z={0.06}>
            <boxGeometry args={[0.06, 0.92, 0.03]} />
            <meshStandardMaterial color="#5a3f30" />
          </mesh>
        </group>
      ))}
      <group position={[0.98, 1.2, f + 0.05]}>
        <mesh>
          <boxGeometry args={[0.26, 0.38, 0.07]} />
          <meshStandardMaterial color="#e5e7eb" roughness={0.4} />
        </mesh>
        <mesh ref={bell} position={[0, -0.05, 0.05]}>
          <sphereGeometry args={[0.08, 14, 10]} />
          <meshBasicMaterial color="#ff4d4d" />
        </mesh>
      </group>
      <mesh position={[0, 2.86, f + 0.96]}>
        <boxGeometry args={[2.3, 0.56, 0.08]} />
        <meshBasicMaterial map={sign} />
      </mesh>
      <mesh ref={ring} rotation-x={-Math.PI / 2} position={[0, 0.03, f]}>
        <ringGeometry args={[1.8, 1.92, 48, 1, Math.PI, Math.PI]} />
        <meshBasicMaterial color="#ff7a7a" transparent opacity={0.85} depthWrite={false} />
      </mesh>
    </group>
  );
}

/* ── 아지트 · 쓰레기통 · 함정 · 슬리퍼 · 멍멍이 ─────────────────────── */

function Hideouts({ shared, place }: { shared: MutableRefObject<SceneShared>; place: number }) {
  const a = arenaOf(place);
  const rings = useRef<(THREE.Mesh | null)[]>([]);
  const beams = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(({ clock }) => {
    const sh = shared.current;
    const s = sh.buf.latest();
    if (!s) return;
    const me = s.players[sh.mySeat];
    const t = clock.elapsedTime;
    a.hides.forEach((_, i) => {
      const r = rings.current[i];
      const b = beams.current[i];
      if (!r || !b) return;
      const mine = s.phase === "chase" && !!me && canHide(s, me, i, s.t);
      const open = s.phase === "chase" && s.t >= s.hides[i].openAt && s.hides[i].count < hideCap(s.seatCount - 1);
      const on = open || mine;
      (r.material as THREE.MeshBasicMaterial).opacity = on ? 0.95 : 0.3;
      r.scale.setScalar(on ? 1 + Math.sin(t * 5) * 0.06 : 1);
      b.visible = on;
      (b.material as THREE.MeshBasicMaterial).opacity = 0.17 + Math.sin(t * 4) * 0.05;
    });
  });
  return (
    <group>
      {a.hides.map((h, i) => (
        <group key={i} position={[h.x, 0, h.z]}>
          <mesh ref={(m) => void (rings.current[i] = m)} rotation-x={-Math.PI / 2} position-y={0.035}>
            <ringGeometry args={[HIDE_R - 0.14, HIDE_R + 0.05, 40]} />
            <meshBasicMaterial color={HIDE_INFO[i].color} transparent opacity={0.3} depthWrite={false} />
          </mesh>
          <mesh ref={(m) => void (beams.current[i] = m)} position-y={3.5} visible={false}>
            <cylinderGeometry args={[HIDE_R * 0.8, HIDE_R, 7, 28, 1, true]} />
            <meshBasicMaterial color={HIDE_INFO[i].color} transparent opacity={0.2} side={THREE.DoubleSide} depthWrite={false} blending={THREE.AdditiveBlending} />
          </mesh>
          <Fort kind={i} color={HIDE_INFO[i].color} />
        </group>
      ))}
    </group>
  );
}

/** 아지트 모양: 놀이터 굴 · 편의점 파라솔 · 버스 정류장 */
function Fort({ kind, color }: { kind: number; color: string }) {
  if (kind === 0)
    return (
      <group>
        <mesh position={[0, 0.05, -0.55]} rotation-z={Math.PI / 2}>
          <cylinderGeometry args={[0.95, 0.95, 2.2, 20, 1, true, 0, Math.PI]} />
          <meshStandardMaterial color={color} side={THREE.DoubleSide} roughness={0.5} />
        </mesh>
        <mesh position={[1.3, 0.75, -0.6]} rotation-z={-0.75}>
          <boxGeometry args={[1.7, 0.08, 0.6]} />
          <meshStandardMaterial color="#f59e0b" roughness={0.4} />
        </mesh>
      </group>
    );
  if (kind === 1)
    return (
      <group>
        <mesh position={[0, 1.15, -0.3]}>
          <cylinderGeometry args={[0.05, 0.05, 2.3, 8]} />
          <meshStandardMaterial color="#e5e7eb" />
        </mesh>
        <mesh position={[0, 2.25, -0.3]}>
          <coneGeometry args={[1.35, 0.5, 8]} />
          <meshStandardMaterial color={color} roughness={0.6} flatShading />
        </mesh>
        {[-0.95, 0.95].map((x) => (
          <mesh key={x} position={[x, 0.42, -0.5]}>
            <boxGeometry args={[0.55, 0.84, 0.5]} />
            <meshStandardMaterial color="#38bdf8" roughness={0.5} />
          </mesh>
        ))}
      </group>
    );
  return (
    <group>
      <mesh position={[0, 2.15, -0.45]}>
        <boxGeometry args={[2.6, 0.1, 1.3]} />
        <meshStandardMaterial color={color} roughness={0.5} />
      </mesh>
      <mesh position={[0, 1.2, -1]}>
        <boxGeometry args={[2.4, 1.8, 0.05]} />
        <meshStandardMaterial color="#bae6fd" transparent opacity={0.45} roughness={0.1} />
      </mesh>
      {[-1.2, 1.2].map((x) => (
        <mesh key={x} position={[x, 1.07, -0.95]}>
          <boxGeometry args={[0.09, 2.14, 0.09]} />
          <meshStandardMaterial color="#475569" />
        </mesh>
      ))}
      <mesh position={[0, 0.42, -0.75]}>
        <boxGeometry args={[1.8, 0.1, 0.4]} />
        <meshStandardMaterial color="#a16207" />
      </mesh>
    </group>
  );
}

function Bins({ shared, place }: { shared: MutableRefObject<SceneShared>; place: number }) {
  const a = arenaOf(place);
  const refs = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    const s = shared.current.buf.latest();
    if (!s) return;
    refs.current.forEach((g, i) => {
      if (!g) return;
      const down = (s.bins[i] ?? 0) > 0;
      g.rotation.z += ((down ? 1.5 : 0) - g.rotation.z) * 0.25;
      g.position.y = down ? 0.3 : 0;
    });
  });
  return (
    <group>
      {a.bins.map((b, i) => (
        <group key={i} position={[b.x, 0, b.z]}>
          <group ref={(g) => void (refs.current[i] = g)}>
            <mesh position-y={0.42} castShadow>
              <cylinderGeometry args={[0.36, 0.29, 0.84, 14]} />
              <meshStandardMaterial color="#2563eb" roughness={0.5} />
            </mesh>
            <mesh position-y={0.88}>
              <cylinderGeometry args={[0.39, 0.39, 0.09, 14]} />
              <meshStandardMaterial color="#1e40af" roughness={0.5} />
            </mesh>
            <mesh position={[0, 0.5, 0.33]}>
              <planeGeometry args={[0.3, 0.3]} />
              <meshBasicMaterial color="#f8fafc" />
            </mesh>
          </group>
        </group>
      ))}
    </group>
  );
}

const MAX_TRAPS = 24;
function Traps({ shared }: { shared: MutableRefObject<SceneShared> }) {
  const slick = useRef<THREE.InstancedMesh>(null);
  const junk = useRef<THREE.InstancedMesh>(null);
  const peel = useRef<THREE.InstancedMesh>(null);
  const shoe = useRef<THREE.InstancedMesh>(null);
  useFrame(() => {
    const sh = shared.current;
    const s = sh.buf.latest();
    if (!s || !slick.current || !junk.current || !peel.current || !shoe.current) return;
    const now = performance.now();
    let a = 0;
    let j = 0;
    let b = 0;
    for (const t of s.phase === "chase" || s.phase === "result" ? s.traps : []) {
      if (t.kind === "slick" && a < MAX_TRAPS) {
        m4.makeScale(SLICK.r, 1, SLICK.r).setPosition(t.x, 0.03, t.z);
        slick.current.setMatrixAt(a++, m4);
        for (let i = 0; i < 7; i++) {
          const an = i * 2.4 + t.id;
          m4.compose(v3.set(t.x + Math.cos(an) * (0.4 + i * 0.13), 0.1, t.z + Math.sin(an) * (0.4 + i * 0.13)), q4.setFromEuler(e3.set(an, an * 2, 0)), s3.set(0.2, 0.13, 0.26));
          junk.current.setMatrixAt(j, m4);
          junk.current.setColorAt(j++, col.set(["#f87171", "#e2e8f0", "#facc15", "#4ade80"][i % 4]));
        }
      } else if (t.kind === "banana" && b + 3 < MAX_TRAPS * 3) {
        for (let i = 0; i < 3; i++) {
          const an = (i / 3) * Math.PI * 2 + t.id;
          m4.compose(v3.set(t.x + Math.cos(an) * 0.17, 0.09, t.z + Math.sin(an) * 0.17), q4.setFromEuler(e3.set(0, -an, -0.35)), s3.set(0.24, 0.06, 0.1));
          peel.current.setMatrixAt(b++, m4);
        }
      }
    }
    slick.current.count = a;
    junk.current.count = j;
    peel.current.count = b;
    let n = 0;
    const late = sh.buf.simNow(now);
    for (const o of s.phase === "chase" ? s.shots : []) {
      if (n >= 8) break;
      const dt = Math.max(-0.1, Math.min(0.2, (late - s.t) / 1000));
      m4.compose(v3.set(o.x + o.vx * dt, 0.95 + Math.sin(((s.t - o.t0) / 900) * Math.PI) * 0.4, o.z + o.vz * dt), q4.setFromEuler(e3.set(now * 0.02, now * 0.011, 0)), s3.set(0.16, 0.06, 0.38));
      shoe.current.setMatrixAt(n++, m4);
    }
    shoe.current.count = n;
    for (const m of [slick.current, junk.current, peel.current, shoe.current]) m.instanceMatrix.needsUpdate = true;
    if (junk.current.instanceColor) junk.current.instanceColor.needsUpdate = true;
  });
  return (
    <group>
      <instancedMesh ref={slick} args={[undefined, undefined, MAX_TRAPS]} frustumCulled={false}>
        <cylinderGeometry args={[1, 1, 0.015, 26]} />
        <meshStandardMaterial color="#7bc96f" roughness={0.1} transparent opacity={0.72} />
      </instancedMesh>
      <instancedMesh ref={junk} args={[undefined, undefined, MAX_TRAPS * 7]} frustumCulled={false}>
        <boxGeometry />
        <meshStandardMaterial roughness={0.6} />
      </instancedMesh>
      <instancedMesh ref={peel} args={[undefined, undefined, MAX_TRAPS * 3]} frustumCulled={false}>
        <sphereGeometry args={[1, 10, 7]} />
        <meshStandardMaterial color="#ffe135" roughness={0.45} emissive="#8a6d00" emissiveIntensity={0.35} />
      </instancedMesh>
      <instancedMesh ref={shoe} args={[undefined, undefined, 8]} frustumCulled={false}>
        <boxGeometry />
        <meshStandardMaterial color="#f472b6" roughness={0.5} emissive="#f472b6" emissiveIntensity={0.3} />
      </instancedMesh>
    </group>
  );
}

function Dog({ shared, i }: { shared: MutableRefObject<SceneShared>; i: number }) {
  const g = useRef<THREE.Group>(null);
  const legs = useRef<THREE.Group>(null);
  const tail = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const sh = shared.current;
    const d = sh.buf.dog(i, performance.now());
    if (!g.current) return;
    g.current.visible = !!d;
    if (!d) return;
    const t = clock.elapsedTime;
    const run = d.speed > 0.5;
    g.current.position.set(d.x, run ? Math.abs(Math.sin(t * 15)) * 0.13 : 0, d.z);
    if (run) g.current.rotation.y = Math.PI / 2 - d.face;
    g.current.rotation.x = run ? Math.sin(t * 15) * 0.13 : 0;
    legs.current?.children.forEach((l, k) => (l.rotation.x = run ? Math.sin(t * 15 + (k < 2 ? 0 : Math.PI)) * 0.85 : 0));
    if (tail.current) tail.current.rotation.z = Math.sin(t * 17) * 0.55;
  });
  const fur = <meshStandardMaterial color="#d99a4e" roughness={0.9} />;
  const white = <meshStandardMaterial color="#fff4e2" roughness={0.9} />;
  return (
    <group ref={g} visible={false}>
      <mesh position={[0, 0.42, 0]} scale={[0.2, 0.2, 0.36]} castShadow>
        <sphereGeometry args={[1, 14, 10]} />
        {fur}
      </mesh>
      <mesh position={[0, 0.66, 0.34]} scale={[0.19, 0.18, 0.19]} castShadow>
        <sphereGeometry args={[1, 14, 10]} />
        {fur}
      </mesh>
      <mesh position={[0, 0.61, 0.52]} scale={[0.09, 0.075, 0.11]}>
        <sphereGeometry args={[1, 10, 8]} />
        {white}
      </mesh>
      <mesh position={[0, 0.65, 0.62]}>
        <sphereGeometry args={[0.032, 8, 6]} />
        <meshStandardMaterial color="#1f1410" />
      </mesh>
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[s * 0.12, 0.84, 0.3]} rotation-z={-s * 0.2}>
            <coneGeometry args={[0.07, 0.15, 6]} />
            {fur}
          </mesh>
          <mesh position={[s * 0.075, 0.7, 0.51]}>
            <sphereGeometry args={[0.025, 8, 6]} />
            <meshStandardMaterial color="#1f1410" />
          </mesh>
        </group>
      ))}
      <mesh ref={tail} position={[0, 0.62, -0.36]} rotation-x={-0.5}>
        <coneGeometry args={[0.06, 0.32, 8]} />
        {white}
      </mesh>
      <mesh position={[0, 0.53, 0.2]} rotation-x={1.1}>
        <torusGeometry args={[0.15, 0.025, 8, 18]} />
        <meshStandardMaterial color="#dc2626" />
      </mesh>
      <group ref={legs}>
        {[
          [-0.1, 0.2],
          [0.1, 0.2],
          [-0.1, -0.22],
          [0.1, -0.22],
        ].map(([x, z], k) => (
          <group key={k} position={[x, 0.33, z]}>
            <mesh position-y={-0.16}>
              <cylinderGeometry args={[0.05, 0.045, 0.32, 8]} />
              {k < 2 ? white : fur}
            </mesh>
          </group>
        ))}
      </group>
      <mesh rotation-x={-Math.PI / 2} position-y={0.02}>
        <circleGeometry args={[0.36, 18]} />
        <meshBasicMaterial color="#1b1220" transparent opacity={0.3} depthWrite={false} />
      </mesh>
    </group>
  );
}

/* ── 먼지와 별 ──────────────────────────────────────────────────────── */

const MAX_DROPS = 260;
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
  color: string;
}
function throwDust(list: Drop[], b: Burst, now: number) {
  for (let i = 0; i < b.n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = (0.4 + Math.random() * 2) * b.pow;
    list.push({ x: b.x, y: b.y, z: b.z, vx: Math.cos(a) * sp, vy: (0.8 + Math.random() * 2.4) * Math.sqrt(b.pow), vz: Math.sin(a) * sp, at: now, life: 350 + Math.random() * 420, s: 0.06 + Math.random() * 0.09, color: b.color });
  }
  if (list.length > MAX_DROPS) list.splice(0, list.length - MAX_DROPS);
}
function dustFrame(im: THREE.InstancedMesh, st: { drops: Drop[]; next: number }, sh: SceneShared) {
  const now = performance.now();
  const s = sh.buf.latest();
  for (const b of sh.bursts) throwDust(st.drops, b, now);
  sh.bursts.length = 0;
  if (s?.phase === "chase" && now > st.next) {
    st.next = now + 95;
    for (const p of s.players) {
      if (p.status !== "run" || seenBy(s, sh.mySeat, p.seat) === 0) continue;
      const mine = p.seat === sh.mySeat && !p.away;
      const fast = p.seat === s.chaser || (mine ? sh.local.body.sprint : p.sprint);
      const q = poseOf(sh, s, p.seat, now);
      if (q && fast && Math.hypot(mine ? sh.local.body.vx : p.vx, mine ? sh.local.body.vz : p.vz) > 3) throwDust(st.drops, { x: q.x, y: 0.08, z: q.z, color: "#e8dcc8", n: 2, pow: 0.4 }, now);
    }
  }
  st.drops = st.drops.filter((d) => now - d.at < d.life);
  st.drops.forEach((d, i) => {
    const t = (now - d.at) / 1000;
    const k = 1 - (now - d.at) / d.life;
    m4.makeScale(d.s * (1.5 - k * 0.5) * k, d.s * k, d.s * (1.5 - k * 0.5) * k).setPosition(d.x + d.vx * t, Math.max(0.05, d.y + d.vy * t - 4 * t * t), d.z + d.vz * t);
    im.setMatrixAt(i, m4);
    im.setColorAt(i, col.set(d.color));
  });
  im.count = st.drops.length;
  im.instanceMatrix.needsUpdate = true;
  if (im.instanceColor) im.instanceColor.needsUpdate = true;
}
function Dust({ shared }: { shared: MutableRefObject<SceneShared> }) {
  const im = useRef<THREE.InstancedMesh>(null);
  const st = useRef<{ drops: Drop[]; next: number }>({ drops: [], next: 0 });
  useLayoutEffect(() => {
    // 색 버퍼를 미리 만들어 첫 먼지에 셰이더를 다시 짜지 않게
    im.current?.setColorAt(0, col.set("#fff"));
    if (im.current) im.current.count = 0;
  }, []);
  useFrame(() => {
    if (im.current) dustFrame(im.current, st.current, shared.current);
  });
  return (
    <instancedMesh ref={im} args={[undefined, undefined, MAX_DROPS]} frustumCulled={false}>
      <sphereGeometry args={[1, 8, 6]} />
      <meshStandardMaterial roughness={0.9} />
    </instancedMesh>
  );
}

/* ── 사람 ───────────────────────────────────────────────────────────── */

function readPerson(sh: SceneShared, seat: number, f: PersonFrame): PersonFrame {
  const s = sh.buf.latest();
  const p = s?.players[seat];
  const now = performance.now();
  const pose = s ? poseOf(sh, s, seat, now) : null;
  if (!s || !p || !pose) {
    f.visible = false;
    return f;
  }
  const seen = seenBy(s, sh.mySeat, seat);
  const own = seat === sh.mySeat && inBody(s, seat);
  const chaser = seat === s.chaser;
  const t = s.t;
  f.visible = seen > 0;
  f.ghost = seen > 0 && seen < 1;
  f.x = pose.x;
  f.z = pose.z;
  f.face = pose.face;
  const b = own ? sh.local.body : p;
  const sp = Math.hypot(b.vx, b.vz);
  f.speed = Math.min(1.3, sp / RUN);
  f.sprint = b.sprint;
  f.slow = s.phase === "chase" && t < p.slowUntil;
  f.safe = s.phase === "chase" && t < p.safeUntil;
  f.size = has(p, "tiny") && (s.phase === "chase" || s.phase === "result") ? 0.72 : seat === s.chaser && (s.phase === "shout" || s.phase === "reveal") ? 1.22 : 1;
  f.frozen = s.phase === "reveal";
  const hop = has(p, "fence") && onFence(arenaOf(s.place), pose.x, pose.z) ? 0.75 : 0;
  f.y += (hop - f.y) * 0.3;
  if (s.phase === "gameOver") f.mode = s.ranks?.[seat] === 1 ? "cheer" : "sad";
  else if (s.phase === "shout" || s.phase === "reveal") f.mode = chaser ? "yell" : "shock";
  else if (s.phase === "result") f.mode = p.status === "caught" ? "shame" : chaser ? (s.history[s.history.length - 1]?.caught.length ? "cheer" : "sad") : "cheer";
  else if (p.status === "caught") f.mode = "shame";
  else if (p.status === "safe") f.mode = "hide";
  else if (s.phase === "ring" && s.rangAt === 0) f.mode = "sneak";
  else if (s.phase === "chase" && t < p.stunUntil) f.mode = "slip";
  else if (chaser && s.phase === "chase" && t < s.phaseStart + placeOf(s).shoes) f.mode = "shoes";
  else if (b.lunge > 0) f.mode = "lunge";
  else if (b.rec > 0) f.mode = "rec";
  else f.mode = sp > 0.4 ? "run" : "idle";
  return f;
}

const PersonSlot = memo(function PersonSlot({ seat, name, owner, shared, lowDetail, mine }: { seat: number; name: string; owner: number; shared: MutableRefObject<SceneShared>; lowDetail: boolean; mine: boolean }) {
  const chars = useRoomCharacters((st) => st.byName);
  const look = useMemo(() => resolveLook(seat, ["none"], roomCharacterOf(chars, name)), [seat, chars, name]);
  const frame = useRef<PersonFrame>({ x: 0, z: 0, y: 0, face: 0, mode: "idle", speed: 0, sprint: false, visible: false, ghost: false, slow: false, safe: false, size: 1, frozen: false });
  return <Person look={look} seed={seat * 17 + 5} color={SEAT_COLORS[seat]} symbol={seat} mine={mine} owner={owner} lowDetail={lowDetail} read={() => readPerson(shared.current, seat, frame.current)} />;
});

/* ── 카메라 + 이름표 ────────────────────────────────────────────────── */

const eye = new THREE.Vector3();
const at3 = new THREE.Vector3();
const cur = { look: new THREE.Vector3() };
type Rig = { x: number; z: number; near: number; fov: number; key: string; keep: number; look: THREE.Vector3; at: number };

/** 이번 장면의 카메라 자리 (`eye`)와 보는 곳(`at3`). 시야각을 돌려준다 */
function shot(s: Snap, sh: SceneShared, st: Rig, now: number, dt: number, tall: boolean): number {
  const t = (sh.buf.simLive(now) - s.phaseStart) / 1000;
  const wide = tall ? 1.25 : 1;
  if (s.phase === "ring" && sh.mySeat === s.chaser) {
    // 인터폰 화면: 문 위에서 마당을 내려다본다
    eye.set(0.5, 2.35, DOOR.z + 0.12);
    // 문 바로 앞 사람도 아래쪽 단추에 가리지 않게 발밑을 본다
    at3.set(0, -0.6, DOOR.z + 3.6);
    return tall ? 100 : 84;
  }
  if (s.phase === "picked") {
    const k = Math.min(1, t / 1.8);
    const e = 1 - (1 - k) ** 3;
    eye.set((1 - e) * 13, 26 - e * 18, 21 - e * 11.5);
    at3.set(0, 0.5 * e, -3 + e * 0.5);
    return 52 * wide;
  }
  if (s.phase === "ring") {
    const b = sh.local.body;
    eye.set(b.x * 0.45, tall ? 9.2 : 6.6, Math.max(4.6, b.z * 0.4 + 6.2));
    at3.set(b.x * 0.3, 0.9, b.z * 0.25 - 2.6);
    return 50 * wide;
  }
  if (s.phase === "shout" || s.phase === "reveal") {
    // 멈춘 시간 속을 천천히 도는 카메라
    const u = s.phase === "shout" ? Math.min(1, t / 1.5) : 1 + t * 0.13;
    const a = 0.75 - u * 0.42;
    const r = 6.4 - Math.min(1, u) * 1.5;
    eye.set(Math.sin(a) * r, 2.75 + u * 0.15, DOOR.z + 0.9 + Math.cos(a) * r);
    at3.set(0, 1.05, DOOR.z + 0.9);
    return 48 * wide;
  }
  if (s.phase === "result" || s.phase === "gameOver" || s.phase === "pick") {
    const a = Math.sin(now * 0.00025) * 0.35;
    eye.set(Math.sin(a) * 8 + 1.6, 3.6, DOOR.z + 8.4);
    at3.set(1.6, tall ? 0.2 : 0.7, DOOR.z + 0.4);
    return 46 * wide;
  }
  st.keep = focusSeat(s, sh.mySeat, st.keep);
  const p = poseOf(sh, s, st.keep, now) ?? sh.local.body;
  const own = st.keep === sh.mySeat;
  const d = own ? danger(sh, s, now) : 7;
  const k = 1 - Math.exp(-dt * 8);
  st.x += (p.x - st.x) * k;
  st.z += (p.z - st.z) * k;
  st.near += ((d < 7 ? (7 - d) / 7 : 0) - st.near) * (1 - Math.exp(-dt * 2.4));
  const n = st.near;
  const h = (tall ? 12 : 9.2) - n * 2.2;
  const back = (tall ? 8.4 : 7.7) - n * 1.2;
  // 앞이 더 보이게 달리는 쪽으로 조금 민다
  const vx = own ? sh.local.body.vx : 0;
  const vz = own ? sh.local.body.vz : 0;
  eye.set(st.x + vx * 0.12, h, st.z + back + vz * 0.1);
  at3.set(st.x + vx * 0.24, 0.6, st.z - 1 + vz * 0.24);
  const fast = own && (sh.local.body.sprint || sh.local.body.lunge > 0) && !reducedMotion();
  return (50 + n * 5 + (fast ? 6 : 0)) * (tall ? 1.12 : 1);
}

function pinLabel(el: HTMLElement, x: number, y: number, z: number, cam: THREE.Camera, W: number, H: number, pin: boolean) {
  v3.set(x, y, z).project(cam);
  const behind = v3.z > 1;
  let px = (v3.x * 0.5 + 0.5) * W;
  let py = (-v3.y * 0.5 + 0.5) * H;
  const off = behind || px < 26 || px > W - 26 || py < 46 || py > H - 20;
  const arrow = el.firstElementChild as HTMLElement | null;
  if (off && !pin) {
    el.style.display = "none";
    return;
  }
  if (off) {
    let dx = px - W / 2;
    let dy = py - H / 2;
    if (behind) {
      dx = -dx;
      dy = -dy;
    }
    const k = Math.min((W / 2 - 46) / Math.max(1, Math.abs(dx)), (H / 2 - 62) / Math.max(1, Math.abs(dy)));
    px = W / 2 + dx * k;
    py = H / 2 + dy * k + 12;
    if (arrow) {
      arrow.style.display = "";
      arrow.style.transform = `rotate(${(Math.atan2(dy, dx) * 180) / Math.PI}deg)`;
    }
  } else if (arrow) arrow.style.display = "none";
  el.style.display = "";
  el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -100%)`;
}

function rigFrame(camera: THREE.PerspectiveCamera, size: { width: number; height: number }, dtRaw: number, sh: SceneShared, st: Rig) {
  const dt = Math.min(dtRaw, 0.05);
  const now = performance.now();
  sh.local.tick(sh.buf, sh.mySeat, now, sh.ctl);
  const s = sh.buf.latest();
  if (!s) return;
  const tall = size.width / Math.max(1, size.height) < 0.9;
  const key = s.phase === "reveal" ? "shout" : s.phase === "ring" && sh.mySeat === s.chaser ? "intercom" : s.phase;
  if (key !== st.key) {
    // 문이 열리는 순간과 인터폰은 뚝 끊어 바꾸고, 나머지는 미끄러지듯 잇는다
    const cut = st.key === "" || key === "shout" || key === "intercom" || key === "picked" || key === "result" || st.key === "intercom";
    st.at = cut ? 0 : now;
    if (key === "chase") {
      const p = poseOf(sh, s, sh.mySeat, now);
      if (p) {
        st.x = p.x;
        st.z = p.z;
      }
      st.keep = sh.mySeat;
      st.near = 0;
    }
    st.key = key;
  }
  const fov = shot(s, sh, st, now, dt, tall);
  const u = st.at === 0 ? 1 : Math.min(1, (now - st.at) / 850);
  const k = u >= 1 ? 1 : 1 - Math.exp(-dt * (3 + u * 14));
  camera.position.lerp(eye, k);
  st.look.lerp(at3, k);
  st.fov += (fov - st.fov) * (u >= 1 && st.at === 0 && key !== "chase" ? 1 : 1 - Math.exp(-dt * 6));
  sh.shake = Math.max(0, sh.shake - dt * 2.4);
  const j = reducedMotion() ? 0 : sh.shake;
  camera.position.x += Math.sin(now * 0.09) * 0.09 * j;
  camera.position.y += Math.cos(now * 0.11) * 0.08 * j;
  if (Math.abs(camera.fov - st.fov) > 0.02) {
    camera.fov = st.fov;
    camera.updateProjectionMatrix();
  }
  camera.lookAt(cur.look.copy(st.look));
  camera.updateMatrixWorld();

  // 건물 뒤로 돌아가도 지켜보는 사람이 보이게
  const f = s.phase === "chase" ? poseOf(sh, s, st.keep, now) : s.phase === "ring" && sh.mySeat !== s.chaser ? sh.local.body : null;
  if (f) sight.value.set(f.x, 0.9, f.z).applyMatrix4(camera.matrixWorldInverse);
  else sight.value.set(0, 0, 0);

  const me = s.players[sh.mySeat];
  const live = s.phase === "chase";
  const meP = poseOf(sh, s, sh.mySeat, now);
  let nearest = -1;
  if (live && sh.mySeat === s.chaser && meP) {
    let nd = Infinity;
    for (const p of s.players) {
      if (p.seat === sh.mySeat || p.status !== "run" || isCloaked(p, s.t)) continue;
      const d = Math.hypot(p.x - meP.x, p.z - meP.z);
      if (d < nd) {
        nd = d;
        nearest = p.seat;
      }
    }
  }
  sh.labels.forEach((el, seat) => {
    if (!el) return;
    const p = s.players[seat];
    const q = p && seenBy(s, sh.mySeat, seat) > 0 && (s.phase === "picked" || (s.phase === "ring" && sh.mySeat !== s.chaser) || s.phase === "chase") ? poseOf(sh, s, seat, now) : null;
    const pin = live && p?.status === "run" && seat !== sh.mySeat && (seat === s.chaser || (sh.mySeat === s.chaser && (seat === nearest || (!!me && has(me, "ears")))));
    // 벽 너머 상대는 가장 가까운 사람만 알려 준다
    if (!q || (live && sh.mySeat === s.chaser && !pin && seat !== sh.mySeat && !!meP && blocked(arenaOf(s.place), meP.x, meP.z, q.x, q.z))) {
      el.style.display = "none";
      return;
    }
    pinLabel(el, q.x, 2.05, q.z, camera, size.width, size.height, pin);
  });
  const hides = arenaOf(s.place).hides;
  sh.signs.forEach((el, i) => {
    if (!el) return;
    const h = hides[i];
    const usable = live && !!me && s.hides[i].count < hideCap(s.seatCount - 1);
    const soon = usable && openFor(s, me, i) - s.t < 5000;
    if (!h || !usable) {
      el.style.display = "none";
      return;
    }
    pinLabel(el, h.x, 2.7, h.z, camera, size.width, size.height, soon && me.status === "run" && sh.mySeat !== s.chaser);
  });
  applyCameraKick(camera, 0.24, now);
}

function CameraRig({ shared }: { shared: MutableRefObject<SceneShared> }) {
  const st = useRef<Rig>({ x: 0, z: 0, near: 0, fov: 50, key: "", keep: -1, look: new THREE.Vector3(), at: 0 });
  useFrame(({ camera, size }, dt) => rigFrame(camera as THREE.PerspectiveCamera, size, dt, shared.current, st.current));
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

/** 노을 하늘 */
function Sky() {
  const geo = useMemo(() => {
    const g = new THREE.SphereGeometry(140, 24, 14);
    const pos = g.attributes.position;
    const c = new Float32Array(pos.count * 3);
    const stops: [number, string][] = [
      [-1, "#6f5a70"],
      [0, "#ffb27a"],
      [0.16, "#f78d7c"],
      [0.42, "#8f6aa8"],
      [1, "#3d3f78"],
    ];
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 140;
      const n = Math.max(1, stops.findIndex(([k]) => y <= k));
      const [a, b] = [stops[n - 1], stops[n]];
      new THREE.Color(a[1]).lerp(new THREE.Color(b[1]), Math.max(0, Math.min(1, (y - a[0]) / (b[0] - a[0])))).toArray(c, i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(c, 3));
    return g;
  }, []);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <mesh geometry={geo}>
      <meshBasicMaterial vertexColors side={THREE.BackSide} fog={false} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

export interface SceneProps {
  shared: MutableRefObject<SceneShared>;
  names: Record<number, string>;
  mySeat: number;
  seatCount: number;
  place: number;
  chaser: number;
  dogs: number;
  quality: "high" | "low";
  onFps?: (fps: number) => void;
}

export default memo(function Scene({ shared, names, mySeat, seatCount, place, chaser, dogs, quality, onFps }: SceneProps) {
  const high = quality === "high";
  return (
    <Canvas onCreated={fastShaders} shadows={high} dpr={high ? [1, 1.75] : [1, 1.4]} gl={{ antialias: high, powerPreference: "high-performance", toneMapping: THREE.NeutralToneMapping }} camera={{ fov: 50, position: [0, 10, 12], near: 0.1, far: 300 }} style={{ touchAction: "none" }}>
      <CameraRig shared={shared} />
      <color attach="background" args={["#f2a07c"]} />
      <fog attach="fog" args={["#d58a86", 42, 120]} />
      <Sky />
      <hemisphereLight args={["#ffd9c0", "#7a6b90", high ? 1.15 : 1.9]} />
      <directionalLight
        position={[-15, 17, 11]}
        intensity={high ? 2.1 : 1.7}
        color="#ffc48a"
        castShadow={high}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-HW - 5}
        shadow-camera-right={HW + 5}
        shadow-camera-top={HL + 7}
        shadow-camera-bottom={-HL - 7}
        shadow-camera-near={1}
        shadow-camera-far={62}
        shadow-bias={-0.0006}
        shadow-normalBias={0.04}
      />
      <pointLight position={[0, 2.3, TARGET.z + TARGET.d + 1.3]} intensity={9} distance={9} decay={1.6} color="#ffcf8a" />
      {high && <StudioEnvironment intensity={0.24} />}
      <Town place={place} high={high} />
      <Target shared={shared} place={place} />
      <Hideouts shared={shared} place={place} />
      <Bins shared={shared} place={place} />
      <Traps shared={shared} />
      {Array.from({ length: seatCount }, (_, seat) => (
        <PersonSlot key={seat} seat={seat} name={names[seat] ?? ""} owner={seat === chaser ? PLACES[place].id : -1} shared={shared} mine={seat === mySeat} lowDetail={!high || (seatCount > 4 && seat !== mySeat)} />
      ))}
      {Array.from({ length: dogs }, (_, i) => (
        <Dog key={i} shared={shared} i={i} />
      ))}
      <Dust shared={shared} />
      <FpsProbe onFps={onFps} />
      <AdaptiveResolution max={high ? 1.75 : 1.4} />
    </Canvas>
  );
});
