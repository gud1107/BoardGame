import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { applyCameraKick, hitStop, hitStopScale, impactLayers, kickCamera } from "./impact";

describe("impact kit", () => {
  it("impactLayers shifts every layer by `at` and scales its level", () => {
    const base = impactLayers("thump", 0.8);
    const late = impactLayers("thump", 0.8, 0.5, 0.5);
    expect(late).toHaveLength(base.length);
    late.forEach((l, i) => {
      const b = base[i];
      expect((l.at ?? 0) - (b.at ?? 0)).toBeCloseTo(0.5);
      if (!("inst" in l) && !("inst" in b)) expect(l.peak).toBeCloseTo(b.peak * 0.5);
    });
  });

  it("every kind builds a non-empty recipe at both ends of the power range", () => {
    for (const k of ["thump", "smash", "clack", "splat", "slash", "crack", "boom", "shot", "crit", "tick", "rumble"] as const) {
      expect(impactLayers(k, 0).length).toBeGreaterThan(0);
      expect(impactLayers(k, 1).length).toBeGreaterThan(0);
    }
  });

  it("camera kick moves the camera, then hands it back untouched (no drift)", () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    const home = new THREE.Vector3(3, 4, 5);
    // a scene that does NOT re-place its camera every frame — the worst case for drift
    cam.position.copy(home);
    cam.lookAt(0, 0, 0);
    const q = cam.quaternion.clone();
    kickCamera(1, 300);
    const t0 = performance.now();
    let moved = 0;
    for (let f = 0; f <= 30; f++) {
      applyCameraKick(cam, 0.35, t0 + f * 16);
      moved = Math.max(moved, cam.position.distanceTo(home));
    }
    expect(moved).toBeGreaterThan(0.01);
    applyCameraKick(cam, 0.35, t0 + 1000);
    expect(cam.position.distanceTo(home)).toBeLessThan(1e-9);
    expect(cam.quaternion.angleTo(q)).toBeLessThan(1e-6);
    expect(cam.zoom).toBeCloseTo(1, 9);
    vi.useRealTimers();
  });

  it("hit-stop slows time only for its window", () => {
    hitStop(70, 0.1);
    const now = performance.now();
    expect(hitStopScale(now + 10)).toBeCloseTo(0.1);
    expect(hitStopScale(now + 200)).toBe(1);
  });
});
