"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { ClassId } from "../units";
import { requestFlash } from "./flashPool";

/**
 * 직업 스킬 전용 3D 연출 — 기력이 가득 차 스킬을 쓸 때 직업마다 다른 그림이 나온다.
 * 공통: 시전자 발밑 마법진 + 솟구치는 빛기둥 + 불꽃 입자. 그다음 직업별 본 연출(검 오라·방벽 돔·운석·화살 비…).
 *
 * 성능: 조명은 만들지 않는다(조명 개수가 바뀌면 모든 셰이더가 다시 컴파일돼 멈칫함 — flashPool.ts).
 * 전부 MeshBasicMaterial 가산 혼합이고, 기하는 모듈 캐시를 함께 쓴다. 재질만 인스턴스마다 만들고 끝나면 버린다.
 */

export type V3 = [number, number, number];

export interface SkillFxItem {
  id: number;
  cls: ClassId;
  /** 시전자 발밑 */
  at: V3;
  /** 스킬이 닿는 유닛 발밑(적·아군 섞일 수 있음) */
  targets: V3[];
  start: number;
  /** 스킬이 대상에 닿는 순간(시작 기준 ms) */
  hit: number;
  /** 전체 길이(ms) */
  dur: number;
}

export type SkillFxInput = Omit<SkillFxItem, "id">;

export const SKILL_COLORS: Record<ClassId, { main: string; hot: string }> = {
  warrior: { main: "#f59e0b", hot: "#fff7cc" },
  guardian: { main: "#38bdf8", hot: "#e0f2fe" },
  assassin: { main: "#a855f7", hot: "#f5d0fe" },
  mage: { main: "#f97316", hot: "#fef08a" },
  ranger: { main: "#84cc16", hot: "#ecfccb" },
  cleric: { main: "#facc15", hot: "#fffbeb" },
  berserker: { main: "#ef4444", hot: "#fecaca" },
  summoner: { main: "#8b5cf6", hot: "#ede9fe" },
  plunderer: { main: "#eab308", hot: "#fef9c3" },
};

export function skillFxLife(f: SkillFxItem): number {
  return f.dur + 80;
}

const now = () => performance.now();
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
/** 0→1→0 종 모양(a에서 켜져 b까지 남았다가 c에 꺼짐) */
const env = (ms: number, a: number, b: number, c: number) => (ms < a ? 0 : ms < b ? clamp01((ms - a) / Math.max(1, (b - a) * 0.3)) : clamp01(1 - (ms - b) / Math.max(1, c - b)));

/* ── 공유 기하 ───────────────────────────────────────────── */

function runeTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.translate(128, 128);
  g.strokeStyle = "#ffffff";
  g.fillStyle = "#ffffff";
  g.lineWidth = 5;
  g.beginPath();
  g.arc(0, 0, 120, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 2.5;
  g.beginPath();
  g.arc(0, 0, 104, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.arc(0, 0, 58, 0, Math.PI * 2);
  g.stroke();
  // 육망성
  g.lineWidth = 3;
  for (let k = 0; k < 2; k++) {
    g.beginPath();
    for (let i = 0; i <= 3; i++) {
      const a = (i / 3) * Math.PI * 2 + k * (Math.PI / 3) - Math.PI / 2;
      const x = Math.cos(a) * 100;
      const y = Math.sin(a) * 100;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  // 고리 사이 룬 글자(짧은 획 조합)
  g.lineWidth = 2;
  for (let i = 0; i < 18; i++) {
    g.save();
    g.rotate((i / 18) * Math.PI * 2);
    g.translate(0, -112);
    const v = i % 4;
    g.beginPath();
    g.moveTo(-4, -4);
    g.lineTo(v === 0 ? 4 : 0, 4);
    if (v !== 1) {
      g.moveTo(4, -4);
      g.lineTo(-4, v === 2 ? 4 : 0);
    }
    if (v === 3) {
      g.moveTo(-4, 0);
      g.lineTo(4, 0);
    }
    g.stroke();
    g.restore();
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
    g.beginPath();
    g.arc(Math.cos(a) * 80, Math.sin(a) * 80, 6, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.25, "rgba(255,255,255,0.7)");
  grd.addColorStop(0.6, "rgba(255,255,255,0.15)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let shared: {
  rune: THREE.CanvasTexture;
  glow: THREE.CanvasTexture;
  plane: THREE.PlaneGeometry;
  ring: THREE.RingGeometry;
  column: THREE.CylinderGeometry;
  sphere: THREE.SphereGeometry;
  cone: THREE.ConeGeometry;
  box: THREE.BoxGeometry;
  crescent: THREE.TorusGeometry;
  hex: THREE.IcosahedronGeometry;
  coin: THREE.CylinderGeometry;
  shard: THREE.OctahedronGeometry;
} | null = null;

function geo() {
  if (!shared) {
    const column = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true);
    column.translate(0, 0.5, 0);
    shared = {
      rune: runeTexture(),
      glow: glowTexture(),
      plane: new THREE.PlaneGeometry(1, 1),
      ring: new THREE.RingGeometry(0.82, 1, 48),
      column,
      sphere: new THREE.SphereGeometry(1, 20, 14),
      cone: new THREE.ConeGeometry(1, 1, 10),
      box: new THREE.BoxGeometry(1, 1, 1),
      crescent: new THREE.TorusGeometry(1, 0.06, 6, 40, Math.PI * 1.1),
      hex: new THREE.IcosahedronGeometry(1, 1),
      coin: new THREE.CylinderGeometry(1, 1, 0.18, 16),
      shard: new THREE.OctahedronGeometry(1, 0),
    };
  }
  return shared;
}

/** 인스턴스 전용 가산 재질(투명도를 매 프레임 바꾸므로 공유하지 않음) — 언마운트 때 버린다 */
function useMat(color: string, o: { map?: THREE.Texture; additive?: boolean; wire?: boolean; side?: THREE.Side } = {}) {
  const m = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color,
        map: o.map ?? null,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
        wireframe: !!o.wire,
        side: o.side ?? THREE.FrontSide,
        blending: o.additive === false ? THREE.NormalBlending : THREE.AdditiveBlending,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [color],
  );
  useEffect(() => () => m.dispose(), [m]);
  return m;
}

/** 재질 투명도 쓰기 — 훅이 돌려준 객체를 직접 바꾸면 React Compiler 린트가 막아서 함수로 넘긴다 */
function op(m: THREE.Material, v: number) {
  m.opacity = v;
}

/** 이펙트 하나의 경과 시간(ms)을 매 프레임 넘겨 준다 */
function useMs(f: SkillFxItem, fn: (ms: number) => void) {
  useFrame(() => fn(now() - f.start));
}

/* ── 공통: 발밑 마법진 + 빛기둥 + 상승 입자 ─────────────── */

function CastCircle({ f, at, color, hot, scale = 1, delay = 0, life }: { f: SkillFxItem; at: V3; color: string; hot: string; scale?: number; delay?: number; life?: number }) {
  const G = geo();
  const runeM = useMat(color, { map: G.rune, side: THREE.DoubleSide });
  const glowM = useMat(color, { map: G.glow });
  const colM = useMat(color, { side: THREE.DoubleSide });
  const sparkM = useMat(hot);
  const rune = useRef<THREE.Mesh>(null);
  const rune2 = useRef<THREE.Mesh>(null);
  const col = useRef<THREE.Mesh>(null);
  const sparks = useRef<(THREE.Mesh | null)[]>([]);
  const end = life ?? f.dur;
  const seeds = useMemo(() => Array.from({ length: 10 }, (_, i) => ({ a: (i / 10) * Math.PI * 2 + i * 0.37, r: 0.25 + ((i * 53) % 10) / 22, sp: 0.8 + ((i * 31) % 7) / 6 })), []);
  useMs(f, (raw) => {
    const ms = raw - delay;
    const on = env(ms, 0, end * 0.7, end);
    const grow = easeOut(clamp01(ms / 260));
    op(runeM, on * 0.95);
    op(glowM, on * 0.6);
    if (rune.current) {
      rune.current.scale.setScalar(0.9 * scale * grow);
      rune.current.rotation.z = ms / 900;
    }
    if (rune2.current) {
      rune2.current.scale.setScalar(0.55 * scale * grow);
      rune2.current.rotation.z = -ms / 500;
    }
    const ct = clamp01(ms / 700);
    op(colM, (1 - ct) * 0.55 * (ms > 0 ? 1 : 0));
    if (col.current) col.current.scale.set(0.42 * scale * (1 - ct * 0.6), 2.8 * easeOut(clamp01(ms / 180)), 0.42 * scale * (1 - ct * 0.6));
    op(sparkM, on);
    sparks.current.forEach((m, i) => {
      if (!m) return;
      const s = seeds[i];
      const k = ((ms / 1000) * s.sp + i * 0.13) % 1;
      m.position.set(Math.cos(s.a + k * 2) * s.r * scale, k * 2.2, Math.sin(s.a + k * 2) * s.r * scale);
      m.scale.setScalar(0.035 * (1 - k) + 0.008);
    });
  });
  return (
    <group position={[at[0], 0.02, at[2]]}>
      <mesh ref={rune} geometry={G.plane} material={runeM} rotation={[-Math.PI / 2, 0, 0]} scale={0.001} />
      <mesh ref={rune2} geometry={G.plane} material={runeM} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]} scale={0.001} />
      <mesh geometry={G.plane} material={glowM} rotation={[-Math.PI / 2, 0, 0]} scale={2.4 * scale} />
      <mesh ref={col} geometry={G.column} material={colM} scale={0.001} />
      {seeds.map((_, i) => (
        <mesh key={i} ref={(m) => void (sparks.current[i] = m)} geometry={G.shard} material={sparkM} scale={0.001} />
      ))}
    </group>
  );
}

/** 땅에서 퍼지는 충격파 고리 */
function Shockwave({ f, at, color, delay, size = 1.6, life = 520 }: { f: SkillFxItem; at: V3; color: string; delay: number; size?: number; life?: number }) {
  const G = geo();
  const m = useMat(color, { side: THREE.DoubleSide });
  const ref = useRef<THREE.Mesh>(null);
  useMs(f, (raw) => {
    const k = (raw - delay) / life;
    op(m, k < 0 || k > 1 ? 0 : (1 - k) * 0.95);
    ref.current?.scale.setScalar(0.1 + easeOut(clamp01(k)) * size);
  });
  return <mesh ref={ref} geometry={G.ring} material={m} position={[at[0], 0.04, at[2]]} rotation={[-Math.PI / 2, 0, 0]} scale={0.001} />;
}

/** 빛 덩이 폭발(구 + 후광) */
function Blast({ f, at, color, hot, delay, size = 1, life = 480, y = 0.55 }: { f: SkillFxItem; at: V3; color: string; hot: string; delay: number; size?: number; life?: number; y?: number }) {
  const G = geo();
  const core = useMat(hot);
  const halo = useMat(color, { map: G.glow });
  const a = useRef<THREE.Mesh>(null);
  const b = useRef<THREE.Mesh>(null);
  const flashed = useRef(false);
  useMs(f, (raw) => {
    const ms = raw - delay;
    const k = ms / life;
    if (k >= 0 && !flashed.current) {
      flashed.current = true;
      requestFlash([at[0], y + 0.4, at[2]], color, 10 * size, 420);
    }
    const on = k < 0 || k > 1 ? 0 : 1 - k;
    op(core, on * on);
    op(halo, on * 0.9);
    a.current?.scale.setScalar(0.05 + easeOut(clamp01(k)) * 0.45 * size);
    b.current?.scale.setScalar(0.2 + easeOut(clamp01(k)) * 2.4 * size);
  });
  return (
    <group position={[at[0], y, at[2]]}>
      <mesh ref={a} geometry={G.sphere} material={core} scale={0.001} />
      <Billboard>
        <mesh ref={b} geometry={G.plane} material={halo} scale={0.001} />
      </Billboard>
    </group>
  );
}

function Billboard({ children }: { children: React.ReactNode }) {
  const g = useRef<THREE.Group>(null);
  useFrame((st) => {
    if (g.current) g.current.quaternion.copy(st.camera.quaternion);
  });
  return <group ref={g}>{children}</group>;
}

/** 위로 흩어지는 파편(코인·불티·깃털 등) */
function Debris({ f, at, color, delay, count = 14, geoKind = "shard", size = 0.05, life = 700, up = 1.6, spread = 1.2 }: { f: SkillFxItem; at: V3; color: string; delay: number; count?: number; geoKind?: "shard" | "box" | "sphere"; size?: number; life?: number; up?: number; spread?: number }) {
  const G = geo();
  const m = useMat(color);
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const seeds = useMemo(() => Array.from({ length: count }, (_, i) => ({ a: i * 2.399, v: 0.5 + ((i * 37) % 11) / 11, u: 0.6 + ((i * 17) % 9) / 9 })), [count]);
  useMs(f, (raw) => {
    const k = (raw - delay) / life;
    op(m, k < 0 || k > 1 ? 0 : 1 - k * k);
    refs.current.forEach((r, i) => {
      if (!r) return;
      const s = seeds[i];
      const t = clamp01(k);
      const d = easeOut(t) * spread * s.v;
      r.position.set(Math.cos(s.a) * d, 0.4 + up * s.u * t - 2.2 * t * t, Math.sin(s.a) * d);
      r.rotation.set(t * 9 + i, t * 7, 0);
      r.scale.setScalar(size * (1 - t * 0.5));
    });
  });
  return (
    <group position={[at[0], 0, at[2]]}>
      {seeds.map((_, i) => (
        <mesh key={i} ref={(r) => void (refs.current[i] = r)} geometry={G[geoKind]} material={m} scale={0.001} />
      ))}
    </group>
  );
}

/* ── 직업별 본 연출 ─────────────────────────────────────── */

/** 전사: 시전자 위로 거대한 황금 검의 환영이 솟았다가 표적에 십자 베기 */
function WarriorFx({ f, c }: { f: SkillFxItem; c: { main: string; hot: string } }) {
  const G = geo();
  const blade = useMat(c.hot);
  const aura = useMat(c.main, { map: G.glow });
  const sword = useRef<THREE.Group>(null);
  useMs(f, (ms) => {
    const k = clamp01(ms / 600);
    const on = env(ms, 0, 520, 760);
    op(blade, on * 0.9);
    op(aura, on * 0.7);
    if (sword.current) {
      sword.current.position.y = 0.4 + easeOut(k) * 1.5 - clamp01((ms - 520) / 240) * 1.2;
      sword.current.rotation.y = ms / 180;
    }
  });
  return (
    <>
      <group ref={sword} position={[f.at[0], 0.4, f.at[2]]}>
        <mesh geometry={G.box} material={blade} position={[0, 0.5, 0]} scale={[0.14, 1.1, 0.03]} />
        <mesh geometry={G.cone} material={blade} position={[0, 1.15, 0]} scale={[0.1, 0.22, 0.02]} />
        <mesh geometry={G.box} material={blade} position={[0, -0.06, 0]} scale={[0.5, 0.07, 0.07]} />
        <mesh geometry={G.box} material={blade} position={[0, -0.22, 0]} scale={[0.06, 0.26, 0.06]} />
        <Billboard>
          <mesh geometry={G.plane} material={aura} position={[0, 0.5, 0]} scale={[1.2, 2.4, 1]} />
        </Billboard>
      </group>
      {f.targets.map((t, i) => (
        <group key={i}>
          <CrossSlash f={f} at={t} color={c.main} hot={c.hot} delay={f.hit} />
          <Shockwave f={f} at={t} color={c.main} delay={f.hit} size={1.4} />
        </group>
      ))}
      <Shockwave f={f} at={f.at} color={c.main} delay={60} size={1.8} life={600} />
    </>
  );
}

/** 카메라를 향한 X자 베기(전사 금빛·암살자 보랏빛) */
function CrossSlash({ f, at, color, hot, delay }: { f: SkillFxItem; at: V3; color: string; hot: string; delay: number }) {
  const G = geo();
  const m = useMat(hot);
  const g2 = useMat(color);
  const a = useRef<THREE.Mesh>(null);
  const b = useRef<THREE.Mesh>(null);
  useMs(f, (raw) => {
    const ms = raw - delay;
    const k1 = clamp01(ms / 140);
    const k2 = clamp01((ms - 90) / 140);
    const fadeK = clamp01((ms - 260) / 320);
    op(m, ms < 0 ? 0 : 1 - fadeK);
    op(g2, ms < 0 ? 0 : (1 - fadeK) * 0.8);
    a.current?.scale.set(1.5 * easeOut(k1), 0.05 * (1 - fadeK) + 0.01, 1);
    b.current?.scale.set(1.5 * easeOut(k2), 0.05 * (1 - fadeK) + 0.01, 1);
  });
  return (
    <group position={[at[0], 0.6, at[2]]}>
      <Billboard>
        <mesh ref={a} geometry={G.plane} material={m} rotation={[0, 0, Math.PI / 4]} scale={0.001} />
        <mesh ref={b} geometry={G.plane} material={g2} rotation={[0, 0, -Math.PI / 4]} scale={0.001} />
      </Billboard>
    </group>
  );
}

/** 수호자: 육각 격자 방벽 돔이 펼쳐져 맥동 */
function GuardianFx({ f, c }: { f: SkillFxItem; c: { main: string; hot: string } }) {
  const G = geo();
  const wire = useMat(c.hot, { wire: true });
  const shell = useMat(c.main, { side: THREE.DoubleSide });
  const dome = useRef<THREE.Group>(null);
  useMs(f, (ms) => {
    const on = env(ms, 80, f.dur * 0.75, f.dur);
    const k = easeOut(clamp01((ms - 80) / 380));
    const pulse = 1 + Math.sin(ms / 70) * 0.03 * on;
    op(wire, on * 0.85);
    op(shell, on * 0.22);
    if (dome.current) {
      dome.current.scale.setScalar(0.85 * k * pulse + 0.001);
      dome.current.rotation.y = ms / 1400;
    }
  });
  return (
    <>
      <group ref={dome} position={[f.at[0], 0.15, f.at[2]]} scale={0.001}>
        <mesh geometry={G.hex} material={wire} />
        <mesh geometry={G.sphere} material={shell} />
      </group>
      <Shockwave f={f} at={f.at} color={c.main} delay={120} size={1.4} life={500} />
      <Shockwave f={f} at={f.at} color={c.hot} delay={420} size={1.1} life={500} />
      <Debris f={f} at={f.at} color={c.hot} delay={200} count={12} size={0.06} up={2.2} spread={0.9} life={900} />
    </>
  );
}

/** 암살자: 연기와 함께 사라졌다가 표적 둘레에 그림자 가시 + 보랏빛 X 베기 */
function AssassinFx({ f, c }: { f: SkillFxItem; c: { main: string; hot: string } }) {
  return (
    <>
      <Smoke f={f} at={f.at} delay={0} />
      {f.targets.map((t, i) => (
        <group key={i}>
          <Smoke f={f} at={t} delay={f.hit - 120} />
          <ShadowSpikes f={f} at={t} color={c.main} delay={f.hit - 40} />
          <CrossSlash f={f} at={t} color={c.main} hot={c.hot} delay={f.hit} />
        </group>
      ))}
    </>
  );
}

function Smoke({ f, at, delay }: { f: SkillFxItem; at: V3; delay: number }) {
  const G = geo();
  const m = useMat("#1e1033", { additive: false });
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const seeds = useMemo(() => Array.from({ length: 7 }, (_, i) => ({ a: i * 0.9, r: 0.18 + (i % 3) * 0.08 })), []);
  useMs(f, (raw) => {
    const k = (raw - delay) / 650;
    op(m, k < 0 || k > 1 ? 0 : (1 - k) * 0.7);
    refs.current.forEach((r, i) => {
      if (!r) return;
      const s = seeds[i];
      const t = clamp01(k);
      r.position.set(Math.cos(s.a) * s.r * (1 + t), 0.3 + t * 0.6 + (i % 2) * 0.15, Math.sin(s.a) * s.r * (1 + t));
      r.scale.setScalar(0.12 + easeOut(t) * 0.22);
    });
  });
  return (
    <group position={[at[0], 0, at[2]]}>
      {seeds.map((_, i) => (
        <mesh key={i} ref={(r) => void (refs.current[i] = r)} geometry={G.sphere} material={m} scale={0.001} />
      ))}
    </group>
  );
}

function ShadowSpikes({ f, at, color, delay }: { f: SkillFxItem; at: V3; color: string; delay: number }) {
  const G = geo();
  const m = useMat(color);
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const n = 7;
  useMs(f, (raw) => {
    const ms = raw - delay;
    const up = easeOut(clamp01(ms / 140));
    const down = clamp01((ms - 320) / 260);
    op(m, ms < 0 ? 0 : 1 - down);
    refs.current.forEach((r, i) => {
      if (!r) return;
      const h = (0.5 + (i % 3) * 0.18) * up * (1 - down);
      r.scale.set(0.06, Math.max(0.001, h), 0.06);
      r.position.y = h / 2;
    });
  });
  return (
    <group position={[at[0], 0, at[2]]}>
      {Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2;
        return <mesh key={i} ref={(r) => void (refs.current[i] = r)} geometry={G.cone} material={m} position={[Math.cos(a) * 0.38, 0, Math.sin(a) * 0.38]} rotation={[Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4]} scale={0.001} />;
      })}
    </group>
  );
}

/** 마법사: 하늘에서 운석이 불꼬리를 끌고 떨어져 폭발(첫 표적 크게, 양옆은 작게) */
function MageFx({ f, c }: { f: SkillFxItem; c: { main: string; hot: string } }) {
  return (
    <>
      {f.targets.map((t, i) => (
        <group key={i}>
          {i === 0 && <Meteor f={f} at={t} c={c} />}
          <Blast f={f} at={t} color={c.main} hot={c.hot} delay={f.hit} size={i === 0 ? 1.3 : 0.7} life={i === 0 ? 560 : 420} />
          <Shockwave f={f} at={t} color={c.main} delay={f.hit} size={i === 0 ? 2.2 : 1.2} />
          {i === 0 && <Debris f={f} at={t} color={c.hot} delay={f.hit} count={18} size={0.055} up={2.4} spread={1.6} />}
        </group>
      ))}
    </>
  );
}

function Meteor({ f, at, c }: { f: SkillFxItem; at: V3; c: { main: string; hot: string } }) {
  const G = geo();
  const core = useMat(c.hot);
  const fire = useMat(c.main, { map: G.glow });
  const tail = useMat(c.main);
  const g = useRef<THREE.Group>(null);
  const tails = useRef<(THREE.Mesh | null)[]>([]);
  const from = useMemo(() => new THREE.Vector3(at[0] - 1.6, 6, at[2] - 1.2), [at]);
  const to = useMemo(() => new THREE.Vector3(at[0], 0.4, at[2]), [at]);
  useMs(f, (ms) => {
    const k = ms / f.hit;
    const on = k >= 0 && k < 1 ? 1 : 0;
    op(core, on);
    op(fire, on * 0.9);
    op(tail, on * 0.6);
    const p = from.clone().lerp(to, clamp01(k) * clamp01(k));
    if (g.current) g.current.position.copy(p);
    tails.current.forEach((r, i) => {
      if (!r) return;
      const kk = clamp01(k - (i + 1) * 0.05);
      r.position.copy(from.clone().lerp(to, kk * kk)).sub(p);
      r.scale.setScalar(0.18 * (1 - i * 0.14));
    });
  });
  return (
    <group ref={g}>
      <mesh geometry={G.sphere} material={core} scale={0.2} />
      <Billboard>
        <mesh geometry={G.plane} material={fire} scale={1.1} />
      </Billboard>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <mesh key={i} ref={(r) => void (tails.current[i] = r)} geometry={G.sphere} material={tail} scale={0.001} />
      ))}
    </group>
  );
}

/** 궁수: 시전자 머리 위에서 화살이 솟아 하늘에서 모든 적에게 쏟아진다 */
function RangerFx({ f, c }: { f: SkillFxItem; c: { main: string; hot: string } }) {
  return (
    <>
      <Volley f={f} at={f.at} c={c} up />
      {f.targets.map((t, i) => (
        <group key={i}>
          <Volley f={f} at={t} c={c} seed={i} />
          <Shockwave f={f} at={t} color={c.main} delay={f.hit} size={0.9} life={380} />
        </group>
      ))}
    </>
  );
}

function Volley({ f, at, c, up = false, seed = 0 }: { f: SkillFxItem; at: V3; c: { main: string; hot: string }; up?: boolean; seed?: number }) {
  const G = geo();
  const shaft = useMat(c.hot);
  const glow = useMat(c.main);
  const refs = useRef<(THREE.Group | null)[]>([]);
  const n = up ? 6 : 4;
  const seeds = useMemo(() => Array.from({ length: n }, (_, i) => ({ x: (((i * 7 + seed * 3) % 9) / 9 - 0.5) * 0.7, z: (((i * 5 + seed * 2) % 7) / 7 - 0.5) * 0.7, d: i * 45 })), [n, seed]);
  useMs(f, (ms) => {
    op(shaft, 1);
    op(glow, 0.7);
    refs.current.forEach((r, i) => {
      if (!r) return;
      const s = seeds[i];
      if (up) {
        const k = (ms - s.d) / (f.hit * 0.6);
        r.visible = k > 0 && k < 1;
        r.position.set(s.x * 0.5, 0.9 + k * 4, s.z * 0.5);
        r.rotation.set(0, 0, 0);
      } else {
        const k = (ms - (f.hit * 0.45 + s.d * 0.5)) / (f.hit * 0.55);
        r.visible = k > 0 && k < 1.6;
        const kk = clamp01(k);
        r.position.set(s.x, 4.2 * (1 - kk) + 0.25, s.z);
        r.rotation.set(Math.PI, 0, 0);
        if (k >= 1) r.scale.setScalar(Math.max(0.001, 1 - (k - 1) / 0.6));
        else r.scale.setScalar(1);
      }
    });
  });
  return (
    <group position={[at[0], 0, at[2]]}>
      {seeds.map((_, i) => (
        <group key={i} ref={(r) => void (refs.current[i] = r)} visible={false}>
          <mesh geometry={G.box} material={shaft} position={[0, 0, 0]} scale={[0.02, 0.55, 0.02]} />
          <mesh geometry={G.cone} material={shaft} position={[0, 0.32, 0]} scale={[0.05, 0.12, 0.05]} />
          <mesh geometry={G.box} material={glow} position={[0, -0.05, 0]} scale={[0.06, 0.8, 0.06]} />
        </group>
      ))}
    </group>
  );
}

/** 성직자: 하늘에서 황금 빛기둥이 내려와 대상 머리 위 후광 + 솟는 빛 깃털 */
function ClericFx({ f, c }: { f: SkillFxItem; c: { main: string; hot: string } }) {
  return (
    <>
      {f.targets.map((t, i) => (
        <HolyBeam key={i} f={f} at={t} c={c} />
      ))}
    </>
  );
}

function HolyBeam({ f, at, c }: { f: SkillFxItem; at: V3; c: { main: string; hot: string } }) {
  const G = geo();
  const beam = useMat(c.hot, { side: THREE.DoubleSide });
  const beam2 = useMat(c.main, { side: THREE.DoubleSide });
  const halo = useMat(c.hot);
  const b1 = useRef<THREE.Mesh>(null);
  const b2 = useRef<THREE.Mesh>(null);
  const h = useRef<THREE.Mesh>(null);
  const flashed = useRef(false);
  useMs(f, (raw) => {
    const ms = raw - (f.hit - 220);
    const on = env(ms, 0, 650, 1000);
    if (ms >= 220 && !flashed.current) {
      flashed.current = true;
      requestFlash([at[0], 1.2, at[2]], c.main, 12, 600);
    }
    const drop = easeOut(clamp01(ms / 220));
    op(beam, on * 0.75);
    op(beam2, on * 0.35);
    op(halo, on);
    b1.current?.scale.set(0.16, 6 * drop, 0.16);
    b2.current?.scale.set(0.42 + Math.sin(ms / 60) * 0.03, 6 * drop, 0.42 + Math.sin(ms / 60) * 0.03);
    if (b1.current) b1.current.position.y = 6 * (1 - drop);
    if (b2.current) b2.current.position.y = 6 * (1 - drop);
    if (h.current) {
      h.current.position.y = 1.25 + Math.sin(ms / 200) * 0.04;
      h.current.rotation.z = ms / 600;
    }
  });
  return (
    <group position={[at[0], 0, at[2]]}>
      <mesh ref={b1} geometry={G.column} material={beam} scale={0.001} />
      <mesh ref={b2} geometry={G.column} material={beam2} scale={0.001} />
      <mesh ref={h} geometry={G.ring} material={halo} rotation={[-Math.PI / 2, 0, 0]} scale={0.22} />
      <Debris f={f} at={[0, 0, 0]} color={c.hot} delay={f.hit} count={14} size={0.05} up={2.6} spread={0.6} life={1000} />
      <Shockwave f={f} at={[0, 0, 0]} color={c.main} delay={f.hit} size={1.3} life={600} />
    </group>
  );
}

/** 광전사: 붉은 투기가 불꽃처럼 솟구치고 맥동 고리가 연달아 퍼진다 */
function BerserkerFx({ f, c }: { f: SkillFxItem; c: { main: string; hot: string } }) {
  const G = geo();
  const flame = useMat(c.main);
  const core = useMat(c.hot, { map: G.glow });
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const glowRef = useRef<THREE.Mesh>(null);
  const n = 10;
  useMs(f, (ms) => {
    const on = env(ms, 0, f.dur * 0.7, f.dur);
    op(flame, on * 0.85);
    op(core, on * 0.8);
    refs.current.forEach((r, i) => {
      if (!r) return;
      const flick = 0.6 + 0.4 * Math.abs(Math.sin(ms / 55 + i * 1.7));
      const h = (0.5 + (i % 3) * 0.2) * flick * on;
      r.scale.set(0.09, Math.max(0.001, h), 0.09);
      r.position.y = h / 2 + 0.05;
    });
    glowRef.current?.scale.setScalar(1.6 + Math.sin(ms / 80) * 0.25);
  });
  return (
    <>
      <group position={[f.at[0], 0, f.at[2]]}>
        {Array.from({ length: n }, (_, i) => {
          const a = (i / n) * Math.PI * 2;
          return <mesh key={i} ref={(r) => void (refs.current[i] = r)} geometry={G.cone} material={flame} position={[Math.cos(a) * 0.32, 0, Math.sin(a) * 0.32]} scale={0.001} />;
        })}
        <group position={[0, 0.55, 0]}>
          <Billboard>
            <mesh ref={glowRef} geometry={G.plane} material={core} />
          </Billboard>
        </group>
      </group>
      {[0, 260, 520].map((d) => (
        <Shockwave key={d} f={f} at={f.at} color={c.main} delay={d} size={1.7} life={460} />
      ))}
      <Debris f={f} at={f.at} color={c.main} delay={0} count={16} size={0.045} up={1.8} spread={1.1} life={800} />
    </>
  );
}

/** 소환사: 커다란 룬 원이 돌고, 빛 구슬이 나선으로 솟아 차원문이 번쩍 */
function SummonerFx({ f, c }: { f: SkillFxItem; c: { main: string; hot: string } }) {
  const G = geo();
  const orb = useMat(c.hot);
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const n = 6;
  useMs(f, (ms) => {
    const k = clamp01(ms / f.hit);
    op(orb, ms < f.hit + 60 ? 1 : 0);
    refs.current.forEach((r, i) => {
      if (!r) return;
      const a = (i / n) * Math.PI * 2 + ms / 160;
      const rad = 0.9 * (1 - k * 0.85);
      r.position.set(Math.cos(a) * rad, 0.15 + k * 1.1, Math.sin(a) * rad);
      r.scale.setScalar(0.07);
    });
  });
  // 소환된 정령 자리(아군 쪽 대상) — 없으면 시전자 옆
  const spot = f.targets[0] ?? f.at;
  return (
    <>
      <CastCircle f={f} at={f.at} color={c.main} hot={c.hot} scale={1.7} />
      <group position={[f.at[0], 0, f.at[2]]}>
        {Array.from({ length: n }, (_, i) => (
          <mesh key={i} ref={(r) => void (refs.current[i] = r)} geometry={G.sphere} material={orb} scale={0.001} />
        ))}
      </group>
      <Blast f={f} at={f.at} color={c.main} hot={c.hot} delay={f.hit} size={1} y={1.2} />
      {spot !== f.at && <CastCircle f={f} at={spot} color={c.main} hot={c.hot} scale={0.9} delay={f.hit} life={f.dur - f.hit} />}
      <Shockwave f={f} at={spot} color={c.hot} delay={f.hit} size={1.4} />
    </>
  );
}

/** 약탈자: 표적에게서 금화가 튀어나와 포물선을 그리며 시전자에게 빨려 든다 */
function PlundererFx({ f, c }: { f: SkillFxItem; c: { main: string; hot: string } }) {
  return (
    <>
      {f.targets.map((t, i) => (
        <group key={i}>
          <Coins f={f} from={t} to={f.at} color={c.main} />
          <Blast f={f} at={t} color={c.main} hot={c.hot} delay={f.hit} size={0.7} />
        </group>
      ))}
      <Shockwave f={f} at={f.at} color={c.main} delay={f.hit + 520} size={1.3} />
      <Debris f={f} at={f.at} color={c.hot} delay={f.hit + 520} count={10} size={0.05} up={1.6} spread={0.6} />
    </>
  );
}

function Coins({ f, from, to, color }: { f: SkillFxItem; from: V3; to: V3; color: string }) {
  const G = geo();
  const m = useMat(color, { additive: false });
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const n = 8;
  const a = useMemo(() => new THREE.Vector3(from[0], 0.6, from[2]), [from]);
  const b = useMemo(() => new THREE.Vector3(to[0], 0.8, to[2]), [to]);
  useMs(f, (ms) => {
    op(m, 1);
    refs.current.forEach((r, i) => {
      if (!r) return;
      const k = (ms - f.hit - i * 50) / 560;
      r.visible = k > 0 && k < 1;
      const kk = clamp01(k);
      const p = a.clone().lerp(b, easeOut(kk));
      p.y += Math.sin(Math.PI * kk) * (1.3 + (i % 3) * 0.3);
      p.x += Math.sin(i * 2.3) * 0.25 * Math.sin(Math.PI * kk);
      r.position.copy(p);
      r.rotation.set(ms / 60 + i, 0, Math.PI / 2);
    });
  });
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <mesh key={i} ref={(r) => void (refs.current[i] = r)} geometry={G.coin} material={m} scale={0.07} visible={false} />
      ))}
    </>
  );
}

/* ── 공개 컴포넌트 ───────────────────────────────────────── */

function SkillFx({ f }: { f: SkillFxItem }) {
  const c = SKILL_COLORS[f.cls];
  const flashed = useRef(false);
  useFrame(() => {
    if (!flashed.current && now() >= f.start) {
      flashed.current = true;
      requestFlash([f.at[0], 1, f.at[2]], c.main, 9, 520);
    }
  });
  let body: React.ReactNode = null;
  switch (f.cls) {
    case "warrior":
      body = <WarriorFx f={f} c={c} />;
      break;
    case "guardian":
      body = <GuardianFx f={f} c={c} />;
      break;
    case "assassin":
      body = <AssassinFx f={f} c={c} />;
      break;
    case "mage":
      body = <MageFx f={f} c={c} />;
      break;
    case "ranger":
      body = <RangerFx f={f} c={c} />;
      break;
    case "cleric":
      body = <ClericFx f={f} c={c} />;
      break;
    case "berserker":
      body = <BerserkerFx f={f} c={c} />;
      break;
    case "summoner":
      body = <SummonerFx f={f} c={c} />;
      break;
    case "plunderer":
      body = <PlundererFx f={f} c={c} />;
      break;
  }
  return (
    <>
      {f.cls !== "summoner" && <CastCircle f={f} at={f.at} color={c.main} hot={c.hot} life={Math.min(f.dur, 900)} />}
      {body}
    </>
  );
}

export function SkillFxLayer({ items }: { items: SkillFxItem[] }) {
  return (
    <>
      {items.map((f) => (
        <SkillFx key={f.id} f={f} />
      ))}
    </>
  );
}
