"use client";

import { useEffect, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { AdaptiveResolution } from "@/games/shared/three/sceneFx";
import { fastShaders } from "@/games/shared/three/glSetup";
import { mirrorBox, type Shared } from "../stage";
import { SledWorld } from "./world";

export interface BoardSceneProps {
  shared: Shared;
  seatCount: number;
  mySeat: number;
  quality: "high" | "low";
  /** 🤳 뒤 화면 (느린 기기에서는 끈다) */
  mirror: boolean;
  onFps?: (fps: number) => void;
}

const box = new THREE.Vector4();

function World({ shared, seatCount, mySeat, quality, mirror, onFps }: BoardSceneProps) {
  const [world] = useState(() => new SledWorld(seatCount, mySeat, quality === "high"));
  const fps = useRef({ n: 0, t: 0 });
  useEffect(() => () => world.dispose(), [world]);
  // 순서 1: 그리기를 직접 맡는다 (본 화면 → 뒤 화면)
  useFrame(({ gl, scene, camera, size }, dt) => {
    world.update(shared.current, scene as THREE.Scene, camera as THREE.PerspectiveCamera, size, dt, performance.now());
    gl.render(scene, camera);
    const m = mirrorBox(size.width, size.height);
    const phase = shared.current.buf.latest()?.phase;
    const self = mirror && (phase === "run" || phase === "settle") ? world.selfie(m.width / m.height) : null;
    if (self) {
      gl.getViewport(box);
      const auto = gl.autoClear;
      gl.autoClear = false;
      const x = (size.width - m.width) / 2;
      const y = size.height - m.top - m.height;
      gl.setScissorTest(true);
      gl.setScissor(x, y, m.width, m.height);
      gl.setViewport(x, y, m.width, m.height);
      gl.clear(true, true, false);
      gl.render(scene, self);
      gl.setScissorTest(false);
      gl.setViewport(box);
      gl.autoClear = auto;
    }
    const f = fps.current;
    f.n++;
    f.t += Math.min(dt, 0.5);
    if (f.t < 2) return;
    onFps?.(f.n / f.t);
    f.n = f.t = 0;
  }, 1);
  return <primitive object={world.root} />;
}

export default function BoardScene(p: BoardSceneProps) {
  const high = p.quality === "high";
  return (
    <Canvas onCreated={fastShaders} shadows={high} dpr={high ? [1, 1.75] : [1, 1.4]} gl={{ antialias: high, powerPreference: "high-performance", toneMapping: THREE.NeutralToneMapping }} camera={{ fov: 62, position: [0, 6, 12], near: 0.2, far: 460 }} style={{ touchAction: "none" }}>
      <World key={`${p.seatCount}:${p.mySeat}:${p.quality}`} {...p} />
      <AdaptiveResolution max={high ? 1.75 : 1.4} />
    </Canvas>
  );
}
