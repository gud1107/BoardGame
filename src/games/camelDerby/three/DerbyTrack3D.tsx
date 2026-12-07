"use client";

import * as THREE from "three";
import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import TableScene, { useTableGeo, type TableSeat, type TableTheme } from "@/games/shared/three/TableScene";
import { Clickable, DeckPile, FlatCard, FloatIcon, FlyIn, GlowDisc, HitBox, ImpactRing, PipDie, PopIn, TableSign } from "@/games/shared/three/tablePieces";
import { OutdoorPlaza } from "@/games/shared/three/environments";
import { clamp01, easeInOut, FONTS, paintedTexture, polar, simpleBackTexture, simpleCardTexture, type BubbleStyle } from "@/games/shared/three/tableKit";
import type { PersonMood } from "@/games/shared/three/SeatedPerson";
import { CAMEL_IDS, CAMELS, TRACK, WEATHERS, type CamelId, type MoveInfo, type TileSide, type WeatherId } from "../engine";

/**
 * 낙타 경주 도박장 3D — 해 질 녘 사막 카지노 옥상의 초록 펠트 원탁. 테이블
 * 가장자리를 따라 16칸 모래 트랙이 돌고(먼 쪽에 출발선·결승 아치), 다섯 마리
 * 낙타 미니어처가 실제로 서로 등에 올라탄 채 칸을 깡충깡충 건너뛴다. 가운데엔
 * 주사위 항아리와 이번 구간에 나온 주사위, 낙타별 구간 베팅표(맨 위 값), 이번
 * 구간 날씨 카드, 🏆/💀 최종 베팅 더미(뒷면만)가 놓인다. 도박꾼들은 둘러앉아
 * (코인은 이름표에) 누가 무엇을 했는지 말풍선으로 외치고, 정산 때 환호한다.
 *
 * 내 차례면 항아리(주사위 뽑기)·베팅표(구간 베팅)를 바로 누를 수 있고, 사막
 * 타일을 고르는 중이면 놓을 수 있는 칸이 빛나서 눌러 놓는다.
 */

export interface DerbySeat3D {
  seat: number;
  name: string;
  color: string;
  coins: number;
  tickets: number;
  away?: boolean;
  mood?: PersonMood;
  bubble?: { text: string; key: string } | null;
}

export interface DerbyTrack3DProps {
  playerCount: number;
  viewerSeat: number;
  seats: DerbySeat3D[];
  /** spaces[s] = camels bottom → top */
  spaces: CamelId[][];
  tiles: { space: number; side: TileSide; color: string }[];
  jarCount: number;
  rolled: { camel: CamelId; face: number }[];
  /** top ticket value per camel (null = sold out) */
  topTickets: Record<CamelId, number | null>;
  weather: WeatherId;
  winPile: number;
  losePile: number;
  activeSeat: number | null;
  lastMove: MoveInfo | null;
  sign: string;
  onRoll: (() => void) | null;
  onTicket: ((camel: CamelId) => void) | null;
  /** spaces a desert tile may go on right now (tile mode) */
  tileTargets: number[] | null;
  tileSide: TileSide | null;
  onSpace: ((space: number) => void) | null;
  overview: boolean;
  lowDetail: boolean;
}

// ───────────────────────── track geometry ─────────────────────────

/** 18 slots round the table: spaces 1-16, then the finish pen next to the start line. */
const SLOT = (Math.PI * 2) / 18;
/** Continuous space (fractional mid-hop) → slot. Past the line camels bunch up in the pen. */
function slotOf(p: number): number {
  if (p <= TRACK) return p;
  if (p <= TRACK + 1) return TRACK + (p - TRACK) * 0.65;
  return TRACK + 0.65 + Math.min(3.5, p - TRACK - 1) * 0.42;
}
/** The far side of the table (angle π) is where the start and finish lines meet. */
const angleOfSlot = (k: number) => Math.PI + k * SLOT;
const FINISH_SLOT = TRACK + 0.33;
const START_SLOT = 0.5;

function trackPoint(p: number, R: number, y = 0): { pos: THREE.Vector3; yaw: number } {
  const a = angleOfSlot(slotOf(p));
  return { pos: polar(a, R, y), yaw: a + Math.PI / 2 };
}

// ───────────────────────── textures ─────────────────────────

function spaceTex(n: number) {
  return paintedTexture(`derby:space:${n}`, 128, 128, (ctx, W, H) => {
    const g = ctx.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, W * 0.75);
    g.addColorStop(0, n % 2 ? "#f2d29b" : "#e8c286");
    g.addColorStop(1, n % 2 ? "#d6a865" : "#cf9d58");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // wind ripples in the sand
    ctx.strokeStyle = "rgba(140,90,40,0.22)";
    ctx.lineWidth = 3;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(8, 24 + i * 26);
      ctx.bezierCurveTo(W * 0.35, 14 + i * 26, W * 0.65, 34 + i * 26, W - 8, 22 + i * 26);
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(90,50,15,0.85)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `900 64px ${FONTS.text}`;
    ctx.fillText(String(n), W / 2, H / 2 + 4);
  });
}

function lineTex(kind: "start" | "finish") {
  return paintedTexture(`derby:line:${kind}`, 256, 64, (ctx, W, H) => {
    const sq = 16;
    for (let y = 0; y < H; y += sq)
      for (let x = 0; x < W; x += sq) {
        ctx.fillStyle = (x / sq + y / sq) % 2 ? "#111827" : "#f8fafc";
        ctx.fillRect(x, y, sq, sq);
      }
    if (kind === "finish") {
      ctx.fillStyle = "rgba(220,38,38,0.85)";
      ctx.fillRect(0, H / 2 - 12, W, 24);
      ctx.fillStyle = "#fff";
      ctx.font = `900 22px ${FONTS.text}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("FINISH", W / 2, H / 2 + 1);
    }
  });
}

function bannerTex() {
  return paintedTexture("derby:banner", 512, 96, (ctx, W, H) => {
    const g = ctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, "#7c2d12");
    g.addColorStop(0.5, "#b45309");
    g.addColorStop(1, "#7c2d12");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "#fde68a";
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, W - 12, H - 12);
    ctx.fillStyle = "#fef3c7";
    ctx.font = `900 46px ${FONTS.text}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("🏁 결승선", W / 2, H / 2 + 2);
  });
}

const ticketTex = (camel: CamelId, value: number | null) =>
  simpleCardTexture(`derby:ticket:${camel}:${value ?? "x"}`, {
    big: value === null ? "매진" : String(value),
    icon: "🐫",
    caption: CAMELS[camel].name,
    bg: value === null ? ["#57534e", "#292524"] : [CAMELS[camel].color, CAMELS[camel].dark],
    edge: "#fde68a",
    fg: value === null ? "#a8a29e" : "#ffffff",
  });

const weatherTex = (w: WeatherId) => simpleCardTexture(`derby:weather:${w}`, { icon: WEATHERS[w].emoji, big: WEATHERS[w].name, caption: WEATHERS[w].short, bg: ["#1e3a8a", "#0c0a29"], edge: "#fbbf24", fg: "#fef3c7" });
const pileBack = (kind: "win" | "lose") => simpleBackTexture(`derby:pile:${kind}`, kind === "win" ? "#b45309" : "#3f3f46", kind === "win" ? "#451a03" : "#09090b", "#fde68a", kind === "win" ? "🏆" : "💀");

// ───────────────────────── camel miniature ─────────────────────────

const G = {
  body: new THREE.SphereGeometry(1, 18, 12),
  leg: new THREE.CylinderGeometry(1, 0.8, 1, 8),
  neck: new THREE.CylinderGeometry(0.75, 1, 1, 10),
  head: new THREE.BoxGeometry(1, 1, 1),
  eye: new THREE.SphereGeometry(1, 8, 6),
  blanket: new THREE.BoxGeometry(1, 1, 1),
  tassel: new THREE.SphereGeometry(1, 6, 4),
};
const matCache = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: string, rough = 0.6) {
  const k = `${color}:${rough}`;
  let m = matCache.get(k);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough });
    matCache.set(k, m);
  }
  return m;
}

/** A dromedary miniature, nose along +z, feet at y = 0, about 0.22 tall at u = 1. */
function CamelModel({ id }: { id: CamelId }) {
  const c = CAMELS[id];
  const body = mat(c.color, 0.55);
  const dark = mat(c.dark, 0.7);
  const hoof = mat("#3f2a14", 0.8);
  const gold = mat("#fbbf24", 0.35);
  return (
    <group>
      {/* body + hump */}
      <mesh geometry={G.body} material={body} position={[0, 0.115, 0]} scale={[0.055, 0.05, 0.095]} castShadow />
      <mesh geometry={G.body} material={body} position={[0, 0.16, -0.01]} scale={[0.042, 0.045, 0.05]} castShadow />
      {/* saddle blanket with gold trim — the colour reads from any side */}
      <mesh geometry={G.blanket} material={dark} position={[0, 0.148, 0.02]} scale={[0.118, 0.035, 0.05]} castShadow />
      <mesh geometry={G.blanket} material={gold} position={[0, 0.13, 0.02]} scale={[0.122, 0.008, 0.054]} />
      <mesh geometry={G.tassel} material={gold} position={[0.062, 0.12, 0.02]} scale={0.009} />
      <mesh geometry={G.tassel} material={gold} position={[-0.062, 0.12, 0.02]} scale={0.009} />
      {/* neck + head */}
      <mesh geometry={G.neck} material={body} position={[0, 0.16, 0.095]} rotation-x={0.75} scale={[0.02, 0.085, 0.02]} castShadow />
      <mesh geometry={G.head} material={body} position={[0, 0.205, 0.135]} rotation-x={0.12} scale={[0.04, 0.036, 0.07]} castShadow />
      <mesh geometry={G.head} material={dark} position={[0, 0.198, 0.172]} rotation-x={0.12} scale={[0.036, 0.026, 0.02]} />
      <mesh geometry={G.eye} material={mat("#111111", 0.3)} position={[0.021, 0.214, 0.142]} scale={0.006} />
      <mesh geometry={G.eye} material={mat("#111111", 0.3)} position={[-0.021, 0.214, 0.142]} scale={0.006} />
      <mesh geometry={G.body} material={dark} position={[0.016, 0.23, 0.115]} scale={[0.007, 0.012, 0.006]} />
      <mesh geometry={G.body} material={dark} position={[-0.016, 0.23, 0.115]} scale={[0.007, 0.012, 0.006]} />
      {/* legs */}
      {[
        [0.03, 0.055],
        [-0.03, 0.055],
        [0.03, -0.055],
        [-0.03, -0.055],
      ].map(([x, z], i) => (
        <group key={i}>
          <mesh geometry={G.leg} material={body} position={[x, 0.04, z]} scale={[0.012, 0.08, 0.012]} castShadow />
          <mesh geometry={G.leg} material={hoof} position={[x, 0.006, z]} scale={[0.013, 0.012, 0.013]} />
        </group>
      ))}
      {/* tail */}
      <mesh geometry={G.neck} material={dark} position={[0, 0.11, -0.098]} rotation-x={-0.5} scale={[0.006, 0.05, 0.006]} />
    </group>
  );
}

/** How high a camel stands per stack level (its back is about this high). */
const STACK_H = 0.12;
const HOP_S = 0.26;

interface Anim {
  p: number;
  y: number;
  moveId: number;
  path: number[] | null;
  t0: number;
  fromY: number;
  toY: number;
}

/**
 * One camel: rests at its (space, level); when `move` names it, hops space by
 * space along the move's path (riders keep their place in the group), then
 * settles on the stack height it really ends at.
 */
function Camel({ id, space, level, move, R, u }: { id: CamelId; space: number; level: number; move: MoveInfo | null; R: number; u: number }) {
  const ref = useRef<THREE.Group>(null);
  const anim = useRef<Anim | null>(null);
  useFrame(({ clock }, dt) => {
    const g = ref.current;
    if (!g) return;
    const now = clock.elapsedTime;
    const targetY = level * STACK_H * u;
    if (!anim.current) anim.current = { p: space, y: targetY, moveId: move?.id ?? -1, path: null, t0: now, fromY: targetY, toY: targetY };
    const a = anim.current;
    if (move && move.id !== a.moveId) {
      a.moveId = move.id;
      const k = move.group.indexOf(id);
      if (k >= 0) {
        const landed = move.tile ? move.tile.space : move.to;
        const path: number[] = [];
        for (let s = move.from; s <= landed; s++) path.push(s);
        if (move.tile) path.push(move.to);
        a.path = path.length > 1 ? path : null;
        a.t0 = now;
        a.fromY = a.y;
        a.toY = targetY;
      }
    }
    let p = space;
    let y = targetY;
    let hop = 0;
    if (a.path) {
      const segs = a.path.length - 1;
      const t = (now - a.t0) / HOP_S;
      if (t >= segs) {
        a.path = null;
      } else {
        const i = Math.floor(t);
        const f = t - i;
        const e = easeInOut(f);
        p = a.path[i] + (a.path[i + 1] - a.path[i]) * e;
        hop = Math.sin(Math.PI * f) * 0.09 * u;
        y = a.fromY + (a.toY - a.fromY) * clamp01(t / segs) + hop;
      }
    }
    if (!a.path) {
      // pushed up or down by a stack change: ease there
      const k = 1 - Math.exp(-dt * 10);
      a.p += (space - a.p) * k;
      a.y += (targetY - a.y) * k;
      p = a.p;
      y = a.y;
    } else {
      a.p = p;
      a.y = y - hop;
    }
    const { pos, yaw } = trackPoint(p, R, 0.014 * u + y);
    g.position.copy(pos);
    g.rotation.y = yaw;
    // a little waddle while hopping
    g.rotation.z = hop ? Math.sin((now - a.t0) * 22) * 0.08 : 0;
  });
  return (
    <group ref={ref} scale={u}>
      <CamelModel id={id} />
    </group>
  );
}

// ───────────────────────── track, tiles, centre ─────────────────────────

function Track({ R, u, targets, side, onSpace, tiles }: { R: number; u: number; targets: number[] | null; side: TileSide | null; onSpace: DerbyTrack3DProps["onSpace"]; tiles: DerbyTrack3DProps["tiles"] }) {
  const tileW = R * SLOT * 0.86;
  const tileD = 0.3 * u;
  const banner = bannerTex();
  return (
    <group>
      {/* the sand ring under the spaces */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.003, 0]} receiveShadow>
        <ringGeometry args={[R - tileD * 0.72, R + tileD * 0.72, 72]} />
        <meshStandardMaterial color="#a16207" roughness={0.95} />
      </mesh>
      {Array.from({ length: TRACK }, (_, i) => {
        const sp = i + 1;
        const { pos, yaw } = trackPoint(sp, R);
        const can = targets?.includes(sp) ?? false;
        const tile = tiles.find((t) => t.space === sp);
        return (
          // local x = along the track, local z = outward
          <group key={sp} position={pos} rotation-y={yaw - Math.PI / 2}>
            <mesh position={[0, 0.012, 0]} castShadow receiveShadow>
              <boxGeometry args={[tileW, 0.018, tileD]} />
              <meshStandardMaterial color="#c08a4a" roughness={0.9} />
            </mesh>
            <mesh rotation-x={-Math.PI / 2} position={[0, 0.0215, 0]}>
              <planeGeometry args={[tileW * 0.96, tileD * 0.96]} />
              <meshStandardMaterial map={spaceTex(sp)} roughness={0.85} />
            </mesh>
            {tile && <DesertTile side={tile.side} color={tile.color} u={u} />}
            {can && (
              <Clickable onClick={onSpace ? () => onSpace(sp) : null}>
                <group position={[0, 0.024, 0]}>
                  <GlowDisc color={side === "mirage" ? "#c084fc" : "#38bdf8"} r={0.14 * u} opacity={0.7} />
                </group>
                <HitBox size={[tileW * 1.1, 0.25 * u, tileD * 1.1]} />
              </Clickable>
            )}
          </group>
        );
      })}
      {/* start line, finish line + arch */}
      {(["start", "finish"] as const).map((kind) => {
        const a = angleOfSlot(kind === "start" ? START_SLOT : FINISH_SLOT);
        // local x = across the track (radial), so the checker strip spans it
        return (
          <group key={kind} position={polar(a, R, 0.024)} rotation-y={a + Math.PI / 2}>
            <mesh rotation-x={-Math.PI / 2}>
              <planeGeometry args={[tileD * 1.5, 0.06 * u]} />
              <meshBasicMaterial map={lineTex(kind)} />
            </mesh>
          </group>
        );
      })}
      <group position={polar(angleOfSlot(FINISH_SLOT), R, 0)} rotation-y={angleOfSlot(FINISH_SLOT) + Math.PI / 2}>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * tileD * 0.75, 0.22 * u, 0]} castShadow>
            <cylinderGeometry args={[0.014 * u, 0.018 * u, 0.44 * u, 10]} />
            <meshStandardMaterial color="#7c2d12" roughness={0.6} />
          </mesh>
        ))}
        <mesh position={[0, 0.44 * u, 0]} rotation-y={Math.PI}>
          <planeGeometry args={[tileD * 1.7, 0.11 * u]} />
          <meshStandardMaterial map={banner} side={THREE.DoubleSide} roughness={0.6} />
        </mesh>
        <mesh position={[tileD * 0.75, 0.47 * u, 0]}>
          <sphereGeometry args={[0.02 * u, 10, 8]} />
          <meshStandardMaterial color="#fbbf24" emissive="#f59e0b" emissiveIntensity={0.6} />
        </mesh>
        <mesh position={[-tileD * 0.75, 0.47 * u, 0]}>
          <sphereGeometry args={[0.02 * u, 10, 8]} />
          <meshStandardMaterial color="#fbbf24" emissive="#f59e0b" emissiveIntensity={0.6} />
        </mesh>
      </group>
    </group>
  );
}

function DesertTile({ side, color, u }: { side: TileSide; color: string; u: number }) {
  return (
    <group position={[0, 0.024, 0]}>
      <PopIn>
        <mesh rotation-x={-Math.PI / 2}>
          <circleGeometry args={[0.11 * u, 24]} />
          <meshStandardMaterial color={side === "oasis" ? "#0ea5e9" : "#c4b5fd"} transparent opacity={side === "oasis" ? 0.85 : 0.55} roughness={0.15} metalness={0.1} />
        </mesh>
        <mesh rotation-x={-Math.PI / 2} position={[0, 0.002, 0]}>
          <ringGeometry args={[0.11 * u, 0.13 * u, 24]} />
          <meshBasicMaterial color={color} />
        </mesh>
        <FloatIcon icon={side === "oasis" ? "🌴" : "🏜️"} y={0.13 * u} size={0.16 * u} bob={0.012} />
      </PopIn>
    </group>
  );
}

function Jar({ count, onRoll, u }: { count: number; onRoll: (() => void) | null; u: number }) {
  const geo = useMemo(() => {
    const pts = [
      [0, 0],
      [0.09, 0],
      [0.12, 0.04],
      [0.13, 0.1],
      [0.1, 0.17],
      [0.07, 0.2],
      [0.08, 0.22],
      [0.07, 0.23],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    return new THREE.LatheGeometry(pts, 24);
  }, []);
  const glow = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (glow.current) glow.current.visible = !!onRoll && Math.sin(clock.elapsedTime * 4) > -0.2;
  });
  return (
    <Clickable onClick={onRoll}>
      <group scale={u}>
        {onRoll && (
          <mesh ref={glow} rotation-x={-Math.PI / 2} position={[0, 0.003, 0]}>
            <ringGeometry args={[0.15, 0.19, 32]} />
            <meshBasicMaterial color="#fde68a" transparent opacity={0.8} />
          </mesh>
        )}
        <mesh geometry={geo} castShadow receiveShadow>
          <meshStandardMaterial color="#b45309" roughness={0.75} side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[0, 0.13, 0]} rotation-x={Math.PI / 2}>
          <torusGeometry args={[0.13, 0.006, 6, 32]} />
          <meshStandardMaterial color="#fde68a" roughness={0.4} metalness={0.4} />
        </mesh>
        {/* dice still inside peek out of the mouth */}
        {Array.from({ length: count }, (_, i) => (
          <group key={i} position={[Math.sin(i * 2.4) * 0.035, 0.19 + (i % 2) * 0.012, Math.cos(i * 2.4) * 0.035]} rotation-y={i}>
            <PipDie value={1 + (i % 3)} body="#fef3c7" ink="#7c2d12" size={0.035} />
          </group>
        ))}
        <HitBox size={[0.3, 0.3, 0.3]} />
      </group>
    </Clickable>
  );
}

function Center({ props, R, u }: { props: DerbyTrack3DProps; R: number; u: number }) {
  const inner = R - 0.3 * u;
  const lm = props.lastMove;
  // tickets: a fan on the viewer's side of the jar
  const ticketPos = (i: number) => polar(((i - 2) / 4) * 1.5, inner * 0.62);
  return (
    <group>
      <Jar count={props.jarCount} onRoll={props.onRoll} u={u} />
      {/* this leg's dice, in roll order round the back of the jar */}
      {props.rolled.map((r, i) => {
        const a = Math.PI + ((i - 2) / 4) * 1.3;
        const isNew = lm && i === props.rolled.length - 1;
        const die = (
          <group rotation-y={a + 0.4}>
            <PipDie value={r.face} body={CAMELS[r.camel].color} ink={CAMELS[r.camel].ink} size={0.07 * u} />
          </group>
        );
        return (
          <group key={`${i}-${r.camel}`} position={polar(a, 0.27 * u)}>
            {isNew ? (
              // tossed out of the jar's mouth
              <FlyIn from={polar(a + Math.PI, 0.27 * u, 0.22 * u)} dur={0.45} arc={0.2 * u} spin={Math.PI * 2}>
                {die}
              </FlyIn>
            ) : (
              die
            )}
          </group>
        );
      })}
      {/* leg tickets */}
      {CAMEL_IDS.map((c, i) => {
        const v = props.topTickets[c];
        const can = props.onTicket && v !== null;
        return (
          <group key={c} position={ticketPos(i)} rotation-y={((i - 2) / 4) * 1.5}>
            <Clickable onClick={can ? () => props.onTicket!(c) : null}>
              <FlatCard face={ticketTex(c, v)} back={ticketTex(c, v)} w={0.16 * u} h={0.22 * u} glow={can ? "#fde68a" : null} />
              {can && <HitBox size={[0.2 * u, 0.12 * u, 0.26 * u]} />}
            </Clickable>
          </group>
        );
      })}
      {/* weather card on an easel behind the jar, facing me, tall enough to clear the jar */}
      <group position={polar(Math.PI, inner * 0.68, 0)}>
        <mesh position={[0, 0.0, -0.035 * u]} rotation-x={-0.12}>
          <cylinderGeometry args={[0.008 * u, 0.008 * u, 0.5 * u, 6]} />
          <meshStandardMaterial color="#78350f" />
        </mesh>
        <mesh position={[0, 0.3 * u, 0]} rotation-x={-0.12} castShadow>
          <planeGeometry args={[0.2 * u, 0.28 * u]} />
          <meshStandardMaterial map={weatherTex(props.weather)} side={THREE.DoubleSide} roughness={0.5} />
        </mesh>
        <mesh position={[0, 0.0, -0.03 * u]} rotation-x={-0.12}>
          <boxGeometry args={[0.22 * u, 0.02 * u, 0.06 * u]} />
          <meshStandardMaterial color="#78350f" />
        </mesh>
      </group>
      {/* final-bet piles, backs only */}
      {(["win", "lose"] as const).map((kind, i) => (
        <group key={kind} position={polar(Math.PI + (i ? -1 : 1) * 1.05, inner * 0.6)} rotation-y={Math.PI + (i ? -1 : 1) * 1.05 + Math.PI}>
          <mesh rotation-x={-Math.PI / 2} position={[0, 0.002, 0]}>
            <planeGeometry args={[0.18 * u, 0.24 * u]} />
            <meshStandardMaterial map={pileBack(kind)} transparent opacity={0.35} />
          </mesh>
          <DeckPile count={kind === "win" ? props.winPile : props.losePile} back={pileBack(kind)} w={0.15 * u} h={0.21 * u} max={16} />
          <FloatIcon icon={kind === "win" ? "🏆" : "💀"} y={0.2 * u + (kind === "win" ? props.winPile : props.losePile) * 0.006} size={0.12 * u} bob={0.01} />
        </group>
      ))}
      {lm && (
        <group key={lm.id} position={trackPoint(lm.to, R, 0.03).pos}>
          <ImpactRing color={CAMELS[lm.camel].color} size={0.5 * u} />
        </group>
      )}
    </group>
  );
}

function Race({ props }: { props: DerbyTrack3DProps }) {
  const geo = useTableGeo();
  // the track hugs the table's edge; miniatures scale with the ring
  const R = Math.min(1.45, Math.max(0.82, geo.tableR * 0.8));
  // big enough to read from the over-the-shoulder camera on a phone
  const u = R / 0.78;
  return (
    <group>
      <Track R={R} u={u} targets={props.tileTargets} side={props.tileSide} onSpace={props.onSpace} tiles={props.tiles} />
      {props.spaces.flatMap((stack, sp) => stack.map((c, lv) => <Camel key={c} id={c} space={sp} level={lv} move={props.lastMove} R={R} u={u} />))}
      <Center props={props} R={R} u={u} />
      <TableSign text={props.sign} style={SIGN} y={0.95} />
    </group>
  );
}

const THEME: TableTheme = {
  background: "#1b1033",
  fog: [12, 34],
  ambient: ["#ffe4c4", 0.36],
  hemi: ["#fdba74", "#1b1033", 0.5],
  fills: [
    ["#fb923c", 0.75, -10, 4, -12],
    ["#a5b4fc", 0.3, 8, 6, 8],
  ],
  lamp: { color: "#fff1d6", intensity: 18, height: 3.3 },
  table: { top: "#0f3b2e", rim: "#5b2a12", felt: "#14532d", inlay: "#fbbf24", base: "#2a1206" },
  chair: "stool",
  chairColor: "#6b2d14",
  seatColors: ["#f472b6", "#38bdf8", "#facc15", "#4ade80", "#c084fc", "#fb923c", "#f87171", "#2dd4bf"],
  hats: ["cowboy", "none", "fedora", "none", "beret", "none", "cowboy", "none"],
};

const SIGN: BubbleStyle = { bg: "rgba(28,12,40,0.92)", fg: "#fde68a", border: "#fbbf24" };
const SAY: BubbleStyle = { bg: "rgba(255,251,235,0.97)", fg: "#78350f", border: "#f59e0b" };

export default function DerbyTrack3D(props: DerbyTrack3DProps) {
  const { viewerSeat, activeSeat } = props;
  const seats: TableSeat[] = props.seats.map((s) => ({
    seat: s.seat,
    name: s.name,
    color: s.color,
    away: s.away,
    sub: `💰 ${s.coins} · 🎫 ${s.tickets}`,
    mood: s.mood ?? (props.overview ? "clap" : activeSeat === s.seat ? "think" : "rest"),
    lookSeat: "center",
    active: activeSeat === s.seat,
    bubble: s.bubble ? { text: s.bubble.text, style: SAY, key: s.bubble.key, width: 0.8 } : null,
    tag: s.seat === viewerSeat ? { text: `💰 내 코인 ${s.coins}`, color: s.color } : null,
    // no props on the felt in front of the seats — the table's edge is the race track
  }));

  return (
    <TableScene
      cameraKey="camel-derby-camera"
      // the race runs round the table's edge — start above my shoulder so the whole track shows
      defaultCamera="table"
      seatCount={props.playerCount}
      viewerSeat={viewerSeat}
      seats={seats}
      theme={THEME}
      environment={
        <OutdoorPlaza
          lowDetail={props.lowDetail}
          ground="#b7864e"
          plaza="#7c4a24"
          trim="#fbbf24"
          skyline={{ kind: "dunes", color: "#c98d4b" }}
          sun={{ color: "#ff8a3d", position: [-16, 3, -22], size: 3 }}
          torches
        />
      }
      center={<Race props={props} />}
      overview={props.overview}
      lowDetail={props.lowDetail}
      ringColor="#fbbf24"
    />
  );
}
