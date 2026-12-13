"use client";

import { useEffect, useMemo, useRef, type MutableRefObject, type ReactNode } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { Hat, resolveLook, type PersonLook } from "@/games/shared/three/SeatedPerson";
import { modelFor } from "@/games/shared/three/VrmPerson";
import { VRM_MODEL_GENDER, VRM_WARDROBE, type VrmModel } from "@/lib/character/avatar";
import VrmBody, { addCrouch, addWalk, setBone, BODY, type BodyFace } from "@/games/shared/three/VrmBody";
import { curlHand, handRigs, reachTo } from "@/games/shared/three/vrmHands";
import type { VRM } from "@pixiv/three-vrm";
import { roomCharacterOf, useRoomCharacters } from "@/lib/character/roomCharacters";
import { AdaptiveResolution } from "@/games/shared/three/sceneFx";
import { fastShaders } from "@/games/shared/three/glSetup";
import { FLIGHT, REPLAY_LEAD, flightOf, type Flight } from "../replayTiming";
import { LOC_AWAY, LOC_HIGH, LOC_IN, LOC_LOW, PLAY_INFO, TEAM_INFO, battingTeam, fieldingTeam, membersOf, teamOf, type GameState, type Loc, type PitchResult, type PitchType, type Seat, type Team } from "../engine";

/**
 * 야구 수싸움 3D 중계 (설계: docs/reports/2026-12-06-2d-to-3d-design.md §1).
 * 포수 뒤 높은 카메라(입력 격자와 같은 포수 시점: 왼쪽 = 우타자 몸쪽)로 마운드·타석을 보여 주고,
 * 투구 결과가 공개되면(`v.last`) 와인드업 → 구종별 궤적 → 실제 코스 통과 → 스윙/타구 → 주자 이동을 재생한다.
 * 고르는 동안에는 대기 동작만 — 공개 전 정보는 그리지 않는다. 엔진은 읽기만 한다.
 *
 * 좌표: 홈 플레이트 = 원점, 투수 쪽 = −z, 1루 = +x(포수 시점 오른쪽), 1 unit = 1 m.
 */

export interface Ballpark3DProps {
  state: GameState;
  names: Record<number, string>;
  lowDetail: boolean;
}

/* ── geometry ─────────────────────────────────────────────────────── */

const MOUND: [number, number, number] = [0, 0.22, -18.4];
const BASES: THREE.Vector3[] = [new THREE.Vector3(19.4, 0, -19.4), new THREE.Vector3(0, 0, -38.8), new THREE.Vector3(-19.4, 0, -19.4)];
const HOME = new THREE.Vector3(0, 0, 0);
/** home → 1루 → 2루 → 3루 → home */
const CORNERS = [HOME, ...BASES, HOME];
const RELEASE = new THREE.Vector3(-0.42, 1.92, -16.9);
const BATTER_AT = new THREE.Vector3(-0.85, 0, 0.05);
const CATCHER_AT = new THREE.Vector3(0.05, 0, 1.15);
const HEAD_Y = 1.48;
const WALL_R = 104;

const ZONE = { left: -0.22, right: 0.22, top: 1.25, bottom: 0.55 };

/** Where a location crosses the plate (x, y) — catcher's view, 몸쪽 (col 0) = −x. */
function locPoint(l: Loc | null, r: PitchResult | null): [number, number] {
  if (r?.pc.kind === "ibb") return [1.25, 1.3];
  if (r?.pc.kind === "pitchout") return [0.95, 1.2];
  if (l === null) return [0, 0.9];
  if (l === LOC_HIGH) return [0.02, 1.48];
  if (l === LOC_LOW) return [-0.02, 0.36];
  if (l === LOC_IN) return [-0.42, 0.92];
  if (l === LOC_AWAY) return [0.42, 0.88];
  const row = Math.floor(l / 3);
  const col = l % 3;
  const cw = (ZONE.right - ZONE.left) / 3;
  const rh = (ZONE.top - ZONE.bottom) / 3;
  return [ZONE.left + (col + 0.5) * cw, ZONE.top - (row + 0.5) * rh];
}

/** Pitch position at u ∈ [0, 1] (release → plate): straight line + a break that is zero at both ends. */
function pitchAt(type: PitchType | "lob", end: [number, number], u: number, out: THREE.Vector3): THREE.Vector3 {
  const z = RELEASE.z + (0.25 - RELEASE.z) * u;
  let x = RELEASE.x + (end[0] - RELEASE.x) * u;
  let y = RELEASE.y + (end[1] - RELEASE.y) * u;
  const bump = u - Math.pow(u, 3);
  switch (type) {
    case "fast":
      y += 0.12 * (u - u * u);
      break;
    case "slider":
      x -= 0.55 * bump; // starts toward the glove side, snaps away late
      break;
    case "curve":
      y += 1.0 * (u - Math.pow(u, 2.2)); // up out of the hand, then drops off the table
      break;
    case "change":
      y += 0.22 * (u - Math.pow(u, 1.6));
      break;
    case "lob":
      y += 1.3 * (u - u * u) * 4 * 0.25;
      break;
  }
  return out.set(x, y, z);
}

/* ── the result timeline ──────────────────────────────────────────── */

interface Move {
  from: number; // −1 = home (batter), 0..2 bases
  to: number; // 0..2 bases, 3 = scored, −2 = out (fades)
  seat: Seat;
}
interface Plan {
  no: number;
  start: number; // clock seconds
  release: number;
  arrive: number;
  type: PitchType | "lob";
  end: [number, number];
  swing: "none" | "swing" | "check" | "bunt";
  contact: boolean;
  flight: Flight;
  land: THREE.Vector3;
  height: number;
  airTime: number;
  moves: Move[];
  runStart: number;
  strike: boolean;
  result: PitchResult;
  /** A safe hit (lands in a gap), an out in the field, or neither. */
  hit: boolean;
  /** FIELD_SPOTS index of the fielder who goes for the ball, and where he runs to. */
  fielder: number | null;
  fielderTo: THREE.Vector3 | null;
  /** The fielder gloves it at `land` (a catch / a clean pick-up) rather than chasing it down. */
  caught: boolean;
  /** Bases the ball is thrown to after the catch, in order. */
  throws: THREE.Vector3[];
  /** When the ball is caught / picked up, and when each throw arrives (clock seconds). */
  catchAt: number;
}

function sprayAngle(no: number): number {
  return ((((no * 2654435761) >>> 0) % 81) - 40) * (Math.PI / 180);
}

/** Who goes where: lead runners score first, the rest fill the occupied bases in order. */
function runnerMoves(r: PitchResult): Move[] {
  const before = [2, 1, 0].filter((b) => r.before.bases[b] !== null);
  const after = [2, 1, 0].filter((b) => r.bases[b] !== null);
  const moves: Move[] = [];
  if (r.steal && !r.play) {
    const from = r.steal.to - 1;
    for (const b of before) {
      if (b === from) moves.push({ from, to: r.steal.ok ? r.steal.to : -2, seat: r.steal.runner });
      else moves.push({ from: b, to: b, seat: r.before.bases[b]! });
    }
    return moves;
  }
  const play = r.play;
  const batterOn = !!play && (!PLAY_INFO[play].out || play === "FC");
  const runners: { from: number; seat: Seat }[] = before.map((b) => ({ from: b, seat: r.before.bases[b]! }));
  if (batterOn) runners.push({ from: -1, seat: r.batter });
  let scored = r.runs;
  let slot = 0;
  for (const run of runners) {
    if (scored > 0 && run.from >= 0) {
      moves.push({ ...run, to: 3 });
      scored--;
      continue;
    }
    const to = slot < after.length ? after[slot] : -2;
    if (to !== -2 && to < run.from) {
      moves.push({ ...run, to: -2 });
      continue;
    }
    slot++;
    moves.push({ ...run, to });
  }
  return moves;
}

const DEG = Math.PI / 180;
const hashOf = (no: number) => (no * 2654435761) >>> 0;
/** Point at `dist` m from home along spray angle `ang` (0 = straight away, + = toward first). */
const sprayPoint = (ang: number, dist: number) => new THREE.Vector3(Math.sin(ang) * dist, 0, -Math.cos(ang) * dist);
const spotOf = (i: number) => new THREE.Vector3(FIELD_SPOTS[i][0], 0, FIELD_SPOTS[i][1]);
/** `p` moved `m` metres toward home plate. */
const towardHome = (p: THREE.Vector3, m: number) => p.clone().addScaledVector(p.clone().negate().normalize(), m);
const OUTFIELD = [4, 5, 6];
function nearestOutfielder(p: THREE.Vector3): number {
  let best = 5;
  let d = Infinity;
  for (const i of OUTFIELD) {
    const dd = spotOf(i).distanceTo(p);
    if (dd < d) {
      d = dd;
      best = i;
    }
  }
  return best;
}

/**
 * Where the ball goes and who fields it — chosen so the picture tells the play: outs are hit
 * AT a fielder who gloves it (and throws on a grounder), hits drop into the gaps and get
 * chased down, a home run clears the wall.
 */
function fieldPlay(r: PitchResult, f: ReturnType<typeof flightOf>): Pick<Plan, "land" | "hit" | "fielder" | "fielderTo" | "caught" | "throws"> {
  const h = hashOf(r.no);
  const pick = <T,>(xs: T[], salt = 0) => xs[(h >>> salt) % xs.length];
  const none = { hit: false, fielder: null, fielderTo: null, caught: false, throws: [] as THREE.Vector3[] };
  if (f.flight === "foul") {
    const ang = (r.no & 1 ? 1 : -1) * (2.3 + ((r.no >> 1) % 5) * 0.08);
    return { ...none, land: new THREE.Vector3(Math.sin(ang) * 22, 0, -Math.cos(ang) * 22) };
  }
  switch (r.play) {
    case "GO":
    case "DP":
    case "FC": {
      const fi = pick([0, 1, 2, 3]);
      const land = towardHome(spotOf(fi), 1.4);
      const throws = r.play === "DP" ? [BASES[1], BASES[0]] : r.play === "FC" ? [BASES[1]] : [BASES[0]];
      return { land, hit: false, fielder: fi, fielderTo: land, caught: true, throws };
    }
    case "PO": {
      const fi = pick([0, 1, 2, 3]);
      const land = towardHome(spotOf(fi), 3);
      return { land, hit: false, fielder: fi, fielderTo: land, caught: true, throws: [] };
    }
    case "LO": {
      const fi = pick([1, 2, 0, 3]);
      const land = spotOf(fi).add(new THREE.Vector3(pick([-1.3, 1.3], 3), 0, 0)); // a diving stab
      return { land, hit: false, fielder: fi, fielderTo: land, caught: true, throws: [] };
    }
    case "FO":
    case "SF": {
      const fi = pick(OUTFIELD);
      const land = towardHome(spotOf(fi), pick([2, 5, 8], 3));
      return { land, hit: false, fielder: fi, fielderTo: land, caught: true, throws: r.play === "SF" ? [HOME] : [] };
    }
    case "SAC":
    case "BH": {
      const land = sprayPoint(pick([-0.35, 0.35]), f.dist);
      const fi = land.x < 0 ? 3 : 0; // the corner man charges
      // a sacrifice is fielded cleanly and thrown to first; a bunt hit is reached too late
      return { land, hit: r.play === "BH", fielder: fi, fielderTo: land.clone(), caught: r.play === "SAC", throws: r.play === "SAC" ? [BASES[0]] : [] };
    }
    case "1B": {
      const ang = (f.flight === "ground" ? pick([-24, 22, 1]) : pick([-13, 12, -31, 30])) * DEG;
      const land = sprayPoint(ang, f.dist);
      const fi = nearestOutfielder(land);
      return { land, hit: true, fielder: fi, fielderTo: land.clone(), caught: false, throws: [] };
    }
    case "2B":
    case "3B": {
      const ang = (r.play === "3B" ? pick([-38, 38]) : pick([-15, 15, -38, 38])) * DEG;
      const land = sprayPoint(ang, f.dist);
      const fi = nearestOutfielder(land);
      return { land, hit: true, fielder: fi, fielderTo: land.clone(), caught: false, throws: [] };
    }
    case "HR":
      return { ...none, hit: true, land: sprayPoint(sprayAngle(r.no) * 0.8, f.dist) };
    default:
      return { ...none, land: sprayPoint(sprayAngle(r.no), f.dist) };
  }
}

function makePlan(r: PitchResult, start: number): Plan {
  const type: PitchType | "lob" = r.pc.kind === "pitch" ? r.pc.type : r.pc.kind === "ibb" ? "lob" : "fast";
  const release = start + (r.pc.kind === "ibb" ? 0.55 : 0.9);
  const arrive = release + (type === "lob" ? 1.0 : FLIGHT[type]);
  const end = locPoint(r.loc, r);
  const f = flightOf(r);
  const swing: Plan["swing"] = r.bc.kind === "bunt" ? "bunt" : r.bc.kind === "swing" ? (r.checked ? "check" : "swing") : "none";
  const fp = fieldPlay(r, f);
  const contact = f.flight !== null;
  const moves = runnerMoves(r);
  const runStart = r.steal && !r.play ? release : arrive + 0.15;
  const [ex, ey] = end;
  const strike = ex >= ZONE.left - 0.04 && ex <= ZONE.right + 0.04 && ey >= ZONE.bottom - 0.04 && ey <= ZONE.top + 0.04;
  return { no: r.no, start, release, arrive, type, end, swing, contact, flight: f.flight, height: f.height, airTime: f.air, moves, runStart, strike, result: r, ...fp, catchAt: arrive + f.air };
}

/** Seconds per throw after a catch, and the pause before the first one. */
const THROW_T = 0.5;
const THROW_HOLD = 0.25;

/** Ball position after contact (t seconds since contact). */
function battedAt(p: Plan, t: number, out: THREE.Vector3): THREE.Vector3 {
  const k = Math.min(1, t / p.airTime);
  const from = new THREE.Vector3(0.1, 0.95, 0.15);
  if (p.flight === "ground" || p.flight === "bunt") {
    // a few hops, slowing down
    const e = 1 - Math.pow(1 - k, 2);
    out.lerpVectors(from, p.land, e);
    const hop = Math.abs(Math.sin(k * Math.PI * (p.flight === "bunt" ? 2 : 4))) * (1 - k) * (p.flight === "bunt" ? 0.3 : 1.4);
    out.y = Math.max(0.05, from.y * (1 - k * 3)) * (k < 0.33 ? 1 : 0) + hop + 0.05;
    return out;
  }
  out.lerpVectors(from, p.land, k);
  const endY = p.caught ? 1.25 : 0.05; // a catch ends in the glove, not on the grass
  out.y = from.y * (1 - k) + endY * k + 4 * p.height * k * (1 - k) + (p.caught ? 0 : 0.05 * (1 - k));
  if (p.flight === "hr" && k >= 1) out.y = -5; // gone into the seats
  return out;
}

/** How far a ball that drops in keeps rolling (m), and the hit's chase: the fielder gets there this late (s). */
const ROLL = 5;
const CHASE_LATE = 0.9;
const _dir = new THREE.Vector3();

/** Where the fielder `i` is at `clock` for this plan (runs at contact, drifts back once the play is over). */
function fielderAt(p: Plan | null, i: number, clock: number, out: THREE.Vector3): { running: boolean } {
  out.set(FIELD_SPOTS[i][0], 0, FIELD_SPOTS[i][1]);
  if (!p || p.fielder !== i || !p.fielderTo) return { running: false };
  const target = _dir.copy(p.fielderTo);
  if (!p.caught && p.flight !== "hr" && p.flight !== "bunt") {
    // chasing a hit: run to where the ball stops rolling
    _dirRoll(p, target);
  }
  const reach = p.caught ? p.catchAt - p.arrive : p.airTime + CHASE_LATE;
  const k = clamp01((clock - p.arrive - 0.12) / Math.max(0.3, reach - 0.12));
  const back = smooth((clock - p.start - 6.3) / 1.2);
  const go = smooth(k) * (1 - back);
  out.lerp(target, go);
  return { running: (k > 0 && k < 1) || (back > 0 && back < 1) };
}
function _dirRoll(p: Plan, out: THREE.Vector3) {
  const d = new THREE.Vector3(p.land.x, 0, p.land.z).normalize();
  out.copy(p.land).addScaledVector(d, ROLL);
}

const _f = new THREE.Vector3();
const _g = new THREE.Vector3();
/**
 * The ball after contact (`clock` absolute): the batted flight, then a catch in the fielder's
 * glove and the throws, or a roll into the gap and the pick-up. False = not on screen.
 */
function ballAfterContact(p: Plan, clock: number, out: THREE.Vector3): boolean {
  const t = clock - p.arrive;
  if (t < p.airTime) {
    battedAt(p, t, out);
    return out.y > -1;
  }
  if (p.flight === "hr") return false;
  if (p.flight === "foul") {
    battedAt(p, p.airTime, out);
    return t < p.airTime + 0.8;
  }
  const pickup = p.caught ? p.catchAt : p.catchAt + CHASE_LATE;
  if (clock < pickup) {
    // dropped in: skipping on into the gap
    const r = 1 - Math.exp(-(t - p.airTime) * 2.2);
    _dir.set(p.land.x, 0, p.land.z).normalize();
    out.copy(p.land).addScaledVector(_dir, ROLL * r);
    out.y = 0.06 + Math.abs(Math.sin(r * Math.PI * 2)) * 0.5 * (1 - r);
    return true;
  }
  // in the glove: the fielder's hand, then the throws
  const fi = p.fielder ?? 5;
  fielderAt(p, fi, pickup, _f);
  _f.y = 1.25;
  const throws = p.caught ? p.throws : [BASES[1]]; // a hit gets thrown back in to second
  let from = _f;
  let at = pickup + THROW_HOLD;
  if (clock < at) {
    out.copy(_f);
    return true;
  }
  for (const to of throws) {
    const legT = THROW_T * Math.max(0.6, Math.min(2.2, from.distanceTo(to) / 28));
    if (clock < at + legT) {
      const k = (clock - at) / legT;
      out.lerpVectors(from, _g.set(to.x, 1.2, to.z), k);
      out.y = lerp(from.y, 1.2, k) + 4 * Math.min(4, from.distanceTo(to) * 0.06) * k * (1 - k);
      return true;
    }
    at += legT;
    from = _g.set(to.x, 1.2, to.z).clone();
  }
  out.copy(from);
  return clock < at + 0.6;
}

/* ── textures ─────────────────────────────────────────────────────── */

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat?: [number, number]): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  t.anisotropy = 4;
  return t;
}

function grassTex() {
  return canvasTex(
    256,
    256,
    (c) => {
      // mowed stripes
      for (let i = 0; i < 8; i++) {
        c.fillStyle = i % 2 ? "#2f7d36" : "#3a8c3f";
        c.fillRect(0, i * 32, 256, 32);
      }
      for (let i = 0; i < 2400; i++) {
        c.fillStyle = `rgba(${Math.random() < 0.5 ? "20,60,20" : "120,170,90"},${0.08 + Math.random() * 0.1})`;
        c.fillRect(Math.random() * 256, Math.random() * 256, 1.5, 1.5);
      }
    },
    [14, 14],
  );
}

function dirtTex() {
  return canvasTex(
    128,
    128,
    (c) => {
      c.fillStyle = "#a8774a";
      c.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 1600; i++) {
        c.fillStyle = `rgba(${Math.random() < 0.5 ? "90,55,30" : "210,170,120"},${0.12 + Math.random() * 0.15})`;
        c.fillRect(Math.random() * 128, Math.random() * 128, 1.2, 1.2);
      }
    },
    [10, 10],
  );
}

function crowdTex() {
  return canvasTex(
    512,
    64,
    (c) => {
      c.fillStyle = "#151b28";
      c.fillRect(0, 0, 512, 64);
      const cols = ["#e5e7eb", "#f87171", "#60a5fa", "#fbbf24", "#34d399", "#f472b6", "#a78bfa", "#fb923c", "#94a3b8"];
      for (let row = 0; row < 3; row++)
        for (let x = 0; x < 512; x += 9) {
          if (Math.random() < 0.18) continue;
          c.fillStyle = cols[(Math.random() * cols.length) | 0];
          c.globalAlpha = 0.75;
          c.fillRect(x + Math.random() * 2, row * 21 + 9 + Math.random() * 3, 6, 10);
          c.fillStyle = "#d8ad85";
          c.beginPath();
          c.arc(x + 3 + Math.random() * 2, row * 21 + 6 + Math.random() * 2, 2.6, 0, Math.PI * 2);
          c.fill();
          c.globalAlpha = 1;
        }
    },
    [5, 1],
  );
}

/* ── the stadium ──────────────────────────────────────────────────── */

function Stadium({ lowDetail }: { lowDetail: boolean }) {
  const grass = useMemo(() => grassTex(), []);
  const dirt = useMemo(() => dirtTex(), []);
  const crowd = useMemo(() => crowdTex(), []);
  const seg = lowDetail ? 48 : 96;
  const fair = Math.PI / 2; // 90° between the foul lines
  return (
    <group>
      {/* outfield grass */}
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[150, seg]} />
        <meshStandardMaterial map={grass} roughness={0.95} />
      </mesh>
      {/* infield dirt arc + base paths */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.01, -18.4]} receiveShadow>
        <circleGeometry args={[29, seg]} />
        <meshStandardMaterial map={dirt} roughness={1} />
      </mesh>
      {/* infield grass diamond */}
      <mesh rotation-x={-Math.PI / 2} rotation-z={Math.PI / 4} position={[0, 0.02, -19.4]} receiveShadow>
        <planeGeometry args={[25, 25]} />
        <meshStandardMaterial map={grass} roughness={0.95} />
      </mesh>
      {/* home-plate dirt circle */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.025, 0]} receiveShadow>
        <circleGeometry args={[4, 40]} />
        <meshStandardMaterial map={dirt} roughness={1} />
      </mesh>
      {/* mound */}
      <mesh position={[0, 0.1, -18.4]} receiveShadow castShadow={!lowDetail}>
        <cylinderGeometry args={[1.4, 2.7, 0.22, 32]} />
        <meshStandardMaterial map={dirt} roughness={1} />
      </mesh>
      <mesh position={[0, 0.225, -18.6]}>
        <boxGeometry args={[0.61, 0.02, 0.15]} />
        <meshStandardMaterial color="#f5f5f4" />
      </mesh>
      {/* batter's boxes + home plate */}
      {[-0.95, 0.95].map((x) => (
        <mesh key={x} rotation-x={-Math.PI / 2} position={[x, 0.03, 0]}>
          <ringGeometry args={[0.0, 0.01, 4]} />
          <meshBasicMaterial color="#fff" />
        </mesh>
      ))}
      {[-0.95, 0.95].map((x) => (
        <lineSegments key={`b${x}`} position={[x, 0.032, 0]} rotation-x={-Math.PI / 2}>
          <edgesGeometry args={[new THREE.PlaneGeometry(1.0, 1.8)]} />
          <lineBasicMaterial color="#f8fafc" transparent opacity={0.8} />
        </lineSegments>
      ))}
      <mesh position={[0, 0.035, 0.1]} rotation-x={-Math.PI / 2}>
        <shapeGeometry args={[plateShape()]} />
        <meshStandardMaterial color="#fafaf9" roughness={0.6} />
      </mesh>
      {/* bases */}
      {BASES.map((b, i) => (
        <mesh key={i} position={[b.x, 0.05, b.z]} rotation-y={Math.PI / 4} castShadow={!lowDetail}>
          <boxGeometry args={[0.38, 0.08, 0.38]} />
          <meshStandardMaterial color="#fafaf9" roughness={0.5} />
        </mesh>
      ))}
      {/* foul lines */}
      {[1, -1].map((s) => (
        <mesh key={s} position={[(s * WALL_R) / 2 / Math.SQRT2, 0.04, -WALL_R / 2 / Math.SQRT2]} rotation-y={(s * Math.PI) / 4} rotation-x={-Math.PI / 2}>
          <planeGeometry args={[0.1, WALL_R]} />
          <meshBasicMaterial color="#f8fafc" />
        </mesh>
      ))}
      {/* outfield wall */}
      <mesh position={[0, 1.8, 0]}>
        <cylinderGeometry args={[WALL_R, WALL_R, 3.6, seg, 1, true, Math.PI - fair / 2 - 0.02, fair + 0.04]} />
        <meshStandardMaterial color="#14532d" roughness={0.8} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 3.65, 0]}>
        <cylinderGeometry args={[WALL_R + 0.05, WALL_R + 0.05, 0.12, seg, 1, true, Math.PI - fair / 2 - 0.02, fair + 0.04]} />
        <meshBasicMaterial color="#facc15" side={THREE.DoubleSide} />
      </mesh>
      {/* foul poles */}
      {[1, -1].map((s) => (
        <mesh key={`p${s}`} position={[(s * WALL_R) / Math.SQRT2, 9, -WALL_R / Math.SQRT2]}>
          <cylinderGeometry args={[0.18, 0.18, 18, 8]} />
          <meshStandardMaterial color="#facc15" emissive="#facc15" emissiveIntensity={0.4} />
        </mesh>
      ))}
      {/* stands: tiers of crowd */}
      {Array.from({ length: lowDetail ? 4 : 7 }, (_, i) => (
        <mesh key={`s${i}`} position={[0, 5 + i * 4, 0]}>
          <cylinderGeometry args={[WALL_R + 6 + i * 6, WALL_R + 2 + i * 6, 4, seg, 1, true, Math.PI - fair / 2 - 0.35, fair + 0.7]} />
          <meshStandardMaterial map={crowd} roughness={0.9} side={THREE.DoubleSide} emissive="#1e293b" emissiveIntensity={0.25} />
        </mesh>
      ))}
      {/* light towers */}
      {[-1, 1].map((s) => (
        <group key={`l${s}`} position={[s * 78, 0, -92]}>
          <mesh position={[0, 24, 0]}>
            <cylinderGeometry args={[0.5, 0.8, 48, 8]} />
            <meshStandardMaterial color="#334155" />
          </mesh>
          <mesh position={[0, 49, 0]} rotation-y={s * 0.6}>
            <boxGeometry args={[10, 5, 0.6]} />
            <meshStandardMaterial color="#f8fafc" emissive="#fff7d6" emissiveIntensity={2.2} />
          </mesh>
        </group>
      ))}
      {/* backstop */}
      <mesh position={[0, 1.4, 0]}>
        <cylinderGeometry args={[16, 16, 2.8, 32, 1, true, -Math.PI / 3, (Math.PI * 2) / 3]} />
        <meshStandardMaterial color="#1e3a5f" roughness={0.8} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

function plateShape(): THREE.Shape {
  const s = new THREE.Shape();
  const w = 0.216;
  s.moveTo(-w, 0);
  s.lineTo(w, 0);
  s.lineTo(w, 0.216);
  s.lineTo(0, 0.432);
  s.lineTo(-w, 0.216);
  s.closePath();
  return s;
}

/* ── fielders: simple silhouettes at a distance ───────────────────── */

const FIELD_SPOTS: [number, number][] = [
  [15.5, -24],
  [7, -33],
  [-7.5, -33],
  [-16, -23],
  [-33, -72],
  [0, -86],
  [33, -72],
];

function Fielders({ color, live }: { color: string; live: MutableRefObject<Live> }) {
  const refs = useRef<(THREE.Group | null)[]>([]);
  const pos = useRef(new THREE.Vector3());
  useFrame(({ clock }) => {
    const L = live.current;
    refs.current.forEach((g, i) => {
      if (!g) return;
      const was = g.position.clone();
      const { running } = fielderAt(L.plan, i, L.clock, pos.current);
      g.position.copy(pos.current);
      if (running && was.distanceToSquared(pos.current) > 1e-5) {
        g.rotation.y = Math.atan2(pos.current.x - was.x, pos.current.z - was.z);
        g.position.y = Math.abs(Math.sin(clock.elapsedTime * 14 + i)) * 0.12; // running bob
      } else {
        // set: face home plate
        const want = Math.atan2(-pos.current.x, -pos.current.z);
        g.rotation.y += Math.atan2(Math.sin(want - g.rotation.y), Math.cos(want - g.rotation.y)) * 0.15;
        g.position.y = 0;
      }
    });
  });
  return (
    <group>
      {FIELD_SPOTS.map(([x, z], i) => (
        <group
          key={i}
          ref={(g) => {
            refs.current[i] = g;
          }}
          position={[x, 0, z]}
          rotation-y={Math.atan2(-x, -z)}
        >
          {/* legs */}
          {[-0.12, 0.12].map((lx) => (
            <mesh key={lx} position={[lx, 0.42, 0]} rotation-z={lx * 0.6} castShadow>
              <capsuleGeometry args={[0.085, 0.62, 3, 8]} />
              <meshStandardMaterial color="#e7e5e4" roughness={0.75} />
            </mesh>
          ))}
          {/* jersey + belt */}
          <mesh position={[0, 1.12, 0]} castShadow>
            <capsuleGeometry args={[0.2, 0.42, 4, 10]} />
            <meshStandardMaterial color="#f5f5f4" roughness={0.7} />
          </mesh>
          <mesh position={[0, 0.86, 0]}>
            <cylinderGeometry args={[0.205, 0.205, 0.06, 12]} />
            <meshStandardMaterial color="#1f2937" />
          </mesh>
          {/* sleeves in the team colour, arms hanging ready */}
          {[-1, 1].map((sx) => (
            <mesh key={sx} position={[sx * 0.27, 1.1, 0.08]} rotation-x={-0.5} rotation-z={sx * 0.25}>
              <capsuleGeometry args={[0.065, 0.42, 3, 8]} />
              <meshStandardMaterial color={color} roughness={0.7} />
            </mesh>
          ))}
          <mesh position={[0, 1.6, 0]}>
            <sphereGeometry args={[0.14, 12, 10]} />
            <meshStandardMaterial color="#d9a77c" roughness={0.8} />
          </mesh>
          <mesh position={[0, 1.66, 0]}>
            <sphereGeometry args={[0.15, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial color={color} roughness={0.6} />
          </mesh>
          <mesh position={[0, 1.67, 0.13]} rotation-x={0.2}>
            <boxGeometry args={[0.2, 0.015, 0.14]} />
            <meshStandardMaterial color={color} roughness={0.6} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/* ── shared animation state ───────────────────────────────────────── */

/** Shared per-frame state the Director writes and the actors read (methods, so the actors' props stay untouched). */
class Live {
  plan: Plan | null = null;
  /** Bases (seats) to show when no runner move is playing. */
  bases: (Seat | null)[] = [null, null, null];
  clock = 0;
  tick(clock: number, plan: Plan | null, bases: (Seat | null)[]) {
    this.clock = clock;
    this.plan = plan;
    this.bases = bases;
  }
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};

/* keyframes: [time, value] pairs, smoothly interpolated */
function key(t: number, frames: [number, number][]): number {
  if (t <= frames[0][0]) return frames[0][1];
  for (let i = 1; i < frames.length; i++) {
    if (t <= frames[i][0]) {
      const [t0, v0] = frames[i - 1];
      const [t1, v1] = frames[i];
      return lerp(v0, v1, smooth((t - t0) / (t1 - t0)));
    }
  }
  return frames[frames.length - 1][1];
}

/* ── actors ───────────────────────────────────────────────────────── */

interface Kit {
  team: Team;
  number: number;
}

const numberTexCache = new Map<string, THREE.CanvasTexture>();
/** A jersey number in the team colour with a white outline (one texture per number + colour). */
function numberTex(n: number, color: string): THREE.CanvasTexture {
  const id = `${n}|${color}`;
  let t = numberTexCache.get(id);
  if (!t) {
    t = canvasTex(128, 128, (c) => {
      c.clearRect(0, 0, 128, 128);
      c.font = "900 92px system-ui, sans-serif";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.lineJoin = "round";
      c.lineWidth = 12;
      c.strokeStyle = "#ffffff";
      c.strokeText(String(n), 64, 70);
      c.fillStyle = color;
      c.fillText(String(n), 64, 70);
    });
    numberTexCache.set(id, t);
  }
  return t;
}

/** The uniform's rigid parts: a cap on the head and the number on the back (VrmBody's head / back slots). */
function kitSlots(kit: Kit | null | undefined, lowDetail: boolean): { head?: ReactNode; back?: ReactNode } {
  if (!kit) return {};
  const color = TEAM_INFO[kit.team].color;
  return {
    // VrmBody's head slot sits at the crown; the cartoon cap is built round a head centre ~2 cm lower
    head: (
      <group position={[0, -0.03, 0.005]} scale={0.52}>
        <Hat kind="cap" color={color} seg={lowDetail ? 10 : 18} />
      </group>
    ),
    back: (
      <mesh position={[0, 0.0, -0.125]} rotation-y={Math.PI}>
        <planeGeometry args={[0.17, 0.17]} />
        <meshBasicMaterial map={numberTex(kit.number, color)} transparent depthWrite={false} toneMapped={false} />
      </mesh>
    ),
  };
}

const gloveGeo = new THREE.SphereGeometry(0.11, 12, 10);
const gloveMat = new THREE.MeshStandardMaterial({ color: "#7c4a1e", roughness: 0.7 });
const batMat = new THREE.MeshStandardMaterial({ color: "#d6b07a", roughness: 0.45 });
const ringGeo = new THREE.RingGeometry(0.5, 0.6, 32);

function Glove() {
  return <mesh geometry={gloveGeo} material={gloveMat} scale={[1, 1.2, 0.6]} />;
}

function TeamRing({ color }: { color: string }) {
  return (
    <mesh geometry={ringGeo} rotation-x={-Math.PI / 2} position={[0, 0.04, 0]}>
      <meshBasicMaterial color={color} transparent opacity={0.75} />
    </mesh>
  );
}

function Pitcher({ look, seed, color, live, lowDetail, kit }: { look: PersonLook; seed: number; color: string; live: MutableRefObject<Live>; lowDetail: boolean; kit?: Kit | null }) {
  const pose = (o: Float32Array, t: number) => {
    const p = live.current.plan;
    const u = p ? live.current.clock - p.start : 99;
    const breath = Math.sin(t * 1.8 + seed) * 0.02;
    if (u > 2.6 || u < 0) {
      // set position: glove at the belt, peering in for the sign
      setBone(o, "rightUpperArm", -0.35, 0, 0.25);
      setBone(o, "rightLowerArm", -1.3);
      setBone(o, "leftUpperArm", -0.35, 0, -0.25);
      setBone(o, "leftLowerArm", -1.35);
      o[BODY.spine] += 0.12 + breath;
      setBone(o, "head", 0.12);
      return;
    }
    const lob = p!.type === "lob";
    const r = p!.release - p!.start; // ≈ 0.9 (0.55 for a lob)
    const s = lob ? 0.6 : 1;
    setBone(o, "leftUpperLeg", key(u, [[0, 0], [0.45 * s, -1.45 * s], [r - 0.12, -0.55], [r + 0.3, -0.35]]));
    setBone(o, "leftLowerLeg", key(u, [[0, 0], [0.45 * s, 1.6 * s], [r - 0.12, 0.25], [r + 0.3, 0.3]]));
    setBone(o, "rightUpperLeg", key(u, [[0, 0], [r - 0.12, 0.35], [r + 0.25, 0.1], [r + 0.5, -0.5 * s], [r + 0.9, 0]]));
    setBone(o, "rightLowerLeg", key(u, [[0, 0], [r - 0.12, 0.5], [r + 0.5, 0.9 * s], [r + 0.9, 0.1]]));
    setBone(o, "spine", key(u, [[0, 0.05], [0.45, -0.05], [r - 0.1, -0.1], [r, 0.55 * s], [r + 0.5, 0.35]]), key(u, [[0, 0], [0.45, -0.7 * s], [r - 0.1, -0.4 * s], [r + 0.05, 0.6 * s], [r + 0.6, 0.3]]));
    setBone(
      o,
      "rightUpperArm",
      key(u, [[0, -0.35], [0.45, -0.6], [r - 0.15, 0.7 * s], [r, -2.3 * s], [r + 0.3, -1.1], [r + 0.9, -0.3]]),
      0,
      key(u, [[0, 0.25], [0.45, 0.3], [r - 0.15, -1.45 * s], [r, -0.35], [r + 0.3, 0.7], [r + 0.9, 0.2]]),
    );
    setBone(o, "rightLowerArm", key(u, [[0, -1.3], [0.45, -1.5], [r - 0.15, -1.6 * s], [r, -0.25], [r + 0.4, -0.6]]));
    setBone(o, "leftUpperArm", key(u, [[0, -0.35], [0.45, -0.6], [r - 0.15, -1.45], [r + 0.1, -0.7], [r + 0.6, -0.4]]), 0, key(u, [[0, -0.25], [r - 0.15, 0.25], [r + 0.1, 0.5], [r + 0.6, 0.1]]));
    setBone(o, "leftLowerArm", key(u, [[0, -1.35], [r - 0.15, -0.6], [r + 0.2, -1.5]]));
    setBone(o, "head", 0.1);
  };
  const face = (): BodyFace => ({ angry: 0.25 });
  return (
    <group position={MOUND} rotation-y={0}>
      <TeamRing color={color} />
      <VrmBody look={look} seed={seed} headY={HEAD_Y} pose={pose} face={face} follow={22} lowDetail={lowDetail} attach={{ leftHand: <Glove /> }} {...kitSlots(kit, lowDetail)} />
    </group>
  );
}

/**
 * The bat lives in the batter's frame (figure faces +z toward the plate, the pitcher on its left = +x,
 * the catcher at −x). Its direction is a sweep angle ψ (0 = laid back toward the catcher, π/2 = square
 * over the plate, past π = wrapped round after the follow-through) and an elevation e; both hands are
 * then put ON it by two-bone IK (bottom hand = left, top hand = right, a right-handed hitter), fingers
 * curled round the handle — so the grip holds whatever the swing does and whatever the body's size.
 */
interface BatKin {
  psi: number;
  e: number;
  hands: [number, number, number];
  /** Top hand's distance from the knob (slides up the barrel for a bunt). */
  top: number;
}
const STANCE: BatKin = { psi: 0.18, e: 1.02, hands: [-0.2, 1.3, 0.16], top: 0.165 };
const CONTACT: BatKin = { psi: Math.PI / 2, e: -0.06, hands: [0.04, 1.0, 0.36], top: 0.165 };
const FOLLOW: BatKin = { psi: Math.PI / 2 + 2.9, e: 0.35, hands: [0.22, 1.32, 0.06], top: 0.165 };
const BUNT: BatKin = { psi: Math.PI / 2, e: 0.08, hands: [0.0, 1.1, 0.32], top: 0.42 };
const CHECK: BatKin = { psi: 0.95, e: 0.55, hands: [-0.06, 1.1, 0.3], top: 0.165 };

function mixKin(a: BatKin, b: BatKin, k: number, out: BatKin): BatKin {
  const h0 = a.hands[0], h1 = a.hands[1], h2 = a.hands[2];
  out.psi = lerp(a.psi, b.psi, k);
  out.e = lerp(a.e, b.e, k);
  out.top = lerp(a.top, b.top, k);
  out.hands[0] = lerp(h0, b.hands[0], k);
  out.hands[1] = lerp(h1, b.hands[1], k);
  out.hands[2] = lerp(h2, b.hands[2], k);
  return out;
}

/** The bat for this moment of the plan (`u` = seconds since the plan started). */
function batKin(u: number, p: Plan | null, t: number, seed: number, out: BatKin): BatKin {
  const idle = () => {
    mixKin(STANCE, STANCE, 0, out);
    out.psi += Math.sin(t * 2.4 + seed) * 0.07; // the little waggle while waiting
    out.e += Math.sin(t * 2.4 + seed + 1) * 0.04;
    return out;
  };
  if (!p || u > 3.2 || u < 0) return idle();
  const rel = p.release - p.start;
  const hit = p.arrive - p.start;
  if (p.swing === "bunt") {
    const k = smooth((u - rel + 0.6) / 0.35);
    const back = smooth((u - hit - 1.1) / 0.6);
    return mixKin(STANCE, BUNT, k * (1 - back), out);
  }
  if (p.swing === "none") {
    // a take: a small load as the pitch comes, then settle back
    const load = smooth((u - rel + 0.25) / 0.25) * (1 - smooth((u - hit - 0.2) / 0.5));
    idle();
    out.hands[0] -= 0.05 * load;
    out.psi -= 0.08 * load;
    return out;
  }
  const begin = hit - 0.2;
  if (u < begin) {
    // the load: hands drift back just before the swing starts
    const load = smooth((u - begin + 0.3) / 0.3);
    idle();
    out.hands[0] -= 0.06 * load;
    out.psi -= 0.1 * load;
    return out;
  }
  if (p.swing === "check") {
    const k = u < hit ? smooth((u - begin) / 0.2) : 1 - smooth((u - hit) / 0.35);
    return mixKin(STANCE, CHECK, k, out);
  }
  if (u < hit) {
    const k = (u - begin) / 0.2;
    mixKin(STANCE, CONTACT, k * k, out);
    out.psi = lerp(STANCE.psi, CONTACT.psi, Math.pow(k, 1.6)); // the barrel lags, then whips through
    return out;
  }
  mixKin(CONTACT, FOLLOW, smooth((u - hit) / 0.32), out);
  const back = smooth((u - hit - 1.15) / 0.7);
  return back > 0 ? mixKin(out, STANCE, back, out) : out;
}

const kA = new THREE.Vector3();
const kF = new THREE.Vector3();
const kK = new THREE.Vector3();
const kW = new THREE.Vector3();
const kP = new THREE.Vector3();
const kT = new THREE.Vector3();
const X_AXIS = new THREE.Vector3(1, 0, 0);
const BOTTOM_HAND = 0.065;

function Batter({ look, seed, color, live, lowDetail, kit }: { look: PersonLook; seed: number; color: string; live: MutableRefObject<Live>; lowDetail: boolean; kit?: Kit | null }) {
  const root = useRef<THREE.Group>(null);
  const bat = useRef<THREE.Group>(null);
  const ready = useRef(false);
  const kin = useRef<BatKin>({ ...STANCE, hands: [...STANCE.hands] as [number, number, number] });
  /** Bat axis, swing direction and knob in the batter's frame, written by `pose`, read by `ik`. */
  const frame = useRef({ a: new THREE.Vector3(), f: new THREE.Vector3(), knob: new THREE.Vector3(), top: 0.165 });
  const pose = (o: Float32Array, t: number) => {
    const p = live.current.plan;
    const u = p ? live.current.clock - p.start : 99;
    const b = batKin(u, p, t, seed, kin.current);
    addCrouch(o, 0.14);
    // torso follows the bat around (and keeps turning into the follow-through)
    const turn = clamp01((b.psi - STANCE.psi) / (Math.PI / 2 - STANCE.psi));
    const wrap = Math.max(0, b.psi - Math.PI / 2);
    setBone(o, "spine", 0.16, turn * 0.75 + wrap * 0.3, 0);
    setBone(o, "chest", 0, turn * 0.4 + wrap * 0.2, 0);
    setBone(o, "head", 0.05, 1.15 - turn * 0.75 - wrap * 0.25, 0);
    setBone(o, "neck", 0, 0.3, 0);
    // a rough arm pose under the IK (what shows for the frame before the model's bones exist)
    setBone(o, "rightUpperArm", -1.1, 0, 0.3);
    setBone(o, "rightLowerArm", -1.2);
    setBone(o, "leftUpperArm", -1.2, 0, -0.2);
    setBone(o, "leftLowerArm", -0.8);
    setBone(o, "leftUpperLeg", -0.3 * turn, 0, 0.12);
    setBone(o, "rightUpperLeg", 0.1, 0, -0.12);
    setBone(o, "rightLowerLeg", 0.35 * turn);
    // the bat: axis from (ψ, e), knob just below the bottom hand
    const ce = Math.cos(b.e);
    const fr = frame.current;
    fr.a.set(-ce * Math.cos(b.psi), Math.sin(b.e), ce * Math.sin(b.psi)).normalize();
    fr.f.set(Math.sin(b.psi), 0, Math.cos(b.psi));
    fr.f.addScaledVector(fr.a, -fr.f.dot(fr.a)).normalize();
    fr.top = b.top;
    fr.knob.set(b.hands[0], b.hands[1], b.hands[2]).addScaledVector(fr.a, -(BOTTOM_HAND + 0.165) / 2);
    const g = bat.current;
    if (g) {
      g.visible = ready.current;
      g.position.copy(fr.knob);
      g.quaternion.setFromUnitVectors(X_AXIS, fr.a);
    }
  };
  const ik = (vrm: VRM) => {
    const g = root.current;
    if (!g) return;
    const fr = frame.current;
    const m = g.matrixWorld;
    kA.copy(fr.a).transformDirection(m);
    kF.copy(fr.f).transformDirection(m);
    for (const rig of handRigs(vrm)) {
      const along = rig.side === "l" ? BOTTOM_HAND : fr.top;
      // the handle sits in the curled fingers: the wrist one palm-length behind it
      const palm = kT.setFromMatrixPosition(rig.hand.matrixWorld).distanceTo(kK.setFromMatrixPosition(rig.middle.matrixWorld));
      kW.copy(fr.knob).addScaledVector(fr.a, along).applyMatrix4(m).addScaledVector(kF, -palm * 1.05);
      kP.set(rig.side === "l" ? 0.25 : -0.45, -1, rig.side === "l" ? 0.15 : -0.2).transformDirection(m);
      reachTo(rig, kW, kF, kA, kP, 1);
      curlHand(vrm, rig.side, 0.92);
    }
  };
  return (
    <group ref={root} position={BATTER_AT} rotation-y={Math.PI / 2}>
      <TeamRing color={color} />
      <VrmBody
        look={look}
        seed={seed}
        headY={HEAD_Y}
        pose={pose}
        ik={ik}
        follow={26}
        lowDetail={lowDetail}
        {...kitSlots(kit, lowDetail)}
        onReady={() => {
          ready.current = true;
        }}
      />
      <group ref={bat} visible={false}>
        {/* bat along +x of this group: knob at the origin, barrel out at +0.84 */}
        <mesh position={[0.42, 0, 0]} rotation-z={-Math.PI / 2} material={batMat} castShadow>
          <cylinderGeometry args={[0.033, 0.0135, 0.84, 12]} />
        </mesh>
        <mesh position={[-0.005, 0, 0]} material={batMat}>
          <sphereGeometry args={[0.022, 10, 8]} />
        </mesh>
      </group>
    </group>
  );
}

function Catcher({ look, seed, live, lowDetail, kit }: { look: PersonLook; seed: number; live: MutableRefObject<Live>; lowDetail: boolean; kit?: Kit | null }) {
  const pose = (o: Float32Array) => {
    const p = live.current.plan;
    addCrouch(o, 1.05);
    o[BODY.spine] += 0.15;
    // mitt up as a target, reaching toward where the ball crossed
    let reachX = 0;
    let reachY = 0;
    if (p) {
      const u = live.current.clock - p.start;
      const k = smooth((u - (p.release - p.start)) / (p.arrive - p.release));
      reachX = p.end[0] * k;
      reachY = (p.end[1] - 0.9) * k;
    }
    setBone(o, "leftUpperArm", -1.15 - reachY * 1.2, 0, 0.2 - reachX * 1.4);
    setBone(o, "leftLowerArm", -0.55);
    setBone(o, "rightUpperArm", -0.4, 0, -0.2);
    setBone(o, "rightLowerArm", -0.9);
  };
  return (
    <group position={CATCHER_AT} rotation-y={Math.PI}>
      <VrmBody look={look} seed={seed} headY={HEAD_Y} pose={pose} follow={20} lowDetail={lowDetail} attach={{ leftHand: <Glove /> }} {...kitSlots(kit, lowDetail)} />
    </group>
  );
}

const _a = new THREE.Vector3();
function basePoint(i: number): THREE.Vector3 {
  return CORNERS[Math.max(0, Math.min(4, i + 1))];
}

/** One runner slot: either standing at a base, running a Move, or hidden. */
function Runner({ slot, look, color, live, lowDetail, kit }: { slot: number; look: PersonLook; color: string; live: MutableRefObject<Live>; lowDetail: boolean; kit?: Kit | null }) {
  const root = useRef<THREE.Group>(null);
  const runPhase = useRef(0);
  const pose = (o: Float32Array, _t: number, dt: number) => {
    const g = root.current;
    if (!g) return;
    const L = live.current;
    const p = L.plan;
    const moving = p && L.clock - p.start < 6.5 ? p.moves[slot] : undefined;
    if (moving) {
      const legs = moving.to === -2 ? 0.6 : (moving.to === 3 ? 4 : moving.to) - moving.from;
      const dur = Math.max(0.6, Math.abs(legs) * 0.95);
      const k = clamp01((L.clock - p!.runStart) / dur);
      const at = moving.from + (moving.to === -2 ? 0.5 : (moving.to === 3 ? 3 : moving.to) - moving.from) * k;
      const seg = Math.min(3, Math.floor(at + 1));
      const f = at + 1 - seg;
      _a.lerpVectors(CORNERS[seg], CORNERS[Math.min(4, seg + 1)], f);
      const lead = k <= 0 && moving.from >= 0 ? 1.4 : 0;
      const next = CORNERS[Math.min(4, seg + 1)];
      const dir = Math.atan2(next.x - CORNERS[seg].x, next.z - CORNERS[seg].z);
      g.position.set(_a.x + Math.sin(dir) * lead, 0, _a.z + Math.cos(dir) * lead);
      g.rotation.y = dir;
      const gone = moving.to === -2 && k >= 1;
      const home = moving.to === 3 && k >= 1;
      g.visible = !gone && !home && !(moving.from === -1 && k <= 0);
      if (k > 0 && k < 1) {
        runPhase.current += dt * 11;
        addWalk(o, runPhase.current, 1, "run");
      }
      return;
    }
    // standing on a base: count which occupied base this slot is
    const occ = [2, 1, 0].filter((b) => L.bases[b] !== null);
    const b = occ[slot];
    if (b === undefined) {
      g.visible = false;
      return;
    }
    g.visible = true;
    const base = basePoint(b);
    const next = basePoint(b + 1);
    const dir = Math.atan2(next.x - base.x, next.z - base.z);
    g.position.set(base.x + Math.sin(dir) * 1.6, 0, base.z + Math.cos(dir) * 1.6);
    g.rotation.y = Math.atan2(-base.x, -base.z - 18.4) + 0; // face the mound-ish
    addCrouch(o, 0.25);
    setBone(o, "rightUpperArm", -0.2, 0, -0.35);
    setBone(o, "leftUpperArm", -0.2, 0, 0.35);
  };
  return (
    <group ref={root} visible={false}>
      <TeamRing color={color} />
      <VrmBody look={look} seed={slot * 13 + 5} headY={HEAD_Y} pose={pose} follow={18} lowDetail={lowDetail} {...kitSlots(kit, lowDetail)} />
    </group>
  );
}

/* ── ball, zone and camera ────────────────────────────────────────── */

const TRAIL = 7;
/** Dots along the batted ball's path, drawn as it flies and left up until the next pitch. */
const PATH_N = 56;
const BURST_N = 90;

/** The path's colour says what happened: gold = hit / home run, red = an out, grey = foul. */
function outcomeColor(p: Plan): string {
  if (p.flight === "foul") return "#cbd5e1";
  if (p.flight === "hr") return "#fde047";
  return p.hit ? "#fbbf24" : "#f87171";
}

/** The zone flashes the call: yellow = called strike, red = swing and miss, blue = ball. */
function zoneColor(p: Plan): string | null {
  const k = p.result.kind;
  if (k === "called") return "#fde047";
  if (k === "swinging") return "#fb7185";
  if (k === "ball" || k === "ibb") return "#7dd3fc";
  if (k === "foul") return "#f8fafc";
  return null;
}

const _zc = new THREE.Color();
const _pp = new THREE.Vector3();
const _bc = new THREE.Vector3();

function BallAndZone({ live }: { live: MutableRefObject<Live> }) {
  const ball = useRef<THREE.Mesh>(null);
  const trail = useRef<(THREE.Mesh | null)[]>([]);
  const hist = useRef<THREE.Vector3[]>(Array.from({ length: TRAIL }, () => new THREE.Vector3()));
  const mark = useRef<THREE.Group>(null);
  const markMat = useRef<THREE.MeshBasicMaterial>(null);
  const zoneMat = useRef<THREE.LineBasicMaterial>(null);
  const flash = useRef<THREE.Mesh>(null);
  const puff = useRef<THREE.Mesh>(null);
  const landRing = useRef<THREE.Mesh>(null);
  const pathPts = useRef<THREE.Points>(null);
  const burst = useRef<THREE.Points>(null);
  const posRef = useRef(new THREE.Vector3());
  const pathFor = useRef(-1);
  const zoneBase = useMemo(() => new THREE.Color("#f8fafc"), []);
  const pathGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(PATH_N * 3), 3));
    g.setDrawRange(0, 0);
    return g;
  }, []);
  const burstGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(BURST_N * 3), 3));
    const col = new Float32Array(BURST_N * 3);
    const pal = ["#fde047", "#f472b6", "#60a5fa", "#34d399", "#fb923c", "#ffffff"].map((c) => new THREE.Color(c));
    for (let i = 0; i < BURST_N; i++) pal[i % pal.length].toArray(col, i * 3);
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    return g;
  }, []);
  /** Fixed spread of directions for the home-run burst. */
  const burstDirs = useMemo(
    () =>
      Array.from({ length: BURST_N }, (_, i) => {
        // an even spread over a sphere (Fibonacci), so the burst is round rather than a spiral
        const u = 1 - (2 * (i + 0.5)) / BURST_N;
        const th = i * 2.399963;
        const r = Math.sqrt(1 - u * u);
        return new THREE.Vector3(Math.cos(th) * r, u, Math.sin(th) * r).multiplyScalar(0.7 + ((i * 7) % 5) * 0.08);
      }),
    [],
  );
  useFrame(({ camera }) => {
    const pos = posRef.current;
    const L = live.current;
    const p = L.plan;
    const b = ball.current;
    if (!b) return;
    let show = false;
    let markOn = false;
    let flashK = -1;
    if (p) {
      const u = L.clock;
      if (u >= p.release && u < p.arrive) {
        pitchAt(p.type, p.end, (u - p.release) / (p.arrive - p.release), pos);
        show = true;
      } else if (u >= p.arrive) {
        markOn = u < p.start + 6;
        if (p.contact && p.flight) {
          show = ballAfterContact(p, u, pos);
          flashK = (u - p.arrive) / 0.25;
        } else if (u < p.arrive + 0.7) {
          // into the mitt
          pitchAt(p.type, p.end, 1, pos);
          pos.z = 0.75;
          show = u < p.arrive + 0.5;
        }
      }
    }
    // parked under the field rather than hidden, so their shaders compile with the scene (no first-pitch hitch)
    if (show) b.position.copy(pos);
    else b.position.set(0, -50, 0);
    const camDist = show ? camera.position.distanceTo(pos) : 1;
    b.scale.setScalar(Math.max(1, camDist / 14));
    // trail
    const h = hist.current;
    for (let i = TRAIL - 1; i > 0; i--) h[i].copy(h[i - 1]);
    h[0].copy(show ? pos : h[0]);
    trail.current.forEach((m, i) => {
      if (!m) return;
      if (show) m.position.copy(h[i + 1 < TRAIL ? i + 1 : i]);
      else m.position.set(0, -50, 0);
      m.scale.setScalar((1 - (i + 1) / TRAIL) * Math.max(1, camDist / 14));
    });
    if (mark.current && p) {
      mark.current.visible = markOn;
      mark.current.position.set(p.end[0], p.end[1], 0.02);
      if (markMat.current) markMat.current.color.set(p.strike ? "#fde047" : "#7dd3fc");
    } else if (mark.current) mark.current.visible = false;
    // the zone: lit while the pitch is live, then flashes the call's colour
    if (zoneMat.current) {
      const zc = p ? zoneColor(p) : null;
      const callK = p && zc ? clamp01((L.clock - p.arrive) / 0.12) * (1 - smooth((L.clock - p.arrive - 1.6) / 0.6)) : 0;
      zoneMat.current.color.copy(zoneBase);
      if (zc && callK > 0) zoneMat.current.color.lerp(_zc.set(zc), callK);
      zoneMat.current.opacity = p && L.clock >= p.release && L.clock < p.start + 6 ? Math.min(1, 0.85 + callK * 0.15) : 0.28;
    }
    if (flash.current) {
      flash.current.visible = flashK >= 0 && flashK < 1;
      if (flash.current.visible) {
        flash.current.scale.setScalar(0.2 + flashK * 1.4);
        (flash.current.material as THREE.MeshBasicMaterial).opacity = 1 - flashK;
      }
    }
    // the mitt pops: a puff where the catcher gloves a pitch
    if (puff.current) {
      const k = p && !p.contact ? (L.clock - p.arrive) / 0.35 : -1;
      puff.current.visible = k >= 0 && k < 1;
      if (puff.current.visible && p) {
        puff.current.position.set(p.end[0], p.end[1], 0.75);
        puff.current.scale.setScalar(0.12 + k * 0.5);
        (puff.current.material as THREE.MeshBasicMaterial).opacity = 0.75 * (1 - k);
      }
    }
    // the batted ball's path, drawn as it goes and left up until the next pitch
    if (pathPts.current) {
      const pp = pathPts.current;
      const on = !!(p && p.contact && p.flight && L.clock >= p.arrive && L.clock < p.start + 7);
      pp.visible = on;
      if (on && p) {
        if (pathFor.current !== p.no) {
          pathFor.current = p.no;
          const arr = pathGeo.getAttribute("position") as THREE.BufferAttribute;
          const span = p.flight === "hr" ? p.airTime * 0.999 : p.airTime;
          for (let i = 0; i < PATH_N; i++) {
            battedAt(p, (i / (PATH_N - 1)) * span, _pp);
            arr.setXYZ(i, _pp.x, Math.max(0.08, _pp.y), _pp.z);
          }
          arr.needsUpdate = true;
          pathGeo.computeBoundingSphere();
          (pp.material as THREE.PointsMaterial).color.set(outcomeColor(p));
        }
        const k = clamp01((L.clock - p.arrive) / p.airTime);
        pathGeo.setDrawRange(0, Math.max(1, Math.floor(k * (PATH_N - 1)) + 1));
      }
    }
    // where it came down: a ring in the outcome's colour (red at the catch, gold in the gap)
    if (landRing.current) {
      const r = landRing.current;
      const on = !!(p && p.contact && p.flight && p.flight !== "foul" && p.flight !== "hr" && L.clock >= p.catchAt && L.clock < p.start + 7);
      r.visible = on;
      if (on && p) {
        const k = L.clock - p.catchAt;
        r.position.set(p.land.x, 0.07, p.land.z);
        // sized to read from home plate: bigger the farther out it came down
        const big = Math.max(1.4, Math.hypot(p.land.x, p.land.z) * 0.04);
        r.scale.setScalar(big * (1 + 0.6 * Math.exp(-k * 4) + Math.sin(k * 6) * 0.05));
        (r.material as THREE.MeshBasicMaterial).color.set(p.hit ? "#fbbf24" : "#ef4444");
      }
    }
    // a home run: fireworks over the wall where it went out
    if (burst.current) {
      const bp = burst.current;
      const t0 = p && p.flight === "hr" ? p.arrive + p.airTime * 0.8 : Infinity;
      const k = p ? (L.clock - t0) / 2.2 : -1;
      bp.visible = k >= 0 && k < 1;
      if (bp.visible && p) {
        const arr = burstGeo.getAttribute("position") as THREE.BufferAttribute;
        _bc.set(p.land.x * 0.85, 40, p.land.z * 0.85); // up in the night sky above the stands
        const spread = 20 * (1 - Math.pow(1 - k, 3));
        for (let i = 0; i < BURST_N; i++) {
          const d = burstDirs[i];
          arr.setXYZ(i, _bc.x + d.x * spread, _bc.y + d.y * spread - 9 * k * k, _bc.z + d.z * spread);
        }
        arr.needsUpdate = true;
        burstGeo.computeBoundingSphere();
        (bp.material as THREE.PointsMaterial).opacity = 1 - k * k;
      }
    }
  });
  const zoneGeo = useMemo(() => {
    const pts: number[] = [];
    const { left: l, right: r, top: t, bottom: btm } = ZONE;
    const rect = (x0: number, y0: number, x1: number, y1: number) => pts.push(x0, y0, 0, x1, y0, 0, x1, y0, 0, x1, y1, 0, x1, y1, 0, x0, y1, 0, x0, y1, 0, x0, y0, 0);
    rect(l, btm, r, t);
    const cw = (r - l) / 3;
    const rh = (t - btm) / 3;
    for (let i = 1; i < 3; i++) pts.push(l + cw * i, btm, 0, l + cw * i, t, 0, l, btm + rh * i, 0, r, btm + rh * i, 0);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, []);
  return (
    <group>
      <mesh ref={ball} position={[0, -50, 0]} castShadow>
        <sphereGeometry args={[0.055, 14, 10]} />
        <meshStandardMaterial color="#ffffff" emissive="#ffffff" emissiveIntensity={0.55} roughness={0.4} />
      </mesh>
      {Array.from({ length: TRAIL - 1 }, (_, i) => (
        <mesh
          key={i}
          ref={(m) => {
            trail.current[i] = m;
          }}
          position={[0, -50, 0]}
        >
          <sphereGeometry args={[0.05, 8, 6]} />
          <meshBasicMaterial color="#e0f2fe" transparent opacity={0.45 - i * 0.06} depthWrite={false} />
        </mesh>
      ))}
      <lineSegments geometry={zoneGeo} position={[0, 0, 0.05]}>
        <lineBasicMaterial ref={zoneMat} color="#f8fafc" transparent opacity={0.28} />
      </lineSegments>
      <group ref={mark} visible={false}>
        <mesh>
          <ringGeometry args={[0.055, 0.085, 24]} />
          <meshBasicMaterial ref={markMat} color="#fde047" depthTest={false} />
        </mesh>
      </group>
      <mesh ref={flash} position={[0.1, 0.95, 0.15]} visible={false}>
        <sphereGeometry args={[0.3, 16, 12]} />
        <meshBasicMaterial color="#fff7d6" transparent opacity={0.8} depthWrite={false} />
      </mesh>
      <mesh ref={puff} visible={false}>
        <sphereGeometry args={[0.5, 12, 10]} />
        <meshBasicMaterial color="#f5e6c8" transparent opacity={0.7} depthWrite={false} />
      </mesh>
      <points ref={pathPts} geometry={pathGeo} visible={false} frustumCulled={false}>
        <pointsMaterial color="#fbbf24" size={5} sizeAttenuation={false} transparent opacity={0.9} depthWrite={false} />
      </points>
      <mesh ref={landRing} rotation-x={-Math.PI / 2} visible={false}>
        <ringGeometry args={[0.75, 1, 40]} />
        <meshBasicMaterial color="#fbbf24" transparent opacity={0.9} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <points ref={burst} geometry={burstGeo} visible={false} frustumCulled={false}>
        <pointsMaterial vertexColors size={9} sizeAttenuation={false} transparent opacity={1} depthWrite={false} />
      </points>
    </group>
  );
}

const CAM_HOME = { pos: new THREE.Vector3(0.55, 5.3, 10.6), look: new THREE.Vector3(-0.15, 0.35, -8.2) };

function Director({ live, stateRef }: { live: MutableRefObject<Live>; stateRef: MutableRefObject<GameState> }) {
  const v3 = useRef({ look: CAM_HOME.look.clone(), wantPos: new THREE.Vector3(), wantLook: new THREE.Vector3(), ballPos: new THREE.Vector3() });
  const seenNo = useRef<number | null>(null);
  const plan = useRef<Plan | null>(null);
  useFrame(({ clock, camera, size }, dt) => {
    const { look, wantPos, wantLook, ballPos } = v3.current;
    const L = live.current;
    const v = stateRef.current;
    const r = v.last;
    // a fresh result: start its timeline (the one already on screen when we mounted is not replayed)
    if (seenNo.current === null) seenNo.current = r?.no ?? -1;
    if (r && r.no !== seenNo.current && v.phase !== "pitch") {
      seenNo.current = r.no;
      plan.current = makePlan(r, clock.elapsedTime + REPLAY_LEAD);
    }
    const p = plan.current;
    const playing = p && clock.elapsedTime - p.start < 7;
    L.tick(clock.elapsedTime, p, p && playing ? p.result.bases : v.bases);

    // camera: catcher-high by default; on a batted ball rise behind home and follow it
    const cam = camera as THREE.PerspectiveCamera;
    const aspect = size.width / Math.max(1, size.height);
    let fov = aspect < 1.25 ? 28 + (1.25 - aspect) * 18 : 25;
    wantPos.copy(CAM_HOME.pos);
    wantLook.copy(CAM_HOME.look);
    if (p && p.contact && p.flight && p.flight !== "bunt" && p.flight !== "foul") {
      const t = L.clock - p.arrive;
      if (t > 0.08 && t < p.airTime + 1.8) {
        battedAt(p, Math.min(t, p.airTime), ballPos);
        const far = Math.min(1, Math.hypot(p.land.x, p.land.z) / 90);
        wantPos.set(ballPos.x * 0.25, 9 + 14 * far, 15 + 6 * far);
        wantLook.set(ballPos.x * 0.85, Math.max(0, ballPos.y * 0.6), ballPos.z * 0.85);
        fov = 46;
      }
    }
    const k = 1 - Math.exp(-dt * 3.2);
    cam.position.lerp(wantPos, k);
    look.lerp(wantLook, k);
    cam.lookAt(look);
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov += (fov - cam.fov) * k;
      cam.updateProjectionMatrix();
    }
  });
  return null;
}

/* ── the scene ────────────────────────────────────────────────────── */

/** Team kits: away = team-blue tops over grey pants, home = whites; the cap and number in the team colour. */
const KIT: Record<Team, { jersey: string; pants: string }> = {
  0: { jersey: "#4f9fd6", pants: "#d5d9df" },
  1: { jersey: "#f7f5ee", pants: "#efeee8" },
};
const CLEATS = "#1f2937";

/**
 * The look in a baseball uniform: the VRoid base body's tee and shorts dyed into a jersey and
 * pants (any classic VRoid body can borrow them and keep its own hair and face; anyone else —
 * photo-real or custom bodies — steps into the base body), black cleats and a team cap.
 */
function uniformed(look: PersonLook, seed: number, team: Team): PersonLook {
  const own = modelFor(look, seed);
  const base: VrmModel = look.gender === "m" ? "ps-male" : "ps-female";
  const classic = !!VRM_WARDROBE[own] && VRM_MODEL_GENDER[own] === look.gender;
  const model = classic ? own : base;
  const borrow = model === base ? undefined : base;
  return { ...look, model, outfitFrom: borrow, shoesFrom: borrow, coat: KIT[team].jersey, kit: { pants: KIT[team].pants, shoes: CLEATS }, hat: "cap", hatColor: TEAM_INFO[team].color };
}

/** Who wears the uniform: the viewer's opponents (a spectator sees both teams in uniform). */
function kitFor(state: GameState, team: Team, seat: Seat): Kit | null {
  const me = state.viewer;
  if (me >= 0 && me < state.seatCount && teamOf(me) === team) return null;
  return { team, number: JERSEY_NUMBERS[((seat % JERSEY_NUMBERS.length) + JERSEY_NUMBERS.length) % JERSEY_NUMBERS.length] };
}
const JERSEY_NUMBERS = [10, 7, 25, 51, 1, 33, 18, 44];

function useLook(seat: Seat, name: string | undefined, seed: number, kit: Kit | null): PersonLook {
  const chars = useRoomCharacters((x) => x.byName);
  const team = kit?.team ?? null;
  return useMemo(() => {
    const look = resolveLook(seat, ["cap"], roomCharacterOf(chars, name));
    return team === null ? look : uniformed(look, seed, team);
  }, [seat, chars, name, seed, team]);
}

function Players({ state, names, live, lowDetail }: { state: GameState; names: Record<number, string>; live: MutableRefObject<Live>; lowDetail: boolean }) {
  // during a result the batter/pitcher on screen are the ones in that result
  const r = state.last;
  const pitcher = state.phase === "result" && r ? r.pitcher : state.pitcher;
  const batter = state.phase === "result" && r ? r.batter : state.batter;
  const half = state.phase === "result" && r ? r.half : state.half;
  const batTeam = battingTeam({ half });
  const fldTeam = fieldingTeam({ half });
  const mates = membersOf(state.seatCount, fldTeam).filter((s) => s !== pitcher);
  const catcherSeat = mates[0] ?? null;
  const runnerSeats = membersOf(state.seatCount, batTeam);
  const r0 = runnerSeats[0] ?? 0;
  const r1 = runnerSeats[1] ?? r0;
  const pKit = kitFor(state, fldTeam, pitcher);
  const bKit = kitFor(state, batTeam, batter);
  const cKit = kitFor(state, fldTeam, catcherSeat ?? 6 + fldTeam);
  const r0Kit = kitFor(state, batTeam, r0);
  const r1Kit = kitFor(state, batTeam, r1);
  const pLook = useLook(pitcher, names[pitcher], pitcher * 7 + 1, pKit);
  const bLook = useLook(batter, names[batter], batter * 7 + 2, bKit);
  const cLook = useLook(catcherSeat ?? 6 + fldTeam, catcherSeat !== null ? names[catcherSeat] : undefined, 41, cKit);
  const rLook0 = useLook(r0, names[r0], 5, r0Kit);
  const rLook1 = useLook(r1, names[r1], 18, r1Kit);
  const batColor = TEAM_INFO[batTeam].color;
  const fldColor = TEAM_INFO[fldTeam].color;
  return (
    <group>
      <Pitcher key={`p${pitcher}`} look={pLook} seed={pitcher * 7 + 1} color={fldColor} live={live} lowDetail={lowDetail} kit={pKit} />
      <Batter key={`b${batter}`} look={bLook} seed={batter * 7 + 2} color={batColor} live={live} lowDetail={lowDetail} kit={bKit} />
      <Catcher key={`c${catcherSeat}`} look={cLook} seed={41} live={live} lowDetail={lowDetail} kit={cKit} />
      {[0, 1, 2, 3].map((i) => (
        <Runner key={`r${i}-${batTeam}`} slot={i} look={i % 2 ? rLook1 : rLook0} color={batColor} live={live} lowDetail={lowDetail} kit={i % 2 ? r1Kit : r0Kit} />
      ))}
      <Fielders color={fldColor} live={live} />
    </group>
  );
}

export default function Ballpark3D({ state, names, lowDetail }: Ballpark3DProps) {
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  const live = useRef(new Live());
  const high = !lowDetail;
  return (
    <Canvas
      onCreated={fastShaders}
      shadows={high}
      dpr={high ? [1, 1.75] : [1, 1.5]}
      gl={{ antialias: high, powerPreference: "high-performance" }}
      camera={{ fov: 25, position: CAM_HOME.pos.toArray(), near: 0.1, far: 600 }}
      style={{ touchAction: "pan-y" }}
    >
      <color attach="background" args={["#0b1530"]} />
      <fog attach="fog" args={["#0b1530", 120, 320]} />
      <hemisphereLight args={["#dbeafe", "#25401f", 0.85]} />
      <ambientLight intensity={0.25} />
      <directionalLight
        position={[-14, 36, 26]}
        intensity={2.1}
        color="#fff7e6"
        castShadow={high}
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-28}
        shadow-camera-right={28}
        shadow-camera-top={10}
        shadow-camera-bottom={-44}
        shadow-camera-far={120}
      />
      <directionalLight position={[20, 30, -60]} intensity={0.7} color="#cfe1ff" />
      <Director live={live} stateRef={stateRef} />
      <Stadium lowDetail={lowDetail} />
      <Players state={state} names={names} live={live} lowDetail={lowDetail} />
      <BallAndZone live={live} />
      <AdaptiveResolution max={high ? 1.75 : 1.5} />
    </Canvas>
  );
}
