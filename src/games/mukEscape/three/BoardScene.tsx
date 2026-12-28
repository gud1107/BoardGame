"use client";

import { useEffect, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { AdaptiveResolution } from "@/games/shared/three/sceneFx";
import { fastShaders } from "@/games/shared/three/glSetup";
import type { Shared } from "../stage";
import { MukWorld } from "./world";

export interface BoardSceneProps {
  shared: Shared;
  seatCount: number;
  mySeat: number;
  quality: "high" | "low";
  onFps?: (fps: number) => void;
}

function World({ shared, seatCount, mySeat, quality, onFps }: BoardSceneProps) {
  const [world] = useState(() => new MukWorld(seatCount, mySeat, quality === "high"));
  const fps = useRef({ n: 0, t: 0 });
  useEffect(() => () => world.dispose(), [world]);
  useFrame(({ camera, size }, dt) => {
    world.update(shared.current, camera as THREE.PerspectiveCamera, size, dt, performance.now());
    const f = fps.current;
    f.n++;
    f.t += Math.min(dt, 0.5);
    if (f.t < 2) return;
    onFps?.(f.n / f.t);
    f.n = f.t = 0;
  });
  return <primitive object={world.root} />;
}

export default function BoardScene(p: BoardSceneProps) {
  const high = p.quality === "high";
  return (
    <Canvas onCreated={fastShaders} shadows={high} dpr={high ? [1, 1.75] : [1, 1.4]} gl={{ antialias: high, powerPreference: "high-performance" }} camera={{ fov: 48, position: [0, 6, 6], near: 0.3, far: 70 }} style={{ touchAction: "none" }}>
      <color attach="background" args={["#24140c"]} />
      <fog attach="fog" args={["#24140c", 17, 34]} />
      <hemisphereLight args={["#ffe9cc", "#3b2214", 1.15]} />
      <directionalLight position={[4, 11, 5]} intensity={2} color="#fff0d8" castShadow={high} shadow-mapSize-width={1024} shadow-mapSize-height={1024} shadow-camera-left={-7} shadow-camera-right={7} shadow-camera-top={9} shadow-camera-bottom={-7} shadow-camera-near={1} shadow-camera-far={30} shadow-bias={-0.0008} />
      <pointLight position={[0, 5, -9]} intensity={60} distance={18} color="#ffb060" />
      <World key={`${p.seatCount}:${p.mySeat}:${p.quality}`} {...p} />
      <AdaptiveResolution max={high ? 1.75 : 1.4} />
    </Canvas>
  );
}
