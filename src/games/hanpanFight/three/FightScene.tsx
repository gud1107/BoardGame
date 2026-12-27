"use client";

import { memo, useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { AdaptiveResolution } from "@/games/shared/three/sceneFx";
import { fastShaders } from "@/games/shared/three/glSetup";
import { applyCameraKick } from "@/games/shared/impact";
import { loadFightMotion } from "../motion";
import { PH } from "../sim";
import type { FightView, SceneProps } from "../view";
import FighterActor from "./FighterActor";
import Fx, { FxPool } from "./Fx";
import { FIGHTER_ALTS, FIGHTER_LOOKS } from "./costume";
import Stage from "./Stages";

/**
 * 한판 붙자! 3D 화면 (룰북 §10): 옆에서 보는 2.5D 링. 두 선수의 가운데와 거리를 따라 카메라가 움직이고,
 * 초필살은 시전자에게 다가가고, KO는 느린 화면으로 다가간다. 시합 진행(`tick`)을 그리기 직전에 불러
 * 입력이 한 프레임이라도 빨리 보이게 한다.
 */

const FOV = 32;
const TAN = Math.tan((FOV * Math.PI) / 360);

export interface FightSceneProps extends SceneProps {
  quality: "high" | "low";
  onFps?: (fps: number) => void;
}

function Ticker({ tick }: { tick: FightSceneProps["tick"] }) {
  // 음수 순서: 그리기·동작보다 먼저
  useFrame((_, dt) => tick.current(Math.min(0.25, dt) * 1000), -10);
  return null;
}

interface Rig {
  x: number;
  y: number;
  z: number;
  lx: number;
  ly: number;
  roll: number;
  on: boolean;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const v3 = new THREE.Vector3();

/** 카메라 한 프레임. 공유 객체·DOM을 고치므로 컴포넌트 밖 함수로 둔다 */
function rigFrame(camera: THREE.Camera, size: { width: number; height: number }, dtRaw: number, v: FightView, st: Rig, calm: boolean, tags: (HTMLElement | null)[] | null) {
  const s = v.sim;
  const dt = Math.min(0.05, dtRaw);
  const aspect = size.width / Math.max(1, size.height);
  const [a, b] = v.f;
  const gap = Math.abs(a.x - b.x);
  const top = Math.max(a.y, b.y);
  // 기본: 두 선수가 모두 들어오는 거리
  const wide = clamp(gap + 2.35, 4.4, 8);
  const tall = 2.72 + Math.min(1.2, top * 0.5);
  let dist = Math.max(wide / (2 * TAN * aspect), tall / (2 * TAN));
  const see = dist * TAN * aspect;
  let lx = clamp((a.x + b.x) / 2, -Math.max(0, 6.2 - see), Math.max(0, 6.2 - see));
  let ly = 1.02 + Math.min(1, top * 0.4);
  let x = lx, y = ly + 0.16 + dist * 0.018, roll = 0, speed = 7;
  const fit = (w: number) => Math.max(w / (2 * TAN * aspect), (w * 0.62) / (2 * TAN));

  if (s.phase === PH.intro) {
    // 한 명씩 다가가 보여 준다
    const k = s.pt < 52 ? 0 : 1;
    const f = v.f[k];
    dist = fit(2.9);
    lx = f.x + (k ? -0.25 : 0.25);
    ly = 1.02;
    x = lx + (k ? -0.75 : 0.75);
    y = 1.12;
    speed = 5;
  } else if (s.phase === PH.ko && s.why === 0 && s.pt < 84) {
    const l = s.f[0].hp <= 0 ? 0 : 1;
    dist *= 0.76;
    lx = lx * 0.45 + v.f[l].x * 0.55;
    ly = 0.95 + Math.min(0.9, top * 0.45);
    x = lx + 0.35 * (l ? -1 : 1);
    y = ly + 0.05;
    roll = 0.035 * (l ? 1 : -1);
    speed = 5;
  } else if (s.phase >= PH.win && s.last >= 0) {
    const f = v.f[s.last];
    dist = fit(3.2);
    lx = f.x;
    ly = 1;
    x = lx + (s.f[s.last].face > 0 ? 0.7 : -0.7);
    y = 1.02;
    speed = 3.4;
    if (v.aside) {
      // 넓은 화면은 카드가 오른쪽, 세로 화면은 아래에 있다
      const half = dist * TAN;
      if (aspect > 1.25) {
        lx += half * aspect * 0.46;
        x += half * aspect * 0.46;
      } else {
        ly -= half * 0.3;
        y -= half * 0.18;
      }
      speed = 5;
    }
  }
  if (v.cine > 0.01 && v.cineBy >= 0) {
    const f = v.f[v.cineBy], d = s.f[v.cineBy].face;
    const k = v.cine;
    const cd = fit(2.3);
    dist += (cd - dist) * k;
    lx += (f.x + d * 0.22 - lx) * k;
    ly += (f.y + 1.12 - ly) * k;
    x += (f.x + d * 0.95 - x) * k;
    y += (f.y + 0.95 - y) * k;
    roll += -0.05 * d * k;
    speed = 13;
  }
  const e = st.on ? 1 - Math.exp(-dt * speed) : 1;
  st.on = true;
  st.x += (x - st.x) * e;
  st.y += (y - st.y) * e;
  st.z += (dist - st.z) * e;
  st.lx += (lx - st.lx) * e;
  st.ly += (ly - st.ly) * e;
  st.roll += (roll - st.roll) * e;
  const now = performance.now();
  const amp = v.shake * v.shake * (calm ? 0.02 : 0.085);
  const jx = (Math.sin(now * 0.083) + Math.sin(now * 0.131 + 1)) * 0.5 * amp;
  const jy = (Math.sin(now * 0.097 + 2) + Math.sin(now * 0.149)) * 0.5 * amp;
  camera.position.set(st.x + jx, Math.max(0.3, st.y + jy), st.z);
  camera.lookAt(st.lx + jx, st.ly + jy, 0);
  camera.rotateZ(calm ? 0 : st.roll);
  applyCameraKick(camera, calm ? 0.06 : 0.2, now);
  camera.updateMatrixWorld();
  if (tags)
    for (let i = 0; i < 2; i++) {
      const el = tags[i];
      if (!el) continue;
      const f = v.f[i];
      v3.set(f.x, f.y + f.head + 0.1, 0).project(camera);
      el.style.transform = `translate(${((v3.x * 0.5 + 0.5) * size.width).toFixed(1)}px, ${((-v3.y * 0.5 + 0.5) * size.height).toFixed(1)}px) translate(-50%, -100%)`;
    }
}

function CameraRig({ view, calm, tags }: { view: FightSceneProps["view"]; calm: boolean; tags?: FightSceneProps["tags"] }) {
  const st = useRef<Rig>({ x: 0, y: 1.2, z: 6, lx: 0, ly: 1, roll: 0, on: false });
  useFrame(({ camera, size }, dt) => rigFrame(camera, size, dt, view.current, st.current, calm, tags?.current ?? null));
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

export default memo(function FightScene({ view, fx: fxRef, tick, stage, chars, quality, calm = false, tags, onReady, onFps }: FightSceneProps) {
  const high = quality === "high";
  const pool = useMemo(() => new FxPool(), []);
  const [c0, c1] = chars;
  useEffect(() => {
    fxRef.current = (e) => pool.spawn(e, [c0, c1]);
    return () => {
      fxRef.current = null;
    };
  }, [fxRef, pool, c0, c1]);
  useEffect(() => {
    void loadFightMotion();
  }, []);
  return (
    <Canvas
      onCreated={fastShaders}
      shadows={high}
      dpr={high ? [1, 1.75] : [1, 1.35]}
      gl={{ antialias: high, powerPreference: "high-performance" }}
      camera={{ fov: FOV, position: [0, 1.2, 6], near: 0.2, far: 120 }}
      style={{ touchAction: "none" }}
    >
      <Ticker tick={tick} />
      <Stage key={stage} id={stage} view={view} high={high} />
      {([0, 1] as const).map((k) => (
        <FighterActor key={`${k}-${chars[k]}`} view={view} k={k} ch={chars[k]} look={(k && c0 === c1 ? FIGHTER_ALTS : FIGHTER_LOOKS)[chars[k]]} high={high} shadows={high} onLive={onReady} />
      ))}
      <Fx view={view} pool={pool} />
      <CameraRig view={view} calm={calm} tags={tags} />
      <FpsProbe onFps={onFps} />
      <AdaptiveResolution max={high ? 1.75 : 1.35} />
    </Canvas>
  );
});
