"use client";

import { useCallback, useEffect, useRef } from "react";
import * as THREE from "three";
import type { PersonLook } from "@/games/shared/three/SeatedPerson";
import VrmBody, { addCrouch, addWalk, setBone, BODY, BODY_DROP } from "@/games/shared/three/VrmBody";
import type { VRM } from "@pixiv/three-vrm";
import type { ToolKind } from "../data";

/**
 * 경기장 위 캐릭터 (룰북 §9). 프로필 캐릭터(VRM)가 뛰고 · 점프하고 · 데굴 구르고 · 방망이를 휘두르고 ·
 * 휘청이고 · 맞으면 뒤로 날아가 눕고 · 이기면 환호한다. 방망이·방패 방울도 여기서 그린다.
 *
 * 매 프레임 `read()`로 상태를 받아 React 다시 그리기 없이 움직인다.
 * VRM은 +Z가 앞 — 시뮬 방향각 a(x=cos a, z=sin a)는 rotation.y = π/2 − a.
 */

export type DodgerMode = "idle" | "run" | "jump" | "roll" | "swing" | "stagger" | "down" | "cheer" | "sad";

export interface DodgerFrame {
  x: number;
  y: number;
  z: number;
  face: number;
  mode: DodgerMode;
  speed: number;
  visible: boolean;
  shield: boolean;
  /** 구르기 진행 0~1 */
  roll: number;
  /** 휘두르기 진행 0~1 */
  swing: number;
  /** 누운 정도 0~1 (부드럽게) */
  down: number;
  tool: ToolKind;
}

export const HEAD_Y = 1.3;
const PIVOT = 0.55;
const FACE_TRIM = /EyeHighlight|EyeExtra|FaceEyelash|FaceBrow/;

const footGeo = new THREE.RingGeometry(0.34, 0.46, 32);
const shadowGeo = new THREE.CircleGeometry(0.42, 24);
const bubbleGeo = new THREE.SphereGeometry(0.95, 24, 16);
const batGeo = new THREE.CylinderGeometry(0.075, 0.035, 0.85, 12);
const arcGeo = new THREE.RingGeometry(0.75, 1.9, 28, 1, -1.5, 3);

export default function Dodger({ look, seed, color, mine, lowDetail, half, read }: { look: PersonLook; seed: number; color: string; mine: boolean; lowDetail: boolean; half: boolean; read: () => DodgerFrame }) {
  const root = useRef<THREE.Group>(null);
  const tumble = useRef<THREE.Group>(null);
  const foot = useRef<THREE.Group>(null);
  const bubble = useRef<THREE.Mesh>(null);
  const bat = useRef<THREE.Group>(null);
  const arc = useRef<THREE.Mesh>(null);
  const phase = useRef(0);
  const modeRef = useRef<DodgerMode>("idle");

  const skip = useRef(false);
  /** bones = 안 그리려고 숨긴 것들 (뼈대, 저사양의 얼굴 잔부분) — 나갈 때 되돌린다 */
  const rig = useRef<{ meshes: THREE.Mesh[]; bones: THREE.Object3D[]; at: THREE.Vector3; baked: boolean }>({ meshes: [], bones: [], at: new THREE.Vector3(), baked: false });

  /**
   * 느린 기기에서는(half) 관절과 뼈 행렬을 한 프레임 걸러 계산한다. 거른 프레임에는 그려지는 메시만
   * 움직인 만큼 옮긴다 — 몸은 매 프레임 부드럽게 가고, 팔다리만 절반 속도로 갱신된다.
   */
  const hold = () => {
    skip.current = half && rig.current.baked && !skip.current;
    if (skip.current) place(read());
    return skip.current;
  };

  const place = (f: DodgerFrame) => {
    const r = root.current;
    if (r) {
      r.visible = f.visible;
      r.position.set(f.x, f.y, f.z);
    }
    if (foot.current) foot.current.position.set(f.x, 0.012, f.z);
    if (bubble.current) bubble.current.position.set(f.x, 0.75 + f.y, f.z);
  };

  // 뼈는 그려지지 않는데도 렌더러가 매 프레임 수백 개를 훑는다 → 메시가 없는 가지는 숨긴다 (스키닝에는 영향 없음)
  const onReady = useCallback((vrm: VRM) => {
    const g = rig.current;
    g.bones = vrm.scene.children.filter((c) => {
      let mesh = false;
      c.traverse((o) => (mesh ||= (o as THREE.Mesh).isMesh === true));
      return !mesh && c.visible;
    });
    for (const b of g.bones) b.visible = false;
    // 위에서 작게 보는 몸이라 외곽선은 안 보인다 — 저사양에선 메시마다 한 번씩 더 그리지 않게 끈다
    // 얼굴의 잔부분(눈썹·속눈썹·눈 반짝임)도 머리가 12px쯤이라 보이지 않는다
    if (half) vrm.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const x of mats) if ((x as { isOutline?: boolean }).isOutline) x.visible = false;
      if (mesh.visible && FACE_TRIM.test(mats[0].name)) {
        mesh.visible = false;
        g.bones.push(mesh);
      }
    });
    g.meshes = [];
    g.baked = false;
  }, [half]);

  useEffect(() => {
    const r = root.current;
    const g = rig.current;
    if (!r) return;
    r.updateMatrixWorld = function (force?: boolean) {
      if (!skip.current || !g.baked) {
        THREE.Group.prototype.updateMatrixWorld.call(this, force);
        if (!g.meshes.length) this.traverse((o) => void ((o as THREE.Mesh).isMesh && g.meshes.push(o as THREE.Mesh)));
        g.at.copy(this.position);
        g.baked = g.bones.length > 0;
        return;
      }
      const dx = this.position.x - g.at.x, dy = this.position.y - g.at.y, dz = this.position.z - g.at.z;
      for (const m of g.meshes) {
        const e = m.matrixWorld.elements;
        e[12] += dx;
        e[13] += dy;
        e[14] += dz;
      }
      g.at.copy(this.position);
    };
    return () => {
      for (const b of g.bones) b.visible = true;
    };
  }, []);

  const pose = (o: Float32Array, t: number, dt: number) => {
    const f = read();
    modeRef.current = f.mode;
    place(f);
    if (root.current) root.current.rotation.y = Math.PI / 2 - f.face;
    if (tumble.current) tumble.current.rotation.x = f.mode === "roll" ? f.roll * Math.PI * 2 : -f.down * 1.45;
    if (tumble.current) tumble.current.position.y = PIVOT - f.down * (PIVOT - 0.2);
    if (foot.current) {
      foot.current.visible = f.visible && f.mode !== "down";
      foot.current.scale.setScalar(1 - Math.min(0.35, f.y * 0.25));
    }
    if (bubble.current) {
      bubble.current.visible = f.visible && f.shield;
      bubble.current.scale.setScalar(1 + Math.sin(t * 20) * 0.02);
    }
    const swinging = f.mode === "swing";
    if (bat.current) {
      bat.current.visible = swinging;
      bat.current.rotation.y = 1.9 - f.swing * 3.8;
    }
    if (arc.current) {
      arc.current.visible = swinging;
      (arc.current.material as THREE.MeshBasicMaterial).opacity = 0.5 * (1 - f.swing);
    }
    setBone(o, "rightUpperArm", 0, 0, -0.18);
    setBone(o, "leftUpperArm", 0, 0, 0.18);
    switch (f.mode) {
      case "run":
        phase.current += dt * (7 + f.speed * 8);
        addWalk(o, phase.current, 0.45 + f.speed * 0.6);
        o[BODY.spine] += 0.18 * f.speed;
        break;
      case "jump":
        setBone(o, "rightUpperArm", -2.2, 0, -0.5);
        setBone(o, "leftUpperArm", -2.2, 0, 0.5);
        setBone(o, "rightUpperLeg", -1.2);
        setBone(o, "leftUpperLeg", -0.7);
        setBone(o, "rightLowerLeg", 1.5);
        setBone(o, "leftLowerLeg", 1.3);
        break;
      case "roll":
        setBone(o, "rightUpperArm", -1.2, 0, -0.3);
        setBone(o, "leftUpperArm", -1.2, 0, 0.3);
        setBone(o, "rightLowerArm", -1.4);
        setBone(o, "leftLowerArm", -1.4);
        setBone(o, "rightUpperLeg", -2);
        setBone(o, "leftUpperLeg", -2);
        setBone(o, "rightLowerLeg", 2.1);
        setBone(o, "leftLowerLeg", 2.1);
        o[BODY.spine] += 0.6;
        o[BODY.head] += 0.5;
        break;
      case "swing": {
        const k = f.swing * 2 - 1;
        setBone(o, "rightUpperArm", -1.45, 0, k * 0.8);
        setBone(o, "leftUpperArm", -1.45, 0, k * 0.8);
        o[BODY.spine + 1] += -k * 0.7;
        setBone(o, "rightUpperLeg", 0.25);
        setBone(o, "leftUpperLeg", -0.35);
        break;
      }
      case "stagger": {
        const w = Math.sin(t * 22);
        setBone(o, "rightUpperArm", -1.3 + w * 0.6, 0, -1.2);
        setBone(o, "leftUpperArm", -1.3 - w * 0.6, 0, 1.2);
        o[BODY.spine] -= 0.25;
        o[BODY.spine + 2] += w * 0.25;
        break;
      }
      case "down":
        setBone(o, "rightUpperArm", -0.4, 0, -1.1);
        setBone(o, "leftUpperArm", -0.4, 0, 1.1);
        setBone(o, "rightUpperLeg", -0.3, 0, -0.2);
        setBone(o, "leftUpperLeg", -0.1, 0, 0.2);
        break;
      case "cheer": {
        const w = Math.sin(t * 9 + seed);
        setBone(o, "rightUpperArm", -2.6 + w * 0.25, 0, -0.5);
        setBone(o, "leftUpperArm", -2.6 - w * 0.25, 0, 0.5);
        o[BODY_DROP] -= Math.max(0, w) * 0.06;
        break;
      }
      case "sad":
        o[BODY.head] += 0.45;
        o[BODY.spine] += 0.2;
        break;
      default:
        // 언제든 뛸 수 있게 낮춘 자세로 통통
        addCrouch(o, 0.12);
        o[BODY_DROP] += Math.abs(Math.sin(t * 5 + seed)) * 0.02;
        setBone(o, "rightUpperArm", -0.5, 0, -0.3);
        setBone(o, "leftUpperArm", -0.5, 0, 0.3);
        setBone(o, "rightLowerArm", -0.8);
        setBone(o, "leftLowerArm", -0.8);
        break;
    }
  };

  const face = () => {
    const m = modeRef.current;
    if (m === "down" || m === "stagger") return { surprised: 1 };
    if (m === "cheer") return { happy: 1 };
    if (m === "sad") return { sad: 0.8 };
    if (m === "swing") return { angry: 0.7 };
    return { happy: 0.2 };
  };

  return (
    <>
      <group ref={foot} visible={false}>
        <mesh geometry={shadowGeo} rotation-x={-Math.PI / 2}>
          <meshBasicMaterial color="#020617" transparent opacity={0.35} depthWrite={false} />
        </mesh>
        <mesh geometry={footGeo} rotation-x={-Math.PI / 2} position-y={0.004} scale={mine ? 1.25 : 1}>
          <meshBasicMaterial color={mine ? "#ffffff" : color} transparent opacity={0.95} depthWrite={false} toneMapped={false} />
        </mesh>
        {mine && (
          <mesh geometry={footGeo} rotation-x={-Math.PI / 2} position-y={0.006}>
            <meshBasicMaterial color={color} transparent opacity={0.95} depthWrite={false} toneMapped={false} />
          </mesh>
        )}
      </group>
      <mesh ref={bubble} geometry={bubbleGeo} visible={false}>
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.32} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <group ref={root} visible={false}>
        <group ref={bat} position-y={0.85} visible={false}>
          <mesh geometry={batGeo} position={[0, 0, 0.75]} rotation-x={Math.PI / 2}>
            <meshStandardMaterial color="#fbbf24" roughness={0.5} />
          </mesh>
        </group>
        <mesh ref={arc} geometry={arcGeo} position-y={0.6} rotation={[-Math.PI / 2, 0, -Math.PI / 2]} visible={false}>
          <meshBasicMaterial color="#fde68a" transparent depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
        </mesh>
        <group ref={tumble} position-y={PIVOT}>
          <group position-y={-PIVOT}>
            <VrmBody
              look={look}
              seed={seed}
              headY={HEAD_Y}
              pose={pose}
              hold={hold}
              onReady={onReady}
              face={face}
              lowDetail={lowDetail}
              follow={22}
              fallback={
                <mesh position={[0, 0.6, 0]} scale={[0.35, 0.65, 0.3]}>
                  <sphereGeometry args={[1, 14, 10]} />
                  <meshStandardMaterial color={color} />
                </mesh>
              }
            />
          </group>
        </group>
      </group>
    </>
  );
}
