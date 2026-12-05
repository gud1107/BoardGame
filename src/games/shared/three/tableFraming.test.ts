import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { fitTableCamera, fpvFov } from "./tableFraming";

const seatRFor = (n: number) => 2.35 + Math.max(0, n - 4) * 0.28;

/** Screen-space (NDC) position of a world point through the fitted shot. */
function project(shot: ReturnType<typeof fitTableCamera>, aspect: number, p: THREE.Vector3) {
  const cam = new THREE.PerspectiveCamera(shot.fov, aspect, 0.05, 200);
  cam.position.copy(shot.position);
  cam.lookAt(shot.target);
  cam.updateMatrixWorld(true);
  return p.clone().project(cam);
}

describe("fitTableCamera", () => {
  const aspects = [360 / 430, 588 / 440, 672 / 630, 1900 / 1000, 760 / 330];
  for (const seats of [2, 3, 4, 5, 6, 8, 10]) {
    for (const aspect of aspects) {
      it(`${seats} seats @ ${aspect.toFixed(2)}: every other player's head is on screen`, () => {
        const seatR = seatRFor(seats);
        for (const shot of ["table", "overview"] as const) {
          const s = fitTableCamera({ seatR, tableY: 0.92, seats, aspect, shot });
          for (let k = 1; k < seats; k++) {
            const a = (k / seats) * Math.PI * 2;
            const v = project(s, aspect, new THREE.Vector3(Math.sin(a) * seatR, 1.6, Math.cos(a) * seatR));
            expect(Math.abs(v.x)).toBeLessThanOrEqual(0.93);
            expect(v.y).toBeLessThanOrEqual(0.91);
            expect(v.z).toBeLessThan(1);
          }
          // camera behind my seat, and (up to 8 seats) inside the room
          expect(s.position.z).toBeGreaterThan(seatR);
          if (seats <= 8) expect(Math.hypot(s.position.x, s.position.z)).toBeLessThanOrEqual(7.5);
        }
      });
    }
  }

  it("wide frames come closer than narrow ones", () => {
    const seatR = seatRFor(5);
    const phone = fitTableCamera({ seatR, tableY: 0.92, seats: 5, aspect: 360 / 430, shot: "table" });
    const wide = fitTableCamera({ seatR, tableY: 0.92, seats: 5, aspect: 16 / 9, shot: "table" });
    expect(wide.position.z).toBeLessThan(phone.position.z);
  });
});

describe("fpvFov", () => {
  it("keeps the old lens on regular frames and caps very wide ones", () => {
    expect(fpvFov(0.8)).toBe(80);
    expect(fpvFov(588 / 440)).toBe(68);
    expect(fpvFov(16 / 9)).toBeLessThan(68);
    expect(fpvFov(3)).toBe(56);
  });
});
