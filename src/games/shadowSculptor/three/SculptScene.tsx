"use client";

import { useEffect, useMemo, useRef, type RefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { fastShaders } from "@/games/shared/three/glSetup";
import type { Built } from "../geometry";
import { screenCount } from "../geometry";
import { approach, shakeAt, type Sim } from "../sim";
import { dotTexture, outlineTexture, paintTexture, paperTexture, sculptGeometry, wallTexture } from "./art";
import { CAM_Z, FOV, layoutFor, SCREEN_HALF, VIEW_H, type SceneLayout } from "./layout";

/**
 * 그림자 조각가 stage: sculptures in the lamplight and their shadows on hanji.
 *
 * The shadow is not a shadow map. It is the same mesh, at the same turn,
 * squashed flat onto the paper along the light — so it is razor sharp, costs
 * one extra draw per screen, looks the same at every detail setting and is
 * exactly the shape the judge measures. The sculpture itself is drawn from a
 * little to the side: seen straight along the light it would already look like
 * the answer and there would be nothing to discover on the paper.
 */

const SIDE_VIEW = new THREE.Euler(0.3, -0.62, 0);
const SHADOW = "#3a2413";
/** screen 2 shows −z to the right */
const SCREEN_TURN = [0, -Math.PI / 2] as const;

export interface SculptSceneProps {
  /** a new round swaps the props on stage but keeps the canvas */
  round: number;
  built: Built;
  sim: RefObject<Sim>;
  guide: boolean;
  high: boolean;
  calm: boolean;
  /** runs before every drawn frame (input, judging) */
  onTick: (now: number, dt: number) => void;
}

interface Refs {
  bodies: (THREE.Mesh | null)[];
  rings: (THREE.Mesh | null)[];
  shadows: (THREE.Mesh | null)[];
  shadeGroups: (THREE.Group | null)[];
  papers: (THREE.MeshBasicMaterial | null)[];
  outlines: (THREE.MeshBasicMaterial | null)[];
  paints: (THREE.Mesh | null)[];
  lamp: THREE.Group | null;
  flame: THREE.PointLight | null;
  beam: THREE.MeshBasicMaterial | null;
  sparks: THREE.Points | null;
  dust: THREE.Points | null;
}
const noRefs = (): Refs => ({ bodies: [], rings: [], shadows: [], shadeGroups: [], papers: [], outlines: [], paints: [], lamp: null, flame: null, beam: null, sparks: null, dust: null });

const SPARKS = 48;
const DUST = 46;
const v3 = new THREE.Vector3();

function frame(refs: Refs, sim: Sim, lay: SceneLayout, cam: THREE.Camera, now: number, dt: number, calm: boolean, screens: number) {
  const n = sim.shown.length;
  const k = 1 - Math.exp(-sim.follow * dt);
  for (let i = 0; i < n; i++) sim.shown[i] = approach(sim.shown[i], sim.goal[i], k);

  const painted = sim.paintAt > 0 && now >= sim.paintAt ? Math.min(1, (now - sim.paintAt) / 650) : 0;
  const shake = shakeAt(sim, now);
  const swing = calm ? 0 : shake;
  const flicker = 1 - 0.04 * Math.sin(now * 0.011) * Math.sin(now * 0.0047) - shake * (0.35 + (calm ? 0.1 : 0.2 * Math.sin(now * 0.05)));

  for (let i = 0; i < n; i++) {
    const body = refs.bodies[i];
    if (body) {
      body.quaternion.fromArray(sim.shown[i]);
      const mat = body.material as THREE.MeshStandardMaterial;
      const on = n === 1 || sim.active === i || painted > 0;
      mat.emissiveIntensity += ((on ? 0.16 + painted * 0.25 : 0.02) - mat.emissiveIntensity) * Math.min(1, dt * 10);
      const s = lay.sculpts[i];
      v3.set(s.x, s.y, 1.2).project(cam);
      sim.spots[i] = { x: (v3.x + 1) / 2, y: (1 - v3.y) / 2, r: (s.scale * 1.6) / VIEW_H };
    }
    const ring = refs.rings[i];
    if (ring) {
      ring.visible = n > 1 && sim.active === i && painted === 0;
      ring.rotation.z = now * 0.0006;
    }
    for (let s = 0; s < screens; s++) refs.shadows[s * n + i]?.quaternion.fromArray(sim.shown[i]);
  }
  for (let s = 0; s < screens; s++) {
    const g = refs.shadeGroups[s];
    if (g) {
      // a swinging lamp drags the shadow about and stretches it
      g.position.x = swing * 0.42 * Math.sin(now * 0.0105);
      g.position.y = swing * 0.16 * Math.cos(now * 0.0143);
      g.rotation.z = swing * 0.16 * Math.sin(now * 0.0105 + 0.6);
      const st = 1 + swing * 0.1 * Math.sin(now * 0.0143);
      g.scale.set(st, 2 - st, 1);
    }
    refs.papers[s]?.color.setScalar(Math.max(0.35, flicker * (0.94 + 0.06 * sim.fit)));
    const line = refs.outlines[s];
    if (line) line.opacity = (1 - painted) * (0.8 + 0.2 * Math.sin(now * 0.004));
    const paint = refs.paints[s];
    if (paint) {
      paint.visible = painted > 0;
      (paint.material as THREE.MeshBasicMaterial).opacity = painted;
      const hop = calm ? 0 : Math.max(0, 1 - (now - sim.paintAt) / 1500);
      const b = Math.abs(Math.sin((now - sim.paintAt) * 0.0085)) * hop;
      paint.position.y = b * 0.22;
      paint.scale.set(1 - b * 0.03, 1 + b * 0.05, 1);
    }
  }
  if (refs.lamp) refs.lamp.rotation.z = swing * 0.5 * Math.sin(now * 0.0105);
  if (refs.flame) refs.flame.intensity = 26 * flicker;
  if (refs.beam) refs.beam.opacity = (0.11 + sim.fit * 0.08 + painted * 0.05) * flicker;

  const dust = refs.dust;
  if (dust && !calm) {
    const p = dust.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      let y = p.getY(i) + dt * (0.08 + (i % 5) * 0.03);
      if (y > 5) y = -5;
      p.setY(i, y);
      p.setX(i, p.getX(i) + Math.sin(now * 0.0004 + i) * dt * 0.08);
    }
    p.needsUpdate = true;
  }
  const sparks = refs.sparks;
  if (sparks) {
    const t = (now - sim.paintAt) / 1400;
    sparks.visible = painted > 0 && sim.mine && !calm && t < 1;
    if (sparks.visible) {
      const p = sparks.geometry.attributes.position as THREE.BufferAttribute;
      const ease = 1 - (1 - t) ** 3;
      for (let i = 0; i < p.count; i++) {
        const sc = lay.screens[i % lay.screens.length];
        const a = i * 2.39996;
        const r = ease * sc.side * (0.35 + ((i * 7) % 10) * 0.045);
        p.setXYZ(i, sc.x + Math.cos(a) * r, sc.y + Math.sin(a) * r - t * t * 1.4, 0.4);
      }
      p.needsUpdate = true;
      (sparks.material as THREE.PointsMaterial).opacity = 1 - t;
    }
  }
}

function Stage({ built, sim, guide, high, calm, onTick }: SculptSceneProps) {
  const size = useThree((s) => s.size);
  const camera = useThree((s) => s.camera);
  const refs = useRef<Refs>(noRefs());
  const screens = screenCount(built.kind);
  const n = built.sculpts.length;
  const lay = useMemo(() => layoutFor(size.width / Math.max(1, size.height), screens, n), [size.width, size.height, screens, n]);

  const geos = useMemo(() => built.sculpts.map((s) => sculptGeometry(s.parts)), [built]);
  useEffect(() => () => geos.forEach((g) => g.dispose()), [geos]);
  const shapeKey = built.shapes.join("|");
  const art = useMemo(() => shapeKey.split("|").map((id) => ({ line: outlineTexture(id), paint: paintTexture(id) })), [shapeKey]);
  useEffect(
    () => () =>
      art.forEach((a) => {
        a.line.dispose();
        a.paint.dispose();
      }),
    [art],
  );
  const base = useMemo(() => ({ paper: paperTexture(), wall: wallTexture(), dot: dotTexture() }), []);
  useEffect(
    () => () => {
      base.paper.dispose();
      base.wall.dispose();
      base.dot.dispose();
    },
    [base],
  );
  const dustGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(DUST * 3);
    for (let i = 0; i < DUST; i++) p.set([((i * 0.618) % 1) * 18 - 9, ((i * 0.377) % 1) * 10 - 5, ((i * 0.271) % 1) * 3], i * 3);
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    return g;
  }, []);
  const sparkGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
    return g;
  }, []);
  // lamplight: a flat fan from the lamp to the corners of every screen
  const beamGeo = useMemo(() => {
    const p: number[] = [];
    const c3: number[] = [];
    for (const s of lay.screens) {
      const h = s.side / 2;
      const c = [
        [s.x - h, s.y - h],
        [s.x + h, s.y - h],
        [s.x + h, s.y + h],
        [s.x - h, s.y + h],
      ];
      for (let i = 0; i < 4; i++) {
        const [a, b] = [c[i], c[(i + 1) % 4]];
        p.push(lay.lamp.x, lay.lamp.y + 0.5, -1.3, a[0], a[1], -1.3, b[0], b[1], -1.3);
        c3.push(1, 1, 1, 0.22, 0.18, 0.14, 0.22, 0.18, 0.14); // brightest at the lamp
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(c3, 3));
    return g;
  }, [lay]);
  useEffect(
    () => () => {
      dustGeo.dispose();
      sparkGeo.dispose();
    },
    [dustGeo, sparkGeo],
  );
  useEffect(() => () => beamGeo.dispose(), [beamGeo]);

  useFrame((_, dt) => {
    const now = performance.now();
    const step = Math.min(0.05, dt);
    onTick(now, step);
    frame(refs.current, sim.current, lay, camera, now, step, calm, screens);
  });

  return (
    <>
      <ambientLight intensity={0.85} color="#ffe8cc" />
      <directionalLight position={[-5, -2, 8]} intensity={1.5} color="#ffd9a0" />
      <directionalLight position={[5, 7, 3]} intensity={0.55} color="#9db8ff" />
      <pointLight ref={(l) => void (refs.current.flame = l)} position={[lay.lamp.x + 0.5, lay.lamp.y + 1, 3]} intensity={26} distance={16} color="#ffb35c" />

      <mesh position={[0, 0, -2.4]}>
        <planeGeometry args={[42, 21]} />
        <meshBasicMaterial map={base.wall} />
      </mesh>

      {lay.screens.map((s, si) => {
        const unit = s.side / (SCREEN_HALF * 2);
        const bar = 0.2;
        const h = s.side / 2 + bar / 2;
        return (
          <group key={si} position={[s.x, s.y, -1]}>
            <mesh>
              <planeGeometry args={[s.side, s.side]} />
              <meshBasicMaterial ref={(m) => void (refs.current.papers[si] = m)} map={base.paper} />
            </mesh>
            {[
              [0, h, s.side + bar * 2, bar],
              [0, -h, s.side + bar * 2, bar],
              [h, 0, bar, s.side],
              [-h, 0, bar, s.side],
            ].map(([x, y, w, t], i) => (
              <mesh key={i} position={[x, y, 0.06]}>
                <boxGeometry args={[w, t, 0.22]} />
                <meshStandardMaterial color="#5a3820" roughness={0.75} />
              </mesh>
            ))}
            <group scale={[unit, unit, 1]}>
              <group ref={(g) => void (refs.current.shadeGroups[si] = g)}>
                {built.sculpts.map((sc, i) => (
                  // squash along the light: everything lands on the paper
                  <group key={i} position={[si === 0 ? sc.at[0] : 0, sc.at[1], 0.02]} scale={[1, 1, 0.002]}>
                    <group rotation={[0, SCREEN_TURN[si], 0]}>
                      <mesh ref={(m) => void (refs.current.shadows[si * n + i] = m)} geometry={geos[i]} frustumCulled={false}>
                        <meshBasicMaterial color={SHADOW} side={THREE.DoubleSide} />
                      </mesh>
                    </group>
                  </group>
                ))}
              </group>
              <mesh ref={(m) => void (refs.current.paints[si] = m)} position={[0, 0, 0.05]} visible={false}>
                <planeGeometry args={[SCREEN_HALF * 2, SCREEN_HALF * 2]} />
                <meshBasicMaterial map={art[si].paint} transparent opacity={0} depthWrite={false} />
              </mesh>
              {guide && (
                <mesh position={[0, 0, 0.04]}>
                  <planeGeometry args={[SCREEN_HALF * 2, SCREEN_HALF * 2]} />
                  <meshBasicMaterial ref={(m) => void (refs.current.outlines[si] = m)} map={art[si].line} transparent depthWrite={false} />
                </mesh>
              )}
            </group>
          </group>
        );
      })}

      {built.sculpts.map((_, i) => {
        const s = lay.sculpts[i];
        return (
          <group key={i} position={[s.x, s.y, 1.2]} scale={s.scale}>
            <group rotation={SIDE_VIEW}>
              <mesh ref={(m) => void (refs.current.bodies[i] = m)} geometry={geos[i]}>
                <meshStandardMaterial vertexColors roughness={high ? 0.5 : 0.7} metalness={high ? 0.12 : 0} emissive="#c9752b" emissiveIntensity={0.1} />
              </mesh>
            </group>
            <mesh ref={(m) => void (refs.current.rings[i] = m)} visible={false} position={[0, 0, -0.6]}>
              <ringGeometry args={[1.34, 1.39, 40, 1, 0, Math.PI * 1.7]} />
              <meshBasicMaterial color="#ffc46b" transparent opacity={0.75} side={THREE.DoubleSide} depthWrite={false} />
            </mesh>
          </group>
        );
      })}

      {/* the lamp */}
      <group ref={(g) => void (refs.current.lamp = g)} position={[lay.lamp.x, lay.lamp.y + 1, -1]}>
        <mesh position={[0, -0.55, 0]}>
          <boxGeometry args={[0.72, 0.86, 0.72]} />
          <meshBasicMaterial color="#ffcf80" />
        </mesh>
        {[
          [0, -0.08, 0.92],
          [0, -1.02, 0.92],
        ].map(([x, y, w], i) => (
          <mesh key={i} position={[x, y, 0]}>
            <boxGeometry args={[w, 0.12, w]} />
            <meshStandardMaterial color="#4a2c18" roughness={0.8} />
          </mesh>
        ))}
      </group>
      <mesh geometry={beamGeo} frustumCulled={false}>
        <meshBasicMaterial ref={(m) => void (refs.current.beam = m)} color="#ffc978" vertexColors transparent opacity={0.1} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <points ref={(p) => void (refs.current.dust = p as THREE.Points | null)} geometry={dustGeo} frustumCulled={false}>
        <pointsMaterial map={base.dot} size={0.09} transparent opacity={0.55} depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
      <points ref={(p) => void (refs.current.sparks = p as THREE.Points | null)} geometry={sparkGeo} visible={false} frustumCulled={false}>
        <pointsMaterial map={base.dot} size={0.5} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
    </>
  );
}

export default function SculptScene(props: SculptSceneProps) {
  return (
    <Canvas flat onCreated={fastShaders} dpr={props.high ? [1, 2] : [1, 1.5]} gl={{ antialias: true, powerPreference: "high-performance" }} camera={{ fov: FOV, near: 0.5, far: 40, position: [0, 0, CAM_Z] }} style={{ touchAction: "none", background: "#1b1418" }}>
      <color attach="background" args={["#1b1418"]} />
      <Stage key={props.round} {...props} />
    </Canvas>
  );
}
