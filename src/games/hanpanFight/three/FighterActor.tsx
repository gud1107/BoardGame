"use client";

import { memo, useCallback, useEffect, useMemo, useRef, type MutableRefObject } from "react";
import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import type { PersonLook } from "@/games/shared/three/SeatedPerson";
import VrmBody, { type BodyFace } from "@/games/shared/three/VrmBody";
import { BlobShadow } from "@/games/shared/three/sceneFx";
import { PoseMixer, strikingLimb, wantOf } from "../anim";
import { fighterAt } from "../data";
import { applyPose, curlHands, fightRig, getFightMotion, rememberRest, type FightRig } from "../motion";
import { ST, moveOf } from "../sim";
import type { FightView } from "../view";
import { FIGHTER_WEAR, type Streamer } from "./costume";
import { Ribbon } from "./ribbon";

/**
 * 링 위의 선수 한 명 (룰북 §10). 시뮬의 숫자를 받아 모션캡처 동작을 VRM 몸에 입힌다.
 * 화면 왼쪽을 볼 때는 좌우를 뒤집은 동작을 써서 가슴이 늘 카메라를 향한다.
 * 뻗는 손·발·칼끝의 잔상(리본)도 여기서 그린다. 매 프레임 `view`를 직접 읽어 React를 다시 그리지 않는다.
 */

/** 표준 키의 턱 높이 (m) */
export const HEAD_Y = 1.42;
/** 몸을 카메라 쪽으로 살짝 튼다 */
const TURN = 0.26;
const PIVOT = 0.92;

/* ── 잔상 리본 ──────────────────────────────────────────────────────── */

const SEG = 12;
const TRAIL_COLORS = { hand: 0.75, foot: 0.95, blade: 1.15 } as const;

class Trail {
  geo = new THREE.BufferGeometry();
  private pos = new Float32Array(SEG * 2 * 3);
  private alpha = new Float32Array(SEG * 2);
  private pts: { a: THREE.Vector3; b: THREE.Vector3; w: number }[] = Array.from({ length: SEG }, () => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), w: 0 }));
  private n = 0;
  constructor() {
    const idx: number[] = [];
    for (let i = 0; i < SEG - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    this.geo.setIndex(idx);
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aA", new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
  }
  push(a: THREE.Vector3, b: THREE.Vector3, w: number, fade: number) {
    for (const p of this.pts) p.w *= fade;
    if (w > 0) {
      const p = this.pts.pop()!;
      p.a.copy(a);
      p.b.copy(b);
      p.w = w;
      this.pts.unshift(p);
      this.n = SEG;
    }
    let live = false;
    for (let i = 0; i < SEG; i++) {
      const p = this.pts[i];
      const on = i < this.n && p.w > 0.02;
      live ||= on;
      const q = on ? p : this.pts[Math.max(0, i - 1)];
      const o = i * 6;
      this.pos[o] = q.a.x;
      this.pos[o + 1] = q.a.y;
      this.pos[o + 2] = q.a.z;
      this.pos[o + 3] = q.b.x;
      this.pos[o + 4] = q.b.y;
      this.pos[o + 5] = q.b.z;
      this.alpha[i * 2] = on ? p.w * 0.12 : 0;
      this.alpha[i * 2 + 1] = on ? p.w : 0;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aA.needsUpdate = true;
    return live;
  }
  clear() {
    for (const p of this.pts) p.w = 0;
  }
}

const trailMaterial = (color: string) =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uC: { value: new THREE.Color(color) } },
    vertexShader: "attribute float aA; varying float vA; void main(){ vA=aA; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0); }",
    fragmentShader: "uniform vec3 uC; varying float vA; void main(){ gl_FragColor=vec4(mix(uC,vec3(1.0),vA*0.45)*vA*1.35,vA); }",
  });

/* ── 표정 ───────────────────────────────────────────────────────────── */

function faceOf(st: number): BodyFace {
  switch (st) {
    case ST.hit:
    case ST.thrown:
      return { surprised: 0.55, sad: 0.35 };
    case ST.fly:
      return { surprised: 0.8, sad: 0.3 };
    case ST.down:
      return { sad: 0.8, shut: true };
    case ST.move:
    case ST.hold:
    case ST.burst:
    case ST.parry:
      return { angry: 0.85 };
    case ST.win:
      return { happy: 1 };
    case ST.lose:
      return { sad: 0.9 };
    default:
      return { angry: 0.28 };
  }
}

const va = new THREE.Vector3();
const vb = new THREE.Vector3();
const NONE: readonly Streamer[] = [];

export interface FighterActorProps {
  view: MutableRefObject<FightView>;
  k: 0 | 1;
  /** 선수 번호 (FIGHTERS) */
  ch: number;
  look: PersonLook;
  high: boolean;
  /** 화면 밖 저사양: 그림자를 원으로 */
  shadows: boolean;
  /** 모델과 동작이 다 와서 움직이기 시작했다 / 사라졌다 */
  onLive?: (k: 0 | 1, ch: number, up: boolean) => void;
}

/** 모델이 오기 전(또는 못 불러왔을 때)의 그림자 같은 몸 */
function Silhouette({ color }: { color: string }) {
  return (
    <group>
      <mesh position-y={0.92}>
        <capsuleGeometry args={[0.2, 0.86, 4, 12]} />
        <meshStandardMaterial color="#1f2433" roughness={0.9} />
      </mesh>
      <mesh position-y={0.98}>
        <torusGeometry args={[0.2, 0.025, 8, 24]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.5} />
      </mesh>
      <mesh position-y={1.6}>
        <sphereGeometry args={[0.15, 14, 12]} />
        <meshStandardMaterial color="#1f2433" roughness={0.9} />
      </mesh>
    </group>
  );
}

export default memo(function FighterActor({ view, k, ch, look, high, shadows, onLive }: FighterActorProps) {
  const who = fighterAt(ch);
  const root = useRef<THREE.Group>(null);
  const spin = useRef<THREE.Group>(null);
  const blob = useRef<THREE.Group>(null);
  const trailMesh = useRef<THREE.Mesh>(null);
  const st = useRef<{ vrm: VRM | null; rig: FightRig | null; mixer: PoseMixer | null; yaw: number; swords: [THREE.Object3D | null, THREE.Object3D | null]; tilt: number }>({ vrm: null, rig: null, mixer: null, yaw: 0, swords: [null, null], tilt: 0.3 });
  const trail = useMemo(() => new Trail(), []);
  const trailMat = useMemo(() => trailMaterial(who.color), [who.color]);
  const streamers: readonly Streamer[] = FIGHTER_WEAR[ch % FIGHTER_WEAR.length].streamers ?? NONE;
  const ribbons = useMemo(() => streamers.map((x, i) => new Ribbon(x.n, x.seg, x.w[0], x.w[1], i * 1.9 + k)), [streamers, k]);
  useEffect(() => () => ribbons.forEach((r) => r.dispose()), [ribbons]);
  useEffect(
    () => () => {
      trail.geo.dispose();
      trailMat.dispose();
    },
    [trail, trailMat],
  );

  useEffect(() => () => onLive?.(k, ch, false), [onLive, k, ch]);

  const onReady = useCallback(
    (vrm: VRM) => {
      const s = st.current;
      rememberRest(vrm);
      s.vrm = vrm;
      s.rig = null;
      s.swords = [null, null];
      vrm.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.castShadow = shadows;
      });
    },
    [shadows],
  );

  /** 몸 전체의 자리와 방향 */
  const place = () => {
    const v = view.current;
    const b = v.sim.f[k];
    const f = v.f[k];
    const g = root.current;
    const s = st.current;
    if (!g) return;
    const want = b.face > 0 ? Math.PI / 2 - TURN : -Math.PI / 2 + TURN;
    // 돌아설 때는 카메라 쪽으로 돈다 (등을 보이지 않게)
    s.yaw = s.mixer ? s.yaw + (want - s.yaw) * (1 - Math.exp(-Math.min(0.05, v.dt || 0.016) * 26)) : want;
    g.position.set(f.x, f.y, k ? 0.02 : -0.02);
    g.rotation.y = s.yaw;
    g.scale.setScalar(who.size);
    if (blob.current) {
      blob.current.position.set(f.x, 0, 0);
      const low = b.st === ST.down || b.st === ST.fly;
      blob.current.scale.setScalar((low ? 1.5 : 1) * Math.max(0.45, 1 - f.y * 0.3));
    }
  };

  const ik = (vrm: VRM) => {
    const v = view.current;
    const m = getFightMotion();
    const s = st.current;
    if (!m) return;
    if (!s.rig || s.vrm !== vrm) {
      rememberRest(vrm);
      s.vrm = vrm;
      s.rig = fightRig(vrm, m);
      s.swords = [vrm.scene.getObjectByName("swordL") ?? null, vrm.scene.getObjectByName("swordR") ?? null];
      onLive?.(k, ch, true);
    }
    s.mixer ??= new PoseMixer(m, 840 * who.size);
    const b = v.sim.f[k];
    const mirror = b.face < 0;
    const t = v.f[k].t;
    const want = wantOf(m, v.sim, k, t, v.now + k * 0.37);
    const pose = s.mixer.update(want, mirror, v.dt, v.raw);
    applyPose(s.rig, pose);
    if (spin.current) spin.current.rotation.x = s.mixer.pitch;
    const grip = ch === 1 ? 0.45 : ch === 3 ? 0.3 : ch === 4 ? 0.35 : 1;
    const win = b.st === ST.win || b.st === ST.lose;
    curlHands(s.rig, win && ch !== 5 ? 0.35 : grip, win && ch !== 5 ? 0.35 : grip);
    // 목검은 앞에 보이는 오른손(뒤집으면 왼손)에만
    if (s.swords[0]) s.swords[0].visible = mirror;
    if (s.swords[1]) s.swords[1].visible = !mirror;
    const mv = b.st === ST.move ? moveOf(b) : null;
    const limb = strikingLimb(mv, t);
    // 벨 때는 손목을 꺾어 날이 팔을 따라 뻗는다
    const tilt = limb === "blade" ? (mv!.clip === "thrust" || mv!.clip === "lowThrust" ? 1.42 : 1.12) : 0.34;
    s.tilt += (tilt - s.tilt) * (1 - Math.exp(-Math.min(0.05, v.raw) * (limb ? 34 : 9)));
    if (s.swords[0]) s.swords[0].rotation.y = s.tilt;
    if (s.swords[1]) s.swords[1].rotation.y = -s.tilt;

    // 잔상: 방금 쓴 자세의 손·발·칼끝 위치
    s.rig.hips.updateWorldMatrix(true, true);
    let on = 0;
    if (limb && !v.frozen) {
      let best = -Infinity;
      const dir = b.face;
      const pairs = limb === "foot" ? (["leftFoot", "rightFoot"] as const) : (["leftHand", "rightHand"] as const);
      for (const [i, bone] of pairs.entries()) {
        if (limb === "blade" && (i === 0) !== mirror) continue;
        const n = vrm.humanoid.getNormalizedBoneNode(bone);
        if (!n) continue;
        const x = n.matrixWorld.elements[12] * dir + n.matrixWorld.elements[13] * 0.3;
        if (x <= best) continue;
        best = x;
        const side = i === 0 ? 1 : -1;
        const flip = s.rig.vrm0 ? -1 : 1;
        if (limb === "blade") {
          const sw = s.swords[mirror ? 0 : 1];
          if (!sw) continue;
          va.set(0, 0, 0.3).applyMatrix4(sw.matrixWorld);
          vb.set(0, 0, 0.9).applyMatrix4(sw.matrixWorld);
        } else if (limb === "foot") {
          va.set(0, 0.16, 0).applyMatrix4(n.matrixWorld);
          vb.set(0, -0.05, 0.16 * flip).applyMatrix4(n.matrixWorld);
        } else {
          va.set(side * -0.13 * flip, 0, 0).applyMatrix4(n.matrixWorld);
          vb.set(side * 0.11 * flip, 0, 0).applyMatrix4(n.matrixWorld);
        }
      }
      on = TRAIL_COLORS[limb] * (mv!.kind === "light" ? 0.6 : mv!.kind === "super" ? 1.1 : 0.9);
    }
    const live = trail.push(va, vb, on, v.frozen ? 1 : Math.exp(-v.dt * (limb === "blade" ? 11 : 15)));
    if (trailMesh.current) trailMesh.current.visible = live;

    // 나풀거리는 띠: 매달린 자리만 알려 주면 뒤따라온다
    for (const [i, r] of ribbons.entries()) {
      const spec = streamers[i];
      const n = vrm.humanoid.getNormalizedBoneNode(spec.bone);
      if (!n) continue;
      const flip = s.rig.vrm0 ? -1 : 1;
      va.set(spec.at[0] * flip, spec.at[1], spec.at[2] * flip).applyMatrix4(n.matrixWorld);
      r.step(va, v.dt, v.now);
    }
  };

  const wear = FIGHTER_WEAR[ch % FIGHTER_WEAR.length];
  return (
    <>
      {!shadows && (
        <group ref={blob}>
          <BlobShadow radius={0.52} opacity={0.75} />
        </group>
      )}
      <group ref={root}>
        <group ref={spin} position-y={PIVOT}>
          <group position-y={-PIVOT}>
            <VrmBody
              look={look}
              seed={k * 7 + ch}
              headY={HEAD_Y}
              pose={place}
              ik={ik}
              onReady={onReady}
              face={() => faceOf(view.current.sim.f[k].st)}
              lowDetail={!high}
              attach={wear.attach}
              head={wear.head}
              fallback={<Silhouette color={who.color} />}
            />
          </group>
        </group>
      </group>
      {ribbons.map((r, i) => (
        <mesh key={i} geometry={r.geo} frustumCulled={false} castShadow={shadows}>
          <meshStandardMaterial color={streamers[i].color} roughness={0.85} side={THREE.DoubleSide} />
        </mesh>
      ))}
      <mesh ref={trailMesh} geometry={trail.geo} material={trailMat} frustumCulled={false} visible={false} />
    </>
  );
});
