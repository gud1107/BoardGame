// One monster at a time on a dark stage, for scripts/horror-monster-cards/run.mjs (📕 encyclopedia pictures).
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { createRoot } from "react-dom/client";
import { Canvas, useFrame } from "@react-three/fiber";
import { SIGNS, HIDDEN_SIGN, type Passenger, type Sign } from "@/games/horrorElevator/engine";
import PassengerFigure, { type FigureHead } from "@/games/horrorElevator/three/PassengerFigure";

const ALL: Sign[] = [...SIGNS, HIDDEN_SIGN];

function passenger(sign: Sign, i: number): Passenger {
  return {
    id: i,
    name: "",
    floor: "5",
    line: "",
    look: { skin: 1, hair: 2, hairColor: 0, top: 4, bottom: 2, acc: "none", height: 1 },
    body: { eyes: "normal", mouth: "normal", tilt: 0, fingers: 5, feet: "front", float: false, wet: sign === "wet", blinks: true, shadow: "normal", mirror: "same", face: "normal", skin: "normal", legs: "full", giant: sign === "tall", form: sign },
    badge: false,
    monster: true,
    sign,
    twinOf: -1,
  };
}

declare global {
  interface Window {
    __show: (k: number) => void;
    __ready: number;
    __signs: Sign[];
    __cam: "body" | "face";
  }
}
window.__signs = ALL;
window.__ready = -1;
window.__cam = "body";

const tmp = new THREE.Vector3();
function CamRig({ head, sign }: { head: React.MutableRefObject<FigureHead>; sign: Sign }) {
  useFrame(({ camera, scene }) => {
    const h = head.current.pos;
    if (window.__cam === "face") {
      // the real head bone (the figure's head estimate is only roughly at the chin)
      let bone: THREE.Object3D | null = null;
      scene.traverse((o) => {
        if (!bone && (o as THREE.Bone).isBone && /head$/i.test(o.name)) bone = o;
      });
      const f = bone ? (bone as THREE.Object3D).localToWorld(tmp.set(0, 0.08, 0.02)) : h.clone();
      const brim = sign === "tall" ? -0.16 : 0;
      camera.position.set(f.x + 0.06, f.y - 0.06 + brim, f.z + 0.8);
      camera.lookAt(f.x, f.y, f.z);
    } else {
      const top = sign === HIDDEN_SIGN ? 2.6 : Math.max(1.2, h.y + 0.32);
      camera.position.set(0.15, top * 0.55, -1.2 + top * 2.2);
      camera.lookAt(tmp.set(0, top * 0.5, -1.2));
    }
  });
  return null;
}

function Stage() {
  const [k, setK] = useState(0);
  useEffect(() => {
    window.__show = (n: number) => {
      window.__ready = -1;
      setK(n);
    };
  }, []);
  const sign = ALL[k];
  const p = passenger(sign, k);
    const blink = { current: 0 };
  const head = useRef<FigureHead>({ pos: new THREE.Vector3(0, 1.5, -1.2), pose: false });
  return (
    <Canvas gl={{ preserveDrawingBuffer: true, antialias: true }} dpr={1} camera={{ fov: 30, position: [0, 1.05, 3.6], near: 0.05, far: 40 }}>
      <color attach="background" args={["#08070a"]} />
      <fog attach="fog" args={["#08070a", 5, 11]} />
      <ambientLight intensity={0.35} color="#9fb0c8" />
      <hemisphereLight args={["#8090a8", "#1a1612", 0.5]} />
      <pointLight position={[0.4, 1.7, -0.2]} intensity={2.2} color="#fff1dc" distance={3} />
      <spotLight position={[0.6, 3.2, 1.6]} angle={0.55} penumbra={0.6} intensity={38} distance={12} decay={1.6} color="#fff1dc" target-position={[0, 1, -1.2]} />
      <pointLight position={[-1.4, 1.6, -2.6]} intensity={6} color="#7fa0ff" distance={6} />
      <pointLight position={[0, 0.3, 0.8]} intensity={1.2} color="#ff4030" distance={4} />
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, -1.2]}>
        <planeGeometry args={[8, 8]} />
        <meshStandardMaterial color="#1a1918" roughness={0.9} />
      </mesh>
      <CamRig head={head} sign={sign} />
      <PassengerFigure key={k} p={p} seconds={10} mode="walk" blinkRef={blink} place={[0, -1.2]} headRef={head} onReady={() => setTimeout(() => (window.__ready = k), 900)} />
    </Canvas>
  );
}

createRoot(document.getElementById("root")!).render(
  <div style={{ width: 360, height: 480 }}>
    <Stage />
  </div>,
);
