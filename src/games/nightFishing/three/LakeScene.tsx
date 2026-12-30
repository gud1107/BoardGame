"use client";

import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { applyCameraKick } from "@/games/shared/impact";
import { fastShaders } from "@/games/shared/three/glSetup";
import { leanOf, rodView, type RodView } from "../angler";
import { LAKE_R, SEAT_COLORS, SEAT_R, SEAT_SYMBOLS, seatPos, type Pt, type SpeciesId } from "../data";
import { lordOut, schoolsAt, type FishingState, type Seat } from "../engine";
import type { StageProps } from "../stage";
import { makeFish, swim } from "./fish";
import { angler as anglerGeo, bank, glowTexture, LANTERN, lilyPads, nameTexture, platform, ridge } from "./shore";
import { LIGHTS, SPOTS, Water } from "./water";

/**
 * 밤낚시 대물 대회 3D lake (rulebook §8). Display only: it reads the engine
 * state, my `Angler` and the others' live fights every frame and draws them.
 * One `World` object owns everything that moves, so React never touches it.
 */

export interface LakeSceneProps extends StageProps {
  high: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);
const A = new THREE.Vector3();
const B = new THREE.Vector3();
const C = new THREE.Vector3();
const D = new THREE.Vector3();
const Q = new THREE.Quaternion();
const M = new THREE.Matrix4();
const S = new THREE.Vector3();

/** A bending rod: short cylinders along a curve, thinner towards the tip. */
class Rod {
  readonly mesh: THREE.InstancedMesh;
  constructor(
    private readonly n: number,
    private readonly thick: number,
    color: string,
  ) {
    this.mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 7), new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.2, emissive: color, emissiveIntensity: 0.25 }), n);
    this.mesh.frustumCulled = false;
  }
  /** Quadratic curve butt → mid → tip. */
  pose(butt: THREE.Vector3, mid: THREE.Vector3, tip: THREE.Vector3) {
    const at = (u: number, out: THREE.Vector3) => out.set(0, 0, 0).addScaledVector(butt, (1 - u) * (1 - u)).addScaledVector(mid, 2 * u * (1 - u)).addScaledVector(tip, u * u);
    for (let i = 0; i < this.n; i++) {
      at(i / this.n, A);
      at((i + 1) / this.n, B);
      const len = A.distanceTo(B) || 0.001;
      Q.setFromUnitVectors(UP, C.copy(B).sub(A).divideScalar(len));
      const r = this.thick * (1 - (0.82 * i) / this.n);
      this.mesh.setMatrixAt(i, M.compose(A.add(B).multiplyScalar(0.5), Q, S.set(r, len * 1.03, r)));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

const LINE_N = 14;
class Twine {
  readonly line: THREE.Line;
  private readonly pos = new Float32Array(LINE_N * 3);
  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: "#e8f4ff", transparent: true, opacity: 0.55, depthWrite: false }));
    this.line.frustumCulled = false;
  }
  pose(a: THREE.Vector3, b: THREE.Vector3, sag: number, hot: boolean) {
    for (let i = 0; i < LINE_N; i++) {
      const u = i / (LINE_N - 1);
      this.pos[i * 3] = a.x + (b.x - a.x) * u;
      this.pos[i * 3 + 1] = Math.max(0.03, a.y + (b.y - a.y) * u - Math.sin(u * Math.PI) * sag);
      this.pos[i * 3 + 2] = a.z + (b.z - a.z) * u;
    }
    this.line.geometry.getAttribute("position").needsUpdate = true;
    (this.line.material as THREE.LineBasicMaterial).color.set(hot ? "#ff6b81" : "#e8f4ff");
  }
  dispose() {
    this.line.geometry.dispose();
    (this.line.material as THREE.Material).dispose();
  }
}

interface SeatKit {
  home: Pt;
  root: THREE.Group;
  person: THREE.Mesh;
  tag: THREE.Sprite;
  rod: Rod;
  twine: Twine;
  float: THREE.Group;
  glow: THREE.Sprite;
  color: THREE.Color;
  fish: THREE.Mesh | null;
  fishKey: string;
  jumpAt: number;
  wasJump: boolean;
  wasPhase: RodView["phase"];
  wake: number;
  bend: number;
}

interface Flying {
  mesh: THREE.Object3D;
  from: THREE.Vector3;
  to: THREE.Vector3;
  born: number;
  mine: boolean;
}

const DROPS = 80;
class Spray {
  readonly mesh: THREE.InstancedMesh;
  private readonly p = Array.from({ length: DROPS }, () => ({ x: 0, y: -9, z: 0, vx: 0, vy: 0, vz: 0, life: 0 }));
  private next = 0;
  constructor() {
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.055, 6, 5), new THREE.MeshBasicMaterial({ color: "#d9f1ff", transparent: true, opacity: 0.85 }), DROPS);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }
  burst(x: number, z: number, n: number, v: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283;
      const u = 0.3 + Math.random() * 0.7;
      Object.assign(this.p[this.next++ % DROPS], { x, y: 0.05, z, vx: Math.cos(a) * v * 0.4 * u, vz: Math.sin(a) * v * 0.4 * u, vy: v * u, life: 1 });
    }
  }
  step(dt: number) {
    let any = false;
    this.p.forEach((d, i) => {
      if (d.life > 0) {
        any = true;
        d.vy -= 9.5 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.z += d.vz * dt;
        if (d.y < 0) d.life = 0;
      }
      const s = d.life > 0 ? 1 : 0;
      this.mesh.setMatrixAt(i, M.makeScale(s, s, s).setPosition(d.x, d.y, d.z));
    });
    this.mesh.visible = any;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

const NIGHT = { low: new THREE.Color("#24507a"), high: new THREE.Color("#050b1a"), hill: new THREE.Color("#0d2236"), hill2: new THREE.Color("#17395a") };
const DAWN = { low: new THREE.Color("#d9825f"), high: new THREE.Color("#2b4675"), hill: new THREE.Color("#2a3148"), hill2: new THREE.Color("#5a4c62") };
const LAMP = new THREE.Color("#ffc36b");
const WARM = new THREE.Color();
const easeOut = (u: number) => 1 - (1 - u) * (1 - u);

class World {
  readonly root = new THREE.Group();
  readonly water = new Water();
  private readonly glowMap = glowTexture();
  private readonly seats: SeatKit[] = [];
  private readonly spray = new Spray();
  private readonly bubbles: THREE.InstancedMesh;
  private readonly marker = new THREE.Group();
  private readonly markerMat = new THREE.MeshBasicMaterial({ color: "#fde68a", transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  private readonly lord = new THREE.Group();
  private readonly beam: THREE.Mesh;
  private beamAt = -1e9;
  private readonly sky: THREE.ShaderMaterial;
  private readonly hills: THREE.MeshBasicMaterial[] = [];
  private readonly mist: THREE.Sprite[] = [];
  private readonly flies: THREE.Points;
  private readonly moon = new THREE.Group();
  private readonly solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  private readonly own: { dispose(): void }[] = [];
  private flying: Flying[] = [];
  private logSeen: number;
  private rippleAt = 0;
  readonly rig = { p: new THREE.Vector3(), l: new THREE.Vector3(), fov: 50, init: false };

  constructor(
    s: FishingState,
    private readonly viewer: Seat,
    names: Record<Seat, string>,
    high: boolean,
  ) {
    this.logSeen = s.nextLog;
    const add = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const mesh = new THREE.Mesh(g, m);
      this.root.add(mesh);
      this.own.push(g);
      return mesh;
    };
    this.own.push(this.water, this.glowMap, this.solid, this.spray, this.markerMat);
    this.root.add(this.water.mesh, this.spray.mesh);
    add(bank(s.playerCount, high), this.solid);
    add(lilyPads(s.lilies), this.solid);

    // sky dome, stars, moon (in front of whoever is watching)
    this.sky = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { uLow: { value: new THREE.Color() }, uHigh: { value: new THREE.Color() } },
      vertexShader: "varying vec3 v; void main(){ v = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: "varying vec3 v; uniform vec3 uLow,uHigh; void main(){ float h = normalize(v).y; gl_FragColor = vec4(mix(uLow,uHigh,smoothstep(0.0,0.5,h)),1.0);\n#include <colorspace_fragment>\n}",
    });
    this.own.push(this.sky);
    add(new THREE.SphereGeometry(95, 24, 14), this.sky).renderOrder = -3;
    [
      [70, 5, 13, 3],
      [52, 2.4, 7.5, 8],
    ].forEach(([r, b, a, seed]) => {
      const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
      this.hills.push(m);
      this.own.push(m);
      add(ridge(r, b, a, seed), m);
    });
    const starPos: number[] = [];
    for (let i = 0; i < (high ? 420 : 240); i++) {
      const a = Math.random() * 6.283;
      const y = 0.16 + Math.random() * 0.84;
      const r = Math.sqrt(1 - y * y);
      starPos.push(Math.sin(a) * r * 90, y * 90, Math.cos(a) * r * 90);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({ color: "#dce9ff", size: 1.7, sizeAttenuation: false, transparent: true, opacity: 0.85, depthWrite: false });
    this.root.add(new THREE.Points(starGeo, starMat));
    this.own.push(starGeo, starMat);

    const home = seatPos(Math.max(0, viewer), s.playerCount);
    const dir = Math.atan2(-home.x, -home.z) + 0.2;
    const md = new THREE.Vector3(Math.sin(dir), 0.26, Math.cos(dir)).normalize();
    (this.water.mat.uniforms.uMoonDir.value as THREE.Vector3).copy(md);
    const moonMat = new THREE.MeshBasicMaterial({ color: "#fff4d6", toneMapped: false });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(3.6, 32), moonMat);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowMap, color: "#ffe9b0", transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.setScalar(26);
    this.moon.add(disc, halo);
    this.moon.position.copy(md).multiplyScalar(82);
    this.moon.lookAt(0, 0, 0);
    this.root.add(this.moon);
    this.own.push(disc.geometry, moonMat, halo.material);

    // mist and fireflies
    for (let i = 0; i < (high ? 12 : 7); i++) {
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowMap, color: "#c9d9e6", transparent: true, opacity: 0, depthWrite: false }));
      const a = (i / 12) * 6.283 * 1.7;
      m.position.set(Math.sin(a) * (4 + (i % 4) * 3), 0.7, Math.cos(a) * (4 + (i % 4) * 3));
      m.scale.set(13, 2.6, 1);
      this.mist.push(m);
      this.root.add(m);
      this.own.push(m.material);
    }
    const flyGeo = new THREE.BufferGeometry();
    flyGeo.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(34 * 3), 3));
    const flyMat = new THREE.PointsMaterial({ map: this.glowMap, color: "#d9ff7a", size: 0.42, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.flies = new THREE.Points(flyGeo, flyMat);
    this.flies.frustumCulled = false;
    this.root.add(this.flies);
    this.own.push(flyGeo, flyMat);

    this.bubbles = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 7, 6), new THREE.MeshBasicMaterial({ color: "#b6fff0", transparent: true, opacity: 0.75, depthWrite: false }), 14 * SPOTS);
    this.bubbles.frustumCulled = false;
    this.root.add(this.bubbles);
    this.own.push(this.bubbles.geometry, this.bubbles.material as THREE.Material);

    // where my cast will land
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.8, 32).rotateX(-Math.PI / 2), this.markerMat);
    const pin = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.62, 4).rotateX(Math.PI).translate(0, 1.05, 0), this.markerMat);
    this.marker.add(ring, pin);
    this.marker.renderOrder = 5;
    this.root.add(this.marker);
    this.own.push(ring.geometry, pin.geometry);

    // the lord's back and two eyes just under the surface
    const back = makeFish("lord", 1300);
    back.scale.setScalar(5.2);
    back.position.y = -0.5;
    this.lord.add(back);
    for (const z of [-0.34, 0.34]) {
      const e = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowMap, color: "#ffd23f", transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      e.position.set(2, 0.2, z);
      e.scale.setScalar(0.9);
      this.lord.add(e);
      this.own.push(e.material);
    }
    this.lord.visible = false;
    this.root.add(this.lord);

    this.beam = add(new THREE.CylinderGeometry(0.9, 0.08, 1, 18, 1, true).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: "#fff7cf", transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.beam.visible = false;
    this.own.push(this.beam.material as THREE.Material);

    const deck = platform();
    this.own.push(deck);
    const lampMat = new THREE.MeshBasicMaterial({ color: "#ffe2a8", toneMapped: false });
    const lampGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.25, 10);
    const stickGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.62, 8).translate(0, 0.31, 0);
    const bodyGeo = new THREE.SphereGeometry(0.13, 12, 9).scale(1, 1.6, 1);
    const tipGeo = new THREE.CapsuleGeometry(0.07, 0.2, 4, 10).translate(0, 0.72, 0);
    const stickMat = new THREE.MeshStandardMaterial({ color: "#fb4d6d", roughness: 0.4, emissive: "#fb4d6d", emissiveIntensity: 0.55 });
    const bodyMat = new THREE.MeshStandardMaterial({ color: "#f8fafc", roughness: 0.4, emissive: "#f8fafc", emissiveIntensity: 0.25 });
    this.own.push(lampMat, lampGeo, stickGeo, bodyGeo, tipGeo, stickMat, bodyMat);
    for (let i = 0; i < s.playerCount; i++) {
      const color = SEAT_COLORS[i % 6];
      const h = seatPos(i, s.playerCount);
      const root = new THREE.Group();
      // −z of the kit points at the middle of the lake
      root.position.set(h.x * 1.02, 0, h.z * 1.02);
      root.rotation.y = Math.atan2(h.x, h.z);
      const person = new THREE.Mesh(anglerGeo(color), this.solid);
      person.visible = i !== viewer;
      const lamp = new THREE.Mesh(lampGeo, lampMat);
      lamp.position.copy(LANTERN);
      const lg = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowMap, color: "#ffb347", transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
      lg.position.copy(LANTERN);
      lg.scale.setScalar(i === viewer ? 1.1 : 2.6);
      const map = nameTexture(SEAT_SYMBOLS[i % 6], names[i] ?? `${i + 1}번`, color);
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
      tag.position.set(0, 3.25, 0.4);
      tag.scale.set(3.6, 0.75, 1);
      tag.visible = i !== viewer;
      root.add(new THREE.Mesh(deck, this.solid), person, lamp, lg, tag);
      const float = new THREE.Group();
      const tipMat = new THREE.MeshBasicMaterial({ color, toneMapped: false });
      float.add(new THREE.Mesh(stickGeo, stickMat), new THREE.Mesh(bodyGeo, bodyMat), new THREE.Mesh(tipGeo, tipMat));
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowMap, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      const rod = new Rod(i === viewer ? 16 : 6, i === viewer ? 0.021 : 0.045, i === viewer ? "#c9a24e" : "#b98b4a");
      const twine = new Twine();
      this.root.add(root, float, glow, rod.mesh, twine.line);
      this.own.push(person.geometry, lg.material, map, tag.material, tipMat, glow.material, rod, twine);
      this.seats.push({ home: h, root, person, tag, rod, twine, float, glow, color: new THREE.Color(color), fish: null, fishKey: "", jumpAt: -1e9, wasJump: false, wasPhase: "idle", wake: 0, bend: 0 });
    }
  }

  dispose() {
    for (const o of this.own) o.dispose();
  }

  private readLog(s: FishingState, now: number) {
    for (const e of s.log) {
      if (e.id < this.logSeen) continue;
      const kit = this.seats[e.seat];
      if (e.kind === "land" && kit) {
        const mine = e.seat === this.viewer;
        const mesh = makeFish(e.species as SpeciesId, e.mm ?? 200);
        if (mine) mesh.scale.setScalar(Math.min(1.5, mesh.scale.x)); // it flies right at my face
        const from = new THREE.Vector3(kit.home.x * 0.8, 0, kit.home.z * 0.8);
        this.root.add(mesh);
        this.flying.push({ mesh, from, to: new THREE.Vector3(kit.home.x, mine ? 2.1 : 2.4, kit.home.z), born: now, mine });
        this.spray.burst(from.x, from.z, 26, 5);
        this.water.ripple(from.x, from.z, 1);
      } else if (e.kind === "flash" && kit && e.target !== undefined) {
        const l = s.lines[e.target];
        const to = l.phase === "idle" ? seatPos(e.target, s.playerCount) : l;
        A.set(kit.home.x, 1.9, kit.home.z);
        B.set(to.x, 0.2, to.z);
        const len = A.distanceTo(B);
        this.beam.position.copy(A);
        this.beam.quaternion.setFromUnitVectors(UP, B.sub(A).normalize());
        this.beam.scale.set(1.6, len, 1.6);
        this.beamAt = now;
        this.water.ripple(to.x, to.z, 0.8);
      }
    }
    this.logSeen = s.nextLog;
  }

  frame(p: LakeSceneProps, cam: THREE.PerspectiveCamera, size: { width: number; height: number }, dtRaw: number) {
    const now = performance.now();
    const dt = Math.min(dtRaw, 0.05);
    const s = p.state;
    const t = p.clock();
    const { water } = this;
    this.readLog(s, now);
    water.step(dt);
    swim.value = (now / 85) % (Math.PI * 2);
    this.spray.step(dt);

    // the night wears on
    const k = THREE.MathUtils.smoothstep(t / s.length, 0.72, 1.02);
    const low = (this.sky.uniforms.uLow.value as THREE.Color).copy(NIGHT.low).lerp(DAWN.low, k);
    const high = (this.sky.uniforms.uHigh.value as THREE.Color).copy(NIGHT.high).lerp(DAWN.high, k);
    (water.mat.uniforms.uLow.value as THREE.Color).copy(low);
    (water.mat.uniforms.uHigh.value as THREE.Color).copy(high);
    this.hills[0].color.copy(NIGHT.hill2).lerp(DAWN.hill2, k);
    this.hills[1].color.copy(NIGHT.hill).lerp(DAWN.hill, k);
    this.mist.forEach((m, i) => {
      m.material.opacity = (0.05 + k * 0.17) * (0.8 + 0.2 * Math.sin(now / 2600 + i));
      m.position.x += Math.sin(now / 5200 + i * 2) * dt * 0.18;
    });
    const fp = this.flies.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < fp.count; i++) {
      const a = i * 2.4 + Math.sin(now / 4000 + i) * 0.06;
      const r = 13.6 + (i % 5) * 0.9;
      const on = Math.sin(now / 700 + i * 1.7) > -0.2;
      fp.setXYZ(i, Math.sin(a) * r + Math.sin(now / 900 + i) * 0.4, on ? 0.9 + (i % 4) * 0.45 + Math.sin(now / 1100 + i * 3) * 0.3 : -5, Math.cos(a) * r);
    }
    fp.needsUpdate = true;

    // schools and the lord
    const spots = schoolsAt(s, t).slice(0, SPOTS - 1);
    const lord = lordOut(s, t);
    for (let i = 0; i < SPOTS; i++) {
      const o = i < spots.length ? spots[i] : null;
      if (i === SPOTS - 1 && lord) water.spot(i, s.lord.x, s.lord.z, 0.9 + 0.25 * Math.sin(now / 240), true);
      else if (o) water.spot(i, o.x, o.z, Math.min(1, (t - o.from) / 900, (o.until - t) / 1500), false);
      else water.spot(i, 0, 0, 0, false);
      const at = i === SPOTS - 1 && lord ? s.lord : o;
      for (let j = 0; j < 14; j++) {
        const u = (now / 1300 + j * 0.37) % 1;
        const a = j * 2.4 + i;
        const r = 0.3 + (j % 5) * 0.38;
        const sc = at ? (0.5 + (j % 3) * 0.4) * Math.sin(u * Math.PI) : 0;
        this.bubbles.setMatrixAt(i * 14 + j, M.makeScale(sc, sc, sc).setPosition(at ? at.x + Math.cos(a) * r : 0, 0.02 + u * 0.5, at ? at.z + Math.sin(a) * r : 0));
      }
    }
    this.bubbles.instanceMatrix.needsUpdate = true;
    this.lord.visible = lord;
    if (lord) {
      const a = now / 1900;
      this.lord.position.set(s.lord.x + Math.cos(a) * 1.1, 0.05 + Math.sin(now / 900) * 0.12, s.lord.z + Math.sin(a) * 1.1);
      this.lord.rotation.y = -a - Math.PI / 2;
    }
    if (now - this.rippleAt > 420) {
      this.rippleAt = now;
      const o = lord && Math.random() < 0.5 ? s.lord : spots[Math.floor(Math.random() * spots.length)];
      if (o) water.ripple(o.x + (Math.random() - 0.5) * 2, o.z + (Math.random() - 0.5) * 2, lord ? 0.7 : 0.35);
    }

    // everybody's line
    for (let i = 0; i < SEAT_COLORS.length; i++) {
      const kit = this.seats[i];
      if (!kit) {
        water.light(i, 0, 0, 0, 0, LAMP);
        water.light(i + 6, 0, 0, 0, 0, LAMP);
        continue;
      }
      water.light(i + 6, kit.home.x * 0.99, 2.1, kit.home.z * 0.99, 0.5, WARM.copy(LAMP));
      const v = rodView(s, i, t, p.live.current[i] ?? null, i === this.viewer ? p.angler : null);
      this.drawLine(kit, i, v, p, cam, size, now, dt);
    }

    // where I'm about to throw
    const an = p.angler;
    const aiming = (an.mode === "idle" || an.mode === "charge") && !!an.target && s.phase === "night";
    this.marker.visible = aiming;
    if (aiming && an.target) {
      const g = an.mode === "charge" ? 1.15 : 1;
      this.marker.position.set(an.target.x, 0.09, an.target.z);
      this.marker.scale.setScalar(g + Math.sin(now / 170) * 0.06);
      this.marker.children[1].position.y = Math.sin(now / 220) * 0.12;
      const hit = spots.some((o) => Math.hypot(o.x - an.target!.x, o.z - an.target!.z) <= 2.1);
      this.markerMat.color.set(hit ? "#5eead4" : "#fde68a");
    }

    const b = (now - this.beamAt) / 1300;
    this.beam.visible = b < 1;
    if (b < 1) (this.beam.material as THREE.MeshBasicMaterial).opacity = 0.5 * (1 - b) * (b < 0.35 && Math.floor(now / 60) % 2 ? 0.5 : 1);

    this.flying = this.flying.filter((f) => {
      const u = (now - f.born) / 1050;
      if (u >= 1) {
        this.root.remove(f.mesh);
        return false;
      }
      f.mesh.position.lerpVectors(f.from, f.to, easeOut(u));
      f.mesh.position.y += Math.sin(u * Math.PI) * 1.5;
      f.mesh.rotation.set(Math.sin(now / 60) * 0.3, now / 260, 1.1 - u * 1.4);
      return true;
    });
    this.moveCamera(p, cam, size, dt);
  }

  private drawLine(kit: SeatKit, seat: Seat, v: RodView, p: LakeSceneProps, cam: THREE.PerspectiveCamera, size: { width: number; height: number }, now: number, dt: number) {
    const mine = seat === this.viewer;
    const { float, glow, water } = { float: kit.float, glow: kit.glow, water: this.water };
    const an = p.angler;
    const out = v.phase !== "idle";
    kit.twine.line.visible = out;

    // float or fish
    const end = D.set(v.p.x, 0, v.p.z);
    // next to my own float the others' stay small, so there is no doubt which one to watch
    const busy = !mine && (an.mode === "wait" || an.mode === "bare" || an.mode === "struck");
    const scale = mine ? 1.25 : busy ? 0.95 : 1.5;
    float.visible = v.phase === "wait" || v.phase === "fly";
    let shine = 0;
    if (v.phase === "fly") {
      const u = v.fly;
      end.set(kit.home.x + (v.p.x - kit.home.x) * u, 2.2 * (1 - u) + Math.sin(u * Math.PI) * 3.4, kit.home.z + (v.p.z - kit.home.z) * u);
      float.position.copy(end);
      float.rotation.set(0, 0, u * 9);
      shine = 1;
    } else if (v.phase === "wait") {
      const q = v.pose;
      // sideways as the angler sees it
      const a = Math.atan2(v.p.x - kit.home.x, v.p.z - kit.home.z) - Math.PI / 2;
      end.set(v.p.x + Math.sin(a) * q.dx, q.y * 0.62 * scale - 0.06, v.p.z + Math.cos(a) * q.dx);
      float.position.copy(end);
      float.rotation.set(0, a - Math.PI / 2, 0);
      float.rotateZ(-q.tilt);
      shine = Math.max(0.12, Math.min(1, 1 + q.y * 0.8));
      if (q.stir > 0.15 && now - kit.wake > 260) {
        kit.wake = now;
        water.ripple(end.x, end.z, q.stir * (mine ? 0.9 : 0.6));
      }
      if (kit.wasPhase !== "wait") {
        this.spray.burst(end.x, end.z, 9, 2.6);
        water.ripple(end.x, end.z, 0.9);
      }
    }
    float.scale.setScalar(scale);
    glow.visible = float.visible;
    glow.position.set(end.x, end.y + 0.72 * scale, end.z);
    glow.scale.setScalar((mine ? 1.7 : 2.3) * (0.92 + Math.sin(now / 420 + seat) * 0.08) * shine);
    water.light(seat, end.x, Math.max(0.15, end.y + 0.7), end.z, out && v.phase !== "fight" ? shine * 0.95 : 0, kit.color);

    // the fish at the end of a tight line
    const l = p.state.lines[seat];
    if (l.phase === "fight") {
      const key = `${seat}:${p.state.casts[seat]}`;
      if (kit.fishKey !== key) {
        if (kit.fish) this.root.remove(kit.fish);
        kit.fish = makeFish(l.species, l.mm);
        kit.fishKey = key;
        this.root.add(kit.fish);
        this.spray.burst(v.p.x, v.p.z, 14, 3.2);
        water.ripple(v.p.x, v.p.z, 1);
      }
      if (v.jump && !kit.wasJump) {
        kit.jumpAt = now;
        this.spray.burst(v.p.x, v.p.z, 30, 5.5);
      }
      const u = (now - kit.jumpAt) / 900;
      const up = u < 1 ? Math.sin(u * Math.PI) * 1.9 : 0;
      if (u < 1 && u + (dt * 1000) / 900 >= 1) this.spray.burst(v.p.x, v.p.z, 24, 4);
      const fish = kit.fish!;
      const a = Math.atan2(v.p.x - kit.home.x, v.p.z - kit.home.z);
      // hooked by the mouth: the head points up the line, the body swings and rolls to show its side
      const swing = Math.sin(now / 420 + seat) * 0.75;
      const boot = l.species === "boot";
      fish.position.set(v.p.x, up > 0 ? up : -0.1 + Math.sin(now / 130) * 0.05, v.p.z);
      fish.rotation.set(up > 0 ? 0.3 : boot ? 0 : Math.sin(now / 420 + seat + 0.8) * 0.75, a + Math.PI / 2 + (boot ? 0 : swing), up > 0 ? 1.1 - u * 2.2 : 0.14, "YXZ");
      end.set(0.5, 0, 0).multiplyScalar(fish.scale.x).applyEuler(fish.rotation).add(fish.position);
      if (now - kit.wake > 210) {
        kit.wake = now;
        water.ripple(v.p.x, v.p.z, 0.45 + v.tension * 0.5);
      }
    } else if (kit.fish) {
      this.root.remove(kit.fish);
      kit.fish = null;
      kit.fishKey = "";
    }
    kit.wasJump = v.jump;
    kit.wasPhase = v.phase;

    // rod
    const want = v.phase === "fight" ? 0.25 + Math.min(1.1, v.tension) * 0.75 : v.phase === "wait" ? 0.08 : 0.03;
    kit.bend += (want + (mine ? an.jerk * 0.3 : 0) - kit.bend) * Math.min(1, dt * 9);
    const butt = new THREE.Vector3();
    const mid = new THREE.Vector3();
    const tip = new THREE.Vector3();
    if (mine) {
      // held in front of the eyes: camera space, then out into the world
      const wide = Math.min(1.2, size.width / Math.max(1, size.height));
      const lean = an.mode === "fight" ? leanOf() * 0.42 : 0;
      this.leanNow += (lean - this.leanNow) * Math.min(1, dt * 7);
      const back = an.mode === "charge" ? an.power * 0.5 : an.mode === "fly" ? Math.max(0, 0.3 - v.fly) : 0;
      butt.set(0.6 * wide, -0.72, -1.15);
      tip.set((0.52 + this.leanNow) * wide, 0.34 + back * 0.5 + an.jerk * 0.4 - kit.bend * 0.34, -2.9 + back * 1.5 + kit.bend * 0.2);
      mid.set((0.58 + this.leanNow * 0.35) * wide, 0.1 + back * 0.4 + an.jerk * 0.3 + kit.bend * 0.26, -2.0 + back * 0.5);
      for (const q of [butt, mid, tip]) q.applyMatrix4(cam.matrixWorld);
    } else {
      const inward = C.set(-kit.home.x, 0, -kit.home.z).normalize();
      butt.set(kit.home.x, 1.36, kit.home.z).addScaledVector(inward, 0.1);
      tip.copy(butt).addScaledVector(inward, 3 - kit.bend * 0.5);
      tip.y += 1.7 - kit.bend * 1.5;
      mid.copy(butt).addScaledVector(inward, 1.5);
      mid.y += 1.15 + kit.bend * 0.35;
      if (out && v.phase !== "fly") tip.addScaledVector(C.set(v.p.x - tip.x, 0, v.p.z - tip.z).normalize(), kit.bend * 0.7);
    }
    kit.rod.pose(butt, mid, tip);
    if (v.phase === "wait") end.y += 0.1;
    if (out) kit.twine.pose(tip, end, v.phase === "fight" ? Math.max(0, 0.7 - v.tension) * 1.1 : v.phase === "fly" ? 0.2 : 0.5, v.tension > 0.92 && v.phase === "fight");
  }
  private leanNow = 0;

  private moveCamera(p: LakeSceneProps, cam: THREE.PerspectiveCamera, size: { width: number; height: number }, dt: number) {
    const an = p.angler;
    const s = p.state;
    const aspect = size.width / Math.max(1, size.height);
    const tall = aspect < 1;
    const r = this.rig;
    const want = A;
    const look = B;
    let fov = tall ? 58 : 46;
    if (this.viewer < 0 || an.mode === "watch") {
      const a = performance.now() / 24000;
      want.set(Math.sin(a) * 21, 9, Math.cos(a) * 21);
      look.set(0, 0, 0);
    } else {
      const h = seatPos(this.viewer, s.playerCount);
      const len = SEAT_R;
      const f = an.mode === "fight" ? an.fight : null;
      const v = rodView(s, this.viewer, p.clock(), null, an);
      if (f || an.mode === "wait" || an.mode === "bare" || an.mode === "struck") {
        const d = Math.hypot(v.p.x - h.x, v.p.z - h.z) || 1;
        const keep = f ? 8.5 : tall ? 5.6 : 5;
        const go = Math.max(0, d - keep) / d;
        want.set(h.x + (v.p.x - h.x) * go, f ? 3.1 : 1.95, h.z + (v.p.z - h.z) * go);
        look.set(v.p.x, f ? 0.7 : 0.85, v.p.z);
        fov = f ? (tall ? 56 : 46) : tall ? 50 : 40;
      } else {
        // over the water from my own deck, turning with the aim
        const tg = an.target ?? { x: 0, z: 0 };
        want.set((h.x / len) * 16.2, 4.3, (h.z / len) * 16.2);
        look.set(tg.x * 0.45, 0.4, tg.z * 0.45);
        fov = tall ? 62 : 50;
      }
    }
    const k = r.init ? 1 - Math.exp(-dt * 4.2) : 1;
    r.init = true;
    r.p.lerp(want, k);
    r.l.lerp(look, k);
    r.fov += (fov - r.fov) * k;
    cam.position.copy(r.p);
    cam.lookAt(r.l);
    if (Math.abs(cam.fov - r.fov) > 0.02) {
      cam.fov = r.fov;
      cam.updateProjectionMatrix();
    }
    applyCameraKick(cam, 0.1);
    cam.updateMatrixWorld();
  }
}

function Actors(props: LakeSceneProps) {
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const { state, viewer, names, high } = props;
  const roster = Array.from({ length: state.playerCount }, (_, i) => names[i] ?? "").join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new lake only for a new game, seat, roster or detail
  const world = useMemo(() => new World(state, viewer, names, high), [state.seed, state.playerCount, viewer, roster, high]);
  useEffect(() => {
    scene.add(world.root);
    return () => {
      scene.remove(world.root);
      world.dispose();
    };
  }, [scene, world]);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  useFrame(({ size }, dt) => {
    world.frame(latest.current, camera as THREE.PerspectiveCamera, size, dt);
  });
  return null;
}

export default function LakeScene(props: LakeSceneProps) {
  const { high, viewer, state } = props;
  const home = seatPos(Math.max(0, viewer), state.playerCount);
  return (
    <Canvas onCreated={fastShaders} dpr={high ? [1, 1.75] : [1, 1.3]} gl={{ antialias: true, powerPreference: "high-performance" }} camera={{ fov: 50, position: [home.x * 1.07, 4.3, home.z * 1.07], near: 0.1, far: 220 }} style={{ touchAction: "none" }}>
      <color attach="background" args={["#07111f"]} />
      <hemisphereLight args={["#a9c6ee", "#2a3d33", 1.9]} />
      <directionalLight position={[-home.x * 1.2, 16, -home.z * 1.2]} intensity={1.5} color="#dbe7ff" />
      {/* my own lantern */}
      <pointLight position={[home.x * 1.02, 3, home.z * 1.02]} intensity={20} distance={LAKE_R} color="#ffb45e" />
      <Actors {...props} />
    </Canvas>
  );
}
export { LIGHTS };
