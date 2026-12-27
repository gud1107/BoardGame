"use client";

import { memo, useCallback, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { fastShaders } from "@/games/shared/three/glSetup";
import { AdaptiveResolution, PerfHud, PostFx, PrewarmGate, StudioEnvironment } from "@/games/shared/three/sceneFx";
import { useOnScreen } from "@/games/shared/three/useOnScreen";
import { CLASS_IDS, type ClassId } from "../content";
import { attackTarget, moveOf, torchbearer, type GameState, type Seat } from "../engine";
import Hero, { type HeroMood } from "./Hero";
import { Monster, TreasureChest, sizeOf } from "./Monsters";
import { CampSet, DoorSet, EndSet, EventSet, PALETTE, PickSet, RelicSet, RoomShell, ShopSet, doorX, pickX } from "./Rooms";
import { SHOT_S, nowS, type AnchorHub, type StageFx } from "./stageFx";

/**
 * 횃불 원정대 3D 던전 — 원정 내내 하나의 캔버스에서 방만 바뀐다(문 → 전투 → 보상 → …).
 * 엔진 상태는 읽기만 하고, 누르면 `on*`으로 보드에 알린다. 글자(체력·예고·이름)는 모두 DOM(AnchorHub)이라
 * 작은 화면에서도 또렷하다. 카메라는 그 방에서 꼭 보여야 할 점들이 이름표 자리를 뺀 화면에 꽉 차도록 스스로 맞춘다.
 */

export type StageView = "live" | "door" | "win" | "lose";

export interface DungeonSceneProps {
  /** 지금 보여 줄 상태(방이 바뀌는 순간엔 보드가 앞 상태를 잠깐 더 보여 준다). */
  v: GameState;
  view: StageView;
  /** view === "door"일 때 열리는 문 */
  openDoor: number | null;
  me: Seat;
  names: Record<Seat, string>;
  colors: readonly string[];
  target: "enemy" | "ally" | "downed" | null;
  onEnemy: (uid: number) => void;
  onHero: (seat: Seat) => void;
  onVote: (choice: number) => void;
  onPick: (cls: ClassId) => void;
  fx: StageFx;
  hub: AnchorHub;
  lowDetail: boolean;
  calm: boolean;
}

type V3 = [number, number, number];
type Setup = { kind: string; wallZ: number; heroes: { at: V3; yaw: number; mood: HeroMood }[]; points: V3[]; elev: number; padTop: number; padBottom: number };

const ENEMY_Z = -1.9;
/** 적은 영웅보다 뒤에 서니 조금 크게 그린다. */
const ENEMY_SCALE = 1.2;

/** 살아 있는 적을 한 줄로: 덩치만큼 자리를 준다. */
function enemyRow(v: GameState): { x: Map<number, number>; w: number } {
  const alive = (v.combat?.enemies ?? []).filter((e) => e.hp > 0);
  const gap = 0.25;
  const total = alive.reduce((a, e) => a + sizeOf(e.id).w * ENEMY_SCALE, 0) + gap * Math.max(0, alive.length - 1);
  const x = new Map<number, number>();
  let at = -total / 2;
  for (const e of alive) {
    const w = sizeOf(e.id).w * ENEMY_SCALE;
    x.set(e.uid, at + w / 2);
    at += w + gap;
  }
  return { x, w: total };
}

function setupOf(v: GameState, view: StageView, tallest: number, rowW: number): Setup {
  const n = v.seatCount;
  const row = (z: number, yaw: number, mood: HeroMood, gap = 1.25) => Array.from({ length: n }, (_, s) => ({ at: [(s - (n - 1) / 2) * gap, 0, z] as V3, yaw, mood }));
  // 가운데(상인·사건 소품)를 비우고 양옆으로 갈라 선다
  const aside = (z: number) =>
    Array.from({ length: n }, (_, s) => {
      const left = s < Math.ceil(n / 2);
      const k = left ? Math.ceil(n / 2) - 1 - s : s - Math.ceil(n / 2);
      const x = (left ? -1 : 1) * (1.35 + k * 0.95);
      return { at: [x, 0, z - k * 0.35] as V3, yaw: Math.PI + (left ? -0.5 : 0.5), mood: "relax" as const };
    });
  const asideW = 1.35 + (Math.ceil(n / 2) - 1) * 0.95 + 0.5;
  const box = (hw: number, y: number, z: number): V3[] => [[-hw, 0, z], [hw, 0, z], [-hw, y, z], [hw, y, z]];
  const hw = ((n - 1) / 2) * 1.25 + 0.55;
  switch (v.phase) {
    case "pick":
      return {
        kind: "pick",
        wallZ: -2.6,
        heroes: Array.from({ length: n }, (_, s) => {
          const c = v.heroes[s].cls;
          return { at: [c ? pickX(CLASS_IDS.indexOf(c)) : 0, 0.3, 0] as V3, yaw: 0, mood: "relax" as const };
        }),
        points: [...box(2.55, 2.1, 0), ...box(2.55, 0.1, 0.8)],
        elev: 0.2,
        padTop: 8,
        padBottom: 74,
      };
    case "map": {
      const doors = v.doors[v.step] ?? [];
      const dw = Math.max(doorX(doors.length - 1, doors.length) + 1.05, hw);
      return { kind: `map-${v.floorIdx}-${v.step}`, wallZ: -2.5, heroes: row(1.5, Math.PI, "relax", 1.1), points: view === "door" ? box(1.6, 2.6, -2.4) : [...box(dw, 2.8, -2.4), ...box(hw * 0.88, 1.75, 1.5)], elev: 0.26, padTop: 46, padBottom: 8 };
    }
    case "combat":
      return {
        kind: `combat-${v.roomsEntered}`,
        wallZ: -5.2,
        heroes: row(1.9, Math.PI, "ready"),
        points: [...box(Math.max(1.5, rowW / 2 + 0.1), tallest, ENEMY_Z), ...box(hw, 1.6, 1.9), [-hw, 0, 2.4], [hw, 0, 2.4]],
        elev: 0.5,
        padTop: 84,
        padBottom: 6,
      };
    case "reward":
      return { kind: `loot-${v.roomsEntered}`, wallZ: -5.2, heroes: row(-0.7, 0, "relax", 1.15), points: [...box(hw, 1.85, -0.7), ...box(0.8, 0.2, 1.2)], elev: 0.24, padTop: 14, padBottom: 6 };
    case "relic":
      return { kind: `relic-${v.roomsEntered}`, wallZ: -4.6, heroes: row(-1.0, 0, "relax", 1.15), points: [...box(2.5, 1.5, 1.0), ...box(hw, 1.85, -1.0)], elev: 0.24, padTop: 10, padBottom: 52 };
    case "event":
      return { kind: `event-${v.roomsEntered}`, wallZ: -4.2, heroes: aside(0.9), points: [...box(1.7, 2.2, -1.5), ...box(asideW, 1.8, 0.9)], elev: 0.27, padTop: 10, padBottom: 6 };
    case "campfire":
      return {
        kind: `camp-${v.roomsEntered}`,
        wallZ: -4.8,
        heroes: Array.from({ length: n }, (_, s) => {
          const a = n === 1 ? -0.55 : (s / (n - 1) - 0.5) * 2.5;
          return { at: [Math.sin(a) * 1.65, 0, -Math.cos(a) * 1.3] as V3, yaw: Math.atan2(-Math.sin(a) * 1.65, Math.cos(a) * 1.3), mood: "rest" as const };
        }),
        points: [...box(2.3, 1.5, -1.2), ...box(1.4, 0.2, 0.9)],
        elev: 0.34,
        padTop: 26,
        padBottom: 10,
      };
    case "shop":
      return { kind: `shop-${v.roomsEntered}`, wallZ: -4.2, heroes: aside(1.0), points: [...box(1.95, 2.8, -1.3), ...box(asideW, 1.8, 1.0)], elev: 0.22, padTop: 6, padBottom: 6 };
    default: {
      const won = !!v.outcome?.won;
      return { kind: "ended", wallZ: -3.6, heroes: row(0, 0, won ? "cheer" : "defeat"), points: [...box(hw, won ? 3.3 : 1.7, 0)], elev: 0.16, padTop: 10, padBottom: 10 };
    }
  }
}

const P = new THREE.Vector3();
const C = new THREE.Vector3();

/** `points`가 (이름표 자리를 뺀) 화면 안에 꽉 차는 가장 가까운 거리와 화면 밀기. */
function fit(cam: THREE.PerspectiveCamera, s: Setup, w: number, h: number): { pos: THREE.Vector3; look: THREE.Vector3; ox: number; oy: number } {
  C.set(0, 0, 0);
  for (const p of s.points) C.add(P.set(...p));
  C.multiplyScalar(1 / s.points.length);
  const look = C.clone();
  const elev = s.elev + (w / h < 1.1 ? 0.06 : 0);
  const dir = new THREE.Vector3(0, Math.sin(elev), Math.cos(elev));
  const probe = cam.clone();
  probe.clearViewOffset();
  probe.aspect = w / h;
  probe.updateProjectionMatrix();
  const padT = Math.min(s.padTop, h * 0.27);
  const padB = Math.min(s.padBottom, h * 0.27);
  const availY = 2 * (1 - (padT + padB) / h) * 0.97;
  const bounds = (d: number) => {
    probe.position.copy(look).addScaledVector(dir, d);
    probe.lookAt(look);
    probe.updateMatrixWorld(true);
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
    for (const p of s.points) {
      P.set(...p).project(probe);
      x0 = Math.min(x0, P.x);
      x1 = Math.max(x1, P.x);
      y0 = Math.min(y0, P.y);
      y1 = Math.max(y1, P.y);
    }
    return { x0, x1, y0, y1 };
  };
  let lo = 4.2, hi = 26;
  for (let i = 0; i < 18; i++) {
    const d = (lo + hi) / 2;
    const b = bounds(d);
    if (b.x1 - b.x0 <= 1.94 && b.y1 - b.y0 <= availY) hi = d;
    else lo = d;
  }
  const b = bounds(hi);
  // 남은 공간의 한가운데로: NDC → 픽셀
  const midY = (b.y0 + b.y1) / 2 - (padB - padT) / h;
  return { pos: look.clone().addScaledVector(dir, hi), look, ox: ((b.x0 + b.x1) / 2) * (w / 2), oy: -midY * (h / 2) };
}

function Director({ setup, fitKey, hub, fx, calm, push }: { setup: Setup; fitKey: string; hub: AnchorHub; fx: StageFx; calm: boolean; push: boolean }) {
  const st = useRef<{ key: string; kind: string; goal: ReturnType<typeof fit>; pos: THREE.Vector3; look: THREE.Vector3; ox: number; oy: number } | null>(null);
  useFrame(({ camera, size }, raw) => {
    const cam = camera as THREE.PerspectiveCamera;
    const dt = Math.min(raw, 0.05);
    const key = `${fitKey}|${size.width}x${size.height}`;
    let s = st.current;
    if (!s || s.key !== key) {
      const goal = fit(cam, setup, size.width, size.height);
      // 방이 바뀌면 바로 자르고, 같은 방 안에서는 부드럽게 따라간다
      if (!s || s.kind !== setup.kind) s = st.current = { key, kind: setup.kind, goal, pos: goal.pos.clone(), look: goal.look.clone(), ox: goal.ox, oy: goal.oy };
      else {
        s.key = key;
        s.goal = goal;
      }
    }
    const k = 1 - Math.exp(-dt * (push ? 2.4 : 4));
    s.pos.lerp(s.goal.pos, k);
    s.look.lerp(s.goal.look, k);
    s.ox += (s.goal.ox - s.ox) * k;
    s.oy += (s.goal.oy - s.oy) * k;
    const t = nowS();
    aimCamera(cam, s, size, calm ? 0 : Math.sin(t * 0.35) * 0.14, calm ? 0 : shakeOf(fx, t), t);
    hub.project(cam, size.width, size.height);
  });
  return null;
}
function shakeOf(fx: StageFx, t: number) {
  const u = t - fx.shakeAt;
  return u < 0.4 ? fx.shakeAmp * (1 - u / 0.4) : 0;
}
function aimCamera(cam: THREE.PerspectiveCamera, s: { pos: THREE.Vector3; look: THREE.Vector3; ox: number; oy: number }, size: { width: number; height: number }, sway: number, shake: number, t: number) {
  cam.position.copy(s.pos);
  cam.position.x += sway + Math.sin(t * 71) * shake;
  cam.position.y += Math.sin(t * 93) * shake;
  cam.lookAt(s.look);
  cam.setViewOffset(size.width, size.height, s.ox, s.oy, size.width, size.height);
  cam.updateMatrixWorld();
}

/** 원정대 횃불의 빛: 많이 남을수록 넓고 따뜻하게, 다 꺼지면 보랏빛 어둠. */
function Lights({ biome, torch, dark, at, warm }: { biome: number; torch: number; dark: boolean; at: V3; warm: number }) {
  const flame = useRef<THREE.PointLight>(null);
  const back = useRef<THREE.PointLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const p = PALETTE[biome] ?? PALETTE[0];
  useFrame((_, dt) => {
    const t = nowS();
    const k = 1 - Math.exp(-3 * Math.min(dt, 0.05));
    const f = 1 + Math.sin(t * 11) * 0.06 + Math.sin(t * 19.3) * 0.05;
    if (flame.current) {
      flame.current.intensity += ((dark ? 5 : 13 + torch * 26) * f * warm - flame.current.intensity) * Math.min(1, k * 4);
      flame.current.position.set(at[0], at[1], at[2]);
      flame.current.color.set(dark ? "#8f6bff" : "#ffb468");
    }
    if (back.current) back.current.intensity = 16 * (1 + Math.sin(t * 7.7) * 0.08);
    if (hemi.current) hemi.current.intensity += ((dark ? 0.55 : 0.85 + torch * 0.5) - hemi.current.intensity) * k;
  });
  return (
    <>
      <hemisphereLight ref={hemi} args={[p.sky, "#3a2c24", 1]} />
      <directionalLight position={[2.5, 7, 6]} intensity={1.15} color="#ffe9cf" />
      <pointLight ref={flame} intensity={20} distance={15} decay={1.7} />
      <pointLight ref={back} position={[0, 3.2, -3.6]} color={p.accent} intensity={16} distance={11} decay={1.7} />
    </>
  );
}

const N = 180;
const sparkGeo = new THREE.IcosahedronGeometry(1, 0);
const D = new THREE.Object3D();
const COL = new THREE.Color();
class Sparks {
  p = new Float32Array(N * 3);
  v = new Float32Array(N * 3);
  life = new Float32Array(N);
  max = new Float32Array(N);
  g = new Float32Array(N);
  next = 0;
  emit(mesh: THREE.InstancedMesh, at: THREE.Vector3, color: string, n: number, up: boolean) {
    COL.set(color);
    for (let i = 0; i < n; i++) {
      const k = this.next;
      this.next = (k + 1) % N;
      const a = Math.random() * Math.PI * 2;
      const s = up ? 0.3 + Math.random() * 0.5 : 1.3 + Math.random() * 2.6;
      this.p.set([at.x + (up ? Math.cos(a) * 0.35 : 0), at.y - (up ? 0.5 : 0) + Math.random() * 0.3, at.z + (up ? Math.sin(a) * 0.35 : 0.2)], k * 3);
      this.v.set([Math.cos(a) * s * (up ? 0.3 : 1), up ? 1.1 + Math.random() : Math.random() * 2.6, Math.sin(a) * s * (up ? 0.3 : 0.6)], k * 3);
      this.max[k] = this.life[k] = 0.4 + Math.random() * (up ? 0.7 : 0.35);
      this.g[k] = up ? 0 : 7;
      mesh.setColorAt(k, COL);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  step(mesh: THREE.InstancedMesh, dt: number) {
    for (let k = 0; k < N; k++) {
      let s = 0;
      if (this.life[k] > 0) {
        this.life[k] -= dt;
        const j = k * 3;
        this.v[j + 1] -= this.g[k] * dt;
        this.p[j] += this.v[j] * dt;
        this.p[j + 1] += this.v[j + 1] * dt;
        this.p[j + 2] += this.v[j + 2] * dt;
        s = 0.055 * Math.max(0, this.life[k] / this.max[k]);
        D.position.set(this.p[j], this.p[j + 1], this.p[j + 2]);
      }
      D.scale.setScalar(s);
      D.updateMatrix();
      mesh.setMatrixAt(k, D.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
}

/** 타격 불똥 · 회복 빛가루 + 날아가는 마법탄. */
function Effects({ fx }: { fx: StageFx }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const balls = useRef<THREE.Group>(null);
  const [sparks] = useState(() => new Sparks());
  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    const m = mesh.current;
    if (m) {
      for (const b of fx.takeBursts()) {
        const at = fx.spot(b.ref);
        if (at) sparks.emit(m, at, b.color, b.n, b.up);
      }
      sparks.step(m, dt);
    }
    const t = nowS();
    balls.current?.children.forEach((o, i) => {
      const s = fx.shots[fx.shots.length - 1 - i];
      const u = s ? (t - s.at) / SHOT_S : -1;
      const a = s && fx.spot(s.from);
      const b = s && fx.spot(s.to);
      o.visible = !!a && !!b && u >= 0 && u <= 1;
      if (!o.visible || !a || !b || !s) return;
      o.position.lerpVectors(a, b, u);
      o.position.y += Math.sin(u * Math.PI) * 0.55 + 0.25 * (1 - u);
      o.scale.setScalar(0.13 + Math.sin(u * Math.PI) * 0.05);
      ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(s.color);
    });
  });
  return (
    <>
      <instancedMesh ref={mesh} args={[sparkGeo, undefined, N]} frustumCulled={false}>
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <group ref={balls}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <mesh key={i} geometry={sparkGeo} visible={false}>
            <meshBasicMaterial toneMapped={false} />
          </mesh>
        ))}
      </group>
    </>
  );
}

const lineGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const tipGeo = new THREE.CircleGeometry(1, 3).rotateX(-Math.PI / 2);
/** 바닥의 붉은 화살: 어느 적이 누구를 노리는지. 나를 노리면 더 굵고 밝다. */
function AimArrow({ from, to, mine, fx }: { from: string; to: string; mine: boolean; fx: StageFx }) {
  const g = useRef<THREE.Group>(null);
  const bar = useRef<THREE.Mesh>(null);
  const tip = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const a = fx.spot(from);
    const b = fx.spot(to);
    if (!g.current || !bar.current || !tip.current) return;
    g.current.visible = !!a && !!b;
    if (!a || !b) return;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.max(0.2, Math.hypot(dx, dz) - 1.15);
    g.current.position.set(a.x, 0.035, a.z);
    g.current.rotation.y = Math.atan2(dx, dz);
    bar.current.position.z = 0.35 + len / 2;
    bar.current.scale.set(mine ? 0.13 : 0.06, 1, len);
    tip.current.position.z = 0.35 + len;
    const o = (mine ? 0.75 : 0.35) + Math.sin(nowS() * 5) * 0.15;
    (bar.current.material as THREE.MeshBasicMaterial).opacity = o;
    (tip.current.material as THREE.MeshBasicMaterial).opacity = o;
  });
  const color = mine ? "#ff4a3a" : "#ff9a6a";
  return (
    <group ref={g} visible={false}>
      <mesh ref={bar} geometry={lineGeo}>
        <meshBasicMaterial color={color} transparent opacity={0.5} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh ref={tip} geometry={tipGeo} scale={mine ? 0.24 : 0.15} rotation-y={-Math.PI / 2}>
        <meshBasicMaterial color={color} transparent opacity={0.5} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
}

function Fog({ color, near, far }: { color: string; near: number; far: number }) {
  const scene = useThree((s) => s.scene);
  // 안개·배경은 장면에 붙여 두고 값만 바꾼다(있고 없고가 바뀌면 재질이 다시 컴파일된다)
  return (
    <>
      <fog attach="fog" args={[color, near, far]} key={`${scene.uuid}-${color}-${far}`} />
      <color attach="background" args={[color]} />
    </>
  );
}

function World(props: DungeonSceneProps) {
  const { v, view, openDoor, me, names, colors, target, onEnemy, onHero, onVote, onPick, fx, hub, lowDetail, calm } = props;
  const biome = v.floorPlan[v.floorIdx] ?? 0;
  const c = v.phase === "combat" ? v.combat : null;
  const row = useMemo(() => enemyRow(v), [v]);
  const tallest = Math.max(1.4, ...(c?.enemies ?? []).filter((e) => e.hp > 0).map((e) => sizeOf(e.id).h * ENEMY_SCALE));
  const setup = setupOf(v, view, tallest, row.w);
  const bearer = torchbearer(v);
  const torch = v.phase === "pick" ? 0.7 : Math.min(1, v.torch / v.torchMax);
  const dark = v.phase !== "pick" && (v.torch <= 0 || !!c?.dark) && !(v.phase === "ended" && v.outcome?.won);
  const lightAt: V3 = v.phase === "campfire" ? [0, 1.3, 0.3] : v.phase === "pick" ? [0, 3, 3] : [setup.heroes[bearer]?.at[0] ?? 0, 2.3, (setup.heroes[bearer]?.at[2] ?? 1) + (v.phase === "combat" ? -0.7 : 0.9)];
  const owners = useMemo(() => {
    const o: Partial<Record<ClassId, number>> = {};
    v.heroes.forEach((h, s) => h.cls && (o[h.cls] = s));
    return o;
  }, [v.heroes]);
  const live = view === "live";
  const fitKey = `${setup.kind}|${view}|${row.w.toFixed(1)}|${tallest}|${v.seatCount}`;
  const pal = PALETTE[biome] ?? PALETTE[0];
  return (
    <>
      <Fog color={dark ? "#07040f" : pal.fog} near={dark ? 8 : 11} far={dark ? 19 : 27} />
      <StudioEnvironment intensity={0.28} />
      <Lights biome={biome} torch={torch} dark={dark} at={lightAt} warm={v.phase === "campfire" ? 1.5 : 1} />
      <RoomShell biome={biome} wallZ={setup.wallZ} key={`room-${biome}`} />

      {v.phase === "pick" && <PickSet owners={owners} canPick={v.heroes[me].cls === null} onPick={onPick} hub={hub} />}
      {v.phase === "map" && <DoorSet key={setup.kind} doors={v.doors[v.step] ?? []} open={view === "door" ? openDoor : null} votes={v.votes} me={me} onVote={live ? onVote : undefined} hub={hub} z={-2.35} chest={v.room === "treasure"} />}
      {v.phase === "reward" && <TreasureChest key={setup.kind} at={[0, 0, 0.75]} scale={0.62} />}
      {v.phase === "relic" && <RelicSet relics={v.relicOffer} votes={v.votes} me={me} onVote={onVote} hub={hub} />}
      {v.phase === "campfire" && <CampSet />}
      {v.phase === "shop" && <ShopSet />}
      {v.phase === "event" && v.event && <EventSet id={v.event} fx={fx} hub={hub} />}
      {v.phase === "ended" && <EndSet won={!!v.outcome?.won} />}

      {c && (
        <group key={setup.kind}>
          {c.enemies.map((e, i) => (
            <Monster
              key={e.uid}
              refKey={`e${e.uid}`}
              id={e.id}
              scale={ENEMY_SCALE}
              x={row.x.get(e.uid) ?? null}
              z={ENEMY_Z + (i % 2 && c.enemies.length > 2 ? 0.25 : 0)}
              fx={fx}
              hub={hub}
              dead={e.hp <= 0 || view === "win"}
              stunned={e.stun}
              burning={e.burn > 0}
              targetable={live && target === "enemy" && e.hp > 0}
              onClick={live ? () => onEnemy(e.uid) : undefined}
            />
          ))}
          {live &&
            c.enemies.map((e) => {
              if (e.hp <= 0 || e.stun) return null;
              const mv = moveOf(e);
              if (!mv.atk || mv.all) return null;
              const t = attackTarget(c, e);
              return t === null ? null : <AimArrow key={e.uid} from={`e${e.uid}`} to={`h${t}`} mine={t === me} fx={fx} />;
            })}
        </group>
      )}

      {v.heroes.map((h, s) => {
        if (!h.cls) return null;
        const spot = setup.heroes[s];
        const ch = c?.heroes[s];
        return (
          <Hero
            key={s}
            seat={s}
            name={names[s] ?? ""}
            cls={h.cls}
            color={colors[s]}
            at={spot.at}
            yaw={spot.yaw}
            mood={view === "win" ? "cheer" : spot.mood}
            down={(!!ch?.down && view !== "win") || view === "lose"}
            low={h.hp <= h.maxHp * 0.3}
            torch={v.phase !== "pick" && v.phase !== "campfire" && s === bearer ? torch : null}
            shielded={!!ch && ch.block > 0}
            me={s === me}
            targetable={live && !!ch && ((target === "ally" && !ch.down) || (target === "downed" && ch.down))}
            onClick={live && ch ? () => onHero(s) : undefined}
            fx={fx}
            hub={hub}
            lowDetail={lowDetail}
          />
        );
      })}
      <Effects fx={fx} />
      <Director setup={setup} fitKey={fitKey} hub={hub} fx={fx} calm={calm} push={view === "door"} />
    </>
  );
}

function DungeonScene3D(props: DungeonSceneProps & { onReady: () => void }) {
  const { lowDetail, onReady } = props;
  const [warm, setWarm] = useState(false);
  const [ref, onScreen] = useOnScreen<HTMLDivElement>();
  const ready = useCallback(() => {
    setWarm(true);
    onReady();
  }, [onReady]);
  return (
    <div ref={ref} className="absolute inset-0">
      <Canvas
        frameloop={warm && onScreen ? "always" : "never"}
        dpr={lowDetail ? [1, 1.75] : [1, 2]}
        gl={{ antialias: true, powerPreference: "high-performance" }}
        camera={{ fov: 36, near: 0.3, far: 60, position: [0, 4, 11] }}
        onCreated={fastShaders}
        style={{ touchAction: "pan-y" }}
        aria-hidden
      >
        <World {...props} />
        <AdaptiveResolution />
        <PerfHud />
        {!lowDetail && <PostFx bloom={0.45} ao={false} />}
        <PrewarmGate onReady={ready} />
      </Canvas>
    </div>
  );
}
export default memo(DungeonScene3D);
