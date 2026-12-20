import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { collectShadowState } from "./shadowOnChange";

function snap(scene: THREE.Object3D) {
  scene.updateMatrixWorld(true);
  const out: number[] = [];
  const ok = collectShadowState(scene, out);
  return { ok, out: [...out] };
}

function table() {
  const scene = new THREE.Scene();
  const lamp = new THREE.PointLight();
  lamp.castShadow = true;
  lamp.position.set(0, 3, 0);
  const card = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  card.castShadow = true;
  const decor = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  scene.add(lamp, card, decor);
  return { scene, lamp, card, decor };
}

describe("collectShadowState", () => {
  it("is stable while nothing moves", () => {
    const { scene } = table();
    expect(snap(scene)).toEqual(snap(scene));
  });

  it("changes when a caster moves, hides, or swaps material", () => {
    const { scene, card } = table();
    const a = snap(scene);
    card.position.x = 0.5;
    const b = snap(scene);
    expect(b.out).not.toEqual(a.out);
    card.visible = false;
    expect(snap(scene).out).not.toEqual(b.out);
    card.visible = true;
    card.material = new THREE.MeshStandardMaterial();
    expect(snap(scene).out).not.toEqual(b.out);
  });

  it("changes when a shadow light moves, but not for non-casters", () => {
    const { scene, lamp, decor } = table();
    const a = snap(scene);
    decor.position.y = 2;
    expect(snap(scene).out).toEqual(a.out);
    lamp.position.x = 1;
    expect(snap(scene).out).not.toEqual(a.out);
  });

  it("follows a parent's transform", () => {
    const { scene, card } = table();
    const group = new THREE.Group();
    scene.add(group);
    group.add(card);
    const a = snap(scene);
    group.rotation.y = 1;
    expect(snap(scene).out).not.toEqual(a.out);
  });

  it("tracks instanced matrices", () => {
    const { scene } = table();
    const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 3);
    inst.castShadow = true;
    scene.add(inst);
    const a = snap(scene);
    inst.setMatrixAt(1, new THREE.Matrix4().makeTranslation(1, 0, 0));
    inst.instanceMatrix.needsUpdate = true;
    expect(snap(scene).out).not.toEqual(a.out);
  });

  it("gives up (always redraw) on skinned or custom-depth casters", () => {
    const { scene } = table();
    const skinned = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    skinned.castShadow = true;
    scene.add(skinned);
    expect(snap(scene).ok).toBe(false);
    skinned.castShadow = false;
    expect(snap(scene).ok).toBe(true);
    const wavy = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    wavy.castShadow = true;
    wavy.customDepthMaterial = new THREE.MeshDepthMaterial();
    scene.add(wavy);
    expect(snap(scene).ok).toBe(false);
  });
});
