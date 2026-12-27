"use client";

import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { BlobShadow } from "@/games/shared/three/sceneFx";
import { nowS, type AnchorHub, type StageFx } from "./stageFx";

/**
 * 던전의 적 23종 — 기본 도형으로 조립한다(모델 파일 없음). 모두 +z(영웅 쪽)를 본다.
 * 움직임은 이름 붙은 부품으로 통일: `armL`/`armR`(휘두르기) · `wingL`/`wingR`(날갯짓) · `head`(끄덕임)
 * · `jaw`(물기) · `sway*`(흔들림). 공격·피격·쓰러짐은 StageFx의 시각을 읽어 Monster가 한곳에서 처리한다.
 */

const G = {
  ball: new THREE.SphereGeometry(1, 20, 14),
  ico: new THREE.IcosahedronGeometry(1, 0),
  box: new THREE.BoxGeometry(1, 1, 1),
  cone: new THREE.ConeGeometry(1, 1, 14),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 14),
  taper: new THREE.CylinderGeometry(0.62, 1, 1, 14),
  cap: new THREE.CapsuleGeometry(1, 1, 5, 12),
  dome: new THREE.SphereGeometry(1, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2),
  torus: new THREE.TorusGeometry(1, 0.14, 8, 32),
  ring: new THREE.RingGeometry(0.86, 1, 40),
  hit: new THREE.CylinderGeometry(1, 1, 1, 10),
};
type V3 = [number, number, number];

/** 몸 크기(가로 폭 · 이름표 높이) — 줄 세우기와 카메라 맞춤에 쓴다. */
export const MONSTER_SIZE: Record<string, { w: number; h: number }> = {
  slime: { w: 1.3, h: 1.05 }, rat: { w: 1.1, h: 0.95 }, goblin: { w: 1.2, h: 1.5 }, bat: { w: 1.4, h: 1.75 },
  golem: { w: 2.2, h: 2.35 }, wolf: { w: 1.6, h: 1.6 }, troll: { w: 2.4, h: 2.7 },
  spore: { w: 1.2, h: 1.35 }, skeleton: { w: 1.2, h: 1.75 }, cultist: { w: 1.2, h: 1.75 }, spider: { w: 1.7, h: 1.15 },
  croc: { w: 1.9, h: 1.4 }, mushKing: { w: 2.0, h: 2.35 }, hydra: { w: 2.8, h: 2.8 },
  imp: { w: 1.2, h: 1.35 }, lavaGolem: { w: 1.9, h: 2.0 }, darkKnight: { w: 1.4, h: 1.95 }, wraith: { w: 1.3, h: 1.9 },
  wyvern: { w: 3.0, h: 2.5 }, magmaLord: { w: 2.3, h: 2.7 }, eater: { w: 3.0, h: 3.0 }, shade: { w: 1.0, h: 1.4 }, mimic: { w: 1.5, h: 1.25 },
};
export const sizeOf = (id: string) => MONSTER_SIZE[id] ?? { w: 1.3, h: 1.5 };

/** 재질은 마리마다 따로(맞을 때 번쩍임이 옆 적에게 번지지 않게). */
class Paint {
  private mats = new Map<string, THREE.MeshStandardMaterial>();
  private base = new Map<THREE.MeshStandardMaterial, { c: THREE.Color; i: number }>();
  get(color: string, glow = 0, rough = 0.75, opacity = 1): THREE.MeshStandardMaterial {
    const key = `${color}|${glow}|${rough}|${opacity}`;
    let m = this.mats.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: rough, emissive: glow ? color : "#000000", emissiveIntensity: glow || 1, transparent: opacity < 1, opacity, flatShading: false });
      this.mats.set(key, m);
      this.base.set(m, { c: m.emissive.clone(), i: m.emissiveIntensity });
    }
    return m;
  }
  /** k: 0 = 평소, 1 = 하얗게 번쩍 */
  flash(k: number) {
    for (const [m, b] of this.base) {
      m.emissive.copy(b.c).lerp(WHITE, k * 0.8);
      m.emissiveIntensity = b.i + (1 - Math.min(1, b.i)) * k * 0.6;
    }
  }
  dispose() {
    for (const m of this.mats.values()) m.dispose();
  }
}
const WHITE = new THREE.Color("#ffffff");

function P({ g, m, at = [0, 0, 0], s = 1, r = [0, 0, 0], name }: { g: keyof typeof G; m: THREE.Material; at?: V3; s?: number | V3; r?: V3; name?: string }) {
  return <mesh name={name} geometry={G[g]} material={m} position={at} scale={s} rotation={r} />;
}

function Eyes({ p, y, z, gap = 0.14, s = 0.06, color = "#ffffff", glow = 0, pupil = true }: { p: Paint; y: number; z: number; gap?: number; s?: number; color?: string; glow?: number; pupil?: boolean }) {
  return (
    <>
      {[-1, 1].map((k) => (
        <group key={k} position={[k * gap, y, z]}>
          <P g="ball" m={p.get(color, glow, 0.3)} s={s} />
          {pupil && <P g="ball" m={p.get("#140c0c", 0, 0.3)} at={[0, 0, s * 0.7]} s={s * 0.55} />}
        </group>
      ))}
    </>
  );
}

/** 어깨를 축으로 도는 팔(손에 `held`). */
function Arm({ side, at, m, len, r, held, rest = 0.25 }: { side: 1 | -1; at: V3; m: THREE.Material; len: number; r: number; held?: ReactNode; rest?: number }) {
  return (
    <group name={side < 0 ? "armR" : "armL"} position={at} rotation={[0, 0, side * rest]}>
      <P g="cap" m={m} at={[0, -len / 2, 0]} s={[r, len / 2.6, r]} />
      <P g="ball" m={m} at={[0, -len, 0.02]} s={r * 1.35} />
      {held && <group position={[0, -len, 0.05]}>{held}</group>}
    </group>
  );
}

function Quadruped({ p, body, belly, s, snout, ears, tail, eye = "#ffd54a", spikes = false }: { p: Paint; body: string; belly: string; s: number; snout: number; ears: "round" | "point" | "none"; tail: number; eye?: string; spikes?: boolean }) {
  const m = p.get(body);
  const b = p.get(belly);
  return (
    <group scale={s}>
      <P g="ball" m={m} at={[0, 0.5, -0.25]} s={[0.36, 0.34, 0.62]} />
      <P g="ball" m={b} at={[0, 0.42, -0.1]} s={[0.3, 0.28, 0.5]} />
      {[[-0.22, 0.2], [0.22, 0.2], [-0.24, -0.6], [0.24, -0.6]].map(([x, z], i) => (
        <P key={i} g="cap" m={m} at={[x, 0.2, z]} s={[0.085, 0.13, 0.085]} />
      ))}
      <group name="head" position={[0, 0.72, 0.36]}>
        <P g="ball" m={m} s={[0.27, 0.25, 0.27]} />
        <P g="cap" m={b} at={[0, -0.05, 0.2 + snout * 0.3]} s={[0.12, snout * 0.28, 0.09]} r={[Math.PI / 2, 0, 0]} />
        <group name="jaw" position={[0, -0.13, 0.14]}>
          <P g="cap" m={m} at={[0, 0, snout * 0.36]} s={[0.1, snout * 0.24, 0.045]} r={[Math.PI / 2, 0, 0]} />
          {[-1, 1].map((k) => (
            <P key={k} g="cone" m={p.get("#fff7e0")} at={[k * 0.06, 0.06, 0.1 + snout * 0.5]} s={[0.022, 0.08, 0.022]} />
          ))}
        </group>
        <P g="ball" m={p.get("#20141a", 0, 0.3)} at={[0, 0, 0.32 + snout * 0.6]} s={0.05} />
        <Eyes p={p} y={0.09} z={0.21} gap={0.12} s={0.05} color={eye} glow={0.7} />
        {ears !== "none" &&
          [-1, 1].map((k) => (ears === "round" ? <P key={k} g="ball" m={b} at={[k * 0.2, 0.2, -0.02]} s={[0.12, 0.13, 0.04]} /> : <P key={k} g="cone" m={m} at={[k * 0.15, 0.27, -0.02]} s={[0.08, 0.22, 0.06]} />))}
      </group>
      <group name="sway1" position={[0, 0.55, -0.8]}>
        <P g="cone" m={ears === "round" ? b : m} at={[0, 0.05, -tail / 2]} s={[ears === "round" ? 0.04 : 0.12, tail, ears === "round" ? 0.04 : 0.12]} r={[-Math.PI / 2 + 0.25, 0, 0]} />
      </group>
      {spikes && [-0.7, -0.45, -0.2, 0.05].map((z) => <P key={z} g="cone" m={p.get("#2c4a22")} at={[0, 0.86, z]} s={[0.06, 0.18, 0.1]} />)}
    </group>
  );
}

function Humanoid({ p, skin, cloth, s = 1, ears = false, horns = 0, robe = false, weapon, shield = false, eye = "#ffffff", glow = 0, bulk = 1, headR = 0.24, hood }: { p: Paint; skin: string; cloth: string; s?: number; ears?: boolean; horns?: number; robe?: boolean; weapon?: ReactNode; shield?: boolean; eye?: string; glow?: number; bulk?: number; headR?: number; hood?: string }) {
  const k = p.get(skin);
  const c = p.get(cloth, 0, 0.9);
  const hy = 1.18 + headR * 0.7;
  return (
    <group scale={s}>
      {robe ? (
        <P g="taper" m={c} at={[0, 0.52, 0]} s={[0.4 * bulk, 1.04, 0.34 * bulk]} />
      ) : (
        <>
          {[-1, 1].map((x) => (
            <P key={x} g="cap" m={k} at={[x * 0.15 * bulk, 0.24, 0]} s={[0.1 * bulk, 0.16, 0.1 * bulk]} />
          ))}
          <P g="ball" m={k} at={[0, 0.8, 0]} s={[0.3 * bulk, 0.38, 0.25 * bulk]} />
          <P g="taper" m={c} at={[0, 0.55, 0]} s={[0.31 * bulk, 0.3, 0.27 * bulk]} />
        </>
      )}
      <Arm side={-1} at={[-0.32 * bulk, 1.02, 0.03]} m={robe ? c : k} len={0.52} r={0.085 * bulk} held={weapon} />
      <Arm
        side={1}
        at={[0.32 * bulk, 1.02, 0.03]}
        m={robe ? c : k}
        len={0.52}
        r={0.085 * bulk}
        held={
          shield ? (
            <group position={[0.02, 0.05, 0.1]}>
              <P g="cyl" m={p.get("#6b4a2c")} s={[0.27, 0.05, 0.27]} r={[Math.PI / 2, 0, 0]} />
              <P g="ball" m={p.get("#c9a24a", 0, 0.35)} at={[0, 0, 0.04]} s={0.07} />
            </group>
          ) : undefined
        }
      />
      <group name="head" position={[0, hy, 0.04]}>
        <P g="ball" m={k} s={[headR, headR * 1.02, headR * 0.96]} />
        <Eyes p={p} y={0.03} z={headR * 0.84} gap={headR * 0.42} s={headR * 0.2} color={eye} glow={glow} pupil={!glow} />
        {ears && [-1, 1].map((x) => <P key={x} g="cone" m={k} at={[x * headR * 1.35, 0.06, -0.02]} s={[0.07, 0.3, 0.05]} r={[0, 0, -x * 1.2]} />)}
        {horns > 0 && [-1, 1].map((x) => <P key={x} g="cone" m={p.get("#e8d9b8")} at={[x * headR * 0.62, headR * 0.98, 0]} s={[0.055, horns, 0.055]} r={[0, 0, -x * 0.35]} />)}
        {hood && <P g="cone" m={p.get(hood, 0, 0.95)} at={[0, headR * 0.72, -0.06]} s={[headR * 1.32, headR * 2.1, headR * 1.3]} r={[-0.12, 0, 0]} />}
      </group>
    </group>
  );
}

function Sword({ p, color = "#cfd8e3", len = 0.8, glow = 0 }: { p: Paint; color?: string; len?: number; glow?: number }) {
  return (
    <group rotation={[Math.PI / 2 - 0.35, 0, 0]}>
      <P g="cyl" m={p.get("#3a2a1c")} s={[0.03, 0.2, 0.03]} />
      <P g="box" m={p.get("#8f7a3a", 0, 0.4)} at={[0, 0.11, 0]} s={[0.2, 0.035, 0.06]} />
      <P g="box" m={p.get(color, glow, 0.3)} at={[0, 0.12 + len / 2, 0]} s={[0.075, len, 0.02]} />
    </group>
  );
}

function Rocky({ p, rock, crack, s }: { p: Paint; rock: string; crack: string | null; s: number }) {
  const m = p.get(rock, 0, 0.95);
  const c = crack ? p.get(crack, 1.6) : p.get("#7fb069", 0, 1);
  return (
    <group scale={s}>
      {[-1, 1].map((x) => (
        <P key={x} g="ico" m={m} at={[x * 0.24, 0.2, 0]} s={[0.2, 0.26, 0.22]} />
      ))}
      <P g="ico" m={m} at={[0, 0.82, 0]} s={[0.55, 0.5, 0.42]} r={[0.2, 0.5, 0]} />
      <P g="box" m={c} at={[0.06, 0.84, 0.38]} s={[0.05, 0.42, 0.06]} r={[0, 0, 0.5]} />
      <P g="box" m={c} at={[-0.16, 0.72, 0.37]} s={[0.04, 0.26, 0.06]} r={[0, 0, -0.7]} />
      {!crack && <P g="dome" m={c} at={[-0.18, 1.2, -0.05]} s={[0.26, 0.1, 0.24]} />}
      {([-1, 1] as const).map((x) => (
        <group key={x} name={x < 0 ? "armR" : "armL"} position={[x * 0.58, 1.05, 0]} rotation={[0, 0, x * 0.25]}>
          <P g="ico" m={m} at={[0, -0.05, 0]} s={0.22} />
          <P g="ico" m={m} at={[0, -0.36, 0.03]} s={[0.17, 0.24, 0.17]} />
          <P g="ico" m={m} at={[0, -0.7, 0.06]} s={0.25} r={[0.3, 0.4, 0]} />
          {crack && <P g="ball" m={c} at={[0, -0.7, 0.24]} s={0.07} />}
        </group>
      ))}
      <group name="head" position={[0, 1.4, 0.1]}>
        <P g="ico" m={m} s={[0.27, 0.23, 0.25]} r={[0, 0.4, 0]} />
        <Eyes p={p} y={0.0} z={0.21} gap={0.1} s={0.05} color={crack ? "#ffe08a" : "#9dff8a"} glow={1.8} pupil={false} />
      </group>
    </group>
  );
}

function Wing({ side, m, w, h }: { side: 1 | -1; m: THREE.Material; w: number; h: number }) {
  const geo = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.lineTo(w * 0.45, h * 0.55);
    s.lineTo(w, h * 0.3);
    s.quadraticCurveTo(w * 0.8, 0, w * 0.78, -h * 0.35);
    s.quadraticCurveTo(w * 0.6, -h * 0.1, w * 0.45, -h * 0.45);
    s.quadraticCurveTo(w * 0.25, -h * 0.15, 0, -h * 0.3);
    return new THREE.ShapeGeometry(s, 6);
  }, [w, h]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <group name={side < 0 ? "wingR" : "wingL"} scale={[side, 1, 1]}>
      <mesh geometry={geo} material={m} />
    </group>
  );
}

function Mushroom({ p, cap, s, crown = false }: { p: Paint; cap: string; s: number; crown?: boolean }) {
  const stem = p.get("#efe2c8");
  return (
    <group scale={s}>
      <P g="taper" m={stem} at={[0, 0.36, 0]} s={[0.27, 0.72, 0.27]} />
      {[-1, 1].map((x) => (
        <P key={x} g="ball" m={stem} at={[x * 0.14, 0.06, 0.08]} s={[0.12, 0.08, 0.16]} />
      ))}
      <Eyes p={p} y={0.5} z={0.2} gap={0.1} s={0.055} />
      <P g="ball" m={p.get("#5a2630")} at={[0, 0.36, 0.235]} s={[0.07, 0.03, 0.03]} />
      {([-1, 1] as const).map((x) => (
        <Arm key={x} side={x} at={[x * 0.22, 0.48, 0.02]} m={stem} len={0.26} r={0.055} rest={0.7} />
      ))}
      <group name="head" position={[0, 0.7, 0]}>
        <P g="dome" m={p.get(cap, 0.15, 0.6)} s={[0.56, 0.46, 0.56]} />
        <P g="cyl" m={p.get("#d9c7a5")} at={[0, -0.01, 0]} s={[0.54, 0.03, 0.54]} />
        {[[0.2, 0.33, 0.24], [-0.27, 0.27, 0.2], [0.02, 0.42, -0.1], [0.36, 0.2, -0.1], [-0.05, 0.27, 0.42]].map((a, i) => (
          <P key={i} g="ball" m={p.get("#fff4d8", 0.25)} at={a as V3} s={[0.085, 0.05, 0.085]} />
        ))}
        {crown && (
          <group position={[0, 0.5, 0]}>
            <P g="cyl" m={p.get("#f5c542", 0.35, 0.3)} s={[0.2, 0.1, 0.2]} />
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <P key={i} g="cone" m={p.get("#f5c542", 0.35, 0.3)} at={[Math.sin(i * 1.047) * 0.17, 0.12, Math.cos(i * 1.047) * 0.17]} s={[0.05, 0.16, 0.05]} />
            ))}
          </group>
        )}
      </group>
    </group>
  );
}

function Chest({ p, open = 0.35 }: { p: Paint; open?: number }) {
  const wood = p.get("#7a4a22");
  const gold = p.get("#e0b040", 0.12, 0.35);
  return (
    <group>
      <P g="box" m={wood} at={[0, 0.3, 0]} s={[1.1, 0.56, 0.72]} />
      {[-0.4, 0.4].map((x) => (
        <P key={x} g="box" m={gold} at={[x, 0.3, 0]} s={[0.09, 0.58, 0.75]} />
      ))}
      <group name="jaw" position={[0, 0.58, -0.36]} rotation={[-open, 0, 0]}>
        <P g="box" m={wood} at={[0, 0.13, 0.36]} s={[1.1, 0.26, 0.72]} />
        {[-0.4, 0.4].map((x) => (
          <P key={x} g="box" m={gold} at={[x, 0.13, 0.36]} s={[0.09, 0.28, 0.75]} />
        ))}
      </group>
    </group>
  );
}

function Body({ id, p }: { id: string; p: Paint }) {
  switch (id) {
    case "slime":
      return (
        <group name="squash">
          <P g="ball" m={p.get("#6fdc5a", 0.18, 0.2, 0.86)} at={[0, 0.38, 0]} s={[0.58, 0.44, 0.52]} />
          <P g="ball" m={p.get("#2f8f2f", 0.2, 0.4)} at={[0.1, 0.32, -0.1]} s={0.18} />
          <Eyes p={p} y={0.47} z={0.44} gap={0.17} s={0.09} />
          <P g="ball" m={p.get("#1f5a1f")} at={[0, 0.29, 0.49]} s={[0.12, 0.035, 0.03]} />
          <P g="ball" m={p.get("#ffffff", 0.3)} at={[-0.22, 0.65, 0.22]} s={[0.09, 0.05, 0.05]} />
        </group>
      );
    case "rat":
      return <Quadruped p={p} body="#8a7f86" belly="#d9b3b3" s={0.85} snout={0.35} ears="round" tail={0.9} eye="#ff6a5a" />;
    case "wolf":
      return <Quadruped p={p} body="#5d6676" belly="#aab2c0" s={1.45} snout={0.45} ears="point" tail={0.7} />;
    case "croc":
      return <Quadruped p={p} body="#4c7a3a" belly="#b7c886" s={1.5} snout={1.0} ears="none" tail={1.3} spikes />;
    case "goblin":
      return <Humanoid p={p} skin="#7fae45" cloth="#7a4a2a" ears eye="#ffe14a" weapon={<Sword p={p} len={0.45} color="#b9b4a4" />} s={0.95} headR={0.28} />;
    case "bat":
      return (
        <group name="fly" position={[0, 1.05, 0]}>
          <P g="ball" m={p.get("#4a3a5e")} s={[0.24, 0.28, 0.22]} />
          <Eyes p={p} y={0.08} z={0.18} gap={0.09} s={0.055} color="#ff5a5a" glow={1} pupil={false} />
          {[-1, 1].map((x) => (
            <P key={x} g="cone" m={p.get("#4a3a5e")} at={[x * 0.13, 0.31, 0]} s={[0.08, 0.22, 0.05]} />
          ))}
          {[-1, 1].map((x) => (
            <P key={x} g="cone" m={p.get("#ffffff")} at={[x * 0.05, -0.06, 0.2]} s={[0.018, 0.07, 0.018]} r={[Math.PI, 0, 0]} />
          ))}
          <Wing side={-1} m={p.get("#6b4f86", 0, 0.8)} w={0.75} h={0.6} />
          <Wing side={1} m={p.get("#6b4f86", 0, 0.8)} w={0.75} h={0.6} />
        </group>
      );
    case "golem":
      return <Rocky p={p} rock="#7d8286" crack={null} s={1.35} />;
    case "lavaGolem":
      return <Rocky p={p} rock="#40302e" crack="#ff6a1a" s={1.15} />;
    case "magmaLord":
      return (
        <group>
          <Rocky p={p} rock="#2c1c1c" crack="#ff8a1a" s={1.5} />
          <group position={[0, 2.35, 0.1]}>
            {[-0.22, 0, 0.22].map((x, i) => (
              <P key={x} name={`sway${i + 1}`} g="cone" m={p.get(i === 1 ? "#ffd24a" : "#ff7a1a", 1.8)} at={[x, 0.12, 0]} s={[0.14, i === 1 ? 0.55 : 0.36, 0.14]} />
            ))}
          </group>
        </group>
      );
    case "troll":
      return (
        <Humanoid
          p={p}
          skin="#6f8f78"
          cloth="#5a3b22"
          s={1.65}
          bulk={1.45}
          ears
          eye="#ffcf4a"
          headR={0.23}
          weapon={
            <group rotation={[Math.PI / 2 - 0.3, 0, 0]}>
              <P g="taper" m={p.get("#6a4526", 0, 0.95)} at={[0, 0.42, 0]} s={[0.17, 1.0, 0.17]} r={[Math.PI, 0, 0]} />
              {[0, 1.6, 3.1, 4.7].map((a) => (
                <P key={a} g="cone" m={p.get("#d8d0c0", 0, 0.4)} at={[Math.sin(a) * 0.17, 0.72, Math.cos(a) * 0.17]} s={[0.04, 0.14, 0.04]} r={[Math.cos(a) * 1.57, 0, -Math.sin(a) * 1.57]} />
              ))}
            </group>
          }
        />
      );
    case "spore":
      return <Mushroom p={p} cap="#b04ad0" s={1.0} />;
    case "mushKing":
      return <Mushroom p={p} cap="#d0402f" s={1.75} crown />;
    case "skeleton":
      return <Humanoid p={p} skin="#e9e3d0" cloth="#8a8270" bulk={0.82} eye="#9fe8ff" glow={1.4} shield weapon={<Sword p={p} color="#a88a6a" len={0.62} />} s={1.1} />;
    case "cultist":
      return (
        <Humanoid
          p={p}
          skin="#2a2036"
          cloth="#4b2f73"
          robe
          hood="#3b2360"
          eye="#ff6adf"
          glow={1.6}
          s={1.08}
          weapon={
            <group rotation={[Math.PI / 2, 0, 0]}>
              <P g="cyl" m={p.get("#3a2a1c")} at={[0, 0.2, 0]} s={[0.025, 0.95, 0.025]} />
              <P g="ico" m={p.get("#c05aff", 1.6)} at={[0, 0.75, 0]} s={0.1} />
            </group>
          }
        />
      );
    case "spider":
      return (
        <group>
          <P g="ball" m={p.get("#3a2c3e")} at={[0, 0.58, -0.4]} s={[0.46, 0.4, 0.5]} />
          <P g="box" m={p.get("#e0503a", 0.5)} at={[0, 0.98, -0.4]} s={[0.16, 0.02, 0.26]} r={[0, 0.78, 0]} />
          <group name="head" position={[0, 0.5, 0.18]}>
            <P g="ball" m={p.get("#4a3a50")} s={[0.27, 0.23, 0.25]} />
            <Eyes p={p} y={0.09} z={0.2} gap={0.08} s={0.05} color="#ff4a4a" glow={1.3} pupil={false} />
            <Eyes p={p} y={0.0} z={0.22} gap={0.15} s={0.035} color="#ff4a4a" glow={1.3} pupil={false} />
            {[-1, 1].map((x) => (
              <P key={x} g="cone" m={p.get("#efe6d0")} at={[x * 0.07, -0.18, 0.2]} s={[0.03, 0.16, 0.03]} r={[Math.PI, 0, 0]} />
            ))}
          </group>
          {[-1, 1].map((x) =>
            [0.35, 0.1, -0.2, -0.5].map((z, i) => (
              <group key={`${x}${i}`} name={`sway${(i % 3) + 1}`} position={[x * 0.2, 0.52, z * 0.6]} rotation={[0, x * (0.5 - i * 0.35), 0]}>
                <P g="cap" m={p.get("#2c2030")} at={[x * 0.27, 0.16, 0]} s={[0.035, 0.22, 0.035]} r={[0, 0, -x * 1.0]} />
                <P g="cap" m={p.get("#2c2030")} at={[x * 0.6, -0.12, 0]} s={[0.028, 0.3, 0.028]} r={[0, 0, x * 0.42]} />
              </group>
            )),
          )}
        </group>
      );
    case "hydra":
      return (
        <group>
          <P g="ball" m={p.get("#3f7a5e")} at={[0, 0.55, -0.4]} s={[0.95, 0.62, 0.85]} />
          <P g="ball" m={p.get("#b9cf8a")} at={[0, 0.45, 0.05]} s={[0.6, 0.45, 0.55]} />
          {[-1, 0, 1].map((x) => (
            <group key={x} name={`sway${x + 2}`} position={[x * 0.5, 0.75, 0]} rotation={[0, 0, -x * 0.3]}>
              {[0, 1, 2, 3].map((i) => (
                <P key={i} g="ball" m={p.get("#4a8a6a")} at={[0, 0.2 + i * 0.3, Math.sin(i * 0.9) * 0.16]} s={0.21 - i * 0.02} />
              ))}
              <group position={[0, x === 0 ? 1.5 : 1.35, 0.25]}>
                <P g="ball" m={p.get("#4a8a6a")} s={[0.22, 0.19, 0.27]} />
                <P g="ball" m={p.get("#b9cf8a")} at={[0, -0.05, 0.2]} s={[0.15, 0.09, 0.2]} />
                <Eyes p={p} y={0.09} z={0.17} gap={0.12} s={0.055} color="#ffe04a" glow={1.1} pupil={false} />
                {[-1, 1].map((k) => (
                  <P key={k} g="cone" m={p.get("#fff7e0")} at={[k * 0.07, -0.13, 0.3]} s={[0.02, 0.1, 0.02]} r={[Math.PI, 0, 0]} />
                ))}
              </group>
            </group>
          ))}
        </group>
      );
    case "imp":
      return (
        <group name="fly" position={[0, 0.12, 0]}>
          <Humanoid p={p} skin="#e0482e" cloth="#5a1f1a" horns={0.24} eye="#ffe36a" glow={1.4} s={0.82} headR={0.28} weapon={<P g="ico" m={p.get("#ffb03a", 2)} s={0.12} />} />
          <group position={[0, 0.8, -0.18]}>
            <Wing side={-1} m={p.get("#8f2a22", 0, 0.8)} w={0.5} h={0.5} />
            <Wing side={1} m={p.get("#8f2a22", 0, 0.8)} w={0.5} h={0.5} />
          </group>
        </group>
      );
    case "darkKnight":
      return <Humanoid p={p} skin="#2b2e3a" cloth="#5e1f2c" bulk={1.12} horns={0.26} eye="#ff3a3a" glow={2} s={1.18} shield weapon={<Sword p={p} color="#6a2a3a" len={0.9} glow={0.5} />} />;
    case "wraith":
      return (
        <group name="fly" position={[0, 0.35, 0]}>
          <P g="cone" m={p.get("#bfe0ff", 0.35, 0.5, 0.6)} at={[0, 0.45, 0]} s={[0.42, 1.3, 0.36]} r={[0, 0, 0]} />
          <P g="ball" m={p.get("#d8ecff", 0.4, 0.5, 0.75)} at={[0, 1.05, 0.02]} s={[0.27, 0.3, 0.25]} />
          <Eyes p={p} y={1.08} z={0.21} gap={0.1} s={0.06} color="#1a2340" pupil={false} />
          <P g="ball" m={p.get("#1a2340")} at={[0, 0.93, 0.24]} s={[0.05, 0.08, 0.03]} />
          {([-1, 1] as const).map((x) => (
            <Arm key={x} side={x} at={[x * 0.24, 0.85, 0.05]} m={p.get("#d8ecff", 0.4, 0.5, 0.75)} len={0.42} r={0.06} rest={0.8} />
          ))}
        </group>
      );
    case "wyvern":
      return (
        <group name="fly" position={[0, 0.45, 0]}>
          <P g="ball" m={p.get("#b8402a")} at={[0, 0.75, -0.25]} s={[0.46, 0.5, 0.75]} />
          <P g="ball" m={p.get("#f0b060")} at={[0, 0.66, -0.02]} s={[0.36, 0.42, 0.55]} />
          <P g="cap" m={p.get("#b8402a")} at={[0, 1.2, 0.35]} s={[0.17, 0.25, 0.17]} r={[0.5, 0, 0]} />
          <group name="head" position={[0, 1.55, 0.55]}>
            <P g="ball" m={p.get("#b8402a")} s={[0.25, 0.22, 0.28]} />
            <P g="cap" m={p.get("#b8402a")} at={[0, 0, 0.32]} s={[0.13, 0.13, 0.1]} r={[Math.PI / 2, 0, 0]} />
            <group name="jaw" position={[0, -0.1, 0.12]}>
              <P g="cap" m={p.get("#f0b060")} at={[0, 0, 0.2]} s={[0.11, 0.13, 0.05]} r={[Math.PI / 2, 0, 0]} />
            </group>
            <Eyes p={p} y={0.1} z={0.19} gap={0.14} s={0.055} color="#ffe04a" glow={1.4} pupil={false} />
            {[-1, 1].map((x) => (
              <P key={x} g="cone" m={p.get("#efe0c0")} at={[x * 0.14, 0.24, -0.16]} s={[0.05, 0.32, 0.05]} r={[-0.8, 0, 0]} />
            ))}
          </group>
          <group position={[0, 1.0, -0.2]}>
            <Wing side={-1} m={p.get("#e07038", 0.15, 0.8)} w={1.5} h={1.2} />
            <Wing side={1} m={p.get("#e07038", 0.15, 0.8)} w={1.5} h={1.2} />
          </group>
          <group name="sway1" position={[0, 0.7, -0.9]}>
            <P g="cone" m={p.get("#b8402a")} at={[0, 0, -0.5]} s={[0.17, 1.2, 0.17]} r={[-Math.PI / 2, 0, 0]} />
          </group>
        </group>
      );
    case "eater":
      return (
        <group name="fly" position={[0, 0.35, 0]}>
          <P g="ball" m={p.get("#0c0714", 0, 0.35)} at={[0, 1.25, 0]} s={1.0} />
          <P name="spin" g="torus" m={p.get("#8a4dff", 1.5)} at={[0, 1.25, 0]} s={1.28} r={[1.25, 0.2, 0]} />
          <P g="ball" m={p.get("#f4ecff", 1.3)} at={[-0.34, 1.5, 0.86]} s={[0.17, 0.1, 0.07]} />
          <P g="ball" m={p.get("#f4ecff", 1.3)} at={[0.34, 1.5, 0.86]} s={[0.17, 0.1, 0.07]} />
          <group name="jaw" position={[0, 1.02, 0.86]}>
            <P g="ball" m={p.get("#5a1f8f", 0.9)} s={[0.42, 0.15, 0.1]} />
            {[-0.28, -0.1, 0.1, 0.28].map((x) => (
              <P key={x} g="cone" m={p.get("#f4ecff", 0.5)} at={[x, 0.08, 0.08]} s={[0.05, 0.15, 0.04]} r={[Math.PI, 0, 0]} />
            ))}
          </group>
          {([-1, 1] as const).map((x) => (
            <Arm key={x} side={x} at={[x * 0.95, 1.2, 0.2]} m={p.get("#1c1030", 0.1)} len={0.85} r={0.12} rest={0.6} />
          ))}
          {[0, 1, 2, 3, 4].map((i) => (
            <group key={i} name={`sway${(i % 3) + 1}`} position={[(i - 2) * 0.32, 0.45, 0]}>
              <P g="cone" m={p.get("#160c26")} at={[0, -0.3, 0]} s={[0.15, 0.85, 0.15]} r={[Math.PI, 0, 0]} />
            </group>
          ))}
        </group>
      );
    case "shade":
      return (
        <group name="fly" position={[0, 0.1, 0]}>
          <P g="cone" m={p.get("#1a1028", 0.1, 0.9, 0.88)} at={[0, 0.5, 0]} s={[0.34, 1.0, 0.3]} />
          <P g="ball" m={p.get("#1a1028", 0.1, 0.9, 0.92)} at={[0, 0.95, 0]} s={0.23} />
          <Eyes p={p} y={0.98} z={0.18} gap={0.08} s={0.045} color="#d9b8ff" glow={2} pupil={false} />
          {([-1, 1] as const).map((x) => (
            <Arm key={x} side={x} at={[x * 0.2, 0.75, 0.05]} m={p.get("#1a1028", 0.1, 0.9, 0.88)} len={0.4} r={0.05} rest={0.9} />
          ))}
        </group>
      );
    case "mimic":
      return (
        <group>
          <Chest p={p} open={0.7} />
          <Eyes p={p} y={0.86} z={-0.05} gap={0.2} s={0.09} color="#ffe04a" glow={0.8} />
          {[-0.42, -0.21, 0, 0.21, 0.42].map((x) => (
            <P key={x} g="cone" m={p.get("#fff7e0")} at={[x, 0.66, 0.31]} s={[0.05, 0.18, 0.05]} />
          ))}
          <group name="sway1" position={[0, 0.58, 0.3]}>
            <P g="cap" m={p.get("#d8405a")} at={[0, -0.08, 0.24]} s={[0.12, 0.26, 0.04]} r={[1.25, 0, 0]} />
          </group>
        </group>
      );
    default:
      return <P g="ico" m={p.get("#888888")} at={[0, 0.6, 0]} s={0.5} />;
  }
}

interface Part {
  o: THREE.Object3D;
  n: string;
  rx: number;
  ry: number;
  rz: number;
  y: number;
}
/** 이름 붙은 부품 하나를 이번 프레임 자세로. */
function movePart(q: Part, id: string, t: number, calm: number, lunge: number, stunned: boolean) {
  switch (q.n) {
    case "armR":
      q.o.rotation.x = q.rx - 0.15 + Math.sin(t * 2) * 0.07 * calm - Math.max(0, lunge) * 1.9 + (lunge < 0 ? lunge * 6 : 0);
      break;
    case "armL":
      q.o.rotation.x = q.rx - 0.15 - Math.sin(t * 2) * 0.07 * calm - Math.max(0, lunge) * 0.9;
      break;
    case "wingL":
    case "wingR":
      q.o.rotation.y = (q.n === "wingL" ? 1 : -1) * (Math.sin(t * (id === "wyvern" ? 4.5 : 11)) * 0.55 * calm - 0.15);
      break;
    case "head":
      q.o.rotation.x = q.rx + Math.sin(t * 1.4) * 0.06 * calm + (stunned ? 0.3 : 0) - lunge * 0.2;
      q.o.rotation.y = q.ry + Math.sin(t * 0.7) * 0.16 * calm;
      break;
    case "jaw":
      q.o.rotation.x = q.rx + (id === "mimic" ? -1 : 1) * (Math.max(0, lunge) * 0.55 + Math.max(0, Math.sin(t * 1.7)) * 0.08);
      break;
    case "fly":
      q.o.position.y = q.y + Math.sin(t * 2.6) * 0.09 * calm;
      break;
    case "spin":
      q.o.rotation.z = t * 0.6;
      break;
    case "squash": {
      const s = Math.sin(t * 3) * 0.06 * calm + lunge * 0.18;
      q.o.scale.set(1 - s * 0.6, 1 + s, 1 - s * 0.6);
      break;
    }
    default:
      if (q.n.startsWith("sway")) {
        const k = Number(q.n.slice(4));
        q.o.rotation.x = q.rx + Math.sin(t * 2 + k * 1.9) * 0.1 * calm + Math.max(0, lunge) * 0.5;
        q.o.rotation.y = q.ry + Math.sin(t * 1.6 + k) * 0.14 * calm;
      }
  }
}

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));

export interface MonsterProps {
  /** "e12" */
  refKey: string;
  id: string;
  /** null = 줄에서 빠짐(쓰러짐): 있던 자리에 그대로 */
  x: number | null;
  z: number;
  fx: StageFx;
  hub: AnchorHub;
  dead?: boolean;
  stunned?: boolean;
  burning?: boolean;
  /** 카드의 대상이 될 수 있음 → 발밑 고리 + 커서 */
  targetable?: boolean;
  onClick?: () => void;
  /** 이름표를 붙이지 않는 장식(사건 방의 고블린 등) */
  prop?: boolean;
  scale?: number;
}

/** 한 마리: 줄 맞추기 · 숨쉬기 · 돌진 · 움찔 · 번쩍 · 쓰러지기. */
export function Monster({ refKey, id, x, z, fx, hub, dead, stunned, burning, targetable, onClick, prop, scale = 1 }: MonsterProps) {
  const paint = useMemo(() => new Paint(), []);
  useEffect(() => () => paint.dispose(), [paint]);
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const stars = useRef<THREE.Group>(null);
  const flame = useRef<THREE.Group>(null);
  const parts = useRef<Part[]>([]);
  const born = useRef(0);
  /** 쓰러진 것을 처음 본 시각(0 = 살아 있음, -1 = 들어왔을 때 이미 쓰러져 있었음) */
  const fell = useRef(dead ? -1 : 0);
  const size = sizeOf(id);
  const seed = useMemo(() => [...refKey].reduce((a, c) => a + c.charCodeAt(0), 0) * 1.7, [refKey]);

  useEffect(() => {
    born.current = nowS();
    const list: typeof parts.current = [];
    body.current?.traverse((o) => {
      if (o.name) list.push({ o, n: o.name, rx: o.rotation.x, ry: o.rotation.y, rz: o.rotation.z, y: o.position.y });
    });
    parts.current = list;
  }, [id]);

  useFrame((_, raw) => {
    const g = root.current;
    const b = body.current;
    if (!g || !b) return;
    const dt = Math.min(raw, 0.05);
    const t = nowS() + seed;
    if (x !== null) g.position.x = damp(g.position.x, x, 7, dt);
    g.position.z = damp(g.position.z, z, 7, dt);

    // 돌진: 0.12초 웅크렸다가 앞으로, 0.55초에 제자리
    const a = fx.since(refKey, "act");
    const lunge = a < 0.6 ? (a < 0.14 ? -0.25 * (a / 0.14) : Math.sin(((a - 0.14) / 0.46) * Math.PI)) : 0;
    const hu = fx.since(refKey, "hurt");
    const hit = hu < 0.36 ? 1 - hu / 0.36 : 0;
    const grow = Math.min(1, (nowS() - born.current) / 0.45);
    // 상태는 먼저 바뀌고 연출(die)은 한 박자씩 늦게 온다 — 그때까지는 서 있게 한다
    if (dead && fell.current === 0) fell.current = nowS();
    if (!dead) fell.current = 0;
    const waited = fell.current > 0 ? nowS() - fell.current : 9;
    const died = fx.since(refKey, "die");
    const dieT = !dead ? 0 : died < waited + 0.5 ? Math.min(1, died / 0.9) : waited > 4 ? 1 : 0;
    b.visible = dieT < 1;
    const calm = stunned ? 0.25 : 1;
    b.position.set(Math.sin(hu * 60) * hit * 0.07, -dieT * 0.5, lunge * 1.1 - hit * 0.22);
    b.rotation.set(lunge * 0.22 - hit * 0.16, 0, dieT * 1.1 + (stunned ? Math.sin(t * 2) * 0.09 : 0));
    const br = 1 + Math.sin(t * 2.2) * 0.018 * calm;
    b.scale.set(grow * (1 - dieT * 0.7), grow * br * (1 - dieT * 0.8), grow * (1 - dieT * 0.7));
    paint.flash(Math.max(hit, dieT > 0 && dieT < 1 ? 0.6 : 0));

    for (const q of parts.current) movePart(q, id, t, calm, lunge, !!stunned);
    if (ring.current) {
      const m = ring.current.material as THREE.MeshBasicMaterial;
      m.opacity = damp(m.opacity, targetable ? 0.65 + Math.sin(t * 6) * 0.3 : 0, 12, dt);
      const s = (size.w * 0.62) * (1 + Math.sin(t * 6) * 0.04);
      ring.current.scale.set(s, s, 1);
    }
    if (stars.current) {
      stars.current.visible = !!stunned && !dead;
      stars.current.rotation.y = t * 3;
    }
    if (flame.current) {
      flame.current.visible = !!burning && !dead;
      flame.current.children.forEach((c, i) => {
        const u = (t * 1.3 + i * 0.37) % 1;
        c.position.y = u * size.h * 0.8;
        c.scale.setScalar(0.13 * (1 - u) + 0.02);
      });
    }
    fx.place(refKey, g.position.x, size.h * 0.55 * scale, g.position.z + 0.3);
    if (!prop) hub.anchor(refKey, g.position.x, size.h * scale + 0.12, g.position.z);
  });

  const click = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onClick?.();
  };
  return (
    <group ref={root} position={[x ?? 0, 0, z]} scale={scale}>
      <BlobShadow radius={size.w * 0.55} />
      <mesh ref={ring} geometry={G.ring} rotation-x={-Math.PI / 2} position-y={0.03}>
        <meshBasicMaterial color="#ffd54a" transparent opacity={0} depthWrite={false} toneMapped={false} />
      </mesh>
      <group ref={body}>
        <Body id={id} p={paint} />
      </group>
      <group ref={stars} position-y={size.h + 0.02} visible={false}>
        {[0, 1, 2, 3].map((i) => (
          <mesh key={i} geometry={G.ico} scale={0.07} position={[Math.sin(i * 1.57) * 0.34, 0, Math.cos(i * 1.57) * 0.34]}>
            <meshBasicMaterial color="#ffe45c" toneMapped={false} />
          </mesh>
        ))}
      </group>
      <group ref={flame} visible={false}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <mesh key={i} geometry={G.ico} position={[Math.sin(i * 2.4) * size.w * 0.32, 0, Math.cos(i * 2.4) * 0.3 + 0.2]}>
            <meshBasicMaterial color={i % 2 ? "#ffb03a" : "#ff6a1a"} toneMapped={false} />
          </mesh>
        ))}
      </group>
      {onClick && !dead && (
        <mesh
          geometry={G.hit}
          position-y={size.h / 2}
          scale={[size.w * 0.52, size.h, size.w * 0.45]}
          onClick={click}
          onPointerOver={() => (document.body.style.cursor = targetable ? "crosshair" : "help")}
          onPointerOut={() => (document.body.style.cursor = "")}
        >
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

/** 보물 상자(장식): 열리면 안에서 금빛이 새어 나온다. */
export function TreasureChest({ at, scale = 1 }: { at: V3; scale?: number }) {
  const paint = useMemo(() => new Paint(), []);
  useEffect(() => () => paint.dispose(), [paint]);
  const lid = useRef<THREE.Group>(null);
  const born = useRef(0);
  useFrame(() => {
    born.current ||= nowS();
    const j = lid.current?.getObjectByName("jaw");
    if (j) j.rotation.x = -1.25 * Math.min(1, Math.max(0, (nowS() - born.current - 0.3) / 0.5));
  });
  return (
    <group position={at} scale={scale}>
      <BlobShadow radius={0.85} />
      <group ref={lid}>
        <Chest p={paint} open={0} />
      </group>
      <P g="ball" m={paint.get("#ffd24a", 1.6, 0.4)} at={[0, 0.56, 0]} s={[0.46, 0.12, 0.28]} />
      {[[-0.2, 0.1], [0.15, -0.05], [0.28, 0.12], [-0.05, 0.18]].map(([x, z], i) => (
        <P key={i} g="cyl" m={paint.get("#ffe08a", 0.9, 0.3)} at={[x, 0.66, z]} s={[0.09, 0.025, 0.09]} r={[0.4 * i, 0, 0.3]} />
      ))}
    </group>
  );
}
