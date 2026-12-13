"use client";

import { useEffect, useMemo, useRef, type MutableRefObject } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { resolveLook } from "@/games/shared/three/SeatedPerson";
import { roomCharacterOf, useRoomCharacters } from "@/lib/character/roomCharacters";
import { AdaptiveResolution } from "@/games/shared/three/sceneFx";
import { fastShaders } from "@/games/shared/three/glSetup";
import { applyCameraKick } from "@/games/shared/impact";
import { BALL_INFO, ITEM_INFO, PIN_H, PIT_Z, SEAT_COLORS, SPAWN_Z, ZONE_MAX_Z, ZONE_MIN_Z } from "../data";
import type { SnapBuffer } from "../net";
import { ballPos, type BallPos, type GameEvent, type MatchState, type PlayerState } from "../sim";
import PinPerson, { type PinFrame, type PinMode } from "./PinPerson";

/**
 * 핀의 반격 3D 무대 (룰북 §10): 어두운 볼링장의 거대한 레인. 나무 레인(판자·화살표·점) + 거터 + 옆 레인들,
 * 천장 조명줄, 저 끝 파울 라인 위 전광판(버틴 시간), 굴러오는 공(인스턴스 · 손가락 구멍이 돌며 구름),
 * 바닥에 그려지는 "지나갈 길" 점선(곧 올수록 밝게 — 휘는 공은 휘게, 튀는 공은 낮게 지나가는 곳만),
 * 아이템, 핀 옷 VRM 캐릭터, 😈 볼러 표시, 연출, 카메라(뒤 3인칭 / 1인칭 / 위에서).
 * 이름표는 DOM(보드)이 그리고 여기서는 매 프레임 화면 좌표만 계산해 옮긴다.
 */

export type CamMode = "back" | "fp" | "top";

export interface SceneShared {
  buf: SnapBuffer;
  mySeat: number;
  /** 화면 흔들림 세기 (0~1, 보드가 올리고 여기서 줄인다) */
  shake: number;
  /** 이름표 DOM (자리 순서) */
  labels: (HTMLDivElement | null)[];
  cam: CamMode;
  /** 혼자 기록 도전 최고 기록 (전광판) */
  best: number;
}

export interface FxItem {
  ev: GameEvent;
  at: number;
}

export interface LaneSceneProps {
  shared: MutableRefObject<SceneShared>;
  names: Record<number, string>;
  seatCount: number;
  width: number;
  quality: "high" | "low";
  fx: FxItem[];
  onFps?: (fps: number) => void;
}

const LANE_BACK = SPAWN_Z - 7;
const LANE_LEN = PIT_Z - LANE_BACK;
const LANE_MID = (PIT_Z + LANE_BACK) / 2;
const FOUL_Z = SPAWN_Z + 1.5;
const MAXB = 48;
const PATH_N = 16;
/** 지나갈 길: 핀 데크에 이 시간(초) 안에 닿는 공만 그린다 */
export const PATH_SHOW_S = 2.4;

/* ── 텍스처 ─────────────────────────────────────────────────────────── */

function laneTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 1024;
  const g = c.getContext("2d")!;
  // 판자 39장 느낌: 세로 줄무늬 + 결
  for (let i = 0; i < 16; i++) {
    const shade = 200 + ((i * 37) % 23) - 11;
    g.fillStyle = `rgb(${shade + 20},${shade - 30},${shade - 110})`;
    g.fillRect(i * 16, 0, 16, 1024);
    g.fillStyle = "rgba(90,50,10,0.25)";
    g.fillRect(i * 16, 0, 1, 1024);
    for (let k = 0; k < 18; k++) {
      g.fillStyle = `rgba(120,70,20,${0.05 + ((i * k) % 5) * 0.02})`;
      g.fillRect(i * 16 + ((k * 7) % 14), (k * 131 + i * 53) % 1024, 2, 40 + ((k * 13) % 60));
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function ballTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, 256, 128);
  // 대리석 무늬
  for (let i = 0; i < 26; i++) {
    g.strokeStyle = `rgba(255,255,255,${0.25 + (i % 3) * 0.1})`;
    g.lineWidth = 3 + (i % 4);
    g.beginPath();
    g.moveTo((i * 41) % 256, 0);
    g.bezierCurveTo((i * 71) % 256, 40, (i * 17) % 256, 90, (i * 59) % 256, 128);
    g.stroke();
    g.strokeStyle = `rgba(0,0,0,${0.08 + (i % 3) * 0.04})`;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo((i * 53) % 256, 0);
    g.bezierCurveTo((i * 29) % 256, 50, (i * 83) % 256, 80, (i * 37) % 256, 128);
    g.stroke();
  }
  // 손가락 구멍 3개
  g.fillStyle = "#0b0b12";
  for (const [x, y, r] of [
    [60, 52, 9],
    [76, 50, 9],
    [68, 78, 11],
  ]) {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const emojiCache = new Map<string, THREE.Texture>();
function emojiTexture(emoji: string): THREE.Texture {
  const hit = emojiCache.get(emoji);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.font = "96px 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(emoji, 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  emojiCache.set(emoji, t);
  return t;
}

/* ── 볼링장 ─────────────────────────────────────────────────────────── */

function Lane({ x, width, tex, dim }: { x: number; width: number; tex: THREE.Texture; dim?: boolean }) {
  const mat = useMemo(() => {
    const t = tex.clone();
    t.needsUpdate = true;
    t.repeat.set(1, LANE_LEN / 9);
    return t;
  }, [tex]);
  useEffect(() => () => mat.dispose(), [mat]);
  return (
    <group position-x={x}>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, LANE_MID]} receiveShadow>
        <planeGeometry args={[width, LANE_LEN]} />
        <meshStandardMaterial map={mat} roughness={0.28} metalness={0.05} color={dim ? "#9a8f86" : "#ffffff"} />
      </mesh>
      {/* 거터 */}
      {[-1, 1].map((sd) => (
        <mesh key={sd} position={[sd * (width / 2 + 0.24), -0.08, LANE_MID]}>
          <boxGeometry args={[0.46, 0.16, LANE_LEN]} />
          <meshStandardMaterial color="#2b2f3a" roughness={0.5} metalness={0.4} />
        </mesh>
      ))}
      {/* 핀 데크 쪽 옆 판 (범퍼) */}
      {[-1, 1].map((sd) => (
        <mesh key={`k${sd}`} position={[sd * (width / 2 + 0.5), 0.45, (ZONE_MIN_Z + PIT_Z) / 2 - 0.5]}>
          <boxGeometry args={[0.1, 0.9, PIT_Z - ZONE_MIN_Z + 1]} />
          <meshStandardMaterial color={dim ? "#3b2f4a" : "#4c1d95"} roughness={0.6} />
        </mesh>
      ))}
      {/* 파울 라인 */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.004, FOUL_Z]}>
        <planeGeometry args={[width, 0.12]} />
        <meshBasicMaterial color="#b91c1c" />
      </mesh>
      {/* 레인 화살표 7개 · 점 */}
      {Array.from({ length: 7 }, (_, i) => {
        const ax = -width / 2 + (width * (i + 1)) / 8;
        const az = FOUL_Z + 6 + Math.abs(i - 3) * 0.7;
        return (
          <mesh key={i} rotation-x={-Math.PI / 2} position={[ax, 0.005, az]}>
            <circleGeometry args={[0.18, 3]} />
            <meshBasicMaterial color="#5b2a0c" transparent opacity={dim ? 0.4 : 0.75} />
          </mesh>
        );
      })}
      {/* 핀 데크 표시 (조금 밝은 판) */}
      {!dim && (
        <mesh rotation-x={-Math.PI / 2} position={[0, 0.003, (ZONE_MIN_Z + ZONE_MAX_Z) / 2]}>
          <planeGeometry args={[width, ZONE_MAX_Z - ZONE_MIN_Z]} />
          <meshBasicMaterial color="#fff4d6" transparent opacity={0.1} depthWrite={false} />
        </mesh>
      )}
      {!dim && (
        <mesh rotation-x={-Math.PI / 2} position={[0, 0.004, ZONE_MIN_Z]}>
          <planeGeometry args={[width, 0.05]} />
          <meshBasicMaterial color="#fde68a" transparent opacity={0.5} />
        </mesh>
      )}
    </group>
  );
}

function Alley({ width, quality }: { width: number; quality: "high" | "low" }) {
  const tex = useMemo(() => laneTexture(), []);
  useEffect(() => () => tex.dispose(), [tex]);
  const pitch = width + 1.6;
  const side = quality === "high" ? [-2, -1, 1, 2] : [-1, 1];
  return (
    <group>
      <Lane x={0} width={width} tex={tex} />
      {side.map((k) => (
        <Lane key={k} x={k * pitch} width={width} tex={tex} dim />
      ))}
      {/* 바닥 (레인 사이 · 바깥) */}
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.16, LANE_MID]}>
        <planeGeometry args={[pitch * 7, LANE_LEN + 30]} />
        <meshStandardMaterial color="#1c1526" roughness={0.9} />
      </mesh>
      {/* 피트 (공이 떨어지는 곳) */}
      <mesh position={[0, -0.6, PIT_Z + 1]}>
        <boxGeometry args={[pitch * 5, 1, 2]} />
        <meshStandardMaterial color="#09060d" />
      </mesh>
      {/* 천장 · 조명줄 */}
      <mesh rotation-x={Math.PI / 2} position={[0, 7, LANE_MID]}>
        <planeGeometry args={[pitch * 7, LANE_LEN + 30]} />
        <meshStandardMaterial color="#0d0a14" roughness={1} />
      </mesh>
      {[-1, 0, 1].map((k) => (
        <mesh key={k} position={[k * pitch * 0.5, 6.9, LANE_MID]}>
          <boxGeometry args={[0.12, 0.06, LANE_LEN]} />
          <meshBasicMaterial color={k === 0 ? "#f0abfc" : "#67e8f9"} />
        </mesh>
      ))}
      {/* 저 끝 벽 */}
      <mesh position={[0, 3.5, LANE_BACK - 0.5]}>
        <planeGeometry args={[pitch * 7, 9]} />
        <meshStandardMaterial color="#160f22" roughness={1} />
      </mesh>
    </group>
  );
}

/** 파울 라인 위 전광판: 버틴 시간 (혼자 기록 도전은 최고 기록도) */
function Scoreboard({ shared, width }: { shared: MutableRefObject<SceneShared>; width: number }) {
  const tex = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 160;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
  useEffect(() => () => tex.dispose(), [tex]);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  const last = useRef("");
  useFrame(() => {
    const snap = shared.current.buf.latest();
    if (!snap) return;
    const el = snap.phase === "fight" ? Math.max(0, snap.t - snap.fightStart) / 1000 : snap.phase === "countdown" ? 0 : (snap.history[snap.history.length - 1]?.ms ?? 0) / 1000;
    const line1 = `TIME ${el.toFixed(1)}s`;
    const best = shared.current.best;
    const line2 = snap.options.mode === "solo" ? (best > 0 ? `BEST ${best.toFixed(1)}s` : "") : `ROUND ${snap.round}/${snap.options.rounds}`;
    const key = line1 + line2;
    if (key === last.current) return;
    const map = mat.current?.map;
    if (!map) return;
    last.current = key;
    const g = (map.image as HTMLCanvasElement).getContext("2d")!;
    g.fillStyle = "#05030a";
    g.fillRect(0, 0, 512, 160);
    g.fillStyle = "#fbbf24";
    g.font = "bold 70px monospace";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(line1, 256, 58);
    g.fillStyle = "#a78bfa";
    g.font = "bold 40px monospace";
    g.fillText(line2, 256, 124);
    map.needsUpdate = true;
  });
  return (
    <mesh position={[0, 4.6, LANE_BACK + 0.2]}>
      <planeGeometry args={[Math.min(9, width + 1), Math.min(9, width + 1) * (160 / 512)]} />
      <meshBasicMaterial ref={mat} map={tex} toneMapped={false} />
    </mesh>
  );
}

/* ── 공 · 지나갈 길 ─────────────────────────────────────────────────── */

const bp: BallPos = { x: 0, y: 0, z: 0 };
const m4 = new THREE.Matrix4();
const q4 = new THREE.Quaternion();
const e4 = new THREE.Euler();
const p4 = new THREE.Vector3();
const s4 = new THREE.Vector3();
const c4 = new THREE.Color();
const zero = new THREE.Matrix4().makeScale(0, 0, 0);

function Balls({ shared, width }: { shared: MutableRefObject<SceneShared>; width: number }) {
  const balls = useRef<THREE.InstancedMesh>(null);
  const shadows = useRef<THREE.InstancedMesh>(null);
  const path = useRef<THREE.InstancedMesh>(null);
  const tex = useMemo(() => ballTexture(), []);
  const sphere = useMemo(() => new THREE.SphereGeometry(1, 28, 18), []);
  const disc = useMemo(() => {
    const g = new THREE.CircleGeometry(1, 20);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  useEffect(
    () => () => {
      tex.dispose();
      sphere.dispose();
      disc.dispose();
    },
    [tex, sphere, disc],
  );
  useEffect(() => {
    const b = balls.current;
    const p = path.current;
    if (b) for (let i = 0; i < MAXB; i++) b.setColorAt(i, c4.set("#ffffff"));
    if (p) for (let i = 0; i < MAXB * PATH_N; i++) p.setColorAt(i, c4.set("#000000"));
  }, []);
  useFrame(() => {
    const B = balls.current;
    const S = shadows.current;
    const P = path.current;
    const snap = shared.current.buf.latest();
    if (!B || !S || !P || !snap) return;
    const bt = shared.current.buf.ballNow(performance.now(), 0);
    let pi = 0;
    for (let i = 0; i < MAXB; i++) {
      const b = snap.balls[i];
      if (!b) {
        B.setMatrixAt(i, zero);
        S.setMatrixAt(i, zero);
        continue;
      }
      ballPos(b, bt, width, bp);
      const u = Math.max(0, bt - b.born) / 1000;
      e4.set((b.vz * u) / b.r, 0, -(b.vx * u + 0.5 * b.ax * u * u) / b.r);
      q4.setFromEuler(e4);
      m4.compose(p4.set(bp.x, bp.y, bp.z), q4, s4.setScalar(b.r));
      B.setMatrixAt(i, m4);
      B.setColorAt(i, c4.set(BALL_INFO[b.kind].color));
      const h = Math.max(0, bp.y - b.r);
      m4.compose(p4.set(bp.x, 0.012, bp.z), q4.identity(), s4.set(b.r * (1 - Math.min(0.5, h / 3)), 1, b.r * (1 - Math.min(0.5, h / 3))));
      S.setMatrixAt(i, m4);
      // 지나갈 길: 핀 데크에 곧 닿는 공만, 곧 올수록 밝게
      const arrive = (ZONE_MIN_Z - bp.z) / b.vz;
      if (arrive > PATH_SHOW_S || bp.z - b.r > ZONE_MAX_Z) continue;
      const k = Math.max(0.15, Math.min(1, 1 - arrive / PATH_SHOW_S));
      const z0 = Math.max(bp.z + b.r, ZONE_MIN_Z - 2.5);
      const z1 = ZONE_MAX_Z + 0.4;
      if (z1 <= z0) continue;
      const col = c4.set(BALL_INFO[b.kind].color).multiplyScalar(0.55 * k + 0.12);
      for (let j = 0; j < PATH_N && pi < MAXB * PATH_N; j++) {
        const z = z0 + ((z1 - z0) * (j + 0.5)) / PATH_N;
        const tb = b.born + ((z - b.z0) / b.vz) * 1000;
        const q = ballPos(b, tb, width, bp);
        if (q.y - b.r > PIN_H) continue; // 높이 뜬 곳은 밑으로 지나갈 수 있어 안 그림
        m4.compose(p4.set(q.x, 0.02, q.z), q4.identity(), s4.set(b.r * 0.62, 1, b.r * 0.62));
        P.setMatrixAt(pi, m4);
        P.setColorAt(pi, col);
        pi++;
      }
    }
    for (let i = pi; i < MAXB * PATH_N; i++) P.setMatrixAt(i, zero);
    B.instanceMatrix.needsUpdate = true;
    S.instanceMatrix.needsUpdate = true;
    P.instanceMatrix.needsUpdate = true;
    if (B.instanceColor) B.instanceColor.needsUpdate = true;
    if (P.instanceColor) P.instanceColor.needsUpdate = true;
  });
  return (
    <group>
      <instancedMesh ref={path} args={[disc, undefined, MAXB * PATH_N]} frustumCulled={false}>
        <meshBasicMaterial transparent blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={shadows} args={[disc, undefined, MAXB]} frustumCulled={false}>
        <meshBasicMaterial color="#000000" transparent opacity={0.35} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={balls} args={[sphere, undefined, MAXB]} castShadow frustumCulled={false}>
        <meshStandardMaterial map={tex} roughness={0.18} metalness={0.15} />
      </instancedMesh>
    </group>
  );
}

/* ── 아이템 ─────────────────────────────────────────────────────────── */

function Items({ shared }: { shared: MutableRefObject<SceneShared> }) {
  const group = useRef<THREE.Group>(null);
  const textures = useMemo(() => Object.fromEntries(Object.entries(ITEM_INFO).map(([k, v]) => [k, emojiTexture(v.emoji)])), []);
  useFrame(({ clock }) => {
    const g = group.current;
    const snap = shared.current.buf.latest();
    if (!g || !snap) return;
    const t = clock.elapsedTime;
    g.children.forEach((c, i) => {
      const it = snap.items[i];
      if (!it) {
        c.visible = false;
        return;
      }
      c.visible = true;
      c.position.set(it.x, 0, it.z);
      const sprite = c.children[0] as THREE.Sprite;
      const ring = c.children[1] as THREE.Mesh;
      sprite.position.y = 0.6 + Math.sin(t * 3 + i) * 0.1;
      const mat = sprite.material as THREE.SpriteMaterial;
      const tx = textures[it.kind];
      if (mat.map !== tx) {
        mat.map = tx;
        mat.needsUpdate = true;
      }
      mat.opacity = it.until - snap.t < 3000 ? 0.45 + 0.55 * Math.abs(Math.sin(t * 8)) : 1;
      ring.rotation.z = t * 1.5;
      (ring.material as THREE.MeshBasicMaterial).color.set(ITEM_INFO[it.kind].color);
    });
  });
  return (
    <group ref={group}>
      {[0, 1, 2].map((i) => (
        <group key={i} visible={false}>
          <sprite scale={[0.7, 0.7, 0.7]}>
            <spriteMaterial transparent depthWrite={false} />
          </sprite>
          <mesh rotation-x={-Math.PI / 2} position-y={0.02}>
            <ringGeometry args={[0.4, 0.52, 24]} />
            <meshBasicMaterial transparent opacity={0.85} side={THREE.DoubleSide} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/* ── 볼러 ──────────────────────────────────────────────────────────── */

function Bowlers({ shared, seatCount, width }: { shared: MutableRefObject<SceneShared>; seatCount: number; width: number }) {
  const group = useRef<THREE.Group>(null);
  const aimLine = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const g = group.current;
    const snap = shared.current.buf.latest();
    if (!g || !snap) return;
    const on = snap.options.bowlers && snap.phase === "fight";
    g.children.forEach((c, seat) => {
      const p = snap.players[seat];
      const show = on && !!p && !p.alive && !p.falling;
      c.visible = show;
      if (!show) return;
      c.position.set(p.aim * (width / 2 - 0.5), 1.2 + Math.sin(clock.elapsedTime * 2.4 + seat) * 0.12, FOUL_Z + 0.5);
      const ready = snap.t >= p.bowlCdAt;
      c.scale.setScalar(ready ? 1 : 0.75);
    });
    const me = snap.players[shared.current.mySeat];
    const a = aimLine.current;
    if (a) {
      a.visible = on && !!me && !me.alive && !me.falling;
      if (a.visible && me) a.position.x = me.aim * (width / 2 - 0.5);
    }
  });
  return (
    <group>
      <group ref={group}>
        {Array.from({ length: seatCount }, (_, seat) => (
          <group key={seat} visible={false}>
            <mesh scale={[0.5, 0.6, 0.5]}>
              <sphereGeometry args={[1, 16, 12]} />
              <meshStandardMaterial color={SEAT_COLORS[seat % 6]} transparent opacity={0.6} emissive={SEAT_COLORS[seat % 6]} emissiveIntensity={0.5} depthWrite={false} />
            </mesh>
            {/* 뿔 두 개 (😈) */}
            {[-0.22, 0.22].map((x) => (
              <mesh key={x} position={[x, 0.55, 0]} rotation-z={-x * 1.6}>
                <coneGeometry args={[0.09, 0.3, 8]} />
                <meshStandardMaterial color="#7f1d1d" />
              </mesh>
            ))}
          </group>
        ))}
      </group>
      <mesh ref={aimLine} rotation-x={-Math.PI / 2} position={[0, 0.03, (FOUL_Z + ZONE_MAX_Z) / 2]} visible={false}>
        <planeGeometry args={[0.18, ZONE_MAX_Z - FOUL_Z]} />
        <meshBasicMaterial color="#f87171" transparent opacity={0.45} depthWrite={false} />
      </mesh>
    </group>
  );
}

/* ── 캐릭터 ─────────────────────────────────────────────────────────── */

export function modeOf(snap: MatchState, p: PlayerState): PinMode {
  if (!p.alive) return snap.phase === "gameOver" ? (snap.ranks?.[p.seat] === 1 && snap.options.mode !== "solo" ? "cheer" : "down") : "down";
  if (snap.phase === "gameOver") return snap.ranks?.[p.seat] === 1 ? "cheer" : "sad";
  if (snap.phase === "roundEnd") return snap.history[snap.history.length - 1]?.winner === p.seat ? "cheer" : "idle";
  if (snap.t < p.dashUntil) return "dash";
  if (p.air === "stagger") return "stagger";
  if (p.air === "jump") return "jump";
  return Math.hypot(p.vx, p.vz) > 0.6 ? "run" : "idle";
}

function PinSlot({ seat, names, shared, lowDetail }: { seat: number; names: Record<number, string>; shared: MutableRefObject<SceneShared>; lowDetail: boolean }) {
  const chars = useRoomCharacters((st) => st.byName);
  const name = names[seat] ?? "";
  const look = useMemo(() => resolveLook(seat, ["none"], roomCharacterOf(chars, name)), [seat, chars, name]);
  const frame = useRef<PinFrame>({ x: 0, y: 0, z: 0, face: 0, mode: "idle", speed: 0, visible: false, shield: false, down: 0, spin: 0, hidden: false });
  const downAnim = useRef({ v: 0, spin: 0, last: 0 });
  const read = () => {
    const sh = shared.current;
    const snap = sh.buf.latest();
    const p = snap?.players[seat];
    const f = frame.current;
    if (!snap || !p) {
      f.visible = false;
      return f;
    }
    const now = performance.now();
    const pose = seat === sh.mySeat ? sh.buf.ahead(seat, now) : sh.buf.body(seat, now);
    if (!pose) {
      f.visible = false;
      return f;
    }
    f.visible = true;
    f.x = pose.x;
    f.y = pose.y;
    f.z = pose.z;
    f.face = pose.face;
    f.mode = modeOf(snap, p);
    f.speed = Math.min(1, Math.hypot(p.vx, p.vz) / 5);
    f.shield = p.alive && snap.t < p.shieldUntil;
    f.hidden = seat === sh.mySeat && sh.cam === "fp" && p.alive;
    // 쓰러짐: 부드럽게 눕고, 날아가는 동안 데굴데굴
    const d = downAnim.current;
    const dt = Math.min(0.05, (now - (d.last || now)) / 1000);
    d.last = now;
    const target = f.mode === "down" ? 1 : 0;
    d.v += (target - d.v) * Math.min(1, dt * (target ? 9 : 4));
    if (f.mode === "down" && p.falling) d.spin += dt * (6 + Math.hypot(p.vx, p.vz) * 1.5);
    else if (f.mode !== "down") d.spin = 0;
    f.down = d.v;
    f.spin = d.spin;
    return f;
  };
  return <PinPerson look={look} seed={seat * 13 + 3} color={SEAT_COLORS[seat % 6]} lowDetail={lowDetail} read={read} />;
}

/* ── 연출 ───────────────────────────────────────────────────────────── */

const ringGeo = new THREE.RingGeometry(0.82, 1, 40);
const shardGeo = new THREE.BoxGeometry(0.1, 0.22, 0.1);

function Ring({ at, x, z, color, radius, life = 520 }: { at: number; x: number; z: number; color: string; radius: number; life?: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(() => {
    const m = ref.current;
    if (!m || !mat.current) return;
    const u = (performance.now() - at) / life;
    if (u >= 1 || u < 0) {
      m.visible = false;
      return;
    }
    m.visible = true;
    const e = 1 - (1 - u) * (1 - u);
    m.scale.set(radius * (0.2 + e * 0.8), radius * (0.2 + e * 0.8), 1);
    mat.current.opacity = (1 - u) * 0.85;
  });
  return (
    <mesh ref={ref} geometry={ringGeo} position={[x, 0.05, z]} rotation-x={-Math.PI / 2}>
      <meshBasicMaterial ref={mat} color={color} transparent depthWrite={false} side={THREE.DoubleSide} />
    </mesh>
  );
}

function Burst({ at, x, z, color, n = 10, power = 4, life = 800 }: { at: number; x: number; z: number; color: string; n?: number; power?: number; life?: number }) {
  const group = useRef<THREE.Group>(null);
  const dirs = useMemo(
    () =>
      Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2 + (i % 3) * 0.4;
        const up = 0.5 + ((i * 7) % 5) * 0.18;
        return { x: Math.cos(a), z: Math.sin(a), up, spin: 3 + (i % 4) * 2 };
      }),
    [n],
  );
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const u = (performance.now() - at) / life;
    if (u >= 1 || u < 0) {
      g.visible = false;
      return;
    }
    g.visible = true;
    const t = u * (life / 1000);
    g.children.forEach((c, i) => {
      const d = dirs[i];
      c.position.set(d.x * power * t * 0.6, Math.max(0, 0.5 + d.up * power * t - 4.5 * t * t), d.z * power * t * 0.6);
      c.rotation.set(t * d.spin, t * d.spin * 0.7, 0);
      c.scale.setScalar(1 - u * 0.6);
    });
  });
  return (
    <group ref={group} position={[x, 0, z]}>
      {dirs.map((_, i) => (
        <mesh key={i} geometry={shardGeo}>
          <meshStandardMaterial color={i % 3 === 0 ? "#dc2626" : color} />
        </mesh>
      ))}
    </group>
  );
}

function FxLayer({ items, seatColor }: { items: FxItem[]; seatColor: (s: number) => string }) {
  return (
    <group>
      {items.map((f) => {
        const ev = f.ev;
        switch (ev.k) {
          case "hit":
            return (
              <group key={ev.id}>
                <Ring at={f.at} x={ev.x} z={ev.z} color="#ffffff" radius={2.2} />
                <Burst at={f.at} x={ev.x} z={ev.z} color="#f8fafc" n={12} power={5} />
              </group>
            );
          case "block":
            return <Ring key={ev.id} at={f.at} x={ev.x} z={ev.z} color="#38bdf8" radius={1.8} life={600} />;
          case "split":
            return <Ring key={ev.id} at={f.at} x={ev.x} z={ev.z} color={BALL_INFO.split.color} radius={1.5} />;
          case "bump":
            return <Ring key={ev.id} at={f.at} x={ev.x} z={ev.z} color={seatColor(ev.a)} radius={1.1} life={400} />;
          case "pick":
            return <Ring key={ev.id} at={f.at} x={ev.x} z={ev.z} color={ITEM_INFO[ev.kind].color} radius={1.3} />;
          default:
            return null;
        }
      })}
    </group>
  );
}

/* ── 카메라 + 이름표 ─────────────────────────────────────────────── */

const v3 = new THREE.Vector3();
type RigState = { x: number; y: number; z: number; lx: number; ly: number; lz: number; init: boolean };

/** 카메라 따라가기 + 이름표 옮기기 (매 프레임). 공유 객체·DOM을 고치므로 컴포넌트 밖 함수로 둔다. */
function rigFrame(camera: THREE.Camera, size: { width: number; height: number }, dtRaw: number, sh: SceneShared, st: RigState, width: number) {
  const dt = Math.min(dtRaw, 0.05);
  const snap = sh.buf.latest();
  if (!snap) return;
  const now = performance.now();
  const persp = camera as THREE.PerspectiveCamera;
  const aspect = size.width / Math.max(1, size.height);
  const me = snap.players[sh.mySeat];
  const mine = me ? sh.buf.ahead(sh.mySeat, now) : null;
  let cx = 0;
  let cy = 6;
  let cz = 10;
  let lx = 0;
  let ly = 0;
  let lz = -4;
  let fov = 50;
  const mode: CamMode = sh.cam === "fp" && (!me?.alive || snap.phase === "gameOver") ? "back" : sh.cam;
  if (mode === "fp" && mine) {
    // 1인칭: 핀 눈높이에서 레인 저 끝을 본다
    cx = mine.x;
    cy = 1.12 + mine.y;
    cz = mine.z + 0.05;
    lx = mine.x * 0.85;
    ly = 0.75;
    lz = mine.z - 10;
    fov = aspect < 0.8 ? 78 : 66;
  } else if (mode === "top") {
    const back = (width / 2 + 1) / Math.tan(((aspect < 1 ? 40 : 30) * Math.PI) / 180);
    cx = 0;
    cy = back * 1.05;
    cz = ZONE_MAX_Z + back * 0.38;
    lx = 0;
    ly = 0;
    lz = -3.5;
    fov = 50;
  } else {
    // 뒤 3인칭: 레인 너비가 다 들어오게 거리를 맞추고, 내 쪽으로 살짝 치우친다
    fov = 55;
    const vfov = (fov * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
    const need = (width / 2 + 0.6) / Math.tan(hfov / 2);
    const dist = Math.max(5.5, Math.min(14, need * 0.92));
    const follow = me?.alive && mine ? mine : null;
    const fx = follow ? follow.x * 0.45 : 0;
    const fz = follow ? Math.max(0, follow.z) * 0.6 : 0;
    cx = fx;
    cy = 2.4 + dist * 0.36;
    cz = ZONE_MAX_Z + 0.8 + fz * 0.3 + dist * 0.55;
    lx = fx * 0.6;
    ly = 0.2;
    lz = -6.5;
  }
  const k = st.init ? 1 - Math.exp(-dt * (mode === "fp" ? 18 : 5)) : 1;
  st.init = true;
  st.x += (cx - st.x) * k;
  st.y += (cy - st.y) * k;
  st.z += (cz - st.z) * k;
  st.lx += (lx - st.lx) * k;
  st.ly += (ly - st.ly) * k;
  st.lz += (lz - st.lz) * k;
  if (Math.abs(persp.fov - fov) > 0.1) {
    persp.fov += (fov - persp.fov) * Math.min(1, dt * 6);
    persp.updateProjectionMatrix();
  }
  const shake = sh.shake;
  sh.shake = Math.max(0, shake - dt * 2.5);
  const jx = shake > 0 ? (Math.sin(now * 0.09) + Math.sin(now * 0.23)) * 0.1 * shake : 0;
  const jy = shake > 0 ? Math.cos(now * 0.11) * 0.08 * shake : 0;
  camera.position.set(st.x + jx, st.y + jy, st.z);
  camera.lookAt(st.lx + jx * 0.5, st.ly, st.lz);
  applyCameraKick(camera, 0.3, now);
  for (let seat = 0; seat < sh.labels.length; seat++) {
    const el = sh.labels[seat];
    if (!el) continue;
    const p = snap.players[seat];
    if (!p || (seat === sh.mySeat && mode === "fp")) {
      el.style.display = "none";
      continue;
    }
    const b = seat === sh.mySeat ? sh.buf.ahead(seat, now) : sh.buf.body(seat, now);
    if (!b || (!p.alive && !p.falling && snap.phase === "fight")) {
      el.style.display = "none";
      continue;
    }
    v3.set(b.x, b.y + (p.alive ? 1.6 : 0.6), b.z).project(camera);
    if (v3.z > 1) {
      el.style.display = "none";
      continue;
    }
    el.style.display = "";
    const x = (v3.x * 0.5 + 0.5) * size.width;
    const y = (-v3.y * 0.5 + 0.5) * size.height;
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
  }
}

function CameraRig({ shared, width }: { shared: MutableRefObject<SceneShared>; width: number }) {
  const st = useRef<RigState>({ x: 0, y: 6, z: 12, lx: 0, ly: 0, lz: -5, init: false });
  useFrame(({ camera, size }, dtRaw) => rigFrame(camera, size, dtRaw, shared.current, st.current, width));
  return null;
}

function FpsProbe({ onFps }: { onFps?: (fps: number) => void }) {
  const acc = useRef({ frames: 0, time: 0 });
  useFrame((_, dt) => {
    const a = acc.current;
    a.frames += 1;
    a.time += Math.min(dt, 0.5);
    if (a.time >= 2) {
      onFps?.(a.frames / a.time);
      a.frames = 0;
      a.time = 0;
    }
  });
  return null;
}

export default function LaneScene({ shared, names, seatCount, width, quality, fx, onFps }: LaneSceneProps) {
  const high = quality === "high";
  return (
    <Canvas
      onCreated={fastShaders}
      shadows={high}
      dpr={high ? [1, 1.75] : [1, 1.4]}
      gl={{ antialias: high, powerPreference: "high-performance" }}
      camera={{ fov: 55, position: [0, 6, 12], near: 0.05, far: 200 }}
      style={{ touchAction: "none" }}
    >
      <color attach="background" args={["#0b0812"]} />
      <fog attach="fog" args={["#0b0812", 30, 70]} />
      <hemisphereLight args={["#ffe9c7", "#2a1b3d", 0.75]} />
      <ambientLight intensity={0.3} color="#f5e1ff" />
      <directionalLight
        position={[3, 12, 6]}
        intensity={1.3}
        color="#fff3dc"
        castShadow={high}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-left={-width / 2 - 2}
        shadow-camera-right={width / 2 + 2}
        shadow-camera-top={8}
        shadow-camera-bottom={-30}
        shadow-camera-near={1}
        shadow-camera-far={50}
        shadow-bias={-0.0008}
      />
      <pointLight position={[0, 5, ZONE_MIN_Z]} intensity={18} distance={14} color="#fff1d6" />
      <pointLight position={[0, 5, FOUL_Z + 6]} intensity={14} distance={16} color="#c4b5fd" />
      <Alley width={width} quality={quality} />
      <Scoreboard shared={shared} width={width} />
      <Balls shared={shared} width={width} />
      <Items shared={shared} />
      <Bowlers shared={shared} seatCount={seatCount} width={width} />
      {Array.from({ length: seatCount }, (_, seat) => (
        <PinSlot key={seat} seat={seat} names={names} shared={shared} lowDetail={!high} />
      ))}
      <FxLayer items={fx} seatColor={(s) => SEAT_COLORS[s % 6]} />
      <CameraRig shared={shared} width={width} />
      <FpsProbe onFps={onFps} />
      <AdaptiveResolution max={high ? 1.75 : 1.4} />
    </Canvas>
  );
}
