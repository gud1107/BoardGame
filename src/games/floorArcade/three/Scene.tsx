"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, type MutableRefObject } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { resolveLook } from "@/games/shared/three/SeatedPerson";
import { roomCharacterOf, useRoomCharacters } from "@/lib/character/roomCharacters";
import { AdaptiveResolution, StudioEnvironment } from "@/games/shared/three/sceneFx";
import { fastShaders } from "@/games/shared/three/glSetup";
import { applyCameraKick } from "@/games/shared/impact";
import { CELL, DEEP, MODE_INFO, SEAT_COLORS, SPEED } from "../data";
import { countAt, goneAt, gridOf, lightAt, planOf, segAt, tileAt, tileX, tileZ, type Grid } from "../floor";
import { ballAt, isOut } from "../sim";
import { ICON_TEXT, floorLook, modeNow, tickLocal, type SceneShared, type TileLook } from "../stage";
import Runner, { type RunnerFrame } from "./Runner";

/**
 * 바닥 오락실 3D 무대: LED 바닥 칸이 진짜로 떨어졌다가 다시 솟는다. 구덩이 밑은 푹신한 볼풀.
 * 바닥 상태는 `floorLook`(내 화면 기준)이 정하고 여기서는 칸을 떨어뜨리고 올리는 몸짓만 만든다.
 * 이름표는 DOM(보드)이 그리고 좌표만 옮긴다. 세로 화면이면 무대를 세워서 본다(`turned`).
 */

const m4 = new THREE.Matrix4();
const v3 = new THREE.Vector3();
const q4 = new THREE.Quaternion();
const s3 = new THREE.Vector3();
const e3 = new THREE.Euler();
const col = new THREE.Color();
const colors = new Map<string, THREE.Color>();
const colorOf = (c: string) => {
  let v = colors.get(c);
  if (!v) colors.set(c, (v = new THREE.Color(c)));
  return v;
};

function flush(im: THREE.InstancedMesh, n: number) {
  im.count = n;
  if (n === 0) return;
  im.instanceMatrix.needsUpdate = true;
  if (im.instanceColor) im.instanceColor.needsUpdate = true;
}

/* ── 바닥 ───────────────────────────────────────────────────────────── */

const TH = 0.3;
const tileGeo = new RoundedBoxGeometry(CELL * 0.955, TH, CELL * 0.955, 2, 0.05);
const pillarGeo = new THREE.BoxGeometry(CELL * 0.86, DEEP, CELL * 0.86);
const iconGeo = new THREE.PlaneGeometry(CELL * 0.82, CELL * 0.82).rotateX(-Math.PI / 2);
const gemGeo = new THREE.OctahedronGeometry(0.2, 0).scale(0.85, 1.25, 0.85);
const ATLAS = 4;

function iconAtlas(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const s = 512 / ATLAS;
  ICON_TEXT.forEach((t, i) => {
    const x = (i % ATLAS) * s + s / 2;
    const y = Math.floor(i / ATLAS) * s + s / 2;
    g.font = `900 ${s * 0.68}px "Segoe UI Symbol", "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", system-ui, sans-serif`;
    g.lineWidth = 9;
    g.strokeStyle = "rgba(8,12,28,.85)";
    g.strokeText(t, x, y + 5);
    g.fillStyle = "#ffffff";
    g.fillText(t, x, y + 5);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** 칸 색이 그대로 불빛이 되게 */
function litMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.05 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aGlow;\nvarying float vGlow;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlow = aGlow;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vGlow;").replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vGlow;");
  };
  m.customProgramCacheKey = () => "floor-arcade-lit";
  return m;
}
function iconMaterial(map: THREE.Texture): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aIcon;").replace("#include <uv_vertex>", `#include <uv_vertex>\nvMapUv = (uv + vec2(mod(aIcon, ${ATLAS}.0), ${ATLAS - 1}.0 - floor(aIcon / ${ATLAS}.0))) / ${ATLAS}.0;`);
  };
  m.customProgramCacheKey = () => "floor-arcade-icon";
  return m;
}

interface TileState {
  y: number;
  v: number;
  gone: boolean;
  spin: number;
  c: THREE.Color;
  glow: number;
}
interface FloorRefs {
  tiles: THREE.InstancedMesh;
  pillars: THREE.InstancedMesh;
  icons: THREE.InstancedMesh;
  gems: THREE.InstancedMesh;
  halo: THREE.InstancedMesh;
}

function floorFrame(R: FloorRefs, sh: SceneShared, g: Grid, look: TileLook[], st: TileState[], dtRaw: number) {
  const now = performance.now();
  const dt = Math.min(dtRaw, 0.05);
  floorLook(sh, now, look);
  if (look.length !== g.n) return;
  const s = sh.buf.latest()!;
  const turn = sh.turned ? -Math.PI / 2 : 0;
  const glow = R.tiles.geometry.getAttribute("aGlow") as THREE.InstancedBufferAttribute;
  const icon = R.icons.geometry.getAttribute("aIcon") as THREE.InstancedBufferAttribute;
  // 사람이 선 칸은 살짝 밝게
  const feet = new Set<number>();
  for (const p of s.players) {
    const q = p.seat === sh.mySeat ? sh.local.body : p;
    if (q.y > -0.1 && q.y < 0.2) feet.add(tileAt(g, q.x, q.z));
  }
  let pn = 0;
  let ic = 0;
  const k = 1 - Math.exp(-dt * 16);
  for (let i = 0; i < g.n; i++) {
    const o = look[i];
    const a = (st[i] ??= { y: 0, v: 0, gone: false, spin: ((i * 37) % 7) / 3 - 1, c: new THREE.Color(o.color), glow: 0.1 });
    if (o.gone) {
      if (!a.gone) a.v = -0.6;
      a.v -= 30 * dt;
      a.y = Math.max(-DEEP - 2, a.y + a.v * dt);
    } else if (a.y < 0) {
      if (a.gone) a.y = Math.max(a.y, -2.4);
      a.v = 0;
      a.y = Math.min(0, a.y + Math.max(4, -a.y * 16) * dt);
    }
    a.gone = o.gone;
    // 떨어지는 칸은 경고색 그대로 떨어진다
    if (!o.gone) a.c.lerp(colorOf(o.color), k);
    a.glow += (o.glow + (feet.has(i) ? 0.22 : 0) - a.glow) * k;
    const jx = o.warn > 0 ? Math.sin(now * 0.06 + i * 1.7) * 0.028 * o.warn : 0;
    const jy = o.warn > 0 ? Math.sin(now * 0.075 + i * 2.3) * 0.022 * o.warn : 0;
    const x = tileX(g, i);
    const z = tileZ(g, i);
    const tilt = a.y < -0.2 ? Math.min(1.1, -a.y * 0.16) * a.spin : jx * 1.2;
    m4.compose(v3.set(x + jx, a.y + jy - TH / 2, z), q4.setFromEuler(e3.set(tilt, 0, tilt * 0.7)), s3.setScalar(1));
    R.tiles.setMatrixAt(i, m4);
    R.tiles.setColorAt(i, a.c);
    glow.setX(i, a.glow);
    if (o.pad) R.pillars.setMatrixAt(pn++, m4.makeTranslation(x, -DEEP / 2 - TH, z));
    if (o.icon >= 0 && a.y > -0.1) {
      m4.compose(v3.set(x + jx, 0.012 + jy, z), q4.setFromEuler(e3.set(0, turn, 0)), s3.setScalar(1));
      R.icons.setMatrixAt(ic, m4);
      icon.setX(ic++, o.icon);
    }
  }
  const t = sh.buf.simLive(now);
  for (const b of s.balls) {
    if (b.s < 0) continue;
    const q = ballAt(s, b, t);
    m4.compose(v3.set(q.x, 0.02, q.z), q4.setFromEuler(e3.set(0, turn, 0)), s3.setScalar(1.05));
    R.icons.setMatrixAt(ic, m4);
    icon.setX(ic++, b.s);
  }
  flush(R.tiles, g.n);
  glow.needsUpdate = true;
  flush(R.pillars, pn);
  flush(R.icons, ic);
  icon.needsUpdate = true;
  let n = 0;
  for (const m of sh.buf.markList()) {
    if (n >= 60) break;
    if (m.k !== 0 || look[m.i]?.gone || sh.local.isTaken(m.id)) continue;
    const x = tileX(g, m.i);
    const z = tileZ(g, m.i);
    m4.compose(v3.set(x, 0.5 + Math.sin(now * 0.004 + m.id) * 0.07, z), q4.setFromEuler(e3.set(0, now * 0.0022 + m.id, 0)), s3.setScalar(1));
    R.gems.setMatrixAt(n, m4);
    m4.makeTranslation(x, 0.02, z);
    R.halo.setMatrixAt(n++, m4);
  }
  flush(R.gems, n);
  flush(R.halo, n);
}

function Floor({ shared, seatCount, high }: { shared: MutableRefObject<SceneShared>; seatCount: number; high: boolean }) {
  const g = gridOf(seatCount);
  const tiles = useRef<THREE.InstancedMesh>(null);
  const pillars = useRef<THREE.InstancedMesh>(null);
  const icons = useRef<THREE.InstancedMesh>(null);
  const gems = useRef<THREE.InstancedMesh>(null);
  const halo = useRef<THREE.InstancedMesh>(null);
  const st = useRef<TileState[]>([]);
  const look = useRef<TileLook[]>([]);
  const kit = useMemo(() => {
    const atlas = iconAtlas();
    const tile = tileGeo.clone();
    tile.setAttribute("aGlow", new THREE.InstancedBufferAttribute(new Float32Array(g.n), 1));
    const icon = iconGeo.clone();
    icon.setAttribute("aIcon", new THREE.InstancedBufferAttribute(new Float32Array(g.n + 8), 1));
    return { atlas, tile, icon, lit: litMaterial(), iconMat: iconMaterial(atlas) };
  }, [g]);
  useEffect(
    () => () => {
      kit.atlas.dispose();
      kit.tile.dispose();
      kit.icon.dispose();
      kit.lit.dispose();
      kit.iconMat.dispose();
    },
    [kit],
  );
  useLayoutEffect(() => {
    // 색 버퍼를 먼저 만들어야 첫 셰이더부터 칸 색이 들어간다
    for (let i = 0; i < g.n; i++) tiles.current?.setColorAt(i, col.set("#25407a"));
    st.current = [];
  }, [g]);
  useFrame((_, dt) => {
    if (tiles.current && pillars.current && icons.current && gems.current && halo.current)
      floorFrame({ tiles: tiles.current, pillars: pillars.current, icons: icons.current, gems: gems.current, halo: halo.current }, shared.current, g, look.current, st.current, dt);
  }, -1);
  return (
    <group>
      <instancedMesh ref={tiles} args={[kit.tile, kit.lit, g.n]} frustumCulled={false} receiveShadow={high} />
      <instancedMesh ref={pillars} args={[pillarGeo, undefined, 40]} frustumCulled={false}>
        <meshStandardMaterial color="#1c8f4b" emissive="#16a34a" emissiveIntensity={0.35} roughness={0.5} />
      </instancedMesh>
      <instancedMesh ref={icons} args={[kit.icon, kit.iconMat, g.n + 8]} frustumCulled={false} renderOrder={1} />
      <instancedMesh ref={gems} args={[gemGeo, undefined, 60]} frustumCulled={false}>
        <meshStandardMaterial color="#8ff3ff" emissive="#22d3ee" emissiveIntensity={0.9} roughness={0.12} metalness={0.1} flatShading />
      </instancedMesh>
      <instancedMesh ref={halo} args={[undefined, undefined, 60]} frustumCulled={false} renderOrder={1}>
        <cylinderGeometry args={[0.24, 0.24, 0.004, 18]} />
        <meshBasicMaterial color="#67e8f9" transparent opacity={0.4} depthWrite={false} />
      </instancedMesh>
    </group>
  );
}

/* ── 구덩이 · 오락실 · 벽 화면 ──────────────────────────────────────── */

function pitTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d")!;
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, "#1b1440");
  gr.addColorStop(0.55, "#3a1a66");
  gr.addColorStop(1, "#c026d3");
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? "rgba(34,211,238,.55)" : "rgba(244,114,182,.5)";
    g.fillRect(i * 32 + 14, 0, 3, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const BALL_COLORS = ["#ff5d8f", "#ffd23f", "#3ddc97", "#4cc9f0", "#9b5de5", "#ff924c"];

function Pit({ g, high }: { g: Grid; high: boolean }) {
  const balls = useRef<THREE.InstancedMesh>(null);
  const n = high ? 420 : 200;
  const mats = useMemo(() => {
    const side = new THREE.MeshBasicMaterial({ map: pitTexture(), side: THREE.BackSide, toneMapped: false });
    const none = new THREE.MeshBasicMaterial({ visible: false });
    const floor = new THREE.MeshBasicMaterial({ color: "#c026d3", side: THREE.BackSide });
    return [side, side, none, floor, side, side];
  }, []);
  useEffect(
    () => () => {
      (mats[0] as THREE.MeshBasicMaterial).map?.dispose();
      for (const m of mats) m.dispose();
    },
    [mats],
  );
  useLayoutEffect(() => {
    const im = balls.current;
    if (!im) return;
    for (let i = 0; i < n; i++) {
      const a = (i * 0.61803) % 1;
      const b = (i * 0.75487) % 1;
      const r = (high ? 0.42 : 0.6) + ((i * 7) % 5) * 0.04;
      m4.makeScale(r, r, r).setPosition((a * 2 - 1) * g.hw, -DEEP - 0.35 + ((i * 13) % 7) * 0.07, (b * 2 - 1) * g.hd);
      im.setMatrixAt(i, m4);
      im.setColorAt(i, col.set(BALL_COLORS[i % BALL_COLORS.length]));
    }
    flush(im, n);
  }, [g, n, high]);
  return (
    <group>
      <mesh position-y={-DEEP / 2 - TH} material={mats}>
        <boxGeometry args={[g.hw * 2, DEEP + 1.4, g.hd * 2]} />
      </mesh>
      <instancedMesh ref={balls} args={[undefined, undefined, n]} frustumCulled={false}>
        <sphereGeometry args={[1, high ? 14 : 8, high ? 10 : 6]} />
        <meshStandardMaterial roughness={0.45} emissive="#ffffff" emissiveIntensity={0.05} />
      </instancedMesh>
    </group>
  );
}

function Room({ g }: { g: Grid }) {
  const floor = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-60, -60).lineTo(60, -60).lineTo(60, 60).lineTo(-60, 60).closePath();
    const h = new THREE.Path();
    const a = g.hw + 0.02;
    const b = g.hd + 0.02;
    h.moveTo(-a, -b).lineTo(-a, b).lineTo(a, b).lineTo(a, -b).closePath();
    s.holes.push(h);
    return new THREE.ShapeGeometry(s);
  }, [g]);
  useEffect(() => () => floor.dispose(), [floor]);
  const cabinets = useMemo(() => {
    const out: { x: number; z: number; r: number; c: string; d: string }[] = [];
    const tint = ["#ff5d8f", "#4cc9f0", "#ffd23f", "#3ddc97", "#9b5de5"];
    const add = (x: number, z: number, r: number) => out.push({ x, z, r, c: tint[out.length % 5], d: tint[(out.length + 2) % 5] });
    for (const k of [-0.95, -0.72, 0.72, 0.95]) add(k * g.hw, -g.hd - 2.6, 0);
    for (const k of [-0.7, -0.25, 0.2, 0.65]) {
      add(-g.hw - 2.4, k * g.hd, Math.PI / 2);
      add(g.hw + 2.4, k * g.hd, -Math.PI / 2);
    }
    return out;
  }, [g]);
  const edge: [number, number, number, number, string][] = [
    [0, g.hd + 0.1, g.hw * 2 + 0.4, 0.2, "#f472b6"],
    [0, -g.hd - 0.1, g.hw * 2 + 0.4, 0.2, "#22d3ee"],
    [g.hw + 0.1, 0, 0.2, g.hd * 2, "#a78bfa"],
    [-g.hw - 0.1, 0, 0.2, g.hd * 2, "#a78bfa"],
  ];
  return (
    <group>
      <mesh geometry={floor} rotation-x={-Math.PI / 2} position-y={-0.05}>
        <meshStandardMaterial color="#241c4a" roughness={0.9} />
      </mesh>
      {edge.map(([x, z, w, d, c]) => (
        <mesh key={`${x}:${z}`} position={[x, 0, z]}>
          <boxGeometry args={[w, 0.22, d]} />
          <meshStandardMaterial color={c} emissive={c} emissiveIntensity={0.9} roughness={0.4} />
        </mesh>
      ))}
      {cabinets.map((c, i) => (
        <group key={i} position={[c.x, 0, c.z]} rotation-y={c.r}>
          <mesh position-y={0.95}>
            <boxGeometry args={[1.05, 1.9, 0.85]} />
            <meshStandardMaterial color={c.c} roughness={0.6} />
          </mesh>
          <mesh position={[0, 1.3, 0.44]} rotation-x={-0.18}>
            <planeGeometry args={[0.84, 0.62]} />
            <meshBasicMaterial color={c.d} />
          </mesh>
          <mesh position={[0, 0.86, 0.52]}>
            <boxGeometry args={[1, 0.1, 0.36]} />
            <meshStandardMaterial color="#1e1b3a" />
          </mesh>
        </group>
      ))}
    </group>
  );
}

const WALL_W = 1024;
const WALL_H = 288;
/** 무대 뒤 큰 화면: 모드 이름과 신호등 색. 숫자와 경고 글자는 보드(DOM)가 그 위에 크게 띄우므로 그동안은 비운다 */
function paintWall(ctx: CanvasRenderingContext2D, sh: SceneShared): string {
  const s = sh.buf.latest();
  if (!s) return "";
  const t = sh.buf.simLive(performance.now());
  const w = sh.local.world(s);
  const seg = segAt(w, t);
  const count = countAt(w, t) || (s.phase === "intro" && s.phaseEnd - t < 3000 ? Math.ceil((s.phaseEnd - t) / 1000) : 0);
  const light = seg?.m === "freeze" ? lightAt(planOf(seg, s.seatCount), (t - seg.from) / 1000).color : "";
  const m = modeNow(s, t);
  const key = `${count}:${light}:${m?.m}:${s.phase}:${m?.next}`;
  if (ctx.canvas.dataset.key === key) return "";
  ctx.canvas.dataset.key = key;
  ctx.fillStyle = light === "red" ? "#7f1d1d" : light === "yellow" ? "#713f12" : light === "green" ? "#14532d" : count > 0 ? "#4a2b06" : "#140f33";
  ctx.fillRect(0, 0, WALL_W, WALL_H);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";
  const font = (px: number) => `900 ${px}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", "Malgun Gothic", system-ui, sans-serif`;
  const say = (text: string, px: number) => {
    ctx.font = font(px);
    const width = ctx.measureText(text).width;
    if (width > WALL_W - 60) ctx.font = font((px * (WALL_W - 60)) / width);
    ctx.fillText(text, WALL_W / 2, WALL_H / 2 + 10);
  };
  if (light === "green") say("🏃 움직여!", 150);
  else if (count > 0 || light) ctx.fillStyle = "#ffffff";
  else if (s.phase === "result" || s.phase === "gameOver" || !m) say("🕹️ 바닥 오락실", 130);
  else say(`${m.next && s.phase === "play" ? "다음 " : ""}${MODE_INFO[m.m].emoji} ${MODE_INFO[m.m].name}`, 130);
  // LED 점
  ctx.fillStyle = "rgba(0,0,0,.22)";
  for (let x = 0; x < WALL_W; x += 8) ctx.fillRect(x, 0, 2, WALL_H);
  for (let y = 0; y < WALL_H; y += 8) ctx.fillRect(0, y, WALL_W, 2);
  return key;
}

function wallFrame(box: THREE.Group, ctx: CanvasRenderingContext2D, tex: THREE.Texture, sh: SceneShared, g: Grid) {
  const far = (sh.turned ? g.hw : g.hd) + 1.3;
  box.rotation.y = sh.turned ? -Math.PI / 2 : 0;
  box.position.set(sh.turned ? far : 0, 0, sh.turned ? 0 : -far);
  if (paintWall(ctx, sh)) tex.needsUpdate = true;
}

function Wall({ shared, g }: { shared: MutableRefObject<SceneShared>; g: Grid }) {
  const box = useRef<THREE.Group>(null);
  const kit = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = WALL_W;
    c.height = WALL_H;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return { ctx: c.getContext("2d")!, tex };
  }, []);
  useEffect(() => () => kit.tex.dispose(), [kit]);
  useFrame(() => {
    if (box.current) wallFrame(box.current, kit.ctx, kit.tex, shared.current, g);
  });
  return (
    <group ref={box}>
      <group position-y={1.35} rotation-x={-0.35}>
        <mesh position-z={-0.09}>
          <boxGeometry args={[8.9, 2.72, 0.14]} />
          <meshStandardMaterial color="#3b2f73" roughness={0.5} />
        </mesh>
        <mesh>
          <planeGeometry args={[8.6, 2.42]} />
          <meshBasicMaterial map={kit.tex} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

/* ── 빛 공 · 튀는 조각 ──────────────────────────────────────────────── */

const MAX_BITS = 320;
interface Bit {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  at: number;
  life: number;
  s: number;
  c: THREE.Color;
}

function fxFrame(R: { balls: THREE.InstancedMesh; rings: THREE.InstancedMesh; bits: THREE.InstancedMesh }, sh: SceneShared, bits: Bit[], low: boolean) {
  const s = sh.buf.latest();
  if (!s) return;
  const now = performance.now();
  const t = sh.buf.simLive(now);
  let n = 0;
  for (const b of s.balls) {
    const q = ballAt(s, b, t);
    const wait = Math.max(0, b.t0 - t) / 500;
    m4.makeTranslation(q.x, 0.4 + wait * 3, q.z);
    R.balls.setMatrixAt(n, m4);
    R.balls.setColorAt(n, b.s >= 0 ? colorOf(SEAT_COLORS[b.s]) : colorOf("#ffffff"));
    m4.compose(v3.set(q.x, 0.4 + wait * 3, q.z), q4.setFromEuler(e3.set(now * 0.005, now * 0.004, 0)), s3.setScalar(1));
    R.rings.setMatrixAt(n, m4);
    R.rings.setColorAt(n++, b.s === sh.mySeat ? colorOf("#ffffff") : colorOf("#0b1020"));
  }
  flush(R.balls, n);
  flush(R.rings, n);
  for (const f of sh.bursts.splice(0)) {
    const c = colorOf(f.color);
    for (let i = 0; i < (low ? f.n / 2 : f.n); i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.5 + Math.random() * 2.4) * f.pow;
      bits.push({ x: f.x, y: f.y, z: f.z, vx: Math.cos(a) * v, vy: (1.2 + Math.random() * 3) * f.pow, vz: Math.sin(a) * v, at: now, life: 380 + Math.random() * 320, s: 0.05 + Math.random() * 0.06, c });
    }
  }
  if (bits.length > MAX_BITS) bits.splice(0, bits.length - MAX_BITS);
  let k = 0;
  for (let i = bits.length - 1; i >= 0; i--) if (now - bits[i].at > bits[i].life) bits.splice(i, 1);
  for (const d of bits) {
    const u = (now - d.at) / 1000;
    const r = d.s * (1 - (now - d.at) / d.life);
    m4.compose(v3.set(d.x + d.vx * u, d.y + d.vy * u - 7 * u * u, d.z + d.vz * u), q4.setFromEuler(e3.set(u * 9, u * 7, 0)), s3.setScalar(Math.max(0.005, r)));
    R.bits.setMatrixAt(k, m4);
    R.bits.setColorAt(k++, d.c);
  }
  flush(R.bits, k);
}

function Fx({ shared, low }: { shared: MutableRefObject<SceneShared>; low: boolean }) {
  const balls = useRef<THREE.InstancedMesh>(null);
  const rings = useRef<THREE.InstancedMesh>(null);
  const bits = useRef<THREE.InstancedMesh>(null);
  const list = useRef<Bit[]>([]);
  useLayoutEffect(() => {
    for (const r of [balls, rings, bits]) {
      r.current?.setColorAt(0, col.set("#ffffff"));
      if (r.current) r.current.count = 0;
    }
  }, []);
  useFrame(() => {
    if (balls.current && rings.current && bits.current) fxFrame({ balls: balls.current, rings: rings.current, bits: bits.current }, shared.current, list.current, low);
  });
  return (
    <group>
      <instancedMesh ref={balls} args={[undefined, undefined, 4]} frustumCulled={false}>
        <sphereGeometry args={[0.38, 22, 16]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={rings} args={[undefined, undefined, 4]} frustumCulled={false}>
        <torusGeometry args={[0.47, 0.04, 8, 32]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={bits} args={[undefined, undefined, MAX_BITS]} frustumCulled={false}>
        <boxGeometry args={[1.6, 1.6, 1.6]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

/* ── 사람 ───────────────────────────────────────────────────────────── */

const PersonSlot = memo(function PersonSlot({ seat, name, shared, lowDetail, mine, high }: { seat: number; name: string; shared: MutableRefObject<SceneShared>; lowDetail: boolean; mine: boolean; high: boolean }) {
  const chars = useRoomCharacters((st) => st.byName);
  const look = useMemo(() => resolveLook(seat, ["none"], roomCharacterOf(chars, name)), [seat, chars, name]);
  const frame = useRef<RunnerFrame>({ x: 0, y: 0, z: 0, face: 0, mode: "idle", speed: 0, shove: 9, visible: false, ground: true });
  const read = () => {
    const sh = shared.current;
    const s = sh.buf.latest();
    const p = s?.players[seat];
    const f = frame.current;
    const now = performance.now();
    const own = seat === sh.mySeat && !p?.away;
    const b = sh.local.body;
    const pose = own ? b : sh.buf.body(seat, now);
    if (!s || !p || !pose) {
      f.visible = false;
      return f;
    }
    const t = own ? sh.buf.simLive(now) : sh.buf.simNow(now);
    const g = gridOf(s.seatCount);
    const w = sh.local.world(s);
    const sp = own ? Math.hypot(b.vx, b.vz) : Math.hypot(p.vx, p.vz);
    const falling = own ? b.fall : p.fall || pose.y < -0.3;
    f.visible = true;
    f.x = pose.x;
    f.y = Math.max(-DEEP + 0.1, pose.y);
    f.z = pose.z;
    f.face = pose.face;
    f.speed = Math.min(1, sp / SPEED);
    f.ground = pose.y > -0.05 && !goneAt(w, tileAt(g, pose.x, pose.z), t);
    f.shove = Math.max(0, (t - (own ? sh.local.shovedAt : p.shoveAt)) / 1000);
    if (falling || (isOut(p, s.t) && !own)) f.mode = "fall";
    else if (s.phase === "gameOver") f.mode = s.ranks?.[seat] === 1 ? "cheer" : "sad";
    else if (s.phase === "result") {
      const r = s.history[s.history.length - 1]?.rank[seat] ?? 9;
      f.mode = r === 1 ? "cheer" : r > s.seatCount / 2 ? "sad" : "idle";
    } else if (own ? b.stun > 0 : s.t - p.hitAt < 320) f.mode = "stagger";
    else if (pose.y > 0.14) f.mode = "jump";
    else if (sp > 0.5) f.mode = "run";
    else {
      const seg = segAt(w, t);
      f.mode = seg?.m === "freeze" && lightAt(planOf(seg, s.seatCount), (t - seg.from) / 1000).color === "red" ? "ice" : "idle";
    }
    return f;
  };
  return (
    <group>
      <Runner look={look} seed={seat * 17 + 5} color={SEAT_COLORS[seat]} mine={mine} lowDetail={lowDetail || !high} read={read} />
    </group>
  );
});

/* ── 카메라 · 이름표 ────────────────────────────────────────────────── */

const FOV = 38;
interface Rig {
  key: string;
  d: number;
  shift: number;
  x: number;
  z: number;
}
const probe = new THREE.PerspectiveCamera();
const axis = (turned: boolean) => (turned ? { ux: 1, uz: 0 } : { ux: 0, uz: -1 });

function place(cam: THREE.PerspectiveCamera, turned: boolean, d: number, shift: number, ox: number, oz: number) {
  const el = turned ? 1.1 : 0.98;
  const { ux, uz } = axis(turned);
  const tx = ux * shift + ox;
  const tz = uz * shift + oz;
  cam.position.set(tx - ux * Math.cos(el) * d, Math.sin(el) * d, tz - uz * Math.cos(el) * d);
  cam.up.set(0, 1, 0);
  cam.lookAt(tx, 0, tz);
}

/** 무대 전체(뒤 화면 포함)가 점수판과 단추 사이에 다 들어오는 가장 가까운 거리 */
function fit(rig: Rig, g: Grid, turned: boolean, w: number, h: number, top: number, bottom: number) {
  const hi = 1 - (2 * top) / h;
  const lo = -1 + (2 * bottom) / h;
  const { ux, uz } = axis(turned);
  const far = (turned ? g.hw : g.hd) + 1.5;
  const pts: [number, number, number][] = [-1, 1].flatMap((a) => [-1, 1].map((b): [number, number, number] => [a * (g.hw + 0.25), -0.2, b * (g.hd + 0.25)]));
  // 낮은 화면(가로 휴대폰)에서는 뒤 화면보다 무대를 크게
  if (h >= 440) for (const k of [-3.2, 3.2]) pts.push([ux * far + (turned ? 0 : k), 2.45, uz * far + (turned ? k : 0)]);
  probe.fov = FOV;
  probe.aspect = w / h;
  probe.near = 0.1;
  probe.far = 200;
  probe.updateProjectionMatrix();
  for (let d = 9; d < 75; d += 0.35) {
    let shift = 0;
    let ok = false;
    for (let j = 0; j < 8; j++) {
      place(probe, turned, d, shift, 0, 0);
      probe.updateMatrixWorld();
      let y0 = 9;
      let y1 = -9;
      let x1 = 0;
      for (const [x, y, z] of pts) {
        v3.set(x, y, z).project(probe);
        y0 = Math.min(y0, v3.y);
        y1 = Math.max(y1, v3.y);
        x1 = Math.max(x1, Math.abs(v3.x));
      }
      const off = (y0 + y1) / 2 - (hi + lo) / 2;
      ok = x1 <= 0.985 && y1 - y0 <= hi - lo;
      if (Math.abs(off) < 0.004) break;
      shift += off * d * 0.36;
    }
    rig.d = d;
    rig.shift = shift;
    if (ok) return;
  }
}

function rigFrame(camera: THREE.PerspectiveCamera, size: { width: number; height: number }, dtRaw: number, sh: SceneShared, rig: Rig, g: Grid) {
  const now = performance.now();
  const dt = Math.min(dtRaw, 0.05);
  const turned = size.width / Math.max(1, size.height) < 0.9;
  sh.turned = turned;
  tickLocal(sh, now);
  const s = sh.buf.latest();
  if (!s) return;
  const key = `${Math.round(size.width)}x${Math.round(size.height)}:${sh.top}:${sh.bottom}:${g.n}`;
  if (rig.key !== key) {
    rig.key = key;
    fit(rig, g, turned, size.width, Math.max(1, size.height), sh.top, sh.bottom);
  }
  // 내 쪽으로 아주 조금만 따라간다 (무대 전체가 늘 보이게)
  const k = 1 - Math.exp(-dt * 3);
  rig.x += (sh.local.body.x * 0.035 - rig.x) * k;
  rig.z += (sh.local.body.z * 0.035 - rig.z) * k;
  sh.shake = Math.max(0, sh.shake - dt * 2.4);
  place(camera, turned, rig.d, rig.shift, rig.x + Math.sin(now * 0.09) * 0.14 * sh.shake, rig.z + Math.cos(now * 0.11) * 0.12 * sh.shake);
  camera.updateMatrixWorld();
  for (let seat = 0; seat < sh.labels.length; seat++) {
    const el = sh.labels[seat];
    if (!el) continue;
    const p = s.players[seat];
    const q = !p ? null : seat === sh.mySeat && !p.away ? sh.local.body : sh.buf.body(seat, now);
    if (!q || q.y < -0.8) {
      el.style.display = "none";
      continue;
    }
    v3.set(q.x, q.y + 1.62, q.z).project(camera);
    el.style.display = v3.z > 1 ? "none" : "";
    el.style.transform = `translate(${((v3.x * 0.5 + 0.5) * size.width).toFixed(1)}px, ${((-v3.y * 0.5 + 0.5) * size.height).toFixed(1)}px) translate(-50%, -100%)`;
  }
  applyCameraKick(camera, 0.22, now);
}

function CameraRig({ shared, g }: { shared: MutableRefObject<SceneShared>; g: Grid }) {
  const rig = useRef<Rig>({ key: "", d: 24, shift: 0, x: 0, z: 0 });
  useFrame(({ camera, size }, dt) => rigFrame(camera as THREE.PerspectiveCamera, size, dt, shared.current, rig.current, g), -2);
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

export interface SceneProps {
  shared: MutableRefObject<SceneShared>;
  names: Record<number, string>;
  mySeat: number;
  seatCount: number;
  quality: "high" | "low";
  onFps?: (fps: number) => void;
}

export default memo(function Scene({ shared, names, mySeat, seatCount, quality, onFps }: SceneProps) {
  const high = quality === "high";
  const g = gridOf(seatCount);
  return (
    <Canvas onCreated={fastShaders} shadows={high} dpr={high ? [1, 1.75] : [1, 1.4]} gl={{ antialias: high, powerPreference: "high-performance", toneMapping: THREE.NeutralToneMapping }} camera={{ fov: FOV, position: [0, 20, 14], near: 0.5, far: 160 }} style={{ touchAction: "none" }}>
      <CameraRig shared={shared} g={g} />
      <color attach="background" args={["#0d0b1e"]} />
      <fog attach="fog" args={["#0d0b1e", 34, 80]} />
      <hemisphereLight args={["#dfe6ff", "#6b3fa0", high ? 0.95 : 1.5]} />
      <directionalLight
        position={[-6, 18, 8]}
        intensity={1.5}
        color="#fff4e2"
        castShadow={high}
        shadow-mapSize-width={1536}
        shadow-mapSize-height={1536}
        shadow-camera-left={-g.hw - 3}
        shadow-camera-right={g.hw + 3}
        shadow-camera-top={g.hd + 4}
        shadow-camera-bottom={-g.hd - 4}
        shadow-camera-near={1}
        shadow-camera-far={45}
        shadow-bias={-0.0006}
        shadow-normalBias={0.03}
      />
      {high && <StudioEnvironment intensity={0.22} />}
      <Room g={g} />
      <Pit g={g} high={high} />
      <Floor key={g.n} shared={shared} seatCount={seatCount} high={high} />
      <Wall shared={shared} g={g} />
      {Array.from({ length: seatCount }, (_, seat) => (
        <PersonSlot key={seat} seat={seat} name={names[seat] ?? ""} shared={shared} mine={seat === mySeat} high={high} lowDetail={seatCount > 4 && seat !== mySeat} />
      ))}
      <Fx shared={shared} low={!high} />
      <FpsProbe onFps={onFps} />
      <AdaptiveResolution max={high ? 1.75 : 1.4} />
    </Canvas>
  );
});
