"use client";

import { memo, useEffect, useMemo, useRef, type MutableRefObject } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { resolveLook } from "@/games/shared/three/SeatedPerson";
import { roomCharacterOf, useRoomCharacters } from "@/lib/character/roomCharacters";
import { AdaptiveResolution } from "@/games/shared/three/sceneFx";
import { fastShaders } from "@/games/shared/three/glSetup";
import { applyCameraKick } from "@/games/shared/impact";
import { AIM_MS, BALL_INFO, BOMB_MS, BOMB_R, ROLL_MS, SWING_MS, TOOL_INFO, makeArena, type ArenaKind } from "../data";
import { wallPoint } from "../physics";
import { ownerOf, swinging, type MatchState, type PlayerState } from "../sim";
import { ballColor, pathToMe, seatColor, type FxItem, type SceneShared } from "../stage";
import Dodger, { type DodgerFrame, type DodgerMode } from "./Dodger";

/**
 * 공벼락 3D 무대 (룰북 §9): 먹구름 위에 떠 있는 경기장. 바닥 무늬와 빛나는 벽(네모·기둥·원형), 벽 너머 관중,
 * 조준 중인 대포와 빨간 조준선, 공(인스턴스 · 그림자 · 나에게 오는 길), 폭탄이 터질 원, 코인,
 * 관중 대포, 캐릭터, 연출, 카메라(따라가기 / 위에서).
 * 이름표는 DOM(보드)이 그리고 여기서는 매 프레임 화면 좌표만 계산해 옮긴다.
 */

type Shared = MutableRefObject<SceneShared>;

export interface StageSceneProps {
  shared: Shared;
  names: Record<number, string>;
  seatCount: number;
  mySeat: number;
  arena: ArenaKind;
  quality: "high" | "low";
  fx: FxItem[];
  onFps?: (fps: number) => void;
}

const MAXB = 40;
const MAX_DOTS = 160;
const WALL_H = 0.7;

const THEME: Record<ArenaKind, { a: string; b: string; line: string; glow: string }> = {
  court: { a: "#27416b", b: "#223a61", line: "#7dd3fc", glow: "#38bdf8" },
  pillars: { a: "#5a4632", b: "#4f3d2c", line: "#fcd9a0", glow: "#fbbf24" },
  ring: { a: "#4a2f63", b: "#412957", line: "#f0abfc", glow: "#e879f9" },
};

/* ── 경기장 ─────────────────────────────────────────────────────────── */

function floorTexture(kind: ArenaKind): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!;
  const th = THEME[kind];
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 8; j++) {
      g.fillStyle = (i + j) % 2 ? th.a : th.b;
      g.fillRect(i * 64, j * 64, 64, 64);
    }
  g.strokeStyle = th.line;
  g.globalAlpha = 0.55;
  g.lineWidth = 5;
  g.beginPath();
  g.arc(256, 256, 78, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  if (kind === "ring") g.arc(256, 256, 236, 0, Math.PI * 2);
  else g.rect(18, 18, 476, 476);
  g.stroke();
  // 가운데 번개 무늬
  g.globalAlpha = 0.4;
  g.fillStyle = th.line;
  g.beginPath();
  for (const [x, y] of [[270, 200], [226, 266], [252, 266], [240, 314], [288, 244], [260, 244]]) g.lineTo(x, y);
  g.closePath();
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const Arena = memo(function Arena({ kind, seatCount }: { kind: ArenaKind; seatCount: number }) {
  const A = useMemo(() => makeArena(kind, seatCount), [kind, seatCount]);
  const tex = useMemo(() => floorTexture(kind), [kind]);
  useEffect(() => () => tex.dispose(), [tex]);
  const th = THEME[kind];
  const h = A.half;
  const ring = kind === "ring";
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        {ring ? <circleGeometry args={[h, 64]} /> : <planeGeometry args={[h * 2, h * 2]} />}
        <meshStandardMaterial map={tex} roughness={0.75} />
      </mesh>
      {/* 떠 있는 받침 */}
      <mesh position-y={-0.62} rotation-y={ring ? 0 : Math.PI / 4}>
        <cylinderGeometry args={ring ? [h + 0.35, h * 0.7, 1.2, 48] : [(h + 0.35) * Math.SQRT2, h, 1.2, 4]} />
        <meshStandardMaterial color="#1c2436" roughness={0.9} flatShading />
      </mesh>
      {/* 벽: 얇고 비치게 — 앞쪽 벽이 몸과 공을 가리지 않도록 */}
      {ring ? (
        <>
          <mesh position-y={WALL_H / 2}>
            <cylinderGeometry args={[h + 0.06, h + 0.06, WALL_H, 72, 1, true]} />
            <meshBasicMaterial color={th.glow} transparent opacity={0.16} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
          <mesh rotation-x={Math.PI / 2} position-y={WALL_H}>
            <torusGeometry args={[h + 0.06, 0.05, 8, 96]} />
            <meshBasicMaterial color={th.glow} toneMapped={false} />
          </mesh>
        </>
      ) : (
        [0, 1, 2, 3].map((i) => (
          <group key={i} rotation-y={(i * Math.PI) / 2}>
            <mesh position={[0, WALL_H / 2, h + 0.06]}>
              <planeGeometry args={[h * 2 + 0.2, WALL_H]} />
              <meshBasicMaterial color={th.glow} transparent opacity={0.16} side={THREE.DoubleSide} depthWrite={false} />
            </mesh>
            <mesh position={[0, WALL_H, h + 0.06]}>
              <boxGeometry args={[h * 2 + 0.2, 0.09, 0.09]} />
              <meshBasicMaterial color={th.glow} toneMapped={false} />
            </mesh>
          </group>
        ))
      )}
      {A.pillars.map((p, i) => (
        <group key={i} position={[p.x, 0, p.z]}>
          <mesh position-y={0.75} castShadow receiveShadow>
            <cylinderGeometry args={[p.r * 0.92, p.r, 1.5, 20]} />
            <meshStandardMaterial color="#d6c3a1" roughness={0.8} />
          </mesh>
          <mesh position-y={1.56}>
            <cylinderGeometry args={[p.r * 1.08, p.r * 1.08, 0.14, 20]} />
            <meshStandardMaterial color="#a88a5c" roughness={0.8} />
          </mesh>
        </group>
      ))}
    </group>
  );
});

const m4 = new THREE.Matrix4();
const q4 = new THREE.Quaternion();
const e4 = new THREE.Euler();
const p4 = new THREE.Vector3();
const s4 = new THREE.Vector3();
const c4 = new THREE.Color();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/** 벽 너머 관중: 머리 + 몸이 들썩인다. 누가 맞으면 더 크게 뛴다 */
const Crowd = memo(function Crowd({ kind, seatCount, high, shared }: { kind: ArenaKind; seatCount: number; high: boolean; shared: Shared }) {
  const n = high ? 120 : 60;
  const ref = useRef<THREE.InstancedMesh>(null);
  const spots = useMemo(() => {
    const A = makeArena(kind, seatCount);
    return Array.from({ length: n }, (_, i) => {
      const row = i % 3;
      const a = (i / n) * Math.PI * 2;
      const w = wallPoint(a, A, -1.7 - row * 0.9);
      return { x: w.x, z: w.z, y: -0.1 + row * 0.45, ph: (i * 2.39) % 6.28 };
    });
  }, [kind, seatCount, n]);
  useEffect(() => {
    const m = ref.current;
    if (m) for (let i = 0; i < n; i++) m.setColorAt(i, c4.setHSL(((i * 47) % 360) / 360, 0.45, 0.5));
    if (m?.instanceColor) m.instanceColor.needsUpdate = true;
  }, [n]);
  useFrame(({ clock }) => {
    const m = ref.current;
    if (!m) return;
    const t = clock.elapsedTime;
    const wild = 0.12 + shared.current.shake * 0.5;
    for (let i = 0; i < n; i++) {
      const s = spots[i];
      // 앞쪽(카메라 쪽) 관중은 낮춰서 경기장을 가리지 않게
      const front = s.z > 0 && Math.abs(s.x) < s.z * 1.1 ? 0.6 : 0;
      m4.compose(p4.set(s.x, s.y - front + Math.abs(Math.sin(t * 4 + s.ph)) * wild, s.z), q4.identity(), s4.set(0.28, 0.42, 0.28));
      m.setMatrixAt(i, m4);
    }
    m.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, n]} frustumCulled={false}>
      <capsuleGeometry args={[0.7, 0.9, 4, 10]} />
      <meshStandardMaterial roughness={0.9} />
    </instancedMesh>
  );
});

/* ── 공 · 조준선 · 코인 ─────────────────────────────────────────────── */

function ballTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, 256, 128);
  g.strokeStyle = "rgba(0,0,0,0.42)";
  g.lineWidth = 6;
  for (const y of [42, 86]) {
    g.beginPath();
    for (let x = 0; x <= 256; x += 8) g.lineTo(x, y + Math.sin((x / 256) * Math.PI * 4) * 16);
    g.stroke();
  }
  g.fillStyle = "rgba(255,255,255,0.9)";
  g.fillRect(0, 58, 256, 10);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const Balls = memo(function Balls({ shared }: { shared: Shared }) {
  const balls = useRef<THREE.InstancedMesh>(null);
  const shadows = useRef<THREE.InstancedMesh>(null);
  const eyes = useRef<THREE.InstancedMesh>(null);
  const dots = useRef<THREE.InstancedMesh>(null);
  const bombs = useRef<THREE.Group>(null);
  const spin = useRef(new Map<number, THREE.Quaternion>());
  const tex = useMemo(() => ballTexture(), []);
  const sphere = useMemo(() => new THREE.SphereGeometry(1, 24, 16), []);
  const disc = useMemo(() => new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), []);
  useEffect(
    () => () => {
      tex.dispose();
      sphere.dispose();
      disc.dispose();
    },
    [tex, sphere, disc],
  );
  useEffect(() => {
    // 색 버퍼를 첫 프레임 전에 만들어 둔다 (나중에 생기면 셰이더를 다시 만든다)
    if (balls.current) for (let i = 0; i < MAXB; i++) balls.current.setColorAt(i, c4.set("#ffffff"));
  }, []);
  useFrame((_, dtRaw) => {
    const B = balls.current;
    const S = shadows.current;
    const E = eyes.current;
    const D = dots.current;
    const sh = shared.current;
    const snap = sh.buf.latest();
    if (!B || !S || !E || !D || !snap) return;
    const now = performance.now();
    const dt = Math.min(dtRaw, 0.05);
    const t = sh.buf.viewNow(now);
    const list = sh.buf.balls(now);
    const meP = snap.players[sh.mySeat];
    const me = meP?.alive && snap.phase === "fight" ? sh.buf.ahead(sh.mySeat, now) : null;
    const alive = new Set<number>();
    let di = 0;
    let bi = 0;
    for (let i = 0; i < MAXB; i++) {
      const b = list[i];
      if (!b) {
        B.setMatrixAt(i, ZERO);
        S.setMatrixAt(i, ZERO);
        E.setMatrixAt(i, ZERO);
        continue;
      }
      alive.add(b.id);
      let q = spin.current.get(b.id);
      if (!q) spin.current.set(b.id, (q = new THREE.Quaternion()));
      e4.set((b.vz * dt) / b.r, 0, (-b.vx * dt) / b.r);
      q.premultiply(q4.setFromEuler(e4));
      const y = b.r + 0.03;
      m4.compose(p4.set(b.x, y, b.z), q, s4.setScalar(b.r));
      B.setMatrixAt(i, m4);
      // 폭탄은 터질 때가 가까울수록 빠르게 깜빡인다
      const fuse = b.kind === "bomb" ? (t - b.born) / BOMB_MS : 0;
      const blink = fuse > 0 && Math.sin(t * (0.008 + fuse * 0.03)) > 0.3;
      B.setColorAt(i, c4.set(blink ? "#ffffff" : ballColor(b, t, ownerOf(b))));
      m4.compose(p4.set(b.x, 0.014, b.z), q4.identity(), s4.set(b.r, 1, b.r));
      S.setMatrixAt(i, m4);
      if (b.kind === "seek") {
        const sp = Math.hypot(b.vx, b.vz) || 1;
        m4.compose(p4.set(b.x + (b.vx / sp) * b.r * 0.78, y + b.r * 0.4, b.z + (b.vz / sp) * b.r * 0.78), q4.identity(), s4.setScalar(b.r * 0.42));
        E.setMatrixAt(i, m4);
      } else E.setMatrixAt(i, ZERO);
      const bg = bombs.current?.children[bi];
      if (b.kind === "bomb" && bg) {
        bi++;
        bg.visible = true;
        bg.position.set(b.x, 0.02, b.z);
        bg.children[1].scale.setScalar(Math.max(0.05, Math.min(1, fuse)));
      }
      if (me) {
        const path = pathToMe(b, t, snap.arena, me, sh.mySeat);
        if (path)
          for (let k = 0; k < path.length && di < MAX_DOTS; k += 6) {
            m4.compose(p4.set(path[k], 0.03, path[k + 1]), q4.identity(), s4.set(b.r * 0.42, 1, b.r * 0.42));
            D.setMatrixAt(di++, m4);
          }
      }
    }
    for (let i = di; i < MAX_DOTS; i++) D.setMatrixAt(i, ZERO);
    bombs.current?.children.forEach((c, i) => {
      if (i >= bi) c.visible = false;
    });
    if (spin.current.size > MAXB * 2) for (const id of spin.current.keys()) if (!alive.has(id)) spin.current.delete(id);
    for (const m of [B, S, E, D]) m.instanceMatrix.needsUpdate = true;
    if (B.instanceColor) B.instanceColor.needsUpdate = true;
  });
  return (
    <group>
      <instancedMesh ref={dots} args={[disc, undefined, MAX_DOTS]} frustumCulled={false}>
        <meshBasicMaterial color="#ff5d5d" transparent opacity={0.75} depthWrite={false} toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={shadows} args={[disc, undefined, MAXB]} frustumCulled={false}>
        <meshBasicMaterial color="#000000" transparent opacity={0.4} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={balls} args={[sphere, undefined, MAXB]} castShadow frustumCulled={false}>
        <meshStandardMaterial map={tex} roughness={0.35} metalness={0.05} emissive="#ffffff" emissiveIntensity={0.06} />
      </instancedMesh>
      <instancedMesh ref={eyes} args={[sphere, undefined, MAXB]} frustumCulled={false}>
        <meshBasicMaterial color="#ffffff" />
      </instancedMesh>
      <group ref={bombs}>
        {Array.from({ length: 8 }, (_, i) => (
          <group key={i} visible={false}>
            <mesh rotation-x={-Math.PI / 2}>
              <ringGeometry args={[BOMB_R - 0.08, BOMB_R, 48]} />
              <meshBasicMaterial color="#ff4d4d" transparent opacity={0.9} depthWrite={false} toneMapped={false} />
            </mesh>
            <mesh rotation-x={-Math.PI / 2} position-y={-0.004}>
              <circleGeometry args={[BOMB_R, 40]} />
              <meshBasicMaterial color="#ef4444" transparent opacity={0.28} depthWrite={false} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
});

/** 조준 중인 대포 + 바닥의 조준선(쏠 때가 가까울수록 굵고 진하게) */
const Cannons = memo(function Cannons({ shared }: { shared: Shared }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    const g = ref.current;
    const sh = shared.current;
    const snap = sh.buf.latest();
    if (!g || !snap) return;
    const t = sh.buf.viewNow(performance.now());
    g.children.forEach((c, i) => {
      const a = snap.aims[i];
      c.visible = !!a;
      if (!a) return;
      const sp = Math.hypot(a.vx, a.vz) || 1;
      const k = Math.max(0, Math.min(1, 1 - (a.fireAt - t) / AIM_MS));
      c.position.set(a.x, 0, a.z);
      c.rotation.y = Math.atan2(a.vx / sp, a.vz / sp);
      const [gun, line] = c.children as THREE.Mesh[];
      gun.position.z = -0.75 - k * 0.12;
      const big = 0.7 + BALL_INFO[a.kind].r * 0.8;
      gun.scale.setScalar(big);
      line.scale.set((0.35 + k * 0.9) * BALL_INFO[a.kind].r * 2, 1, 1);
      const mat = line.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.18 + k * 0.5;
      mat.color.set(BALL_INFO[a.kind].color);
    });
  });
  return (
    <group ref={ref}>
      {Array.from({ length: 9 }, (_, i) => (
        <group key={i} visible={false}>
          <mesh rotation-x={Math.PI / 2} position={[0, 0.45, -0.75]}>
            <cylinderGeometry args={[0.32, 0.44, 0.95, 16]} />
            <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.4} />
          </mesh>
          <mesh rotation-x={-Math.PI / 2} position={[0, 0.022, 5.5]}>
            <planeGeometry args={[1, 11]} />
            <meshBasicMaterial transparent depthWrite={false} toneMapped={false} />
          </mesh>
        </group>
      ))}
    </group>
  );
});

const Coins = memo(function Coins({ shared }: { shared: Shared }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const snap = shared.current.buf.latest();
    if (!snap) return;
    ref.current?.children.forEach((c, i) => {
      const it = snap.coins[i];
      const left = it ? it.until - snap.t : 0;
      c.visible = !!it && (left > 2000 || Math.sin(clock.elapsedTime * 16) > -0.2);
      if (!it) return;
      c.position.set(it.x, 0.5 + Math.sin(clock.elapsedTime * 3 + i) * 0.07, it.z);
      c.rotation.y = clock.elapsedTime * 3;
    });
  });
  return (
    <group ref={ref}>
      {[0, 1, 2].map((i) => (
        <group key={i} visible={false}>
          <mesh rotation-x={Math.PI / 2}>
            <cylinderGeometry args={[0.27, 0.27, 0.07, 24]} />
            <meshStandardMaterial color="#facc15" metalness={0.55} roughness={0.25} emissive="#a16207" emissiveIntensity={0.6} />
          </mesh>
        </group>
      ))}
    </group>
  );
});

/** 🎪 탈락한 사람의 관중 대포 (자리 색) + 내 조준선 */
const SpectatorCannons = memo(function SpectatorCannons({ shared, seatCount, mySeat }: { shared: Shared; seatCount: number; mySeat: number }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    const snap = shared.current.buf.latest();
    if (!snap) return;
    const on = snap.options.cannon && snap.phase === "fight";
    ref.current?.children.forEach((c, seat) => {
      const p = snap.players[seat];
      c.visible = on && !!p && !p.alive && !p.falling;
      if (!c.visible) return;
      const w = wallPoint(p.aim, snap.arena, -0.75);
      c.position.set(w.x, 0, w.z);
      c.rotation.y = Math.atan2(-w.x, -w.z);
      c.children[0].scale.setScalar(snap.t >= p.shotCdAt ? 1.15 : 0.8);
    });
  });
  return (
    <group ref={ref}>
      {Array.from({ length: seatCount }, (_, seat) => (
        <group key={seat} visible={false}>
          <group>
            <mesh rotation-x={Math.PI / 2.3} position-y={0.75}>
              <cylinderGeometry args={[0.3, 0.42, 1.1, 16]} />
              <meshStandardMaterial color={seatColor(seat)} roughness={0.4} metalness={0.2} />
            </mesh>
            <mesh position-y={0.25}>
              <boxGeometry args={[0.8, 0.5, 0.6]} />
              <meshStandardMaterial color="#1f2937" />
            </mesh>
          </group>
          {seat === mySeat && (
            <mesh rotation-x={-Math.PI / 2} position={[0, 0.03, 5]}>
              <planeGeometry args={[0.3, 9]} />
              <meshBasicMaterial color="#ffffff" transparent opacity={0.4} depthWrite={false} />
            </mesh>
          )}
        </group>
      ))}
    </group>
  );
});

/* ── 캐릭터 ─────────────────────────────────────────────────────────── */

export function modeOf(s: MatchState, p: PlayerState, t = s.t): DodgerMode {
  if (s.phase === "gameOver") return s.options.mode === "party" && s.ranks?.[p.seat] === 1 ? "cheer" : "sad";
  if (s.phase === "shop") return "idle";
  if (!p.alive) return "down";
  if (s.phase === "roundEnd") return "cheer";
  if (t < p.rollUntil) return "roll";
  if (swinging(p, t)) return "swing";
  if (p.air === "stagger") return "stagger";
  if (p.air === "jump") return "jump";
  return Math.hypot(p.vx, p.vz) > 0.6 ? "run" : "idle";
}

const Slot = memo(function Slot({ seat, name, mine, shared, lowDetail, half }: { seat: number; name: string; mine: boolean; shared: Shared; lowDetail: boolean; half: boolean }) {
  const chars = useRoomCharacters((st) => st.byName);
  const look = useMemo(() => resolveLook(seat, ["none"], roomCharacterOf(chars, name)), [seat, chars, name]);
  const frame = useRef<DodgerFrame>({ x: 0, y: 0, z: 0, face: 0, mode: "idle", speed: 0, visible: false, shield: false, roll: 0, swing: 0, down: 0, tool: "bat" });
  const last = useRef(0);
  const read = () => {
    const sh = shared.current;
    const f = frame.current;
    const snap = sh.buf.latest();
    const now = performance.now();
    const mineNow = seat === sh.mySeat ? sh.buf.myself(now) : null;
    const p = mineNow ?? snap?.players[seat];
    const pose = p ? sh.buf.pose(seat, sh.mySeat, now) : null;
    if (!snap || !p || !pose) {
      f.visible = false;
      return f;
    }
    const t = mineNow ? sh.buf.viewNow(now) : sh.buf.hostNow(now);
    f.x = pose.x;
    f.y = pose.y;
    f.z = pose.z;
    f.face = pose.face;
    f.mode = mineNow ? modeOf(snap, p, t) : modeOf(snap, p);
    // 다 쓰러진 뒤 1.2초면 치운다 (바닥에 누운 몸이 공을 가리지 않게)
    f.visible = p.alive || snap.phase !== "fight" || snap.t - p.outAt < 1600;
    f.speed = Math.min(1, Math.hypot(p.vx, p.vz) / 5.5);
    f.shield = p.alive && snap.phase === "fight" && t < p.shieldUntil;
    f.roll = Math.max(0, Math.min(1, 1 - (p.rollUntil - t) / ROLL_MS));
    f.swing = Math.max(0, Math.min(1, (t - p.swingAt) / SWING_MS));
    f.tool = p.tool;
    const dt = Math.min(0.05, (now - (last.current || now)) / 1000);
    last.current = now;
    f.down += ((f.mode === "down" ? 1 : 0) - f.down) * Math.min(1, dt * 9);
    return f;
  };
  return <Dodger look={look} seed={seat * 13 + 3} color={seatColor(seat)} mine={mine} lowDetail={lowDetail} half={half} read={read} />;
});

/* ── 연출 ───────────────────────────────────────────────────────────── */

const ringGeo = new THREE.RingGeometry(0.84, 1, 48);
const shardGeo = new THREE.OctahedronGeometry(0.11, 0);

const Ring = memo(function Ring({ at, x, z, color, radius, life = 480 }: { at: number; x: number; z: number; color: string; radius: number; life?: number }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const m = ref.current;
    if (!m) return;
    const u = (performance.now() - at) / life;
    m.visible = u >= 0 && u < 1;
    if (!m.visible) return;
    const e = 1 - (1 - u) * (1 - u);
    m.scale.setScalar(radius * (0.2 + e * 0.8));
    (m.material as THREE.MeshBasicMaterial).opacity = (1 - u) * 0.9;
  });
  return (
    <mesh ref={ref} geometry={ringGeo} position={[x, 0.05, z]} rotation-x={-Math.PI / 2} visible={false}>
      <meshBasicMaterial color={color} transparent depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
    </mesh>
  );
});

const Burst = memo(function Burst({ at, x, z, color, n = 10, power = 4.5, life = 700 }: { at: number; x: number; z: number; color: string; n?: number; power?: number; life?: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useFrame(() => {
    const m = ref.current;
    if (!m) return;
    const u = (performance.now() - at) / life;
    m.visible = u >= 0 && u < 1;
    if (!m.visible) return;
    const t = (u * life) / 1000;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (i % 3) * 0.4;
      const up = 0.6 + ((i * 7) % 5) * 0.2;
      e4.set(t * 9, t * (5 + i), 0);
      m4.compose(p4.set(Math.cos(a) * power * t * 0.7, Math.max(0.05, 0.5 + up * power * t - 6 * t * t), Math.sin(a) * power * t * 0.7), q4.setFromEuler(e4), s4.setScalar(1.2 - u));
      m.setMatrixAt(i, m4);
    }
    m.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[shardGeo, undefined, n]} position={[x, 0, z]} visible={false} frustumCulled={false}>
      <meshBasicMaterial color={color} toneMapped={false} />
    </instancedMesh>
  );
});

const FxLayer = memo(function FxLayer({ items }: { items: FxItem[] }) {
  return (
    <group>
      {items.map(({ ev, at }) => {
        switch (ev.k) {
          case "hit":
            return (
              <group key={ev.id}>
                <Ring at={at} x={ev.x} z={ev.z} color="#ffffff" radius={2.2} />
                <Burst at={at} x={ev.x} z={ev.z} color={seatColor(ev.s)} n={14} power={6} />
              </group>
            );
          case "boom":
            return (
              <group key={ev.id}>
                <Ring at={at} x={ev.x} z={ev.z} color="#ffb020" radius={BOMB_R * 1.15} life={420} />
                <Burst at={at} x={ev.x} z={ev.z} color="#ff7a1a" n={18} power={7} />
              </group>
            );
          case "tool":
            return ev.tool === "bat" || ev.tool === "shield" ? null : <Ring key={ev.id} at={at} x={ev.x} z={ev.z} color={TOOL_INFO[ev.tool].color} radius={ev.r} life={ev.tool === "frost" ? 700 : 420} />;
          case "return":
            return <Burst key={ev.id} at={at} x={ev.x} z={ev.z} color="#fde68a" n={7} power={4} life={420} />;
          case "fire":
            return <Ring key={ev.id} at={at} x={ev.x} z={ev.z} color={BALL_INFO[ev.kind].color} radius={1.1} life={300} />;
          case "shot":
            return <Ring key={ev.id} at={at} x={ev.x} z={ev.z} color={seatColor(ev.s)} radius={1.4} life={360} />;
          case "split":
          case "pop":
            return <Burst key={ev.id} at={at} x={ev.x} z={ev.z} color={BALL_INFO[ev.k === "pop" ? ev.kind : "split"].color} n={8} power={3.5} life={450} />;
          case "coin":
            return <Ring key={ev.id} at={at} x={ev.x} z={ev.z} color="#facc15" radius={0.9} life={360} />;
          case "bump":
            return <Ring key={ev.id} at={at} x={ev.x} z={ev.z} color={seatColor(ev.a)} radius={1.1} life={380} />;
          default:
            return null;
        }
      })}
    </group>
  );
});

/* ── 하늘 · 빛 ──────────────────────────────────────────────────────── */

const Sky = memo(function Sky({ shared }: { shared: Shared }) {
  const amb = useRef<THREE.AmbientLight>(null);
  const clouds = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const m = clouds.current;
    if (!m) return;
    for (let i = 0; i < 46; i++) {
      const a = i * 2.399;
      const r = 13 + (i % 9) * 3.2;
      m4.compose(p4.set(Math.cos(a) * r, -4.5 - (i % 4) * 0.8, Math.sin(a) * r), q4.identity(), s4.set(3.4 + (i % 5), 1.1 + (i % 3) * 0.3, 3 + (i % 4)));
      m.setMatrixAt(i, m4);
    }
    m.instanceMatrix.needsUpdate = true;
  }, []);
  useFrame(({ clock }) => {
    if (clouds.current) clouds.current.rotation.y = clock.elapsedTime * 0.01;
    // ⛈️ 공벼락: 3초쯤마다 부드럽게 한 번 밝아진다 (빠른 깜빡임은 쓰지 않는다)
    const storm = shared.current.buf.latest()?.storm;
    const u = (clock.elapsedTime % 3.1) / 0.5;
    if (amb.current) amb.current.intensity = 0.75 + (storm && u < 1 ? Math.sin(u * Math.PI) * 0.7 : 0);
  });
  return (
    <>
      <ambientLight ref={amb} intensity={0.75} color="#dbe7ff" />
      <instancedMesh ref={clouds} args={[undefined, undefined, 46]} frustumCulled={false}>
        <sphereGeometry args={[1, 12, 8]} />
        <meshStandardMaterial color="#5b6b8c" roughness={1} />
      </instancedMesh>
    </>
  );
});

/* ── 카메라 + 이름표 ─────────────────────────────────────────────── */

const v3 = new THREE.Vector3();
interface RigState {
  x: number;
  z: number;
  dist: number;
  tilt: number;
  init: boolean;
}

/** 카메라 따라가기 + 이름표 옮기기 (매 프레임). 공유 객체·DOM을 고치므로 컴포넌트 밖 함수로 둔다. */
function rigFrame(camera: THREE.Camera, size: { width: number; height: number }, dtRaw: number, sh: SceneShared, st: RigState) {
  const snap = sh.buf.latest();
  if (!snap) return;
  const dt = Math.min(dtRaw, 0.05);
  const now = performance.now();
  const cam = camera as THREE.PerspectiveCamera;
  const aspect = size.width / Math.max(1, size.height);
  const me = snap.players[sh.mySeat];
  const mine = me?.alive && snap.phase !== "gameOver" ? sh.buf.ahead(sh.mySeat, now) : null;
  const half = snap.arena.half + 0.9;
  const tan = Math.tan((cam.fov * Math.PI) / 360);
  const tilt = sh.cam === "top" ? 1.42 : 0.92;
  // 넓은 화면은 경기장 전체, 세로 화면은 내 주변 12m쯤을 보며 따라간다
  const seeW = aspect > 1.15 ? half : Math.min(half, 6.2);
  const dist = Math.max(seeW / (tan * aspect), (half * (sh.cam === "top" ? 1.02 : 0.84)) / tan) * (aspect > 1.15 ? 1.02 : 0.98);
  const follow = Math.max(0.16, 1 - seeW / half);
  const tx = mine ? mine.x * Math.min(1, follow * 1.35) : 0;
  const tz = (mine ? mine.z * 0.16 : 0) + (sh.cam === "top" ? 0 : 0.5);
  const k = st.init ? 1 - Math.exp(-dt * 6) : 1;
  st.init = true;
  st.x += (tx - st.x) * k;
  st.z += (tz - st.z) * k;
  st.dist += (dist - st.dist) * k;
  st.tilt += (tilt - st.tilt) * k;
  const shake = sh.shake;
  sh.shake = Math.max(0, shake - dt * 2.5);
  const jx = shake > 0 ? (Math.sin(now * 0.09) + Math.sin(now * 0.23)) * 0.1 * shake : 0;
  camera.position.set(st.x + jx, Math.sin(st.tilt) * st.dist, st.z + Math.cos(st.tilt) * st.dist);
  camera.lookAt(st.x + jx * 0.5, 0, st.z);
  applyCameraKick(camera, 0.3, now);
  camera.updateMatrixWorld();
  for (let seat = 0; seat < sh.labels.length; seat++) {
    const el = sh.labels[seat];
    if (!el) continue;
    const p = snap.players[seat];
    const b = p && (p.alive || snap.phase === "gameOver") ? sh.buf.pose(seat, sh.mySeat, now) : null;
    if (b) v3.set(b.x, b.y + 1.65, b.z).project(camera);
    if (!b || v3.z > 1) {
      el.style.display = "none";
      continue;
    }
    el.style.display = "";
    el.style.transform = `translate(${((v3.x * 0.5 + 0.5) * size.width).toFixed(1)}px, ${((-v3.y * 0.5 + 0.5) * size.height).toFixed(1)}px) translate(-50%, -100%)`;
  }
}

function CameraRig({ shared }: { shared: Shared }) {
  const st = useRef<RigState>({ x: 0, z: 0, dist: 20, tilt: 0.92, init: false });
  useFrame(({ camera, size }, dt) => rigFrame(camera, size, dt, shared.current, st.current));
  return null;
}

function FpsProbe({ onFps }: { onFps?: (fps: number) => void }) {
  const acc = useRef({ frames: 0, time: 0 });
  useFrame((_, dt) => {
    const a = acc.current;
    a.frames += 1;
    a.time += Math.min(dt, 0.5);
    if (a.time < 2) return;
    onFps?.(a.frames / a.time);
    a.frames = 0;
    a.time = 0;
  });
  return null;
}

export default function StageScene({ shared, names, seatCount, mySeat, arena, quality, fx, onFps }: StageSceneProps) {
  const high = quality === "high";
  return (
    <Canvas onCreated={fastShaders} shadows={high} dpr={high ? [1, 1.75] : [1, 1.4]} gl={{ antialias: high, powerPreference: "high-performance" }} camera={{ fov: 42, position: [0, 16, 13], near: 0.5, far: 140 }} style={{ touchAction: "none" }}>
      <color attach="background" args={["#1b2540"]} />
      <fog attach="fog" args={["#1b2540", 34, 80]} />
      <hemisphereLight args={["#cfe3ff", "#2a2140", 0.9]} />
      <directionalLight position={[5, 14, 7]} intensity={1.7} color="#fff4e0" castShadow={high} shadow-mapSize-width={1024} shadow-mapSize-height={1024} shadow-camera-left={-12} shadow-camera-right={12} shadow-camera-top={12} shadow-camera-bottom={-12} shadow-camera-near={1} shadow-camera-far={40} shadow-bias={-0.0008} />
      <Sky shared={shared} />
      <Arena kind={arena} seatCount={seatCount} />
      <Crowd key={high ? "h" : "l"} kind={arena} seatCount={seatCount} high={high} shared={shared} />
      <Cannons shared={shared} />
      <Balls shared={shared} />
      <Coins shared={shared} />
      <SpectatorCannons shared={shared} seatCount={seatCount} mySeat={mySeat} />
      {Array.from({ length: seatCount }, (_, seat) => (
        <Slot key={seat} seat={seat} name={names[seat] ?? ""} mine={seat === mySeat} shared={shared} lowDetail={!high || (seatCount > 5 && seat !== mySeat)} half={!high && seat !== mySeat} />
      ))}
      <FxLayer items={fx} />
      <CameraRig shared={shared} />
      <FpsProbe onFps={onFps} />
      <AdaptiveResolution max={high ? 1.75 : 1.4} />
    </Canvas>
  );
}
